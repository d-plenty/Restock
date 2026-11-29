// 0.20.0: mending a damaged database. A fresh file is made with every table, and everything that
// can still be read from the damaged one is copied across a few hundred rows at a time; rows on a
// page that can't be read are skipped and counted. The indexes are built new (damage is often only
// in an index, and then nothing at all is lost). The caller then puts the fresh file in the old
// one's place. Works on any two drivers, so the tests run it on real damaged files.
import type { SqlDriver, SqlValue } from './sql/driver';

export interface RepairReport {
  /** Rows copied, by table. */
  copied: Record<string, number>;
  /** Tables (or parts of them) that couldn't be read: about how many rows were skipped is not knowable, so it's which tables. */
  lost: string[];
  rows: number;
}

const CHUNK = 400;
/** After this many unreadable stretches in one table, the rest of it is left. */
const GIVE_UP = 60;
const q = (name: string) => `"${name.replace(/"/g, '""')}"`;

async function columns(d: SqlDriver, table: string): Promise<string[]> {
  return (await d.query<{ name: string }>(`PRAGMA table_info(${q(table)})`)).map((c) => c.name);
}

/**
 * Copies what can be read of `from` into `to` (already holding every table, see db.ts makeTables).
 * `said` hears progress in plain words.
 */
export async function rebuildInto(from: SqlDriver, to: SqlDriver, said: (text: string) => void = () => undefined): Promise<RepairReport> {
  const report: RepairReport = { copied: {}, lost: [], rows: 0 };
  // Nothing copied may be noted as a change to sync: it's what was already here.
  await to.run("INSERT OR REPLACE INTO sync_meta (key, value) VALUES ('applying', '1')");
  const theirs = new Set((await to.query<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")).map((t) => t.name));
  let tables: string[];
  try {
    tables = (await from.query<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")).map((t) => t.name);
  } catch {
    // Its list of tables can't be read: try the ones a database should have.
    tables = [...theirs];
    report.lost.push('the list of tables');
  }
  // sync_meta last: it carries 'applying' off again, and the sync positions that go with what was copied.
  const order = [...tables.filter((t) => t !== 'sync_meta' && theirs.has(t)), ...(theirs.has('sync_meta') ? ['sync_meta'] : [])];
  for (const table of order) {
    said(`Copying ${table}`);
    let cols: string[];
    try {
      const mine = new Set(await columns(to, table));
      cols = (await columns(from, table)).filter((c) => mine.has(c));
    } catch {
      report.lost.push(table);
      continue;
    }
    if (!cols.length) continue;
    const list = cols.map(q).join(', ');
    const insert = `INSERT OR REPLACE INTO ${q(table)} (${list}) VALUES (${cols.map(() => '?').join(', ')})`;
    const put = async (rows: Record<string, unknown>[]) => {
      if (!rows.length) return;
      await to.batch(rows.map((r) => ({ sql: insert, params: cols.map((c) => (r[c] ?? null) as SqlValue) })));
    };
    // What the fresh file starts with (default categories, its own sync identity) makes way for what was here.
    await to.run(`DELETE FROM ${q(table)}`);
    if (table === 'sync_meta') await to.run("INSERT OR REPLACE INTO sync_meta (key, value) VALUES ('applying', '1')");
    let n = 0;
    let after = Number.MIN_SAFE_INTEGER;
    let size = CHUNK;
    let bad = 0;
    let hurt = false;
    for (;;) {
      let rows: (Record<string, unknown> & { __rowid: number })[];
      try {
        rows = await from.query(`SELECT rowid AS __rowid, ${list} FROM ${q(table)} WHERE rowid > ? ORDER BY rowid LIMIT ${size}`, [after]);
      } catch {
        hurt = true;
        if (size > 1) {
          // Somewhere in this stretch is a page that can't be read: smaller steps up to it.
          size = size > 20 ? 20 : 1;
          continue;
        }
        // This very row's page is the bad one: past it.
        if (++bad > GIVE_UP) break;
        after += bad < 10 ? 1 : 500;
        continue;
      }
      await put(rows);
      n += rows.length;
      if (rows.length) after = Number(rows[rows.length - 1]!.__rowid);
      // Fewer than asked for: that was the last of them.
      if (rows.length < size) break;
      // Past the bad stretch: bigger steps again.
      if (size < CHUNK) size = Math.min(CHUNK, size * 4);
    }
    if (hurt) report.lost.push(table);
    report.copied[table] = n;
    report.rows += n;
  }
  await to.run("DELETE FROM sync_meta WHERE key = 'applying'");
  report.lost = [...new Set(report.lost)];
  return report;
}
