// @vitest-environment jsdom
// 1.0.3: "Is this you?" asks for the number the browser shows, typed in two boxes. Yes stays off until
// both are filled, and sends the number; a wrong one empties the boxes to try again. No needs none.
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { Approval } from '../lib/serverAdmin';

const sent: { id: string; yes: boolean; number?: string }[] = [];
let refuse: string | undefined;
const req: Approval = { id: 'aaaaaaaaaaaaaaaaaaaaaaaa', what: 'sign-in', words: 'sign in', browser: 'Firefox on Linux', ip: null, asked: new Date().toISOString(), expires: new Date(Date.now() + 300_000).toISOString() };
vi.mock('../lib/serverAdmin', () => ({
  answer: async (id: string, yes: boolean, number?: string) => {
    sent.push({ id, yes, number });
    if (refuse) throw new Error(refuse);
    return { ok: true };
  },
}));
vi.mock('../lib/approvalsWatch', () => ({
  useApprovals: () => [req],
  doneWith: () => undefined,
  whenAnsweredElsewhere: () => undefined,
}));

const { show, screen, type, tap, cleanup } = await import('../test/screen');
const { ApprovalSheet } = await import('./ApprovalSheet');

beforeEach(() => {
  cleanup();
  sent.length = 0;
  refuse = undefined;
});

describe('1.0.3: type the number', () => {
  test('Yes waits for both digits, then sends them', async () => {
    const seen = await show(<ApprovalSheet />, 'home');
    expect(screen.queryByText(/Does it show this number/)).toBeNull();
    const yes = await screen.findByRole('button', { name: /Yes, it's me/ });
    expect((yes as HTMLButtonElement).disabled).toBe(true);
    await type('First digit', '4');
    expect((yes as HTMLButtonElement).disabled).toBe(true);
    await type('Second digit', '2');
    expect((yes as HTMLButtonElement).disabled).toBe(false);
    await tap(/Yes, it's me/);
    expect(sent).toEqual([{ id: req.id, yes: true, number: '42' }]);
    expect(seen.toasts.some((t) => /carries on/.test(t))).toBe(true);
  });
  test('both digits pasted into the first box fill both', async () => {
    await show(<ApprovalSheet />, 'home');
    await type('First digit', '73');
    await tap(/Yes, it's me/);
    expect(sent[0].number).toBe('73');
  });
  test('a wrong number: said so, and the boxes empty for another go', async () => {
    refuse = "That's not the number the page shows. Try again.";
    await show(<ApprovalSheet />, 'home');
    await type('First digit', '1');
    await type('Second digit', '2');
    await tap(/Yes, it's me/);
    expect(await screen.findByText(/not the number the page shows/)).toBeTruthy();
    expect(((await screen.findByLabelText('First digit')) as HTMLInputElement).value).toBe('');
    expect(((await screen.findByLabelText('Second digit')) as HTMLInputElement).value).toBe('');
  });
  test('No, block it needs no number', async () => {
    await show(<ApprovalSheet />, 'home');
    await tap(/No, block it/);
    expect(sent).toEqual([{ id: req.id, yes: false, number: undefined }]);
  });
});
