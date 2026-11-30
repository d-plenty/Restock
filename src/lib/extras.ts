// 0.20.1: Extra shops and tabs (Settings → Advanced), now one switch for everything that isn't
// ready for 1.0: custom tabs (Bottle shop, Chemist, Baby, Pets and the ones you make) and every
// shop that isn't Coles, Woolworths or Aldi (Costco, IGA, the chemists, shops you added). The rules,
// with no database here (extrasState.ts has that), so the phone, the server's page and the tests
// share them. SharedSettings.java has nothing to do: with the switch off the settings simply hold
// no extras, so the background check, the widgets and sync see three supermarkets and one tab.
//
// - Off (a new phone): More has no "Create a custom tab", the shop pickers list three shops, and
//   setup doesn't offer the rest.
// - Turning it off by hand puts the extras away (`betaKept`: the shops picked, the tabs that were on,
//   the shops you added) and takes them out of the settings; nothing is deleted, and turning it
//   back on puts them back.
// - It can't be off while there's something to show: settings that hold an extra (a restore, or the
//   household's rows arriving) turn it on, and so does the household's `beta` row (a Restock
//   server's switch). While the household uses extras it stays on: turning it off here would un-pick
//   the household's shops for everyone.
import { isCustom, MADE_SECTIONS, shareTab, shopDef, tabsOf, type CustomShop, type MadeSection, type Section, type StoreChain } from '../shops';
import type { Snapshot } from './db';
import type { Settings } from '../types';

/** The three shops of the official version. Every other shop is a beta feature. */
export const CORE_SHOPS = ['coles', 'woolworths', 'aldi'] as const;
/** A shop that needs no beta switch: one of the three, or "other" (a price typed in by hand, not a shop). */
export const isCoreShop = (c: string | null | undefined): boolean => !c || c === 'other' || (CORE_SHOPS as readonly string[]).includes(c);

/** What "Extra shops and tabs" covers, wherever it's said. */
export const BETA_COVERS = 'custom tabs and every shop besides Coles, Woolworths and Aldi';
export const BETA_WHY = 'They aren’t ready for the official version yet, so they’re kept behind this switch while Restock gets ready for 1.0.';

/**
 * 0.20.3: the copies of Restock from Google Play and the App Store have the Pantry and the three
 * supermarkets only. There the switch isn't shown and never comes on, whatever a household, a server
 * or a backup says; anything of the extras that arrives is put away (nothing is deleted).
 * updates.ts learnChannel sets it once the app knows which copy it is.
 */
let allowed = true;
export const extrasAllowed = (): boolean => allowed;
export function setExtrasAllowed(on: boolean): void {
  allowed = on;
}

/** The extras as they're put away while the switch is off (Settings.betaKept). */
export interface BetaKept {
  enabledChains: StoreChain[];
  sections: Partial<Record<MadeSection, boolean>>;
  customShops: CustomShop[];
}

type Shopish = Pick<Settings, 'enabledChains' | 'sections' | 'customShops'>;

/** Do these settings hold a beta feature: a tab besides Pantry switched on, another shop picked, or a shop someone added? */
export function usesExtras(s: Shopish): boolean {
  return s.enabledChains.some((c) => !isCoreShop(c)) || MADE_SECTIONS.some((t) => !!s.sections?.[t]) || s.customShops.length > 0;
}

export const betaOn = (s: Pick<Settings, 'beta'> | undefined): boolean => !!s?.beta?.enabled;

/**
 * Turning it off: the extras put away, and the settings left with the three supermarkets (as many
 * of them as were picked) and no other tab. Nothing in the database changes: items, prices and
 * receipts of the tabs and shops put away stay, unseen.
 */
export function putAway(s: Settings): Partial<Settings> {
  const sections = Object.fromEntries(MADE_SECTIONS.filter((t) => s.sections?.[t]).map((t) => [t, true])) as Partial<Record<MadeSection, boolean>>;
  // 0.20.3: beside anything already put away (settings can come to hold extras again without the switch being pressed)
  const k = s.betaKept;
  const kept: BetaKept = {
    enabledChains: [...new Set([...(k?.enabledChains ?? []), ...s.enabledChains.filter((c) => !isCoreShop(c))])],
    sections: { ...k?.sections, ...sections },
    customShops: [...s.customShops, ...(k?.customShops ?? []).filter((c) => !s.customShops.some((x) => x.id === c.id))],
  };
  const has = kept.enabledChains.length > 0 || Object.keys(kept.sections).length > 0 || kept.customShops.length > 0;
  return {
    beta: { enabled: false },
    enabledChains: s.enabledChains.filter((c) => isCoreShop(c)),
    sections: { keg: false, pharmacy: false },
    customShops: [],
    betaKept: has ? kept : undefined,
  };
}

/** Turning it on: what was put away comes back, beside anything picked since. */
export function bringBack(s: Settings): Partial<Settings> {
  const k = s.betaKept;
  if (!k) return { beta: { enabled: true } };
  const customShops = [...s.customShops, ...k.customShops.filter((c) => !s.customShops.some((x) => x.id === c.id))];
  const known = (c: string) => !!shopDef(c) || customShops.some((x) => x.id === c);
  return {
    beta: { enabled: true },
    customShops,
    enabledChains: [...new Set([...s.enabledChains, ...k.enabledChains.filter(known)])],
    sections: { ...s.sections, ...k.sections },
    betaKept: undefined,
  };
}

/** A household_settings row's value, or undefined. */
const decode = (v: string | undefined): unknown => {
  if (typeof v !== 'string') return undefined;
  try {
    return JSON.parse(v) as unknown;
  } catch {
    return undefined;
  }
};

/** The household's `beta` row: a Restock server's "Extra shops and tabs" switch (true), written by the server. */
export const BETA_ROW = 'beta';
export const serverSaysBeta = (rows: ReadonlyMap<string, string>): boolean => decode(rows.get(BETA_ROW)) === true;

/**
 * Do the household's rows hold a beta feature (sharedSettings.ts: tab:<section> true, shop:<chain>
 * { on: true } for a shop besides the three)? The same on a Restock server (restock-server
 * src/v3/api.mjs betaInUse) and on phones before 0.20.1, which write the same rows.
 */
export function rowsUseExtras(rows: ReadonlyMap<string, string>): boolean {
  for (const [k, raw] of rows) {
    if (k.startsWith('tab:')) {
      if (decode(raw) === true) return true;
    } else if (k.startsWith('shop:')) {
      const v = decode(raw);
      if (!isCoreShop(k.slice(5)) && !!v && typeof v === 'object' && (v as { on?: unknown }).on === true && (v as { removed?: unknown }).removed !== true) return true;
    }
  }
  return false;
}

/**
 * Why the switch can't be turned off on this phone, or null: the server has it on, or what it
 * covers is shared with the household (in a tab this phone syncs), where putting it away here would
 * take it away from everyone.
 */
export function lockedBy(s: Settings, house: { tabs: ReadonlySet<Section>; rows: ReadonlyMap<string, string> } | null): 'server' | 'household' | null {
  if (!house) return null;
  if (serverSaysBeta(house.rows)) return 'server';
  const shared = (t: Section) => house.tabs.has(shareTab(t) as Section);
  if (MADE_SECTIONS.some((t) => !!s.sections?.[t] && shared(t))) return 'household';
  if (s.enabledChains.some((c) => !isCoreShop(c) && (isCustom(c) ? shared(s.customShops.find((x) => x.id === c)?.section ?? 'pantry') : tabsOf(c, s.shopTabs ?? {}).some(shared)))) return 'household';
  if (s.customShops.some((c) => shared(c.section))) return 'household';
  return rowsUseExtras(house.rows) ? 'household' : null;
}

export const LOCKED_WORDS: Record<'server' | 'household', string> = {
  server: 'You can’t turn this off: your Restock server has extra shops and tabs on, so every phone joined to it has them. An admin can turn it off in the server’s settings.',
  household: 'You can’t turn this off while your household uses custom tabs or other shops: they’re shared, so turning it off here would take them away from everyone. Remove them first, or leave the household.',
};

// ---------- backups, copies sent to another phone, and restores ----------

type Part = Pick<Snapshot, 'products' | 'prices'> & Partial<Pick<Snapshot, 'groups' | 'list' | 'kv' | 'receipts' | 'categories'>>;

/** Does a copy of the data hold a beta feature (an item on another tab, a product or receipt at another shop, or settings that do)? */
export function snapshotHasExtras(s: Part): boolean {
  if (s.products.some((p) => !isCoreShop(p.chain))) return true;
  if (s.groups?.some((g) => (g.section ?? 'pantry') !== 'pantry')) return true;
  if (s.receipts?.some((r) => !isCoreShop(r.chain) || (r.section ?? 'pantry') !== 'pantry')) return true;
  if (s.list?.some((e) => !isCoreShop(e.chain) || !['pantry', 'general', undefined].includes(e.section as string | undefined))) return true;
  const st = s.kv?.find((k) => k.key === 'settings')?.value as Partial<Settings> | undefined;
  return !!st && typeof st === 'object' && usesExtras({ enabledChains: Array.isArray(st.enabledChains) ? st.enabledChains : [], sections: (st.sections ?? {}) as Settings['sections'], customShops: Array.isArray(st.customShops) ? st.customShops : [] });
}

/**
 * A copy of the data without the beta features ("Beta features" unticked when exporting, importing
 * or sending to another phone): no items, categories, list lines or receipts of a tab besides
 * Pantry (and General), no product or price at a shop besides the three, and settings that hold
 * none. A grocery item keeps its Coles, Woolworths and Aldi products; a list line at another shop
 * stays as a line for any shop.
 */
export function withoutExtras<T extends Part>(s: T): T {
  const gone = new Set(s.products.filter((p) => !isCoreShop(p.chain)).map((p) => p.id));
  const keep = (id: string | undefined) => !id || !gone.has(id);
  const out: T = { ...s };
  out.products = s.products.filter((p) => keep(p.id));
  out.prices = s.prices.filter((r) => keep(r.productId));
  if (s.groups) {
    out.groups = s.groups
      .filter((g) => (g.section ?? 'pantry') === 'pantry')
      .map((g) =>
        [g.usualProductId, ...g.sameProductIds, ...g.altProductIds].some((id) => !keep(id))
          ? (() => {
              const same = g.sameProductIds.filter(keep);
              // the item's main product was at another shop: the next one it has takes its place
              const usual = keep(g.usualProductId) ? g.usualProductId : same.shift();
              return { ...g, usualProductId: usual, sameProductIds: same, altProductIds: g.altProductIds.filter(keep) };
            })()
          : g,
      );
    const left = new Set(out.groups.flatMap((g) => [g.usualProductId, ...g.sameProductIds, ...g.altProductIds]).filter((x): x is string => !!x));
    // products only an item on another tab used go with it (a backup of everything has no others)
    const usedElsewhere = new Set(s.groups.filter((g) => (g.section ?? 'pantry') !== 'pantry').flatMap((g) => [g.usualProductId, ...g.sameProductIds, ...g.altProductIds]));
    out.products = out.products.filter((p) => left.has(p.id) || !usedElsewhere.has(p.id));
    const have = new Set(out.products.map((p) => p.id));
    out.prices = out.prices.filter((r) => have.has(r.productId));
  }
  if (s.categories) out.categories = s.categories.filter((c) => (c.section ?? 'pantry') === 'pantry');
  if (s.list)
    out.list = s.list
      .filter((e) => ['pantry', 'general', undefined].includes(e.section as string | undefined))
      .map((e) => (isCoreShop(e.chain) && isCoreShop(e.product?.chain) ? e : { ...e, chain: undefined, price: undefined, product: undefined }));
  if (s.receipts) out.receipts = s.receipts.filter((r) => isCoreShop(r.chain) && (r.section ?? 'pantry') === 'pantry');
  if (s.kv)
    out.kv = s.kv.map((k) => {
      if (k.key !== 'settings' || !k.value || typeof k.value !== 'object') return k;
      const v = k.value as Partial<Settings>;
      const { betaKept: _kept, customSections: _defs, shopTabs: _tabs, ...rest } = v;
      return {
        key: k.key,
        value: {
          ...rest,
          beta: { enabled: false },
          enabledChains: (Array.isArray(v.enabledChains) ? v.enabledChains : []).filter((c) => isCoreShop(c)),
          sections: { keg: false, pharmacy: false },
          customShops: [],
          ...(v.stores && typeof v.stores === 'object' ? { stores: Object.fromEntries(Object.entries(v.stores).filter(([c]) => isCoreShop(c))) } : {}),
        },
      };
    });
  return out;
}
