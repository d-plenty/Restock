// 0.20.2: gift cards shared with the household, when a phone turns that on (lib/giftShare.ts).
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { GiftCard } from '../types';

const { allCards, allGiftCards, ensureDefaults, getSettings, initDb, queryRows, runOps, saveGiftCard, updateSettings } = await import('./db');
const { createSqlJsDriver } = await import('./sql/sqljs');
const { phoneCards } = await import('./cardStore');
const g = await import('./giftShare');
const { stripCard } = await import('../server-mode/engine');
const { tablesOf } = await import('./resync');

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});
beforeEach(async () => {
  await initDb(await createSqlJsDriver({ load: async () => SQL }));
  await ensureDefaults();
});

const card = (id: string, over: Partial<GiftCard> = {}): GiftCard => ({
  id,
  name: `Card ${id}`,
  barcode: '9300675024235',
  barcodeType: 'EAN',
  number: '6280 0012 3456 7890',
  pin: '1234',
  balance: 50,
  colour: 'navy',
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-11-01T00:00:00.000Z',
  ...over,
});
/** In a household, sharing loyalty cards (what gift sharing rides with). */
const household = (cards = true) =>
  runOps([
    { sql: "INSERT OR REPLACE INTO sync_meta (key, value) VALUES ('applying', '1')" },
    { sql: "INSERT OR REPLACE INTO household (k, v) VALUES ('owner', 'x')" },
    { sql: "INSERT OR REPLACE INTO sync_meta (key, value) VALUES ('share_cards', ?)", params: [cards ? '1' : '0'] },
    { sql: "DELETE FROM sync_meta WHERE key = 'applying'" },
  ]);
/** A row as another phone's sync would write it. */
const fromOther = (c: GiftCard) =>
  runOps([
    { sql: "INSERT OR REPLACE INTO sync_meta (key, value) VALUES ('applying', '1')" },
    { sql: 'INSERT OR REPLACE INTO cards (id, program, label, number, created_at, expiry) VALUES (?,?,?,?,?,?)', params: [`gift:${c.id}`, 'gift', `Gift card: ${c.name}`, g.giftRowValue(c), c.createdAt, c.expiry ?? null] },
    { sql: "DELETE FROM sync_meta WHERE key = 'applying'" },
  ]);
const goneFromOther = (id: string) =>
  runOps([
    { sql: "INSERT OR REPLACE INTO sync_meta (key, value) VALUES ('applying', '1')" },
    { sql: 'DELETE FROM cards WHERE id = ?', params: [`gift:${id}`] },
    { sql: "DELETE FROM sync_meta WHERE key = 'applying'" },
  ]);
const rowIds = async () => (await queryRows<{ id: string }>("SELECT id FROM cards WHERE id LIKE 'gift:%' ORDER BY id")).map((r) => r.id);
const localIds = async () => (await allGiftCards()).map((c) => c.id).sort();

describe('off (as it starts)', () => {
  it('a gift card stays in its own table: no row, nothing for sync to send', async () => {
    await household();
    await saveGiftCard(card('a'));
    expect(await g.mirrorGiftCards()).toEqual({ sent: 0, taken: 0, removed: 0 });
    expect(await rowIds()).toEqual([]);
    expect((await getSettings()).shareGiftCards).toBeUndefined();
  });
  it("the household's shared gift cards aren't shown, as gift cards or as loyalty cards", async () => {
    await household();
    await fromOther(card('theirs'));
    await g.mirrorGiftCards();
    expect(await localIds()).toEqual([]);
    expect(await allCards()).toEqual([]);
  });
  it('it can’t be turned on without loyalty cards shared, or outside a household', async () => {
    await expect(g.startSharingGiftCards()).rejects.toThrow(/loyalty cards/);
    await household(false);
    await expect(g.startSharingGiftCards()).rejects.toThrow(/loyalty cards/);
    expect(await g.giftSharingOn()).toBe(false);
  });
});

describe('on', () => {
  it('this phone’s cards join the household’s, and theirs come here: added together, none replaced', async () => {
    await household();
    await saveGiftCard(card('mine', { photoFront: 'cards/mine-front.jpg', remindDays: 7 }));
    await fromOther(card('theirs', { name: 'Myer', balance: 80 }));
    expect(await g.startSharingGiftCards()).toEqual({ sent: 1, taken: 1, removed: 0 });
    expect(await rowIds()).toEqual(['gift:mine', 'gift:theirs']);
    expect(await localIds()).toEqual(['mine', 'theirs']);
    expect((await allGiftCards()).find((c) => c.id === 'theirs')).toMatchObject({ name: 'Myer', balance: 80, pin: '1234' });
    // settled: a second look changes nothing
    expect(await g.mirrorGiftCards()).toEqual({ sent: 0, taken: 0, removed: 0 });
    // and the row is logged for sync like any card
    expect(await queryRows("SELECT 1 FROM sync_log WHERE tbl = 'cards' AND pk = 'gift:mine'")).toHaveLength(1);
  });

  it('the row is a card row: its secrets in `number` (what a server never keeps), the phone’s own photo and reminder left out', async () => {
    await household();
    await saveGiftCard(card('mine', { photoFront: 'cards/mine-front.jpg', remindDays: 7, expiry: '2027-03-01' }));
    await g.startSharingGiftCards();
    const [row] = await queryRows<Record<string, string>>("SELECT * FROM cards WHERE id = 'gift:mine'");
    expect(row).toMatchObject({ program: 'gift', label: 'Gift card: Card mine', expiry: '2027-03-01' });
    expect(row.number).toContain('"pin":"1234"');
    expect(row.number).not.toMatch(/photoFront|remindDays|mine-front/);
    // a Restock server's copy of the row has no number, PIN or balance in it
    const kept = stripCard(row);
    expect(kept.number).toBe('');
    expect(JSON.stringify(kept)).not.toMatch(/1234|6280|balance/);
    expect(g.giftFromRow(kept.number)).toBeUndefined();
    // and loyalty cards never include it
    expect(await allCards()).toEqual([]);
  });

  it('the newer copy of a card wins, either way; this phone’s photo and reminder stay', async () => {
    await household();
    await saveGiftCard(card('a', { photoBack: 'cards/a-back.jpg', remindDays: 14 }));
    await g.startSharingGiftCards();
    await fromOther(card('a', { balance: 20, updatedAt: '2026-11-20T00:00:00.000Z' }));
    expect(await g.mirrorGiftCards()).toMatchObject({ taken: 1, sent: 0 });
    expect((await allGiftCards())[0]).toMatchObject({ balance: 20, photoBack: 'cards/a-back.jpg', remindDays: 14 });
    // changed here
    await saveGiftCard({ ...(await allGiftCards())[0], balance: 5, updatedAt: '2026-11-25T00:00:00.000Z' });
    expect(await g.mirrorGiftCards()).toMatchObject({ sent: 1, taken: 0 });
    expect(g.giftFromRow((await queryRows<{ number: string }>("SELECT number FROM cards WHERE id = 'gift:a'"))[0].number)?.balance).toBe(5);
    // an older copy arriving late doesn't undo it
    await fromOther(card('a', { balance: 99, updatedAt: '2026-11-10T00:00:00.000Z' }));
    expect(await g.mirrorGiftCards()).toMatchObject({ sent: 1, taken: 0 });
    expect((await allGiftCards())[0].balance).toBe(5);
  });

  it('changed at the same moment on two phones: both settle on the same one', async () => {
    await household();
    const at = '2026-11-20T00:00:00.000Z';
    await saveGiftCard(card('a', { balance: 10, updatedAt: at }));
    await g.startSharingGiftCards();
    await fromOther(card('a', { balance: 30, updatedAt: at }));
    await g.mirrorGiftCards();
    const here = (await allGiftCards())[0].balance;
    const row = g.giftFromRow((await queryRows<{ number: string }>("SELECT number FROM cards WHERE id = 'gift:a'"))[0].number)?.balance;
    expect(here).toBe(row);
    expect(await g.mirrorGiftCards()).toEqual({ sent: 0, taken: 0, removed: 0 });
  });

  it('a shared card someone deletes goes here too; one deleted here goes for the household', async () => {
    await household();
    await saveGiftCard(card('a'));
    await saveGiftCard(card('b'));
    await g.startSharingGiftCards();
    await goneFromOther('a');
    expect(await g.mirrorGiftCards()).toMatchObject({ removed: 1 });
    expect(await localIds()).toEqual(['b']);
    // through the Cards screen's own delete
    await phoneCards.removeGift((await allGiftCards())[0]);
    expect(await rowIds()).toEqual([]);
    expect(await localIds()).toEqual([]);
    expect(await queryRows("SELECT 1 FROM sync_log WHERE tbl = 'cards' AND pk = 'gift:b' AND deleted = 1")).toHaveLength(1);
  });

  it('a card added through the Cards screen is shared straight away', async () => {
    await household();
    await g.startSharingGiftCards();
    await phoneCards.saveGift(card('new'), 'Card added');
    expect(await rowIds()).toEqual(['gift:new']);
  });

  it('a row that can’t be read (damaged, or not a gift card’s) is left alone', async () => {
    await household();
    await g.startSharingGiftCards();
    await runOps([{ sql: "INSERT INTO cards (id, program, label, number, created_at) VALUES ('gift:x', 'gift', 'Gift card: ?', 'not json', '2026-01-01')" }]);
    expect(await g.mirrorGiftCards()).toEqual({ sent: 0, taken: 0, removed: 0 });
    expect(await localIds()).toEqual([]);
  });

  it('loyalty cards stop being shared: gift cards wait, and nothing more is written', async () => {
    await household();
    await g.startSharingGiftCards();
    await household(false);
    await saveGiftCard(card('later'));
    expect(await g.mirrorGiftCards()).toEqual({ sent: 0, taken: 0, removed: 0 });
    expect(await rowIds()).toEqual([]);
  });
});

describe('turning it off', () => {
  const both = async () => {
    await household();
    await phoneCards.saveGift(card('mine'), 'added');
    await fromOther(card('theirs'));
    await g.startSharingGiftCards();
    expect(await localIds()).toEqual(['mine', 'theirs']);
  };
  it('"Delete the others’": the cards that came from other phones leave; the ones made here stay; the household keeps its rows', async () => {
    await both();
    expect(await g.stopSharingGiftCards(true)).toBe(1);
    expect(await localIds()).toEqual(['mine']);
    expect(await rowIds()).toEqual(['gift:mine', 'gift:theirs']);
    expect((await getSettings()).shareGiftCards).toBeUndefined();
    // off: a later change here isn't sent, and theirs don't come back
    await saveGiftCard({ ...card('mine'), balance: 1, updatedAt: '2026-12-01T00:00:00.000Z' });
    expect(await g.mirrorGiftCards()).toEqual({ sent: 0, taken: 0, removed: 0 });
    expect(await localIds()).toEqual(['mine']);
  });
  it('"Keep what’s here": everything stays, as this phone’s own', async () => {
    await both();
    expect(await g.stopSharingGiftCards(false)).toBe(0);
    expect(await localIds()).toEqual(['mine', 'theirs']);
  });
  it('turned on again: nothing is deleted because of the time off', async () => {
    await both();
    await g.stopSharingGiftCards(false);
    await goneFromOther('theirs'); // deleted in the household while this phone wasn't sharing
    await g.startSharingGiftCards();
    // this phone's copy wasn't known as shared any more: it's shared again, not deleted
    expect(await localIds()).toEqual(['mine', 'theirs']);
    expect(await rowIds()).toEqual(['gift:mine', 'gift:theirs']);
  });
});

describe('beside the loyalty cards', () => {
  it('Resync’s loyalty cards (replace, keep mine, delete from this phone) never touch the gift rows', () => {
    expect(tablesOf('cards')).toEqual([{ table: 'cards', where: "id NOT LIKE 'gift:%'", params: [] }]);
  });
  it('the setting is only kept when on', async () => {
    await updateSettings({ shareGiftCards: true });
    expect((await getSettings()).shareGiftCards).toBe(true);
    await updateSettings({ shareGiftCards: undefined });
    expect('shareGiftCards' in (await getSettings())).toBe(false);
  });
});
