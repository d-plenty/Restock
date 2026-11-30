// 0.20.1: Extra shops and tabs (lib/extras.ts has the rules), with the database: turning the
// switch on and off, the one look when Restock updates (on for anyone already using what it
// covers), keeping it on while the household needs it, and what the notice says.
import { getKV, getSettings, householdContext, putKV, queryRows, updateSettings } from './db';
import { betaOn, bringBack, extrasAllowed, lockedBy, putAway, serverSaysBeta, usesExtras } from './extras';

/** What this phone was last told about the switch (kv). `notice`: the one-time box after updating hasn't been read yet. */
export interface BetaSaid {
  v: 'on' | 'off';
  /** Why it's on: this phone uses what it covers, the switch was already on, or the household's server has it on. */
  why?: 'using' | 'had' | 'server';
  notice?: boolean;
}
const SAID = 'betaSaid';
export const betaSaid = () => getKV<BetaSaid>(SAID);

/** Anything on this phone from a tab besides Pantry, or a shop besides the three (an item, a product, a receipt)? */
export async function hasExtrasData(): Promise<boolean> {
  const one = async (sql: string) => (await queryRows<{ n: number }>(sql).catch(() => [])).length > 0;
  return (
    (await one("SELECT 1 AS n FROM items WHERE COALESCE(section, 'pantry') != 'pantry' LIMIT 1")) ||
    (await one("SELECT 1 AS n FROM products WHERE chain NOT IN ('coles', 'woolworths', 'aldi', 'other') LIMIT 1")) ||
    (await one("SELECT 1 AS n FROM receipts WHERE (chain IS NOT NULL AND chain NOT IN ('coles', 'woolworths', 'aldi', 'other')) OR COALESCE(section, 'pantry') != 'pantry' LIMIT 1"))
  );
}

/**
 * Once, the first time 0.20.1 (or later) opens: a phone already using a custom tab or another shop
 * (in its settings, or with items, products or receipts of them) has the switch turned on, so
 * nothing it has goes away; a phone that isn't keeps it off. Either way the notice says which. A
 * new phone starts off and is told nothing.
 */
export async function betaFirstLook(): Promise<void> {
  if (await betaSaid()) return;
  // 0.20.3: a copy from Google Play or the App Store has no such switch, and nothing to say about it
  if (!extrasAllowed()) return void (await putKV(SAID, { v: 'off' } satisfies BetaSaid));
  const s = await getSettings();
  if (!s.onboarded) return void (await putKV(SAID, { v: betaOn(s) ? 'on' : 'off' } satisfies BetaSaid));
  const house = await householdContext();
  const server = !!house && serverSaysBeta(house.rows);
  const using = usesExtras(s) || (await hasExtrasData());
  const had = betaOn(s);
  if ((using || server) && !had) await updateSettings(bringBack(s), { local: true });
  const why = server ? 'server' : using ? 'using' : 'had';
  await putKV(SAID, (using || had || server ? { v: 'on', why, notice: true } : { v: 'off', notice: true }) satisfies BetaSaid);
}

/** The one-time notice has been read. */
export async function betaNoticeRead(): Promise<void> {
  const said = await betaSaid();
  if (said?.notice) await putKV(SAID, { ...said, notice: undefined });
}

/**
 * The switch brought in line with what's here: on when the household's server has it on (its
 * `beta` row). Settings that hold an extra already count as on (db.ts withBeta). Says what to tell
 * the person when it came on by itself since they were last told ("turned on because…"), once.
 */
export async function reconcileBeta(): Promise<'server' | 'using' | null> {
  if (!extrasAllowed()) return null;
  let s = await getSettings();
  const house = await householdContext();
  const server = !!house && serverSaysBeta(house.rows);
  if (server && !betaOn(s)) s = await updateSettings(bringBack(s));
  const said = await betaSaid();
  if (!said) return null; // the first look hasn't run (a new phone still in setup)
  if (betaOn(s) && said.v === 'off') {
    const why = server ? 'server' : 'using';
    // (settings that count as on are saved as on, so the background check and the next read agree)
    await updateSettings({ beta: { enabled: true } }, { local: true });
    await putKV(SAID, { v: 'on', why, notice: said.notice } satisfies BetaSaid);
    return said.notice ? null : why; // the notice itself will say so
  }
  return null;
}

// The app says so (a message on screen) when the switch came on by itself.
let tell: ((why: 'server' | 'using') => void) | undefined;
export const onBetaCameOn = (fn: (why: 'server' | 'using') => void) => void (tell = fn);
/** reconcileBeta, and the person told when it came on. Never throws (sync and restores call it in passing). */
export async function keepBetaRight(): Promise<void> {
  try {
    const why = await reconcileBeta();
    if (why) tell?.(why);
  } catch (e) {
    console.error('beta', e);
  }
}

/**
 * After a restore or an import: what came in decides. Custom tabs or other shops among it turn the
 * switch on (and say so, when it was off); a restore replaces what this phone was last told, so
 * that's written again.
 */
export async function betaAfterRestore(): Promise<void> {
  if (!extrasAllowed()) return;
  try {
    const s = await getSettings();
    const was = betaOn(s);
    const using = usesExtras(s) || (await hasExtrasData());
    if (using && !was) await updateSettings({ beta: { enabled: true } }, { local: true });
    await putKV(SAID, (using || was ? { v: 'on', why: using ? 'using' : 'had' } : { v: 'off' }) satisfies BetaSaid);
    if (using && !was) tell?.('using');
  } catch (e) {
    console.error('beta', e);
  }
}

export const CAME_ON_WORDS: Record<'server' | 'using', string> = {
  server: 'Extra shops and tabs are now on, because your Restock server has them on.',
  using: 'Extra shops and tabs are now on, because this phone has custom tabs or shops besides Coles, Woolworths and Aldi.',
};

/**
 * Settings → Advanced: the switch. On brings back what was put away. Off puts the custom tabs and
 * other shops away (nothing is deleted), unless the household needs it on: then it says why.
 */
export async function setBeta(on: boolean): Promise<{ ok: true } | { ok: false; locked: 'server' | 'household' }> {
  const s = await getSettings();
  if (on && !extrasAllowed()) return { ok: true };
  if (on) {
    await updateSettings(bringBack(s));
    await putKV(SAID, { v: 'on', why: 'had' } satisfies BetaSaid);
    return { ok: true };
  }
  const locked = lockedBy(s, await householdContext());
  if (locked) return { ok: false, locked };
  // This phone's own (nothing of it is the household's, or it would be locked): never written to the household's rows.
  await updateSettings(putAway(s), { local: true });
  await putKV(SAID, { v: 'off' } satisfies BetaSaid);
  return { ok: true };
}

/** Why the switch can't be turned off here, for the settings page (null: it can). */
export async function betaLock(): Promise<'server' | 'household' | null> {
  return lockedBy(await getSettings(), await householdContext());
}
