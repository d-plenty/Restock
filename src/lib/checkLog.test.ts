import { describe, expect, it } from 'vitest';
import { missedSlot, missedWords, traceLines, whenWords, type CheckRun } from './checkLog';

const Z = 'Australia/Brisbane';
// Friday 13 November 2026, 10:35 am in Brisbane.
const NOW = Date.parse('2026-11-13T00:35:00Z');
const daily5pm = { intervalHours: 24, time: '17:00' };

describe("the background checks' log (0.10.2)", () => {
  it('says when, in words', () => {
    process.env.TZ = Z;
    expect(whenWords('2026-11-13T00:02:00Z', NOW)).toBe('today 10:02 am');
    expect(whenWords('2026-11-12T07:02:00Z', NOW)).toBe('yesterday 5:02 pm');
    expect(whenWords('2026-11-11T07:02:00Z', NOW)).toBe('Wednesday 5:02 pm');
    expect(whenWords('2026-11-03T07:02:00Z', NOW)).toBe('3 Nov 5:02 pm');
  });

  it("finds Thursday's 5 pm check that never ran", () => {
    process.env.TZ = Z;
    const slot = missedSlot(daily5pm, '2026-11-11T07:02:00Z', [], NOW, Z);
    expect(slot).toBe(Date.parse('2026-11-12T07:00:00Z'));
    expect(missedWords(slot!, [], NOW)).toBe("Yesterday's 5 pm check didn't run");
    const stopped: CheckRun[] = [{ slot: '2026-11-12T07:00:00Z', start: '2026-11-12T07:03:00Z', outcome: 'stopped' }];
    expect(missedWords(missedSlot(daily5pm, '2026-11-11T07:02:00Z', stopped, NOW, Z)!, stopped, NOW)).toBe("Yesterday's 5 pm check stopped part way");
  });

  it('is fine when it ran, when you checked since, or with every 2 days', () => {
    process.env.TZ = Z;
    const done: CheckRun[] = [{ slot: '2026-11-12T07:00:00Z', start: '2026-11-12T07:04:00Z', outcome: 'done' }];
    expect(missedSlot(daily5pm, '2026-11-11T07:02:00Z', done, NOW, Z)).toBeUndefined();
    expect(missedSlot(daily5pm, '2026-11-12T22:00:00Z', [], NOW, Z)).toBeUndefined();
    // Every 2 days at 5 pm: Wednesday's was the last one due, and it ran.
    const every2 = { intervalHours: 48, time: '17:00' };
    const last = missedSlot(every2, '2026-11-11T07:02:00Z', [], NOW, Z);
    expect(last === undefined || last <= Date.parse('2026-11-11T07:00:00Z') + 1).toBe(true);
  });

  it('gives a late check an hour', () => {
    process.env.TZ = Z;
    expect(missedSlot(daily5pm, '2026-11-11T07:02:00Z', [], Date.parse('2026-11-12T07:30:00Z'), Z)).toBeUndefined();
  });
});

// 1.0.3: the last price check's timeline, in words.
describe('1.0.3: the last check, step by step', () => {
  it('says what it waited for, the sync, each shop and how it ended', () => {
    const lines = traceLines({
      why: 'catch-up',
      asked: '2026-12-05T03:00:00.000Z',
      waitedFor: 'another check',
      waitedMs: 95_000,
      products: 412,
      syncMs: 4_200,
      shops: { coles: { n: 120, ms: 600_000, slowest: 41_000, errors: 2, lastError: 'page slow to load' }, woolworths: { n: 200, ms: 300_000, slowest: 3_000 } },
      outcome: 'finished',
      ms: 1_000_000,
      checked: 320,
      updated: 12,
    });
    expect(lines[0]).toMatch(/^catch-up, asked for .*: 412 products\.$/);
    expect(lines).toContain('Waited 95 s for another check to finish.');
    expect(lines).toContain('Synced with the household first: 4.2 s.');
    expect(lines).toContain('coles: 120 products, 5.0 s each, the slowest 41 s; 2 went wrong (last: page slow to load).');
    expect(lines[lines.length - 1]).toBe('Finished after 1000 s: 320 checked, 12 updated.');
  });
  it('one still going (or stuck) says where', () => {
    expect(traceLines({ why: 'check now', now: 'syncing with the household', ms: 300_000 }).pop()).toBe('Still going, or stopped, at: syncing with the household (300 s in).');
  });
});
