import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// 0.15.2: the iPhone's price check saves what it finds in lots (one write and one refresh of the
// screens for every SAVE_EVERY products, not one for each), and one that was cut off carries on from
// where it got to, unless that was more than a day ago.

const searched: string[] = [];
let price = 2;
vi.mock('../stores', () => ({
  adapterFor: () => ({
    search: async (q: string) => {
      searched.push(q);
      const n = q.replace('Thing ', '');
      return [
        {
          storeProductId: 'sp' + n,
          price,
          isSpecial: false,
          memberOnly: false,
          imageUrl: 'https://img/' + n,
        },
      ];
    },
  }),
}));

const { addGroup, addProduct, addReading, ensureDefaults, initDb, readingsFor, getKV, putKV, updateSettings, snapshot } = await import('./db');
const { createSqlJsDriver } = await import('./sql/sqljs');
const { onChange } = await import('./live');
const { checkBySearch, unfinishedCheck, SAVE_EVERY, SHARE_EVERY, setHouseholdSwap } = await import('./check');
const { PROGRESS_KEY, carryOn, RESUME_FOR_MS } = await import('./checkProgress');

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

const COUNT = 45;
const ids = Array.from({ length: COUNT }, (_, i) => 'p' + i);
beforeEach(async () => {
  searched.length = 0;
  price = 2;
  await initDb(await createSqlJsDriver({ load: async () => SQL }));
  await ensureDefaults();
  await updateSettings({ enabledChains: ['coles'] } as never);
  for (const [i, id] of ids.entries()) {
    await addProduct({
      id,
      chain: 'coles',
      name: 'Thing ' + i,
      storeProductId: 'sp' + i,
      createdAt: '',
    } as never);
    await addGroup({
      id: 'g' + i,
      name: 'Thing ' + i,
      usualProductId: id,
      sameProductIds: [],
      altProductIds: [],
      alertLevel: 'good',
      createdAt: '',
    });
  }
});
afterEach(() => vi.useRealTimers());

const saved = async () => [...(await readingsFor(ids)).values()].reduce((n, r) => n + r.length, 0);

describe("the iPhone's price check", () => {
  it('saves in lots, so the screens re-read a few times rather than once a product', async () => {
    let refreshes = 0;
    const stop = onChange(() => refreshes++);
    const r = await checkBySearch();
    stop();
    expect(r).toMatchObject({ checked: COUNT, updated: COUNT });
    expect(await saved()).toBe(COUNT);
    expect(refreshes).toBeLessThanOrEqual(Math.ceil(COUNT / SAVE_EVERY) + 1);
    // Photos came in the same writes.
    expect((await snapshot()).products.filter((p) => p.imageUrl).length).toBe(COUNT);
    // Finished: nothing to carry on with.
    expect(await unfinishedCheck()).toBe(false);
  });

  it('carries on from where a check that was cut off got to', async () => {
    let steps: number[] = [];
    await expect(
      checkBySearch((done) => {
        steps.push(done);
        if (done === 30) throw new Error('cut off');
      }),
    ).rejects.toThrow('cut off');
    // What it found before it was cut off is saved, with how far it got.
    expect(await saved()).toBe(30);
    expect(await unfinishedCheck()).toBe(true);
    expect((await getKV<{ done: string[] }>(PROGRESS_KEY))!.done).toHaveLength(30);

    searched.length = 0;
    steps = [];
    const r = await checkBySearch((done) => steps.push(done));
    // Only the 15 it hadn't got to, and the count carries on from 30 of 45.
    expect(searched).toHaveLength(COUNT - 30);
    expect(steps[0]).toBe(30);
    expect(steps.at(-1)).toBe(COUNT);
    expect(r.checked).toBe(COUNT - 30);
    expect(await saved()).toBe(COUNT);
    expect(await unfinishedCheck()).toBe(false);
  });

  it('starts again when the cut-off check is more than a day old', async () => {
    await putKV(PROGRESS_KEY, {
      started: new Date(Date.now() - RESUME_FOR_MS - 60_000).toISOString(),
      done: ids.slice(0, 40),
    });
    expect(await unfinishedCheck()).toBe(false);
    await checkBySearch();
    expect(searched).toHaveLength(COUNT);
  });

  it("doesn't put how far it got into a backup", async () => {
    await putKV(PROGRESS_KEY, {
      started: new Date().toISOString(),
      done: ['p1'],
    });
    expect((await snapshot()).kv.some((k) => k.key === PROGRESS_KEY)).toBe(false);
  });
});

describe('carryOn', () => {
  const now = Date.parse('2026-11-26T04:00:00.000Z');
  it('keeps what was done less than a day ago, and starts fresh otherwise', () => {
    expect(carryOn({ started: '2026-11-26T01:00:00.000Z', done: ['a'] }, now)).toEqual({ started: '2026-11-26T01:00:00.000Z', done: ['a'] });
    expect(carryOn({ started: '2026-11-25T03:00:00.000Z', done: ['a'] }, now).done).toEqual([]);
    expect(carryOn(undefined, now).done).toEqual([]);
    expect(carryOn(null as never, now).done).toEqual([]);
    // A start in the future (the clock was changed) or nonsense starts fresh too.
    expect(carryOn({ started: '2026-11-27T01:00:00.000Z', done: ['a'] }, now).done).toEqual([]);
    expect(carryOn({ started: 'soon', done: ['a'] }, now).done).toEqual([]);
  });

  // 0.20.0: one check for the household.
  describe('shared with the household', () => {
    const fromAnother = (id: string, date = new Date().toISOString()) =>
      addReading({ productId: id, date, price: 2, isSpecial: false, memberOnly: false, source: 'auto' });
    afterEach(() => setHouseholdSwap(undefined));

    it('an automatic check syncs first and leaves out what another phone read from the shop today', async () => {
      let swaps = 0;
      // The sync brings the other phone's 4 am check: everything but three products.
      setHouseholdSwap(async () => {
        if (swaps++ === 0) for (const id of ids.slice(3)) await fromAnother(id);
      });
      const r = await checkBySearch(undefined, undefined, { shared: true });
      expect(swaps).toBeGreaterThanOrEqual(1);
      expect(r).toMatchObject({ checked: 3, updated: 3, shared: COUNT - 3, complete: true });
      expect(searched.sort()).toEqual(['Thing 0', 'Thing 1', 'Thing 2']);
      // Every product has one price for today: none read twice.
      expect(await saved()).toBe(COUNT);
    });

    it('everything already checked: nothing is asked of the shops at all', async () => {
      setHouseholdSwap(async () => {
        for (const id of ids) if (!(await readingsFor([id])).get(id)?.length) await fromAnother(id);
      });
      const r = await checkBySearch(undefined, undefined, { shared: true });
      expect(r).toMatchObject({ checked: 0, shared: COUNT, complete: true });
      expect(searched).toEqual([]);
    });

    it("yesterday's prices, and prices typed by hand, don't count: those are checked", async () => {
      const yesterday = new Date(Date.now() - 30 * 3600_000).toISOString();
      setHouseholdSwap(async () => undefined);
      await fromAnother('p0', yesterday);
      await addReading({ productId: 'p1', date: new Date().toISOString(), price: 2, isSpecial: false, memberOnly: false, source: 'manual' });
      const r = await checkBySearch(undefined, undefined, { shared: true });
      expect(r.checked).toBe(COUNT);
      expect(r.shared).toBeUndefined();
    });

    it('a Check now by hand checks everything, whatever the others have done', async () => {
      let swaps = 0;
      setHouseholdSwap(async () => void swaps++);
      for (const id of ids.slice(5)) await fromAnother(id);
      const r = await checkBySearch();
      expect(swaps).toBe(0);
      expect(r.checked).toBe(COUNT);
    });

    it('two phones at the same hour: it swaps again every so often and drops what the other has done meanwhile', async () => {
      let swaps = 0;
      setHouseholdSwap(async () => {
        swaps++;
        // At the second swap, the other phone has done the rest.
        if (swaps === 2) for (const id of ids) if (!(await readingsFor([id])).get(id)?.length) await fromAnother(id);
      });
      const r = await checkBySearch(undefined, undefined, { shared: true });
      expect(swaps).toBe(2);
      expect(r.checked).toBe(SHARE_EVERY - 1);
      expect(r.shared).toBe(COUNT - (SHARE_EVERY - 1));
      expect(r.complete).toBe(true);
    });

    it('no household (the sync fails or there is none): everything is checked here, as before', async () => {
      setHouseholdSwap(async () => {
        throw new Error('not paired');
      });
      const r = await checkBySearch(undefined, undefined, { shared: true });
      expect(r.checked).toBe(COUNT);
    });
  });
});
