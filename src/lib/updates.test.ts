import { beforeEach, describe, expect, it, vi } from 'vitest';

// 0.20.1: Restock no longer updates itself. What's left: which copy this is, and opening F-Droid or
// Obtainium at Restock (their web pages when they aren't on the phone).

const opened: { url: string; fallback?: string }[] = [];
let answer: 'app' | 'web' | 'none' | 'throw' = 'app';
vi.mock('./sql/native', () => ({
  RestockNative: {
    openApp: async (o: { url: string; fallback?: string }) => {
      opened.push(o);
      if (answer === 'throw') throw new Error('not implemented');
      return { opened: answer };
    },
  },
}));
vi.mock('../stores/http', () => ({ isNative: () => true }));

import { readFileSync } from 'node:fs';
import { checkOnce, FDROID_APP_LINK, FDROID_REPO, isNewer, OBTAINIUM_APP_LINK, openUpdater, setChannel, updateCheckDue, updatesByHand, updateWaiting, versionOf } from './updates';

beforeEach(() => {
  opened.length = 0;
  answer = 'app';
  setChannel('github');
});

describe('where updates come from (0.20.1)', () => {
  it('only the APK from GitHub, Obtainium or the F-Droid repo says so: not Google Play’s copy', () => {
    expect(updatesByHand()).toBe(true);
    setChannel('play');
    expect(updatesByHand()).toBe(false);
    setChannel('fdroid');
    expect(updatesByHand()).toBe(false);
  });

  it('opens F-Droid at Restock’s repo, and Obtainium at Restock', async () => {
    expect(await openUpdater('fdroid')).toBe('app');
    expect(await openUpdater('obtainium')).toBe('app');
    expect(opened.map((o) => o.url)).toEqual([FDROID_APP_LINK, OBTAINIUM_APP_LINK]);
    expect(opened[0].fallback).toBe(FDROID_REPO);
    expect(opened.every((o) => o.fallback?.startsWith('https://'))).toBe(true);
  });

  it('says when the app isn’t on the phone (its web page opened instead)', async () => {
    answer = 'web';
    expect(await openUpdater('fdroid')).toBe('web');
  });

  it('an older native side: the web page', async () => {
    answer = 'throw';
    const win = vi.fn();
    vi.stubGlobal('window', { open: win });
    expect(await openUpdater('obtainium')).toBe('web');
    expect(win).toHaveBeenCalledOnce();
    vi.unstubAllGlobals();
  });

  it('nothing is left that downloads an APK or installs one', () => {
    const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
    expect(read('./updates.ts')).not.toMatch(/installUpdate|browser_download_url|\.apk'/);
    const plugin = read('../../android/app/src/main/java/org/plentysoftware/restock/RestockNativePlugin.java');
    expect(plugin).not.toMatch(/installUpdate|REQUEST_INSTALL_PACKAGES|application\/vnd\.android\.package-archive/);
    expect(read('../../android/app/src/main/AndroidManifest.xml')).not.toContain('REQUEST_INSTALL_PACKAGES');
    // only the two kinds of link, and an https page
    expect(plugin).toMatch(/url\.startsWith\("fdroidrepos:\/\/"\) \|\| url\.startsWith\("obtainium:\/\/"\)/);
  });
});

describe("Tell me when there's an update (0.20.1: it only tells)", () => {
  const NOW = Date.parse('2026-12-01T00:00:00.000Z');
  const DAY = 86_400_000;
  it('reads only the version number from GitHub’s answer', () => {
    expect(versionOf({ tag_name: 'v0.21.0', body: 'notes', assets: [{ name: 'restock.apk' }] })).toBe('0.21.0');
    expect(versionOf({ tag_name: '1.0.0' })).toBe('1.0.0');
    for (const bad of [{}, null, { tag_name: 'latest' }, { tag_name: 'v1' }, { tag_name: '0.21.0<script>' }, { tag_name: 5 }]) expect(versionOf(bad)).toBeUndefined();
    expect(isNewer('0.20.10', '0.20.9')).toBe(true);
    expect(isNewer('0.20.1', '0.20.1')).toBe(false);
  });
  it('is due once a day (or every 7 days), only on the APK, and only when it’s on', () => {
    expect(updateCheckDue({ notify: true }, NOW)).toBe(true);
    expect(updateCheckDue({ notify: true, lastCheck: new Date(NOW - DAY + 1000).toISOString() }, NOW)).toBe(false);
    expect(updateCheckDue({ notify: true, lastCheck: new Date(NOW - DAY).toISOString() }, NOW)).toBe(true);
    expect(updateCheckDue({ notify: true, everyDays: 7, lastCheck: new Date(NOW - 6 * DAY).toISOString() }, NOW)).toBe(false);
    expect(updateCheckDue({ notify: true, everyDays: 7, lastCheck: new Date(NOW - 7 * DAY).toISOString() }, NOW)).toBe(true);
    expect(updateCheckDue({ notify: false }, NOW)).toBe(false);
    expect(updateCheckDue(undefined, NOW)).toBe(false);
    for (const c of ['play', 'fdroid', 'appstore', 'sideload'] as const) {
      setChannel(c);
      expect(updateCheckDue({ notify: true }, NOW), c).toBe(false);
    }
  });
  it('tells about a newer version once, and notes when it looked either way', async () => {
    const first = await checkOnce({ notify: true }, '0.20.1', NOW, async () => '0.21.0');
    expect(first).toEqual({ save: { notify: true, lastCheck: new Date(NOW).toISOString(), told: '0.21.0' }, tell: '0.21.0' });
    const again = await checkOnce(first.save, '0.20.1', NOW + DAY, async () => '0.21.0');
    expect(again.tell).toBeUndefined();
    expect(again.save.told).toBe('0.21.0');
    // a newer one still: said
    expect((await checkOnce(again.save, '0.20.1', NOW + 2 * DAY, async () => '0.22.0')).tell).toBe('0.22.0');
    // nothing newer, or GitHub not answering: nothing said, the time still noted (so it isn't asked again at once)
    expect(await checkOnce({ notify: true }, '0.20.1', NOW, async () => '0.20.1')).toEqual({ save: { notify: true, lastCheck: new Date(NOW).toISOString() } });
    const failed = await checkOnce({ notify: true }, '0.20.1', NOW, async () => { throw new Error('offline'); });
    expect(failed.tell).toBeUndefined();
    expect(failed.save.lastCheck).toBe(new Date(NOW).toISOString());
  });
  it('About says which version is waiting, until this copy catches up', () => {
    expect(updateWaiting({ told: '0.21.0' }, '0.20.1')).toBe('0.21.0');
    expect(updateWaiting({ told: '0.21.0' }, '0.21.0')).toBeUndefined();
    expect(updateWaiting({ told: 'nonsense' }, '0.20.1')).toBeUndefined();
    expect(updateWaiting(undefined, '0.20.1')).toBeUndefined();
  });
});

