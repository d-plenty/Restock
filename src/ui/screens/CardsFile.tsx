// 0.20.2: Move your cards (a private, locked file of your loyalty and gift cards, to open on another
// phone). It was at the bottom of the Cards screen; it's a backup job, so it lives in Settings →
// Backups now, and Cards is just your cards.
import { useRef } from 'react';
import { isLocked, lockBackup, unlockBackup } from '../../lib/backupLock';
import { phoneCards, type CardStore } from '../../lib/cardStore';
import { askPassword, confirmAction } from '../../lib/confirm';
import { cardsCount, cardsFileName, CARDS_FILE_PRIVATE, makeCardsFile, readCardsFile } from '../../lib/giftCards';
import { shareTextFile } from '../../lib/shareFile';
import { localDay } from '../../lib/verdict';
import type { GiftCard } from '../../types';
import { Brief, Icon } from '../components';
import { useNav } from '../nav';
import { keptText } from './CardForm';

export function CardsFile({ store = phoneCards }: { store?: CardStore }) {
  const nav = useNav();
  const fileInput = useRef<HTMLInputElement>(null);
  const say = (m: string) => nav.toast(m);

  const saveFile = async () => {
    const [loyalty, gifts] = await Promise.all([store.loyalty(), store.gifts()]);
    if (!loyalty.length && !gifts.length) return say('No cards to save yet.');
    // 0.11.0: the file is locked with a passphrase (it was plain text: anyone who got the file had
    // every card number and PIN). The same lock as a backup's (backupLock.ts).
    const pw = await askPassword('Passphrase for this cards file', {
      detail: `${CARDS_FILE_PRIVATE} You'll need this passphrase to open the file, here or on another phone. At least 8 characters.`,
      action: 'Next',
    });
    if (pw === undefined) return;
    if (pw.length < 8) return say('Use at least 8 characters. Nothing was saved.');
    const again = await askPassword('Type it again', { action: 'Save the file' });
    if (again === undefined) return;
    if (again !== pw) return say("Those didn't match. Nothing was saved.");
    const photos: Record<string, string> = {};
    for (const g of gifts)
      for (const side of ['front', 'back'] as const) {
        const data = await store.readPhoto(side === 'front' ? g.photoFront : g.photoBack);
        if (data) photos[`${g.id}:${side}`] = data;
      }
    const name = cardsFileName(localDay(new Date().toISOString()));
    await shareTextFile(name, await lockBackup(makeCardsFile(loyalty, gifts, photos), pw), 'application/json', 'Restock cards (private)');
    say(`Saved ${cardsCount(loyalty.length, gifts.length)}: ${name}, locked with your passphrase.`);
  };
  const openFile = async (file?: File) => {
    if (fileInput.current) fileInput.current.value = '';
    if (!file) return;
    try {
      let text = await file.text();
      // 0.11.0: a locked file asks for its passphrase (a file saved before 0.11.0 isn't locked, and still opens)
      if (isLocked(text)) {
        const pw = await askPassword('Passphrase for this cards file', { detail: 'The one typed in when the file was saved.', action: 'Open the file' });
        if (pw === undefined) return;
        try {
          text = await unlockBackup(text, pw);
        } catch (e) {
          return say(e instanceof Error && /isn.t one Restock made/.test(e.message) ? e.message : "That passphrase didn't open the file.");
        }
      }
      const got = readCardsFile(text);
      const [loyalty, gifts] = await Promise.all([store.loyalty(), store.gifts()]);
      // Already here (same card, or the same loyalty number): passed over.
      const haveL = new Set(loyalty.flatMap((c) => [c.id, `${c.program}|${c.number}`]));
      const newL = got.loyalty.filter((c) => !haveL.has(c.id) && !haveL.has(`${c.program}|${c.number}`));
      const haveG = new Map(gifts.map((g) => [g.id, g]));
      if (!newL.length && !got.gift.length) return say(got.skipped ? "None of the cards in that file could be read." : 'Those cards are already here.');
      const ok = await confirmAction(`Add ${cardsCount(newL.length, got.gift.length)}?`, {
        detail: `${got.gift.some((g) => haveG.has(g.id)) ? 'A gift card that is already here is replaced by the one in the file. ' : ''}No card here is removed. ${keptText(store, 'gift')}`,
        action: 'Add them',
        danger: false,
      });
      if (!ok) return;
      for (const c of newL) await store.addLoyalty(c);
      for (const g of got.gift) {
        const had = haveG.get(g.id);
        const next: GiftCard = { ...g, photoFront: had?.photoFront, photoBack: had?.photoBack };
        for (const side of ['front', 'back'] as const) {
          const p = got.photos[`${g.id}:${side}`];
          if (p) next[side === 'front' ? 'photoFront' : 'photoBack'] = await store.writePhoto(g.id, side, p);
        }
        await store.saveGift(next, `${g.name} added from a file`);
      }
      say(`Added ${cardsCount(newL.length, got.gift.length)}.${got.skipped ? ` ${got.skipped} couldn't be read.` : ''} You can delete the file now.`);
    } catch (e) {
      say(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="card">
      <h2 className="cc-h2" style={{ margin: 0, fontSize: 17 }}>
        Move your cards
      </h2>
      <p className="small" style={{ margin: 0 }}>
        <Brief title="Move your cards">Save your loyalty and gift cards to a private file, then open it in Restock on another phone (Settings → Your data → Backups → Open a cards file). The file has your card numbers and PINs, so it&rsquo;s locked with a passphrase you choose. A full backup has your cards too; this is for moving just the cards.</Brief>
      </p>
      <div className="stack-btns">
        <button className="btn" onClick={() => void saveFile()}>
          <Icon name="download" size={18} /> Save cards to a file
        </button>
        <button className="btn" onClick={() => fileInput.current?.click()}>
          <Icon name="folder" size={18} /> Open a cards file
        </button>
      </div>
      <input ref={fileInput} type="file" accept="application/json,.json" hidden onChange={(e) => void openFile(e.target.files?.[0])} />
    </div>
  );
}
