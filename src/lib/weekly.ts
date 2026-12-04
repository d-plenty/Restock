// 0.20.3: "Every week". The things you buy every shop (milk, bread): tick Every week on the item,
// say which day you do your big shop and how often (every 1 to 4 weeks), and Restock puts them back
// on your shopping list the evening after each shop, ready for the next one. An item that's still on
// the list isn't added twice.
//
// The items are a shared set (lib/sharedIds.ts: `weekly:<item id>` rows in a household, kv
// `weeklyItems` otherwise). The plan (which day, how often, since when) is this phone's setting
// (settings.bigShop), and in a household that shares it, one row `weekly-plan` everyone follows, which
// also says the last round that was added (`ran`) so a second phone doesn't add the same round again
// after you've bought it. Each line's id comes from the item and the round, so two phones adding at
// the same moment make one line.
// Looked at when Restock opens or comes back, and after a price check; nothing runs while it's closed.
//
// 1.0.0: up to two repeats on the same big shop day: milk and bread every week, cream cheese every 2
// weeks. The second has its own set of items (`weekly2:<item id>` rows, kv `weeklyItems2`), its own
// plan (settings.bigShop2, and the household's row `weekly-plan-2`: how often, since when, the last
// round added) and its own rounds. An item is in one or the other. Kept apart from the first so the
// versions before 1.0.0, which don't know them, pass them along untouched and never add them weekly.
import { addListEntry, allGroups, allListEntries, getKV, getSettings, nowIso, putKV, queryRows, refresh, runOps, updateSettings } from './db';
import { buzz } from './listActions';
import { autoShared, sharedIds } from './sharedIds';

export const WEEKLY_PREFIX = 'weekly:';
export const WEEKLY2_PREFIX = 'weekly2:';
const PLAN_ROW = 'weekly-plan';
const PLAN2_ROW = 'weekly-plan-2';
const RAN_KV = 'weeklyRan';
const RAN2_KV = 'weeklyRan2';
const store = sharedIds(WEEKLY_PREFIX, 'weeklyItems');
const store2 = sharedIds(WEEKLY2_PREFIX, 'weeklyItems2');

export type Every = 1 | 2 | 3 | 4;
/** 1.0.0: which repeat: the first (every week, mostly) or the second (every 2 weeks, say). */
export type Which = 1 | 2;
/** A repeat: how often, and since when (its rounds count from there). */
export interface Repeat {
  every: Every;
  from: string;
}
/** The big shop: which day (0 Sunday … 6 Saturday), how often, and since when (the rounds count from there). 1.0.0: and a second repeat. */
export interface ShopPlan {
  day: number;
  every: Every;
  from: string;
  second?: Repeat;
}
/** One repeat of a plan, as a plan of its own (for its rounds). */
export function repeatOf(plan: ShopPlan, which: Which): ShopPlan | undefined {
  if (which === 1) return { day: plan.day, every: plan.every, from: plan.from };
  return plan.second ? { day: plan.day, every: plan.second.every, from: plan.second.from } : undefined;
}
/**
 * 1.0.0: when a second repeat starts, from which shop it's first bought at: this coming shop day
 * (today, on the day) or the one after. Its rounds are the evenings after the shop before each one,
 * so for "next" the items go on the list after this coming shop, and for "this" after the one in
 * `every` weeks (this time it's bought as you'd buy it anyway).
 */
export function secondFrom(day: number, start: 'this' | 'next', now: Date = new Date()): string {
  const shop = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  shop.setDate(shop.getDate() + ((day - shop.getDay() + 7) % 7) + (start === 'next' ? 7 : 0));
  const from = new Date(shop);
  from.setDate(from.getDate() - 7);
  return from.toISOString();
}
/** The first shop a second repeat's items are bought at, as a date (for "This Sunday, 6 Dec"). */
export function firstShopOf(day: number, second: Repeat): Date {
  const d = new Date(second.from);
  const shop = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  shop.setDate(shop.getDate() + ((day - shop.getDay() + 7) % 7) + 7);
  return shop;
}
export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
/** Saturday, every week: what the first question starts on. */
export const DEFAULT_DAY = 6;
/** Items go back on the list at this hour, the day after the shop. */
export const ADD_HOUR = 18;

export const everyWords = (every: number): string => (every <= 1 ? 'Every week' : `Every ${every} weeks`);
/** "Sunday night": when a plan's items go back on the list. */
export const addNight = (day: number): string => `${DAY_NAMES[(day + 1) % 7]} night`;

function cleanRepeat(o: unknown): Repeat | undefined {
  if (!o || typeof o !== 'object') return undefined;
  const { every, from } = o as { every?: unknown; from?: unknown };
  if (every !== 1 && every !== 2 && every !== 3 && every !== 4) return undefined;
  if (typeof from !== 'string' || Number.isNaN(Date.parse(from))) return undefined;
  return { every, from };
}

async function plan2Row(): Promise<{ second?: Repeat; ran: number } | undefined> {
  if (!(await autoShared())) return undefined;
  const [row] = await queryRows<{ v: string }>('SELECT v FROM household_settings WHERE k = ?', [PLAN2_ROW]).catch(() => []);
  if (!row) return undefined;
  try {
    const o = JSON.parse(row.v) as { ran?: unknown; off?: unknown };
    return { second: o.off ? undefined : cleanRepeat(o), ran: typeof o.ran === 'number' && Number.isFinite(o.ran) ? o.ran : 0 };
  } catch {
    return undefined;
  }
}
const writeRow2 = (second: Repeat | undefined, ran: number) =>
  runOps([{ sql: 'INSERT OR REPLACE INTO household_settings (k, v) VALUES (?, ?)', params: [PLAN2_ROW, JSON.stringify(second ? { ...second, ran } : { off: true, ran })] }]);

function cleanPlan(o: unknown): ShopPlan | undefined {
  if (!o || typeof o !== 'object') return undefined;
  const { day, every, from } = o as { day?: unknown; every?: unknown; from?: unknown };
  if (typeof day !== 'number' || !Number.isInteger(day) || day < 0 || day > 6) return undefined;
  if (every !== 1 && every !== 2 && every !== 3 && every !== 4) return undefined;
  if (typeof from !== 'string' || Number.isNaN(Date.parse(from))) return undefined;
  return { day, every, from };
}

async function planRow(): Promise<{ plan: ShopPlan; ran: number } | undefined> {
  if (!(await autoShared())) return undefined;
  const [row] = await queryRows<{ v: string }>('SELECT v FROM household_settings WHERE k = ?', [PLAN_ROW]).catch(() => []);
  if (!row) return undefined;
  try {
    const o = JSON.parse(row.v) as { ran?: unknown };
    const plan = cleanPlan(o);
    return plan ? { plan, ran: typeof o.ran === 'number' && Number.isFinite(o.ran) ? o.ran : 0 } : undefined;
  } catch {
    return undefined;
  }
}

const writeRow = (plan: ShopPlan, ran: number) => runOps([{ sql: 'INSERT OR REPLACE INTO household_settings (k, v) VALUES (?, ?)', params: [PLAN_ROW, JSON.stringify({ ...plan, ran })] }]);

/** The big shop's plan: the household's when it's shared, else this phone's; undefined until someone has said. */
export async function shopPlan(): Promise<ShopPlan | undefined> {
  const s = await getSettings();
  const base = (await planRow())?.plan ?? cleanPlan(s.bigShop);
  if (!base) return undefined;
  const row2 = await plan2Row();
  const second = row2 ? row2.second : cleanRepeat(s.bigShop2);
  return second ? { ...base, second } : base;
}

/**
 * Say (or change) the day and how often. The rounds count from now when either changes.
 * 1.0.0: `second`: a second repeat (how often, and whether it's first bought at this coming shop or
 * the next), null for none, or left out to keep it as it is (it starts again if the day changes).
 */
export async function setShopPlan(day: number, every: Every, second?: { every: Every; start: 'this' | 'next' } | null): Promise<ShopPlan> {
  const was = await shopPlan();
  const same = !!was && was.day === day && was.every === every;
  const base: ShopPlan = same ? { day, every, from: was!.from } : { day, every, from: nowIso() };
  await updateSettings({ bigShop: base }, { local: true });
  // a changed plan starts fresh: nothing is owed for rounds of the old one
  const ran = same ? await ranSoFar(1) : Date.now();
  await putKV(RAN_KV, ran);
  if (await autoShared()) await writeRow(base, ran);
  // the second repeat
  let next: Repeat | undefined;
  if (second) next = { every: second.every, from: secondFrom(day, second.start) };
  else if (second === undefined && was?.second) next = was.day === day ? was.second : { every: was.second.every, from: secondFrom(day, 'next') };
  const changed = JSON.stringify(next) !== JSON.stringify(was?.second);
  await updateSettings({ bigShop2: next }, { local: true });
  const ran2 = changed ? Date.now() : await ranSoFar(2);
  await putKV(RAN2_KV, ran2);
  if (await autoShared()) await writeRow2(next, ran2);
  refresh();
  return next ? { ...base, second: next } : base;
}

async function ranSoFar(which: Which): Promise<number> {
  const own = await getKV<number>(which === 1 ? RAN_KV : RAN2_KV).catch(() => undefined);
  const shared = which === 1 ? (await planRow())?.ran : (await plan2Row())?.ran;
  return Math.max(typeof own === 'number' ? own : 0, shared ?? 0);
}

/** The first evening-after-the-shop on or after the plan began. */
function firstDue(plan: ShopPlan): Date {
  const d = new Date(plan.from);
  const due = new Date(d.getFullYear(), d.getMonth(), d.getDate(), ADD_HOUR, 0, 0, 0);
  const want = (plan.day + 1) % 7;
  due.setDate(due.getDate() + ((want - due.getDay() + 7) % 7));
  if (due.getTime() < d.getTime()) due.setDate(due.getDate() + 7);
  return due;
}

/** The latest round that has come due by `now` (its time), or undefined when none has yet. By the calendar, so daylight saving doesn't shift it. */
export function lastDue(plan: ShopPlan, now: Date = new Date()): number | undefined {
  const first = firstDue(plan);
  if (first.getTime() > now.getTime()) return undefined;
  const step = plan.every * 7;
  let k = Math.floor((now.getTime() - first.getTime()) / (step * 86_400_000));
  const at = (n: number) => {
    const d = new Date(first);
    d.setDate(d.getDate() + n * step);
    return d.getTime();
  };
  while (at(k + 1) <= now.getTime()) k++;
  while (k > 0 && at(k) > now.getTime()) k--;
  return at(k);
}

/** The next round after `now`. */
export function nextDue(plan: ShopPlan, now: Date = new Date()): number {
  const first = firstDue(plan);
  const last = lastDue(plan, now);
  if (last === undefined) return first.getTime();
  const d = new Date(last);
  d.setDate(d.getDate() + plan.every * 7);
  return d.getTime();
}

/** The pantry items that go on the list every round of the first repeat (their ids). */
export async function weeklyItems(): Promise<Set<string>> {
  return new Set(Object.keys(await store.read()));
}
/** 1.0.0: every repeating item, and which repeat it's in. */
export async function weeklyOf(): Promise<Map<string, Which>> {
  const out = new Map<string, Which>();
  for (const id of Object.keys(await store2.read())) out.set(id, 2);
  for (const id of Object.keys(await store.read())) out.set(id, 1);
  return out;
}
/** Make an item repeat (the first repeat unless `which` says), or stop. An item is in one repeat at a time. */
export async function setWeekly(groupId: string, on: boolean, which: Which = 1): Promise<void> {
  if (!on) {
    await store.set(groupId, false);
    await store2.set(groupId, false);
    return;
  }
  await (which === 1 ? store : store2).set(groupId, true);
  await (which === 1 ? store2 : store).set(groupId, false);
}

/** "Milk, Bread and 2 more are back on your shopping list for next time." */
export function weeklyWords(names: string[]): string {
  const shown = names.slice(0, 2).join(', ');
  const more = names.length - 2;
  return `${shown}${more > 0 ? ` and ${more} more` : ''} ${names.length === 1 ? 'is' : 'are'} back on your shopping list for next time.`;
}

let going: Promise<string[]> | undefined;
/**
 * When a round has come due since the last one that was added: every weekly item that isn't already
 * on the list (unticked) goes on it. Answers the names it added. One at a time.
 */
export function addWeeklyToList(now: Date = new Date()): Promise<string[]> {
  if (!going)
    going = (async () => {
      const plan = await shopPlan();
      if (!plan) return [];
      const added: string[] = [];
      for (const which of [1, 2] as const) {
        const rp = repeatOf(plan, which);
        if (!rp) continue;
        const due = lastDue(rp, now);
        if (due === undefined || due <= (await ranSoFar(which))) continue;
        const own = which === 1 ? store : store2;
        const ids = Object.keys(await own.read());
        const groups = new Map((await allGroups()).map((g) => [g.id, g]));
        const open = new Set((await allListEntries()).filter((e) => !e.checked && e.groupId).map((e) => e.groupId));
        const gone: string[] = [];
        for (const id of ids) {
          const g = groups.get(id);
          if (!g) {
            gone.push(id);
            continue;
          }
          if (open.has(id)) continue;
          await addListEntry({ id: `${which === 1 ? 'wk' : 'wk2'}-${id}-${due}`.slice(0, 80), text: g.name, groupId: id, categoryId: g.categoryId, qty: 1, section: g.section ?? 'pantry', checked: false, createdAt: nowIso() });
          added.push(g.name);
        }
        if (gone.length) await own.stop(gone);
        if (which === 1) {
          await putKV(RAN_KV, due);
          if (await autoShared()) await writeRow((await planRow())?.plan ?? repeatOf(plan, 1)!, due);
        } else {
          await putKV(RAN2_KV, due);
          if (await autoShared()) await writeRow2(plan.second, due);
        }
      }
      if (added.length) buzz();
      refresh();
      return added.sort((a, b) => a.localeCompare(b));
    })().finally(() => (going = undefined));
  return going;
}

let tell: ((names: string[]) => void) | undefined;
export const onWeeklyAdded = (fn: ((names: string[]) => void) | undefined) => void (tell = fn);
/** addWeeklyToList, and the person told. Never throws. */
export async function weeklyToListNow(): Promise<void> {
  try {
    const added = await addWeeklyToList();
    if (added.length) tell?.(added);
  } catch (e) {
    console.error('weekly items', e);
  }
}
