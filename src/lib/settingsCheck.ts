import { CHECK_INTERVALS, DEFAULT_SETTINGS, HISTORY_WEEKS, keepDays, keepWeeks, type HomeArea, type Settings, type ShopAccount, type StoreChoice } from '../types';
import { CUSTOM_SECTIONS, MADE_SECTIONS, SECTIONS, checkCustomDef, isLocalOnlyShop, shopDef, type CustomDef, type CustomShop, type MadeSection, type Section, type StoreChain } from '../shops';
import { isCheckTime } from './checkSchedule';
import { ICON_COLOURS } from './looks';
import { asHttps, searchOnSite } from './site';
import { ONLINE_ONLY_SHOPS } from './onlineOnly';

// 0.9.0: checking settings before Restock uses them. Settings can come from this phone's own
// database, a backup file, or another phone in the household, and any of those can hold something
// odd (an older version's shape, a damaged file, or a file someone made up). Every setting is
// checked against what it can be: the wrong kind of value gets the default, a choice has to be one
// of the real choices, numbers are kept within sensible limits, and lists have to be lists.
// Anything Restock doesn't know about is left out. Nothing here touches the database.

/** Keep receipts for 1, 2, 3, 6 or 12 months, or until deleted (0). The choices in Receipts. */
export const KEEP_MONTHS = [1, 2, 3, 6, 12, 0];

/** Text size choices run from normal (1) to largest (1.5), in Accessibility. */
const TEXT_MIN = 1;
const TEXT_MAX = 1.5;

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const obj = (v: unknown): Obj => (isObj(v) ? v : {});
const bool = (v: unknown, d: boolean): boolean => (typeof v === 'boolean' ? v : d);
const maybeBool = (v: unknown): boolean | undefined => (typeof v === 'boolean' ? v : undefined);
/** Some text, or undefined when it's empty, not text, or longer than `max` (cut text would be wrong text). */
const text = (v: unknown, max = 200): string | undefined => (typeof v === 'string' && v.trim() && v.length <= max ? v : undefined);
/** A name: trimmed and cut to length. */
const name = (v: unknown, max: number): string | undefined => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);
const oneOf = <T>(v: unknown, list: readonly T[], d: T): T => (list.includes(v as T) ? (v as T) : d);
const maybeOneOf = <T>(v: unknown, list: readonly T[]): T | undefined => (list.includes(v as T) ? (v as T) : undefined);
/** A number kept between `min` and `max` (rounded when it must be whole); anything else is `d`. */
const number = (v: unknown, d: number, min: number, max: number, whole = false): number => {
  if (typeof v !== 'number' || !Number.isFinite(v)) return d;
  return Math.min(max, Math.max(min, whole ? Math.round(v) : v));
};
/** A day of the week, 0 (Sunday) to 6 (Saturday). */
const weekday = (v: unknown, d: number): number => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 6 ? v : d);
/** A date and time Restock wrote (an ISO date). */
const when = (v: unknown): string | undefined => (typeof v === 'string' && v.length <= 40 && !Number.isNaN(Date.parse(v)) ? v : undefined);
/** A list of short texts, without repeats. */
const words = (v: unknown, d: string[], max = 300): string[] =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x.length <= 100))].slice(0, max) : d;
/** A list of tabs, or undefined when there are none. */
const tabs = (v: unknown): Section[] | undefined => {
  if (!Array.isArray(v)) return undefined;
  const t = SECTIONS.filter((s) => v.includes(s));
  return t.length ? t : undefined;
};
const HEX = /^#[0-9a-f]{6}$/i;
const colour = (v: unknown): string | undefined => (typeof v === 'string' && HEX.test(v) ? v : undefined);
/** "07:30" (Android's time picker can add seconds). */
const TIME = /^([01]?\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;
const CUSTOM_ID = /^custom-[A-Za-z0-9_-]{1,40}$/;
const ICONS = [...ICON_COLOURS.map((c) => c.id), 'match'];

/** Drops keys whose value is undefined, so the saved settings stay tidy. */
function compact<T extends object>(o: T): T {
  const r = o as Obj;
  for (const k of Object.keys(r)) if (r[k] === undefined) delete r[k];
  return o;
}

/** An address that parses as a web address (http is allowed here: a home server may not have https). */
function webAddress(v: unknown): string | undefined {
  const t = text(v, 500);
  if (!t) return undefined;
  try {
    return /^https?:$/.test(new URL(t).protocol) ? t : undefined;
  } catch {
    return undefined;
  }
}

/**
 * A shop the person added, or undefined if it can't be used. Its website has to be a proper web
 * address (an http one is moved to https), and its search page, if it has one, has to be on the
 * same site with {q} where the words go. `strict` (backups and households): a shop whose search
 * page is anywhere else is left out altogether. Otherwise (this phone's own shops) only that
 * search page is dropped, and Restock finds the search page on the shop's own site again.
 */
/** 0.20.3: the big shop's plan, when it's one (lib/weekly.ts). */
function bigShopOf(v: unknown): { day: number; every: 1 | 2 | 3 | 4; from: string } | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const { day, every, from } = v as { day?: unknown; every?: unknown; from?: unknown };
  if (typeof day !== 'number' || !Number.isInteger(day) || day < 0 || day > 6) return undefined;
  if (every !== 1 && every !== 2 && every !== 3 && every !== 4) return undefined;
  if (typeof from !== 'string' || Number.isNaN(Date.parse(from))) return undefined;
  return { day, every, from };
}

export function checkCustomShop(v: unknown, strict = false): CustomShop | undefined {
  if (!isObj(v)) return undefined;
  const id = typeof v.id === 'string' && CUSTOM_ID.test(v.id) ? (v.id as CustomShop['id']) : undefined;
  const shopName = name(v.name, 80);
  const site = asHttps(typeof v.website === 'string' ? v.website : undefined);
  const section = maybeOneOf(v.section, SECTIONS);
  if (!id || !shopName || !site || !section) return undefined;
  // 0.21.1: a shop is a website with a name, never a number or something on the home network (a shop
  // added on one phone is searched by every phone in the household).
  if (/^[\d.]+$/.test(site.hostname) || /\.(local|lan|home|internal|localhost)$/i.test(site.hostname)) return undefined;
  const raw = String(v.website).trim();
  const website = /^https:\/\//i.test(raw) ? raw : /^http:\/\//i.test(raw) ? raw.replace(/^http:/i, 'https:') : site.origin;
  const typed = typeof v.search === 'string' && v.search.trim() ? v.search : undefined;
  const search = typed ? searchOnSite(typed, website) : undefined;
  if (typed && !search && strict) return undefined;
  return compact({ id, name: shopName, website, section, search, createdAt: text(v.createdAt, 40) ?? '' });
}

const STORE_FIELDS = ['primary', 'secondary', 'storeId', 'primaryMap', 'branchStoreNo', 'branchStoreNo2', 'secondaryMap', 'householdBranch', 'householdStoreNo'] as const;

function storeChoiceOf(v: unknown): StoreChoice {
  const o = obj(v);
  const out: StoreChoice = {};
  for (const k of STORE_FIELDS) {
    const t = text(o[k], 160);
    if (t) out[k] = t;
  }
  return out;
}

function accountOf(v: unknown): ShopAccount | undefined {
  if (!isObj(v) || typeof v.signedIn !== 'boolean') return undefined;
  return compact({ signedIn: v.signedIn, storeId: text(v.storeId, 40), storeName: text(v.storeName, 160), checkedAt: when(v.checkedAt) });
}

function areaOf(v: unknown): HomeArea | undefined {
  if (!isObj(v)) return undefined;
  const { lat, lon } = v;
  if (typeof lat !== 'number' || typeof lon !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lon)) return undefined;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return undefined;
  return { label: name(v.label, 120) ?? 'Your area', lat, lon };
}

/**
 * Settings Restock can use, from whatever was saved or sent. See the top of this file. `strict`
 * is for settings from a backup or another phone (see checkCustomShop).
 */
export function checkSettings(raw: unknown, opts: { strict?: boolean } = {}): Settings {
  const s = obj(raw);
  const D = DEFAULT_SETTINGS;

  const customShops: CustomShop[] = [];
  if (Array.isArray(s.customShops))
    for (const x of s.customShops) {
      const c = checkCustomShop(x, opts.strict);
      if (c && !customShops.some((m) => m.id === c.id)) customShops.push(c);
    }
  const customIds = new Set<string>(customShops.map((c) => c.id));
  const isShop = (c: unknown): c is StoreChain => typeof c === 'string' && ((!!shopDef(c) && !isLocalOnlyShop(c)) || customIds.has(c));

  const stores: Settings['stores'] = {};
  for (const c of Object.keys(D.stores) as StoreChain[]) stores[c] = {};
  if (isObj(s.stores)) for (const [k, v] of Object.entries(s.stores)) if (isShop(k) && isObj(v)) stores[k] = storeChoiceOf(v);

  const sec = obj(s.sections);
  const a = obj(s.alerts);
  const sy = obj(s.sync);
  const lk = obj(s.look);
  const ax = obj(s.a11y);
  const su = obj(s.setup);
  const tr = obj(s.tour);
  const rc = obj(s.receipts);
  const rl = obj(s.recalls);
  const ab = obj(s.autoBackup);
  const w = obj(s.widgets);
  const md = obj(s.marketData);
  const weeks = keepWeeks(typeof s.historyWeeks === 'number' && HISTORY_WEEKS.includes(s.historyWeeks) ? s.historyWeeks : D.historyWeeks);
  const acc = obj(s.accounts);
  const accounts = isObj(s.accounts) ? compact({ woolworths: accountOf(acc.woolworths), coles: accountOf(acc.coles), costco: accountOf(acc.costco) }) : undefined;

  return compact<Settings>({
    onboarded: bool(s.onboarded, D.onboarded),
    // 0.12.0: only ever false (a new phone, until its first search asks where you shop) or true
    shopsAsked: maybeBool(s.shopsAsked),
    stores,
    // 0.9.7: Costco switched on in 0.9.6's own setting becomes one of the picked shops.
    enabledChains: (() => {
      const picked = Array.isArray(s.enabledChains) ? [...new Set(s.enabledChains.filter(isShop))] : [...D.enabledChains];
      const was = obj(s.costco);
      if (bool(was.on, false) && !!when(was.acceptedAt) && !picked.includes('costco')) picked.push('costco');
      return picked;
    })(),
    // 0.20.0: only written once a shop's switch is on.
    onlineSpecials: Array.isArray(s.onlineSpecials) && s.onlineSpecials.some((c) => ONLINE_ONLY_SHOPS.includes(c as never)) ? [...new Set(s.onlineSpecials.filter((c): c is StoreChain => ONLINE_ONLY_SHOPS.includes(c as never)))] : undefined,
    sections: {
      keg: bool(sec.keg, D.sections.keg),
      pharmacy: bool(sec.pharmacy, D.sections.pharmacy),
      // 0.10.3 (beta): only written once switched on. 0.10.7: the same for every custom section.
      ...Object.fromEntries(CUSTOM_SECTIONS.filter((c) => sec[c] === true).map((c) => [c, true])),
    },
    // 0.10.7: each custom section's name, colour and icon
    customSections: (() => {
      const cs = obj(s.customSections);
      const out = Object.fromEntries(
        MADE_SECTIONS.map((c) => [c, checkCustomDef(cs[c])] as const).filter((x): x is readonly [MadeSection, CustomDef] => !!x[1]),
      );
      return Object.keys(out).length ? out : undefined;
    })(),
    // 0.13.0: no tab is hidden any more (Bottle shop and Chemist had a "Show in More" switch; a tab you don't want is deleted, as any other)
    hiddenTabs: undefined,
    // 0.10.3: the tabs a shop is in, when it isn't just its own (shops known here, at least one tab).
    shopTabs: (() => {
      if (!isObj(s.shopTabs)) return undefined;
      const out: Partial<Record<string, Section[]>> = {};
      for (const [k, v] of Object.entries(s.shopTabs)) {
        const t = tabs(v);
        if (isShop(k) && t) out[k] = t;
      }
      return Object.keys(out).length ? out : undefined;
    })(),
    customShops,
    adultConfirmed: maybeBool(s.adultConfirmed),
    alerts: {
      catalogueDay: bool(a.catalogueDay, D.alerts.catalogueDay),
      catalogueWeekday: weekday(a.catalogueWeekday, D.alerts.catalogueWeekday),
      daily: bool(a.daily, D.alerts.daily),
      dailyTime: typeof a.dailyTime === 'string' && TIME.test(a.dailyTime) ? a.dailyTime : D.alerts.dailyTime,
      greatDeals: bool(a.greatDeals, D.alerts.greatDeals),
      monthly: bool(a.monthly, D.alerts.monthly),
      stockUp: bool(a.stockUp, D.alerts.stockUp),
      stockUpTips: bool(a.stockUpTips, D.alerts.stockUpTips),
      ...(typeof a.phones === 'boolean' ? { phones: a.phones } : {}),
    },
    sync: compact({
      mode: oneOf(sy.mode, ['device', 'server'] as const, D.sync.mode),
      serverUrl: webAddress(sy.serverUrl),
      schedule: oneOf(sy.schedule, ['background', 'daily', 'weekly'] as const, D.sync.schedule),
      weekday: weekday(sy.weekday, D.sync.weekday),
      backgroundActivity: bool(sy.backgroundActivity, D.sync.backgroundActivity),
    }),
    household: { name: name(obj(s.household).name, 80) ?? D.household.name },
    sharePrices: oneOf(s.sharePrices, ['unasked', 'yes', 'no'] as const, D.sharePrices),
    ...(isObj(s.beta) ? { beta: { enabled: bool(s.beta.enabled, false) } } : {}),
    // 0.20.1: what Extra shops and tabs put away while it's off (lib/extras.ts), checked like the settings it came from
    ...(() => {
      if (!isObj(s.betaKept)) return {};
      const k = s.betaKept;
      const shops: CustomShop[] = [];
      if (Array.isArray(k.customShops))
        for (const x of k.customShops) {
          const c = checkCustomShop(x, opts.strict);
          if (c && !shops.some((m) => m.id === c.id)) shops.push(c);
        }
      const chains = Array.isArray(k.enabledChains)
        ? [...new Set(k.enabledChains.filter((c): c is StoreChain => typeof c === 'string' && ((!!shopDef(c) && !isLocalOnlyShop(c)) || shops.some((m) => m.id === c))))]
        : [];
      const ks = obj(k.sections);
      const sections = Object.fromEntries(MADE_SECTIONS.filter((c) => ks[c] === true).map((c) => [c, true]));
      return chains.length || shops.length || Object.keys(sections).length ? { betaKept: { enabledChains: chains, sections, customShops: shops } } : {};
    })(),
    ...(isObj(s.yourData) ? { yourData: { server: bool(s.yourData.server, true) } } : {}),
    ...(isObj(s.shopSort) && ['aisle', 'category', 'az'].includes(s.shopSort.by as string)
      ? { shopSort: { by: s.shopSort.by as 'aisle' | 'category' | 'az', ...(s.shopSort.down === true ? { down: true } : {}) } }
      : {}),
    defaultThresholdPct: number(s.defaultThresholdPct, D.defaultThresholdPct, 1, 90),
    checkIntervalHours: oneOf(s.checkIntervalHours, CHECK_INTERVALS, D.checkIntervalHours),
    // 0.9.14: 8 weeks, 6 months or 12 months (1 and 3 months become the next one up).
    historyWeeks: weeks,
    // 0.11.0: only one of the real choices; anything else follows the price history
    ...(typeof s.searchKeepWeeks === 'number' && [8, 26, 39, 52].includes(s.searchKeepWeeks) ? { searchKeepWeeks: s.searchKeepWeeks } : {}),
    checkWeekday: weekday(s.checkWeekday, D.checkWeekday),
    // 0.9.6: HH:MM; anything else is 5:00 am. A 0.9.5 phone's file has none, which is the same.
    checkTime: isCheckTime(s.checkTime) ? s.checkTime : D.checkTime,
    // 0.11.0: checks run on set days (Wednesday and Saturday at 4:00 am until changed). 0.20.1: the
    // one-time move of a phone from 0.10.x went (versions before 0.14.0 aren't updated from any more).
    checkDays: Array.isArray(s.checkDays) ? [...new Set((s.checkDays as unknown[]).filter((d): d is number => Number.isInteger(d) && (d as number) >= 0 && (d as number) <= 6))].sort((a, b) => a - b) : [3, 6],
    ...(s.checkCustom === true ? { checkCustom: true } : {}),
    connection: oneOf(s.connection, ['auto', 'browser'] as const, D.connection),
    localPrices: maybeBool(s.localPrices),
    accounts: accounts && Object.keys(accounts).length ? accounts : undefined,
    // 0.9.6: Costco is on only when the person read the notice and turned it on (acceptedAt is the proof): a
    // file or phone that says "on" without it leaves it off.
    costco: isObj(s.costco)
      ? compact({
          on: bool(obj(s.costco).on, false) && !!when(obj(s.costco).acceptedAt),
          buyOnline: maybeBool(obj(s.costco).buyOnline),
          acceptedAt: when(obj(s.costco).acceptedAt),
          // 0.9.6 (review L1): item ids, at most 2,000 short ones.
          notAt: Array.isArray(obj(s.costco).notAt)
            ? [...new Set((obj(s.costco).notAt as unknown[]).filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 100))].slice(0, 2000)
            : undefined,
        })
      : undefined,
    theme: oneOf(s.theme, ['system', 'light', 'dark'] as const, D.theme),
    listCompare: oneOf(s.listCompare, ['unit', 'price'] as const, D.listCompare),
    ...(s.shareGiftCards === true ? { shareGiftCards: true } : {}),
    ...(bigShopOf(s.bigShop) ? { bigShop: bigShopOf(s.bigShop) } : {}),
    ...(s.bigShop2 && bigShopOf({ ...s.bigShop2, day: 0 }) ? { bigShop2: { every: bigShopOf({ ...s.bigShop2, day: 0 })!.every, from: bigShopOf({ ...s.bigShop2, day: 0 })!.from } } : {}),
    // 0.20.3: only written when turned off
    ...(s.shareWaiting === false ? { shareWaiting: false } : {}),
    ...(s.cheaperAsk === false ? { cheaperAsk: false } : {}),
    // 0.20.1: only written when turned off
    ...(s.listAutoClear === false ? { listAutoClear: false } : {}),
    shopAroundMin: number(s.shopAroundMin, D.shopAroundMin, 0, 1000),
    productOrder: maybeOneOf(s.productOrder, ['size', 'cheapest', 'name'] as const),
    otherContainerSizes: bool(s.otherContainerSizes, D.otherContainerSizes),
    updates: isObj(s.updates)
      ? compact({
          notify: bool(s.updates.notify, false),
          lastCheck: when(s.updates.lastCheck),
          told: text(s.updates.told, 40),
          everyDays: s.updates.everyDays === 7 ? 7 : undefined,
        })
      : D.updates,
    privacyAccepted: text(s.privacyAccepted, 60),
    seenHints: words(s.seenHints, [...D.seenHints]),
    seenTabOffers: tabs(s.seenTabOffers),
    lastBackupAt: when(s.lastBackupAt),
    backupNudgeAt: when(s.backupNudgeAt),
    backupNudges: typeof s.backupNudges === 'number' && s.backupNudges > 0 ? Math.min(999, Math.floor(s.backupNudges)) : undefined,
    backupRemindDays: [0, 7, 90].includes(s.backupRemindDays as number) ? (s.backupRemindDays as number) : undefined,
    marketData: {
      // 0.10.0: one switch, Shared prices: on exactly when sending prices back is.
      enabled: (s.sharePrices ?? D.sharePrices) !== 'no',
      wifiOnly: bool(md.wifiOnly, D.marketData.wifiOnly),
      // 0.9.14: follows how far back Restock looks (historyWeeks).
      days: keepDays(weeks),
      every: md.every === 'daily' ? 'daily' : 'weekly',
    },
    // 0.9.11: price helper phone mode.
    ...(isObj(s.priceHelper)
      ? {
          priceHelper: {
            enabled: bool(s.priceHelper.enabled, false),
            url: text(s.priceHelper.url, 200),
            key: text(s.priceHelper.key, 200),
            searches: Array.isArray(s.priceHelper.searches)
              ? (s.priceHelper.searches as unknown[]).filter((x): x is string => typeof x === 'string' && !!x.trim() && x.length <= 60).slice(0, 1000)
              : undefined,
          },
        }
      : {}),
    area: areaOf(s.area),
    lastCheck: when(s.lastCheck),
    demoLoaded: maybeBool(s.demoLoaded),
    look: compact({
      // 0.18.1: Simple replaced Plain.
      style: oneOf(lk.style === 'plain' ? 'simple' : lk.style, ['australia', 'simple'] as const, D.look.style),
      // The accent is a colour ("#ffcd00"): one of the swatches, or any colour from the colour wheel.
      accent: colour(lk.accent),
      // 0.18.1: the theme colour, and Simple's band in dark mode, and what Simple turned off.
      bar: colour(lk.bar),
      band: maybeBool(lk.band),
      ...(lk.simpleWas && typeof lk.simpleWas === 'object'
        ? (() => {
            const w = lk.simpleWas as Record<string, unknown>;
            return { simpleWas: compact({ opening: maybeBool(w.opening), holidays: maybeBool(w.holidays), motion: maybeBool(w.motion) }) };
          })()
        : {}),
      // 0.17.0: "Match my accent colour" is the default. Someone who never touched either (green icon,
      // no accent of their own) gets it too: it looks the same, and now follows a new accent.
      icon: lk.icon === 'green' && !lk.accent && lk.iconPicked !== true ? 'match' : oneOf(lk.icon, ICONS, D.look.icon),
      iconPicked: maybeBool(lk.iconPicked),
      // 0.18.0: holidays turned off one by one.
      ...(Array.isArray(lk.holidaysOff) ? { holidaysOff: [...new Set(lk.holidaysOff.filter((h: unknown): h is 'christmas' | 'newyear' | 'australia' | 'easter' | 'halloween' => typeof h === 'string' && ['christmas', 'newyear', 'australia', 'easter', 'halloween'].includes(h)))] } : {}),
      black: maybeBool(lk.black),
      // 0.16.0: the holidays (holiday.ts): on unless turned off.
      holidays: maybeBool(lk.holidays),
      opening: maybeBool(lk.opening),
    }),
    // 0.16.0: what to call the person (myName.ts).
    myName: text(s.myName, 60),
    nameAsked: maybeBool(s.nameAsked),
    phoneLabel: text(s.phoneLabel, 60),
    // 0.17.0: the inventory question (inventoryAsk.ts)
    tripsDone: s.tripsDone === undefined ? undefined : number(s.tripsDone, 0, 0, 1000, true),
    inventoryAsked: maybeBool(s.inventoryAsked),
    a11y: {
      text: number(ax.text, D.a11y.text, TEXT_MIN, TEXT_MAX),
      contrast: bool(ax.contrast, D.a11y.contrast),
      motion: bool(ax.motion, D.a11y.motion),
      big: bool(ax.big, D.a11y.big),
      bold: maybeBool(ax.bold),
      spacing: maybeBool(ax.spacing),
      links: maybeBool(ax.links),
      noSwipe: maybeBool(ax.noSwipe),
      slowMessages: maybeBool(ax.slowMessages),
    },
    setup: compact({ done: words(su.done, []), skipped: words(su.skipped, []), dismissed: maybeBool(su.dismissed) }),
    tour: compact({
      seen: maybeBool(tr.seen),
      active: maybeBool(tr.active),
      step: typeof tr.step === 'number' && Number.isInteger(tr.step) && tr.step >= 0 ? Math.min(tr.step, 100) : undefined,
      addedSamples: maybeBool(tr.addedSamples),
    }),
    receipts: {
      enabled: bool(rc.enabled, D.receipts.enabled),
      installed: bool(rc.installed, D.receipts.installed),
      keepMonths: oneOf(rc.keepMonths, KEEP_MONTHS, D.receipts.keepMonths),
    },
    recalls: compact({ enabled: bool(rl.enabled, D.recalls.enabled), lastCheck: when(rl.lastCheck) }),
    autoBackup: compact({
      enabled: bool(ab.enabled, D.autoBackup.enabled),
      folder: text(ab.folder, 2000),
      folderName: text(ab.folderName, 200),
      everyDays: number(ab.everyDays, D.autoBackup.everyDays, 1, 30, true),
      keep: number(ab.keep, D.autoBackup.keep, 1, 20, true),
      receiptPhotos: maybeBool(ab.receiptPhotos),
      // Never changed, only kept or not: a cut or tidied password wouldn't open the backups.
      password: typeof ab.password === 'string' && ab.password.length > 0 && ab.password.length <= 1000 ? ab.password : undefined,
      lastAt: when(ab.lastAt),
      lastError: name(ab.lastError, 500),
    }),
    cartPush: { experimental: bool(obj(s.cartPush).experimental, D.cartPush.experimental) },
    widgets: {
      background: oneOf(w.background, ['solid', 'colour', 'none'] as const, D.widgets.background),
      colour: colour(w.colour) ?? D.widgets.colour,
      transparency: number(w.transparency, D.widgets.transparency, 0, 90, true),
      text: w.text === 'auto' ? 'auto' : (colour(w.text) ?? D.widgets.text),
    },
  });
}
