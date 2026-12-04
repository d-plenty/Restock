import { isLite } from './simple';
import { holdRecs } from './recs';
import { busyWith } from './speedLog';
import { latestSlot, planOf } from './checkSchedule';
import { logProblem } from './diagnostics';
import { isPressOnlyShop, kindOf, priceSource, sectionOn, tabsOf, type StoreChain } from '../shops';
import { adapterFor } from '../stores';
import { isNative } from '../stores/http';
import type { Chain, Settings } from '../types';
import { allGroups, allProducts, getSettings, nowIso, queryRows, readingsFor, refresh, saveFindings, updateSettings } from './db';
import type { PriceReading } from '../types';
import { isIos } from './platform';
import { RestockNative } from './sql/native';
import { localDay } from './verdict';
import { background } from './undo';
import { quiet } from './quietErrors';
import { carryOn, PROGRESS_KEY, readProgress } from './checkProgress';
import { screensFirst } from './screensFirst';

// Price checks run in the app's native Android code (PriceCheckWorker.java), both for
// "Check now" and for the background schedule, so there's one implementation.

export interface CheckResult {
  checked: number;
  updated: number;
  errors: Partial<Record<Chain, string>>;
  nativeOnly: boolean;
  /** 0.15.2 (iPhone): false when the check stopped before the end (it carries on next time). */
  complete?: boolean;
}

interface CheckOptions {
  /** Android: the scheduled check for the latest slot (the catch-up when Restock opens). */
  slot?: boolean;
  /** 0.15.2, iPhone: someone pressed Check now (so it may carry on after Restock leaves the screen). */
  byHand?: boolean;
  /** 0.15.2, iPhone: stop by then (ms), as a check in the background must. */
  until?: number;
  /** 0.15.2, iPhone: stop now (iOS has said the time's up). */
  stop?: () => boolean;
  /** 0.18.1, iPhone and iPad: a rest between products (ms), so an older device has time to draw. */
  restMs?: number;
  /**
   * 0.20.0, iPhone and iPad: an automatic check, which leaves out what another phone in the household
   * has already checked today (PriceChecker.java does the same). A Check now by hand checks everything.
   */
  shared?: boolean;
}

let running: Promise<CheckResult> | undefined;

/** 0.20.0: how many products between swaps with the household during a shared check (PriceChecker.SHARE_EVERY). */
export const SHARE_EVERY = 40;
/** How a shared check swaps with the household: a sync round, when this phone is in one. (Replaceable, for the tests.) */
let swapWithHousehold: (() => Promise<unknown>) | undefined = async () => {
  const i = await RestockNative.syncInfo();
  if (i.paired) await RestockNative.syncNow();
};
export function setHouseholdSwap(fn: (() => Promise<unknown>) | undefined): void {
  swapWithHousehold = fn;
}
/** A number of this phone's own, for where it starts a shared check. */
async function myTurn(): Promise<number> {
  const id = (await queryRows<{ value: string }>("SELECT value FROM sync_meta WHERE key = 'device'").catch(() => []))[0]?.value ?? '';
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return h;
}

// 1.0.3: everyone waiting on the check hears its progress. Before, a second caller (Check now pressed
// while the catch-up was running) got the same check but none of its counts, so it showed none.
const listeners = new Set<(done: number, total: number) => void>();
let lastProgress: [number, number] | undefined;
const tellAll = (done: number, total: number) => {
  lastProgress = [done, total];
  for (const f of listeners) f(done, total);
};

/** 1.0.3: the step an Android check is on before it reads products (PriceChecker.STEP). */
export type CheckStep = 'waiting' | 'syncing' | 'checking';
const stepFns = new Set<(s: CheckStep | undefined) => void>();
/** Told each step of a check, and undefined when it ends. */
export function onCheckStep(fn: (s: CheckStep | undefined) => void): () => void {
  stepFns.add(fn);
  return () => void stepFns.delete(fn);
}
const tellStep = (s: CheckStep | undefined) => stepFns.forEach((f) => f(s));

export function checkPrices(onProgress?: (done: number, total: number) => void, opts?: CheckOptions): Promise<CheckResult> {
  if (onProgress) {
    listeners.add(onProgress);
    // Joining a check already going: where it's got to, straight away.
    if (running && lastProgress) onProgress(...lastProgress);
  }
  if (!running) {
    lastProgress = undefined;
    running = doCheck(tellAll, opts)
      .then((r) => {
        // 0.20.3: anything waiting for a special that now has one goes on the shopping list (lib/waitForSpecial.ts)
        void import('./waitForSpecial').then((w) => w.specialsToListNow()).catch(() => undefined);
        void import('./weekly').then((w) => w.weeklyToListNow()).catch(() => undefined);
        return r;
      })
      .finally(() => {
        running = undefined;
        lastProgress = undefined;
      });
  }
  const mine = running;
  if (onProgress) void mine.finally(() => listeners.delete(onProgress)).catch(() => undefined);
  return mine;
}

async function afterIosCheck(): Promise<void> {
  await RestockNative.sharePrices().catch(quiet('price check'));
  await (RestockNative as unknown as { marketMaybeRefresh?: () => Promise<void> }).marketMaybeRefresh?.().catch(quiet('price check'));
  refresh();
}

async function doCheck(onProgress?: (done: number, total: number) => void, opts?: CheckOptions): Promise<CheckResult> {
  if (!isNative()) return { checked: 0, updated: 0, errors: {}, nativeOnly: true };
  // iPhone app: the check runs in the app's own code, while Restock is open or when iOS gives it time
  // in the background (0.15.2: ios/backgroundCheck.ts). One that stops part way carries on next time.
  if (isIos()) {
    // 0.15.2: a Check now keeps going when Restock leaves the screen, where iOS allows it (iOS 26).
    const task = opts?.byHand ? await import('../ios/backgroundCheck').then((m) => m.keepGoing()).catch(() => undefined) : undefined;
    try {
      const r = await checkBySearch(
        (done, total) => {
          onProgress?.(done, total);
          task?.progress(done, total);
        },
        undefined,
        { until: opts?.until, stop: () => !!opts?.stop?.() || !!task?.stopped(), restMs: opts?.until ? 0 : isLite() ? 150 : 40, shared: opts?.shared ?? !opts?.byHand },
      );
      if (r.complete) {
        await updateSettings({ lastCheck: nowIso() }).catch(quiet('price check'));
        // As Android does after its background check: send what was read, and get the shared history if there's something new.
        void afterIosCheck();
      }
      return { ...r, nativeOnly: false };
    } finally {
      task?.end();
      refresh();
    }
  }
  const handle = await RestockNative.addListener('checkProgress', (e) => onProgress?.(e.done, e.total));
  const stepHandle = await RestockNative.addListener('checkStep', (e) => tellStep(e.step)).catch(() => undefined);
  try {
    // 0.20.2: byHand tells Android this is a Check now someone pressed: that one reads everything. Any
    // other check (the first on a new phone, a catch-up) leaves out what another phone in the household
    // read today, as on iPhone (0.20.0 only did so for the scheduled check and its catch-up).
    const r = await RestockNative.checkNow({ ...(opts?.slot ? { slot: true } : {}), byHand: !!opts?.byHand });
    const extra = await refreshPagelessProducts().catch(() => ({ checked: 0, updated: 0 }));
    for (const [chain, msg] of Object.entries(r.errors ?? {})) if (msg) void logProblem(chain as StoreChain, 'price check', String(msg));
    return { checked: r.checked + extra.checked, updated: r.updated + extra.updated, errors: r.errors as CheckResult['errors'], nativeOnly: false };
  } finally {
    await handle.remove();
    await stepHandle?.remove();
    tellStep(undefined);
    refresh();
  }
}

/**
 * Keep Android's background schedule in step with the "Allow background activity" setting and the
 * price check time (0.9.6: a set time of day, default 5:00 am). Says whether a set time passed with
 * no check (the phone was off), so Restock can run one when it opens.
 */
export async function syncBackgroundSchedule(settings: Settings): Promise<{ due: boolean }> {
  if (!isNative()) return { due: false };
  // iPhone app: iOS doesn't let an app run at a set time. Prices are checked when Restock is opened, when
  // the last check is older than IOS_CHECK_EVERY_HOURS (and automatic checks aren't switched off).
  // 0.15.2: or a check was cut off less than a day ago: it carries on.
  // 0.18.2: once per set time, as Android: a check started since the latest one (4:00 am, say) counts,
  // finished or not, so opening Restock again the same day doesn't check again (what a cut-off check
  // didn't get to is done in the background: ios/backgroundCheck.ts).
  if (isIos()) return { due: iosCheckDue(settings, Date.now(), (await readProgress())?.started) };
  const r = await RestockNative.scheduleChecks({ enabled: settings.sync.backgroundActivity, intervalHours: settings.checkIntervalHours });
  // 0.9.11: and the price helper's half-hourly job (on only on a phone set up as one).
  await RestockNative.priceHelperSchedule?.().catch(quiet('price check'));
  return { due: !!r.due };
}


/** Automatic checks are on (not switched off, and not "only when I press Check now"). */
export const autoChecks = (s: Pick<Settings, 'sync' | 'checkDays'>): boolean => s.sync.backgroundActivity && !(s.checkDays && !s.checkDays.length);

/** 0.15.2: a check that was cut off less than a day ago, to carry on with. */
export async function unfinishedCheck(now = Date.now()): Promise<boolean> {
  const was = await readProgress();
  return !!was && carryOn(was, now).started === was.started;
}

/**
 * iPhone and iPad: is a check owed when Restock opens? 0.18.2: the same rule as Android's: once per set
 * check time (4:00 am on the check days, unless changed). Owed when that time has passed and no check
 * has started since: the last finished one (`lastCheck`, a Check now included) or one that was cut off
 * part way (`started`). (It was: whenever the last finished check was 12 hours old, and every time a
 * cut-off one was there to carry on, so a long check started again at nearly every open.)
 */
export function iosCheckDue(s: Pick<Settings, 'lastCheck' | 'sync' | 'checkDays' | 'checkTime' | 'checkIntervalHours' | 'checkWeekday'>, now = Date.now(), started?: string): boolean {
  if (!autoChecks(s)) return false;
  const slot = latestSlot(planOf(s), now);
  if (slot === undefined) return false;
  return ![s.lastCheck, started].some((t) => {
    const at = t ? Date.parse(t) : NaN;
    return Number.isFinite(at) && at >= slot && at <= now;
  });
}

/**
 * iPhone: the price check itself. Each product you keep (in your pantry or a tab) is looked up
 * the way adding it found it: a search of its shop for its own name, and the same product picked out
 * of the results. Android asks each shop for the product directly, in its background job; this is
 * the same idea refreshPagelessProducts already uses for products with no page of their own. One
 * shop at a time, one product after another, so no shop gets a burst of requests.
 */
export async function checkBySearch(
  onProgress?: (done: number, total: number) => void,
  limit = 400,
  opts: Pick<CheckOptions, 'until' | 'stop' | 'restMs' | 'shared'> = {},
): Promise<{ checked: number; updated: number; errors: Partial<Record<Chain, string>>; complete: boolean; shared?: number }> {
  const settings = await getSettings();
  const sources = settings.enabledChains.map(priceSource);
  const [products, groups] = await Promise.all([allProducts(), allGroups()]);
  const kept = new Set<string>();
  for (const g of groups) for (const id of [g.usualProductId, ...g.sameProductIds, ...g.altProductIds]) if (id) kept.add(id);
  const all = products
    .filter((p) => kept.has(p.id) && p.chain !== 'other' && !!p.storeProductId && !isPressOnlyShop(p.chain) && sources.includes(p.chain as StoreChain) && !!adapterFor(p.chain))
    .slice(0, limit);
  const errors: Partial<Record<Chain, string>> = {};
  if (!all.length) return { checked: 0, updated: 0, errors, complete: true };
  // 0.15.2: carry on from where a check that was cut off got to (less than a day ago: checkProgress.ts).
  const progress = carryOn(await readProgress());
  const already = new Set(progress.done);
  // 0.20.0: one check for the household. A phone that shares its prices syncs first, and whatever
  // another phone has read from the shop today is taken as checked: only the rest is asked for. (An
  // iPhone opened at lunchtime was checking 400 products its Android household had checked at 4 am.)
  let shared = 0;
  const today = localDay(nowIso());
  const takeShared = async () => {
    await swapWithHousehold?.().catch(quiet('price check'));
    const now = await readingsFor(all.filter((p) => !already.has(p.id)).map((p) => p.id));
    for (const [id, list] of now) {
      const newest = list[list.length - 1];
      if (newest && newest.source === 'auto' && localDay(newest.date) === today && !already.has(id)) {
        already.add(id);
        shared++;
      }
    }
  };
  if (opts.shared) await takeShared();
  // Each phone starts at its own place in the list, so two checking at once don't read the same products in the same order.
  const turn = opts.shared && all.length > 1 ? (await myTurn()) % all.length : 0;
  const order = turn ? [...all.slice(turn), ...all.slice(0, turn)] : all;
  const todo = order.filter((p) => !already.has(p.id));
  const total = all.length;
  const last = await readingsFor(todo.map((p) => p.id));
  let sinceSwap = 0;
  let checked = 0;
  let updated = 0;
  let done = total - todo.length;
  const failed = new Map<Chain, number>();
  let finished = false;
  // Saved with each lot of prices; once finished, cleared, so the next check starts from the beginning.
  const found = findings(() => ({ key: PROGRESS_KEY, value: finished ? null : progress }));
  onProgress?.(done, total);
  const timeUp = () => !!opts.stop?.() || (opts.until !== undefined && Date.now() >= opts.until);
  // 0.18.2: the deals are worked out again every few seconds while it saves, not at every lot (recs.ts).
  holdRecs(true);
  busyWith('a price check', true);
  try {
    for (const p of todo) {
      // 0.15.2: time's up (in the background): what's done is saved, and the rest is checked next time.
      if (timeUp()) break;
      // 0.18.1: a screen being opened goes first; and a breath between products so the phone can draw.
      await screensFirst(opts.restMs ?? 0);
      // 0.20.0: every so often, swap with the household and leave out what another phone has checked meanwhile.
      if (opts.shared && ++sinceSwap >= SHARE_EVERY) {
        sinceSwap = 0;
        await takeShared();
      }
      done++;
      if (opts.shared && already.has(p.id) && !progress.done.includes(p.id)) {
        progress.done.push(p.id);
        onProgress?.(done, total);
        continue;
      }
      // A shop that has turned away three in a row isn't asked again this time (nor marked done: next time it is).
      if ((failed.get(p.chain) ?? 0) >= 3) {
        onProgress?.(done, total);
        continue;
      }
      try {
        const hit = (await adapterFor(p.chain)!.search(p.name)).find((x) => x.storeProductId === p.storeProductId);
        failed.set(p.chain, 0);
        checked++;
        // Done (a shop that didn't answer isn't: carrying on asks it again).
        progress.done.push(p.id);
        already.add(p.id);
        if (hit?.imageUrl && !p.imageUrl) found.photo(p.id, hit.imageUrl);
        if (hit && hit.price !== undefined) {
          const prev = (last.get(p.id) ?? []).slice(-1)[0];
          if (!(prev && localDay(prev.date) === localDay(nowIso()) && prev.price === hit.price)) {
            found.price({ productId: p.id, date: nowIso(), price: hit.price, wasPrice: hit.wasPrice, isSpecial: hit.isSpecial, memberOnly: hit.memberOnly, promo: hit.promo, source: 'auto', ...(hit.onlinePrice !== undefined ? { onlinePrice: hit.onlinePrice } : {}) });
            updated++;
          }
        }
      } catch (e) {
        failed.set(p.chain, (failed.get(p.chain) ?? 0) + 1);
        const msg = e instanceof Error ? e.message : String(e);
        if (!errors[p.chain]) errors[p.chain] = msg;
        void logProblem(p.chain as StoreChain, 'price check', msg);
      }
      await found.next();
      onProgress?.(done, total);
    }
    finished = done >= total;
  } finally {
    // Cut off (an error, or iOS stopping it): what was found is saved with how far it got.
    await found.save();
    holdRecs(false);
    busyWith('a price check', false);
  }
  return { checked, updated, errors, complete: finished, ...(shared ? { shared } : {}) };
}

/** 0.15.2: how many products a check reads before saving what it found (one write, one refresh of the screens). */
export const SAVE_EVERY = 20;

/** What a check has found and not saved yet: saved every SAVE_EVERY products and at the end, with `note` if given. */
function findings(note?: () => { key: string; value: unknown }) {
  let readings: Omit<PriceReading, 'id'>[] = [];
  let photos: { id: string; imageUrl: string }[] = [];
  let seen = 0;
  const save = async () => {
    const n = note?.();
    if (!readings.length && !photos.length && !n) return;
    const r = readings;
    const ph = photos;
    readings = [];
    photos = [];
    // 0.9.5 (final review): a price check is never part of an action someone is doing.
    await background(() => saveFindings(r, ph, n)).catch(quiet('price check'));
  };
  return {
    price: (r: Omit<PriceReading, 'id'>) => void readings.push(r),
    photo: (id: string, imageUrl: string) => void photos.push({ id, imageUrl }),
    /** One product read: saves when SAVE_EVERY have been. */
    async next() {
      if (++seen % SAVE_EVERY === 0) await save();
    },
    save,
  };
}

/** A shop product with no product page of its own to check (found in a page's data, not a link). */
const isPageless = (chain: Chain, storeProductId?: string) =>
  chain !== 'other' && kindOf(chain) === 'web' && !!storeProductId && !/^https?:\/\/[^#]+$/.test(storeProductId);

/**
 * Products from shop websites that only showed up in search results (no product page to open)
 * can't be checked in the background, so "Check now" searches for them by name instead and
 * picks the same product out of the results.
 */
async function refreshPagelessProducts(limit = 30): Promise<{ checked: number; updated: number }> {
  const settings = await getSettings();
  const sources = settings.enabledChains.map(priceSource);
  const todo = (await allProducts())
    .filter(
      (p) =>
        // A product is saved under the shop whose website has its price (My Chemist's under Chemist Warehouse).
        // 0.9.6 (review L1): never Costco ("Check at Costco" on the item is the only way, costcoCheck.ts).
        !isPressOnlyShop(p.chain) && isPageless(p.chain, p.storeProductId) && sources.includes(p.chain as StoreChain) && tabsOf(p.chain, settings.shopTabs ?? {}).some((t) => sectionOn(settings, t)),
    )
    .slice(0, limit);
  if (!todo.length) return { checked: 0, updated: 0 };
  const last = await readingsFor(todo.map((p) => p.id));
  let checked = 0;
  let updated = 0;
  const found = findings();
  try {
    for (const p of todo) {
      try {
        const hit = (await adapterFor(p.chain)!.search(p.name)).find((x) => x.storeProductId === p.storeProductId);
        checked++;
        // 0.12.10: a product saved before its shop's photos could be read gets its photo now.
        if (hit?.imageUrl && !p.imageUrl) found.photo(p.id, hit.imageUrl);
        if (!hit || hit.price === undefined) continue;
        const prev = (last.get(p.id) ?? []).slice(-1)[0];
        // Same day on the phone's own calendar, not UTC's (verdict.ts localDay).
        if (prev && localDay(prev.date) === localDay(nowIso()) && prev.price === hit.price) continue;
        // 0.10.7: stock isn't kept from price checks any more: only "Check stock" on the list asks.
        found.price({ productId: p.id, date: nowIso(), price: hit.price, wasPrice: hit.wasPrice, isSpecial: hit.isSpecial, memberOnly: hit.memberOnly, promo: hit.promo, source: 'auto', ...(hit.onlinePrice !== undefined ? { onlinePrice: hit.onlinePrice } : {}) });
        updated++;
      } catch {
        // that shop isn't answering; the next check tries again
      } finally {
        await found.next();
      }
    }
  } finally {
    // 0.15.2: in lots, as checkBySearch does.
    await found.save();
  }
  return { checked, updated };
}
