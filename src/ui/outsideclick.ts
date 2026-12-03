import type { MouseEvent, PointerEvent } from 'react';

// whether the press under way began on a pop-up's overlay itself, outside its panel (one press runs at a time)
let pressedOutside = false;

/**
 * The handlers of an overlay that holds a pop-up's panel: a click outside the panel closes the
 * pop-up, but only one that began outside it.
 *
 * A press that begins in the panel and is let go outside it (dragging a scroll bar, selecting text)
 * ends in a click on the overlay, the nearest element under both: that one leaves the pop-up open.
 * The press is heard as a pointer down, which comes even where the element pressed takes the mouse
 * down away (a game scroll bar's thumb).
 *
 * @param close Closes the pop-up.
 * @return The overlay's pointer down and click handlers.
 */
export function closeOnOutsideClick(close: () => void): {
  onPointerDown: (e: PointerEvent) => void;
  onClick: (e: MouseEvent) => void;
} {
  return {
    onPointerDown: (e) => void (pressedOutside = e.target === e.currentTarget),
    onClick: (e) => {
      const outside = pressedOutside && e.target === e.currentTarget;
      pressedOutside = false;
      if (outside) close();
    },
  };
}
