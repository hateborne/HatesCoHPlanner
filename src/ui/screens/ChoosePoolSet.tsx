import { useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { Power, PowerSet } from '../../data/types.ts';
import { swapOption } from '../../engine/actions.ts';
import { BuildRules, isPatronSet, patronArcNote } from '../../engine/rules.ts';
import { autoAdvanceReady, currentPick, inRespec, useStore } from '../../state/store.ts';
import { useEscape } from '../escape.ts';
import { useFreshHover, useHover } from '../hover.ts';
import { CheckBar } from '../components/CheckBar.tsx';
import { DescriptionBox, MenuFrame, NextButton, PowerSetFrame, TitleBar } from '../components/Chrome.tsx';
import { GameScroll } from '../components/GameScroll.tsx';
import { GameText } from '../components/GameText.tsx';
import { S, vx, vy } from '../skin/metrics.ts';
import { PHONE_DESCRIPTION_H, phoneGeometry, phonePanel, PhoneTabs } from '../components/Phone.tsx';
import { PhoneTooltipLayer } from '../components/PhoneTooltip.tsx';
import { PickTooltip, pressPickTooltip } from '../components/PickTooltip.tsx';
import { useStage } from '../components/Stage.tsx';
import { icon, SKINS, type Skin } from '../skin/skin.ts';

const ROW = vy(61); // PSET_SPACER / POW_SPACER
// planner: the Patron pools' own frame sits this far (virtual px) below the other epic sets' frame
const PATRON_GAP = 15;
// planner: the Patron pools always show in the villain skin, whatever the build's, to set them apart
const PATRON_SKIN = SKINS.villain;

/** One power set offered on the picker, with the reason it cannot be chosen (`block`) if so. */
type SetChoice = ReturnType<BuildRules['newSetChoices']>[number];

/** The props of PoolDescription. */
interface PoolDescriptionProps {
  skin: Skin; // the skin of the box
  phone: boolean; // the phone layout: with no hover, the chosen set / power stays described
  power?: Power; // the chosen power, described on the phone while nothing is hovered
  chosen?: PowerSet; // the chosen power set, described on the phone while nothing is hovered
  patronIds: ReadonlySet<number>; // the ids of the Patron power sets, which the box colours in the villain skin
}

/**
 * The description box: the hovered set or power. The client shows help only while the mouse is
 * over the lists (uiPowers.c); phones have no hover, so there the chosen set / power stays described.
 * A Patron pool in its own box, and its powers, are described in the villain skin's colour.
 */
function PoolDescription({ skin, phone, power, chosen, patronIds }: PoolDescriptionProps) {
  const hover = useHover((h) => h.description);
  const shownP = hover?.power ?? (phone && !hover ? power : undefined);
  const shownS = hover?.powerSet ?? (hover || !phone ? undefined : chosen);
  const descriptionText = hover?.powerSet
    ? hover.powerSet.lh || hover.powerSet.sh
    : shownP
      ? shownP.lh || shownP.sh
      : shownS
        ? shownS.lh || shownS.sh
        : '';
  // the powers listed are always the chosen set's
  const patron = shownS
    ? patronIds.has(shownS.id)
    : shownP !== undefined && chosen !== undefined && patronIds.has(chosen.id);
  return (
    <DescriptionBox
      skin={skin}
      iconSource={shownP ? icon('powers', shownP.icon || 'power_missing') : undefined}
      text={descriptionText}
      color={(patron ? PATRON_SKIN : skin).poolDescription}
      textScale={1.05}
    />
  );
}

/** The props of ChoosePoolSet. */
interface ChoosePoolSetProps {
  skin: Skin; // the skin the screen is drawn in
  kind: 'pool' | 'epic'; // which kind of power set is offered: the pool sets or the epic (and Patron) sets
}

/**
 * "CHOOSE A POOL POWER SET" (uiPowers.c): 1. choose one pool (or epic) set on the left,
 * 2. choose one power from it on the right; Finish returns to Choose a New Power with it picked.
 */
export function ChoosePoolSet({ skin, kind }: ChoosePoolSetProps) {
  const { gd, steps, level, closeSetPicker, finishLevel, tell, advanced } = useStore(
    useShallow((s) => ({
      gd: s.gd,
      steps: s.steps,
      level: s.level,
      closeSetPicker: s.closeSetPicker,
      finishLevel: s.finishLevel,
      tell: s.tell,
      advanced: s.advancedRespec,
    })),
  );
  useFreshHover(); // hover lives in useHover: hovering a bar redraws only the description box
  useEscape(() => closeSetPicker()); // back to the power list
  const pickIndex = level ? currentPick(steps, level) : -1;
  const rules = useMemo(() => (gd && level ? new BuildRules(gd, level.base) : null), [gd, level]);
  const [setId, setSetId] = useState<number | undefined>(level?.pendingSet);
  const [powerId, setPowerId] = useState<number | undefined>(
    level?.pendingSet !== undefined ? level.pendingPower : undefined,
  );
  const [tab, setTab] = useState(level?.pendingSet !== undefined ? 1 : 0);
  const [patronTold, setPatronTold] = useState(false); // the hero Patron note, once a visit
  const stage = useStage();
  const { phone } = stage;
  // the chosen set's powers. Reopened from the overview, or chosen again after a swap: a power the
  // build takes later can be taken here instead, and a power that would break a later pick is greyed
  // (worked out once per set: keyed on the swap's builds, not the level, which choosing a power replaces)
  const [orig, base, chained, edit] = [level?.orig, level?.base, !!level?.chain, level?.mode === 'edit'];
  const powers = useMemo(() => {
    if (!gd || !orig || !base || setId === undefined) return [];
    const baseRules = new BuildRules(gd, base);
    const options = gd.powerset(setId).p.map((pid) => baseRules.powerOption(pid, pickIndex));
    return edit ? options.map((o) => swapOption(gd, orig, base, pickIndex, o, chained)) : options;
  }, [gd, orig, base, chained, edit, setId, pickIndex]);
  if (!gd || !level || !rules) return null;

  const choices = rules.newSetChoices(kind, pickIndex);
  // the Patron pools get their own villain-coloured box below the other epic sets; Arachnos Soldiers
  // and Widows, whose only epic sets they are, see them as plain epic sets
  const patronSets = kind === 'epic' ? choices.filter((c) => isPatronSet(gd, c.powerSet)) : [];
  const patron = patronSets.length < choices.length ? patronSets : [];
  const others = choices.filter((c) => !patron.includes(c));
  const patronIds = new Set(patron.map((c) => c.powerSet.id));
  // first Patron bar below the first set bar: past the others' frame, the gap and its own top margin
  const patronOff = others.length && patron.length ? vy((others.length - 1) * 61 + 48 + PATRON_GAP + 48) : 0;
  const chosen = setId !== undefined ? gd.powerset(setId) : undefined;
  const powSkin = chosen && patronIds.has(chosen.id) ? PATRON_SKIN : skin;
  const description = (
    <PoolDescription
      skin={skin}
      phone={phone}
      power={powerId !== undefined ? gd.power(powerId) : undefined}
      chosen={chosen}
      patronIds={patronIds}
    />
  );
  /**
   * A column of check bars, one per power set; a click chooses the set (and may tell about Patron arcs).
   *
   * @param list The sets to list.
   * @param sk The skin the bars are drawn in.
   * @param x0 Centre x of the bars.
   * @param y0 Centre y of the first bar.
   * @param w Width of a bar.
   * @return The bars.
   */
  const setBars = (list: SetChoice[], sk: Skin, x0: number, y0: number, w: number) =>
    list.map((c, i) => (
      <CheckBar
        key={c.powerSet.id}
        testId={`set:${c.powerSet.id}`}
        skin={sk}
        x={x0}
        y={y0 + i * ROW}
        w={w}
        text={c.powerSet.dn}
        state={c.block ? 'unselectable' : c.powerSet.id === setId ? 'selected' : 'standard'}
        down={c.powerSet.id === setId}
        title={c.block ?? undefined}
        onClick={
          c.block
            ? undefined
            : () => {
                setSetId(c.powerSet.id);
                setPowerId(undefined);
                setTab(1);
                // the Patron arcs that unlock these are villain content: say so, once a visit (not to Arachnos
                // Soldiers and Widows, for whom they are the only choice)
                const note =
                  patronIds.has(c.powerSet.id) && !patronTold ? patronArcNote(gd, level.base, c.powerSet) : null;
                if (note) {
                  setPatronTold(true);
                  void tell({ title: 'Patron Power Pool', ...note });
                }
              }
        }
        onHover={(on) => useHover.setState({ description: on ? { powerSet: c.powerSet } : null })}
      />
    ));
  /**
   * Both groups of sets, each in its own frame (the frame 10/270 narrower than the bars, as
   * uiPowers.c draws it: 260 wide under 270 wide bars).
   *
   * @param x0 Centre x of the bars.
   * @param y0 Centre y of the first bar.
   * @param w Width of a bar.
   * @param frameOthers False leaves the other sets' frame to the caller.
   * @return The frames and bars.
   */
  const setLists = (x0: number, y0: number, w: number, frameOthers: boolean) => (
    <>
      {frameOthers && others.length ? (
        <PowerSetFrame skin={skin} x={x0} y={y0 - vy(48)} w={(w * 26) / 27} h={vy((others.length - 1) * 61 + 96)} />
      ) : null}
      {setBars(others, skin, x0, y0, w)}
      {patron.length ? (
        <PowerSetFrame
          skin={PATRON_SKIN}
          x={x0}
          y={y0 + patronOff - vy(48)}
          w={(w * 26) / 27}
          h={vy((patron.length - 1) * 61 + 96)}
        />
      ) : null}
      {setBars(patron, PATRON_SKIN, x0, y0 + patronOff, w)}
    </>
  );
  // Advanced Respec (a Respec build): a click on a power takes it and moves on, as on Choose a New Power
  const auto = advanced && inRespec(gd, level.base, pickIndex) && setId !== undefined;
  // a click on a power: chooses it (a second click clears it), or in Advanced Respec takes it and moves on
  const choosePower = (id: number) => {
    if (auto) {
      // the second click of a double-click would take a power on the next screen too
      if (!autoAdvanceReady()) return;
      closeSetPicker(setId, id);
      finishLevel();
      return;
    }
    setPowerId(id === powerId ? undefined : id);
  };
  /**
   * A column of check bars, one per power of the chosen set.
   *
   * @param x0 Centre x of the bars.
   * @param y0 Centre y of the first bar.
   * @param w Width of a bar.
   * @return The bars.
   */
  const powerBars = (x0: number, y0: number, w: number) =>
    powers.map((o, i) => (
      <CheckBar
        key={o.power.id}
        testId={`power:${o.power.id}`}
        skin={powSkin}
        x={x0}
        y={y0 + i * ROW}
        w={w}
        text={o.power.dn}
        state={o.state === 'available' ? 'selected' : 'unselectable'}
        down={o.power.id === powerId}
        isPower
        icon={o.power.id === powerId ? icon('powers', o.power.icon || 'power_missing') : undefined}
        title={o.reason}
        onClick={o.state === 'available' ? () => choosePower(o.power.id) : undefined}
        onLongPress={
          phone
            ? (pt) => pressPickTooltip(rules, o.power, pickIndex, pt, o.state === 'available' ? undefined : o.reason)
            : undefined
        }
        onHover={(on, anchor) => useHover.setState({ description: on ? { power: o.power, anchor } : null })}
      />
    ));

  if (phone) {
    const pg = phoneGeometry(stage, false);
    const P = phonePanel(pg, PHONE_DESCRIPTION_H + 8);
    const count = tab === 0 ? choices.length : powers.length;
    // with a Patron box the sets (and their powers) get frames, so they start below the frame's top
    const framed = patron.length > 0;
    const top = framed ? vy(48) + 12 : 44;
    // the last bar's y, then room below it for the bar (and its frame's bottom margin)
    const lastY =
      top + (tab === 1 ? (count - 1) * ROW : patron.length ? patronOff + (patron.length - 1) * ROW : (count - 1) * ROW);
    const listH = Math.max(0, lastY + Math.max(ROW, vy(48)) + 6);
    return (
      <>
        <TitleBar skin={skin} text={kind === 'pool' ? 'CHOOSE A POOL POWER SET' : 'CHOOSE AN EPIC POWER SET'} />
        <PhoneTabs
          skin={skin}
          labels={[kind === 'pool' ? '1. Pool set' : '1. Epic set', '2. Power']}
          active={tab}
          onChange={setTab}
          y={pg.tabsY}
        />
        <MenuFrame x={P.x} y={P.y} w={P.w} h={P.h} skin={skin} />
        <GameScroll skin={skin} left={P.x + 4} top={P.y + 12} width={P.w - 8} height={P.h - 24} barX={P.x + P.w}>
          <div style={{ position: 'relative', height: listH }}>
            {tab === 0 ? setLists(52, top, P.w - 90, framed) : null}
            {tab === 1 && framed && powers.length ? (
              <PowerSetFrame
                skin={powSkin}
                x={52}
                y={top - vy(30)}
                w={((P.w - 90) * 26) / 27}
                h={vy((powers.length - 1) * 61 + 60)}
              />
            ) : null}
            {tab === 1 ? powerBars(52, top, P.w - 90) : null}
          </div>
        </GameScroll>
        {description}
        <NextButton skin={skin} direction="left" text="Back" onClick={() => closeSetPicker()} />
        <NextButton
          skin={skin}
          direction="right"
          text="Finish"
          locked={powerId === undefined}
          onClick={() => closeSetPicker(setId, powerId)}
        />
        <PhoneTooltipLayer gd={gd} skin={skin} at={rules.at} level={rules.pickLevel(pickIndex)} rules={rules} />
      </>
    );
  }

  // uiPowers.c: both lists clip to y 80+4px .. +500*sy-7 (powerSetSelector / powerSelector), while
  // their scrollbars (doScrollBarEx) span 104..556 at x 85 + 4s and 950; sets start at y 151 and
  // powers at 133, 61 apart, 270*sx wide at x 135 / 636; each list sits in a drawFrame inner frame
  // 260 wide from first - 48 (sets) or first - 30 (powers); titles title_12 x 1.3 centered at
  // 270 / 771, baseline 75. Scroll range = h - 452, h = (sets + 1) * 61 or powers * 61.
  const clipTop = vy(80) + 4;
  const clipH = vy(500) - 7;
  const barTop = vy(104);
  const barH = vy(452);
  const L = { left: vx(85), width: vx(355) };
  const R = { left: vx(590), width: vx(370) };
  // the scroll content's height for a list `h` virtual px tall (the client's scroll range, h - 452)
  const contentH = (h: number) => Math.max(0, clipH + vy(h - 452));
  const setY = vy(151) - clipTop;
  const powY = vy(133) - clipTop;
  return (
    <>
      <TitleBar skin={skin} text={kind === 'pool' ? 'CHOOSE A POOL POWER SET' : 'CHOOSE AN EPIC POWER SET'} />
      <GameText
        font="title_12"
        scale={1.3 * S}
        x={vx(270)}
        y={vy(75)}
        align="center"
        colors={skin.heading}
        text={kind === 'pool' ? '1. Choose One Power Pool Set' : '1. Choose One Epic Power Set'}
      />
      <GameText
        font="title_12"
        scale={1.3 * S}
        x={vx(771)}
        y={vy(75)}
        align="center"
        colors={skin.heading}
        text="2. Choose One Power From Set"
      />
      <MenuFrame x={168} y={118} w={690} h={730} skin={skin} />
      <MenuFrame x={858} y={118} w={295} h={307} skin={skin} />
      <MenuFrame x={858} y={541} w={295} h={307} skin={skin} />
      <MenuFrame x={1153} y={118} w={702} h={730} skin={skin} />
      {/* no Show Detailed Info button between the frames: the advanced tooltip shows those numbers */}
      <GameScroll
        skin={skin}
        left={L.left}
        top={clipTop}
        width={L.width}
        height={clipH}
        barX={vx(85) + 4 * S}
        barTop={barTop}
        barHeight={barH}
      >
        <div
          style={{
            position: 'relative',
            height: contentH(
              (choices.length + 1) * 61 + (others.length && patron.length ? 2 * 48 + PATRON_GAP - 61 : 0),
            ),
          }}
        >
          {setLists(vx(135) - L.left, setY, vx(270), /*frameOthers=*/ true)}
        </div>
      </GameScroll>
      <GameScroll
        skin={skin}
        left={R.left}
        top={clipTop}
        width={R.width}
        height={clipH}
        barX={vx(950)}
        barTop={barTop}
        barHeight={barH}
      >
        <div style={{ position: 'relative', height: contentH(powers.length * 61) }}>
          {powers.length ? (
            <PowerSetFrame
              skin={powSkin}
              x={vx(636) - R.left}
              y={powY - vy(30)}
              w={vx(260)}
              h={vy((powers.length - 1) * 61 + 60)}
            />
          ) : null}
          {powerBars(vx(636) - R.left, powY, vx(270))}
        </div>
      </GameScroll>
      {description}
      <NextButton skin={skin} direction="left" text="Back" onClick={() => closeSetPicker()} />
      <NextButton
        skin={skin}
        direction="right"
        text="Finish"
        locked={powerId === undefined}
        onClick={() => closeSetPicker(setId, powerId)}
      />
      <PickTooltip gd={gd} skin={skin} rules={rules} pickIndex={pickIndex} />
    </>
  );
}
