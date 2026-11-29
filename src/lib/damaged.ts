// 0.20.0: a damaged database file. On one iPhone the file itself was damaged ("database disk image
// is malformed"): every read of the items and their prices failed, so Home, Pantry and the list
// stayed on "Loading…" for weeks, and Erase everything failed too. Now the first such error (or the
// start-up check) is remembered here, and the app shows a screen that says so and offers a repair
// (ui/Damaged.tsx) instead of loading for ever.

/** SQLite's words for a file it can't trust. */
const DAMAGE = /disk image is malformed|file is not a database|database corrupt|malformed database schema/i;

export const saysDamaged = (e: unknown): boolean => DAMAGE.test(e instanceof Error ? e.message : String(e));

let damage: { why: string; at: number } | undefined;
const heard = new Set<() => void>();

/** A database error: remembered if it says the file is damaged. Returns whether it did. */
export function noteDbFailure(e: unknown, what = ''): boolean {
  if (!saysDamaged(e)) return false;
  if (!damage) {
    damage = { why: `${(e instanceof Error ? e.message : String(e)).replace(/\s+/g, ' ').slice(0, 200)}${what ? ` (${what})` : ''}`, at: Date.now() };
    for (const fn of heard) fn();
  }
  return true;
}

/** The start-up check found problems. */
export function noteCheckFailed(said: string): void {
  if (damage) return;
  damage = { why: `The start-up check said: ${said.replace(/\s+/g, ' ').slice(0, 200)}`, at: Date.now() };
  for (const fn of heard) fn();
}

export const damageNow = (): { why: string; at: number } | undefined => damage;
export function onDamage(fn: () => void): () => void {
  heard.add(fn);
  return () => void heard.delete(fn);
}
/** After a repair or an erase (and for the tests). */
export function clearDamage(): void {
  damage = undefined;
  for (const fn of heard) fn();
}
