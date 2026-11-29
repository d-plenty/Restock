// 0.20.1: ticked lines come off the shopping lists by themselves, 24 hours after each was ticked,
// if nobody pressed Clear first. On unless turned off (the list's View options). It does what Clear
// does (db.ts deleteListEntries: the spending record notes the ticks first, and the household's
// other phones lose the lines too, as the list is shared), each time Restock opens or comes back.
import { deleteListEntries, getSettings, queryRows } from './db';

export const AUTO_CLEAR_HOURS = 24;
const MS = AUTO_CLEAR_HOURS * 3_600_000;

export const autoClearOn = (s: { listAutoClear?: boolean } | undefined): boolean => s?.listAutoClear !== false;

/** The ticked lines whose tick is 24 hours old or more (a tick from before ticks had a time: by when the line was added). */
export async function oldTicks(now = Date.now()): Promise<string[]> {
  const rows = await queryRows<{ id: string }>(
    'SELECT id FROM list_entries WHERE checked = 1 AND ((checked_at IS NOT NULL AND checked_at <= ?) OR (checked_at IS NULL AND created_at <= ?))',
    [now - MS, new Date(now - MS).toISOString()],
  );
  return rows.map((r) => r.id);
}

/** Clears them, unless it's turned off. How many went. */
export async function clearOldTicks(now = Date.now()): Promise<number> {
  if (!autoClearOn(await getSettings())) return 0;
  const ids = await oldTicks(now);
  if (ids.length) await deleteListEntries(ids);
  return ids.length;
}
