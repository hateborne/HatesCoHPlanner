/** The set finder's row of what a swap takes out and what it puts in, each piece with its enhancement tooltip. */
import { useEffect, useMemo } from 'react';
import type { GameData } from '../../../data/gamedata.ts';
import type { Swap } from '../../../engine/finder/pending.ts';
import type { BuildEntry, BuildRules } from '../../../engine/rules.ts';
import type { Archetype } from '../../../data/types.ts';
import { useTooltipLevel } from '../../../state/store.ts';
import { EnhTooltip, usePointer } from '../../components/PowerTooltip.tsx';
import type { Skin } from '../../skin/skin.ts';
import { useHover } from '../../hover.ts';
import { longPress } from '../../press.ts';
import { PLAIN_TEXT } from '../../skin/palette.ts';
import { BoostIcon } from '../EnhancementPicker.tsx';

/** The props of SwapPieces. */
interface SwapPiecesProps {
  gd: GameData; // the game data
  rules: BuildRules; // the build's rules, before any kept swap: the power's slots as the swap found them
  swap: Swap; // the swap shown
  phone: boolean; // the phone layout: larger icons, a long press shows a piece's tooltip
}

/** The props of PieceIcon. */
interface PieceIconProps {
  gd: GameData; // the game data
  entry: BuildEntry; // the power with the slots the piece is read in (before or after the swap)
  slot: number; // the piece's slot
  size: number; // icon size (stage px)
  phone: boolean; // a long press shows the tooltip instead of hovering
  pointer: React.MutableRefObject<{ x: number; y: number }>; // the pointer, in stage px
}

/** One piece, with the enhancement tooltip on hover (desktop) or a long press (phone). */
function PieceIcon({ gd, entry, slot, size, phone, pointer }: PieceIconProps) {
  const boost = gd.powerById.get(entry.slots[slot]?.enh?.boost ?? -1);
  if (!boost) return null;
  // the hover goes only when it is still this piece's (the pointer may already be on the next one)
  const leave = () =>
    useHover.setState((h) => (h.finderEnh?.entry === entry && h.finderEnh.slot === slot ? { finderEnh: null } : h));
  const hover = phone
    ? {}
    : {
        onMouseEnter: () =>
          useHover.setState({ finderEnh: { entry, slot, x: pointer.current.x, y: pointer.current.y } }),
        onMouseLeave: leave,
      };
  return (
    <div
      data-testid="finder:piece"
      {...hover}
      {...longPress(phone ? (pt) => useHover.setState({ press: { kind: 'enh', entry, slot, ...pt } }) : undefined)}
      style={{ flexShrink: 0 }}
    >
      <BoostIcon gd={gd} boost={boost} size={size} lazy />
    </div>
  );
}

/**
 * What a swap takes out of the power, an arrow, then what it puts in, in slot order. A piece taken
 * out is read in the power's slots as they are; a piece put in, in the slots the swap leaves.
 */
export function SwapPieces({ gd, rules, swap, phone }: SwapPiecesProps) {
  const pointer = usePointer();
  // another swap shown, or the pane gone: a piece's tooltip left open goes with it (no mouseleave comes)
  useEffect(() => () => useHover.setState((h) => (h.finderEnh ? { finderEnh: null } : h)), [swap]);
  const sides = useMemo(() => {
    const entry = rules.entries().find((e) => e.key === swap.key);
    if (!entry) return null;
    const slots = entry.slots.slice();
    for (const p of swap.boosts) if (slots[p.slot]) slots[p.slot] = { ...slots[p.slot]!, enh: p.enh };
    const after: BuildEntry = { ...entry, slots };
    return { before: entry, after };
  }, [rules, swap]);
  if (!sides) return null;
  const size = phone ? 34 : 30;
  const out = swap.boosts.filter((p) => sides.before.slots[p.slot]?.enh).map((p) => p.slot);
  return (
    <div data-testid="finder:pieces" style={{ display: 'flex', alignItems: 'center', gap: 3, marginTop: 4 }}>
      {out.length ? (
        <>
          {out.map((slot) => (
            <PieceIcon
              key={`out:${slot}`}
              gd={gd}
              entry={sides.before}
              slot={slot}
              size={size}
              phone={phone}
              pointer={pointer}
            />
          ))}
          {/* the arrow the gains and losses write between before and after */}
          <span style={{ flexShrink: 0, margin: '0 6px', color: PLAIN_TEXT, fontSize: phone ? 19 : 16 }}>-&gt;</span>
        </>
      ) : null}
      {swap.boosts.map((p) => (
        <PieceIcon
          key={`in:${p.slot}`}
          gd={gd}
          entry={sides.after}
          slot={p.slot}
          size={size}
          phone={phone}
          pointer={pointer}
        />
      ))}
    </div>
  );
}

/** The props of PieceTooltip. */
interface PieceTooltipProps {
  gd: GameData; // the game data
  skin: Skin; // the skin of the hover box
  at: Archetype; // the build's archetype
  level: number; // 0-based level the piece is read at (the build's last)
}

/** The tooltip of the piece under the pointer in the gains and losses pane (desktop; the only part that follows the pointer). */
export function PieceTooltip({ gd, skin, at, level }: PieceTooltipProps) {
  const shown = useHover((h) => h.finderEnh);
  const tooltipLevel = useTooltipLevel();
  if (!shown || tooltipLevel === 'off') return null;
  return (
    <EnhTooltip
      key={`${shown.entry.key}:${shown.slot}:${shown.entry.slots[shown.slot]?.enh?.boost}`}
      gd={gd}
      skin={skin}
      at={at}
      slots={shown.entry.slots}
      slot={shown.slot}
      level={level}
      x={shown.x}
      y={shown.y}
    />
  );
}
