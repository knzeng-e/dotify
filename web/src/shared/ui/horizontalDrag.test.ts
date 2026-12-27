import { describe, expect, it } from 'vitest';
import { horizontalDrag } from './horizontalDrag';

describe('horizontal gestures', () => {
  it('lets a thumb reach the next song before it runs off a small room cover', () => {
    expect(horizontalDrag(-34, 3, 72)).toEqual({ direction: 'next', ready: true });
    expect(horizontalDrag(37, -8, 105)).toEqual({ direction: 'previous', ready: true });
    expect(horizontalDrag(30, 0, 72)).toMatchObject({ ready: false });
    expect(horizontalDrag(-36, 0, 260)).toMatchObject({ ready: false });
  });

  it('allows a natural arc and tolerates a small correction on lift', () => {
    expect(horizontalDrag(-10, 9, 280)).toBe('pending');
    const latched = { direction: 'next', ready: true } as const;
    expect(horizontalDrag(-49, 27, 280)).toEqual(latched);
    expect(horizontalDrag(-41, 32, 280, latched)).toEqual(latched);
    expect(horizontalDrag(-13, 2, 280, latched)).toMatchObject({ ready: false });
    expect(horizontalDrag(36, 2, 280, latched)).toEqual({ direction: 'previous', ready: false });
    expect(horizontalDrag(60, 2, 280, latched)).toEqual({ direction: 'previous', ready: true });
  });

  it('keeps taps, vertical movement and ambiguous diagonals out of transport', () => {
    expect(horizontalDrag(8, 4, 105)).toBe('pending');
    expect(horizontalDrag(6, -22, 105)).toBe('scroll');
    expect(horizontalDrag(-72, 72, 105)).toBe('pending');
    expect(horizontalDrag(-72, 94, 105, { direction: 'next', ready: true })).toMatchObject({ ready: false });
  });
});
