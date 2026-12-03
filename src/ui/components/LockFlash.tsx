import { useEffect, useRef } from 'react';

/** What a locked power bar says while it flashes. */
export const LOCKED_LABEL = 'Remove Enhancements First!';

/** The props of LockFlash. */
interface LockFlashProps {
  flashKey: string; // the flashing bar's key (the bar is scrolled into view when the flash is drawn)
  x: number; // the bar's check-box centre (CheckBar's x), relative to its scroll content
  y: number; // the bar's vertical centre
  w: number; // the bar width from x
  s: number; // the bar's draw scale
}

/**
 * Three quick red flashes over a power bar that refused a change because its slots hold
 * enhancements (swapping the power or moving those slots would strand them). The bar is scrolled
 * into view first, so a refusal from a level orb is seen even when the power is off screen.
 */
export function LockFlash({ flashKey, x, y, w, s }: LockFlashProps) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [flashKey]);
  return (
    <div
      ref={ref}
      className="abs lock-flash"
      style={{ left: x - 19 * s, top: y - 16 * s, width: w + 17 * s, height: 32 * s, borderRadius: 16 * s, zIndex: 20 }}
    />
  );
}
