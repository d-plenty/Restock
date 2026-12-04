import { sha256 } from '@noble/hashes/sha2';
import { candidates, lineSummary, matchKey, parseLine, type NamedItem } from './haMatch';

// 0.9.3: the shopping list both ways with a Home Assistant to-do list. Nothing here touches the
// phone or the database directly: the requests go through a Transport (on the phone, Java's
// RestockNative.haRequest, which adds the token; in tests, anything) and Restock's side through a
// Store (homeAssistant.ts), so all of it can be tested on a computer against a pretend Home Assistant.
//
// How the two lists stay the same: a three-way merge. After each round Restock keeps, for every
// line it has paired with an item in Home Assistant, what both sides looked like then (the
// snapshot). Next round, whichever side changed since the snapshot wins; if both did, Restock does.
// - New on one side: added to the other. Lines still to buy only: ticked-off ones stay where they are.
// - Ticked in Restock ↔ completed in Home Assistant.
// - Removed on one side: removed on the other, if it hasn't changed there since. If it has, it stays.
// - Renamed in Home Assistant: a plain line takes the new words. A line linked to a pantry item
//   keeps the item's name (a new number, "3 × Milk", is taken).
// - Lines nobody has paired yet (the first time, or after a round that stopped part-way) are paired
//   by their words first, so "milk" on both lists stays one "milk", and nothing is ever added twice.
// - The safety catch: Home Assistant answering with an empty list while Restock has lines paired
//   with it (Home Assistant starting up, or a cloud to-do list not loaded yet) changes nothing that
//   round: no deletes, no adds, and what both sides looked like stays as it was. Only a second look
//   at least 2 minutes later that still finds it empty clears the paired lines (it really was
//   emptied); if the items come back, it carries on as usual. Something added on either side
//   meanwhile waits for that round, so it can't be added twice, and the next round always ends the
//   hold one way or the other.
// - 0.9.4: a line made from Home Assistant's item has an id made from the list and the item
//   (haLineId), so two runners (a phone and the server, or two phones before ha:phone settled) make
//   the same line, and the second one's add finds it there and pairs with it instead of doubling.
// - 0.9.5: Home Assistant's list is the grocery list and the General list together (onHaList). Something
//   new there goes on the list of the item it matches: the pantry's first, then Keg's, then Health's
//   (haListFor). Matching nothing at all, it goes on General. Such a line made on Keg or Health stays
//   paired (its id starts "ha-"), so ticks and removes still go both ways.

/** A to-do item in Home Assistant. */
export interface HaItem {
  uid: string;
  summary: string;
  status: 'needs_action' | 'completed';
}

/** What Restock asks of Home Assistant's list. */
export interface HaApi {
  items(): Promise<HaItem[]>;
  add(summary: string): Promise<void>;
  update(uid: string, patch: { rename?: string; status?: HaItem['status'] }): Promise<void>;
  remove(uids: string[]): Promise<void>;
}

/** One request to Home Assistant. `path` starts with /api/. Rejects when it can't be reached at all (in words). */
export type Transport = (method: 'GET' | 'POST', path: string, body?: unknown) => Promise<{ status: number; text: string }>;

/**
 * 0.9.4: the id of a line made from Home Assistant's item `uid` on the list `entity`:
 * "ha-" + the first 24 hex characters of sha256("restock-ha-v1\n" + entity + "\n" + uid) (UTF-8).
 * HaSync.java makes the same (tools/sync-test/vectors-v3.json).
 */
export function haLineId(entity: string, uid: string): string {
  const h = sha256(new TextEncoder().encode(`restock-ha-v1\n${entity}\n${uid}`));
  return 'ha-' + Array.from(h.subarray(0, 12), (x) => x.toString(16).padStart(2, '0')).join('');
}

/** Home Assistant has to be at least this new: the REST API answers todo.get_items (?return_response) from then. */
export const MIN_HA_VERSION = '2024.8';

/** A problem talking to Home Assistant, in words for the person. `auth`: the token was turned down. */
export class HaError extends Error {
  constructor(
    message: string,
    readonly auth = false,
  ) {
    super(message);
    this.name = 'HaError';
  }
}

export const TOKEN_REFUSED =
  "Home Assistant didn't accept the token. Make a new long-lived access token in Home Assistant (your profile → Security), then paste it in here with Change.";

/** Words for an answer that wasn't a yes. */
export function haProblem(status: number, text: string, doing: string, entity?: string): HaError {
  const said = text.length > 300 ? text.slice(0, 300) : text;
  if (status === 401) return new HaError(TOKEN_REFUSED, true);
  if (status === 403)
    return new HaError(
      "Home Assistant turned Restock away. If a wrong token was tried a few times, Home Assistant may have blocked this phone: check its notifications, then try again.",
      true,
    );
  if (status === 404) return new HaError("That address doesn't look like Home Assistant. Check it's the one you open Home Assistant with, like http://homeassistant.local:8123.");
  if (status === 400 && /return_response|responses/i.test(said))
    return new HaError(`Restock needs Home Assistant ${MIN_HA_VERSION} or newer for the shopping list. Update Home Assistant, then try again.`);
  // An item taken off or changed in Home Assistant while Restock was syncing (not the list itself).
  if (status === 400 && /unable to find|item_not_found/i.test(said))
    return new HaError('Something on the list changed in Home Assistant while Restock was syncing. Restock will try again in a minute.');
  if (status === 400 && entity) return new HaError(`Home Assistant couldn't find the list ${entity}. Pick the list again below.`);
  if (status >= 300 && status < 400) return new HaError('Home Assistant sent Restock somewhere else. Check the address (maybe it needs https://).');
  if (status >= 500) return new HaError(`Home Assistant had a problem (${status}). Restock will try again in a minute.`);
  return new HaError(`Home Assistant answered ${status} when Restock tried to ${doing}.`);
}

function json<T>(r: { status: number; text: string }, doing: string, entity?: string): T {
  if (r.status < 200 || r.status >= 300) throw haProblem(r.status, r.text, doing, entity);
  try {
    return JSON.parse(r.text) as T;
  } catch {
    throw new HaError("That address answered, but not like Home Assistant does. Check it's the address you open Home Assistant with.");
  }
}

/** The to-do list `entity` through Home Assistant's REST API (todo.get_items, add_item, update_item, remove_item). */
export function restApi(t: Transport, entity: string): HaApi {
  const call = async (service: string, body: Record<string, unknown>, doing: string) => {
    const r = await t('POST', `/api/services/todo/${service}`, { entity_id: entity, ...body });
    if (r.status < 200 || r.status >= 300) throw haProblem(r.status, r.text, doing, entity);
  };
  return {
    async items() {
      const r = await t('POST', '/api/services/todo/get_items?return_response', { entity_id: entity });
      const out = json<{ service_response?: Record<string, { items?: unknown[] }> }>(r, 'read the list', entity);
      const raw = out?.service_response?.[entity]?.items;
      if (!Array.isArray(raw)) throw new HaError(`Home Assistant didn't send the list ${entity}. Pick the list again below.`);
      return raw
        .filter((i): i is Record<string, unknown> => !!i && typeof i === 'object')
        .filter((i) => typeof i.uid === 'string' && typeof i.summary === 'string')
        .map((i) => ({ uid: i.uid as string, summary: i.summary as string, status: i.status === 'completed' ? 'completed' : 'needs_action' }));
    },
    add: (summary) => call('add_item', { item: summary }, 'add to the list'),
    update: (uid, patch) => call('update_item', { item: uid, ...patch }, 'change the list'),
    remove: (uids) => call('remove_item', { item: uids }, 'take something off the list'),
  };
}

/** Home Assistant's version ("2024.8.1") and its to-do lists, for Test connection and the list picker. */
export async function haLists(t: Transport): Promise<{ version?: string; lists: { id: string; name: string }[] }> {
  const config = json<{ version?: unknown }>(await t('GET', '/api/config'), 'connect');
  const states = json<unknown[]>(await t('GET', '/api/states'), 'see the lists');
  const lists = (Array.isArray(states) ? states : [])
    .filter((s): s is { entity_id: string; attributes?: { friendly_name?: unknown } } => !!s && typeof (s as { entity_id?: unknown }).entity_id === 'string')
    .filter((s) => s.entity_id.startsWith('todo.'))
    .map((s) => ({ id: s.entity_id, name: typeof s.attributes?.friendly_name === 'string' ? s.attributes.friendly_name : s.entity_id }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return { version: typeof config.version === 'string' ? config.version : undefined, lists };
}

/** True for a version older than MIN_HA_VERSION ("2024.7.4"); false when it can't tell. */
export function tooOld(version: string | undefined): boolean {
  const m = version?.match(/^(\d{4})\.(\d{1,2})/);
  if (!m) return false;
  const [y, mo] = MIN_HA_VERSION.split('.').map(Number);
  return Number(m[1]) < y || (Number(m[1]) === y && Number(m[2]) < mo);
}

// ---------- the merge ----------

/** One side as it was at the last round: the words Home Assistant shows, and ticked or not. */
interface Side {
  s: string;
  c: boolean;
}

/** A Restock line and the Home Assistant item it's paired with, and what both looked like last round. */
export interface HaPair {
  id: string;
  uid: string;
  r: Side;
  h: Side;
}

/** Kept on the Home Assistant phone only (never synced or backed up). */
export interface HaState {
  pairs: HaPair[];
  /**
   * Lines that showed "Pick my milk" on this phone only (0.9.3 test builds; still honoured). Lines
   * made from Home Assistant's list now say so in their id, for every phone (listPicks.ts).
   */
  pick: string[];
  /** When Home Assistant's list was first seen empty while lines were paired with it (ms): the safety catch. */
  emptySince?: number;
  /** The last look that still found it empty (ms): the two looks must be close together. */
  emptyLast?: number;
}

/** How long the safety catch waits before an empty Home Assistant list clears the paired lines. */
export const EMPTY_HOLD_MS = 2 * 60_000;
/**
 * Looks further apart than this don't confirm each other: an empty list seen before Restock was
 * closed and again hours later (Home Assistant restarting both times) starts the wait afresh.
 */
export const EMPTY_GAP_MS = 30 * 60_000;

export const emptyState = (): HaState => ({ pairs: [], pick: [] });

/** The lists a line can be on (shops.ts ListSection). 1.0.2: any tab, for a list paired with one. */
export type HaListSection = 'pantry' | 'keg' | 'pharmacy' | 'baby' | 'pets' | 'c1' | 'c2' | 'c3' | 'c4' | 'c5' | 'c6' | 'general';

/**
 * 1.0.2: which of Restock's lines go with one Home Assistant list. The first list (the one there's
 * always been) is sorted by Restock: no `tab`, and what's new on it goes to the tab it matches
 * (`skip`: tabs paired with other lists are left out), or General. A list paired with a tab (`tab`)
 * is only that tab's list: its lines, and new things matched to its items or added to it unlinked.
 */
export interface HaScope {
  entity: string;
  tab?: string;
  skip?: string[];
  /** One of the other lists (its pairing is kept on its own), not the first. */
  more?: boolean;
}
/** 1.0.2: another Home Assistant list, paired with a Restock tab. */
export interface HaMore {
  entity: string;
  tab: string;
}
/** The tabs a Home Assistant list can be paired with (shops.ts Section). */
export const HA_TABS = /^(pantry|keg|pharmacy|baby|pets|c[1-6])$/;
const HA_ENTITY = /^todo\.[a-z0-9_]{1,100}$/;
/** At most this many lists besides the first. */
export const HA_MORE_MAX = 6;

/**
 * 1.0.2: the other lists as saved, checked: a to-do list and a tab each, none twice, not the first
 * list or its tab. Anything else is left out.
 */
export function cleanMore(raw: unknown, first: { entity: string; tab?: string }): HaMore[] {
  if (!Array.isArray(raw)) return [];
  const out: HaMore[] = [];
  for (const m of raw) {
    if (!m || typeof m !== 'object') continue;
    const { entity, tab } = m as Record<string, unknown>;
    if (typeof entity !== 'string' || !HA_ENTITY.test(entity) || typeof tab !== 'string' || !HA_TABS.test(tab)) continue;
    if (entity === first.entity || tab === first.tab) continue;
    if (out.some((o) => o.entity === entity || o.tab === tab)) continue;
    out.push({ entity, tab });
    if (out.length >= HA_MORE_MAX) break;
  }
  return out;
}

/** 1.0.2: the first list's tab as saved: a tab, or undefined (sorted by Restock, as before). */
export const cleanTab = (raw: unknown): string | undefined => (typeof raw === 'string' && HA_TABS.test(raw) ? raw : undefined);

/** 1.0.2: every list to sync, the first one first. */
export function haScopes(c: { entity: string; tab?: string; more?: HaMore[] }): HaScope[] {
  const more = c.more ?? [];
  const first: HaScope = c.tab ? { entity: c.entity, tab: c.tab } : { entity: c.entity, ...(more.length ? { skip: more.map((m) => m.tab) } : {}) };
  return [first, ...more.map((m) => ({ entity: m.entity, tab: m.tab, more: true }))];
}

/**
 * 1.0.2: whether a line (`list`: where it shows, its item's tab, else its own section) goes with
 * this list. No scope: onHaList, as before.
 */
export function inScope(id: string, list: string | null | undefined, scope?: HaScope): boolean {
  if (scope?.tab) return (list || 'pantry') === scope.tab;
  if (scope?.skip?.length && list && scope.skip.includes(list)) return false;
  return onHaList(id, list);
}

/** A line on Restock's grocery list (the Pantry tab's), or General's. */
export interface Line {
  id: string;
  text: string;
  qty: number;
  checked: boolean;
  groupId?: string;
  /**
   * 0.9.5: the list a new line goes on (addLine), when the round makes one. The stores' own lines
   * may leave it out: the round doesn't use it.
   */
  section?: HaListSection;
}

/** Tabs whose items a voice add is matched to, first to last. */
const MATCH_ORDER = ['pantry', 'keg', 'pharmacy'];
const tabOfItem = (i: NamedItem): HaListSection => (i.section === 'keg' || i.section === 'pharmacy' ? i.section : 'pantry');

/**
 * 0.9.5: whether a line is on Home Assistant's list: one on the grocery list or General (`list`, where
 * it shows: its item's tab, else its own section), or one made from Home Assistant's list (its id
 * starts "ha-"), wherever it went. The stores (homeAssistant.ts, HaSync.java, the server's ha.mjs)
 * each pick their lines with it.
 */
export function onHaList(id: string, list: string | null | undefined): boolean {
  return !list || list === 'pantry' || list === 'general' || id.startsWith('ha-');
}

/**
 * 0.9.5: what a new item in Home Assistant matches (the candidates), and the list it goes on. The
 * matches are kept to the first tab with any (pantry, then Keg, then Health), so "milk" in the
 * pantry and in Keg is the pantry's. None: General.
 */
export function haListFor(found: NamedItem[], scope?: HaScope): { found: NamedItem[]; section: HaListSection } {
  // 1.0.2: a list paired with a tab: only that tab's items, and that tab's list even when none matched.
  if (scope?.tab) return { found: found.filter((i) => (i.section ?? 'pantry') === scope.tab), section: scope.tab as HaListSection };
  for (const t of MATCH_ORDER) {
    if (scope?.skip?.includes(t)) continue;
    const here = found.filter((i) => tabOfItem(i) === t);
    if (here.length) return { found: here, section: t as HaListSection };
  }
  return { found: [], section: 'general' };
}

/** Restock's side. */
export interface Store {
  /** The lines on Home Assistant's list (onHaList): the grocery list's and General's, and ones made from Home Assistant's list. */
  lines(): Promise<Line[]>;
  /** Items to match to, for matching and their names, with their tab (0.9.5: Keg's and Health's too, when those tabs are on). */
  items(): Promise<NamedItem[]>;
  /** Saved "Always use this for …" words (matchKey → item id). */
  aliases(): Promise<Record<string, string>>;
  /**
   * Adds a line (on the list `l.section`, the grocery list when it's left out) and returns its id. 0.9.4: `uid` is the Home Assistant item it's made from: the
   * store gives it the id haLineId(entity, uid), with INSERT OR IGNORE, and returns that id whether
   * it added the line or one was there already (made by another runner and synced here).
   */
  addLine(l: Omit<Line, 'id'>, uid?: string): Promise<string>;
  updateLine(id: string, patch: Partial<Omit<Line, 'id'>>): Promise<void>;
  removeLines(ids: string[]): Promise<void>;
  loadState(): Promise<HaState>;
  saveState(s: HaState): Promise<void>;
}

export interface RoundResult {
  /** Changes that came into Restock, and that went to Home Assistant. */
  came: number;
  went: number;
  /** Home Assistant's list came back empty while lines were paired with it: nothing was changed (the safety catch). */
  held?: boolean;
}

const done = (h: HaItem) => h.status === 'completed';
const sameSide = (a: Side, b: Side) => a.s === b.s && a.c === b.c;

/** What Home Assistant shows for a Restock line: its pantry item's name (or its words), with how many. */
export function summaryOf(l: Line, names: Map<string, string>): string {
  return lineSummary((l.groupId ? names.get(l.groupId) : undefined) ?? l.text, l.qty);
}

/**
 * The key a line or item pairs on by its words: number left out, plurals aside. Words with no
 * letters or numbers at all ("🍌") pair on themselves, so they're never sent again every round.
 */
const pairKey = (text: string) => {
  const p = parseLine(text);
  return p.key || p.name.toLowerCase().replace(/\s+/g, ' ').trim();
};

/**
 * One round: reads Home Assistant's list, brings both lists together, and saves where things are.
 * Throws HaError (or the transport's error) when Home Assistant can't be reached or says no; what
 * was done until then is kept, and the next round carries on from there without doubling anything.
 * `now`: the clock, for the safety catch (ms).
 */
export async function syncRound(api: HaApi, store: Store, now: number = Date.now(), scope?: HaScope): Promise<RoundResult> {
  const items = await api.items();
  const [lines, pantry, aliases, before] = await Promise.all([store.lines(), store.items(), store.aliases(), store.loadState()]);
  // The safety catch: an empty list from Home Assistant while lines on Restock's list are paired with it.
  const onList = new Set(lines.map((l) => l.id));
  if (!items.length && before.pairs.some((p) => onList.has(p.id))) {
    const since = before.emptySince;
    const last = before.emptyLast ?? since;
    // The first time, a clock that went backwards, or the last empty look was long ago: note when,
    // and change nothing.
    if (since === undefined || last === undefined || since > now || last > now || now - last > EMPTY_GAP_MS) {
      await store.saveState({ ...before, emptySince: now, emptyLast: now });
      return { came: 0, went: 0, held: true };
    }
    // Looked at again too soon: still nothing (but remember this look).
    if (now - since < EMPTY_HOLD_MS) {
      await store.saveState({ ...before, emptyLast: now });
      return { came: 0, went: 0, held: true };
    }
    // Still empty 2 minutes or more later: it was emptied. The round below clears the paired lines
    // (those unchanged here since), and the save at the end forgets when it was first seen.
  }
  const names = new Map(pantry.map((g) => [g.id, g.name]));
  const byId = new Map(lines.map((l) => [l.id, l]));
  const byUid = new Map(items.map((h) => [h.uid, h]));
  const state: HaState = { pairs: [], pick: [...before.pick] };
  const out: RoundResult = { came: 0, went: 0 };
  const pairedIds = new Set<string>();
  const pairedUids = new Set<string>();
  const keep = (p: HaPair) => {
    state.pairs.push(p);
    pairedIds.add(p.id);
    pairedUids.add(p.uid);
  };
  // Pairs not looked at yet stay as they were, so a round that stops part-way loses nothing.
  let rest = [...before.pairs];
  const save = async () => {
    const seen = new Set(state.pairs.map((p) => p.id));
    const pairs = [...state.pairs, ...rest.filter((p) => !seen.has(p.id) && !pairedUids.has(p.uid))];
    const live = new Set((await store.lines()).filter((l) => !l.groupId).map((l) => l.id));
    await store.saveState({ pairs, pick: [...new Set(state.pick)].filter((id) => live.has(id)) });
  };

  try {
    // 1. Lines paired before.
    while (rest.length) {
      const p = rest[0];
      const r = byId.get(p.id);
      const h = byUid.get(p.uid);
      if (!r && !h) {
        rest = rest.slice(1);
        continue;
      }
      if (!r) {
        // Gone from Restock. Off Home Assistant's list too, unless it changed there since.
        if (sameSide({ s: h!.summary, c: done(h!) }, p.h)) {
          await api.remove([h!.uid]);
          // Gone from Home Assistant now too: not something new there to bring back onto Restock's list.
          byUid.delete(h!.uid);
          out.went++;
        }
        rest = rest.slice(1);
        continue;
      }
      if (!h) {
        // Gone from Home Assistant. Off Restock's list too, unless it changed here since.
        if (sameSide({ s: summaryOf(r, names), c: r.checked }, p.r)) {
          await store.removeLines([r.id]);
          byId.delete(r.id);
          out.came++;
        }
        rest = rest.slice(1);
        continue;
      }
      const rs: Side = { s: summaryOf(r, names), c: r.checked };
      const hs: Side = { s: h.summary, c: done(h) };
      // Ticks.
      const rTick = rs.c !== p.r.c;
      const hTick = hs.c !== p.h.c;
      if (hTick && !rTick && hs.c !== rs.c) {
        await store.updateLine(r.id, { checked: hs.c });
        r.checked = rs.c = hs.c;
        out.came++;
      } else if (rs.c !== hs.c) {
        await api.update(h.uid, { status: rs.c ? 'completed' : 'needs_action' });
        hs.c = rs.c;
        out.went++;
      }
      // Words.
      const rText = rs.s !== p.r.s;
      const hText = hs.s !== p.h.s;
      if (hText && !rText) {
        const said = parseLine(hs.s);
        const item = r.groupId ? names.get(r.groupId) : undefined;
        if (!r.groupId || item === undefined) {
          if (said.name !== r.text || said.qty !== r.qty) {
            await store.updateLine(r.id, { text: said.name, qty: said.qty });
            r.text = said.name;
            r.qty = said.qty;
            out.came++;
          }
          rs.s = summaryOf(r, names);
        } else if (said.key === matchKey(item)) {
          if (said.qty !== r.qty) {
            await store.updateLine(r.id, { qty: said.qty });
            r.qty = said.qty;
            out.came++;
          }
          rs.s = summaryOf(r, names);
        } else {
          // Linked to a pantry item: it keeps the item's name.
          await api.update(h.uid, { rename: rs.s });
          hs.s = rs.s;
          out.went++;
        }
      } else if (rText && rs.s !== hs.s) {
        await api.update(h.uid, { rename: rs.s });
        hs.s = rs.s;
        out.went++;
      }
      keep({ id: r.id, uid: h.uid, r: rs, h: hs });
      rest = rest.slice(1);
    }

    // 2. Lines nobody has paired: pair the same words first (open with open, ticked with ticked first).
    const looseItems = () => items.filter((h) => !pairedUids.has(h.uid) && byUid.has(h.uid));
    const looseLines = () => [...byId.values()].filter((l) => !pairedIds.has(l.id));
    const pairUp = async (h: HaItem, r: Line) => {
      const rs: Side = { s: summaryOf(r, names), c: r.checked };
      const hs: Side = { s: h.summary, c: done(h) };
      if (rs.c !== hs.c) {
        // Still to buy on either side: still to buy on both.
        if (rs.c) {
          await store.updateLine(r.id, { checked: false });
          r.checked = rs.c = false;
          out.came++;
        } else {
          await api.update(h.uid, { status: 'needs_action' });
          hs.c = false;
          out.went++;
        }
      }
      keep({ id: r.id, uid: h.uid, r: rs, h: hs });
    };
    const byWords = async () => {
      for (const sameTick of [true, false]) {
        for (const h of looseItems()) {
          const k = pairKey(h.summary);
          if (!k) continue;
          const r = looseLines().find((l) => pairKey(summaryOf(l, names)) === k && (!sameTick || l.checked === done(h)));
          if (r) await pairUp(h, r);
        }
      }
    };
    await byWords();

    // 3. New in Home Assistant (still to buy): onto Restock's list, linked to a pantry item if it's clearly one.
    // 0.9.5: or to a Keg or Health item; on the list of the tab it matched, and General when nothing did.
    for (const h of looseItems()) {
      if (done(h) || !h.summary.trim()) continue;
      const said = parseLine(h.summary);
      // 1.0.2: a list paired with a tab is matched to that tab's items only.
      const pool = scope?.tab ? pantry.filter((i) => (i.section ?? 'pantry') === scope.tab) : pantry;
      const { found, section } = haListFor(candidates(h.summary, pool, aliases), scope);
      const one = found.length === 1 ? found[0] : undefined;
      // "2 Minute Noodles" is an item, not two of "Minute Noodles".
      const whole = one && matchKey(one.name) === matchKey(h.summary);
      const line: Omit<Line, 'id'> = one
        ? { text: one.name, qty: whole ? 1 : said.qty, checked: false, groupId: one.id, section }
        : { text: said.name, qty: said.qty, checked: false, section };
      let id = await store.addLine(line, h.uid);
      // 0.9.4: its line was there already (another runner made it from the same item): pair with that.
      const there = byId.get(id);
      if (there && !pairedIds.has(id)) {
        await pairUp(h, there);
        continue;
      }
      // Taken by a line already paired with another item (paired by its words): a line of its own.
      if (there) id = await store.addLine(line);
      const added: Line = { id, ...line };
      byId.set(id, added);
      keep({ id, uid: h.uid, r: { s: summaryOf(added, names), c: false }, h: { s: h.summary, c: false } });
      out.came++;
    }

    // 4. New in Restock (still to buy): onto Home Assistant's list. Its new item is paired by its words afterwards.
    const sent: Line[] = [];
    for (const l of looseLines()) {
      if (l.checked || !summaryOf(l, names).trim()) continue;
      await api.add(summaryOf(l, names));
      sent.push(l);
      out.went++;
    }
    if (sent.length) {
      for (const h of await api.items()) {
        if (!byUid.has(h.uid)) {
          byUid.set(h.uid, h);
          items.push(h);
        }
      }
      await byWords();
    }
  } finally {
    await save();
  }
  return out;
}
