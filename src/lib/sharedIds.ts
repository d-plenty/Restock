// 0.20.3: a set of pantry item ids the household shares, for the things Restock adds to the shopping
// list by itself: "waiting for a special" (waitForSpecial.ts) and "every week" (weekly.ts).
//
// In a household each id is a row of the household's settings, `<prefix><item id>` → { at }
// (household_settings: rows a version doesn't know come across untouched, so phones, the server and
// older versions carry them without knowing them, as they do a shared shopping trip). A phone that
// isn't in a household, or has sharing turned off (Household sync → Resync, settings.shareWaiting, on unless
// false), keeps its own in kv; they move to the household's rows when it shares.
import { getKV, getSettings, nowIso, putKV, queryRows, refresh, runOps, updateSettings } from './db';

/** id → when it was asked ('' when the row can't be read: it still counts, someone asked). */
export type Asked = Record<string, string>;

const inHousehold = async (): Promise<boolean> => (await queryRows("SELECT 1 FROM household WHERE k = 'owner' LIMIT 1").catch(() => [])).length > 0;
/** Are these the household's on this phone: in a household, and sharing not turned off (on unless false)? */
export const autoShared = async (): Promise<boolean> => (await inHousehold()) && (await getSettings()).shareWaiting !== false;

const whenOf = (v: string): string => {
  try {
    const at = (JSON.parse(v) as { at?: unknown }).at;
    return typeof at === 'string' && !Number.isNaN(Date.parse(at)) ? at : '';
  } catch {
    return '';
  }
};

export interface SharedIds {
  /** Everything in the set: the household's, and this phone's own (moved to the household's once it shares). */
  read(): Promise<Asked>;
  /** Add or remove one (for the whole household, when this phone shares). */
  set(id: string, on: boolean): Promise<void>;
  /** Remove several. */
  stop(ids: string[]): Promise<void>;
  /** Before sharing is turned off: this phone keeps a copy of the household's. */
  keepCopy(): Promise<void>;
}

const stores: SharedIds[] = [];

export function sharedIds(prefix: string, kvKey: string): SharedIds {
  const readOwn = async (): Promise<Asked> => {
    const w = await getKV<Asked>(kvKey).catch(() => undefined);
    return w && typeof w === 'object' && !Array.isArray(w) ? w : {};
  };
  const readShared = async (): Promise<Asked> => {
    const rows = await queryRows<{ k: string; v: string }>(`SELECT k, v FROM household_settings WHERE k LIKE '${prefix}%'`).catch(() => []);
    return Object.fromEntries(rows.map((r) => [r.k.slice(prefix.length), whenOf(r.v)]).filter(([id]) => id));
  };
  const rowOp = (id: string, at: string) => ({ sql: 'INSERT OR REPLACE INTO household_settings (k, v) VALUES (?, ?)', params: [prefix + id, JSON.stringify({ at })] });

  const read = async (): Promise<Asked> => {
    const house = await autoShared();
    const [own, shared] = await Promise.all([readOwn(), house ? readShared() : Promise.resolve({} as Asked)]);
    const mine = Object.entries(own).filter(([id]) => !(id in shared));
    if (house && Object.keys(own).length) {
      if (mine.length) await runOps(mine.map(([id, at]) => rowOp(id, at)));
      await putKV(kvKey, {});
    }
    return { ...Object.fromEntries(mine), ...shared };
  };
  const stop = async (ids: string[]): Promise<void> => {
    if (!ids.length) return;
    const own = await readOwn();
    if (ids.some((id) => id in own)) await putKV(kvKey, Object.fromEntries(Object.entries(own).filter(([id]) => !ids.includes(id))));
    const there = (await autoShared()) ? await readShared() : {};
    const gone = ids.filter((id) => id in there);
    if (gone.length) await runOps(gone.map((id) => ({ sql: 'DELETE FROM household_settings WHERE k = ?', params: [prefix + id] })));
  };
  const set = async (id: string, on: boolean): Promise<void> => {
    const w = await read();
    if (on === id in w) return;
    if (!on) await stop([id]);
    else if (await autoShared()) await runOps([rowOp(id, nowIso())]);
    else await putKV(kvKey, { ...(await readOwn()), [id]: nowIso() });
    refresh();
  };
  const keepCopy = async (): Promise<void> => {
    await putKV(kvKey, { ...(await readShared()), ...(await readOwn()) });
  };
  const store = { read, set, stop, keepCopy };
  stores.push(store);
  return store;
}

/**
 * Household sync → Resync: share these with the household, or not (this phone's own choice). On: what this
 * phone had on its own joins the household's. Off: this phone keeps a copy of everything there is
 * now and carries on by itself; the household's stay theirs.
 */
export async function setAutoSharing(on: boolean): Promise<void> {
  if (!on && (await autoShared())) for (const s of stores) await s.keepCopy();
  await updateSettings({ shareWaiting: on ? undefined : false }, { local: true });
  if (on) for (const s of stores) await s.read();
  refresh();
}
