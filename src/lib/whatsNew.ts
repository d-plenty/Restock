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
    version: '1.0.0',
    about: 'Restock 1.0: searching starts with your own things, deals stay the deal you picked, and two repeats for your regular shop.',
    changes: [
      'Restock 1.0.0 is a new app (org.plentysoftware.restock), installed beside the test versions. To bring your things across: in the old Restock, Settings → Backups → Back up now; then here, Import from backup on the first screen. To share with your household again, join it from Settings → Household sync. Then delete the old one.',
      'Search on Home looks at your pantry and your shopping lists first, as you type. Nothing of yours? One tap searches your shops. The shopping list’s add box shows what’s on your lists too.',
      'A deal you tap on a shop’s page (or a shop’s row on an item) stays that deal on your list, at that shop. A 2 for $23 goes on as 2, so the deal counts.',
      'If another shop is cheaper for the same amount, Restock asks first, and you pick. Turn this off in Settings → Shopping list.',
      'When it’s on special now waits for a real special: one Restock judges a sale, as big as the item’s alert setting, and the cheapest way to buy it. Now and When it’s on special switch each other off.',
      'Two repeats on your big shop day: every week for milk and bread, every 2 weeks for the rest, say. Set it in Settings → Shopping list → Big shop day.',
      'Wait for a better special cards show the shop’s saving and the lowest price lately. They only show for things the shop has on special.',
      'Fixed: the cart button on Wait for a better special cards did nothing.',
      'Fixed: the strip behind the clock stayed navy on holidays.',
      'The first time Restock opens on a holiday, it asks whether to keep the holiday animations.',
      'Phone to phone, Restock 0.20.2 and older (which don’t say their version) aren’t synced with any more. Update every phone to 1.0.0. Through a Restock server they still are.',
      'No more “release candidate”: this is Restock 1.0.0.',
    ],
    inStores: [
      'Restock 1.0.0 is a new app, installed beside the test versions. Bring your things across with a backup from the old one, then delete it.',
      'Search on Home looks at your pantry and your shopping lists first, as you type. Nothing of yours? One tap searches your shops.',
      'A deal you tap on a shop’s page stays that deal on your list, at that shop. A 2 for $23 goes on as 2, so the deal counts.',
      'If another shop is cheaper for the same amount, Restock asks first, and you pick.',
      'When it’s on special now waits for a real special: one Restock judges a sale, as big as the item’s alert setting, and the cheapest way to buy it.',
      'Two repeats on your big shop day: every week for milk and bread, every 2 weeks for the rest, say.',
      'Wait for a better special cards show the shop’s saving and the lowest price lately.',
      'The first time Restock opens on a holiday, it asks whether to keep the holiday animations.',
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
