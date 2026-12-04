/**
 * The set finder's search: every swap of pieces of one set into the slots one power already has,
 * ranked by what it is worth to the search.
 *
 * Slots are only refilled: no slot moves and no power changes. A swap is legal as the game would
 * judge it (the power takes the pieces, unique pieces stay unique, the pieces work at the build's
 * level), and the list is ranked again from scratch for each build it is asked about, so a kept
 * swap changes what the next search finds (the rule of five, caps, unique pieces). Everything is
 * judged at the build's last level, whatever exemplar level it is set to show (FinderBase).
 */
import type { GameData } from '../../data/gamedata.ts';
import type { FinderStatistics } from '../../data/finderstatistics.ts';
import type { RecipeData } from '../../data/recipes.ts';
import { DEFAULT_SERVER } from '../../data/servers.ts';
import type { BoostSet, Power } from '../../data/types.ts';
import type { Build, Slot, SlottedEnh } from '../build.ts';
import { canSlot, lowerShortName } from '../enhance.ts';
import { setEnhs } from '../actions.ts';
import { BuildRules, type BuildEntry } from '../rules.ts';
import {
  costOf,
  dearSalvage,
  enhFor,
  mainOptions,
  boostFor,
  boostKind,
  setWanted,
  superiorOf,
  type MainOption,
  type BoostKind,
} from './candidates.ts';
import { FinderBase, type EntryState } from './core.ts';
import { setsOfPower } from './eligible.ts';
import { weightsFor } from './goals.ts';
import { applySwaps, isStale, slotIds, type Swap, type PlacedBoost } from './pending.ts';
import { depthRange, queryProblem, type FinderQuery } from './query.ts';
import { needsFor, Scorer, type Scored } from './score.ts';
import { warningsOf, type Warning } from './warnings.ts';

// what a proc is taken to be worth when a swap would take it out: the planner has no proc numbers,
// so without this a proc would always look free to replace
// UNCONFIRMED default, in typical bonuses
export const PROC_VALUE = 1.5;
// extra reluctance to take out a unique piece's global, on top of what the totals lose
export const GLOBAL_KEEP = 0.5;
// what each new piece of a swap takes off its score per step of its set's cost (costOf, on a log
// curve so cheap sets still differ): enough to order two swaps worth about the same, never enough
// to hide a better one (six pieces of the dearest set lose about 0.1)
export const COST_STEP = 0.0057;

/**
 * What a swap's score loses for what its new pieces cost.
 *
 * @param gd Game data.
 * @param boostSet The swap's set.
 * @param pieces How many pieces the swap puts in.
 * @param attuned Whether the pieces go in attuned.
 * @return The amount taken off.
 */
export function costPenalty(gd: GameData, boostSet: BoostSet, pieces: number, attuned: boolean): number {
  return COST_STEP * pieces * Math.log1p(costOf(gd, boostSet, attuned));
}
// a budget search: what each dear salvage past a swap's allowance takes off its score
// UNCONFIRMED default, in typical bonuses
export const BUDGET_STEP = 0.5;
// a budget search: a swap that leaves its power this many boosts of the set or more has one dear
// salvage let off
export const BUDGET_FULL_SET = 4;
// swaps a search returns unless told otherwise
export const DEFAULT_LIMIT = 50;
// the share of a search's progress that working through the powers takes; the rest is the last
// check of the ranked list against the game's rules (longer when kept swaps make it refuse many)
export const POWERS_SHARE = 0.9;

/** A swap with its rank. */
export interface RankedSwap extends Swap {
  score: number; // in typical bonuses; higher is better
  // what it changes in the totals lines, before caps (the quick figures, not the full totals)
  lines: [string, number][];
  warnings: Warning[]; // what it costs that the player should see
  displaced: number[]; // ids of the enhancements it takes out
}

/** What a search found. */
export interface FinderResult {
  swaps: RankedSwap[]; // best first
  considered: number; // power and set pairs a swap was worked out for, before the last legality check and the limit
  stale: string[]; // entry keys of kept swaps left out: made for another build, or the power's slots changed since
  problem?: string; // why nothing was searched
}

/** A search's inputs. */
export interface FinderInput {
  gd: GameData; // the build's game data
  buildStatistics: FinderStatistics; // the build statistics
  build: Build; // the build as the planner holds it
  kept?: readonly Swap[]; // swaps kept so far: the search ranks against the build with them in
  query: FinderQuery; // what to look for
  // the game version's recipes, read by a budget search only (absent: salvage is guessed from each set's rarity)
  recipes?: RecipeData | null;
  limit?: number; // most swaps to return (default DEFAULT_LIMIT)
}

/**
 * Why the finder can't work on a build, if it can't.
 *
 * The statistics serve every game version of their server: they are keyed by the game's internal
 * names, and a search reads only each archetype's stat values and the needs of the archetype and
 * its two power sets from them. Which sets exist and what a power takes come from the build's own
 * game data. So a build on an older or a newer patch than the one they were made on is searched
 * like any other (an archetype the statistics never saw gets the all-builds values, and a power
 * set they never saw has no needs).
 *
 * @param gd The build's game data.
 * @param buildStatistics The build statistics, or null when none are loaded. A guard: the panel
 *   has its own words while they download and when the download fails, so its sentence is not one
 *   a player meets in normal use.
 * @return Null when it can, else a sentence for the player.
 */
export function finderProblem(gd: GameData, buildStatistics: FinderStatistics | null): string | null {
  if (gd.serverId !== DEFAULT_SERVER) return 'The set finder covers Homecoming builds only for now.';
  if (!buildStatistics) return 'The set finder has no build statistics to work from.';
  return null;
}

/**
 * What a budget search takes off a swap's score for the dear salvage its new boosts need.
 *
 * The owner's rule: none is cheapest; one for a full set (BUDGET_FULL_SET boosts or more) is as
 * good; one for fewer boosts, and each one more, must be earned by what the swap adds. Boosts the
 * power holds already are paid for: they count toward the full set and need nothing.
 *
 * @param dear Dear salvage the swap's new boosts need between them.
 * @param count Boosts of the set the power holds once the swap is in.
 * @return The charge, in typical bonuses.
 */
export function budgetCharge(dear: number, count: number): number {
  return BUDGET_STEP * Math.max(0, dear - (count >= BUDGET_FULL_SET ? 1 : 0));
}

/**
 * The swaps of a set that the game would not take on the build with all of them in: a boost of
 * theirs is refused there, or the power they were made for is not the one the build has.
 *
 * Swaps are each found legal against the build as it stood, but two of them can still clash (the
 * same unique piece into two powers), and one that replaces another can free or crowd a piece a
 * third relies on: only the finished build tells.
 *
 * @param gd Game data.
 * @param build The build as the planner holds it.
 * @param swaps The swaps, one per power.
 * @param rules The build's rules, when the caller has them already.
 * @return The refused swaps, in the order given (none: the game takes them all).
 */
export function refusedSwaps<S extends Swap>(
  gd: GameData,
  build: Build,
  swaps: readonly S[],
  rules: BuildRules = new BuildRules(gd, build),
): S[] {
  const reslotted = rules.reslotted(applySwaps(build, swaps));
  const entries = new Map(reslotted.entries().map((x) => [x.key, x]));
  return swaps.filter((s) => {
    const entry = entries.get(s.key);
    return (
      !entry || entry.power.id !== s.power || s.boosts.some((p) => reslotted.enhRefusal(entry, p.slot, p.enh) !== null)
    );
  });
}

/**
 * Whether the game would take every piece of a set of swaps on the build with all of them in
 * (refusedSwaps).
 *
 * @param gd Game data.
 * @param build The build as the planner holds it.
 * @param swaps The swaps, one per power.
 * @param rules The build's rules, when the caller has them already.
 * @return True when no piece of any of them is refused.
 */
export function swapsLegal(
  gd: GameData,
  build: Build,
  swaps: readonly Swap[],
  rules: BuildRules = new BuildRules(gd, build),
): boolean {
  return refusedSwaps(gd, build, swaps, rules).length === 0;
}

/**
 * @return Whether a piece is unique in the build (its slot requirements count the pieces slotted
 *   anywhere: a globally unique piece, an archetype or winter piece).
 */
function uniquePiece(boost: Power | undefined): boost is Power {
  return !!boost?.slr?.length;
}

/**
 * The kept swaps a swap would take a unique piece from.
 *
 * A unique piece may be in one power of the build at a time. When a kept swap of another power
 * places a unique piece this swap places too, the two can't both be kept; letting that kept swap
 * go would make room for this one.
 *
 * @param gd Game data.
 * @param build The build as the planner holds it.
 * @param kept The kept swaps.
 * @param swap The swap (a result, not one of the kept).
 * @param rules The build's rules, when the caller has them already.
 * @return The entry keys of the kept swaps it clashes with; none when it fits with them, or when
 *   the game would still refuse it with those let go.
 */
export function uniqueClashes(
  gd: GameData,
  build: Build,
  kept: readonly Swap[],
  swap: Swap,
  rules: BuildRules = new BuildRules(gd, build),
): string[] {
  const names = new Set(
    swap.boosts
      .map((p) => gd.powerById.get(p.enh.boost))
      .filter(uniquePiece)
      .map(lowerShortName),
  );
  if (!names.size) return [];
  const others = kept.filter((k) => k.key !== swap.key);
  const clashing = others.filter((k) =>
    k.boosts.some((p) => {
      const boost = gd.powerById.get(p.enh.boost);
      return uniquePiece(boost) && names.has(lowerShortName(boost));
    }),
  );
  if (!clashing.length || swapsLegal(gd, build, [...others, swap], rules)) return [];
  return swapsLegal(gd, build, [...others.filter((k) => !clashing.includes(k)), swap], rules)
    ? clashing.map((k) => k.key)
    : [];
}

/**
 * Put an item into a ranked list at its place among the items still to come.
 *
 * @param list The list, best first by `byRank` from `after` on; changed in place.
 * @param after Index of the item being worked on: the new one goes somewhere past it.
 * @param item The item to put in.
 * @param byRank Compares two items: under zero when the first ranks before the second.
 * @return The index it went in at: past every later item that ranks before it or level with it.
 */
export function insertRanked<T>(list: T[], after: number, item: T, byRank: (a: T, b: T) => number): number {
  let at = after + 1;
  while (at < list.length && byRank(list[at]!, item) <= 0) at++;
  list.splice(at, 0, item);
  return at;
}

/** A piece a swap may place. */
interface Offer {
  letter: number; // the piece's index in its set
  enh: SlottedEnh; // how it goes in: its version and level
  kind: BoostKind; // plain, a unique piece's global, or a proc
  dear: number; // dear salvage getting it takes (a budget search; else 0)
}

/** The best swap of one set into one power. */
interface Found {
  entry: BuildEntry; // the power
  boostSet: BoostSet; // the set
  count: number; // pieces of the set the power holds afterwards
  boosts: PlacedBoost[]; // what goes where
  displaced: Slot[]; // the slots it empties first, as they were
  before: (number | null)[]; // the power's slots as the swap found them
  scored: Scored; // its score and what that was made from
  // the score less what the displaced pieces and the set's cost take off and, in a budget search,
  // the salvage charge
  score: number;
  asked: boolean; // a gain in what the search names (always, with a wanted bonus)
  others?: Found[]; // the same set into the same power with other piece counts, best first
}

/**
 * Search, a power at a time.
 *
 * 1. Read the build with the kept swaps in (FinderBase) and weigh the stats for the search.
 * 2. For each power: order its slots by what the build loses when each is emptied, least first
 *    (empty slots lead; a power with a kept swap starts from its own slots, so a new swap for it
 *    replaces the kept one).
 * 3. For each set the power takes and the search lets in: order the set's legal pieces by what
 *    each does for the power, then try every piece count the search allows, the new pieces going
 *    into the slots that cost least. Keep the best count: the best of those that gain what the
 *    search names, when any does. A budget search also counts each piece's dear salvage against
 *    it (budgetCharge), and leaves out PvP, purple and archetype sets and attuned pieces.
 * 4. Rank everything found, drop what the game would refuse on the build with every kept swap and
 *    the new one in (the next best piece count of that set for that power then takes its turn),
 *    and return the top of the list with its warnings.
 *
 * @param input The search's inputs.
 * @return A generator: it yields the share of the work done (0..1, never going back) once the
 *   build is read, after each set of each power (up to POWERS_SHARE) and after each swap checked at
 *   the end (the rest), so a screen can spread the work over frames (no step between two yields is
 *   long), and returns the result.
 */
export function* searchSwaps(input: FinderInput): Generator<number, FinderResult, void> {
  const { gd, buildStatistics, build, query: q } = input;
  const problem = finderProblem(gd, buildStatistics) ?? queryProblem(q);
  if (problem) return { swaps: [], considered: 0, stale: [], problem };

  const ownRules = new BuildRules(gd, build);
  const ownEntries = new Map(ownRules.entries().map((e) => [e.key, e]));
  // a kept swap counts only for the power and the slots it was made for
  const fits = (k: Swap): boolean => {
    const entry = ownEntries.get(k.key);
    // (and for this game data: every piece it places is one the data has)
    return (
      !!entry &&
      entry.power.id === k.power &&
      !isStale(k, entry.slots) &&
      k.boosts.every((p) => gd.powerById.has(p.enh.boost))
    );
  };
  let kept = (input.kept ?? []).filter(fits);
  // and only while the game takes it with the others (a kept swap is checked when it is kept; this
  // holds the search to that however the list came to be): what it refuses goes, and what that
  // leaves is looked at again
  for (
    let refused = refusedSwaps(gd, build, kept, ownRules);
    refused.length;
    refused = refusedSwaps(gd, build, kept, ownRules)
  )
    kept = kept.filter((k) => !refused.includes(k));
  const stale = (input.kept ?? []).filter((k) => !kept.includes(k)).map((k) => k.key);
  const keptKeys = new Set(kept.map((k) => k.key));
  const pending = applySwaps(build, kept);
  const rules = kept.length ? ownRules.reslotted(pending) : ownRules;
  const base = new FinderBase(gd, rules, pending);
  const weights = weightsFor(gd, buildStatistics, base.at.n, q);
  // (a power set the data lacks has no needs: nothing here may stop the search)
  const needNames = [base.at.n, gd.setById.get(build.primary)?.n, gd.setById.get(build.secondary)?.n].filter(
    (name): name is string => !!name,
  );
  const scorer = new Scorer(base, weights, needsFor(buildStatistics.needs, needNames));
  const originIndex = gd.core.origins.findIndex((o) => o.id === build.origin);
  const [lo, hi] = depthRange(q.main?.depth);
  const budget = !!q.budget;
  // attuned pieces are bought whole: a budget search places crafted ones
  const attuned = !!q.attuned && !budget;
  const recipes = input.recipes ?? null;

  const kinds = new Map<number, BoostKind>();
  // an enhancement's kind, worked out once each
  const kindOf = (boost: Power): BoostKind => {
    let k = kinds.get(boost.id);
    if (!k) kinds.set(boost.id, (k = boostKind(gd, boost)));
    return k;
  };
  // what a swap pays for taking a slot's enhancement out, beyond what the totals lose
  const keepValue = (slot: Slot): number => {
    const boost = slot.enh ? gd.powerById.get(slot.enh.boost) : undefined;
    const kind = boost ? kindOf(boost) : 'plain';
    return kind === 'proc' ? PROC_VALUE : kind === 'global' ? GLOBAL_KEEP : 0;
  };
  const mains = new Map<number, MainOption[]>();
  // the ways a set gives the wanted bonus, worked out once per set (none when no bonus is wanted)
  const mainsOf = (boostSet: BoostSet): MainOption[] => {
    let m = mains.get(boostSet.id);
    if (!m) mains.set(boostSet.id, (m = q.main ? mainOptions(gd, boostSet, base.vecs, q.main) : []));
    return m;
  };
  const superiors = new Map<number, BoostSet | null>();
  // whether a set is worth searching: it passes the filters and, when a bonus is wanted, can give it
  const wanted = (boostSet: BoostSet): boolean => {
    if (!setWanted(boostSet, q)) return false;
    // at 50 the Superior version of an archetype or winter set stands in for the plain one
    let superior = superiors.get(boostSet.id);
    if (superior === undefined) superiors.set(boostSet.id, (superior = superiorOf(gd, boostSet) ?? null));
    if (base.last >= 49 && superior && setWanted(superior, q)) return false;
    return !q.main || mainsOf(boostSet).length > 0;
  };
  // the rules a power's offers are tested against: the build with every other kept swap in and
  // this power as it was (a new swap replaces its kept one), less the unique pieces those kept swaps
  // place: a result that takes one of them is still offered, as one that clashes (uniqueClashes)
  const probes = new Map<string, BuildRules>();
  const placesUnique = kept.some((k) => k.boosts.some((p) => uniquePiece(gd.powerById.get(p.enh.boost))));
  /**
   * The rules to test a power's offers against.
   *
   * @param key The power's entry key.
   * @return The build's rules, or the probe rules when the power has a kept swap or a kept swap places a unique piece.
   */
  const rulesFor = (key: string): BuildRules => {
    if (!keptKeys.has(key) && !placesUnique) return rules;
    // every power without a kept swap is tested against the same build
    const at = keptKeys.has(key) ? key : '';
    let probe = probes.get(at);
    if (!probe) {
      const others = kept.filter((k) => k.key !== key);
      const freed = others.flatMap((k) =>
        k.boosts
          .filter((p) => uniquePiece(gd.powerById.get(p.enh.boost)))
          .map((p) => ({ key: k.key, slot: p.slot, enh: undefined, freeLevel: k.freeLevel })),
      );
      probes.set(at, (probe = ownRules.reslotted(setEnhs(applySwaps(build, others), freed))));
    }
    return probe;
  };
  // a slot with its enhancement taken out, level kept
  const emptied = (slot: Slot): Slot => ({ level: slot.level });

  /**
   * @return The usable slots in the order a swap takes them: empty ones, then by what emptying each
   *   loses, least first.
   */
  const removalOrder = (entry: BuildEntry, from: Slot[], usable: number[], now: EntryState): number[] => {
    const order = usable.filter((i) => !from[i]!.enh);
    let left = usable.filter((i) => !!from[i]!.enh);
    const current = from.slice();
    while (left.length > 1) {
      let best = left[0]!;
      let bestScore = -Infinity;
      for (const i of left) {
        const trial = current.slice();
        trial[i] = emptied(current[i]!);
        const score = scorer.score(entry, now, base.state(entry, trial)).score - keepValue(from[i]!);
        if (score > bestScore) {
          bestScore = score;
          best = i;
        }
      }
      order.push(best);
      current[best] = emptied(current[best]!);
      left = left.filter((i) => i !== best);
    }
    return [...order, ...left];
  };

  /** @return The offers in the order a swap places them: what does most for the power first, procs last. */
  const orderOffers = (
    entry: BuildEntry,
    from: Slot[],
    free: number[],
    offers: Offer[],
    most: number,
    now: EntryState,
    prefer: Set<number>,
    held: number,
  ): Offer[] => {
    const bare = from.slice();
    for (const i of free) bare[i] = emptied(from[i]!);
    const chosen: Offer[] = [];
    let rest = offers.slice();
    while (chosen.length < most && rest.length > 1) {
      let best = rest[0]!;
      let bestScore = -Infinity;
      for (const o of rest) {
        const trial = bare.slice();
        [...chosen, o].forEach((c, j) => (trial[free[j]!] = { level: from[free[j]!]!.level, enh: c.enh }));
        let score = scorer.score(entry, now, base.state(entry, trial)).score;
        if (o.kind === 'proc') score -= 1000;
        // a budget search places a piece that needs dear salvage only when it adds more than the
        // swap would pay for it with this piece in: nothing for the one a full set has let off
        if (budget) score -= budgetCharge(chosen.reduce((n, c) => n + c.dear, 0) + o.dear, held + chosen.length + 1);
        if (prefer.has(o.letter)) score += 1000;
        if (score > bestScore) {
          bestScore = score;
          best = o;
        }
      }
      chosen.push(best);
      rest = rest.filter((o) => o !== best);
    }
    return [...chosen, ...rest];
  };

  /** @return The best swap of a set into a power, or undefined when none is legal or wanted. */
  const bestOf = (
    entry: BuildEntry,
    from: Slot[],
    usable: number[],
    order: number[],
    now: EntryState,
    boostSet: BoostSet,
  ): Found | undefined => {
    // the set's pieces the power holds in slots it has at the build's last level: letter -> slot
    // (a piece in a later slot earns nothing yet; the game still refuses a second copy of it). A
    // piece held twice (a build flagged red) counts once, and neither slot is taken for the swap.
    const have = new Map<number, number>();
    const held = new Set<number>();
    for (const i of usable) {
      const enh = from[i]!.enh;
      const ref = enh ? gd.boostSetOf.get(enh.boost) : undefined;
      if (ref && ref.boostSet.id === boostSet.id) {
        have.set(ref.letter, i);
        held.add(i);
      }
    }
    const probe: BuildEntry = { ...entry, slots: from };
    const tester = rulesFor(entry.key);
    const offers: Offer[] = [];
    for (let letter = 0; letter < boostSet.slots.length; letter++) {
      const boost = have.has(letter) ? undefined : boostFor(gd, boostSet, letter, attuned);
      if (!boost || !canSlot(gd, entry.power, boost, originIndex)) continue;
      const enh = enhFor(gd, boost, base.last);
      // no slot is named: the piece may not already be in the power, nor a unique piece in the build
      if (tester.slotRefusal(probe, -1, boost, enh.ioLevel) !== null) continue;
      offers.push({ letter, enh, kind: kindOf(boost), dear: budget ? dearSalvage(gd, recipes, boostSet, enh) : 0 });
    }
    const free = order.filter((i) => !held.has(i));
    const most = Math.min(offers.length, free.length, hi - have.size);
    if (most < 1) return undefined;
    const prefer = new Set(
      mainsOf(boostSet)
        .map((o) => o.letter)
        .filter((l): l is number => l !== undefined),
    );
    const ranked = orderOffers(entry, from, free, offers, most, now, prefer, have.size);

    const all: Found[] = [];
    for (let k = 1; k <= most; k++) {
      const count = have.size + k;
      if (count < lo || count > hi) continue;
      let chosen = ranked.slice(0, k);
      if (count === 1) {
        // one piece alone earns no set bonus: only a unique piece's global is worth a slot
        const single = ranked.find((o) => prefer.has(o.letter)) ?? ranked.find((o) => o.kind === 'global');
        if (!single) continue;
        chosen = [single];
      }
      const slots = from.slice();
      const boosts: PlacedBoost[] = [];
      const displaced: Slot[] = [];
      chosen.forEach((o, j) => {
        const i = free[j]!;
        if (from[i]!.enh) displaced.push(from[i]!);
        slots[i] = { level: from[i]!.level, enh: o.enh };
        // (a copy each: every count of every pair shares its offers)
        boosts.push({ slot: i, enh: { ...o.enh } });
      });
      const scored = scorer.score(entry, now, base.state(entry, slots));
      if (q.main) {
        // the wanted bonus must really arrive: the stat rises under its cap, through a bonus of the
        // asked depth that this swap newly earns and the rule of five still counts
        if (!(base.cappedChange(q.main.lineKey, scored.lines.get(q.main.lineKey) ?? 0) > 1e-9)) continue;
        // whether this swap newly earns that way of getting the bonus (its piece, or enough pieces)
        const earns = (o: MainOption) =>
          o.letter !== undefined ? chosen.some((c) => c.letter === o.letter) : have.size < o.min && count >= o.min;
        if (!mainsOf(boostSet).some((o) => earns(o) && o.bonus.some((id) => (scored.counted.get(id) ?? 0) > 0)))
          continue;
      }
      const charge = budget
        ? budgetCharge(
            chosen.reduce((n, o) => n + o.dear, 0),
            count,
          )
        : 0;
      const score =
        scored.score -
        displaced.reduce((n, s) => n + keepValue(s), 0) -
        costPenalty(gd, boostSet, chosen.length, attuned) -
        charge;
      const asked = !!q.main || scored.asked > 1e-9;
      // (a score that is no number would scramble the ranking: such a count is not offered)
      if (Number.isFinite(score))
        all.push({ entry, boostSet, count, boosts, displaced, before: slotIds(from), scored, score, asked });
    }
    if (!all.length) return undefined;
    // best first: a gain in what the search names before one that is not, whatever their scores,
    // since the list drops a swap that gains nothing asked for; then by score; of two counts worth
    // the same, the smaller (the order they were tried in)
    all.sort((a, b) => Number(b.asked) - Number(a.asked) || b.score - a.score || a.count - b.count);
    const [best, ...others] = all;
    if (others.length) best!.others = others;
    return best;
  };

  yield 0;

  // the powers a swap may go into: every one with slots, or only those the search names (an empty
  // list names none, so it is every power)
  const named = q.powers?.length ? new Set(q.powers.map((x) => `${x.key}|${x.power}`)) : null;
  const entries = base.totalsState.entries.filter(
    (e) => e.level <= base.last && rules.slottable(e.power) && (!named || named.has(`${e.key}|${e.power.id}`)),
  );
  const found: Found[] = [];
  for (let entryIndex = 0; entryIndex < entries.length; entryIndex++) {
    const entry = entries[entryIndex]!;
    const from = keptKeys.has(entry.key) ? ownEntries.get(entry.key)!.slots : entry.slots;
    const usable = from.map((_, i) => i).filter((i) => from[i]!.level <= base.last);
    const boostSets = usable.length ? setsOfPower(gd, entry.power.id).filter(wanted) : [];
    if (boostSets.length) {
      const now = base.state(entry, entry.slots);
      const order = removalOrder(entry, from, usable, now);
      // (a power with many slots takes a while to order: the page gets its turn before the sets)
      yield (POWERS_SHARE * entryIndex) / entries.length;
      for (let setIndex = 0; setIndex < boostSets.length; setIndex++) {
        const f = bestOf(entry, from, usable, order, now, boostSets[setIndex]!);
        if (f) found.push(f);
        if (setIndex < boostSets.length - 1)
          yield (POWERS_SHARE * (entryIndex + (setIndex + 1) / boostSets.length)) / entries.length;
      }
    }
    yield (POWERS_SHARE * (entryIndex + 1)) / entries.length;
  }

  // compares two finds: under zero when the first ranks before the second
  const byRank = (a: Found, b: Found): number =>
    b.score - a.score ||
    (a.boostSet.n < b.boostSet.n ? -1 : a.boostSet.n > b.boostSet.n ? 1 : 0) ||
    (a.entry.key < b.entry.key ? -1 : a.entry.key > b.entry.key ? 1 : 0);
  found.sort(byRank);
  const considered = found.length;
  // the game must take every piece of every kept swap and of the new one on the finished build: a
  // swap that replaces a kept one can free or crowd a unique piece another kept swap relies on
  const legal = (swap: Swap): boolean =>
    swapsLegal(gd, build, [...kept.filter((k) => k.key !== swap.key), swap], ownRules);
  const swaps: RankedSwap[] = [];
  const limit = input.limit ?? DEFAULT_LIMIT;
  for (let foundIndex = 0; foundIndex < found.length; foundIndex++) {
    const f = found[foundIndex]!;
    if (swaps.length >= limit) break;
    // without a wanted bonus, only swaps that leave the build better off by the search's own measure
    if (!q.main && f.score <= 0) break;
    // and better off in what the search names: what it did not name only orders the list
    if (!q.main && f.scored.asked <= 1e-9) continue;
    const swap: Swap = {
      key: f.entry.key,
      power: f.entry.power.id,
      freeLevel: f.entry.level,
      set: f.boostSet.id,
      count: f.count,
      boosts: f.boosts,
      before: f.before,
    };
    // one that only takes a unique piece a kept swap places is listed too: the player may let that one go for it
    if (legal(swap) || uniqueClashes(gd, build, kept, swap, ownRules).length) {
      swaps.push({
        ...swap,
        score: f.score,
        lines: [...f.scored.lines],
        warnings: warningsOf(gd, f.scored, f.displaced),
        displaced: f.displaced.map((s) => s.enh!.boost),
      });
    } else if (f.others?.length) {
      // refused with this many pieces: the pair's next best count takes its place in the ranking
      const [next, ...rest] = f.others;
      if (rest.length) next!.others = rest;
      insertRanked(found, foundIndex, next!, byRank);
    }
    // (the list only grows by what a refusal puts back, one for one checked: the share never falls)
    yield POWERS_SHARE + ((1 - POWERS_SHARE) * (foundIndex + 1)) / found.length;
  }
  yield 1;
  return { swaps, considered, stale };
}

/**
 * Search in one go (tests, and screens that need no progress).
 *
 * @param input The search's inputs.
 * @return The result.
 */
export function findSwaps(input: FinderInput): FinderResult {
  const run = searchSwaps(input);
  for (;;) {
    const step = run.next();
    if (step.done) return step.value;
  }
}
