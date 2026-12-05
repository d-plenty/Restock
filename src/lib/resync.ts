// 0.20.0: Resync (Settings → Your data → Household sync). Change what this phone shares, and compare everything again
// with the household. Nothing is ever merged when something starts being shared: you pick one copy.
//  - Use the household's (the default): this phone's own copy of that kind is removed first, quietly
//    (not as deletions for the others), and the household's comes in.
//  - Keep mine: the household's comes in, this phone's records are marked newer so they win, and
//    whatever the household had that this phone didn't is deleted, for everyone.
// Stopping sharing a kind asks: delete it from this phone (the default), or keep what's here. Either
// way it's this phone only: the others keep theirs.
// Then a full compare: both sync engines read and send everything again (sync_meta 'resync').
import type { SqlOp } from './sql/driver';
import { queryRows, runOps } from './db';
import { deletePhoto } from './receiptFiles';

/** What can be shared or not, beyond Groceries (which every phone in a household shares). */
export type ShareKind = 'receipts' | 'cards' | (string & {});
export type Use = 'theirs' | 'mine';

export interface ResyncPlan {
  /** Kinds to start sharing, and which copy stays. */
  on: { kind: ShareKind; use: Use }[];
  /** Kinds to stop sharing, and whether this phone's copy goes. */
  off: { kind: ShareKind; wipe: boolean }[];
}

/** The tables a kind's records are in, with the WHERE that picks them (a tab: its items and list lines, by section). */
export function tablesOf(kind: ShareKind): { table: string; where: string; params: string[] }[] {
  // 0.20.2: loyalty cards only; the gift cards a household shares ("gift:<id>" rows, lib/giftShare.ts) are never replaced or wiped here
  if (kind === 'cards') return [{ table: 'cards', where: "id NOT LIKE 'gift:%'", params: [] }];
  if (kind === 'receipts') return [{ table: 'receipts', where: '1 = 1', params: [] }];
  // A tab's categories stay as they are: they're its shelves, not its contents, and the tab still needs them.
  return ['items', 'list_entries'].map((table) => ({ table, where: 'section = ?', params: [kind] }));
}

const APPLYING: SqlOp = { sql: "INSERT OR REPLACE INTO sync_meta (key, value) VALUES ('applying', '1')" };
const DONE: SqlOp = { sql: "DELETE FROM sync_meta WHERE key = 'applying'" };

/** This phone's records of a kind, by table. */
export async function idsOf(kind: ShareKind): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>();
  for (const t of tablesOf(kind)) {
    const rows = await queryRows<{ id: string }>(`SELECT id FROM ${t.table} WHERE ${t.where}`, t.params);
    out.set(t.table, new Set(rows.map((r) => String(r.id))));
  }
  return out;
}

/**
 * Removes this phone's copy of a kind, quietly: nothing is noted for sync, and what was noted about
 * those records is forgotten, so the household's copy of them is taken as it comes.
 */
export async function wipeKind(kind: ShareKind): Promise<number> {
  const before = await idsOf(kind);
  // A receipt's photo is a file of its own: gone with it.
  const photos = kind === 'receipts' ? (await queryRows<{ photo: string | null }>('SELECT photo FROM receipts').catch(() => [])).map((r) => r.photo).filter((x): x is string => !!x) : [];
  const ops: SqlOp[] = [APPLYING];
  for (const t of tablesOf(kind)) {
    ops.push({ sql: `DELETE FROM sync_log WHERE tbl = '${t.table}' AND pk IN (SELECT id FROM ${t.table} WHERE ${t.where})`, params: t.params });
    ops.push({ sql: `DELETE FROM ${t.table} WHERE ${t.where}`, params: t.params });
  }
  ops.push(DONE);
  await runOps(ops);
  for (const path of photos) await deletePhoto(path).catch(() => undefined);
  return [...before.values()].reduce((n, s) => n + s.size, 0);
}

/** This phone's records of a kind, whole, to put back if it turns out the household had none. */
export type Kept = { table: string; rows: Record<string, unknown>[] }[];
export async function keepKind(kind: ShareKind): Promise<Kept> {
  const out: Kept = [];
  for (const t of tablesOf(kind)) out.push({ table: t.table, rows: await queryRows<Record<string, unknown>>(`SELECT * FROM ${t.table} WHERE ${t.where}`, t.params) });
  return out;
}
/** Puts records back as ordinary changes (so they're shared from now on). */
export async function putBack(kept: Kept): Promise<number> {
  const ops: SqlOp[] = [];
  for (const { table, rows } of kept) {
    for (const r of rows) {
      const cols = Object.keys(r);
      ops.push({ sql: `INSERT OR REPLACE INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, params: cols.map((c) => (r[c] ?? null) as never) });
    }
  }
  for (let i = 0; i < ops.length; i += 300) await runOps(ops.slice(i, i + 300));
  return ops.length;
}
/** How many records of a kind are here now. */
export async function countOf(kind: ShareKind): Promise<number> {
  return [...(await idsOf(kind)).values()].reduce((n, s) => n + s.size, 0);
}

/** Marks this phone's records of a kind as changed now, so they win over the household's same records. */
export async function touchMine(kind: ShareKind): Promise<void> {
  await runOps(tablesOf(kind).map((t) => ({ sql: `UPDATE ${t.table} SET id = id WHERE ${t.where}`, params: t.params })));
}

/** Deletes (for everyone: these are ordinary deletions) the records of a kind that this phone didn't have before. */
export async function dropOthers(kind: ShareKind, mine: Map<string, Set<string>>): Promise<number> {
  let n = 0;
  const ops: SqlOp[] = [];
  for (const t of tablesOf(kind)) {
    const had = mine.get(t.table) ?? new Set<string>();
    const now = await queryRows<{ id: string }>(`SELECT id FROM ${t.table} WHERE ${t.where}`, t.params);
    for (const r of now) {
      if (had.has(String(r.id))) continue;
      ops.push({ sql: `DELETE FROM ${t.table} WHERE id = ?`, params: [String(r.id)] });
      n++;
    }
  }
  // In lots, so a big tab isn't one enormous write.
  for (let i = 0; i < ops.length; i += 300) await runOps(ops.slice(i, i + 300));
  return n;
}

/** Asks both sync engines to read and send everything again at the next round (SyncEngine.noteTabs). */
export async function askFullCompare(): Promise<void> {
  await runOps([{ sql: "INSERT OR REPLACE INTO sync_meta (key, value) VALUES ('resync', '1')" }]);
}

export interface ResyncDoing {
  /** Saves what this phone shares from now on (the server's or the household's own call). */
  share(kinds: { on: ShareKind[]; off: ShareKind[] }): Promise<void>;
  /** One sync round; says what came and went. */
  sync(): Promise<{ received?: number; sent?: number; reached?: number } | void>;
  said?(text: string): void;
}

export interface ResyncReport {
  received: number;
  sent: number;
  /** Records removed from this phone (a kind replaced by the household's, or deleted when sharing stopped). */
  removedHere: number;
  /** Records deleted for the household (Keep mine). */
  removedForAll: number;
  reached: boolean;
  /** Kinds where "Use the household's" found the household had none, so this phone's were kept (and shared). */
  keptMine: ShareKind[];
}

/** Carries a plan out, then compares everything. */
export async function runResync(plan: ResyncPlan, d: ResyncDoing): Promise<ResyncReport> {
  const report: ResyncReport = { received: 0, sent: 0, removedHere: 0, removedForAll: 0, reached: false, keptMine: [] };
  const note = (r: { received?: number; sent?: number; reached?: number } | void) => {
    if (!r) return;
    report.received += r.received ?? 0;
    report.sent += r.sent ?? 0;
    if ((r.reached ?? 0) > 0 || (r.received ?? 0) > 0 || (r.sent ?? 0) > 0) report.reached = true;
  };
  const theirs = plan.on.filter((x) => x.use === 'theirs').map((x) => x.kind);
  const mine = plan.on.filter((x) => x.use === 'mine').map((x) => x.kind);
  // The household's copy replaces this phone's: this phone's goes first, before anything is shared.
  const wiped = new Map<ShareKind, { kept: Kept; n: number }>();
  for (const kind of theirs) {
    d.said?.(`Making room for the household's ${kind}`);
    const kept = await keepKind(kind);
    wiped.set(kind, { kept, n: await wipeKind(kind) });
  }
  // This phone's copy replaces the household's: remember what's here, and mark it newer.
  const had = new Map<ShareKind, Map<string, Set<string>>>();
  for (const kind of mine) {
    had.set(kind, await idsOf(kind));
    await touchMine(kind);
  }
  if (plan.on.length || plan.off.length) {
    d.said?.('Saving what this phone shares');
    await d.share({ on: plan.on.map((x) => x.kind), off: plan.off.map((x) => x.kind) });
  }
  // What stopped being shared, deleted from this phone if asked (after sharing is off, so quietly).
  for (const x of plan.off) {
    if (!x.wipe) continue;
    d.said?.(`Removing ${x.kind} from this phone`);
    report.removedHere += await wipeKind(x.kind);
  }
  d.said?.('Comparing everything');
  await askFullCompare();
  note(await d.sync());
  // "Use the household's", and the household turned out to have none of that kind (nobody shared it
  // before, or it couldn't be reached): there's nothing to use, so this phone's stay, and are shared.
  let redo = false;
  for (const [kind, w] of wiped) {
    if (w.n && (await countOf(kind)) === 0) {
      d.said?.(`The household has no ${kind}: keeping this phone's`);
      await putBack(w.kept);
      report.keptMine.push(kind);
      redo = true;
    } else report.removedHere += w.n;
  }
  if (redo) note(await d.sync());
  if (mine.length) {
    // The household's records are here now: the ones this phone never had go, for everyone.
    for (const kind of mine) {
      d.said?.(`Keeping this phone's ${kind}`);
      report.removedForAll += await dropOthers(kind, had.get(kind) ?? new Map());
    }
    note(await d.sync());
  }
  return report;
}

/** What Resync did, in a sentence or two. */
export function resyncWords(r: ResyncReport, withWhat: string): string {
  const kept = r.keptMine.length ? ` The household had no ${r.keptMine.join(' or ')} of its own, so this phone's were kept and are shared now.` : '';
  if (!r.reached) return `Couldn't reach ${withWhat} just now. What you chose is saved, and everything is compared at the next sync.${kept}`;
  const parts = [`Compared everything with ${withWhat}: ${r.received} came in, ${r.sent} went out.${kept}`];
  if (r.removedHere) parts.push(`${r.removedHere} removed from this phone.`);
  if (r.removedForAll) parts.push(`${r.removedForAll} of the household's removed for everyone.`);
  return parts.join(' ');
}
