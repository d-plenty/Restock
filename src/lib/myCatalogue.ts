import { chainName } from '../types';
import { notAtChains } from './picks';
import { money } from './units';
import { specialsWeekStart, type Option, type Recommendation } from './verdict';

// My catalogue (0.9.0): this week's catalogue, made only from the items you track. Each shop gets a
// page of your items on sale there (with a badge like 40% OFF, HALF PRICE or 2 FOR $5.60). A shop
// with no sales on your items (Aldi, mostly) gets a page of the things it's cheapest for instead.

export interface CatalogueDeal {
  rec: Recommendation;
  option: Option;
  /** "40% OFF", "HALF PRICE", "2 FOR $5.60", or "CHEAPEST" / "SAME PRICE" on a cheapest page. */
  badge: string;
  /** The normal price for one, to cross out (sales only). */
  was?: number;
  /** What you save on one (on a multi-buy: per item, when you buy the set). */
  saving: number;
  /** One line under the price: "Save $1.40", "$2.80 each when you buy 2", "$0.91 less than Coles". */
  note: string;
  /**
   * 1.0.0: a doubtful one (wait, or not a real special): what the shop says it saves against its
   * "was" price (never counted in the totals), and the lowest it's been, which is why it's "wait".
   */
  shopSaving?: number;
  low?: { price: number; date?: string };
}

interface CataloguePage {
  chain: string;
  /** 'sales': this week's sales. 'cheapest': where this shop beats the others. */
  kind: 'sales' | 'cheapest';
  deals: CatalogueDeal[];
}

interface MyCatalogue {
  /** The specials week: Wednesday to Tuesday. */
  from: Date;
  to: Date;
  pages: CataloguePage[];
  /** What the sales save, one per item at its best saving. */
  saving: number;
  /** Your items with a sale this week. */
  items: number;
  deals: number;
  halfPrice: number;
  multiBuys: number;
}

/** The normal price for one: what it usually costs, the "was" price the shop gives, or for a multi-buy the price of one. */
const normalOf = (o: Option) => o.stats.typical ?? o.stats.current?.wasPrice ?? (o.multi ? o.shelfPrice : undefined);

/** Is this option on a real sale this week (not a fake one), for you? */
function onSale(o: Option): boolean {
  if (o.price === undefined || o.product.inStock === false) return false;
  const k = o.verdict.kind;
  if (k === 'great' || k === 'good' || k === 'small') return true;
  // A multi-buy that's genuinely cheaper than one at its normal price.
  const normal = normalOf(o);
  return !!o.multi && !!normal && o.price < normal - 0.004;
}

function saleDeal(rec: Recommendation, o: Option): CatalogueDeal | undefined {
  const normal = normalOf(o);
  if (!normal || o.price === undefined) return undefined;
  const saving = normal - o.price;
  if (saving < 0.005) return undefined;
  if (o.multi) {
    return {
      rec,
      option: o,
      badge: `${o.multi.n} FOR ${money(o.multi.total)}`,
      was: normal,
      saving,
      note: `${money(o.price)} each when you buy ${o.multi.n}`,
    };
  }
  const pct = Math.round((saving / normal) * 100);
  // Under 1% off isn't worth a catalogue spot ("0% OFF").
  if (pct < 1) return undefined;
  return {
    rec,
    option: o,
    badge: pct >= 49 && pct <= 51 ? 'HALF PRICE' : `${pct}% OFF`,
    was: normal,
    saving,
    note: `Save ${money(saving)}`,
  };
}

/** The Wednesday-to-Tuesday specials week that `now` is in. (0.9.0: the start is verdict.ts specialsWeekStart, which judges sales too.) */
/**
 * 0.12.6: your picks at one shop that the shop marks as a special but Restock doesn't count as one
 * (a fake special, or one that's been better: "wait"), cheapest pick per item. Items with a real
 * sale there (`real`) are left out. For a shop's page only: they never count as on special.
 */
export function doubtfulDeals(recs: Recommendation[], chain: string, real: CatalogueDeal[]): CatalogueDeal[] {
  // 1.0.0: only what the shop itself marks as a special (verdict.ts says "wait" only then too).
  const has = new Set(real.map((d) => d.rec.group.id));
  const out: CatalogueDeal[] = [];
  for (const rec of recs) {
    if (has.has(rec.group.id)) continue;
    const notAt = new Set(notAtChains(rec.group, (id) => rec.options.find((o) => o.product.id === id)?.product.chain));
    if (notAt.has(chain)) continue;
    const o = rec.options
      .filter(
        (x) =>
          x.role === 'main' &&
          x.product.chain === chain &&
          x.price !== undefined &&
          x.product.inStock !== false &&
          (!!x.stats.current?.isSpecial || !!x.multi) &&
          (x.verdict.kind === 'fake' || x.verdict.kind === 'wait'),
      )
      .sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity))[0];
    if (!o) continue;
    // 1.0.0: what the shop says it was, and the lowest Restock has seen, are kept (they weren't shown).
    const was = o.stats.current?.wasPrice ?? (o.multi ? o.shelfPrice : undefined) ?? o.stats.typical;
    const shopSaving = was !== undefined && o.price !== undefined && was - o.price > 0.004 ? was - o.price : undefined;
    const low = o.verdict.kind === 'wait' && o.stats.low !== undefined ? { price: o.stats.low, ...(o.stats.lowDate ? { date: o.stats.lowDate } : {}) } : undefined;
    out.push({
      rec,
      option: o,
      badge: o.verdict.kind === 'fake' ? 'NOT A REAL SPECIAL' : 'WAIT',
      saving: 0,
      ...(shopSaving ? { was, shopSaving } : {}),
      ...(low ? { low } : {}),
      note: o.verdict.kind === 'fake' ? 'Its usual price' : low ? `Been ${money(low.price)}` : 'Has been cheaper',
    });
  }
  return out.sort((a, b) => a.rec.group.name.localeCompare(b.rec.group.name));
}

export function specialsWeek(now: Date): { from: Date; to: Date } {
  const from = new Date(specialsWeekStart(now.getTime()));
  const to = new Date(from);
  to.setDate(from.getDate() + 6);
  return { from, to };
}

/**
 * The catalogue for these shops, from your items. Only your picks count (Also happy with is for
 * Cheaper swap), at the shops you use. Sales are sorted by how much they save.
 */
export function buildCatalogue(recs: Recommendation[], chains: string[], now = new Date()): MyCatalogue {
  const pages: CataloguePage[] = [];
  const bestSaving = new Map<string, number>();
  // Shops you've said you don't buy an item at ("Not at this shop") leave it out there.
  const notAt = new Map(
    recs.map((r) => [r.group.id, new Set(notAtChains(r.group, (id) => r.options.find((o) => o.product.id === id)?.product.chain))]),
  );
  const usable = (rec: Recommendation, o: Option) => o.role === 'main' && !notAt.get(rec.group.id)?.has(o.product.chain);
  for (const chain of chains) {
    const deals: CatalogueDeal[] = [];
    for (const rec of recs) {
      // Your cheapest pick on sale at this shop.
      const here = rec.options.filter((o) => usable(rec, o) && o.product.chain === chain && onSale(o));
      const o = here.sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity))[0];
      const d = o && saleDeal(rec, o);
      if (!d) continue;
      deals.push(d);
      bestSaving.set(rec.group.id, Math.max(bestSaving.get(rec.group.id) ?? 0, d.saving));
    }
    deals.sort((a, b) => b.saving - a.saving);
    pages.push({ chain, kind: 'sales', deals });
  }
  // A shop with no sales on your items: what it's cheapest for instead.
  for (const page of pages) {
    if (page.deals.length) continue;
    page.kind = 'cheapest';
    for (const rec of recs) {
      // Compare per 100 g / litre / item when the item does, else on the shelf; each shop's best pack by that.
      const cost = (o: Option) => (rec.byUnit && o.unitPrice !== undefined ? o.unitPrice : o.price!);
      const priced = (c: string) =>
        rec.options
          // 0.9.6: a line with no size isn't compared when the item compares by the litre or 100 g.
          .filter((o) => usable(rec, o) && o.product.chain === c && o.price !== undefined && o.product.inStock !== false && (!rec.byUnit || o.unitPrice !== undefined))
          .sort((a, b) => cost(a) - cost(b))[0];
      const mine = priced(page.chain);
      if (!mine) continue;
      const others = chains
        .filter((c) => c !== page.chain)
        .map(priced)
        .filter((o): o is Option => !!o);
      if (!others.length) continue;
      const next = others.sort((a, b) => cost(a) - cost(b))[0];
      if (cost(mine) > cost(next) + 1e-9) continue;
      const same = Math.abs(cost(mine) - cost(next)) <= 1e-9;
      // What the same amount costs more at the next cheapest shop (so a 4 L bottle there isn't set
      // against a 2 L one here).
      const byAmount = rec.byUnit && mine.unitPrice !== undefined && next.unitPrice !== undefined && mine.unitPrice > 0;
      const diff = byAmount ? (next.unitPrice! - mine.unitPrice!) * (mine.price! / mine.unitPrice!) : (next.price ?? 0) - (mine.price ?? 0);
      page.deals.push({
        rec,
        option: mine,
        badge: same ? 'SAME PRICE' : 'CHEAPEST',
        saving: same ? 0 : diff,
        note: same
          ? 'Same price at the other shops'
          : diff > 0.004
            ? `${money(diff)} less than ${chainName(next.product.chain)}`
            : `Less per ${rec.byUnit ? 'unit' : 'item'} than ${chainName(next.product.chain)}`,
      });
    }
    page.deals.sort((a, b) => b.saving - a.saving || a.rec.group.name.localeCompare(b.rec.group.name));
  }
  const sales = pages.filter((p) => p.kind === 'sales').flatMap((p) => p.deals);
  // The week the sales are from: the newest sale price's day, or this week when there are none.
  // (0.9.0: sale prices from before this week's Wednesday no longer count as on sale, so on a
  // Wednesday morning, before the first check, last week's sales drop out until prices are checked.)
  const newest = sales.reduce<string | undefined>((b, d) => {
    const day = d.option.stats.current?.date;
    return day && (!b || day > b) ? day : b;
  }, undefined);
  const { from, to } = specialsWeek(newest ? new Date(newest) : now);
  return {
    from,
    to,
    // 0.11.0: a page for every shop you use (before, a shop with no sales on your items and fewer
    // than three things it's cheapest for had no page, so only the big three ever showed). A shop
    // with nothing to show says so on its page.
    pages,
    saving: [...bestSaving.values()].reduce((s, x) => s + x, 0),
    items: bestSaving.size,
    deals: sales.length,
    halfPrice: sales.filter((d) => d.badge === 'HALF PRICE').length,
    multiBuys: sales.filter((d) => !!d.option.multi).length,
  };
}
