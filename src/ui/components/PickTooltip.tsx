import { useMemo } from 'react';
import type { GameData } from '../../data/gamedata.ts';
import type { Power } from '../../data/types.ts';
import type { BuildEntry, BuildRules } from '../../engine/rules.ts';
import { useHover } from '../hover.ts';
import type { Skin } from '../skin/skin.ts';
import { useTooltipLevel } from '../../state/store.ts';
import { AdvancedInfo } from './PowerInfoView.tsx';
import { SlotTooltip, usePointer } from './PowerTooltip.tsx';
import { useStage } from './Stage.tsx';
import type { Point } from '../stagelayout.ts';

/**
 * The build entry a power-picking screen's tooltip describes: the power as the build has it (with
 * its slots), or, not taken yet, unenhanced at the pick's level.
 *
 * @param entries The build's entries.
 * @param power The power.
 * @param level 0-based level of the pick being made.
 * @return The entry.
 */
export function entryForPick(entries: BuildEntry[], power: Power, level: number): BuildEntry {
  return (
    entries.find((e) => e.power.id === power.id) ?? {
      key: `power:${power.id}`,
      power,
      level,
      slots: [],
      source: 'pick',
    }
  );
}

/**
 * Phones: open the long-press tooltip for a power on a power-picking screen.
 *
 * @param rules Rules of the build before this pick.
 * @param power The pressed power.
 * @param pickIndex The pick being made.
 * @param pt The press point (window px).
 * @param why Why it can't be picked, if it can't (shown in red at the top).
 */
export function pressPickTooltip(rules: BuildRules, power: Power, pickIndex: number, pt: Point, why?: string): void {
  useHover.setState({
    press: {
      kind: 'power',
      entry: entryForPick(rules.entries(), power, rules.pickLevel(pickIndex)),
      notes: why ? [why] : [],
      ...pt,
    },
  });
}

/** The props of PickTooltip. */
interface PickTooltipProps {
  gd: GameData; // the game data
  skin: Skin; // the current skin (the box's colours)
  rules: BuildRules; // rules of the build before this pick (a power already in it keeps its slots)
  pickIndex: number; // the pick being made: the numbers are at its level
}

/**
 * The Advanced power tooltip on the power-picking screens (Choose a New Power, Choose a Pool Power
 * Set): while tooltips are Advanced, or Enabled with Shift held, the hovered power's slot details
 * and detailed numbers, the same box the build overview shows.
 *
 * The Enabled tooltip is left out here: these screens already describe the hovered power in their
 * box at the bottom. Phones have no hover: a long press opens the same details there
 * (pressPickTooltip, PhoneTooltipLayer).
 */
export function PickTooltip({ gd, skin, rules, pickIndex }: PickTooltipProps) {
  const description = useHover((h) => h.description);
  const power = description?.power;
  const tooltipLevel = useTooltipLevel();
  const mouse = usePointer();
  const { phone } = useStage();
  const entries = useMemo(() => rules.entries(), [rules]);
  if (!power || tooltipLevel !== 'advanced' || phone) return null;
  const level = rules.pickLevel(pickIndex);
  const entry = entryForPick(entries, power, level);
  return (
    <SlotTooltip
      gd={gd}
      skin={skin}
      power={power}
      x={mouse.current.x}
      y={mouse.current.y}
      avoid={description?.anchor}
      advanced={<AdvancedInfo gd={gd} at={rules.at} entry={entry} level={level} rules={rules} />}
    />
  );
}
