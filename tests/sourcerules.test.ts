/**
 * Rules ported from the game engine, pinned with values worked out by hand from the engine's
 * formulas on the committed data. CI can't see the engine source, so each test names the source
 * function its numbers come from, and the comments show the arithmetic.
 */
import { describe, expect, it } from 'vitest';
import { GameData } from '../src/data/gamedata.ts';
import { newBuild, type Build, type SlottedEnh } from '../src/engine/build.ts';
import {
  defaultLevel,
  effectiveness,
  enhLevelLabel,
  enhValues,
  enhLevelRange,
  powerStrength,
} from '../src/engine/enhance.ts';
import { evalRequirement, type EvalContext } from '../src/engine/requirement.ts';
import { BuildRules, startingSets } from '../src/engine/rules.ts';
import { earnedBonuses } from '../src/engine/boostsetbonus.ts';
import { computeTotals } from '../src/engine/totals.ts';
import { loadData, pid, sid } from './helpers/data.ts';

const gd = loadData();
const P = gd.core.schedule.power;
const FT = 21; // ft/s per 1.0 of speed

/** A new level-50 build of an archetype with the given primary and secondary. */
function makeBuild(classKey: string, primary: string, secondary: string): Build {
  return newBuild({
    dataVersion: gd.core.manifest.dataVersion,
    at: gd.archetypeByName.get(classKey.toLowerCase())!.id,
    origin: gd.core.origins[0]!.id,
    alignment: 'Hero',
    primary: sid(gd, primary),
    secondary: sid(gd, secondary),
    pickCount: P.length,
  });
}
// A new level-50 Blaster build (Fire Blast, Fire Manipulation) with no picks.
const blaster = () => makeBuild('Class_Blaster', 'Blaster_Ranged.Fire_Blast', 'Blaster_Support.Fire_Manipulation');

/** Put a power in pick i, its pieces in its free slot and slots gained at its own level. */
function put(build: Build, i: number, power: string, enhs: SlottedEnh[] = [], on?: boolean): void {
  build.picks[i] = { power: pid(gd, power), level: P[i]!, slots: enhs.map((enh) => ({ level: P[i]!, enh })), on };
}
/** A set piece or IO by its short name ("Crafted_Luck_of_the_Gambler_A"), at level 50 when it has levels. */
const makeInventionEnh = (short: string): SlottedEnh => ({ boost: pid(gd, `Boosts.${short}.${short}`), ioLevel: 49 });
// The build's totals at level 50.
const totalsOf = (build: Build) => computeTotals(gd, new BuildRules(gd, build), build);
// out of combat: a travel power's speed stops for a moment after each attack (src/engine/combat.ts)
const moving = (build: Build) => computeTotals(gd, new BuildRules(gd, build), build, 49, /*outOfCombat=*/ true);
// The build's rule issues that sit on a slot.
const boostIssues = (build: Build) => new BuildRules(gd, build).issues().filter((x) => x.slot !== undefined);

describe('current values are the class base x (1 + mods), capped (character_attribs.c CalcCur; character_mods.c ClampMax, ClampCur)', () => {
  it("multiplies Fly's class base of 1.5: 86.5 ft/s at 50 (adding gave 68.2)", () => {
    const build = blaster();
    put(build, 3, 'Pool.Flight.Fly');
    // Fly: Melee_SpeedFlying 1.365 x 1.1788 = +1.609062; Swift (Fitness): 1.365 x 0.1 = +0.1365
    // 1.5 x (1 + 1.609062 + 0.1365) = 4.118343, under the cap of 4.095 + 2.0475 (Fly) + 1 (Afterburner)
    const fly = moving(build).speeds.fly;
    expect(fly).toBeCloseTo(4.118343, 6);
    expect(fly * FT).toBeCloseTo(86.485, 3);
  });

  it("raises the run cap with Super Speed's Maximum mod, never past the class MaxMax", () => {
    const build = blaster();
    put(build, 3, 'Pool.Speed.Super_Speed');
    // Super Speed: Melee_SpeedRunning 3.5 x 1; Swift: 3.5 x 0.1. 1 x (1 + 3.5 + 0.35) = 4.85
    expect(moving(build).speeds.run).toBeCloseTo(4.85, 6);

    // three level-50 Run IOs: 1 x (1 + 3.5 x (1 + s) + 0.35) is past the class maximum of 6.46,
    // which Super Speed raises by 1.938 to 8.398 (the class MaxMax)
    const run3 = [makeInventionEnh('Crafted_Run'), makeInventionEnh('Crafted_Run'), makeInventionEnh('Crafted_Run')];
    put(build, 3, 'Pool.Speed.Super_Speed', run3);
    const ss = gd.power(pid(gd, 'Pool.Speed.Super_Speed'));
    const s =
      powerStrength(gd, gd.archetype(build.at), ss, run3, 49).post.get(gd.attribByName.get('SpeedRunning')!) ?? 0;
    const run = 1 + 3.5 * (1 + s) + 0.35;
    expect(run).toBeGreaterThan(6.46);
    expect(run).toBeLessThan(8.398);
    expect(moving(build).speeds.run).toBeCloseTo(run, 6);

    // Speed of Sound as well: its own +1.938 would make 10.336, held at the MaxMax of 8.398 (176.4 ft/s)
    put(build, 5, 'Pool.Experimentation.Speed_of_Sound', run3);
    expect(moving(build).speeds.run).toBeCloseTo(8.398, 6);
  });

  it('caps regeneration in absolute units: 0.25 x (1 + 10.65) is under the Scrapper maximum of 7.5', () => {
    const build = makeBuild('Class_Scrapper', 'Scrapper_Melee.Broad_Sword', 'Scrapper_Defense.Regeneration');
    put(build, 0, 'Scrapper_Melee.Broad_Sword.Slash');
    put(build, 1, 'Scrapper_Defense.Regeneration.Fast_Healing');
    put(build, 11, 'Scrapper_Defense.Regeneration.Integration');
    put(build, 14, 'Scrapper_Defense.Regeneration.Instant_Healing', [], /*on=*/ true);
    const totals = totalsOf(build);
    // Instant Healing 6 + 2, Integration 1 + 0.5, Fast Healing 0.75, Health 0.4
    expect(totals.lines.get('regen')!.value).toBeCloseTo(10.65, 6);
    // 0.25 x 11.65 = 2.9125 (of 7.5): / 0.6 x 1338.62 / 100 = 64.98 HP/s. Comparing 1 + 10.65 with
    // 7.5 instead held it at 750%: 41.83 HP/s.
    expect(totals.regenerationPerSecond).toBeCloseTo(64.979, 3);
    expect(totals.regenerationPerSecondRaw).toBeCloseTo(totals.regenerationPerSecond, 9);
  });

  it('gives a fresh level-50 Blaster 7.03 HP/s and 2.08 end/s (Health +40%, Stamina +25%)', () => {
    const totals = totalsOf(blaster());
    expect(totals.hpMax).toBeCloseTo(1204.76, 2);
    expect(totals.regenerationPerSecond).toBeCloseTo(((0.25 * 1.4) / 0.6) * 12.0476, 4); // 7.0278
    expect(totals.recoveryPerSecond).toBeCloseTo(1.25 / 0.6, 4); // 2.0833
  });
});

describe('set bonuses count distinct pieces that work at the level (boostset.c boostset_FindBonuses)', () => {
  // The build's earned Luck of the Gambler set bonuses at a level (0-based).
  const lotgBonuses = (build: Build, level = 49) =>
    earnedBonuses(gd, new BuildRules(gd, build).entries(), level).filter((x) => x.boostSet.n === 'Luck_of_the_Gambler');
  const twoBoostBonus = 'Set_Bonus.Set_Bonus.Improved_Regeneration_4';

  it('counts a crafted and an attuned copy of one piece once', () => {
    const build = blaster();
    put(build, 3, 'Pool.Leaping.Combat_Jumping', [
      makeInventionEnh('Crafted_Luck_of_the_Gambler_A'),
      makeInventionEnh('Attuned_Luck_of_the_Gambler_A'),
    ]);
    const bonuses = lotgBonuses(build);
    expect(bonuses.every((x) => x.slotted === 1)).toBe(true);
    expect(bonuses.some((x) => x.power.n === twoBoostBonus)).toBe(false);
  });

  it('drops crafted pieces too high for an exemplar level; attuned ones always count', () => {
    const build = blaster();
    put(build, 3, 'Pool.Leaping.Combat_Jumping', [
      makeInventionEnh('Crafted_Luck_of_the_Gambler_A'),
      makeInventionEnh('Crafted_Luck_of_the_Gambler_B'),
    ]);
    expect(lotgBonuses(build, 49).some((x) => x.power.n === twoBoostBonus)).toBe(true);
    // a level-50 IO works from level 47 (0-based 46): at 30 neither piece counts
    expect(lotgBonuses(build, 29)).toEqual([]);
    put(build, 3, 'Pool.Leaping.Combat_Jumping', [
      makeInventionEnh('Attuned_Luck_of_the_Gambler_A'),
      makeInventionEnh('Attuned_Luck_of_the_Gambler_B'),
    ]);
    expect(lotgBonuses(build, 29).some((x) => x.power.n === twoBoostBonus)).toBe(true);
  });

  it("leaves out PvP-only bonuses: Gladiator's Armor A-F in Tough earns 7 of its 12", () => {
    const build = blaster();
    put(build, 3, 'Pool.Fighting.Boxing');
    put(
      build,
      5,
      'Pool.Fighting.Tough',
      'ABCDEF'.split('').map((l) => makeInventionEnh(`Crafted_Gladiators_Armor_${l}`)),
    );
    const bonuses = earnedBonuses(gd, new BuildRules(gd, build).entries()).filter(
      (x) => x.boostSet.n === 'Gladiators_Armor',
    );
    expect(bonuses).toHaveLength(7);
    expect(bonuses.some((x) => x.power.n.startsWith('Set_Bonus.PVP_Set_Bonus.'))).toBe(false);
  });
});

describe('enhancement slot rules (boost.c power_ValidBoostSlotRequired; powers.c power_BoostCheckRequires)', () => {
  it('flags one set piece twice in a power (any of its versions)', () => {
    const build = blaster();
    put(build, 3, 'Pool.Leaping.Combat_Jumping', [
      makeInventionEnh('Crafted_Luck_of_the_Gambler_A'),
      makeInventionEnh('Attuned_Luck_of_the_Gambler_A'),
    ]);
    expect(boostIssues(build).map((x) => [x.key, x.slot, x.message])).toEqual([
      ['pick:3', 0, 'Set piece slotted twice'],
      ['pick:3', 1, 'Set piece slotted twice'],
    ]);
  });

  it('flags a unique piece in two powers (BoostsSlotted> counts the whole character)', () => {
    const build = makeBuild('Class_Tanker', 'Tanker_Defense.Invulnerability', 'Tanker_Melee.Super_Strength');
    // Steadfast Protection is made at 10 to 30
    put(build, 0, 'Tanker_Defense.Invulnerability.Resist_Physical_Damage', [
      { ...makeInventionEnh('Crafted_Steadfast_Protection_B'), ioLevel: 29 },
    ]);
    put(build, 1, 'Tanker_Melee.Super_Strength.Jab');
    put(build, 2, 'Tanker_Defense.Invulnerability.Temp_Invulnerability', [
      makeInventionEnh('Attuned_Steadfast_Protection_B'),
    ]);
    // A power's display name by its internal name.
    const displayNameOf = (fullName: string) => gd.power(pid(gd, fullName)).dn;
    expect(boostIssues(build).map((x) => [x.key, x.message])).toEqual([
      ['pick:0', `Unique, also slotted in ${displayNameOf('Tanker_Defense.Invulnerability.Temp_Invulnerability')}`],
      ['pick:2', `Unique, also slotted in ${displayNameOf('Tanker_Defense.Invulnerability.Resist_Physical_Damage')}`],
    ]);
  });

  it('treats the stealth pieces of the travel sets as one unique', () => {
    const build = blaster();
    const sprint = pid(gd, 'Inherent.Inherent.Sprint');
    build.granted[sprint] = { slots: [{ level: 0, enh: makeInventionEnh('Crafted_Celerity_C') }] };
    put(build, 3, 'Pool.Leaping.Combat_Jumping', [makeInventionEnh('Crafted_Unbounded_Leap_C')]);
    expect(boostIssues(build).map((x) => x.message.startsWith('Unique, also slotted in'))).toEqual([true, true]);
  });

  it('asks level 50 of very rare and superior pieces', () => {
    const build = blaster();
    put(build, 0, 'Blaster_Ranged.Fire_Blast.Flares', [makeInventionEnh('Crafted_Apocalypse_A')]);
    expect(boostIssues(build)).toEqual([]);
    expect(boostIssues({ ...build, endLevel: 39 }).map((x) => x.message)).toEqual(['Needs level 50']);
  });

  it('keeps archetype origin pieces to their archetype', () => {
    const build = makeBuild('Class_Corruptor', 'Corruptor_Ranged.Fire_Blast', 'Corruptor_Buff.Kinetics');
    put(build, 0, 'Corruptor_Ranged.Fire_Blast.Flares');
    const rules = new BuildRules(gd, build);
    const flares = rules.entries().find((e) => e.key === 'pick:0')!;
    expect(rules.slotRefusal(flares, 0, gd.power(makeInventionEnh('Attuned_Blasters_Wrath_A').boost))).toBe(
      'Only for Blaster',
    );
  });

  it('allows a piece the game allows, and refuses its second copy elsewhere', () => {
    const build = blaster();
    const sup = makeInventionEnh('Superior_Attuned_Superior_Blasters_Wrath_A');
    put(build, 0, 'Blaster_Ranged.Fire_Blast.Flares', [sup]);
    put(build, 2, 'Blaster_Ranged.Fire_Blast.Fire_Blast');
    const rules = new BuildRules(gd, build);
    expect(boostIssues(build)).toEqual([]);
    const [flares, blast] = ['pick:0', 'pick:2'].map((k) => rules.entries().find((e) => e.key === k)!);
    expect(rules.slotRefusal(flares!, 0, gd.power(sup.boost))).toBeNull();
    expect(rules.slotRefusal(blast!, 0, gd.power(sup.boost))).toBe(`Unique, also slotted in ${flares!.power.dn}`);
  });
});

describe('what a slotted enhancement may be (boost.c power_IsValidBoost, boost_IsBoostable, boost_IsValidToSlotAtLevel)', () => {
  // Combat Jumping takes Defense, Jump and Endurance Reduction; the test builds are Science origin
  const cj = (enhs: SlottedEnh[], endLevel?: number) => {
    const build = blaster();
    put(build, 3, 'Pool.Leaping.Combat_Jumping', enhs);
    return boostIssues({ ...build, endLevel }).map((x) => x.message);
  };
  // A single-origin enhancement by its short name, at a relative level when given.
  const so = (short: string, rel?: number): SlottedEnh => ({ boost: pid(gd, `Boosts.${short}.${short}`), rel });

  it("flags an enhancement the power can't take, and an origin enhancement of another origin", () => {
    expect(cj([makeInventionEnh('Crafted_Damage')])).toEqual(["This power can't take it"]);
    expect(cj([so('Science_Defense_Buff')])).toEqual([]);
    expect(cj([so('Magic_Defense_Buff')])).toEqual(['Not for this origin']);
  });

  it('takes boosters on boostable pieces only, +5 at most (the boosters table has 6 entries)', () => {
    expect(cj([{ ...makeInventionEnh('Crafted_Luck_of_the_Gambler_A'), boosters: 5 }])).toEqual([]);
    expect(cj([{ ...makeInventionEnh('Crafted_Luck_of_the_Gambler_A'), boosters: 6 }])).toEqual([
      'Boosters go from +0 to +5',
    ]);
    expect(cj([{ boost: makeInventionEnh('Attuned_Luck_of_the_Gambler_A').boost, boosters: 2 }])).toEqual([
      'Attuned pieces take no boosters',
    ]);
    expect(cj([{ ...makeInventionEnh('Crafted_Kismet_E'), ioLevel: 29, boosters: 1 }])).toEqual(['Takes no boosters']);
    expect(cj([{ ...so('Science_Defense_Buff'), boosters: 1 }])).toEqual(['Takes no boosters']);
  });

  it('keeps a TO/DO/SO at most 3 levels above the character: 3 combines reach 50+3 (Homecoming client boost_IsValidCombination)', () => {
    expect(cj([so('Science_Defense_Buff', 3), so('Science_Defense_Buff', -3)])).toEqual([]);
    expect(cj([so('Science_Defense_Buff', 4)])).toEqual(['Relative level goes up to +3']);
  });

  it('leaves an outleveled TO/DO/SO unflagged: it stays slotted, gives nothing and its level is red (boost_Effectiveness)', () => {
    const sod = gd.power(so('Science_Defense_Buff').boost);
    expect(cj([so('Science_Defense_Buff', -4), so('Science_Defense_Buff', -8)])).toEqual([]);
    // the BoostEffectivenessBelow table runs 1, 0.9, 0.8, 0.7: nothing from 4 below
    expect(effectiveness(gd, sod, so('Science_Defense_Buff', -3), 49)).toBeCloseTo(0.7, 6);
    expect(effectiveness(gd, sod, so('Science_Defense_Buff', -4), 49)).toBe(0);
    expect(enhLevelLabel(gd, sod, so('Science_Defense_Buff', -8), 49)).toEqual({
      text: '42',
      top: false,
      tone: 'unusable',
    });
  });

  it("keeps an IO to its set's levels (Kismet is made at 10 to 30)", () => {
    expect(cj([{ ...makeInventionEnh('Crafted_Kismet_A'), ioLevel: 29 }])).toEqual([]);
    expect(cj([makeInventionEnh('Crafted_Kismet_A')])).toEqual(['Made at levels 10 to 30']);
  });

  it('flags a common IO at a level the game does not make it at (multiples of 5 only); set pieces take any', () => {
    const build = blaster();
    put(build, 0, 'Blaster_Ranged.Fire_Blast.Flares', [
      { ...makeInventionEnh('Crafted_Damage'), ioLevel: 22 },
      { ...makeInventionEnh('Crafted_Damage'), ioLevel: 24 },
    ]);
    expect(boostIssues(build).map((x) => x.message)).toEqual(['Made only at levels that are multiples of 5']);
    expect(cj([{ ...makeInventionEnh('Crafted_Kismet_A'), ioLevel: 22 }])).toEqual([]);
  });

  it('gives the handed-out pre-order pieces no made level: level 1 as /build_save lists them, usable from 1 (MinSlotLevel 0)', () => {
    const mote = pid(gd, 'Boosts.Generic_Might_of_the_Empire.Generic_Might_of_the_Empire');
    // The slot issues of a Blaster with these enhancements in Flares, planned to stop at an end level.
    const flares = (enhs: SlottedEnh[], endLevel?: number) => {
      const build = blaster();
      put(build, 0, 'Blaster_Ranged.Fire_Blast.Flares', enhs);
      return boostIssues({ ...build, endLevel }).map((x) => x.message);
    };
    expect(flares([{ boost: mote, ioLevel: 0 }])).toEqual([]);
    expect(flares([{ boost: mote, ioLevel: 0 }], 4)).toEqual([]);
    // a common IO is still made from level 10
    expect(flares([{ ...makeInventionEnh('Crafted_Damage'), ioLevel: 0 }])).toEqual(['Made at levels 10 to 50']);
    // nothing to choose, and a new one is level 1
    expect(enhLevelRange(gd, gd.power(mote))).toBeNull();
    expect(defaultLevel(gd, gd.power(mote))).toBe(0);
    // one the planner placed at level 50 before (old links) is judged at that level, as its totals are
    expect(flares([{ boost: mote, ioLevel: 49 }], 20)).toEqual(['Usable from level 47']);
    expect(effectiveness(gd, gd.power(mote), { boost: mote, ioLevel: 49 }, 20)).toBe(0);
    expect(effectiveness(gd, gd.power(mote), { boost: mote, ioLevel: 0 }, 20)).toBe(1);
  });

  it('judges a build that stops early at its last level: an IO works from 3 levels below its own', () => {
    // a level-50 Defense IO works from level 47 (0-based 49 - 3 = 46); a level-45 one from 42
    expect(cj([makeInventionEnh('Crafted_Defense_Buff')], 39)).toEqual(['Usable from level 47']);
    expect(cj([{ ...makeInventionEnh('Crafted_Defense_Buff'), ioLevel: 44 }], 41)).toEqual([]);
    // attuned pieces work from their MinSlotLevel: Luck of the Gambler (25-50) from level 22
    expect(cj([makeInventionEnh('Attuned_Luck_of_the_Gambler_A')], 20)).toEqual(['Usable from level 22']);
    expect(cj([makeInventionEnh('Attuned_Luck_of_the_Gambler_A')], 21)).toEqual([]);
  });

  it("refuses a piece in the picker when even its lowest level can't work yet (a common IO from level 7)", () => {
    const build = blaster();
    put(build, 3, 'Pool.Leaping.Combat_Jumping');
    const dbuff = gd.power(makeInventionEnh('Crafted_Defense_Buff').boost);
    // Why the Defense Buff IO is refused in Combat Jumping's slot when the build stops at an end level (0-based).
    const refusalAt = (endLevel: number) => {
      const rules = new BuildRules(gd, { ...build, endLevel });
      return rules.slotRefusal(
        rules.entries().find((e) => e.key === 'pick:3')!,
        0,
        dbuff,
      );
    };
    // made from level 10 (0-based 9), so it works from 0-based 6
    expect(refusalAt(5)).toBe('Usable from level 7');
    expect(refusalAt(6)).toBeNull();
  });

  it("refuses the developers' Omni Talisman (accesslevel char> 9 >=)", () => {
    expect(cj([{ boost: pid(gd, 'Boosts.Yins_Omni.Yins_Omni') }])).toEqual(['Not slottable by this character']);
  });
});

describe('New Build', () => {
  it('offers no set the game hides: Wind Control (SetRequires 0) is not a starting set', () => {
    for (const classKey of ['Class_Controller', 'Class_Dominator']) {
      const at = gd.archetypeByName.get(classKey.toLowerCase())!;
      const names = startingSets(gd, at.cats.pri, at).map((s) => s.n.split('.')[1]);
      expect(names).toContain('Fire_Control');
      expect(names).not.toContain('Wind_Control');
    }
  });
});

describe('requirement evaluator', () => {
  // A requirement context with `all` enhancements slotted in the character and `inPower` in the power.
  const ctx = (all: number, inPower: number): EvalContext => ({
    ownsPower: () => false,
    ownsSet: () => false,
    prop: () => 0,
    boostsSlotted: () => all,
    powerBoostsSlotted: () => inPower,
  });
  it('asks BoostsSlotted> of the whole character and PowerBoostsSlotted> of the power', () => {
    expect(evalRequirement(['X', 'BoostsSlotted>', '1', '>='], ctx(1, 0))).toBe(true);
    expect(evalRequirement(['X', 'PowerBoostsSlotted>', '1', '>='], ctx(1, 0))).toBe(false);
    expect(evalRequirement(['X', 'PowerBoostsSlotted>', '1', '>='], ctx(0, 1))).toBe(true);
  });
});

describe('rules pinned from the data', () => {
  it('allows one specialized pool (the set buy requirement and its message)', () => {
    const build = blaster();
    put(build, 13, 'Pool.Sorcery.Mystic_Flight');
    const exp = gd.powerset(sid(gd, 'Pool.Experimentation'));
    expect(new BuildRules(gd, build).newSetBlock(exp, 15)).toBe(
      'You can only have one Specialized power pool in your build.',
    );
  });

  it('uses IOs from three levels below theirs; attuned pieces from their set minimum (boost.c boost_Effectiveness)', () => {
    const damageBoost = gd.power(pid(gd, 'Boosts.Crafted_Damage.Crafted_Damage'));
    expect(effectiveness(gd, damageBoost, { boost: damageBoost.id, ioLevel: 49 }, 45)).toBe(0);
    expect(effectiveness(gd, damageBoost, { boost: damageBoost.id, ioLevel: 49 }, 46)).toBe(1);
    const lotg = gd.power(makeInventionEnh('Attuned_Luck_of_the_Gambler_A').boost);
    expect(effectiveness(gd, lotg, { boost: lotg.id }, 20)).toBe(0);
    expect(effectiveness(gd, lotg, { boost: lotg.id }, 21)).toBe(1);
  });

  it('keeps the archetype limits at 50', () => {
    // An archetype by its lower-case internal name.
    const atNamed = (classKey: string) => gd.archetypeByName.get(classKey)!;
    expect(GameData.attribAt(atNamed('class_blaster').maxMax, 'HitPoints', 49)).toBeCloseTo(1847.3, 1);
    expect(GameData.attribAt(atNamed('class_blaster').resMax, 'DamageType00', 49)).toBeCloseTo(0.75, 6);
    expect(GameData.attribAt(atNamed('class_tanker').resMax, 'DamageType00', 49)).toBeCloseTo(0.9, 6);
    expect(GameData.attribAt(atNamed('class_brute').resMax, 'DamageType00', 49)).toBeCloseTo(0.9, 6);
    expect(GameData.attribAt(atNamed('class_scrapper').max, 'Regeneration', 49)).toBeCloseTo(7.5, 6);
    expect(GameData.attribAt(atNamed('class_blaster').maxMax, 'SpeedRunning', 49)).toBeCloseTo(8.398, 6);
  });

  it("charges a toggle's endurance per second, less its End Reduction", () => {
    const build = blaster();
    put(build, 3, 'Pool.Leaping.Combat_Jumping');
    expect(totalsOf(build).enduranceUsePerSecond).toBeCloseTo(0.0325 / 0.5, 6); // 0.065
    // a level-50 End Reduction IO: +42.38% (under ED): 0.065 / 1.4238 = 0.04565
    put(build, 3, 'Pool.Leaping.Combat_Jumping', [makeInventionEnh('Crafted_Endurance_Discount')]);
    expect(totalsOf(build).enduranceUsePerSecond).toBeCloseTo(0.065 / 1.42384, 4);
  });

  it('makes superior archetype origin pieces 1.25 x the regular ones', () => {
    const build = blaster();
    const at = gd.archetype(build.at);
    const flares = gd.power(pid(gd, 'Blaster_Ranged.Fire_Blast.Flares'));
    const reg = enhValues(gd, at, flares, makeInventionEnh('Attuned_Blasters_Wrath_A'), 49);
    const sup = enhValues(gd, at, flares, makeInventionEnh('Superior_Attuned_Superior_Blasters_Wrath_A'), 49);
    expect(sup).toHaveLength(reg.length);
    sup.forEach((s, i) => expect(s.value / reg[i]!.value).toBeCloseTo(1.25, 3));
  });
});
