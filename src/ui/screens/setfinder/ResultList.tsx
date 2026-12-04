/** The set finder's lists of swaps: the kept ones and the results, their rows and their order. */
import { memo, useEffect, useMemo, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { GameData } from '../../../data/gamedata.ts';
import { warningText } from '../../../engine/finder/labels.ts';
import { queryProblem } from '../../../engine/finder/query.ts';
import { uniqueClashes, type RankedSwap } from '../../../engine/finder/search.ts';
import { BuildRules } from '../../../engine/rules.ts';
import { bySet, sortSwaps } from '../../../engine/finder/view.ts';
import { swapId, useFinder } from '../../../state/finder.ts';
import { toggleUnfolded, useFinderOpen } from '../../../state/finderopen.ts';
import { useStore } from '../../../state/store.ts';
import { TitleText } from '../../components/GameText.tsx';
import { Sprite } from '../../components/Sprite.tsx';
import { useHover } from '../../hover.ts';
import { pressKeys } from '../../press.ts';
import { ui } from '../../skin/skin.ts';
import { ATTENTION, CHOSEN, MUTED_TEXT } from '../../skin/palette.ts';
import { Note } from './Note.tsx';
import { SearchLabel } from './SearchButton.tsx';
import { SwapLine } from './SwapLine.tsx';

/** What a row of the lists is given. */
interface ResultRowProps {
  gd: GameData; // game data (names, icons)
  swap: RankedSwap; // the swap the row shows
  kept: boolean; // it is one of the kept swaps
  clashes: boolean; // it takes a unique piece a kept swap of another power places (uniqueClashes)
  selected: boolean; // its gains and losses are the ones shown
  phone: boolean; // the phone layout
  busy: boolean; // a search is running: the list is on its way out
  onKeep: (swap: RankedSwap, kept: boolean, clashes: boolean) => void; // keep it, or let it go when kept
  onSelect: (id: string) => void; // show its gains and losses, or stop showing them
}

/**
 * One swap in a list: the box that keeps it or lets it go, what it places, and its warnings.
 * Clicking the row (or Enter on its text) shows its gains and losses; pointing at it does on desktop.
 *
 * Drawn again only when what it is given changes (its handlers are the same ones every time), so
 * a click on one row doesn't draw the whole list again.
 */
const ResultRow = memo(function ResultRow({
  gd,
  swap,
  kept,
  clashes,
  selected,
  phone,
  busy,
  onKeep,
  onSelect,
}: ResultRowProps) {
  const id = swapId(swap);
  const name = `${gd.boostSetById.get(swap.set)?.dn ?? 'Set'} into ${gd.powerById.get(swap.power)?.dn ?? 'a power'}`;
  const warned = swap.warnings.length
    ? `${swap.warnings.length} ${swap.warnings.length === 1 ? 'warning' : 'warnings'}`
    : '';
  // shows its gains and losses, or stops showing them
  const show = () => onSelect(id);
  // phones have no pointer to hover with: a tap would leave a hover behind that never clears.
  // The hover is taken off when the pointer leaves the lists (ResultList), not each row: between
  // two rows the panel keeps showing the last one instead of working out the summary in passing.
  // A touch screen given the desktop layout (a wide tablet) taps too: only a mouse points
  const hover = phone
    ? {}
    : { onPointerEnter: (e: PointerEvent) => void (e.pointerType === 'mouse' && useHover.setState({ swap: id })) };
  return (
    <div
      data-testid={`finder:swap:${id}`}
      onClick={show}
      {...hover}
      className="body-text"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        cursor: 'pointer',
        padding: phone ? '8px 8px' : '5px 8px',
        borderRadius: 10,
        border: `2px solid ${selected ? CHOSEN : 'transparent'}`,
        background: selected ? 'rgba(0,217,25,0.15)' : 'transparent',
        // one that clashes with a kept swap is greyed out; its box shows a dash
        filter: clashes ? 'grayscale(1)' : undefined,
        opacity: clashes ? 0.55 : undefined,
      }}
    >
      <input
        type="checkbox"
        data-testid={`finder:keep:${id}`}
        data-keep={id}
        aria-label={
          kept
            ? `Kept: ${name}. Untick to let it go`
            : clashes
              ? `${name} takes a unique enhancement a kept swap places. Press to take this one instead`
              : `Keep ${name}`
        }
        title={
          kept
            ? 'Kept: untick to let it go'
            : clashes
              ? 'A kept swap places a unique enhancement this one takes: click to take this one instead'
              : 'Keep this swap'
        }
        checked={kept}
        // the dash: the browser clears it on a click, so it is set again on every draw and change
        ref={(box) => {
          if (box) box.indeterminate = clashes && !kept;
        }}
        // while the list is being ranked again, what it offers may no longer fit
        disabled={busy && !kept}
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => {
          e.currentTarget.indeterminate = clashes && !kept;
          onKeep(swap, kept, clashes);
        }}
        style={{ flexShrink: 0, width: phone ? 28 : 20, height: phone ? 28 : 20, margin: 0 }}
      />
      {/* the keyboard's way to the row: Enter on it shows the swap, as a click anywhere on the row
          does (its name stands in for its text, so it says the warnings too) */}
      <div
        {...pressKeys(show, undefined, `${name}${warned ? `, ${warned}` : ''}: show its gains and losses`)}
        data-row={id}
        style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 }}
      >
        <SwapLine gd={gd} swap={swap} phone={phone} />
        {swap.warnings.length ? (
          <div
            title={swap.warnings.map((w) => warningText(gd, w)).join('\n')}
            style={{ marginLeft: 'auto', flexShrink: 0, color: ATTENTION, fontSize: phone ? 17 : 14 }}
          >
            {warned}
          </div>
        ) : null}
      </div>
    </div>
  );
});

/**
 * Tick or untick a swap's box. Its row then moves between the lists with no mouseleave, so the
 * hover it leaves behind is cleared; a keyboard's place goes with the box to where the row now is.
 *
 * @param s The swap.
 * @param isKept Whether it is kept now (it is then let go).
 * @param clashes Whether it takes a unique piece a kept swap places: the player is asked first.
 */
function toggleKept(s: RankedSwap, isKept: boolean, clashes: boolean): void {
  const finder = useFinder.getState();
  const before = finder.kept;
  if (!isKept && clashes) {
    // asked first; the row moves (and its hover clears) when the list is ranked again
    void finder.keepInstead(s).then(() => {
      if (useFinder.getState().kept !== before) useHover.setState({ swap: null });
    });
    return;
  }
  const id = swapId(s);
  const box = document.activeElement instanceof HTMLElement && document.activeElement.dataset.keep === id;
  if (isKept) finder.drop(s.key);
  else finder.keep(s);
  if (useFinder.getState().kept === before) return;
  useHover.setState({ swap: null });
  if (!box) return;
  // the box was drawn anew in the other list: without this the keyboard would start from the top
  // of the page. A box let go is off while the list is ranked again, and the row may not come
  // back at all: then the row's name takes the keyboard's place, or the lists themselves
  requestAnimationFrame(() => {
    const at = CSS.escape(id);
    const again = document.querySelector<HTMLInputElement>(`[data-keep="${at}"]`);
    const to =
      again && !again.disabled
        ? again
        : (document.querySelector<HTMLElement>(`[data-row="${at}"]`) ??
          document.querySelector<HTMLElement>('[data-finder-lists]'));
    to?.focus({ preventScroll: true });
  });
}

/**
 * Show a swap's gains and losses, or stop showing them when they are the ones shown.
 *
 * @param id The swap's id.
 */
function toggleSelected(id: string): void {
  const finder = useFinder.getState();
  finder.select(finder.selected === id ? null : id);
}

/** The props of SortLabel. */
interface SortLabelProps {
  phone: boolean; // the phone layout: larger text and a taller touch target
}

/**
 * The lists' order, at the top right of the pane: a click steps to the next one (Default, by power
 * A to Z and Z to A, by fewest and most slots). Default shows a dash, the others an arrow.
 */
function SortLabel({ phone }: SortLabelProps) {
  const { sort, stepSort } = useFinder(useShallow((s) => ({ sort: s.sort, stepSort: s.stepSort })));
  const name = sort.by === 'default' ? 'Default' : sort.by === 'power' ? 'Power' : 'Slots';
  const said =
    sort.by === 'default'
      ? 'by rank'
      : sort.by === 'power'
        ? sort.descending
          ? 'by power, Z to A'
          : 'by power, A to Z'
        : sort.descending
          ? 'most slots first'
          : 'fewest slots first';
  const arrow = phone ? 16 : 13;
  return (
    <div
      data-testid="finder:sort"
      className="body-text"
      onClick={stepSort}
      {...pressKeys(stepSort, undefined, `Sorted ${said}. Press to change the order`)}
      title={`Sorted ${said}. Click to change the order`}
      style={{
        marginLeft: 'auto',
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        cursor: 'pointer',
        color: ATTENTION,
        fontSize: phone ? 19 : 16,
        minHeight: phone ? 44 : undefined,
        userSelect: 'none',
      }}
    >
      {name}
      {sort.by === 'default' ? (
        <span>-</span>
      ) : (
        // the scroll bars' arrows (GameScroll)
        <span style={{ position: 'relative', display: 'inline-block', width: arrow, height: arrow }}>
          <Sprite
            source={ui(`hud/map/map_zoom_${sort.descending ? 'down' : 'up'}arrow`)}
            x={0}
            y={0}
            w={arrow}
            h={arrow}
            tint={ATTENTION}
          />
        </span>
      )}
    </div>
  );
}

/** The props of ResultList. */
interface ResultListProps {
  gd: GameData; // the game data
  phone: boolean; // the phone layout
  hasSlots: boolean; // the build has enhancement slots a set could go into (for the "nothing found" text)
}

/**
 * The lists: the kept swaps first, each with its box ticked, then the results, each set with its
 * best placement and its other placements folded under it. In another order than the default
 * (SortLabel) every placement is a row of its own.
 */
export function ResultList({ gd, phone, hasSlots }: ResultListProps) {
  // only what the lists draw from: of the form, why it can't be searched and whether it changed
  // since the list was made, not the form itself (changing it must not draw every row again)
  const { result, busy, kept, selected, problem, loading, unready, formChanged, searchedKept, sort } = useFinder(
    useShallow((s) => ({
      sort: s.sort,
      result: s.result,
      busy: s.progress !== null,
      kept: s.kept,
      selected: s.selected,
      problem: s.problem,
      loading: s.loading,
      unready: s.result ? null : queryProblem(s.query),
      formChanged: s.searched !== s.query,
      searchedKept: s.searchedKept,
    })),
  );
  const more = useFinderOpen((s) => s.unfolded);
  const build = useStore((s) => s.build);
  const keptIds = useMemo(() => new Set(kept.map(swapId)), [kept]);
  // a kept swap shows under Kept only (a list not ranked again since it was kept still holds it)
  const found = useMemo(
    () =>
      sortSwaps(
        gd,
        (result?.swaps ?? []).filter((s) => !keptIds.has(swapId(s))),
        sort,
      ),
    [gd, result, keptIds, sort],
  );
  const sets = useMemo(() => bySet(found), [found]);
  // the results that take a unique piece a kept swap places (worked out once for the list and the kept swaps)
  const clashing = useMemo(() => {
    const ids = new Set<string>();
    if (!build || !kept.length) return ids;
    const rules = new BuildRules(gd, build);
    for (const s of found) if (uniqueClashes(gd, build, kept, s, rules).length) ids.add(swapId(s));
    return ids;
  }, [gd, build, kept, found]);
  const keptShown = useMemo(() => sortSwaps(gd, kept, sort), [gd, kept, sort]);
  // a list ranked again has other rows under the pointer: the hover on a row of the old one goes
  useEffect(() => {
    useHover.setState((h) => (h.swap ? { swap: null } : h));
  }, [result]);
  if (loading) return <div className="description-text">Loading the build statistics...</div>;
  if (problem) return <div className="description-text">{problem}</div>;

  /**
   * One swap as a result row, with its Keep box and select handler.
   *
   * @param s The ranked swap.
   * @return The row.
   */
  const row = (s: RankedSwap) => {
    const id = swapId(s);
    return (
      <ResultRow
        key={id}
        gd={gd}
        swap={s}
        kept={keptIds.has(id)}
        clashes={clashing.has(id)}
        selected={selected === id}
        phone={phone}
        busy={busy}
        onKeep={toggleKept}
        onSelect={toggleSelected}
      />
    );
  };
  // shows or hides a set's further swaps in the list
  const fold = toggleUnfolded;
  const small: CSSProperties = { fontSize: phone ? 16 : 13 };
  let results: ReactNode;
  if (!result) {
    results = (
      <div className="description-text">
        {busy ? <SearchLabel idle="" /> : (unready ?? 'Press Search to rank the sets this build could slot.')}
      </div>
    );
  } else if (result.problem) {
    results = <div className="description-text">{result.problem}</div>;
  } else if (!result.swaps.length) {
    results = (
      <div className="description-text">
        {hasSlots
          ? 'Nothing found. Try another priority, or let more kinds of sets in.'
          : 'This build has no enhancement slots a set could go into yet.'}
      </div>
    );
  } else if (sort.by !== 'default') {
    results = found.map(row);
  } else {
    results = sets.map((g) => (
      <div key={g.set} style={{ marginBottom: 4 }}>
        {row(g.best)}
        {g.others.length ? (
          <div
            className="body-text"
            data-testid={`finder:more:${g.set}`}
            onClick={() => fold(g.set)}
            {...pressKeys(() => fold(g.set))}
            style={{ ...small, color: MUTED_TEXT, cursor: 'pointer', padding: phone ? '8px 46px' : '0 38px 4px' }}
          >
            {more.includes(g.set) ? 'Hide' : 'Show'} {g.others.length}
            {' other '}
            {g.others.length === 1 ? 'placement' : 'placements'}
          </div>
        ) : null}
        {more.includes(g.set) ? <div style={{ marginLeft: phone ? 16 : 24 }}>{g.others.map(row)}</div> : null}
      </div>
    ));
  }
  // the form changed since the list was ranked, or a ranking after a kept swap changed never finished
  const outOfDate =
    !result || busy
      ? null
      : formChanged
        ? 'The search has changed since this list was made.'
        : searchedKept !== kept
          ? 'Your kept swaps have changed since this list was made.'
          : null;
  return (
    // the pointer left the lists: no swap is pointed at any more (see ResultRow). The lists can
    // take the keyboard's place when a row that had it is gone (toggleKept)
    <div
      data-finder-lists
      tabIndex={-1}
      style={{ outline: 'none' }}
      onMouseLeave={phone ? undefined : () => useHover.setState((h) => (h.swap ? { swap: null } : h))}
    >
      <Note />
      <div style={{ display: 'flex', alignItems: 'center' }}>
        {kept.length ? <TitleText style={{ fontSize: 18 }}>Kept</TitleText> : null}
        <SortLabel phone={phone} />
      </div>
      {kept.length ? (
        <div data-testid="finder:kept" style={{ marginBottom: 10 }}>
          {keptShown.map(row)}
          <TitleText style={{ fontSize: 18, marginTop: 10 }}>Results</TitleText>
        </div>
      ) : null}
      {outOfDate ? (
        <div
          className="body-text"
          data-testid="finder:outofdate"
          style={{ ...small, color: ATTENTION, marginBottom: 6 }}
        >
          {outOfDate} Press Search to update it.
        </div>
      ) : null}
      <div style={{ opacity: busy && result ? 0.5 : 1 }}>{results}</div>
    </div>
  );
}
