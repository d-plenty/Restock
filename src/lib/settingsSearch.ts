// 0.20.2: Settings search that finds a setting by the word someone would type, not only by what
// it's called. Three things:
// - words that mean the same count as each other (SAME: "internet" finds "online", "theme" finds
//   "colours", "erase" finds "delete"), with plurals and -ing endings taken off both sides;
// - a setting can carry extra words of its own (`data-search="…"` on its row, read by the filter);
// - settings that live outside the Settings pages (on a shop's own sheet, in the list's View options,
//   in Resync) have a row here that opens the place (ELSEWHERE), so everything comes up in the search.
// Settings.tsx filterSettings does the hiding; this is the matching, with no screen in it.
import type { Screen } from '../ui/nav';

/** Groups of words that find each other. Lower case; a phrase counts as a whole. */
export const SAME: string[][] = [
  ['update', 'upgrade', 'version', 'new version', 'latest', 'apk', 'f-droid', 'fdroid', 'obtainium', 'github', 'install'],
  ['online', 'internet', 'web', 'website', 'delivery', 'click and collect', 'online only', 'online-only'],
  ['special', 'sale', 'deal', 'discount', 'half price', 'bargain', 'offer', 'promotion'],
  ['shop', 'store', 'supermarket', 'branch', 'coles', 'woolworths', 'woolies', 'aldi', 'costco', 'iga'],
  ['notification', 'notify', 'alert', 'reminder', 'remind', 'tell me', 'bell', 'ping', 'sound'],
  ['colour', 'color', 'theme', 'dark', 'light', 'appearance', 'look', 'night mode', 'dark mode', 'make it yours', 'personalise', 'personalize', 'customise', 'customize'],
  ['backup', 'back up', 'export', 'restore', 'import', 'transfer', 'new phone', 'move', 'copy', 'save'],
  ['sync', 'share', 'household', 'family', 'partner', 'other phone', 'pair', 'join', 'resync', 'server'],
  ['delete', 'erase', 'remove', 'wipe', 'reset', 'clear', 'start again', 'factory'],
  ['card', 'loyalty', 'flybuys', 'everyday rewards', 'rewards', 'member', 'gift card', 'voucher'],
  ['price', 'cost', 'price check', 'refresh', 'check now'],
  ['list', 'shopping list', 'tick', 'ticked', 'checked', 'crossed off'],
  ['text', 'font', 'size', 'bigger', 'larger', 'accessibility', 'vision', 'contrast', 'read'],
  ['animation', 'motion', 'movement', 'effects', 'confetti'],
  ['name', 'called', 'greeting', 'what to call'],
  ['privacy', 'tracking', 'policy', 'terms', 'legal', 'fine print', 'disclaimer'],
  ['beta', 'testing', 'experimental', 'extra shops', 'extras', 'custom tab', 'custom', 'bunnings', 'chemist', 'bottle shop', 'baby', 'pets', 'other shops'],
  ['receipt', 'docket', 'spending', 'spend', 'spent', 'budget'],
  ['widget', 'home screen'],
  ['inventory', 'stock', 'how much', 'at home', 'running low'],
  ['barcode', 'scan', 'scanner', 'camera', 'permission'],
  ['recall', 'safety', 'food recall'],
  ['automatic', 'auto', 'background', 'schedule', 'time', 'battery', 'overnight'],
  ['feedback', 'bug', 'report', 'contact', 'problem', 'issue'],
  ['help', 'guide', 'tour', 'how to', 'tutorial', 'tips', 'explain'],
  ['home assistant', 'smart home', 'ha'],
  ['catalogue', 'catalog', 'flyer'],
  ['expiry', 'expire', 'expired', 'runs out', 'use by'],
  ['password', 'passphrase', 'lock', 'pin', 'sign in', 'login', 'log in', 'account'],
];

const norm = (s: string) => s.toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ').trim();
/** A word without its plural or -ing ending ("specials" → "special", "sharing" → "shar"), for comparing. */
export function stem(w: string): string {
  if (w.length > 5 && w.endsWith('ing')) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith('ies')) return `${w.slice(0, -3)}y`;
  if (w.length > 3 && w.endsWith('es') && !w.endsWith('ses')) return w.slice(0, -1);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

/** The words that mean the same as a typed word (not the word itself), with their stems. */
export function alternatives(word: string): string[] {
  const w = norm(word);
  if (!w) return [];
  const out = new Set<string>();
  for (const group of SAME) if (group.some((g) => g === w || stem(g) === stem(w))) for (const g of group) out.add(g).add(stem(g));
  out.delete(w);
  out.delete(stem(w));
  return [...out];
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/**
 * Is a word that means the same in the text? At the start of a word, so "pin" isn't found in
 * "shopping"; a short one (under 4 letters: "ha", "pin") only as a whole word, so "ha" isn't found
 * in "have".
 */
const hasWord = (text: string, alt: string) => new RegExp(`(^|[^a-z0-9])${esc(alt)}${alt.length < 4 ? '(?![a-z0-9])' : ''}`).test(text);
/** What was typed is found anywhere (as it always was: "colo" finds "colours"), or by a word that means the same. */
const found = (text: string, w: string) => text.includes(w) || text.includes(stem(w)) || alternatives(w).some((a) => hasWord(text, a));

/**
 * Does this text answer what was typed? Every word typed has to be found, as itself or as a word
 * that means the same. A phrase from SAME typed whole ("gift card", "new phone") counts as one word.
 */
export function matchesSearch(text: string, typed: string): boolean {
  const t = norm(text);
  let q = norm(typed);
  if (!q) return true;
  const needs: string[] = [];
  for (const group of SAME)
    for (const phrase of group)
      if (phrase.includes(' ') && q.includes(phrase)) {
        needs.push(phrase);
        q = q.replace(phrase, ' ');
      }
  for (const w of q.split(/\s+/).filter(Boolean)) needs.push(w);
  return needs.every((w) => found(t, w));
}

/** A setting that lives outside the Settings pages, as a row the search shows. */
export interface Elsewhere {
  id: string;
  title: string;
  /** Where it is, in words. */
  sub: string;
  /** Extra words that find it. */
  words: string;
  /** The screen that has it (or the tab, for the list). */
  go: Screen | { tab: 'list' };
  /** Only shown when this is true of the settings. */
  when?: 'beta' | 'noBeta' | 'household';
}

export const ELSEWHERE: Elsewhere[] = [
  { id: 'weeklyItems', title: 'Add every week', sub: 'On an item’s page in your pantry: Put it on my shopping list, Every week. What’s set is at the bottom of your shopping list.', words: 'weekly every week regular staples repeat recurring automatically milk bread each shop fortnightly', go: { tab: 'list' } },
  { id: 'waitSpecial', title: 'Add when it’s on special', sub: 'On an item’s page in your pantry: Put it on my shopping list, When it’s on special. What’s waiting is at the bottom of your shopping list.', words: 'wait for a special sale add later automatically when on sale not yet remind me buy when cheaper', go: { tab: 'list' } },
  { id: 'online', title: 'Online-only specials', sub: 'Each shop has its own switch: open Supermarkets, tap Woolworths or Coles, then Show online-only specials. Off unless you turn it on.', words: 'online only internet delivery specials sale woolworths coles in store shelf price', go: { name: 'stores', section: 'pantry' } },
  { id: 'branch', title: 'Your branch of each shop', sub: 'Open Supermarkets and tap a shop to pick your branch, a second branch, and sign in for member prices.', words: 'my store location suburb postcode nearest local branch second sign in account member prices stock', go: { name: 'stores', section: 'pantry' } },
  { id: 'ticked', title: 'Clear ticked items after 24 hours', sub: 'On the shopping list: the sliders button, then View options.', words: 'shopping list ticked tick checked auto clear automatically remove done bought got it day', go: { tab: 'list' } },
  { id: 'listview', title: 'How the shopping list looks', sub: 'On the shopping list: the sliders button, then View options (pictures, grouping, cheapest shop).', words: 'shopping list view options pictures images group by shop aisle sort order compare cheapest', go: { tab: 'list' } },
  { id: 'resync', title: 'What this phone shares (Resync)', sub: 'Start or stop sharing Bottle shop, Chemist, receipts or loyalty cards, and compare everything again.', words: 'resync share sharing stop household family out of step not syncing missing compare loyalty cards receipts bottle shop chemist', go: { name: 'resync' }, when: 'household' },
  { id: 'gift', title: 'Share gift cards with the household', sub: 'In Resync, under Loyalty cards. Off unless you turn it on.', words: 'gift card cards share sharing household family voucher balance pin', go: { name: 'resync' }, when: 'household' },
  { id: 'cardexpiry', title: 'Card expiry dates and reminders', sub: 'On the Cards screen: tap a card, then Expiry date. Restock reminds you a month before.', words: 'card cards expiry expire expired runs out reminder loyalty gift date', go: { name: 'cards' } },
  { id: 'cardsfile', title: 'Move your cards to another phone', sub: 'Settings → Your data → Backups → Move your cards: a private, locked file of your loyalty and gift cards.', words: 'cards file move transfer new phone save open loyalty gift passphrase', go: { name: 'settings', page: 'backups' } },
  { id: 'custom', title: 'Custom tabs and other shops', sub: 'Bottle shop, chemist, baby, pets, Costco, IGA and shops you add are extras that are still being tested. Turn on Extra shops and tabs in Advanced.', words: 'custom tab tabs create bunnings automotive tools baby pets chemist bottle shop keg pharmacy costco iga other shops add a shop own shop website', go: { name: 'settings', page: 'advanced' }, when: 'noBeta' },
  { id: 'catalogue', title: 'This week’s catalogues and your specials', sub: 'Home → Your specials, or More → Catalogues.', words: 'catalogue catalog specials this week flyer browse on sale', go: { name: 'catalogues' } },
];

/** The rows to show for what was typed. */
export function elsewhereFor(typed: string, is: { beta: boolean; household: boolean; /** 0.20.3: a store's copy: nothing about the extras */ store?: boolean }): Elsewhere[] {
  if (!norm(typed)) return [];
  return ELSEWHERE.filter((e) => (e.when === 'beta' ? is.beta : e.when === 'noBeta' ? !is.beta && !is.store : e.when === 'household' ? is.household : true)).filter((e) => matchesSearch(`${e.title} ${e.sub} ${e.words}`, typed));
}
