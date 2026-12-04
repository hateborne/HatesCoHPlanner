/**
 * The overview's totals box while the set finder's powers to consider are picked: a heading, the
 * powers picked so far and Done. Kept apart from the finder's pane so the overview draws it without
 * loading the pane.
 */
import { useEffect, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { GameData } from '../../data/gamedata.ts';
import { finishPicking, useFinderOpen } from '../../state/finderopen.ts';
import { InfoButton } from '../components/Chrome.tsx';
import { GameScroll } from '../components/GameScroll.tsx';
import { TitleText } from '../components/GameText.tsx';
import { STAGE_H, STAGE_W } from '../skin/metrics.ts';
import { PLAIN_TEXT } from '../skin/palette.ts';
import { icon, type Skin } from '../skin/skin.ts';

// the heading's text: the totals' section headings' size
const HEADING_PX = 20;
// the heading's line, and Done's row under the list (stage px, before the zoom)
const HEADING_H = 44;
const DONE_H = 44;
const DONE_W = 140;

/** A box the picking blur leaves clear (stage px). */
interface ClearBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

// how far the stage around the clear boxes is blurred
const BLUR = 'blur(4px)';
// over the title bar (30) and the bottom row's buttons (40); under a fading notice (50) and tooltips (65)
const BLUR_Z = 45;

/**
 * Blurs the whole stage but the boxes where powers are picked (the desktop's power sets and totals
 * box), gaps between them included, so what doesn't answer while picking reads as out of play. One
 * layer, its boxes cut out of it (even-odd), so they are never filtered. It takes the pointer over
 * what it blurs (no hover, no click there); the cut-out boxes pass it through.
 *
 * @param clear The boxes left clear.
 */
export function PickingBlur({ clear }: { clear: ClearBox[] }) {
  const holes = clear.map((r) => `M${r.x} ${r.y}h${r.w}v${r.h}h${-r.w}Z`).join('');
  return (
    <div
      className="abs"
      data-testid="finder:picking:blur"
      style={{
        left: 0,
        top: 0,
        width: STAGE_W,
        height: STAGE_H,
        zIndex: BLUR_Z,
        backdropFilter: BLUR,
        clipPath: `path(evenodd, "M0 0H${STAGE_W}V${STAGE_H}H0Z${holes}")`,
      }}
    />
  );
}

/** The props of PowersToConsider. */
interface PowersToConsiderProps {
  gd: GameData; // the build's game data, for the powers' names and icons
  skin: Skin; // the skin of the scroll bar and the Done button
  left: number; // the box's inside (stage px)
  top: number;
  width: number;
  height: number;
  barX: number; // where the list's scroll bar sits (GameScroll's barX)
  zoom?: number; // the text's zoom (the phone's larger totals text)
  main?: boolean; // the desktop's: read out, with Done (a phone's strip has its own, under every tab)
}

/**
 * The totals box's contents while powers are picked: "Select Powers to Consider", each power picked
 * so far in the order picked (with its icon), and on the desktop Done, which brings the set
 * finder's pane back.
 */
export function PowersToConsider({ gd, skin, left, top, width, height, barX, zoom = 1, main }: PowersToConsiderProps) {
  const chosenPowers = useFinderOpen(useShallow((s) => s.chosenPowers));
  // the pane that held the keyboard's place is gone: Done takes it, so it is one key away and not
  // behind every power of the build
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (main) ref.current?.querySelector<HTMLElement>('button, [role="button"]')?.focus();
  }, [main]);
  const iconPx = Math.round(24 * zoom);
  const listTop = top + HEADING_H * zoom;
  const listH = height - (HEADING_H + (main ? DONE_H : 0)) * zoom;
  return (
    <div
      ref={ref}
      data-testid={main ? 'finder:picking' : 'finder:picking:list'}
      role={main ? 'status' : undefined}
      aria-label={
        main
          ? `Select powers to consider: ${chosenPowers.length} picked. Done or Escape returns to the set finder.`
          : undefined
      }
    >
      <div
        className="abs"
        style={{
          left,
          top,
          width,
          height: HEADING_H * zoom,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <TitleText style={{ fontSize: HEADING_PX * zoom }}>Select Powers to Consider</TitleText>
      </div>
      <GameScroll skin={skin} left={left} top={listTop} width={width} height={listH} barX={barX}>
        <div style={{ fontFamily: "'Montreal'", fontSize: 16 * zoom, lineHeight: 1.3, color: PLAIN_TEXT }}>
          {chosenPowers.map((p) => {
            const power = gd.power(p.power);
            return (
              <div
                key={`${p.key}:${p.power}`}
                data-testid={`considered:${p.key}`}
                style={{ display: 'flex', alignItems: 'center', gap: 8 * zoom, padding: `${3 * zoom}px 0` }}
              >
                <div
                  className="sprite"
                  style={{
                    position: 'static',
                    flex: 'none',
                    width: iconPx,
                    height: iconPx,
                    backgroundImage: `url(${icon('powers', power.icon || 'power_missing')})`,
                  }}
                />
                {power.dn}
              </div>
            );
          })}
        </div>
      </GameScroll>
      {/* InfoButton is centered on its point */}
      {main ? (
        <InfoButton
          skin={skin}
          x={left + width / 2}
          y={top + height - DONE_H / 2}
          w={DONE_W}
          h={32}
          text="Done"
          pulse
          onClick={finishPicking}
        />
      ) : null}
    </div>
  );
}
