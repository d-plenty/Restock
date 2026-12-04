// 0.20.3: "Add when it's on special": a pantry item that waits, and goes on the shopping list by
// itself when a price check finds it on special.
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Recommendation } from './verdict';

let recs: Recommendation[] = [];
vi.mock('./recs', () => ({ loadRecommendations: async () => recs }));

const { allListEntries, ensureDefaults, getKV, initDb, queryRows, runOps } = await import('./db');
const { createSqlJsDriver } = await import('./sql/sqljs');
const { addedWords, addSpecialsToList, onSpecialsAdded, setWaitingForSpecial, specialNow, specialsToListNow, waitingForSpecial } = await import('./waitForSpecial');

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});
beforeEach(async () => {
  await initDb(await createSqlJsDriver({ load: async () => SQL }));
  await ensureDefaults();
  recs = [];
  onSpecialsAdded(undefined);
});

// 1.0.0: on special means Restock's verdict says a sale (good: 15%+ off), not only the shop's sign.
type Kind = 'great' | 'good' | 'small' | 'wait' | 'fake' | 'normal';
const opt = (chain: string, price: number, special: boolean, stale?: 'ended' | 'old', kind: Kind = special ? 'good' : 'normal', size?: { qty: number; multi?: { n: number; total: number } }) => ({
  product: { id: `${chain}:${price}`, chain, storeProductId: `${chain}-${price}`, name: `${chain} pack`, ...(size ? { qty: size.qty, qtyUnit: 'ml' } : {}) },
  role: 'main',
  price,
  unitPrice: price,
  ...(size?.multi ? { multi: size.multi, shelfPrice: price * 1.4 } : {}),
  locked: false,
  stats: { current: { isSpecial: special } },
  verdict: { stale, kind, discount: kind === 'great' ? 0.35 : kind === 'good' ? 0.2 : kind === 'small' ? 0.05 : 0 },
});
const rec = (id: string, name: string, ...options: ReturnType<typeof opt>[]) =>
  ({ group: { id, name, section: 'pantry', alertLevel: 'good', sameProductIds: [], altProductIds: [] }, options }) as unknown as Recommendation;

describe('what counts as on special now', () => {
  it('one of your products on special today, cheapest first', () => {
    expect(specialNow(rec('g', 'Milo', opt('coles', 9, false), opt('woolworths', 6.5, true), opt('aldi', 6, true)))?.product.chain).toBe('aldi');
    expect(specialNow(rec('g', 'Milo', opt('coles', 9, false)))).toBeUndefined();
  });
  it('1.0.0: a fake special, a wait-for-a-better-one or too small a saving for the item’s alerts doesn’t count', () => {
    expect(specialNow(rec('g', 'Air freshener', opt('coles', 6, true, undefined, 'wait')))).toBeUndefined();
    expect(specialNow(rec('g', 'Air freshener', opt('coles', 6, true, undefined, 'fake')))).toBeUndefined();
    expect(specialNow(rec('g', 'Air freshener', opt('coles', 6, true, undefined, 'small')))).toBeUndefined();
    const any = rec('g', 'Air freshener', opt('coles', 6, true, undefined, 'small'));
    (any.group as { alertLevel: string }).alertLevel = 'any';
    expect(specialNow(any)?.product.chain).toBe('coles');
    const great = rec('g', 'Air freshener', opt('coles', 6, true, undefined, 'good'));
    (great.group as { alertLevel: string }).alertLevel = 'great';
    expect(specialNow(great)).toBeUndefined();
  });
  it('1.0.0: a special that’s still dearer than another shop for the same amount doesn’t count (the Sprite)', () => {
    // Woolworths: 10 x 375 mL, 2 for $23 ($11.50 each). Coles: 24 x 375 mL for $23.50, not on special.
    const woolies = opt('woolworths', 11.5, true, undefined, 'good', { qty: 3750, multi: { n: 2, total: 23 } });
    const coles = opt('coles', 23.5, false, undefined, 'normal', { qty: 9000 });
    expect(specialNow(rec('g', 'Sprite', woolies, coles))).toBeUndefined();
    // Coles dearer than that: the Woolworths deal is a real special.
    const dear = opt('coles', 40, false, undefined, 'normal', { qty: 9000 });
    expect(specialNow(rec('g', 'Sprite', woolies, dear))?.product.chain).toBe('woolworths');
  });
  it('a special that has ended, or a price too old to trust, doesn’t count', () => {
    expect(specialNow(rec('g', 'Milo', opt('coles', 6, true, 'ended'), opt('woolworths', 6, true, 'old')))).toBeUndefined();
  });
});

describe('waiting, then on the list', () => {
  it('an item waits until it’s on special, goes on the list once, and stops waiting', async () => {
    await setWaitingForSpecial('g1', true);
    await setWaitingForSpecial('g2', true);
    expect([...(await waitingForSpecial())].sort()).toEqual(['g1', 'g2']);
    recs = [rec('g1', 'Milo', opt('coles', 9, false)), rec('g2', 'Coffee pods', opt('woolworths', 8.5, false))];
    expect(await addSpecialsToList()).toEqual([]);
    expect(await allListEntries()).toHaveLength(0);
    expect((await waitingForSpecial()).size).toBe(2);

    recs = [rec('g1', 'Milo', opt('coles', 6.5, true)), rec('g2', 'Coffee pods', opt('woolworths', 8.5, false))];
    expect(await addSpecialsToList()).toEqual([{ name: 'Milo', chain: 'coles', price: 6.5 }]);
    const list = await allListEntries();
    expect(list.map((e) => [e.text, e.groupId, e.qty, e.checked, e.chain])).toEqual([['Milo', 'g1', 1, false, 'coles']]);
    expect([...(await waitingForSpecial())]).toEqual(['g2']);
    // the next check, still on special: not added again
    expect(await addSpecialsToList()).toEqual([]);
    expect(await allListEntries()).toHaveLength(1);
  });

  it('already on the list: it just stops waiting; no longer in the pantry: forgotten', async () => {
    const { addGroupToList } = await import('./listActions');
    recs = [rec('g1', 'Milo', opt('coles', 6.5, true))];
    await addGroupToList(recs[0].group);
    await setWaitingForSpecial('g1', true);
    await setWaitingForSpecial('gone', true);
    expect(await addSpecialsToList()).toEqual([]);
    expect(await allListEntries()).toHaveLength(1);
    expect((await waitingForSpecial()).size).toBe(0);
  });

  it('turning it off before the special means nothing is added', async () => {
    await setWaitingForSpecial('g1', true);
    await setWaitingForSpecial('g1', false);
    expect(await getKV('waitForSpecial')).toEqual({});
    recs = [rec('g1', 'Milo', opt('coles', 6.5, true))];
    expect(await addSpecialsToList()).toEqual([]);
  });

  it('the person is told what was added, in words; nothing is said when nothing was', async () => {
    const said: string[] = [];
    onSpecialsAdded((a) => said.push(addedWords(a)));
    await specialsToListNow();
    expect(said).toEqual([]);
    await setWaitingForSpecial('g1', true);
    await setWaitingForSpecial('g2', true);
    recs = [rec('g1', 'Milo', opt('coles', 6.5, true)), rec('g2', 'Coffee pods', opt('woolworths', 8.5, false))];
    await specialsToListNow();
    expect(said).toEqual(['Milo is on special ($6.50 at Coles): added to your shopping list.']);
    recs = [rec('g2', 'Coffee pods', opt('woolworths', 4.25, true)), rec('g3', 'Rice', opt('aldi', 2, true))];
    await setWaitingForSpecial('g3', true);
    await specialsToListNow();
    expect(said[1]).toBe('2 things you were waiting for are on special: added to your shopping list.');
  });
});

// Shared with the household: rows of its settings (wait:<item id>), which every phone and the server carry.
describe('in a household, the wait is the household’s', () => {
  const join = () =>
    runOps([
      { sql: "INSERT OR REPLACE INTO sync_meta (key, value) VALUES ('applying', '1')" },
      { sql: "INSERT OR REPLACE INTO household (k, v) VALUES ('owner', 'x')" },
      { sql: "DELETE FROM sync_meta WHERE key = 'applying'" },
    ]);
  const rows = async () => (await queryRows<{ k: string; v: string }>("SELECT k, v FROM household_settings WHERE k LIKE 'wait:%' ORDER BY k")).map((r) => r.k);

  it('asking writes a row everyone gets; stopping deletes it', async () => {
    await join();
    await setWaitingForSpecial('g1', true);
    expect(await rows()).toEqual(['wait:g1']);
    expect(await getKV('waitForSpecial')).toBeUndefined();
    await setWaitingForSpecial('g1', false);
    expect(await rows()).toEqual([]);
  });

  it('a row another phone wrote counts here, and this phone’s price check can be the one that adds it', async () => {
    await join();
    await runOps([{ sql: 'INSERT INTO household_settings (k, v) VALUES (?, ?)', params: ['wait:g1', JSON.stringify({ at: '2026-11-30T01:00:00.000Z' })] }]);
    expect([...(await waitingForSpecial())]).toEqual(['g1']);
    recs = [rec('g1', 'Milo', opt('coles', 6.5, true))];
    expect(await addSpecialsToList()).toEqual([{ name: 'Milo', chain: 'coles', price: 6.5 }]);
    // the line's id comes from the item and when it was asked, so two phones adding at once make one line
    expect((await allListEntries()).map((e) => e.id)).toEqual([`ws-g1-${Date.parse('2026-11-30T01:00:00.000Z')}`]);
    expect(await rows()).toEqual([]);
  });

  it('what a phone was waiting for on its own moves to the household when it joins one', async () => {
    await setWaitingForSpecial('g1', true);
    expect(await getKV('waitForSpecial')).toMatchObject({ g1: expect.any(String) });
    await join();
    expect([...(await waitingForSpecial())]).toEqual(['g1']);
    expect(await rows()).toEqual(['wait:g1']);
    expect(await getKV('waitForSpecial')).toEqual({});
  });

  it('a row that can’t be read still counts as waiting (someone asked), and can be stopped', async () => {
    await join();
    await runOps([{ sql: 'INSERT INTO household_settings (k, v) VALUES (?, ?)', params: ['wait:g9', 'not json'] }]);
    expect([...(await waitingForSpecial())]).toEqual(['g9']);
    await setWaitingForSpecial('g9', false);
    expect(await rows()).toEqual([]);
  });

  it('the household’s other rows are left alone, and the rows pass the check every phone and server makes', async () => {
    const { settingChangeOk } = await import('./sharedSettings');
    await join();
    await runOps([{ sql: 'INSERT INTO household_settings (k, v) VALUES (?, ?)', params: ['trip:pantry', '{}'] }]);
    await setWaitingForSpecial('3f6c1b1e-2a4d-4c8e-9b7a-0d1e2f3a4b5c', true);
    const [row] = await queryRows<{ k: string; v: string }>("SELECT k, v FROM household_settings WHERE k LIKE 'wait:%'");
    expect(settingChangeOk(row.k, row, false, { has: () => false, count: () => 0, added: () => undefined } as never)).toBe(true);
    await setWaitingForSpecial('3f6c1b1e-2a4d-4c8e-9b7a-0d1e2f3a4b5c', false);
    expect((await queryRows<{ k: string }>('SELECT k FROM household_settings')).map((r) => r.k)).toEqual(['trip:pantry']);
  });

  it('sharing is on unless turned off (Resync); off, this phone keeps a copy of what’s waiting and goes on by itself', async () => {
    const { setWaitSharing, waitShared } = await import('./waitForSpecial');
    const { getSettings } = await import('./db');
    await join();
    expect((await getSettings()).shareWaiting).toBeUndefined();
    expect(await waitShared()).toBe(true);
    await setWaitingForSpecial('g1', true);
    await setWaitSharing(false);
    expect((await getSettings()).shareWaiting).toBe(false);
    expect(await waitShared()).toBe(false);
    expect(await rows()).toEqual(['wait:g1']); // the household's stays theirs
    expect([...(await waitingForSpecial())]).toEqual(['g1']); // this phone's copy
    // from here on its own: asking writes no row, and a row another phone adds isn't taken
    await setWaitingForSpecial('g2', true);
    await runOps([{ sql: 'INSERT INTO household_settings (k, v) VALUES (?, ?)', params: ['wait:g3', '{"at":"2026-11-30T01:00:00.000Z"}'] }]);
    expect(await rows()).toEqual(['wait:g1', 'wait:g3']);
    expect([...(await waitingForSpecial())].sort()).toEqual(['g1', 'g2']);
    // stopping one here doesn't stop it for the household
    await setWaitingForSpecial('g1', false);
    expect(await rows()).toEqual(['wait:g1', 'wait:g3']);
    // back on: this phone's own join the household's
    await setWaitSharing(true);
    expect(await rows()).toEqual(['wait:g1', 'wait:g2', 'wait:g3']);
    expect([...(await waitingForSpecial())].sort()).toEqual(['g1', 'g2', 'g3']);
  });
});
