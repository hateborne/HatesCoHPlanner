import { useEffect, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { GameData } from '../../data/gamedata.ts';
import type { Power } from '../../data/types.ts';
import type { Build } from '../../engine/build.ts';
import { swapOption } from '../../engine/actions.ts';
import { BuildRules, type PowerOption, type SetOption } from '../../engine/rules.ts';
import { autoAdvanceReady, currentPick, inRespec, stepsOf, useStore, type LevelContext } from '../../state/store.ts';
import { useEscape } from '../escape.ts';
import { hoverPower, useFreshHover, useHover } from '../hover.ts';
import { DescriptionBox, MenuBar, MenuFrame, NextButton, RespecCounter, TitleBar } from '../components/Chrome.tsx';
import { GameText } from '../components/GameText.tsx';
import {
  PHONE_COUNTER_H,
  PHONE_DESCRIPTION_H,
  phoneCounter,
  phoneDescription,
  phoneGeometry,
  phonePanel,
  PhoneTabs,
  type Rect,
} from '../components/Phone.tsx';
import { PhoneTooltipLayer } from '../components/PhoneTooltip.tsx';
import { PickTooltip, pressPickTooltip } from '../components/PickTooltip.tsx';
import { desktopColumn, PowerColumn, type ColumnGeometry } from '../components/PowerColumn.tsx';
import { useStage } from '../components/Stage.tsx';
import { S, SY, TOP_LABEL_RIGHT, vx, vy } from '../skin/metrics.ts';
import { icon, type Skin } from '../skin/skin.ts';
import type { Point } from '../stagelayout.ts';

/** The props of HoverDescription. */
interface HoverDescriptionProps {
  skin: Skin; // the skin of the box
  fallback: Power | null; // the power described while none is hovered (the phone's chosen one)
  rect?: Rect; // where the box is placed (spread onto the box); its own default place without one
}

/** The green description box: follows the hovered power (on phones, the chosen one when nothing is hovered). */
function HoverDescription({ skin, fallback, rect }: HoverDescriptionProps) {
  const shown = useHover((h) => h.description?.power) ?? fallback;
  return (
    <DescriptionBox
      skin={skin}
      {...rect}
      iconSource={shown ? icon('powers', shown.icon || 'power_missing') : undefined}
      text={shown ? shown.lh || shown.sh : ''}
    />
  );
}

// phones: the tab a pick screen was left on, so coming back from the pool / epic picker (with or
// without a choice) shows Pools again; tied to the screen's build and pick
let tabMemo: { base: Build; step: number; pickIndex: number; tab: number } | null = null;

/**
 * Phones: which of the screen's tabs (Primary, Secondary, Pools) have something to pick now,
 * whether Pools has just opened (nothing new could be added at the previous pick), and whether an
 * epic pool has just become available (none could be opened at the previous pick).
 *
 * @param rules Rules of the build before this pick.
 * @param pickIndex The pick being made.
 * @param extra The third panel's sets (with a set chosen on the pool picker).
 * @return The open tabs, whether Pools just unlocked and whether epic pools just did.
 */
function phoneTabState(
  rules: BuildRules,
  pickIndex: number,
  extra: SetOption[],
): { tabsOpen: boolean[]; unlocked: boolean; epicUnlocked: boolean } {
  const options = rules.setOptions(pickIndex);
  // whether any of the sets has a power that can be picked now
  const any = (sets: SetOption[]) => sets.some((o) => o.powers.some((p) => p.state === 'available'));
  // whether a new pool or epic power set could be opened at pick i
  const newSet = (i: number) => rules.canAddNewSet('pool', i) || rules.canAddNewSet('epic', i);
  const pools = newSet(pickIndex) || any(extra);
  return {
    tabsOpen: [any(options.filter((o) => o.column === 0)), any(options.filter((o) => o.column === 1)), pools],
    unlocked: pools && !(pickIndex > 0 && newSet(pickIndex - 1)),
    epicUnlocked:
      rules.canAddNewSet('epic', pickIndex) && !(pickIndex > 0 && rules.canAddNewSet('epic', pickIndex - 1)),
  };
}

/**
 * Phones: the tab a pick screen opens on: the one it was left on (coming back from the pool
 * picker), Pools for a set just chosen there, the chosen power's tab, else the first tab with
 * something to pick.
 */
function initialTab(gd: GameData, steps: Parameters<typeof currentPick>[0], level: LevelContext): number {
  if (tabMemo && tabMemo.base === level.base && tabMemo.step === level.step && tabMemo.pickIndex === level.pickInStep)
    return tabMemo.tab;
  if (level.pendingSet !== undefined) return 2;
  const rules = new BuildRules(gd, level.base);
  const pickIndex = currentPick(steps, level);
  const options = rules.setOptions(pickIndex);
  const own = options.find((o) => o.powers.some((p) => p.power.id === level.pendingPower));
  if (own) return own.column;
  const { tabsOpen } = phoneTabState(
    rules,
    pickIndex,
    options.filter((o) => o.column === 2),
  );
  const first = tabsOpen.indexOf(true);
  return first < 0 ? 0 : first;
}

/** The props of ChooseNewPower. */
interface ChooseNewPowerProps {
  skin: Skin; // the skin the screen is drawn in
}

/**
 * "CHOOSE A NEW POWER" (uiLevelPower.c): primary and secondary panels, a third panel for pools,
 * the epic pool and VEAT branches, the green description line, and Back/Cancel + Finish.
 *
 * In a Respec (uiReSpec.c respec_powerLevel) the same screen walks every pick first: it reads
 * "Current Respec Level", counts Powers Bought / Powers Remaining, and steps with Back / Next.
 */
export function ChooseNewPower({ skin }: ChooseNewPowerProps) {
  const { gd, steps, level, choosePower, openSetPicker, finishLevel, backLevel, lockFlash, advanced } = useStore(
    useShallow((s) => ({
      gd: s.gd,
      steps: s.steps,
      level: s.level,
      choosePower: s.choosePower,
      openSetPicker: s.openSetPicker,
      finishLevel: s.finishLevel,
      backLevel: s.backLevel,
      lockFlash: s.lockFlash,
      advanced: s.advancedRespec,
    })),
  );
  // Escape cancels a level reopened from the overview (in the wizard, Back stays a button)
  useEscape(backLevel, level?.mode === 'edit');
  useFreshHover(); // hover lives in useHover: hovering a bar redraws only the description box
  // phones: the tab shown, and whether the Pools tab blinks green (the first time pools open in a
  // build, and the first time an epic pool can be opened, unless the screen opens on Pools), both
  // decided afresh for each pick: the screen stays mounted from one pick to the next (a respec's
  // powers), and deciding the blink once per pick keeps the store flags set below from cutting it
  // short
  const pickKey = level ? `${level.step}:${level.pickInStep}:${level.mode}` : '';
  /**
   * Decides the phone state for the current pick: its tab and whether Pools or the epic tab blinks.
   *
   * @return The pick's key, the tab to show and the two blink flags (wizard mode only, and only
   *   where the store has not yet recorded that blink).
   */
  const fresh = () => {
    if (!gd || !level) return { key: pickKey, tab: 0, pools: false, epic: false };
    const tab = initialTab(gd, steps, level);
    let pools = false;
    let epic = false;
    const store = useStore.getState();
    if (level.mode === 'wizard' && tab !== 2 && !(store.poolsBlinked && store.epicBlinked)) {
      const rules = new BuildRules(gd, level.base);
      const pk = currentPick(steps, level);
      const t = phoneTabState(
        rules,
        pk,
        rules.setOptions(pk).filter((o) => o.column === 2),
      );
      pools = t.unlocked && !store.poolsBlinked;
      epic = t.epicUnlocked && !store.epicBlinked;
    }
    return { key: pickKey, tab, pools, epic };
  };
  const [ps, setPs] = useState(fresh);
  if (ps.key !== pickKey) setPs(fresh());
  const { tab } = ps;
  const blink = ps.pools || ps.epic;
  // shows tab t and remembers it for this pick, so coming back from the pool picker finds it
  const setTab = (t: number) => {
    setPs({ ...ps, tab: t });
    if (level) tabMemo = { base: level.base, step: level.step, pickIndex: level.pickInStep, tab: t };
  };
  const stage = useStage();
  const { phone } = stage;
  useEffect(() => {
    if (!phone) return;
    if (ps.pools) useStore.setState({ poolsBlinked: true });
    if (ps.epic) useStore.setState({ epicBlinked: true });
  }, [ps.pools, ps.epic, phone, pickKey]);
  const pickIndex = level ? currentPick(steps, level) : -1;
  const rules = useMemo(() => (gd && level ? new BuildRules(gd, level.base) : null), [gd, level]);
  // reopened from the overview, or chosen again after a swap: a power the build takes later can be
  // taken here instead (store.takeEarlierFlow), when it could be taken at this level, and a power that
  // would break a later pick is greyed (worked out once per screen)
  const earlier = level?.mode === 'edit';
  // (keyed on the swap's builds, not the level: choosing a power replaces the level)
  const [orig, base, chained] = [level?.orig, level?.base, !!level?.chain];
  const offerOf = useMemo(() => {
    const seen = new Map<number, PowerOption>();
    return (o: PowerOption) => {
      if (!earlier || !gd || !orig || !base) return o;
      let v = seen.get(o.power.id);
      if (!v) seen.set(o.power.id, (v = swapOption(gd, orig, base, pickIndex, o, chained)));
      return v;
    };
  }, [earlier, gd, orig, base, chained, pickIndex]);
  const options = useMemo(
    () => (rules ? rules.setOptions(pickIndex).map((o) => ({ ...o, powers: o.powers.map(offerOf) })) : []),
    [rules, pickIndex, offerOf],
  );
  if (!gd || !level || !rules) return null;

  const primary = options.filter((o) => o.column === 0);
  const secondary = options.filter((o) => o.column === 1);
  const extra: SetOption[] = options.filter((o) => o.column === 2);
  if (level.pendingSet !== undefined && !extra.some((o) => o.powerSet.id === level.pendingSet)) {
    // A set chosen on the pool/epic picker shows only the chosen power, as in the game.
    const powerSet = gd.powerset(level.pendingSet);
    const chosen = powerSet.p
      .filter((pid) => pid === level.pendingPower)
      .map((pid) => offerOf(rules.powerOption(pid, pickIndex)));
    extra.push({ powerSet, kind: rules.setKind(powerSet), column: 2, owned: false, powers: chosen });
  }
  const canPool = rules.canAddNewSet('pool', pickIndex);
  const canEpic = rules.canAddNewSet('epic', pickIndex);
  // the client clears the help text when the mouse leaves a bar (uiLevelPower.c); phones have no
  // hover, so there the chosen power's text stays up
  const fallback = phone && level.pendingPower !== undefined ? gd.power(level.pendingPower) : null;
  // Advanced Respec (the tray's Respec button) within a Respec build's respec: a click picks the
  // power and moves on (Next, or Finish when reopened from the overview)
  const auto = advanced && inRespec(gd, level.base, pickIndex);
  /**
   * Handles a click on a power: chooses it (a second click on the chosen one clears it), or in
   * Advanced Respec takes it and moves straight on.
   *
   * @param power The clicked power.
   */
  const onChoose = (power: Power) => {
    // a power from a set chosen on the pool picker keeps that set shown; others drop it. A swap
    // that drops enhancements or frees slots is asked about on Finish (store.finishSwap)
    if (auto) {
      // the second click of a double-click would take a power on the next screen too
      if (!autoAdvanceReady()) return;
      choosePower(power.id);
      finishLevel();
      return;
    }
    choosePower(power.id === level.pendingPower ? undefined : power.id);
  };
  const firstStep = level.step === 0 && level.pickInStep === 0;
  const stepLevel = stepsOf(steps, level)[level.step]?.level ?? 0;
  const respec = !!level.flow;
  // a pick within a Respec build's respec, reopened from the overview, is labelled as the respec does
  const respecLabel = respec || (level.mode === 'edit' && inRespec(gd, level.base, pickIndex));
  // respec_powerCounter: picks still to make up to the respec level (this one included)
  const respecEnd = level.base.respecTo ?? 49;
  const remaining = level.base.picks.filter((p, i) => !p && (gd.core.schedule.power[i] ?? 99) <= respecEnd).length;
  const bought = level.base.picks.filter((p) => p).length;
  const chosen = level.pendingPower !== undefined;
  const extraButtons = (canPool ? 1 : 0) + (canEpic ? 1 : 0);
  const tabs = phoneTabState(rules, pickIndex, extra);
  // a tab with nothing to pick is greyed out; the screen never sits on one
  const shownTab = tabs.tabsOpen[tab] || tab !== 2 ? tab : Math.max(0, tabs.tabsOpen.indexOf(true));
  // opens the pool or epic power set picker, remembering that this screen was on the third tab
  const openPicker = (kind: 'pool' | 'epic') => {
    tabMemo = { base: level.base, step: level.step, pickIndex: level.pickInStep, tab: 2 };
    openSetPicker(kind);
  };
  // phones: a long press shows the power's tooltip at this pick's level (with why it can't be picked)
  const onLong = (o: SetOption['powers'][number], pt: Point) =>
    pressPickTooltip(rules, o.power, pickIndex, pt, o.state === 'unavailable' ? o.reason : undefined);

  // phones: the new pool / epic set bars a finger's height
  const BAR_H = phone ? 54 : vy(28);
  const pg = phoneGeometry(stage);
  // without the client's Show Detailed Info buttons over the frame tops, the lists start 25
  // higher (the third keeps its place under the new pool / epic set bars)
  const UP = -vy(25);
  const description = (
    <HoverDescription
      skin={skin}
      fallback={fallback}
      rect={phone && respec ? phoneDescription(pg, PHONE_COUNTER_H + 8) : undefined}
    />
  );
  const buttons = (
    <>
      {/* choosing a pick again after a swap: Cancel undoes the swap already confirmed */}
      <NextButton
        skin={skin}
        direction="left"
        text={level.chain ? 'Undo Swap' : level.mode === 'edit' || (firstStep && !respec) ? 'Cancel' : 'Back'}
        onClick={backLevel}
      />
      <NextButton
        skin={skin}
        direction="right"
        text={respec ? 'Next' : 'Finish'}
        locked={level.pendingPower === undefined}
        onClick={finishLevel}
      />
      {respec ? (
        <RespecCounter
          done={chosen}
          lines={
            chosen
              ? ["Click 'Next' to Continue", `Powers Remaining: ${remaining - 1}`]
              : [`Powers Bought: ${bought}`, `Powers Remaining: ${remaining}`]
          }
          {...(phone ? phoneCounter(pg) : {})}
        />
      ) : null}
    </>
  );
  /**
   * The "Choose from new pool / Epic power set" bars (uiLevelPower.c: drawMenuBar centered on the
   * third panel at y 85, or 55 and 85 when both show, FRAME_WIDTH wide, over the panel's top edge;
   * the panel's contents do not move).
   *
   * @param cx Centre x of the bars.
   * @param y0 Centre y of the first bar.
   * @param step Distance from the first bar to the second, when both show.
   * @param w Width of a bar.
   * @return The bars for the sets that can be opened.
   */
  const newSetBars = (cx: number, y0: number, step: number, w: number) => (
    <>
      {canPool ? (
        <MenuBar
          skin={skin}
          x={cx}
          y={y0}
          w={w}
          scale={phone ? S * 1.2 : S}
          text="Choose from new pool power set"
          onClick={() => openPicker('pool')}
        />
      ) : null}
      {canEpic ? (
        <MenuBar
          skin={skin}
          x={cx}
          y={y0 + (canPool ? step : 0)}
          w={w}
          scale={phone ? S * 1.2 : S}
          text="Choose from new Epic power set"
          onClick={() => openPicker('epic')}
        />
      ) : null}
    </>
  );
  /**
   * The level text at the top of the screen: "Current Respec Level" in a respec, else the level.
   *
   * @param x Right edge of the text, for the phone and the plain level (stage px).
   * @param y Baseline of the same texts (stage px).
   * @return The text.
   */
  const levelLabel = (x: number, y: number) =>
    respecLabel && phone ? (
      <GameText
        font="title_12"
        scale={S}
        x={x}
        y={y}
        align="right"
        colors={['#ffffff', '#c0c0c0']}
        text={`Current Respec Level: ${stepLevel}`}
      />
    ) : respecLabel ? (
      // uiReSpec.c respec_powerLevel: prnt(450 sx, 30 sy) in title_12, white to grey, with the
      // character's level as the game holds it (0 for level 1). The live game draws it unstretched
      // at the screen's height scale (about 300 wide at 2000, measured on an in-game screenshot)
      <GameText
        font="title_12"
        scale={SY}
        x={vx(450)}
        y={vy(30)}
        colors={['#ffffff', '#c0c0c0']}
        text={`Current Respec Level: ${stepLevel}`}
      />
    ) : (
      <GameText
        font="title_14"
        scale={S}
        x={x}
        y={y}
        align="right"
        colors={skin.heading}
        text={`LEVEL ${stepLevel + 1}`}
      />
    );

  if (phone) {
    const P = phonePanel(pg, PHONE_DESCRIPTION_H + 8 + (respec ? PHONE_COUNTER_H + 8 : 0));
    const lists = [primary, secondary, extra];
    const off = shownTab === 2 ? extraButtons * (BAR_H + 6) : 0;
    const g: ColumnGeometry = {
      left: P.x,
      top: P.y + 8 + off,
      width: P.w,
      height: P.h - 16 - off,
      barX: P.x + P.w,
      headingX: 20,
      barCx: 56,
      barW: P.w - 90,
      firstHeading: vy(31),
    };
    return (
      <>
        <TitleBar skin={skin} text="CHOOSE A NEW POWER" />
        {levelLabel(pg.w - 12, pg.labelY)}
        <PhoneTabs
          skin={skin}
          labels={['Primary', 'Secondary', 'Pools']}
          active={shownTab}
          onChange={setTab}
          disabled={[false, false, !tabs.tabsOpen[2]]}
          flash={blink ? 2 : undefined}
        />
        <MenuFrame x={P.x} y={P.y} w={P.w} h={P.h} skin={skin} />
        {shownTab === 2 ? newSetBars(P.x + P.w / 2, P.y + 6 + BAR_H / 2, BAR_H + 6, P.w - 12) : null}
        <PowerColumn
          skin={skin}
          g={g}
          sets={lists[shownTab] ?? []}
          pending={level.pendingPower}
          onChoose={onChoose}
          onHover={hoverPower}
          onLong={onLong}
          flash={lockFlash}
        />
        {description}
        {buttons}
        <PhoneTooltipLayer gd={gd} skin={skin} at={rules.at} level={rules.pickLevel(pickIndex)} rules={rules} />
      </>
    );
  }

  return (
    <>
      <TitleBar skin={skin} text="CHOOSE A NEW POWER" />
      {levelLabel(TOP_LABEL_RIGHT, vy(38))}
      {[0, 1, 2].map((i) => (
        <MenuFrame key={i} x={vx(16 + 336 * i)} y={vy(70)} w={vx(320)} h={vy(520)} skin={skin} />
      ))}
      <PowerColumn
        skin={skin}
        g={desktopColumn(0, UP)}
        sets={primary}
        pending={level.pendingPower}
        onChoose={onChoose}
        onHover={hoverPower}
        flash={lockFlash}
      />
      <PowerColumn
        skin={skin}
        g={desktopColumn(1, UP)}
        sets={secondary}
        pending={level.pendingPower}
        onChoose={onChoose}
        onHover={hoverPower}
        flash={lockFlash}
      />
      {newSetBars(vx(1024 - 16 - 160), vy(canPool && canEpic ? 55 : 85), vy(30), vx(320))}
      <PowerColumn
        skin={skin}
        g={desktopColumn(2, extraButtons ? 0 : UP)}
        sets={extra}
        pending={level.pendingPower}
        onChoose={onChoose}
        onHover={hoverPower}
        flash={lockFlash}
      />
      {description}
      {buttons}
      <PickTooltip gd={gd} skin={skin} rules={rules} pickIndex={pickIndex} />
    </>
  );
}
