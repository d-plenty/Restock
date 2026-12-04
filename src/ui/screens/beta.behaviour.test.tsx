// @vitest-environment jsdom
// 0.20.1: getting ready for 1.0, as someone using it sees it: where updates come from now, the
// one-time notice, and the Extra shops and tabs switch.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { getSettings, runOps, updateSettings } from '../../lib/db';
import { betaOn } from '../../lib/extras';
import { betaFirstLook, betaSaid } from '../../lib/extrasState';
import { setChannel } from '../../lib/updates';
import { cleanup, freshData, screen, show, tap, waitFor } from '../../test/screen';
import { ReadyNotice } from '../ReadyNotice';
import { SettingsScreen } from './Settings';
import { AboutPage } from './AboutPage';
import type { Settings } from '../../types';

beforeEach(() => freshData({ empty: true }));
afterEach(() => setChannel('github'));

const about = async (settings?: Partial<Settings>) => show(<AboutPage settings={{ ...(await getSettings()), ...settings }} onWhatsNew={() => undefined} onRead={() => undefined} />);

describe('About: where updates come from, for the copy it is', () => {
  test('the APK: it says Restock doesn’t install its own updates, with F-Droid, Obtainium and GitHub, one button each', async () => {
    await about();
    expect(document.body.textContent).toMatch(/Version \d+\.\d+\.\d+/);
    expect(document.body.textContent).toMatch(/Android · installed from the APK/);
    expect(document.body.textContent).toMatch(/doesn’t install its own updates/);
    for (const name of [/^Open F-Droid$/, /^Open Obtainium$/]) expect(screen.getByRole('button', { name })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Latest APK/ }).getAttribute('href')).toBe('https://github.com/plentysoftware/Restock/releases/latest');
    // nothing left to check or install with
    expect(screen.queryByRole('button', { name: /^Check$|^Update$|Check for updates/ })).toBeNull();
  });
  test('it still tells you when an update is out (a switch to turn that off), and says which version when one is', async () => {
    await about({ updates: { notify: true, told: '99.0.0' } });
    expect((screen.getByRole('checkbox', { name: /Tell me when there's an update/ }) as HTMLInputElement).checked).toBe(true);
    expect(document.body.textContent).toMatch(/nothing is downloaded/);
    expect(screen.getByRole('status').textContent).toMatch(/Restock 99\.0\.0 is out/);
    expect(screen.getByLabelText('How often to check for updates')).toBeTruthy();
  });
  test('turned off, it says nothing and asks nothing', async () => {
    await about({ updates: { notify: false } });
    expect((screen.getByRole('checkbox', { name: /Tell me when there's an update/ }) as HTMLInputElement).checked).toBe(false);
    expect(screen.queryByLabelText('How often to check for updates')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });
  test('the QR code shows the repository to scan, and its address to type', async () => {
    await about();
    await tap(/Show its QR code/);
    expect(document.body.textContent).toContain('https://restock.plentysoftware.org/repo');
    expect(document.body.textContent).toContain('74b35f1e9885dafc7c38a3cf9c7a503343a4156580760e4d257b531e74c908d6');
    expect(screen.getByRole('button', { name: /Hide the QR code/ })).toBeTruthy();
  });
  test('Google Play’s copy: Google Play only, no other place to get apps, and no update switch', async () => {
    setChannel('play');
    await about({ updates: { notify: true, told: '99.0.0' } });
    expect(document.body.textContent).toMatch(/Android · from Google Play/);
    expect(document.body.textContent).toMatch(/Google Play keeps Restock up to date/);
    expect(screen.getByRole('button', { name: 'Open Google Play' })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/F-Droid|Obtainium|APK|\.ipa/);
    expect(screen.queryByRole('checkbox', { name: /Tell me when/ })).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });
  test('the App Store’s copy says the App Store, and nothing else', async () => {
    setChannel('appstore');
    await about();
    expect(document.body.textContent).toMatch(/The App Store keeps Restock up to date/);
    expect(document.body.textContent).not.toMatch(/F-Droid|Obtainium|APK|\.ipa|Google Play/);
    expect(screen.queryByRole('checkbox', { name: /Tell me when/ })).toBeNull();
  });
  test('every copy has the same links: what’s new, the policies, the source code and reporting a problem', async () => {
    for (const c of ['github', 'play', 'appstore'] as const) {
      setChannel(c);
      await about();
      for (const name of [/What's new/, /Privacy policy/, /Fine print/]) expect(screen.getByRole('button', { name })).toBeTruthy();
      expect(screen.getByRole('link', { name: /Source code/ }).getAttribute('href')).toBe('https://github.com/plentysoftware/Restock');
      expect(screen.getByRole('link', { name: /Report a problem/ }).getAttribute('href')).toBe('https://github.com/plentysoftware/Restock/issues');
      cleanup();
    }
  });
});

describe('the notice after updating', () => {
  test('someone using a custom tab or another shop is told it was turned on for them', async () => {
    const close = vi.fn();
    await show(<ReadyNotice said={{ v: 'on', why: 'using' }} onClose={close} />);
    expect(screen.getByRole('heading', { name: 'Getting ready for 1.0' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Extra shops and tabs are on for you' })).toBeTruthy();
    expect(document.body.textContent).toMatch(/Restock turned them on for you because you’re using custom tabs or shops besides Coles, Woolworths and Aldi/);
    expect(screen.getByRole('heading', { name: 'Restock no longer updates itself' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Open F-Droid/ })).toBeTruthy();
    await tap('Got it');
    expect(close).toHaveBeenCalledOnce();
  });
  test('someone who isn’t is told it’s off, and where to turn it on', async () => {
    await show(<ReadyNotice said={{ v: 'off' }} onClose={() => undefined} />);
    expect(screen.getByRole('heading', { name: 'Extra shops and tabs are off for you' })).toBeTruthy();
    expect(document.body.textContent).toMatch(/turn on Extra shops and tabs in Settings, Advanced/);
  });
  test('a server household is told why it’s on; a store copy has no update part', async () => {
    setChannel('play');
    await show(<ReadyNotice said={{ v: 'on', why: 'server' }} onClose={() => undefined} />);
    expect(document.body.textContent).toMatch(/because your Restock server has them on/);
    expect(screen.queryByRole('heading', { name: 'Restock no longer updates itself' })).toBeNull();
    expect(document.body.textContent).toMatch(/One thing changed/);
  });
});

describe('Settings → Advanced: Extra shops and tabs', () => {
  const theSwitch = () => screen.findByRole('checkbox', { name: /Extra shops and tabs/ });
  test('off on a new phone, with the testing tools hidden; on shows them and says where things are', async () => {
    const seen = await show(<SettingsScreen page="advanced" />, 'more');
    const sw = (await theSwitch()) as HTMLInputElement;
    expect(sw.checked).toBe(false);
    expect(screen.queryByText('Diagnostics')).toBeNull();
    sw.click();
    await waitFor(async () => expect(betaOn(await getSettings())).toBe(true));
    await waitFor(() => expect(screen.getAllByText('Diagnostics').length).toBeGreaterThan(0));
    expect(seen.toasts.join(' ')).toMatch(/Extra shops and tabs are on/);
    expect((await betaSaid())?.v).toBe('on');
  });
  test('with the server’s switch on it stays on, and says why', async () => {
    await runOps([
      { sql: "INSERT OR REPLACE INTO sync_meta (key, value) VALUES ('applying', '1')" },
      { sql: "INSERT OR REPLACE INTO household (k, v) VALUES ('owner', 'x')" },
      { sql: "INSERT OR REPLACE INTO household_settings (k, v) VALUES ('beta', 'true')" },
      { sql: "DELETE FROM sync_meta WHERE key = 'applying'" },
    ]);
    await updateSettings({ onboarded: true });
    await betaFirstLook();
    await show(<SettingsScreen page="advanced" />, 'more');
    const sw = (await theSwitch()) as HTMLInputElement;
    expect(sw.checked).toBe(true);
    await waitFor(() => expect(document.body.textContent).toMatch(/your Restock server has extra shops and tabs on/));
    sw.click();
    await new Promise((r) => setTimeout(r, 50));
    expect(betaOn(await getSettings())).toBe(true);
  });
});
