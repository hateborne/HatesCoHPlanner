/** Phones: the level log, its button and the room the title bar leaves for it. */
import { useState, type ReactElement } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { GameData } from '../../../data/gamedata.ts';
import type { Build } from '../../../engine/build.ts';
import type { BuildEntry } from '../../../engine/rules.ts';
import type { LevelStep } from '../../../engine/schedule.ts';
import { useStore } from '../../../state/store.ts';
import { CheckBar } from '../../components/CheckBar.tsx';
import { MenuFrame, SetTitle } from '../../components/Chrome.tsx';
import { phoneGeometry, phoneMenuButton, phoneTopRowY } from '../../components/Phone.tsx';
import { useStage } from '../../components/Stage.tsx';
import { snap } from '../../skin/metrics.ts';
import { icon, type Skin } from '../../skin/skin.ts';
import { useEscape } from '../../escape.ts';
import { pressKeys } from '../../press.ts';
import { Backdrop } from '../../components/Backdrop.tsx';
import { ISSUE, PLAIN_TEXT } from '../../skin/palette.ts';

// phones: the level log's button (left of the menu button): width, draw scale, and the room the
// title bar leaves for it
const LOG_BUTTON_W = 160;
const LOG_BUTTON_SCALE = 1.35;
export const LOG_RESERVE = LOG_BUTTON_W + 22 * LOG_BUTTON_SCALE + 16;

/** The props of LevelLog. */
interface LevelLogProps {
  gd: GameData; // the game data
  skin: Skin; // the skin the log is drawn in
  build: Build; // the build whose levels are listed
  shown: LevelStep[]; // the build's level steps (up to its stop level)
  entries: BuildEntry[]; // the overview's power entries (for the slots placed at each level)
}

/**
 * Phones: the level log, in place of the desktop's strip of level orbs. A capsule left of the
 * menu button ("1 - 50") opens a list of what each level added: the powers picked there (tap one
 * to swap it, as tapping its orb does) and the slots placed
 * there ("Fire Blast +2"; tap to reopen that level's slot screen). Unfinished levels show in red.
 * Closes on Escape, the button or a tap outside it.
 */
export function LevelLog({ gd, skin, build, shown, entries }: LevelLogProps) {
  const { editPick, editSlots } = useStore(useShallow((s) => ({ editPick: s.editPick, editSlots: s.editSlots })));
  const [logOpen, setLogOpen] = useState(false);
  useEscape(() => setLogOpen(false), logOpen);
  const stage = useStage();
  const g = phoneGeometry(stage, false);
  const button = phoneMenuButton(g);
  const scale = LOG_BUTTON_SCALE;
  const end = build.endLevel ?? 49;
  const panelTop = g.line + 6;
  const panelW = stage.w - 16;
  // closes the log and reopens pick k's power screen, to swap that power
  const swap = (k: number) => {
    setLogOpen(false);
    editPick(k);
  };
  const rows: ReactElement[] = [];
  let y = 14;
  const ROW = 60;
  const LINE = 26;
  for (const step of shown) {
    rows.push(<SetTitle key={`h${step.level}`} skin={skin} x={16} y={y} size={18} text={`Level ${step.level + 1}`} />);
    y += 32;
    for (const k of step.picks) {
      const pick = build.picks[k];
      if (pick) {
        const power = gd.power(pick.power);
        rows.push(
          <CheckBar
            key={`p${k}`}
            skin={skin}
            x={56}
            y={y + ROW / 2 - 6}
            w={panelW - 100}
            icon={icon('powers', power.icon || 'power_missing')}
            text={power.dn}
            state="standard"
            onClick={() => swap(k)}
          />,
        );
        y += ROW;
      } else {
        rows.push(
          <div
            key={`p${k}`}
            className="abs body-text"
            onClick={() => swap(k)}
            {...pressKeys(() => swap(k))}
            style={{
              left: 30,
              top: y,
              width: panelW - 60,
              height: 34,
              lineHeight: '34px',
              fontSize: 19,
              color: ISSUE,
              cursor: 'pointer',
            }}
          >
            Choose a power
          </div>,
        );
        y += 38;
      }
    }
    if (step.slots > 0) {
      const placed = new Map<string, number>();
      for (const entry of entries)
        for (const slot of entry.slots.slice(1))
          if (slot.level === step.level) placed.set(entry.power.dn, (placed.get(entry.power.dn) ?? 0) + 1);
      const left = step.slots - [...placed.values()].reduce((a, b) => a + b, 0);
      const lines = [...placed].map(([n, c]) => ({ text: `${n} +${c}`, red: false }));
      if (left > 0) lines.push({ text: `${left} slot${left > 1 ? 's' : ''} to place`, red: true });
      // closes the log and reopens this level's slot screen
      const reopen = () => {
        setLogOpen(false);
        editSlots(step.level);
      };
      rows.push(
        <div
          key={`s${step.level}`}
          className="abs body-text"
          onClick={reopen}
          {...pressKeys(reopen, undefined, `Level ${step.level + 1} slots`)}
          style={{
            left: 30,
            top: y,
            width: panelW - 60,
            fontSize: 19,
            lineHeight: `${LINE}px`,
            color: PLAIN_TEXT,
            cursor: 'pointer',
          }}
        >
          {lines.map((l, i) => (
            <div key={i} style={{ color: l.red ? ISSUE : undefined }}>
              {l.text}
            </div>
          ))}
        </div>,
      );
      y += lines.length * LINE + 8;
    }
    y += 10;
  }
  const panelH = Math.min(y + 8, stage.h - panelTop - 50);
  // opens or closes the level log
  const toggle = () => setLogOpen(!logOpen);
  return (
    <>
      <CheckBar
        skin={skin}
        x={button.x - 8 - LOG_BUTTON_W}
        // level with the menu button
        y={phoneTopRowY(g)}
        w={LOG_BUTTON_W}
        scale={scale}
        noBox
        text={`1 - ${end + 1}`}
        state={logOpen ? 'selected' : 'standard'}
        onClick={toggle}
      />
      {logOpen ? (
        <>
          <Backdrop zIndex={70} onClick={() => setLogOpen(false)} />
          {/* on whole device pixels, so the bars inside tile without seams */}
          <div
            className="abs"
            style={{ left: snap(8), top: snap(panelTop), width: panelW, height: panelH, zIndex: 71 }}
          >
            <MenuFrame x={0} y={0} w={panelW} h={panelH} skin={skin} style={{ background: skin.panel }} />
            <div className="abs scroll-y" style={{ left: 0, top: 0, width: panelW, height: panelH }}>
              <div style={{ position: 'relative', height: y + 8 }}>{rows}</div>
            </div>
          </div>
        </>
      ) : null}
    </>
  );
}
