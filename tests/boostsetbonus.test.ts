/**
 * Set bonuses start at two pieces of a set in one power. A unique piece's own global effect (Luck
 * of the Gambler's +7.5% recharge) is stored as a one-piece bonus entry, but it is no set bonus:
 * the totals count it under the piece's name and Set Bonuses never lists it as a "(1)".
 */
import { describe, expect, it } from 'vitest';
import { newBuild, type Build, type SlottedEnh } from '../src/engine/build.ts';
import { BuildRules, type BuildEntry } from '../src/engine/rules.ts';
import { earnedBonuses, isBoostGlobal } from '../src/engine/boostsetbonus.ts';
import { computeTotals } from '../src/engine/totals.ts';
import { loadData, loadVersionIndex, pid, sid } from './helpers/data.ts';

const gd = loadData();
const P = gd.core.schedule.power;
const GLOBAL = 'Set_Bonus.Global_Bonus.Luck_of_the_Gambler';

/** A new level-50 Fire/Fire Blaster. */
function blaster(): Build {
  return newBuild({
    dataVersion: gd.core.manifest.dataVersion,
    at: gd.archetypeByName.get('class_blaster')!.id,
    origin: gd.core.origins[0]!.id,
    alignment: 'Hero',
    primary: sid(gd, 'Blaster_Ranged.Fire_Blast'),
    secondary: sid(gd, 'Blaster_Support.Fire_Manipulation'),
    pickCount: P.length,
  });
}

/** Put a power in pick i with Luck of the Gambler pieces by letter, at level 50. */
function put(build: Build, i: number, power: string, letters: string): void {
  // the slotted Luck of the Gambler piece with the given letter
  const enh = (l: string): SlottedEnh => ({
    boost: pid(gd, `Boosts.Crafted_Luck_of_the_Gambler_${l}.Crafted_Luck_of_the_Gambler_${l}`),
    ioLevel: 49,
  });
  build.picks[i] = {
    power: pid(gd, power),
    level: P[i]!,
    slots: letters.split('').map((l) => ({ level: P[i]!, enh: enh(l) })),
  };
}

// the Luck of the Gambler group of a build's totals, if it has one
const lotgGroup = (build: Build) =>
  computeTotals(gd, new BuildRules(gd, build), build).setGroups.find((g) => g.boostSet.n === 'Luck_of_the_Gambler');

describe('one piece of a set earns no set bonus', () => {
  it("stores only unique pieces' globals as one-piece entries, each gated on its piece", () => {
    for (const boostSet of gd.boostSets) {
      for (const boostSetBonus of boostSet.bon.filter(isBoostGlobal)) {
        expect(boostSetBonus.min, boostSet.n).toBe(1);
        expect(boostSetBonus.req, boostSet.n).toContain('PowerBoostsSlotted>');
      }
    }
  });

  it('a lone ordinary piece earns nothing and is not listed', () => {
    const build = blaster();
    put(build, 3, 'Pool.Leaping.Combat_Jumping', 'A');
    const bonuses = earnedBonuses(gd, new BuildRules(gd, build).entries());
    expect(bonuses.filter((x) => x.boostSet.n === 'Luck_of_the_Gambler')).toEqual([]);
    expect(lotgGroup(build)).toBeUndefined();
  });

  it('a lone global piece keeps its +7.5% recharge but is no set bonus', () => {
    const build = blaster();
    put(build, 3, 'Pool.Leaping.Combat_Jumping', 'F');
    put(build, 4, 'Pool.Fighting.Weave', 'F');
    const rules = new BuildRules(gd, build);
    const bonuses = earnedBonuses(gd, rules.entries()).filter((x) => x.boostSet.n === 'Luck_of_the_Gambler');
    expect(bonuses.map((x) => [x.power.n, x.slotted, x.global])).toEqual([
      [GLOBAL, 1, true],
      [GLOBAL, 1, true],
    ]);
    const totals = computeTotals(gd, rules, build);
    // no set bonus at all: the set is not listed
    expect(totals.setGroups.find((g) => g.boostSet.n === 'Luck_of_the_Gambler')).toBeUndefined();
    // the piece's own effect still counts, under the piece's name: 2 x 7.5%
    const recharge = totals.lines.get('rech')!;
    expect(recharge.value).toBeCloseTo(0.15, 6);
    const boostDisplayName = 'Luck of the Gambler: Defense/Increased Global Recharge Speed';
    expect(recharge.sources.map((s) => s.name)).toEqual([boostDisplayName, boostDisplayName]);
    expect(bonuses.map((x) => x.boost?.n)).toEqual([
      'Boosts.Crafted_Luck_of_the_Gambler_F.Crafted_Luck_of_the_Gambler_F',
      'Boosts.Crafted_Luck_of_the_Gambler_F.Crafted_Luck_of_the_Gambler_F',
    ]);
  });

  // every published version: every piece of every set (crafted, attuned, superior...) alone in a
  // power that takes the set earns no set bonus, only its own global if it has one
  for (const { id } of loadVersionIndex().versions) {
    it(`no lone piece of any set earns a set bonus or a listing (${id})`, () => {
      const vd = loadData(id);
      const VP = vd.core.schedule.power;
      // a new level-50 Fire Blast / Fire Manipulation Blaster build on this game version
      const blank = () =>
        newBuild({
          dataVersion: vd.core.manifest.dataVersion,
          at: vd.archetypeByName.get('class_blaster')!.id,
          origin: vd.core.origins[0]!.id,
          alignment: 'Hero',
          primary: sid(vd, 'Blaster_Ranged.Fire_Blast'),
          secondary: sid(vd, 'Blaster_Support.Fire_Manipulation'),
          pickCount: VP.length,
        });
      // a blank build with the power in pick 3 and one slot, holding the boost when given
      const withBoost = (powerId: number, boost?: number): Build => {
        const build = blank();
        build.picks[3] = {
          power: powerId,
          level: VP[3]!,
          slots: [{ level: VP[3]!, ...(boost !== undefined ? { enh: { boost, ioLevel: 49 } } : {}) }],
        };
        return build;
      };
      // the power's build entry, made once per power; each piece then swaps in its one slot
      const entries = new Map<number, BuildEntry>();
      // the cached build entry of a power in pick 3
      const entryOf = (powerId: number): BuildEntry => {
        let entry = entries.get(powerId);
        if (!entry)
          entries.set(
            powerId,
            (entry = new BuildRules(vd, withBoost(powerId)).entries().find((x) => x.key === 'pick:3')!),
          );
        return entry;
      };
      let boostCount = 0;
      const globalSets = new Set<string>(); // sets whose global piece was seen earning its global
      for (const boostSet of vd.boostSets) {
        const powerId = boostSet.elig[0];
        if (powerId === undefined) continue;
        for (const variants of boostSet.slots) {
          for (const boost of variants) {
            const one: BuildEntry = { ...entryOf(powerId), slots: [{ level: VP[3]!, enh: { boost, ioLevel: 49 } }] };
            const bonuses = earnedBonuses(vd, [one]).filter((x) => x.boostSet.id === boostSet.id);
            boostCount++;
            expect(
              bonuses.filter((x) => !x.global).map((x) => x.power.n),
              `${vd.power(boost).n} alone`,
            ).toEqual([]);
            if (bonuses.length === 0) continue;
            // a global is named after the piece that earns it
            expect(
              bonuses.map((x) => x.boost?.id),
              `${vd.power(boost).n} alone`,
            ).toEqual(bonuses.map(() => boost));
            globalSets.add(boostSet.n);
            const build = withBoost(powerId, boost);
            const totals = computeTotals(vd, new BuildRules(vd, build), build);
            expect(
              totals.setGroups.find((g) => g.boostSet.id === boostSet.id),
              `${vd.power(boost).n} alone`,
            ).toBeUndefined();
          }
        }
      }
      expect(boostCount).toBeGreaterThan(1000);
      // every set with a piece global really earned it from its lone piece (none skipped as ineffective)
      expect([...globalSets].sort()).toEqual(
        vd.boostSets
          .filter((s) => s.bon.some(isBoostGlobal))
          .map((s) => s.n)
          .sort(),
      );
    });
  }

  it('lists only the powers with two or more pieces: (3), not (3) (1) (1)', () => {
    const build = blaster();
    put(build, 3, 'Pool.Leaping.Combat_Jumping', 'ABF');
    put(build, 4, 'Pool.Fighting.Weave', 'F');
    put(build, 5, 'Pool.Leadership.Defense', 'F');
    put(build, 6, 'Pool.Flight.Combat_Flight', 'C');
    const rules = new BuildRules(gd, build);
    const totals = computeTotals(gd, rules, build);
    const g = totals.setGroups.find((x) => x.boostSet.n === 'Luck_of_the_Gambler')!;
    expect(g.counts).toEqual([3]);
    // the (2) and (3) bonuses of the one 3-piece power; the globals add no stat to the set
    const twoThree = earnedBonuses(gd, rules.entries()).filter(
      (x) => x.boostSet.n === 'Luck_of_the_Gambler' && !x.global,
    );
    expect(twoThree.map((x) => x.power.n)).toEqual([
      'Set_Bonus.Set_Bonus.Improved_Regeneration_4',
      'Set_Bonus.Set_Bonus.Increased_Health_2',
    ]);
    expect(g.figures.map((s) => s.label)).not.toContain('Recharge');
    // three globals (Combat Jumping, Weave, Maneuvers): 3 x 7.5%
    expect(totals.lines.get('rech')?.value).toBeCloseTo(0.225, 6);
    expect(totals.lines.get('regen')?.sources.map((s) => s.name)).toContain('Luck of the Gambler (3)');
  });
});

describe('chance globals and list order', () => {
  /** Shield Wall pieces by letter in pick i, at level 50. */
  const shieldWall = (build: Build, i: number, power: string, letters: string) => {
    // the slotted Shield Wall piece with the given letter
    const enh = (l: string): SlottedEnh => ({
      boost: pid(gd, `Boosts.Crafted_Shield_Wall_${l}.Crafted_Shield_Wall_${l}`),
      ioLevel: 49,
    });
    build.picks[i] = {
      power: pid(gd, power),
      level: P[i]!,
      slots: letters.split('').map((l) => ({ level: P[i]!, enh: enh(l) })),
    };
  };

  it("lists the teleport uniques' 20% chances apart, adding nothing to the Teleport value", () => {
    const build = blaster();
    shieldWall(build, 3, 'Pool.Leaping.Combat_Jumping', 'F');
    const ga = pid(gd, 'Boosts.Crafted_Gladiators_Armor_F.Crafted_Gladiators_Armor_F');
    build.picks[4] = {
      power: pid(gd, 'Pool.Fighting.Weave'),
      level: P[4]!,
      slots: [{ level: P[4]!, enh: { boost: ga, ioLevel: 49 } }],
    };
    const totals = computeTotals(gd, new BuildRules(gd, build), build);
    // each global rolls its own 20% every 10 s for 100% resistance lasting 10.25 s: no standing value
    const teleport = totals.lines.get('mezres.Teleport');
    expect(teleport?.value).toBe(0);
    expect(teleport?.sources).toEqual([]);
    expect(teleport?.chances?.map((c) => [c.name, Number(c.chance.toFixed(6)), c.value, c.duration])).toEqual([
      ["Gladiator's Armor: Teleportation Protection, +Def(All)", 0.2, 1, 10.25],
      ['Shield Wall: Teleportation Protection, +Res(All)', 0.2, 1, 10.25],
    ]);
    // Shield Wall's standing +5% resistance to all damage still counts in full
    expect(totals.lines.get('res.00')?.sources.find((s) => s.name.startsWith('Shield Wall'))?.value).toBeCloseTo(
      0.05,
      6,
    );
  });

  it('lists every source, set and set bonus alphabetically', () => {
    const build = blaster();
    put(build, 3, 'Pool.Leaping.Combat_Jumping', 'ABCDEF');
    shieldWall(build, 4, 'Pool.Fighting.Weave', 'ABCDEF');
    put(build, 5, 'Pool.Leadership.Defense', 'ABF'); // Maneuvers' internal name
    shieldWall(build, 6, 'Pool.Fighting.Tough', 'AB');
    const totals = computeTotals(gd, new BuildRules(gd, build), build);
    // labels in the alphabetical order the totals list uses (base letters, numbers by value)
    const sorted = (xs: string[]) =>
      [...xs].sort((x, y) => x.localeCompare(y, 'en', { sensitivity: 'base', numeric: true }));
    expect(totals.setGroups.map((g) => g.boostSet.dn)).toEqual(['Luck of the Gambler', 'Shield Wall']);
    for (const g of totals.setGroups)
      expect(
        g.figures.map((s) => s.label),
        g.boostSet.dn,
      ).toEqual(sorted(g.figures.map((s) => s.label)));
    let multi = 0;
    for (const line of totals.lines.values()) {
      const names = line.sources.map((s) => s.name);
      expect(names, line.key).toEqual(sorted(names));
      if (new Set(names).size > 1) multi++;
    }
    expect(multi).toBeGreaterThan(0); // some line really mixes sources
  });
});
