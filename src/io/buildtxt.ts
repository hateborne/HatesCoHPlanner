/**
 * Homecoming's /build_save file (build.txt): the live client's text dump of a character's current
 * build. It is Homecoming's own addition (not in the I24 source); the layout, as the client writes
 * it:
 *
 *   <Name>: Level <N> <Origin> <Class_X>
 *   Character Profile:
 *   ------------------
 *   Level <N>: <Category> <Set> <Power>     N: the level the power was taken (1-based)
 *   \t<Boost> (<level>)                     one line per slot, in the game's slot order;
 *   \t<Boost> (<level>+<boosters>)          the level is the enhancement's own (1-based)
 *   \tEMPTY
 *   ------------------
 *   Badges Earned: ...
 *
 * Every name is the game's internal name, so it resolves straight against the game data.
 *
 * The game keeps no level for a slot (character_BuyBoostSlot only counts them) and nothing says
 * whether the build came from a respec, so the import asks; leveledSlotShortfall() rules a leveled
 * build out when its slots can't have come from leveling. Alignment isn't in the file either.
 */
import type { GameData } from '../data/gamedata.ts';
import { DEFAULT_SERVER } from '../data/servers.ts';
import type { Power } from '../data/types.ts';
import { slotsFor } from '../engine/actions.ts';
import {
  cleanName,
  cloneBuild,
  MIN_REL_LEVEL,
  type Alignment,
  type Build,
  type Slot,
  type SlottedEnh,
} from '../engine/build.ts';
import { BuildRules, respecOnlyNote } from '../engine/rules.ts';
import { leveledSlotShortfall, lowestFreeLevels } from '../engine/schedule.ts';
import { ImportProblem, READABLE, readable, readablePower, tooLong } from './importproblem.ts';
import { IMPORT_LIMITS } from './limits.ts';

/** One enhancement line of a build.txt. */
export interface BuildTxtEnhancement {
  name: string; // internal boost name (Crafted_Unbreakable_Guard_A)
  level: number; // the enhancement's level as written (1-based)
  boosters: number; // enhancement boosters (the "+N"), 0 when none
}

/** One power line of a build.txt and the slots listed under it. */
export interface BuildTxtPower {
  level: number; // the level the power was taken, as written (1-based)
  name: string; // full internal name, Category.Set.Power
  slots: (BuildTxtEnhancement | null)[]; // null: an EMPTY slot
}

/** A parsed build.txt (names as written, nothing looked up yet). */
export interface BuildTxt {
  name: string; // character name
  level: number; // character level (1-based)
  originName: string; // Magic
  classKey: string; // Class_Tanker
  powers: BuildTxtPower[];
  skipped: string[]; // lines in the power list that matched nothing
}

/**
 * A build.txt read against the game data, waiting for the choices the file can't answer
 * (alignment, and whether the build was leveled or made through a respec).
 */
export interface BuildTxtImport {
  build: Build; // Hero, built by leveling; every bought slot still at its power's level (see finishBuildTxt)
  level: number; // 0-based character level
  summary: string; // "Example Guy: level 12 Science Blaster, Fire Blast / Gadgets"
  leveledBlock: string | null; // why Leveling isn't offered (Respec only, or slots leveling can't give), or null
  warnings: string[];
}

// counts no /build_save file comes near: past them the text isn't one, and is refused before
// anything is built from it
const LIMITS = IMPORT_LIMITS.buildTxt;

/** @return The problem for a file listing more powers or slots than any build holds. */
const TOO_MANY = () =>
  new ImportProblem(
    'it lists more powers or slots than a build can hold',
    'Save the build again in game with /build_save, then import the new build.txt.',
  );

const HEADER = /^([^:]+): Level (\d+) (\S+) (\S+)$/;
const POWER = /^Level (-?\d+): (\S+) (\S+) (\S+)$/;
const ENH = /^(\S+) \((\d+)(?:\+(\d+))?\)$/;

/** @return The first line that isn't blank, trimmed. */
const firstLine = (lines: string[]) => lines.find((l) => l.trim() !== '')?.trim() ?? '';

/**
 * Whether a text looks like a /build_save file.
 *
 * Mids' own text export opens with a similar "Name: Level N Origin Archetype" line, but with the
 * archetype's display name; a forum post can also carry a Mids data chunk, which wins.
 *
 * @param text Pasted or opened text.
 * @return True when it starts with the "Name: Level N Origin Class_..." line (the game's internal
 *   class name), has a "Character Profile:" line, and holds no Mids data chunk. Text longer than a
 *   build file may be is none (the import then reports it as too long).
 */
export function isBuildTxt(text: string): boolean {
  if (text.length > IMPORT_LIMITS.text) return false;
  const lines = text.split(/\r?\n/);
  const header = HEADER.exec(firstLine(lines));
  return (
    !!header &&
    /^Class_/i.test(header[4]!) &&
    lines.some((l) => l.trim() === 'Character Profile:') &&
    !/\|(MBD|MxDz);/.test(text)
  );
}

/**
 * Parse a /build_save file. The power list ends at the first heading after it ("Badges Earned:").
 *
 * @param text The file's text.
 * @return The parsed file.
 * @raise ImportProblem when the header line is missing, no power is listed, or the text is longer
 *   or lists more than any build does (IMPORT_LIMITS: the text's length, and a /build_save
 *   file's powers, slots and lines the reader can't place).
 */
export function parseBuildTxt(text: string): BuildTxt {
  if (text.length > IMPORT_LIMITS.text) throw tooLong();
  const lines = text.split(/\r?\n/);
  const header = HEADER.exec(firstLine(lines));
  if (!header) throw new ImportProblem("it isn't a /build_save file", READABLE);
  const out: BuildTxt = {
    name: header[1]!.trim(),
    level: Number(header[2]),
    originName: header[3]!,
    classKey: header[4]!,
    powers: [],
    skipped: [],
  };
  let inList = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || /^-+$/.test(line)) continue;
    if (line === 'Character Profile:') {
      inList = true;
      continue;
    }
    if (!inList) continue;
    const p = POWER.exec(line);
    if (p) {
      if (out.powers.length >= LIMITS.powers) throw TOO_MANY();
      out.powers.push({ level: Number(p[1]), name: `${p[2]}.${p[3]}.${p[4]}`, slots: [] });
      continue;
    }
    const indented = /^\s/.test(raw);
    if (!indented && line.endsWith(':')) break; // the next section
    const last = out.powers[out.powers.length - 1];
    const e = ENH.exec(line);
    if (indented && last && (line === 'EMPTY' || e)) {
      if (last.slots.length >= LIMITS.slots) throw TOO_MANY();
      last.slots.push(
        line === 'EMPTY' || !e ? null : { name: e[1]!, level: Number(e[2]), boosters: Number(e[3] ?? 0) },
      );
    } else {
      // a real file has none: this many lines the reader can't place is some other text
      if (out.skipped.length >= LIMITS.skipped) throw new ImportProblem("it isn't a /build_save file", READABLE);
      out.skipped.push(line);
    }
  }
  if (!out.powers.length)
    throw new ImportProblem(
      'the file lists no powers',
      'Save the build again in game with /build_save, then import the new build.txt.',
    );
  return out;
}

/**
 * Read a /build_save file against the game data: picks in the power schedule, auto-granted powers'
 * slots, enhancements with their levels and boosters, and whether a leveled history fits its slots.
 *
 * Powers the planner doesn't model (temporary and prestige powers, Incarnate abilities, redirects)
 * are skipped, with a warning only when they hold enhancements.
 *
 * @param gd Game data the build opens on.
 * @param text The file's text.
 * @return The import, still to be finished with the user's choices (finishBuildTxt).
 * @raise ImportProblem when the archetype, origin, primary or secondary can't be found.
 */
export function readBuildTxt(gd: GameData, text: string): BuildTxtImport {
  const buildTxt = parseBuildTxt(text);
  const warn = buildTxt.skipped.map((l) => `A line couldn't be read and was skipped: "${l}"`);
  const newer = 'It may come from a newer patch than the planner has.';
  const at = gd.archetypeByName.get(buildTxt.classKey.toLowerCase());
  if (!at)
    throw new ImportProblem(
      `its archetype (${readable(buildTxt.classKey.replace(/^Class_/i, ''))}) isn't one the planner has`,
      newer,
    );
  const originData = gd.core.origins.find((o) => o.n.toLowerCase() === buildTxt.originName.toLowerCase());
  if (!originData)
    throw new ImportProblem(`its origin (${readable(buildTxt.originName)}) isn't one the planner has`, newer);
  const found = buildTxt.powers.map((p) => ({ p, power: gd.powerByName.get(p.name.toLowerCase()) }));
  // the primary and secondary: the AT's own sets in those categories (a VEAT's branches are others)
  const mainSet = (category: string) =>
    found
      .map((f) => (f.power ? gd.setOfPower.get(f.power.id)?.powerSet : undefined))
      .find((s) => s && !s.spa && gd.categoryOfSet.get(s.id) === category);
  const primary = mainSet(at.cats.pri);
  const secondary = mainSet(at.cats.sec);
  if (!primary || !secondary)
    throw new ImportProblem("the planner can't find its primary or secondary power set", newer);
  const level = Math.min(49, Math.max(0, buildTxt.level - 1));
  const sched = gd.core.schedule.power;
  const build: Build = {
    v: 1,
    // read against this server's data, so it is its build
    ...(gd.serverId !== DEFAULT_SERVER ? { server: gd.serverId } : {}),
    dataVersion: gd.core.manifest.dataVersion,
    name: buildTxt.name,
    at: at.id,
    origin: originData.id,
    alignment: 'Hero',
    primary: primary.id,
    secondary: secondary.id,
    picks: sched.map(() => null),
    granted: {},
    ...(level < 49 ? { endLevel: level } : {}),
  };

  /**
   * Turn one slotted enhancement of the file into the planner's, or drop it with a warning.
   *
   * @param s The file's enhancement.
   * @param where The power it is in, as the warning names it.
   * @return The slotted enhancement, or undefined when the game data has no such enhancement.
   */
  const toEnh = (s: BuildTxtEnhancement, where: string): SlottedEnh | undefined => {
    const boostPower = gd.powerByName.get(`boosts.${s.name}.${s.name}`.toLowerCase());
    if (!boostPower || boostPower.type !== 'Boost') {
      warn.push(
        `${where}: an enhancement (${readable(s.name)}) isn't in the planner's game data, so its slot is empty`,
      );
      return undefined;
    }
    const out: SlottedEnh = { boost: boostPower.id };
    // an IO keeps its own level (attuned ones follow the character); a TO/DO/SO/HO is relative
    // to the character, one outleveled further than MIN_REL_LEVEL kept there (it gives nothing
    // either way); values the game wouldn't allow are kept and flagged by the build
    if (boostPower.bie) {
      if (!boostPower.bup) out.ioLevel = s.level - 1;
    } else if (s.level !== buildTxt.level) out.rel = Math.max(MIN_REL_LEVEL, s.level - buildTxt.level);
    if (s.boosters) out.boosters = s.boosters;
    return out;
  };
  /**
   * Turn a power's slots in the file into build slots, every one at the power's level for now.
   *
   * finishBuildTxt gives the bought ones their levels.
   *
   * @param p The file's power.
   * @param level The power's level (0-based).
   * @param where The power, as a warning names it.
   * @return One slot per slot of the file, empty where the file's slot is empty or unknown.
   */
  const toSlots = (p: BuildTxtPower, level: number, where: string): Slot[] =>
    p.slots.map((s) => {
      const enh = s ? toEnh(s, where) : undefined;
      return enh ? { level, enh } : { level };
    });

  const used = new Set<number>();
  const grants: { p: BuildTxtPower; power: Power }[] = [];
  const buildCategories = [at.cats.pri, at.cats.sec, at.cats.pool, at.cats.epic].map((c) => c.toLowerCase());
  for (const { p, power } of found) {
    if (!power) {
      const ours = buildCategories.includes(p.name.split('.')[0]!.toLowerCase());
      if (ours || p.slots.some((s) => s))
        warn.push(`${readablePower(p.name)} isn't in the planner's game data, so it was left out`);
      continue;
    }
    const ref = gd.setOfPower.get(power.id);
    if (!ref || power.auto || (ref.powerSet.av[ref.index] ?? 0) < 0) {
      grants.push({ p, power });
      continue;
    }
    const level = Math.max(0, p.level - 1);
    // level 1's two picks: the primary's first (BuildRules.powerOption), whatever the file's order
    const want =
      level === sched[0] ? (ref.powerSet.id === primary.id ? 0 : ref.powerSet.id === secondary.id ? 1 : -1) : -1;
    const index = want >= 0 && !used.has(want) ? want : sched.findIndex((l, k) => l === level && !used.has(k));
    if (index < 0) {
      warn.push(`${power.dn} was taken at level ${p.level}, which has no free power pick, so it was left out`);
      continue;
    }
    used.add(index);
    build.picks[index] = { power: power.id, level, slots: toSlots(p, level, power.dn) };
  }
  const granted = new BuildRules(gd, build).granted();
  for (const { p, power } of grants) {
    const level = granted.get(power.id);
    if (level === undefined) {
      if (p.slots.some((s) => s))
        warn.push(`${power.dn} isn't part of a build in the planner, so its enhancements were left out`);
      continue;
    }
    if (p.slots.length > 1 || p.slots.some((s) => s)) build.granted[power.id] = { slots: toSlots(p, level, power.dn) };
  }

  const entries = new BuildRules(gd, build).entries();
  const short = leveledSlotShortfall(
    entries.map((e) => ({ level: e.level, count: Math.max(0, e.slots.length - 1) })),
    gd.core.schedule.slot.filter((s) => s <= level),
  );
  let leveledBlock: string | null = null;
  if (short) {
    const late = entries.filter((e) => e.level >= short.level && e.slots.length > 1);
    const from = short.level + 1;
    const who =
      late.length === 1
        ? `${late[0]!.power.dn} (taken at level ${late[0]!.level + 1}) has ${short.need} added slots`
        : `Powers taken at level ${from} or later have ${short.need} added slots`;
    leveledBlock = `${who}, but leveling gives only ${short.have} slots from level ${from} on.`;
  }
  // an archetype planned as Respec only (Arachnos Soldier and Widow) is never imported as leveling
  leveledBlock = respecOnlyNote(gd, at)?.text ?? leveledBlock;
  const summary = `${cleanName(buildTxt.name) || 'The character'}: level ${buildTxt.level} ${originData.dn} ${at.dn}, ${primary.dn} / ${secondary.dn}`;
  return { build, level, summary, leveledBlock, warnings: warn };
}

/**
 * Finish a build.txt import with the user's choices: the alignment, and Respec (to the character's
 * level) or leveled. Either way each bought slot takes the lowest free slot level at or after its
 * power's level (lowestFreeLevels); a power keeps its slots in the game's order, levels ascending.
 *
 * @param gd Game data the build opens on.
 * @param imp The import (readBuildTxt).
 * @param options The alignment, and whether the build is a Respec.
 * @return The build, ready for checkBuild / loadBuild.
 */
export function finishBuildTxt(
  gd: GameData,
  imp: BuildTxtImport,
  options: { alignment: Alignment; respec: boolean },
): Build {
  const build = cloneBuild(imp.build);
  build.alignment = options.alignment;
  if (options.respec) build.respecTo = imp.level;
  const keys: string[] = [];
  const owned: number[] = [];
  for (const entry of new BuildRules(gd, build).entries()) {
    for (let i = 1; i < entry.slots.length; i++) {
      keys.push(entry.key);
      owned.push(entry.level);
    }
  }
  const levels = lowestFreeLevels(
    gd.core.schedule.slot.filter((s) => s <= imp.level),
    owned,
    imp.level,
  );
  const byKey = new Map<string, number[]>();
  keys.forEach((k, i) => {
    const own = byKey.get(k);
    if (own) own.push(levels[i]!);
    else byKey.set(k, [levels[i]!]);
  });
  for (const [key, levels] of byKey) {
    const ref = slotsFor(build, key);
    if (!ref) continue;
    levels.sort((x, y) => x - y);
    ref.set(ref.slots.map((s, i) => (i === 0 ? s : { ...s, level: levels[i - 1] ?? s.level })));
  }
  return build;
}
