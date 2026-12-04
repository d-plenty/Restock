// 1.0.3: what Home and the slim line say before a price check reads its first product.
import { describe, expect, it } from 'vitest';
import { refreshText } from './refresh';

describe('1.0.3: the price check, in words', () => {
  it('says when it waits for another check, or syncs first, instead of a count that sits still', () => {
    expect(refreshText('prices', [0, 412], 'waiting')).toBe('Waiting for the other price check to finish…');
    expect(refreshText('prices', [0, 412], 'syncing')).toBe('Syncing with your household before checking…');
    expect(refreshText('prices', [37, 412], 'checking')).toBe('Checking prices… 37 of 412');
    expect(refreshText('prices', undefined)).toBe('Checking prices…');
    expect(refreshText('sync')).toBe('Syncing with your household…');
  });
});
