import { isIos } from './platform';
import { RestockNative, type AppChannel } from './sql/native';
import { isNative } from '../stores/http';
import { giveUpAfter } from './giveUp';
import { setExtrasAllowed } from './extras';

/**
 * 0.20.1: Restock doesn't update itself any more. "Check for updates", the Update available card on
 * Home and everything that downloaded and installed a release (the APK, Android's installer and its
 * permission) went, ready for 1.0 on the App Store and Google Play, where an app may not do that.
 * New versions come from where Restock was installed: F-Droid (Restock's own repo), Obtainium or
 * GitHub for the APK, the stores for theirs.
 *
 * What's left here: which copy of Restock this is, the places to get the next one, and, for the APK
 * only, "Tell me when there's an update": once a day (or a week) when Restock opens it asks GitHub
 * for the newest version's number, and says so when there's a newer one. It only tells; nothing is
 * downloaded.
 */
// Which version this is, is asked of the app's native side as it starts (learnChannel); until then
// (and in the web preview) it's guessed.
let channel: AppChannel = import.meta.env.VITE_FDROID ? 'fdroid' : isIos() ? 'sideload' : 'github';
/** Where this copy of Restock came from (AppChannel). */
export const appChannel = (): AppChannel => channel;
export function setChannel(c: AppChannel): void {
  channel = c;
  // 0.20.3: the copies from the stores have the Pantry and the three supermarkets only (lib/extras.ts)
  setExtrasAllowed(!fromAStore());
}
/** Google Play's or the App Store's copy: the store updates it, and it follows the store's rules. */
export const fromAStore = (): boolean => channel === 'play' || channel === 'appstore';
/** Asks the app's native side which version it is (an older native side, or the web: kept as guessed). */
export async function learnChannel(): Promise<void> {
  if (!isNative()) return;
  try {
    const r = await RestockNative.channel();
    if (r && typeof r.channel === 'string') setChannel(r.channel);
  } catch {
    // an older build: what was guessed
  }
}

/**
 * The APK from GitHub, Obtainium or Restock's own F-Droid repo (Android, not Google Play's or the
 * main F-Droid repository's build): the copy that used to update itself, and now says where
 * updates come from (UpdateRows, the one-time notice).
 */
export const updatesByHand = (): boolean => channel === 'github' && !isIos() && !import.meta.env.VITE_FDROID;
/**
 * 0.20.3: the copies nothing else keeps up to date can be told when there's a new version: the APK,
 * and the iPhone and iPad app installed from a computer.
 */
export const tellsAboutUpdates = (): boolean => updatesByHand() || (isIos() && channel === 'sideload');

/** 0.20.3: where this copy's next version comes from, for Settings → About. */
export type UpdateSource = 'apk' | 'fdroid' | 'play' | 'sideload' | 'appstore';
export function updateSource(): UpdateSource {
  if (channel === 'play') return 'play';
  if (channel === 'appstore') return 'appstore';
  if (isIos()) return 'sideload';
  return channel === 'fdroid' || import.meta.env.VITE_FDROID ? 'fdroid' : 'apk';
}
/** "Android · the APK from GitHub": which copy this is, in a few words. */
export const SOURCE_WORDS: Record<UpdateSource, string> = {
  apk: 'Android · installed from the APK',
  fdroid: 'Android · from F-Droid',
  play: 'Android · from Google Play',
  sideload: 'Installed from a computer',
  appstore: 'From the App Store',
};

/** 0.15.1: Restock's own F-Droid repo (GitHub Pages), with every release: the page that says how to add it. */
export const FDROID_REPO = 'https://restock.plentysoftware.org/';
/** The repo itself, for a QR code F-Droid's "Add repository" scans, and the link F-Droid opens. */
/** 0.21.1: the repo's signing fingerprint (SHA-256) rides along, so F-Droid checks it instead of asking the person to. */
export const FDROID_FINGERPRINT = '74b35f1e9885dafc7c38a3cf9c7a503343a4156580760e4d257b531e74c908d6';
/** The address to type by hand (F-Droid then shows the fingerprint to compare). */
export const FDROID_REPO_PLAIN = 'https://restock.plentysoftware.org/repo';
export const FDROID_REPO_ADDRESS = `${FDROID_REPO_PLAIN}?fingerprint=${FDROID_FINGERPRINT}`;
export const FDROID_APP_LINK = `fdroidrepos://restock.plentysoftware.org/repo?fingerprint=${FDROID_FINGERPRINT}`;
/** Obtainium opens this with Restock ready to add; its own page when it isn't on the phone. */
export const OBTAINIUM_APP_LINK = 'obtainium://add/https://github.com/plentysoftware/Restock';
export const OBTAINIUM_PAGE = 'https://github.com/ImranR98/Obtainium#installation';
/** Where official Restock releases are published. */
export const RELEASES = 'https://github.com/plentysoftware/Restock/releases';
export const LATEST_RELEASE = 'https://github.com/plentysoftware/Restock/releases/latest';
/** 0.20.3: Restock's own page on Google Play (the Play app when it's on the phone). */
export const PLAY_APP_LINK = 'market://details?id=org.plentysoftware.restock';
export const PLAY_PAGE = 'https://play.google.com/store/apps/details?id=org.plentysoftware.restock';
/** F-Droid's own page for the app (a build for the main F-Droid repository). */
export const FDROID_OWN_PAGE = 'https://f-droid.org/packages/org.plentysoftware.restock/';
/** Installing the iPhone and iPad app from a computer, step by step. */
export const IPHONE_GUIDE = 'https://github.com/plentysoftware/Restock/blob/main/docs/IPHONE.md';
export const SOURCE_CODE = 'https://github.com/plentysoftware/Restock';
export const ISSUES = 'https://github.com/plentysoftware/Restock/issues';

/**
 * Opens F-Droid or Obtainium at Restock; when that app isn't on the phone, its web page instead.
 * Says which happened, so the screen can say "F-Droid isn't on this phone yet".
 */
export async function openUpdater(which: 'fdroid' | 'obtainium' | 'play' | 'fdroid-own'): Promise<'app' | 'web' | 'none'> {
  const [url, fallback] =
    which === 'fdroid' ? [FDROID_APP_LINK, FDROID_REPO] : which === 'play' ? [PLAY_APP_LINK, PLAY_PAGE] : which === 'fdroid-own' ? ['', FDROID_OWN_PAGE] : [OBTAINIUM_APP_LINK, OBTAINIUM_PAGE];
  if (url && isNative() && !isIos()) {
    try {
      const r = await RestockNative.openApp({ url, fallback });
      if (r?.opened === 'app' || r?.opened === 'web') return r.opened;
    } catch {
      // an older native side: the web page below
    }
  }
  try {
    window.open(fallback, '_blank', 'noopener');
    return 'web';
  } catch {
    return 'none';
  }
}

// ---------- "Tell me when there's an update" (the APK only; it only tells) ----------

const LATEST = 'https://api.github.com/repos/plentysoftware/Restock/releases/latest';
const DAY = 86_400_000;

/** Is version a newer than b? "0.7.10" is newer than "0.7.9". */
export function isNewer(a: string, b: string): boolean {
  const parts = (v: string) =>
    v
      .replace(/^v/i, '')
      .split(/[.-]/)
      .map((x) => parseInt(x, 10) || 0);
  const pa = parts(a);
  const pb = parts(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) > (pb[i] ?? 0);
  }
  return false;
}

/** The newest release's version, as GitHub's answer has it ("v0.21.0" → "0.21.0"), or undefined when it isn't one. */
export function versionOf(release: unknown): string | undefined {
  const tag = release && typeof release === 'object' ? (release as { tag_name?: unknown }).tag_name : undefined;
  const v = typeof tag === 'string' ? tag.trim().replace(/^v/i, '') : '';
  return /^\d{1,4}(\.\d{1,4}){1,3}$/.test(v) ? v : undefined;
}

/**
 * Asks GitHub for the newest release's version number. Only the request itself is sent (nothing
 * about you or the phone), and only the number is read: no notes, no file.
 */
export async function latestVersion(): Promise<string> {
  const res = await fetch(LATEST, { headers: { Accept: 'application/vnd.github+json' }, signal: giveUpAfter(15_000) });
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  const v = versionOf(await res.json());
  if (!v) throw new Error("Couldn't read the latest version from GitHub");
  return v;
}

export interface UpdateNotes {
  notify: boolean;
  lastCheck?: string;
  told?: string;
  everyDays?: number;
}

/** Is it time to ask again? On, the APK, and a day (or the 7 days picked) since it last asked. */
export function updateCheckDue(u: UpdateNotes | undefined, now = Date.now()): boolean {
  if (!tellsAboutUpdates() || !u?.notify) return false;
  const every = u.everyDays === 7 ? 7 * DAY : DAY;
  const last = u.lastCheck ? Date.parse(u.lastCheck) : NaN;
  return Number.isNaN(last) || now - last >= every || last > now;
}

/** The newer version the last check found, while this copy is still older than it. */
export function updateWaiting(u: Pick<UpdateNotes, 'told'> | undefined, current: string): string | undefined {
  const told = u?.told?.trim();
  return told && /^\d+(\.\d+)*$/.test(told) && isNewer(told, current) ? told : undefined;
}

/**
 * One check: what to save, and the version to tell the person about when it's newer than this copy
 * and they haven't been told about it yet (each version is said once).
 */
export async function checkOnce(u: UpdateNotes | undefined, current: string, now = Date.now(), ask: () => Promise<string> = latestVersion): Promise<{ save: UpdateNotes; tell?: string }> {
  const base: UpdateNotes = { notify: true, ...u, lastCheck: new Date(now).toISOString() };
  const latest = await ask().catch(() => undefined);
  if (!latest || !isNewer(latest, current)) return { save: base };
  return { save: { ...base, told: latest }, ...(u?.told === latest ? {} : { tell: latest }) };
}
