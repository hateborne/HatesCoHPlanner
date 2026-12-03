import type { MouseEvent, PointerEvent } from 'react';
import { describe, expect, it } from 'vitest';
import { closeOnOutsideClick } from '../src/ui/outsideclick.ts';

// the overlay, and its panel inside it
const overlay = {};
const panel = {};

/** @return A mouse event on the overlay's handlers, aimed at the given element. */
const on = (target: object) => ({ target, currentTarget: overlay }) as unknown as MouseEvent & PointerEvent;

describe('closing a pop-up on a click outside it', () => {
  it('closes for a press begun and let go outside the panel', () => {
    let closed = 0;
    const h = closeOnOutsideClick(() => closed++);
    h.onPointerDown(on(overlay));
    h.onClick(on(overlay));
    expect(closed).toBe(1);
  });

  it('stays open for a press begun in the panel and let go outside it (a drag)', () => {
    let closed = 0;
    const h = closeOnOutsideClick(() => closed++);
    h.onPointerDown(on(panel));
    h.onClick(on(overlay));
    expect(closed).toBe(0);
    // and the next press outside still closes it
    h.onPointerDown(on(overlay));
    h.onClick(on(overlay));
    expect(closed).toBe(1);
  });

  it('stays open for a click that no press on the overlay began', () => {
    let closed = 0;
    const h = closeOnOutsideClick(() => closed++);
    h.onClick(on(overlay));
    // a press outside counts for the one click it ends, not the next
    h.onPointerDown(on(overlay));
    h.onClick(on(overlay));
    h.onClick(on(overlay));
    expect(closed).toBe(1);
  });
});
