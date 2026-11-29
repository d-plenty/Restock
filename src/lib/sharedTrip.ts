// 0.20.0: a shopping trip the household can see. The trip itself (which shops, which are done,
// where you were) lived on one phone (lib/trip.ts); the ticks were always shared, as they're the
// list. Now the trip goes to the household too, as a row of the household's own table
// (household_settings 'trip:<list>': rows a version doesn't know come across untouched, so phones
// and servers from before 0.20.0 just carry it). Another phone sees who is shopping and where; and
// if the shopper's phone is put away mid-shop, whoever opens the list next can carry it on, or
// start fresh.
import { queryRows, runOps } from './db';
import { loadTrip, parseTrip, TRIP_KEEP_MS, type SavedTrip } from './trip';

export const TRIP_PREFIX = 'trip:';
/** A shared row's value is kept under the table's limit for one (sharedSettings.ts ROW_VALUE_MAX is 4000). */
const VALUE_MAX = 3600;
/** Saved this recently: the shopper is still at it. */
export const TRIP_ACTIVE_MS = 4 * 60_000;
/** The trip is written for the household at most this often while only ticks change. */
export const SHARE_EVERY_MS = 25_000;

export interface SharedTrip extends SavedTrip {
  /** The phone that last had it (its sync identity), and what to call its owner. */
  by: string;
  name: string;
}

const ID = /^[A-Za-z0-9_-]{1,80}$/;

/** A shared trip's value, small enough for a row: where each thing was ticked is left out if it doesn't fit. */
export function tripValue(t: SavedTrip, by: string, name: string): string {
  const base = { v: 1, by, name: name.slice(0, 60), section: t.section, chosen: t.chosen, skip: t.skip.slice(0, 40), at: t.at, doneAt: t.doneAt, open: t.open, saved: t.saved };
  const full = JSON.stringify({ ...base, gotAt: t.gotAt });
  if (full.length <= VALUE_MAX) return full;
  const lean = JSON.stringify({ ...base, skip: [], gotAt: [] });
  return lean.length <= VALUE_MAX ? lean : JSON.stringify({ ...base, skip: [], gotAt: [], chosen: t.chosen.slice(0, 12), doneAt: t.doneAt.slice(0, 12) });
}

/** A row read back, or undefined when it isn't a trip worth showing (odd, stale, or from the future). */
export function parseShared(k: string, v: string, now: number): SharedTrip | undefined {
  if (!k.startsWith(TRIP_PREFIX)) return undefined;
  const t = parseTrip(v, now);
  if (!t || t.section !== k.slice(TRIP_PREFIX.length)) return undefined;
  try {
    const o = JSON.parse(v) as { by?: unknown; name?: unknown };
    if (typeof o.by !== 'string' || !ID.test(o.by)) return undefined;
    return { ...t, by: o.by, name: typeof o.name === 'string' && o.name.trim() ? o.name.trim().slice(0, 60) : 'Someone' };
  } catch {
    return undefined;
  }
}

async function me(): Promise<string> {
  return (await queryRows<{ value: string }>("SELECT value FROM sync_meta WHERE key = 'device'").catch(() => []))[0]?.value ?? '';
}

/** Is this phone in a household? (Asked at most once a minute.) */
let paired: { at: number; yes: boolean } | undefined;
async function inHousehold(now: number): Promise<boolean> {
  if (!paired || now - paired.at > 60_000) {
    const rows = await queryRows("SELECT 1 FROM household WHERE k = 'owner' LIMIT 1").catch(() => []);
    paired = { at: now, yes: rows.length > 0 };
  }
  return paired.yes;
}

/** The household's trips other than this phone's own, newest first. */
export async function othersTrips(now = Date.now()): Promise<SharedTrip[]> {
  const mine = await me();
  const rows = await queryRows<{ k: string; v: string }>(`SELECT k, v FROM household_settings WHERE k LIKE '${TRIP_PREFIX}%'`).catch(() => []);
  return rows
    .map((r) => parseShared(r.k, r.v, now))
    .filter((t): t is SharedTrip => !!t && t.by !== mine)
    .sort((a, b) => b.saved - a.saved);
}

/** Is its shopper still at it (the trip was touched in the last few minutes, with shopping on screen)? */
export const stillShopping = (t: SharedTrip, now = Date.now()): boolean => t.open && now - t.saved <= TRIP_ACTIVE_MS;

let lastWritten: { key: string; shape: string; at: number } | undefined;
let nameOf: () => Promise<string> = async () => '';
/** Where the shopper's name comes from (the app's own settings; set by the app, replaceable in tests). */
export function setTripName(fn: () => Promise<string>): void {
  nameOf = fn;
}

/**
 * This phone's trip, written for the household (called whenever the trip is saved: lib/trip.ts).
 * Straight away when the shops, the ones done, the page or stepping in or out changes; while only
 * ticks change, every SHARE_EVERY_MS at most (the ticks themselves sync as the list does).
 */
export async function shareTrip(t: SavedTrip, now = Date.now()): Promise<boolean> {
  if (!(await inHousehold(now))) return false;
  const key = TRIP_PREFIX + t.section;
  const shape = JSON.stringify([t.chosen, t.doneAt, t.at, t.open]);
  if (lastWritten && lastWritten.key === key && lastWritten.shape === shape && now - lastWritten.at < SHARE_EVERY_MS) return false;
  const by = await me();
  if (!by) return false;
  lastWritten = { key, shape, at: now };
  await runOps([{ sql: 'INSERT OR REPLACE INTO household_settings (k, v) VALUES (?, ?)', params: [key, tripValue(t, by, await nameOf().catch(() => ''))] }]);
  return true;
}

/** The trip for a list is over (finished, or started fresh): its row goes, whoever's it was. */
export async function endSharedTrip(section: string): Promise<void> {
  lastWritten = undefined;
  const key = TRIP_PREFIX + section;
  const there = await queryRows('SELECT 1 FROM household_settings WHERE k = ?', [key]).catch(() => []);
  if (there.length) await runOps([{ sql: 'DELETE FROM household_settings WHERE k = ?', params: [key] }]);
}

/** Another phone's trip, as one this phone can carry on: stepped out of, so the list offers Resume. */
export const asMine = (t: SharedTrip): Omit<SavedTrip, 'saved'> => ({ section: t.section, chosen: t.chosen, skip: t.skip, at: t.at, doneAt: t.doneAt, gotAt: t.gotAt, open: false });

/** "Sam is shopping at Woolworths and Coles" / "Sam left a shop unfinished 20 minutes ago (Woolworths)". */
export function tripWords(t: SharedTrip, shopName: (id: string) => string, now = Date.now()): string {
  const shops = t.chosen.map(shopName);
  const at = shops.length <= 2 ? shops.join(' and ') : `${shops.slice(0, 2).join(', ')} and ${shops.length - 2} more`;
  if (stillShopping(t, now)) return `${t.name} is shopping at ${at} now`;
  const mins = Math.max(1, Math.round((now - t.saved) / 60_000));
  const ago = mins < 60 ? `${mins} minute${mins === 1 ? '' : 's'} ago` : `${Math.round(mins / 60)} hour${Math.round(mins / 60) === 1 ? '' : 's'} ago`;
  return `${t.name} left a shop unfinished ${ago} (${at})`;
}

/** For the tests. */
export function resetSharedTrip(): void {
  lastWritten = undefined;
  paired = undefined;
}

/** Nothing of this phone's own kept trip? Then a household one can be offered. */
export const noTripHere = (section: string): boolean => loadTrip()?.section !== section;
export { TRIP_KEEP_MS };
