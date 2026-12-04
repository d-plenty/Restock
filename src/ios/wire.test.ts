// 0.14.0: syncing with another phone over the Wi-Fi, iPhone to iPhone (ios/wire.ts), over real
// sockets on this computer. The same code against the Android app's own Java is
// tools/sync-test/wire-parity.sh.
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { initDb, updateSettings } from '../lib/db';
import { createSqlJsDriver } from '../lib/sql/sqljs';
import { signedText, signWithPkcs8, verifySig } from '../server-mode/crypto';
import { AsyncSyncEngine, sayAppVersion } from '../server-mode/engine';

// 1.0.0: a phone that doesn't say its version isn't synced with: these iPhones say they're 1.0.0 (as the app does as it starts, ios/sync.ts).
sayAppVersion('1.0.0');
import { asyncSyncDbOf, syncDbOf } from '../server-mode/sqldb';
import { nodeLan } from './nodeLan';
import { dayTag, isWifiCode, pairingTag, parseCode, WifiHouse, type Found, type Photos } from './wire';

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);

async function iphone(device: string, air: Map<string, Found>) {
  const driver = await createSqlJsDriver({ load: () => initSqlJs() });
  await initDb(driver);
  await updateSettings({ onboarded: true }, { local: true });
  const sign = (text: string, priv: string | null) => signWithPkcs8(priv ?? '', text);
  const e = new AsyncSyncEngine(asyncSyncDbOf(syncDbOf(driver.raw)), verifySig, signedText, () => Date.now(), { role: 'phone', sign });
  (await e.setMeta('device', device));
  (await e.setMeta('name', 'iPhone ' + device.slice(0, 2)));
  const files = new Map<string, Uint8Array>();
  const photos: Photos = { size: async (p) => files.get(p)?.length ?? -1, read: async (p) => files.get(p) ?? null, write: async (p, b) => void files.set(p, b) };
  const lan = nodeLan(air);
  const house = new WifiHouse(e, () => lan, () => photos);
  const q = (sql: string) => (driver.raw.exec(sql)[0]?.values ?? []).map((r) => String(r[0]));
  return { e, house, raw: driver.raw, files, names: () => q('SELECT name FROM items ORDER BY name').join('|'), q };
}

describe('0.14.0: two iPhones syncing over the Wi-Fi', () => {
  it('reads the codes the Android app makes', () => {
    expect(parseCode(' restock:3:abcdefghijklmnopqrstuvwxyz:192.168.1.20:47461 ')).toEqual({ token: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', host: '192.168.1.20', port: 47461 });
    expect(parseCode('RESTOCK:3:ABC')).toEqual({ token: 'ABC', host: '', port: 0 });
    expect(() => parseCode('RESTOCK:2:ABC:1.2.3.4:5')).toThrow(/older or newer Restock/);
    expect(() => parseCode('https://example.com/x')).toThrow(/isn't a Restock sync code/);
    expect(isWifiCode('RESTOCK:3:ABC:1.2.3.4:5')).toBe(true);
    expect(isWifiCode('RESTOCK-SEND:1:ABC:1.2.3.4:5')).toBe(false);
    // The household's tag changes each day, and is nothing like the key.
    const key = new Uint8Array(32).fill(7);
    expect(dayTag(key, 0, 0)).not.toBe(dayTag(key, 1, 0));
    expect(dayTag(key, 0, 0)).toMatch(/^[0-9a-f]{16}$/);
    expect(pairingTag(new Uint8Array(16))).toMatch(/^[0-9a-f]{16}$/);
  });

  it('one starts a household, the other joins with its code; they find each other, swap changes, cards and receipt photos, and part', async () => {
    const air = new Map<string, Found>();
    const a = await iphone('a1a1a1a1a1a1a1a1', air);
    const b = await iphone('b2b2b2b2b2b2b2b2', air);
    a.raw.run("INSERT INTO items (id, name, created_at, section) VALUES ('i-rice', 'Rice', 'x', 'pantry')");
    b.raw.run("INSERT INTO items (id, name, created_at, section) VALUES ('i-tea', 'Tea', 'x', 'pantry')");
    (await a.house.start('Our house'));
    expect((await a.house.info())).toMatchObject({ joined: true, owner: true, household: 'Our house' });
    const { code } = await a.house.invite();
    expect(isWifiCode(code)).toBe(true);
    expect(await b.house.peek(code)).toMatchObject({ household: 'Our house', ownerName: 'iPhone a1' });
    await b.house.join(code);
    expect((await a.house.info()).invite).toBeNull();
    expect((await b.house.syncAll()).reached).toBe(1);
    expect(a.names()).toBe('Rice|Tea');
    expect(b.names()).toBe('Rice|Tea');
    expect((await b.house.members()).map((m) => `${m.name}${m.owner ? '*' : ''}`)).toEqual(['iPhone a1*', 'iPhone b2']);

    // Later, with the code's address forgotten: they find each other by the household's tag.
    (await b.e.setMeta('invite', null));
    b.raw.run('UPDATE sync_peers SET host = NULL, port = NULL');
    await b.house.listen();
    a.raw.run("INSERT INTO items (id, name, created_at, section) VALUES ('i-salt', 'Salt', 'x', 'pantry')");
    expect((await b.house.syncAll()).reached).toBe(1);
    expect(b.names()).toBe('Rice|Salt|Tea');

    // Loyalty cards go only when the phone shares them; receipts and their photos when the household does.
    a.raw.run("INSERT INTO cards (id, program, label, number, created_at, expiry) VALUES ('c1', 'flybuys', 'Flybuys', '2793', 'x', '2027-03-01')");
    await b.house.syncAll();
    expect(b.q('SELECT COUNT(*) FROM cards')).toEqual(['0']);
    (await a.house.setCards(true));
    (await b.house.setCards(true));
    a.raw.run("UPDATE cards SET label = 'Flybuys card' WHERE id = 'c1'");
    await b.house.syncAll();
    expect(b.q('SELECT number, expiry FROM cards')).toEqual(['2793']);
    expect(b.q('SELECT expiry FROM cards')).toEqual(['2027-03-01']);
    (await a.house.setReceipts(true));
    (await b.house.setReceipts(true));
    a.files.set('receipts/r1.jpg', JPEG);
    a.raw.run("INSERT INTO receipts (id, scanned_at, shop, section, photo) VALUES ('r1', '2026-11-20T00:00:00Z', 'Coles', 'pantry', 'receipts/r1.jpg')");
    await b.house.syncAll();
    await b.house.syncAll();
    expect(b.q('SELECT shop FROM receipts')).toEqual(['Coles']);
    expect(b.files.get('receipts/r1.jpg')).toEqual(JPEG);

    // The phone that started it can't leave while another is in; the other can, and keeps everything.
    expect(await a.house.leave()).toBe(false);
    expect(await b.house.leave()).toBe(true);
    expect((await b.house.joined())).toBe(false);
    expect(b.names()).toBe('Rice|Salt|Tea');
    expect((await a.house.members()).map((m) => m.device)).toEqual(['a1a1a1a1a1a1a1a1']);
    expect(await a.house.leave()).toBe(true);
    expect(a.names()).toBe('Rice|Salt|Tea');
    await a.house.stop();
    await b.house.stop();
  }, 60_000);

  it('0.20.3: phones say their Restock version; one older than 0.20.0 is told to update and nothing is swapped, until it is updated', async () => {
    const air = new Map<string, Found>();
    const a = await iphone('a1a1a1a1a1a1a1a1', air);
    const b = await iphone('b2b2b2b2b2b2b2b2', air);
    try {
      sayAppVersion('0.20.3');
      (await a.house.start('Our house'));
      await b.house.join((await a.house.invite()).code);
      expect((await b.house.syncAll()).reached).toBe(1);
      expect((await a.e.meta('old_peer'))).toBeNull();
      // b is "on 0.19.0": a turns it away, with words for b's screen, and remembers which phone for its own
      sayAppVersion('0.19.0');
      a.raw.run("INSERT INTO items (id, name, created_at, section) VALUES ('i-rice', 'Rice', 'x', 'pantry')");
      const r = await b.house.syncAll();
      expect(r.reached).toBe(0);
      expect(b.names()).toBe('');
      expect(b.house.lastError).toMatch(/Update Restock on this phone to 0\.20\.0 or newer/);
      expect(JSON.parse((await a.e.meta('old_peer'))!)).toMatchObject({ device: 'b2b2b2b2b2b2b2b2', name: 'iPhone b2', app: '0.19.0' });
      // updated: they sync again, and the note goes
      sayAppVersion('0.20.3');
      expect((await b.house.syncAll()).reached).toBe(1);
      expect(b.names()).toBe('Rice');
      expect((await a.e.meta('old_peer'))).toBeNull();
      // 1.0.0: a phone that says nothing (0.20.2 and older) is turned away too, told to get 0.20.3 or newer
      sayAppVersion(undefined);
      a.raw.run("INSERT INTO items (id, name, created_at, section) VALUES ('i-tea', 'Tea', 'x', 'pantry')");
      expect((await b.house.syncAll()).reached).toBe(0);
      expect(b.names()).toBe('Rice');
      expect(b.house.lastError).toMatch(/Update Restock on this phone to 0\.20\.3 or newer/);
      expect(JSON.parse((await a.e.meta('old_peer'))!)).toMatchObject({ app: '0.20.2 or older' });
      sayAppVersion('1.0.0');
      expect((await b.house.syncAll()).reached).toBe(1);
      expect(b.names()).toBe('Rice|Tea');
    } finally {
      sayAppVersion('1.0.0');
    }
  });

  it('0.15.0: the owner hands the household to another iPhone, which takes over at its next sync', async () => {
    const air = new Map<string, Found>();
    const a = await iphone('a3a3a3a3a3a3a3a3', air);
    const b = await iphone('b4b4b4b4b4b4b4b4', air);
    const c = await iphone('c5c5c5c5c5c5c5c5', air);
    (await a.house.start('Handover house'));
    await b.house.join((await a.house.invite()).code);
    await b.house.syncAll();
    await c.house.join((await a.house.invite()).code);
    await c.house.syncAll();

    // Only the owner can ask, and only for a phone in the household.
    await expect(b.house.handOver((await c.e.device()))).rejects.toThrow('Only the phone that started the household');
    await expect(a.house.handOver('zzzzzzzzzzzzzzzz')).rejects.toThrow("isn't in the household");

    // Asked and then cancelled: nothing changes.
    await a.house.handOver((await b.e.device()));
    expect((await a.house.handingOverTo())).toBe((await b.e.device()));
    (await a.house.cancelHandOver());
    expect((await a.house.handingOverTo())).toBeNull();
    await b.house.syncAll();
    expect((await b.house.isOwner())).toBe(false);

    // Asked again: B takes over when it syncs; A lets go of the owner's secrets.
    await a.house.handOver((await b.e.device()));
    await b.house.syncAll();
    expect((await b.house.isOwner())).toBe(true);
    expect((await b.e.meta('owner_priv'))).toBe((await a.e.meta('owner_priv')));
    expect((await b.e.meta('owner_secrets'))).not.toBeNull();
    await a.house.syncAll();
    expect((await a.house.isOwner())).toBe(false);
    expect((await a.e.meta('owner_secrets'))).toBeNull();
    expect((await a.house.members()).find((m) => m.owner)?.device).toBe((await b.e.device()));

    // The new owner does the owner's jobs: it takes C out, and C finds out at its next sync.
    await b.house.remove((await c.e.device()));
    expect((await c.house.syncAll()).removed).toBe(true);
    // And the old owner can now leave, keeping what it has.
    expect(await a.house.leave()).toBe(true);
    for (const x of [a, b, c]) await x.house.stop();
  }, 60_000);
});
