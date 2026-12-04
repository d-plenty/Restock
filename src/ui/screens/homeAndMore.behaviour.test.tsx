// @vitest-environment jsdom
// 0.15.1: Home, More, Add, the shopping list and an item's page, as someone using them sees them
// (these were checks on the screens' code: homeAndMore.test.ts, 0.12.5).
import { beforeEach, describe, expect, test } from 'vitest';
import { allGroups, addListEntry } from '../../lib/db';
import { freshData, screen, show, tap, waitFor } from '../../test/screen';
import { AddScreen } from './Add';
import { HomeScreen } from './Home';
import { ItemScreen } from './Item';
import { ListScreen } from './List';
import { MoreScreen } from './More';
import { setBeta } from '../../lib/extrasState';

beforeEach(() => freshData());

describe('Home and More', () => {
  test('Home has no Settings cog', async () => {
    await show(<HomeScreen />, 'home');
    await waitFor(() => expect(document.body.textContent).not.toBe(''));
    expect(screen.queryByRole('button', { name: 'Settings' })).toBeNull();
  });
  test('More offers one Create a custom tab button, with Extra shops and tabs on', async () => {
    await setBeta(true);
    await show(<MoreScreen />, 'more');
    await waitFor(() => expect(screen.getAllByRole('button', { name: /Create a custom tab/ }).length).toBe(1));
  });
  test('0.20.1: a new phone has no Create a custom tab (Extra shops and tabs is off)', async () => {
    await show(<MoreScreen />, 'more');
    await waitFor(() => expect(screen.getByRole('heading', { name: 'More' })).toBeTruthy());
    expect(screen.queryByRole('button', { name: /Create a custom tab/ })).toBeNull();
  });
});

describe('the Add screen', () => {
  test('More ways to add is one button that opens to the other ways in', async () => {
    await show(<AddScreen />, 'add');
    const more = await screen.findByRole('button', { name: /More ways to add/ });
    expect(more.getAttribute('aria-expanded')).toBe('false');
    await tap(/More ways to add/);
    expect(more.getAttribute('aria-expanded')).toBe('true');
    for (const way of [/Scan several barcodes/, /Find it from a photo/, /Scan a receipt/]) expect(await screen.findByRole('button', { name: way })).toBeTruthy();
  });
});

describe('the shopping list', () => {
  test('a line has How many on it, and the i that opens its page', async () => {
    const g = { name: 'Bin bags' };
    await addListEntry({ id: 'line1', text: g.name, qty: 2, checked: false, createdAt: new Date().toISOString() });
    await show(<ListScreen />, 'list');
    // Each shop starts folded down to one line.
    await tap(/^Open all/);
    const howMany = await screen.findByRole('group', { name: `How many ${g.name}` });
    expect(howMany.textContent).toContain('2');
    await tap(`About ${g.name}: details and options`);
    expect(await screen.findByText(/Edit this item/)).toBeTruthy();
  });
});

describe("an item's page", () => {
  test('has the best price at each shop, and the Also happy with fold', async () => {
    const [g] = await allGroups();
    await show(<ItemScreen groupId={g.id} />);
    expect(await screen.findByText('Best price at each shop')).toBeTruthy();
    expect(screen.getAllByText(/Also happy with/).length).toBeGreaterThan(0);
  });

  // 0.20.3: one card, three switches that turn on as they're tapped and stay on the page
  test('Put it on my shopping list: Now, When it’s on special and Every week are switches; the list’s bottom shows what’s set', async () => {
    const { allListEntries } = await import('../../lib/db');
    const { waitingForSpecial } = await import('../../lib/waitForSpecial');
    const { shopPlan, weeklyItems } = await import('../../lib/weekly');
    const on = new Set((await allListEntries()).map((e) => e.groupId));
    const g = (await allGroups()).find((x) => !on.has(x.id))!;
    const page = await show(<ItemScreen groupId={g.id} />);
    expect(await screen.findByText('Put it on my shopping list')).toBeTruthy();
    const pressed = (name: RegExp) => screen.getByRole('button', { name }).getAttribute('aria-pressed');
    expect([pressed(/^Now/), pressed(/^When it’s on special/), pressed(/^Every week/)]).toEqual(['false', 'false', 'false']);
    expect(screen.queryByRole('button', { name: /^Add to shopping list$/ })).toBeNull();

    await tap(/^Now/);
    await waitFor(() => expect(pressed(/^Now/)).toBe('true'));
    expect((await allListEntries()).some((e) => e.groupId === g.id)).toBe(true);

    // 0.21.0: Now turns off again too (it said "Already on your shopping list")
    await tap(/^Now/);
    await waitFor(() => expect(pressed(/^Now/)).toBe('false'));
    expect((await allListEntries()).some((e) => e.groupId === g.id)).toBe(false);
    await tap(/^Now/);
    await waitFor(() => expect(pressed(/^Now/)).toBe('true'));

    await tap(/^When it’s on special/);
    await waitFor(() => expect(pressed(/^When it’s on special/)).toBe('true'));
    expect((await waitingForSpecial()).has(g.id)).toBe(true);

    // Every week, the first time: the day is asked (Saturday, every week), then it's on
    await tap(/^Every week/);
    expect(await screen.findByText('What day is your big shop?')).toBeTruthy();
    expect((await weeklyItems()).has(g.id)).toBe(false);
    await tap(/^Save$/);
    await waitFor(() => expect(pressed(/^Every week/)).toBe('true'));
    expect(await shopPlan()).toMatchObject({ day: 6, every: 1 });
    expect((await weeklyItems()).has(g.id)).toBe(true);
    expect(screen.getByRole('button', { name: /^Every week/ }).textContent).toContain('Added after each Saturday shop');
    expect(page.popped).toBe(0); // nothing left the page

    // tapped again, each turns off
    await tap(/^Every week/);
    await waitFor(() => expect(pressed(/^Every week/)).toBe('false'));
    expect((await weeklyItems()).has(g.id)).toBe(false);
    await tap(/^Every week/); // the day is known now: no question
    await waitFor(() => expect(pressed(/^Every week/)).toBe('true'));
    expect(screen.queryByText('What day is your big shop?')).toBeNull();
  });

  test('the shopping list ends with Added for you: every week and waiting for a special, each with Stop', async () => {
    const { setWaitingForSpecial } = await import('../../lib/waitForSpecial');
    const { setShopPlan, setWeekly, weeklyItems } = await import('../../lib/weekly');
    const [a, b] = await allGroups();
    await setShopPlan(6, 2);
    await setWeekly(a.id, true);
    await setWaitingForSpecial(b.id, true);
    await show(<ListScreen />, 'list');
    expect(await screen.findByText('Added for you')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Big shop: Saturday, every 2 weeks/ })).toBeTruthy();
    expect(document.querySelector('.auto-adds')?.textContent).toMatch(/Every 2 weeks.*1 item, back on the list Sunday \d+ \w+.*Waiting for a special.*1 item, added when it’s a real special/);
    await tap(new RegExp(`^Stop adding ${a.name}$`));
    await waitFor(async () => expect((await weeklyItems()).size).toBe(0));
  });
});

// 1.0.0: Home's search looks at your own things first: your pantry, then your shopping lists.
describe("Home's search", () => {
  test('your pantry first, then your lists, then the way on to the shops', async () => {
    const { type } = await import('../../test/screen');
    const [g] = await allGroups();
    await addListEntry({ id: 'l1', text: g.name, groupId: g.id, qty: 2, checked: false, createdAt: new Date().toISOString() });
    const seen = await show(<HomeScreen />, 'home');
    await type('Search your pantry, or add something', g.name.split(' ')[0]);
    expect(await screen.findByRole('list', { name: 'In your pantry' })).toBeTruthy();
    expect(await screen.findByRole('list', { name: 'On your shopping lists' })).toBeTruthy();
    await tap(/to your pantry$/);
    expect(seen.pushed.at(-1)).toMatchObject({ name: 'add', query: g.name.split(' ')[0] });
  });
  test('nothing of yours: one big box to add it', async () => {
    const { type } = await import('../../test/screen');
    const seen = await show(<HomeScreen />, 'home');
    await type('Search your pantry, or add something', 'zzqx');
    expect(await screen.findByText(/isn’t in your pantry yet/)).toBeTruthy();
    await tap(/Add it to your pantry/);
    expect(seen.pushed.at(-1)).toMatchObject({ name: 'add', query: 'zzqx' });
  });
});
