// 0.20.0: a shopping trip the household can see, and carry on.
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { settingChangeOk } from './sharedSettings';

const { ensureDefaults, initDb, queryRows, runOps } = await import('./db');
const { createSqlJsDriver } = await import('./sql/sqljs');
const { asMine, endSharedTrip, othersTrips, parseShared, resetSharedTrip, setTripName, shareTrip, SHARE_EVERY_MS, stillShopping, tripValue, tripWords, TRIP_ACTIVE_MS } = await import('./sharedTrip');
const { TRIP_KEEP_MS } = await import('./trip');

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});
const NOW = Date.UTC(2026, 10, 29, 6, 0, 0);
const trip = (more: Record<string, unknown> = {}) => ({ section: 'pantry', chosen: ['woolworths', 'coles'], skip: [], at: 'woolworths', doneAt: [], gotAt: [] as [string, string][], open: true, saved: NOW, ...more });
const rows = () => queryRows<{ k: string; v: string }>("SELECT k, v FROM household_settings WHERE k LIKE 'trip:%'");
const household = () => runOps([{ sql: "INSERT OR REPLACE INTO household (k, v) VALUES ('owner', 'x')" }]);

beforeEach(async () => {
  await initDb(await createSqlJsDriver({ load: async () => SQL }));
  await ensureDefaults();
  resetSharedTrip();
  setTripName(async () => 'Sam');
});

describe('a shopping trip the household can see', () => {
  it('not in a household: nothing is written', async () => {
    expect(await shareTrip(trip(), NOW)).toBe(false);
    expect(await rows()).toEqual([]);
  });

  it("in a household: this phone's trip is a row the others get, with who and where; never shown back to this phone", async () => {
    await household();
    expect(await shareTrip(trip(), NOW)).toBe(true);
    const [r] = await rows();
    expect(r!.k).toBe('trip:pantry');
    expect(JSON.parse(r!.v)).toMatchObject({ name: 'Sam', section: 'pantry', chosen: ['woolworths', 'coles'], open: true });
    // It's noted for sync like any household row.
    expect(await queryRows("SELECT 1 FROM sync_log WHERE tbl = 'household_settings' AND pk = 'trip:pantry' AND deleted = 0")).toHaveLength(1);
    expect(await othersTrips(NOW)).toEqual([]);
    // The row is one that phones and servers take in (the household table's own rule), old versions too.
    const room = { has: () => false, count: () => 0, added: () => undefined };
    expect(settingChangeOk(r!.k, r, false, room)).toBe(true);
  });

  it('while only ticks change it is written every so often, not at each tick; a shop done or stepping out goes straight away', async () => {
    await household();
    expect(await shareTrip(trip(), NOW)).toBe(true);
    expect(await shareTrip(trip({ gotAt: [['l1', 'woolworths']], saved: NOW + 2000 }), NOW + 2000)).toBe(false);
    expect(await shareTrip(trip({ doneAt: ['woolworths'], at: 'coles', saved: NOW + 3000 }), NOW + 3000)).toBe(true);
    expect(await shareTrip(trip({ doneAt: ['woolworths'], at: 'coles', gotAt: [['l2', 'coles']], saved: NOW + 3000 + SHARE_EVERY_MS }), NOW + 3000 + SHARE_EVERY_MS)).toBe(true);
    expect(await shareTrip(trip({ doneAt: ['woolworths'], at: 'coles', open: false, saved: NOW + 40_000 }), NOW + 40_000)).toBe(true);
  });

  it("another phone's trip: shown as still shopping, then as left unfinished; carried on, or ended by starting fresh", async () => {
    await runOps([{ sql: 'INSERT INTO household_settings (k, v) VALUES (?, ?)', params: ['trip:pantry', tripValue(trip({ doneAt: ['woolworths'], at: 'coles', gotAt: [['l1', 'woolworths']] }), 'a1b2c3d4e5f60718', 'Sarah')] }]);
    const [t] = await othersTrips(NOW + 60_000);
    expect(t).toMatchObject({ by: 'a1b2c3d4e5f60718', name: 'Sarah', at: 'coles', doneAt: ['woolworths'] });
    const shop = (id: string) => ({ woolworths: 'Woolworths', coles: 'Coles' })[id] ?? id;
    expect(stillShopping(t!, NOW + 60_000)).toBe(true);
    expect(tripWords(t!, shop, NOW + 60_000)).toBe('Sarah is shopping at Woolworths and Coles now');
    expect(stillShopping(t!, NOW + TRIP_ACTIVE_MS + 1)).toBe(false);
    expect(tripWords(t!, shop, NOW + 20 * 60_000)).toBe('Sarah left a shop unfinished 20 minutes ago (Woolworths and Coles)');
    // Carried on here: the same shops, the ones done, where each thing was ticked; stepped out, so the list offers Resume.
    expect(asMine(t!)).toEqual({ section: 'pantry', chosen: ['woolworths', 'coles'], skip: [], at: 'coles', doneAt: ['woolworths'], gotAt: [['l1', 'woolworths']], open: false });
    // Yesterday's is forgotten.
    expect(await othersTrips(NOW + TRIP_KEEP_MS + 1)).toEqual([]);
    await endSharedTrip('pantry');
    expect(await rows()).toEqual([]);
    expect(await queryRows("SELECT deleted FROM sync_log WHERE tbl = 'household_settings' AND pk = 'trip:pantry'")).toEqual([{ deleted: 1 }]);
  });

  it('a long trip still fits a row: where each thing was ticked is left out rather than the trip', () => {
    const many = Array.from({ length: 300 }, (_, i) => [`0f8fad5b-d9cb-469f-a165-70867728950e-${i}`, 'woolworths'] as [string, string]);
    const v = tripValue(trip({ gotAt: many }), 'a1b2c3d4e5f60718', 'Sam');
    expect(v.length).toBeLessThanOrEqual(3600);
    expect(parseShared('trip:pantry', v, NOW)).toMatchObject({ chosen: ['woolworths', 'coles'], gotAt: [] });
  });

  it("odd rows are not trips: another list's key, no shopper, rubbish", () => {
    const v = tripValue(trip(), 'a1b2c3d4e5f60718', '');
    expect(parseShared('trip:keg', v, NOW)).toBeUndefined();
    expect(parseShared('trip:pantry', v, NOW)?.name).toBe('Someone');
    expect(parseShared('trip:pantry', JSON.stringify({ ...trip(), by: 'not ok!' }), NOW)).toBeUndefined();
    expect(parseShared('trip:pantry', 'nonsense', NOW)).toBeUndefined();
    expect(parseShared('shop:coles', v, NOW)).toBeUndefined();
  });
});
