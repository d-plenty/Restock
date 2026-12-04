// @vitest-environment jsdom
// 0.15.1: each version of the app says only what belongs in it (docs/STORES.md).
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, test } from 'vitest';
import { appChannel, setChannel, updatesByHand } from '../../lib/updates';
import { show, screen } from '../../test/screen';
import { ComingSoon } from './Soon';

const titles = () => screen.getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? '');

describe('Coming soon, in each version', () => {
  afterEach(() => setChannel('github'));
  test('the APK: F-Droid, and the iPhone app from a computer', async () => {
    setChannel('github');
    expect(updatesByHand()).toBe(true);
    await show(<ComingSoon />);
    // 0.18.1: the official app stores, F-Droid's main repository and Running low (no iPhone widgets on Android)
    expect(titles()).toEqual(['The App Store and Google Play: more about it', 'F-Droid: more about it', 'Running low: more about it']);
  });
  test('Google Play: no other app store, and nothing about F-Droid or Obtainium', async () => {
    setChannel('play');
    expect(appChannel()).toBe('play');
    expect(updatesByHand()).toBe(false);
    await show(<ComingSoon />);
    expect(titles()).not.toContain('F-Droid: more about it');
    expect(titles()).not.toContain('The App Store and Google Play: more about it');
  });
  test('the App Store: nothing about installing from a computer', async () => {
    setChannel('appstore');
    await show(<ComingSoon />);
    expect(document.body.textContent).not.toMatch(/from a computer|F-Droid/);
    expect(titles()).toEqual(['Widgets on iPhone and iPad: more about it', 'Running low: more about it']);
  });
});

describe('no version updates itself (0.20.1), and Google Play\'s asks for the battery list', () => {
  const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
  test('no manifest asks to install apps; Google Play\'s takes out the background question', () => {
    expect(read('../../../android/app/src/main/AndroidManifest.xml')).not.toContain('REQUEST_INSTALL_PACKAGES');
    const m = read('../../../android/app/src/play/AndroidManifest.xml');
    expect(m).not.toContain('REQUEST_INSTALL_PACKAGES');
    expect(m).toContain('<uses-permission android:name="android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS" tools:node="remove" />');
  });
  test('the native side has no updater, and Google Play\'s asks for the battery list instead', () => {
    const java = read('../../../android/app/src/main/java/org/plentysoftware/restock/RestockNativePlugin.java');
    expect(java).not.toContain('installUpdate');
    expect(java).toMatch(/!"play"\.equals\(BuildConfig\.CHANNEL\)\s*\? new Intent\(Settings\.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS/);
    expect(java).toContain('Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS');
    expect(read('../../../android/app/build.gradle')).not.toContain('SELF_UPDATE');
  });
});
