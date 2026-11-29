// 0.20.0: Resync never merges what starts being shared: one copy or the other.
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

const { addCard, allCards, ensureDefaults, initDb, queryRows, runOps } = await import('./db');
const { createSqlJsDriver } = await import('./sql/sqljs');
const { askFullCompare, dropOthers, idsOf, resyncWords, runResync, touchMine, wipeKind } = await import('./resync');

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});
beforeEach(async () => {
  await initDb(await createSqlJsDriver({ load: async () => SQL }));
  await ensureDefaults();
});

const card = (id: string, label: string) => addCard({ id, label, number: '1234567890', program: 'other', createdAt: '2026-01-01T00:00:00.000Z' } as never);
/** A card arriving from the household, as the sync engine writes it: not noted as this phone's change. */
const fromHousehold = (id: string, name: string) =>
  runOps([
    { sql: "INSERT OR REPLACE INTO sync_meta (key, value) VALUES ('applying', '1')" },
    { sql: "INSERT OR REPLACE INTO cards (id, label, number, program, created_at) VALUES (?, ?, '999', 'other', '2026-01-01')", params: [id, name] },
    { sql: "DELETE FROM sync_meta WHERE key = 'applying'" },
  ]);
const logged = async (tbl: string) => queryRows<{ pk: string; deleted: number }>('SELECT pk, deleted FROM sync_log WHERE tbl = ? ORDER BY pk', [tbl]);
const names = async () => (await allCards()).map((c) => c.label).sort();

describe('Resync', () => {
  it("Use the household's: this phone's copy goes quietly (no deletions for the others), then theirs comes in", async () => {
    await card('mine1', 'My Flybuys');
    await card('mine2', 'My Rewards');
    const shared: unknown[] = [];
    const r = await runResync(
      { on: [{ kind: 'cards', use: 'theirs' }], off: [] },
      {
        share: async (k) => void shared.push(k),
        sync: async () => {
          // The engine was asked for a full compare.
          expect(await queryRows("SELECT 1 FROM sync_meta WHERE key = 'resync'")).toHaveLength(1);
          await fromHousehold('theirs1', 'House Flybuys');
          return { received: 1, sent: 0, reached: 1 };
        },
      },
    );
    expect(shared).toEqual([{ on: ['cards'], off: [] }]);
    expect(await names()).toEqual(['House Flybuys']);
    // Nothing of this phone's old cards is left to send, as a record or as a deletion.
    expect(await logged('cards')).toEqual([]);
    expect(r).toMatchObject({ removedHere: 2, removedForAll: 0, received: 1, reached: true });
    expect(await queryRows("SELECT 1 FROM sync_meta WHERE key = 'applying'")).toEqual([]);
  });

  it("Use the household's when the household has none (nobody shared them yet, or it couldn't be reached): this phone's are kept, and shared", async () => {
    await card('mine1', 'My Flybuys');
    let rounds = 0;
    const r = await runResync({ on: [{ kind: 'cards', use: 'theirs' }], off: [] }, { share: async () => undefined, sync: async () => void rounds++ });
    expect(await names()).toEqual(['My Flybuys']);
    // Back as an ordinary record, so it goes to the household.
    expect(await logged('cards')).toEqual([{ pk: 'mine1', deleted: 0 }]);
    expect(r).toMatchObject({ removedHere: 0, keptMine: ['cards'] });
    expect(rounds).toBe(2);
    expect(resyncWords(r, 'your server')).toMatch(/had no cards of its own, so this phone's were kept/);
  });

  it("Keep mine: the household's comes in, this phone's wins, and what only the household had is deleted for everyone", async () => {
    await card('mine1', 'My Flybuys');
    await card('same', 'Mine, newer');
    let rounds = 0;
    const r = await runResync(
      { on: [{ kind: 'cards', use: 'mine' }], off: [] },
      {
        share: async () => undefined,
        sync: async () => {
          if (rounds++ === 0) await fromHousehold('theirs1', 'House Flybuys');
          return { received: rounds === 1 ? 1 : 0, sent: 2, reached: 1 };
        },
      },
    );
    expect(rounds).toBe(2);
    expect(await names()).toEqual(['Mine, newer', 'My Flybuys']);
    // The household's card is a deletion to send; this phone's own are records to send.
    const log = await logged('cards');
    expect(log).toEqual([
      { pk: 'mine1', deleted: 0 },
      { pk: 'same', deleted: 0 },
      { pk: 'theirs1', deleted: 1 },
    ]);
    expect(r).toMatchObject({ removedHere: 0, removedForAll: 1 });
  });

  it('stopping sharing: Delete from this phone removes it quietly; Keep what\'s here leaves it', async () => {
    await card('c1', 'Flybuys');
    await runResync({ on: [], off: [{ kind: 'cards', wipe: false }] }, { share: async () => undefined, sync: async () => ({ reached: 1 }) });
    expect(await names()).toEqual(['Flybuys']);
    const r = await runResync({ on: [], off: [{ kind: 'cards', wipe: true }] }, { share: async () => undefined, sync: async () => ({ reached: 1 }) });
    expect(await names()).toEqual([]);
    expect(await logged('cards')).toEqual([]);
    expect(r.removedHere).toBe(1);
  });

  it('a tab is its items and list lines; other tabs and the pantry are never touched', async () => {
    await runOps([
      { sql: "INSERT INTO items (id, name, section, same_product_ids, alt_product_ids, alert_level, created_at) VALUES ('i1', 'Beer', 'keg', '[]', '[]', 'good', ''), ('i2', 'Milk', 'pantry', '[]', '[]', 'good', '')" },
      { sql: "INSERT INTO list_entries (id, text, section, created_at) VALUES ('l1', 'Wine', 'keg', ''), ('l2', 'Bread', 'pantry', '')" },
    ]);
    expect((await idsOf('keg')).get('items')).toEqual(new Set(['i1']));
    expect(await wipeKind('keg')).toBe(2);
    expect((await queryRows<{ id: string }>('SELECT id FROM items')).map((r) => r.id)).toEqual(['i2']);
    expect((await queryRows<{ id: string }>('SELECT id FROM list_entries')).map((r) => r.id)).toEqual(['l2']);
    expect((await logged('items')).map((r) => r.pk)).toEqual(['i2']);
  });

  it('the pieces: touching marks mine as changed now; dropping others is an ordinary deletion; the words', async () => {
    await fromHousehold('h1', 'House');
    await card('m1', 'Mine');
    const mine = new Map([['cards', new Set(['m1'])]]);
    await touchMine('cards');
    expect(await dropOthers('cards', mine)).toBe(1);
    expect(await names()).toEqual(['Mine']);
    await askFullCompare();
    expect(await queryRows("SELECT value FROM sync_meta WHERE key = 'resync'")).toEqual([{ value: '1' }]);
    expect(resyncWords({ received: 12, sent: 3, removedHere: 2, removedForAll: 0, reached: true, keptMine: [] }, 'your server')).toBe('Compared everything with your server: 12 came in, 3 went out. 2 removed from this phone.');
    expect(resyncWords({ received: 0, sent: 0, removedHere: 0, removedForAll: 0, reached: false, keptMine: [] }, 'the other phones')).toMatch(/Couldn't reach the other phones/);
  });
});
