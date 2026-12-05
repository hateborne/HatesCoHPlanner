import { useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { BuildRules } from '../../engine/rules.ts';
import { computeTotals, strengthCapped } from '../../engine/totals.ts';
import { previewBuild, stepsOf, useStore } from '../../state/store.ts';
import type { Skin } from '../skin/skin.ts';
import { MenuFrame } from './Chrome.tsx';
import { TitleText } from './GameText.tsx';
import { PetPanelLayer, usePetCards } from './PetCard.tsx';
import { skinOf } from '../../engine/build.ts';
import { SKINS } from '../skin/skin.ts';
import { COMBAT_GAP, CombatSwitch, combatRow, TotalsPanel } from './TotalsPanel.tsx';
import { phoneGeometry } from './Phone.tsx';
import { useStage } from './Stage.tsx';
import { pressKeys } from '../press.ts';
import { useCombat } from '../../state/combat.ts';

// phones: the tab over the panel's right edge, in stage px
const PHONE_TAB = { w: 40, h: 150 };
// desktop: the tab below the power columns (Choose a New Power's end at 864, the slot screens' pool
// column at 754) and above the bottom bar (1061), narrow enough to touch only the info box's
// border: higher up it hid the pool column's scroll bar
const DESKTOP_TAB = { top: 866, w: 38, h: 190 };
// the tab's border (its right side open): the lettering's line is the width inside it, so it centers
const TAB_BORDER = 3;

/** The props of SideTotals. */
interface SideTotalsProps {
  skin: Skin; // the current skin (the tab and pane colours)
}

/**
 * Collapsible totals tab on the right edge of the level-up screens: the game's screens have no
 * room for totals, so they slide out over the screen on demand.
 */
export function SideTotals({ skin }: SideTotalsProps) {
  const { gd, steps, level } = useStore(useShallow((s) => ({ gd: s.gd, steps: s.steps, level: s.level })));
  const [totalsOpen, setTotalsOpen] = useState(false);
  const stage = useStage();
  const preview = useMemo(() => {
    if (!totalsOpen || !gd || !level) return null;
    const build = previewBuild(gd, steps, level);
    const stepLevel = stepsOf(steps, level)[level.step]?.level ?? 49;
    return { build, stepLevel, rules: new BuildRules(gd, build) };
  }, [totalsOpen, gd, steps, level]);
  const outOfCombat = useCombat((s) => s.outOfCombat);
  const totals = useMemo(
    () => (preview && gd ? computeTotals(gd, preview.rules, preview.build, preview.stepLevel, outOfCombat) : null),
    [preview, gd, outOfCombat],
  );
  // the powers at their recharge cap, at the step's level
  const capped = useMemo(
    () => (preview && gd && totals ? strengthCapped(gd, preview.rules, totals, preview.stepLevel) : []),
    [preview, gd, totals],
  );
  const pets = usePetCards(gd, preview?.rules ?? null, preview?.build ?? null, preview?.stepLevel ?? 49);
  if (!gd) return null;
  // shows or hides the totals panel
  const toggle = () => setTotalsOpen(!totalsOpen);
  const line = phoneGeometry(stage).line;
  const zoom = stage.phone ? 1.15 : 1;
  const tab = stage.phone ? { ...PHONE_TAB, top: Math.round(stage.h * 0.3) } : DESKTOP_TAB;
  const panel = stage.phone
    ? { top: line + 6, w: stage.w - PHONE_TAB.w - 6, h: stage.h - line - 6 - 110 }
    : { top: 90, w: 470, h: 930 };
  return (
    <>
      <div
        className="abs"
        onClick={toggle}
        {...pressKeys(toggle, undefined, totalsOpen ? 'Hide totals' : 'Show totals')}
        style={{
          right: 0,
          top: tab.top,
          width: tab.w,
          height: tab.h,
          cursor: 'pointer',
          zIndex: 60,
          writingMode: 'vertical-rl',
          textAlign: 'center',
          fontSize: stage.phone ? 20 : 24,
          lineHeight: `${tab.w - TAB_BORDER}px`,
          fontFamily: "'ParagonCity', 'MontrealHeavy', sans-serif",
          border: `${TAB_BORDER}px solid var(--menu-border)`,
          borderRight: 'none',
          borderRadius: '16px 0 0 16px',
          background: skin.panel,
          backgroundClip: 'padding-box',
        }}
        title={totalsOpen ? 'Hide totals' : 'Show totals at this level'}
      >
        <TitleText style={{ transform: 'none' }}>TOTALS</TitleText>
      </div>
      {totalsOpen && totals ? (
        <div className="abs" style={{ right: tab.w, top: panel.top, width: panel.w, height: panel.h, zIndex: 60 }}>
          <MenuFrame x={0} y={0} w={panel.w} h={panel.h} skin={skin} style={{ background: skin.panel }} />
          <CombatSwitch skin={skin} left={18} top={8} width={panel.w - 50} scale={zoom} capped={capped} />
          <div
            className="abs scroll-y"
            style={{
              left: 18,
              top: 8 + (combatRow(stage.phone) + COMBAT_GAP) * zoom,
              width: panel.w - 30,
              height: panel.h - 20 - (combatRow(stage.phone) + COMBAT_GAP) * zoom,
            }}
          >
            {/* phones: a little larger text than the desktop pane; its spacing keeps it readable */}
            <div style={{ zoom }}>
              <TitleText style={{ fontSize: 20 }}>AT LEVEL {totals.level + 1}</TitleText>
              <TotalsPanel gd={gd} totals={totals} width={(panel.w - 50) / zoom} pets={pets} />
            </div>
          </div>
        </div>
      ) : null}
      {/* drawn on the stage, over the pane; its switches are the overview's (none here) */}
      {totalsOpen && preview ? (
        <PetPanelLayer gd={gd} skin={SKINS[skinOf(preview.build.alignment)]} entries={pets} build={preview.build} />
      ) : null}
    </>
  );
}
