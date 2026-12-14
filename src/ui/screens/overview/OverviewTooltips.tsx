/** The overview's tooltips layer: the power and enhancement hover boxes. */
import { useShallow } from 'zustand/react/shallow';
import type { GameData } from '../../../data/gamedata.ts';
import type { Build } from '../../../engine/build.ts';
import type { BuildRules } from '../../../engine/rules.ts';
import { useTooltipLevel } from '../../../state/store.ts';
import { DescriptionTooltip, EnhTooltip, SlotTooltip, useShiftHint } from '../../components/PowerTooltip.tsx';
import { AdvancedInfo } from '../../components/PowerInfoView.tsx';
import type { Skin } from '../../skin/skin.ts';
import { useHover } from '../../hover.ts';
import { useSlotDrag } from './SlotDrag.tsx';

/** The props of OverviewTooltips. */
interface OverviewTooltipsProps {
  gd: GameData; // the game data
  skin: Skin; // the skin of the hover boxes
  build: Build; // the build, for its archetype
  rules: BuildRules; // the build's rules, for the Advanced view
  end: number; // the level the enhancement and Advanced boxes read the build at (its end level)
}

/** The power / enhancement hover boxes; the only part of the overview that follows the pointer. */
export function OverviewTooltips({ gd, skin, build, rules, end }: OverviewTooltipsProps) {
  const { tooltip, ringTooltip } = useHover(useShallow((h) => ({ tooltip: h.tooltip, ringTooltip: h.ringTooltip })));
  const tooltipLevel = useTooltipLevel();
  const hint = useShiftHint();
  // no hover box while a slot is dragged: the slot and where it lands are what to see
  const dragging = useSlotDrag((s) => s.drag !== null);
  if (dragging) return null;
  return (
    <>
      {ringTooltip && tooltipLevel !== 'off' ? (
        <EnhTooltip
          key={`${ringTooltip.entry.key}:${ringTooltip.slot}`}
          gd={gd}
          skin={skin}
          at={gd.archetype(build.at)}
          slots={ringTooltip.entry.slots}
          slot={ringTooltip.slot}
          level={end}
          x={ringTooltip.x}
          y={ringTooltip.y}
        />
      ) : null}
      {tooltip && tooltipLevel === 'basic' ? (
        <DescriptionTooltip
          skin={skin}
          power={tooltip.entry.power}
          x={tooltip.x}
          y={tooltip.y}
          avoid={tooltip.anchor}
          hint={hint}
        />
      ) : null}
      {tooltip && tooltipLevel === 'advanced' ? (
        <SlotTooltip
          gd={gd}
          skin={skin}
          power={tooltip.entry.power}
          x={tooltip.x}
          y={tooltip.y}
          avoid={tooltip.anchor}
          advanced={
            <AdvancedInfo gd={gd} at={gd.archetype(build.at)} entry={tooltip.entry} level={end} rules={rules} />
          }
        />
      ) : null}
    </>
  );
}
