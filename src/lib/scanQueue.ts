// 0.10.7: the barcodes from "Scan several", kept on this phone until each one's sorted, so none
// get lost: after matching one you come back to the rest. Things already in your pantry go
// straight on your shopping list as they're scanned; new ones wait here to be matched.

export type ScanStatus = 'added' | 'already' | 'new' | 'matched';
export interface ScanLine {
  code: string;
  name: string;
  status: ScanStatus;
  groupId?: string;
  /** A new one's plain line on the shopping list, replaced when it's matched. */
  entryId?: string;
  at: string;
}

const KEY = 'restock.scanQueue';
/** Finished lines go after this long; ones still to match are kept. */
const KEEP_DONE_DAYS = 2;
const listeners = new Set<() => void>();

function load(): ScanLine[] {
  try {
    const raw = localStorage.getItem(KEY);
    const out = raw ? (JSON.parse(raw) as ScanLine[]) : [];
    return Array.isArray(out) ? out.filter((l) => l && typeof l.code === 'string') : [];
  } catch {
    return [];
  }
}

function store(lines: ScanLine[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(lines));
  } catch {
    // storage full or blocked: the list lasts until the app closes
  }
  memory = lines;
  for (const l of listeners) l();
}

let memory: ScanLine[] | undefined;

/** Newest first. */
export function scanLines(): ScanLine[] {
  if (!memory) {
    const cutoff = Date.now() - KEEP_DONE_DAYS * 86_400_000;
    memory = load().filter((l) => l.status === 'new' || Date.parse(l.at) > cutoff);
  }
  return memory;
}

export function addScanLine(line: Omit<ScanLine, 'at'>) {
  store([{ ...line, at: new Date().toISOString() }, ...scanLines()]);
}

/** A scanned barcode is sorted: matched to a pantry item (or put on the list). */
export function markMatched(code: string, name: string, groupId?: string) {
  store(scanLines().map((l) => (l.code === code && l.status === 'new' ? { ...l, status: 'matched' as const, name, groupId } : l)));
}

/** Clear the ones that are done (kept: the ones still to match). */
export function clearDone() {
  store(scanLines().filter((l) => l.status === 'new'));
}

/**
 * 0.10.10: barcodes you don't need any more (an old scan, a mistake) can go without matching.
 * Takes the ones still to match with these codes (all of them when none are given) and returns
 * them, so Undo can put them back.
 */
export function removeWaiting(codes?: string[]): ScanLine[] {
  const pick = (l: ScanLine) => l.status === 'new' && (!codes || codes.includes(l.code));
  const gone = scanLines().filter(pick);
  if (gone.length) store(scanLines().filter((l) => !pick(l)));
  return gone;
}

/** Undo for removeWaiting: puts them back where they were (newest first), skipping any scanned again since. */
export function putBack(lines: ScanLine[]) {
  const have = new Set(scanLines().map((l) => `${l.code}|${l.status}`));
  const back = lines.filter((l) => !have.has(`${l.code}|${l.status}`));
  if (back.length) store([...scanLines(), ...back].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)));
}

export const toMatch = (lines = scanLines()) => lines.filter((l) => l.status === 'new').length;

export function onScanLines(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
