import {
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  type SyntheticEvent,
} from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { GameData } from '../../data/gamedata.ts';
import { DEFAULT_SERVER } from '../../data/servers.ts';
import type { Power, PowerSet } from '../../data/types.ts';
import type { Build } from '../../engine/build.ts';
import { boostPog, enhLevelLabel } from '../../engine/enhance.ts';
import { setEnh, setExclusive, setOn, setPetOn } from '../../engine/actions.ts';
import { BuildRules, buildPairProblem, type BuildEntry } from '../../engine/rules.ts';
import type { LevelStep } from '../../engine/schedule.ts';
import { computeTotals, defaultOn, defaultsOf, exclusiveGroups } from '../../engine/totals.ts';
import { openSetFinder, toggleChosenPower, useFinderOpen } from '../../state/finderopen.ts';
import { respecUnfinished, useStore, useTooltipLevel } from '../../state/store.ts';
import { CheckBar, OnSwitch } from '../components/CheckBar.tsx';
import { FINDER_NAME, FinderIcon } from '../components/FinderIcon.tsx';
import { SET_FINDER } from '../flags.ts';
import {
  InfoButton,
  MenuFrame,
  NextButton,
  PHONE_LEVEL_SCALE,
  PowerSetFrame,
  SetTitle,
  SlotRing,
  TitleBar,
  type TitleAlt,
  type TitleEdit,
} from '../components/Chrome.tsx';
import { GameScroll } from '../components/GameScroll.tsx';
import { GameText } from '../components/GameText.tsx';
import { PatchNotesBar, PatchNotesBox, patchNotesHeight } from '../components/PatchNotes.tsx';
import {
  PHONE_SET_GAP,
  phoneGeometry,
  phoneMenuButton,
  phonePanel,
  PhoneTabs,
  phoneTopRowY,
} from '../components/Phone.tsx';
import { PhoneTooltipLayer } from '../components/PhoneTooltip.tsx';
import { changeOrigin, ORIGIN_PANEL_H, OriginAlignmentPanel } from '../components/OriginAlignment.tsx';
import { DescriptionTooltip, EnhTooltip, SlotTooltip, usePointer, useShiftHint } from '../components/PowerTooltip.tsx';
import { LockFlash } from '../components/LockFlash.tsx';
import { PetPanelLayer, usePetCards } from '../components/PetCard.tsx';
import { petPowerDefault } from '../../engine/pettotals.ts';
import { AdvancedInfo } from '../components/PowerInfoView.tsx';
import { useStage } from '../components/Stage.tsx';
import { COMBAT_ROW, CombatSwitch, TotalsPanel } from '../components/TotalsPanel.tsx';
import { S, snap, SX, SY, TOP_LABEL_RIGHT, vs, vx, vy } from '../skin/metrics.ts';
import { icon, type Skin } from '../skin/skin.ts';
import { play } from '../sound.ts';
import { EnhancementPicker } from './EnhancementPicker.tsx';
import { chooseBox } from './finderchoose.ts';
import { useCopyHoveredSlot } from '../copyenh.ts';
import { useEscape } from '../escape.ts';
import { clearHover, useFreshHover, useHover } from '../hover.ts';
import { longPress, pressKeys } from '../press.ts';
import { POPUP_LAYER } from '../floating.ts';
import { useCombat } from '../../state/combat.ts';

const COLUMNS = [
  { x: 33, w: 480, column: 0 },
  { x: 523, w: 480, column: 1 },
  { x: 1013, w: 480, column: 2 },
];
const TOP = 170;
const H = 875;
const POWER_SPEC_H = 65; // uiLevelSpec.c row height (virtual)
const SPEC_W = 36; // ring spacing (virtual, x s)
// EnhncTray_Ring at scale .5, 12% smaller here than on the slot screen so a full row of six
// reads as separate rings
const RING = vs(35) * 0.88;
// ring spacing shrunk with the rings, so they sit edge to edge like the slot screen's
const RING_STEP = SPEC_W * S * 0.88;
const SWITCH = 30; // the floating on/off button
// the title's warning for a build whose power sets can't go together (buildPairProblem), in the
// issues' red
const INVALID_TITLE: TitleAlt = { text: 'INVALID POWER SETS', colors: ['#ff6060', '#e00000'] };
// phones: finger-sized rings, switches and level orbs, and the rows spaced to hold them
const PHONE_RING = 56;
const PHONE_RING_STEP = 58;
const PHONE_SWITCH = 48;
const PHONE_ROW = 104;
// phones: the rings hang below the bar's center (so its name sits centered in the bar), not over it
const PHONE_RING_DY = 38;

// phones: the level log's button (left of the menu button): width, draw scale, and the room the
// title bar leaves for it
const LOG_BUTTON_W = 160;
const LOG_BUTTON_SCALE = 1.35;
const LOG_RESERVE = LOG_BUTTON_W + 22 * LOG_BUTTON_SCALE + 16;
// phones: the Totals tab's text, a little larger than the desktop panel's
const TOTALS_ZOOM = 1.15;
// phones: the patch-move changes bar between the panel and Back / Next
const NOTES_BAR = 56;
// width of the Origin / Alignment (and Continue) buttons at the top
const OA_W = vx(150);
// desktop: the build's name ends this far short of the Origin / Alignment button
const TITLE_GAP = 12;

// what still answers while the set finder's powers are picked: the power bars, and a phone's row of
// tabs (to reach every bar)
const PICK_OK = '[data-testid^="bar:"], [data-testid="tabs"]';

/**
 * Holds the overview still while the set finder's powers to consider are picked on it.
 *
 * A changed build would drop the finder's kept swaps and results, and another screen would leave
 * the picking behind: so no click, right click or key press reaches anything but the power bars
 * (which pick) and the phone's tabs. Scrolling, hover texts and long presses change nothing and
 * stay. It is always drawn, a box that takes no room, so the screen under it is never rebuilt as
 * the picking starts and ends.
 *
 * @param props.on Whether powers are being picked.
 */
function PickGuard({ on, children }: { on: boolean; children: ReactNode }) {
  // swallows an event unless powers aren't being picked or it came from something PICK_OK allows
  const stopEvent = (e: SyntheticEvent) => {
    if (!on || (e.target as Element).closest(PICK_OK)) return;
    e.stopPropagation();
    e.preventDefault();
  };
  // Enter and Space press what a click would (pressKeys); Tab and Escape pass
  const keys = (e: KeyboardEvent) => (e.key === 'Enter' || e.key === ' ' ? stopEvent(e) : undefined);
  return (
    <div
      className={on ? 'pick-guard' : undefined}
      style={{ display: 'contents' }}
      onClickCapture={stopEvent}
      onContextMenuCapture={stopEvent}
      onKeyDownCapture={keys}
    >
      {children}
    </div>
  );
}
// the build name's longest length (New Build's field; checkBuild cuts imports to it)
const NAME_MAX = 40;

/**
 * Phones: the level log, in place of the desktop's strip of level orbs. A capsule left of the
 * menu button ("1 - 50") opens a list of what each level added: the powers picked there (tap one
 * to swap it, as tapping its orb does) and the slots placed
 * there ("Fire Blast +2"; tap to reopen that level's slot screen). Unfinished levels show in red.
 * Closes on Escape, the button or a tap outside it.
 *
 * @param props.shown The build's level steps (up to its stop level).
 * @param props.entries The overview's power entries (for the slots placed at each level).
 */
function LevelLog({
  gd,
  skin,
  build,
  shown,
  entries,
}: {
  gd: GameData;
  skin: Skin;
  build: Build;
  shown: LevelStep[];
  entries: BuildEntry[];
}) {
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
              color: '#ff6060',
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
            color: '#cfe8ff',
            cursor: 'pointer',
          }}
        >
          {lines.map((l, i) => (
            <div key={i} style={{ color: l.red ? '#ff6060' : undefined }}>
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
          <div
            {...POPUP_LAYER}
            className="abs"
            style={{ left: 0, top: 0, width: stage.w, height: stage.h, zIndex: 70 }}
            onClick={() => setLogOpen(false)}
          />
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

/** The entries of one power set, listed under one heading in a panel. */
interface Group {
  powerSet: PowerSet | null;
  title: string;
  entries: BuildEntry[];
}

/** One panel's row geometry, in px relative to its scroll viewport (as AddEnhancementSlot's). */
interface OverviewGeometry {
  barCx: number;
  barW: number;
  ringX: number;
  ring: number; // slot ring size
  ringStep: number; // slot ring spacing
  ringDy: number; // the rings' center below the bar's center
  sw: number; // the on/off switch's size
  boxW: number;
  start: number;
  row: number;
  unit: number;
  phone: boolean;
}

/**
 * @param width The panel's scroll viewport width.
 * @param unit Virtual-y to stage px for the in-row offsets.
 * @param phone Finger-sized rings and switches, with the first ring as clear of the icon as on the desktop.
 */
function overviewGeometry(width: number, unit: number, phone = false): OverviewGeometry {
  const barCx = 62; // the level tag sits in the margin left of the icon
  const sw = phone ? PHONE_SWITCH : SWITCH;
  const barW = width - barCx - 2 * sw - 6;
  const ring = phone ? PHONE_RING : RING;
  const ringStep = phone ? PHONE_RING_STEP : RING_STEP;
  const ringX = phone ? barCx + 48 - ringStep : barCx - 2 * SX;
  return {
    barCx,
    barW,
    ringX,
    ring,
    ringStep,
    ringDy: phone ? PHONE_RING_DY : 20 * S,
    sw,
    boxW: barW - 10 * SX,
    start: phone ? -10 * unit : -19 * unit,
    row: phone ? PHONE_ROW : POWER_SPEC_H * unit,
    unit,
    phone,
  };
}

/**
 * A steady half-white cover over a power bar or slot ring, drawn only while the level orb `level`
 * is hovered (subscribes to that one fact). Same placement as the red LockFlash, without the blink.
 */
function OrbLight({ level, style }: { level: number; style: CSSProperties }) {
  const lit = useHover((h) => h.orb === level);
  return lit ? <div className="abs hover-light" style={style} /> : null;
}

/**
 * One level orb; it blinks once a second while a power or slot taken at its level is hovered.
 * It shows `face` (the powers picked there, or the slots added) and the level number while hovered;
 * a `bare` face (power icons) is drawn without the orb's ring and fill.
 */
function LevelOrb({
  level,
  className,
  style,
  title,
  onClick,
  face,
  bare,
  children,
}: {
  level: number;
  className: string;
  style: CSSProperties;
  title: string;
  onClick: () => void;
  face: ReactNode;
  bare?: boolean;
  children: ReactNode;
}) {
  const blinking = useHover((h) => h.blink === level);
  const hovered = useHover((h) => h.orb === level);
  return (
    <div
      onClick={onClick}
      {...pressKeys(onClick, undefined, `Level ${level + 1}`)}
      onMouseEnter={() => useHover.setState({ orb: level })}
      onMouseLeave={() => useHover.setState((h) => (h.orb === level ? { orb: null } : h))}
      title={title}
      className={className}
      style={bare && !hovered ? { ...style, border: '2px solid transparent', background: 'transparent' } : style}
    >
      {/* what it shows takes no pointer: hovering swaps the face for the number, and a press landing
          on a part that swap removes would lose its click (the pointer arriving and pressing at once) */}
      {/* under the number, so the number stays readable while the orb lights */}
      {blinking ? (
        <div
          className="abs hover-light orb-blink"
          style={{
            left: 0,
            top: 0,
            right: 0,
            bottom: 0,
            borderRadius: '50%',
            zIndex: hovered ? 0 : 2,
            pointerEvents: 'none',
          }}
        />
      ) : null}
      {hovered ? (
        <span style={{ position: 'relative', zIndex: 1, pointerEvents: 'none' }}>{children}</span>
      ) : (
        <span style={{ display: 'contents', pointerEvents: 'none' }}>{face}</span>
      )}
    </div>
  );
}

/** The power / enhancement hover boxes; the only part of the overview that follows the pointer. */
function OverviewTooltips({
  gd,
  skin,
  build,
  rules,
  end,
}: {
  gd: GameData;
  skin: Skin;
  build: Build;
  rules: BuildRules;
  end: number;
}) {
  const { tooltip, ringTooltip } = useHover(useShallow((h) => ({ tooltip: h.tooltip, ringTooltip: h.ringTooltip })));
  const tooltipLevel = useTooltipLevel();
  const hint = useShiftHint();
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

/**
 * Build overview: the level strip (reopen any level's in-game screen), every power drawn the way
 * the Add an Enhancement Slot / Enhancement Management screens draw them (set frames, power
 * bars, slot rings under each bar), totals, and a hover box with the power's description.
 *
 * Planner extras: each bar's floating switch counts the power in the totals (the bar turns green
 * while it counts), exclusive granted toggles (Bio Armor's Adaptations, Dual Pistols' ammo,
 * Staff Fighting's forms) get one drop-down on the granting power's bar, a ring click picks an
 * enhancement and a right-click clears it.
 */
export function Overview({ skin }: { skin: Skin }) {
  // only the fields drawn here: a store change elsewhere (Shift, a notice) must not redraw the screen
  const {
    gd,
    build,
    steps,
    editPick,
    editSlots,
    toSetup,
    setBuild,
    setMenu,
    continueLeveling,
    lockFlash,
    flashLocked,
  } = useStore(
    useShallow((s) => ({
      gd: s.gd,
      build: s.build,
      steps: s.steps,
      editPick: s.editPick,
      editSlots: s.editSlots,
      toSetup: s.toSetup,
      setBuild: s.setBuild,
      setMenu: s.setMenu,
      continueLeveling: s.continueLeveling,
      lockFlash: s.lockFlash,
      flashLocked: s.flashLocked,
    })),
  );
  // for the room it takes: the list itself is drawn by PatchNotesBox / PatchNotesBar
  const notes = useStore((s) => s.patchNotes);
  const notesH = notes ? patchNotesHeight(notes.lines) : 0;
  // the enhancement picker, with the build it was opened on: a build opened over it (a share link
  // pasted into the address) closes it, since its power and slot belong to the build before
  const [opened, setPicker] = useState<{ entry: BuildEntry; slot: number; on: Build } | null>(null);
  const picker = opened && opened.on === build ? opened : null;
  useEffect(() => {
    if (opened && opened.on !== build) setPicker(null);
  }, [opened, build]);
  const [tab, setTab] = useState(0);
  const [oaOpen, setOaOpen] = useState(false);
  useEscape(() => setOaOpen(false), oaOpen);
  // Hover state (tooltips, and the links between level orbs and the build) lives in useHover, so a
  // hover redraws only the glow / orb / tooltip that subscribes to it, not this whole screen.
  useFreshHover();
  useEffect(() => clearHover(), [build]); // entries are rebuilt; drop any tooltip holding an old one
  // the set finder is out of the way while its powers to consider are picked here: a bar's click
  // picks it, and nothing here changes the build meanwhile (a changed build would drop the finder's
  // kept swaps and results)
  const { picking, chosenPowers } = useFinderOpen(
    useShallow((s) => ({ picking: s.picking, chosenPowers: s.chosenPowers })),
  );
  // the copy keys over a slotted enhancement copy its recipe and salvage (where the set finder shows:
  // this is a piece of its shopping list; not under the enhancement picker, nor while the finder's powers are picked)
  useCopyHoveredSlot(gd ?? null, SET_FINDER && gd?.serverId === DEFAULT_SERVER && !opened && !picking);
  const stage = useStage();
  const { phone } = stage;
  const rules = useMemo(() => (gd && build ? new BuildRules(gd, build) : null), [gd, build]);
  const outOfCombat = useCombat((s) => s.outOfCombat);
  const totals = useMemo(
    () => (gd && build && rules ? computeTotals(gd, rules, build, undefined, outOfCombat) : null),
    [gd, build, rules, outOfCombat],
  );
  // the pets the build makes, at the totals' level (computeTotals' default)
  const pets = usePetCards(gd, rules, build, build ? (build.exemplar ?? build.endLevel ?? 49) : 49);
  // the pet pane's switch: whether a pet power counts in the pets' stats (its default stored as none)
  const switchPet = (power: Power, on: boolean) =>
    !picking && build && setBuild(setPetOn(build, power.n, gd && on === petPowerDefault(gd, power) ? undefined : on));
  const issues = useMemo(() => (rules ? rules.issues() : []), [rules]);
  // an older build whose power sets can't go together: its title alternates with INVALID_TITLE
  const pairInvalid = useMemo(() => !!(gd && build && buildPairProblem(gd, build)), [gd, build]);
  const groupsOf = useMemo(() => (rules ? rules.toggleGroups() : new Map<number, Power[]>()), [rules]);
  // each power's default on/off and the toggles that switch each other off (as computeTotals
  // works them out, over the whole build)
  const onState = useMemo(() => {
    if (!gd || !build || !rules)
      return { defaults: new Map<string, boolean>(), groupOf: new Map<string, BuildEntry[]>() };
    const counted = rules.entries();
    return {
      defaults: defaultsOf(gd, counted),
      groupOf: new Map(exclusiveGroups(counted).flatMap((g) => g.map((e) => [e.key, g] as const))),
    };
  }, [gd, build, rules]);

  // last pointer position in stage px, for placing the hover box
  const mouse = usePointer();

  if (!gd || !build || !rules || !totals) return null;
  // every pick (even unslottable ones such as Adaptation), granted powers the game lets you slot,
  // and the archetype's inherent
  const inherent = rules.inherentShown();
  const entries = rules
    .entries()
    .filter((e) => e.source === 'pick' || (e.power.sm !== 0 && rules.slottable(e.power)) || inherent.has(e.key));
  const originIndex = gd.core.origins.findIndex((o) => o.id === build.origin);
  const end = build.endLevel ?? 49;
  const who = `${gd.core.origins.find((o) => o.id === build.origin)?.dn ?? ''} ${gd.archetype(build.at).dn}`
    .trim()
    .toUpperCase();
  const title = build.name ? build.name.toUpperCase() : 'BUILD OVERVIEW';
  // the title bar's dot (or the bar) renames the build in place
  const rename: TitleEdit = {
    value: build.name,
    maxLength: NAME_MAX,
    label: 'Rename this build',
    onCommit: (name) => setBuild({ ...build, name }),
  };

  /** Entries of one panel grouped by powerset, sets in order of their first power. */
  const groups = (column: number): Group[] => {
    const by = new Map<number, Group>();
    for (const entry of entries) {
      const ref = gd.setOfPower.get(entry.power.id);
      if ((ref ? rules.column(ref.powerSet) : 2) !== column) continue;
      const id = ref?.powerSet.id ?? -1;
      const g = by.get(id) ?? { powerSet: ref?.powerSet ?? null, title: ref?.powerSet.dn ?? 'Other', entries: [] };
      g.entries.push(entry);
      by.set(id, g);
    }
    return [...by.values()];
  };

  /**
   * Handles the pointer entering or leaving a power's bar (desktop only): the tooltip, and the
   * level orb of the pick blinks.
   *
   * @param entry The bar's entry.
   * @param on True when the pointer enters, false when it leaves.
   * @param anchor The bar's outline in window px, when entering.
   */
  const hoverOn = (entry: BuildEntry, on: boolean, anchor?: DOMRect) => {
    if (phone) return;
    useHover.setState((h) => ({
      blink: entry.source !== 'pick' ? h.blink : on ? entry.level : h.blink === entry.level ? null : h.blink,
      tooltip: on
        ? { entry, x: mouse.current.x, y: mouse.current.y, anchor }
        : h.tooltip?.entry.key === entry.key
          ? null
          : h.tooltip,
    }));
  };

  /**
   * One panel of the overview: each power set's frame, heading and power bars with their switches,
   * slot rings and rule notes, in a scroll area.
   *
   * @param view The scroll viewport (stage px).
   * @param bar The scrollbar's place.
   * @param g The panel's row geometry.
   * @param list The power sets (groups) to list.
   * @param key React key of the panel.
   * @return The panel's scroll area.
   */
  const renderPanel = (
    view: { left: number; top: number; width: number; height: number },
    bar: { x: number; top: number; height: number },
    g: OverviewGeometry,
    list: Group[],
    key: number,
  ) => {
    const items: ReactElement[] = [];
    const u = g.unit;
    let primY = g.start;
    let bottom = 0; // the lowest thing drawn so far: a row's slot rings or its rule note
    for (const group of list) {
      // a set after another starts a row down (the game's); phones: just past the rings above it
      primY += g.phone && group !== list[0] ? PHONE_SET_GAP : g.row;
      const top = primY;
      const boxAt = items.length;
      items.push(
        <GameText
          key={`h${group.powerSet?.id ?? 'x'}`}
          font="title_12"
          scale={S}
          x={g.barCx + g.boxW / 2}
          y={top - 23 * u}
          align="center"
          colors={skin.heading}
          text={group.title}
        />,
      );
      for (const entry of group.entries) {
        const y = primY;
        const members = groupsOf.get(entry.power.id);
        const chosen = members?.find((m) => build.granted[m.id]?.on ?? defaultOn(m));
        const fallback = onState.defaults.get(entry.key) ?? defaultOn(entry.power);
        const on = members ? !!chosen : (entry.on ?? fallback);
        const flagged = issues.filter((i) => i.key === entry.key);
        // a group's drop-down replaces the switch and takes the bar's right end
        const SELECT_W = 150;
        const barW = members ? g.barW + g.sw + 4 - SELECT_W - 8 : g.barW;
        // phones: a long press shows the power's tooltip (with the rule it breaks, if any)
        const longBar = g.phone
          ? (pt: { x: number; y: number }) =>
              useHover.setState({ press: { kind: 'power', entry, notes: flagged.map((f) => f.message), ...pt } })
          : undefined;
        /**
         * Handles a click on the power's on/off switch: turns the power on or off (an inherent
         * stays on, and nothing moves while powers are being picked); switching on one of several
         * toggles that exclude each other switches the others off.
         */
        const toggleOn = () => {
          // the archetype's inherent always runs: its switch stays on (and no switch moves while
          // the set finder's powers are picked)
          if (entry.inherent || picking) return;
          let updated = setOn(build, entry.key, !on === fallback ? undefined : !on);
          // as in the game, switching on one of toggles that exclude each other switches the rest off
          if (!on) {
            for (const o of onState.groupOf.get(entry.key) ?? [])
              if (o.key !== entry.key) updated = setOn(updated, o.key, onState.defaults.get(o.key) ? false : undefined);
          }
          setBuild(updated);
        };
        // the set finder's powers to consider: a power a set can go into is picked by its bar, and lit while picked
        const pickable =
          picking &&
          rules.slottable(entry.power) &&
          entry.level <= rules.lastLevel() &&
          entry.slots.some((s) => s.level <= rules.lastLevel());
        const isChosen = picking && chosenPowers.some((x) => x.key === entry.key && x.power === entry.power.id);
        if (isChosen) {
          items.push(
            <div
              key={`${entry.key}:picked`}
              data-testid={`chosen:${entry.key}`}
              className="abs"
              style={{
                left: g.barCx - 19 * S,
                top: y - 16 * S,
                width: barW + 17 * S,
                height: 32 * S,
                borderRadius: 16 * S,
                zIndex: 21,
                pointerEvents: 'none',
                border: '2px solid #ffd24a',
                boxShadow: '0 0 10px #ffd24a, inset 0 0 8px rgba(255, 210, 74, 0.6)',
                boxSizing: 'border-box',
              }}
            />,
          );
        }
        if (entry.source === 'pick') {
          // picked at the hovered orb's level: the bar lit half-white (LockFlash's shape)
          items.push(
            <OrbLight
              key={`${entry.key}:light`}
              level={entry.level}
              style={{
                left: g.barCx - 19 * S,
                top: y - 16 * S,
                width: barW + 17 * S,
                height: 32 * S,
                borderRadius: 16 * S,
                zIndex: 20,
              }}
            />,
          );
        }
        items.push(
          <CheckBar
            key={entry.key}
            testId={`bar:${entry.key}`}
            skin={skin}
            x={g.barCx}
            y={y}
            w={barW}
            halfText={!g.phone}
            text={lockFlash?.key === entry.key ? lockFlash.label : entry.power.dn}
            state={flagged.length ? 'unselectable' : on ? 'selected' : 'standard'}
            icon={icon('powers', entry.power.icon || 'power_missing')}
            // while picking, the bar says what a press does (the gold ring is a picture only)
            title={
              picking
                ? !pickable
                  ? 'Takes no sets'
                  : isChosen
                    ? 'Picked for the set finder: press to let it go'
                    : 'Press to pick it for the set finder'
                : flagged.map((f) => f.message).join('\n') || undefined
            }
            onClick={
              picking
                ? pickable
                  ? () => toggleChosenPower({ key: entry.key, power: entry.power.id })
                  : () => flashLocked(entry.key, 'Takes No Sets')
                : entry.pickIndex !== undefined
                  ? () => editPick(entry.pickIndex!)
                  : undefined
            }
            // a refused bar has the refusal's own sound (flashLocked), not the click's as well
            clickSounds={picking && !pickable ? [] : undefined}
            // a pick flagged in red still opens on a click, so the rule it breaks can be fixed
            fixable
            onLongPress={longBar}
            onHover={(h, anchor) => hoverOn(entry, h, anchor)}
          />,
        );
        if (lockFlash?.key === entry.key)
          items.push(
            <LockFlash
              key={`${entry.key}:flash-${lockFlash.id}`}
              flashKey={entry.key}
              x={g.barCx}
              y={y}
              w={barW}
              s={S}
            />,
          );
        // the level the power was taken, left of its icon (not for what every character starts with)
        if (!(entry.source === 'grant' && entry.level <= 4)) {
          items.push(
            <GameText
              key={`${entry.key}:lv`}
              font="title_9"
              scale={S}
              x={g.barCx - 22 * S - 4}
              y={y}
              centerY
              align="right"
              colors={[skin.standard.text, skin.standard.text2]}
              text={String(entry.level + 1)}
            />,
          );
        }
        if (members) {
          // one switch for the group: Off or the member that runs
          items.push(
            <select
              key={`${entry.key}:grp`}
              className="abs body-text"
              value={chosen?.id ?? ''}
              title="Which one is running (counted in the totals)"
              disabled={picking}
              onChange={(ev) => {
                const typed = ev.target.value;
                play('powerselect2');
                setBuild(
                  setExclusive(
                    build,
                    members.map((m) => m.id),
                    typed ? Number(typed) : undefined,
                  ),
                );
              }}
              style={{
                left: g.barCx + barW + 8,
                top: y - (g.phone ? 24 : 16),
                width: SELECT_W,
                height: g.phone ? 48 : 32,
                fontFamily: "'Montreal'",
                fontSize: 15,
                color: '#fff',
                background: `linear-gradient(${skin.select[0]}, ${skin.select[1]})`,
                border: `2px solid ${skin.menuBorder}`,
                borderRadius: 16,
                padding: '0 6px 0 10px',
                cursor: 'pointer',
                zIndex: 9,
              }}
            >
              <option value="">Off</option>
              {members.map((power) => (
                <option key={power.id} value={power.id}>
                  {power.dn.replace(/ Adaptation$| Ammunition$/, '')}
                </option>
              ))}
            </select>,
          );
        } else {
          items.push(
            <div
              key={`${entry.key}:on`}
              className="abs switch-hover"
              title={
                entry.inherent
                  ? 'Always counted in totals'
                  : on
                    ? 'Counted in totals (click to exclude)'
                    : 'Not counted in totals (click to include)'
              }
              onClick={toggleOn}
              {...pressKeys(toggleOn, undefined, on ? 'Counted in totals' : 'Not counted in totals')}
              {...longPress(
                g.phone
                  ? (pt) =>
                      useHover.setState({
                        press: {
                          kind: 'text',
                          text: entry.inherent
                            ? 'Always counted in the totals.'
                            : on
                              ? 'Counted in the totals (tap to leave it out).'
                              : 'Not counted in the totals (tap to count it).',
                          ...pt,
                        },
                      })
                  : undefined,
              )}
              style={{
                left: g.barCx + g.barW + g.sw / 2 + 4,
                top: y - g.sw / 2,
                width: g.sw,
                height: g.sw,
                borderRadius: g.sw / 2,
                cursor: entry.inherent ? 'default' : 'pointer',
                zIndex: 9,
              }}
            >
              <OnSwitch skin={skin} on={on} size={g.sw} />
            </div>,
          );
        }
        entry.slots.forEach((slot, i) => {
          const boost = slot.enh ? gd.powerById.get(slot.enh.boost) : undefined;
          // a slot placed at a level (or a pick's own first slot) belongs to that level's orb
          const orbLevel = i > 0 || entry.source === 'pick' ? slot.level : null;
          if (i > 0) {
            // placed at the hovered orb's level: the ring lit half-white
            items.push(
              <OrbLight
                key={`${entry.key}:${i}:light`}
                level={slot.level}
                style={{
                  left: g.ringX + (i + 1) * g.ringStep - g.ring / 2,
                  top: y + g.ringDy - g.ring / 2,
                  width: g.ring,
                  height: g.ring,
                  borderRadius: g.ring / 2,
                  zIndex: 10,
                }}
              />,
            );
          }
          items.push(
            <SlotRing
              skin={skin}
              key={`${entry.key}:${i}`}
              testId={`ring:${entry.key}:${i}`}
              x={g.ringX + (i + 1) * g.ringStep}
              y={y + g.ringDy}
              size={g.ring}
              enhIcon={boost ? icon('enh', boost.icon) : undefined}
              frames={boost?.bf}
              pog={boost ? boostPog(gd, boost) : undefined}
              level={boost && slot.enh ? enhLevelLabel(gd, boost, slot.enh, end) : undefined}
              levelScale={g.phone ? PHONE_LEVEL_SCALE : undefined}
              title={boost ? undefined : `Empty slot (level ${slot.level + 1})`}
              onHover={
                phone
                  ? undefined
                  : (h) =>
                      useHover.setState((state) => ({
                        // the enhancement's tooltip (filled slots), and the orb of the slot's level blinks
                        ringTooltip:
                          h && boost
                            ? { entry, slot: i, x: mouse.current.x, y: mouse.current.y }
                            : state.ringTooltip?.entry.key === entry.key && state.ringTooltip.slot === i
                              ? null
                              : state.ringTooltip,
                        blink: h ? orbLevel : state.blink === orbLevel ? null : state.blink,
                      }))
              }
              onClick={() => (picking ? undefined : setPicker({ entry, slot: i, on: build }))}
              onLongPress={
                g.phone
                  ? (pt) =>
                      useHover.setState({
                        press: boost
                          ? { kind: 'enh', entry, slot: i, ...pt }
                          : {
                              kind: 'text',
                              text: `Empty slot (level ${slot.level + 1}).\nTap it to choose an enhancement.`,
                              ...pt,
                            },
                      })
                  : undefined
              }
              onRightClick={
                boost && !picking
                  ? () => {
                      play('delete');
                      useHover.setState({ ringTooltip: null });
                      setBuild(setEnh(build, entry.key, i, undefined, entry.level));
                    }
                  : undefined
              }
            />,
          );
        });
        primY += g.row;
        // its slot rings, or the bar itself (CheckBar's 19s half height) for a power with no slots
        const rowBottom = entry.slots.length ? y + g.ringDy + g.ring / 2 : y + 19 * S;
        bottom = Math.max(bottom, rowBottom);
        if (flagged.length) {
          const noteH = g.phone ? 22 : 18;
          const noteTop = g.phone ? y + g.ringDy + g.ring / 2 + 2 : rowBottom + 2;
          bottom = Math.max(bottom, noteTop + noteH);
          items.push(
            <div
              key={`${entry.key}:issue`}
              className="abs body-text"
              style={{
                left: g.barCx,
                top: noteTop,
                fontSize: g.phone ? 16 : 13,
                color: '#ff6060',
                whiteSpace: 'nowrap',
              }}
            >
              {flagged[0]!.message}
            </div>,
          );
          // desktop: the next bar (its top 19s above its center) moves down only as far as the note needs
          primY += g.phone ? noteH : Math.max(0, noteTop + noteH + 2 - (primY - 19 * S));
        }
      }
      // the set's frame from the bar's x, as specMenu draws it
      items.splice(
        boxAt,
        0,
        <PowerSetFrame
          key={`b${group.powerSet?.id ?? 'x'}`}
          skin={skin}
          x={g.barCx}
          y={top - 30 * u}
          w={g.boxW}
          h={primY - top - 35 * u}
        />,
      );
    }
    // the column ends as far under its last row as the first set's frame starts below the top, so a
    // column that fits doesn't scroll through empty space
    const columnEnd = bottom + (g.start + g.row - 30 * u);
    return (
      <GameScroll
        key={key}
        skin={skin}
        left={view.left}
        top={view.top}
        width={view.width}
        height={view.height}
        barX={bar.x}
        barTop={bar.top}
        barHeight={bar.height}
      >
        <div style={{ position: 'relative', height: list.length ? Math.max(0, Math.ceil(columnEnd)) : 0 }}>{items}</div>
      </GameScroll>
    );
  };

  // a desktop column's panel, from the column's place on the stage
  const desktopPanel = (c: (typeof COLUMNS)[number]) =>
    renderPanel(
      { left: c.x + 2, top: TOP + 6, width: c.w - 4, height: H - 12 },
      { x: c.x + c.w, top: TOP + 18, height: H - 36 },
      overviewGeometry(c.w - 4, SY),
      groups(c.column),
      c.column,
    );

  const shown = steps.filter((s) => s.level <= end);
  /** The orb's hover text: the power(s) picked there ("Flight: Fly"), or the slots placed there. */
  const orbTitle = (s: (typeof steps)[number]) => {
    if (s.picks.length) {
      const names = s.picks
        .map((k) => build.picks[k])
        .filter((p) => !!p)
        .map((p) => `${gd.setOfPower.get(p!.power)?.powerSet.dn ?? ''}: ${gd.power(p!.power).dn}`);
      return names.length ? names.join('\n') : `Level ${s.level + 1}: choose a power`;
    }
    const placed = new Map<string, number>();
    for (const entry of entries)
      for (const slot of entry.slots.slice(1))
        if (slot.level === s.level) placed.set(entry.power.dn, (placed.get(entry.power.dn) ?? 0) + 1);
    return placed.size
      ? [...placed].map(([n, c]) => `${n} +${c} slot${c > 1 ? 's' : ''}`).join('\n')
      : `Level ${s.level + 1}: ${s.slots} enhancement slots`;
  };
  /**
   * The level orbs, one per shown step, in rows from (x0, y0); a click reopens that level's power
   * or slot screen. A step not finished shows red.
   *
   * @param x0 Left edge of the first orb.
   * @param y0 Top edge of the first row.
   * @param perRow How many orbs go in a row.
   * @param size The orb's diameter.
   * @return The orbs.
   */
  const levelStrip = (x0: number, y0: number, perRow: number, size: number) =>
    shown.map((s, i) => {
      const isPick = s.picks.length > 0;
      const filled = isPick ? s.picks.every((k) => build.picks[k]) : rules.slotsUsed(s.level) >= s.slots;
      const { orb } = skin;
      // the powers picked here (level 1's two overlap), else the slots the level adds
      // (a pick not made yet keeps its place as an empty red circle)
      const icons = s.picks.map((k) => {
        const pick = build.picks[k];
        return pick ? gd.power(pick.power).icon || 'power_missing' : null;
      });
      // the icons fill the whole orb (its 2px ring is hidden under them)
      const inner = size;
      const one = icons.length > 1 ? Math.round(inner * 0.72) : inner;
      const bare = icons.some((n) => n);
      const face = bare ? (
        icons.map((iconName, j) => {
          const iconPlace: CSSProperties = {
            position: 'absolute',
            left: (j ? inner - one : 0) - 2,
            top: (j ? inner - one : 0) - 2,
            width: one,
            height: one,
            borderRadius: '50%',
            zIndex: 1 - j,
          };
          return iconName ? (
            <img key={j} src={icon('powers', iconName)} alt="" draggable={false} style={iconPlace} />
          ) : (
            <div
              key={j}
              style={{ ...iconPlace, boxSizing: 'border-box', border: '1px solid #f33', background: '#300' }}
            />
          );
        })
      ) : (
        <span style={{ position: 'relative', zIndex: 1 }}>{isPick ? s.level + 1 : `+${s.slots}`}</span>
      );
      return (
        <LevelOrb
          key={s.level}
          level={s.level}
          onClick={() => {
            if (!isPick) return editSlots(s.level);
            // every pick of the level in turn: level 1's primary power, then its secondary (a Respec
            // build's the other way round, as its respec asks them)
            const order = build.respecTo !== undefined && s.picks.length > 1 ? [...s.picks].reverse() : s.picks;
            editPick(order[0]!, order.slice(1));
          }}
          title={orbTitle(s)}
          face={face}
          bare={bare}
          className="abs body-text"
          style={{
            left: x0 + (i % perRow) * (size + 4),
            top: y0 + Math.floor(i / perRow) * (size + 6),
            width: size,
            height: size,
            borderRadius: size / 2,
            cursor: 'pointer',
            fontSize: size * 0.38,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#fff',
            border: `2px solid ${isPick ? orb.pickRing : orb.slotRing}`,
            background: filled ? (isPick ? orb.pickFill : orb.slotFill) : '#300',
            boxShadow: filled ? 'none' : '0 0 6px #f33',
          }}
        >
          {s.level + 1}
        </LevelOrb>
      );
    });
  // a build stopped short of 50 can pick up where it left off
  // ...and a respec left part-way (powers or slots still to place) picks up where it stopped
  const respecLeft = respecUnfinished(gd, build, steps);
  const canContinue = respecLeft || (build.endLevel !== undefined && steps.some((s) => s.level > end));

  /**
   * Origin / Alignment (and Continue Leveling for a build stopped short of 50) centered on cx;
   * the popout drops from the Origin / Alignment button with the New Build screen's pane at
   * three-quarter scale.
   */
  const oaCenter = (cx: number, w: number) => (canContinue ? cx - w / 2 - 8 : cx);
  /**
   * The Origin / Alignment button (and Continue Leveling or Continue Respec, when it applies) with
   * the Origin / Alignment popout it opens.
   *
   * @param cx Centre x of the buttons as a group.
   * @param cy Centre y of the buttons.
   * @param w Width of a button.
   * @param h Height of a button.
   * @return The buttons and, when open, the popout.
   */
  const topButtons = (cx: number, cy: number, w: number, h: number) => {
    const oaX = oaCenter(cx, w);
    const PW = 470; // the pane at full size, drawn at POP scale
    const PH = ORIGIN_PANEL_H;
    const POP = 0.75;
    return (
      <>
        <InfoButton
          skin={skin}
          x={oaX}
          y={cy}
          w={w}
          h={h}
          text="Origin / Alignment"
          onClick={() => setOaOpen(!oaOpen)}
        />
        {canContinue ? (
          <InfoButton
            skin={skin}
            x={cx + w / 2 + 8}
            y={cy}
            w={w}
            h={h}
            text={respecLeft ? 'Continue Respec' : 'Continue Leveling'}
            onClick={continueLeveling}
          />
        ) : null}
        {oaOpen ? (
          <>
            <div
              {...POPUP_LAYER}
              className="abs"
              style={{ left: 0, top: 0, width: stage.w, height: stage.h, zIndex: 70 }}
              onClick={() => setOaOpen(false)}
            />
            <div
              className="abs"
              style={{ left: oaX - (PW * POP) / 2, top: cy + h / 2 + 6, width: PW * POP, height: PH * POP, zIndex: 71 }}
            >
              <div className="abs" style={{ left: 0, top: 0, width: PW, height: PH, zoom: POP }}>
                <MenuFrame x={0} y={0} w={PW} h={PH} skin={skin} style={{ background: skin.panel }} />
                <OriginAlignmentPanel
                  skin={skin}
                  x={0}
                  y={0}
                  w={PW}
                  originId={build.origin}
                  alignment={build.alignment}
                  onOrigin={(id) => void changeOrigin(id)}
                  onAlignment={(a) => setBuild({ ...build, alignment: a })}
                />
              </div>
            </div>
          </>
        ) : null}
      </>
    );
  };

  const picker_ = picker ? (
    <EnhancementPicker
      gd={gd}
      skin={skin}
      entry={picker.entry}
      entries={rules?.entries() ?? []}
      bonusLevel={build.exemplar ?? build.endLevel ?? 49}
      slot={picker.slot}
      originIndex={originIndex}
      atId={build.at}
      refusal={(b) => rules?.slotRefusal(picker.entry, picker.slot, b) ?? null}
      lastLevel={rules?.lastLevel() ?? 49}
      onClose={() => setPicker(null)}
      checkPlace={(placed) => {
        // the build with every piece in, each piece judged in its slot as the game would (enhRefusal)
        const after = placed.reduce((b, x) => setEnh(b, picker.entry.key, x.slot, x.enh, picker.entry.level), build);
        const rules = new BuildRules(gd, after);
        const entry = rules.entries().find((x) => x.key === picker.entry.key);
        for (const x of placed) {
          const why = entry && x.enh ? rules.enhRefusal(entry, x.slot, x.enh) : null;
          if (why) return `${gd.power(x.enh!.boost).dn} (slot ${x.slot + 1}): ${why}`;
        }
        return null;
      }}
      onPlace={(placed) => {
        play(placed.some((x) => x.enh) ? 'select5' : 'delete');
        setBuild(placed.reduce((b, x) => setEnh(b, picker.entry.key, x.slot, x.enh, picker.entry.level), build));
        setPicker(null);
      }}
    />
  ) : null;

  if (phone) {
    // no archetype label on a phone (it is in the menu pane): the tabs go right under the title;
    // the level log replaces the orb strip and Continue sits in the menu, so the panel runs down
    // to Back / Next
    const pg = phoneGeometry(stage, false);
    const P = phonePanel(pg, notes ? NOTES_BAR : 0);
    return (
      <PickGuard on={picking}>
        <TitleBar
          skin={skin}
          text={title}
          reserve={LOG_RESERVE}
          edit={rename}
          alt={pairInvalid ? INVALID_TITLE : undefined}
        />
        <LevelLog gd={gd} skin={skin} build={build} shown={shown} entries={entries} />
        <PhoneTabs
          skin={skin}
          labels={['Primary', 'Secondary', 'Pools', 'Totals']}
          active={tab}
          onChange={setTab}
          y={pg.tabsY}
        />
        <MenuFrame x={P.x} y={P.y} w={P.w} h={P.h} skin={skin} />
        {tab < 3 ? (
          renderPanel(
            { left: P.x + 2, top: P.y + 6, width: P.w - 4, height: P.h - 12 },
            { x: P.x + P.w, top: P.y + 18, height: P.h - 36 },
            overviewGeometry(P.w - 4, S, true),
            groups(COLUMNS[tab]!.column),
            tab,
          )
        ) : (
          <>
            <CombatSwitch skin={skin} left={P.x + 16} top={P.y + 10} width={P.w - 50} scale={TOTALS_ZOOM} />
            <GameScroll
              skin={skin}
              left={P.x + 16}
              top={P.y + 10 + COMBAT_ROW * TOTALS_ZOOM}
              width={P.w - 32}
              height={P.h - 24 - COMBAT_ROW * TOTALS_ZOOM}
              barX={P.x + P.w}
            >
              {/* a little larger text than the desktop panel; its spacing keeps it readable */}
              <div style={{ zoom: TOTALS_ZOOM }}>
                <TotalsPanel gd={gd} totals={totals} width={(P.w - 50) / TOTALS_ZOOM} pets={pets} />
              </div>
            </GameScroll>
          </>
        )}
        <PatchNotesBar skin={skin} y={pg.navTop - 8 - NOTES_BAR / 2} />
        <NextButton skin={skin} direction="left" text="New Build" onClick={toSetup} />
        <NextButton skin={skin} direction="right" text="Save / Share" onClick={() => setMenu(true)} />
        {picker_}
        <PetPanelLayer gd={gd} skin={skin} entries={pets} build={build} onSwitch={switchPet} />
        <PhoneTooltipLayer gd={gd} skin={skin} at={gd.archetype(build.at)} level={end} rules={rules} />
      </PickGuard>
    );
  }

  // the name stops just short of the Origin / Alignment button (two half-size lines past it), or of
  // the set finder's box over it while its powers are picked
  const titleEnd =
    Math.min(oaCenter(stage.w / 2, OA_W) - OA_W / 2, picking ? chooseBox(stage).x : Infinity) - TITLE_GAP;
  return (
    <PickGuard on={picking}>
      <TitleBar skin={skin} text={title} limit={titleEnd} edit={rename} alt={pairInvalid ? INVALID_TITLE : undefined} />
      <GameText
        font="title_14"
        scale={S}
        x={TOP_LABEL_RIGHT}
        y={vy(38)}
        align="right"
        colors={skin.heading}
        text={who}
      />
      {/* the set finder's button, right of the origin and archetype (Homecoming builds; see flags.ts) */}
      {SET_FINDER && gd.serverId === DEFAULT_SERVER ? (
        <button
          data-testid="finder:open"
          className="info-button"
          aria-label={FINDER_NAME}
          title={FINDER_NAME}
          onClick={openSetFinder}
          style={{
            left: TOP_LABEL_RIGHT + 8,
            top: 20,
            width: 36,
            height: 36,
            padding: 0,
            borderRadius: 18,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <FinderIcon size={20} />
        </button>
      ) : null}
      {topButtons(stage.w / 2, vy(22), OA_W, vy(26))}
      <MenuFrame x={32} y={58} w={1937} h={988} r25 outer skin={skin} />
      {/* level strip: reopen any level's in-game screen (levels after a stop are left off) */}
      {levelStrip(50, 92, 50, 34)}
      {COLUMNS.map((c) => (
        <MenuFrame key={c.x} x={c.x} y={TOP} w={c.w} h={H} skin={skin} />
      ))}
      {COLUMNS.map((c) => desktopPanel(c))}
      <MenuFrame x={1503} y={TOP} w={464} h={H} skin={skin} />
      {/* a patch move's changes sit above the totals until dismissed */}
      <PatchNotesBox skin={skin} x={1521} y={TOP + 16} w={420} />
      {/* the Out of Combat switch at the box's top right (under any patch notes), the totals below it */}
      <CombatSwitch skin={skin} left={1515} top={TOP + 12 + notesH} width={420} />
      <GameScroll
        skin={skin}
        left={1515}
        top={TOP + 12 + notesH + COMBAT_ROW}
        width={444}
        height={H - 30 - notesH - COMBAT_ROW}
        barX={1503 + 464}
      >
        <TotalsPanel gd={gd} totals={totals} width={420} pets={pets} />
      </GameScroll>
      <OverviewTooltips gd={gd} skin={skin} build={build} rules={rules} end={end} />
      <PetPanelLayer gd={gd} skin={skin} entries={pets} build={build} onSwitch={switchPet} />
      <NextButton skin={skin} direction="left" text="New Build" onClick={toSetup} />
      <NextButton skin={skin} direction="right" text="Save / Share" onClick={() => setMenu(true)} />
      {picker_}
    </PickGuard>
  );
}
