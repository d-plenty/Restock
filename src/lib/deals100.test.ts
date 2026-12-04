// 1.0.0: deals. A deal tapped at one shop stays that deal on the list (the Sprite went to Coles),
// "Cheaper at Coles" only when it's worth asking, and "wait" only when the shop calls it a special.
import { describe, expect, it } from 'vitest';
import type { Group, ListEntry, PriceReading, Product } from '../types';
import { cheaperInstead, cheapestNow } from './cheaper';
import { doubtfulDeals } from './myCatalogue';
import { toPicks } from './picks';
import { shopTotals } from './shopTotals';
import { judge, recommend, type PriceStats } from './verdict';

const NOW = Date.parse('2026-12-03T00:00:00Z');
const prod = (id: string, chain: Product['chain'], size: string, storeProductId = id): Product => ({ id, chain, name: id, size, storeProductId, createdAt: '' });
const reading = (productId: string, price: number, extra: Partial<PriceReading> = {}): PriceReading => ({
  productId,
  date: new Date(NOW).toISOString(),
  price,
  isSpecial: false,
  memberOnly: false,
  source: 'auto',
  ...extra,
});

function sprite() {
  const products = [prod('ww10', 'woolworths', '10 x 375mL'), prod('ww24', 'woolworths', '24 x 375mL'), prod('co24', 'coles', '24 x 375mL')];
  const group: Group = { id: 'sprite', name: 'Sprite', usualProductId: 'co24', sameProductIds: ['ww24', 'ww10'], altProductIds: [], alertLevel: 'good', createdAt: '' };
  const readings = new Map([
    ['ww10', [reading('ww10', 13.5, { isSpecial: true, wasPrice: 13.5, promo: '2 for $23.00' })]],
    ['ww24', [reading('ww24', 23.5)]],
    ['co24', [reading('co24', 23.5)]],
  ]);
  const pm = new Map(products.map((p) => [p.id, p]));
  const rec = recommend(toPicks(group, (id) => pm.get(id)?.chain), pm, readings, new Set(), NOW);
  return { rec, group };
}

describe('a deal kept on the list', () => {
  it('unkept, the list goes to the cheapest; kept at Woolworths as the 10-pack, it stays there', () => {
    const { rec } = sprite();
    const free: ListEntry[] = [{ id: '1', text: 'Sprite', groupId: 'sprite', qty: 1, checked: false, createdAt: '' }];
    const t = shopTotals(free, [rec], ['woolworths', 'coles']);
    expect(t.pickFor.get('sprite')?.pick.product.chain).not.toBe(undefined);
    const kept: ListEntry[] = [
      { id: '1', text: 'Sprite', groupId: 'sprite', qty: 2, chain: 'woolworths', product: { chain: 'woolworths', name: 'ww10', storeProductId: 'ww10' }, checked: false, createdAt: '' },
    ];
    const k = shopTotals(kept, [rec], ['woolworths', 'coles']);
    const line = k.pickFor.get('sprite')!;
    expect(line.pick.product.id).toBe('ww10');
    expect(line.qty).toBe(2);
    // the 2 for $23 counts at two
    expect(k.around.total).toBeCloseTo(23);
    // a Shop set by hand, no product: the best of your products at that shop
    const shopOnly: ListEntry[] = [{ id: '1', text: 'Sprite', groupId: 'sprite', qty: 1, chain: 'coles', checked: false, createdAt: '' }];
    expect(shopTotals(shopOnly, [rec], ['woolworths', 'coles']).pickFor.get('sprite')?.pick.product.chain).toBe('coles');
    // kept at a shop that isn't being compared today: the cheapest as before
    const away: ListEntry[] = [{ id: '1', text: 'Sprite', groupId: 'sprite', qty: 1, chain: 'aldi', checked: false, createdAt: '' }];
    expect(shopTotals(away, [rec], ['woolworths', 'coles']).pickFor.get('sprite')).toBeDefined();
  });
});

describe('Cheaper at another shop', () => {
  it('the Woolworths 2 for $23 against Coles’ 24-pack at $23.50: Coles is worth asking about', () => {
    const { rec } = sprite();
    const ww10 = rec.options.find((o) => o.product.id === 'ww10')!;
    expect(ww10.multi?.n).toBe(2);
    const c = cheaperInstead(rec, ww10);
    expect(c?.better.product.chain === 'coles' || c?.better.product.id === 'ww24').toBe(true);
    expect(c!.saving).toBeGreaterThan(0.5);
    expect(c!.mine).toMatch(/^2 for \$23\.00/);
    expect(cheapestNow(rec, ww10)).toBe(false);
    // asking about the cheapest one: nothing cheaper
    expect(cheaperInstead(rec, c!.better)).toBeUndefined();
  });
  it('a few cents isn’t worth asking about', () => {
    const products = [prod('a', 'woolworths', '1L'), prod('b', 'coles', '1L')];
    const group: Group = { id: 'm', name: 'Milk', usualProductId: 'a', sameProductIds: ['b'], altProductIds: [], alertLevel: 'good', createdAt: '' };
    const readings = new Map([
      ['a', [reading('a', 3.1)]],
      ['b', [reading('b', 3.05)]],
    ]);
    const pm = new Map(products.map((p) => [p.id, p]));
    const rec = recommend(toPicks(group, (id) => pm.get(id)?.chain), pm, readings, new Set(), NOW);
    expect(cheaperInstead(rec, rec.options.find((o) => o.product.id === 'a')!)).toBeUndefined();
  });
});

describe('wait is about a special', () => {
  const stats = (special: boolean): PriceStats =>
    ({
      current: { productId: 'p', date: new Date(NOW).toISOString(), price: 6, isSpecial: special, memberOnly: false, source: 'auto' },
      typical: 6.2,
      typicalFromHistory: true,
      low: 5,
      lowDate: '2026-11-11T00:00:00Z',
      readings: 10,
      spanDays: 60,
      asOf: NOW,
    }) as unknown as PriceStats;
  it('the shop calls it a special and it has been lower: wait', () => {
    expect(judge(stats(true)).kind).toBe('wait');
  });
  it('the shop doesn’t call it a special: its usual price, never wait (the Air Wick at $6)', () => {
    const v = judge(stats(false));
    expect(v.kind).toBe('normal');
    expect(v.headline).toBe('Usual price');
    expect(v.detail).toContain('$5.00');
  });
});

describe('doubtful deals on a shop’s page', () => {
  it('only what the shop marks as a special, with its was price and the lowest lately', () => {
    const products = [prod('aw', 'coles', '237mL'), prod('sh', 'coles', '180g')];
    const groups: Group[] = [
      { id: 'air', name: 'Air freshener', usualProductId: 'aw', sameProductIds: [], altProductIds: [], alertLevel: 'good', createdAt: '' },
      { id: 'shapes', name: 'Shapes', usualProductId: 'sh', sameProductIds: [], altProductIds: [], alertLevel: 'good', createdAt: '' },
    ];
    const day = (d: number) => new Date(NOW - d * 86400_000).toISOString();
    const hist = (id: string, last: Partial<PriceReading>, lastPrice: number) => [
      reading(id, 6.5, { date: day(60) }),
      reading(id, 5, { date: day(22), isSpecial: true }),
      reading(id, 6.5, { date: day(15) }),
      reading(id, 6.5, { date: day(8) }),
      reading(id, lastPrice, last),
    ];
    const readings = new Map([
      ['aw', hist('aw', {}, 6)],
      ['sh', hist('sh', { isSpecial: true, wasPrice: 6.5 }, 6)],
    ]);
    const pm = new Map(products.map((p) => [p.id, p]));
    const recs = groups.map((g) => recommend(toPicks(g, (id) => pm.get(id)?.chain), pm, readings, new Set(), NOW));
    const d = doubtfulDeals(recs, 'coles', []);
    expect(d.map((x) => x.rec.group.id)).toEqual(['shapes']);
    expect(d[0].was).toBe(6.5);
    expect(d[0].shopSaving).toBeCloseTo(0.5);
    expect(d[0].low?.price).toBe(5);
  });
});
