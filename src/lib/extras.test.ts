// 0.20.1: Extra shops and tabs: custom tabs and every shop besides Coles, Woolworths and Aldi
// are behind one switch (lib/extras.ts, lib/extrasState.ts).
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Settings } from '../types';

const { ensureDefaults, getKV, getSettings, initDb, putKV, runOps, updateSettings } = await import('./db');
const { createSqlJsDriver } = await import('./sql/sqljs');
const { betaOn, bringBack, isCoreShop, lockedBy, putAway, rowsUseExtras, serverSaysBeta, snapshotHasExtras, usesExtras, withoutExtras } = await import('./extras');
const { betaAfterRestore, betaFirstLook, betaSaid, hasExtrasData, onBetaCameOn, reconcileBeta, keepBetaRight, setBeta } = await import('./extrasState');
const { shopsByGroup, shopsIn, enabledIn, activeSections } = await import('../shops');

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});
beforeEach(async () => {
  await initDb(await createSqlJsDriver({ load: async () => SQL }));
  await ensureDefaults();
  onBetaCameOn(() => undefined);
});

const household = async (rows: Record<string, unknown>, tabs = 'pantry') =>
  runOps([
    { sql: "INSERT OR REPLACE INTO sync_meta (key, value) VALUES ('applying', '1')" },
    { sql: "INSERT OR REPLACE INTO household (k, v) VALUES ('owner', 'x')" },
    { sql: "INSERT OR REPLACE INTO household (k, v) VALUES ('tabs', ?)", params: [tabs] },
    { sql: "INSERT OR REPLACE INTO sync_meta (key, value) VALUES ('tabs', ?)", params: [tabs] },
    ...Object.entries(rows).map(([k, v]) => ({ sql: 'INSERT OR REPLACE INTO household_settings (k, v) VALUES (?, ?)', params: [k, JSON.stringify(v)] })),
    { sql: "DELETE FROM sync_meta WHERE key = 'applying'" },
  ]);
const kegOn: Partial<Settings> = { sections: { keg: true, pharmacy: false }, enabledChains: ['coles', 'woolworths', 'aldi', 'danmurphys'] as Settings['enabledChains'] };

describe('the rules', () => {
  it('the three supermarkets (and a hand-typed price) need no switch; every other shop does', () => {
    for (const c of ['coles', 'woolworths', 'aldi', 'other', undefined]) expect(isCoreShop(c)).toBe(true);
    for (const c of ['costco', 'iga', 'danmurphys', 'chemistwarehouse', 'bunnings', 'custom-abc']) expect(isCoreShop(c)).toBe(false);
  });

  it('a new phone uses none of it', async () => {
    const s = await getSettings();
    expect(usesExtras(s)).toBe(false);
    expect(betaOn(s)).toBe(false);
  });

  it('a tab switched on, another shop picked, or a shop someone added: each is a beta feature', async () => {
    const s = await getSettings();
    expect(usesExtras({ ...s, sections: { keg: false, pharmacy: false, c1: true } })).toBe(true);
    expect(usesExtras({ ...s, enabledChains: [...s.enabledChains, 'costco'] })).toBe(true);
    expect(usesExtras({ ...s, customShops: [{ id: 'custom-a', name: 'A', website: 'https://a.example', section: 'pantry', createdAt: '' }] })).toBe(true);
  });

  it("the household's rows: a tab on or another shop picked counts; the three shops, a shop un-picked or removed don't", () => {
    const m = (o: Record<string, unknown>) => new Map(Object.entries(o).map(([k, v]) => [k, JSON.stringify(v)]));
    expect(rowsUseExtras(m({ 'shop:coles': { on: true }, 'shop:iga': { on: false }, 'tab:keg': false, shopAroundMin: 2, 'trip:pantry': { by: 'x' } }))).toBe(false);
    expect(rowsUseExtras(m({ 'shop:iga': { on: true } }))).toBe(true);
    expect(rowsUseExtras(m({ 'tab:c2': true }))).toBe(true);
    expect(rowsUseExtras(m({ 'shop:custom-a': { on: true, removed: true } }))).toBe(false);
    expect(serverSaysBeta(m({ beta: true }))).toBe(true);
    expect(serverSaysBeta(m({ beta: false }))).toBe(false);
    expect(serverSaysBeta(new Map([['beta', 'not json']]))).toBe(false);
  });
});

describe('the switch', () => {
  it('settings that hold a beta feature count as on, however they got here (sync writes them straight in)', async () => {
    // as SyncEngine.java does: straight into the saved settings, the switch never touched
    await putKV('settings', { ...(await getSettings()), ...kegOn });
    const s = await getSettings();
    expect(betaOn(s)).toBe(true);
    expect(activeSections(s)).toContain('keg');
  });

  it('off: the pickers list three supermarkets and nothing else; on: every shop', async () => {
    await getSettings();
    expect(shopsIn('pantry').map((x) => x.id)).toEqual(['woolworths', 'coles', 'aldi'].filter((c) => shopsIn('pantry').some((x) => x.id === c)));
    expect(shopsIn('pantry')).toHaveLength(3);
    expect(shopsIn('keg')).toEqual([]);
    expect(shopsByGroup().flatMap((g) => g.shops)).toHaveLength(3);
    await setBeta(true);
    expect(shopsIn('pantry').length).toBeGreaterThan(3);
    expect(shopsIn('keg').length).toBeGreaterThan(0);
  });

  it('turning it off puts the tabs and shops away and keeps them; turning it on brings them back', async () => {
    await updateSettings({ ...kegOn, customShops: [{ id: 'custom-a', name: 'A', website: 'https://a.example', section: 'pantry', createdAt: '2026-01-01T00:00:00.000Z' }], enabledChains: [...kegOn.enabledChains!, 'custom-a', 'iga'] as Settings['enabledChains'] });
    expect(betaOn(await getSettings())).toBe(true);
    expect(await setBeta(false)).toEqual({ ok: true });
    let s = await getSettings();
    expect(betaOn(s)).toBe(false);
    expect(s.enabledChains).toEqual(['coles', 'woolworths', 'aldi']);
    expect(activeSections(s)).toEqual(['pantry']);
    expect(s.customShops).toEqual([]);
    expect(s.betaKept?.enabledChains.sort()).toEqual(['custom-a', 'danmurphys', 'iga']);
    expect(usesExtras(s)).toBe(false);
    expect(await setBeta(true)).toEqual({ ok: true });
    s = await getSettings();
    expect(s.enabledChains.slice().sort()).toEqual(['aldi', 'coles', 'custom-a', 'danmurphys', 'iga', 'woolworths']);
    expect(activeSections(s)).toContain('keg');
    expect(s.customShops.map((c) => c.id)).toEqual(['custom-a']);
    expect(s.betaKept).toBeUndefined();
    expect(enabledIn(s.enabledChains, 'pantry', s.shopTabs)).toContain('custom-a');
  });

  it('putAway and bringBack are each other’s undo, and a supermarket un-picked stays un-picked', async () => {
    const s = { ...(await getSettings()), ...kegOn, enabledChains: ['coles', 'danmurphys'] as Settings['enabledChains'], beta: { enabled: true } };
    const off = { ...s, ...putAway(s) } as Settings;
    expect(off.enabledChains).toEqual(['coles']);
    const on = { ...off, ...bringBack(off) } as Settings;
    expect(on.enabledChains).toEqual(['coles', 'danmurphys']);
    expect(on.sections.keg).toBe(true);
  });
});

describe('a household', () => {
  it("the server's switch turns it on here, and it can't be turned off", async () => {
    await household({ beta: true });
    expect(await reconcileBeta()).toBeNull(); // not told anything yet: the first look says it
    await betaFirstLook();
    expect(betaOn(await getSettings())).toBe(true);
    expect(await setBeta(false)).toEqual({ ok: false, locked: 'server' });
    expect(betaOn(await getSettings())).toBe(true);
  });

  it('a phone told it was off is told when the server turns it on', async () => {
    await updateSettings({ onboarded: true });
    await betaFirstLook();
    expect((await betaSaid())?.v).toBe('off');
    await putKV('betaSaid', { v: 'off' });
    await household({ beta: true });
    const told: string[] = [];
    onBetaCameOn((w) => told.push(w));
    await keepBetaRight();
    expect(told).toEqual(['server']);
    expect(betaOn(await getSettings())).toBe(true);
    await keepBetaRight();
    expect(told).toEqual(['server']); // once
  });

  it("the household's own custom tabs or shops lock it too: turning it off here would un-pick them for everyone", async () => {
    await household({ 'shop:iga': { on: true } });
    await updateSettings({ enabledChains: ['coles', 'woolworths', 'aldi', 'iga'] as Settings['enabledChains'] }, { local: true });
    expect(lockedBy(await getSettings(), { tabs: new Set(['pantry']), rows: new Map([['shop:iga', '{"on":true}']]) })).toBe('household');
    expect(await setBeta(false)).toEqual({ ok: false, locked: 'household' });
  });

  it('a tab this phone doesn’t share is its own: it can be put away', async () => {
    await household({ 'shop:coles': { on: true } }, 'pantry');
    await updateSettings(kegOn, { local: true });
    expect(await setBeta(false)).toEqual({ ok: true });
    expect(activeSections(await getSettings())).toEqual(['pantry']);
  });
});

describe('the first time 0.20.1 opens', () => {
  it('a phone using a custom tab or another shop has it turned on, and is told so', async () => {
    await putKV('settings', { ...(await getSettings()), onboarded: true, ...kegOn, beta: undefined });
    await betaFirstLook();
    expect(betaOn(await getSettings())).toBe(true);
    expect(await betaSaid()).toEqual({ v: 'on', why: 'using', notice: true });
  });

  it('old things from another shop (a product, a receipt, an item on another tab) count as using it', async () => {
    await updateSettings({ onboarded: true });
    expect(await hasExtrasData()).toBe(false);
    await runOps([{ sql: "INSERT INTO products (id, chain, name, created_at) VALUES ('p1', 'costco', 'Nuts', '2026-01-01')" }]);
    expect(await hasExtrasData()).toBe(true);
    await betaFirstLook();
    expect(betaOn(await getSettings())).toBe(true);
    expect((await betaSaid())?.why).toBe('using');
  });

  it('a hand-typed price is no shop: it stays off, and the notice says off', async () => {
    await updateSettings({ onboarded: true });
    await runOps([{ sql: "INSERT INTO products (id, chain, name, created_at) VALUES ('p1', 'other', 'Eggs from next door', '2026-01-01')" }]);
    await betaFirstLook();
    expect(betaOn(await getSettings())).toBe(false);
    expect(await betaSaid()).toEqual({ v: 'off', notice: true });
  });

  it('someone who already had testing features on keeps them on', async () => {
    await updateSettings({ onboarded: true, beta: { enabled: true } });
    await betaFirstLook();
    expect(await betaSaid()).toEqual({ v: 'on', why: 'had', notice: true });
  });

  it('a new phone starts off and has no notice; it runs once', async () => {
    await betaFirstLook();
    expect(await betaSaid()).toEqual({ v: 'off' });
    await updateSettings({ onboarded: true, ...kegOn });
    await betaFirstLook();
    expect((await betaSaid())?.notice).toBeUndefined();
  });
});

describe('backups and copies', () => {
  const snap = () => ({
    products: [
      { id: 'p1', chain: 'coles', name: 'Milk' },
      { id: 'p2', chain: 'iga', name: 'Milk' },
      { id: 'p3', chain: 'danmurphys', name: 'Beer' },
      { id: 'p4', chain: 'custom-a', name: 'Milk' },
    ],
    prices: [
      { productId: 'p1', price: 2 },
      { productId: 'p2', price: 3 },
      { productId: 'p3', price: 50 },
    ],
    groups: [
      { id: 'g1', name: 'Milk', section: 'pantry', usualProductId: 'p2', sameProductIds: ['p1', 'p4'], altProductIds: [] },
      { id: 'g2', name: 'Beer', section: 'keg', usualProductId: 'p3', sameProductIds: [], altProductIds: [] },
    ],
    categories: [
      { id: 'c1', section: 'pantry' },
      { id: 'c2', section: 'keg' },
    ],
    list: [
      { id: 'l1', text: 'Milk', section: 'pantry', chain: 'iga', price: 3 },
      { id: 'l2', text: 'Beer', section: 'keg' },
      { id: 'l3', text: 'Stamps', section: 'general' },
    ],
    receipts: [
      { id: 'r1', chain: 'coles', section: 'pantry' },
      { id: 'r2', chain: 'bunnings', section: 'pantry' },
    ],
    kv: [{ key: 'settings', value: { enabledChains: ['coles', 'iga'], sections: { keg: true, pharmacy: false }, customShops: [{ id: 'custom-a' }], stores: { coles: { primary: 'x' }, iga: { primary: 'y' } }, beta: { enabled: true }, theme: 'dark' } }],
  });

  it('knows a copy that has beta features in it', () => {
    expect(snapshotHasExtras(snap() as never)).toBe(true);
    expect(snapshotHasExtras(withoutExtras(snap() as never))).toBe(false);
  });

  it('"Beta features" unticked: only the grocery side goes, and a grocery item keeps its supermarket product', () => {
    const out = withoutExtras(snap() as never) as unknown as ReturnType<typeof snap>;
    expect(out.products.map((p) => p.id)).toEqual(['p1']);
    expect(out.prices.map((p) => p.productId)).toEqual(['p1']);
    expect(out.groups).toEqual([{ id: 'g1', name: 'Milk', section: 'pantry', usualProductId: 'p1', sameProductIds: [], altProductIds: [] }]);
    expect(out.categories.map((c) => c.id)).toEqual(['c1']);
    // the line at another shop stays, for any shop
    expect(out.list).toEqual([{ id: 'l1', text: 'Milk', section: 'pantry', chain: undefined, price: undefined, product: undefined }, { id: 'l3', text: 'Stamps', section: 'general' }]);
    expect(out.receipts.map((r) => r.id)).toEqual(['r1']);
    const s = out.kv[0].value as Record<string, unknown>;
    expect(s).toMatchObject({ enabledChains: ['coles'], sections: { keg: false, pharmacy: false }, customShops: [], beta: { enabled: false }, theme: 'dark', stores: { coles: { primary: 'x' } } });
    expect(Object.keys(s.stores as object)).toEqual(['coles']);
  });

  it('what a restore brings in decides: custom tabs or other shops among it turn the switch on, and say so', async () => {
    await updateSettings({ onboarded: true });
    await betaFirstLook();
    const told: string[] = [];
    onBetaCameOn((w) => told.push(w));
    await betaAfterRestore();
    expect(betaOn(await getSettings())).toBe(false);
    await runOps([{ sql: "INSERT INTO items (id, name, section, created_at) VALUES ('g9', 'Beer', 'keg', '2026-01-01')" }]).catch(async () => {
      await runOps([{ sql: "INSERT INTO products (id, chain, name, created_at) VALUES ('p9', 'danmurphys', 'Beer', '2026-01-01')" }]);
    });
    await betaAfterRestore();
    expect(betaOn(await getSettings())).toBe(true);
    expect(told).toEqual(['using']);
    expect(await getKV('betaSaid')).toMatchObject({ v: 'on', why: 'using' });
  });
});

describe('a real backup and restore', () => {
  const fill = async () => {
    const { addGroup, addProduct, addReading } = await import('./db');
    const now = '2026-11-30T00:00:00.000Z';
    for (const [id, chain, name] of [['p1', 'coles', 'Milk 2L'], ['p2', 'iga', 'Milk 2L'], ['p3', 'danmurphys', 'Lager']] as const)
      await addProduct({ id, chain, name, createdAt: now } as never);
    for (const id of ['p1', 'p2', 'p3']) await addReading({ productId: id, date: now, price: 3, isSpecial: false, source: 'auto' } as never);
    await addGroup({ id: 'g1', name: 'Milk', usualProductId: 'p1', sameProductIds: ['p2'], altProductIds: [], alertLevel: 'any', section: 'pantry', createdAt: now } as never);
    await addGroup({ id: 'g2', name: 'Lager', usualProductId: 'p3', sameProductIds: [], altProductIds: [], alertLevel: 'any', section: 'keg', createdAt: now } as never);
    await updateSettings({ onboarded: true, ...kegOn, enabledChains: [...kegOn.enabledChains!, 'iga'] as Settings['enabledChains'] });
  };

  it('an export with Beta features unticked has only the grocery side; ticked (or an automatic backup) has everything', async () => {
    const { backupJson, EVERYTHING, exportCounts } = await import('./backup');
    await fill();
    expect((await exportCounts()).extras).toBe(true);
    const all = JSON.parse(await backupJson(EVERYTHING)).tables;
    expect(all.products.map((p: { id: string }) => p.id).sort()).toEqual(['p1', 'p2', 'p3']);
    const core = JSON.parse(await backupJson({ ...EVERYTHING, extras: false })).tables;
    expect(core.products.map((p: { id: string }) => p.id)).toEqual(['p1']);
    expect(core.groups.map((g: { id: string }) => g.id)).toEqual(['g1']);
    expect(core.groups[0].sameProductIds).toEqual([]);
    expect(core.prices).toHaveLength(1);
    const s = core.kv.find((k: { key: string }) => k.key === 'settings').value;
    expect(s.enabledChains).toEqual(['coles', 'woolworths', 'aldi']);
    expect(s.sections).toEqual({ keg: false, pharmacy: false });
    expect(s.beta).toEqual({ enabled: false });
  });

  it('a restore with Beta features unticked brings in the grocery side only and leaves the switch off; ticked turns it on', async () => {
    const { backupJson, EVERYTHING, readBackup, restoreBackup } = await import('./backup');
    const { allGroups, allProducts, eraseEverything } = await import('./db');
    await fill();
    const file = await backupJson(EVERYTHING);
    const parts = { pantry: true, sections: ['pantry', 'keg'] as never, list: true, cards: true, settings: true, shops: true, receipts: true };
    for (const extras of [false, true]) {
      await eraseEverything();
      await initDb(await createSqlJsDriver({ load: async () => SQL }));
      await ensureDefaults();
      await updateSettings({ onboarded: true });
      await restoreBackup(readBackup(file), { ...parts, extras });
      const s = await getSettings();
      expect(betaOn(s), `extras ${extras}`).toBe(extras);
      expect((await allGroups()).map((g) => g.id).sort()).toEqual(extras ? ['g1', 'g2'] : ['g1']);
      expect((await allProducts()).map((p) => p.id).sort()).toEqual(extras ? ['p1', 'p2', 'p3'] : ['p1']);
      expect(activeSections(s).includes('keg')).toBe(extras);
      expect((await betaSaid())?.v).toBe(extras ? 'on' : 'off');
    }
  });
});

// 0.20.3: the copies from Google Play and the App Store have the Pantry and three supermarkets only.
const { setChannel } = await import('./updates');
const { extrasAllowed } = await import('./extras');
describe('a store’s copy never has the extras', () => {
  beforeEach(() => setChannel('play'));
  afterEach(() => setChannel('github'));

  it('the channel decides: Google Play and the App Store no, every other copy yes', () => {
    expect(extrasAllowed()).toBe(false);
    for (const c of ['github', 'sideload', 'fdroid'] as const) (setChannel(c), expect(extrasAllowed(), c).toBe(true));
    setChannel('appstore');
    expect(extrasAllowed()).toBe(false);
  });

  it('settings that hold extras (a move from the APK, a household’s rows, a restore) are put away, not deleted, and the pickers list three shops', async () => {
    setChannel('github');
    await updateSettings({ ...kegOn, enabledChains: [...kegOn.enabledChains!, 'iga'] as Settings['enabledChains'] });
    expect(betaOn(await getSettings())).toBe(true);
    setChannel('play');
    const s = await getSettings();
    expect(betaOn(s)).toBe(false);
    expect(s.enabledChains).toEqual(['coles', 'woolworths', 'aldi']);
    expect(activeSections(s)).toEqual(['pantry']);
    expect(s.betaKept?.enabledChains.sort()).toEqual(['danmurphys', 'iga']);
    expect(shopsIn('pantry')).toHaveLength(3);
    expect(shopsIn('keg')).toEqual([]);
    // the same phone with the APK again: turning the switch on brings everything back
    setChannel('github');
    expect(await setBeta(true)).toEqual({ ok: true });
    const back = await getSettings();
    expect(back.enabledChains.slice().sort()).toEqual(['aldi', 'coles', 'danmurphys', 'iga', 'woolworths']);
    expect(activeSections(back)).toContain('keg');
  });

  it('nothing turns it on: not the switch, the server’s row, the first look or a restore; and nothing is said about it', async () => {
    await household({ beta: true });
    expect(await reconcileBeta()).toBeNull();
    expect(await setBeta(true)).toEqual({ ok: true });
    await betaAfterRestore();
    expect(betaOn(await getSettings())).toBe(false);
    await putKV('betaSaid', undefined as never).catch(() => undefined);
    await betaFirstLook();
    expect((await betaSaid())?.notice).toBeUndefined();
  });

  it('putting away twice keeps what was put away the first time', () => {
    const base = { enabledChains: ['coles', 'iga'], sections: { keg: false, pharmacy: false }, customShops: [], betaKept: { enabledChains: ['danmurphys'], sections: { keg: true }, customShops: [] } } as unknown as Settings;
    const put = putAway(base);
    expect(put.betaKept?.enabledChains.sort()).toEqual(['danmurphys', 'iga']);
    expect(put.betaKept?.sections).toEqual({ keg: true });
  });
});
