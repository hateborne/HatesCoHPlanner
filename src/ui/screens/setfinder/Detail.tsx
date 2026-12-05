/** The set finder's gains and losses pane, and the phone's kept swaps with their Remove buttons. */
import { useEffect, useMemo, useRef, useSyncExternalStore, type CSSProperties } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { GameData } from '../../../data/gamedata.ts';
import type { Build } from '../../../engine/build.ts';
import { damageTypesDealt } from '../../../engine/finder/dealt.ts';
import { namesLine } from '../../../engine/finder/goals.ts';
import { buildDiff } from '../../../engine/finder/diff.ts';
import { warningText } from '../../../engine/finder/labels.ts';
import { applySwaps } from '../../../engine/finder/pending.ts';
import { uniqueClashes, type RankedSwap } from '../../../engine/finder/search.ts';
import { sortSwaps } from '../../../engine/finder/view.ts';
import type { BuildRules } from '../../../engine/rules.ts';
import { computeTotals, type Totals } from '../../../engine/totals.ts';
import { swapId, useFinder } from '../../../state/finder.ts';
import { TitleText } from '../../components/GameText.tsx';
import { useHover } from '../../hover.ts';
import type { Skin } from '../../skin/skin.ts';
import { ATTENTION, MUTED_TEXT, PLAIN_TEXT } from '../../skin/palette.ts';
import { Diff } from './Diff.tsx';
import { Note } from './Note.tsx';
import { SwapLine } from './SwapLine.tsx';
import { SwapPieces } from './SwapPieces.tsx';

/** The props of KeptLine. */
interface KeptLineProps {
  gd: GameData; // the game data
  swap: RankedSwap; // the kept swap shown
}

/** A kept swap on the phone's Kept tab, with a button to let it go. */
function KeptLine({ gd, swap }: KeptLineProps) {
  const drop = useFinder((s) => s.drop);
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 8 }}>
      <SwapLine gd={gd} swap={swap} phone />
      <button
        data-testid={`finder:drop:${swap.key}`}
        className="info-button"
        style={{ position: 'static', marginLeft: 'auto', flexShrink: 0, height: 44, fontSize: 17 }}
        onClick={() => drop(swap.key)}
      >
        Remove
      </button>
    </div>
  );
}

/** The props of Detail. */
interface DetailProps {
  gd: GameData; // the game data
  build: Build; // the build the swaps are applied to
  rules: BuildRules; // the build's rules
  skin: Skin; // the skin of the power bars
  phone: boolean; // the phone layout: no hover, only a tap selects
  summary: boolean; // always show the kept swaps together, each with a Remove button (the phone's Kept tab)
  width: number; // the room its rows have (stage px), for the powers' bars
}

/**
 * The gains and losses pane. With a swap pointed at (desktop) or selected, what that swap would
 * change on top of the kept ones; a kept swap shows what it is adding. With none, every kept swap
 * together against the build as it is.
 */
export function Detail({ gd, build, rules, skin, phone, summary, width }: DetailProps) {
  // phones have no hover: only a tap selects
  const hovered = useHover((h) => (phone ? null : h.swap));
  const { result, kept, selected, sort, searched } = useFinder(
    useShallow((s) => ({ result: s.result, kept: s.kept, selected: s.selected, sort: s.sort, searched: s.searched })),
  );
  // the lines the last search named: they lead the gains and losses
  const named = useMemo(() => (searched ? (key: string) => namesLine(gd, searched, key) : undefined), [gd, searched]);
  const shown = useMemo(() => {
    if (summary) return null;
    const all = [...kept, ...(result?.swaps ?? [])];
    // the swap with this id among the kept and the found ones
    const find = (id: string | null) => (id ? all.find((s) => swapId(s) === id) : undefined);
    // a hover left over from a list that has since changed falls back to the selection
    return find(hovered) ?? find(selected) ?? null;
  }, [summary, kept, result, hovered, selected]);
  // the damage types the build deals are the same whatever its slots hold: read once, and again
  // when a pets file arrives (a pet's damage is in files the app never waits for)
  const petsReady = useSyncExternalStore(gd.subscribePets, () => gd.petsSettled);
  const henchmen = useSyncExternalStore(gd.subscribeHenchmen, () => gd.henchmen);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the pets files are read through gd: their arrival is what makes this stale
  const dealt = useMemo(() => damageTypesDealt(gd, rules), [gd, rules, petsReady, henchmen]);
  // no answer yet: a pet's powers are not at hand, so the real pets file is asked for (once; the
  // totals' Pets and Minions section asks the same way)
  useEffect(() => {
    if (petsReady && dealt === null) gd.requestHenchmen();
  }, [gd, petsReady, dealt]);
  // the build with the kept swaps in: what every result pointed at is compared with. Its rules
  // and totals are worked out once (when first asked for), not again for each row the pointer
  // crosses: they were half of what a comparison cost
  const keptSide = useMemo(() => {
    let made: { rules: BuildRules; totals: Totals } | undefined;
    return () => {
      if (!made) {
        const keptRules = kept.length ? rules.reslotted(applySwaps(build, kept)) : rules;
        // as buildDiff reads them: in combat, travel speed and stealth counted
        made = {
          rules: keptRules,
          totals: computeTotals(gd, keptRules, keptRules.build, keptRules.lastLevel(), 'travel'),
        };
      }
      return made;
    };
  }, [gd, build, rules, kept]);
  const diff = useMemo(() => {
    if (!shown) return kept.length ? buildDiff(gd, rules, applySwaps(build, kept), dealt) : null;
    const others = kept.filter((k) => k.key !== shown.key);
    // a kept swap: what it adds to the others
    if (kept.some((k) => swapId(k) === swapId(shown))) {
      return buildDiff(gd, rules.reslotted(applySwaps(build, others)), applySwaps(build, [...others, shown]), dealt);
    }
    // a result: what it would change on top of the kept ones; one that clashes over a unique piece,
    // what taking it instead of the kept swaps it clashes with would change
    const clashes = uniqueClashes(gd, build, kept, shown, rules);
    const after = applySwaps(build, [...others.filter((k) => !clashes.includes(k.key)), shown]);
    const side = keptSide();
    return buildDiff(gd, side.rules, after, dealt, side.totals);
  }, [gd, build, rules, kept, shown, dealt, keptSide]);
  // another swap's figures start from their top, not from where the last one's were scrolled to
  const top = useRef<HTMLDivElement>(null);
  const shownId = shown ? swapId(shown) : null;
  useEffect(() => {
    const scroller = top.current?.parentElement;
    if (scroller && scroller.scrollTop) scroller.scrollTop = 0;
  }, [shownId]);

  const text: CSSProperties = { fontSize: phone ? 19 : 16, color: PLAIN_TEXT };
  if (shown) {
    return (
      <div ref={top} className="body-text" style={text}>
        <SwapLine gd={gd} swap={shown} phone={phone} pieces={false} />
        <SwapPieces gd={gd} rules={rules} swap={shown} phone={phone} />
        {/* the pieces row has no arrow when nothing is taken out: say so */}
        {shown.displaced.length ? null : (
          <div style={{ color: MUTED_TEXT, marginTop: 6, fontSize: phone ? 16 : 13 }}>Goes into empty slots.</div>
        )}
        {shown.warnings.map((w, i) => (
          <div key={i} data-testid="finder:warning" style={{ color: ATTENTION, marginTop: 6 }}>
            {warningText(gd, w)}
          </div>
        ))}
        {/* keyed by the swap: a fold opened for one starts closed for the next */}
        {diff ? (
          <Diff key={swapId(shown)} gd={gd} diff={diff} skin={skin} phone={phone} width={width} named={named} />
        ) : null}
      </div>
    );
  }
  if (!kept.length) {
    return (
      <div className="description-text">
        {summary ? <Note /> : null}
        {phone
          ? 'Tap a result to see its net gains and losses. Tick its box to keep it.'
          : 'Point at a result to see its net gains and losses. Tick its box to keep it.'}
        {' Kept swaps change nothing until you apply them.'}
      </div>
    );
  }
  return (
    <div className="body-text" style={text}>
      {summary ? <Note /> : null}
      <TitleText style={{ fontSize: 20 }}>
        {kept.length} kept {kept.length === 1 ? 'swap' : 'swaps'}
        {kept.length > 1 ? ', together' : ''}
      </TitleText>
      {summary ? sortSwaps(gd, kept, sort).map((k) => <KeptLine key={k.key} gd={gd} swap={k} />) : null}
      {diff ? <Diff gd={gd} diff={diff} skin={skin} phone={phone} width={width} named={named} /> : null}
    </div>
  );
}
