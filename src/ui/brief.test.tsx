// @vitest-environment jsdom
// 0.20.3: Brief keeps a helper line to its first sentence, with the whole thing behind the ⓘ.
import { afterEach, describe, expect, test } from 'vitest';
afterEach(() => cleanup());
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Brief, briefCut } from './components';

describe('a helper line that stays short', () => {
  test('a short line, or one long sentence, is left as it is', () => {
    expect(briefCut('Scan and keep receipts.')).toBe(-1);
    expect(briefCut('One long sentence that goes on and on without ever stopping for breath until well past eighty characters')).toBe(-1);
    render(<Brief title="Receipts">Scan and keep receipts.</Brief>);
    expect(document.body.textContent).toBe('Scan and keep receipts.');
    expect(screen.queryByRole('button')).toBeNull();
  });
  test('a long one shows its first sentence; the ⓘ opens all of it', () => {
    const text = 'The whole file is encrypted on this phone. Without the password nobody can open it, including you.';
    expect(text.slice(0, briefCut(text))).toBe('The whole file is encrypted on this phone.');
    render(<Brief title="Lock it with a password">{text}</Brief>);
    expect(document.body.textContent?.trim()).toBe('The whole file is encrypted on this phone.');
    fireEvent.click(screen.getByRole('button', { name: 'More about: Lock it with a password' }));
    expect(document.body.textContent).toContain('Without the password nobody can open it, including you.');
  });
  test('it doesn’t cut at "e.g." style stops inside a sentence, or leave a scrap behind', () => {
    expect(briefCut('Costs $2.50 each when you buy two of them together at the shop this week, which is a good price. Ok.')).toBe(-1);
    const t = 'Off. Turned on, each phone keeps its whole backup on the server, so a lost one can be put back.';
    expect(briefCut(t)).toBe(-1);
  });
});
