import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { bonusChoices, fitQuery, pickablePowers, setGroupsOf } from '../../engine/finder/view.ts';
import { BuildRules } from '../../engine/rules.ts';
import { readShopping } from '../../io/shopping.ts';
import { swapId, useFinder } from '../../state/finder.ts';
import { closeSetFinder, stopChoosingPowers, useFinderOpen } from '../../state/finderopen.ts';
import { useStore } from '../../state/store.ts';
import { MenuFrame, SetTitle } from '../components/Chrome.tsx';
import { FINDER_NAME } from '../components/FinderIcon.tsx';
import { PHONE_TAB_ROW, PhoneTabs } from '../components/Phone.tsx';
import { useStage } from '../components/Stage.tsx';
import { useEscape } from '../escape.ts';
import { useFreshHover } from '../hover.ts';
import type { Skin } from '../skin/skin.ts';
import { ChoosePowers } from './setfinder/ChoosePowers.tsx';
import { Detail } from './setfinder/Detail.tsx';
import { ResultList } from './setfinder/ResultList.tsx';
import { SearchButton } from './setfinder/SearchButton.tsx';
import { SearchForm } from './setfinder/SearchForm.tsx';
import { Shopping } from './setfinder/Shopping.tsx';

/** Hear the browser's storage change (another tab wrote), for useSyncExternalStore. */
function onStorage(listener: () => void): () => void {
  window.addEventListener('storage', listener);
  return () => window.removeEventListener('storage', listener);
}

const PHONE_TABS = ['Search', 'Results', 'Kept', 'List'];
const LIST_TAB = 3;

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
  const {
    prepare,
    search,
    stopSearch,
    buildStatistics,
    busy,
    kept,
    shareLink,
    apply,
    selected,
    result,
    keep,
    drop,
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
      busy: s.progress !== null,
      kept: s.kept,
      shareLink: s.shareLink,
      apply: s.apply,
      selected: s.selected,
      result: s.result,
      keep: s.keep,
      drop: s.drop,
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
  /** Bring the pane back with the powers picked on the overview (none picked: every power again). */
  const donePicking = () => {
    const chosenPowers = useFinderOpen.getState().chosenPowers;
    if (chosenPowers.length) setQuery({ powers: chosenPowers, groups: undefined });
    else if (useFinder.getState().query.powers) setQuery({ powers: undefined });
    stopChoosingPowers();
  };
  // Escape closes the pane; from the desktop's shopping list it goes back to the search first, and
  // from picking powers back to the pane
  useEscape(() => (picking ? donePicking() : shopping && !phone ? setShopping(false) : closeSetFinder()));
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
  if (!gd || !build || !rules) return null;
  if (picking) return <ChoosePowers skin={skin} onDone={donePicking} />;

  const hasSlots = rules.entries().some((e) => e.slots.length > 0);
  // starts the search; a phone then moves to the results tab
  const runSearch = () => {
    search();
    if (phone) setTab(1);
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
          // the changed build is being opened: its pieces go on the shopping list (a middle click opens it too)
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
    const chosen = selected ? [...kept, ...(result?.swaps ?? [])].find((s) => swapId(s) === selected) : undefined;
    const chosenKept = !!chosen && kept.some((k) => swapId(k) === selected);
    const buttonW = Math.floor((W - 32 - 2 * 10) / 3);
    return (
      <div className="overlay" onClick={closeSetFinder}>
        <div onClick={(e) => e.stopPropagation()}>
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
          <div className="abs scroll-y" style={{ left: 16, top, width: W - 32, height: listH }}>
            {tab === 0 ? (
              <SearchForm skin={skin} sections={sections} groups={groups} phone />
            ) : tab === 1 ? (
              <ResultList gd={gd} phone hasSlots={hasSlots} />
            ) : tab === LIST_TAB ? (
              <Shopping gd={gd} skin={skin} phone width={W - 32} part="both" />
            ) : (
              <Detail gd={gd} build={build} rules={rules} skin={skin} phone summary width={W - 32 - 12} />
            )}
          </div>
          {tab === 1 ? (
            <>
              <MenuFrame x={10} y={top + listH + 8} w={W - 20} h={room - listH - 8} skin={skin} />
              <div
                className="abs scroll-y"
                style={{ left: 22, top: top + listH + 18, width: W - 44, height: room - listH - 28 }}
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
                <SearchButton width={buttonW * 2} onSearch={runSearch} />
                {closeButton(buttonW)}
              </>
            ) : tab === 1 ? (
              <>
                <button
                  data-testid="finder:keepselected"
                  className="info-button"
                  style={{ position: 'static', width: buttonW * 2 }}
                  disabled={!chosen || (busy && !chosenKept)}
                  onClick={() => chosen && (chosenKept ? drop(chosen.key) : keep(chosen))}
                >
                  {chosenKept ? 'Let it go' : 'Keep this swap'}
                </button>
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
      <div className="overlay" onClick={closeSetFinder}>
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
          <MenuFrame x={sets.x} y={panelY} w={sets.w} h={panelH} skin={skin} />
          <div
            className="abs scroll-y"
            style={{ left: sets.x + 14, top: panelY + 12, width: sets.w - 28, height: panelH - 24 }}
          >
            <Shopping gd={gd} skin={skin} phone={false} width={sets.w - 44} part="sets" />
          </div>
          <MenuFrame x={needs.x} y={panelY} w={needs.w} h={panelH} skin={skin} />
          <div
            className="abs scroll-y"
            style={{ left: needs.x + 18, top: panelY + 14, width: needs.w - 36, height: panelH - 28 }}
          >
            <Shopping gd={gd} skin={skin} phone={false} width={needs.w - 36} part="needs" />
          </div>
          <div
            className="abs"
            style={{ left: sets.x, top: buttonY, width: sets.w, display: 'flex', justifyContent: 'flex-start' }}
          >
            <button
              data-testid="shop:back"
              className="info-button"
              style={{ position: 'static', width: 240 }}
              onClick={() => setShopping(false)}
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
    <div className="overlay" onClick={closeSetFinder}>
      <div onClick={(e) => e.stopPropagation()}>
        <MenuFrame x={F.x} y={F.y} w={F.w} h={F.h} r25 style={{ background: skin.panel }} skin={skin} />
        <SetTitle x={F.x + 40} y={F.y + 20} size={34} width={F.w - 80} text={FINDER_NAME} skin={skin} />
        <div className="abs scroll-y" style={{ left: form.x, top: panelY, width: form.w, height: panelH }}>
          <SearchForm skin={skin} sections={sections} groups={groups} phone={false} />
        </div>
        <MenuFrame x={list.x} y={panelY} w={list.w} h={panelH} skin={skin} />
        <div
          className="abs scroll-y"
          style={{ left: list.x + 14, top: panelY + 12, width: list.w - 28, height: panelH - 24 }}
        >
          <ResultList gd={gd} phone={false} hasSlots={hasSlots} />
        </div>
        <MenuFrame x={det.x} y={panelY} w={det.w} h={panelH} skin={skin} />
        <div
          className="abs scroll-y"
          style={{ left: det.x + 18, top: panelY + 14, width: det.w - 36, height: panelH - 28 }}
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
          style={{ left: form.x, top: buttonY, width: form.w, display: 'flex', justifyContent: 'center' }}
        >
          <SearchButton width={220} onSearch={runSearch} />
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
            data-testid="finder:shopping"
            className="info-button"
            title="What the kept and applied swaps need: recipes, salvage and enhancements"
            style={{ position: 'static', width: 190 }}
            disabled={!canShop}
            onClick={() => setShopping(true)}
          >
            Shopping List
          </button>
          {applyButtons(210)}
          {closeButton(120)}
        </div>
      </div>
    </div>
  );
}
