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
import { addListEntry, allGroups, allListEntries, getKV, getSettings, nowIso, putKV, queryRows, refresh, runOps, updateSettings } from './db';
import { buzz } from './listActions';
import { autoShared, sharedIds } from './sharedIds';

export const WEEKLY_PREFIX = 'weekly:';
const PLAN_ROW = 'weekly-plan';
const RAN_KV = 'weeklyRan';
const store = sharedIds(WEEKLY_PREFIX, 'weeklyItems');

export type Every = 1 | 2 | 3 | 4;
/** The big shop: which day (0 Sunday … 6 Saturday), how often, and since when (the rounds count from there). */
export interface ShopPlan {
  day: number;
  every: Every;
  from: string;
}
export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
/** Saturday, every week: what the first question starts on. */
export const DEFAULT_DAY = 6;
/** Items go back on the list at this hour, the day after the shop. */
export const ADD_HOUR = 18;

export const everyWords = (every: number): string => (every <= 1 ? 'Every week' : `Every ${every} weeks`);
/** "Sunday night": when a plan's items go back on the list. */
export const addNight = (day: number): string => `${DAY_NAMES[(day + 1) % 7]} night`;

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
  return (await planRow())?.plan ?? cleanPlan((await getSettings()).bigShop);
}

/** Say (or change) the day and how often. The rounds count from now when either changes. */
export async function setShopPlan(day: number, every: Every): Promise<ShopPlan> {
  const was = await shopPlan();
  const plan: ShopPlan = was && was.day === day && was.every === every ? was : { day, every, from: nowIso() };
  await updateSettings({ bigShop: plan }, { local: true });
  // a changed plan starts fresh: nothing is owed for rounds of the old one
  const ran = plan === was ? await ranSoFar() : Date.now();
  await putKV(RAN_KV, ran);
  if (await autoShared()) await writeRow(plan, ran);
  refresh();
  return plan;
}

async function ranSoFar(): Promise<number> {
  const own = await getKV<number>(RAN_KV).catch(() => undefined);
  return Math.max(typeof own === 'number' ? own : 0, (await planRow())?.ran ?? 0);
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

/** The pantry items that go on the list every round (their ids). */
export async function weeklyItems(): Promise<Set<string>> {
  return new Set(Object.keys(await store.read()));
}
/** Make an item weekly, or stop (for the whole household, when this phone shares). */
export const setWeekly = (groupId: string, on: boolean): Promise<void> => store.set(groupId, on);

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
      const due = lastDue(plan, now);
      if (due === undefined || due <= (await ranSoFar())) return [];
      const ids = [...(await weeklyItems())];
      const groups = new Map((await allGroups()).map((g) => [g.id, g]));
      const open = new Set((await allListEntries()).filter((e) => !e.checked && e.groupId).map((e) => e.groupId));
      const added: string[] = [];
      const gone: string[] = [];
      for (const id of ids) {
        const g = groups.get(id);
        if (!g) {
          gone.push(id);
          continue;
        }
        if (open.has(id)) continue;
        await addListEntry({ id: `wk-${id}-${due}`.slice(0, 80), text: g.name, groupId: id, categoryId: g.categoryId, qty: 1, section: g.section ?? 'pantry', checked: false, createdAt: nowIso() });
        added.push(g.name);
      }
      if (gone.length) await store.stop(gone);
      await putKV(RAN_KV, due);
      if (await autoShared()) await writeRow((await planRow())?.plan ?? plan, due);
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
