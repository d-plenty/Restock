// 0.20.0: the shelf price and the online price, told apart. Some shops answer with both (Woolworths:
// Price and InstorePrice) or flag a special as online only (Coles: onlineSpecial). Restock's prices,
// verdicts and history are the shelf's: what you pay walking in. The online price is kept beside it
// only when it's lower (an online-only special), for people who order online and turn that on for
// the shop (lib/onlineOnly.ts). Mirrored in StoreClient.java (shelfAndOnline).

export interface TwoPrices {
  online?: number;
  onlineWas?: number;
  onlineSpecial: boolean;
  /** The shop's own in-store price, when it gives one. */
  shelf?: number;
  shelfWas?: number;
  shelfSpecial: boolean;
  /** The shop's own words say the special is online only. */
  saysOnlineOnly: boolean;
}

export interface ShelfPrice {
  price?: number;
  was?: number;
  isSpecial: boolean;
  onlinePrice?: number;
}

/**
 * 0.20.2: does anything in what the shop sent say the special is only for ordering online? "Online
 * only" or "online exclusive", wherever the shop put it: a line of text, a badge's fallback text, or
 * the badge picture's own name ("onlineonlyhalfprice-200x200.png"). Looked for in every piece of text
 * inside the parts given (a few levels deep), because the shops move it about: Woolworths' is in
 * ImageTag.FallbackText and Tags[].Content.Attributes, neither of which 0.20.0 read, so its
 * online-only half price specials still counted. Mirrored in StoreClient.java (saysOnlineOnly).
 */
const ONLINE_ONLY = /online[\s_-]*(only|exclusive)/i;
export function saysOnlineOnly(...parts: unknown[]): boolean {
  const look = (v: unknown, depth: number): boolean => {
    if (typeof v === 'string') return ONLINE_ONLY.test(v);
    if (!v || typeof v !== 'object' || depth > 5) return false;
    return (Array.isArray(v) ? v : Object.values(v)).some((x) => look(x, depth + 1));
  };
  return parts.some((p) => look(p, 0));
}

/** A cent or less apart is the same price. */
const lower = (a: number, b: number) => a < b - 0.005;

export function shelfAndOnline(t: TwoPrices): ShelfPrice {
  const { online, shelf } = t;
  // Both prices, and online is lower: the shelf's is the price, online is the extra.
  if (shelf !== undefined && online !== undefined && lower(online, shelf)) {
    const was = t.shelfWas !== undefined && lower(shelf, t.shelfWas) ? t.shelfWas : undefined;
    return { price: shelf, was, isSpecial: t.shelfSpecial || was !== undefined, onlinePrice: online };
  }
  // One price, and the shop says its special is online only: the "was" price is what the shelf has.
  if (t.saysOnlineOnly && online !== undefined && t.onlineWas !== undefined && lower(online, t.onlineWas)) {
    return { price: t.onlineWas, was: undefined, isSpecial: false, onlinePrice: online };
  }
  // The same in both places (or only one given): as it always was.
  const price = online ?? shelf;
  const was = t.onlineWas ?? t.shelfWas;
  return { price, was, isSpecial: t.onlineSpecial || t.shelfSpecial || (!!was && !!price && was > price) };
}
