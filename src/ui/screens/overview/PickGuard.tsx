/** The pick guard: holds the overview still while the set finder's powers to consider are picked on it. */
import type { KeyboardEvent, ReactNode, SyntheticEvent } from 'react';

// what still answers while the set finder's powers are picked: the power bars, a phone's row of
// tabs (to reach every bar) and the totals box's list of the powers picked, with its Done
const PICK_OK =
  '[data-testid^="bar:"], [data-testid="tabs"], [data-testid="finder:picking"], [data-testid="finder:picking:list"]';

/** The props of PickGuard. */
interface PickGuardProps {
  on: boolean; // whether powers are being picked
  children: ReactNode; // the screen held still while they are
}

/**
 * Holds the overview still while the set finder's powers to consider are picked on it.
 *
 * A changed build would drop the finder's kept swaps and results, and another screen would leave
 * the picking behind: so no click, right click or key press reaches anything but the power bars
 * (which pick), the phone's tabs and the list of the powers picked (its Done). Scrolling, hover
 * texts and long presses change nothing and stay. It is always drawn, a box that takes no room, so
 * the screen under it is never rebuilt as the picking starts and ends.
 */
export function PickGuard({ on, children }: PickGuardProps) {
  // swallows an event unless powers aren't being picked or it came from something PICK_OK allows
  const stopEvent = (e: SyntheticEvent) => {
    if (!on || (e.target as Element).closest(PICK_OK)) return;
    e.stopPropagation();
    e.preventDefault();
  };
  // Enter and Space press what a click would (pressKeys); Tab and Escape pass
  const keys = (e: KeyboardEvent) => (e.key === 'Enter' || e.key === ' ' ? stopEvent(e) : undefined);
  return (
    <div
      className={on ? 'pick-guard' : undefined}
      style={{ display: 'contents' }}
      onClickCapture={stopEvent}
      onContextMenuCapture={stopEvent}
      onKeyDownCapture={keys}
    >
      {children}
    </div>
  );
}
