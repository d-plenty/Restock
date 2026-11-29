// 0.20.1: ticked lines clear themselves 24 hours after they were ticked, unless that's turned off.
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

const { addListEntry, allListEntries, ensureDefaults, initDb, onBeforeListDelete, queryRows, runOps, updateEntryOp, updateSettings } = await import('./db');
const { createSqlJsDriver } = await import('./sql/sqljs');
const { autoClearOn, clearOldTicks, oldTicks } = await import('./listAutoClear');

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});
beforeEach(async () => {
  await initDb(await createSqlJsDriver({ load: async () => SQL }));
  await ensureDefaults();
  onBeforeListDelete(undefined);
});

const HOUR = 3_600_000;
const NOW = Date.parse('2026-12-01T10:00:00.000Z');
const line = (id: string, section = 'pantry') => addListEntry({ id, text: id, qty: 1, checked: false, section, createdAt: new Date(NOW - 72 * HOUR).toISOString() } as never);
const tick = async (id: string, hoursAgo: number) => runOps([updateEntryOp(id, { checked: true }, NOW - hoursAgo * HOUR)!]);
const left = async () => (await allListEntries()).map((e) => e.id).sort();

describe('ticked lines clear after 24 hours', () => {
  it('each line goes 24 hours after its own tick; unticked lines and newer ticks stay', async () => {
    for (const id of ['milk', 'bread', 'eggs', 'tea']) await line(id);
    await tick('milk', 25);
    await tick('bread', 24);
    await tick('eggs', 23.9);
    expect((await oldTicks(NOW)).sort()).toEqual(['bread', 'milk']);
    expect(await clearOldTicks(NOW)).toBe(2);
    expect(await left()).toEqual(['eggs', 'tea']);
    // an hour on, the next one is due
    expect(await clearOldTicks(NOW + HOUR)).toBe(1);
    expect(await left()).toEqual(['tea']);
    expect(await clearOldTicks(NOW + 100 * HOUR)).toBe(0);
  });

  it('every list: General and a custom tab too', async () => {
    await line('stamps', 'general');
    await line('beer', 'keg');
    await tick('stamps', 30);
    await tick('beer', 30);
    expect(await clearOldTicks(NOW)).toBe(2);
    expect(await left()).toEqual([]);
  });

  it('unticking and ticking again starts the day again', async () => {
    await line('milk');
    await tick('milk', 30);
    await runOps([updateEntryOp('milk', { checked: false }, NOW - 2 * HOUR)!]);
    expect(await clearOldTicks(NOW)).toBe(0);
    await tick('milk', 1);
    expect(await clearOldTicks(NOW)).toBe(0);
    expect(await clearOldTicks(NOW + 23 * HOUR)).toBe(1);
  });

  it('a tick from before ticks had a time goes by when the line was added', async () => {
    await line('old');
    await runOps([{ sql: "UPDATE list_entries SET checked = 1, checked_at = NULL WHERE id = 'old'" }]);
    expect(await clearOldTicks(NOW)).toBe(1);
  });

  it('turned off: nothing is cleared; on again: it is', async () => {
    await line('milk');
    await tick('milk', 48);
    await updateSettings({ listAutoClear: false });
    expect(autoClearOn({ listAutoClear: false })).toBe(false);
    expect(await clearOldTicks(NOW)).toBe(0);
    expect(await left()).toEqual(['milk']);
    await updateSettings({ listAutoClear: undefined });
    expect(autoClearOn({})).toBe(true);
    expect(await clearOldTicks(NOW)).toBe(1);
  });

  it('it clears as the Clear button does: the spending record hears first, and the deletion is noted for the household', async () => {
    let heard = 0;
    onBeforeListDelete(async () => void heard++);
    await line('milk');
    await tick('milk', 25);
    await clearOldTicks(NOW);
    expect(heard).toBe(1);
    expect(await queryRows<{ deleted: number }>("SELECT deleted FROM sync_log WHERE tbl = 'list_entries' AND pk = 'milk'")).toEqual([{ deleted: 1 }]);
  });
});
