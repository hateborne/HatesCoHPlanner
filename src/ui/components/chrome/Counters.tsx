/** The slot and respec counters in their flat frames. */
import { S, vx, vy } from '../../skin/metrics.ts';
import { GameText, useFontsReady } from '../GameText.tsx';
import { FlatFrame } from './Frames.tsx';

/** The props of SlotsAvailable. */
interface SlotsAvailableProps {
  count: number; // the slots left to place (red above 0, green at 0; shown as 0 or more)
  x?: number; // its left edge, in stage px (default: the level screens' counter)
  y?: number; // its top edge (same default)
  w?: number; // its width (same default)
  h?: number; // its height (same default)
}

/** "Slots Available: N": game_12 at s in red (slots left) or green (done), centered in a flat frame. */
export function SlotsAvailable({ count, x = vx(412), y = vy(695), w = vx(200), h = vy(30) }: SlotsAvailableProps) {
  useFontsReady();
  const color = count > 0 ? '#ff0000' : '#00ff00';
  return (
    <>
      <FlatFrame x={x} y={y} w={w} h={h} scale={S} border={color} back="#000" />
      <GameText
        font="game_12"
        scale={S}
        x={x + w / 2}
        y={y + h / 2}
        centerY
        align="center"
        colors={[color, color]}
        text={`Slots Available: ${Math.max(0, count)}`}
        z={2}
      />
    </>
  );
}

/** The props of RespecCounter. */
interface RespecCounterProps {
  lines: string[]; // the game_12 lines, top first (the slot screen's single line, or the power screen's two)
  done: boolean; // the screen is complete (green; the top line reads "Click 'Next' to Continue")
  x?: number; // its left edge, in stage px (default: just above the planner's bottom switches)
  y?: number; // its top edge (same default)
  w?: number; // its width (same default)
  h?: number; // its height (same default)
}

/**
 * A respec screen's counter (uiReSpec.c respec_powerCounter / respec_specCounter): a flat frame,
 * red with red text until the screen is complete, then green with a white first line. The game
 * draws it 45 tall at y 705; here it sits just above the planner's bottom switches.
 */
export function RespecCounter({ lines, done, x = vx(412), y = vy(691), w = vx(200), h = vy(38) }: RespecCounterProps) {
  useFontsReady();
  const color = done ? '#00ff00' : '#ff0000';
  const rows = lines.length === 1 ? [0.5] : [0.3, 0.72];
  return (
    <>
      <FlatFrame x={x} y={y} w={w} h={h} scale={S} border={color} back="#000" />
      {lines.map((t, i) => (
        <GameText
          key={i}
          font="game_12"
          scale={S}
          x={x + w / 2}
          y={y + h * (rows[i] ?? 0.5)}
          centerY
          align="center"
          colors={done && i === 0 ? ['#ffffff', '#ffffff'] : [color, color]}
          text={t}
          z={2}
        />
      ))}
    </>
  );
}
