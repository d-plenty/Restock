// 0.20.0: online-only specials. A special that's only for ordering online isn't one at the shelf
// (a household was told its coffee pods were half price at Woolworths: online only; $8.50 on the
// shelf). Restock's prices are the shelf's (stores/shelfPrice.ts); a reading also keeps the online
// price when the shop says it's lower. Each shop that can tell the two apart has a switch, off
// unless you turn it on, for people who order online: with it on, today's price for that shop is
// its online price, always marked "Online only".
import type { PriceReading, Settings, StoreChain } from '../types';

/** The shops whose answers tell an online-only special from one on the shelf. */
export const ONLINE_ONLY_SHOPS: readonly StoreChain[] = ['woolworths', 'coles'];

export const canShowOnline = (chain: string): boolean => (ONLINE_ONLY_SHOPS as readonly string[]).includes(chain);

/** Is this shop's switch on? */
export const showsOnline = (settings: Pick<Settings, 'onlineSpecials'> | undefined, chain: string): boolean =>
  canShowOnline(chain) && !!settings?.onlineSpecials?.includes(chain as StoreChain);

/**
 * A product's readings as this phone should see them. With the shop's switch on, the newest reading
 * becomes its online price where it has one: a special, "was" the shelf price, marked onlineOnly.
 * Older readings are left as the shelf's (the history and the usual price stay the shelf's), and with
 * the switch off nothing changes.
 */
export function withOnline(readings: PriceReading[], on: boolean): PriceReading[] {
  if (!on || !readings.length) return readings;
  const last = readings[readings.length - 1]!;
  if (last.onlinePrice === undefined || !(last.onlinePrice < last.price - 0.005)) return readings;
  const shown: PriceReading = {
    ...last,
    price: last.onlinePrice,
    wasPrice: Math.max(last.price, last.wasPrice ?? 0),
    isSpecial: true,
    memberOnly: false,
    promo: undefined,
    onlineOnly: true,
  };
  return [...readings.slice(0, -1), shown];
}

/** 0.20.2: the line under a shop's name on the Shops screen, so the switch (in Edit) can be found. */
export const onlineLine = (settings: Pick<Settings, 'onlineSpecials'> | undefined, chain: string): string =>
  showsOnline(settings, chain) ? 'Online-only specials: shown, marked "Online only"' : 'Online-only specials: not shown (change in Edit)';

/** "12 items on special, 3 online only" (the second part only when there are any). */
export function specialsWords(total: number, online: number): string {
  const items = `${total} item${total === 1 ? '' : 's'} on special`;
  return online > 0 ? `${items}, ${online} online only` : items;
}
