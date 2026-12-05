/** What shows in the set finder's place on a phone while the player picks the powers to consider on the overview. */
import { useEffect, useRef } from 'react';
import { finishPicking, useFinderOpen } from '../../../state/finderopen.ts';
import { FlatFrame, InfoButton } from '../../components/Chrome.tsx';
import { GameText } from '../../components/GameText.tsx';
import { useStage } from '../../components/Stage.tsx';
import { S } from '../../skin/metrics.ts';
import type { Skin } from '../../skin/skin.ts';
import { chooseBox } from '../finderchoose.ts';

/** The props of ChoosePowers. */
interface ChoosePowersProps {
  skin: Skin; // the skin of the Done button
}

/**
 * What shows in the pane's place on a phone while the player clicks the powers to consider on the
 * overview: a box (chooseBox; red until a power is picked, then green), and Done beside it, which
 * brings the pane back. The desktop has the overview's totals box instead (PowersToConsider), and a
 * phone's Totals tab lists the powers picked as well.
 */
export function ChoosePowers({ skin }: ChoosePowersProps) {
  const stage = useStage();
  const chosenCount = useFinderOpen((s) => s.chosenPowers.length);
  const color = chosenCount > 0 ? '#00ff00' : '#ff0000';
  const box = chooseBox(stage);
  // the pane that held the keyboard's place is gone: Done takes it, so it is one key away and not
  // behind every power of the build
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.querySelector<HTMLElement>('button, [role="button"]')?.focus(), []);
  if (!stage.phone) return null;
  return (
    // read out as it changes: what to do, and how many powers are picked
    <div
      ref={ref}
      data-testid="finder:picking"
      className="abs"
      role="status"
      aria-label={`Select powers to consider: ${chosenCount} picked. Done or Escape returns to the set finder.`}
      style={{ left: 0, top: 0, zIndex: 60 }}
    >
      <div
        className="abs"
        style={{ left: 0, top: box.y - 10, width: stage.w, height: box.h + 20, background: '#000' }}
      />
      <FlatFrame x={box.x} y={box.y} w={box.w} h={box.h} scale={S} border={color} back="#000" />
      <GameText
        font="game_12"
        scale={S}
        x={box.x + box.w / 2}
        y={box.y + box.h / 2}
        centerY
        align="center"
        colors={[color, color]}
        text="Select Powers to Consider"
        z={2}
      />
      {/* InfoButton is centered on its point */}
      <InfoButton
        skin={skin}
        x={box.doneX + box.doneW / 2}
        y={box.y + box.h / 2}
        w={box.doneW}
        h={box.h}
        text="Done"
        onClick={finishPicking}
      />
    </div>
  );
}
