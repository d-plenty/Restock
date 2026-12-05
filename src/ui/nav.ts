import { createContext, useContext } from 'react';

import { isCustomSection, type Section, type StoreChain } from '../shops';

/** 0.10.3: 'more' is the bottom bar's More: Keg, Health, Baby, Pets, Settings, Cards and the rest. */
export type Tab = 'home' | Section | 'add' | 'list' | 'more';
export const isSectionTab = (t: Tab): t is Section => t === 'pantry' || t === 'keg' || t === 'pharmacy' || isCustomSection(t);
/** 0.10.3: the tabs reached from More (everything but Pantry). */
export const isMoreTab = (t: Tab): boolean => t === 'more' || (isSectionTab(t) && t !== 'pantry');

export type Screen =
  | { name: 'item'; groupId: string }
  | {
      name: 'add';
      barcode?: string;
      /** Add products to this pantry item instead of making a new one. */
      attachTo?: string;
      /** When attaching: your product at another store, or an alternative. */
      as?: 'main' | 'alt';
      /** Attaching your product: search every shop, not just the ones it isn't at yet (another scent, say). */
      another?: boolean;
      query?: string;
      /** Only search this store (e.g. "find one at Aldi"). */
      chain?: StoreChain;
      /** Which tab's shops to search (when not adding to an item that already has one). */
      section?: Section;
      /** From the shopping list (0.7.3): find the cheapest and add it to the list for this trip only. */
      forList?: boolean;
      /** With forList: the plain list line this replaces ("Nescafe" becomes the product found). */
      replaceEntry?: string;
      /** 0.10.7: matching a barcode from Scan several: after saving, back to that list. */
      fromScans?: boolean;
      /** 0.12.0: opened from a tab's "Add to pantry": one button at the end, no pantry-or-list question. */
      toPantry?: boolean;
      /** 0.12.0: opened from a barcode button: the scanner starts straight away. */
      scan?: boolean;
      /** 0.12.0: opened from a special: this product is picked once its shop answers. */
      preTick?: { chain: StoreChain; storeProductId: string; product?: import('../stores').StoreProduct };
    }
  /** 0.10.7: Scan several, and the barcodes still to match. */
  | { name: 'scanned'; section?: Section; start?: boolean }
  | { name: 'settings'; page?: import('./screens/Settings').SettingsPage }
  | { name: 'feedback' }
  /** 0.12.9: Settings → What's new: what changed in each version. */
  | { name: 'whatsnew' }
  /** 0.13.0: "See what Declan and Sarah use": the makers' own pantry, to add from. */
  | { name: 'picks' }
  /** 0.13.1: a tab's Inventory page (how much of each thing is at home), and Settings → Inventory. */
  | { name: 'inventory'; section: Section }
  | { name: 'inventorySettings' }
  | { name: 'catalogues' }
  /** 0.12.3: My catalogue is merged into each shop's page; an old link to it opens Your shops. */
  | { name: 'mycatalogue' }
  /** 0.12.2: one shop's page (Home's square buttons; More → Your shops). 0.12.3: your own things on special there. */
  | { name: 'shopcatalogue'; chain: StoreChain }
  | { name: 'permissions' }
  | { name: 'stores'; section?: Section }
  | { name: 'cards' }
  | { name: 'sync'; invite?: boolean }
  /** 0.14.0, iPhone and iPad: syncing with another phone over the Wi-Fi (`apple`: opened as iPhone to iPhone). */
  | { name: 'wifiSync'; apple?: boolean }
  /** 0.15.0: `code`: a server's Add a phone code already scanned (the first screen's Join your household). */
  | { name: 'restockServer'; code?: string; /** 0.18.3: from the first screen: once joined, Home. */ fromSetup?: boolean }
  /** 0.18.3: an admin phone's Server admin (screens/ServerAdmin.tsx). */
  | { name: 'serverAdmin'; page?: 'phones' | 'passphrase' | 'settings' | 'backups' }
  /** 0.9.3: Settings → Home Assistant (the shopping list both ways). */
  | { name: 'homeAssistant' }
  | { name: 'household' }
  // 0.20.0: Settings → Your data → Household sync → Resync (ui/screens/Resync.tsx)
  | { name: 'resync' }
  /** 0.11.3: one tab's categories. */
  | { name: 'categories'; section: Section }
  | { name: 'setup' }
  | { name: 'receipts' }
  | { name: 'receipt'; id?: string }
  | { name: 'specials' }
  | { name: 'recalls' }
  | { name: 'diagnostics' }
  | { name: 'soon'; id: string }
  /** 0.9.2: the web app on a Restock server: its Phones, Activity and Account pages (0.9.5: and Data; 0.9.6: More, on a phone). */
  | { name: 'server'; page?: 'phones' | 'activity' | 'account' | 'data' | 'data-manage' | 'more' }; // 0.15.0: no page is Your server

export interface Nav {
  tab: Tab;
  /** Switch tab. For the List tab, `section` picks which list opens (else the one looked at last). */
  setTab: (t: Tab, section?: Section) => void;
  /** The Pantry, Keg or Pharmacy tab looked at last, so Add and the list know which shops to use. */
  section: Section;
  push: (s: Screen) => void;
  pop: () => void;
  /** A short message at the bottom. Pass `undo` to offer an Undo button for a few seconds. */
  toast: (msg: string, undo?: () => void | Promise<void>) => void;
}

export const NavContext = createContext<Nav | null>(null);

export function useNav(): Nav {
  const nav = useContext(NavContext);
  if (!nav) throw new Error('NavContext missing');
  return nav;
}
