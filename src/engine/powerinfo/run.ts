/**
 * The shared state of one power info: what its setup works out once (the offsets, the strength
 * lookup, the requirement context, the server's flags) and every later part reads, with the small
 * lookups of the pets files beside it.
 */
import type { GameData } from '../../data/gamedata.ts';
import type { Archetype, PetCreation, PetPower, Power } from '../../data/types.ts';
import { serverById } from '../../data/servers.ts';
import type { DamageBoost } from '../boost.ts';
import { aimedAt, isClassProp, nobody, withModes, withOwner } from '../context.ts';
import type { EvalContext } from '../requirement.ts';
import { offsets, type Offsets } from './attribs.ts';
import type { RunAs } from './types.ts';

// How many pets deep a pet's damage is followed (a pet whose power makes a pet ...): the data goes
// one deep, and a loop in damaged data must still end.
export const MAX_PET_DEPTH = 4;

/** What one call of powerInfo works out before its parts run, and every part reads. */
export interface InfoRun {
  gd: GameData; // game data
  at: Archetype; // the character's archetype (mod tables, class name)
  power: Power; // the power shown
  level: number; // 0-based character level (tables are read at it)
  runAs: RunAs | undefined; // a real pet that runs the power in the character's place; none: the character
  boost: DamageBoost | undefined; // the build's damage boosts; none: no boosts
  O: Offsets; // the attribute offsets
  hp: number; // the HitPoints offset: the damage types sit below it
  showBoth: boolean; // enhanced values show beside the base (a strength map was given)
  strengthAt: (off: number | undefined) => number; // the build's strength for an attribute offset (0 when unknown or unslotted)
  runClassKey: string; // the class running the power
  ctx: EvalContext; // the requirement context of that class
  ownTable: (tableName: string) => number; // a table's value for the class running the power
  ownTagModes: boolean; // the server's client reads a group's own first tag only (`tagModes`)
  ownGroupRequirement: boolean; // the server's client checks a group's own requirement only (`infoRequirement`)
  pvpListed: boolean; // the server's client lists PvP-only groups (`infoPvp`)
  friendNotes: boolean; // the server's client adds its "Applies to" notes (`infoFriendNotes`)
  hiddenGrants: Set<string>; // granted powers whose grant the client lists no line for (the info file's ShowInInventory 0), lower case
}

/**
 * The requirement context of a power run by a class: the character's own powers (no creator),
 * or a pseudo-pet's, whose `source.owner>` / `source.creator>` read the class that made it.
 *
 * @param level 0-based character level.
 * @param classKey The class running the power.
 * @param creator The class that made the pet running it; null: the character's own power.
 * @return The context.
 */
export function contextFor(level: number, classKey: string, creator: string | null): EvalContext {
  const who = nobody((name) => {
    if (isClassProp(name)) return classKey;
    if (name === 'level') return level + 1;
    if (name === 'alignment' || name === 'type') return 'hero';
    return '';
  });
  // the client's power info reads no modes, and an attack lands on a foe
  const run = withModes(aimedAt(who, { type: 'critter', isSource: false }), () => false);
  return creator === null ? run : withOwner(run, (name) => (isClassProp(name) ? creator : 0));
}

/**
 * Work out the shared state of one power info (powerInfo's setup).
 *
 * @param gd Game data.
 * @param at Character archetype.
 * @param power The power.
 * @param level 0-based character level.
 * @param strength Enhancement strength per attribute offset; null = unenhanced.
 * @param runAs A real pet that runs the power in the character's place; none: the character runs it.
 * @param boost The build's damage boosts; none: no boosts.
 * @return The state.
 */
export function makeInfoRun(
  gd: GameData,
  at: Archetype,
  power: Power,
  level: number,
  strength: Map<number, number> | null,
  runAs: RunAs | undefined,
  boost: DamageBoost | undefined,
): InfoRun {
  const O = offsets(gd);
  const showBoth = strength !== null;
  // the build's strength for an attribute offset (0 when unknown or unslotted)
  const strengthAt = (off: number | undefined): number =>
    strength && off !== undefined ? (strength.get(off) ?? 0) : 0;
  const runClassKey = runAs?.classKey ?? at.n;
  const ctx = contextFor(level, runClassKey, runAs ? runAs.creator : null);
  /** @return A table's value for the class running the power. */
  const ownTable = (tableName: string): number =>
    runAs ? gd.classTable(runAs.classKey, tableName, level) : gd.table(at, tableName, level);
  const ownTagModes = serverById(gd.serverId)?.tagModes === 'ownTag';
  const ownGroupRequirement = serverById(gd.serverId)?.infoRequirement === 'ownGroup';
  const pvpListed = serverById(gd.serverId)?.infoPvp === 'listed';
  const friendNotes = !!serverById(gd.serverId)?.infoFriendNotes;
  // granted powers whose grant the client lists no line for (the info file's ShowInInventory 0)
  const hiddenGrants = new Set((gd.info?.hiddenGrants ?? []).map((n) => n.toLowerCase()));
  const hp = O['HitPoints'] ?? 80;
  return {
    gd,
    at,
    power,
    level,
    runAs,
    boost,
    O,
    hp,
    showBoth,
    strengthAt,
    runClassKey,
    ctx,
    ownTable,
    ownTagModes,
    ownGroupRequirement,
    pvpListed,
    friendNotes,
    hiddenGrants,
  };
}

/**
 * @return The pseudo-pets a power makes: the pets file's, else (a real pet's power) the real pets
 *   file's; never both, so none counts twice.
 */
export const creationsOf = (gd: GameData, name: string): readonly PetCreation[] =>
  gd.pets?.pets[name] ?? gd.henchmen?.pseudo?.[name] ?? [];

/** @return A pseudo-pet's power, or what a pet's power executes, by full name. */
export const petPower = (gd: GameData, name: string): PetPower | undefined =>
  gd.pets?.powers[name] ?? gd.henchmen?.powers[name];

/** @return The server client's extra pseudo-pet activation (Thunderspy's 1). */
export const plusOf = (gd: GameData): number =>
  typeof gd.pets?.plus === 'number' ? gd.pets.plus : typeof gd.henchmen?.plus === 'number' ? gd.henchmen.plus : 0;
