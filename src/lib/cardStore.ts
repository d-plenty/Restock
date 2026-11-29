// 0.9.6 (cards): where the Cards screen keeps its cards. One screen (ui/screens/Cards.tsx) for the
// phone and the web; this says where the cards live:
// - the phone: its database (loyalty cards in `cards`, synced only if the person shares them;
//   gift cards in `gift_cards`, shared only when that's turned on, 0.20.2 lib/giftShare.ts) and its
//   own private storage for card photos;
// - the web: none since 0.18.3 (the server's page looks after the server only); never the server.
import type { GiftBarcodeType, GiftCard, LoyaltyCard } from '../types';
import { addCard, allCards, allGiftCards, deleteCard, deleteGiftCard, getKV, putKV, saveGiftCard, setCardExpiry } from './db';
import { onChange } from './live';
import { act } from './undo';
import { cardPhotoPath, deleteCardPhoto, readCardPhoto, writeCardPhoto } from './cardPhotos';
import { scheduleCardReminders } from './cardReminders';
import { forgetSharedGift, keepGiftCardsShared, noteGiftMadeHere } from './giftShare';

export interface CardStore {
  /** Where the cards are kept, for the words on the screen. */
  where: 'phone' | 'browser';
  loyalty(): Promise<LoyaltyCard[]>;
  addLoyalty(c: LoyaltyCard): Promise<void>;
  removeLoyalty(id: string): Promise<void>;
  gifts(): Promise<GiftCard[]>;
  /** Adds or changes a gift card. `label` says what happened (for Undo). */
  saveGift(g: GiftCard, label: string): Promise<void>;
  removeGift(g: GiftCard): Promise<void>;
  /** A card photo (base64 JPEG), by the path on the card. */
  readPhoto(path: string | undefined): Promise<string | undefined>;
  /** Keeps a photo for a card's side; resolves to the path to put on the card. */
  writePhoto(cardId: string, side: 'front' | 'back', base64: string): Promise<string>;
  deletePhoto(path: string | undefined): Promise<void>;
  /** Runs `fn` whenever the cards change; returns the way to stop. */
  onChange(fn: () => void): () => void;
  /** Expiry reminders can be set here (the phone; the web can't notify). */
  canRemind: boolean;
  /** Undo shows for changes here (the phone and web's Undo work on the database only). */
  undoable: boolean;
  /** A drawn QR code kept for offline (the web: its QR maker isn't kept offline). */
  codeCache?: { get(key: string): Promise<string | undefined>; set(key: string, svg: string): Promise<void> };
  /**
   * 0.10.3: the kind of barcode picked for each loyalty card when it was added here (QR, a line
   * barcode), by card id. Kept where the cards are (this phone, this browser), not synced: another
   * phone works it out from the number.
   */
  codeTypes?(): Promise<Partial<Record<string, GiftBarcodeType>>>;
  setCodeType?(id: string, type: GiftBarcodeType): Promise<void>;
  /** 0.14.0: a loyalty card's expiry date (YYYY-MM-DD), or undefined to take it off. */
  setLoyaltyExpiry(id: string, expiry: string | undefined): Promise<void>;
}

const CODE_TYPES = 'cardCodeTypes';

const reschedule = async () => scheduleCardReminders(await allGiftCards(), await allCards());

/** The phone's cards. */
export const phoneCards: CardStore = {
  where: 'phone',
  loyalty: allCards,
  async addLoyalty(c) {
    await act(`${c.label} added`, () => addCard(c));
    if (c.expiry) await reschedule();
  },
  removeLoyalty: (id) => act('Card removed. Member prices for that shop stop counting.', () => deleteCard(id)),
  async setLoyaltyExpiry(id, expiry) {
    await act(expiry ? 'Expiry date saved' : 'Expiry date removed', () => setCardExpiry(id, expiry));
    await reschedule();
  },
  gifts: allGiftCards,
  async saveGift(g, label) {
    const isNew = !(await allGiftCards()).some((x) => x.id === g.id);
    await act(label, () => saveGiftCard(g));
    // 0.20.2: shared with the household when that's turned on (lib/giftShare.ts); a card first made here is this phone's own
    if (isNew) await noteGiftMadeHere(g.id);
    await keepGiftCardsShared();
    await reschedule();
  },
  async removeGift(g) {
    await act(`${g.name} removed`, async (ctx) => {
      // The photos go too, and come back with Undo.
      const kept: [string, string][] = [];
      for (const p of [g.photoFront, g.photoBack]) {
        const data = p ? await readCardPhoto(p) : undefined;
        if (p && data) kept.push([p, data]);
        await deleteCardPhoto(p);
      }
      ctx.onUndo(async () => {
        for (const [p, data] of kept) await writeCardPhoto(p, data).catch(() => undefined);
      });
      // 0.20.2: a shared gift card is deleted for the household too (lib/giftShare.ts)
      await forgetSharedGift(g.id);
      await deleteGiftCard(g.id);
    });
    await reschedule();
  },
  readPhoto: readCardPhoto,
  async writePhoto(cardId, side, base64) {
    const path = cardPhotoPath(cardId, side);
    await writeCardPhoto(path, base64);
    return path;
  },
  deletePhoto: deleteCardPhoto,
  onChange,
  async codeTypes() {
    const m = await getKV<Partial<Record<string, GiftBarcodeType>>>(CODE_TYPES);
    return m && typeof m === 'object' ? m : {};
  },
  async setCodeType(id, type) {
    const m = (await getKV<Partial<Record<string, GiftBarcodeType>>>(CODE_TYPES)) ?? {};
    await putKV(CODE_TYPES, { ...m, [id]: type });
  },
  canRemind: true,
  undoable: true,
};
