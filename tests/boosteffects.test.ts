/**
 * A slotted piece's own effects (Miracle's +Recovery, Kismet's +ToHit, the travel sets' stealth)
 * count in the totals while the power holding it runs and the piece works at the level
 * (character_AccrueBoosts bBonusAttributes; character_ApplyPower attaches the non-boost templates).
 */
import { describe, expect, it, vi } from 'vitest';
import type { GameData } from '../src/data/gamedata.ts';
import type { Power } from '../src/data/types.ts';
import { newBuild, type Build, type SlottedEnh } from '../src/engine/build.ts';
import { boostAttribMods } from '../src/engine/enhance.ts';
import { BuildRules } from '../src/engine/rules.ts';
import { computeTotals } from '../src/engine/totals.ts';
import { loadData, loadVersionIndex, pid, sid } from './helpers/data.ts';

vi.setConfig({ testTimeout: 30_000 }); // one test per published version tries every piece with a self effect: ~3 s

const gd = loadData();
const P = gd.core.schedule.power;

/** A new level-50 Fire/Fire Blaster of a data version. */
function blaster(serverGd: GameData = gd): Build {
  return newBuild({
    dataVersion: serverGd.core.manifest.dataVersion,
    at: serverGd.archetypeByName.get('class_blaster')!.id,
    origin: serverGd.core.origins[0]!.id,
    alignment: 'Hero',
    primary: sid(serverGd, 'Blaster_Ranged.Fire_Blast'),
    secondary: sid(serverGd, 'Blaster_Support.Fire_Manipulation'),
    pickCount: serverGd.core.schedule.power.length,
  });
}
/** A piece by its short name ("Crafted_Miracle_F"). */
const makeInventionEnh = (short: string, ioLevel = 49): SlottedEnh => ({
  boost: pid(gd, `Boosts.${short}.${short}`),
  ioLevel,
});
/** Put a power in pick i with pieces in its slots. */
function put(build: Build, i: number, power: string, enhs: SlottedEnh[], on?: boolean): void {
  build.picks[i] = { power: pid(gd, power), level: P[i]!, slots: enhs.map((enh) => ({ level: P[i]!, enh })), on };
}
/** Put pieces in Health (granted at level 1). */
function inHealth(build: Build, enhs: SlottedEnh[]): void {
  build.granted[pid(gd, 'Inherent.Fitness.Health')] = { slots: enhs.map((enh) => ({ level: 0, enh })) };
}
// the totals of a build on the given game data
const totalsOf = (build: Build, serverGd: GameData = gd) =>
  computeTotals(serverGd, new BuildRules(serverGd, build), build);
/** @return The named sources of a totals line. */
const from = (build: Build, key: string, name: string) =>
  totalsOf(build)
    .lines.get(key)
    ?.sources.filter((s) => s.name === name) ?? [];

describe("a slotted piece's own effects count in the totals", () => {
  it('Miracle: +Recovery in Health adds 15% recovery', () => {
    const build = blaster();
    inHealth(build, [makeInventionEnh('Crafted_Miracle_F')]);
    expect(from(build, 'recov', 'Miracle: +Recovery').map((s) => s.value)).toEqual([0.15]);
  });

  it("Numina's Convalescence adds 20% regeneration and 10% recovery", () => {
    const build = blaster();
    inHealth(build, [makeInventionEnh('Crafted_Numinas_Convalesence_F')]);
    const name = "Numina's Convalescence: Regeneration/Recovery";
    expect(from(build, 'regen', name).map((s) => s.value)).toEqual([0.2]);
    expect(from(build, 'recov', name).map((s) => s.value)).toEqual([0.1]);
  });

  it('Kismet: +ToHit counts while its toggle runs, not when it is switched off', () => {
    const build = blaster();
    put(build, 3, 'Pool.Leaping.Combat_Jumping', [makeInventionEnh('Crafted_Kismet_E', 29)]);
    expect(from(build, 'tohit', 'Kismet: +ToHit').map((s) => s.value)).toEqual([0.06]);
    put(build, 3, 'Pool.Leaping.Combat_Jumping', [makeInventionEnh('Crafted_Kismet_E', 29)], /*on=*/ false);
    expect(from(build, 'tohit', 'Kismet: +ToHit')).toEqual([]);
  });

  it('one piece in two running powers counts once (Replace stacking)', () => {
    const build = blaster();
    put(build, 3, 'Pool.Leaping.Combat_Jumping', [makeInventionEnh('Attuned_Kismet_E')]);
    put(build, 4, 'Pool.Flight.Combat_Flight', [makeInventionEnh('Attuned_Kismet_E')]);
    expect(totalsOf(build).lines.get('tohit')?.value).toBeCloseTo(0.06, 6);
  });

  it('keeps working when exemplared below the piece: the test is at the real level', () => {
    // character_AccrueBoosts tests boost_Effectiveness at character_CalcExperienceLevel
    const build = blaster();
    build.exemplar = 9;
    inHealth(build, [makeInventionEnh('Crafted_Miracle_F')]);
    expect(from(build, 'recov', 'Miracle: +Recovery').map((s) => s.value)).toEqual([0.15]);
  });

  it('a build stopped below the piece does not get it; an attuned one works from its MinSlotLevel', () => {
    const build = blaster();
    build.endLevel = 19;
    inHealth(build, [makeInventionEnh('Crafted_Miracle_F')]);
    expect(from(build, 'recov', 'Miracle: +Recovery')).toEqual([]);
    // attuned: from its MinSlotLevel (level 17) up
    inHealth(build, [makeInventionEnh('Attuned_Miracle_F')]);
    expect(from(build, 'recov', 'Miracle: +Recovery').map((s) => s.value)).toEqual([0.15]);
  });

  it("Luck of the Gambler's Null help-text carrier adds nothing on its own: 7.5% recharge, once", () => {
    const build = blaster();
    put(build, 3, 'Pool.Leaping.Combat_Jumping', [makeInventionEnh('Crafted_Luck_of_the_Gambler_F')]);
    const totals = totalsOf(build);
    expect(totals.lines.get('rech')?.value).toBeCloseTo(0.075, 6);
    expect([...totals.lines.keys()].filter((k) => k.includes('Null'))).toEqual([]);
  });
});

/** @return Whether a piece has any self-targeted mod besides its enhancement values. */
function hasOwnEffect(serverGd: GameData, boost: Power): boolean {
  const enhancing = new Set(boostAttribMods(boost));
  // whether any effect, or any effect nested under one, has a caster-targeted mod of its own
  const walk = (effects: Power['eff']): boolean =>
    (effects ?? []).some(
      (effect) =>
        (effect.m ?? []).some(
          (m) => m.tg === 'Caster' && !enhancing.has(m) && !m.a.every((a) => serverGd.attribName.get(a) === 'Null'),
        ) || walk(effect.sub),
    );
  return walk(boost.eff);
}

// every published version: each piece with a self effect, alone in a running power that takes it
for (const { id } of loadVersionIndex().versions) {
  it(`only the always-on unique pieces add their own effects (${id})`, () => {
    const serverGd = loadData(id);
    // the set family of a boost's full name, without its Crafted/Attuned/Superior prefix
    const family = (fullName: string) =>
      fullName.split('.')[1]!.replace(/^(Crafted|Attuned|Superior_Attuned|Superior)_/, '');
    // out of combat, and in combat (a fight stops the travel pieces' stealth)
    const added = new Set<string>();
    const inCombat = new Set<string>();
    for (const boostSet of serverGd.boostSets) {
      const powerId = boostSet.elig[0];
      if (powerId === undefined) continue;
      for (const boost of boostSet.slots
        .flat()
        .map((x) => serverGd.power(x))
        .filter((x) => hasOwnEffect(serverGd, x))) {
        const build = blaster(serverGd);
        build.picks[3] = {
          power: powerId,
          level: serverGd.core.schedule.power[3]!,
          slots: [{ level: serverGd.core.schedule.power[3]!, enh: { boost: boost.id, ioLevel: 49 } }],
          on: true,
        };
        for (const out of [true, false]) {
          const totals = computeTotals(serverGd, new BuildRules(serverGd, build), build, 49, out);
          expect(
            [...totals.lines.keys()].filter((k) => k.includes('Null')),
            boost.n,
          ).toEqual([]);
          if ([...totals.lines.values()].some((l) => l.sources.some((s) => s.name === boost.dn)))
            (out ? added : inCombat).add(family(boost.n));
        }
      }
    }
    expect([...inCombat].sort()).toEqual([
      'Impervious_Skin_E',
      'Kismet_E',
      'Launch_D',
      'Miracle_F',
      'Numinas_Convalesence_F',
      'Regenerative_Tissue_E',
      'Thrust_D',
      'Warp_D',
    ]);
    // chance procs, PPM procs, proc-chance changes and granted powers add nothing here
    expect([...added].sort()).toEqual([
      'Celerity_C',
      'Freebird_C',
      'Impervious_Skin_E',
      'Kismet_E',
      'Launch_D',
      'Miracle_F',
      'Numinas_Convalesence_F',
      'Regenerative_Tissue_E',
      'Thrust_D',
      'TimeSpace_Manipulation_C',
      'Unbounded_Leap_C',
      'Warp_D',
    ]);
  });
}
