import { version as appVersion } from '../../package.json';
import { appTooOld, MIN_APP } from './minVersion';
import { snapshotHasExtras, withoutExtras } from './extras';
import { betaAfterRestore } from './extrasState';
import { sharedPrices, type SharedPrices } from './sharedPrices';
import { RestockNative } from './sql/native';
import { SECTIONS, shopDef, type Section } from '../shops';
import type { Group, ListEntry, Product, Settings } from '../types';
import {
  getSettings,
  mergeSettings,
  photosOnServer,
  pickSnapshot,
  restoreParts,
  restoreSnapshot,
  snapshot,
  updateSettings,
  type RestoreParts,
  type Snapshot,
} from './db';
import { genericName } from './naming';
import { isPhotoPath, readPhoto, writePhoto } from './receiptFiles';
import { lockBackup } from './backupLock';
import { localDay } from './verdict';
import { textToBase64 } from './base64';
import { collectConnections, restoreConnections, type Connections } from './connections';
import { shareTextFile } from './shareFile';
import { LIST_ALIASES, LOCAL_ONLY_KV } from './haKeys';
import { aliasesForBackup } from './listPicks';
import { INV_BACKUP_KV, inventoryForBackup, restoreInventory } from './inventory';
import { isCardPhotoPath, readCardPhoto, writeCardPhoto } from './cardPhotos';
import { costcoOf, withCostcoKept, withoutCostco } from './costcoLocal';
import { quiet } from './quietErrors';
import { fileNamePart } from './myName';

export { shareTextFile };

interface BackupFile {
  app: 'restock';
  version: 2;
  exportedAt: string;
  /** 0.20.3: the Restock that made the file (files from 0.20.0 to 0.20.2 don't say). */
  madeWith?: string;
  /** What was picked when exporting (missing in older, everything-included backups). */
  parts?: ExportParts;
  tables: Snapshot;
  /** 0.18.3: Connections (Restock server, Home Assistant): only in a locked file or a copy sent straight across (connections.ts). */
  connections?: Connections;
  /** Receipt photos (base64 JPEG) by their path in Restock's storage. Restock's own copies, not the phone's photos. */
  photos?: Record<string, string>;
  /** Shared prices (0.9.0): products and their prices only, nothing about you (sharedPrices.ts). Ignored when restoring. */
  sharedPrices?: SharedPrices;
  /**
   * 0.9.6 (cards): gift card photos (base64 JPEG) by their path (cards/<id>-front.jpg), with the
   * Cards part. Apart from `photos`, so a 0.9.5 phone restoring the file never sees them.
   */
  cardPhotos?: Record<string, string>;
}

export interface ExportParts extends RestoreParts {
  /** Include saved prices (price history). Without them the file is much smaller. */
  prices: boolean;
  /**
   * 0.14.0: leave out prices typed in by hand (source 'manual'). For a copy sent straight to someone
   * else's phone: prices you typed in never leave your phone, as with shared prices (sharedPrices.ts).
   */
  noTypedPrices?: boolean;
  /** Include the receipt photos Restock keeps (not the phone's own photos). */
  receiptPhotos?: boolean;
  /**
   * 0.9.2: with receiptPhotos, also the ones this phone moved to its Restock server (fetched from
   * there). Off for the automatic backups, which would fetch them all every time.
   */
  serverPhotos?: boolean;
  /** 0.9.0: lock the file with this password (backupLock.ts). */
  password?: string;
  /**
   * 0.9.6: keep Costco's products, prices and setting in the file. Only for a copy that stays inside Restock
   * on this phone (saveCopyInApp). Every file that leaves the phone goes without them (costcoLocal.ts).
   */
  keepCostco?: boolean;
  /**
   * 0.9.6 (review M3): false leaves gift cards (numbers, PINs and photos) out of the file while the
   * loyalty cards still go with Cards: the automatic backups without a password. The file then has
   * no giftCards at all, so restoring it leaves this phone's gift cards alone.
   */
  giftCards?: boolean;
  /**
   * 0.18.3: Connections (Restock server, Home Assistant), off unless ticked, and only for a file
   * locked with a password or a copy sent straight to another phone (`direct`): they carry the token.
   */
  connections?: boolean;
  /** 0.18.3: this copy goes straight to another phone (its server code lasts 10 minutes, not a day). */
  direct?: boolean;
}

/** 0.9.6 (review M3): Export a backup with Cards ticked and no password. */
export const GIFT_NO_PASSWORD_WARNING = 'Gift card numbers and PINs will be in this file unlocked. Anyone who gets the file can use them. Set a password, or untick Cards.';
/** Does this export need the warning? */
export const giftCardsUnlocked = (parts: Pick<ExportParts, 'cards' | 'password' | 'giftCards'>, giftCount: number) =>
  !!parts.cards && parts.giftCards !== false && !parts.password && giftCount > 0;

export const EVERYTHING: ExportParts = {
  pantry: true,
  sections: SECTIONS,
  list: true,
  cards: true,
  settings: true,
  prices: true,
  receipts: true,
  receiptPhotos: true,
};

/** What's on the phone, for the export sheet: items per tab, list lines, cards, prices. */
export async function exportCounts() {
  const s = await snapshot();
  const bySection = Object.fromEntries(SECTIONS.map((sec) => [sec, s.groups.filter((g) => (g.section ?? 'pantry') === sec).length])) as Record<
    Section,
    number
  >;
  const receipts = s.receipts ?? [];
  return {
    bySection,
    list: s.list.length,
    // 0.9.6 (cards): loyalty and gift cards together, and how many are gift cards.
    cards: s.cards.length + (s.giftCards?.length ?? 0),
    giftCards: s.giftCards?.length ?? 0,
    prices: s.prices.length,
    receipts: receipts.length,
    photos: receipts.filter((r) => r.photo).length,
    // 0.20.1: a custom tab, or anything from a shop besides the three: the Beta features tick shows
    extras: snapshotHasExtras(s),
  };
}

/** The backup file's text, for the parts picked (everything by default). */
export async function backupJson(parts: ExportParts = EVERYTHING): Promise<string> {
  const snap = await snapshot();
  // 0.20.1: "Beta features" unticked: no custom tabs, and no shop besides the three (lib/extras.ts).
  const all = parts.extras === false ? withoutExtras(parts.keepCostco ? snap : withoutCostco(snap)) : parts.keepCostco ? snap : withoutCostco(snap);
  // 0.9.3: "Always use this for …" are the household's rows now (listPicks.ts); a backup still has
  // them where it always did (a restore moves them back into rows).
  const aliases = await aliasesForBackup().catch(quiet('backup'));
  if (aliases) all.kv = [...all.kv.filter((k) => k.key !== LIST_ALIASES), { key: LIST_ALIASES, value: aliases }];
  // 0.13.1: the inventory is the household's rows too (inventory.ts); a backup carries it the same way.
  const inventory = parts.pantry ? await inventoryForBackup().catch(quiet('backup')) : undefined;
  all.kv = all.kv.filter((k) => k.key !== INV_BACKUP_KV);
  const picked: ExportParts = { ...parts, sections: parts.pantry ? (parts.sections ?? SECTIONS).filter((x) => parts.extras !== false || x === 'pantry') : [] };
  const file: BackupFile = {
    app: 'restock',
    version: 2,
    exportedAt: new Date().toISOString(),
    madeWith: appVersion,
    parts: { ...picked, password: undefined, serverPhotos: undefined, keepCostco: undefined, noTypedPrices: undefined, direct: undefined },
    tables: withoutSecrets(pickSnapshot(all, picked, { prices: parts.prices })),
  };
  if (parts.noTypedPrices) file.tables.prices = file.tables.prices.filter((r) => r.source !== 'manual');
  if (parts.giftCards === false) delete file.tables.giftCards;
  // (after the parts are picked: it goes with the items, whether or not the settings are in the file)
  if (inventory) file.tables.kv = [...(file.tables.kv ?? []), { key: INV_BACKUP_KV, value: inventory }];
  file.tables.list = toBackupList(file.tables.list);
  // With "Share prices" on (the default) and price history in the file. 0.9.0: made from what's in
  // this file only (the tabs picked), not from everything on the phone.
  if (parts.prices && (await getSettings()).sharePrices !== 'no') file.sharedPrices = sharedPrices(file.tables);
  if (parts.receipts && parts.receiptPhotos) {
    const photos: Record<string, string> = {};
    const missing: string[] = [];
    for (const r of file.tables.receipts ?? []) {
      for (const path of [r.photo, ...(r.pages ?? [])]) {
        const data = path ? await readPhoto(path) : undefined;
        if (path && data) photos[path] = data;
        else if (path) missing.push(path);
      }
    }
    // 0.9.2: photos this phone moved to the Restock server come from there, so the backup still has
    // them (if the server can't be reached, the backup goes without them rather than waiting).
    for (const path of parts.serverPhotos === false ? [] : await photosOnServer(missing)) {
      try {
        photos[path] = (await RestockNative.syncServerPhoto({ path })).data;
      } catch {
        break;
      }
    }
    if (Object.keys(photos).length) file.photos = photos;
  }
  // 0.9.6 (cards): the gift cards' photos go with the Cards part (a backup for the person themself).
  if (parts.cards && parts.giftCards !== false) {
    const cardPhotos: Record<string, string> = {};
    for (const g of file.tables.giftCards ?? [])
      for (const path of [g.photoFront, g.photoBack]) {
        const data = isCardPhotoPath(path) ? await readCardPhoto(path) : undefined;
        if (path && data) cardPhotos[path] = data;
      }
    if (Object.keys(cardPhotos).length) file.cardPhotos = cardPhotos;
  }
  // 0.18.3: never in a file anyone could open.
  if (parts.connections && (parts.password || parts.direct)) {
    const c = await collectConnections(!!parts.direct).catch(() => undefined);
    if (c) file.connections = c;
  }
  const json = JSON.stringify(file);
  return parts.password ? lockBackup(json, parts.password) : json;
}

/** A General line as a backup keeps it (0.9.5): no section, and `list: 'general'`. */
type BackupLine = ListEntry & { list?: 'general' };

/**
 * 0.9.5: General's lines go in a backup without a section, marked `list: 'general'`. 0.9.5 and later
 * put them back on General (fromBackupList); 0.9.4 and older, which don't know General, read a line
 * with no section as the grocery list's, so they show it there and sync it as one, rather than
 * keeping a section they'd take for a tab they don't share.
 */
export function toBackupList(list: ListEntry[]): BackupLine[] {
  return list.map((e) => {
    if (e.section !== 'general') return e;
    const { section: _, ...rest } = e;
    return { ...rest, list: 'general' };
  });
}

/** A backup's list lines as they were: General's back on General (toBackupList). */
export function fromBackupList(list: BackupLine[]): ListEntry[] {
  return list.map((e) => {
    if (!e || typeof e !== 'object' || !('list' in e)) return e;
    const { list: mark, ...rest } = e;
    return mark === 'general' && !rest.groupId ? { ...rest, section: 'general' } : rest;
  });
}

/**
 * The automatic backups' password never goes into a backup (it would be in the file it locks).
 * 0.9.3: nor this phone's Home Assistant settings (haKeys.ts; its token isn't in the database at all).
 * 0.9.11: nor the price helper's key.
 */
function withoutSecrets(t: Snapshot): Snapshot {
  return {
    ...t,
    kv: t.kv.filter((k) => !LOCAL_ONLY_KV.includes(k.key)).map((k) => {
      if (k.key !== 'settings' || !k.value || typeof k.value !== 'object') return k;
      const v = k.value as { autoBackup?: { password?: string }; priceHelper?: { key?: string } };
      // 0.9.11: nor the price helper's collector key.
      if (!v.autoBackup?.password && !v.priceHelper?.key) return k;
      return {
        key: k.key,
        value: {
          ...v,
          ...(v.autoBackup ? { autoBackup: { ...v.autoBackup, password: undefined } } : {}),
          ...(v.priceHelper ? { priceHelper: { ...v.priceHelper, key: undefined } } : {}),
        },
      };
    }),
  };
}

/**
 * A full backup (without receipt photos) kept inside Restock (0.8.0): before the 0.8.0 upgrade,
 * and before joining a household with "use the household's things". Returns the JSON too.
 */
export async function saveCopyInApp(path: string): Promise<string> {
  const json = await backupJson({ ...EVERYTHING, receiptPhotos: false, keepCostco: true });
  await RestockNative.writeAppFile({ path, data: textToBase64(json) });
  return json;
}

/** A backup file of the parts picked (everything by default), shared through Android's share menu. */
export async function exportBackup(parts: ExportParts = EVERYTHING): Promise<string> {
  const json = await backupJson(parts);
  const whole =
    parts.pantry &&
    (parts.sections ?? SECTIONS).length === SECTIONS.length &&
    parts.list &&
    parts.cards &&
    parts.settings &&
    parts.prices &&
    parts.receipts !== false;
  // 0.9.0: named for the day on the phone's own calendar, not UTC's (an evening backup in
  // Australia isn't yesterday's).
  // 0.16.0: with the name of whoever made it, when there is one ("restock-backup-Declan-2026-11-26.json").
  const who = fileNamePart(await getSettings());
  const name = `restock-backup-${who ? who + '-' : ''}${localDay(new Date().toISOString())}${whole ? '' : '-part'}${parts.password ? '-locked' : ''}.json`;

  await shareTextFile(name, json, 'application/json', 'Restock backup');
  await updateSettings({ lastBackupAt: new Date().toISOString() });
  return name;
}

/** 0.12.8: how often the backup reminder comes back (Settings, Sync and backups). 0 is never. */
export const BACKUP_REMIND = [7, 30, 90, 0] as const;
export const remindLabel = (d: number) => (d === 0 ? 'Never' : d === 7 ? 'Every week' : d === 90 ? 'Every 3 months' : 'Every 30 days');
export const remindDays = (s: { backupRemindDays?: number }) => ((BACKUP_REMIND as readonly number[]).includes(s.backupRemindDays as number) ? s.backupRemindDays! : 30);

/** "Not now" on the reminder: when, and how many times so far. */
export function putOffBackup(s: { backupNudgeAt?: string; backupNudges?: number }, now = Date.now()): { backupNudgeAt: string; backupNudges: number } {
  // Put off before 0.12.8 (no count kept): that was the first time.
  const before = s.backupNudges ?? (s.backupNudgeAt ? 1 : 0);
  return { backupNudgeAt: new Date(now).toISOString(), backupNudges: before + 1 };
}

/**
 * Time for a backup nudge? Everything lives on this phone, so once there's something worth
 * keeping, remind. 0.12.8: the first "Not now" brings it back in a week; after that, and after
 * each backup, every 30 days (or what Settings says: every week, every 3 months, never).
 */
export function needsBackupNudge(
  s: { lastBackupAt?: string; backupNudgeAt?: string; backupNudges?: number; backupRemindDays?: number },
  items: number,
  oldestItemAt: string | undefined,
  now = Date.now(),
  /** 0.9.3: phone-to-phone sync or a Restock server keeps a copy (Settings suggests a local backup as well). */
  keptElsewhere = false,
): boolean {
  const DAY = 86_400_000;
  if (keptElsewhere) return false;
  if (items < 3 || !oldestItemAt || now - Date.parse(oldestItemAt) < 7 * DAY) return false;
  const every = remindDays(s);
  if (every === 0) return false;
  if (s.lastBackupAt && now - Date.parse(s.lastBackupAt) < every * DAY) return false;
  // Put off once: a week (sooner never hurts a longer setting). Put off again: the usual gap.
  const gap = (s.backupNudges ?? 2) <= 1 ? Math.min(7, every) : every;
  if (s.backupNudgeAt && now - Date.parse(s.backupNudgeAt) < gap * DAY) return false;
  return true;
}

export interface BackupSummary {
  exportedAt?: string;
  snapshot: Snapshot;
  /** Receipt photos in the file, by path. */
  photos: Record<string, string>;
  /** 0.9.6 (cards): gift card photos in the file, by path. */
  cardPhotos?: Record<string, string>;
  counts: {
    items: number;
    prices: number;
    list: number;
    /** Loyalty and (0.9.6) gift cards together. */
    cards: number;
    /** 0.9.6 (cards): how many of them are gift cards. */
    giftCards?: number;
    categories: number;
    hasSettings: boolean;
    bySection: Record<Section, number>;
    receipts: number;
    photos: number;
    /** Tabs whose shops the backup has. */
    shopTabs: Section[];
  };
  /** The tabs whose items are in this backup (a part backup may have only some). */
  sections: Section[];
  /** Suggested tidier names for pantry items, e.g. "Coles Simply Pure Honey Squeeze 400g" → "Honey". */
  renames: { groupId: string; from: string; to: string }[];
  /** 0.18.3: the file's Connections (Restock server, Home Assistant), when it has them. */
  connections?: Connections;
}

/** Reads a backup file without changing anything, so the person can pick what to restore. */
/**
 * 0.20.3: backups from before Restock 0.20.0 aren't opened any more (as phones and servers that old
 * no longer sync). A file says which Restock made it from 0.20.3; one that doesn't is told by its
 * date: 0.20.0 came out on 29 November 2026, so anything saved before then is older.
 */
export const OLD_BACKUP_WORDS = `That backup was made by a Restock older than ${MIN_APP}, which this version can’t open. Make a new one on a phone with Restock ${MIN_APP} or newer.`;
const FIRST_0200_DAY = Date.parse('2026-11-28T00:00:00Z');
export function backupTooOld(file: { madeWith?: unknown; exportedAt?: unknown }): boolean {
  if (typeof file.madeWith === 'string') return appTooOld(file.madeWith);
  const at = typeof file.exportedAt === 'string' ? Date.parse(file.exportedAt) : NaN;
  return !Number.isNaN(at) && at < FIRST_0200_DAY;
}

export function readBackup(text: string): BackupSummary {
  let file: BackupFile;
  try {
    file = JSON.parse(text) as BackupFile;
  } catch {
    throw new Error('That file isn’t a Restock backup.');
  }
  if (file.app !== 'restock' || !file.tables || file.version !== 2) throw new Error('That file isn’t a Restock backup.');
  if (backupTooOld(file)) throw new Error(OLD_BACKUP_WORDS);
  const t = file.tables;
  const snap: Snapshot = {
    products: t.products ?? [],
    groups: t.groups ?? [],
    prices: t.prices ?? [],
    list: fromBackupList(t.list ?? []),
    cards: t.cards ?? [],
    categories: t.categories ?? [],
    kv: t.kv ?? [],
    receipts: t.receipts ?? [],
    // 0.9.6 (cards): only when the file has them (an older backup's restore leaves gift cards here alone).
    giftCards: Array.isArray(t.giftCards) ? t.giftCards : undefined,
  };
  const photos = file.photos ?? {};
  return {
    exportedAt: file.exportedAt,
    snapshot: snap,
    photos,
    cardPhotos: file.cardPhotos && typeof file.cardPhotos === 'object' ? file.cardPhotos : undefined,
    counts: {
      items: snap.groups.length,
      prices: snap.prices.length,
      list: snap.list.length,
      cards: snap.cards.length + (snap.giftCards?.length ?? 0),
      giftCards: snap.giftCards?.length ?? 0,
      categories: snap.categories.length,
      hasSettings: snap.kv.some((k) => k.key === 'settings'),
      receipts: snap.receipts?.length ?? 0,
      photos: Object.keys(photos).length,
      shopTabs: shopTabsIn(snap),
      bySection: Object.fromEntries(SECTIONS.map((sec) => [sec, snap.groups.filter((g) => (g.section ?? 'pantry') === sec).length])) as Record<
        Section,
        number
      >,
    },
    // Older backups had everything; part backups say which tabs they hold.
    sections: file.parts ? (file.parts.sections ?? []) : SECTIONS,
    renames: suggestRenames(snap.groups, snap.products),
    ...(file.connections && typeof file.connections === 'object' ? { connections: file.connections } : {}),
  };
}

/** Which tabs a backup has shops for: Groceries if it has settings, Keg and Pharmacy if they were on with a shop picked. */
function shopTabsIn(snap: Snapshot): Section[] {
  const raw = snap.kv.find((k) => k.key === 'settings')?.value as Partial<Settings> | undefined;
  if (!raw) return [];
  // 0.9.0: checked first, so an odd backup can't stop the restore sheet opening.
  const st = mergeSettings(raw, { strict: true });
  const chains = st.enabledChains;
  const custom = st.customShops ?? [];
  const has = (sec: Section) =>
    chains.some((c) => (shopDef(c)?.section ?? custom.find((x) => x.id === c)?.section) === sec) || custom.some((x) => x.section === sec);
  return SECTIONS.filter((sec) => sec === 'pantry' || (st.sections?.[sec as 'keg' | 'pharmacy'] && has(sec)));
}

const SIZEISH = /\d|\b(pack|pk|each|ea)\b/i;

/**
 * Pantry items whose name looks like a full product title (a size in it, a brand, the product's
 * whole name, or more than three words) get a short everyday name instead. Names the person
 * clearly chose themselves ("Choc Wafers") are left alone.
 */
export function suggestRenames(groups: Group[], products: Product[]): BackupSummary['renames'] {
  const byId = new Map(products.map((p) => [p.id, p]));
  const out: BackupSummary['renames'] = [];
  for (const g of groups) {
    const ids = [g.usualProductId, ...(g.sameProductIds ?? [])].filter((x): x is string => !!x);
    const mine = ids.map((id) => byId.get(id)).filter((p): p is Product => !!p);
    const p = mine[0];
    if (!p) continue;
    const to = genericName(p.name, p.brand).trim();
    const from = g.name.trim();
    if (!to || to.toLowerCase() === from.toLowerCase() || to.length >= from.length) continue;
    const lower = from.toLowerCase();
    const looksLikeTitle =
      SIZEISH.test(from) ||
      mine.some((x) => x.name.toLowerCase() === lower || (x.brand && lower.includes(x.brand.toLowerCase()))) ||
      from.split(/\s+/).length > 3;
    if (looksLikeTitle) out.push({ groupId: g.id, from, to });
  }
  return out;
}

/**
 * Restores the parts picked from a backup (all of them by default). From setup, `stayInSetup`
 * keeps the phone in setup (with the privacy policy accepted) so it can still be given its
 * permissions. `renames` gives pantry items tidier names as they come in.
 */
export async function restoreBackup(
  summary: BackupSummary,
  parts: RestoreParts,
  opts: { stayInSetup?: string; renames?: Map<string, string>; household?: boolean; add?: boolean } = {},
): Promise<void> {
  // 0.9.0: `household` ("Restore for the household") adds the backup's cards rather than replacing them all (db.ts restoreParts).
  // 0.9.6 (review L5): this phone's own Costco data stays (backup files never have it).
  // 0.20.1: "Beta features" unticked: the backup's custom tabs and other shops stay in the file (lib/extras.ts).
  const noExtras = parts.extras === false;
  const from = noExtras ? withoutExtras(summary.snapshot) : summary.snapshot;
  if (noExtras) parts = { ...parts, sections: (parts.sections ?? SECTIONS).filter((x) => x === 'pantry'), ...(parts.shops ? { shopSections: (parts.shopSections ?? SECTIONS).filter((x) => x === 'pantry') } : {}) };
  const kept = withCostcoKept(from, costcoOf(await snapshot()));
  await restoreParts(kept, opts.add ? { ...parts, settings: false, shops: false } : parts, opts.renames, { household: opts.household, add: opts.add });
  // 0.13.1: the amounts of the items that came back, and inventory on for their tabs (inventory.ts).
  // (0.14.0: not when adding alongside: this phone's own amounts stay as they are.)
  if (parts.pantry && !opts.add)
    await restoreInventory({ raw: summary.snapshot.kv.find((k) => k.key === INV_BACKUP_KV)?.value ?? {}, sections: parts.sections, settings: parts.settings }).catch(() => 0);
  if (parts.receipts) await restorePhotos(summary.photos);
  if (parts.cards) await restoreCardPhotos(summary.cardPhotos, summary.snapshot);
  if (opts.stayInSetup) await updateSettings({ privacyAccepted: opts.stayInSetup });
  // 0.18.3: Connections, when ticked: Home Assistant set up again, and the server's code kept for the next screen.
  if (parts.connections && summary.connections) connected = await restoreConnections(summary.connections).catch(() => ({}));
  // 0.20.1: custom tabs or other shops among what came in turn Extra shops and tabs on (lib/extrasState.ts).
  await betaAfterRestore();
}
let connected: { server?: 'join' | 'ask' } = {};
/** 0.18.3: what the last restore did about the Restock server (once). */
export function lastRestoreServer(): 'join' | 'ask' | undefined {
  const v = connected.server;
  connected = {};
  return v;
}

/**
 * 0.9.6 (cards): gift card photos from a backup, back into Restock's storage: only at a card photo's
 * own path (cardPhotos.ts), and only the ones a gift card in the backup has.
 */
async function restoreCardPhotos(photos: Record<string, string> | undefined, snap: Pick<Snapshot, 'giftCards'>): Promise<void> {
  const wanted = new Set((snap.giftCards ?? []).flatMap((g) => [g?.photoFront, g?.photoBack]).filter(isCardPhotoPath));
  for (const [path, data] of Object.entries(photos ?? {})) {
    if (wanted.has(path) && typeof data === 'string') await writeCardPhoto(path, data).catch(quiet('backup'));
  }
}

/** Puts receipt photos from a backup back into Restock's storage (only at receipt photo paths, receiptPaths.ts). */
async function restorePhotos(photos: Record<string, string> | undefined): Promise<void> {
  for (const [path, data] of Object.entries(photos ?? {})) {
    if (isPhotoPath(path) && typeof data === 'string') await writePhoto(path, data).catch(quiet('backup'));
  }
}

/**
 * Replaces everything with a backup. From setup, `stayInSetup` keeps the phone in setup
 * (with the privacy policy accepted) so it can still be given its permissions.
 */
export async function importBackup(text: string, opts: { stayInSetup?: string } = {}): Promise<void> {
  let file: BackupFile;
  try {
    file = JSON.parse(text) as BackupFile;
  } catch {
    throw new Error('That file isn’t a Restock backup.');
  }
  if (file.app !== 'restock' || !file.tables || file.version !== 2) throw new Error('That file isn’t a Restock backup.');
  if (backupTooOld(file)) throw new Error(OLD_BACKUP_WORDS);
  const t = file.tables;
  let kv = t.kv ?? [];
  if (opts.stayInSetup) {
    const has = kv.some((r) => r.key === 'settings');
    kv = kv.map((r) => (r.key === 'settings' ? { ...r, value: { ...(r.value as object), onboarded: false, privacyAccepted: opts.stayInSetup } } : r));
    if (!has) kv.push({ key: 'settings', value: { onboarded: false, privacyAccepted: opts.stayInSetup } });
  }
  // 0.9.6 (review L5): this phone's own Costco data stays (backup files never have it).
  const here = costcoOf(await snapshot());
  await restoreSnapshot(withCostcoKept({
    products: t.products ?? [],
    groups: t.groups ?? [],
    prices: t.prices ?? [],
    list: fromBackupList(t.list ?? []),
    cards: t.cards ?? [],
    categories: t.categories ?? [],
    kv,
    receipts: t.receipts ?? [],
    // 0.9.6 (review L6): none in the file (0.9.5 and older): this phone's gift cards stay.
    giftCards: Array.isArray(t.giftCards) ? t.giftCards : undefined,
  }, here));
  // 0.13.1: the inventory the backup carried goes back into the household's rows (inventory.ts).
  await restoreInventory().catch(() => 0);
  await restorePhotos(file.photos);
  await restoreCardPhotos(file.cardPhotos, t);
  // A restored phone is set up, even if the backup was made part-way through setup.
  if (!opts.stayInSetup && !(await getSettings()).onboarded) await updateSettings({ onboarded: true });
  await betaAfterRestore();
}
