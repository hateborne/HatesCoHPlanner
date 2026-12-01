import type { Origin } from '../../data/types.ts';
import { setEnh } from '../../engine/actions.ts';
import { ALIGNMENTS, type Alignment } from '../../engine/build.ts';
import { canSlot } from '../../engine/enhance.ts';
import { BuildRules, type BuildEntry } from '../../engine/rules.ts';
import { useStore } from '../../state/store.ts';
import { icon, type Skin } from '../skin/skin.ts';
import { CheckBar } from './CheckBar.tsx';
import { SetTitle } from './Chrome.tsx';
import { S } from '../skin/metrics.ts';

// The character creator's sounds (UI/Hybrid): every bar click plays N_Select (drawHybridBar), an
// origin also plays N_Origin_<origin>; hovering a bar plays N_MouseEnter and leaving N_MouseExit.
export const SELECT = ['n_select'];
/**
 * The sounds an origin bar plays on a click.
 *
 * @param originData The origin.
 * @return The select sound, then the origin's own sound.
 */
export const originSounds = (originData: Origin) => [...SELECT, `n_origin_${originData.n}`];

const ROW = 47;
/** Height of the pane's contents from its top (last alignment bar plus a margin). */
export const ORIGIN_PANEL_H = 420 + 2 * ROW + 50;

/** The props of OriginAlignmentPanel. */
interface OriginAlignmentPanelProps {
  skin: Skin; // the skin its bars and headings are drawn with
  x: number; // the column's left edge, in stage px
  y: number; // the column's top edge, in stage px
  w: number; // the column's width
  k?: number; // size of the bars and their spacing (1: the New Build screen's; the pane is ORIGIN_PANEL_H * k tall)
  originId: number | undefined; // the chosen origin's id, if any
  alignment: Alignment; // the chosen alignment
  onOrigin: (id: number) => void; // called with an origin's id when its bar is picked
  onAlignment: (alignment: Alignment) => void; // called with an alignment when its bar is picked
  onDescription?: (d: { text: string; icon?: string } | null) => void; // called with an origin's help text while it is hovered (null on leave)
}

/**
 * The Origin and Alignment column of the New Build screen: both headings and their bars, laid
 * out from (x, y) in a column `w` wide. Used on the setup screen, in the build overview's
 * Origin / Alignment popout and in the phone menu.
 */
export function OriginAlignmentPanel(props: OriginAlignmentPanelProps) {
  const { skin, x, y, w, k = 1, originId, alignment, onOrigin, onAlignment, onDescription } = props;
  const gd = useStore((s) => s.gd);
  if (!gd) return null;
  return (
    <>
      <SetTitle skin={skin} x={x + 20} y={y + 18 * k} size={12 * 1.2 * S * k} text="Origin" />
      <SetTitle skin={skin} x={x + 20} y={y + 345 * k} size={12 * 1.2 * S * k} text="Alignment" />
      {gd.core.origins.map((originData, i) => (
        <CheckBar
          key={originData.id}
          testId={`origin:${originData.id}`}
          skin={skin}
          x={x + 60 * k}
          y={y + (95 + i * ROW) * k}
          w={w - 100 * k}
          scale={k}
          text={originData.dn}
          state={originData.id === originId ? 'selected' : 'standard'}
          down={originData.id === originId}
          icon={icon('origin', originData.icon)}
          clickSounds={originSounds(originData)}
          hoverSounds
          onClick={() => onOrigin(originData.id)}
          onHover={(on) =>
            onDescription?.(on ? { text: originData.lh || originData.sh, icon: icon('origin', originData.icon) } : null)
          }
        />
      ))}
      {ALIGNMENTS.map((choice, i) => (
        <CheckBar
          key={choice}
          testId={`alignment:${choice}`}
          skin={skin}
          x={x + 60 * k}
          y={y + (420 + i * ROW) * k}
          w={w - 100 * k}
          scale={k}
          text={choice}
          state={choice === alignment ? 'selected' : 'standard'}
          down={choice === alignment}
          clickSounds={SELECT}
          hoverSounds
          onClick={() => onAlignment(choice)}
        />
      ))}
    </>
  );
}

/**
 * Switch the current build's origin (the overview's Origin / Alignment popout and the phone menu).
 *
 * Enhancements only the old origin can use (its DOs / SOs) are listed in a confirmation; Proceed
 * switches and empties those slots, Cancel keeps the old origin.
 *
 * @param id The new origin's id.
 */
export async function changeOrigin(id: number): Promise<void> {
  const { gd, build, setBuild, askConfirm } = useStore.getState();
  if (!gd || !build || id === build.origin) return;
  const originIndex = gd.core.origins.findIndex((o) => o.id === id);
  const bound: { entry: BuildEntry; slot: number }[] = [];
  for (const entry of new BuildRules(gd, build).entries()) {
    entry.slots.forEach((slot, i) => {
      const boost = slot.enh ? gd.powerById.get(slot.enh.boost) : undefined;
      if (boost && !canSlot(gd, entry.power, boost, originIndex)) bound.push({ entry, slot: i });
    });
  }
  if (bound.length) {
    const from = gd.core.origins.find((o) => o.id === build.origin)?.dn ?? 'the old origin';
    const to = gd.core.origins[originIndex]?.dn ?? 'the new origin';
    const ok = await askConfirm({
      title: 'Change origin?',
      text: `Changing from ${from} to ${to} will remove ${bound.length} enhancement${bound.length > 1 ? 's' : ''} bound to ${from}.`,
      okLabel: 'Proceed',
    });
    if (!ok) return;
  }
  let updated = { ...build, origin: id };
  for (const { entry, slot } of bound) updated = setEnh(updated, entry.key, slot, undefined, entry.level);
  setBuild(updated);
}
