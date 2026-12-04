import type { ListEntry, ListSection } from '../types';
import type { Recommendation } from './verdict';

// 1.0.0: searching on Home (and in the shopping list's add box) looks at your own things first: the
// items in your pantry (every tab that's on) and what's on your shopping lists, by their names and
// the names of the products under them ("raisin" finds the Raisin Toast item, Café Style Raisin Loaf
// and all). Only then the shops, when you ask. As you type, on the phone; nothing is sent anywhere.

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9 ]/g, ' ');

/** The words typed, as searched (one-letter words are left out, as the list's search did). */
export const searchWords = (typed: string): string[] => norm(typed).split(/\s+/).filter((w) => w.length > 1);

const hit = (hay: string, words: string[], typed: string) => {
  const h = norm(hay);
  return words.length ? words.every((w) => h.includes(w)) : !!typed.trim() && h.includes(norm(typed).trim());
};

export interface ListHit {
  entry: ListEntry;
  rec?: Recommendation;
  /** Which list it's on. */
  section: ListSection;
}

export interface OwnFound {
  pantry: Recommendation[];
  lists: ListHit[];
}

/** Your own things that match what's typed: pantry items first (names starting with it first), then list lines. */
export function ownSearch(typed: string, recs: Recommendation[], entries: ListEntry[], max = 8): OwnFound {
  const words = searchWords(typed);
  const t = norm(typed).trim();
  if (!t) return { pantry: [], lists: [] };
  const byId = new Map(recs.map((r) => [r.group.id, r]));
  const starts = (name: string) => Number(!norm(name).trim().startsWith(t));
  const pantry = recs
    .filter((r) => hit(`${r.group.name} ${r.options.map((o) => o.product.name).join(' ')}`, words, typed))
    .sort((a, b) => starts(a.group.name) - starts(b.group.name) || a.group.name.localeCompare(b.group.name))
    .slice(0, max);
  const lists = entries
    .filter((e) => !e.checked)
    .map((e): ListHit => {
      const rec = e.groupId ? byId.get(e.groupId) : undefined;
      return { entry: e, rec, section: (rec ? (rec.group.section ?? 'pantry') : (e.section ?? 'pantry')) as ListSection };
    })
    .filter((x) => hit(`${x.rec?.group.name ?? ''} ${x.entry.text} ${x.entry.product?.name ?? ''}`, words, typed))
    .sort((a, b) => starts(a.rec?.group.name ?? a.entry.text) - starts(b.rec?.group.name ?? b.entry.text) || (a.rec?.group.name ?? a.entry.text).localeCompare(b.rec?.group.name ?? b.entry.text))
    .slice(0, max);
  return { pantry, lists };
}
