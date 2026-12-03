/**
 * Checking a build that came from outside the running app (browser storage, a share link, the
 * saved-builds list, an import) before it is used or saved again: anything the current game data
 * doesn't know is repaired where that is safe, and the build is rejected (the caller falls back to
 * a new build) only when its archetype, sets or origin are unknown.
 */
import type { GameData } from '../data/gamedata.ts';
import { DEFAULT_SERVER } from '../data/servers.ts';
import {
  cleanName,
  MAX_PET_SWITCHES,
  toAlignment,
  type Build,
  type BuildPick,
  type Slot,
  type SlottedEnh,
} from './build.ts';
import { BuildRules, isArchetypeInherent } from './rules.ts';

/** What checkBuild returns: the build made safe to use (or none) and what was repaired in it. */
export interface Checked {
  build: Build | null; // null: unusable, start a new build
  fixes: string[]; // what was repaired (for a notice / the console)
}

/**
 * Whether a value is a whole number within a range.
 *
 * @param value The value to test.
 * @param lo The lowest allowed (inclusive).
 * @param hi The highest allowed (inclusive).
 * @return True for an integer from lo to hi.
 */
const isInt = (value: unknown, lo: number, hi: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= lo && value <= hi;

// a pet power's full name ("Mastermind_Pets.Protector.Force_Shield"): dotted words
const PET_POWER_NAME = /^[A-Za-z0-9_']{1,64}(\.[A-Za-z0-9_']{1,64}){1,3}$/;

/**
 * The pet pane's switches of a build from outside: the well-formed ones (a pet power's full name
 * and a boolean), at most MAX_PET_SWITCHES. A name the version's real pets file lacks is kept: it
 * switches nothing, and that file may not have arrived yet.
 *
 * @param raw The build's petOn.
 * @return The switches, or undefined for none.
 */
function petSwitches(raw: unknown): Record<string, boolean> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const kept = Object.entries(raw as Record<string, unknown>)
    .filter((e): e is [string, boolean] => PET_POWER_NAME.test(e[0]) && typeof e[1] === 'boolean')
    .slice(0, MAX_PET_SWITCHES);
  return kept.length ? Object.fromEntries(kept) : undefined;
}

/**
 * Validate and repair a build.
 *
 * @param gd The game data the build will be used with.
 * @param raw Anything (parsed JSON, a decoded link).
 * @return The usable build (a repaired copy) or null, and the repairs made.
 */
export function checkBuild(gd: GameData, raw: unknown): Checked {
  const fixes: string[] = [];
  const given = raw as Partial<Build> | null;
  if (!given || typeof given !== 'object') return { build: null, fixes: ['not a build'] };
  if (!isInt(given.at, 0, 1e9) || !gd.archetypeById.has(given.at)) return { build: null, fixes: ['unknown archetype'] };
  if (
    !isInt(given.primary, 0, 1e9) ||
    !gd.setById.has(given.primary) ||
    !isInt(given.secondary, 0, 1e9) ||
    !gd.setById.has(given.secondary)
  ) {
    return { build: null, fixes: ['unknown primary or secondary set'] };
  }
  if (!isInt(given.origin, 0, 1e9) || !gd.core.origins.some((o) => o.id === given.origin))
    return { build: null, fixes: ['unknown origin'] };

  const sched = gd.core.schedule.power;
  // an enhancement's level, relative level and boosters: a value that isn't a whole number can't
  // come from the app or an import and is dropped; whole numbers out of range are kept, and the
  // build flags them (BuildRules.enhRefusal)
  const enhOk = (enh: SlottedEnh, where: string): SlottedEnh => {
    const out: SlottedEnh = { boost: enh.boost };
    for (const k of ['ioLevel', 'rel', 'boosters'] as const) {
      const value: unknown = enh[k];
      if (value === undefined) continue;
      if (isInt(value, -1000, 1000)) out[k] = value;
      else fixes.push(`${where}: dropped a bad enhancement ${k}`);
    }
    return out;
  };
  /**
   * A power's slots from outside: a bad slot is dropped, an unknown enhancement removed, at most 6 kept.
   *
   * @param slots The slots as they came.
   * @param where Where they are, for the repair notes.
   * @return The usable slots.
   */
  const slotsOk = (slots: unknown, where: string): Slot[] => {
    if (!Array.isArray(slots)) return [];
    const out: Slot[] = [];
    for (const slot of slots as Slot[]) {
      if (!slot || !isInt(slot.level, 0, 49)) {
        fixes.push(`${where}: dropped a bad slot`);
        continue;
      }
      const enh = slot.enh;
      if (enh && (!isInt(enh.boost, 1, 1e9) || gd.powerById.get(enh.boost)?.type !== 'Boost')) {
        fixes.push(`${where}: removed an unknown enhancement`);
        out.push({ level: slot.level });
      } else out.push(enh ? { level: slot.level, enh: enhOk(enh, where) } : { level: slot.level });
    }
    return out.slice(0, 6);
  };

  const rawPicks = Array.isArray(given.picks) ? given.picks : [];
  if (rawPicks.length !== sched.length) fixes.push(`picks: ${rawPicks.length} -> ${sched.length}`);
  const picks: (BuildPick | null)[] = sched.map((level, i) => {
    const pick = rawPicks[i] as BuildPick | null | undefined;
    if (!pick) return null;
    const power = isInt(pick.power, 1, 1e9) ? gd.powerById.get(pick.power) : undefined;
    if (!power || !gd.setOfPower.has(pick.power)) {
      fixes.push(`pick ${i + 1}: removed an unknown power`);
      return null;
    }
    return {
      power: pick.power,
      level,
      slots: slotsOk(pick.slots, power.dn),
      on: typeof pick.on === 'boolean' ? pick.on : undefined,
    };
  });

  const granted: Build['granted'] = {};
  for (const [k, grantedState] of Object.entries(
    given.granted && typeof given.granted === 'object' ? given.granted : {},
  )) {
    const pid = Number(k);
    const power = gd.powerById.get(pid);
    if (!power || !grantedState || typeof grantedState !== 'object') {
      fixes.push('dropped settings for an unknown granted power');
      continue;
    }
    // the archetype's inherent always runs: a switch an older build stored for it isn't kept
    const on =
      typeof grantedState.on === 'boolean' && !isArchetypeInherent(gd, gd.archetype(given.at), power)
        ? grantedState.on
        : undefined;
    granted[pid] = { slots: slotsOk(grantedState.slots, power.dn), on };
  }

  const out: Build = {
    v: 1,
    ...(gd.serverId !== DEFAULT_SERVER ? { server: gd.serverId } : {}), // tied to the data's server, like its version
    dataVersion: gd.core.manifest.dataVersion, // checked against (and from now on tied to) this game version's data
    name: cleanName(given.name),
    at: given.at,
    origin: given.origin,
    alignment: toAlignment(given.alignment),
    primary: given.primary,
    secondary: given.secondary,
    picks,
    granted,
    exemplar: isInt(given.exemplar, 0, 49) ? given.exemplar : undefined,
    endLevel: isInt(given.endLevel, 0, 49) ? given.endLevel : undefined,
    respecTo: isInt(given.respecTo, 0, 49) ? given.respecTo : undefined,
  };
  const petOn = petSwitches(given.petOn);
  if (petOn) out.petOn = petOn;

  // A build left mid-way through leveling (no stop level, picks missing from some point on) is
  // treated as stopped just before its first missing pick, so it shows Continue Leveling.
  const firstMissing = picks.findIndex((p) => !p);
  if (out.endLevel === undefined && firstMissing >= 0) {
    // a respec asks level 1's secondary first, so there pick 1 may be made without pick 0
    if (out.respecTo === undefined ? firstMissing === 0 : !picks.some((p) => p))
      return { build: null, fixes: [...fixes, 'no powers picked yet'] };
    out.endLevel = Math.max(0, sched[firstMissing]! - 1);
    fixes.push(`unfinished build: stopped at level ${out.endLevel + 1}`);
  }
  // last guard: the rules must be able to read it
  try {
    new BuildRules(gd, out).entries();
  } catch (e) {
    return { build: null, fixes: [...fixes, e instanceof Error ? e.message : String(e)] };
  }
  return { build: out, fixes };
}
