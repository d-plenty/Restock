// 0.20.3: "Add when it's on special". Something in your pantry you want, but not until it's on sale:
// tap that on its page (in place of Add to shopping list) and Restock waits. When a price check
// finds it on special at one of your shops, it goes on your shopping list by itself and you're
// told. That's the wish done: it isn't added again at the next special unless you ask again.
//
// Shared with your household (0.20.3): each waiting item is a row of the household's settings,
// `wait:<item id>` → { at } (household_settings: rows a version doesn't know come across untouched,
// so phones, the server and older versions carry it without knowing it, as they do a shared
// shopping trip). Anyone in the household can ask or stop, and whichever phone's price check finds
// the special puts it on the list; the line has an id made from the item and when it was asked, so
// two phones finding it at once make one line. A phone that isn't in a household keeps them in its
// own kv (`waitForSpecial`), and they move to the household's rows when it joins one. Sharing has a
// switch of its own (Household sync → Resync, settings.shareWaiting), on unless turned off: off, this phone
// waits on its own again and takes no notice of the household's rows.
// Looked at after every price check here, and when Restock opens or comes back (the Android
// background check saves prices while the app is closed).
import { addListEntry, allListEntries, nowIso, refresh } from './db';
import { autoShared, setAutoSharing, sharedIds } from './sharedIds';
import { buzz } from './listActions';
import { loadRecommendations } from './recs';
import type { Option, Recommendation } from './verdict';
import { chainName } from '../shops';
import type { Group } from '../types';

const KV = 'waitForSpecial';
export const WAIT_PREFIX = 'wait:';
const store = sharedIds(WAIT_PREFIX, KV);
const read = store.read;
const stop = store.stop;

/** Is the wait the household's on this phone (lib/sharedIds.ts)? */
export const waitShared = autoShared;
/** Household sync → Resync: share what Restock adds by itself with the household, or not (lib/sharedIds.ts). */
export const setWaitSharing = setAutoSharing;

/** The pantry items waiting for a special (their ids). */
export async function waitingForSpecial(): Promise<Set<string>> {
  return new Set(Object.keys(await read()));
}

/** Start or stop waiting for one item (for the whole household, when this phone is in one). */
export const setWaitingForSpecial = (groupId: string, on: boolean): Promise<void> => store.set(groupId, on);

/**
 * The line for an item that was waiting, unless it's on the list already. Its id comes from the item
 * and when it was asked for, so two phones that find the special at the same moment add one line.
 */
async function addWaited(group: Group, asked: string): Promise<boolean> {
  if ((await allListEntries()).some((e) => !e.checked && e.groupId === group.id)) return false;
  const stamp = Date.parse(asked);
  await addListEntry({
    id: `ws-${group.id}-${Number.isNaN(stamp) ? 0 : stamp}`.slice(0, 80),
    text: group.name,
    groupId: group.id,
    categoryId: group.categoryId,
    qty: 1,
    section: group.section ?? 'pantry',
    checked: false,
    createdAt: nowIso(),
  });
  buzz();
  return true;
}

/**
 * The item's special right now, if it has one: one of your products for it (or one you're also happy
 * with) that its shop has on special today, cheapest first. A special that has ended, or a price too
 * old to trust, doesn't count; nor does an online-only special unless that shop's switch is on
 * (those aren't specials at all then: lib/onlineOnly.ts).
 */
export function specialNow(rec: Pick<Recommendation, 'options'>): Option | undefined {
  return rec.options
    .filter((o) => o.stats.current?.isSpecial && !o.verdict.stale && o.price !== undefined)
    .sort((a, b) => (a.unitPrice ?? a.price ?? 0) - (b.unitPrice ?? b.price ?? 0))[0];
}

export interface SpecialAdded {
  name: string;
  chain: string;
  price: number;
}

/** "Milo is on special ($6.50 at Coles): added to your shopping list." */
export function addedWords(added: SpecialAdded[]): string {
  if (added.length === 1) {
    const a = added[0];
    return `${a.name} is on special ($${a.price.toFixed(2)} at ${chainName(a.chain)}): added to your shopping list.`;
  }
  return `${added.length} things you were waiting for are on special: added to your shopping list.`;
}

let going: Promise<SpecialAdded[]> | undefined;
/**
 * Puts on the shopping list every waiting item that's on special now, and stops waiting for those.
 * An item that's already on the list, or no longer in the pantry, just stops waiting. Answers what
 * it added. One at a time: a second call while one is going gets the same answer.
 */
export function addSpecialsToList(): Promise<SpecialAdded[]> {
  if (!going)
    going = (async () => {
      const w = await read();
      const ids = Object.keys(w);
      if (!ids.length) return [];
      const recs = new Map((await loadRecommendations()).map((r) => [r.group.id, r]));
      const added: SpecialAdded[] = [];
      const done: string[] = [];
      for (const id of ids) {
        const rec = recs.get(id);
        if (!rec) {
          done.push(id);
          continue;
        }
        const o = specialNow(rec);
        if (!o) continue;
        if (await addWaited(rec.group, w[id])) added.push({ name: rec.group.name, chain: o.product.chain, price: o.price! });
        done.push(id);
      }
      if (done.length) {
        await stop(done);
        refresh();
      }
      return added;
    })().finally(() => (going = undefined));
  return going;
}

// The app says so (a notification, or a message on screen) when something was added.
let tell: ((added: SpecialAdded[]) => void) | undefined;
export const onSpecialsAdded = (fn: ((added: SpecialAdded[]) => void) | undefined) => void (tell = fn);
/** addSpecialsToList, and the person told. Never throws (price checks and app start call it in passing). */
export async function specialsToListNow(): Promise<void> {
  try {
    const added = await addSpecialsToList();
    if (added.length) tell?.(added);
  } catch (e) {
    console.error('wait for special', e);
  }
}
