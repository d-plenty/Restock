// 0.20.2: gift cards shared with the household, for a phone that turns it on (off unless you do).
// Loyalty cards are shared unless turned off; gift cards hold money, so most households won't.
//
// How they travel: beside the loyalty cards, as rows of the same `cards` table with the id
// "gift:<card id>" and program "gift", the whole card (number, PIN, balance) as JSON in the row's
// `number`. That's the one column every sync path already treats as secret: a Restock server never
// keeps it (engine stripCard, SERVER_LEAVES_OUT), and it only goes between phones that share cards.
// So nothing about sync, the server or older versions has to change, and gift sharing needs loyalty
// cards shared too. This phone's own gift cards stay in gift_cards as before; mirrorGiftCards keeps
// the two in step, the newer copy of a card winning:
// - a card here that isn't a row yet is written as one (shared for the first time);
// - a row that isn't here is taken in (someone else's card);
// - a card that was shared and whose row has gone was deleted by someone: it goes here too.
// Photos of a card and its reminder stay on the phone that has them. A phone with sharing off never
// writes a row and never shows one. Turning it on adds this phone's cards to the household's (they
// aren't loyalty programs with one right copy: each card is its own); turning it off stops, and asks
// whether the others' cards stay on this phone.
//
// A phone on a version before 0.20.2 that shares cards shows these rows as odd loyalty cards
// ("Gift card: Myer"): every phone in the household should be on 0.20.2 before this is turned on.
import { getKV, getSettings, putKV, queryRows, runOps, updateSettings } from './db';
import { cleanGiftCard } from './giftCards';
import type { GiftCard } from '../types';

export const GIFT_ROW = 'gift:';
export const GIFT_PROGRAM = 'gift';
/** Every query for loyalty cards leaves the gift rows out. */
export const NOT_GIFT_ROWS = "id NOT LIKE 'gift:%'";
/** The gift card ids this phone knows to be shared (kv): how a row that's gone is told from a card not shared yet. */
const SEEN = 'giftShared';

/** A gift card as it goes to the household: everything but what's this phone's own (its photos, its reminder). */
export function giftRowValue(g: GiftCard): string {
  const { photoFront: _f, photoBack: _b, remindDays: _r, ...card } = g;
  return JSON.stringify({ v: 1, card });
}

/** A row's gift card, or undefined when it isn't one that can be read (damaged, or stripped by a server). */
export function giftFromRow(number: unknown): GiftCard | undefined {
  if (typeof number !== 'string' || !number.startsWith('{')) return undefined;
  try {
    const o = JSON.parse(number) as { card?: unknown };
    const g = cleanGiftCard(o?.card);
    return g ? { ...g, photoFront: undefined, photoBack: undefined, remindDays: undefined } : undefined;
  } catch {
    return undefined;
  }
}

const rowOp = (g: GiftCard) => ({
  sql: 'INSERT OR REPLACE INTO cards (id, program, label, number, created_at, expiry) VALUES (?,?,?,?,?,?)',
  params: [GIFT_ROW + g.id, GIFT_PROGRAM, `Gift card: ${g.name}`.slice(0, 80), giftRowValue(g), g.createdAt, g.expiry ?? null],
});
const localOp = (g: GiftCard) => ({
  sql: 'INSERT OR REPLACE INTO gift_cards (id, data, used_up, created_at, updated_at) VALUES (?,?,?,?,?)',
  params: [g.id, JSON.stringify(g), g.usedUp ? 1 : 0, g.createdAt, g.updatedAt],
});

/** Does this phone share loyalty cards with a household (sync_meta share_cards, in a household)? Gift sharing rides with them. */
export async function cardsAreShared(): Promise<boolean> {
  const [meta, house] = await Promise.all([
    queryRows<{ value: string }>("SELECT value FROM sync_meta WHERE key = 'share_cards'").catch(() => []),
    queryRows<{ n: number }>('SELECT COUNT(*) AS n FROM household').catch(() => [{ n: 0 }]),
  ]);
  return meta[0]?.value === '1' && Number(house[0]?.n) > 0;
}

/** Gift cards are being shared from this phone right now: turned on, and loyalty cards are shared with a household. */
export async function giftSharingOn(): Promise<boolean> {
  return !!(await getSettings()).shareGiftCards && (await cardsAreShared());
}

const localCards = async (): Promise<Map<string, GiftCard>> => {
  const rows = await queryRows<{ data: string }>('SELECT data FROM gift_cards').catch(() => []);
  const out = new Map<string, GiftCard>();
  for (const r of rows) {
    try {
      const g = cleanGiftCard(JSON.parse(r.data));
      if (g) out.set(g.id, g);
    } catch {
      // a damaged row: passed over
    }
  }
  return out;
};
const sharedRows = async (): Promise<Map<string, GiftCard>> => {
  const rows = await queryRows<{ id: string; number: string }>("SELECT id, number FROM cards WHERE id LIKE 'gift:%'").catch(() => []);
  const out = new Map<string, GiftCard>();
  for (const r of rows) {
    const g = giftFromRow(r.number);
    if (g && GIFT_ROW + g.id === r.id) out.set(g.id, g);
  }
  return out;
};

export interface GiftMirror {
  /** Cards of this phone written to the household (new, or changed here). */
  sent: number;
  /** Cards taken in from the household (new here, or changed elsewhere). */
  taken: number;
  /** Cards removed here because someone deleted them. */
  removed: number;
}

/**
 * Brings this phone's gift cards and the household's rows in step (see the top of the file). Does
 * nothing while sharing is off. Run when a gift card changes here, when sync brings changes, and
 * when Restock opens.
 */
export async function mirrorGiftCards(): Promise<GiftMirror> {
  const out: GiftMirror = { sent: 0, taken: 0, removed: 0 };
  if (!(await giftSharingOn())) return out;
  const [local, rows] = await Promise.all([localCards(), sharedRows()]);
  const seen = new Set((await getKV<string[]>(SEEN)) ?? []);
  const toRows: GiftCard[] = [];
  const toLocal: GiftCard[] = [];
  const gone: string[] = [];
  for (const [id, theirs] of rows) {
    const mine = local.get(id);
    if (!mine) toLocal.push(theirs);
    else if (theirs.updatedAt > mine.updatedAt) toLocal.push({ ...theirs, photoFront: mine.photoFront, photoBack: mine.photoBack, remindDays: mine.remindDays });
    else if (mine.updatedAt > theirs.updatedAt) toRows.push(mine);
    else if (giftRowValue(mine) !== giftRowValue(theirs)) {
      // Changed at the very same moment on two phones: both pick the same one (the later in the alphabet), so they settle.
      if (giftRowValue(theirs) > giftRowValue(mine)) toLocal.push({ ...theirs, photoFront: mine.photoFront, photoBack: mine.photoBack, remindDays: mine.remindDays });
      else toRows.push(mine);
    }
    seen.add(id);
  }
  for (const [id, mine] of local) {
    if (rows.has(id)) continue;
    if (seen.has(id)) {
      gone.push(id); // it was shared, and its row has gone: deleted by someone in the household
      seen.delete(id);
    } else {
      toRows.push(mine);
      seen.add(id);
    }
  }
  for (const id of [...seen]) if (!rows.has(id) && !local.has(id) && !toRows.some((g) => g.id === id)) seen.delete(id);
  const ops = [...toRows.map(rowOp), ...toLocal.map(localOp), ...gone.map((id) => ({ sql: 'DELETE FROM gift_cards WHERE id = ?', params: [id] }))];
  if (ops.length) await runOps(ops);
  await putKV(SEEN, [...seen].sort());
  out.sent = toRows.length;
  out.taken = toLocal.length;
  out.removed = gone.length;
  return out;
}

/** mirrorGiftCards, in passing: never throws (sync, saves and start-up call it). */
export async function keepGiftCardsShared(): Promise<void> {
  try {
    await mirrorGiftCards();
  } catch (e) {
    console.error('gift cards', e);
  }
}

/**
 * A gift card deleted on this phone: its row goes too while sharing is on, so it's deleted for the
 * household (as deleting a shared loyalty card is). With sharing off nothing of the household's is touched.
 */
export async function forgetSharedGift(id: string): Promise<void> {
  if (!(await giftSharingOn())) return;
  await runOps([{ sql: 'DELETE FROM cards WHERE id = ?', params: [GIFT_ROW + id] }]);
  const seen = ((await getKV<string[]>(SEEN)) ?? []).filter((x) => x !== id);
  await putKV(SEEN, seen);
}

/** Turning it on: this phone's gift cards join the household's, and theirs come here. */
export async function startSharingGiftCards(): Promise<GiftMirror> {
  if (!(await cardsAreShared())) throw new Error('Share loyalty cards with your household first: gift cards travel with them.');
  await updateSettings({ shareGiftCards: true }, { local: true });
  return mirrorGiftCards();
}

/**
 * Turning it off: this phone stops sending and taking gift cards. The household keeps what was
 * shared. `removeOthers`: the cards that came from other phones leave this one (the ones first
 * shared from here stay); otherwise everything here stays, as this phone's own.
 */
export async function stopSharingGiftCards(removeOthers: boolean): Promise<number> {
  let removed = 0;
  if (removeOthers) {
    const mine = new Set((await getKV<string[]>(MINE)) ?? []);
    const local = await localCards();
    const rows = await sharedRows();
    const go = [...local.keys()].filter((id) => rows.has(id) && !mine.has(id));
    if (go.length) await runOps(go.map((id) => ({ sql: 'DELETE FROM gift_cards WHERE id = ?', params: [id] })));
    removed = go.length;
  }
  await updateSettings({ shareGiftCards: undefined }, { local: true });
  await putKV(SEEN, []);
  return removed;
}

/** The gift cards made on this phone (kv): the ones that stay here when sharing stops. */
const MINE = 'giftMine';
export async function noteGiftMadeHere(id: string): Promise<void> {
  const mine = new Set((await getKV<string[]>(MINE)) ?? []);
  if (mine.has(id)) return;
  mine.add(id);
  await putKV(MINE, [...mine].sort());
}

/** What the switch says under it. */
export const GIFT_SHARE_ABOUT =
  'Off unless you turn it on. On: everyone in your household sees each gift card, with its number, PIN and balance, and can spend it. Your cards are added to theirs. Card photos stay on the phone that took them. Every phone needs Restock 0.20.2 or newer.';
