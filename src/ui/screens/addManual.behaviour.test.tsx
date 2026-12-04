// @vitest-environment jsdom
// 0.15.1: adding by hand from the Add screen, as someone does it (the Add screen was split up in 0.15.1).
import { beforeEach, describe, expect, test } from 'vitest';
import { allGroups, allListEntries } from '../../lib/db';
import { cleanup, freshData, screen, show, tap, type, waitFor } from '../../test/screen';
import { act, fireEvent, within } from '@testing-library/react';
import { AddScreen } from './Add';

beforeEach(() => freshData({ empty: true }));

describe('Add → More ways to add → Add manually', () => {
  test('Pantry and Shopping list ticked, then Done: the item, with a capital, and on the shopping list (0.20.3: boxes, not "Add to both")', async () => {
    await show(<AddScreen />, 'add');
    await tap(/More ways to add/);
    await tap(/^Add manually/);
    await type('Product name', 'bin liners');
    expect(screen.queryByRole('button', { name: /Add to both/ })).toBeNull();
    // the pantry is ticked and held (a hand-added item is always kept); nothing is added until Done
    expect(screen.getByRole('button', { name: /^Pantry/ }).getAttribute('aria-pressed')).toBe('true');
    await tap(/^Shopping list/);
    expect(screen.getByRole('button', { name: /^Shopping list/ }).getAttribute('aria-pressed')).toBe('true');
    expect(await allGroups()).toEqual([]);
    await tap(/^Done$/);
    await waitFor(async () => expect((await allGroups()).map((g) => g.name)).toEqual(['Bin liners']));
    const [g] = await allGroups();
    expect((await allListEntries()).map((e) => [e.text, e.groupId])).toEqual([['bin liners', g.id]]);
  });

  test('a name another item already has is said (capitals and a full stop make no difference), and nothing is added', async () => {
    const add = async (name: string) => {
      cleanup();
      await show(<AddScreen />, 'add');
      await tap(/More ways to add/);
      await tap(/^Add manually/);
      await type('Product name', name);
      await tap(/^Shopping list/);
      await tap(/^Done$/);
    };
    await add('Rinse aid');
    await waitFor(async () => expect((await allGroups()).length).toBe(1));
    await add('rinse AID.');
    expect(await screen.findByText(/You already have Rinse aid in your pantry\. Give this one a different name\./)).toBeTruthy();
    expect((await allGroups()).length).toBe(1);
    expect((await allListEntries()).length).toBe(1);
  });

  test('0.20.3: On special and Every week: the first time, the big shop day and how often are asked; Done sets both', async () => {
    const { waitingForSpecial } = await import('../../lib/waitForSpecial');
    const { shopPlan, weeklyItems } = await import('../../lib/weekly');
    await show(<AddScreen />, 'add');
    await tap(/More ways to add/);
    await tap(/^Add manually/);
    await type('Product name', 'milk');
    await tap(/^On special/);
    await tap(/^Every week/);
    // asked once: Saturday and every week to start with
    expect(await screen.findByText('What day is your big shop?')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Saturday' }).getAttribute('aria-pressed')).toBe('true');
    expect(document.body.textContent).toMatch(/You shop on Saturday\..*Sunday night/);
    await tap('Wednesday');
    // the first repeat's chips (the second repeat has its own row)
    await act(async () => {
      fireEvent.click(within(screen.getByRole('group', { name: 'How often' })).getByRole('button', { name: '2 weeks' }));
    });
    // 1.0.0: the second repeat (every 2 weeks to start with) moves to every week
    expect(within(screen.getByRole('group', { name: 'Second repeat, how often' })).getByRole('button', { name: '1 week' }).getAttribute('aria-pressed')).toBe('true');
    expect(document.body.textContent).toMatch(/You shop on Wednesday, every 2 weeks\..*Thursday night/);
    expect(await shopPlan()).toBeUndefined();
    await tap(/^Save$/);
    await waitFor(async () => expect(await shopPlan()).toMatchObject({ day: 3, every: 2, second: { every: 1 } }));
    // back on the boxes: Every 2 weeks is ticked, nothing added yet
    await waitFor(() => expect(screen.getByRole('button', { name: /^Every 2 weeks/ }).getAttribute('aria-pressed')).toBe('true'));
    expect(document.body.textContent).toMatch(/Goes to your pantry, the list when it’s on special and the list every 2 weeks\./);
    expect(await allGroups()).toEqual([]);
    await tap(/^Done$/);
    await waitFor(async () => expect((await allGroups()).map((g) => g.name)).toEqual(['Milk']));
    const [g] = await allGroups();
    expect([...(await waitingForSpecial())]).toEqual([g.id]);
    expect([...(await weeklyItems())]).toEqual([g.id]);
    expect(await allListEntries()).toEqual([]);
  });
});

