import {
  HISTORY_WEEKS,
  type Category,
  type Chain,
  type GiftCard,
  type Group,
  type ListEntry,
  type ListProduct,
  type LoyaltyCard,
  type PriceReading,
  type Product,
  type Receipt,
  type Settings,
} from '../types';
import { changed, pricesChangeCount } from './live';
import { waitingFor } from './waiting';
import { noteDbFailure } from './damaged';
import { noteQuiet } from './quietErrors';
import { listLineWithoutCostco } from './costcoLocal';
import { applyCustomSections, setExtrasShown, asListSection, isCustomSection, DEFAULT_SECTION_CATEGORIES, SECTIONS, costcoStateOf, setCostcoState, setCustomShops, setShopTabs, shareTab, shopDef, isGoneShop, withoutGone, type ListSection, type Section } from '../shops';
import type { SqlDriver, SqlOp, SqlValue } from './sql/driver';
import { GIFT_CARDS_TABLE, migrate, SEEN_INDEX, SEEN_TABLE, SPEND_TABLE } from './sql/schema';
import { cleanGiftCard } from './giftCards';
import { toPicks } from './picks';
import { betaOn, extrasAllowed, putAway, usesExtras } from './extras';
import { checkSettings } from './settingsCheck';
import { siteImage } from './site';
import { isPhotoPath } from './receiptPaths';
import { HA_CONFIG, HA_STATE, HA_STATE_MORE, LOCAL_ONLY_KV, resetHaPairing } from './haKeys';
import { applyRows, changedRows, syncedTabs } from './sharedSettings';

// All reads and writes to the on-device SQLite database go through this file.

let driver: SqlDriver | undefined;

/**
 * 0.19.0: how many times the app has gone to the database since it opened, and how many rows came
 * back. On an iPhone or iPad each one is a trip to the system's SQLite and back, so this is what a
 * slow screen is made of there (Diagnostics → Speed shows it, and the speed tests watch it).
 */
export const dbTrips: { reads: number; writes: number; rows: number; saved: number; detail?: Map<string, { n: number; rows: number }> } = { reads: 0, writes: 0, rows: 0, saved: 0 };

/**
 * 0.19.0: the same question asked while its answer is still on the way shares that answer. Opening
 * Restock, several screens and helpers ask for the same things at once (the items four times, the
 * price history twice, the same settings dozens of times): on an iPhone or iPad each was its own
 * trip to the system's SQLite. Nothing is kept once the answer is in, and a save forgets what's on
 * the way, so no one is ever told something older than a fresh read would say. Callers get their own
 * list of the same rows.
 */
const recent = new Map<string, Promise<unknown[]>>();
const firstWords = (sql: string): string => sql.replace(/\s+/g, ' ').trim().slice(0, 70);
/** 0.19.0: a read the database never answers fails after this long, saying which (it used to wait for good). */
export const READ_LIMIT_MS = 30_000;
function answered<T>(run: Promise<T>, sql: string): Promise<T> {
  return new Promise<T>((yes, no) => {
    const t = setTimeout(() => no(new Error(`The database didn’t answer in ${READ_LIMIT_MS / 1000} seconds: ${firstWords(sql)}`)), READ_LIMIT_MS);
    run.then(
      (v) => {
        clearTimeout(t);
        yes(v);
      },
      (e) => {
        clearTimeout(t);
        no(e);
      },
    );
  });
}
/** 0.19.0: the shared prices' own database, with its reads noted and limited as the main one's are. */
const watched = (d: SqlDriver): SqlDriver => ({
  query: async (sql, params) => {
    const wait = waitingFor(`shared prices: ${firstWords(sql)}`, 'database');
    try {
      const rows = await answered(d.query(sql, params), sql);
      wait.done();
      return rows as never;
    } catch (e) {
      wait.failed(e);
      throw e;
    }
  },
  run: (sql, params) => noted(`shared prices, saving: ${firstWords(sql)}`, d.run(sql, params)),
  batch: (ops) => noted(`shared prices, saving ${ops.length}`, d.batch(ops)),
});
/** A save, noted while it waits (it has no time limit: it may be queued behind a sync round). */
async function noted<T>(what: string, run: Promise<T>): Promise<T> {
  const wait = waitingFor(what, 'database');
  try {
    const v = await run;
    wait.done();
    return v;
  } catch (e) {
    wait.failed(e);
    noteDbFailure(e, what);
    throw e;
  }
}
const fronted = (d: SqlDriver): SqlDriver => ({
  query: async (sql, params) => {
    const key = params?.length ? `${sql}\u0000${JSON.stringify(params)}` : sql;
    const going = recent.get(key);
    if (going) {
      dbTrips.saved++;
      return [...(await going)] as never;
    }
    dbTrips.reads++;
    const wait = waitingFor(firstWords(sql), 'database');
    const rows = answered(d.query(sql, params), sql);
    recent.set(key, rows);
    try {
      const got = await rows;
      wait.done();
      dbTrips.rows += got.length;
      // For the speed tests (they set `detail`): which questions, how often, how many rows.
      if (dbTrips.detail) {
        const k = sql.replace(/\s+/g, ' ').slice(0, 110);
        const e = dbTrips.detail.get(k) ?? { n: 0, rows: 0 };
        e.n++;
        e.rows += got.length;
        dbTrips.detail.set(k, e);
      }
      return [...got] as never;
    } catch (e) {
      wait.failed(e);
      noteDbFailure(e, firstWords(sql));
      throw e;
    } finally {
      if (recent.get(key) === rows) recent.delete(key);
    }
  },
  run: (sql, params) => {
    dbTrips.writes++;
    recent.clear();
    return noted(`saving: ${firstWords(sql)}`, d.run(sql, params)).finally(() => recent.clear());
  },
  batch: (ops) => {
    dbTrips.writes++;
    recent.clear();
    return noted(`saving ${ops.length}: ${firstWords(ops[0]?.sql ?? '')}`, d.batch(ops)).finally(() => recent.clear());
  },
});

export async function initDb(d: SqlDriver): Promise<void> {
  recent.clear();
  driver = fronted(d);
  // 0.18.2: another database: nothing read from the last one is kept.
  readCache.gen = -1;
  readCache.map = new Map();
  await makeTables(d);
}

/** Every table of the app's database, in a file that may be new (also how a repair builds its fresh one). */
export async function makeTables(d: SqlDriver): Promise<void> {
  await migrate(d);
  // 0.9.6 (cards): gift cards, on this phone only (schema.ts GIFT_CARDS_TABLE says why it's not a migration).
  await d.run(GIFT_CARDS_TABLE);
  // 0.9.14: spending from ticks, this phone's own (schema.ts SPEND_TABLE).
  await d.run(SPEND_TABLE);
  // 0.11.0: what searches found, this phone's own (schema.ts SEEN_TABLE).
  await d.run(SEEN_TABLE);
  await d.run(SEEN_INDEX);
}

function sql(): SqlDriver {
  if (!driver) throw new Error('Database not ready');
  return driver;
}

// 0.15.0: the shared price history (the market table) can live in a database of its own. The iPhone
// and iPad app keeps it there (lib/boot.ts), so the main file it writes after every change stays
// small; Android and the server keep the table in the main database as before.
let marketDriver: SqlDriver | undefined;
export const setMarketDriver = (d: SqlDriver | undefined) => (marketDriver = d ? watched(d) : d);
const msql = (): SqlDriver => marketDriver ?? sql();
/** Reads the shared price history, wherever it's kept. */
export const marketQuery = <T = Record<string, unknown>>(text: string, params: SqlValue[] = []): Promise<T[]> => msql().query<T>(text, params);
/** Writes to the shared price history, in one transaction. */
export async function marketWrite(ops: SqlOp[]): Promise<void> {
  if (!ops.length) return;
  await msql().batch(ops);
  changed('noprices');
}

// 0.9.5 (undo): while an undoable action runs, undo.ts sees each write first, to remember the rows
// it touches as they were (so one Undo puts the whole action back, with the same ids).
let watchWrites: ((ops: SqlOp[]) => Promise<void>) | undefined;
export function setWriteWatcher(fn: typeof watchWrites): void {
  watchWrites = fn;
}
// 0.9.5 (undo): erasing or restoring starts again from nothing to undo (undo.ts clearUndo).
let resetWatcher: (() => void) | undefined;
export function setResetWatcher(fn: typeof resetWatcher): void {
  resetWatcher = fn;
}

async function write(ops: SqlOp[], scope?: 'noprices'): Promise<void> {
  if (!ops.length) return;
  if (watchWrites) await watchWrites(ops);
  if (ops.length === 1) await sql().run(ops[0].sql, ops[0].params);
  else await sql().batch(ops);
  // 0.18.2: says whether the price history was touched (readingsFor keeps what it read until it is).
  changed(scope ?? (ops.some((o) => /\bprices\b/i.test(o.sql)) ? undefined : 'noprices'));
}

export function uid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export const nowIso = () => new Date().toISOString();

const b = (v: boolean) => (v ? 1 : 0);
const n = <T>(v: T | undefined | null): T | null => (v === undefined ? null : v);
const opt = <T>(v: T | null | undefined): T | undefined => (v === null || v === undefined ? undefined : v);
const placeholders = (count: number) => Array.from({ length: count }, () => '?').join(',');

// ---------- row mapping ----------

type Row = Record<string, unknown>;

const toProduct = (r: Row): Product => ({
  id: r.id as string,
  chain: r.chain as Chain,
  name: r.name as string,
  brand: opt(r.brand as string | null),
  size: opt(r.size as string | null),
  barcode: opt(r.barcode as string | null),
  storeProductId: opt(r.store_product_id as string | null),
  // 0.12.8: a Cellarbrations, Bottle-O or Porters product saved before it had a photo gets its photo too
  imageUrl: opt(r.image_url as string | null) ?? siteImage(opt(r.store_product_id as string | null)),
  qty: opt(r.qty as number | null),
  qtyUnit: opt(r.qty_unit as Product['qtyUnit'] | null),
  inStock: r.in_stock === null || r.in_stock === undefined ? undefined : Number(r.in_stock) === 1,
  stockAt: opt(r.stock_at as string | null),
  inStock2: r.in_stock_2 === null || r.in_stock_2 === undefined ? undefined : Number(r.in_stock_2) === 1,
  createdAt: r.created_at as string,
});

const toGroup = (r: Row): Group => ({
  id: r.id as string,
  name: r.name as string,
  categoryId: opt(r.category_id as string | null),
  usualProductId: opt(r.usual_product_id as string | null),
  sameProductIds: JSON.parse((r.same_product_ids as string) || '[]'),
  altProductIds: JSON.parse((r.alt_product_ids as string) || '[]'),
  alertPct: opt(r.threshold_pct as number | null),
  alertLevel: (r.alert_level as Group['alertLevel']) ?? 'good',
  allowBulk: r.allow_bulk === undefined || r.allow_bulk === null ? undefined : Number(r.allow_bulk) === 1,
  allowMulti: r.allow_multi === undefined || r.allow_multi === null ? undefined : Number(r.allow_multi) === 1,
  targetPrice: r.target_price === undefined || r.target_price === null ? undefined : Number(r.target_price),
  section: asSection(r.section),
  anySize: Number(r.any_size ?? 0) === 1,
  notAt: JSON.parse((r.not_at as string) || '[]'),
  createdAt: r.created_at as string,
});

// 0.10.3: Baby and Pets too.
const asSection = (v: unknown): Section => (v === 'keg' || v === 'pharmacy' || isCustomSection(v) ? v : 'pantry');

const toReading = (r: Row): PriceReading => ({
  id: r.id as number,
  productId: r.product_id as string,
  date: r.date as string,
  price: Number(r.price),
  wasPrice: opt(r.was_price as number | null),
  isSpecial: Number(r.is_special) === 1,
  memberOnly: Number(r.member_only) === 1,
  promo: opt(r.promo as string | null),
  source: r.source as PriceReading['source'],
  ...(typeof r.online_price === 'number' && r.online_price > 0 && r.online_price < Number(r.price) ? { onlinePrice: r.online_price } : {}),
});

const toEntry = (r: Row): ListEntry => ({
  id: r.id as string,
  text: r.text as string,
  groupId: opt(r.item_id as string | null),
  chain: opt(r.chain as Chain | null),
  categoryId: opt(r.category_id as string | null),
  qty: Math.max(1, Number(r.qty ?? 1) || 1),
  price: r.price === null || r.price === undefined ? undefined : Number(r.price),
  section: r.section === null || r.section === undefined ? undefined : asListSection(r.section),
  product: parseListProduct(r.product),
  checked: Number(r.checked) === 1,
  createdAt: r.created_at as string,
});

function parseListProduct(v: unknown): ListProduct | undefined {
  if (typeof v !== 'string' || !v) return undefined;
  try {
    const p = JSON.parse(v) as ListProduct;
    return p && typeof p.name === 'string' && typeof p.chain === 'string' ? p : undefined;
  } catch {
    return undefined;
  }
}

const toCard = (r: Row): LoyaltyCard => ({
  id: r.id as string,
  program: r.program as LoyaltyCard['program'],
  label: r.label as string,
  number: r.number as string,
  createdAt: r.created_at as string,
  ...(typeof r.expiry === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.expiry) ? { expiry: r.expiry } : {}),
});

const toReceipt = (r: Row): Receipt => ({
  id: r.id as string,
  scannedAt: r.scanned_at as string,
  shop: (r.shop as string | null) ?? undefined,
  chain: (r.chain as Chain | null) ?? undefined,
  receiptDate: (r.receipt_date as string | null) ?? undefined,
  total: r.total === null || r.total === undefined ? undefined : Number(r.total),
  section: asSection(r.section),
  note: (r.note as string | null) ?? undefined,
  text: (r.text as string | null) ?? undefined,
  photo: (r.photo as string | null) ?? undefined,
  pages: parsePages(r.pages),
  pinned: Number(r.pinned) === 1,
});

function parsePages(v: unknown): string[] | undefined {
  if (typeof v !== 'string' || !v) return undefined;
  try {
    const list = JSON.parse(v) as unknown;
    return Array.isArray(list) && list.length ? list.filter((x): x is string => typeof x === 'string') : undefined;
  } catch {
    return undefined;
  }
}

const toCategory = (r: Row): Category => ({ id: r.id as string, name: r.name as string, order: Number(r.ord), section: asSection(r.section) });

// ---------- insert statements ----------

export const insertProductOp = (p: Product, replace = false): SqlOp => ({
  sql: `INSERT ${replace ? 'OR REPLACE ' : ''}INTO products (id, chain, name, brand, size, barcode, store_product_id, image_url, qty, qty_unit, in_stock, stock_at, in_stock_2, created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  params: [
    p.id,
    p.chain,
    p.name,
    n(p.brand),
    n(p.size),
    n(p.barcode),
    n(p.storeProductId),
    n(p.imageUrl),
    n(p.qty),
    n(p.qtyUnit),
    p.inStock === undefined ? null : b(p.inStock),
    n(p.stockAt),
    p.inStock2 === undefined ? null : b(p.inStock2),
    p.createdAt,
  ],
});

export const insertGroupOp = (g: Group, replace = false): SqlOp => ({
  sql: `INSERT ${replace ? 'OR REPLACE ' : ''}INTO items (id, name, category_id, usual_product_id, same_product_ids, alt_product_ids, threshold_pct, alert_level, allow_bulk, allow_multi, section, target_price, any_size, not_at, created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  params: [
    g.id,
    g.name,
    n(g.categoryId),
    n(g.usualProductId),
    JSON.stringify(g.sameProductIds),
    JSON.stringify(g.altProductIds),
    n(g.alertPct),
    g.alertLevel,
    g.allowBulk === false ? 0 : 1,
    g.allowMulti === false ? 0 : 1,
    g.section ?? 'pantry',
    n(g.targetPrice),
    g.anySize ? 1 : 0,
    g.notAt?.length ? JSON.stringify(g.notAt) : null,
    g.createdAt,
  ],
});

export const insertReadingOp = (r: Omit<PriceReading, 'id'>): SqlOp => ({
  sql: `INSERT INTO prices (product_id, date, price, was_price, is_special, member_only, promo, source, online_price) VALUES (?,?,?,?,?,?,?,?,?)`,
  params: [r.productId, r.date, r.price, n(r.wasPrice), b(r.isSpecial), b(r.memberOnly), n(r.promo), r.source, r.onlinePrice && r.onlinePrice < r.price ? r.onlinePrice : null],
});

// 0.9.6 (review H1): a line is shared, so never at Costco (costcoLocal.ts listLineWithoutCostco).
export const insertEntryOp = (line: ListEntry, replace = false): SqlOp => entryOp(listLineWithoutCostco(line), replace);
const entryOp = (e: ListEntry, replace: boolean): SqlOp => ({
  sql: `INSERT ${replace ? 'OR REPLACE ' : ''}INTO list_entries (id, text, item_id, chain, category_id, qty, price, section, product, checked, created_at, checked_at, qty_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  params: [
    e.id,
    e.text,
    n(e.groupId),
    n(e.chain),
    n(e.categoryId),
    Math.max(1, e.qty ?? 1),
    n(e.price),
    n(e.section),
    e.product ? JSON.stringify(e.product) : null,
    b(e.checked),
    e.createdAt,
    // When the tick and the amount were set (see updateEntryOp).
    Date.now(),
    Date.now(),
  ],
});

const insertCardOp = (c: LoyaltyCard): SqlOp => ({
  sql: `INSERT INTO cards (id, program, label, number, created_at, expiry) VALUES (?,?,?,?,?,?)`,
  params: [c.id, c.program, c.label, c.number, c.createdAt, c.expiry && /^\d{4}-\d{2}-\d{2}$/.test(c.expiry) ? c.expiry : null],
});

const insertReceiptOp = (r: Receipt): SqlOp => ({
  sql: `INSERT OR REPLACE INTO receipts (id, scanned_at, shop, chain, receipt_date, total, section, note, text, photo, pages, pinned) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
  params: [
    r.id,
    r.scannedAt,
    n(r.shop),
    n(r.chain),
    n(r.receiptDate),
    n(r.total),
    r.section,
    n(r.note),
    n(r.text),
    n(r.photo),
    r.pages?.length ? JSON.stringify(r.pages) : null,
    b(r.pinned),
  ],
});

const insertCategoryOp = (c: Category): SqlOp => ({
  sql: `INSERT INTO categories (id, name, ord, section) VALUES (?,?,?,?)`,
  params: [c.id, c.name, c.order, c.section ?? 'pantry'],
});

/** Builds "UPDATE table SET a = ?, b = ? WHERE id = ?" from a patch, mapping field names to columns. */
function updateOp(table: string, id: string, patch: Record<string, unknown>, columns: Record<string, string>): SqlOp | undefined {
  const sets: string[] = [];
  const params: SqlValue[] = [];
  for (const [key, value] of Object.entries(patch)) {
    const col = columns[key];
    if (!col) continue;
    sets.push(`${col} = ?`);
    if (Array.isArray(value)) params.push(JSON.stringify(value));
    else if (typeof value === 'boolean') params.push(b(value));
    else params.push(value === undefined ? null : (value as SqlValue));
  }
  if (!sets.length) return undefined;
  return { sql: `UPDATE ${table} SET ${sets.join(', ')} WHERE id = ?`, params: [...params, id] };
}

// ---------- key/value + settings ----------

export async function getKV<T>(key: string): Promise<T | undefined> {
  const [row] = await sql().query<{ value: string }>('SELECT value FROM kv WHERE key = ?', [key]);
  return row ? (JSON.parse(row.value) as T) : undefined;
}

export async function putKV(key: string, value: unknown): Promise<void> {
  await write([{ sql: 'INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)', params: [key, JSON.stringify(value)] }]);
}

/**
 * Saved (or sent) settings filled in with the defaults. 0.9.0: every setting is checked first
 * (settingsCheck.ts), so a damaged or made-up value can't stop Restock opening or do something
 * odd: the wrong kind of value gets the default. `strict` is for settings from a backup or
 * another phone.
 */
export function mergeSettings(stored: Partial<Settings> | undefined, opts: { strict?: boolean } = {}): Settings {
  const s = checkSettings(stored, opts);
  // A shop that stopped listing products online comes off the picked shops (nothing to turn off by hand).
  return s.enabledChains.some(isGoneShop) ? { ...s, enabledChains: withoutGone(s.enabledChains) } : s;
}

/**
 * 0.20.1: settings that hold a beta feature (a custom tab on, a shop besides Coles, Woolworths and
 * Aldi) have Extra shops and tabs on (lib/extras.ts): they got here from a restore or from the
 * household (sync writes its rows straight into the settings), and nothing is ever hidden behind a
 * switch that's off. The pickers are told which shops to offer.
 */
function withBeta(s: Settings): Settings {
  // 0.20.3: a copy from Google Play or the App Store never has them: what arrives is put away.
  if (!extrasAllowed()) {
    setExtrasShown(false);
    return betaOn(s) || usesExtras(s) ? { ...s, ...putAway(s) } : s;
  }
  const out = !betaOn(s) && usesExtras(s) ? { ...s, beta: { enabled: true } } : s;
  setExtrasShown(betaOn(out));
  return out;
}

/** The settings as last read or saved, for wording that can't wait for the database (stock: "online" or "at Coles Kirwan"). */
let lastSettings: Settings | undefined;
export const cachedSettings = () => lastSettings;

export async function getSettings(): Promise<Settings> {
  const s = withBeta(mergeSettings(await getKV<Partial<Settings>>('settings')));
  setCustomShops(s.customShops);
  setShopTabs(s.shopTabs);
  setCostcoState(costcoStateOf(s));
  lastSettings = s;
  applyCustomSections(s);
  return s;
}

/**
 * Saves a change to the settings. 0.9.3: a household setting changed here (sharedSettings.ts: the
 * shops of a tab this phone syncs, Shop around, alert level, recalls, the list's cheapest, the
 * order of products) is also written to the synced household_settings table, so every phone in
 * the household follows. `local`: this phone only (settings taken from the household, or fitted to
 * it), never written there. What another phone changed arrives in the stored settings already
 * (SyncEngine applies it), so it's never sent back out from here.
 */
export async function updateSettings(patch: Partial<Settings>, opts: { local?: boolean } = {}): Promise<Settings> {
  const before = await getSettings();
  const next = withBeta(mergeSettings({ ...before, ...patch }));
  setCustomShops(next.customShops);
  setShopTabs(next.shopTabs);
  setCostcoState(costcoStateOf(next));
  const ops: SqlOp[] = [{ sql: 'INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)', params: ['settings', JSON.stringify(next)] }];
  if (!opts.local) ops.push(...(await householdSettingOps(before, next)));
  await write(ops);
  lastSettings = next;
  applyCustomSections(next);
  return next;
}

/** The household fields of the settings, to tell quickly whether any changed. */
const sharedPart = (s: Settings) =>
  JSON.stringify([s.shopAroundMin, s.defaultThresholdPct, s.listCompare, s.productOrder, s.recalls.enabled, s.enabledChains, s.sections, s.customShops, s.shopTabs]);

/**
 * 0.9.3: the household this phone (or the web app) is in, for household settings: the tabs it
 * syncs and the rows there are. Null when it isn't in one (or the database is older).
 */
export async function householdContext(): Promise<{ tabs: Set<Section>; rows: Map<string, string> } | null> {
  try {
    const [owner] = await sql().query<{ v: string }>("SELECT v FROM household WHERE k = 'owner'");
    if (!owner) return null;
    const [mine] = await sql().query<{ value: string }>("SELECT value FROM sync_meta WHERE key = 'tabs'");
    const [theirs] = await sql().query<{ v: string }>("SELECT v FROM household WHERE k = 'tabs'");
    const rows = await sql().query<{ k: string; v: string }>('SELECT k, v FROM household_settings');
    return { tabs: syncedTabs(mine?.value ?? null, theirs?.v ?? null), rows: new Map(rows.map((r) => [r.k, r.v])) };
  } catch {
    return null;
  }
}

async function householdSettingOps(before: Settings, next: Settings): Promise<SqlOp[]> {
  if (sharedPart(before) === sharedPart(next)) return [];
  const ctx = await householdContext();
  if (!ctx) return [];
  return changedRows(before as unknown as Record<string, unknown>, next as unknown as Record<string, unknown>, ctx.tabs, ctx.rows).map(([k, v]) => ({
    sql: 'INSERT OR REPLACE INTO household_settings (k, v) VALUES (?, ?)',
    params: [k, v],
  }));
}

/**
 * 0.9.3: this device's settings brought in line with the household's rows (here only: nothing is
 * written to the household). After joining, sharing another tab, a restore, a reset, at start-up,
 * and on the web after fitting its shops. SyncEngine does the same as rows arrive; this covers
 * settings saved here meanwhile. True when they changed.
 */
export async function reapplyHouseholdSettings(): Promise<boolean> {
  const ctx = await householdContext();
  if (!ctx || !ctx.rows.size) return false;
  const s = structuredClone(await getSettings());
  if (!applyRows(s as unknown as Record<string, unknown>, [...ctx.rows].map(([k, v]) => ({ k, v })), ctx.tabs)) return false;
  await updateSettings(s, { local: true });
  return true;
}

/**
 * 0.9.14: a write to a table that's this phone's own record (spending.ts spend_log): not synced,
 * not undoable, and it doesn't make the screens look again (so a screen that notes ticks as it
 * draws doesn't go round in circles).
 */
export async function runSql(text: string, params: SqlValue[] = []): Promise<void> {
  await sql().run(text, params);
}

/** 0.9.3: a read-only query, for householdSettings.ts. */
export async function queryRows<T>(text: string, params: SqlValue[] = []): Promise<T[]> {
  return sql().query<T>(text, params);
}

/**
 * 0.9.0: "Reset settings" on the something-went-wrong screen. Only the settings go back to how a
 * new phone has them; items, lists, prices, cards and receipts stay. Restock still counts as set
 * up (so it opens on your things, not on its first screen), and keeps which setup steps are done.
 */
export async function resetSettings(): Promise<Settings> {
  let kept: Partial<Settings> = {};
  try {
    const [row] = await sql().query<{ value: string }>('SELECT value FROM kv WHERE key = ?', ['settings']);
    const old = checkSettings(row ? JSON.parse(row.value) : undefined);
    kept = { onboarded: old.onboarded, privacyAccepted: old.privacyAccepted, setup: old.setup };
  } catch {
    // The saved settings can't even be read: start from the defaults.
  }
  const next = checkSettings(kept);
  setExtrasShown(false);
  setCustomShops(next.customShops);
  setShopTabs(next.shopTabs);
  setCostcoState(costcoStateOf(next));
  await putKV('settings', next);
  lastSettings = next;
  applyCustomSections(next);
  // 0.9.3: the household's settings stay the household's.
  if (await reapplyHouseholdSettings().catch(() => false)) return getSettings();
  return next;
}

// ---------- seed ----------

export async function ensureDefaults(): Promise<void> {
  // Each tab gets its starting categories the first time (Pantry's on a new phone, Keg's and
  // Pharmacy's on the first open after updating).
  const have = await sql().query<{ section: string; c: number }>('SELECT section, COUNT(*) AS c FROM categories GROUP BY section');
  const ops: SqlOp[] = [];
  for (const section of SECTIONS) {
    if (have.some((h) => h.section === section && Number(h.c) > 0)) continue;
    // 0.10.7: a custom section (c1–c6) gets its category once it's made, not before.
    if (/^c\d$/.test(section) && !lastSettings?.sections?.[section as 'c1']) continue;
    const seeded = `categoriesSeeded:${section}`;
    if (section !== 'pantry' && (await getKV<boolean>(seeded))) continue;
    DEFAULT_SECTION_CATEGORIES[section].forEach((name, order) => ops.push(insertCategoryOp({ id: uid(), name, order, section })));
    if (section !== 'pantry') ops.push({ sql: 'INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)', params: [seeded, 'true'] });
  }
  if (ops.length) await write(ops);
}

// ---------- products ----------

const PRODUCT_COLS = {
  name: 'name',
  brand: 'brand',
  size: 'size',
  barcode: 'barcode',
  imageUrl: 'image_url',
  qty: 'qty',
  qtyUnit: 'qty_unit',
  inStock: 'in_stock',
  stockAt: 'stock_at',
  inStock2: 'in_stock_2',
};

export async function getProduct(id: string): Promise<Product | undefined> {
  const [r] = await sql().query('SELECT * FROM products WHERE id = ?', [id]);
  return r ? toProduct(r) : undefined;
}

export async function getProducts(ids: string[]): Promise<Product[]> {
  if (!ids.length) return [];
  const products = (await sql().query(`SELECT * FROM products WHERE id IN (${placeholders(ids.length)})`, ids)).map(toProduct);
  // 0.19.0: the shared price history is an extra: if its database can't answer, the products still come.
  return attachMarket(products).catch((e) => (noteQuiet('shared prices', e), products));
}

/** Adds shared price history to products that have it (see MarketSummary). */
async function attachMarket(products: Product[]): Promise<Product[]> {
  const keyed = products.filter((p) => p.storeProductId && p.chain !== 'other');
  if (!keyed.length) return products;
  const rows = await msql().query(
    `SELECT * FROM market WHERE store_product_id IN (${placeholders(keyed.length)})`,
    keyed.map((p) => p.storeProductId!),
  );
  if (!rows.length) return products;
  const byKey = new Map(rows.map((r) => [`${r.chain}:${r.store_product_id}`, r]));
  return products.map((p) => {
    const r = byKey.get(`${p.chain}:${p.storeProductId}`);
    if (!r) return p;
    const n = (v: unknown) => (v === null || v === undefined ? undefined : Number(v));
    return {
      ...p,
      market: {
        normal: Number(r.normal),
        sale: n(r.sale),
        saleShare: Number(r.sale_share),
        low: Number(r.low),
        cycleWeeks: n(r.cycle_weeks),
        latest: n(r.latest),
        days: Number(r.days),
        source: String(r.source),
        updatedAt: String(r.updated_at),
      },
    };
  });
}

/** How much shared price history is on the phone. */
export async function marketStatus(): Promise<{ count: number; updatedAt?: string; byChain: Record<string, number> }> {
  const rows = await msql().query<{ chain: string; n: number; u: string | null }>(
    'SELECT chain, COUNT(*) AS n, MAX(updated_at) AS u FROM market GROUP BY chain',
  );
  const byChain: Record<string, number> = {};
  let count = 0;
  let updatedAt: string | undefined;
  for (const r of rows) {
    byChain[r.chain] = Number(r.n);
    count += Number(r.n);
    if (r.u && (!updatedAt || r.u > updatedAt)) updatedAt = r.u;
  }
  return { count, updatedAt, byChain };
}

export async function clearMarket(): Promise<void> {
  if (marketDriver) await marketWrite([{ sql: 'DELETE FROM market' }]);
  else await write([{ sql: 'DELETE FROM market' }]);
}

export async function allProducts(): Promise<Product[]> {
  return (await sql().query('SELECT * FROM products')).map(toProduct);
}

export async function findProductByStore(chain: Chain, storeProductId: string): Promise<Product | undefined> {
  const [r] = await sql().query('SELECT * FROM products WHERE chain = ? AND store_product_id = ? LIMIT 1', [chain, storeProductId]);
  return r ? toProduct(r) : undefined;
}

export async function findProductByBarcode(barcode: string): Promise<Product | undefined> {
  const [r] = await sql().query('SELECT * FROM products WHERE barcode = ? LIMIT 1', [barcode]);
  return r ? toProduct(r) : undefined;
}

export async function addProduct(p: Product): Promise<void> {
  await write([insertProductOp(p)]);
}

export async function updateProduct(id: string, patch: Partial<Product>): Promise<void> {
  const op = updateOp('products', id, patch, PRODUCT_COLS);
  if (op) await write([op]);
}

// ---------- items (pantry groups) ----------

const GROUP_COLS = {
  name: 'name',
  categoryId: 'category_id',
  usualProductId: 'usual_product_id',
  sameProductIds: 'same_product_ids',
  altProductIds: 'alt_product_ids',
  alertPct: 'threshold_pct',
  alertLevel: 'alert_level',
  allowBulk: 'allow_bulk',
  allowMulti: 'allow_multi',
  section: 'section',
  targetPrice: 'target_price',
  anySize: 'any_size',
  notAt: 'not_at',
};

/** Product ids an item uses: yours, the same product at other shops, and alternatives. */
export function groupProductIds(g: Group): string[] {
  return [g.usualProductId, ...(g.sameProductIds ?? []), ...(g.altProductIds ?? [])].filter((x): x is string => !!x);
}

export async function getGroup(id: string): Promise<Group | undefined> {
  const [r] = await sql().query('SELECT * FROM items WHERE id = ?', [id]);
  return r ? toGroup(r) : undefined;
}

export async function allGroups(): Promise<Group[]> {
  return (await sql().query('SELECT * FROM items ORDER BY name COLLATE NOCASE')).map(toGroup);
}

export async function addGroup(g: Group): Promise<void> {
  await write([insertGroupOp(g)]);
}

export async function updateGroup(id: string, patch: Partial<Group>): Promise<void> {
  const op = updateOp('items', id, patch, GROUP_COLS);
  if (op) await write([op]);
}

/** Delete a pantry item and any of its products no other item uses. */
export async function deleteGroup(groupId: string): Promise<void> {
  const group = await getGroup(groupId);
  if (!group) return;
  const others = (await allGroups()).filter((g) => g.id !== groupId);
  const stillUsed = new Set(others.flatMap(groupProductIds));
  const orphans = groupProductIds(group).filter((id) => !stillUsed.has(id));
  const ops: SqlOp[] = [
    { sql: 'DELETE FROM items WHERE id = ?', params: [groupId] },
    { sql: 'UPDATE list_entries SET item_id = NULL WHERE item_id = ?', params: [groupId] },
    // 0.13.1: and how much of it there is at home (inventory.ts), so Undo brings that back too
    { sql: 'DELETE FROM household_settings WHERE k = ?', params: ['have:' + groupId] },
    // 0.20.3: and its place among what's added by itself (waitForSpecial.ts, weekly.ts)
    { sql: 'DELETE FROM household_settings WHERE k IN (?, ?, ?)', params: ['wait:' + groupId, 'weekly:' + groupId, 'weekly2:' + groupId] },
  ];
  if (orphans.length) {
    const ph = placeholders(orphans.length);
    ops.push({ sql: `DELETE FROM prices WHERE product_id IN (${ph})`, params: orphans });
    ops.push({ sql: `DELETE FROM products WHERE id IN (${ph})`, params: orphans });
  }
  await write(ops);
}

/** Remove one product from an item; delete it if nothing else uses it. */
export async function removeProductFromGroup(group: Group, productId: string): Promise<void> {
  let { usualProductId } = group;
  let same = group.sameProductIds.filter((x) => x !== productId);
  let alts = group.altProductIds.filter((x) => x !== productId);
  if (usualProductId === productId) {
    // The next pick becomes the usual one. One you'd only also take never does (0.8.9).
    usualProductId = same[0];
    same = same.filter((x) => x !== usualProductId);
  }
  const ops: SqlOp[] = [updateOp('items', group.id, { usualProductId, sameProductIds: same, altProductIds: alts }, GROUP_COLS)!];
  const usedElsewhere = (await allGroups()).some((g) => g.id !== group.id && groupProductIds(g).includes(productId));
  if (!usedElsewhere) {
    ops.push({ sql: 'DELETE FROM prices WHERE product_id = ?', params: [productId] });
    ops.push({ sql: 'DELETE FROM products WHERE id = ?', params: [productId] });
  }
  await write(ops);
}

// ---------- prices ----------

export async function addReading(r: Omit<PriceReading, 'id'>): Promise<void> {
  await write([insertReadingOp(r)]);
}

/**
 * 0.15.2: what a price check found, saved together in one write: the new prices, photos for products
 * that had none, and how far the check has got (checkProgress.ts). One write means the screens re-read
 * once for the lot, not once a product.
 */
export async function saveFindings(readings: Omit<PriceReading, 'id'>[], photos: { id: string; imageUrl: string }[] = [], note?: { key: string; value: unknown }): Promise<void> {
  const ops: SqlOp[] = [];
  if (note) ops.push({ sql: 'INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)', params: [note.key, JSON.stringify(note.value)] });
  for (const p of photos) {
    const op = updateOp('products', p.id, { imageUrl: p.imageUrl }, PRODUCT_COLS);
    if (op) ops.push(op);
  }
  for (const r of readings) ops.push(insertReadingOp(r));
  // 0.18.2: a price check's findings: only these products' history is read again (not everyone's).
  const was = pricesChangeCount();
  const kept = readCache.gen === was;
  await write(ops);
  if (kept && pricesChangeCount() === was + 1) {
    // What's kept stays, but these products are read again next time they're asked for.
    for (const r of readings) readCache.map.delete(r.productId);
    readCache.gen = pricesChangeCount();
  }
}

/** 0.9.6: takes one price out of the history (a price typed in by hand that was wrong). Used inside act() so it can be undone. */
export async function deleteReading(id: number): Promise<void> {
  await write([{ sql: 'DELETE FROM prices WHERE id = ?', params: [id] }]);
}

/** 0.9.6: saved products with any of these barcodes, to copy a missing size from the same product at another shop. */
export async function getProductsByBarcode(codes: string[]): Promise<Product[]> {
  const list = [...new Set(codes.filter(Boolean))];
  const out: Product[] = [];
  for (let i = 0; i < list.length; i += 400) {
    const part = list.slice(i, i + 400);
    out.push(...(await sql().query(`SELECT * FROM products WHERE barcode IN (${placeholders(part.length)})`, part)).map(toProduct));
  }
  return out;
}

async function readingsQuery(productIds: string[]): Promise<Map<string, PriceReading[]>> {
  const map = new Map<string, PriceReading[]>();
  for (let i = 0; i < productIds.length; i += 500) {
    const part = productIds.slice(i, i + 500);
    const rows = await sql().query(`SELECT * FROM prices WHERE product_id IN (${placeholders(part.length)}) ORDER BY date`, part);
    for (const row of rows) {
      const r = toReading(row);
      const arr = map.get(r.productId) ?? [];
      arr.push(r);
      map.set(r.productId, arr);
    }
  }
  return map;
}

/**
 * 0.18.2: the price history read so far, kept until it changes (live.ts pricesChangeCount). Every
 * screen asked for every product's history again at every change, a tick on the list included: on
 * an iPhone or iPad that's thousands of rows across to the app each time, while a price check runs.
 */
const readCache: { gen: number; map: Map<string, PriceReading[]> } = { gen: -1, map: new Map() };

export async function readingsFor(productIds: string[]): Promise<Map<string, PriceReading[]>> {
  const map = new Map<string, PriceReading[]>();
  if (!productIds.length) return map;
  const gen = pricesChangeCount();
  if (readCache.gen !== gen) {
    readCache.gen = gen;
    readCache.map = new Map();
  }
  const missing = [...new Set(productIds.filter((id) => !readCache.map.has(id)))];
  if (missing.length) {
    const got = await readingsQuery(missing);
    // Kept only if nothing changed while it was read.
    if (readCache.gen === gen && pricesChangeCount() === gen) for (const id of missing) readCache.map.set(id, got.get(id) ?? []);
    for (const id of missing) {
      const arr = got.get(id);
      if (arr?.length) map.set(id, arr.slice());
    }
  }
  for (const id of productIds) {
    if (map.has(id)) continue;
    const arr = readCache.map.get(id);
    if (arr?.length) map.set(id, arr.slice());
  }
  return map;
}

// ---------- shopping list ----------

const ENTRY_COLS = {
  text: 'text',
  groupId: 'item_id',
  chain: 'chain',
  categoryId: 'category_id',
  qty: 'qty',
  price: 'price',
  section: 'section',
  checked: 'checked',
};

export async function allListEntries(): Promise<ListEntry[]> {
  return (await sql().query('SELECT * FROM list_entries ORDER BY created_at')).map(toEntry);
}

export async function addListEntry(e: ListEntry): Promise<void> {
  await write([insertEntryOp(e)]);
}

/**
 * 0.9.0: a tick or a new amount also records when it changed (checked_at, qty_at), so when two
 * phones change the same line, sync keeps the newer tick and the newer amount separately.
 */
export function updateEntryOp(id: string, change: Partial<ListEntry>, now = Date.now()): SqlOp | undefined {
  const patch = listLineWithoutCostco(change); // 0.9.6 (review H1)
  const op = updateOp('list_entries', id, patch, ENTRY_COLS);
  if (!op) return undefined;
  const extra: string[] = [];
  if ('checked' in patch) extra.push('checked_at = ' + now);
  if ('qty' in patch) extra.push('qty_at = ' + now);
  if (!extra.length) return op;
  return { sql: op.sql.replace(' WHERE id = ?', `, ${extra.join(', ')} WHERE id = ?`), params: op.params };
}

export async function updateListEntry(id: string, patch: Partial<ListEntry>): Promise<void> {
  const op = updateEntryOp(id, patch);
  if (op) await write([op]);
}

/** Ticks several lines at once (with the time, as updateEntryOp). */
export const checkEntriesOp = (ids: string[], now = Date.now()): SqlOp => ({
  sql: `UPDATE list_entries SET checked = 1, checked_at = ? WHERE id IN (${placeholders(ids.length)})`,
  params: [now, ...ids],
});

/** 0.9.14: spending.ts notes the ticks before ticked lines come off the list (so they still count). */
let beforeListDelete: (() => Promise<void>) | undefined;
export function onBeforeListDelete(fn: typeof beforeListDelete): void {
  beforeListDelete = fn;
}

export async function deleteListEntries(ids: string[]): Promise<void> {
  if (!ids.length) return;
  await beforeListDelete?.().catch(() => undefined);
  await write([{ sql: `DELETE FROM list_entries WHERE id IN (${placeholders(ids.length)})`, params: ids }]);
}

export async function openEntryForGroup(groupId: string): Promise<boolean> {
  const [{ c }] = await sql().query<{ c: number }>('SELECT COUNT(*) AS c FROM list_entries WHERE item_id = ? AND checked = 0', [groupId]);
  return Number(c) > 0;
}

// ---------- receipts ----------

export async function allReceipts(): Promise<Receipt[]> {
  return (await sql().query('SELECT * FROM receipts ORDER BY scanned_at DESC')).map(toReceipt);
}

export async function getReceipt(id: string): Promise<Receipt | undefined> {
  return (await sql().query('SELECT * FROM receipts WHERE id = ?', [id])).map(toReceipt)[0];
}

export async function saveReceipt(r: Receipt): Promise<void> {
  await write([insertReceiptOp(r)]);
}

export async function deleteReceipts(ids: string[]): Promise<void> {
  if (ids.length) await write(ids.map((id) => ({ sql: 'DELETE FROM receipts WHERE id = ?', params: [id] })));
}

// ---------- loyalty cards ----------

export async function allCards(): Promise<LoyaltyCard[]> {
  // 0.20.2: not the gift cards a household shares, which ride in this table as "gift:<id>" rows (lib/giftShare.ts)
  return (await sql().query("SELECT * FROM cards WHERE id NOT LIKE 'gift:%' ORDER BY created_at")).map(toCard);
}

export async function addCard(c: LoyaltyCard): Promise<void> {
  await write([insertCardOp(c)]);
}

/** 0.14.0: a loyalty card's expiry date (YYYY-MM-DD), or undefined for none. */
export async function setCardExpiry(id: string, expiry: string | undefined): Promise<void> {
  const v = expiry && /^\d{4}-\d{2}-\d{2}$/.test(expiry) ? expiry : null;
  await write([{ sql: 'UPDATE cards SET expiry = ? WHERE id = ?', params: [v, id] }]);
}

export async function deleteCard(id: string): Promise<void> {
  await write([{ sql: 'DELETE FROM cards WHERE id = ?', params: [id] }]);
}

/** Chains whose member prices count, based on the loyalty cards added. */
export async function cardChains(): Promise<Set<Chain>> {
  const set = new Set<Chain>();
  for (const c of await allCards()) {
    // Flybuys also covers Liquorland; Everyday Rewards also covers BWS.
    if (c.program === 'flybuys') ['coles', 'liquorland', 'liquorlandwarehouse', 'liquorlandcellars'].forEach((x) => set.add(x as Chain));
    if (c.program === 'everyday') ['woolworths', 'bws'].forEach((x) => set.add(x as Chain));
  }
  return set;
}

// ---------- 0.9.6 (cards): gift cards (this phone only: never synced) ----------

const giftCardOp = (g: GiftCard): SqlOp => ({
  sql: 'INSERT OR REPLACE INTO gift_cards (id, data, used_up, created_at, updated_at) VALUES (?,?,?,?,?)',
  params: [g.id, JSON.stringify(g), g.usedUp ? 1 : 0, g.createdAt, g.updatedAt],
});

/** Every gift card, oldest first (an older database without the table: none). */
export async function allGiftCards(): Promise<GiftCard[]> {
  let rows: { data: string }[];
  try {
    rows = await sql().query<{ data: string }>('SELECT data FROM gift_cards ORDER BY created_at');
  } catch {
    return [];
  }
  const out: GiftCard[] = [];
  for (const r of rows) {
    try {
      const g = cleanGiftCard(JSON.parse(r.data));
      if (g) out.push(g);
    } catch {
      // A damaged row is passed over, never shown half-read.
    }
  }
  return out;
}

export async function saveGiftCard(g: GiftCard): Promise<void> {
  await write([giftCardOp(g)]);
}

export async function deleteGiftCard(id: string): Promise<void> {
  await write([{ sql: 'DELETE FROM gift_cards WHERE id = ?', params: [id] }]);
}

// ---------- categories ----------

export async function allCategories(): Promise<Category[]> {
  return (await sql().query('SELECT * FROM categories ORDER BY ord')).map(toCategory);
}

/** Adds a category at the end of its tab's. 0.11.3: answers its id (Add's "New category" picks it straight away). */
export async function addCategory(name: string, section: Section = 'pantry', id: string = uid()): Promise<string> {
  const [{ m }] = await sql().query<{ m: number | null }>('SELECT MAX(ord) AS m FROM categories');
  await write([insertCategoryOp({ id, name, order: (Number(m) || 0) + 1, section })]);
  return id;
}

export async function renameCategory(id: string, name: string): Promise<void> {
  await write([{ sql: 'UPDATE categories SET name = ? WHERE id = ?', params: [name, id] }]);
}

export async function swapCategories(a: Category, b: Category): Promise<void> {
  await write([
    { sql: 'UPDATE categories SET ord = ? WHERE id = ?', params: [b.order, a.id] },
    { sql: 'UPDATE categories SET ord = ? WHERE id = ?', params: [a.order, b.id] },
  ]);
}

export async function deleteCategory(id: string): Promise<void> {
  await write([
    { sql: 'DELETE FROM categories WHERE id = ?', params: [id] },
    { sql: 'UPDATE items SET category_id = NULL WHERE category_id = ?', params: [id] },
    { sql: 'UPDATE list_entries SET category_id = NULL WHERE category_id = ?', params: [id] },
  ]);
}

// ---------- history ----------

/**
 * Deletes prices older than the history setting. Each product's latest price is always kept,
 * and so is the sample items' made-up history. Returns how many prices were removed.
 * 0.9.2: not with a Restock server: the phone moves older prices there itself (ServerOffload.java)
 * and deletes its own copy only once the server has them, so nothing is deleted here.
 */
export async function pruneHistory(weeks: number, now = Date.now()): Promise<number> {
  // 0.9.0: only ever one of the real choices (1 to 12 months since 0.9.1). A nonsense number (from
  // a damaged setting) deletes nothing, rather than every price but the latest.
  if (!HISTORY_WEEKS.includes(weeks) || !Number.isFinite(now)) return 0;
  if (await serverKeepsHistory()) return 0;
  const cutoff = new Date(now - weeks * 7 * 86_400_000).toISOString();
  const where = `date < ? AND source <> 'demo' AND date < (SELECT MAX(q.date) FROM prices q WHERE q.product_id = prices.product_id)`;
  const [{ n }] = await sql().query<{ n: number }>(`SELECT COUNT(*) AS n FROM prices WHERE ${where}`, [cutoff]);
  // 0.19.0: 'noprices': only prices older than what's kept go, so what was just read of the history
  // still stands (it was read all over again after this, most days' first opening).
  if (Number(n) > 0) await write([{ sql: `DELETE FROM prices WHERE ${where}`, params: [cutoff] }], 'noprices');
  return Number(n);
}

/** 0.9.2: whether this phone uses a Restock server (it then keeps older prices there, see pruneHistory). */
export async function serverKeepsHistory(): Promise<boolean> {
  try {
    const [{ n }] = await sql().query<{ n: number }>(
      "SELECT COUNT(*) AS n FROM sync_meta WHERE key IN ('server_home', 'server_away') AND EXISTS (SELECT 1 FROM sync_meta WHERE key = 'server_dev_priv')",
    );
    return Number(n) > 0;
  } catch {
    return false;
  }
}

/**
 * 0.9.2: which of these receipt photos are kept on the Restock server rather than on this phone
 * (moved there because they're older than "Keep price history for").
 */
export async function photosOnServer(paths: string[]): Promise<string[]> {
  const real = paths.filter(isPhotoPath);
  if (!real.length) return [];
  try {
    const rows = await sql().query<{ key: string }>(
      `SELECT key FROM sync_meta WHERE key IN (${placeholders(real.length)})`,
      real.map((p) => 'photo_off:' + p),
    );
    return rows.map((r) => r.key.slice('photo_off:'.length));
  } catch {
    return [];
  }
}

/**
 * 0.9.1: how many prices this phone keeps and the date of the oldest (not counting the sample items'
 * made-up history), so the backup screens can say what's in a backup.
 */
export async function priceHistorySpan(): Promise<{ count: number; oldest?: string }> {
  const [row] = await sql().query<{ n: number; oldest: string | null }>(
    `SELECT COUNT(*) AS n, MIN(date) AS oldest FROM prices WHERE source <> 'demo'`,
  );
  return { count: Number(row?.n ?? 0), oldest: row?.oldest ?? undefined };
}

// ---------- bulk (sample data, backup) ----------

export async function runOps(ops: SqlOp[]): Promise<void> {
  await write(ops);
}

export interface Snapshot {
  products: Product[];
  groups: Group[];
  prices: PriceReading[];
  list: ListEntry[];
  cards: LoyaltyCard[];
  categories: Category[];
  kv: { key: string; value: unknown }[];
  /** Kept receipts (not in backups made before 0.6.0). Their photos travel separately, in the backup file. */
  receipts?: Receipt[];
  /**
   * 0.9.6 (cards): gift cards, with the "Cards" part (not in older backups). Their own key, so a
   * 0.9.5 phone restoring the file passes over them (it only reads the keys it knows).
   */
  giftCards?: GiftCard[];
}

export async function snapshot(): Promise<Snapshot> {
  // 0.15.2: how far this phone's price check has got isn't part of a backup (checkProgress.ts).
  const kvRows = await sql().query<{ key: string; value: string }>("SELECT key, value FROM kv WHERE key != 'checkProgress'");
  return {
    products: await allProducts(),
    groups: await allGroups(),
    prices: (await sql().query('SELECT * FROM prices ORDER BY id')).map(toReading),
    list: await allListEntries(),
    cards: await allCards(),
    categories: await allCategories(),
    kv: kvRows.map((r) => ({ key: r.key, value: JSON.parse(r.value) })),
    receipts: await allReceipts(),
    giftCards: await allGiftCards(),
  };
}

/**
 * An item from a backup. One from before 0.8.9 (it has no "Any size" setting) gets the same move to
 * Products I buy as an update does (picks.ts), so restoring an old backup gives the same results.
 */
function fromBackup(g: Group, s: Snapshot): Group {
  const full = { ...g, sameProductIds: g.sameProductIds ?? [], altProductIds: g.altProductIds ?? [] };
  if (g.anySize !== undefined) return full;
  const products = new Map(s.products.map((p) => [p.id, p]));
  return toPicks(
    full,
    (id) => products.get(id)?.chain,
    (id) => products.get(id),
  );
}

/**
 * 0.9.0: a receipt from a backup keeps only photo paths a receipt really has (receiptPaths.ts).
 * Any other path is left out, so a backup can't point Restock at another of its files.
 */
function withSafePhotos(r: Receipt): Receipt {
  const photo = isPhotoPath(r.photo) ? r.photo : undefined;
  const pages = Array.isArray(r.pages) ? r.pages.filter(isPhotoPath) : [];
  return { ...r, photo, pages: pages.length ? pages : undefined };
}

/** Which list a shopping list line is on: its item's tab, or the tab it was added from (List.tsx entrySection). */
const lineTab = (e: ListEntry, itemTabs: Map<string, Section>): ListSection =>
  (e.groupId ? itemTabs.get(e.groupId) : undefined) ?? (e.section ? asListSection(e.section) : 'pantry');

export async function restoreSnapshot(s: Snapshot): Promise<void> {
  resetWatcher?.(); // 0.9.5 (undo)
  // 0.9.0: this phone's automatic-backup password (never in a backup) and its app version stay.
  // 0.9.3: and its Home Assistant settings; which line is which item there starts afresh (the
  // next round pairs them by their words, so nothing is removed from either list).
  const here = new Map(
    (await sql().query<{ key: string; value: string }>('SELECT key, value FROM kv WHERE key IN (?, ?, ?)', ['settings', 'appVersion', HA_CONFIG])).map((r) => [
      r.key,
      r.value,
    ]),
  );
  const password = (() => {
    try {
      return (JSON.parse(here.get('settings') ?? '{}') as Partial<Settings>).autoBackup?.password;
    } catch {
      return undefined;
    }
  })();
  const kv = s.kv
    .filter((k) => k.key !== 'appVersion' && !LOCAL_ONLY_KV.includes(k.key))
    .map((k) => {
      if (k.key !== 'settings') return k;
      // 0.9.0: settings are checked on the way in (settingsCheck.ts).
      const checked = mergeSettings(k.value as Partial<Settings>);
      return { key: k.key, value: password ? { ...checked, autoBackup: { ...checked.autoBackup, password } } : checked };
    });
  if (here.has('appVersion')) kv.push({ key: 'appVersion', value: JSON.parse(here.get('appVersion')!) });
  if (here.has(HA_CONFIG)) kv.push({ key: HA_CONFIG, value: JSON.parse(here.get(HA_CONFIG)!) });
  // 0.9.6 (review L6): a backup with no gift cards in it (0.9.5 and older, or an automatic backup
  // without a password) leaves this phone's gift cards alone, as restoreParts does.
  const tables = ['prices', 'products', 'items', 'list_entries', 'cards', 'categories', 'kv', 'receipts', ...(Array.isArray(s.giftCards) ? ['gift_cards'] : [])];
  const ops: SqlOp[] = tables.map((t) => ({
    sql: `DELETE FROM ${t}`,
  }));
  (s.giftCards ?? []).map((g) => cleanGiftCard(g)).forEach((g) => g && ops.push(giftCardOp(g))); // 0.9.6 (cards)
  (s.receipts ?? []).forEach((r) => ops.push(insertReceiptOp(withSafePhotos(r))));
  s.products.forEach((p) => ops.push(insertProductOp(p)));
  s.groups.forEach((g) => ops.push(insertGroupOp(fromBackup(g, s))));
  s.prices.forEach((r) => ops.push(insertReadingOp(r)));
  s.list.forEach((e) => ops.push(insertEntryOp(e)));
  s.cards.forEach((c) => ops.push(insertCardOp(c)));
  s.categories.forEach((c) => ops.push(insertCategoryOp(c)));
  kv.forEach((k) => ops.push({ sql: 'INSERT INTO kv (key, value) VALUES (?, ?)', params: [k.key, JSON.stringify(k.value)] }));
  // 0.9.3: Home Assistant's pairing starts afresh (it isn't kept), even for a round under way now.
  resetHaPairing();
  await write(ops);
}

/** The parts of a backup that can be restored (or exported) on their own. */
export interface RestoreParts {
  /** Items, their products and price history, and categories, for the tabs in `sections`. */
  pantry: boolean;
  /** Which tabs' items (all three when not given). */
  sections?: Section[];
  /** The shopping lists. */
  list: boolean;
  cards: boolean;
  /** Settings and shops (and the app's other saved settings). */
  settings: boolean;
  /** Kept receipts (their details; photos are a separate choice when exporting). */
  receipts?: boolean;
  /**
   * Restoring only: your shops and stores (which shops, your branches, Keg and Pharmacy on or off,
   * shops you added). `settings` is then everything else: alerts, colours, price checks and so on.
   * Exporting always saves both under `settings`.
   */
  shops?: boolean;
  /** Restoring shops: only these tabs' shops are replaced (all three when not given). */
  shopSections?: Section[];
  /** 0.18.3: Connections (Restock server, Home Assistant), from a file that has them (backup.ts). */
  connections?: boolean;
  /**
   * 0.20.1: false leaves the beta features out (lib/extras.ts withoutExtras): no custom tabs, and no
   * shop besides Coles, Woolworths and Aldi. Not set: everything picked goes, as before.
   */
  extras?: boolean;
}

/** Settings that are about your shops. */
const SHOP_SETTINGS = ['stores', 'enabledChains', 'sections', 'shopTabs', 'hiddenTabs', 'customShops', 'adultConfirmed', 'area'] as const;
/** Settings that belong to this phone, never taken from a backup. */
const DEVICE_SETTINGS = [
  'onboarded',
  'privacyAccepted',
  'setup',
  'tour',
  'lastCheck',
  'lastBackupAt',
  'backupNudgeAt',
  'backupNudges',
  'demoLoaded',
  'marketData',
  // 0.9.0: whether you're signed in to a shop is about this phone's own sign-in, not the backup's.
  'accounts',
] as const;

/**
 * Settings after restoring part of a backup: the phone's own settings, with only the parts
 * picked taken from the backup. Things that belong to this phone (setup progress, the
 * downloaded receipt reader, the backup folder, the app icon actually showing) always stay.
 */
export function mergeRestoredSettings(
  current: Settings,
  incoming: Partial<Settings>,
  pick: { shops?: boolean; shopSections?: Section[]; other?: boolean },
): Settings {
  // 0.9.0: checked strictly, as it comes from a file (settingsCheck.ts).
  const from = mergeSettings(incoming, { strict: true });
  const out: Settings = { ...current };
  const shopKeys = new Set<string>(SHOP_SETTINGS);
  const deviceKeys = new Set<string>(DEVICE_SETTINGS);
  const o = out as unknown as Record<string, unknown>;
  const f = from as unknown as Record<string, unknown>;
  for (const k of Object.keys(f)) {
    if (deviceKeys.has(k) || shopKeys.has(k)) continue;
    if (pick.other) o[k] = f[k];
  }
  const tabs = pick.shops ? (pick.shopSections ?? SECTIONS) : [];
  if (tabs.length) Object.assign(out, mergeShopsFor(current, from, incoming, tabs));
  if (pick.other) {
    out.receipts = { ...from.receipts, installed: current.receipts.installed };
    out.recalls = { ...from.recalls, lastCheck: current.recalls.lastCheck };
    out.autoBackup = {
      ...from.autoBackup,
      folder: current.autoBackup.folder,
      folderName: current.autoBackup.folderName,
      lastAt: current.autoBackup.lastAt,
      lastError: undefined,
      // 0.9.0: the password is this phone's own (backups never have it).
      password: current.autoBackup.password,
    };
    if (!out.autoBackup.folder) out.autoBackup.enabled = false;
    out.look = { ...from.look, icon: current.look.icon };
  }
  // A restored part counts as set up.
  const done = new Set(current.setup.done);
  tabs.forEach((t) => done.add(t));
  if (pick.other) ['history', 'look', 'a11y', 'recalls'].forEach((t) => done.add(t));
  out.setup = { ...current.setup, done: [...done], skipped: current.setup.skipped.filter((t) => !done.has(t)) };
  return out;
}

/**
 * Shops from a backup for some tabs only: the other tabs' shops, branches and on/off switches
 * stay exactly as they are on this phone. A shop the backup picked without a branch keeps the
 * branch this phone already has for it.
 */
export function mergeShopsFor(current: Settings, from: Settings, incoming: Partial<Settings>, tabs: Section[]): Partial<Settings> {
  // 0.10.3: by the tab each shop is shared with (Baby and Pets shops go with Groceries).
  const tabOf = (c: string) => shareTab(shopDef(c)?.section ?? [...from.customShops, ...current.customShops].find((x) => x.id === c)?.section ?? 'pantry');
  const ours = (c: string) => tabs.includes(tabOf(c));
  const enabledChains = [...current.enabledChains.filter((c) => !ours(c)), ...from.enabledChains.filter((c) => ours(c))];
  const stores: Settings['stores'] = {};
  for (const [c, v] of Object.entries(current.stores)) if (!ours(c)) stores[c as keyof Settings['stores']] = v;
  for (const c of from.enabledChains.filter(ours)) {
    const key = c as keyof Settings['stores'];
    const theirs = from.stores[key];
    stores[key] = theirs && (theirs.primary || theirs.secondary) ? theirs : (current.stores[key] ?? theirs ?? {});
  }
  const sections = { ...current.sections };
  if (tabs.includes('keg')) sections.keg = from.sections.keg;
  if (tabs.includes('pharmacy')) sections.pharmacy = from.sections.pharmacy;
  // 0.10.3: Baby and Pets come back with Groceries (they're shared with it).
  if (tabs.includes('pantry')) {
    sections.baby = from.sections.baby;
    sections.pets = from.sections.pets;
  }
  const shopTabs: Partial<Record<string, Section[]>> = {};
  for (const [c, v] of Object.entries(current.shopTabs ?? {})) if (!ours(c) && v) shopTabs[c] = v;
  for (const [c, v] of Object.entries(from.shopTabs ?? {})) if (ours(c) && v) shopTabs[c] = v;
  const hiddenFrom = 'hiddenTabs' in incoming ? (from.hiddenTabs ?? []) : [];
  const hiddenTabs = [...(current.hiddenTabs ?? []).filter((t) => !tabs.includes(t)), ...hiddenFrom.filter((t) => tabs.includes(t))];
  return {
    enabledChains: [...new Set(enabledChains)],
    stores,
    sections,
    shopTabs: Object.keys(shopTabs).length ? shopTabs : undefined,
    hiddenTabs: hiddenTabs.length ? hiddenTabs : undefined,
    customShops: [...current.customShops.filter((x) => !tabs.includes(x.section)), ...from.customShops.filter((x) => tabs.includes(x.section))],
    adultConfirmed: tabs.includes('keg') ? current.adultConfirmed || from.adultConfirmed : current.adultConfirmed,
    // Your area (for "near me") only comes back if this phone hasn't got one.
    area: current.area ?? from.area,
  };
}

/**
 * A backup snapshot of just the parts picked. Leaving out price history keeps items and their
 * products but drops their saved prices (a much smaller file).
 */
export function pickSnapshot(s: Snapshot, parts: RestoreParts, opts: { prices?: boolean } = {}): Snapshot {
  const secs = parts.sections ?? SECTIONS;
  const groups = parts.pantry ? s.groups.filter((g) => secs.includes(g.section ?? 'pantry')) : [];
  const ids = new Set(groups.flatMap(groupProductIds));
  return {
    groups,
    products: s.products.filter((p) => ids.has(p.id)),
    prices: opts.prices === false ? [] : s.prices.filter((r) => ids.has(r.productId)),
    categories: parts.pantry ? s.categories.filter((c) => secs.includes(c.section ?? 'pantry')) : [],
    list: parts.list ? s.list : [],
    cards: parts.cards ? s.cards : [],
    kv: parts.settings ? s.kv : [],
    receipts: parts.receipts ? (s.receipts ?? []) : [],
    // 0.9.6 (cards): gift cards go with the Cards part.
    giftCards: parts.cards ? (s.giftCards ?? []) : [],
  };
}

/**
 * Restores only the parts picked, replacing those parts on this phone and leaving the rest as
 * it is. Items are replaced tab by tab: restoring Keg items leaves the Pantry alone. Shopping
 * list lines whose item isn't on the phone become plain lines.
 *
 * 0.9.0: shopping lists are replaced tab by tab too: the tabs the backup has lines for, and the
 * tabs whose items are being restored. Another tab's list stays as it is. `household` ("Restore
 * for the household"): loyalty cards are added from the backup (a card already here with the same
 * id is replaced) and no card is deleted, because the cards on a phone in a household can be other
 * people's, and deleting them here would delete them on their phones too.
 */
export async function restoreParts(
  s: Snapshot,
  parts: RestoreParts,
  renames: Map<string, string> = new Map(),
  opts: { household?: boolean; add?: boolean } = {},
): Promise<void> {
  // 0.14.0: "Add alongside what's here": nothing on this phone is replaced or removed (addParts).
  if (opts.add) return addParts(s, parts, renames);
  resetWatcher?.(); // 0.9.5 (undo)
  const ops: SqlOp[] = [];
  const before = await allGroups();
  if (parts.pantry) {
    const secs = parts.sections ?? SECTIONS;
    const incoming = s.groups.filter((g) => secs.includes(g.section ?? 'pantry'));
    const incomingIds = new Set(incoming.flatMap(groupProductIds));
    // Take out this phone's items on those tabs, with their products and prices.
    const existing = before.filter((g) => secs.includes(g.section ?? 'pantry'));
    const keepIds = new Set(before.filter((g) => !secs.includes(g.section ?? 'pantry')).flatMap(groupProductIds));
    const dropIds = [...new Set(existing.flatMap(groupProductIds))].filter((id) => !keepIds.has(id));
    for (const g of existing) ops.push({ sql: 'DELETE FROM items WHERE id = ?', params: [g.id] });
    for (const id of dropIds)
      ops.push({ sql: 'DELETE FROM prices WHERE product_id = ?', params: [id] }, { sql: 'DELETE FROM products WHERE id = ?', params: [id] });
    s.products.filter((p) => incomingIds.has(p.id)).forEach((p) => ops.push(insertProductOp(p, true)));
    incoming.forEach((g) =>
      ops.push(
        insertGroupOp(
          { ...fromBackup(g, s), name: renames.get(g.id) ?? g.name },
          true,
        ),
      ),
    );
    // Prices for products another tab still uses stay as they are, rather than doubling up.
    s.prices.filter((r) => incomingIds.has(r.productId) && !keepIds.has(r.productId)).forEach((r) => ops.push(insertReadingOp(r)));
    // Categories from the backup. First take out this phone's categories on those tabs that no
    // item or list line uses (a new phone's starting ones), or every category would be there twice.
    // Only for tabs the backup has categories for, so an old backup doesn't leave a tab with none.
    const cats = s.categories.filter((c) => secs.includes(c.section ?? 'pantry'));
    const catSecs = [...new Set(cats.map((c) => c.section ?? 'pantry'))];
    if (catSecs.length)
      ops.push({
        sql:
          `DELETE FROM categories WHERE section IN (${placeholders(catSecs.length)})` +
          ' AND id NOT IN (SELECT category_id FROM items WHERE category_id IS NOT NULL)' +
          ' AND id NOT IN (SELECT category_id FROM list_entries WHERE category_id IS NOT NULL)',
        params: catSecs,
      });
    cats.forEach((c) => ops.push({ ...insertCategoryOp(c), sql: insertCategoryOp(c).sql.replace('INSERT INTO', 'INSERT OR REPLACE INTO') }));
  }
  if (parts.list) {
    const secs = parts.pantry ? (parts.sections ?? SECTIONS) : [];
    // The items there will be afterwards: this phone's on tabs that aren't being restored, and the backup's on those that are.
    const items = [...before.filter((g) => !secs.includes(g.section ?? 'pantry')), ...s.groups.filter((g) => secs.includes(g.section ?? 'pantry'))];
    const groupIds = new Set(items.map((g) => g.id));
    const backupTabs = new Map(s.groups.map((g) => [g.id, asSection(g.section)]));
    const hereTabs = new Map(before.map((g) => [g.id, asSection(g.section)]));
    const tabs = new Set<ListSection>([...secs, ...s.list.map((e) => lineTab(e, backupTabs))]);
    // 0.9.5: General goes with the grocery list.
    if (tabs.has('pantry')) tabs.add('general');
    for (const e of await allListEntries()) if (tabs.has(lineTab(e, hereTabs))) ops.push({ sql: 'DELETE FROM list_entries WHERE id = ?', params: [e.id] });
    s.list.forEach((e) => {
      const keep = e.groupId && groupIds.has(e.groupId);
      const name = e.groupId ? (renames.get(e.groupId) ?? s.groups.find((g) => g.id === e.groupId)?.name ?? e.text) : e.text;
      // A line whose item doesn't come back keeps its tab, so it stays on the same list.
      const section = e.section ?? (e.groupId ? backupTabs.get(e.groupId) : undefined);
      ops.push(insertEntryOp(keep ? e : { ...e, groupId: undefined, text: name, section }, true));
    });
    // 0.9.3: Home Assistant pairs the list afresh by its words, so a restored list takes nothing off its list.
    ops.push({ sql: 'DELETE FROM kv WHERE key = ?', params: [HA_STATE] });
    ops.push({ sql: 'DELETE FROM kv WHERE key = ?', params: [HA_STATE_MORE] });
    resetHaPairing();
  }
  if (parts.cards) {
    if (!opts.household) ops.push({ sql: 'DELETE FROM cards' });
    s.cards.forEach((c) => ops.push(opts.household ? { ...insertCardOp(c), sql: insertCardOp(c).sql.replace('INSERT INTO', 'INSERT OR REPLACE INTO') } : insertCardOp(c)));
    // 0.9.6 (cards): gift cards are this phone's own (never synced): replaced, or for the household
    // (as with loyalty cards) added, one with the same id replaced, none removed. A backup from
    // before 0.9.6 has no gift cards part at all: the ones here stay.
    if (s.giftCards) {
      if (!opts.household) ops.push({ sql: 'DELETE FROM gift_cards' });
      s.giftCards.map((g) => cleanGiftCard(g)).forEach((g) => g && ops.push(giftCardOp(g)));
    }
  }
  if (parts.receipts) {
    ops.push({ sql: 'DELETE FROM receipts' });
    (s.receipts ?? []).forEach((r) => ops.push(insertReceiptOp(withSafePhotos(r))));
  }
  if (parts.settings || parts.shops) {
    // Only the settings picked change; nothing else saved on the phone is touched.
    const incoming = s.kv.find((k) => k.key === 'settings')?.value as Partial<Settings> | undefined;
    if (incoming) {
      const merged = mergeRestoredSettings(await getSettings(), incoming, {
        shops: parts.shops,
        shopSections: parts.shopSections,
        other: parts.settings,
      });
      ops.push({ sql: 'INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)', params: ['settings', JSON.stringify(merged)] });
    }
    if (parts.settings) {
      const dismissed = s.kv.find((k) => k.key === 'recallDismissed');
      if (dismissed)
        ops.push({ sql: 'INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)', params: [dismissed.key, JSON.stringify(dismissed.value)] });
    }
  }
  if (ops.length) await write(ops);
  // 0.9.3: restored shops and settings on a household's tabs give way to the household's.
  if (parts.settings || parts.shops) await reapplyHouseholdSettings().catch(() => false);
}

const sameName = (x: string) => x.trim().toLowerCase().replace(/\s+/g, ' ');

/** What addParts brought in and what it passed over, for the screen to say. */
interface AddCounts {
  added: { items: number; lines: number; cards: number; receipts: number };
  skipped: { items: number; lines: number; cards: number; receipts: number };
}
let lastAdd: AddCounts | undefined;
/** The counts from the last "Add alongside" (restoreParts with `add`). */
export const lastAddCounts = () => lastAdd;

/**
 * 0.14.0, Import data → "Add alongside what's here": the parts picked from a file are added to what
 * this phone has, and nothing here is replaced or removed. Anything with the same name as something
 * already here is skipped: an item (same name on the same tab), a list line (same words on the same
 * list), a loyalty card (same program and number), a receipt or gift card (the very same one). A
 * line for an item that was skipped is joined to this phone's item of that name. Settings and shops
 * are never changed this way: this phone keeps its own.
 */
async function addParts(s: Snapshot, parts: RestoreParts, renames: Map<string, string>): Promise<void> {
  resetWatcher?.();
  const ops: SqlOp[] = [];
  const counts: AddCounts = { added: { items: 0, lines: 0, cards: 0, receipts: 0 }, skipped: { items: 0, lines: 0, cards: 0, receipts: 0 } };
  const before = await allGroups();
  const tabOf = (g: { section?: string }) => g.section ?? 'pantry';
  // An item in the file that's skipped: which of this phone's items it is.
  const sameAs = new Map<string, string>();
  const addedGroups = new Set<string>();
  const secs = parts.pantry ? (parts.sections ?? SECTIONS) : [];
  if (parts.pantry) {
    const hereById = new Set(before.map((g) => g.id));
    const hereByName = new Map(before.map((g) => [`${tabOf(g)}|${sameName(g.name)}`, g.id]));
    const cats = await allCategories();
    const catById = new Set(cats.map((c) => c.id));
    const catByName = new Map(cats.map((c) => [`${c.section ?? 'pantry'}|${sameName(c.name)}`, c.id]));
    // The file's categories on those tabs: one with a name already here is that one; the rest are added.
    const catIs = new Map<string, string>();
    for (const c of s.categories.filter((x) => secs.includes((x.section ?? 'pantry') as Section))) {
      const here = catById.has(c.id) ? c.id : catByName.get(`${c.section ?? 'pantry'}|${sameName(c.name)}`);
      if (here) catIs.set(c.id, here);
      else {
        ops.push(insertCategoryOp(c));
        catIs.set(c.id, c.id);
        catByName.set(`${c.section ?? 'pantry'}|${sameName(c.name)}`, c.id);
      }
    }
    const haveProducts = new Set((await allProducts()).map((p) => p.id));
    const newProducts = new Set<string>();
    for (const g of s.groups.filter((x) => secs.includes(tabOf(x) as Section))) {
      const name = renames.get(g.id) ?? g.name;
      const here = hereById.has(g.id) ? g.id : (hereByName.get(`${tabOf(g)}|${sameName(name)}`) ?? hereByName.get(`${tabOf(g)}|${sameName(g.name)}`));
      if (here) {
        sameAs.set(g.id, here);
        counts.skipped.items++;
        continue;
      }
      for (const id of groupProductIds(g)) if (!haveProducts.has(id)) newProducts.add(id);
      const full = fromBackup(g, s);
      ops.push(insertGroupOp({ ...full, name, categoryId: full.categoryId ? (catIs.get(full.categoryId) ?? undefined) : undefined }));
      hereByName.set(`${tabOf(g)}|${sameName(name)}`, g.id);
      addedGroups.add(g.id);
      counts.added.items++;
    }
    s.products.filter((p) => newProducts.has(p.id)).forEach((p) => ops.push(insertProductOp(p)));
    // Prices only for products that are new here, so nothing is there twice.
    s.prices.filter((r) => newProducts.has(r.productId)).forEach((r) => ops.push(insertReadingOp(r)));
  }
  if (parts.list) {
    const backupTabs = new Map(s.groups.map((g) => [g.id, asSection(g.section)]));
    const hereTabs = new Map(before.map((g) => [g.id, asSection(g.section)]));
    const hereNames = new Map(before.map((g) => [g.id, g.name]));
    const wordsOf = (e: ListEntry, names: Map<string, string>) => sameName((e.groupId ? names.get(e.groupId) : undefined) ?? e.text ?? '');
    const here = await allListEntries();
    const hereIds = new Set(here.map((e) => e.id));
    const have = new Set(here.map((e) => `${lineTab(e, hereTabs)}|${wordsOf(e, hereNames)}`));
    const fileNames = new Map(s.groups.map((g) => [g.id, renames.get(g.id) ?? g.name]));
    for (const e of s.list) {
      const tab = lineTab(e, backupTabs);
      const key = `${tab}|${wordsOf(e, fileNames)}`;
      if (hereIds.has(e.id) || have.has(key)) {
        counts.skipped.lines++;
        continue;
      }
      have.add(key);
      // Its item came in with it, is one this phone already has, or didn't come: then it's a line of plain words.
      const group = e.groupId ? (addedGroups.has(e.groupId) ? e.groupId : sameAs.get(e.groupId)) : undefined;
      const text = e.groupId ? (fileNames.get(e.groupId) ?? e.text) : e.text;
      const section = e.section ?? (e.groupId ? backupTabs.get(e.groupId) : undefined);
      ops.push(insertEntryOp(group ? { ...e, groupId: group } : { ...e, groupId: undefined, text, section }));
      counts.added.lines++;
    }
  }
  if (parts.cards) {
    const here = await allCards();
    const ids = new Set(here.map((c) => c.id));
    const same = new Set(here.map((c) => `${c.program}|${String(c.number).replace(/\s+/g, '')}`));
    for (const c of s.cards) {
      const key = `${c.program}|${String(c.number).replace(/\s+/g, '')}`;
      if (ids.has(c.id) || same.has(key)) {
        counts.skipped.cards++;
        continue;
      }
      same.add(key);
      ops.push(insertCardOp(c));
      counts.added.cards++;
    }
    if (s.giftCards) {
      const gifts = new Set((await allGiftCards()).map((g) => g.id));
      for (const raw of s.giftCards) {
        const g = cleanGiftCard(raw);
        if (!g) continue;
        if (gifts.has(g.id)) counts.skipped.cards++;
        else {
          ops.push(giftCardOp(g));
          counts.added.cards++;
        }
      }
    }
  }
  if (parts.receipts) {
    const ids = new Set((await allReceipts()).map((r) => r.id));
    for (const r of s.receipts ?? []) {
      if (ids.has(r.id)) counts.skipped.receipts++;
      else {
        ops.push(insertReceiptOp(withSafePhotos(r)));
        counts.added.receipts++;
      }
    }
  }
  lastAdd = counts;
  if (ops.length) await write(ops);
}

/** Read the same tables the Android worker writes (used after a background check). */
export function refresh(): void {
  changed();
}

/** 0.20.0: how to delete the database file outright (set where that's possible: the iPhone and iPad app), and start again. */
let eraseFile: (() => Promise<boolean>) | undefined;
let restartApp: () => void = () => globalThis.location?.reload();
export function setEraseFile(fn: (() => Promise<boolean>) | undefined, restart?: () => void): void {
  eraseFile = fn;
  if (restart) restartApp = restart;
}
/** What the app keeps outside the database. */
function clearKept(): void {
  lastSettings = undefined;
  for (const store of ['localStorage', 'sessionStorage'] as const) {
    try {
      globalThis[store]?.clear();
    } catch {
      // Not available here, or blocked.
    }
  }
}

/**
 * "Erase everything and start fresh" (0.8.2): every table emptied, so Restock opens on its first
 * screen again. Nothing is noted for sync (the household was left first), and this phone gets a
 * new sync identity.
 */
export async function eraseEverything(): Promise<void> {
  resetWatcher?.(); // 0.9.5 (undo)
  const tables = await sql().query<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT IN ('sync_meta')",
  );
  const ops: SqlOp[] = [{ sql: "INSERT OR REPLACE INTO sync_meta (key, value) VALUES ('applying', '1')" }];
  for (const t of tables) ops.push({ sql: `DELETE FROM "${t.name}"` });
  ops.push({ sql: 'DELETE FROM sync_meta' });
  ops.push({ sql: "INSERT INTO sync_meta (key, value) VALUES ('device', lower(hex(randomblob(8))))" });
  resetHaPairing();
  try {
    await sql().batch(ops);
  } catch (e) {
    // 0.20.0: on a damaged file even emptying it fails (it did, on the iPhone this was written for):
    // the file itself is deleted instead, where the app can (ios/nativeDb.ts), and Restock starts again.
    if (!eraseFile || !(await eraseFile().catch(() => false))) throw e;
    clearKept();
    restartApp();
    return;
  }
  // 0.9.0: and what the app keeps outside the database: the settings it remembers, and the
  // browser storage it uses for small things (recent searches, the Pantry's sort, the deal shops
  // on Home). Shop sign-ins, cookies and exported files are cleared on the Android side (eraseNative).
  lastSettings = undefined;
  setCustomShops([]);
  setShopTabs(undefined);
  setCostcoState(undefined);
  for (const store of ['localStorage', 'sessionStorage'] as const) {
    try {
      globalThis[store]?.clear();
    } catch {
      // Not available here (tests), or blocked: nothing kept there.
    }
  }
  changed();
}
