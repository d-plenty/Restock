// 0.20.2: a price check is shared with the household (what another phone read today is left out)
// unless someone pressed Check now, on Android as on iPhone. 0.20.0 shared only Android's scheduled
// check and its catch-up, so a newly added phone read all 498 products again.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

describe('which checks are shared (0.20.2)', () => {
  const check = read('./check.ts');
  const plugin = read('../../android/app/src/main/java/org/plentysoftware/restock/RestockNativePlugin.java');
  it('iPhone: every check but one by hand', () => {
    expect(check).toContain('shared: opts?.shared ?? !opts?.byHand');
  });
  it('Android is told whether it was by hand, and shares every check that wasn’t', () => {
    expect(check).toContain("RestockNative.checkNow({ ...(opts?.slot ? { slot: true } : {}), byHand: !!opts?.byHand })");
    expect(plugin).toMatch(/static boolean sharedCheck\(boolean slot, boolean byHand\) \{\s*return slot \|\| !byHand;/);
    expect(plugin).toContain('sharedCheck(slot, Boolean.TRUE.equals(call.getBoolean("byHand", false)))');
    expect(plugin).toMatch(/PriceChecker\.run\(getContext\(\), null, false, shared\);/);
  });
  it('only the Check now someone presses is by hand; the catch-up and a new phone’s first check are not', () => {
    const refresh = read('../ui/refresh.tsx');
    expect(refresh).toContain('{ byHand: true }');
    expect(refresh).toMatch(/export async function trackCheck\(opts\?: \{ slot\?: boolean \}\)/);
    const callers = ['../ui/App.tsx', '../ui/screens/Picks.tsx', '../ui/screens/Setup.tsx'].map(read).join('\n');
    expect(callers).not.toMatch(/byHand:\s*true/);
  });
});
