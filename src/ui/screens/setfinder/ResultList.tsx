/** The set finder's lists of swaps: the kept ones and the results, their rows and their order. */
import { useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { GameData } from '../../../data/gamedata.ts';
import { warningText } from '../../../engine/finder/labels.ts';
import { queryProblem } from '../../../engine/finder/query.ts';
import type { RankedSwap } from '../../../engine/finder/search.ts';
import { bySet, sortSwaps } from '../../../engine/finder/view.ts';
import { swapId, useFinder } from '../../../state/finder.ts';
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
  selected: boolean; // its gains and losses are the ones shown
  phone: boolean; // the phone layout
  busy: boolean; // a search is running: the list is on its way out
  onKeep: () => void; // keep it, or let it go when kept
  onSelect: () => void; // show its gains and losses, or stop showing them
}

/**
 * One swap in a list: the box that keeps it or lets it go, what it places, and its warnings.
 * Clicking the row (or Enter on its text) shows its gains and losses; pointing at it does on desktop.
 */
function ResultRow({ gd, swap, kept, selected, phone, busy, onKeep, onSelect }: ResultRowProps) {
  const id = swapId(swap);
  const name = `${gd.boostSetById.get(swap.set)?.dn ?? 'Set'} into ${gd.powerById.get(swap.power)?.dn ?? 'a power'}`;
  const warned = swap.warnings.length
    ? `${swap.warnings.length} ${swap.warnings.length === 1 ? 'warning' : 'warnings'}`
    : '';
  // phones have no pointer to hover with: a tap would leave a hover behind that never clears
  const hover = phone
    ? {}
    : {
        onMouseEnter: () => useHover.setState({ swap: id }),
        onMouseLeave: () => useHover.setState((h) => (h.swap === id ? { swap: null } : h)),
      };
  return (
    <div
      data-testid={`finder:swap:${id}`}
      onClick={onSelect}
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
      }}
    >
      <input
        type="checkbox"
        data-testid={`finder:keep:${id}`}
        aria-label={kept ? `Kept: ${name}. Untick to let it go` : `Keep ${name}`}
        title={kept ? 'Kept: untick to let it go' : 'Keep this swap'}
        checked={kept}
        // while the list is being ranked again, what it offers may no longer fit
        disabled={busy && !kept}
        onClick={(e) => e.stopPropagation()}
        onChange={onKeep}
        style={{ flexShrink: 0, width: phone ? 28 : 20, height: phone ? 28 : 20, margin: 0 }}
      />
      {/* the keyboard's way to the row: Enter on it shows the swap, as a click anywhere on the row
          does (its name stands in for its text, so it says the warnings too) */}
      <div
        {...pressKeys(onSelect, undefined, `${name}${warned ? `, ${warned}` : ''}: show its gains and losses`)}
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
  const { result, busy, kept, selected, select, keep, drop, problem, loading, query, searched, searchedKept, sort } =
    useFinder(
      useShallow((s) => ({
        sort: s.sort,
        result: s.result,
        busy: s.progress !== null,
        kept: s.kept,
        selected: s.selected,
        select: s.select,
        keep: s.keep,
        drop: s.drop,
        problem: s.problem,
        loading: s.loading,
        query: s.query,
        searched: s.searched,
        searchedKept: s.searchedKept,
      })),
    );
  const [more, setMore] = useState<ReadonlySet<number>>(new Set());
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
  const keptShown = useMemo(() => sortSwaps(gd, kept, sort), [gd, kept, sort]);
  if (loading) return <div className="description-text">Loading the build statistics...</div>;
  if (problem) return <div className="description-text">{problem}</div>;

  /**
   * Tick or untick a swap's box. Its row then moves between the lists with no mouseleave, so the
   * hover it leaves behind is cleared.
   */
  const toggle = (s: RankedSwap, isKept: boolean) => {
    const before = useFinder.getState().kept;
    if (isKept) drop(s.key);
    else keep(s);
    if (useFinder.getState().kept !== before) useHover.setState({ swap: null });
  };
  /**
   * One swap as a result row, with its Keep box and select handler.
   *
   * @param s The ranked swap.
   * @return The row.
   */
  const row = (s: RankedSwap) => {
    const id = swapId(s);
    const isKept = keptIds.has(id);
    return (
      <ResultRow
        key={id}
        gd={gd}
        swap={s}
        kept={isKept}
        selected={selected === id}
        phone={phone}
        busy={busy}
        onKeep={() => toggle(s, isKept)}
        onSelect={() => select(selected === id ? null : id)}
      />
    );
  };
  // shows or hides a set's further swaps in the list
  const fold = (set: number) => setMore(new Set(more.has(set) ? [...more].filter((x) => x !== set) : [...more, set]));
  const small: CSSProperties = { fontSize: phone ? 16 : 13 };
  let results: ReactNode;
  if (!result) {
    results = (
      <div className="description-text">
        {busy ? (
          <SearchLabel idle="" />
        ) : (
          (queryProblem(query) ?? 'Press Search to rank the sets this build could slot.')
        )}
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
            {more.has(g.set) ? 'Hide' : 'Show'} {g.others.length}
            {' other '}
            {g.others.length === 1 ? 'placement' : 'placements'}
          </div>
        ) : null}
        {more.has(g.set) ? <div style={{ marginLeft: phone ? 16 : 24 }}>{g.others.map(row)}</div> : null}
      </div>
    ));
  }
  // the form changed since the list was ranked, or a ranking after a kept swap changed never finished
  const outOfDate =
    !result || busy
      ? null
      : searched !== query
        ? 'The search has changed since this list was made.'
        : searchedKept !== kept
          ? 'Your kept swaps have changed since this list was made.'
          : null;
  return (
    <div>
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
