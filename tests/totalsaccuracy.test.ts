/**
 * Totals count only what lands on the character while its powers run: no effect meant for
 * teammates or foes (SecondaryTargetsOnly groups), no burst a toggle gives when it is switched off
 * (OnDeactivate / OnExpire), and toggle costs that use the character's whole End Discount.
 */
import { describe, expect, it } from 'vitest';
import { newBuild, type Build } from '../src/engine/build.ts';
import { powerStrength } from '../src/engine/enhance.ts';
import { BuildRules } from '../src/engine/rules.ts';
import { computeTotals } from '../src/engine/totals.ts';
import { loadData, pid, sid } from './helpers/data.ts';

const gd = loadData();
const P = gd.core.schedule.power;

/** A new level-50 build of an archetype and its two sets. */
function makeBuild(classKey: string, primary: string, secondary: string): Build {
  return newBuild({
    dataVersion: gd.core.manifest.dataVersion,
    at: gd.archetypeByName.get(classKey)!.id,
    origin: gd.core.origins[0]!.id,
    alignment: 'Hero',
    primary: sid(gd, primary),
    secondary: sid(gd, secondary),
    pickCount: P.length,
  });
}

/** Put a power in pick i with the given enhancements (level 50 IOs), one slot each. */
function put(build: Build, i: number, power: string, boostNames: string[] = []): void {
  const slots = (boostNames.length ? boostNames : ['']).map((e) => ({
    level: P[i]!,
    enh: e ? { boost: pid(gd, e), ioLevel: 49 } : undefined,
  }));
  build.picks[i] = { power: pid(gd, power), level: P[i]!, slots };
}

// The build's totals at level 50.
const totalsOf = (build: Build) => computeTotals(gd, new BuildRules(gd, build), build);
// The names of the sources on one totals line of a build, none when it has no such line.
const sourcesOf = (build: Build, key: string) =>
  totalsOf(build)
    .lines.get(key)
    ?.sources.map((s) => s.name) ?? [];

describe('only what lands on the character', () => {
  it("doesn't give the caster Group Fly's lift for teammates", () => {
    const fly = makeBuild('class_blaster', 'Blaster_Ranged.Fire_Blast', 'Blaster_Support.Fire_Manipulation');
    put(fly, 3, 'Pool.Flight.Fly');
    const both = makeBuild('class_blaster', 'Blaster_Ranged.Fire_Blast', 'Blaster_Support.Fire_Manipulation');
    put(both, 3, 'Pool.Flight.Fly');
    put(both, 4, 'Pool.Flight.Group_Fly');
    expect(sourcesOf(both, 'fly')).not.toContain('Group Fly');
    expect(totalsOf(both).speeds.fly).toBeCloseTo(totalsOf(fly).speeds.fly, 9);
  });

  it("leaves out Reaction Time's slow on foes and the burst it gives when switched off", () => {
    const build = makeBuild('class_blaster', 'Blaster_Ranged.Fire_Blast', 'Blaster_Support.Martial_Manipulation');
    put(build, 3, 'Blaster_Support.Martial_Manipulation.Reaction_Time');
    for (const key of ['rech', 'run', 'max.run']) expect(sourcesOf(build, key), key).not.toContain('Reaction Time');
  });
});

describe('toggle endurance use', () => {
  it("divides a toggle's cost by the character's End Discount plus its own slotted End Reduction", () => {
    const build = makeBuild('class_tanker', 'Tanker_Melee.Super_Strength', 'Tanker_Defense.Invulnerability');
    // The Crafted Unbreakable Guard piece with a letter (A to E), by its internal name.
    const ug = (l: string) => `Boosts.Crafted_Unbreakable_Guard_${l}.Crafted_Unbreakable_Guard_${l}`;
    put(build, 0, 'Tanker_Defense.Invulnerability.Temp_Invulnerability', ['A', 'B', 'C', 'D', 'E'].map(ug));
    const totals = totalsOf(build);
    const power = gd.power(pid(gd, 'Tanker_Defense.Invulnerability.Temp_Invulnerability'));
    const slotted =
      powerStrength(
        gd,
        gd.archetype(build.at),
        power,
        build.picks[0]!.slots.map((s) => s.enh),
        49,
      ).post.get(gd.attribByName.get('EnduranceDiscount')!) ?? 0;
    const global = totals.lines.get('endrdx')?.value ?? 0;
    expect(global).toBeGreaterThan(0); // Unbreakable Guard's (5) bonus
    expect(slotted).toBeGreaterThan(0);
    expect(totals.enduranceUsePerSecond).toBeCloseTo(power.end! / power.ap! / (1 + global + slotted), 9);
  });
});
