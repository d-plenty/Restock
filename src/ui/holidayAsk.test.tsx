// @vitest-environment jsdom
// 1.0.0: the first holiday a phone opens on asks once: keep the animations, or change them.
import { beforeEach, describe, expect, test } from 'vitest';
import { freshData, screen, show, tap } from '../test/screen';
import { HolidayAsk, holidayAsked } from './HolidayAsk';

beforeEach(() => freshData({ empty: true }));

describe('the first holiday', () => {
  test('No, I’m happy: never asked again on this phone', async () => {
    expect(await holidayAsked()).toBe(false);
    let closed = false;
    await show(<HolidayAsk holiday="christmas" onClose={() => (closed = true)} />, 'home');
    expect(await screen.findByText(/it’s Christmas now/)).toBeTruthy();
    await tap(/No, I’m happy/);
    expect(closed).toBe(true);
    expect(await holidayAsked()).toBe(true);
  });
  test('Change: opens the Animations page, and isn’t asked again', async () => {
    const seen = await show(<HolidayAsk holiday="easter" onClose={() => undefined} />, 'home');
    await tap(/^Change$/);
    expect(seen.pushed).toEqual([{ name: 'settings', page: 'animations' }]);
    expect(await holidayAsked()).toBe(true);
  });
});
