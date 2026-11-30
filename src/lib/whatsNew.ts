// 0.12.9: what changed in each version, in plain words, kept in the app itself: nothing is fetched
// to show it. After an update Restock offers it once ("See what's new" / "I'll figure it out"),
// and it stays in Settings → What's new. 0.12.10: only the latest version is kept here (the page
// showed the last four); older ones are on the GitHub page the screen links to.
export interface VersionNotes {
  version: string;
  /** One line that sums the version up. */
  about: string;
  changes: string[];
  /** 0.20.3: what Google Play's and the App Store's copies list instead (nothing about other places to get Restock, or what those copies leave out). */
  inStores?: string[];
}

export const WHATS_NEW: VersionNotes[] = [
  {
    version: '0.20.3',
    about: 'The last step before 1.0: a new About page made for the copy of Restock you have, “Extra shops and tabs” in place of Beta testing features, and Restock 0.20.0 as the oldest version it works with.',
    changes: [
      'New: an item’s page has one card, Put it on my shopping list, with three switches that turn green as you tap them. Now: for this trip. When it’s on special: for something you want, but not until it’s on sale; Restock adds it when a price check finds it on special, and tells you. Every week: for what you buy every shop.',
      'New: Every week. Say which day you do your big shop, and how often (every 1, 2, 3 or 4 weeks), and those items go back on your list the evening after each shop, unless they’re already there. The day is asked the first time and changed in Settings → Shopping list and receipts.',
      'Adding something: Add to pantry, Add to shopping list and Add to both are now four boxes: Pantry, Shopping list, On special and Every week. Tick as many as you like, then Done.',
      'The bottom of your shopping list has Added for you: what’s set to every week and what’s waiting for a special, with Stop beside each. In a household it’s shared (a switch in Sync → Resync, on unless you turn it off).',
      'Settings → About is new. It says which copy of Restock this is and where its updates come from, with only the buttons that apply: F-Droid, Obtainium or the APK on Android; the newest file and how to install it on iPhone and iPad. What’s new, the privacy policy, the fine print, the source code and Report a problem are together under it.',
      'Every Settings page, and the screens under them (Phone sharing, your server, Resync, Inventory, Your shops and more), opens the same way: a card at the top with its icon and what’s there. Long explanations are down to one line, with the rest behind the ⓘ beside it.',
      'iPhone and iPad: Tell me when there’s an update works here too now (Settings → About), since nothing else tells you while Restock is installed from a computer.',
      'Beta testing features is now called Extra shops and tabs (Settings → Advanced). It’s the same switch: custom tabs and every shop besides Coles, Woolworths and Aldi. Nothing you have changes.',
      'Restock 0.20.0 is now the oldest version this one works with. A phone or server older than that is asked to update before it syncs, and a backup file made before 0.20.0 can’t be opened. If you keep old backups, make a fresh one now.',
      'Joining a Restock server that’s older than 0.20.0 says so, instead of failing later.',
      'Phones that sync straight to each other (Wi-Fi, a shared folder, iCloud) now tell each other their Restock version. One that’s too old is told to update, and the Sync screen says which phone it is.',
      'See what Declan and Sarah use (Pantry, when it’s empty, and Settings) is their pantry as it is now: 129 items with the products they buy at Coles, Woolworths and Aldi.',
      'Ready for Google Play and the App Store: the copies made for the stores have the Pantry with Coles, Woolworths and Aldi, and are kept up to date by the store.',
    ],
    inStores: [
      'New: an item’s page has one card, Put it on my shopping list, with three switches that turn green as you tap them. Now: for this trip. When it’s on special: for something you want, but not until it’s on sale; Restock adds it when a price check finds it on special, and tells you. Every week: for what you buy every shop.',
      'New: Every week. Say which day you do your big shop, and how often (every 1, 2, 3 or 4 weeks), and those items go back on your list the evening after each shop, unless they’re already there. The day is asked the first time and changed in Settings → Shopping list and receipts.',
      'Adding something: Add to pantry, Add to shopping list and Add to both are now four boxes: Pantry, Shopping list, On special and Every week. Tick as many as you like, then Done.',
      'The bottom of your shopping list has Added for you: what’s set to every week and what’s waiting for a special, with Stop beside each. In a household it’s shared (a switch in Sync → Resync, on unless you turn it off).',
      'Settings → About is new. It says which version you have and that the store keeps Restock up to date, with What’s new, the privacy policy, the fine print, the source code and Report a problem together under it.',
      'Every Settings page and the screens under them open the same way: a card at the top with its icon and what’s there. Long explanations are down to one line, with the rest behind the ⓘ beside it.',
      'Restock 0.20.0 is now the oldest version this one works with. A phone or server older than that is asked to update before it syncs, and a backup file made before 0.20.0 can’t be opened.',
      'Joining a Restock server that’s older than 0.20.0 says so, instead of failing later.',
      'Phones that sync straight to each other (Wi-Fi, a shared folder, iCloud) now tell each other their Restock version. One that’s too old is told to update, and the Sync screen says which phone it is.',
      'See what Declan and Sarah use (Pantry, when it’s empty, and Settings) is their pantry as it is now: 129 items with the products they buy at Coles, Woolworths and Aldi.',
    ],
  },
];

const KEY = 'restock.seenVersion';
// 0.17.0: the version before this update, kept so What's new can offer every version skipped since.
const FROM_KEY = 'restock.updatedFrom';

/** The version this phone or browser last opened, if it has been noted. */
export function seenVersion(): string | undefined {
  try {
    return window.localStorage.getItem(KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

export function noteSeenVersion(version: string): void {
  try {
    const before = window.localStorage.getItem(KEY);
    if (before && before !== version) window.localStorage.setItem(FROM_KEY, before);
    window.localStorage.setItem(KEY, version);
  } catch {
    // Private windows may refuse: the box may show again next time, nothing else.
  }
}

/**
 * Whether to offer "See what's new": this version hasn't been opened here before, by someone
 * already set up. A brand-new install is never asked (everything is new). On a Restock server's
 * web page a browser's first visit can't be told from a new household's, so it isn't asked either
 * (`firstVisitAsks` false): that browser is asked from the next update on.
 */
export function shouldOfferWhatsNew(current: string, seen: string | undefined, onboarded: boolean, firstVisitAsks = true): boolean {
  if (!onboarded || seen === current) return false;
  if (seen === undefined && !firstVisitAsks) return false;
  return WHATS_NEW.some((v) => v.version === current);
}

/** The version this phone had before its last update, if known. */
export function updatedFrom(): string | undefined {
  try {
    return window.localStorage.getItem(FROM_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

/** "0.14.6" < "0.17.0", number by number. */
export function versionBefore(a: string, b: string): boolean {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) < (pb[i] ?? 0);
  }
  return false;
}

/**
 * 0.17.0: the versions skipped between the one this phone had and this one (newest first): after
 * 0.14.6 → 0.17.0, that's 0.16.0 down to 0.15.0. None when no update was skipped, or it isn't known.
 */
export function skippedNotes(from: string | undefined, current: string, earlier: VersionNotes[]): VersionNotes[] {
  if (!from || !versionBefore(from, current)) return [];
  return earlier.filter((v) => versionBefore(from, v.version) && versionBefore(v.version, current));
}
