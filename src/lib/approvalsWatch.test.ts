// 1.0.2: an admin phone showing "Is this you?" closes it when another admin phone answers first,
// and says who did. Requests answered elsewhere are never shown.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Approval } from './serverAdmin';

let list: Approval[] = [];
vi.mock('./serverAdmin', () => ({
  approvals: async () => list,
  me: async () => ({ role: 'admin', server: '1.0.2' }),
}));
vi.mock('./sync', () => ({ syncInfo: async () => ({ server: true, serverApi: 3 }) }));

const { lookForApprovals, whenAnsweredElsewhere } = await import('./approvalsWatch');
const soon = new Date(Date.now() + 300_000).toISOString();
const req = (id: string): Approval => ({ id, what: 'sign-in', words: 'sign in', number: '42', browser: 'Firefox on Linux', ip: null, asked: new Date().toISOString(), expires: soon });

describe('1.0.2: answered on another phone', () => {
  beforeEach(() => {
    list = [];
  });
  it('closes the one showing and says who answered', async () => {
    const told: string[] = [];
    whenAnsweredElsewhere((w) => told.push(w));
    list = [req('aaaaaaaaaaaaaaaaaaaaaaaa')];
    expect((await lookForApprovals()).map((a) => a.id)).toEqual(['aaaaaaaaaaaaaaaaaaaaaaaa']);
    list = [{ id: 'aaaaaaaaaaaaaaaaaaaaaaaa', done: true, answer: 'yes', by: "Sarah's iPhone" } as Approval];
    expect(await lookForApprovals()).toEqual([]);
    expect(told).toEqual(["Sarah's iPhone said yes to that already"]);
    // Looked at again: not said twice.
    await lookForApprovals();
    expect(told.length).toBe(1);
  });
  it("one answered before this phone saw it isn't shown, and nothing is said", async () => {
    const told: string[] = [];
    whenAnsweredElsewhere((w) => told.push(w));
    list = [{ id: 'bbbbbbbbbbbbbbbbbbbbbbbb', done: true, answer: 'no', by: 'A' } as Approval];
    expect(await lookForApprovals()).toEqual([]);
    expect(told).toEqual([]);
  });
});
