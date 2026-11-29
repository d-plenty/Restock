import { saysOnlineOnly, shelfAndOnline } from './shelfPrice';
import {
  BlockedError,
  clearCookies,
  ColesCheckError,
  isNative,
  looksMemberOnly,
  num,
  parseJson,
  promoLabel,
  request,
  sleep,
  stockFlag,
  viaBrowser,
} from './http';
import { logProblem } from '../lib/diagnostics';
import type { StoreAdapter, StoreProduct } from './types';

const BASE = 'https://www.coles.com.au';
const NAME = 'Coles';
const DEFAULT_STORE = '0584';
let apiKey: string | undefined;
let keyAt = 0;

/** Coles' web app publishes its API key in the homepage's runtime config. */
export function extractColesKey(html: string): string | undefined {
  const m = html.match(/BFF_API_SUBSCRIPTION_KEY["']?\s*:\s*["']([^"']+)["']/);
  return m?.[1];
}

/** 0.9.1: the key as fetched on an anonymous cookie jar, by jar (that visit also sets its cookies). */
const anonKeys = new Map<string, { key: string; at: number }>();

async function ensureKey(force = false, jar = ''): Promise<string> {
  const had = jar ? anonKeys.get(jar) : apiKey ? { key: apiKey, at: keyAt } : undefined;
  if (!force && had && Date.now() - had.at < 60 * 60_000) return had.key;
  const res = await request({ url: `${BASE}/`, headers: { Accept: 'text/html' }, anonymous: jar || undefined });
  const key = extractColesKey(res.text);
  if (!key) throw new BlockedError(NAME, 'bot protection');
  if (jar) anonKeys.set(jar, { key, at: Date.now() });
  else {
    apiKey = key;
    keyAt = Date.now();
  }
  return key;
}

type Raw = Record<string, unknown>;

/** 0.10.2: where a product is at the Coles branch it was asked about. Mirrored in Aisles.java. */
interface ColesAisle {
  a?: string;
  side?: string;
  o?: number;
}

/**
 * 0.10.2: the first of a Coles product's locations with an aisle. {} when Coles says aisle information
 * isn't available, undefined (null in Java) when there are no locations at all (its online store).
 * tools/sync-test/aisle-fixtures-0102.json holds the answers both sides check.
 */
export function colesAisle(p: Raw): ColesAisle | undefined {
  const locs = p.locations;
  if (!Array.isArray(locs)) return undefined;
  const text = (v: unknown) => {
    if (v === null || v === undefined) return undefined;
    const t = String(v).trim();
    return !t || t.toLowerCase() === 'null' ? undefined : t;
  };
  for (const l of locs) {
    if (!l || typeof l !== 'object') continue;
    const r = l as Raw;
    const a = text(r.aisle);
    if (!a || a === '0') continue;
    const out: ColesAisle = { a: a.slice(0, 24) };
    const side = text(r.aisleSide);
    if (side) out.side = side.slice(0, 16);
    if (typeof r.order === 'number' && Number.isFinite(r.order)) out.o = Math.trunc(r.order);
    else if (typeof r.order === 'string' && /^-?\d{1,6}$/.test(r.order.trim())) out.o = Number.parseInt(r.order.trim(), 10);
    return out;
  }
  return {};
}

/**
 * Is a Coles price a sale? Coles tags most products with a promotion type, and most aren't sales:
 * "EVERYDAY" is its ordinary price and "BONUSCOLLECTABLE" a collectables promotion (seen in a real
 * search, 7 Nov 2026). A sale is "SPECIAL" (with a "was" price), a multi-buy, a half price, a
 * "was" price above today's. (0.20.0: its online-special flag is an online-only special, kept apart:
 * mapColes.) Mirrored in StoreClient.java.
 */
function colesOnSale(pricing: Raw, price?: number, was?: number, promo?: string): boolean {
  const type = typeof pricing.promotionType === 'string' ? pricing.promotionType.toUpperCase() : '';
  if (!!was && !!price && was > price) return true;
  if (/^(SPECIAL|MULTI_?SAVE|MULTIBUY|HALF_?PRICE)$/.test(type)) return true;
  return !!promo && /\d+\s*for\s*\$/i.test(promo);
}

/** A promotion worth naming that isn't a sale ("Bonus collectable"). */
const COLES_LABELS: Record<string, string> = { BONUSCOLLECTABLE: 'Bonus collectable' };

export function mapColes(p: Raw): StoreProduct | undefined {
  if (p._type && p._type !== 'PRODUCT') return undefined; // ads and banners
  if (p.adId) return undefined;
  const pricing = (p.pricing ?? null) as Raw | null;
  if (!p.id || !pricing) return undefined;
  // A price of $0 or less is a placeholder, not a price (it would read as 100% off). Same in StoreClient.java.
  const now = num(pricing.now);
  const price = now !== undefined && now > 0 ? now : undefined;
  const was = num(pricing.was);
  const brand = typeof p.brand === 'string' ? p.brand : undefined;
  const baseName = String(p.name ?? 'Unknown product');
  const promoText =
    (typeof pricing.offerDescription === 'string' && pricing.offerDescription) ||
    (typeof pricing.promotionDescription === 'string' && pricing.promotionDescription) ||
    (typeof pricing.specialType === 'string' && promoLabel(pricing.specialType)) ||
    (typeof pricing.promotionType === 'string' && COLES_LABELS[pricing.promotionType.toUpperCase()]) ||
    undefined;
  // 0.20.0: Coles flags a special that's only for ordering online (onlineSpecial). Its "was" price is
  // what the shelf has; the special is kept beside it (stores/shelfPrice.ts).
  const two = shelfAndOnline({
    online: price,
    onlineWas: was,
    onlineSpecial: false,
    shelfSpecial: false,
    // 0.20.2: or its words saying so, wherever in the pricing or the product's badges (not yet seen on a real one)
    saysOnlineOnly: pricing.onlineSpecial === true || saysOnlineOnly(pricing, p.badges, p.promotionBadges, p.merchandiseBadges),
  });
  const onlineOnly = two.onlinePrice !== undefined;
  const images = p.imageUris as { uri?: string }[] | undefined;
  const img = images?.[0]?.uri;
  return {
    chain: 'coles',
    storeProductId: String(p.id),
    name: brand && !baseName.toLowerCase().startsWith(brand.toLowerCase()) ? `${brand} ${baseName}` : baseName,
    brand,
    size: typeof p.size === 'string' ? p.size : undefined,
    imageUrl: img ? `https://productimages.coles.com.au/productimages${img}` : undefined,
    price: onlineOnly ? two.price : price,
    wasPrice: onlineOnly ? undefined : was && price && was > price ? was : undefined,
    isSpecial: onlineOnly ? false : colesOnSale(pricing, price, was, promoText),
    memberOnly: onlineOnly ? false : looksMemberOnly(pricing.promotionType, promoText, pricing),
    promo: onlineOnly ? undefined : promoText,
    ...(onlineOnly ? { onlinePrice: two.onlinePrice } : {}),
    unitPriceText: typeof pricing.comparable === 'string' ? pricing.comparable : undefined,
    inStock: stockFlag(p.availability),
  };
}

export function flattenColes(data: Raw): StoreProduct[] {
  const results = (data.results ?? (data.searchResults as Raw | undefined)?.results ?? []) as Raw[];
  return results.map(mapColes).filter((x): x is StoreProduct => !!x);
}

/**
 * Coles hands out 24 results at a time; `start` is where the next lot begins (0.8.5). Its own
 * page data says so: `{ noOfResults: 87, start: 0, pageSize: 24 }`.
 */
const COLES_PAGE = 24;
const startOf = (page: number) => String((Math.max(1, page) - 1) * COLES_PAGE);

async function searchOnce(term: string, storeId: string, key: string, page = 1, jar = '') {
  const params = new URLSearchParams({
    storeId,
    searchTerm: term,
    start: startOf(page),
    sortBy: 'salesDescending',
    excludeAds: 'true',
    authenticated: 'false',
    'subscription-key': key,
  });
  const res = await request({
    url: `${BASE}/api/bff/products/search?${params}`,
    headers: { Accept: 'application/json', Referer: `${BASE}/search/products?q=${encodeURIComponent(term)}` },
    anonymous: jar || undefined,
  });
  return flattenColes(parseJson<Raw>(NAME, res));
}

function colesSearchPath(term: string, storeId: string, page = 1): string {
  const params = new URLSearchParams({
    storeId,
    searchTerm: term,
    start: startOf(page),
    sortBy: 'salesDescending',
    excludeAds: 'true',
    authenticated: 'false',
  });
  return `/api/bff/products/search?${params}`;
}

/** On the phone: ask through a hidden browser page, which Coles' bot protection lets through. */
async function searchViaBrowser(term: string, storeId: string, page = 1): Promise<StoreProduct[]> {
  const r = await viaBrowser('coles', 'GET', colesSearchPath(term, storeId, page));
  const body = r.text.trim();
  if (r.status <= 0 || r.status === 403 || r.status === 429 || body.startsWith('<')) throw new ColesCheckError();
  return flattenColes(parseJson<Raw>(NAME, { ...r, text: body }));
}

export const coles: StoreAdapter = {
  chain: 'coles',

  pages: true,

  async search(term, storeId, page = 1) {
    const store = storeId || DEFAULT_STORE;
    // Your own branch (testing): if Coles won't answer for it, or has nothing, ask its online store instead.
    if (store !== DEFAULT_STORE) {
      try {
        const mine = await searchStore(term, store, page);
        if (mine.length) return mine;
        noteFallback(store, `Your Coles branch (${store}) has no match for "${term}", so the online price was used.`);
      } catch (e) {
        // Coles' bot check is about the phone, not the store: let the usual "open Coles" help show.
        if (e instanceof ColesCheckError) throw e;
        noteFallback(store, `Your Coles branch (${store}) didn't answer (${e instanceof Error ? e.message : String(e)}), so the online prices were used.`);
      }
    }
    return searchStore(term, DEFAULT_STORE, page);
  },

  /**
   * 0.9.1: barcode lookups. A direct request on its own cookies, once. On the phone Coles' bot check
   * often turns those away, and the hidden browser (which carries the browser's cookies, and any
   * Coles sign-in) isn't used instead: the lookup just carries on without Coles.
   */
  async searchAnonymous(term, jar) {
    if (!jar) throw new Error('An anonymous search needs a cookie jar');
    return searchOnce(term, DEFAULT_STORE, await ensureKey(false, jar), 1, jar);
  },
};

/** A search at one Coles store only, with no fallback: for "Test it" on My shops. */
export const colesAtStore = (term: string, store: string) => searchStore(term, store);

/** Logs (once a session per store) that your branch didn't answer, for Settings → Diagnostics. */
const noted = new Set<string>();
function noteFallback(store: string, note: string) {
  if (noted.has(store)) return;
  noted.add(store);
  // 0.10.7: "has no match" when the branch answered with nothing; "didn't answer" only when it didn't.
  void Promise.resolve(logProblem('coles', 'search', note)).catch(
    () => undefined,
  );
}

async function searchStore(term: string, store: string, page = 1): Promise<StoreProduct[]> {
  if (isNative()) return searchViaBrowser(term, store, page);
  try {
    return await searchOnce(term, store, await ensureKey(), page);
  } catch (e) {
    // Usually an expired key or session. Start fresh, pause, and try once more.
    if (e instanceof BlockedError) {
      clearCookies('www.coles.com.au');
      apiKey = undefined;
      await sleep(1500);
    }
    return searchOnce(term, store, await ensureKey(true), page);
  }
}
