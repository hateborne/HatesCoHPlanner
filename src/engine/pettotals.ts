/**
 * A real pet's stats, worked out as the totals work out a character's (computeTotals' lines and
 * finishTotals), for the pet pane.
 *
 * What lands on a pet, as the game applies it:
 * - Its own powers that are switched on (by default autos, toggles and a click buff the pet can
 *   keep up: petPowerDefault): the mods that land on their caster, and those aimed at the owner and all its
 *   pets (a Protector Bot's Force Shield). Read from the pet's class at its level, enhanced by the
 *   summon's slotting (character_PetSlotPower).
 * - Other pets' powers that are switched on and reach friends (an Enforcer's Maneuvers, a Protector
 *   Bot's Force Shield): one copy per pet that casts it, as the game stacks a mod for each caster
 *   (kCasterStackType_Individual); a mod the client marks Collective counts once whoever casts it
 *   (HenchmenFile.collective). Read from the caster's class, enhanced by its own summon's slotting.
 * - The creator's powers that are switched on in the overview and reach friends or its pets
 *   (Leadership, a secondary's shields, Supremacy, an upgrade's buffs): read from the creator's
 *   archetype at its level, enhanced by its own slotting.
 * - The build's pet aura IOs (Edict of the Master, ...), unenhanced.
 * Every pet is taken as in range of every aura and as the one a targeted buff is aimed at.
 */
import type { GameData } from '../data/gamedata.ts';
import type { Archetype, Effect, HenchmenFile, AttribMod, Power } from '../data/types.ts';
import type { Build } from './build.ts';
import { aimedAt } from './context.ts';
import { evalRequirement, type EvalContext } from './requirement.ts';
import { affectsSelf, attribLines, finishTotals, lineBook, type ClassTables, type Totals } from './totals.ts';

// mod targets that reach the caster's (or the affected's) owner and every pet it has: a pet is among them
const OWNER_AND_PETS = new Set(['CastersOwnerAndAllPets', 'AffectedsOwnerAndAllPets', 'FocusOwnerAndAllPets']);
// what a power aimed at friends may reach that a pet of the build is
const FRIENDLY = [
  'Friend',
  'Teammate',
  'Leaguemate',
  'Any',
  'DeadOrAliveAny',
  'DeadOrAliveLeaguemate',
  'DeadOrAliveTeammate',
];
// ... from another pet, and from the creator (whose "MyPet" powers reach its pets)
const FROM_PET = new Set(FRIENDLY);
const FROM_OWNER = new Set([...FRIENDLY, 'MyPet']);
// a power aimed at one of these lands on the chosen one: a pet is taken as that one
const AIMED_ELSEWHERE = new Set(['Caster', 'MyOwner']);
// an empty class: every value falls back to its default
const NO_TABLES: ClassTables = { base: {}, min: {}, max: {}, maxMax: {}, strMax: {}, resMax: {} };

/**
 * Whether a pet's power counts in the pets' stats until switched: autos and toggles do, and a click
 * whose buff lasts at least as long as its recharge, so the pet can keep it up (a Protector Bot's
 * Force Shield: 240 s, recharging in 8 s; a Medic's Stimulant). A click it can't keep up (a wolf's
 * Howl: 15 s, recharging in 60 s; Wild Charge) doesn't. Read from the power's own numbers, before
 * the summon's slotting.
 *
 * @param gd Game data (attribute names).
 * @param power The pet's power.
 * @return Whether it counts by default.
 */
export function petPowerDefault(gd: GameData, power: Power): boolean {
  if (power.type === 'Auto' || power.type === 'Toggle') return true;
  if (power.type !== 'Click') return false;
  let lasts = 0;
  // the longest duration among the mods that move a line
  const walk = (effects: Effect[] | undefined) => {
    for (const effect of effects ?? []) {
      for (const attribMod of effect.m ?? [])
        if (movesLine(gd, power, attribMod)) lasts = Math.max(lasts, attribMod.dur ?? 0);
      walk(effect.sub);
    }
  };
  walk(power.eff);
  walk(power.act);
  return lasts > 0 && lasts >= (power.rech ?? 0);
}

/**
 * Whether a pet's power counts in the pets' stats: the build's switch for it (the pet pane), else
 * its default (petPowerDefault).
 *
 * @param gd Game data (attribute names).
 * @param build The build.
 * @param power The pet's power.
 * @return Whether it counts.
 */
export function petPowerOn(gd: GameData, build: Build, power: Power): boolean {
  const on =
    build.petOn && Object.prototype.hasOwnProperty.call(build.petOn, power.n) ? build.petOn[power.n] : undefined;
  return on ?? petPowerDefault(gd, power);
}

/** A pet the build keeps out, whose powers may reach the others. */
export interface FieldPet {
  key: string; // its kind's key in the real pets file: pets with one key are the same pet
  name: string; // as the sources name it ("Enforcer")
  classKey: string; // the class its powers' tables are read from
  count: number; // how many the build keeps out for sure
  powers: readonly Power[]; // its powers, the build's upgrades applied
  strength: Map<number, number>; // its summon's enhancement strength by attribute
  ctx: EvalContext; // its requirement context as a caster
}

/** The pet whose totals are worked out: a FieldPet, with what tests of it as a target read. */
export interface TotalsPet extends FieldPet {
  vd?: string; // its villain def (`<name> target.VillainName>`)
  group?: string; // its villain group (`group target>`)
}

/** A power of the creator that runs (switched on in the overview), with its slotting's strength. */
export interface OwnerPower {
  power: Power;
  strength: Map<number, number>;
}

/** What a pet's totals are worked out from, besides the pet itself. */
export interface PetTotalsInput {
  gd: GameData;
  file: HenchmenFile;
  at: Archetype; // the creator's archetype
  level: number; // 0-based level: the pets' and the creator's
  build: Build; // its pet switches
  field: readonly FieldPet[]; // every pet the build keeps out (the one worked out included)
  owner: readonly OwnerPower[]; // the creator's running powers
  ownerCtx: EvalContext; // the creator's requirement context
  auras: readonly { name: string; attribMod: AttribMod }[]; // the build's pet aura IO mods
}

/** @return Whether a mod applies while its power runs, not as it ends (OnDeactivate, OnExpire). */
const standing = (attribMod: AttribMod) => attribMod.app !== 'OnDeactivate' && attribMod.app !== 'OnExpire';

/**
 * Walk the standing mods of effect groups that always land on a target: no chance below 1, no
 * PPM, not a missed roll's, requirements met, and only the main target's or only the others'
 * groups as the target is. A mod a fight suppresses is left out in combat (the context's state).
 *
 * @param effects The groups.
 * @param ctx Requirement context (the caster's, its target the pet).
 * @param main The pet is the power's main target: groups only for others are left out, else groups
 *   only for the main target are.
 * @param visit Called per mod.
 */
function walkLanding(
  effects: Effect[] | undefined,
  ctx: EvalContext,
  main: boolean,
  visit: (attribMod: AttribMod) => void,
): void {
  for (const effect of effects ?? []) {
    if ((effect.ch !== undefined && effect.ch < 1) || effect.ppm || effect.fl?.includes('HitRollFail')) continue;
    if (effect.fl?.includes(main ? 'SecondaryTargetsOnly' : 'MainTargetOnly')) continue;
    if (!evalRequirement(effect.req, ctx)) continue;
    // a mod's own delayed requirement is tested as it lands (Supremacy's low-level henchmen, its leash)
    for (const attribMod of effect.m ?? [])
      if (
        standing(attribMod) &&
        !(attribMod.sup && ctx.suppressed?.(attribMod.sup, attribMod.a)) &&
        evalRequirement(attribMod.dreq, ctx)
      )
        visit(attribMod);
    walkLanding(effect.sub, ctx, main, visit);
  }
}

// each power's mods by place, as HenchmenFile.collective counts them
const attribModPlaces = new WeakMap<Power, Map<AttribMod, number>>();

/** @return A mod's place in its power: its eff groups then its act groups, each group's mods before its sub-groups. */
function placeOf(power: Power, attribMod: AttribMod): number {
  let places = attribModPlaces.get(power);
  if (!places) {
    const map = new Map<AttribMod, number>();
    let i = 0;
    // numbers each group's mods in order, then its sub-groups' (the order HenchmenFile.collective counts)
    const walk = (effects: Effect[] | undefined) => {
      for (const effect of effects ?? []) {
        for (const attribMod of effect.m ?? []) map.set(attribMod, i++);
        walk(effect.sub);
      }
    };
    walk(power.eff);
    walk(power.act);
    attribModPlaces.set(power, map);
    places = map;
  }
  return places.get(attribMod) ?? -1;
}

/**
 * Whether a mod of a power reaches a pet other than its caster.
 *
 * @param power The power.
 * @param attribMod The mod.
 * @param from What a pet is among the power's targets (FROM_PET, FROM_OWNER).
 * @return True for a mod on the owner and all its pets, or on the affected of a power aimed at friends.
 */
function reaches(power: Power, attribMod: AttribMod, from: ReadonlySet<string>): boolean {
  if (OWNER_AND_PETS.has(attribMod.tg)) return true;
  return attribMod.tg === 'Affected' && (power.ea ?? [power.tgt]).some((t) => from.has(t));
}

/**
 * Whether a pet's power can change a pet's stats, so the pet pane offers its switch: one of its
 * mods moves a totals line and lands on its caster, on the owner and its pets, or on friends.
 *
 * @param gd Game data (attribute names).
 * @param power The pet's power.
 * @return True when switching it can move a stat.
 */
export function buffsPets(gd: GameData, power: Power): boolean {
  if (power.life) return false;
  // whether any mod in the groups, sub-groups included, moves a line
  const any = (effects: Effect[] | undefined): boolean =>
    (effects ?? []).some((e) => (e.m ?? []).some((m) => movesLine(gd, power, m)) || any(e.sub));
  return any(power.eff) || any(power.act);
}

/** @return Whether a mod of a pet's power moves a totals line of its caster, its owner and pets, or friends. */
function movesLine(gd: GameData, power: Power, attribMod: AttribMod): boolean {
  // either sign: a status protection only moves its line when its magnitude is negative
  return (
    (affectsSelf(power, attribMod) || reaches(power, attribMod, FROM_PET)) &&
    (attribLines(gd, attribMod, 1, null).length > 0 || attribLines(gd, attribMod, -1, null).length > 0)
  );
}

/** @return A class's attribute tables: a pet class's from the real pets file, an archetype's, else none. */
export function classTables(gd: GameData, file: HenchmenFile, classKey: string): ClassTables {
  const c = file.classes[classKey];
  if (c?.max)
    return {
      base: c.base ?? {},
      min: c.min ?? {},
      max: c.max,
      maxMax: c.maxMax ?? {},
      strMax: c.strMax ?? {},
      resMax: c.resMax ?? {},
    };
  return gd.archetypeByName.get(classKey.toLowerCase()) ?? NO_TABLES;
}

/**
 * A pet's stats: the totals lines of what lands on it (see the module's notes), finished against
 * its class.
 *
 * @param input The build's pets, the creator's running powers and pet aura IOs.
 * @param pet The pet.
 * @return Its totals (no set bonuses).
 */
export function petTotals(input: PetTotalsInput, pet: TotalsPet): Totals {
  const { gd, file, at, level, build, field, owner, ownerCtx, auras } = input;
  const book = lineBook();
  const vd = pet.vd?.toLowerCase();
  // a caster's context with the pet as its target: its villain def, group, class and combat level
  // (taken as in range: a distance test reads 0). Only a pet's own power has its caster for its
  // target: for another pet's or the creator's, a group "not for the caster" (the defense Grant
  // Cover gives the others) reaches the pet and one "for the caster only" doesn't. Said here for
  // every caster, as the creator's context comes from the totals, where the target is the source.
  const isClass = (propName: string) => propName.startsWith('arch') || propName === 'class';
  /**
   * A caster's context aimed at the pet.
   *
   * @param ctx The caster's context.
   * @param own Whether the caster is the pet itself (the target is then its own caster).
   * @return The context with the pet as its target.
   */
  const atPet = (ctx: EvalContext, own: boolean): EvalContext =>
    aimedAt(ctx, {
      type: 'critter',
      isSource: own,
      villain: (villainName) => villainName.toLowerCase() === vd,
      prop: (propName) =>
        propName === 'group'
          ? (pet.group ?? '')
          : propName === 'combatlevel'
            ? level + 1
            : isClass(propName)
              ? pet.classKey
              : undefined,
    });
  // whether a mod is one the pets share rather than each adding its own (HenchmenFile.collective)
  const collective = (power: Power, attribMod: AttribMod) =>
    !!file.collective?.[power.n]?.includes(placeOf(power, attribMod));
  // collective mods already counted, by power and place: a second caster adds nothing
  const once = new Set<string>();
  // true the first time a collective mod is asked for, false after
  const firstCopy = (power: Power, attribMod: AttribMod) => {
    const k = `${power.n}#${placeOf(power, attribMod)}`;
    if (once.has(k)) return false;
    once.add(k);
    return true;
  };
  /** Add a mod at a caster's table and strength, `copies` times, under one source. */
  const take = (
    attribMod: AttribMod,
    power: Power,
    table: number,
    strength: Map<number, number>,
    copies: number,
    source: string,
  ) => {
    for (const l of attribLines(gd, attribMod, table * attribMod.sc, power.ign ? null : strength))
      book.add(l.key, l.label, l.value * copies, source);
  };

  // its own powers: what lands on itself
  let enduranceUse = 0;
  const toggles: { name: string; perSecond: number; slotted: number }[] = [];
  for (const power of pet.powers) {
    if (power.life || !petPowerOn(gd, build, power)) continue;
    const self = atPet(pet.ctx, /*own=*/ true);
    // adds a mod of its own power that lands on the pet
    const own = (attribMod: AttribMod) => {
      if (!affectsSelf(power, attribMod) && !OWNER_AND_PETS.has(attribMod.tg)) return;
      if (collective(power, attribMod)) firstCopy(power, attribMod);
      take(attribMod, power, gd.classTable(pet.classKey, attribMod.tbl, level), pet.strength, 1, power.dn);
    };
    walkLanding(power.eff, self, /*main=*/ true, own);
    walkLanding(power.act, self, /*main=*/ true, own);
    if (power.type === 'Toggle' && power.end && power.ap)
      toggles.push({
        name: power.dn,
        perSecond: power.end / power.ap,
        slotted: pet.strength.get(gd.attribByName.get('EnduranceDiscount') ?? 368) ?? 0,
      });
  }

  // other pets' powers that reach it: one copy per caster (the same kind: the others of it)
  for (const f of field) {
    const casters = f.count - (f.key === pet.key ? 1 : 0);
    if (casters <= 0) continue;
    const ctx = atPet(f.ctx, /*own=*/ false);
    for (const power of f.powers) {
      if (power.life || !petPowerOn(gd, build, power)) continue;
      const main = !AIMED_ELSEWHERE.has(power.tgt);
      /**
       * Adds a mod of another pet's power that reaches this pet, once per caster (once in all when collective).
       *
       * @param attribMod The mod.
       */
      const other = (attribMod: AttribMod) => {
        if (!reaches(power, attribMod, FROM_PET)) return;
        const copies = collective(power, attribMod) ? (firstCopy(power, attribMod) ? 1 : 0) : casters;
        if (copies)
          take(
            attribMod,
            power,
            gd.classTable(f.classKey, attribMod.tbl, level),
            f.strength,
            copies,
            `${power.dn} (${f.name}${copies > 1 ? ` x${copies}` : ''})`,
          );
      };
      walkLanding(power.eff, ctx, main, other);
      walkLanding(power.act, ctx, main, other);
    }
  }

  // the creator's running powers that reach friends or its pets
  const fromOwner = atPet(ownerCtx, /*own=*/ false);
  for (const { power, strength } of owner) {
    const main = !AIMED_ELSEWHERE.has(power.tgt);
    // adds a mod of the creator's power that reaches its pets
    const mine = (attribMod: AttribMod) => {
      if (reaches(power, attribMod, FROM_OWNER))
        take(attribMod, power, gd.table(at, attribMod.tbl, level), strength, 1, `${power.dn} (yours)`);
    };
    walkLanding(power.eff, fromOwner, main, mine);
    walkLanding(power.act, fromOwner, main, mine);
  }

  // the build's pet aura IOs: the piece's own power, unenhanced
  for (const { name, attribMod } of auras) {
    for (const l of attribLines(gd, attribMod, gd.table(at, attribMod.tbl, level) * attribMod.sc, null))
      book.add(l.key, l.label, l.value, name);
  }

  // its toggles' cost, as computeTotals works a character's out
  const discount = book.lines.get('endrdx')?.value ?? 0;
  for (const t of toggles) {
    const cost = t.perSecond / Math.max(0.01, 1 + discount + t.slotted);
    enduranceUse += cost;
    book.add('enduse', 'End use', -cost, t.name);
  }
  return {
    ...finishTotals(gd, classTables(gd, file, pet.classKey), level, book),
    setGroups: [],
    bonusesOver5: 0,
    enduranceUsePerSecond: enduranceUse,
    bonuses: [],
  };
}
