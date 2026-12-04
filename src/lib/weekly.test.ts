// 0.20.3: "Every week": items that go back on the shopping list the evening after each big shop.
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { allListEntries, deleteListEntries, ensureDefaults, getSettings, initDb, queryRows, runOps, updateListEntry } from './db';
import { createSqlJsDriver } from './sql/sqljs';
import { addNight, addWeeklyToList, everyWords, lastDue, nextDue, setShopPlan, setWeekly, shopPlan, weeklyItems, weeklyWords, type ShopPlan } from './weekly';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});
beforeEach(async () => {
  await initDb(await createSqlJsDriver({ load: async () => SQL }));
  await ensureDefaults();
});
const group = (id: string, name: string) => runOps([{ sql: "INSERT INTO items (id, name, created_at, section) VALUES (?, ?, 'x', 'pantry')", params: [id, name] }]);
const at = (s: string) => new Date(s);
// Monday 30 November 2026: a Saturday shop, so items come back Sunday 6 pm
const plan = (every: 1 | 2 | 3 | 4, day = 6): ShopPlan => ({ day, every, from: at('2026-11-30T10:00:00').toISOString() });

describe('when a round comes due', () => {
  it('the evening after the shop day: Saturday shop, Sunday 6 pm', () => {
    expect(lastDue(plan(1), at('2026-12-06T17:59:00'))).toBeUndefined();
    expect(new Date(lastDue(plan(1), at('2026-12-06T18:00:00'))!).toString()).toContain('Sun Dec 06 2026 18:00');
    expect(new Date(lastDue(plan(1), at('2026-12-12T23:00:00'))!).toString()).toContain('Sun Dec 06 2026 18:00');
    expect(new Date(lastDue(plan(1), at('2026-12-13T18:30:00'))!).toString()).toContain('Sun Dec 13 2026 18:00');
    expect(new Date(nextDue(plan(1), at('2026-12-01T09:00:00'))).toString()).toContain('Sun Dec 06 2026 18:00');
  });
  it('every 2, 3 or 4 weeks counts from when the plan was made', () => {
    for (const every of [2, 3, 4] as const) {
      const p = plan(every);
      expect(new Date(lastDue(p, at('2026-12-07T08:00:00'))!).toString()).toContain('Sun Dec 06 2026');
      const second = new Date(2026, 11, 6 + every * 7, 18);
      expect(lastDue(p, new Date(second.getTime() - 60_000))).toBe(new Date(2026, 11, 6, 18).getTime());
      expect(lastDue(p, second)).toBe(second.getTime());
      expect(nextDue(p, at('2026-12-07T08:00:00'))).toBe(second.getTime());
    }
  });
  it('a plan made on the day its evening hasn’t come yet is due that evening; made after it, next time', () => {
    const morning: ShopPlan = { day: 6, every: 1, from: new Date(2026, 11, 6, 9).toISOString() };
    expect(lastDue(morning, new Date(2026, 11, 6, 19))).toBe(new Date(2026, 11, 6, 18).getTime());
    const night: ShopPlan = { day: 6, every: 1, from: new Date(2026, 11, 6, 21).toISOString() };
    expect(lastDue(night, new Date(2026, 11, 7, 9))).toBeUndefined();
    expect(nextDue(night, new Date(2026, 11, 7, 9))).toBe(new Date(2026, 11, 13, 18).getTime());
  });
  it('words', () => {
    expect([1, 2, 3, 4].map(everyWords)).toEqual(['Every week', 'Every 2 weeks', 'Every 3 weeks', 'Every 4 weeks']);
    expect(addNight(6)).toBe('Sunday night');
    expect(addNight(0)).toBe('Monday night');
    expect(weeklyWords(['Milk'])).toBe('Milk is back on your shopping list for next time.');
    expect(weeklyWords(['Bread', 'Eggs', 'Milk', 'Rice'])).toBe('Bread, Eggs and 2 more are back on your shopping list for next time.');
  });
});

describe('weekly items go back on the list', () => {
  it('nothing happens until a day is chosen; then each round adds what isn’t already there, once', async () => {
    await group('g1', 'Milk');
    await group('g2', 'Bread');
    await setWeekly('g1', true);
    await setWeekly('g2', true);
    expect(await addWeeklyToList(new Date(2030, 0, 1))).toEqual([]);
    expect(await shopPlan()).toBeUndefined();

    const p = await setShopPlan(6, 1);
    expect((await getSettings()).bigShop).toEqual(p);
    const first = nextDue(p, new Date());
    expect(await addWeeklyToList(new Date(first - 1000))).toEqual([]);
    expect(await addWeeklyToList(new Date(first + 1000))).toEqual(['Bread', 'Milk']);
    const list = await allListEntries();
    expect(list.map((e) => [e.text, e.groupId, e.qty, e.checked]).sort()).toEqual([['Bread', 'g2', 1, false], ['Milk', 'g1', 1, false]]);
    expect(list.map((e) => e.id).sort()).toEqual([`wk-g1-${first}`, `wk-g2-${first}`]);
    // opened again the same week: nothing more
    expect(await addWeeklyToList(new Date(first + 3 * 86_400_000))).toEqual([]);
    expect(await allListEntries()).toHaveLength(2);

    // the next round: Milk was bought (ticked), Bread is still on the list unticked
    await updateListEntry(list.find((e) => e.groupId === 'g1')!.id, { checked: true });
    expect(await addWeeklyToList(new Date(first + 7 * 86_400_000 + 1000))).toEqual(['Milk']);
    expect((await allListEntries()).filter((e) => !e.checked).map((e) => e.text).sort()).toEqual(['Bread', 'Milk']);
  });

  it('stopping an item, or deleting it from the pantry, takes it out', async () => {
    await group('g1', 'Milk');
    await setWeekly('g1', true);
    await setWeekly('gone', true);
    await setWeekly('g1', false);
    const p = await setShopPlan(6, 1);
    expect(await addWeeklyToList(new Date(nextDue(p, new Date()) + 1000))).toEqual([]);
    expect([...(await weeklyItems())]).toEqual([]);
  });

  it('changing the day or how often starts fresh: nothing is owed for the old plan', async () => {
    await group('g1', 'Milk');
    await setWeekly('g1', true);
    const p = await setShopPlan(6, 1);
    const due = nextDue(p, new Date());
    expect(await addWeeklyToList(new Date(due + 1000))).toEqual(['Milk']);
    await deleteListEntries((await allListEntries()).map((e) => e.id));
    const q = await setShopPlan(2, 2);
    expect(q.every).toBe(2);
    expect(await addWeeklyToList(new Date())).toEqual([]);
    expect(await setShopPlan(2, 2)).toEqual(q); // the same again changes nothing
  });
});

describe('in a household the items and the plan are everyone’s', () => {
  const join = () =>
    runOps([
      { sql: "INSERT OR REPLACE INTO sync_meta (key, value) VALUES ('applying', '1')" },
      { sql: "INSERT OR REPLACE INTO household (k, v) VALUES ('owner', 'x')" },
      { sql: "DELETE FROM sync_meta WHERE key = 'applying'" },
    ]);
  const row = async (k: string) => (await queryRows<{ v: string }>('SELECT v FROM household_settings WHERE k = ?', [k]))[0]?.v;

  it('items are rows, the plan is one row, and the round another phone already added isn’t added again', async () => {
    await join();
    await group('g1', 'Milk');
    await setWeekly('g1', true);
    expect(await row('weekly:g1')).toBeTruthy();
    const p = await setShopPlan(6, 2);
    expect(JSON.parse((await row('weekly-plan'))!)).toMatchObject({ day: 6, every: 2 });
    const due = nextDue(p, new Date());
    // another phone ran this round (its row says so), and the line was bought and cleared since
    await runOps([{ sql: 'UPDATE household_settings SET v = ? WHERE k = ?', params: [JSON.stringify({ ...p, ran: due }), 'weekly-plan'] }]);
    expect(await addWeeklyToList(new Date(due + 1000))).toEqual([]);
    // the round after is this phone's to add, and it says so for the others
    const next = due + 14 * 86_400_000;
    expect(await addWeeklyToList(new Date(next + 1000))).toEqual(['Milk']);
    expect(JSON.parse((await row('weekly-plan'))!).ran).toBe(lastDue(p, new Date(next + 1000)));
  });

  it('a plan another phone made is the one followed here', async () => {
    await join();
    await runOps([{ sql: 'INSERT INTO household_settings (k, v) VALUES (?, ?)', params: ['weekly-plan', JSON.stringify({ day: 3, every: 4, from: '2026-11-30T00:00:00.000Z', ran: 0 })] }]);
    expect(await shopPlan()).toEqual({ day: 3, every: 4, from: '2026-11-30T00:00:00.000Z' });
    await runOps([{ sql: 'UPDATE household_settings SET v = ? WHERE k = ?', params: ['{"day":9}', 'weekly-plan'] }]);
    expect(await shopPlan()).toBeUndefined(); // a row that isn't a plan is passed over
  });
});

// 1.0.0: two repeats on the same day: milk every week, cream cheese every 2 weeks.
describe('1.0.0: a second repeat', () => {
  it('this coming shop or the next: the rounds are the evenings after the shop before', async () => {
    const { secondFrom, firstShopOf, repeatOf } = await import('./weekly');
    // Thursday 3 Dec 2026, a Sunday shop
    const now = new Date(2026, 11, 3, 10);
    const thisOne = secondFrom(0, 'this', now);
    const nextOne = secondFrom(0, 'next', now);
    expect(firstShopOf(0, { every: 2, from: thisOne }).toDateString()).toBe(new Date(2026, 11, 6).toDateString());
    expect(firstShopOf(0, { every: 2, from: nextOne }).toDateString()).toBe(new Date(2026, 11, 13).toDateString());
    const p: ShopPlan = { day: 0, every: 1, from: now.toISOString(), second: { every: 2, from: nextOne } };
    // next Sunday (13 Dec): it goes on the list Monday 7 Dec, 6 pm, then every 2 weeks
    expect(new Date(nextDue(repeatOf(p, 2)!, now)).toString()).toContain('Mon Dec 07 2026 18:00');
    expect(new Date(nextDue(repeatOf(p, 2)!, new Date(2026, 11, 8))).toString()).toContain('Mon Dec 21 2026 18:00');
    // this Sunday (6 Dec): bought then as usual; first added Monday 14 Dec, for the 20th
    const q: ShopPlan = { ...p, second: { every: 2, from: thisOne } };
    expect(new Date(nextDue(repeatOf(q, 2)!, new Date(2026, 11, 3, 10))).toString()).toContain('Mon Dec 14 2026 18:00');
  });
  it('each item is in one repeat; each repeat adds its own on its own rounds', async () => {
    const { weeklyOf } = await import('./weekly');
    await group('milk', 'Milk');
    await group('cc', 'Cream cheese');
    // made on Thursday 3 Dec, Sunday shop: every week, and every 2 weeks first bought next Sunday (13 Dec)
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 3, 10));
    try {
      await setShopPlan(0, 1, { every: 2, start: 'next' });
    } finally {
      vi.useRealTimers();
    }
    const p = await shopPlan();
    expect(p?.second?.every).toBe(2);
    await setWeekly('milk', true, 1);
    await setWeekly('cc', true, 1);
    await setWeekly('cc', true, 2); // moves it
    expect([...(await weeklyOf()).entries()].sort()).toEqual([
      ['cc', 2],
      ['milk', 1],
    ]);
    expect([...(await weeklyItems())]).toEqual(['milk']);
    // Monday 7 Dec, 7 pm: both repeats' first round
    expect(await addWeeklyToList(new Date(2026, 11, 7, 19))).toEqual(['Cream cheese', 'Milk']);
    expect((await allListEntries()).map((e) => e.id.split('-')[0]).sort()).toEqual(['wk', 'wk2']);
    await deleteListEntries((await allListEntries()).map((e) => e.id));
    // Monday 14 Dec: milk again, cream cheese not till the 21st
    expect(await addWeeklyToList(new Date(2026, 11, 14, 19))).toEqual(['Milk']);
    await deleteListEntries((await allListEntries()).map((e) => e.id));
    expect(await addWeeklyToList(new Date(2026, 11, 21, 19))).toEqual(['Cream cheese', 'Milk']);
  });
  it('a phone with a plan already keeps one repeat until a second is turned on; null takes it away', async () => {
    await setShopPlan(6, 1);
    expect((await shopPlan())?.second).toBeUndefined();
    await setShopPlan(6, 1, { every: 2, start: 'this' });
    expect((await shopPlan())?.second?.every).toBe(2);
    await setShopPlan(6, 1);
    expect((await shopPlan())?.second?.every).toBe(2); // left out: kept
    await setShopPlan(6, 1, null);
    expect((await shopPlan())?.second).toBeUndefined();
    expect((await getSettings()).bigShop2).toBeUndefined();
  });
});
