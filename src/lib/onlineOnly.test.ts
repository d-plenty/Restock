// 0.20.0: online-only specials are off unless a shop's switch is on, and always marked when shown.
import { describe, expect, it } from 'vitest';
import type { PriceReading } from '../types';
import { canShowOnline, showsOnline, specialsWords, withOnline } from './onlineOnly';
import { checkSettings } from './settingsCheck';

const r = (date: string, price: number, more: Partial<PriceReading> = {}): PriceReading => ({ productId: 'p', date, price, isSpecial: false, memberOnly: false, source: 'auto', ...more });

describe('online-only specials', () => {
  it('off (as it is unless turned on): the readings are the shelf\'s, untouched', () => {
    const list = [r('2026-11-20', 8.5), r('2026-11-29', 8.5, { onlinePrice: 4.25 })];
    expect(withOnline(list, false)).toBe(list);
    expect(showsOnline({}, 'woolworths')).toBe(false);
    expect(showsOnline({ onlineSpecials: [] }, 'woolworths')).toBe(false);
  });

  it('on: today\'s price is the online one, a special against the shelf price, and marked; the history stays the shelf\'s', () => {
    const list = [r('2026-11-20', 8.5, { onlinePrice: 6 }), r('2026-11-29', 8.5, { onlinePrice: 4.25, promo: 'x' })];
    const out = withOnline(list, true);
    expect(out[0]).toBe(list[0]);
    expect(out[1]).toMatchObject({ price: 4.25, wasPrice: 8.5, isSpecial: true, onlineOnly: true, memberOnly: false });
    expect(out[1]!.promo).toBeUndefined();
    // The stored reading isn't changed.
    expect(list[1]!.price).toBe(8.5);
    // A shelf special with a deeper online one: "was" stays the higher price.
    expect(withOnline([r('2026-11-29', 3, { wasPrice: 4, isSpecial: true, onlinePrice: 2.5 })], true)[0]).toMatchObject({ price: 2.5, wasPrice: 4, onlineOnly: true });
    // Nothing online today: as it is.
    const plain = [r('2026-11-29', 8.5)];
    expect(withOnline(plain, true)).toBe(plain);
  });

  it('only shops that tell the two apart have the switch; the setting keeps only those', () => {
    expect(canShowOnline('woolworths')).toBe(true);
    expect(canShowOnline('coles')).toBe(true);
    expect(canShowOnline('aldi')).toBe(false);
    expect(showsOnline({ onlineSpecials: ['woolworths'] }, 'woolworths')).toBe(true);
    expect(showsOnline({ onlineSpecials: ['woolworths'] }, 'coles')).toBe(false);
    expect(showsOnline({ onlineSpecials: ['aldi' as never] }, 'aldi')).toBe(false);
    expect(checkSettings({ onlineSpecials: ['coles', 'aldi', 'coles', 7] }).onlineSpecials).toEqual(['coles']);
    expect(checkSettings({}).onlineSpecials).toBeUndefined();
    expect(checkSettings({ onlineSpecials: ['aldi'] }).onlineSpecials).toBeUndefined();
  });

  it('"12 items on special, 3 online only"', () => {
    expect(specialsWords(12, 3)).toBe('12 items on special, 3 online only');
    expect(specialsWords(1, 0)).toBe('1 item on special');
  });
});
