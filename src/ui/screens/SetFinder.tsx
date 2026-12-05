import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { bonusChoices, fitQuery, pickablePowers, setGroupsOf } from '../../engine/finder/view.ts';
import { BuildRules } from '../../engine/rules.ts';
import { readShopping } from '../../io/shopping.ts';
import { swapId, useFinder } from '../../state/finder.ts';
import { closeSetFinder, finishPicking, useFinderOpen } from '../../state/finderopen.ts';
import { useStore } from '../../state/store.ts';
import { MenuFrame, SetTitle } from '../components/Chrome.tsx';
import { FINDER_NAME } from '../components/FinderIcon.tsx';
import { PHONE_TAB_ROW, PhoneTabs } from '../components/Phone.tsx';
import { PhoneTooltipLayer } from '../components/PhoneTooltip.tsx';
import { useStage } from '../components/Stage.tsx';
import { useEscape } from '../escape.ts';
import { useFreshHover } from '../hover.ts';
import { closeOnOutsideClick } from '../outsideclick.ts';
import type { Skin } from '../skin/skin.ts';
import { ChoosePowers } from './setfinder/ChoosePowers.tsx';
import { Detail } from './setfinder/Detail.tsx';
import { ResultList } from './setfinder/ResultList.tsx';
import { ResetButton, SearchButton } from './setfinder/SearchButton.tsx';
import { SearchForm, type ChosenPowers } from './setfinder/SearchForm.tsx';
import { PieceTooltip } from './setfinder/SwapPieces.tsx';
import { DesktopShopping, PhoneShopping } from './setfinder/Shopping.tsx';

/** Hear the browser's storage change (another tab wrote), for useSyncExternalStore. */
function onStorage(listener: () => void): () => void {
  window.addEventListener('storage', listener);
  return () => window.removeEventListener('storage', listener);
}

// room a scroll area keeps beside its content for a glow (a label's on the left, a colour box's on the right; stage px)
const GLOW_ROOM = 14;
const PHONE_TABS = ['Search', 'Results', 'Kept', 'List'];
const LIST_TAB = 3;

/** The props of KeepSelectedButton. */
interface KeepSelectedButtonProps {
  width: number; // the button's width (stage px)
}

/** The phone's button under the results: keeps the swap whose gains and losses show, or lets it go when it is kept. */
function KeepSelectedButton({ width }: KeepSelectedButtonProps) {
  // the swap and whether it is kept, read here so that selecting a row draws this button again, not the whole panel
  const { chosen, isKept, busy } = useFinder(
    useShallow((s) => {
      const chosen = s.selected
        ? [...s.kept, ...(s.result?.swaps ?? [])].find((x) => swapId(x) === s.selected)
        : undefined;
      return { chosen, isKept: !!chosen && s.kept.some((k) => swapId(k) === s.selected), busy: s.progress !== null };
    }),
  );
  return (
    <button
      data-testid="finder:keepselected"
      className="info-button"
      style={{ position: 'static', width }}
      disabled={!chosen || (busy && !isKept)}
      // (a swap that clashes with a kept one over a unique piece asks first: keepInstead)
      onClick={() =>
        chosen && (isKept ? useFinder.getState().drop(chosen.key) : void useFinder.getState().keepInstead(chosen))
      }
    >
      {isKept ? 'Let it go' : 'Keep this swap'}
    </button>
  );
}

/** The props of SetFinder. */
interface SetFinderProps {
  skin: Skin; // the skin the pane is drawn in
}

/**
 * The set finder: a pop-up pane over the build overview (the whole screen on phones). A search
 * form, the kept and the ranked swaps, and the net gains and losses of the swap pointed at or of
 * every kept swap; the kept swaps go into this build, or into a copy opened in a new tab.
 *
 * Nothing here changes the build until "Apply to this build" is confirmed.
 */
export default function SetFinder({ skin }: SetFinderProps) {
  const { gd, build } = useStore(useShallow((s) => ({ gd: s.gd, build: s.build })));
  // (what only one part of the panel draws from, such as the selected swap, is read by that part)
  const {
    prepare,
    search,
    stopSearch,
    buildStatistics,
    kept,
    shareLink,
    apply,
    setQuery,
    openShopping,
    clearShopping,
    openedNewBuild,
    saved,
  } = useFinder(
    useShallow((s) => ({
      prepare: s.prepare,
      search: s.search,
      stopSearch: s.stopSearch,
      buildStatistics: s.buildStatistics,
      kept: s.kept,
      shareLink: s.shareLink,
      apply: s.apply,
      setQuery: s.setQuery,
      openShopping: s.openShopping,
      clearShopping: s.clearShopping,
      openedNewBuild: s.openedNewBuild,
      // the stored list's size, once it is this build's server's (Clear list is off until then)
      saved: gd && s.shopFor === gd.serverId ? s.shop.length : 0,
    })),
  );
  const stage = useStage();
  const { phone } = stage;
  const [tab, setTab] = useState(0);
  // desktop: the shopping list takes the pane's place
  const [shopping, setShopping] = useState(false);
  const listShown = phone ? tab === LIST_TAB : shopping;
  // the list the browser keeps and the game version's recipes are read when the list shows
  useEffect(() => {
    if (listShown) openShopping();
  }, [listShown, openShopping, gd]);
  // out of the way while the player clicks the powers to consider on the overview
  const picking = useFinderOpen((s) => s.picking);
  const pickingDone = useFinderOpen((s) => s.pickingDone);
  // Done (here, or in the overview's totals box): the search takes the powers picked on the overview
  // (none picked: every power again), before the pane is drawn again
  useLayoutEffect(() => {
    if (!pickingDone) return;
    const chosenPowers = useFinderOpen.getState().chosenPowers;
    if (chosenPowers.length) setQuery({ powers: chosenPowers, groups: undefined });
    else if (useFinder.getState().query.powers) setQuery({ powers: undefined });
    useFinderOpen.setState({ pickingDone: false });
  }, [pickingDone, setQuery]);
  // Escape closes the pane; from the desktop's shopping list it goes back to the search first, and
  // from picking powers back to the pane
  useEscape(() => (picking ? finishPicking() : shopping && !phone ? showShopping(false) : closeSetFinder()));
  useFreshHover();
  // the statistics, and whether the finder can work on this build at all
  useEffect(() => prepare(), [prepare, gd, build?.dataVersion]);
  // a search still running when the pane closes is given up
  useEffect(() => stopSearch, [stopSearch]);
  const rules = useMemo(() => (gd && build ? new BuildRules(gd, build) : null), [gd, build]);
  const sections = useMemo(
    () => (gd && build && buildStatistics ? bonusChoices(gd, buildStatistics, gd.archetype(build.at).n) : []),
    [gd, build, buildStatistics],
  );
  const groups = useMemo(() => (gd && rules ? setGroupsOf(gd, rules.entries()) : []), [gd, rules]);
  const pickable = useMemo(
    () => (rules ? pickablePowers(rules.entries(), (p) => rules.slottable(p), rules.lastLevel()) : []),
    [rules],
  );
  // the powers picked that this build can still search, and their names by the overview's column
  const chosenPowers = useFinderOpen(useShallow((s) => s.chosenPowers));
  const chosen = useMemo((): ChosenPowers => {
    const picks = chosenPowers.filter((x) => pickable.some((y) => y.key === x.key && y.power === x.power));
    const columns: string[][] = [[], [], []];
    if (gd && rules)
      for (const p of picks) {
        const ref = gd.setOfPower.get(p.power);
        columns[ref ? rules.column(ref.powerSet) : 2]!.push(gd.power(p.power).dn);
      }
    return { picks, columns };
  }, [chosenPowers, pickable, gd, rules]);
  // the shopping list has something to show: a kept swap's pieces, or what the browser keeps from
  // swaps applied before (read again when the kept swaps or the list shown change)
  // and when another tab of the planner saves its list, which the browser tells with a storage event)
  const serverId = gd?.serverId;
  const stored = useSyncExternalStore(onStorage, () => (serverId ? readShopping(serverId).length : 0));
  const canShop = kept.length > 0 || saved > 0 || stored > 0;
  // a form kept from another build drops what this build's lists can't show
  useEffect(() => {
    if (!sections.length) return;
    const q = useFinder.getState().query;
    const fit = fitQuery(q, sections, groups, pickable);
    if (fit !== q) setQuery(fit);
  }, [sections, groups, pickable, setQuery]);
  const hasSlots = useMemo(() => !!rules && rules.entries().some((e) => e.slots.length > 0), [rules]);
  // desktop: the keyboard's place follows the switch between the search and the shopping list
  // (the button pressed is not drawn on the other side)
  const shoppingButton = useRef<HTMLButtonElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const switched = useRef(false);
  useEffect(() => {
    if (switched.current) (shopping ? backButton : shoppingButton).current?.focus({ preventScroll: true });
  }, [shopping]);
  // shows the desktop's shopping list, or goes back to the search from it
  const showShopping = (on: boolean) => {
    switched.current = true;
    setShopping(on);
  };
  // desktop: the lists' scrolling panel, wound back when a new search starts
  const listPanel = useRef<HTMLDivElement>(null);
  if (!gd || !build || !rules) return null;
  if (picking) return <ChoosePowers skin={skin} />;

  // starts the search; a phone then moves to the results tab
  const runSearch = () => {
    search();
    if (phone) setTab(1);
    else if (listPanel.current) listPanel.current.scrollTop = 0;
  };
  // the Close button, of the given width
  const closeButton = (width: number | string): ReactNode => (
    <button
      data-testid="finder:close"
      className="info-button"
      style={{ position: 'static', width }}
      onClick={closeSetFinder}
    >
      Close
    </button>
  );
  /**
   * The "Apply to this build" and "Open as new build" buttons (the second is a link in a new tab
   * once the changed build's share link is ready).
   *
   * @param width Width of each button.
   * @param short Use the short labels (phones).
   * @return The two buttons.
   */
  const applyButtons = (width: number | string, short = false): ReactNode => (
    <>
      <button
        data-testid="finder:apply"
        className="info-button"
        title="Puts the kept swaps into this build"
        style={{ position: 'static', width, padding: short ? 0 : undefined }}
        disabled={!kept.length}
        onClick={() => void apply()}
      >
        {short ? 'Apply' : 'Apply to this build'}
      </button>
      {shareLink ? (
        // a real link the code wrote, opened by the player's own click: no pop-up blocker fires
        <a
          data-testid="finder:newbuild"
          className="info-button"
          href={shareLink}
          target="_blank"
          rel="noopener noreferrer"
          // the changed build is being opened: its pieces go on the shopping list (a middle click
          // opens it too). The link has no menu of its own here: the stage keeps the right click
          // and a phone's long press for the planner (Stage.tsx)
          onClick={openedNewBuild}
          onAuxClick={(e) => (e.button === 1 ? openedNewBuild() : undefined)}
          title="Leaves this build as it is and opens the changed one in a new tab"
          style={{
            position: 'static',
            width,
            padding: short ? 0 : undefined,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            textDecoration: 'none',
            boxSizing: 'border-box',
          }}
        >
          {short ? 'New build' : 'Open as new build'}
        </a>
      ) : (
        <button
          data-testid="finder:newbuild"
          className="info-button"
          style={{ position: 'static', width, padding: short ? 0 : undefined }}
          disabled
        >
          {short ? 'New build' : 'Open as new build'}
        </button>
      )}
    </>
  );

  /**
   * The button that empties the shopping list this browser keeps (disabled when the list is empty).
   *
   * @param width Width of the button.
   * @return The button.
   */
  const clearButton = (width: number | string): ReactNode => (
    <button
      data-testid="shop:clear"
      className="info-button"
      title="Empties the shopping list this browser keeps"
      style={{ position: 'static', width }}
      disabled={!saved}
      onClick={() => void clearShopping()}
    >
      Clear list
    </button>
  );

  if (phone) {
    const W = stage.w;
    const bottom = stage.h - 36; // clear of the not-affiliated line
    const tabsY = 82;
    // four tabs are one row that slides sideways
    const top = tabsY + PHONE_TAB_ROW / 2 + 8;
    const buttonY = bottom - 14 - 56;
    const room = buttonY - 10 - top;
    const listH = tab === 1 ? Math.round(room * 0.52) : room;
    const buttonW = Math.floor((W - 32 - 2 * 10) / 3);
    return (
      // (no tap beside the frame closes it here: the frame fills the screen but for a strip under it)
      <div className="overlay">
        <div>
          <MenuFrame x={6} y={6} w={W - 12} h={bottom - 6} r25 style={{ background: skin.panel }} skin={skin} />
          <SetTitle x={18} y={18} size={24} width={W - 60} text={FINDER_NAME} skin={skin} />
          <PhoneTabs
            skin={skin}
            labels={PHONE_TABS.map((t, i) => (i === 2 && kept.length ? `Kept (${kept.length})` : t))}
            active={tab}
            onChange={setTab}
            y={tabsY}
            x={16}
            width={W - 20}
            clickSounds={['powerselect2']}
            disabled={PHONE_TABS.map((_, i) => i === LIST_TAB && !canShop && tab !== LIST_TAB)}
            testId="finder:tabs"
          />
          {/* each tab scrolls for itself: one's place is not the next one's; GLOW_ROOM for the Kept tab's labels */}
          <div
            key={tab}
            className="abs scroll-y"
            style={{
              left: 16 - GLOW_ROOM,
              paddingLeft: GLOW_ROOM,
              paddingRight: tab === 0 ? GLOW_ROOM : 0, // the colour boxes' glow at the form's right edge
              top,
              width: W - 32,
              height: listH,
            }}
          >
            {tab === 0 ? (
              <SearchForm skin={skin} sections={sections} groups={groups} chosen={chosen} phone />
            ) : tab === 1 ? (
              <ResultList gd={gd} phone hasSlots={hasSlots} />
            ) : tab === LIST_TAB ? (
              <PhoneShopping gd={gd} skin={skin} width={W - 32 - 12} />
            ) : (
              <Detail gd={gd} build={build} rules={rules} skin={skin} phone summary width={W - 32 - 12} />
            )}
          </div>
          {tab === 1 ? (
            <>
              <MenuFrame x={10} y={top + listH + 8} w={W - 20} h={room - listH - 8} skin={skin} />
              <div
                className="abs scroll-y"
                // GLOW_ROOM more on the left, padded, so a glowing label isn't cut at its first letter
                style={{
                  left: 22 - GLOW_ROOM,
                  paddingLeft: GLOW_ROOM,
                  top: top + listH + 18,
                  width: W - 44,
                  height: room - listH - 28,
                }}
              >
                <Detail gd={gd} build={build} rules={rules} skin={skin} phone summary={false} width={W - 44 - 12} />
              </div>
            </>
          ) : null}
          <div
            className="abs"
            style={{ left: 16, top: buttonY, width: W - 32, display: 'flex', justifyContent: 'center', gap: 10 }}
          >
            {tab === 0 ? (
              <>
                <SearchButton width={buttonW} onSearch={runSearch} />
                <ResetButton width={buttonW} />
                {closeButton(buttonW)}
              </>
            ) : tab === 1 ? (
              <>
                <KeepSelectedButton width={buttonW * 2} />
                {closeButton(buttonW)}
              </>
            ) : tab === LIST_TAB ? (
              <>
                {clearButton(buttonW * 2)}
                {closeButton(buttonW)}
              </>
            ) : (
              <>
                {applyButtons(buttonW, /*short=*/ true)}
                {closeButton(buttonW)}
              </>
            )}
          </div>
          {/* the overview's own long-press tooltip is under this panel */}
          <PhoneTooltipLayer gd={gd} skin={skin} at={gd.archetype(build.at)} level={rules.lastLevel()} rules={rules} />
        </div>
      </div>
    );
  }

  // desktop: the form, the lists and the gains and losses side by side
  const F = { x: 100, y: 70, w: 1800, h: 985 };
  const panelY = 160;
  const panelH = 790;
  const form = { x: 140, w: 500 };
  const list = { x: 670, w: 620 };
  const det = { x: 1310, w: 560 };
  const buttonY = panelY + panelH + 22;
  if (shopping) {
    const sets = { x: 140, w: 850 };
    const needs = { x: 1010, w: 860 };
    return (
      <div className="overlay" {...closeOnOutsideClick(closeSetFinder)}>
        <div onClick={(e) => e.stopPropagation()}>
          <MenuFrame x={F.x} y={F.y} w={F.w} h={F.h} r25 style={{ background: skin.panel }} skin={skin} />
          <SetTitle
            x={F.x + 40}
            y={F.y + 20}
            size={34}
            width={F.w - 80}
            text={`${FINDER_NAME}: Shopping List`}
            skin={skin}
          />
          <DesktopShopping gd={gd} skin={skin} sets={sets} needs={needs} y={panelY} h={panelH} />
          <div
            className="abs"
            style={{ left: sets.x, top: buttonY, width: sets.w, display: 'flex', justifyContent: 'flex-start' }}
          >
            <button
              ref={backButton}
              data-testid="shop:back"
              className="info-button"
              style={{ position: 'static', width: 240 }}
              onClick={() => showShopping(false)}
            >
              Back to the search
            </button>
          </div>
          <div
            className="abs"
            style={{
              left: needs.x,
              top: buttonY,
              width: needs.w,
              display: 'flex',
              justifyContent: 'flex-end',
              gap: 14,
            }}
          >
            {clearButton(160)}
            {closeButton(120)}
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="overlay" {...closeOnOutsideClick(closeSetFinder)}>
      <div onClick={(e) => e.stopPropagation()}>
        <MenuFrame x={F.x} y={F.y} w={F.w} h={F.h} r25 style={{ background: skin.panel }} skin={skin} />
        <SetTitle x={F.x + 40} y={F.y + 20} size={34} width={F.w - 80} text={FINDER_NAME} skin={skin} />
        {/* GLOW_ROOM more on the right, padded, so a glowing colour box isn't cut at its edge */}
        <div
          className="abs scroll-y"
          style={{ left: form.x, top: panelY, width: form.w, paddingRight: GLOW_ROOM, height: panelH }}
        >
          <SearchForm skin={skin} sections={sections} groups={groups} chosen={chosen} phone={false} />
        </div>
        <MenuFrame x={list.x} y={panelY} w={list.w} h={panelH} skin={skin} />
        <div
          ref={listPanel}
          className="abs scroll-y"
          style={{ left: list.x + 14, top: panelY + 12, width: list.w - 28, height: panelH - 24 }}
        >
          <ResultList gd={gd} phone={false} hasSlots={hasSlots} />
        </div>
        <MenuFrame x={det.x} y={panelY} w={det.w} h={panelH} skin={skin} />
        <div
          className="abs scroll-y"
          // GLOW_ROOM more on the left, padded, so a glowing label isn't cut at its first letter
          style={{
            left: det.x + 18 - GLOW_ROOM,
            paddingLeft: GLOW_ROOM,
            top: panelY + 14,
            width: det.w - 36,
            height: panelH - 28,
          }}
        >
          <Detail
            gd={gd}
            build={build}
            rules={rules}
            skin={skin}
            phone={false}
            summary={false}
            width={det.w - 36 - 12}
          />
        </div>
        <div
          className="abs"
          style={{ left: form.x, top: buttonY, width: form.w, display: 'flex', justifyContent: 'center', gap: 14 }}
        >
          <SearchButton width={220} onSearch={runSearch} />
          <ResetButton width={130} />
        </div>
        <div
          className="abs"
          style={{
            left: list.x,
            top: buttonY,
            width: det.x + det.w - list.x,
            display: 'flex',
            justifyContent: 'flex-end',
            gap: 14,
          }}
        >
          <button
            ref={shoppingButton}
            data-testid="finder:shopping"
            className="info-button"
            title="What the kept and applied swaps need: recipes, salvage and enhancements"
            style={{ position: 'static', width: 190 }}
            disabled={!canShop}
            onClick={() => showShopping(true)}
          >
            Shopping List
          </button>
          {applyButtons(210)}
          {closeButton(120)}
        </div>
        <PieceTooltip gd={gd} skin={skin} at={gd.archetype(build.at)} level={rules.lastLevel()} />
      </div>
    </div>
  );
}
