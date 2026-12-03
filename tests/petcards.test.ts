/**
 * The Pets and Minions cards (engine/petcards.ts) from the version's real pets file
 * (henchmen/<version>.json): which pets a build's powers make at a level, what upgrades give them,
 * the summon's slotting and the build's pet aura IOs, and the file's own shape check and fetch.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GameData, HENCHMEN_FOLDER, loadGameData } from '../src/data/gamedata.ts';
import { serverById } from '../src/data/servers.ts';
import { readHenchmenFile } from '../src/data/henchmen.ts';
import { newBuild, type Build } from '../src/engine/build.ts';
import { makesPets, petCards, petEntries, type PetCard } from '../src/engine/petcards.ts';
import { buffsPets } from '../src/engine/pettotals.ts';
import { setPetOn } from '../src/engine/actions.ts';
import { evalRequirement } from '../src/engine/requirement.ts';
import { powerInfo, segText } from '../src/engine/powerinfo.ts';
import type { Power } from '../src/data/types.ts';
import { BuildRules } from '../src/engine/rules.ts';
import { computeTotals } from '../src/engine/totals.ts';
import { petCount } from '../src/ui/components/PetCard.tsx';
import { dataDirectory, loadData, loadVersionIndex, pid, sid, withHenchmen } from './helpers/data.ts';

const gd = withHenchmen(loadData());
const P = gd.core.schedule.power;
// Reads the version's real pets file as plain JSON.
const raw = (): Record<string, unknown> =>
  JSON.parse(
    readFileSync(join(dataDirectory(), 'henchmen', `${gd.core.manifest.dataVersion}.json`), 'utf-8'),
  ) as Record<string, unknown>;

/** A Mastermind with every power of its primary picked as early as allowed (both upgrades included). */
function mastermind(primary: string, skip: readonly string[] = []): Build {
  const primaryPowerSet = gd.setByName.get(`mastermind_summon.${primary.toLowerCase()}`)!;
  const build = newBuild({
    dataVersion: gd.core.manifest.dataVersion,
    at: gd.archetypeByName.get('class_mastermind')!.id,
    origin: gd.core.origins[0]!.id,
    alignment: 'Villain',
    primary: primaryPowerSet.id,
    secondary: sid(gd, 'Mastermind_Buff.Force_Field'),
    pickCount: P.length,
  });
  let i = 0;
  primaryPowerSet.p.forEach((id, k) => {
    if (skip.includes(gd.power(id).n)) return;
    while (P[i]! < (primaryPowerSet.av[k] ?? 0)) i++;
    build.picks[i] = { power: id, level: P[i]!, slots: [{ level: P[i]! }] };
    i++;
  });
  return build;
}

/** @return The version's data without its pets or real pets files (as the site has it before they come). */
const bareData = () =>
  new GameData({
    core: gd.core,
    powerSets: [...gd.setById.values()],
    powers: [...gd.powerById.values()].filter((p) => p.type !== 'Boost'),
    boosts: { boosts: gd.boosts, bonusPowers: gd.bonusPowers, sets: gd.boostSets },
  });

// The pet cards of a build at a combat level (0-based, 49 is level 50).
const cards = (build: Build, level = 49) => petCards(gd, new BuildRules(gd, build), build, level);
// The card with a name; fails the test when there is none.
const card = (cs: readonly PetCard[], name: string) => cs.find((c) => c.name === name)!;
// The attack of a card with a name, if it has one.
const attack = (c: PetCard, name: string) => c.attacks.find((a) => a.name === name);
// The pick holding a power.
const pickOf = (build: Build, power: string) => build.picks.find((p) => p?.power === pid(gd, power))!;
/** @return A henchman minion's maximum hit points at level 50, from its class. */
const minionHp = () => GameData.attribAt(gd.henchmen!.classes['Class_Henchman_Minion']!.max!, 'HitPoints', 49);
/** @return A card's defense line of a type ("Melee"). */
const defenseLine = (c: PetCard, label: string) =>
  [...c.totals.lines.values()].find((l) => l.key.startsWith('def.') && l.label === label);
/** @return The damage types a card has resistance to, in the totals' order, leaving one source out. */
const resistanceTypes = (c: PetCard, without = '') =>
  [...c.totals.lines.values()]
    .filter((l) => /^res\.\d+$/.test(l.key) && l.sources.some((x) => x.name !== without && x.value !== 0))
    .sort((a, b) => a.key.localeCompare(b.key))
    .map((l) => l.label);
/** @return Every source of a card's stats with a name. */
const sourcesNamed = (c: PetCard, name: string) =>
  [...c.totals.lines.values()].flatMap((l) => l.sources.filter((s) => s.name === name));
/** @return The names of every source of a card's stats line. */
const sourceNames = (c: PetCard, key: string) => (c.totals.lines.get(key)?.sources ?? []).map((s) => s.name);

describe('which pets a build makes', () => {
  it('spawns as many as the combat level allows (Battle Drones: 1, 2 from level 6, 3 from 18)', () => {
    const build = mastermind('Robotics');
    // How many Battle Drones the build spawns at a combat level.
    const drones = (level: number) => card(cards(build, level), 'Battle Drone').sources[0]!.count;
    expect(drones(0)).toBe(1);
    expect(drones(4)).toBe(1);
    expect(drones(5)).toBe(2);
    expect(drones(16)).toBe(2);
    expect(drones(17)).toBe(3);
    expect(drones(49)).toBe(3);
  });

  it('lists every henchman of the seven primaries at level 50, each with an attack that hurts', () => {
    const want: Record<string, string[]> = {
      Robotics: ['Battle Drone', 'Protector Bot', 'Maintenance Drone', 'Assault Bot'],
      Ninjas: ['Genin', 'Jounin', 'Oni'],
      Mercenaries: ['Soldier', 'Medic', 'Spec Ops', 'Commando'],
      Necromancy: ['Zombie', 'Grave Knight', 'Lich'],
      Demon_Summoning: [
        'Fiery Demonling',
        'Cold Demonling',
        'Hellfire Demonling',
        'Ember Demon',
        'Hellfire Gargoyle',
        'Demon Prince',
      ],
      Thugs: ['Punk', 'Arsonist', 'Enforcers', 'Bruiser'],
      Beast_Mastery: ['Howler Wolf', 'Alpha Howler Wolf', 'Lioness', 'Dire Wolf'],
    };
    for (const [primary, names] of Object.entries(want)) {
      const cs = cards(mastermind(primary));
      for (const n of names) {
        const c = card(cs, n);
        expect(c, `${primary}: ${n}`).toBeDefined();
        expect(c.totals.hpMax, n).toBeGreaterThan(500);
        expect(
          c.attacks.some((a) => a.damage.base > 0),
          n,
        ).toBe(true);
      }
    }
  });

  it("runs a henchman at its creator's level, on its class's tables", () => {
    const drone = card(cards(mastermind('Robotics')), 'Battle Drone');
    expect(drone.level).toBe(49);
    expect(drone.totals.hpMax).toBeCloseTo(minionHp(), 3);
    expect(drone.totals.hpMax).toBeCloseTo(578.28, 2);
    // Laser Burst: 0.334 x Ranged_Damage, ticking every 0.25 s over 0.51 s (three ticks)
    const tableValue = -gd.classTable('Class_Henchman_Minion', 'Ranged_Damage', 49);
    expect(attack(drone, 'Laser Burst')!.damage.base).toBeCloseTo(3 * 0.334 * tableValue, 2);
  });

  it('asks for the real pets file only for a build that makes a pet', () => {
    // A build's entries, as the pets-file check reads them.
    const rules = (build: Build) => new BuildRules(gd, build).entries();
    expect(makesPets(gd, rules(mastermind('Robotics')))).toBe(true);
    const scrapper = newBuild({
      dataVersion: gd.core.manifest.dataVersion,
      at: gd.archetypeByName.get('class_scrapper')!.id,
      origin: gd.core.origins[0]!.id,
      alignment: 'Hero',
      primary: sid(gd, 'Scrapper_Melee.Broad_Sword'),
      secondary: sid(gd, 'Scrapper_Defense.Super_Reflexes'),
      pickCount: P.length,
    });
    expect(makesPets(gd, rules(scrapper))).toBe(false);
    expect(petCards(gd, new BuildRules(gd, scrapper), scrapper, 49)).toEqual([]);
    // Rain of Fire's only pet is a pseudo-pet the pets file lists: no real pets file for it
    const blaster = newBuild({
      dataVersion: gd.core.manifest.dataVersion,
      at: gd.archetypeByName.get('class_blaster')!.id,
      origin: gd.core.origins[0]!.id,
      alignment: 'Hero',
      primary: sid(gd, 'Blaster_Ranged.Fire_Blast'),
      secondary: sid(gd, 'Blaster_Support.Fire_Manipulation'),
      pickCount: P.length,
    });
    blaster.picks[20] = {
      power: pid(gd, 'Blaster_Ranged.Fire_Blast.Rain_of_Fire'),
      level: P[20]!,
      slots: [{ level: P[20]! }],
    };
    expect(makesPets(gd, rules(blaster))).toBe(false);
    // without the pets file to tell them apart, any power that makes a pet counts
    const bare = bareData();
    expect(makesPets(bare, new BuildRules(bare, blaster).entries())).toBe(true);
  });
});

describe('upgrades follow the build', () => {
  it('gives a henchman what Equip and Upgrade grant only once the build has them', () => {
    // Supremacy left out: it gives every pet resistance too
    const full = card(cards(mastermind('Robotics')), 'Battle Drone');
    expect(attack(full, 'Heavy Laser Burst')).toBeDefined(); // Equip Robot
    expect(attack(full, 'Full Auto Laser')).toBeDefined(); // Upgrade Robot
    expect(resistanceTypes(full, 'Supremacy (yours)')).toEqual(['Lethal', 'Cold', 'Psionic']); // Equip Robot's Resistance
    const bare = card(
      cards(
        mastermind('Robotics', ['Mastermind_Summon.Robotics.Equip_Robot', 'Mastermind_Summon.Robotics.Upgrade_Robot']),
      ),
      'Battle Drone',
    );
    expect(attack(bare, 'Heavy Laser Burst')).toBeUndefined();
    expect(attack(bare, 'Full Auto Laser')).toBeUndefined();
    expect(resistanceTypes(bare, 'Supremacy (yours)')).toEqual([]);
    // at a level before Upgrade Robot is taken, only Equip Robot's attacks
    const build = mastermind('Robotics');
    const at20 = card(
      cards(build, pickOf(build, 'Mastermind_Summon.Robotics.Upgrade_Robot').level - 1),
      'Battle Drone',
    );
    expect(attack(at20, 'Heavy Laser Burst')).toBeDefined();
    expect(attack(at20, 'Full Auto Laser')).toBeUndefined();
  });

  it("takes away what an upgrade revokes (Equip Thugs trades the Punk's Pistol for Pistols)", () => {
    const punk = card(cards(mastermind('Thugs')), 'Punk');
    expect(attack(punk, 'Pistols')).toBeDefined();
    expect(attack(punk, 'Pistol')).toBeUndefined();
    const raw = card(
      cards(mastermind('Thugs', ['Mastermind_Summon.Thugs.Equip_Thugs', 'Mastermind_Summon.Thugs.Upgrade_Equipment'])),
      'Punk',
    );
    expect(attack(raw, 'Pistol')).toBeDefined();
  });
});

describe('what a card counts', () => {
  it("enhances every pet power, upgrades' included, by the summon's slotting", () => {
    const build = mastermind('Robotics');
    const so = gd.powerByName.get('boosts.generic_damage.generic_damage')!;
    pickOf(build, 'Mastermind_Summon.Robotics.Battle_Drones').slots = [{ level: 0, enh: { boost: so.id, rel: 0 } }];
    const drone = card(cards(build), 'Battle Drone');
    for (const displayName of ['Laser Burst', 'Heavy Laser Burst', 'Full Auto Laser']) {
      const a = attack(drone, displayName)!;
      expect(a.damage.enhanced, displayName).toBeGreaterThan(a.damage.base);
    }
  });

  it("adds a pet aura IO slotted anywhere to every pet's defense", () => {
    const build = mastermind('Robotics');
    const edict = gd.powerByName.get('boosts.crafted_edict_of_the_master_f.crafted_edict_of_the_master_f')!;
    pickOf(build, 'Mastermind_Summon.Robotics.Battle_Drones').slots = [
      { level: 0, enh: { boost: edict.id, ioLevel: 49 } },
    ];
    for (const c of cards(build)) {
      expect(defenseLine(c, 'Melee')?.sources.find((s) => s.name === 'Edict of the Master')?.value, c.name).toBeCloseTo(
        0.05,
        6,
      );
    }
  });

  it('leaves out a spawn shield and counts a heal for a friend as no attack', () => {
    const cs = cards(mastermind('Robotics'));
    // Materialization's 100% defense lasts 15 s after the drone spawns
    expect(sourcesNamed(card(cs, 'Battle Drone'), 'Materialization')).toEqual([]);
    // the Maintenance Drone's Repair takes its own hit points to heal a friend
    const drone = card(cs, 'Maintenance Drone');
    expect(attack(drone, 'Repair')).toBeUndefined();
    expect(drone.powers.map((p) => p.name)).toContain('Repair');
  });

  it("leaves the pet's own regeneration out of its powers' lines (the Maintenance Drone's can't-regenerate)", () => {
    const drone = card(cards(mastermind('Robotics')), 'Maintenance Drone');
    const text = [...drone.attacks, ...drone.powers].flatMap((p) =>
      p.lines.map((l) => l.line.map((s) => s.text).join('')),
    );
    expect(text.some((t) => /regeneration/i.test(t))).toBe(false);
    expect(text.some((t) => /100000000/.test(t))).toBe(false);
  });

  it("reads a table the pet's class lacks as 1, as the client (the Assault Bot's Conserve Power: +100%)", () => {
    // Melee_One: no pet class has it (class_GetNamedTableValue returns 1.0 then)
    expect(gd.classTable('Class_Henchman_Minion', 'Melee_One', 49)).toBe(1);
    expect(gd.classTable('Class_Henchman_Minion', 'Melee_Ones', 49)).toBe(1); // a real table, all ones
    // an archetype's missing table still reads 0, and so does a class nobody has
    expect(gd.classTable('Class_Mastermind', 'No_Such_Table', 49)).toBe(0);
    expect(gd.classTable('Class_No_Such_Class', 'Melee_One', 49)).toBe(0);
    const bot = card(cards(mastermind('Robotics')), 'Assault Bot');
    const conserve = bot.powers.find((p) => p.name === 'Conserve Power')!;
    const lines = conserve.lines.map((l) => l.line.map((s) => s.text).join(''));
    expect(lines.some((t) => t.includes('+100.00%') && /Endurance Cost/.test(t))).toBe(true);
  });

  it("leaves the Singularity's Gravitational Pull as it was: the other missing table (Ones) is an Expression's, which reads none", () => {
    const power = gd.henchmen!.powers['Pets.Singularity.Gravitational_Pull']! as unknown as Power;
    expect(power.eff![0]!.m![0]).toMatchObject({ t: 'Expression', tbl: 'Ones' });
    expect(gd.classTable('Class_Minion_Pets', 'Ones', 49)).toBe(1); // the class lacks it
    const at = gd.archetypeByName.get('class_controller')!;
    // The effect lines of Gravitational Pull's power info, as the Singularity's creator sees them.
    const lines = () =>
      powerInfo(gd, at, power, 49, null, { classKey: 'Class_Minion_Pets', creator: 'Class_Controller' }).effects.map(
        (e) => segText(e.line),
      );
    const now = lines();
    const spy = vi.spyOn(gd, 'classTable').mockReturnValue(0);
    try {
      expect(lines()).toEqual(now);
    } finally {
      spy.mockRestore();
    }
  });

  it('shares one card among pets of one name and numbers, each source and weapon counted', () => {
    const posse = card(cards(mastermind('Thugs')), 'Posse');
    const gangWar = posse.sources.find((s) => s.from === 'Gang War')!;
    expect(gangWar).toMatchObject({ count: 6, extra: 7, duration: 60 });
    // each posse member carries one weapon: an attack says how many have it
    expect(posse.attacks.every((a) => a.users !== undefined && a.users > 0)).toBe(true);
    expect(cards(mastermind('Thugs')).filter((c) => c.name === 'Posse')).toHaveLength(1);
  });
});

describe('the real pets file', () => {
  it('takes the published file whole', () => {
    const f = readHenchmenFile(raw())!;
    expect(f).not.toBeNull();
    expect(f.pets['MastermindPets_Droid']!.dn).toBe('Battle Drone');
    // its powers become Power records the power info can run (no id: no build names them)
    expect(f.powers['Mastermind_Pets.Droid.Laser_Burst']).toMatchObject({
      id: -1,
      n: 'Mastermind_Pets.Droid.Laser_Burst',
      type: 'Click',
    });
    // a name like "constructor" finds nothing
    expect(f.makes['constructor']).toBeUndefined();
  });

  it('refuses a file with any part malformed or naming what it lacks', () => {
    // Reads the real pets file after `edit` has damaged a copy of it.
    const bad = (edit: (r: Record<string, unknown>) => void) => {
      const r = raw();
      edit(r);
      return readHenchmenFile(r);
    };
    expect(readHenchmenFile(null)).toBeNull();
    expect(readHenchmenFile([])).toBeNull();
    expect(bad((r) => delete r.makes)).toBeNull();
    expect(bad((r) => ((r.pets as Record<string, { p: unknown }>)['MastermindPets_Droid']!.p = 'x'))).toBeNull();
    expect(
      bad((r) => ((r.pets as Record<string, { p: string[] }>)['MastermindPets_Droid']!.p = ['Nowhere.Power'])),
    ).toBeNull();
    expect(
      bad(
        (r) => ((r.makes as Record<string, unknown>)['Mastermind_Summon.Robotics.Battle_Drones'] = [{ pet: 'Nobody' }]),
      ),
    ).toBeNull();
    expect(
      bad((r) => ((r.powers as Record<string, { type: unknown }>)['Mastermind_Pets.Droid.Laser_Burst']!.type = 3)),
    ).toBeNull();
    expect(
      bad(
        (r) =>
          ((r.classes as Record<string, { mod: Record<string, number> }>)['Class_Henchman_Minion']!.mod[
            'ranged_damage'
          ] = 1e9),
      ),
    ).toBeNull();
    expect(
      bad(
        (r) =>
          ((r.classes as Record<string, { resMax: unknown }>)['Class_Henchman_Minion']!.resMax = { DamageType00: 'x' }),
      ),
    ).toBeNull();
    expect(bad((r) => (r.collective = { 'Mastermind_Pets.Protector.Force_Shield': ['0'] }))).toBeNull();
    expect(bad((r) => ((r.pets as Record<string, { grp: unknown }>)['MastermindPets_Droid']!.grp = 7))).toBeNull();
  });

  it('is fetched once, only when asked for, and a bad one shows no cards', async () => {
    const fresh = bareData();
    const load = vi.fn(() => void fresh.setHenchmen({ makes: 'broken' }));
    fresh.setHenchmenLoader(load);
    expect(load).not.toHaveBeenCalled();
    fresh.requestHenchmen();
    fresh.requestHenchmen();
    expect(load).toHaveBeenCalledTimes(1);
    expect(fresh.henchmen).toBeNull();
    const heard = vi.fn();
    fresh.subscribeHenchmen(heard);
    expect(fresh.setHenchmen(raw())).toBe(true);
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it("reads a henchman class's tables after the pets file's", () => {
    expect(gd.classTable('Class_Henchman_Boss', 'Ranged_Damage', 49)).toBeLessThan(0);
    expect(gd.classTable('Class_Blaster', 'Ranged_Damage', 49)).toBe(
      gd.table(gd.archetypeByName.get('class_blaster')!, 'Ranged_Damage', 49),
    );
  });
});

describe('target.VillainName>', () => {
  it("tests the target's villain def, and answers 0 without one", () => {
    const tokens = ['MastermindPets_Droid', 'target.VillainName>'];
    const base = { ownsPower: () => false, ownsSet: () => false, prop: () => 0 };
    expect(evalRequirement(tokens, base)).toBe(false);
    expect(
      evalRequirement(tokens, { ...base, targetVillain: (villainName) => villainName === 'MastermindPets_Droid' }),
    ).toBe(true);
    expect(
      evalRequirement(tokens, {
        ...base,
        targetVillain: (villainName) => villainName === 'MastermindPets_Assault_Bot',
      }),
    ).toBe(false);
  });
});

describe('what the wiki check found (Homecoming i28p4)', () => {
  it("keeps a power an upgrade revokes and grants back (Upgrade Equipment: the Enforcer's Maneuvers)", () => {
    const enforcer = card(cards(mastermind('Thugs')), 'Enforcers');
    const melee = defenseLine(enforcer, 'Melee');
    expect(melee?.sources.map((s) => s.name)).toContain('Maneuvers');
    expect(melee!.value).toBeGreaterThan(0);
  });

  it("counts the max hit points a pet's own powers give or take", () => {
    // A Necromancy Mastermind's Zombie maximum hit points, with the named powers left out of its picks.
    const zombies = (skip: string[] = []) => card(cards(mastermind('Necromancy', skip)), 'Zombie').totals.hpMax;
    const base = minionHp();
    expect(
      zombies(['Mastermind_Summon.Necromancy.Enchant_Undead', 'Mastermind_Summon.Necromancy.Dark_Empowerment']),
    ).toBeCloseTo(base, 2);
    expect(zombies()).toBeGreaterThan(base); // Dark Empowerment's extra hit points
    expect(card(cards(mastermind('Thugs')), 'Posse').totals.hpMax).toBeLessThan(base); // the posse's -MaxHP
  });

  it("shows a grant that needs a meter, with its condition (a Grave Knight's Disembowel)", () => {
    const knight = card(cards(mastermind('Necromancy')), 'Grave Knight');
    expect(attack(knight, 'Disembowel')?.when).toMatch(/Rage is above 0\.5/);
    expect(attack(knight, 'Head Splitter')?.when).toBeUndefined();
  });

  it("says what a pet's own summon makes (Upgrade Robot's Seeker Drones)", () => {
    const bot = card(cards(mastermind('Robotics')), 'Protector Bot');
    const seekers = bot.powers.find((p) => p.name === 'Seeker Drones');
    expect(seekers?.lines.map((l) => l.line.map((x) => x.text).join(''))).toEqual(['Summons 2 Seeker Drone for 4m 0s']);
  });

  it('names the henchman Soul Extraction must be used on, and spreads Hell on Earth over 90 s', () => {
    const ghosts = cards(mastermind('Necromancy')).filter((c) => c.sources[0]!.from === 'Soul Extraction');
    expect(ghosts.map((c) => [c.name, c.sources[0]!.on, c.sources[0]!.count])).toEqual([
      ['Wraith', 'Lich', 1],
      ['Tortured Soul', 'Grave Knight', 1],
      ['Spirit', 'Zombie', 1],
    ]);
    const hellfire = card(cards(mastermind('Demon_Summoning')), 'Living Hellfire').sources[0]!;
    expect(hellfire).toMatchObject({ from: 'Hell on Earth', count: 4, extra: 6, over: 90 });
    // a summon's own short spawn delays (Battle Drones' 2 to 4 s) spread nothing
    expect(card(cards(mastermind('Robotics')), 'Battle Drone').sources[0]!.over).toBeUndefined();
  });

  it('leaves a spawn shield out of the other powers', () => {
    expect(card(cards(mastermind('Robotics')), 'Battle Drone').powers.map((p) => p.name)).not.toContain(
      'Materialization',
    );
  });

  it("works a row's card out only when it is first asked for, and once", () => {
    const build = mastermind('Robotics');
    const rows = petEntries(gd, new BuildRules(gd, build), build, 49);
    expect(rows.map((r) => [r.name, petCount(r.sources)])).toEqual([
      ['Battle Drone', 'x3'],
      ['Protector Bot', 'x2'],
      ['Maintenance Drone', 'x1'],
      ['Assault Bot', 'x1'],
    ]);
    const first = rows[0]!.card();
    expect(rows[0]!.card()).toBe(first);
    expect(petCount([{ from: 'X', count: 0, extra: 2 }])).toBe('up to 2');
    expect(petCount([{ from: 'X', count: 6, extra: 7 }])).toBe('x6 (+7)');
  });
});

describe('fetching the real pets file', () => {
  const server = serverById('homecoming')!;
  const version = loadVersionIndex().versions.find((v) => v.id === 'i28p4')!;
  afterEach(() => vi.unstubAllGlobals());

  it('asks again after a network failure, and not after a missing or unreadable file', async () => {
    const cases: [() => Promise<Response>, boolean][] = [
      [() => Promise.reject(new Error('offline')), true],
      [async () => new Response('nope', { status: 404 }), false],
      // a file that answers with something that isn't JSON: not asked for on every build edit
      [async () => new Response('<!doctype html><title>Sign in</title>', { status: 200 }), false],
    ];
    for (const [first, retried] of cases) {
      let asked = 0;
      vi.stubGlobal('fetch', async (url: string) => {
        const path = String(url)
          .split('?')[0]!
          .replace(/^.*?\/data\//, '');
        if (!path.startsWith(`${HENCHMEN_FOLDER}/`)) return new Response(readFileSync(join(dataDirectory(), path)));
        asked++;
        return asked === 1 ? first() : new Response(readFileSync(join(dataDirectory(), path)));
      });
      const fresh = await loadGameData(server, '/x/', version);
      expect(asked).toBe(0); // not before a build asks
      fresh.requestHenchmen();
      await new Promise((r) => setTimeout(r, 0));
      fresh.requestHenchmen();
      await vi.waitFor(() => expect(asked).toBe(retried ? 2 : 1));
      if (retried) await vi.waitFor(() => expect(fresh.henchmen).not.toBeNull());
      else expect(fresh.henchmen).toBeNull();
    }
  });
});

/** @return The build with a power picked in its first free pick (switched on or off when given). */
function withPick(build: Build, power: string, on?: boolean): Build {
  const i = build.picks.findIndex((p) => !p);
  build.picks[i] = {
    power: pid(gd, power),
    level: P[i]!,
    slots: [{ level: P[i]! }],
    ...(on === undefined ? {} : { on }),
  };
  return build;
}

describe("what lands on a pet (the pet pane's stats)", () => {
  it("reads its base values and caps from its class, as a character's from its archetype", () => {
    const drone = card(cards(mastermind('Robotics')), 'Battle Drone');
    expect(drone.totals.regenerationPerSecond).toBeGreaterThan(0);
    expect(drone.totals.speeds.run).toBeGreaterThan(0);
    expect(drone.totals.enduranceMax).toBe(100);
    // a resistance line is capped by its class (ResistanceMax)
    const cap = drone.totals.lines.get('res.01')!.cap!;
    expect(cap).toBeCloseTo(
      GameData.attribAt(gd.henchmen!.classes['Class_Henchman_Minion']!.resMax!, 'DamageType01', 49),
      6,
    );
  });

  it("counts the Mastermind's Supremacy, even with a switch stored off (the inherent always runs)", () => {
    const build = mastermind('Robotics');
    expect(sourceNames(card(cards(build), 'Battle Drone'), 'dmg.00')).toContain('Supremacy (yours)');
    expect(sourceNames(card(cards(build), 'Battle Drone'), 'tohit')).toContain('Supremacy (yours)');
    build.granted[pid(gd, 'Inherent.Inherent.Supremacy')] = { slots: [], on: false };
    expect(sourceNames(card(cards(build), 'Battle Drone'), 'dmg.00')).toContain('Supremacy (yours)');
  });

  it("counts the Mastermind's toggles that reach its pets, and a click only once switched on", () => {
    const build = withPick(mastermind('Robotics'), 'Pool.Leadership.Defense');
    // The Battle Drone's card, made again from the build as it is now.
    const drone = () => card(cards(build), 'Battle Drone');
    expect(defenseLine(drone(), 'Melee')?.sources.map((s) => s.name)).toContain('Maneuvers (yours)');
    withPick(build, 'Mastermind_Buff.Force_Field.Deflection_Shield');
    expect(sourcesNamed(drone(), 'Deflection Shield (yours)')).toEqual([]);
    build.picks.find((p) => p?.power === pid(gd, 'Mastermind_Buff.Force_Field.Deflection_Shield'))!.on = true;
    expect(
      defenseLine(drone(), 'Melee')?.sources.find((s) => s.name === 'Deflection Shield (yours)')?.value,
    ).toBeGreaterThan(0);
  });

  it("counts another pet's aura once for each pet that runs it (two Enforcers' Maneuvers)", () => {
    const cs = cards(mastermind('Thugs'));
    const punk = defenseLine(card(cs, 'Punk'), 'Melee')!;
    const theirs = punk.sources.find((s) => s.name === 'Maneuvers (Enforcers x2)')!;
    const own = defenseLine(card(cs, 'Enforcers'), 'Melee')!.sources;
    // an Enforcer has its own, and the other Enforcer's
    expect(own.map((s) => s.name)).toEqual(expect.arrayContaining(['Maneuvers', 'Maneuvers (Enforcers)']));
    expect(theirs.value).toBeCloseTo(2 * own.find((s) => s.name === 'Maneuvers')!.value, 6);
  });

  it("counts a pet's click buff it can keep up until switched off, and a collective one once whoever casts it", () => {
    const build = mastermind('Robotics');
    // How many Force Shield (Protector Bot) sources a card has, single and doubled together.
    const named = (c: PetCard) =>
      sourcesNamed(c, 'Force Shield (Protector Bot)').length +
      sourcesNamed(c, 'Force Shield (Protector Bot x2)').length;
    expect(named(card(cards(setPetOn(build, 'Mastermind_Pets.Protector.Force_Shield', false)), 'Battle Drone'))).toBe(
      0,
    );
    const cs = cards(build);
    // two Protector Bots cast it; its defense stacks once whoever casts it (CasterStackType Collective)
    const melee = defenseLine(card(cs, 'Battle Drone'), 'Melee')!.sources;
    expect(melee.filter((s) => s.name.startsWith('Force Shield')).map((s) => s.name)).toEqual([
      'Force Shield (Protector Bot)',
    ]);
    // a Protector Bot has its own, and no second copy from the other
    const bot = defenseLine(card(cs, 'Protector Bot'), 'Melee')!.sources;
    expect(bot.filter((s) => s.name.startsWith('Force Shield')).map((s) => s.name)).toEqual(['Force Shield']);
  });

  it('applies no upgrade switched off in the overview', () => {
    const build = mastermind('Robotics');
    pickOf(build, 'Mastermind_Summon.Robotics.Equip_Robot').on = false;
    const drone = card(cards(build), 'Battle Drone');
    expect(attack(drone, 'Heavy Laser Burst')).toBeUndefined();
    expect(attack(drone, 'Full Auto Laser')).toBeDefined(); // Upgrade Robot is still on
  });

  it("holds regeneration at the class minimum (the Maintenance Drone can't regenerate)", () => {
    const drone = card(cards(mastermind('Robotics')), 'Maintenance Drone');
    expect(drone.totals.lines.get('regen')!.value).toBeLessThan(-1000); // its -999999 sentinel
    expect(drone.totals.regenerationPerSecond).toBe(0);
    expect(drone.totals.regenerationPerSecondRaw).toBeLessThan(0); // shown as no loss, not as a cap passed
  });

  it('counts every earned copy of a set bonus that reaches pets (Decimation in two attacks)', () => {
    const build = mastermind('Robotics');
    const boostSet = gd.boostSets.find((x) => x.n === 'Decimation')!;
    const boostIds = [boostSet.slots[0]![0]!, boostSet.slots[1]![0]!];
    for (const power of [
      'Mastermind_Summon.Robotics.Pulse_Rifle_Blast',
      'Mastermind_Summon.Robotics.Pulse_Rifle_Burst',
    ]) {
      const pick = pickOf(build, power);
      pick.slots = boostIds.map((boost, i) => ({ level: pick.level + i, enh: { boost, ioLevel: 49 } }));
    }
    const named = sourcesNamed(card(cards(build), 'Battle Drone'), 'Decimation (2)');
    expect(named.length).toBeGreaterThan(0);
    // each line it reaches has two copies, one per power that earns it
    const perLine = new Map<number, number>();
    for (const line of card(cards(build), 'Battle Drone').totals.lines.values()) {
      const count = line.sources.filter((x) => x.name === 'Decimation (2)').length;
      if (count) perLine.set(count, (perLine.get(count) ?? 0) + 1);
    }
    expect([...perLine.keys()]).toEqual([2]);
  });

  it("says which powers can move a stat (the pane's switches)", () => {
    const drone = card(cards(mastermind('Robotics')), 'Battle Drone');
    expect(buffsPets(gd, attack(drone, 'Laser Burst')!.power)).toBe(false);
    expect(buffsPets(gd, gd.henchmen!.powers['Mastermind_Pets.Thug_Lt.Maneuvers']!)).toBe(true);
    expect(buffsPets(gd, gd.henchmen!.powers['Mastermind_Pets.Protector.Force_Shield']!)).toBe(true);
  });
});

describe("a buff its data gives to the others, not its caster (Grant Cover's defense)", () => {
  // The group requires `entref target> entref source> eq !`. A pet is not the caster, so it gets the
  // defense, as it gets Maneuvers'; the totals' context (where the target is the caster) must not
  // carry over to a power aimed at a pet. Same data on both servers.
  for (const serverId of ['homecoming', 'thunderspy'] as const) {
    it(`reaches a ${serverId === 'homecoming' ? 'Homecoming' : 'Thunderspy'} Brute's Mu Striker`, () => {
      const data = withHenchmen(loadData(undefined, serverId), serverId);
      const S = data.core.schedule.power;
      const build = newBuild({
        ...(serverId === 'thunderspy' ? { server: serverId } : {}),
        dataVersion: data.core.manifest.dataVersion,
        at: data.archetypeByName.get('class_brute')!.id,
        origin: data.core.origins[0]!.id,
        alignment: 'Villain',
        primary: sid(data, 'Brute_Melee.Super_Strength'),
        secondary: sid(data, 'Brute_Defense.Shield_Defense'),
        pickCount: S.length,
      });
      const names = [
        'Brute_Melee.Super_Strength.Jab',
        'Brute_Defense.Shield_Defense.Deflection',
        'Brute_Defense.Shield_Defense.Grant_Cover',
        'Pool.Leadership.Defense',
        'Epic.Brute_Mu_Mastery.Summon_Striker',
      ];
      names.forEach(
        (n, i) => (build.picks[i] = { power: pid(data, n), level: S[i]!, slots: [{ level: S[i]! }], on: true }),
      );
      const striker = petCards(data, new BuildRules(data, build), build, 49).find((c) => c.name === 'Mu Striker')!;
      const melee = [...striker.totals.lines.values()].find((l) => l.key.startsWith('def.') && l.label === 'Melee');
      // The value a named source gives the Mu Striker's Melee defense line, 0 when it has none.
      const from = (name: string) => melee?.sources.find((s) => s.name === name)?.value ?? 0;
      expect(from('Maneuvers (yours)')).toBeGreaterThan(0);
      expect(from('Grant Cover (yours)')).toBeGreaterThan(0);
      // and nothing of it lands on the Brute: the same group fails where the target is its caster
      const mine = computeTotals(data, new BuildRules(data, build), build, 49);
      const own = [...mine.lines.values()].find((l) => l.key.startsWith('def.') && l.label === 'Melee');
      expect(own?.sources.some((s) => s.name === 'Grant Cover')).toBe(false);
    });
  }
});

describe('Thunderspy', () => {
  it("shows a Mastermind's henchmen from its own data, upgrades included", () => {
    const thunderspyGd = withHenchmen(loadData(undefined, 'thunderspy'), 'thunderspy');
    const primary = thunderspyGd.setByName.get('mastermind_summon.robotics')!;
    const TP = thunderspyGd.core.schedule.power;
    const build = newBuild({
      server: 'thunderspy',
      dataVersion: thunderspyGd.core.manifest.dataVersion,
      at: thunderspyGd.archetypeByName.get('class_mastermind')!.id,
      origin: thunderspyGd.core.origins[0]!.id,
      alignment: 'Villain',
      primary: primary.id,
      secondary: thunderspyGd.setByName.get('mastermind_buff.force_field')!.id,
      pickCount: TP.length,
    });
    let i = 0;
    primary.p.forEach((id, k) => {
      while (TP[i]! < (primary.av[k] ?? 0)) i++;
      build.picks[i] = { power: id, level: TP[i]!, slots: [{ level: TP[i]! }] };
      i++;
    });
    const cs = petCards(thunderspyGd, new BuildRules(thunderspyGd, build), build, 49);
    const drone = cs.find((c) => c.name === 'Battle Drone')!;
    expect(drone.sources[0]!.count).toBe(3);
    expect(drone.totals.hpMax).toBeGreaterThan(500);
    expect(drone.attacks.some((a) => a.damage.base > 0)).toBe(true);
    expect(cs.map((c) => c.name)).toEqual(expect.arrayContaining(['Protector Bot', 'Assault Bot']));
  });
});

describe("a pet power's detailed info", () => {
  /**
   * A Mastermind with Poison as its secondary and Poison Trap picked.
   *
   * @param data The server's game data, with its real pets file.
   * @param serverId The server's id, when it is not Homecoming.
   * @return The build.
   */
  function poisoner(data: GameData, serverId?: string): Build {
    const secondary = data.setByName.get('mastermind_buff.poison')!;
    const levels = data.core.schedule.power;
    const build = newBuild({
      ...(serverId ? { server: serverId } : {}),
      dataVersion: data.core.manifest.dataVersion,
      at: data.archetypeByName.get('class_mastermind')!.id,
      origin: data.core.origins[0]!.id,
      alignment: 'Villain',
      primary: data.setByName.get('mastermind_summon.robotics')!.id,
      secondary: secondary.id,
      pickCount: levels.length,
    });
    const k = secondary.p.findIndex((id) => data.power(id).n === 'Mastermind_Buff.Poison.Poison_Trap');
    const i = levels.findIndex((l) => l >= (secondary.av[k] ?? 0));
    build.picks[i] = { power: secondary.p[k]!, level: levels[i]!, slots: [{ level: levels[i]! }] };
    return build;
  }

  it.each([
    ['Homecoming', () => gd, undefined],
    ['Thunderspy', () => withHenchmen(loadData(undefined, 'thunderspy'), 'thunderspy'), 'thunderspy'],
  ] as const)(
    "leaves the damage per cast cycle out for a power with neither cast time nor recharge (%s: Poison Trap's Self Destruct)",
    (_, load, server) => {
      const data = load();
      const build = poisoner(data, server);
      const at = data.archetype(build.at);
      const cs = petCards(data, new BuildRules(data, build), build, 49);
      const trap = cs.find((c) => c.attacks.some((a) => a.name === 'Self Destruct'))!;
      expect(trap).toBeDefined();
      const boom = trap.attacks.find((a) => a.name === 'Self Destruct')!;
      const rows = powerInfo(data, at, boom.power, trap.level, trap.strength, trap.run).figures.map(
        (r) => `${r.label} ${segText(r.value)}`,
      );
      expect(rows.some((r) => r.startsWith('Average Damage:'))).toBe(true);
      expect(rows.some((r) => r.startsWith('Damage Per Cast Cycle:'))).toBe(false);
      // and nothing any of the card's powers shows reads as no number at all
      for (const power of [...trap.attacks.map((a) => a.power), ...trap.powers.map((x) => x.power)]) {
        const all = powerInfo(data, at, power, trap.level, trap.strength, trap.run).figures.map(
          (r) => `${r.label} ${segText(r.value)}`,
        );
        expect(all.filter((r) => /NaN|Infinity/.test(r))).toEqual([]);
      }
    },
  );

  it('keeps the damage per cast cycle for a pet attack that has a cycle', () => {
    const build = mastermind('Robotics');
    const drone = card(cards(build), 'Battle Drone');
    const shot = drone.attacks.find((a) => a.damage.base > 0)!;
    const rows = powerInfo(gd, gd.archetype(build.at), shot.power, drone.level, drone.strength, drone.run).figures.map(
      (r) => `${r.label} ${segText(r.value)}`,
    );
    const cycle = rows.find((r) => r.startsWith('Damage Per Cast Cycle:'));
    expect(cycle).toBeDefined();
    expect(cycle).not.toMatch(/NaN|Infinity/);
  });
});
