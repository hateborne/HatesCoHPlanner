/** An enhancement slot's ring or slotted piece, with the piece's level number and the slot's grow-in. */
import { useLayoutEffect, useRef, type RefObject } from 'react';
import { S, vs } from '../../skin/metrics.ts';
import { icon as iconUrl, ui, type Skin } from '../../skin/skin.ts';
import type { EnhLevelLabel, EnhLevelTone } from '../../../engine/enhance.ts';
import { longPress, pressKeys, touchPress } from '../../press.ts';
import { GameText } from '../GameText.tsx';
import { Sprite } from '../Sprite.tsx';
import type { Point } from '../../stagelayout.ts';

// EnhncTray_Ring is 70 px across; a slotted piece is drawn at 1.1x the ring's scale
// (drawMenuEnhancement, uiCombineSpec.c)
const RING_PX = 70;
const ENH_SCALE = 1.1;

// drawEnhancementOriginLevelEx's level number: game_9 at text scale 1.1 (uiEnhancementDraw's
// textScale from drawMenuEnhancement), colored by font_color
const LEVEL_TEXT_SCALE = 1.1;
const LEVEL_COLORS: Record<EnhLevelTone, [string, string]> = {
  paragon: ['#00deff', '#00deff'], // CLR_PARAGON
  even: ['#ffffff', '#88b6ff'], // CLR_WHITE over 0x88b6ff
  below: ['#ffff00', '#ffff00'], // CLR_YELLOW
  above: ['#00ff00', '#00ff00'], // CLR_GREEN
  unusable: ['#ff0000', '#ff0000'], // CLR_RED
};
// phones: the level numbers grow with the 56 px finger-sized rings, from the build screen's
// desktop ring (vs(35) x .88), the same on every screen
export const PHONE_LEVEL_SCALE = LEVEL_TEXT_SCALE * S * (56 / (vs(35) * 0.88));

/** The props of EnhLevelText. */
interface EnhLevelTextProps {
  label: EnhLevelLabel; // the number, its place and color (enhLevelLabel)
  c: number; // the piece's center in the ring's box (stage px)
  k: number; // stage px per texture px of the piece
  scale: number; // the text's draw scale in stage px (1.1 x s on desktop)
}

/**
 * A slotted enhancement's level number, placed as drawEnhancementOriginLevelEx places it for a
 * piece drawn at scale 1 and up, which a ring is at the 3840x2160 reference resolution (its sc
 * there is 0.55 x 2.8125 real px per texture px).
 *
 * An IO's baseline sits 11.5 x text scale below the piece's top edge (frameHeight / 2 = 32
 * texture px above the center), centered on the piece; any other's 2 texture px above its bottom
 * edge, 0.2 texture px right of center. The reference screenshot puts an IO's number within 1px of
 * this. The game would also draw an E_Number_Frame_2digit plate under the number at this scale,
 * but Homecoming's screens show none, so none is drawn here.
 */
function EnhLevelText({ label, c, k, scale }: EnhLevelTextProps) {
  const y = label.top ? c - 32 * k + 11.5 * scale : c + 30 * k;
  const x = label.top ? c : c + 0.2 * k;
  return (
    <GameText
      font="game_9"
      scale={scale}
      x={x}
      y={y}
      align="center"
      colors={LEVEL_COLORS[label.tone]}
      text={label.text}
      z={5}
    />
  );
}

// uiLevelSpec.c enhancementAnim_update: a new slot's scale grows by ENHANCE_GROW_SPEED (.1) per
// tick from 0, so 10 ticks; the slots already there slide by ENHANCE_MOVE_SPEED (10 virtual units)
// per tick, so one SPEC_W (36) step takes 3.6 ticks
const GROW_MS = (1 / 0.1) * (1000 / 30);
const SLIDE_MS = (36 / 10) * (1000 / 30);

/**
 * Grow an element from scale 0 to 1, linearly over GROW_MS from `born` (a remount part-way
 * through carries on from where it was; one after the end does nothing).
 *
 * @param ref The element.
 * @param born performance.now() when it was added, or undefined for no growth.
 */
function useGrowIn(ref: RefObject<HTMLDivElement | null>, born: number | undefined): void {
  // before paint, so a new ring never shows one frame at full size
  useLayoutEffect(() => {
    const element = ref.current;
    if (born === undefined || !element?.animate) return;
    const into = performance.now() - born;
    if (into >= GROW_MS) return;
    const animation = element.animate([{ transform: 'scale(0)' }, { transform: 'scale(1)' }], {
      duration: GROW_MS,
      delay: -into,
      easing: 'linear',
    });
    return () => animation.cancel();
  }, [ref, born]);
}

/** The props of SlotRing. */
interface SlotRingProps {
  x: number; // its center x, in stage px
  y: number; // its center y
  size?: number; // its width and height (default vs(35))
  enhIcon?: string; // the sprite source of the slotted enhancement's icon (none: the empty ring is drawn)
  frames?: [string, string]; // the icon names of the slotted enhancement's left and right frame halves
  pog?: string; // the icon name of the slotted enhancement's type disc
  level?: EnhLevelLabel; // the slotted enhancement's level number (enhLevelLabel), drawn over it
  levelScale?: number; // the level number's draw scale in stage px (default 1.1 x s, the game's)
  pending?: boolean; // an empty ring drawn with the ring highlight
  born?: number; // a slot just added on the slot screen: performance.now() of the click; it grows in as enhancementAnim does
  slide?: boolean; // move to a new x at the slot screen's slide speed instead of jumping
  onClick?: () => void; // called on a click or key press
  onRightClick?: () => void; // called on a right click (not on a long touch)
  onLongPress?: (pt: Point) => void; // called with the press point on a long press (touch)
  onHover?: (on: boolean) => void; // called with true when the pointer enters it and false when it leaves
  onPointerDown?: (e: React.PointerEvent) => void; // a press on it (the overview's slot drag starts here)
  title?: string; // its hover title and accessible name (default "Enhancement slot")
  skin?: Skin; // the skin whose ring textures it uses
  testId?: string; // data-testid for the browser tests (e2e/)
}

/**
 * An enhancement slot: the tray ring over its hole while empty; a slotted piece is drawn in its
 * place, not inside it.
 *
 * As drawMenuEnhancement does: no ring under a piece, and the piece at 1.1x the ring's scale, so
 * an IO's 64 px frame reaches just past where the ring's edge would be.
 */
export function SlotRing({
  x,
  y,
  size = vs(35),
  enhIcon,
  frames,
  pog,
  level,
  levelScale = LEVEL_TEXT_SCALE * S,
  pending,
  born,
  slide,
  onClick,
  onRightClick,
  onLongPress,
  onHover,
  onPointerDown,
  title,
  skin,
  testId,
}: SlotRingProps) {
  const ref = useRef<HTMLDivElement>(null);
  useGrowIn(ref, born);
  const k = (size / RING_PX) * ENH_SCALE; // stage px per texture px of the piece
  const c = size / 2;
  return (
    <div
      ref={ref}
      className="abs"
      title={title}
      data-testid={testId}
      onClick={onClick}
      onPointerDown={onPointerDown}
      onMouseEnter={onHover ? () => onHover(true) : undefined}
      onMouseLeave={onHover ? () => onHover(false) : undefined}
      onContextMenu={
        onRightClick
          ? (e) => {
              e.preventDefault();
              e.stopPropagation();
              // a long touch on Android arrives as a contextmenu: it is not a right-click
              if (!touchPress()) onRightClick();
            }
          : undefined
      }
      {...pressKeys(onClick, onRightClick, title ?? 'Enhancement slot')}
      {...longPress(onLongPress)}
      style={{
        left: x - size / 2,
        top: y - size / 2,
        width: size,
        height: size,
        cursor: onClick ? 'pointer' : 'default',
        zIndex: 8,
        transition: slide ? `left ${SLIDE_MS}ms linear` : undefined,
      }}
    >
      {enhIcon ? (
        <>
          {/* drawEnhancementOriginLevelEx: frame halves (32 x 64 each), then the type disc (48), then the icon (46) */}
          {frames?.[0] ? (
            <Sprite source={iconUrl('enh', frames[0])} x={c - 32 * k} y={c - 32 * k} w={32 * k} h={64 * k} z={1} />
          ) : null}
          {frames?.[1] ? (
            <Sprite source={iconUrl('enh', frames[1])} x={c} y={c - 32 * k} w={32 * k} h={64 * k} z={1} />
          ) : null}
          {pog ? (
            <Sprite source={iconUrl('enh', pog)} x={c - 24 * k} y={c - 24 * k} w={48 * k} h={48 * k} z={2} />
          ) : null}
          <Sprite source={enhIcon} x={c - 23 * k} y={c - 23 * k} w={46 * k} h={46 * k} z={3} />
          {level ? <EnhLevelText label={level} c={c} k={k} scale={levelScale} /> : null}
        </>
      ) : (
        <>
          <Sprite
            source={ui('creation/enhancements/enhnctray_ringhole', skin)}
            x={size * 0.04}
            y={size * 0.04}
            w={size * 0.92}
            h={size * 0.92}
            z={0}
          />
          <Sprite
            source={ui(
              pending ? 'creation/enhancements/enhnctray_ring_highlight' : 'creation/enhancements/enhnctray_ring',
              skin,
            )}
            x={0}
            y={0}
            w={size}
            h={size}
            z={4}
          />
        </>
      )}
    </div>
  );
}
