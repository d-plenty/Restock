// 0.20.0: mending a damaged database, on real damaged files (sql.js reads the same file format).
import initSqlJs, { type Database } from 'sql.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { clearDamage, damageNow, noteDbFailure, saysDamaged } from './damaged';
import { makeTables } from './db';
import { rebuildInto } from './repair';
import type { SqlDriver, SqlValue } from './sql/driver';

let SQL: Awaited<ReturnType<typeof initSqlJs>>;
beforeAll(async () => {
  SQL = await initSqlJs();
});

const driver = (db: Database): SqlDriver => ({
  query: async <T>(sql: string, params: SqlValue[] = []) => {
    const st = db.prepare(sql);
    try {
      st.bind(params as never);
      const out: Record<string, unknown>[] = [];
      while (st.step()) out.push(st.getAsObject());
      return out as T[];
    } finally {
      st.free();
    }
  },
  run: async (sql, params = []) => {
    db.run(sql, params as never);
    return { changes: db.getRowsModified(), lastId: 0 };
  },
  batch: async (ops) => {
    db.run('BEGIN');
    try {
      for (const o of ops) db.run(o.sql, (o.params ?? []) as never);
      db.run('COMMIT');
    } catch (e) {
      db.run('ROLLBACK');
      throw e;
    }
  },
});

/** A household's worth of data, as bytes. */
async function sound(prices = 3000): Promise<Uint8Array> {
  const db = new SQL.Database();
  const d = driver(db);
  await makeTables(d);
  db.run("INSERT OR REPLACE INTO sync_meta (key, value) VALUES ('applying', '1')");
  // Whatever columns these tables have by now: every NOT NULL one given something.
  const fill = (table: string, known: Record<string, unknown>) => {
    const cols = db.exec(`PRAGMA table_info(${table})`)[0]!.values.filter((c) => String(c[1]) in known || (c[3] === 1 && c[4] === null));
    const vals = cols.map((c) => (c[1] as string) in known ? known[c[1] as string] : /INT|REAL|NUM/i.test(String(c[2])) ? 0 : 'x');
    db.run(`INSERT INTO ${table} (${cols.map((c) => c[1]).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, vals as never);
  };
  fill('products', { id: 'p1', chain: 'woolworths', store_product_id: '111', name: 'Milk 2L' });
  fill('items', { id: 'i1', name: 'Milk' });
  const pc = db.exec('PRAGMA table_info(prices)')[0]!.values.filter((c) => ['product_id', 'date', 'price'].includes(String(c[1])) || (c[3] === 1 && c[4] === null));
  const priceSql = `INSERT INTO prices (${pc.map((c) => c[1]).join(', ')}) VALUES (${pc.map(() => '?').join(', ')})`;
  const priceRow = (day: string, price: number) => pc.map((c) => (c[1] === 'product_id' ? 'p1' : c[1] === 'date' ? day : c[1] === 'price' ? price : /INT|REAL|NUM/i.test(String(c[2])) ? 0 : 'x')) as never;
  db.run('BEGIN');
  for (let i = 0; i < prices; i++) {
    const day = new Date(Date.UTC(2020, 0, 1) + i * 86400000).toISOString().slice(0, 10);
    db.run(priceSql, priceRow(day, 300 + (i % 50)));
  }
  db.run('COMMIT');
  db.run("INSERT OR REPLACE INTO kv (key, value) VALUES ('settings', '{\"name\":\"Sam\"}')");
  db.run("INSERT OR REPLACE INTO sync_meta (key, value) VALUES ('server', 'https://home.example')");
  db.run("DELETE FROM sync_meta WHERE key = 'applying'");
  const bytes = db.export();
  db.close();
  return bytes;
}

const count = (db: Database, table: string) => Number(db.exec(`SELECT COUNT(*) FROM ${table}`)[0]!.values[0]![0]);

describe('mending a damaged database', () => {
  it('a sound database comes across whole: every row, the settings, the sync link, and nothing noted as a change', async () => {
    const from = new SQL.Database(await sound());
    const to = new SQL.Database();
    await makeTables(driver(to));
    const before = count(from, 'sync_log');
    const r = await rebuildInto(driver(from), driver(to));
    expect(r.lost).toEqual([]);
    expect(count(to, 'prices')).toBe(3000);
    expect(count(to, 'products')).toBe(1);
    expect(count(to, 'items')).toBe(1);
    expect(to.exec("SELECT value FROM kv WHERE key = 'settings'")[0]!.values[0]![0]).toBe('{"name":"Sam"}');
    expect(to.exec("SELECT value FROM sync_meta WHERE key = 'server'")[0]!.values[0]![0]).toBe('https://home.example');
    // The same sync identity, and no 'applying' left behind (it would switch off noting changes for good).
    expect(to.exec("SELECT value FROM sync_meta WHERE key = 'device'")[0]!.values[0]![0]).toBe(from.exec("SELECT value FROM sync_meta WHERE key = 'device'")[0]!.values[0]![0]);
    expect(count(to, "sync_meta WHERE key = 'applying'")).toBe(0);
    expect(count(to, 'sync_log')).toBe(before);
    expect(to.exec('PRAGMA integrity_check')[0]!.values[0]![0]).toBe('ok');
  });

  it('pages of the prices overwritten with rubbish (as on the iPhone): the rest is saved, the damage is named, and the fresh file is sound', async () => {
    const bytes = await sound(6000);
    const probe = new SQL.Database(bytes);
    const pageSize = Number(probe.exec('PRAGMA page_size')[0]!.values[0]![0]);
    // The pages that hold the prices table and its index.
    const roots = probe.exec("SELECT name, rootpage FROM sqlite_master WHERE tbl_name = 'prices'")[0]!.values;
    probe.close();
    expect(roots.length).toBeGreaterThan(0);
    // Rubbish over a stretch in the middle of the file's second half (leaf pages of the big table), not the first pages (the list of tables).
    const hurt = new Uint8Array(bytes);
    const pages = hurt.length / pageSize;
    const start = Math.floor(pages * 0.6) * pageSize;
    for (let i = start; i < start + pageSize * 3; i++) hurt[i] = (i * 31) & 0xff;
    const from = new SQL.Database(hurt);
    // It is damaged as SQLite sees it: reading every price fails with its words for it.
    let said = '';
    try {
      from.exec('SELECT * FROM prices');
      from.exec('PRAGMA integrity_check');
    } catch (e) {
      said = (e as Error).message;
    }
    const check = said || String(from.exec('PRAGMA integrity_check')[0]!.values[0]![0]);
    expect(check).not.toBe('ok');
    const to = new SQL.Database();
    await makeTables(driver(to));
    const r = await rebuildInto(driver(from), driver(to));
    expect(to.exec('PRAGMA integrity_check')[0]!.values[0]![0]).toBe('ok');
    // The small tables are all there; most of the prices too (three pages of some hundreds were lost).
    expect(count(to, 'products')).toBe(1);
    expect(count(to, 'items')).toBe(1);
    expect(to.exec("SELECT value FROM sync_meta WHERE key = 'server'")[0]!.values[0]![0]).toBe('https://home.example');
    const got = count(to, 'prices');
    expect(got).toBeGreaterThan(4000);
    expect(r.copied.prices).toBe(got);
    if (got < 6000) expect(r.lost).toContain('prices');
    expect(count(to, "sync_meta WHERE key = 'applying'")).toBe(0);
  });

  it("SQLite's words for a damaged file are recognised, and remembered once", () => {
    clearDamage();
    expect(saysDamaged(new Error('SQL query failed: database disk image is malformed'))).toBe(true);
    expect(saysDamaged(new Error('file is not a database'))).toBe(true);
    expect(saysDamaged(new Error('SQL query failed: no such column: x'))).toBe(false);
    expect(noteDbFailure(new Error('database is locked'))).toBe(false);
    expect(damageNow()).toBeUndefined();
    expect(noteDbFailure(new Error('SQL batch failed: database disk image is malformed'), 'saving 3')).toBe(true);
    expect(damageNow()?.why).toMatch(/malformed \(saving 3\)/);
    noteDbFailure(new Error('file is not a database'));
    expect(damageNow()?.why).toMatch(/malformed/);
    clearDamage();
  });
});
