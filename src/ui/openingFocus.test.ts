// 1.0.2: the holiday pictures keep their best part in view: the whole picture on a phone, and on a
// wider screen or the Animations page's small pictures the part around the tree and presents (and
// the like), not just the sand with the presents cut off at the top.
import { describe, expect, it } from 'vitest';
import { PICTURE_FOCUS, pictureView } from './Opening';

const box = (v: string) => v.split(' ').map(Number);

describe('1.0.2: holiday pictures', () => {
  it('a phone (or taller) sees the whole picture, as before', () => {
    expect(pictureView('christmasDay', 412, 915)).toEqual({ viewBox: '0 0 390 844', fit: 'xMidYMax slice' });
    expect(pictureView('christmasDay', 390, 844)).toEqual({ viewBox: '0 0 390 844', fit: 'xMidYMax slice' });
  });
  it('the small pictures and wide screens keep the part worth seeing in view', () => {
    for (const [id, [top, bottom]] of Object.entries(PICTURE_FOCUS)) {
      for (const [w, h] of [
        [84, 56],
        [1180, 820],
        [1024, 768],
      ]) {
        const [, y, , seen] = box(pictureView(id, w, h).viewBox);
        expect(y, `${id} ${w}×${h}`).toBeGreaterThanOrEqual(0);
        expect(y + seen).toBeLessThanOrEqual(844.1);
        expect(y, `${id} ${w}×${h}: the top of it`).toBeLessThanOrEqual(top);
        expect(y + seen, `${id} ${w}×${h}: the bottom of it`).toBeGreaterThanOrEqual(bottom);
      }
    }
  });
  it('a picture it knows nothing about stays at the bottom, as before', () => {
    expect(box(pictureView('somethingNew', 84, 56).viewBox)[1]).toBeCloseTo(844 - 260, 0);
  });
});
