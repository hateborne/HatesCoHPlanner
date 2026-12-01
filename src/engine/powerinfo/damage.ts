/**
 * The power info's damage totals (the client's getTotalDamage): the walk of a power's effect
 * groups into templates, and the average damage of a power, of the pseudo-pets it makes and of the
 * powers it executes.
 */
import type { GameData } from '../../data/gamedata.ts';
import { clamp } from '../../data/numbers.ts';
import type { AttribMod, Effect, InfoNode, PetCreation, PetPower } from '../../data/types.ts';
import type { DamageBoost } from '../boost.ts';
import { eachAttribMod, executedPower } from '../effects.ts';
import { infoRequirement, type EvalContext } from '../requirement.ts';
import { ASPECT } from './attribs.ts';
import { MAX_PET_DEPTH, contextFor, creationsOf, petPower, plusOf, type InfoRun } from './run.ts';
import { tagMode } from './tagmodes.ts';
import { magnitudeAndDuration, requirementNotes, tickCount, type Tmpl } from './templates.ts';

/** A power the damage sums run: its full name and its effect groups (a Power or a pet's power). */
export interface PowerSource {
  n: string; // its full name (its pets are listed under it)
  eff?: Effect[]; // its effect groups
  act?: Effect[]; // its activation effect groups
}

// How many ExecutePower steps deep the client follows (a recursion counter it checks before each).
const MAX_EXECUTE_DEPTH = 4;

/**
 * Walk effect groups (PvE, visible, requirements met by the client's power-info check), yielding
 * one template per mod x attribute.
 *
 * The templates come in the client's template-list order: each group's sub-groups before its
 * own mods (its loader, decompiled), so the lines read in the game's order.
 *
 * Each template keeps its own group's chance and its tick chance apart: the live client's
 * getTotalDamage and power_AddEffects read only the template's own group's chance, never a parent
 * group's (decompiled; confirmed in game: Executioner's Shot's crits, Thunder Strike's team crits).
 * HideFromInfo and PPM groups are walked too (marked `hide`, as they aren't listed): the client's
 * markAllTypes counts them, and so does a pseudo-pet's damage (`pet`; the character's own powers'
 * stay out of the total, the owner's decision).
 *
 * A group with a tag mode (tagMode) shows the mode's chance on its own lines in place of its own;
 * the damage total keeps the group's own chance.
 *
 * @param infoRun The power info's shared state (the server's flags, the character's context).
 * @param effects The groups.
 * @param requirements The parent groups' requirements.
 * @param out Where the templates go.
 * @param ec The requirement context of the class running the power.
 * @param pet The power is a pseudo-pet's.
 * @param hidden A parent group is HideFromInfo or PPM (a pet's).
 * @param parents The parent groups, nearest first.
 * @param notes The groups' own notes from the info file, laid out as the groups.
 */
export function templates(
  infoRun: InfoRun,
  effects: Effect[] | undefined,
  requirements: string[][],
  out: Tmpl[],
  ec: EvalContext = infoRun.ctx,
  pet = false,
  hidden = false,
  parents: readonly Effect[] = [],
  notes?: readonly InfoNode[],
): void {
  const { ownTagModes, ownGroupRequirement, pvpListed } = infoRun;
  const classKey = String(ec.prop('archetype'));
  const owner = ec.ownerProp ? String(ec.ownerProp('archetype')) : null;
  for (const [gi, effect] of (effects ?? []).entries()) {
    // a PvP-only group only comes from the info file, for a client that lists it (Thunderspy's)
    if (effect.fl?.includes('PVPOnly') && !pvpListed) continue;
    const node = notes?.[gi] ?? null;
    // a hidden group is walked too: the client's markAllTypes counts it, and a pet's damage does
    const hide = hidden || !!effect.fl?.includes('HideFromInfo') || !!effect.ppm;
    const chance = effect.ch ?? 1;
    // the requirements its line and damage read: Homecoming's client reads every group above too
    // (its check and its notes walk the parents), Thunderspy's the group's own only
    const own = effect.req && effect.req.length ? [effect.req] : [];
    const rq = ownGroupRequirement ? own : [...requirements, ...own];
    // the client's own cut-down check (infoRequirement), not the game's evaluator: it lists the
    // Combo Level and "Only if hidden" groups, and leaves out another archetype's. On Homecoming a
    // failing group hides its sub-groups; on Thunderspy they are checked on their own
    const met = rq.every((r) => infoRequirement(r, classKey, owner));
    if (!met && !ownGroupRequirement) continue;
    // the client's template list: a group's sub-groups first, then its own mods
    if (effect.sub?.length) templates(infoRun, effect.sub, rq, out, ec, pet, hide, [effect, ...parents], node?.s);
    if (!met) continue;
    const mode = tagMode(effect, parents, ownTagModes);
    for (const [mi, attribMod] of (effect.m ?? []).entries()) {
      if (attribMod.t === 'SkillMagnitude') continue;
      const tc = attribMod.tc ?? 1;
      const base = {
        attribMod,
        chance,
        shown: mode ? mode.chance : chance,
        mode: mode?.note ?? null,
        modeTag: mode?.tag ?? null,
        tick: tc,
        info: node?.m?.[mi] ?? null,
        hide,
        counted: pet || !hide,
        delay: attribMod.del ?? effect.del ?? 0,
        requirements: rq,
        tags: effect.tag ?? [],
        evalOk: true,
      };
      for (const attrib of attribMod.a) out.push({ ...base, attrib });
    }
  }
}

/**
 * A power's groups as the client lists them (the info file's, where they differ from the version's
 * own: Thunderspy's PvP-only groups) and their own notes.
 *
 * @param gd Game data.
 * @param name The power's full name.
 * @param effects Its groups in the version's own files.
 * @param act Its activation groups there.
 * @return The groups, the activation groups and the notes laid out as each.
 */
export function groupsOf(gd: GameData, name: string, effects: Effect[] | undefined, act: Effect[] | undefined) {
  const g = gd.info?.groups?.[name];
  const n = gd.info?.notes[name];
  return { eff: g ? g.eff : effects, act: g ? g.act : act, ne: n?.e, na: n?.a };
}

/**
 * A pseudo-pet's power's templates, walked with the pet's requirement context.
 *
 * @param infoRun The power info's shared state.
 * @param name The pet power's full name.
 * @param pp The pet power.
 * @param ec The pet's requirement context.
 * @return The templates.
 */
export function petTemplates(infoRun: InfoRun, name: string, pp: PetPower, ec: EvalContext): Tmpl[] {
  const out: Tmpl[] = [];
  const g = groupsOf(infoRun.gd, name, pp.eff, pp.act);
  templates(infoRun, g.eff, [], out, ec, /*pet=*/ true, false, [], g.ne);
  templates(infoRun, g.act, [], out, ec, /*pet=*/ true, false, [], g.na);
  return out;
}

/** The class a power runs with: its tables, its requirement context, and whether it is a pet's. */
export interface Runner {
  classKey: string; // the class's name
  table: (tableName: string) => number; // a table's value for the class, at the level shown
  ec: EvalContext; // its requirement context
  pet: boolean; // it is a pseudo-pet
  // it takes the character's damage strength: the character, or a pet that copies its creator's mods
  takesStrength: boolean;
}

/**
 * How many times a template's magnitude counts in an average, as getTotalDamage counts damage:
 * once at its chance, or once per tick of its duration, a CancelOnMiss effect stopping at its
 * first missed tick. The client takes a DoT at its tick chance and anything else at its own
 * group's chance.
 *
 * With the build's boosts, a group whose tag mode a power switches (Fiery Embrace) follows the
 * switch: raised, it lands at the mode's chance in place of its own (a DoT at its tick chance, as
 * ever); not raised, it never lands, a DoT included.
 *
 * @param boost The build's damage boosts; none: no boosts.
 * @param t The template.
 * @param duration Its duration in seconds (0: applied once).
 * @return The expected number of times it lands.
 */
export function expectedHits(boost: DamageBoost | undefined, t: Tmpl, duration: number): number {
  const tag = t.modeTag;
  const switched = tag !== null && !!boost?.switchTags.some((x) => tag.includes(x));
  const raised = switched && boost!.tags.some((x) => tag!.includes(x));
  if (switched && !raised) return 0;
  const chance = duration ? t.tick : raised ? t.shown : t.chance;
  if (!duration) return chance;
  const ticks = tickCount(duration, t.attribMod.per);
  if (!t.attribMod.fl?.includes('CancelOnMiss')) return ticks * chance;
  let avg = 0;
  let k = 1;
  for (; k < ticks; k++) avg += Math.pow(chance, k) * (1 - chance) * k;
  return avg + Math.pow(chance, k) * ticks;
}

/**
 * Whether a template's mode requirements hold for the build's boosts: a requirement that is only
 * tests of power modes (`kUnleashMight Source.Mode?`, joined by `&&`, each perhaps negated) is
 * read against the modes the build's running powers set, when a power of the build sets one of
 * them at all (Super Strength's Might groups count only while Rage is switched on). Any other
 * requirement, and every one without boosts, holds: the client's damage total reads no modes.
 *
 * @param boost The build's damage boosts; none: no boosts.
 * @param t The template.
 * @return False when a mode it needs is switched off.
 */
function modesHold(boost: DamageBoost | undefined, t: Tmpl): boolean {
  if (!boost?.switchModes.size) return true;
  // a mode some power of the build can switch
  const known = (name: string) =>
    boost.switchModes.has(name) || (name.startsWith('k') && boost.switchModes.has(name.slice(1)));
  // a mode that is switched on
  const set = (name: string) => boost.modes.has(name) || (name.startsWith('k') && boost.modes.has(name.slice(1)));
  for (const requirement of t.requirements) {
    const toks = requirement.map((x) => x.toLowerCase());
    let ok = true;
    let any = false;
    let i = 0;
    while (i < toks.length) {
      if (toks[i] === '&&') {
        i++;
        continue;
      }
      if (toks[i + 1] !== 'source.mode?') break;
      const name = toks[i]!;
      const not = toks[i + 2] === '!';
      if (known(name)) {
        any = true;
        if (set(name) === not) ok = false;
      }
      i += not ? 3 : 2;
    }
    // not a plain list of mode tests: left to the client's rule
    if (i < toks.length) continue;
    if (any && !ok) return false;
  }
  return true;
}

/** A power's average damage, summed four ways. */
export interface Damage {
  base: number; // no enhancements
  total: number; // with the power's enhancements
  boosted: number; // with its enhancements and the build's damage strength, capped
  bare: number; // with the build's damage strength alone (an executed power without CopyBoosts)
}

/**
 * The multiplier a damage template takes with the build's damage strength: 1 + its enhancement
 * strength + the character's strength for its damage type, held between 0 and the archetype's
 * cap. A template that ignores strength takes none of the character's, nor does a pet's unless
 * the pet copies its creator's mods (`Runner.takesStrength`); such a pet is held under the creator's cap
 * (its own class's isn't in the data).
 *
 * @param boost The build's damage boosts; none: no boosts.
 * @param t The template.
 * @param takesStrength Its power's runner takes the character's damage strength (`Runner.takesStrength`).
 * @param enhancedStrength Its enhancement strength (0 for a power run without its enhancements).
 * @return The multiplier.
 */
export function strengthWith(
  boost: DamageBoost | undefined,
  t: Tmpl,
  takesStrength: boolean,
  enhancedStrength: number,
): number {
  if (t.attribMod.fl?.includes('IgnoreStrength')) return 1;
  if (!boost || !takesStrength) return 1 + enhancedStrength;
  const cap = boost.cap.get(t.attrib) ?? Infinity;
  return clamp(1 + enhancedStrength + (boost.strength.get(t.attrib) ?? 0), 0, cap);
}

/**
 * getTotalDamage: the average damage of a power's templates, base and enhanced, plus that of
 * every pseudo-pet it creates (petDamage) and every power it executes (execDamage).
 *
 * @param infoRun The power info's shared state.
 * @param source The power: its full name (its pets are listed under it) and its effect groups.
 * @param tmpls Its templates, walked with the runner's requirement context.
 * @param run The class running it.
 * @param depth How many pets deep this power runs (0: the character's own).
 * @param execDepth How many ExecutePower steps deep it runs.
 * @return The damage sums.
 */
export function totalDamage(
  infoRun: InfoRun,
  source: PowerSource,
  tmpls: readonly Tmpl[],
  run: Runner,
  depth: number,
  execDepth: number,
): Damage {
  const { hp, strengthAt, boost } = infoRun;
  const table = run.table;
  let base = 0;
  let total = 0;
  let boosted = 0;
  let bare = 0;
  for (const t of tmpls) {
    if (!t.counted || t.attrib < 0 || t.attrib >= hp || ASPECT[t.attribMod.asp] !== 'Abs') continue;
    if (requirementNotes(t.requirements, true).length) continue;
    if (!modesHold(boost, t)) continue;
    const { magnitude, duration } = magnitudeAndDuration(table(t.attribMod.tbl), t.attribMod);
    if (!(magnitude < 0)) continue;
    const enhancedStrength = t.attribMod.fl?.includes('IgnoreStrength') ? 0 : strengthAt(t.attrib);
    const hits = expectedHits(boost, t, duration);
    base += -magnitude * hits;
    total += -magnitude * hits * (1 + enhancedStrength);
    boosted += -magnitude * hits * strengthWith(boost, t, run.takesStrength, enhancedStrength);
    bare += -magnitude * hits * strengthWith(boost, t, run.takesStrength, 0);
  }
  const pets = petDamage(infoRun, source, run, depth, execDepth);
  const exec = execDamage(infoRun, source, run, depth, execDepth);
  return {
    base: base + pets.base + exec.base,
    total: total + pets.total + exec.total,
    boosted: boosted + pets.boosted + exec.boosted,
    bare: bare + pets.bare + exec.bare,
  };
}

/**
 * Every mod of these groups (and the groups in them) that executes a power, once per such attribute.
 *
 * @param gd Game data (the ExecutePower offset).
 * @param effects The groups.
 * @return The mods.
 */
function executeAttribMods(gd: GameData, effects: Effect[] | undefined): AttribMod[] {
  const EXECUTE = gd.attribByName.get('ExecutePower') ?? 512;
  const out: AttribMod[] = [];
  for (const attribMod of eachAttribMod(effects))
    for (const attrib of attribMod.a) if (attrib === EXECUTE) out.push(attribMod);
  return out;
}

/**
 * The damage of the powers a power executes (ExecutePower), as the live client's getTotalDamage
 * adds it (both clients, decompiled): each one's own total, run by the same class, with its
 * enhanced damage only when the mod has CopyBoosts. Every executing mod counts, whatever its
 * group's chance, requirements or flags, as the client reads its whole template list: those of
 * PvP-only groups, which the export drops, come from the pets file (`exec`). Executions nest at
 * most four deep.
 *
 * @param infoRun The power info's shared state.
 * @param source The executing power (its full name finds its PvP-only executions).
 * @param run The class running it.
 * @param depth How many pets deep it runs.
 * @param execDepth How many ExecutePower steps deep it runs.
 * @return The damage sums.
 */
function execDamage(infoRun: InfoRun, source: PowerSource, run: Runner, depth: number, execDepth: number): Damage {
  const { gd } = infoRun;
  let base = 0;
  let total = 0;
  let boosted = 0;
  let bare = 0;
  if (execDepth >= MAX_EXECUTE_DEPTH) return { base, total, boosted, bare };
  const pvpOnly = (gd.pets?.exec?.[source.n] ?? []).map((x): Pick<AttribMod, 'pwn' | 'fl'> => ({
    pwn: x.p,
    fl: x.boosts ? ['CopyBoosts'] : [],
  }));
  const attribMods: Pick<AttribMod, 'pw' | 'pwn' | 'fl'>[] = [
    ...executeAttribMods(gd, source.eff),
    ...executeAttribMods(gd, source.act),
    ...pvpOnly,
  ];
  for (const attribMod of attribMods) {
    // the character's powers name what they execute by id; a pet's (from the pets file) by name
    const named =
      attribMod.pwn?.map((fullName) => ({
        n: fullName,
        pp: executedPower(gd, fullName),
      })) ?? [];
    const byId =
      attribMod.pw?.map((id) => {
        const pp = gd.powerById.get(id);
        return { n: pp?.n ?? '', pp };
      }) ?? [];
    for (const { n, pp } of [...byId, ...named]) {
      if (!pp) continue;
      const tmpls: Tmpl[] = [];
      const g = groupsOf(gd, n, pp.eff, pp.act);
      templates(infoRun, g.eff, [], tmpls, run.ec, run.pet);
      templates(infoRun, g.act, [], tmpls, run.ec, run.pet);
      const r = totalDamage(infoRun, { n, eff: pp.eff, act: pp.act }, tmpls, run, depth, execDepth + 1);
      base += r.base;
      total += attribMod.fl?.includes('CopyBoosts') ? r.total : r.base;
      boosted += attribMod.fl?.includes('CopyBoosts') ? r.boosted : r.bare;
      bare += r.bare;
    }
  }
  return { base, total, boosted, bare };
}

/**
 * Whether a pseudo-pet copies its creator's mods (CopyCreatorMods): the pets file says so
 * (`mods`, from the EntCreate mod's flag or its villain def's). For a file made before it carried
 * that, the EntCreate mods of the creating power that match the creation (duration, CopyBoosts,
 * PseudoPet) all have the flag (Homecoming's mods; a villain def's isn't in the version's files).
 *
 * @param gd Game data (the EntCreate offset).
 * @param source The creating power's effect groups.
 * @param c The creation.
 * @return True when it does.
 */
export function copiesAttribMods(gd: GameData, source: { eff?: Effect[]; act?: Effect[] }, c: PetCreation): boolean {
  const ENT_CREATE = gd.attribByName.get('EntCreate') ?? 469;
  if (c.mods) return true;
  // the EntCreate mods that match the creation, sub-groups included
  const found: AttribMod[] = [];
  for (const effects of [source.eff, source.act])
    for (const attribMod of eachAttribMod(effects)) {
      const fl = attribMod.fl ?? [];
      if (
        attribMod.a.includes(ENT_CREATE) &&
        (attribMod.dur ?? 0) === (c.dur ?? 0) &&
        fl.includes('CopyBoosts') === !!c.boosts &&
        fl.includes('PseudoPet') === !!c.pseudo
      )
        found.push(attribMod);
    }
  return found.length > 0 && found.every((m) => m.fl?.includes('CopyCreatorMods'));
}

/**
 * The damage of the pseudo-pets a power creates, as the live client's getTotalDamage adds it
 * (its pet branch, decompiled; Homecoming's differs from the OuroV2 source's uiPowerInfo.c).
 *
 * 1. A pet counts only when every power it runs is Auto (pet_IsAutoOnly).
 * 2. It runs with its creator's class when it is a PseudoPet, else with its own class.
 * 3. Each pet power's damage is its own total (totalDamage, with the pet's class, its creator's
 *    class for `source.owner>`, and the character's enhancement strengths), times
 *    max(1, floor(the mod's Duration / the pet power's ActivatePeriod)) when that period isn't 0
 *    (Thunderspy's client adds one: the file's `plus`). The division is the client's
 *    single-precision one.
 * 4. Without CopyBoosts its enhanced damage is its base damage.
 * 5. Its templates follow the client's chance rules (templates, `pet`): a DoT at its tick
 *    chance, anything else at its own group's chance, HideFromInfo and PPM groups included.
 * 6. What its powers execute runs as the pet too (execDamage).
 * 7. The boosted damage (the planner's own): a pet whose EntCreate mod has CopyCreatorMods gets a
 *    copy of its creator's strength mods when it is made (character_CreatePet, character_pet.c),
 *    so it takes the build's damage strength when its creator does (copiesAttribMods).
 *
 * @param infoRun The power info's shared state.
 * @param source The creating power: its full name and its effect groups.
 * @param by The class running the creating power.
 * @param depth How many pets deep the creating power runs.
 * @param execDepth How many ExecutePower steps deep it runs.
 * @return The pet damage sums (none without the version's pet file).
 */
function petDamage(infoRun: InfoRun, source: PowerSource, by: Runner, depth: number, execDepth: number): Damage {
  const { gd, level } = infoRun;
  const name = source.n;
  const classKey = by.classKey;
  let base = 0;
  let total = 0;
  let boosted = 0;
  let bare = 0;
  if (depth >= MAX_PET_DEPTH) return { base, total, boosted, bare };
  const plus = plusOf(gd);
  for (const c of creationsOf(gd, name)) {
    const powers = c.p.map((pn) => [pn, petPower(gd, pn)] as const);
    if (powers.some(([, pp]) => pp && pp.type !== 'Auto')) continue;
    const petClassKey = c.pseudo ? classKey : c.cls;
    if (!petClassKey) continue;
    const run: Runner = {
      classKey: petClassKey,
      table: (tableName) => gd.classTable(petClassKey, tableName, level),
      ec: contextFor(level, petClassKey, classKey),
      pet: true,
      takesStrength: by.takesStrength && copiesAttribMods(gd, source, c),
    };
    for (const [pn, pp] of powers) {
      if (!pp) continue;
      const r = totalDamage(
        infoRun,
        { n: pn, eff: pp.eff, act: pp.act },
        petTemplates(infoRun, pn, pp, run.ec),
        run,
        depth + 1,
        execDepth,
      );
      const ap = pp.ap ?? 0;
      const times = ap ? Math.max(1, Math.floor(Math.fround(Math.fround(c.dur ?? 0) / Math.fround(ap))) + plus) : 1;
      base += r.base * times;
      total += (c.boosts ? r.total : r.base) * times;
      boosted += (c.boosts ? r.boosted : r.bare) * times;
      bare += r.bare * times;
    }
  }
  return { base, total, boosted, bare };
}
