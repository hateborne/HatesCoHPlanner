/**
 * Thunderspy, the second server: its own data (public/data/thunderspy/), its own stable ids, its
 * own copy of every icon, and no Mids or /build_save. Its builds must level to 50 and
 * round-trip through share links like Homecoming's, and never be read against Homecoming's ids.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { serverById, SERVERS } from '../src/data/servers.ts';
import type { Archetype, PowerSet } from '../src/data/types.ts';
import { carryOrigin, newBuild } from '../src/engine/build.ts';
import { boostPog, effectiveness, levelsAbove, setRarity } from '../src/engine/enhance.ts';
import {
  BuildRules,
  buildPairProblem,
  isPatronSet,
  levelUpRespec,
  pairProblem,
  patronArcNote,
  respecOnlyNote,
  setFitsWith,
  setsGoTogether,
  startingLocks,
  startingSets,
} from '../src/engine/rules.ts';
import { computeTotals } from '../src/engine/totals.ts';
import { checkBuild } from '../src/engine/validate.ts';
import { ImportProblem, noBuildSave, READABLE, readableOn, wrongServer } from '../src/io/importproblem.ts';
import { loadMidsMap, midsUnavailable, notReadableOn } from '../src/io/mids.ts';
import { decodeShare, encodeShare } from '../src/io/share.ts';
import { icon } from '../src/ui/skin/skin.ts';
import { loadData, loadVersionIndex } from './helpers/data.ts';
import { walkTo50 } from './helpers/walk.ts';

const thunderspyGd = loadData(undefined, 'thunderspy');
const hc = loadData();
const thunderspy = serverById('thunderspy')!;
const homecoming = serverById('homecoming')!;

describe('Thunderspy data', () => {
  it('is for Thunderspy, on a version only Thunderspy lists', () => {
    expect(thunderspyGd.serverId).toBe('thunderspy');
    const own = loadVersionIndex('thunderspy');
    expect(own.versions.map((v) => v.id)).toContain(thunderspyGd.core.manifest.dataVersion);
    expect(loadVersionIndex().versions.map((v) => v.id)).not.toContain(thunderspyGd.core.manifest.dataVersion);
  });

  it("has Thunderspy's archetypes: Primalist, and no Sentinel", () => {
    const names = thunderspyGd.core.archetypes.map((a) => a.n);
    expect(names).toHaveLength(15);
    expect(names).toContain('Class_Primalist');
    expect(names).not.toContain('Class_Sentinel');
  });

  it('gives every archetype a primary and a secondary to start with', () => {
    for (const at of thunderspyGd.core.archetypes) {
      expect(startingSets(thunderspyGd, at.cats.pri, at).length, at.n).toBeGreaterThan(0);
      expect(startingSets(thunderspyGd, at.cats.sec, at).length, at.n).toBeGreaterThan(0);
    }
  });

  it('gives every enhancement frame art (borrowed from Homecoming, by name or set type)', () => {
    expect(thunderspyGd.core.manifest.framesFrom).toBe('homecoming/i28p4');
    expect(thunderspyGd.boosts.filter((b) => !b.bf).map((b) => b.n)).toEqual([]);
  });

  it('writes no Mids map: MidsReborn has no Thunderspy database', () => {
    expect(
      existsSync(
        join(process.cwd(), 'public', thunderspy.data, thunderspyGd.core.manifest.dataVersion, 'mids-map.json'),
      ),
    ).toBe(false);
  });
});

describe('Thunderspy icons', () => {
  // The file under public/ that an icon address names.
  const file = (url: string) => join(process.cwd(), 'public', url.slice(import.meta.env.BASE_URL.length));

  it('resolves its own art to its folder and everything else to the shared icons', () => {
    expect(icon('powers', 'thunderspy:ArcticMastery_Shiver')).toBe(
      `${import.meta.env.BASE_URL}assets/thunderspy/icons/powers/arcticmastery_shiver.png`,
    );
    expect(icon('powers', 'Flares')).toBe(`${import.meta.env.BASE_URL}assets/icons/powers/flares.png`);
    // a prefix naming no server the site carries stays part of a shared name
    expect(icon('powers', 'evil:../x')).toBe(`${import.meta.env.BASE_URL}assets/icons/powers/evil:../x.png`);
  });

  it('has a file for every icon a player sees: powers of every set offered, enhancements, archetypes, origins', () => {
    const missing: string[] = [];
    /**
     * Records an icon with no file behind it.
     *
     * @param kind The icon's kind.
     * @param name The icon's name, if the object has one.
     * @param what The object's name, for the failure message.
     */
    const need = (kind: 'powers' | 'enh' | 'at' | 'origin', name: string | undefined, what: string) => {
      if (name && !existsSync(file(icon(kind, name)))) missing.push(`${what}: ${name}`);
    };
    for (const at of thunderspyGd.core.archetypes) {
      need('at', at.icon, at.n);
      for (const category of [at.cats.pri, at.cats.sec, at.cats.pool, at.cats.epic]) {
        for (const powerSet of thunderspyGd.setsInCategory(category))
          for (const p of powerSet.p) need('powers', thunderspyGd.power(p).icon, thunderspyGd.power(p).n);
      }
    }
    for (const originData of thunderspyGd.core.origins) need('origin', originData.icon, originData.n);
    for (const boost of thunderspyGd.boosts) {
      need('enh', boost.icon, boost.n);
      for (const f of boost.bf ?? []) need('enh', f, `${boost.n} frame`);
      need('enh', boostPog(thunderspyGd, boost), `${boost.n} pog`);
    }
    expect([...new Set(missing)]).toEqual([]);
  });

  it("shows only its own copies, so a later Homecoming redraw can't change them", () => {
    const shared: string[] = [];
    // Records an icon that is not Thunderspy's own copy.
    const own = (name: string | undefined, what: string) => {
      if (name && !name.startsWith('thunderspy:')) shared.push(`${what}: ${name}`);
    };
    for (const at of thunderspyGd.core.archetypes) {
      own(at.icon, at.n);
      for (const category of [at.cats.pri, at.cats.sec, at.cats.pool, at.cats.epic]) {
        for (const powerSet of thunderspyGd.setsInCategory(category))
          for (const p of powerSet.p) own(thunderspyGd.power(p).icon, thunderspyGd.power(p).n);
      }
    }
    for (const originData of thunderspyGd.core.origins) own(originData.icon, originData.n);
    for (const boost of thunderspyGd.boosts) {
      own(boost.icon, boost.n);
      for (const f of boost.bf ?? []) own(f, `${boost.n} frame`);
    }
    expect([...new Set(shared)]).toEqual([]);
  });
});

/** @return Whether the game lets a primary go with a secondary on Thunderspy (setsGoTogether). */
const goTogether = (at: Archetype, primary: PowerSet, secondary: PowerSet) =>
  setsGoTogether(thunderspyGd, at, primary, secondary);

describe('Thunderspy builds', () => {
  // every set New Build offers, each primary and each secondary at least once, paired in turn (a
  // pair the game forbids takes the next secondary that goes with that primary)
  it.each(thunderspyGd.core.archetypes.map((a) => [a.dn, a] as const))(
    '%s: picking the first choice at every level breaks no rule',
    (_, at) => {
      const primaries = startingSets(thunderspyGd, at.cats.pri, at);
      const secondaries = startingSets(thunderspyGd, at.cats.sec, at);
      const bad: string[] = [];
      const usedSec = new Set<number>();
      for (let k = 0; k < Math.max(primaries.length, secondaries.length); k++) {
        const primary = primaries[k % primaries.length]!;
        let j = k;
        while (!goTogether(at, primary, secondaries[j % secondaries.length]!) && j < k + secondaries.length) j++;
        const secondary = secondaries[j % secondaries.length]!;
        usedSec.add(secondary.id);
        const build = walkTo50(thunderspyGd, at.n, primary.id, secondary.id);
        const rules = new BuildRules(thunderspyGd, build);
        const unplaced = [...new Set(thunderspyGd.core.schedule.slot)].reduce((n, l) => n + rules.slotsLeft([l]), 0);
        const issues = rules.issues().map((x) => x.message);
        if (issues.length || unplaced)
          bad.push(
            `${primary.n} / ${secondary.n}: ${issues.join('; ')}${unplaced ? ` (${unplaced} slots unplaced)` : ''}`,
          );
      }
      expect(bad).toEqual([]);
      // every secondary still leveled with some primary
      const unused = secondaries.filter(
        (s) =>
          !usedSec.has(s.id) &&
          !primaries.some((p) => goTogether(at, p, s) && walkTo50(thunderspyGd, at.n, p.id, s.id)),
      );
      expect(unused.map((s) => s.n)).toEqual([]);
    },
    60_000,
  );

  it('round-trip through a share link, tied to Thunderspy once checked against its data', async () => {
    const at = thunderspyGd.archetypeByName.get('class_primalist')!;
    const walked = walkTo50(
      thunderspyGd,
      at.n,
      startingSets(thunderspyGd, at.cats.pri, at)[0]!.id,
      startingSets(thunderspyGd, at.cats.sec, at)[0]!.id,
    );
    const back = await decodeShare(await encodeShare(walked));
    expect(back.dataVersion).toBe(thunderspyGd.core.manifest.dataVersion);
    const { build, fixes } = checkBuild(thunderspyGd, back);
    expect(fixes).toEqual([]);
    expect(build!.server).toBe('thunderspy');
    expect(build!.picks).toEqual(walked.picks);
  });
});

describe('Thunderspy power set pairs', () => {
  // A Thunderspy power set by its internal name, in any case.
  const set = (name: string) => thunderspyGd.setByName.get(name.toLowerCase())!;
  // the pairs ts9-6 forbids: Shield Defense with Claws, Dual Blades, Katana, Staff Fighting or Titan
  // Weapons (Scrappers and Brutes; Spines is allowed, unlike Homecoming), with Dual Blades, Staff
  // Fighting, Titan Weapons or Pale Blade (Tankers), and Brute Claws with Stone Armor (one way)
  const FORBIDDEN = [
    'Brute_Melee.Claws + Brute_Defense.Shield_Defense',
    'Brute_Melee.Claws + Brute_Defense.Stone_Armor',
    'Brute_Melee.Dual_Blades + Brute_Defense.Shield_Defense',
    'Brute_Melee.Katana + Brute_Defense.Shield_Defense',
    'Brute_Melee.Staff_Fighting + Brute_Defense.Shield_Defense',
    'Brute_Melee.Titan_Weapons + Brute_Defense.Shield_Defense',
    'Scrapper_Melee.Claws + Scrapper_Defense.Shield_Defense',
    'Scrapper_Melee.Dual_Blades + Scrapper_Defense.Shield_Defense',
    'Scrapper_Melee.Katana + Scrapper_Defense.Shield_Defense',
    'Scrapper_Melee.Staff_Fighting + Scrapper_Defense.Shield_Defense',
    'Scrapper_Melee.Titan_Weapons + Scrapper_Defense.Shield_Defense',
    'Tanker_Defense.Shield_Defense + Tanker_Melee.Dual_Blades',
    'Tanker_Defense.Shield_Defense + Tanker_Melee.Pale_Blade',
    'Tanker_Defense.Shield_Defense + Tanker_Melee.Staff_Fighting',
    'Tanker_Defense.Shield_Defense + Tanker_Melee.Titan_Weapons',
  ];

  it('forbids exactly these pairs of the sets New Build offers, and the wizard agrees on every pair', () => {
    const forbidden: string[] = [];
    const disagree: string[] = [];
    for (const at of thunderspyGd.core.archetypes) {
      for (const primary of startingSets(thunderspyGd, at.cats.pri, at)) {
        for (const secondary of startingSets(thunderspyGd, at.cats.sec, at)) {
          const fits = setsGoTogether(thunderspyGd, at, primary, secondary);
          if (!fits) forbidden.push(`${primary.n} + ${secondary.n}`);
          // the level-up wizard: some primary power at level 1, and after any of them a secondary one
          const build = newBuild({
            dataVersion: thunderspyGd.core.manifest.dataVersion,
            at: at.id,
            origin: thunderspyGd.core.origins[0]!.id,
            alignment: 'Hero',
            primary: primary.id,
            secondary: secondary.id,
            pickCount: thunderspyGd.core.schedule.power.length,
          });
          const rulesAtStart = new BuildRules(thunderspyGd, build);
          const firsts = primary.p.filter(
            (x, i) => primary.av[i] === 0 && rulesAtStart.powerOption(x, 0).state === 'available',
          );
          const starts =
            firsts.length > 0 &&
            firsts.every((first) => {
              const rules = new BuildRules(thunderspyGd, {
                ...build,
                picks: build.picks.map((x, i) => (i === 0 ? { power: first, level: 0, slots: [{ level: 0 }] } : x)),
              });
              return secondary.p.some((x, i) => secondary.av[i] === 0 && rules.powerOption(x, 1).state === 'available');
            });
          if (starts !== fits) disagree.push(`${primary.n} + ${secondary.n}: setsGoTogether says ${fits}`);
        }
      }
    }
    expect(forbidden.sort()).toEqual([...FORBIDDEN].sort());
    expect(disagree).toEqual([]);
  }, 120_000);

  it("Pale Blade can't go with Shield Defense: Lash forbids it, and Fetid Presence needs Lash", () => {
    const at = thunderspyGd.archetypeByName.get('class_tanker')!;
    expect(setFitsWith(thunderspyGd, at, set('Tanker_Melee.Pale_Blade'), set('Tanker_Defense.Shield_Defense'))).toBe(
      false,
    );
    expect(setFitsWith(thunderspyGd, at, set('Tanker_Defense.Shield_Defense'), set('Tanker_Melee.Pale_Blade'))).toBe(
      false,
    );
  });

  it('Brute Claws and Stone Armor clash one way: New Build greys Claws once Stone Armor is chosen, not the reverse', () => {
    const at = thunderspyGd.archetypeByName.get('class_brute')!;
    const claws = set('Brute_Melee.Claws');
    const stone = set('Brute_Defense.Stone_Armor');
    // Claws' level-1 powers forbid Stone Armor; Stone Armor keeps Stone Skin with Claws
    expect(setFitsWith(thunderspyGd, at, claws, stone)).toBe(false);
    expect(setFitsWith(thunderspyGd, at, stone, claws)).toBe(true);
    const primaries = startingSets(thunderspyGd, at.cats.pri, at);
    const secondaries = startingSets(thunderspyGd, at.cats.sec, at);
    expect(startingLocks(thunderspyGd, at, primaries, secondaries, claws).has(stone.id)).toBe(false);
    expect(startingLocks(thunderspyGd, at, primaries, secondaries, undefined, stone).get(claws.id)).toBe(
      "Can't be taken with Stone Armor",
    );
    // a pair that can't start a build all the same: Finish stays locked
    expect(setsGoTogether(thunderspyGd, at, claws, stone)).toBe(false);
  });

  it('with both chosen, only Claws is greyed: a greyed choice greys nothing in the other list', () => {
    const at = thunderspyGd.archetypeByName.get('class_brute')!;
    const claws = set('Brute_Melee.Claws');
    const stone = set('Brute_Defense.Stone_Armor');
    const primaries = startingSets(thunderspyGd, at.cats.pri, at);
    const secondaries = startingSets(thunderspyGd, at.cats.sec, at);
    // Claws would grey Shield Defense, but greyed itself it counts as none chosen
    expect(setFitsWith(thunderspyGd, at, set('Brute_Defense.Shield_Defense'), claws)).toBe(false);
    const locks = startingLocks(thunderspyGd, at, primaries, secondaries, claws, stone);
    expect([...locks.keys()].map((id) => thunderspyGd.powerset(id).n)).toEqual(['Brute_Melee.Claws']);
    expect(pairProblem(thunderspyGd, at, claws, stone)).toBe("Claws can't be taken with Stone Armor");
  });

  it("a staff-only set (Organic Armor) fits with nothing, so an older build holding it isn't warned of a clash", () => {
    const at = thunderspyGd.archetypeByName.get('class_tanker')!;
    const organic = set('Tanker_Defense.Organic_Armor');
    const superStrength = set('Tanker_Melee.Super_Strength');
    // its powers need staff access: New Build doesn't offer it
    expect(setFitsWith(thunderspyGd, at, organic)).toBe(false);
    expect(startingSets(thunderspyGd, at.cats.pri, at).some((s) => s.id === organic.id)).toBe(false);
    expect(setsGoTogether(thunderspyGd, at, organic, superStrength)).toBe(false);
    expect(pairProblem(thunderspyGd, at, organic, superStrength)).toBeNull();
    const build = newBuild({
      dataVersion: thunderspyGd.core.manifest.dataVersion,
      at: at.id,
      origin: thunderspyGd.core.origins[0]!.id,
      alignment: 'Hero',
      primary: organic.id,
      secondary: superStrength.id,
      pickCount: thunderspyGd.core.schedule.power.length,
    });
    expect(buildPairProblem(thunderspyGd, build)).toBeNull();
  });
});

describe('Thunderspy totals', () => {
  it("reads its client's Knockback as the engine's Knock, so knockback protection counts", () => {
    // Homecoming's client calls offset 328 Knock (alias Knockback); Thunderspy's calls it Knockback
    expect(thunderspyGd.core.attribs['328']!.name).toBe('Knockback');
    expect(thunderspyGd.attribName.get(328)).toBe('Knock');
    expect(thunderspyGd.attribByName.get('Knockback')).toBe(328);
    for (const gd of [hc, thunderspyGd]) {
      const at = gd.archetypeByName.get('class_blaster')!;
      const build = newBuild({
        dataVersion: gd.core.manifest.dataVersion,
        at: at.id,
        origin: gd.core.origins[0]!.id,
        alignment: 'Hero',
        primary: startingSets(gd, at.cats.pri, at)[0]!.id,
        secondary: startingSets(gd, at.cats.sec, at)[0]!.id,
        pickCount: gd.core.schedule.power.length,
      });
      const acro = gd.powerByName.get('pool.leaping.leap')!; // Acrobatics
      build.picks[10] = {
        power: acro.id,
        level: gd.core.schedule.power[10]!,
        slots: [{ level: gd.core.schedule.power[10]! }],
      };
      const protection = computeTotals(gd, new BuildRules(gd, build), build).lines.get('mezprot.Knock');
      expect(protection?.value, gd.serverId).toBeGreaterThan(0);
    }
  });
});

describe('Thunderspy pools and set rarity', () => {
  it("opens pools from level 2: level 1's two picks are its primary and secondary", () => {
    const at = thunderspyGd.archetypeByName.get('class_blaster')!;
    const build = newBuild({
      dataVersion: thunderspyGd.core.manifest.dataVersion,
      at: at.id,
      origin: thunderspyGd.core.origins[0]!.id,
      alignment: 'Hero',
      primary: startingSets(thunderspyGd, at.cats.pri, at)[0]!.id,
      secondary: startingSets(thunderspyGd, at.cats.sec, at)[0]!.id,
      pickCount: thunderspyGd.core.schedule.power.length,
    });
    const rules = new BuildRules(thunderspyGd, build);
    expect(thunderspyGd.core.schedule.pool[0]).toBe(0); // its schedule opens a pool at level 1
    expect([0, 1].map((i) => rules.canAddNewSet('pool', i))).toEqual([false, false]);
    expect(rules.newSetChoices('pool', 0)[0]?.block).toBe('Level 1 takes a primary and a secondary power');
    expect(rules.canAddNewSet('pool', 2)).toBe(true);
  });

  it("gives every enhancement set in a converter group a rarity on every server, Thunderspy's second archetype group too", () => {
    // a set in no converter group (Thunderspy's Subaluwa) has no rarity in the game either
    for (const gd of [hc, thunderspyGd]) {
      const unrated = gd.boostSets.filter((s) => (s.conv ?? []).length && !setRarity(s)).map((s) => s.n);
      expect(unrated, gd.serverId).toEqual([]);
    }
  });
});

describe('Thunderspy set bonuses', () => {
  it('counts its +Damage bonuses: Affected mods of a power aimed at the caster, not Caster mods', () => {
    const at = thunderspyGd.archetypeByName.get('class_blaster')!;
    const build = newBuild({
      dataVersion: thunderspyGd.core.manifest.dataVersion,
      at: at.id,
      origin: thunderspyGd.core.origins[0]!.id,
      alignment: 'Hero',
      primary: thunderspyGd.setByName.get('blaster_ranged.fire_blast')!.id,
      secondary: thunderspyGd.setByName.get('blaster_support.fire_manipulation')!.id,
      pickCount: thunderspyGd.core.schedule.power.length,
    });
    const boostSet = thunderspyGd.boostSets.find((s) => s.n === 'Defiant_Barrage')!;
    // two pieces in one power: the 2-piece bonus is Set_Bonus.Set_Bonus.Increased_Damage_3
    const levels = [0, thunderspyGd.core.schedule.slot[0]!]; // the power's own slot, then the first slot the schedule grants
    build.picks[0] = {
      power: thunderspyGd.powerByName.get('blaster_ranged.fire_blast.flares')!.id,
      level: 0,
      slots: [0, 1].map((l) => ({ level: levels[l]!, enh: { boost: boostSet.slots[l]![0]! } })),
    };
    const rules = new BuildRules(thunderspyGd, build);
    expect(rules.issues()).toEqual([]);
    const totals = computeTotals(thunderspyGd, rules, build);
    expect(totals.lines.get('dmg.00')?.value ?? 0).toBeGreaterThan(0);
    expect(totals.setGroups.find((g) => g.boostSet.n === 'Defiant_Barrage')?.figures.map((s) => s.label)).toContain(
      'Damage',
    );
  });
});

describe('Thunderspy enhancement levels (its client, not the source)', () => {
  // The Crafted Accuracy IO's boost power.
  const inventionBoost = (gd: typeof thunderspyGd) => gd.powerByName.get('boosts.crafted_accuracy.crafted_accuracy')!;
  // The Magic Accuracy single-origin enhancement's boost power.
  const so = (gd: typeof thunderspyGd) => gd.powerByName.get('boosts.magic_accuracy.magic_accuracy')!;

  it('works an IO or set piece only at or above its own level (power_MinBoostUseLevel)', () => {
    expect(levelsAbove(hc)).toBe(3);
    expect(levelsAbove(thunderspyGd)).toBe(0);
    for (const [gd, at47] of [
      [hc, 1],
      [thunderspyGd, 0],
    ] as const) {
      const boost = inventionBoost(gd);
      expect(effectiveness(gd, boost, { boost: boost.id, ioLevel: 49 }, 46), gd.serverId).toBe(at47);
      expect(effectiveness(gd, boost, { boost: boost.id, ioLevel: 49 }, 49), gd.serverId).toBe(1);
    }
  });

  it('keeps TO/DO/SO-style pieces at full strength at any level: its tables are 50 flat entries', () => {
    expect(thunderspyGd.core.boostEffect.above).toHaveLength(50);
    for (const rel of [-10, -3, 0, 3, 10]) {
      const boost = so(thunderspyGd);
      expect(effectiveness(thunderspyGd, boost, { boost: boost.id, rel }, 30), String(rel)).toBe(1);
    }
    // Homecoming's: +/- 3 levels, 5% a level above, 10% a level below
    const h = so(hc);
    expect(effectiveness(hc, h, { boost: h.id, rel: 3 }, 30)).toBeCloseTo(1.15);
    expect(effectiveness(hc, h, { boost: h.id, rel: -10 }, 30)).toBe(0);
  });
});

describe('Thunderspy and the other server', () => {
  it('carries the origin over by name: each server numbers origins on its own', () => {
    for (const originData of hc.core.origins) {
      const there = thunderspyGd.core.origins.find((x) => x.n === originData.n);
      expect(carryOrigin(originData.id, hc.core.origins, thunderspyGd.core.origins), originData.n).toBe(there?.id);
    }
    expect(carryOrigin(undefined, hc.core.origins, thunderspyGd.core.origins)).toBeUndefined();
    // no old data to read the name from: the id is only kept when the new data has it
    expect(carryOrigin(thunderspyGd.core.origins[0]!.id, undefined, thunderspyGd.core.origins)).toBe(
      thunderspyGd.core.origins[0]!.id,
    );
    expect(carryOrigin(99999, undefined, thunderspyGd.core.origins)).toBeUndefined();
  });

  it("refuses a code whose version is one server's at an address naming another, in words", () => {
    const p = wrongServer(thunderspy, homecoming);
    expect(p).toBeInstanceOf(ImportProblem);
    expect(p.reason).toBe("the build was made on Thunderspy's game data, but the link's address names Homecoming");
    expect(p.fix).toBe('Open it on Thunderspy: change "/Homecoming/" in the link to "/Thunderspy/".');
  });

  it('refuses Mids on Thunderspy before fetching anything, and points Mids builds to Homecoming', async () => {
    await expect(loadMidsMap(thunderspyGd)).rejects.toBeInstanceOf(ImportProblem);
    const p = midsUnavailable(thunderspy);
    expect(p.reason).toBe("MidsReborn has no Thunderspy database, so Thunderspy builds can't come from or go to Mids");
    expect(p.fix).toContain('A Mids build made for Homecoming imports after switching to Homecoming on New Build.');
  });

  it('refuses a /build_save file on Thunderspy and says where it goes', () => {
    const p = noBuildSave(
      thunderspy,
      SERVERS.filter((s) => s.buildSave),
    );
    expect(p.reason).toBe("a /build_save file comes from Homecoming's game client, not Thunderspy's");
    expect(p.fix).toBe('Switch to Homecoming on New Build, then import it there.');
  });

  it('names only what Thunderspy reads when pasted text is no build, and refuses Mids text as Mids', () => {
    // Homecoming's sentence is unchanged; Thunderspy's names share links only
    expect(readableOn(homecoming)).toBe(READABLE);
    expect(readableOn(thunderspy)).toBe('On Thunderspy the planner reads share links from this site only.');
    expect(readableOn({ label: 'X', midsDb: 'X' })).toBe(
      'On X the planner reads share links from this site, Mids share codes (starting with |MBD; or |MxDz;) and Mids .mbd files.',
    );
    expect(readableOn({ label: 'X', buildSave: true })).toBe(
      "On X the planner reads share links from this site and the game's /build_save file (build.txt).",
    );
    for (const junk of [
      'hello there',
      'eJxjZGRk4BZjDwlWcMssSmWQmGXMwMDIwLDWCEzhAqwlxZa6ZgwAzpwFxw',
      '\u0000\u0001binary',
    ]) {
      const p = notReadableOn(thunderspy, junk);
      expect(p.reason).toBe("it isn't a build the planner recognizes");
      expect(p.fix).toBe('On Thunderspy the planner reads share links from this site only.');
    }
    for (const mids of ['|MBD;123;456;789;BASE64;|abc', '|MxDz;1;2;3;HEX;|00', ' {"BuiltWith": {}}', '{ damaged']) {
      expect(notReadableOn(thunderspy, mids).reason).toBe(midsUnavailable(thunderspy).reason);
    }
    // the limits every import has hold here too
    expect(notReadableOn(thunderspy, '  ').reason).toBe("there's nothing to import");
    expect(notReadableOn(thunderspy, 'x'.repeat(2_000_001)).reason).toBe(
      "it's too long to be a build (over 2 MB of text)",
    );
  });

  it('gives no Patron note on Thunderspy: its text and link describe Homecoming', () => {
    const patron = thunderspyGd.core.archetypes
      .flatMap((a) => thunderspyGd.setsInCategory(a.cats.epic))
      .find((s) => isPatronSet(thunderspyGd, s));
    // release 9.6 has them (30); a release without any must fail here, not pass having checked nothing
    expect(patron, 'a Patron pool in the Thunderspy data').toBeDefined();
    const at = thunderspyGd.core.archetypes.find((a) => thunderspyGd.setsInCategory(a.cats.epic).includes(patron!))!;
    const build = walkTo50(
      thunderspyGd,
      at.n,
      startingSets(thunderspyGd, at.cats.pri, at)[0]!.id,
      startingSets(thunderspyGd, at.cats.sec, at)[0]!.id,
    );
    const note = patronArcNote(thunderspyGd, { ...build, alignment: 'Hero' }, patron!);
    expect(note).toBeNull();
    expect(patronArcNote(thunderspyGd, { ...build, alignment: 'Praetorian' }, patron!)).toBeNull();
  });
});

describe('Thunderspy Arachnos respec', () => {
  // its client's LevelUpRespecs: [24] for both Arachnos classes and none for any other (checked
  // against the decoded client by the pipeline's forced_respec_warnings)
  it('plans only Arachnos Soldier and Widow as Respec builds, from their respec at 24', () => {
    const forced = thunderspyGd.core.archetypes
      .filter((a) => levelUpRespec(thunderspyGd, a) !== undefined)
      .map((a) => a.n)
      .sort();
    expect(forced).toEqual(['Class_Arachnos_Soldier', 'Class_Arachnos_Widow']);
    for (const n of forced) {
      const at = thunderspyGd.archetypeByName.get(n.toLowerCase())!;
      expect(levelUpRespec(thunderspyGd, at)).toBe(23); // 0-based level 24
      expect(respecOnlyNote(thunderspyGd, at)?.title).toBe('Respec at Level 24');
    }
    expect(respecOnlyNote(thunderspyGd, thunderspyGd.archetypeByName.get('class_primalist')!)).toBeNull();
  });
});
