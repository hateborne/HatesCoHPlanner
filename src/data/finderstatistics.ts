/**
 * The build statistics the set finder reads (public/data/finder/stats.json).
 *
 * Made by the build research (`npm run research`, docs/pipeline.md) from a folder of community
 * builds: aggregates only. Everything is keyed by the game's internal names (the names
 * pipeline/ids.json keys its ids on), so the file reads the same against any game version, and the
 * finder uses it for every version of its server (finderProblem).
 */
import { isFiniteNumber, isRec } from './guards.ts';
import { heard } from './packed.ts';
import { ask, Watch } from './watch.ts';

/** Folder beside a server's version folders holding the build statistics (finder/stats.json). */
export const FINDER_FOLDER = 'finder';

/** How builds of one group treat one stat. */
export interface FinderStatistic {
  share: number; // mean share of a build's set-bonus spend that goes to this stat (0..1)
  lift: number; // share / the stat's share of what the game offers: over 1 is sought after
  unit: number; // the typical size of one set bonus in this stat, in the totals line's unit
  total: number; // median build total for the stat, after caps
  bonus: number; // median amount the build's set bonuses add
}

/** One group of builds: every build, or one archetype's. */
export interface FinderGroup {
  n: number; // builds in the group
  stats: Record<string, FinderStatistic>; // by totals line key ('def.03', 'rech', 'mezprot.Knock')
}

/** A stat most builds of a group raise with enhancements. */
export interface FinderNeed {
  share: number; // share of the group's builds whose enhancements add to the stat (0..1)
  typical: number; // median amount those builds add
}

/** How often one enhancement set is slotted. */
export interface FinderSetUse {
  builds: number; // share of all builds holding 2 or more pieces of it in one power (0..1)
  pieces: number[]; // times slotted with 2, 3, 4, 5 and 6 pieces in one power
  at: Record<string, number>; // the same share within each archetype ('Class_Blaster'), zero left out
}

/** The whole statistics file. */
export interface FinderStatistics {
  v: 1;
  dataVersion: string; // the game version the builds were read against (the report names it; no build is refused by it)
  builds: number; // builds counted
  minGroup: number; // a group with fewer builds is too thin to use on its own: fall back to 'all'
  groups: Record<string, FinderGroup>; // 'all' and each archetype's internal name
  needs: Record<string, Record<string, FinderNeed>>; // archetype or powerset internal name -> stat key
  sets: Record<string, FinderSetUse>; // by set internal name ('Luck_of_the_Gambler')
  pieces: Record<string, number>; // unique pieces by boost name: share of builds earning their global
}

/**
 * Check that a downloaded statistics file has the shape the finder reads.
 *
 * Every number a search or the form reads is checked, not the top of the file alone: a group or a
 * need that is not what it should be would stop every search, or take the panel down with it. A
 * stat's unit and a need's typical amount are amounts, never under zero (a negative unit would
 * turn a gain into a loss).
 *
 * @param raw The parsed JSON.
 * @return The statistics, or null when it is not a statistics file this version of the app reads.
 */
export function checkFinderStatistics(raw: unknown): FinderStatistics | null {
  const s = raw as Partial<FinderStatistics> | null;
  // a number, not below zero
  const amount = (value: unknown): boolean => isFiniteNumber(value) && value >= 0;
  // a record whose every value passes `ok`
  const each = (value: unknown, ok: (x: unknown) => boolean): boolean => isRec(value) && Object.values(value).every(ok);
  if (!s || s.v !== 1 || typeof s.dataVersion !== 'string' || !amount(s.minGroup) || !amount(s.builds)) return null;
  // one statistic of a group: its share, lift, unit, total and bonus
  const statistic = (value: unknown): boolean =>
    isRec(value) &&
    amount(value.share) &&
    isFiniteNumber(value.lift) &&
    amount(value.unit) &&
    isFiniteNumber(value.total) &&
    isFiniteNumber(value.bonus);
  // a group of builds: its count and its statistics
  const group = (value: unknown): boolean => isRec(value) && amount(value.n) && each(value.stats, statistic);
  if (!each(s.groups, group) || !isRec(s.groups?.['all'])) return null;
  // one need: its share and its typical amount
  const need = (value: unknown): boolean => isRec(value) && amount(value.share) && amount(value.typical);
  if (!each(s.needs, (value) => each(value, need))) return null;
  // how often a set is slotted: its share, its counts by size and its share by archetype
  const boostSetUse = (value: unknown): boolean =>
    isRec(value) &&
    amount(value.builds) &&
    Array.isArray(value.pieces) &&
    value.pieces.every(amount) &&
    each(value.at, amount);
  if (!each(s.sets, boostSetUse) || !each(s.pieces, amount)) return null;
  return s as FinderStatistics;
}

/**
 * Download the build statistics.
 *
 * @param root The server's data folder as the site serves it (dataRoot), with its closing slash.
 * @param watch The watch on the download: a file that gets no answer is asked for again alongside
 *   (ask), and a download that stalls can be given up through it.
 * @return The statistics.
 * @raise Error when the file is missing or is not a statistics file.
 */
export async function loadFinderStatistics(root: string, watch: Watch = new Watch()): Promise<FinderStatistics> {
  const url = `${root}${FINDER_FOLDER}/stats.json`;
  const r = heard(await ask(url, watch, { cache: 'no-cache' }), watch, url);
  if (!r.ok) throw new Error(`the build statistics are missing (HTTP ${r.status})`);
  const buildStatistics = checkFinderStatistics(await r.json());
  if (!buildStatistics) throw new Error('the build statistics are not in a form this version reads');
  return buildStatistics;
}

/** A download of the statistics, under way or done. */
export interface FinderStatisticsAsk {
  watch: Watch; // the watch on it: tells whether it has stalled, and gives it up
  statistics: Promise<FinderStatistics>; // the statistics, once in
}

// the statistics asked for and not yet handed to the finder, by data folder
const asked = new Map<string, FinderStatisticsAsk>();

/**
 * Ask for the build statistics, or join the download already under way.
 *
 * The page asks when the set finder's panel is opened, alongside the panel's own code (App.tsx), so
 * the two download together; the finder's state then joins the same download (prepare).
 *
 * @param root The server's data folder as the site serves it (dataRoot), with its closing slash.
 * @return The download. One that fails is forgotten: the next call asks afresh.
 */
export function askFinderStatistics(root: string): FinderStatisticsAsk {
  const known = asked.get(root);
  if (known) return known;
  const watch = new Watch();
  const made: FinderStatisticsAsk = { watch, statistics: loadFinderStatistics(root, watch) };
  asked.set(root, made);
  made.statistics.catch(() => {
    if (asked.get(root) === made) asked.delete(root);
  });
  return made;
}

/**
 * Forget a download of the statistics: the finder holds them now, or it gave the download up.
 *
 * @param root The data folder it was asked for.
 * @param made The download; another one asked for since is left alone.
 */
export function releaseFinderStatistics(root: string, made: FinderStatisticsAsk): void {
  if (asked.get(root) === made) asked.delete(root);
}
