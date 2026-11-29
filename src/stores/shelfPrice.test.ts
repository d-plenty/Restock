// 0.20.0: an online-only special isn't a special on the shelf.
import { describe, expect, it } from 'vitest';
import { mapColes } from './coles';
import { shelfAndOnline } from './shelfPrice';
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
