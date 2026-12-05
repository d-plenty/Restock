// @vitest-environment jsdom
// 1.1.0: Your data holds Household sync and Backups. Side by side (an iPad held sideways), opening
// one of them from Your data opens it on the right, and the list on the left still marks Your data.
import { fireEvent } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { freshData, screen, show, waitFor } from '../../test/screen';

vi.mock('../settingsSide', async (orig) => ({ ...(await orig<typeof import('../settingsSide')>()), useSettingsSplit: () => true }));

const { SettingsScreen, syncStanding, backupStanding } = await import('./Settings');

beforeEach(() => freshData({ empty: true }));

const marked = () => [...document.querySelectorAll('[aria-current="page"] .title')].map((e) => e.textContent);

describe('Your data, side by side', () => {
  test('Household sync and Backups open on the right, and Your data stays marked on the left', async () => {
    const seen = await show(<SettingsScreen />, 'more');
    fireEvent.click(await screen.findByRole('button', { name: /^Your data/ }));
    await waitFor(() => expect(document.querySelectorAll('.settings-split .page-hero')[0]?.textContent).toContain('Your data'));
    expect(marked()).toEqual(['Your data']);
    const right = document.querySelectorAll('.settings-split > *')[1] as HTMLElement;
    fireEvent.click([...right.querySelectorAll<HTMLElement>('button.row')].find((b) => b.querySelector('.title')?.textContent === 'Backups')!);
    await waitFor(() => expect(document.querySelector('.settings-split .page-hero')?.textContent).toContain('Backups'));
    expect(marked()).toEqual(['Your data']);
    // opened on the right, not as a screen of its own
    expect(seen.pushed).toEqual([]);
  });
});

describe('how each stands', () => {
  test('Household sync', () => {
    expect(syncStanding(undefined)).toBe('');
    expect(syncStanding({ paired: false } as never)).toBe('Not set up');
    expect(syncStanding({ paired: true, household: 'Our house' } as never)).toBe('Our house');
    expect(syncStanding({ paired: false, server: true, serverLabel: 'Declan and Sarah', lastSyncAt: new Date().toISOString() } as never)).toBe('Declan and Sarah · synced just now');
  });
  test('Backups', () => {
    expect(backupStanding({})).toBe('No backup yet');
    expect(backupStanding({ lastBackupAt: new Date(Date.now() - 3 * 86_400_000).toISOString(), autoBackup: { enabled: true } })).toBe('Last backup 3 days ago · automatic');
  });
});
