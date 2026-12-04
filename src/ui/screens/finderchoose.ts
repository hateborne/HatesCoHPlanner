/** Where a phone's "Select Powers to Consider" box and its Done button sit while the set finder's powers are picked on the overview. */
import { phoneGeometry, type Rect } from '../components/Phone.tsx';
import type { StageSize } from '../stagelayout.ts';

/** The box, and the Done button beside it (stage px). */
export interface ChooseBox extends Rect {
  doneX: number; // the Done button's left edge
  doneW: number; // its width
}

/**
 * Place the box: the slot screen's counter box, in the place of New Build and Save / Share.
 *
 * @param stage The phone's stage.
 * @return The box and its button.
 */
export function chooseBox(stage: StageSize): ChooseBox {
  const doneW = 100;
  const gap = 10;
  const rect = { x: 16, y: phoneGeometry(stage).nextY - 26, w: stage.w - 32 - gap - doneW, h: 52 };
  return { ...rect, doneX: rect.x + rect.w + gap, doneW };
}
