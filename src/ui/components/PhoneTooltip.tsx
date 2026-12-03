import type { ReactNode } from 'react';
import type { GameData } from '../../data/gamedata.ts';
import type { Archetype } from '../../data/types.ts';
import type { BuildRules } from '../../engine/rules.ts';
import { useEscape } from '../escape.ts';
import { useHover, type PressTooltip } from '../hover.ts';
import type { Skin } from '../skin/skin.ts';
import { PetPowerDetails } from './PetCard.tsx';
import { AdvancedInfo } from './PowerInfoView.tsx';
import { EnhDetails, SetDetails, SlotDetails } from './PowerTooltip.tsx';
import { useStage } from './Stage.tsx';
import { Backdrop } from './Backdrop.tsx';
import { ISSUE, TOOLTIP_DIVIDER } from '../skin/palette.ts';
import type { Point } from '../stagelayout.ts';

// the box's text size (stage px; about 14 px on a phone) and its gap from the finger
const PX = 18;
const GAP = 44;
const MARGIN = 12;

/** Close the long-press tooltip. */
const closeTooltip = () => useHover.setState({ press: null });

/** The props of PhoneTooltipLayer. */
interface PhoneTooltipLayerProps {
  gd: GameData; // the game data
  skin: Skin; // the skin its box is drawn with
  at: Archetype; // the build's archetype (the detailed numbers and enhancement values)
  level: number; // 0-based level the numbers are shown at (the overview: the build's last level; a level-up screen: its step's)
  rules: BuildRules; // rules view of the build on screen (its damage boosts, for a power's info)
}

/**
 * Phones: the tooltip a long press opened (useHover.press), in place of the desktop's hover
 * tooltips. It sits above or below the finger, whichever has more room, scrolls when it is long,
 * and closes on a tap anywhere (or Escape). A screen mounts one; a panel drawn over that screen
 * (the set finder) mounts its own, since the screen's would be under it.
 */
export function PhoneTooltipLayer({ gd, skin, at, level, rules }: PhoneTooltipLayerProps) {
  const press = useHover((h) => h.press);
  if (!press || press.kind === 'set') return null; // a set's bonuses: the picker's own layer
  return <PhoneTooltip gd={gd} skin={skin} at={at} level={level} rules={rules} press={press} />;
}

/** The props of PhoneBoostSetTooltipLayer. */
interface PhoneBoostSetTooltipLayerProps {
  gd: GameData; // the game data
  skin: Skin; // the skin its box is drawn with
}

/**
 * Phones: the box a long press on a set's name opened in the enhancement picker (its bonuses).
 * Drawn inside the picker, which covers the overview's own layer; it closes as that one does,
 * and leaves the picker open.
 */
export function PhoneBoostSetTooltipLayer({ gd, skin }: PhoneBoostSetTooltipLayerProps) {
  const press = useHover((h) => h.press);
  if (!press || press.kind !== 'set') return null;
  return (
    <PhoneTooltipBox skin={skin} press={press}>
      <SetDetails gd={gd} boostSet={press.boostSet} lines={press.lines} />
    </PhoneTooltipBox>
  );
}

/** The props of PhoneTooltip. */
interface PhoneTooltipProps {
  gd: GameData; // the game data
  skin: Skin; // the UI skin
  at: Archetype; // the build's archetype
  level: number; // 0-based level the numbers are shown at
  rules: BuildRules; // the build's rules
  press: PressTooltip; // the long press, saying what was pressed and where
}

/**
 * Phones: the long-press tooltip for a power, a slotted enhancement, a pet power or a plain text.
 */
function PhoneTooltip({ gd, skin, at, level, rules, press }: PhoneTooltipProps) {
  let body;
  if (press.kind === 'power') {
    body = (
      <>
        {press.notes.map((note, i) => (
          <div key={i} style={{ color: ISSUE, marginBottom: '0.4em' }}>
            {note}
          </div>
        ))}
        <SlotDetails gd={gd} power={press.entry.power} longColor={skin.description} />
        <div style={{ borderTop: `1px solid ${TOOLTIP_DIVIDER}`, margin: '0.8em 0' }} />
        <AdvancedInfo gd={gd} at={at} entry={press.entry} level={level} rules={rules} />
      </>
    );
  } else if (press.kind === 'enh') {
    body = <EnhDetails gd={gd} at={at} slots={press.entry.slots} slot={press.slot} level={level} />;
  } else if (press.kind === 'petPower') {
    body = <PetPowerDetails gd={gd} at={at} card={press.card} power={press.power} />;
  } else if (press.kind === 'text') {
    body = <div style={{ whiteSpace: 'pre-line' }}>{press.text}</div>;
  }
  return (
    <PhoneTooltipBox skin={skin} press={press}>
      {body}
    </PhoneTooltipBox>
  );
}

/** The props of PhoneTooltipBox. */
interface PhoneTooltipBoxProps {
  skin: Skin; // the skin its box is drawn with
  press: Point; // where the press was (window px)
  children: ReactNode; // what the box shows
}

/**
 * The long-press tooltip's box: above or below the press point, whichever has more room, over a
 * layer that closes it on a tap anywhere. Escape closes it too.
 */
function PhoneTooltipBox({ skin, press, children }: PhoneTooltipBoxProps) {
  const stage = useStage();
  useEscape(closeTooltip);
  // the press point in stage px
  const wrap = typeof document !== 'undefined' ? document.querySelector('.stage')?.parentElement : null;
  const r = wrap?.getBoundingClientRect();
  const y = r && r.height ? ((press.y - r.top) / r.height) * stage.h : stage.h / 2;
  const below = y < stage.h / 2;
  const place = below
    ? { top: y + GAP, maxHeight: stage.h - (y + GAP) - MARGIN }
    : { bottom: stage.h - (y - GAP), maxHeight: y - GAP - MARGIN };
  return (
    <>
      {/* a tap anywhere closes it, and does nothing else */}
      <Backdrop zIndex={66} popup={false} onClick={closeTooltip} />
      <div
        className="abs scroll-y"
        role="tooltip"
        onClick={closeTooltip}
        style={{
          left: MARGIN,
          width: stage.w - 2 * MARGIN,
          ...place,
          zIndex: 67,
          boxSizing: 'border-box',
          padding: `${PX * 0.6}px ${PX * 0.8}px`,
          background: skin.panel,
          border: `2px solid ${skin.panelBorder}`,
          borderRadius: PX * 0.6,
          fontFamily: "'Montreal'",
          fontSize: PX,
          lineHeight: 1.3,
          color: '#ffffff',
        }}
      >
        {children}
      </div>
    </>
  );
}
