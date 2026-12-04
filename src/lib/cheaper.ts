import { costcoDecides } from '../shops';
import { notAtChains } from './picks';
import { priceLine } from './unitPrice';
import { lineCost, productQty, type Option, type Recommendation } from './verdict';

// 1.0.0: "Cheaper at Coles". When someone adds one shop's product on purpose (a card on a shop's
// specials page, a shop's row on an item's page), and another of the products they buy for that item
// is cheaper for the same amount, Restock asks first instead of quietly moving it (the Sprite 2 for
// $23 at Woolworths, when Coles' 24-pack was 98c a can against $1.15). Only the item's own products
// count (Products I buy), at shops they buy it at, in stock. It only asks when it's worth it: 5% or
// more cheaper for the same amount, or 50c or more on what's being bought. Settings → Shopping list
// turns it off (settings.cheaperAsk).

/** How many go on: a multi-buy's whole set, or one. */
const setOf = (o: Option) => Math.max(1, o.multi?.n ?? 1);

/** What one unit (a gram, millilitre or item) costs when bought as it would go on the list. */
function perUnit(o: Option): { per: number; unit: string; amount: number } | undefined {
  if (o.price === undefined) return undefined;
  const q = productQty(o.product);
  if (!q.qty || !q.unit) return undefined;
  const n = setOf(o);
  return { per: lineCost(o, n) / n / q.qty, unit: q.unit, amount: q.qty * n };
}

export interface Cheaper {
  /** The cheaper one to suggest. */
  better: Option;
  /** What the amount being bought would cost less with it. */
  saving: number;
  /** "2 for $23.00 · $1.15 each" and "$23.50 · $0.98 each", to set side by side. */
  mine: string;
  theirs: string;
}

/** "2 for $23.00 · $1.15 each", "$23.50 · $0.98 each", "$4.50 · $0.88 / 100 g". */
export function buyWords(o: Option): string {
  const n = setOf(o);
  const head = o.multi ? `${n} for $${o.multi.total.toFixed(2)}` : `$${(o.price ?? 0).toFixed(2)}`;
  const line = priceLine(o.product, o.multi ? lineCost(o, n) / n : o.price);
  const tail = line.each ?? line.compare;
  return tail ? `${head} · ${tail}` : head;
}

/**
 * 1.0.0: is `o` the cheapest way to buy this item right now, for the same amount (per gram,
 * millilitre or item, a multi-buy bought as its set)? Against the item's own products at shops it's
 * bought at, in stock. Something whose size can't be compared is let through (nothing to say it isn't).
 */
export function cheapestNow(rec: Pick<Recommendation, 'group' | 'options'>, o: Option): boolean {
  const mine = perUnit(o);
  if (!mine) return true;
  const notAt = new Set(notAtChains(rec.group, (id) => rec.options.find((x) => x.product.id === id)?.product.chain));
  return !rec.options.some((x) => {
    if (x === o || x.role !== 'main' || x.price === undefined || x.product.inStock === false) return false;
    if (notAt.has(x.product.chain) || (x.product.chain === 'costco' && !costcoDecides())) return false;
    const u = perUnit(x);
    return !!u && u.unit === mine.unit && u.per < mine.per * 0.995;
  });
}

/** A cheaper way to buy this item than `o`, worth asking about, or undefined. */
export function cheaperInstead(rec: Pick<Recommendation, 'group' | 'options'>, o: Option): Cheaper | undefined {
  const mine = perUnit(o);
  if (!mine) return undefined;
  const notAt = new Set(notAtChains(rec.group, (id) => rec.options.find((x) => x.product.id === id)?.product.chain));
  let best: { o: Option; per: number } | undefined;
  for (const x of rec.options) {
    if (x === o || x.role !== 'main' || x.price === undefined || x.product.inStock === false) continue;
    if (notAt.has(x.product.chain) || (x.product.chain === 'costco' && !costcoDecides())) continue;
    const u = perUnit(x);
    if (!u || u.unit !== mine.unit) continue;
    if (!best || u.per < best.per) best = { o: x, per: u.per };
  }
  if (!best || best.per >= mine.per) return undefined;
  const saving = (mine.per - best.per) * mine.amount;
  const worth = best.per <= mine.per * 0.95 || saving >= 0.5;
  if (!worth) return undefined;
  return { better: best.o, saving: Math.round(saving * 100) / 100, mine: buyWords(o), theirs: buyWords(best.o) };
}
