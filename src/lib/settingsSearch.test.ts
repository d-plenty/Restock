// 0.20.2: Settings search finds a setting by the word someone would type (lib/settingsSearch.ts).
import { describe, expect, it } from 'vitest';
import { alternatives, ELSEWHERE, elsewhereFor, matchesSearch, SAME, stem } from './settingsSearch';

describe('words that mean the same find each other', () => {
  const finds = (typed: string, text: string) => expect(matchesSearch(text, typed), `"${typed}" in "${text}"`).toBe(true);
  const misses = (typed: string, text: string) => expect(matchesSearch(text, typed), `"${typed}" in "${text}"`).toBe(false);
  it('the everyday word finds the setting’s own word', () => {
    finds('internet', 'Show online-only specials');
    finds('theme', 'Look and colours');
    finds('dark mode', 'Look and colours');
    finds('erase', 'Delete from this phone');
    finds('wipe', 'Erase everything and start fresh');
    finds('upgrade', 'Updates');
    finds('upgrade', "Tell me when there's an update");
    finds('new phone', 'Export data: a backup file');
    finds('family', 'Sync with your household');
    finds('flybuys', 'Loyalty and gift cards');
    finds('voucher', 'Gift cards');
    finds('docket', 'Keep receipts');
    finds('reminder', 'Notifications');
    finds('bigger', 'Text size');
    finds('woolies', 'Supermarkets (Pantry tab)');
    finds('bunnings', 'Extra shops and tabs');
  });
  it('plurals and -ing endings don’t matter', () => {
    finds('specials', 'On special');
    finds('special', 'Your specials');
    finds('sharing', 'What this phone shares');
    finds('notifications', 'Tell me when there’s an update: sends a notification');
    finds('batteries', 'Battery');
    expect(stem('specials')).toBe('special');
    expect(stem('glass')).toBe('glass');
  });
  it('every word typed has to be found', () => {
    finds('online specials', 'Show online-only specials');
    finds('gift card share', 'Share gift cards with the household');
    misses('online receipts', 'Show online-only specials');
    misses('widgets', 'Show online-only specials');
  });
  it('unrelated words don’t find each other, and nothing typed finds everything', () => {
    misses('receipt', 'Look and colours');
    misses('colour', 'Recall alerts');
    expect(matchesSearch('anything', '')).toBe(true);
    expect(alternatives('zzz')).toEqual([]);
    // a short word that means the same is only found whole: "pin" (for password) not in "shopping", "ha" not in "have"
    misses('password', 'Shopping list');
    misses('home assistant', 'What you have shared');
    finds('home assistant', 'Connect to HA');
    finds('password', 'PIN for the card');
    misses('update', 'Reinstall later'); // "install" only at the start of a word
  });
  it('no word is in two groups (or a search for one would find the other group’s settings)', () => {
    const seen = new Map<string, number>();
    SAME.forEach((g, i) => g.forEach((w) => (seen.has(w) ? expect(`${w} in groups ${seen.get(w)} and ${i}`).toBe('') : seen.set(w, i))));
  });
});

describe('settings that live outside the Settings pages', () => {
  const ids = (typed: string, is = { beta: false, household: true }) => elsewhereFor(typed, is).map((e) => e.id);
  it('the online-only switch is found by what people call it', () => {
    for (const q of ['online', 'online only', 'internet', 'online specials', 'delivery', 'in store']) expect(ids(q), q).toContain('online');
  });
  it('the list’s auto-clear, Resync, gift card sharing, card expiry and the cards file come up', () => {
    expect(ids('ticked')).toContain('ticked');
    expect(ids('clear list')).toContain('ticked');
    expect(ids('resync')).toContain('resync');
    expect(ids('not syncing')).toContain('resync');
    expect(ids('gift')).toEqual(expect.arrayContaining(['gift', 'cardexpiry', 'cardsfile']));
    expect(ids('expired')).toContain('cardexpiry');
    expect(ids('move cards')).toContain('cardsfile');
    expect(ids('my store')).toContain('branch');
  });
  it('household-only rows need a household; the beta pointer shows only while beta is off', () => {
    expect(ids('resync', { beta: false, household: false })).not.toContain('resync');
    expect(ids('custom tab')).toContain('custom');
    expect(ids('costco')).toContain('custom');
    expect(ids('custom tab', { beta: true, household: true })).not.toContain('custom');
  });
  it('nothing typed shows none, and each row says where it is', () => {
    expect(ids('')).toEqual([]);
    for (const e of ELSEWHERE) {
      expect(e.sub.length, e.id).toBeGreaterThan(20);
      expect(new Set(ELSEWHERE.map((x) => x.id)).size).toBe(ELSEWHERE.length);
    }
  });
});
