import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { brotliDecompressSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import type { FinderStatistics } from '../src/data/finderstatistics.ts';
import { checkRecipes } from '../src/data/recipes.ts';
import { setEnh, setEnhs, truncateAbove } from '../src/engine/actions.ts';
import { newBuild, type Build, type Slot } from '../src/engine/build.ts';
import { setRarity } from '../src/engine/enhance.ts';
import { boostFor, boostKind, DEAR_SALVAGE, dearSalvage, enhFor } from '../src/engine/finder/candidates.ts';
import { DEFENSE_SOFT_CAP, FinderBase } from '../src/engine/finder/core.ts';
import { buildDiff } from '../src/engine/finder/diff.ts';
import {
  BASELINE,
  CHANNELS,
  groupFor,
  LOSS_WEIGHT,
  MAIN_WEIGHT,
  namesLine,
  NAMED_BONUS,
  weightsFor,
} from '../src/engine/finder/goals.ts';
import {
  applySwap,
  applySwaps,
  dropSwap,
  isStale,
  keepSwap,
  slotIds,
  type Swap,
} from '../src/engine/finder/pending.ts';
import { slottedNumbers } from '../src/engine/finder/powernumbers.ts';
import { queryProblem, type FinderQuery } from '../src/engine/finder/query.ts';
import { isSelfHeal, rolesOf } from '../src/engine/finder/roles.ts';
import { needsFor, Scorer } from '../src/engine/finder/score.ts';
import {
  BUDGET_FULL_SET,
  BUDGET_STEP,
  budgetCharge,
  finderProblem,
  findSwaps,
  insertRanked,
  POWERS_SHARE,
  refusedSwaps,
  searchSwaps,
  swapsLegal,
  uniqueClashes,
  type RankedSwap,
} from '../src/engine/finder/search.ts';
import { powerInfo, segText } from '../src/engine/powerinfo.ts';
import { BuildRules, type BuildEntry } from '../src/engine/rules.ts';
import { computeTotals, totalsState } from '../src/engine/totals.ts';
import { importMbd, importMidsText, type Mbd } from '../src/io/mids.ts';
import { loadData, loadMidsMapFile, pid, sid } from './helpers/data.ts';

const gd = loadData();
const buildStatistics = JSON.parse(
  readFileSync(join(process.cwd(), 'public', 'data', 'finder', 'stats.json'), 'utf-8'),
) as FinderStatistics;
const map = loadMidsMapFile(gd.core.manifest.dataVersion);
// the default game version's recipes and salvage, as the set finder reads them
const recipes = checkRecipes(
  JSON.parse(
    readFileSync(join(process.cwd(), 'public', 'data', 'recipes', `${gd.core.manifest.dataVersion}.json`), 'utf-8'),
  ),
)!;
// a published Homecoming version older than the one the statistics were made on
const OLDER_VERSION = 'i28p3';
// the text of a forum build fixture
const fixture = (name: string) => readFileSync(join(process.cwd(), 'tests', 'fixtures', 'builds', name), 'utf-8');
// a power by its full name
const powerNamed = (name: string) => gd.power(pid(gd, name));
// the id of an enhancement power by its short name, such as 'Crafted_Damage'
const boost = (short: string) => pid(gd, `Boosts.${short}.${short}`);

/** @return The Symphony / Dark Dominator forum build: a finished level 50 build full of sets and procs. */
async function dominator(): Promise<Build> {
  return (await importMidsText(gd, map, fixture('symphony-dark-dominator.txt'))).build;
}

/** @return The Archery / Traps Corruptor forum build (a |MBD; chunk, decoded with Node's own Brotli). */
function corruptor(): Build {
  const lines = fixture('archery-traps-corruptor.txt')
    .split(/\r?\n/)
    .map((l) => l.trim());
  const b64 = lines
    .slice(lines.findIndex((l) => l.startsWith('|MBD;')) + 1)
    .filter((l) => /^\|[A-Za-z0-9+/=]+\|$/.test(l))
    .map((l) => l.slice(1, -1))
    .join('');
  return importMbd(gd, map, JSON.parse(brotliDecompressSync(Buffer.from(b64, 'base64')).toString('utf-8')) as Mbd)
    .build;
}

/**
 * A small Radiation Melee / Fiery Aura Brute slotted with common IOs: an attack, an armor toggle,
 * Healing Flames (its only self heal) and Weave. (Its picks and slot levels are not a legal
 * leveling order; the finder only refills slots.)
 */
function brute(): Build {
  const build = newBuild({
    dataVersion: gd.core.manifest.dataVersion,
    at: gd.archetypeByName.get('class_brute')!.id,
    origin: gd.core.origins[0]!.id,
    alignment: 'Hero',
    primary: sid(gd, 'Brute_Melee.Radiation_Melee'),
    secondary: sid(gd, 'Brute_Defense.Fiery_Aura'),
    pickCount: gd.core.schedule.power.length,
  });
  /**
   * Put a power in pick i with one slot per boost, each an IO at level 50.
   *
   * @param i Pick index.
   * @param name Full name of the power.
   * @param boostNames Short names of the boosts, one per slot.
   */
  const put = (i: number, name: string, boostNames: string[]) => {
    const level = gd.core.schedule.power[i]!;
    build.picks[i] = {
      power: pid(gd, name),
      level,
      slots: boostNames.map((p): Slot => ({ level, enh: { boost: boost(p), ioLevel: 49 } })),
    };
  };
  put(0, 'Brute_Melee.Radiation_Melee.Contaminated_Strike', [
    'Crafted_Damage',
    'Crafted_Damage',
    'Crafted_Damage',
    'Crafted_Accuracy',
  ]);
  put(1, 'Brute_Defense.Fiery_Aura.Fire_Shield', ['Crafted_Res_Damage', 'Crafted_Res_Damage', 'Crafted_Res_Damage']);
  put(4, 'Brute_Defense.Fiery_Aura.Healing_Flames', [
    'Crafted_Heal',
    'Crafted_Heal',
    'Crafted_Recharge',
    'Crafted_Recharge',
  ]);
  put(15, 'Pool.Fighting.Weave', ['Crafted_Defense_Buff', 'Crafted_Endurance_Discount']);
  return build;
}

/** @return A build's rule issues as text, to tell which ones a change adds. */
const issuesOf = (rules: BuildRules): Set<string> =>
  new Set(rules.issues().map((i) => `${i.key}|${i.slot ?? ''}|${i.message}`));

/** Expect a change to add no rule issue (one fixed while another appears would still fail). */
function expectNoNewIssue(before: Set<string>, rules: BuildRules): void {
  expect([...issuesOf(rules)].filter((i) => !before.has(i))).toEqual([]);
}

/** Expect quick line changes to equal the difference of two full totals, line by line. */
function expectExact(build: Build, rules: BuildRules, after: Build, quick: Map<string, number>, what: string): void {
  const level = rules.lastLevel();
  const totalsBefore = computeTotals(gd, rules, build, level);
  const totalsAfter = computeTotals(gd, rules.reslotted(after), after, level);
  for (const key of new Set([...totalsBefore.lines.keys(), ...totalsAfter.lines.keys(), ...quick.keys()])) {
    if (key === 'def.base') continue;
    const exact = (totalsAfter.lines.get(key)?.value ?? 0) - (totalsBefore.lines.get(key)?.value ?? 0);
    expect(quick.get(key) ?? 0, `${what}: ${key}`).toBeCloseTo(exact, 9);
  }
}

// a finder query for high-importance recharge, with the given fields laid over it
const query = (q: Partial<FinderQuery>): FinderQuery => ({
  goals: [{ goal: 'recharge', importance: 'high' }],
  tags: [],
  extra: [],
  ...q,
});
const ALL_TAGS: FinderQuery['tags'] = ['pvp', 'seasonal', 'purple', 'archetype'];
// the enhancement set a swap puts in
const setOf = (s: Swap) => gd.boostSetById.get(s.set)!;

describe('finder: what a power is for', () => {
  it('reads roles from the enhancements a power accepts and what it does', () => {
    // the role names of a power, by its full name
    const role = (name: string) => rolesOf(gd, powerNamed(name)).roles.map((r) => r.role);
    expect(role('Sentinel_Ranged.Fire_Blast.Fire_Ball')).toEqual(['aoe']);
    expect(role('Sentinel_Ranged.Fire_Blast.Blaze')).toEqual(['singleTarget']);
    expect(role('Brute_Defense.Fiery_Aura.Healing_Flames')).toEqual(['heal']);
    expect(role('Pool.Fighting.Weave')).toEqual(['other']);
    // a hold that also does damage has both jobs
    expect(role('Dominator_Control.Symphony_Control.Hymn_of_Dissonance')).toEqual(['singleTarget', 'control']);
    expect(isSelfHeal(gd, powerNamed('Brute_Defense.Fiery_Aura.Healing_Flames'))).toBe(true);
    expect(isSelfHeal(gd, powerNamed('Pool.Fighting.Weave'))).toBe(false);
    // a toggle on its own user against one aimed at enemies; only a click's recharge is worth a slot
    expect(rolesOf(gd, powerNamed('Pool.Fighting.Weave'))).toMatchObject({ onSelf: true, recharge: false });
    expect(rolesOf(gd, powerNamed('Defender_Buff.Radiation_Emission.Radiation_Infection')).onSelf).toBe(false);
    expect(rolesOf(gd, powerNamed('Brute_Defense.Fiery_Aura.Healing_Flames')).recharge).toBe(true);
  });

  it("tells a unique piece's global and a proc from a plain piece", () => {
    // the kind of an enhancement ('global', 'proc' or 'plain'), by its short name
    const kind = (short: string) => boostKind(gd, gd.power(boost(short)));
    expect(kind('Crafted_Luck_of_the_Gambler_F')).toBe('global'); // +7.5% recharge, named by its set's global entry
    expect(kind('Crafted_Miracle_F')).toBe('global'); // +recovery, an effect of its own
    expect(kind('Crafted_Gladiators_Javelin_F')).toBe('proc');
    expect(kind('Crafted_Thunderstrike_A')).toBe('plain');
  });

  it('gives the numbers the power info is written from', () => {
    const at = gd.archetypeByName.get('class_brute')!;
    const flames = powerNamed('Brute_Defense.Fiery_Aura.Healing_Flames');
    const slots: Slot[] = ['Crafted_Heal', 'Crafted_Recharge'].map((p) => ({
      level: 0,
      enh: { boost: boost(p), ioLevel: 49 },
    }));
    const bare = slottedNumbers(gd, at, flames, [], 49, 0);
    const slotted = slottedNumbers(gd, at, flames, slots, 49, 0.5);
    expect(bare.heal.base).toBeGreaterThan(0);
    expect(bare.heal.enhanced).toBe(bare.heal.base);
    expect(slotted.heal.enhanced).toBeGreaterThan(slotted.heal.base);
    expect(slotted.recharge.enhanced).toBeLessThan(slotted.recharge.base);
    // the build's global recharge adds to the slotted recharge
    expect(slotted.rechargeGlobal).toBeLessThan(slotted.recharge.enhanced);
    // the damage number is the one the "Average Damage" row prints
    const strike = powerNamed('Brute_Melee.Radiation_Melee.Contaminated_Strike');
    const info = powerInfo(gd, at, strike, 49, null);
    expect(segText(info.figures[0]!.value)).toBe(info.numbers.damage.base.toFixed(2));
  });
});

describe('finder: weights', () => {
  it('counts a chosen goal by its importance, the rest a little, and a loss in full', () => {
    const w = weightsFor(gd, buildStatistics, 'Class_Blaster', query({}));
    const unchosen = weightsFor(
      gd,
      buildStatistics,
      'Class_Blaster',
      query({ goals: [{ goal: 'movement', importance: 'low' }] }),
    );
    expect(w.lineWorth.get('rech')!).toBeGreaterThan(unchosen.lineWorth.get('rech')!);
    expect(unchosen.lineWorth.get('rech')).toBeCloseTo(BASELINE);
    expect(unchosen.lineLossWorth.get('rech')).toBeCloseTo(LOSS_WEIGHT);
    for (const [key, gain] of w.lineWorth) expect(w.lineLossWorth.get(key)!).toBeGreaterThanOrEqual(gain);
    // the wanted bonus and the additional ones raise their own stat
    const main = weightsFor(
      gd,
      buildStatistics,
      'Class_Blaster',
      query({ main: { lineKey: 'acc', depth: 'any' }, extra: ['recov'] }),
    );
    expect(main.lineWorth.get('acc')! - w.lineWorth.get('acc')!).toBeCloseTo(MAIN_WEIGHT);
    expect(main.lineWorth.get('recov')!).toBeGreaterThan(w.lineWorth.get('recov')!);
  });

  it('counts an "all damage" bonus once, and the healing bonus as sustain', () => {
    const w = weightsFor(
      gd,
      buildStatistics,
      'Class_Blaster',
      query({ goals: [{ goal: 'singleTargetDamage', importance: 'medium' }] }),
    );
    const attack = [...w.lineWorth.keys()].filter((k) => k.startsWith('dmg.') && k !== 'dmg.07');
    expect(attack.length).toBeGreaterThan(5);
    // every attack damage type together is worth what the goal gives damage: 1 x Medium, plus the baseline
    expect(attack.reduce((n, k) => n + w.lineWorth.get(k)!, 0)).toBeCloseTo(1 + BASELINE);
    const sustain = weightsFor(
      gd,
      buildStatistics,
      'Class_Blaster',
      query({ goals: [{ goal: 'sustain', importance: 'high' }] }),
    );
    expect(sustain.lineWorth.get('dmg.07')!).toBeGreaterThan(w.lineWorth.get('dmg.07')!);
  });

  it("uses every build's statistics for an archetype with too few builds", () => {
    expect(groupFor(buildStatistics, 'Class_Warshade')).toBe(buildStatistics.groups['all']);
    expect(groupFor(buildStatistics, 'Class_Blaster')).toBe(buildStatistics.groups['Class_Blaster']);
    expect(needsFor(buildStatistics.needs, ['Class_Blaster']).get('mezprot.Knock')).toBeGreaterThan(0);
    expect(needsFor(buildStatistics.needs, ['Class_Blaster']).has('mezprot.Knockup')).toBe(false);
  });
});

describe('finder: search', () => {
  it('ranks with figures that equal the full totals, and offers only legal swaps', async () => {
    for (const build of [await dominator(), corruptor()]) {
      const rules = new BuildRules(gd, build);
      const issues = issuesOf(rules);
      const found = [
        ...findSwaps({ gd, buildStatistics, build, query: query({ tags: ALL_TAGS }), limit: 40 }).swaps,
        ...findSwaps({
          gd,
          buildStatistics,
          build,
          query: query({ goals: [{ goal: 'endurance', importance: 'high' }], attuned: true }),
          limit: 40,
        }).swaps,
      ];
      expect(found.length).toBeGreaterThan(20);
      for (const [i, s] of found.entries()) {
        const after = applySwap(build, s);
        // the rule check is slow: every fifth swap
        if (i % 5 === 0) expectNoNewIssue(issues, rules.reslotted(after));
        expectExact(build, rules, after, new Map(s.lines), `${setOf(s).n} into ${s.key}`);
        expect(isStale(s, rules.entries().find((e) => e.key === s.key)!.slots)).toBe(false);
      }
    }
  }, 60000);

  it('looks at uncommon and rare sets unless a tag lets more in', () => {
    const build = corruptor();
    // the rarity kinds of the sets the finder offers swaps from, for the given tags
    const kinds = (tags: FinderQuery['tags']) =>
      new Set(
        findSwaps({ gd, buildStatistics, build, query: query({ tags }), limit: 500 }).swaps.map(
          (s) => setRarity(setOf(s))?.kind,
        ),
      );
    expect([...kinds([])].sort()).toEqual(['rare', 'uncommon']);
    const all = kinds(ALL_TAGS);
    expect(all.has('veryRare') || all.has('pvp') || all.has('superiorArchetype') || all.has('superiorWinter')).toBe(
      true,
    );
    // at level 50 the Superior version stands in for the plain archetype and winter sets
    expect(all.has('archetype')).toBe(false);
    expect(all.has('winter')).toBe(false);
  });

  it('keeps to the wanted bonus and its depth', () => {
    const build = brute();
    // the swaps the finder offers for a wanted bonus line at the given depth
    const run = (lineKey: string, depth: '2-3' | '4-6' | 'any') =>
      findSwaps({ gd, buildStatistics, build, query: query({ main: { lineKey, depth } }), limit: 500 }).swaps;
    const shallow = run('recov', '2-3');
    const deep = run('recov', '4-6');
    expect(shallow.length).toBeGreaterThan(0);
    expect(deep.length).toBeGreaterThan(0);
    for (const s of shallow) expect(s.count).toBeLessThanOrEqual(3);
    for (const s of deep) expect(s.count).toBeGreaterThanOrEqual(4);
    for (const s of [...shallow, ...deep]) expect(new Map(s.lines).get('recov') ?? 0).toBeGreaterThan(0);
    // the recovery comes from a bonus of the asked depth, not from a shallower one on the way there
    const base = new FinderBase(gd, new BuildRules(gd, build), build);
    /**
     * Whether the swap's set has a bonus that gives recovery and that the swap earns.
     *
     * @param s Swap to check.
     * @param lo Fewest set pieces the bonus may need.
     * @param hi Most set pieces the bonus may need.
     * @return True when a bonus needing lo to hi pieces, no more than the swap's count, gives recovery.
     */
    const givesRecovery = (s: Swap, lo: number, hi: number) =>
      setOf(s).bon.some(
        (x) =>
          x.min >= lo &&
          x.min <= hi &&
          x.min <= s.count &&
          x.auto.some((id) =>
            base.vecs.of(gd.power(id), /*global=*/ false).some((l) => l.key === 'recov' && l.value > 0),
          ),
      );
    for (const s of shallow) expect(givesRecovery(s, 2, 3), setOf(s).n).toBe(true);
    for (const s of deep) expect(givesRecovery(s, 4, 6), setOf(s).n).toBe(true);
    // "anywhere" also reaches a unique piece's global: Luck of the Gambler's recharge, one piece
    const anywhere = run('rech', 'any');
    for (const s of anywhere) expect(new Map(s.lines).get('rech') ?? 0).toBeGreaterThan(0);
    const gambler = anywhere.find((s) => setOf(s).n === 'Luck_of_the_Gambler' && s.count === 1)!;
    expect(gd.power(gambler.power).n).toBe('Pool.Fighting.Weave');
    expect(gambler.boosts.map((p) => gd.power(p.enh.boost).n)).toEqual([
      'Boosts.Crafted_Luck_of_the_Gambler_F.Crafted_Luck_of_the_Gambler_F',
    ]);
  });

  it('keeps to the set categories asked for', () => {
    const q = query({ goals: [{ goal: 'resistance', importance: 'high' }], groups: ['Resist Damage'] });
    const found = findSwaps({ gd, buildStatistics, build: brute(), query: q, limit: 500 }).swaps;
    expect(found.length).toBeGreaterThan(0);
    for (const s of found) expect(setOf(s).grp).toBe('Resist Damage');
  });

  it('places crafted pieces at the highest level that works, or attuned ones when asked', () => {
    const build = corruptor();
    for (const s of findSwaps({ gd, buildStatistics, build, query: query({}) }).swaps) {
      for (const swapBoost of s.boosts) expect(swapBoost.enh.ioLevel).toBe(Math.min(setOf(s).maxL - 1, 49 + 3));
    }
    const attuned = findSwaps({ gd, buildStatistics, build, query: query({ attuned: true }) }).swaps;
    expect(attuned.length).toBeGreaterThan(0);
    for (const s of attuned)
      for (const swapBoost of s.boosts)
        expect(gd.power(swapBoost.enh.boost).bup, gd.power(swapBoost.enh.boost).n).toBeTruthy();
  });

  it('offers a level 35 build sets it can use: pieces up to level 38, no level 50 sets', () => {
    const build: Build = { ...truncateAbove(corruptor(), 34), endLevel: 34 };
    const rules = new BuildRules(gd, build);
    const issues = issuesOf(rules);
    const found = findSwaps({ gd, buildStatistics, build, query: query({ tags: ALL_TAGS }), limit: 500 }).swaps;
    expect(found.length).toBeGreaterThan(10);
    for (const [i, s] of found.entries()) {
      expect(setRarity(setOf(s))?.kind).not.toBe('veryRare');
      expect(setOf(s).n.startsWith('Superior_')).toBe(false);
      for (const swapBoost of s.boosts) expect(swapBoost.enh.ioLevel ?? 0).toBeLessThanOrEqual(37); // 0-based: level 38
      // the rule check is slow: every tenth swap
      if (i % 10 === 0) expectNoNewIssue(issues, rules.reslotted(applySwap(build, s)));
    }
    // sets whose pieces start above the build's reach are left out
    expect(found.some((s) => setOf(s).minL > 38)).toBe(false);
  }, 60000);

  it('ranks again after each kept swap until the wanted bonus has no room left', () => {
    const build = corruptor();
    const rules = new BuildRules(gd, build);
    const issues = issuesOf(rules);
    // the build's total recharge value
    const recharge = (given: Build) => computeTotals(gd, rules.reslotted(given), given).lines.get('rech')?.value ?? 0;
    let kept: Swap[] = [];
    let total = recharge(build);
    for (let i = 0; i < 40; i++) {
      const top = findSwaps({
        gd,
        buildStatistics,
        build,
        kept,
        query: query({ main: { lineKey: 'rech', depth: 'any' } }),
        limit: 1,
      }).swaps[0];
      if (!top) break;
      kept = keepSwap(kept, top);
      const now = recharge(applySwaps(build, kept));
      // every kept swap adds recharge the totals really count (the rule of five and unique pieces respected)
      expect(now).toBeGreaterThan(total + 1e-9);
      total = now;
    }
    expect(kept.length).toBeGreaterThan(2);
    expect(kept.length).toBeLessThan(40);
    expect(new Set(kept.map((k) => k.key)).size).toBe(kept.length);
    expectNoNewIssue(issues, rules.reslotted(applySwaps(build, kept)));
    expect(build).toEqual(corruptor()); // the build itself is never touched
  }, 60000);

  it('marks down and warns about a swap that guts the only self heal', () => {
    const build = brute();
    const rules = new BuildRules(gd, build);
    const base = new FinderBase(gd, rules, build);
    const q = query({ goals: [{ goal: 'resistance', importance: 'critical' }] });
    const scorer = new Scorer(base, weightsFor(gd, buildStatistics, base.at.n, q), new Map());
    const flames = rules.entries().find((e) => e.power.n === 'Brute_Defense.Fiery_Aura.Healing_Flames')!;
    expect(scorer.roleCount('heal')).toBe(1);
    const gutted: Slot[] = flames.slots.map((slot) => ({
      level: slot.level,
      enh: { boost: boost('Crafted_Res_Damage'), ioLevel: 49 },
    }));
    const scored = scorer.score(flames, base.state(flames, flames.slots), base.state(flames, gutted));
    expect(scored.crippled).toContainEqual(expect.objectContaining({ role: 'heal', aspect: 'output', only: true }));
    expect(scored.crippled).toContainEqual(expect.objectContaining({ role: 'heal', aspect: 'recharge' }));
    expect(scored.score).toBeLessThan(0);
    // and no search result guts it without saying so
    for (const s of findSwaps({ gd, buildStatistics, build, query: q, limit: 500 }).swaps.filter(
      (x) => x.key === flames.key,
    )) {
      const heal = scorer.score(
        flames,
        base.state(flames, flames.slots),
        base.state(
          flames,
          rules
            .reslotted(applySwap(build, s))
            .entries()
            .find((e) => e.key === flames.key)!.slots,
        ),
      );
      // (a loss of recharge alone is a choice, not a warning)
      expect(s.warnings.filter((w) => w.kind === 'crippled')).toHaveLength(
        heal.crippled.filter((c) => c.aspect !== 'recharge').length,
      );
    }
  });

  it('counts nothing past a cap', () => {
    const build = brute();
    const base = new FinderBase(gd, new BuildRules(gd, build), build);
    expect(base.cap('def.03')).toBe(DEFENSE_SOFT_CAP);
    expect(base.cappedChange('def.03', 1)).toBeCloseTo(DEFENSE_SOFT_CAP - base.value('def.03'));
    const cap = base.cap('res.02')!; // fire resistance: Fire Shield alone is far from the Brute cap
    expect(base.cappedChange('res.02', 5)).toBeCloseTo(cap - Math.min(cap, base.value('res.02')));
    expect(base.cappedChange('recov', 0.5)).toBe(0.5);
  });

  it('says why it cannot search', () => {
    const build = corruptor();
    expect(queryProblem(query({ goals: [] }))).toMatch(/at least one/);
    expect(findSwaps({ gd, buildStatistics, build, query: query({ goals: [] }) })).toEqual({
      swaps: [],
      considered: 0,
      stale: [],
      problem: 'Pick at least one priority.',
    });
    expect(finderProblem(gd, buildStatistics)).toBeNull();
    expect(finderProblem(gd, null)).toMatch(/no build statistics/);
    expect(finderProblem(loadData(undefined, 'thunderspy'), buildStatistics)).toMatch(/Homecoming builds only/);
  });

  it('searches a build on another Homecoming game version than the statistics were made on', () => {
    const older = loadData(OLDER_VERSION);
    expect(older.core.manifest.dataVersion).not.toBe(buildStatistics.dataVersion);
    // ids are the same on every version of a server, so the same picks and slots are that version's build
    const build: Build = { ...brute(), dataVersion: OLDER_VERSION };
    const rules = new BuildRules(older, build);
    // the powers that have slots
    const slotted = (r: BuildRules) =>
      r
        .entries()
        .filter((e) => e.slots.length)
        .map((e) => e.power.n);
    expect(slotted(rules)).toEqual(slotted(new BuildRules(gd, brute())));
    expect(finderProblem(older, buildStatistics)).toBeNull();
    const found = findSwaps({ gd: older, buildStatistics, build, query: query({}) });
    expect(found.problem).toBeUndefined();
    expect(found.swaps.length).toBeGreaterThan(0);
    const before = issuesOf(rules);
    for (const s of found.swaps.slice(0, 5)) {
      expect(older.boostSetById.get(s.set)).toBeDefined();
      expect(swapsLegal(older, build, [s])).toBe(true);
      expectNoNewIssue(before, rules.reslotted(applySwap(build, s)));
    }
  });

  it('reports its progress power by power, and stays fast', async () => {
    const build = await dominator();
    findSwaps({ gd, buildStatistics, build, query: query({}) }); // warm up
    const started = performance.now();
    const run = searchSwaps({ gd, buildStatistics, build, query: query({ tags: ALL_TAGS }) });
    const steps: number[] = [];
    let step = run.next();
    while (!step.done) {
      steps.push(step.value);
      step = run.next();
    }
    const took = performance.now() - started;
    expect(steps.length).toBeGreaterThan(20);
    expect(steps).toEqual([...steps].sort((x, y) => x - y));
    expect(steps[steps.length - 1]).toBe(1);
    expect(step.value.swaps.length).toBeGreaterThan(0);
    // it stops for breath after each set of each power and once the build is read, not once a power:
    // far more often than the build has powers, starting before any power is done
    const powers = new BuildRules(gd, build).entries().length;
    expect(steps[0]).toBe(0);
    expect(steps.length).toBeGreaterThan(3 * powers);
    // the last check of the ranked list has its own share of the progress, past the powers'
    expect(steps.some((s) => s > POWERS_SHARE && s < 1)).toBe(true);
    expect(steps.filter((s) => s <= POWERS_SHARE).length).toBeGreaterThan(3 * powers);
    // about 0.2 s on a desktop; the limit only guards against a change that makes it many times slower
    expect(took).toBeLessThan(5000);
  }, 60000);
});

describe('finder: review fixes', () => {
  // the build entry of a power, by its full name
  const entryOf = (rules: BuildRules, name: string): BuildEntry => rules.entries().find((e) => e.power.n === name)!;

  it('counts a piece held by two running powers once, as the totals do', () => {
    const build = brute();
    const level = gd.core.schedule.power[9]!;
    // a new slot holding Impervious Skin's resist piece at level 30
    const skin = (): Slot => ({ level, enh: { boost: boost('Crafted_Impervious_Skin_E'), ioLevel: 29 } });
    build.picks[1]!.slots.push(skin()); // Fire Shield
    build.picks[9] = {
      power: pid(gd, 'Brute_Defense.Fiery_Aura.Plasma_Shield'),
      level,
      slots: [{ level, enh: { boost: boost('Crafted_Res_Damage'), ioLevel: 49 } }, skin()],
    };
    const rules = new BuildRules(gd, build);
    const base = new FinderBase(gd, rules, build);
    // its regeneration is in the totals once
    expect(base.totals.lines.get('regen')!.sources.filter((x) => /Impervious Skin/.test(x.name))).toHaveLength(1);
    for (const name of ['Brute_Defense.Fiery_Aura.Fire_Shield', 'Brute_Defense.Fiery_Aura.Plasma_Shield']) {
      const entry = entryOf(rules, name);
      const slotIndex = entry.slots.findIndex((x) => x.enh?.boost === boost('Crafted_Impervious_Skin_E'));
      // take the piece out of one power: the other still gives its effects
      const emptied = entry.slots.map((x, i) => (i === slotIndex ? { level: x.level } : x));
      const out = base.delta(entry, base.state(entry, entry.slots), base.state(entry, emptied)).lines;
      expect(out.get('regen') ?? 0, name).toBeCloseTo(0, 9);
      const pickIndex = Number(entry.key.split(':')[1]);
      const after: Build = {
        ...build,
        picks: build.picks.map((p, i) => (i === pickIndex && p ? { ...p, slots: emptied } : p)),
      };
      expectExact(build, rules, after, out, `emptying ${name}`);
    }
    // and putting it into a third running power changes nothing either
    const weave = entryOf(rules, 'Pool.Fighting.Weave');
    const added = weave.slots.map((x, i): Slot => (i === 1 ? { level: x.level, enh: skin().enh } : x));
    const into = base.delta(weave, base.state(weave, weave.slots), base.state(weave, added)).lines;
    expect(into.get('regen') ?? 0).toBeCloseTo(0, 9);
  });

  it("works at the build's last level, whatever exemplar level the build shows", () => {
    const build = corruptor();
    const low: Build = { ...build, exemplar: 19 };
    const q = query({ tags: ALL_TAGS });
    expect(findSwaps({ gd, buildStatistics, build: low, query: q, limit: 30 })).toEqual(
      findSwaps({ gd, buildStatistics, build, query: q, limit: 30 }),
    );
    const swap = findSwaps({ gd, buildStatistics, build, query: q, limit: 1 }).swaps[0]!;
    expect(buildDiff(gd, new BuildRules(gd, low), applySwap(low, swap))).toEqual(
      buildDiff(gd, new BuildRules(gd, build), applySwap(build, swap)),
    );
  });

  it('counts the strength of a running toggle aimed at enemies, which no totals line shows', () => {
    const build = newBuild({
      dataVersion: gd.core.manifest.dataVersion,
      at: gd.archetypeByName.get('class_defender')!.id,
      origin: gd.core.origins[0]!.id,
      alignment: 'Hero',
      primary: sid(gd, 'Defender_Buff.Radiation_Emission'),
      secondary: sid(gd, 'Defender_Ranged.Radiation_Blast'),
      pickCount: gd.core.schedule.power.length,
    });
    // a new slot holding a Defense Debuff IO at level 50
    const debuff = (): Slot => ({ level: 0, enh: { boost: boost('Crafted_Defense_DeBuff'), ioLevel: 49 } });
    build.picks[0] = {
      power: pid(gd, 'Defender_Buff.Radiation_Emission.Radiation_Infection'),
      level: 0,
      slots: [debuff(), debuff(), debuff()],
      on: true,
    };
    const rules = new BuildRules(gd, build);
    const base = new FinderBase(gd, rules, build);
    const scorer = new Scorer(base, weightsFor(gd, buildStatistics, base.at.n, query({})), new Map());
    const entry = rules.entries().find((x) => x.key === 'pick:0')!;
    expect(base.totalsState.isOn(entry)).toBe(true);
    const stripped = entry.slots.map((x) => ({ level: x.level }));
    const scored = scorer.score(entry, base.state(entry, entry.slots), base.state(entry, stripped));
    expect([...scored.lines.keys()].filter((k) => k !== 'enduse')).toEqual([]);
    expect(scored.crippled).toContainEqual(expect.objectContaining({ role: 'other', aspect: 'output' }));
    expect(scored.score).toBeLessThan(0);
    // a running toggle on its own user loses its lines instead, and is not counted twice
    const own = brute();
    const ownRules = new BuildRules(gd, own);
    const ownBase = new FinderBase(gd, ownRules, own);
    const weave = entryOf(ownRules, 'Pool.Fighting.Weave');
    const bare = new Scorer(ownBase, weightsFor(gd, buildStatistics, ownBase.at.n, query({})), new Map()).score(
      weave,
      ownBase.state(weave, weave.slots),
      ownBase.state(
        weave,
        weave.slots.map((x) => ({ level: x.level })),
      ),
    );
    expect(bare.crippled.some((c) => c.aspect === 'output')).toBe(false);
    expect([...bare.lines.keys()].some((k) => k.startsWith('def.'))).toBe(true);
  });

  it("counts a power's endurance cost once, whatever roles it plays", async () => {
    const build = await dominator();
    const rules = new BuildRules(gd, build);
    const base = new FinderBase(gd, rules, build);
    const real = weightsFor(
      gd,
      buildStatistics,
      base.at.n,
      query({ goals: [{ goal: 'endurance', importance: 'high' }] }),
    );
    // only the endurance channels are worth anything, so the score is theirs alone
    const endurance = new Map(CHANNELS.filter((c) => c.endsWith('.endurance')).map((c) => [c, 1]));
    const weights = {
      ...real,
      lineWorth: new Map(),
      lineLossWorth: new Map(),
      channel: endurance,
      channelLoss: endurance,
    };
    const scorer = new Scorer(base, weights, new Map());
    const hymn = rules.entries().find((x) => x.power.n === 'Dominator_Control.Symphony_Control.Hymn_of_Dissonance')!;
    const roles = scorer.rolesOf(hymn);
    expect(roles.roles.map((r) => r.role)).toEqual(['singleTarget', 'control']);
    expect(roles.endurance).toBe(true);
    // from no enhancements to endurance reduction in every slot
    const bare = hymn.slots.map((x) => ({ level: x.level }));
    const reduced = hymn.slots.map((x) => ({
      level: x.level,
      enh: { boost: boost('Crafted_Endurance_Discount'), ioLevel: 49 },
    }));
    const from = base.state(hymn, bare);
    const to = base.state(hymn, reduced);
    const discount = gd.attribByName.get('EnduranceDiscount')!;
    const gain = (to.strength.get(discount) ?? 0) - (from.strength.get(discount) ?? 0);
    expect(gain).toBeGreaterThan(0);
    // each role stands for half of the one cost
    const half = roles.roles.reduce(
      (sum, r) => sum + (gain * scorer.shareOf(hymn, r.role)) / real.channelUnit[`${r.role}.endurance`] / 2,
      0,
    );
    expect(scorer.score(hymn, from, to).score).toBeCloseTo(half, 9);
  });

  it('leaves a set piece in a slot the build does not have yet out of the count', () => {
    // Healing Flames holds two Miracle pieces, the second in a slot gained after the stop level
    const build: Build = { ...brute(), endLevel: 20 };
    const flames = build.picks[4]!;
    for (const slot of flames.slots) slot.enh!.ioLevel = 23; // common IOs a level 21 character can use
    flames.slots[0] = { level: flames.level, enh: { boost: boost('Crafted_Miracle_A'), ioLevel: 23 } };
    flames.slots[3] = { level: 40, enh: { boost: boost('Crafted_Miracle_B'), ioLevel: 23 } };
    const set = gd.boostSets.find((x) => x.n === 'Miracle')!.id;
    const found = findSwaps({
      gd,
      buildStatistics,
      build,
      query: query({ goals: [{ goal: 'sustain', importance: 'high' }] }),
      limit: 500,
    }).swaps.filter((x) => x.key === 'pick:4' && x.set === set);
    expect(found.length).toBe(1);
    // the count is what the build holds at its stop level: piece A and the new ones, not piece B
    expect(found[0]!.count).toBe(1 + found[0]!.boosts.length);
    expect(found[0]!.boosts.some((p) => p.enh.boost === boost('Crafted_Miracle_B'))).toBe(false);
    expect(found[0]!.boosts.every((p) => p.slot !== 3)).toBe(true);
  });
});

describe('finder: budget searches', () => {
  /** @return The dear salvage a swap's boosts need between them, read as a budget search reads it. */
  const dearOf = (s: Swap, from: typeof recipes | null = recipes) =>
    s.boosts.reduce((n, p) => n + dearSalvage(gd, from, setOf(s), p.enh), 0);
  // a swap's power, set and enhancements, as one string
  const idOf = (s: Swap) =>
    `${s.key}|${s.set}|${s.boosts.map((p) => `${p.slot}:${p.enh.boost}:${p.enh.ioLevel ?? ''}`).join(',')}`;

  it('lets one dear salvage off for a full set, and charges for the rest', () => {
    expect(budgetCharge(0, 2)).toBe(0);
    expect(budgetCharge(1, BUDGET_FULL_SET)).toBe(0);
    expect(budgetCharge(1, 6)).toBe(0);
    expect(budgetCharge(1, BUDGET_FULL_SET - 1)).toBe(BUDGET_STEP);
    expect(budgetCharge(2, 2)).toBe(2 * BUDGET_STEP);
    expect(budgetCharge(6, 6)).toBe(5 * BUDGET_STEP);
  });

  it("reads a crafted enhancement's dear salvage from its recipe, and goes by the set's rarity without one", () => {
    // an enhancement and its set, by the enhancement's full name
    const boostNamed = (name: string) => {
      const p = powerNamed(name);
      return { p, boostSet: gd.boostSetOf.get(p.id)!.boostSet };
    };
    // Luck of the Gambler's recharge enhancement, crafted at 50: what its recipe takes there
    const gambler = boostNamed('Boosts.Crafted_Luck_of_the_Gambler_F.Crafted_Luck_of_the_Gambler_F');
    const tier = recipes.recipes[gambler.p.n]!.t.find((t) => t[0] <= 50 && 50 <= t[1])!;
    const inRecipe = tier[2].filter((i) => recipes.salvage[i]![1] >= DEAR_SALVAGE).length;
    expect(inRecipe).toBeGreaterThan(0);
    expect(dearSalvage(gd, recipes, gambler.boostSet, { boost: gambler.p.id, ioLevel: 49 })).toBe(inRecipe);
    // an uncommon set whose recipes take none
    const curare = boostNamed('Boosts.Crafted_Essence_of_Curare_A.Crafted_Essence_of_Curare_A');
    expect(setRarity(curare.boostSet)?.kind).toBe('uncommon');
    expect(dearSalvage(gd, recipes, curare.boostSet, { boost: curare.p.id, ioLevel: 49 })).toBe(0);
    // no recipe file to read: a rare set's enhancement counts one, an uncommon set's none
    expect(dearSalvage(gd, null, gambler.boostSet, { boost: gambler.p.id, ioLevel: 49 })).toBe(1);
    expect(dearSalvage(gd, null, curare.boostSet, { boost: curare.p.id, ioLevel: 49 })).toBe(0);
    // a seasonal set is bought whole: no recipe, no salvage
    const winter = gd.boostSets.find((s) => setRarity(s)?.kind === 'winter')!;
    expect(dearSalvage(gd, recipes, winter, { boost: winter.slots[0]![0]! })).toBe(0);
    // with the recipes read, a rare set's piece they have no recipe for is bought whole too: only
    // with no recipes to read is it guessed
    const attuned = boostNamed('Boosts.Attuned_Luck_of_the_Gambler_F.Attuned_Luck_of_the_Gambler_F');
    expect(recipes.recipes[attuned.p.n]).toBeUndefined();
    expect(dearSalvage(gd, recipes, attuned.boostSet, { boost: attuned.p.id })).toBe(0);
    expect(dearSalvage(gd, null, attuned.boostSet, { boost: attuned.p.id })).toBe(1);
  });

  it('leaves salvage out of a search that is not a budget one', () => {
    const build = corruptor();
    const plain = findSwaps({ gd, buildStatistics, build, query: query({}), limit: 500 }).swaps;
    const withRecipes = findSwaps({ gd, buildStatistics, build, query: query({}), recipes, limit: 500 }).swaps;
    expect(withRecipes).toEqual(plain);
    // the list holds sets that need dear salvage and sets that need none
    expect(plain.some((s) => dearOf(s) > 0)).toBe(true);
    expect(plain.some((s) => dearOf(s) === 0)).toBe(true);
  });

  it('counts dear salvage against a swap in a budget search', () => {
    const build = corruptor();
    const plain = findSwaps({ gd, buildStatistics, build, query: query({}), limit: 500 }).swaps;
    const cheap = findSwaps({ gd, buildStatistics, build, query: query({ budget: true }), recipes, limit: 500 }).swaps;
    expect(cheap.length).toBeGreaterThan(0);
    const byId = new Map(plain.map((s): [string, RankedSwap] => [idOf(s), s]));
    let charged = 0;
    for (const s of cheap) {
      const same = byId.get(idOf(s));
      if (!same) continue;
      // the same enhancements in the same slots: the score differs by the charge and nothing else
      expect(same.score - s.score, setOf(s).n).toBeCloseTo(budgetCharge(dearOf(s), s.count), 9);
      if (dearOf(s) > 0) charged++;
    }
    expect(charged).toBeGreaterThan(0);
    // a swap must still be worth more than its salvage, and the list as a whole needs less of it
    for (const s of cheap) expect(s.score).toBeGreaterThan(0);
    expect(cheap.map((s) => s.score)).toEqual(cheap.map((s) => s.score).sort((x, y) => y - x));
    // the dear salvage a whole list needs
    const total = (list: RankedSwap[]) => list.reduce((n, s) => n + dearOf(s), 0);
    expect(total(cheap)).toBeLessThan(total(plain));
    // a set none of whose enhancements needs dear salvage is offered just as before: the same swaps, scores and order
    const free = (s: Swap) =>
      setOf(s).slots.every((_, letter) => {
        const p = boostFor(gd, setOf(s), letter, /*attuned=*/ false);
        return !p || dearSalvage(gd, recipes, setOf(s), enhFor(gd, p, 49)) === 0;
      });
    // the swaps of sets that need no dear salvage, with their scores
    const freeOf = (list: RankedSwap[]) => list.filter(free).map((s) => [idOf(s), s.score]);
    expect(freeOf(plain).length).toBeGreaterThan(0);
    expect(freeOf(cheap)).toEqual(freeOf(plain));
    // and a swap that pays for salvage never climbs past one it stood below
    const rank = new Map(plain.map((s, i): [string, number] => [idOf(s), i]));
    const paid = cheap.filter((s) => rank.has(idOf(s)) && budgetCharge(dearOf(s), s.count) > 0);
    for (const s of paid) {
      const above = cheap
        .slice(0, cheap.indexOf(s))
        .filter((x) => rank.has(idOf(x)) && budgetCharge(dearOf(x), x.count) === 0);
      const wasAbove = plain
        .slice(0, rank.get(idOf(s))!)
        .filter((x) => budgetCharge(dearOf(x), x.count) === 0 && cheap.some((c) => idOf(c) === idOf(x)));
      for (const x of wasAbove) expect(above.map(idOf), setOf(s).n).toContain(idOf(x));
    }
    // every swap is still one the game takes
    const rules = new BuildRules(gd, build);
    for (const s of cheap.slice(0, 10)) expect(swapsLegal(gd, build, [s], rules), setOf(s).n).toBe(true);
  });

  it("goes by each set's rarity when there is no recipe file to read", () => {
    const build = corruptor();
    const plain = findSwaps({ gd, buildStatistics, build, query: query({}), limit: 500 }).swaps;
    const guessed = findSwaps({ gd, buildStatistics, build, query: query({ budget: true }), limit: 500 }).swaps;
    expect(guessed.length).toBeGreaterThan(0);
    const byId = new Map(plain.map((s): [string, RankedSwap] => [idOf(s), s]));
    let rare = 0;
    for (const s of guessed) {
      expect(s.score).toBeGreaterThan(0);
      const same = byId.get(idOf(s));
      if (!same) continue;
      // a rare set's enhancements count one each, an uncommon set's none
      const each = setRarity(setOf(s))?.kind === 'rare' ? 1 : 0;
      expect(same.score - s.score, setOf(s).n).toBeCloseTo(budgetCharge(each * s.boosts.length, s.count), 9);
      rare += each;
    }
    expect(rare).toBeGreaterThan(0);
    expect(guessed).toEqual(
      findSwaps({ gd, buildStatistics, build, query: query({ budget: true }), recipes: null, limit: 500 }).swaps,
    );
  });

  it('lists every swap that gives a wanted bonus, the dear ones lower', () => {
    const build = corruptor();
    const main = { lineKey: 'rech', depth: 'any' as const };
    // a swap's power and set
    const pair = (s: Swap) => `${s.key}|${s.set}`;
    const plain = findSwaps({ gd, buildStatistics, build, query: query({ main }), limit: 500 }).swaps;
    const cheap = findSwaps({
      gd,
      buildStatistics,
      build,
      query: query({ main, budget: true }),
      recipes,
      limit: 500,
    }).swaps;
    expect(cheap.length).toBeGreaterThan(0);
    // the wanted bonus is a filter, and the charge is not: no power and set is dropped for what it costs
    expect(cheap.map(pair).sort()).toEqual(plain.map(pair).sort());
    for (const s of cheap) expect(new Map(s.lines).get('rech') ?? 0, setOf(s).n).toBeGreaterThan(0);
    // a swap that pays for salvage is still listed when the charge takes it below zero
    const byPair = new Map(plain.map((s): [string, RankedSwap] => [pair(s), s]));
    expect(cheap.some((s) => s.score < byPair.get(pair(s))!.score)).toBe(true);
  });

  it('leaves PvP, purple and archetype sets and attuned enhancements out, and takes seasonal sets when asked', () => {
    const build = corruptor();
    // the swaps a search with the given query finds
    const run = (q: Partial<FinderQuery>) =>
      findSwaps({ gd, buildStatistics, build, query: query(q), recipes, limit: 500 }).swaps;
    // the rarities of a list's sets
    const kinds = (list: RankedSwap[]) => new Set(list.map((s) => setRarity(setOf(s))?.kind));
    // the swap places a seasonal set
    const seasonal = (s: Swap) => ['winter', 'superiorWinter', 'event'].includes(setRarity(setOf(s))?.kind ?? '');
    // every tag ticked and attuned enhancements asked for: a budget search takes the seasonal tag alone
    const all = run({ budget: true, tags: ALL_TAGS, attuned: true });
    expect([...kinds(all)].sort()).toEqual([...kinds(run({ budget: true, tags: ['seasonal'] }))].sort());
    expect(all.some(seasonal)).toBe(true);
    for (const k of kinds(all)) expect(['uncommon', 'rare', 'winter', 'superiorWinter', 'event']).toContain(k);
    // enhancements go in crafted wherever the set has a crafted version
    for (const s of all.filter((x) => !seasonal(x))) {
      for (const p of s.boosts) expect(gd.power(p.enh.boost).bup, gd.power(p.enh.boost).n).toBeFalsy();
    }
    // without the seasonal tag: uncommon and rare sets only, whatever else is ticked
    expect([...kinds(run({ budget: true, tags: ['pvp', 'purple', 'archetype'] }))].sort()).toEqual([
      'rare',
      'uncommon',
    ]);
    // a seasonal set takes no salvage: it scores as it does in a search that is not a budget one
    const plain = new Map(run({ tags: ['seasonal'] }).map((s): [string, RankedSwap] => [idOf(s), s]));
    for (const s of all.filter(seasonal)) expect(plain.get(idOf(s))?.score, setOf(s).n).toBeCloseTo(s.score, 9);
  });
});

describe('finder: kept swaps', () => {
  it('holds one swap per power and leaves the build alone', () => {
    const build = corruptor();
    const found = findSwaps({ gd, buildStatistics, build, query: query({}), limit: 200 }).swaps;
    const first = found[0]!;
    const other = found.find((s) => s.key !== first.key)!;
    const again = found.find((s) => s.key === first.key && s.set !== first.set)!;
    expect(again).toBeDefined();
    let kept = keepSwap([], first);
    kept = keepSwap(kept, other);
    kept = keepSwap(kept, again);
    expect(kept.map((k) => k.key)).toEqual([other.key, first.key]);
    expect(kept[1]!.set).toBe(again.set);
    expect(dropSwap(kept, other.key).map((k) => k.key)).toEqual([first.key]);
    const copy = corruptor();
    const after = applySwaps(build, kept);
    expect(build).toEqual(copy);
    const entry = new BuildRules(gd, after).entries().find((e) => e.key === first.key)!;
    for (const swapBoost of again.boosts) expect(entry.slots[swapBoost.slot]!.enh).toEqual(swapBoost.enh);
  });

  it('offers a power with a kept swap a replacement worked out from its own slots', () => {
    const build = corruptor();
    const rules = new BuildRules(gd, build);
    const first = findSwaps({ gd, buildStatistics, build, query: query({}), limit: 1 }).swaps[0]!;
    const next = findSwaps({ gd, buildStatistics, build, kept: [first], query: query({}), limit: 500 }).swaps;
    // the kept swap itself is not offered again, and a kept swap made for another build is ignored
    expect(next.some((s) => s.key === first.key && s.set === first.set && s.count === first.count)).toBe(false);
    const other = findSwaps({
      gd,
      buildStatistics,
      build,
      kept: [{ ...first, power: -1 }],
      query: query({}),
      limit: 1,
    });
    expect(other.swaps[0]).toEqual(first);
    expect(other.stale).toEqual([first.key]);
    // so is one made before the player changed the power's slots
    const edited = findSwaps({
      gd,
      buildStatistics,
      build,
      kept: [{ ...first, before: first.before.map(() => null) }],
      query: query({}),
      limit: 1,
    });
    expect(edited.swaps[0]).toEqual(first);
    expect(edited.stale).toEqual([first.key]);
    expect(first.before).toEqual(slotIds(rules.entries().find((e) => e.key === first.key)!.slots));
    const issues = issuesOf(rules);
    for (const s of next.filter((x) => x.key === first.key)) {
      expectNoNewIssue(issues, rules.reslotted(applySwaps(build, keepSwap([first], s))));
    }
    // with kept swaps in several powers, every offer is legal with all of them in
    const second = next.find((s) => s.key !== first.key)!;
    const both = [first, second];
    const more = findSwaps({
      gd,
      buildStatistics,
      build,
      kept: both,
      query: query({ tags: ALL_TAGS }),
      limit: 30,
    }).swaps;
    expect(more.length).toBeGreaterThan(0);
    for (const [i, s] of more.entries())
      if (i % 3 === 0) expectNoNewIssue(issues, rules.reslotted(applySwaps(build, keepSwap(both, s))));
  }, 60000);
});

describe('finder: swaps together', () => {
  it('takes a set of swaps only when the game would take all of them on one build', () => {
    const build = brute();
    const rules = new BuildRules(gd, build);
    const set = gd.boostSets.find((s) => s.n === 'Steadfast_Protection')!.id;
    /**
     * A swap of Steadfast Protection's defense piece into the named power's slot 0.
     *
     * The piece is unique: one per build, so two of these swaps can never be taken together.
     *
     * @param name Full name of the power.
     * @return The swap, one piece strong.
     */
    const unique = (name: string): Swap => {
      const entry = rules.entries().find((x) => x.power.n === name)!;
      return {
        key: entry.key,
        power: entry.power.id,
        freeLevel: entry.level,
        set,
        count: 1,
        boosts: [{ slot: 0, enh: { boost: boost('Crafted_Steadfast_Protection_B'), ioLevel: 29 } }],
        before: slotIds(entry.slots),
      };
    };
    const shield = unique('Brute_Defense.Fiery_Aura.Fire_Shield');
    const flames = unique('Brute_Defense.Fiery_Aura.Healing_Flames');
    expect(swapsLegal(gd, build, [shield])).toBe(true);
    expect(swapsLegal(gd, build, [flames], rules)).toBe(true);
    expect(swapsLegal(gd, build, [shield, flames])).toBe(false);
    // a swap written for another power is refused, not applied blind
    expect(swapsLegal(gd, build, [{ ...shield, power: -1 }])).toBe(false);
    expect(swapsLegal(gd, build, [])).toBe(true);
    // which of them the game refuses: both hold the one unique enhancement, so both
    expect(refusedSwaps(gd, build, [shield, flames])).toEqual([shield, flames]);
    expect(refusedSwaps(gd, build, [shield])).toEqual([]);
    // the one kept, the other clashes with it: letting it go makes room
    expect(uniqueClashes(gd, build, [flames], shield, rules)).toEqual([flames.key]);
    expect(uniqueClashes(gd, build, [], shield, rules)).toEqual([]);
    // a kept swap of the same power is replaced, not clashed with
    expect(uniqueClashes(gd, build, [{ ...flames, key: shield.key }], shield, rules)).toEqual([]);
  });

  it('still lists a swap that takes a unique piece a kept swap places, as one that clashes', () => {
    const build = brute();
    const piece = boost('Crafted_Steadfast_Protection_B');
    const q = query({ goals: [{ goal: 'defense', importance: 'critical' }] });
    // whether a swap places the unique piece
    const places = (s: Swap) => s.boosts.some((p) => p.enh.boost === piece);
    const first = findSwaps({ gd, buildStatistics, build, query: q, limit: 200 }).swaps.filter(places);
    expect(first.length).toBeGreaterThan(1);
    const kept = first[0]!;
    const again = findSwaps({ gd, buildStatistics, build, kept: [kept], query: q, limit: 200 }).swaps;
    const clashing = again.filter((s) => s.key !== kept.key && places(s));
    expect(clashing.length).toBeGreaterThan(0);
    for (const s of clashing) {
      expect(swapsLegal(gd, build, [kept, s])).toBe(false);
      expect(uniqueClashes(gd, build, [kept], s)).toEqual([kept.key]);
    }
    // every other result fits with the kept swap, as before
    for (const s of again.filter((x) => !clashing.includes(x) && x.key !== kept.key))
      expect(swapsLegal(gd, build, [kept, s]), setOf(s).n).toBe(true);
  }, 60000);

  it('names the swaps the game refuses, whatever order they come in', async () => {
    const build = await dominator();
    const rules = new BuildRules(gd, build);
    /**
     * A one-enhancement swap into the named power's slot.
     *
     * @param name The power's full name.
     * @param set The set's internal name.
     * @param slot The slot's index in the power.
     * @param enh The enhancement placed.
     * @return The swap.
     */
    const swap = (name: string, set: string, slot: number, enh: { boost: number; ioLevel?: number }): Swap => {
      const e = rules.entries().find((x) => x.power.n === name)!;
      return {
        key: e.key,
        power: e.power.id,
        freeLevel: e.level,
        set: gd.boostSets.find((s) => s.n === set)!.id,
        count: 1,
        boosts: [{ slot, enh }],
        before: slotIds(e.slots),
      };
    };
    // two unique enhancements the build holds, each taken out by one swap and put into another power by a second
    const out = swap('Dominator_Control.Symphony_Control.Aria_of_Stasis', 'Annihilation', 0, {
      boost: boost('Crafted_Annihilation_A'),
      ioLevel: 49,
    });
    const into = swap('Dominator_Control.Symphony_Control.Hymn_of_Dissonance', 'Superior_Dominating_Grasp', 3, {
      boost: boost('Superior_Attuned_Superior_Dominating_Grasp_E'),
    });
    const out2 = swap('Dominator_Assault.Dark_Assault.Gloom', 'Winters_Bite', 0, {
      boost: boost('Attuned_Winters_Bite_A'),
    });
    const into2 = swap('Dominator_Assault.Dark_Assault.Dark_Blast', 'Apocalypse', 0, {
      boost: boost('Crafted_Apocalypse_F'),
      ioLevel: 49,
    });
    expect(refusedSwaps(gd, build, [into, out, out2, into2])).toEqual([]);
    expect(refusedSwaps(gd, build, [into2, out2, out, into])).toEqual([]);
    // without the swap that took its enhancement out, only the one that put it in is refused: never a
    // swap that stands on another one still there, wherever it sits in the list
    expect(refusedSwaps(gd, build, [into, out, into2])).toEqual([into2]);
    expect(refusedSwaps(gd, build, [into2, into, out])).toEqual([into2]);
    expect(refusedSwaps(gd, build, [into, out2, into2])).toEqual([into]);
    expect(refusedSwaps(gd, build, [into, into2])).toEqual([into, into2]);
  });
});

describe('finder: swaps into a build', () => {
  it('places every enhancement with one copy of the build, as placing them one at a time would', async () => {
    const build = await dominator();
    const before = JSON.stringify(build);
    const found = findSwaps({ gd, buildStatistics, build, query: query({ tags: ALL_TAGS }) }).swaps.slice(0, 4);
    // one per power, as kept swaps are
    const swaps = found.filter((s, i) => found.findIndex((x) => x.key === s.key) === i);
    expect(swaps.length).toBeGreaterThan(1);
    let one = build;
    for (const s of swaps) for (const p of s.boosts) one = setEnh(one, s.key, p.slot, p.enh, s.freeLevel);
    const all = applySwaps(build, swaps);
    expect(all).toEqual(one);
    expect(all).not.toBe(build);
    expect(JSON.stringify(build)).toBe(before);
    // the new build shares nothing with the swaps it was made from
    const first = swaps[0]!;
    const firstBoost = first.boosts[0]!;
    const placed = new BuildRules(gd, all).entries().find((e) => e.key === first.key)!.slots[firstBoost.slot]!.enh;
    expect(placed).toEqual(firstBoost.enh);
    expect(placed).not.toBe(firstBoost.enh);
    // nothing to place, or nowhere to place it: the build itself comes back, with no state made for the miss
    expect(applySwaps(build, [])).toBe(build);
    expect(setEnhs(build, [{ key: 'pick:9999', slot: 0, enh: firstBoost.enh, freeLevel: 0 }])).toBe(build);
    expect(setEnhs(build, [{ key: 'grant:987654321', slot: 5, enh: firstBoost.enh, freeLevel: 0 }])).toBe(build);
    expect(JSON.stringify(build)).toBe(before);
    // a miss beside a hit: the hit is placed, and the miss leaves no state of its own in the new build
    const hit = { key: first.key, slot: firstBoost.slot, enh: firstBoost.enh, freeLevel: first.freeLevel };
    const mixed = setEnhs(build, [
      hit,
      { key: 'grant:987654321', slot: 5, enh: firstBoost.enh, freeLevel: 0 },
      { key: 'pick:9999', slot: 0, enh: firstBoost.enh, freeLevel: 0 },
    ]);
    expect(mixed).toEqual(setEnhs(build, [hit]));
    expect(mixed).not.toBe(build);
    expect(Object.keys(mixed.granted)).toEqual(Object.keys(build.granted));
  });

  it("puts a refused pair's next count back at its place in the ranking", () => {
    // highest score first, then by name
    const byRank = (a: { score: number; name: string }, b: { score: number; name: string }) =>
      b.score - a.score || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    // an item to rank
    const item = (score: number, name: string) => ({ score, name });
    const list = [item(9, 'a'), item(7, 'b'), item(5, 'c'), item(5, 'd'), item(2, 'e')];
    // past what ranks before it, past its equals, before what ranks after it
    expect(insertRanked(list, 0, item(5, 'cc'), byRank)).toBe(3);
    expect(list.map((x) => x.name)).toEqual(['a', 'b', 'c', 'cc', 'd', 'e']);
    // never at or before the item being worked on, even when it would rank before it
    expect(insertRanked(list, 2, item(8, 'x'), byRank)).toBe(3);
    expect(list.map((x) => x.name)).toEqual(['a', 'b', 'c', 'x', 'cc', 'd', 'e']);
    // last when nothing ranks after it, and into an empty tail
    expect(insertRanked(list, 3, item(1, 'z'), byRank)).toBe(list.length - 1);
    const one = [item(4, 'only')];
    expect(insertRanked(one, 0, item(3, 'next'), byRank)).toBe(1);
    expect(one.map((x) => x.name)).toEqual(['only', 'next']);
  });

  it('takes a totals state only for the level and combat state it was made for', async () => {
    const build = await dominator();
    const rules = new BuildRules(gd, build);
    const at50 = computeTotals(gd, rules, build, 49);
    expect(computeTotals(gd, rules, build, 49, false, totalsState(gd, rules, build, 49))).toEqual(at50);
    // one made for another level is passed over, not mixed in
    expect(computeTotals(gd, rules, build, 49, false, totalsState(gd, rules, build, 19))).toEqual(at50);
    // and one made for another combat state (the set finder's own counts travel speed and stealth)
    const travel = computeTotals(gd, rules, build, 49, 'travel');
    expect(computeTotals(gd, rules, build, 49, 'travel', totalsState(gd, rules, build, 49, 'travel'))).toEqual(travel);
    expect(computeTotals(gd, rules, build, 49, 'travel', totalsState(gd, rules, build, 49))).toEqual(travel);
    expect(computeTotals(gd, rules, build, 49, false, totalsState(gd, rules, build, 49, 'travel'))).toEqual(at50);
    // and one made for another build
    const other = corruptor();
    expect(computeTotals(gd, rules, build, 49, false, totalsState(gd, new BuildRules(gd, other), other, 49))).toEqual(
      at50,
    );
  });

  it('never searches on from a kept swap whose enhancements the game data lacks', async () => {
    const build = await dominator();
    const real = findSwaps({ gd, buildStatistics, build, query: query({}) }).swaps[0]!;
    const bad: Swap = { ...real, boosts: real.boosts.map((p) => ({ ...p, enh: { boost: -5 } })) };
    const res = findSwaps({ gd, buildStatistics, build, kept: [bad], query: query({}) });
    expect(res.stale).toEqual([bad.key]);
    expect(res.swaps.length).toBeGreaterThan(0);
  });
});

describe('finder: gains and losses', () => {
  it('lists what the full totals and the changed power gain and lose', () => {
    const build = brute();
    const rules = new BuildRules(gd, build);
    const flames = rules.entries().find((e) => e.power.n === 'Brute_Defense.Fiery_Aura.Healing_Flames')!;
    // four Miracle pieces over its heal and recharge enhancements: recovery, max HP and a healing bonus
    const after = applySwap(build, {
      key: flames.key,
      power: flames.power.id,
      freeLevel: flames.level,
      set: gd.boostSets.find((s) => s.n === 'Miracle')!.id,
      count: 4,
      boosts: ['A', 'B', 'C', 'D'].map((l, slot) => ({
        slot,
        enh: { boost: boost(`Crafted_Miracle_${l}`), ioLevel: 39 },
      })),
      before: slotIds(flames.slots),
    });
    const d = buildDiff(gd, rules, after);
    const totalsBefore = computeTotals(gd, rules, build);
    const totalsAfter = computeTotals(gd, rules.reslotted(after), after);
    const rows = [...d.gains, ...d.losses];
    for (const r of rows) expect(r.before).not.toBeCloseTo(r.after, 9);
    // a plain line is the totals' capped value on each side
    const plain = rows.filter((r) => /^(res|mezres|def|dmg)\./.test(r.key) || r.key === 'rech');
    expect(plain.length).toBeGreaterThan(0);
    for (const r of plain)
      expect([r.before, r.after]).toEqual([
        totalsBefore.lines.get(r.key)?.capped ?? 0,
        totalsAfter.lines.get(r.key)?.capped ?? 0,
      ]);
    // max HP is the figure the totals panel shows, not the line's added hit points
    expect(totalsAfter.hpMax).not.toBe(totalsBefore.hpMax);
    expect(rows.find((r) => r.key === 'hp')).toMatchObject({ before: totalsBefore.hpMax, after: totalsAfter.hpMax });
    expect(d.powers).toHaveLength(1);
    expect(d.powers[0]!.key).toBe(flames.key);
    const own = [...d.powers[0]!.gains, ...d.powers[0]!.losses];
    expect(own.map((r) => r.key)).toEqual(expect.arrayContaining(['heal', 'recharge']));
    const recharge = own.find((r) => r.key === 'recharge')!;
    expect(recharge.lowerIsBetter).toBe(true);
    expect(d.powers[0]!.gains.includes(recharge)).toBe(recharge.after < recharge.before);
    // nothing changed: nothing listed
    expect(buildDiff(gd, rules, build)).toEqual({ gains: [], losses: [], powers: [] });
  });
});

describe('finder: the lines a search names', () => {
  it('names the stats a priority is chiefly made of, and the wanted and preferred bonuses', () => {
    const q = query({
      goals: [
        { goal: 'aoeDamage', importance: 'medium' },
        { goal: 'defense', importance: 'high' },
      ],
    });
    // each line names the row of the priority it belongs to
    expect(namesLine(gd, q, 'def.03')).toBe(1);
    expect(namesLine(gd, q, 'dmg.00')).toBe(0);
    // Area damage counts recharge and accuracy at half: not what it is chiefly made of
    expect(namesLine(gd, q, 'rech')).toBeNull();
    expect(namesLine(gd, q, 'acc')).toBeNull();
    expect(namesLine(gd, q, 'res.00')).toBeNull();
    expect(namesLine(gd, query({ goals: [], main: { lineKey: 'rech', depth: 'any' } }), 'rech')).toBe(NAMED_BONUS);
    expect(namesLine(gd, query({ goals: [], extra: ['recov'] }), 'recov')).toBe(NAMED_BONUS);
    // a priority names a line before a bonus does; an emptied row keeps the rows below in place
    const both = query({ goals: [{ importance: 'low' }, { goal: 'defense', importance: 'low' }], extra: ['def.03'] });
    expect(namesLine(gd, both, 'def.03')).toBe(1);
    // a goal made of equal parts names every one of them
    const moving = query({ goals: [{ goal: 'movement', importance: 'low' }] });
    for (const key of ['run', 'fly', 'jumpspd', 'jumph']) expect(namesLine(gd, moving, key)).toBe(0);
  });
});
