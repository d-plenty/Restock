// @vitest-environment jsdom
// 0.20.1: getting ready for 1.0, as someone using it sees it: where updates come from now, the
// one-time notice, and the Beta testing features switch.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { getSettings, runOps, updateSettings } from '../../lib/db';
import { betaOn } from '../../lib/extras';
import { betaFirstLook, betaSaid } from '../../lib/extrasState';
import { setChannel } from '../../lib/updates';
import { freshData, screen, show, tap, waitFor } from '../../test/screen';
import { ReadyNotice } from '../ReadyNotice';
import { SettingsScreen } from './Settings';
import { UpdateRows } from './SettingsParts';

beforeEach(() => freshData({ empty: true }));
afterEach(() => setChannel('github'));

describe('where updates come from', () => {
  test('the APK: Check for updates is greyed and says why, with F-Droid, Obtainium and GitHub under it', async () => {
    await show(<UpdateRows settings={await getSettings()} />);
    expect(screen.getByText('Check for updates').closest('[aria-disabled="true"]')).not.toBeNull();
    expect(document.body.textContent).toMatch(/no longer updates itself.*ready for 1\.0.*App Store and Google Play/);
    for (const name of [/Open F-Droid/, /QR code/, /Open Obtainium/]) expect(screen.getByRole('button', { name })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Latest APK/ }).getAttribute('href')).toBe('https://github.com/d-plenty/Restock/releases/latest');
    expect(screen.getByRole('link', { name: /More information on GitHub/ })).toBeTruthy();
    // nothing left to check or install with
    expect(screen.queryByRole('button', { name: /^Check$|^Update$/ })).toBeNull();
  });
  test('it still tells you when an update is out (a switch to turn that off), and says which version when one is', async () => {
    await show(<UpdateRows settings={{ ...(await getSettings()), updates: { notify: true, told: '99.0.0' } }} />);
    expect((screen.getByRole('checkbox', { name: /Tell me when there's an update/ }) as HTMLInputElement).checked).toBe(true);
    expect(document.body.textContent).toMatch(/Nothing is downloaded or installed/);
    expect(screen.getByRole('status').textContent).toMatch(/Restock 99\.0\.0 is out/);
    expect(screen.getByLabelText('How often to check for updates')).toBeTruthy();
  });
  test('turned off, it says nothing and asks nothing', async () => {
    await show(<UpdateRows settings={{ ...(await getSettings()), updates: { notify: false } }} />);
    expect((screen.getByRole('checkbox', { name: /Tell me when there's an update/ }) as HTMLInputElement).checked).toBe(false);
    expect(screen.queryByLabelText('How often to check for updates')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });
  test('QR code shows the repository to scan, and its address to type', async () => {
    await show(<UpdateRows settings={await getSettings()} />);
    await tap(/QR code/);
    expect(document.body.textContent).toContain('https://d-plenty.github.io/Restock/repo');
    expect(screen.getByRole('button', { name: /Hide QR code/ })).toBeTruthy();
  });
  test('Google Play’s copy says Google Play, and nothing about F-Droid or Obtainium', async () => {
    setChannel('play');
    await show(<UpdateRows settings={await getSettings()} />);
    expect(document.body.textContent).toMatch(/Google Play keeps it up to date/);
    expect(document.body.textContent).not.toMatch(/F-Droid|Obtainium/);
  });
});

describe('the notice after updating', () => {
  test('someone using a custom tab or another shop is told it was turned on for them', async () => {
    const close = vi.fn();
    await show(<ReadyNotice said={{ v: 'on', why: 'using' }} onClose={close} />);
    expect(screen.getByRole('heading', { name: 'Getting ready for 1.0' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Beta features are on for you' })).toBeTruthy();
    expect(document.body.textContent).toMatch(/Restock turned them on for you because you’re using custom tabs or shops besides Coles, Woolworths and Aldi/);
    expect(screen.getByRole('heading', { name: 'Restock no longer updates itself' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Open F-Droid/ })).toBeTruthy();
    await tap('Got it');
    expect(close).toHaveBeenCalledOnce();
  });
  test('someone who isn’t is told it’s off, and where to turn it on', async () => {
    await show(<ReadyNotice said={{ v: 'off' }} onClose={() => undefined} />);
    expect(screen.getByRole('heading', { name: 'Beta features are off for you' })).toBeTruthy();
    expect(document.body.textContent).toMatch(/turn on Beta testing features in Settings, Advanced/);
  });
  test('a server household is told why it’s on; a store copy has no update part', async () => {
    setChannel('play');
    await show(<ReadyNotice said={{ v: 'on', why: 'server' }} onClose={() => undefined} />);
    expect(document.body.textContent).toMatch(/because your Restock server has them on/);
    expect(screen.queryByRole('heading', { name: 'Restock no longer updates itself' })).toBeNull();
    expect(document.body.textContent).toMatch(/One thing changed/);
  });
});

describe('Settings → Advanced: Beta testing features', () => {
  const theSwitch = () => screen.findByRole('checkbox', { name: /Beta testing features/ });
  test('off on a new phone, with the testing tools hidden; on shows them and says where things are', async () => {
    const seen = await show(<SettingsScreen page="advanced" />, 'more');
    const sw = (await theSwitch()) as HTMLInputElement;
    expect(sw.checked).toBe(false);
    expect(screen.queryByText('Diagnostics')).toBeNull();
    sw.click();
    await waitFor(async () => expect(betaOn(await getSettings())).toBe(true));
    await waitFor(() => expect(screen.getAllByText('Diagnostics').length).toBeGreaterThan(0));
    expect(seen.toasts.join(' ')).toMatch(/Beta features are on/);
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
    await waitFor(() => expect(document.body.textContent).toMatch(/your Restock server has beta features on/));
    sw.click();
    await new Promise((r) => setTimeout(r, 50));
    expect(betaOn(await getSettings())).toBe(true);
  });
});
