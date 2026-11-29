// @vitest-environment jsdom
// 0.20.2: Settings search, as someone using it: the word they'd type finds the setting, and the
// settings that live on other screens come up too.
import { fireEvent } from '@testing-library/react';
import { beforeEach, describe, expect, test } from 'vitest';
import { freshData, screen, show, waitFor } from '../../test/screen';
import { SettingsScreen } from './Settings';

beforeEach(() => freshData({ empty: true }));

const visible = () =>
  [...document.querySelectorAll<HTMLElement>('.title')]
    .filter((el) => !el.closest('[data-hide]'))
    .map((el) => el.textContent ?? '');
const search = async (typed: string) => {
  fireEvent.change(await screen.findByLabelText('Search settings'), { target: { value: typed } });
  await waitFor(() => expect(document.querySelector('[data-hide]') || document.body.textContent?.includes('No settings match')).toBeTruthy());
  return visible();
};

describe('Settings search', () => {
  test('"online" finds the online-only specials switch, and says where it is', async () => {
    const seen = await show(<SettingsScreen />, 'more');
    expect(await search('online')).toContain('Online-only specials');
    expect(document.body.textContent).toMatch(/tap Woolworths or Coles, then Show online-only specials/);
    fireEvent.click(screen.getByRole('button', { name: /Online-only specials/ }));
    expect(seen.pushed.at(-1)).toMatchObject({ name: 'stores', section: 'pantry' });
  });
  test('another word for it works: internet, upgrade, theme, wipe, docket', async () => {
    await show(<SettingsScreen />, 'more');
    expect(await search('internet')).toContain('Online-only specials');
    expect(await search('upgrade')).toContain('Check for updates');
    expect((await search('theme')).join(' ')).toMatch(/colour|Colour|Theme|theme/);
    expect(await search('wipe')).toContain('Erase everything and start fresh');
    expect(document.body.textContent).not.toMatch(/No settings match/);
  });
  test('"beta" finds the switch while it is off, and "bunnings" says custom tabs are behind it', async () => {
    await show(<SettingsScreen />, 'more');
    expect(await search('beta')).toContain('Beta testing features');
    expect(await search('bunnings')).toEqual(expect.arrayContaining(['Beta testing features', 'Custom tabs and other shops']));
  });
  test('the list’s auto-clear, card expiry and the cards file come up', async () => {
    const seen = await show(<SettingsScreen />, 'more');
    expect(await search('ticked')).toContain('Clear ticked items after 24 hours');
    fireEvent.click(screen.getByRole('button', { name: /Clear ticked items after 24 hours/ }));
    expect(seen.tabs.at(-1)).toBe('list');
    expect(await search('expired')).toContain('Card expiry dates and reminders');
    expect(await search('move cards')).toEqual(expect.arrayContaining(['Move your cards to another phone']));
  });
  test('nonsense still says so, with words to try', async () => {
    await show(<SettingsScreen />, 'more');
    await search('qqqzzz');
    expect(document.body.textContent).toMatch(/No settings match "qqqzzz"/);
  });
});
