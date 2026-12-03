/**
 * The build research: read a folder of community builds, import each with the planner's own Mids
 * importer, and write the statistics the set finder reads plus a report (docs/pipeline.md,
 * "Build research"). Run with `npm run research`; skipped unless HCP_BUILD_CORPUS names the builds.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'vitest';
import type { FinderNeed, FinderStatistics } from '../src/data/finderstatistics.ts';
import { serverById } from '../src/data/servers.ts';
import { checkBuild } from '../src/engine/validate.ts';
import { ImportProblem } from '../src/io/importproblem.ts';
import { importParsed, parseMidsText } from '../src/io/mids.ts';
import { loadData, loadMidsMapFile } from '../tests/helpers/data.ts';
import { groupBy, MIN_GROUP, needsOf, boostUsage, setUsage, summarize } from './aggregate.ts';
import { corpusPaths, readCorpus } from './corpus.ts';
import { measure, offerFor, type BuildFacts, type Offer } from './measure.ts';
import { reportText, scrubbed, warningKind, type Run, type Tally } from './report.ts';

const setting = process.env.HCP_BUILD_CORPUS;

// a build with fewer powers or enhancements than this is a sketch, not a finished build
const MIN_PICKS = 12;
const MIN_ENHANCEMENTS = 20;

/**
 * Add to a named count in a tally.
 *
 * @param t The tally.
 * @param key The count's name.
 * @param by The amount to add (1 by default).
 */
const bump = (t: Tally, key: string, by = 1) => t.set(key, (t.get(key) ?? 0) + by);

/**
 * Why an import stopped, for the committed report: the importer's own reason, or a planner fault.
 *
 * Neither repeats what came from the file: a reason's bracketed names go (scrubbed), and a fault
 * is named by its kind only; its message is for the console of the run.
 *
 * @param e What the import threw.
 * @return The reason.
 */
function failureReason(e: unknown): string {
  if (e instanceof ImportProblem) return scrubbed(e.reason);
  console.warn('build research: a planner fault', e);
  return `planner fault (${e instanceof Error ? e.name : typeof e})`;
}

describe('build research', () => {
  it.skipIf(!setting)('reads the builds and writes the finder statistics and report', async () => {
    const gd = loadData();
    const versionId = gd.core.manifest.dataVersion;
    const map = loadMidsMapFile(versionId);
    const ourDb = serverById(gd.serverId)?.midsDb?.toLowerCase();
    const { items, skips } = readCorpus(corpusPaths(setting));

    const offers = new Map<number, Offer>();
    // an archetype's offer (what it can be given), worked out once and kept
    const offerOf = (atId: number): Offer => {
      let o = offers.get(atId);
      if (!o) offers.set(atId, (o = offerFor(gd, gd.archetype(atId))));
      return o;
    };

    const run: Omit<Run, 'buildStatistics' | 'facts'> = {
      generated: new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
      mbd: items.filter((i) => i.kind === 'mbd').length,
      codes: items.filter((i) => i.kind === 'code').length,
      skips,
      otherDb: 0,
      failures: new Map(),
      warnings: new Map(),
      warned: 0,
      imported: 0,
      lostPower: 0,
      fixes: new Map(),
      issues: new Map(),
      flagged: 0,
      sparse: 0,
      duplicates: 0,
      tags: new Map(),
      midsDb: new Map(),
    };
    const facts: BuildFacts[] = [];
    const seen = new Set<string>();

    for (const item of items) {
      let f: BuildFacts;
      try {
        const parsed = await parseMidsText(item.text);
        const built = parsed.kind === 'mbd' ? parsed.mbd.BuiltWith : undefined;
        if (built?.Database && built.Database.toLowerCase() !== ourDb) {
          run.otherDb++;
          continue;
        }
        const result = await importParsed(gd, map, parsed);
        const checked = checkBuild(gd, result.build);
        if (!checked.build) {
          bump(run.failures, `checkBuild refused it: ${scrubbed(checked.fixes.join('; '))}`);
          continue;
        }
        run.imported++;
        bump(
          run.midsDb,
          /^\d{4}/.exec(built?.DatabaseVersion ?? '')?.[0] ??
            (parsed.kind === 'mbd' ? 'not stated' : 'legacy share code'),
        );
        if (result.warnings.length) run.warned++;
        for (const w of result.warnings) {
          const { category, item: about } = warningKind(w);
          if (!run.warnings.has(category)) run.warnings.set(category, new Map());
          bump(run.warnings.get(category)!, about);
        }
        for (const fix of checked.fixes) bump(run.fixes, scrubbed(fix));
        // a power that did not import leaves a gap in the picks, which checkBuild reads as a build
        // stopped mid-leveling. Here it is a finished build minus one power: measured at its full level
        let build = checked.build;
        if (result.build.endLevel === undefined && build.endLevel !== undefined) {
          build = { ...build, endLevel: undefined };
          run.lostPower++;
        }
        f = measure(gd, build, offerOf(build.at));
      } catch (e) {
        bump(run.failures, failureReason(e));
        continue;
      }
      if (f.issues.length) run.flagged++;
      for (const issue of new Set(f.issues)) bump(run.issues, issue);
      if (f.pickCount < MIN_PICKS || f.filled < MIN_ENHANCEMENTS) {
        run.sparse++;
        continue;
      }
      if (seen.has(f.signature)) {
        run.duplicates++;
        continue;
      }
      seen.add(f.signature);
      // every tag counts, farm builds too: the owner's ruling (they are builds people play)
      for (const tag of item.tags) bump(run.tags, tag);
      facts.push(f);
    }
    if (!facts.length) throw new Error('no builds could be counted: check what HCP_BUILD_CORPUS names');

    // the archetype's internal name, which keys its group
    const classKeyOf = (id: number) => gd.archetype(id).n;
    const groups: FinderStatistics['groups'] = { all: summarize(facts, offerOf) };
    const needs: FinderStatistics['needs'] = {};
    // whether a need's key is a status protection (mezprot.*)
    const protection = (key: string) => key.startsWith('mezprot.');
    // record a group's needs, leaving out a group that has none
    const keepNeeds = (name: string, n: Record<string, FinderNeed>) => {
      if (Object.keys(n).length) needs[name] = n;
    };
    for (const [name, list] of groupBy(facts, (f) => [classKeyOf(f.atId)])) {
      groups[name] = summarize(list, offerOf);
      if (list.length >= MIN_GROUP) keepNeeds(name, needsOf(list, protection));
    }
    for (const [name, list] of groupBy(facts, (f) => [gd.powerset(f.primary).n, gd.powerset(f.secondary).n])) {
      if (list.length >= MIN_GROUP) keepNeeds(name, needsOf(list, protection));
    }
    const buildStatistics: FinderStatistics = {
      v: 1,
      dataVersion: versionId,
      builds: facts.length,
      minGroup: MIN_GROUP,
      groups,
      needs,
      sets: setUsage(facts, (id) => gd.boostSetById.get(id)!.n, classKeyOf),
      pieces: boostUsage(facts, (id) => gd.power(id).n),
    };

    const statisticsDirectory = join(process.cwd(), 'public', 'data', 'finder');
    mkdirSync(statisticsDirectory, { recursive: true });
    writeFileSync(join(statisticsDirectory, 'stats.json'), `${JSON.stringify(buildStatistics, null, 1)}\n`, 'utf-8');
    writeFileSync(
      join(process.cwd(), 'pipeline', 'report-finder.md'),
      reportText(gd, { ...run, facts, buildStatistics }),
      'utf-8',
    );
    console.log(`build research: ${facts.length} builds counted of ${items.length} read`);
  });
});
