// 0.20.0: an online-only special isn't a special on the shelf.
import { describe, expect, it } from 'vitest';
import { mapColes } from './coles';
import { saysOnlineOnly, shelfAndOnline } from './shelfPrice';
import real from './real/woolworthsOnlineOnly.json';
import { mapWoolworths } from './woolworths';

describe('the shelf price and the online price', () => {
  it('Woolworths, half price online only (the coffee pods: $4.25 online, $8.50 on the shelf)', () => {
    const p = mapWoolworths({
      Stockcode: 648359, Name: 'Nescafe Farmers Origins South Asia Coffee Capsules 10 pack',
      Price: 4.25, WasPrice: 8.5, IsOnSpecial: true, IsHalfPrice: true,
      InstorePrice: 8.5, InstoreWasPrice: 8.5, InstoreIsOnSpecial: false, PromotionDescription: '1/2 price',
    })!;
    expect(p.price).toBe(8.5);
    expect(p.isSpecial).toBe(false);
    expect(p.wasPrice).toBeUndefined();
    expect(p.promo).toBeUndefined();
    expect(p.onlinePrice).toBe(4.25);
  });

  it('Woolworths, the same special in both places: a special, nothing online only', () => {
    const p = mapWoolworths({ Stockcode: 1, Name: 'Milk', Price: 3, WasPrice: 4, IsOnSpecial: true, InstorePrice: 3, InstoreWasPrice: 4, InstoreIsOnSpecial: true })!;
    expect(p).toMatchObject({ price: 3, wasPrice: 4, isSpecial: true });
    expect(p.onlinePrice).toBeUndefined();
  });

  it('Woolworths, a special on the shelf and a deeper one online: the shelf special stays one, online beside it', () => {
    const p = mapWoolworths({ Stockcode: 1, Name: 'Milk', Price: 2.5, WasPrice: 4, IsOnSpecial: true, InstorePrice: 3, InstoreWasPrice: 4, InstoreIsOnSpecial: true })!;
    expect(p).toMatchObject({ price: 3, wasPrice: 4, isSpecial: true, onlinePrice: 2.5 });
  });

  it('Woolworths answers without in-store prices (or with none to tell apart): as before', () => {
    expect(mapWoolworths({ Stockcode: 1, Name: 'Milk', Price: 3, WasPrice: 4, IsOnSpecial: true })).toMatchObject({ price: 3, wasPrice: 4, isSpecial: true });
    expect(mapWoolworths({ Stockcode: 1, Name: 'Milk', InstorePrice: 3.1 })).toMatchObject({ price: 3.1, isSpecial: false });
    // Dearer online than in the shop is not a special anywhere: the old reading (the website's price) stands.
    const p = mapWoolworths({ Stockcode: 1, Name: 'Milk', Price: 3.5, InstorePrice: 3.1 })!;
    expect(p.price).toBe(3.5);
    expect(p.onlinePrice).toBeUndefined();
  });

  it('Woolworths says "Online Only" in its own words with one price: the "was" price is the shelf\'s', () => {
    const p = mapWoolworths({ Stockcode: 1, Name: 'Pods', Price: 5, WasPrice: 9, IsOnSpecial: true, CentreTag: { TagContent: '<b>Online Only</b> special' } })!;
    expect(p).toMatchObject({ price: 9, isSpecial: false, onlinePrice: 5 });
  });

  it('Coles flags an online-only special: the shelf has the "was" price; an ordinary special is untouched', () => {
    const online = mapColes({ _type: 'PRODUCT', id: 7, name: 'Pods', pricing: { now: 5, was: 9, promotionType: 'SPECIAL', onlineSpecial: true } })!;
    expect(online).toMatchObject({ price: 9, isSpecial: false, onlinePrice: 5 });
    expect(online.wasPrice).toBeUndefined();
    const shelf = mapColes({ _type: 'PRODUCT', id: 7, name: 'Pods', pricing: { now: 5, was: 9, promotionType: 'SPECIAL', onlineSpecial: false } })!;
    expect(shelf).toMatchObject({ price: 5, wasPrice: 9, isSpecial: true });
    expect(shelf.onlinePrice).toBeUndefined();
    // The flag with nothing to compare (no "was"): nothing to say about the shelf, so it's the price as given, and not a special.
    const bare = mapColes({ _type: 'PRODUCT', id: 7, name: 'Pods', pricing: { now: 5, onlineSpecial: true } })!;
    expect(bare).toMatchObject({ price: 5, isSpecial: false });
  });

  it('a cent apart is the same price', () => {
    expect(shelfAndOnline({ online: 3.0, shelf: 3.004, onlineSpecial: false, shelfSpecial: false, saysOnlineOnly: false }).onlinePrice).toBeUndefined();
  });
});

// 0.20.2: Woolworths' real answer for an online-only half price special (the coffee capsules that
// 0.20.0 still showed as on special). Its in-store fields say the same $4.25, so only the flag and
// the badges tell: IsOnlineOnly, ImageTag.FallbackText and the roundel in Tags.
describe('a real Woolworths online-only special', () => {
  const p = real.Product as Record<string, unknown>;
  it('is the shelf price, not on special, with the online price kept beside it', () => {
    expect(p).toMatchObject({ Price: 4.25, InstorePrice: 4.25, WasPrice: 8.5, InstoreIsOnSpecial: true, IsOnlineOnly: true });
    const m = mapWoolworths(p)!;
    expect(m.price).toBe(8.5);
    expect(m.wasPrice).toBeUndefined();
    expect(m.isSpecial).toBe(false);
    expect(m.onlinePrice).toBe(4.25);
    expect(m.promo).toBeUndefined();
  });
  it('is caught by the flag alone, and by the badges alone', () => {
    const { IsOnlineOnly: _flag, ...badgesOnly } = p;
    expect(mapWoolworths(badgesOnly)).toMatchObject({ price: 8.5, isSpecial: false, onlinePrice: 4.25 });
    const { ImageTag: _i, Tags: _t, ...flagOnly } = p;
    expect(mapWoolworths(flagOnly)).toMatchObject({ price: 8.5, isSpecial: false, onlinePrice: 4.25 });
    // the roundel's picture name says so even without its text
    expect(saysOnlineOnly([{ Content: { Attributes: { ImagePath: '/content/promotiontags/onlineonlyhalfprice-200x200.png' } } }])).toBe(true);
  });
  it('the same product as an ordinary half price special stays a special', () => {
    const ordinary = { ...p, IsOnlineOnly: false, ImageTag: { TagContent: '/content/promotiontags/halfprice-200x200.png', FallbackText: 'Half Price', TagType: 'Image' }, Tags: [] };
    expect(mapWoolworths(ordinary)).toMatchObject({ price: 4.25, wasPrice: 8.5, isSpecial: true });
    expect(mapWoolworths(ordinary)!.onlinePrice).toBeUndefined();
  });
  it('an online-only product at its ordinary price is just its price', () => {
    const plain = { ...p, Price: 8.5, InstorePrice: 8.5, WasPrice: 8.5, InstoreWasPrice: 8.5, IsOnSpecial: false, InstoreIsOnSpecial: false, IsHalfPrice: false };
    expect(mapWoolworths(plain)).toMatchObject({ price: 8.5, isSpecial: false });
    expect(mapWoolworths(plain)!.onlinePrice).toBeUndefined();
  });
});

describe('the words for it, wherever the shop puts them', () => {
  it('online only, online exclusive, spaced or run together, any case, a few levels in', () => {
    for (const yes of ['Online Only Half Price', 'ONLINE ONLY', 'online-only special', 'Online Exclusive', 'onlineonlyhalfprice-200x200.png', 'online_only'])
      expect(saysOnlineOnly({ a: [{ b: { c: yes } }] }), yes).toBe(true);
    for (const no of ['Half Price', 'Shop online', 'Only at Woolworths', 'Online', '', 'Available online and in store'])
      expect(saysOnlineOnly({ a: [{ b: { c: no } }] }), no).toBe(false);
    expect(saysOnlineOnly(undefined, null, 5, true)).toBe(false);
  });
  it('Coles: its flag, or its words in the pricing or badges', () => {
    const base = { id: 1, name: 'Pods', brand: 'X', size: '10 pack', pricing: { now: 5, was: 9, promotionType: 'SPECIAL' } };
    expect(mapColes(base)).toMatchObject({ price: 5, isSpecial: true });
    expect(mapColes({ ...base, pricing: { ...base.pricing, onlineSpecial: true } })).toMatchObject({ price: 9, isSpecial: false, onlinePrice: 5 });
    expect(mapColes({ ...base, pricing: { ...base.pricing, offerDescription: 'Online only special' } })).toMatchObject({ price: 9, isSpecial: false, onlinePrice: 5 });
    expect(mapColes({ ...base, badges: [{ label: 'Online Exclusive' }] })).toMatchObject({ price: 9, isSpecial: false, onlinePrice: 5 });
  });
});

