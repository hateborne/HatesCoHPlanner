import { useShallow } from 'zustand/react/shallow';
import { useStore } from '../../state/store.ts';
import { vx, vy } from '../skin/metrics.ts';
import type { Skin } from '../skin/skin.ts';
import { InfoButton } from './Chrome.tsx';
import { useStage } from './Stage.tsx';

/** The props of StopButtons. */
interface StopButtonsProps {
  skin: Skin; // the skin its button is drawn with
}

/**
 * Planner extra on the desktop level-up screens: View Build at the top center. It ends the build
 * at the current level (for planning a level 20 or 35 character); the overview then hides the
 * later levels and offers Continue Leveling (and Save / Share). Shown while leveling only, not
 * when a level was reopened from the overview. Phones have it in the menu pane (Settings.tsx).
 */
export function StopButtons({ skin }: StopButtonsProps) {
  const { level, stopHere } = useStore(useShallow((s) => ({ level: s.level, stopHere: s.stopHere })));
  const stage = useStage();
  if (stage.phone || level?.mode !== 'wizard') return null;
  // a respec draws "Current Respec Level" at the top center and a long slot-screen title: sit right of both
  const x = level.flow ? vx(700) : stage.w / 2;
  return (
    <InfoButton skin={skin} x={x} y={vy(22)} w={vx(110)} h={vy(26)} text="View Build" onClick={() => stopHere(false)} />
  );
}
