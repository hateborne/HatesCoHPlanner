import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactElement } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { DEFAULT_SERVER } from '../../data/servers.ts';
import type { Power } from '../../data/types.ts';
import type { Build } from '../../engine/build.ts';
import { boostPog, enhLevelLabel } from '../../engine/enhance.ts';
import {
  moveSlotTo,
  moveTargets,
  RESPEC_UNFINISHED,
  setEnh,
  setExclusive,
  setOn,
  setPetOn,
} from '../../engine/actions.ts';
import { BuildRules, buildPairProblem, type BuildEntry } from '../../engine/rules.ts';
import { computeTotals, defaultOn, defaultsOf, exclusiveGroups, strengthCapped } from '../../engine/totals.ts';
import { openSetFinder, toggleChosenPower, useFinderOpen } from '../../state/finderopen.ts';
import { moveQuestion, respecUnfinished, useStore } from '../../state/store.ts';
import { CheckBar, OnSwitch } from '../components/CheckBar.tsx';
import { FINDER_NAME, FinderIcon } from '../components/FinderIcon.tsx';
import {
  InfoButton,
  MenuFrame,
  NextButton,
  PHONE_LEVEL_SCALE,
  PowerSetFrame,
  SlotRing,
  TitleBar,
  type TitleAlt,
  type TitleEdit,
} from '../components/Chrome.tsx';
import { GameScroll } from '../components/GameScroll.tsx';
import { GameText } from '../components/GameText.tsx';
import { PatchNotesBar, PatchNotesBox, patchNotesHeight } from '../components/PatchNotes.tsx';
import { PHONE_SET_GAP, phoneGeometry, phonePanel, PhoneTabs } from '../components/Phone.tsx';
import { PhoneTooltipLayer } from '../components/PhoneTooltip.tsx';
import { changeOrigin, ORIGIN_PANEL_H, OriginAlignmentPanel } from '../components/OriginAlignment.tsx';
import { usePointer } from '../components/PowerTooltip.tsx';
import { LockFlash } from '../components/LockFlash.tsx';
import { PetPanelLayer, usePetCards } from '../components/PetCard.tsx';
import { petPowerDefault } from '../../engine/pettotals.ts';
import { useStage } from '../components/Stage.tsx';
import { COMBAT_GAP, COMBAT_ROW, CombatSwitch, combatRow, TotalsPanel } from '../components/TotalsPanel.tsx';
import { S, SY, TOP_LABEL_RIGHT, vy } from '../skin/metrics.ts';
import { icon, type Skin } from '../skin/skin.ts';
import { play } from '../sound.ts';
import type { PowerSetGroup } from '../powersetgroup.ts';
import { EnhancementPicker } from './EnhancementPicker.tsx';
import { PickingBlur, PowersToConsider } from './FinderPicking.tsx';
import { useCopyHoveredSlot } from '../copyenh.ts';
import { useEscape } from '../escape.ts';
import { clearHover, useFreshHover, useHover } from '../hover.ts';
import { longPress, pressKeys } from '../press.ts';
import { Backdrop } from '../components/Backdrop.tsx';
import { useCombat } from '../../state/combat.ts';
import { ISSUE } from '../skin/palette.ts';
import type { Point, ScrollBarPlace, ViewRect } from '../stagelayout.ts';
import {
  COLUMNS,
  H,
  NOTES_BAR,
  OA_W,
  overviewGeometry,
  TITLE_GAP,
  TOP,
  TOTALS_ZOOM,
  type OverviewGeometry,
} from './overview/geometry.ts';
import { LevelLog, LOG_RESERVE } from './overview/LevelLog.tsx';
import { LevelOrb, OrbLight } from './overview/LevelOrb.tsx';
import { OverviewTooltips } from './overview/OverviewTooltips.tsx';
import { PickGuard } from './overview/PickGuard.tsx';
import {
  cancelSlotDrag,
  DragSource,
  DraggedRing,
  DropMarker,
  endOfDrag,
  flashLanded,
  LandFlash,
  startSlotDrag,
  useSlotDrag,
} from './overview/SlotDrag.tsx';

// the title's warning for a build whose power sets can't go together (buildPairProblem), in the
// issues' red
const INVALID_TITLE: TitleAlt = { text: 'INVALID POWER SETS', colors: [ISSUE, '#e00000'] };

// the build name's longest length (New Build's field; checkBuild cuts imports to it)
const NAME_MAX = 40;

/** The props of Overview. */
interface OverviewProps {
  skin: Skin; // the skin the screen is drawn in
}

// what a power's bar flashes when a dragged slot can't go on it (BuildRules.slotBlock's refusals)
const DROP_REFUSALS: Record<string, string> = {
  Full: 'Full!',
  'Not owned yet': 'Slot Levels Too Low!',
  'No Slots': 'No Slots!',
};

/**
 * Build overview: the level strip (reopen any level's in-game screen), every power drawn the way
 * the Add an Enhancement Slot / Enhancement Management screens draw them (set frames, power
 * bars, slot rings under each bar), totals, and a hover box with the power's description.
 *
 * Planner extras: each bar's floating switch counts the power in the totals (the bar turns green
 * while it counts), exclusive granted toggles (Bio Armor's Adaptations, Dual Pistols' ammo,
 * Staff Fighting's forms) get one drop-down on the granting power's bar, a ring click picks an
 * enhancement and a right-click clears it; on the desktop a bought slot is dragged to another
 * power (a phone's picker has Move Slot instead).
 */
export function Overview({ skin }: OverviewProps) {
  // only the fields drawn here: a store change elsewhere (Shift, a notice) must not redraw the screen
  const {
    gd,
    build,
    steps,
    editPick,
    editSlots,
    moveSlot,
    pickerAgain,
    pickerReopened,
    toSetup,
    setBuild,
    setMenu,
    continueLeveling,
    lockFlash,
    flashLocked,
    askConfirm,
    notify,
  } = useStore(
    useShallow((s) => ({
      gd: s.gd,
      build: s.build,
      steps: s.steps,
      editPick: s.editPick,
      editSlots: s.editSlots,
      moveSlot: s.moveSlot,
      pickerAgain: s.pickerAgain,
      pickerReopened: s.pickerReopened,
      toSetup: s.toSetup,
      setBuild: s.setBuild,
      setMenu: s.setMenu,
      continueLeveling: s.continueLeveling,
      lockFlash: s.lockFlash,
      flashLocked: s.flashLocked,
      askConfirm: s.askConfirm,
      notify: s.notify,
    })),
  );
  // for the room it takes: the list itself is drawn by PatchNotesBox / PatchNotesBar
  const notes = useStore((s) => s.patchNotes);
  const notesH = notes ? patchNotesHeight(notes.lines) : 0;
  // the enhancement picker, with the build it was opened on: a build opened over it (a share link
  // pasted into the address) closes it, since its power and slot belong to the build before
  // (touch: opened by a finger, so it offers Move Slot, a finger's way to move the slot)
  const [opened, setPicker] = useState<{ entry: BuildEntry; slot: number; on: Build; touch?: boolean } | null>(null);
  // the last press on a ring: a finger's opens a picker with Move Slot
  const lastPress = useRef('mouse');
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
  const { picking, chosenPowers, panelDrawn } = useFinderOpen(
    useShallow((s) => ({ picking: s.picking, chosenPowers: s.chosenPowers, panelDrawn: s.panelDrawn })),
  );
  // the copy keys over a slotted enhancement copy its recipe and salvage (where the set finder shows:
  // this is a piece of its shopping list; not under the enhancement picker, nor while the finder's powers are picked)
  useCopyHoveredSlot(gd ?? null, gd?.serverId === DEFAULT_SERVER && !opened && !picking);
  const stage = useStage();
  const { phone } = stage;
  const rules = useMemo(() => (gd && build ? new BuildRules(gd, build) : null), [gd, build]);
  // the powers glowing while a slot is dragged: the ones that can take it (start and end of a drag only)
  const dragTargets = useSlotDrag((d) => d.drag?.targets);
  /** @return The entries a bought slot of an entry can be dragged to (moveSlotTo allows it). */
  const slotTargets = (key: string, slot: number): string[] => (gd && build ? moveTargets(gd, build, key, slot) : []);
  // a build changed under a drag (a link opened, another tab), or the overview gone: the drag ends
  // where it started, never dropped on the new build
  useEffect(() => cancelSlotDrag, [build]);
  /**
   * Drop a dragged slot on a power: moved there with its enhancement, asking first when that power
   * can't take the enhancement; a power that can't take the slot flashes why.
   *
   * @param from The entry the slot was dragged from.
   * @param slot Its ring there.
   * @param toKey The entry it was let go over (null: none).
   * @param toRing The ring of it let go over, whose place the slot takes (absent: its bar, so last).
   */
  const dropSlot = async (from: BuildEntry, slot: number, toKey: string | null, toRing?: number) => {
    // the build the drag began on, still the one shown (a drop never writes over another)
    if (!gd || !build || !rules || !toKey || toKey === from.key || useStore.getState().build !== build) return;
    const to = rules.entries().find((e) => e.key === toKey);
    if (!to) return;
    const moved = moveSlotTo(gd, build, from.key, slot, toKey, toRing);
    if ('block' in moved && moved.block === RESPEC_UNFINISHED) {
      notify('Choose every power first: use Continue Respec');
      return;
    }
    if ('block' in moved) {
      flashLocked(toKey, DROP_REFUSALS[moved.block] ?? `${moved.block}!`);
      return;
    }
    if (moved.enh && moved.refusal) {
      const ok = await askConfirm({
        ...moveQuestion(gd, { from, fromSlot: slot, to, toSlot: moved.slot }, moved.enh, moved.refusal),
        okLabel: 'OK',
      });
      // Cancel leaves it where it was, and so does a build changed meanwhile
      if (!ok || useStore.getState().build !== build) return;
    }
    // as the slot screen places a slot: its sound, and the crackle on the ring it lands in
    play('powerselect2');
    setBuild(moved.build);
    flashLanded(toKey, moved.slot);
  };
  // Cancel on a moved slot's screen: the picker it was moved from, open again on the build as it was
  useEffect(() => {
    if (!pickerAgain || !rules || !build) return;
    const entry = rules.entries().find((e) => e.key === pickerAgain.key);
    // its Move Slot was a finger's (or a phone's): the picker opens with it again
    if (entry && entry.slots[pickerAgain.slot]) setPicker({ entry, slot: pickerAgain.slot, on: build, touch: true });
    pickerReopened();
  }, [pickerAgain, rules, build, pickerReopened]);
  const outOfCombat = useCombat((s) => s.outOfCombat);
  const totals = useMemo(
    () => (gd && build && rules ? computeTotals(gd, rules, build, undefined, outOfCombat) : null),
    [gd, build, rules, outOfCombat],
  );
  // the powers at their recharge cap, at the totals' level (computeTotals' default)
  const capped = useMemo(
    () =>
      gd && build && rules && totals ? strengthCapped(gd, rules, totals, build.exemplar ?? build.endLevel ?? 49) : [],
    [gd, build, rules, totals],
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
  const groups = (column: number): PowerSetGroup[] => {
    const by = new Map<number, PowerSetGroup>();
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
    if (phone || useSlotDrag.getState().drag) return;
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
    view: ViewRect,
    bar: ScrollBarPlace,
    g: OverviewGeometry,
    list: PowerSetGroup[],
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
          ? (pt: Point) =>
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
            glow={isChosen || !!dragTargets?.includes(entry.key)}
            // while picking, the bar says what a press does (its glow is a picture only)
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
        // desktop: where a slot dragged onto this power would land
        if (!phone)
          items.push(
            <DropMarker
              key={`${entry.key}:drop`}
              entryKey={entry.key}
              slots={entry.slots.length}
              ringAt={(i) => g.ringX + (i + 1) * g.ringStep}
              y={y + g.ringDy}
              size={g.ring}
            />,
          );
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
            // desktop: the slot being dragged pulses where it is; one dropped here crackles
            if (!phone)
              items.push(
                <LandFlash
                  key={`${entry.key}:${i}:landed`}
                  entryKey={entry.key}
                  slot={i}
                  x={g.ringX + (i + 1) * g.ringStep}
                  y={y + g.ringDy}
                  size={g.ring}
                  skin={skin}
                />,
              );
            if (!phone)
              items.push(
                <DragSource
                  key={`${entry.key}:${i}:drag`}
                  entryKey={entry.key}
                  slot={i}
                  style={{
                    left: g.ringX + (i + 1) * g.ringStep - g.ring / 2 - 2,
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
                      // no tooltip or orb blink while a slot is dragged over the rings
                      !useSlotDrag.getState().drag &&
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
              onClick={() =>
                picking || endOfDrag()
                  ? undefined
                  : setPicker({ entry, slot: i, on: build, touch: lastPress.current === 'touch' })
              }
              // desktop: a bought slot is dragged to another power by a mouse or pen (a finger's picker
              // has Move Slot)
              onPointerDown={(e) => {
                lastPress.current = e.pointerType;
                if (!phone && !picking && i >= 1)
                  startSlotDrag(e, {
                    stage,
                    key: entry.key,
                    slot: i,
                    look: {
                      enhIcon: boost ? icon('enh', boost.icon) : undefined,
                      frames: boost?.bf,
                      pog: boost ? boostPog(gd, boost) : undefined,
                      size: g.ring,
                    },
                    targets: () => slotTargets(entry.key, i),
                    onDrop: (toKey, toRing) => void dropSlot(entry, i, toKey, toRing),
                  });
              }}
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
                color: ISSUE,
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
            <Backdrop zIndex={70} onClick={() => setOaOpen(false)} />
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
      // a finger's way to move a slot (a mouse or pen drags it); the power's own slot never moves
      moveButton={phone || !!picker.touch}
      onMoveSlot={
        (phone || picker.touch) && picker.slot >= 1
          ? () => {
              setPicker(null);
              moveSlot(picker.entry.key, picker.slot);
            }
          : undefined
      }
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
        ) : picking ? (
          // the set finder's powers are picked: the tab lists them in place of the totals
          <PowersToConsider
            gd={gd}
            skin={skin}
            left={P.x + 16}
            top={P.y + 10}
            width={P.w - 32}
            height={P.h - 20}
            barX={P.x + P.w}
            zoom={TOTALS_ZOOM}
          />
        ) : (
          <>
            <CombatSwitch
              skin={skin}
              left={P.x + 16}
              top={P.y + 10}
              width={P.w - 50}
              scale={TOTALS_ZOOM}
              capped={capped}
            />
            <GameScroll
              skin={skin}
              left={P.x + 16}
              top={P.y + 10 + (combatRow(true) + COMBAT_GAP) * TOTALS_ZOOM}
              width={P.w - 32}
              height={P.h - 24 - (combatRow(true) + COMBAT_GAP) * TOTALS_ZOOM}
              barX={P.x + P.w}
            >
              {/* a little larger text than the desktop panel; its spacing keeps it readable */}
              <div style={{ zoom: TOTALS_ZOOM }}>
                <TotalsPanel gd={gd} totals={totals} width={(P.w - 50) / TOTALS_ZOOM} pets={pets} underSwitch />
              </div>
            </GameScroll>
          </>
        )}
        <PatchNotesBar skin={skin} y={pg.navTop - 8 - NOTES_BAR / 2} />
        <NextButton skin={skin} direction="left" text="New Build" onClick={toSetup} />
        <NextButton skin={skin} direction="right" text="Save / Share" onClick={() => setMenu(true)} />
        {picker_}
        <PetPanelLayer gd={gd} skin={skin} entries={pets} build={build} onSwitch={switchPet} />
        {/* once drawn, the set finder's panel covers this screen and shows long-press tooltips of its own */}
        {panelDrawn && !picking ? null : (
          <PhoneTooltipLayer gd={gd} skin={skin} at={gd.archetype(build.at)} level={end} rules={rules} />
        )}
      </PickGuard>
    );
  }

  // the name stops just short of the Origin / Alignment button (two half-size lines past it)
  const titleEnd = oaCenter(stage.w / 2, OA_W) - OA_W / 2 - TITLE_GAP;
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
      {/* the set finder's button, right of the origin and archetype (Homecoming builds) */}
      {gd.serverId === DEFAULT_SERVER ? (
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
          <FinderIcon size={30} />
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
      {picking ? (
        // the set finder's powers are picked: the box lists them in place of the totals
        <PowersToConsider
          gd={gd}
          skin={skin}
          left={1515}
          top={TOP + 12}
          width={420}
          height={H - 30}
          barX={1503 + 464}
          main
        />
      ) : (
        <>
          {/* a patch move's changes sit above the totals until dismissed */}
          <PatchNotesBox skin={skin} x={1521} y={TOP + 16} w={420} />
          {/* the Out of Combat switch at the box's top right (under any patch notes), the totals below it */}
          <CombatSwitch skin={skin} left={1515} top={TOP + 12 + notesH} width={420} capped={capped} />
          <GameScroll
            skin={skin}
            left={1515}
            top={TOP + 12 + notesH + COMBAT_ROW + COMBAT_GAP}
            width={444}
            height={H - 30 - notesH - COMBAT_ROW - COMBAT_GAP}
            barX={1503 + 464}
          >
            <TotalsPanel gd={gd} totals={totals} width={420} pets={pets} underSwitch />
          </GameScroll>
        </>
      )}
      <OverviewTooltips gd={gd} skin={skin} build={build} rules={rules} end={end} />
      <PetPanelLayer gd={gd} skin={skin} entries={pets} build={build} onSwitch={switchPet} />
      <NextButton skin={skin} direction="left" text="New Build" onClick={toSetup} />
      <NextButton skin={skin} direction="right" text="Save / Share" onClick={() => setMenu(true)} />
      {/* while powers are picked, all but the power sets and the totals box is blurred */}
      {picking ? (
        <PickingBlur
          clear={[...COLUMNS.map((c) => c.x), 1503].map((x, i) => ({
            x: x - 3,
            y: TOP - 3,
            w: (i < COLUMNS.length ? COLUMNS[i]!.w : 464) + 6,
            h: H + 6,
          }))}
        />
      ) : null}
      {picker_}
      {phone ? null : <DraggedRing skin={skin} />}
    </PickGuard>
  );
}
