/**
 * Batch E acceptance mechanics — grouping rework: refit geometry (pure).
 * Drag/membership/cascade behavior (store-level) is covered in batchE.store.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { GROUP_HEADER, GROUP_PAD, refitGroupBounds } from './batch';
import type { FluxNode } from '../nodes/types';

const node = (id: string, x: number, y: number, w = 200, h = 120): FluxNode => ({
  id,
  type: 'date',
  position: { x, y },
  width: w,
  height: h,
  data: { varName: 'd', offset: 0, unit: 'days', format: 'YYYY-MM-DD' },
});

describe('refitGroupBounds', () => {
  it('falls back to the given bounds when there are no members', () => {
    const fallback = { position: { x: 5, y: 5 }, width: 300, height: 200 };
    expect(refitGroupBounds([], [node('a', 0, 0)], fallback)).toEqual(fallback);
  });

  it('tightly wraps a single member with the standard padding', () => {
    const a = node('a', 100, 100, 200, 120);
    const fit = refitGroupBounds(['a'], [a], { position: { x: 0, y: 0 }, width: 10, height: 10 });
    expect(fit.position).toEqual({ x: 100 - GROUP_PAD, y: 100 - GROUP_PAD - GROUP_HEADER });
    expect(fit.width).toBe(200 + GROUP_PAD * 2);
    expect(fit.height).toBe(120 + GROUP_PAD * 2 + GROUP_HEADER);
  });

  it('wraps the union of multiple members, ignoring non-members', () => {
    const a = node('a', 0, 0, 100, 100);
    const b = node('b', 500, 400, 100, 100);
    const outsider = node('c', -900, -900);
    const fit = refitGroupBounds(['a', 'b'], [a, b, outsider], {
      position: { x: 0, y: 0 },
      width: 1,
      height: 1,
    });
    expect(fit.position.x).toBe(0 - GROUP_PAD);
    expect(fit.position.y).toBe(0 - GROUP_PAD - GROUP_HEADER);
    expect(fit.width).toBe(500 + 100 - 0 + GROUP_PAD * 2);
    expect(fit.height).toBe(400 + 100 - 0 + GROUP_PAD * 2 + GROUP_HEADER);
  });

  it('falls back to measured dimensions when width/height are unset', () => {
    const a: FluxNode = {
      id: 'a',
      type: 'date',
      position: { x: 0, y: 0 },
      measured: { width: 50, height: 40 },
      data: { varName: 'd', offset: 0, unit: 'days', format: 'YYYY-MM-DD' },
    };
    const fit = refitGroupBounds(['a'], [a], { position: { x: 0, y: 0 }, width: 1, height: 1 });
    expect(fit.width).toBe(50 + GROUP_PAD * 2);
    expect(fit.height).toBe(40 + GROUP_PAD * 2 + GROUP_HEADER);
  });
});
