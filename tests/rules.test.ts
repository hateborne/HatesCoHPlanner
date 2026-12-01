import { describe, expect, it } from 'vitest';
import { newBuild, type Build } from '../src/engine/build.ts';
import { evalRequirement, type EvalContext } from '../src/engine/requirement.ts';
import { BuildRules } from '../src/engine/rules.ts';
import { levelSteps } from '../src/engine/schedule.ts';
import { loadData, pid, sid } from './helpers/data.ts';

const gd = loadData();

/**
 * A new Hero Blaster build (Fire Blast, Fire Manipulation) with no picks.
 *
 * @return The build.
 */
function blaster(): Build {
  const at = gd.archetypeByName.get('class_blaster')!;
  return newBuild({
    dataVersion: gd.core.manifest.dataVersion,
    at: at.id,
    origin: gd.core.origins[0]!.id,
    alignment: 'Hero',
    primary: sid(gd, 'Blaster_Ranged.Fire_Blast'),
    secondary: sid(gd, 'Blaster_Support.Fire_Manipulation'),
    pickCount: gd.core.schedule.power.length,
  });
}

/**
 * Puts a power in a pick, at the level the schedule grants that pick, with no slots.
 *
 * @param build The build to change.
 * @param i The pick's index.
 * @param name The power's internal name.
 */
function choosePower(build: Build, i: number, name: string): void {
  build.picks[i] = { power: pid(gd, name), level: gd.core.schedule.power[i]!, slots: [] };
}

describe('schedule', () => {
  it('grants 24 picks and 67 slots', () => {
    expect(gd.core.schedule.power).toHaveLength(24);
    expect(gd.core.schedule.slot).toHaveLength(67);
    const steps = levelSteps(gd.core);
    expect(steps[0]).toEqual({ level: 0, picks: [0, 1], slots: 0 });
    expect(steps.find((s) => s.level === 2)?.slots).toBe(2);
    expect(steps.find((s) => s.level === 49)?.slots).toBe(3);
  });
});

describe('requires evaluator', () => {
  // A requirement context for a level 10 character of an archetype that owns the given powers (lower case).
  const ctx = (owned: string[], classKey = 'Class_Blaster'): EvalContext => ({
    ownsPower: (fullName) => owned.includes(fullName.toLowerCase()),
    ownsSet: () => false,
    prop: (propName) => (propName === 'archetype' ? classKey : propName === 'level' ? 10 : 0),
  });
  it('treats bare power names as ownership', () => {
    expect(evalRequirement(['pool.flight.fly'], ctx(['pool.flight.fly']))).toBe(true);
    expect(evalRequirement(['pool.flight.fly'], ctx([]))).toBe(false);
  });
  it('handles 2-of-3 pool prerequisites', () => {
    const requirement = ['A', 'B', '&&', 'A', 'C', '&&', '||', 'B', 'C', '&&', '||'];
    expect(evalRequirement(requirement, ctx(['a', 'c']))).toBe(true);
    expect(evalRequirement(requirement, ctx(['a']))).toBe(false);
  });
  it('compares archetype strings case-insensitively', () => {
    const requirement = ['$archetype', '@Class_Blaster', '=='];
    expect(evalRequirement(requirement, ctx([], 'class_blaster'))).toBe(true);
    expect(evalRequirement(requirement, ctx([], 'Class_Tanker'))).toBe(false);
  });
  it('rejects account-gated and disabled powers', () => {
    expect(evalRequirement(['0'], ctx([]))).toBe(false);
    expect(evalRequirement(['Preorder:Generic', 'auth>', 'VetSprints', 'Owned?', '||'], ctx([]))).toBe(false);
  });
});

describe('power picks', () => {
  it('locks columns for the two level 1 picks', () => {
    const rules = new BuildRules(gd, blaster());
    const flares = rules.powerOption(pid(gd, 'Blaster_Ranged.Fire_Blast.Flares'), 0);
    const ring = rules.powerOption(pid(gd, 'Blaster_Support.Fire_Manipulation.Ring_of_Fire'), 0);
    expect(flares.state).toBe('available');
    expect(ring.state).toBe('unavailable');
    const build = blaster();
    choosePower(build, 0, 'Blaster_Ranged.Fire_Blast.Flares');
    const rulesAfter = new BuildRules(gd, build);
    expect(rulesAfter.powerOption(pid(gd, 'Blaster_Support.Fire_Manipulation.Ring_of_Fire'), 1).state).toBe(
      'available',
    );
    expect(rulesAfter.powerOption(pid(gd, 'Blaster_Ranged.Fire_Blast.Fire_Blast'), 1).state).toBe('unavailable');
  });

  it('gates powers by their available level', () => {
    const build = blaster();
    choosePower(build, 0, 'Blaster_Ranged.Fire_Blast.Flares');
    choosePower(build, 1, 'Blaster_Support.Fire_Manipulation.Ring_of_Fire');
    const rules = new BuildRules(gd, build);
    // pick 2 is character level 2: Fire Ball (level 2) yes, Blaze (level 18) no
    expect(rules.powerOption(pid(gd, 'Blaster_Ranged.Fire_Blast.Fire_Ball'), 2).state).toBe('available');
    expect(rules.powerOption(pid(gd, 'Blaster_Ranged.Fire_Blast.Blaze'), 2).state).toBe('unavailable');
  });

  it('opens pools at level 4 and enforces pool prerequisites', () => {
    const build = blaster();
    choosePower(build, 0, 'Blaster_Ranged.Fire_Blast.Flares');
    choosePower(build, 1, 'Blaster_Support.Fire_Manipulation.Ring_of_Fire');
    choosePower(build, 2, 'Blaster_Ranged.Fire_Blast.Fire_Ball');
    const rules = new BuildRules(gd, build);
    expect(rules.canAddNewSet('pool', 2)).toBe(false); // level 2
    expect(rules.canAddNewSet('pool', 3)).toBe(true); // level 4
    expect(rules.powerOption(pid(gd, 'Pool.Flight.Fly'), 3).state).toBe('available');
    choosePower(build, 3, 'Pool.Flight.Fly');
    choosePower(build, 4, 'Pool.Flight.Combat_Flight');
    const rulesAfter = new BuildRules(gd, build);
    // Group Fly needs 2 of the first 3 and level 14 (pick 7 = level 12, pick 8 = level 14)
    expect(rulesAfter.powerOption(pid(gd, 'Pool.Flight.Group_Fly'), 7).state).toBe('unavailable');
    expect(rulesAfter.powerOption(pid(gd, 'Pool.Flight.Group_Fly'), 8).state).toBe('available');
    const one = blaster();
    choosePower(one, 0, 'Blaster_Ranged.Fire_Blast.Flares');
    choosePower(one, 1, 'Blaster_Support.Fire_Manipulation.Ring_of_Fire');
    choosePower(one, 3, 'Pool.Flight.Fly');
    expect(new BuildRules(gd, one).powerOption(pid(gd, 'Pool.Flight.Group_Fly'), 8).state).toBe('unavailable');
  });

  it('limits pools to four', () => {
    const build = blaster();
    choosePower(build, 0, 'Blaster_Ranged.Fire_Blast.Flares');
    choosePower(build, 1, 'Blaster_Support.Fire_Manipulation.Ring_of_Fire');
    choosePower(build, 3, 'Pool.Flight.Combat_Flight');
    choosePower(build, 4, 'Pool.Speed.Hasten');
    choosePower(build, 5, 'Pool.Leaping.Combat_Jumping');
    choosePower(build, 6, 'Pool.Fighting.Boxing');
    const rules = new BuildRules(gd, build);
    expect(rules.canAddNewSet('pool', 7)).toBe(false);
    expect(rules.powerOption(pid(gd, 'Pool.Leadership.Defense'), 7).state).toBe('unavailable');
    // a power from an already-owned pool is still fine
    expect(rules.powerOption(pid(gd, 'Pool.Fighting.Kick'), 7).state).toBe('available');
  });

  it('grants Fitness, inherents and Afterburner automatically', () => {
    const build = blaster();
    choosePower(build, 0, 'Blaster_Ranged.Fire_Blast.Flares');
    choosePower(build, 1, 'Blaster_Support.Fire_Manipulation.Ring_of_Fire');
    choosePower(build, 3, 'Pool.Flight.Fly');
    const g = new BuildRules(gd, build).granted();
    expect(g.get(pid(gd, 'Inherent.Fitness.Stamina'))).toBe(0);
    expect(g.get(pid(gd, 'Inherent.Inherent.Brawl'))).toBe(0);
    expect(g.get(pid(gd, 'Pool.Flight.Fly_Boost'))).toBe(3);
    const names = [...g.keys()].map((id) => gd.power(id).n);
    expect(names.some((n) => /Defiance/i.test(n))).toBe(true);
    expect(names.some((n) => /Containment|Gauntlet|Fury/i.test(n))).toBe(false);
  });

  it('offers only the archetype epic pools from level 35', () => {
    const build = blaster();
    const rules = new BuildRules(gd, build);
    const at35 = gd.core.schedule.power.indexOf(34);
    expect(rules.canAddNewSet('epic', at35 - 1)).toBe(false);
    const choices = rules.newSetChoices('epic', at35).map((c) => c.powerSet.n);
    expect(choices).toContain('Epic.Munitions_Mastery');
    expect(choices).not.toContain('Epic.Dark_Mastery');
  });

  it('lists VEAT branches in their columns, greyed until level 24', () => {
    const at = gd.archetypeByName.get('class_arachnos_soldier')!;
    const build = newBuild({
      dataVersion: '',
      at: at.id,
      origin: gd.core.origins[0]!.id,
      alignment: 'Villain',
      primary: sid(gd, 'Arachnos_Soldiers.Arachnos_Soldier'),
      secondary: sid(gd, 'Training_Gadgets.Training_and_Gadgets'),
      pickCount: 24,
      respecTo: 22, // a respec to 23: below 24, so the branches keep to their own level
    });
    const rules = new BuildRules(gd, build);
    // Like the client, the branch sets are listed in their category's column (in data order,
    // after the main set) but every power stays unavailable until level 24.
    const avail = (pickIndex: number, fullName: string) =>
      rules
        .setOptions(pickIndex)
        .find((s) => s.powerSet.n === fullName)!
        .powers.filter((p) => p.state === 'available').length;
    const before = rules.setOptions(12);
    expect(before.filter((s) => s.column === 0).map((s) => s.powerSet.n)).toEqual([
      'Arachnos_Soldiers.Arachnos_Soldier',
      'Arachnos_Soldiers.Bane_Spider_Soldier',
      'Arachnos_Soldiers.Crab_Spider_Soldier',
    ]);
    expect(before.filter((s) => s.column === 1).map((s) => s.powerSet.n)).toEqual([
      'Training_Gadgets.Training_and_Gadgets',
      'Training_Gadgets.Crab_Spider_Training',
      'Training_Gadgets.Bane_Spider_Training',
    ]);
    expect(avail(12, 'Arachnos_Soldiers.Bane_Spider_Soldier')).toBe(0);
    const level24 = gd.core.schedule.power.indexOf(23);
    expect(avail(level24, 'Arachnos_Soldiers.Bane_Spider_Soldier')).toBeGreaterThan(0);
    expect(avail(level24, 'Arachnos_Soldiers.Crab_Spider_Soldier')).toBeGreaterThan(0);
  });
});

describe('slots', () => {
  it('gives a free slot and enforces per-level capacity', () => {
    const build = blaster();
    choosePower(build, 0, 'Blaster_Ranged.Fire_Blast.Flares');
    choosePower(build, 1, 'Blaster_Support.Fire_Manipulation.Ring_of_Fire');
    const rules = new BuildRules(gd, build);
    const flares = rules.entries().find((e) => e.key === 'pick:0')!;
    expect(flares.slots).toHaveLength(1);
    expect(rules.slotsGranted(2)).toBe(2);
    expect(rules.slotBlock(flares, 2)).toBeNull();
    build.picks[0]!.slots = [{ level: 0 }, { level: 2 }, { level: 2 }];
    const rulesAfter = new BuildRules(gd, build);
    const ring = rulesAfter.entries().find((e) => e.key === 'pick:1')!;
    expect(rulesAfter.slotBlock(ring, 2)).toBe('No Slots');
    expect(rulesAfter.issues()).toEqual([]);
  });
});
