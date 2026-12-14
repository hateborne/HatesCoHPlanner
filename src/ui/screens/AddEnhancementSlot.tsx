import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { GameData } from '../../data/gamedata.ts';
import type { Power, PowerSet } from '../../data/types.ts';
import type { Build } from '../../engine/build.ts';
import { boostPog, enhLevelLabel } from '../../engine/enhance.ts';
import { BuildRules, type BuildEntry } from '../../engine/rules.ts';
import { previewBuild, stepsOf, swapBoostLabel, useStore, useTooltipLevel } from '../../state/store.ts';
import type { LevelContext } from '../../state/store/types.ts';
import { lowestFreeLevels, stepSlotLevels } from '../../engine/schedule.ts';
import { useEscape } from '../escape.ts';
import { useFreshHover, useHover } from '../hover.ts';
import { SlotTooltip, usePointer, useShiftHint } from '../components/PowerTooltip.tsx';
import { PhoneTooltipLayer } from '../components/PhoneTooltip.tsx';
import { LockFlash } from '../components/LockFlash.tsx';
import { AdvancedInfo } from '../components/PowerInfoView.tsx';
import { CheckBar } from '../components/CheckBar.tsx';
import { ElectricFlash, preloadElectricFlash } from '../components/ElectricFlash.tsx';
import { SLOT_FLASH_TICKS } from '../electric.ts';
import {
  FadingText,
  MenuFrame,
  NextButton,
  PHONE_LEVEL_SCALE,
  RespecCounter,
  PowerSetFrame,
  SlotRing,
  SlotsAvailable,
  TitleBar,
  titleBarEnd,
} from '../components/Chrome.tsx';
import { GameScroll } from '../components/GameScroll.tsx';
import { GameText } from '../components/GameText.tsx';
import {
  PHONE_COUNTER_H,
  PHONE_PAD,
  PHONE_SET_GAP,
  phoneCounter,
  phoneGeometry,
  phonePanel as phoneFrame,
  PhoneTabs,
  type PhoneGeometry,
} from '../components/Phone.tsx';
import { Sprite } from '../components/Sprite.tsx';
import { useStage } from '../components/Stage.tsx';
import { fitScale, FONTS, S, SY, textWidth, TOP_LABEL_RIGHT, vs, vx, vy } from '../skin/metrics.ts';
import { icon, ui, type Skin } from '../skin/skin.ts';
import { play } from '../sound.ts';
import { smf } from '../smf.tsx';
import type { PowerSetGroup } from '../powersetgroup.ts';
import type { Rect, ScrollBarPlace, ViewRect } from '../stagelayout.ts';

// uiLevelSpec.c / uiCombineSpec.h (virtual units)
const FRAME_SPACE = 16;
const FRAME_WIDTH = 320;
const SL_FRAME_TOP = 92;
const FRAME_HEIGHT = 623;
const POOL_HEIGHT = 423;
const POWER_SPEC_H = 65;
const POWER_OFFSET = 50;
const POWER_WIDTH = 240;
const SPEC_W = 36;
const RING = vs(35); // EnhncTray_Ring (70x70) at scale .5
// phones: rings a finger can hit, and the rows spaced to hold them
const PHONE_RING = 56;
const PHONE_RING_STEP = 58;
const PHONE_ROW = 104;
// phones: the rings hang below the bar's center (so its name sits centered in the bar), not over it
const PHONE_RING_DY = 38;
// phones: the tapped power's line above the Slots Available row
const PHONE_INFO_H = 76;

/** A slot placed by a click on this visit to the level (uiLevelSpec.c enhancementAnim_add). */
interface NewSlot {
  ring: string; // its pending ring's key, `${entry key}:n${k}`
  clickedAt: number; // performance.now() of the click
}

/** Group owned, slottable entries by powerset for one panel (column 0 / 1 / 2, by category). */
function groups(rules: BuildRules, entries: BuildEntry[], column: number): PowerSetGroup[] {
  const by = new Map<number, PowerSetGroup>();
  for (const entry of entries) {
    const ref = rules.gd.setOfPower.get(entry.power.id);
    if ((ref ? rules.column(ref.powerSet) : 2) !== column) continue;
    const id = ref?.powerSet.id ?? -1;
    const g = by.get(id) ?? { powerSet: ref?.powerSet ?? null, title: ref?.powerSet.dn ?? 'Other', entries: [] };
    g.entries.push(entry);
    by.set(id, g);
  }
  return [...by.values()];
}

/**
 * The panel a moved slot's power is listed in, so the phone's slot screen opens on its tab.
 *
 * @param gd The game data.
 * @param level The level screen's state.
 * @return 0 primary, 1 secondary or 2 pools (as groups() files it); 0 when no slot is being moved.
 */
function movedColumn(gd: GameData | null | undefined, level: LevelContext | undefined): number {
  const key = level?.moved?.key;
  if (!gd || !key) return 0;
  const rules = new BuildRules(gd, level.orig);
  const entry = rules.entries().find((e) => e.key === key);
  if (!entry) return 0;
  const ref = gd.setOfPower.get(entry.power.id);
  return ref ? rules.column(ref.powerSet) : 2;
}

/** One power panel in stage px; y values are relative to the scroll viewport's top. */
interface PanelGeometry {
  frame: Rect;
  view: ViewRect;
  bar: ScrollBarPlace;
  barCx: number; // check-box center x, relative to view.left
  barW: number;
  ringX: number; // x of slot position 0 (the bar's x - 2), relative to view.left
  ring: number; // slot ring size
  ringStep: number; // slot ring spacing
  ringDy: number; // the rings' center below the bar's center
  headingCx: number; // set heading center x, relative to view.left
  boxW: number; // inner set frame width
  start: number; // primY before the first set
  row: number; // POWER_SPEC_H
  // phones: how far a set after another starts below the row after its last power (none: a whole
  // row, the game's)
  setGap?: number;
  tail: number; // content height past the last primY (makes max scroll = doc - view)
  unit: number; // virtual-y to stage px for the in-row offsets
}

/** Desktop panel i (0 primary, 1 secondary, 2 pool), from specMenu's frames, clip boxes and scrollbars. */
function desktopPanel(i: number): PanelGeometry {
  const frameX = [FRAME_SPACE, 512 - FRAME_WIDTH / 2, 1024 - FRAME_WIDTH - FRAME_SPACE][i]!;
  const fh = i === 2 ? POOL_HEIGHT : FRAME_HEIGHT;
  const clipTop = SL_FRAME_TOP + 4;
  const clipH = i === 2 ? fh - 11 : fh - 9;
  const view = fh - 24; // doScrollBarEx view height (frame - 2*R12)
  const left = vx(frameX) + 2;
  return {
    frame: { x: vx(frameX), y: vy(SL_FRAME_TOP), w: vx(FRAME_WIDTH), h: vy(fh) },
    view: { left, top: vy(clipTop), width: vx(FRAME_WIDTH) - 4, height: vy(clipH) },
    bar: { x: vx([334, 674, 1010][i]!), top: vy(SL_FRAME_TOP + 12), height: vy(view) },
    barCx: vx(frameX + POWER_OFFSET) - left,
    barW: vx(POWER_WIDTH),
    ringX: vx(frameX + POWER_OFFSET - 2) - left,
    ring: RING,
    ringStep: SPEC_W * S,
    ringDy: 20 * S,
    headingCx: vx(frameX + FRAME_WIDTH / 2) - left,
    boxW: vx(POWER_WIDTH - 10),
    start: vy(SL_FRAME_TOP + 50 - POWER_SPEC_H - clipTop),
    row: vy(POWER_SPEC_H),
    // doScrollBarEx doc = primY_end - 65 (absolute) and max offset = doc - view, so the content
    // (measured from clipTop) is primY_end + clipTop - 65 - view + clipH tall
    tail: vy(clipTop - POWER_SPEC_H - view + clipH),
    unit: SY,
  };
}

/** The single phone panel: the same row structure scaled by S, with finger-sized rings. */
function phonePanel(pg: PhoneGeometry): PanelGeometry {
  const P = phoneFrame(pg, PHONE_COUNTER_H + 8 + PHONE_INFO_H + 8);
  return {
    frame: P,
    view: { left: P.x + 2, top: P.y + 6, width: P.w - 4, height: P.h - 12 },
    bar: { x: P.x + P.w, top: P.y + 18, height: P.h - 36 },
    barCx: 54,
    barW: P.w - 96,
    ringX: 50, // the first ring just clear of the bar's icon, as on the desktop
    ring: PHONE_RING,
    ringStep: PHONE_RING_STEP,
    ringDy: PHONE_RING_DY,
    headingCx: P.w / 2,
    boxW: P.w - 106,
    start: -10 * S,
    row: PHONE_ROW,
    setGap: PHONE_SET_GAP,
    tail: 50,
    unit: S,
  };
}

/** The props of PowInfoBox. */
interface PowInfoBoxProps {
  power?: Power; // the hovered power; nothing is drawn but the frame without one
  powerSet?: PowerSet; // the power set the power belongs to, whose name is shown under the short help
  skin: Skin; // the skin the frame is drawn in
}

/**
 * info_PowManagement(kPowInfo_SpecLevel) (uiInfo.c:2185): an opaque R12 frame 334x193 centered on
 * (850, 617); the power name in title_14 at scale 1 (not screen-scaled, as the client does) right
 * of an 80-wide icon column; short help (game_14, aadeff) at ty + 30, then the set name (099cde)
 * at ty + 30 + the short help's pixel height; the icon centered in the header.
 */
function PowInfoBox({ power, powerSet, skin }: PowInfoBoxProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [h1, setH1] = useState(0);
  // measured after every render on purpose (the help text changes size); it settles once h1 matches
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const h = ref.current?.offsetHeight ?? 0;
    if (h !== h1) setH1(h);
  });
  const boxW = 330;
  const boxH = 90 + 2 * 14 + 75;
  const tx = 850 - boxW / 2;
  const ty = 617 - boxH / 2;
  const width = boxW - (2 * 3 + 10 + 80);
  const px = 14 * S;
  const textStyle = { fontFamily: "'Montreal'", fontSize: px, lineHeight: `${Math.round(1.255 * px)}px` };
  const name = power?.dn.toUpperCase() ?? '';
  const nameScale = Math.min(1, fitScale(FONTS.title_14, name, vx(width)));
  const headingH = Math.max(75, 30 + h1 + Math.round(1.255 * px) + 5);
  return (
    <>
      {/* the skin's frame, as every other frame of the screen is */}
      <MenuFrame x={vx(tx - 4)} y={vy(ty)} w={vx(boxW + 4)} h={vy(boxH)} style={{ background: '#000' }} skin={skin} />
      {power ? (
        <>
          <GameText
            font="title_14"
            scale={nameScale}
            x={vx(tx) + 80 * S}
            y={vy(ty) + 28 * S}
            colors={['#ffffff', '#ffffff']}
            text={name}
          />
          <div
            ref={ref}
            className="abs"
            style={{ ...textStyle, left: vx(tx) + 80 * S, top: vy(ty + 30), width: vx(width), color: '#aadeff' }}
          >
            {smf(power.sh)}
          </div>
          <div
            className="abs"
            style={{
              ...textStyle,
              left: vx(tx) + 80 * S,
              top: vy(ty + 30) + h1 * SY,
              width: vx(width),
              color: '#099cde',
            }}
          >
            {powerSet?.dn}
          </div>
          <Sprite
            source={icon('powers', power.icon || 'power_missing')}
            x={vx(tx) + 24 * S}
            y={vy(ty) + ((headingH - 32) * S) / 2}
            w={32 * S}
            h={32 * S}
          />
        </>
      ) : null}
    </>
  );
}

/** The props of HoveredInfo. */
interface HoveredInfoProps {
  gd: GameData; // the game data, to find the hovered power's power set
  skin: Skin; // the skin of the desktop info box's frame
  phone?: PhoneGeometry; // the phone layout's geometry; set on the phone, where the text is drawn instead
}

/** The last hovered power's info box (desktop) or its name and short help over the counter (phone). */
function HoveredInfo({ gd, skin, phone }: HoveredInfoProps) {
  const hovered = useHover((h) => h.description?.power);
  if (phone) {
    const c = phoneCounter(phone);
    return hovered ? (
      <div
        className="abs body-text scroll-y"
        style={{
          left: PHONE_PAD,
          top: c.y - 8 - PHONE_INFO_H,
          width: phone.w - 2 * PHONE_PAD,
          height: PHONE_INFO_H,
          color: '#7fd3ff',
          fontSize: 18,
          lineHeight: 1.25,
        }}
      >
        {hovered.dn}: {hovered.sh}
      </div>
    ) : null;
  }
  return (
    <PowInfoBox power={hovered} powerSet={hovered ? gd.setOfPower.get(hovered.id)?.powerSet : undefined} skin={skin} />
  );
}

/** The props of SlotTooltipLayer. */
interface SlotTooltipLayerProps {
  gd: GameData; // the game data
  skin: Skin; // the skin of the tooltip's frame
  atId: number; // the id of the build's archetype, for the Advanced view
  level: number; // the level being edited, for the Advanced view
  rules: BuildRules; // the build's rules, for the Advanced view
}

/** The slot-details / Advanced tooltip for the power bar under the pointer. */
function SlotTooltipLayer({ gd, skin, atId, level, rules }: SlotTooltipLayerProps) {
  const tooltip = useHover((h) => h.tooltip);
  const tooltipLevel = useTooltipLevel();
  const hint = useShiftHint();
  if (!tooltip || tooltipLevel === 'off') return null;
  return (
    <SlotTooltip
      gd={gd}
      skin={skin}
      power={tooltip.entry.power}
      x={tooltip.x}
      y={tooltip.y}
      avoid={tooltip.anchor}
      hint={tooltipLevel === 'basic' && hint}
      advanced={
        tooltipLevel === 'advanced' ? (
          <AdvancedInfo gd={gd} at={gd.archetype(atId)} entry={tooltip.entry} level={level} rules={rules} />
        ) : undefined
      }
    />
  );
}

/** The props of AddEnhancementSlot. */
interface AddEnhancementSlotProps {
  skin: Skin; // the skin the screen is drawn in
}

/**
 * "ADD AN ENHANCEMENT SLOT" (uiLevelSpec.c specMenu): click owned powers to place this level's
 * slots; click a just-placed slot to take it back. Finish unlocks when every slot is placed.
 */
export function AddEnhancementSlot({ skin }: AddEnhancementSlotProps) {
  const {
    gd,
    steps,
    level,
    addPendingSlot,
    removePendingSlot,
    finishLevel,
    backLevel,
    lockFlash,
    flashLocked,
    askConfirm,
  } = useStore(
    useShallow((s) => ({
      gd: s.gd,
      steps: s.steps,
      level: s.level,
      addPendingSlot: s.addPendingSlot,
      removePendingSlot: s.removePendingSlot,
      finishLevel: s.finishLevel,
      backLevel: s.backLevel,
      lockFlash: s.lockFlash,
      flashLocked: s.flashLocked,
      askConfirm: s.askConfirm,
    })),
  );
  useEscape(backLevel, level?.mode === 'edit'); // Escape cancels a level reopened from the overview
  useFreshHover(); // hover lives in useHover: hovering a bar redraws only the info box and tooltip
  useEffect(() => preloadElectricFlash(skin), [skin]); // the new-slot flash's art, before the first click
  // fadingText queue: "No slots to assign!" at the bottom, "FULL!" over the clicked bar
  const [fades, setFades] = useState<{ id: number; key?: string; full: boolean }[]>([]);
  const fadeId = useRef(0);
  // slots clicked in on this visit to the level (a new level.base starts a new visit): they grow
  // in under the electric crackle; once a slot is clicked in or out, the slots slide
  const [visit, setVisit] = useState<{ base: Build; added: NewSlot[] } | null>(null);
  // a moved slot's screen opens on the tab of the power it came from (phones)
  const [tab, setTab] = useState(() => movedColumn(useStore.getState().gd, useStore.getState().level));
  const stage = useStage();
  const { phone } = stage;
  const pg = phoneGeometry(stage);
  // hover tooltip: the game's slot details, or the Advanced view (setting or Shift)
  const mouse = usePointer();
  const flow = level ? stepsOf(steps, level) : steps;
  const step = level ? flow[level.step] : undefined;
  const preview = useMemo(() => (gd && level ? previewBuild(gd, steps, level) : null), [gd, steps, level]);
  const rules = useMemo(() => (gd && preview ? new BuildRules(gd, preview) : null), [gd, preview]);
  if (!gd || !level || !step || !rules) return null;
  const L = step.level;
  // enhancements are the finished build's: their level numbers read as on the build screen
  const buildEnd = preview!.endLevel ?? 49;
  const levels = stepSlotLevels(step); // a respec screen places the slots of several levels
  // a respec (uiReSpec.c respec_assignment) draws every power, greying the ones bought later
  // (not the screen for slots a power swap freed, which holds just those: store.finishSwap)
  const respec = !!level.flow && !level.freed;
  // whether the entry's power is bought after this level
  const later = (entry: BuildEntry) => entry.level > L;
  // a respec's slot level reopened from the overview (a Respec build's, or one an Arachnos build
  // had on training to 24): its slots may still go on any power
  const anyPower = respec || rules.slotsAnyPower(L);
  const entries = rules
    .entries()
    .filter((e) => (anyPower || !later(e)) && rules.slottable(e.power) && e.power.sm !== 0);
  // a freed-slot screen places only the freed slots, even where its levels have others left over
  const remaining = level.freed
    ? Math.min(rules.slotsLeft(levels), step.slots - level.pendingSlots.length)
    : rules.slotsLeft(levels);
  /**
   * @return Whether a slot added to the power still gives every freed slot a level at or after its
   *   power's (lowestFreeLevels, as previewBuild books them); a respec's levels may go anywhere.
   */
  const fitsFreed = (entry: BuildEntry) => {
    if (!level.freed) return true;
    const all = rules.entries();
    const owned = [...level.pendingSlots.map((k) => all.find((x) => x.key === k)?.level ?? 0), entry.level];
    return lowestFreeLevels(step.slotLevels ?? [], owned, L).every(
      (lv, i) => lv >= owned[i]! || rules.slotsAnyPower(lv),
    );
  };
  // Finish waits while a slot can still go somewhere (a freed slot: on a power owned by its level)
  const anyPlaceable = entries.some((e) => rules.slotBlock(e, L, levels) === null && fitsFreed(e));
  const visiting = visit?.base === level.base;
  const added = visiting ? visit.added : [];
  // how many slots are pending (clicked in, not yet finished) on the entry with this key
  const pendingOf = (key: string) => level.pendingSlots.filter((k) => k === key).length;

  /**
   * Adds a pending slot to a power, or says why it cannot (the bar flashes "FULL!", "Slot Levels Too
   * Low!" or the "No slots to assign!" text).
   *
   * @param entry The clicked power's entry.
   */
  const click = (entry: BuildEntry) => {
    // specLevel's order: no slots left beats a full power
    const noSlots = remaining <= 0;
    const block = noSlots ? 'No Slots' : rules.slotBlock(entry, L, levels);
    if (!block && !fitsFreed(entry)) {
      flashLocked(entry.key, 'Slot Levels Too Low!');
      return;
    }
    if (block) {
      // drawPowerAndEnhancements: fadingText only, no sound (powerselect2 is for a placed slot)
      const id = ++fadeId.current;
      setFades((f) => [...f, { id, key: entry.key, full: block !== 'No Slots' }]);
      window.setTimeout(() => setFades((f) => f.filter((x) => x.id !== id)), 1000);
      return;
    }
    // enhancementAnim_add, electric_init on the new ring, then sndPlay("powerselect2")
    const slot = { ring: `${entry.key}:n${pendingOf(entry.key)}`, clickedAt: performance.now() };
    // one click time per ring: an older one left for the same place would date the new slot's flash
    setVisit((v) => ({
      base: level.base,
      added: [...(v?.base === level.base ? v.added.filter((a) => a.ring !== slot.ring) : []), slot],
    }));
    addPendingSlot(entry.key);
    play('powerselect2');
  };
  const noSlotFades = fades
    .filter((f) => !f.full)
    .map((f) =>
      phone ? (
        <FadingText
          key={f.id}
          x={pg.w / 2}
          y={phoneCounter(pg).y + PHONE_COUNTER_H / 2}
          base={1.5}
          maxWidth={pg.w - 20}
          color="#ffffff"
          text="No slots to assign!"
        />
      ) : (
        <FadingText
          key={f.id}
          x={vx(512)}
          y={vy(SL_FRAME_TOP + FRAME_HEIGHT - 5)}
          base={1.5}
          color="#ffffff"
          text="No slots to assign!"
        />
      ),
    );
  /**
   * Takes back the newest pending slot of a power (a right-click on its bar or a click on the ring).
   *
   * @param key The power entry's key. With no pending slot, it flashes why if the power's slots at
   *   this level hold enhancements.
   */
  const unclick = (key: string) => {
    const index = level.pendingSlots.lastIndexOf(key);
    if (index < 0) {
      // nothing movable here: say why when the power's slots at this level hold enhancements
      if (
        rules.entries().some((x) => x.key === key && x.slots.some((s, i) => i > 0 && levels.includes(s.level) && s.enh))
      )
        flashLocked(key);
      return;
    }
    // the client plays nothing here; electric_removeById drops the newest slot's crackle
    const ring = `${key}:n${pendingOf(key) - 1}`;
    setVisit((v) => ({
      base: level.base,
      added: v?.base === level.base ? v.added.filter((a) => a.ring !== ring) : [],
    }));
    removePendingSlot(index);
  };

  /**
   * One panel of the screen: each power set's frame, heading and power bars with their slot rings,
   * pending slots, flashes and "FULL!" fades, in a scroll area.
   *
   * @param g The panel's geometry.
   * @param list The power sets (groups) to list.
   * @param key React key of the panel.
   * @return The panel's scroll area.
   */
  const renderPanel = (g: PanelGeometry, list: PowerSetGroup[], key: number) => {
    const items: ReactElement[] = [];
    const u = g.unit;
    let reveal: { top: number; bottom: number } | undefined; // the moved slot's power and light, kept in view
    let primY = g.start;
    for (const group of list) {
      primY += g.setGap !== undefined && group !== list[0] ? g.setGap : g.row;
      const top = primY;
      const boxAt = items.length; // the set frame goes in behind this set's heading and bars
      items.push(
        <GameText
          key={`h${group.powerSet?.id ?? 'x'}`}
          font="title_12"
          scale={S}
          x={g.headingCx}
          y={top - 23 * u}
          align="center"
          colors={skin.heading}
          text={group.title}
        />,
      );
      for (const entry of group.entries) {
        const y = primY;
        items.push(
          <CheckBar
            key={entry.key}
            testId={`slotbar:${entry.key}`}
            skin={skin}
            x={g.barCx}
            y={y}
            w={g.barW}
            halfText={!phone}
            clickSounds={[]}
            text={lockFlash?.key === entry.key ? lockFlash.label : entry.power.dn}
            state={respec && later(entry) ? 'unselectable' : 'standard'}
            icon={icon('powers', entry.power.icon || 'power_missing')}
            onClick={respec && later(entry) ? undefined : () => click(entry)}
            onRightClick={respec && later(entry) ? undefined : () => unclick(entry.key)}
            onLongPress={
              phone ? (pt) => useHover.setState({ press: { kind: 'power', entry, notes: [], ...pt } }) : undefined
            }
            onHover={(on, anchor) => {
              // the info box keeps the last hovered power; the tooltip only while over the bar
              if (on)
                useHover.setState({
                  description: { power: entry.power },
                  tooltip: phone ? null : { entry, x: mouse.current.x, y: mouse.current.y, anchor },
                });
              else useHover.setState((h) => (h.tooltip?.entry.key === entry.key ? { tooltip: null } : h));
            }}
          />,
        );
        if (lockFlash?.key === entry.key)
          items.push(
            <LockFlash
              key={`${entry.key}:flash-${lockFlash.id}`}
              flashKey={entry.key}
              x={g.barCx}
              y={y}
              w={g.barW}
              s={S}
            />,
          );
        // pending slots sit next to the bar (positions 1..k); the owned ones slide right by k. Only
        // this level's empty slots are pending -- ones holding an enhancement stay locked
        const pending = pendingOf(entry.key);
        let skip = pending;
        const owned = entry.slots.filter((slot, i) => {
          const isPending = skip > 0 && i > 0 && levels.includes(slot.level) && !slot.enh;
          if (isPending) skip--;
          return !isPending;
        });
        for (let k = 0; k < pending; k++) {
          const ring = `${entry.key}:n${k}`;
          const born = added.find((a) => a.ring === ring)?.clickedAt;
          const rx = g.ringX + (k + 1) * g.ringStep;
          items.push(
            <SlotRing
              skin={skin}
              key={ring}
              x={rx}
              y={y + g.ringDy}
              size={g.ring}
              pending
              born={born}
              title="Click or right-click to remove this slot"
              onClick={() => unclick(entry.key)}
              onRightClick={() => unclick(entry.key)}
            />,
          );
          // drawPowerAndEnhancements: electric_init on the new ring's center, inside the panel's clip
          if (born !== undefined)
            items.push(
              <ElectricFlash
                key={`${ring}:fx${born}`}
                x={rx}
                y={y + g.ringDy}
                ring={g.ring}
                born={born}
                duration={SLOT_FLASH_TICKS}
                skin={skin}
              />,
            );
        }
        // a moved slot not placed yet: it stays where it was, pulsing as on the desktop's drag, and
        // the rings after it keep their places
        const source = level.moved?.key === entry.key && !level.pendingSlots.length ? level.moved : undefined;
        if (source) {
          const boost = source.enh ? gd.powerById.get(source.enh.boost) : undefined;
          const rx = g.ringX + (source.slot + 1) * g.ringStep;
          // the power's bar down to the ring's light (2 px border, 22 px blur and 8 px spread: .drag-source)
          reveal = { top: y - 30 * u, bottom: y + g.ringDy + g.ring / 2 + 32 };
          items.push(
            <SlotRing
              skin={skin}
              key={`${entry.key}:moving`}
              x={rx}
              y={y + g.ringDy}
              size={g.ring}
              enhIcon={boost ? icon('enh', boost.icon) : undefined}
              frames={boost?.bf}
              pog={boost ? boostPog(gd, boost) : undefined}
              level={boost && source.enh ? enhLevelLabel(gd, boost, source.enh, buildEnd) : undefined}
              levelScale={phone ? PHONE_LEVEL_SCALE : undefined}
            />,
            <div
              key={`${entry.key}:moving-glow`}
              className="abs drag-source"
              data-testid="move-source"
              style={{
                left: rx - g.ring / 2 - 2,
                top: y + g.ringDy - g.ring / 2 - 2,
                width: g.ring + 4,
                height: g.ring + 4,
                borderRadius: '50%',
                boxSizing: 'border-box',
                zIndex: 10,
              }}
            />,
          );
        }
        owned.forEach((slot, i) => {
          const boost = slot.enh ? gd.powerById.get(slot.enh.boost) : undefined;
          const at = source && i >= source.slot ? i + 1 : i;
          items.push(
            <SlotRing
              skin={skin}
              key={`${entry.key}:${i}`}
              x={g.ringX + (pending + at + 1) * g.ringStep}
              y={y + g.ringDy}
              size={g.ring}
              slide={visiting}
              enhIcon={boost ? icon('enh', boost.icon) : undefined}
              frames={boost?.bf}
              pog={boost ? boostPog(gd, boost) : undefined}
              level={boost && slot.enh ? enhLevelLabel(gd, boost, slot.enh, buildEnd) : undefined}
              levelScale={phone ? PHONE_LEVEL_SCALE : undefined}
              title={
                boost && levels.includes(slot.level)
                  ? 'Holds an enhancement: remove it on the build screen to move this slot'
                  : `Slot gained at level ${slot.level + 1}`
              }
              onClick={boost && levels.includes(slot.level) ? () => flashLocked(entry.key) : undefined}
              onRightClick={boost && levels.includes(slot.level) ? () => flashLocked(entry.key) : undefined}
            />,
          );
        });
        for (const f of fades) {
          if (f.full && f.key === entry.key)
            items.push(
              <FadingText
                key={`full${f.id}`}
                x={g.barCx + g.barW / 2}
                y={y + 15 * u}
                base={1.5}
                maxWidth={phone ? pg.w - 40 : undefined}
                color="#ff0000"
                text="FULL!"
              />,
            );
        }
        primY += g.row;
      }
      // drawFrame(PIX2, R6) around the set: (bar x, top - 30), (POWER_WIDTH - 10) x (primY - top - 35)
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
    return (
      <GameScroll
        key={key}
        skin={skin}
        left={g.view.left}
        top={g.view.top}
        width={g.view.width}
        height={g.view.height}
        barX={g.bar.x}
        barTop={g.bar.top}
        barHeight={g.bar.height}
        reveal={reveal}
      >
        <div style={{ position: 'relative', height: Math.max(0, Math.ceil(primY + g.tail)) }}>{items}</div>
      </GameScroll>
    );
  };

  // a slot screen within a Respec build's respec (a reopened slot level, a swap's freed slots) is
  // titled and labelled as the respec's own
  const respecWords = respec || (preview!.respecTo !== undefined && L <= preview!.respecTo);
  const title = respecWords ? 'CHOOSE ALL ENHANCEMENT SLOTS:' : 'ADD AN ENHANCEMENT SLOT';
  /**
   * A panel's sets. The respec screen lists the third panel in the order the character got the
   * sets (ppPowerSets): the inherent sets from character creation first, then pools as picked
   * (checked in game: Inherent, Inherent Fitness, ..., Leadership, Psionic Mastery).
   */
  const panelGroups = (column: number) => {
    const list = groups(rules, entries, column);
    if (!respec || column !== 2) return list;
    // the order of a power set in the respec's third panel: Inherent.Inherent, other inherents, the rest
    const rank = (g: PowerSetGroup) =>
      g.powerSet?.n === 'Inherent.Inherent' ? 0 : g.powerSet?.n.startsWith('Inherent.') ? 1 : 2;
    // within a set, powers in the set's own order (granted in that order)
    const inSet = (g: PowerSetGroup, entry: BuildEntry) => g.powerSet?.p.indexOf(entry.power.id) ?? 0;
    return [...list]
      .sort((a, b) => rank(a) - rank(b))
      .map((g) => ({ ...g, entries: [...g.entries].sort((a, b) => inSet(g, a) - inSet(g, b)) }));
  };
  // Homecoming's respec slot screen: one line, "Slots Available: N" until every slot is placed
  const counter = (rect?: Rect) =>
    respec ? (
      <RespecCounter
        done={remaining <= 0}
        lines={[remaining > 0 ? `Slots Available: ${remaining}` : "Click 'Next' to Continue"]}
        {...rect}
      />
    ) : (
      <SlotsAvailable count={remaining} {...rect} />
    );
  const finishText = respec && level.mode === 'wizard' ? 'Next' : 'Finish';
  // a swap's freed slots: Cancel undoes the swap already confirmed (a moved slot's screen just cancels)
  const backText = level.freed && !level.moved ? 'Undo Swap' : level.mode === 'edit' ? 'Cancel' : 'Back';
  /**
   * Finish, asking first when freed slots no power here can take would be left unplaced (Finish
   * unlocks then); for a moved slot the question names the enhancement that goes with it.
   */
  const finish = () => {
    if (!level.freed || remaining <= 0) return finishLevel();
    // a moved slot: its enhancement goes too, so the question names it
    const enh = level.moved?.enh;
    const dropped = enh
      ? swapBoostLabel(gd, level.orig, { key: level.moved!.key, slot: level.moved!.slot, enh }, level.moved!.key)
      : null;
    if (level.moved) {
      void askConfirm({
        title: 'Leave the slot unplaced?',
        text: `The slot can't go on any power here and will be left unplaced${dropped ? ', and its enhancement removed:' : '. Finish anyway?'}`,
        sections: dropped
          ? [
              { heading: '', lines: [dropped] },
              { heading: 'Finish anyway?', lines: [] },
            ]
          : undefined,
        okLabel: 'Finish',
      }).then((ok) => {
        if (ok && useStore.getState().level === level) finishLevel();
      });
      return;
    }
    void askConfirm({
      title: 'Leave slots unplaced?',
      text: `${remaining} freed enhancement slot${remaining > 1 ? 's' : ''} can't go on any power here and will be left unplaced (the build shows ${remaining > 1 ? 'them' : 'it'} in red until placed). Finish anyway?`,
      okLabel: 'Finish',
    }).then((ok) => {
      if (ok && useStore.getState().level === level) finishLevel();
    });
  };
  /**
   * The line saying which level the slots belong to: a planner extra on the slot screen; in a
   * respec the game's own line.
   *
   * In a respec it is placed and sized as the power screens draw it (ChooseNewPower: prnt(450 sx,
   * 30 sy) at the screen's height scale, measured in game) -- drawn as unscaled 4K pixels it came
   * out tiny, over the title bar; this screen's longer title pushes it right of the bar.
   *
   * @param x Right edge of the line, for the phone and the non-respec text (stage px).
   * @param y Baseline of the same lines (stage px).
   * @return The text.
   */
  const levelLine = (x: number, y: number) =>
    respecWords && phone ? (
      <GameText
        font="title_12"
        scale={S}
        x={x}
        y={y}
        align="right"
        colors={['#ffffff', '#c0c0c0']}
        text={`Current Respec Level: ${L}`}
      />
    ) : respecWords ? (
      <GameText
        font="title_12"
        scale={SY}
        x={Math.max(vx(450), titleBarEnd(title) + vx(10))}
        y={vy(30)}
        colors={['#ffffff', '#c0c0c0']}
        text={`Current Respec Level: ${L}`}
      />
    ) : (
      <GameText font="title_14" scale={S} x={x} y={y} align="right" colors={skin.heading} text={`LEVEL ${L + 1}`} />
    );

  if (phone) {
    const g = phonePanel(pg);
    return (
      <>
        <TitleBar skin={skin} text={title} />
        {levelLine(pg.w - 12, pg.labelY)}
        <PhoneTabs skin={skin} labels={['Primary', 'Secondary', 'Pools']} active={tab} onChange={setTab} />
        <MenuFrame x={g.frame.x} y={g.frame.y} w={g.frame.w} h={g.frame.h} skin={skin} />
        {renderPanel(g, panelGroups(tab), 0)}
        {counter(phoneCounter(pg))}
        {noSlotFades}
        <HoveredInfo gd={gd} skin={skin} phone={pg} />
        <PhoneTooltipLayer gd={gd} skin={skin} at={gd.archetype(preview!.at)} level={L} rules={rules} />
        <NextButton skin={skin} direction="left" text={backText} onClick={backLevel} />
        <NextButton
          skin={skin}
          direction="right"
          text={finishText}
          locked={remaining > 0 && anyPlaceable}
          onClick={finish}
        />
      </>
    );
  }
  const headingW = textWidth(FONTS.gamebold_18, FONTS.gamebold_18.size * S, 'POOL POWERS');
  const headingX = vx(1024 - FRAME_WIDTH / 2 - FRAME_SPACE);
  const headingY = vy(SL_FRAME_TOP - 20);
  const dot = ui(`creation/enhancements/enhnctray_powertitle_dot`, skin);
  return (
    <>
      <TitleBar skin={skin} text={title} />
      {levelLine(TOP_LABEL_RIGHT, vy(38))}
      {[0, 1, 2].map((i) => {
        const f = desktopPanel(i).frame;
        return <MenuFrame key={i} x={f.x} y={f.y} w={f.w} h={f.h} skin={skin} />;
      })}
      {/* drawMenuHeader: gamebold_18 white -> 88b6ff centered on (848, 72), a dot 5s outside each end */}
      {/* the respec screen (uiReSpec.c respec_assignment) draws no POOL POWERS header */}
      {respec ? null : (
        <>
          <GameText
            font="gamebold_18"
            scale={S}
            x={headingX}
            y={headingY}
            centerY
            align="center"
            colors={['#ffffff', skin.poolHeading]}
            text="POOL POWERS"
          />
          <Sprite source={dot} x={headingX - (headingW / 2 + 15 * S)} y={headingY - 5 * S} w={10 * S} h={10 * S} />
          <Sprite source={dot} x={headingX + headingW / 2 + 5 * S} y={headingY - 5 * S} w={10 * S} h={10 * S} />
        </>
      )}
      {[0, 1, 2].map((i) => renderPanel(desktopPanel(i), panelGroups(i), i))}
      <HoveredInfo gd={gd} skin={skin} />
      <SlotTooltipLayer gd={gd} skin={skin} atId={preview!.at} level={L} rules={rules} />
      {counter()}
      {noSlotFades}
      <NextButton skin={skin} direction="left" text={backText} onClick={backLevel} />
      <NextButton
        skin={skin}
        direction="right"
        text={finishText}
        locked={remaining > 0 && anyPlaceable}
        onClick={finish}
      />
    </>
  );
}
