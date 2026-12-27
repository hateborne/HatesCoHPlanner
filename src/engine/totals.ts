/**
 * Build totals: defense, resistance, recharge, damage, accuracy, to-hit, HP, regeneration,
 * recovery, endurance and movement, with the source of every contribution.
 *
 * Mirrors MidsReborn's totals model on top of the game's own attribute math (mod_Fill):
 * magnitude = class table[level] x scale x (1 + enhancement strength unless IgnoreStrength).
 * Active powers: autos and toggles on, clicks off, each overridable per power (defaultsOf: no
 * emergency toggles, one toggle of each exclusive group). A running power
 * also applies its slotted pieces' own effects (Miracle's +Recovery, Kismet's +ToHit).
 */
import { GameData } from '../data/gamedata.ts';
import type { Archetype, BoostSet, Effect, AttribMod, Power } from '../data/types.ts';
import type { Build, Slot } from './build.ts';
import { boostAttribMods, effectiveness, powerStrength, strengthMemo, type StrengthMemo } from './enhance.ts';
import type { CombatState } from './combat.ts';
import { aimedAt, inCombatState, inModeOf } from './context.ts';
import { evalRequirement, namesVillain, type EvalContext } from './requirement.ts';
import type { BuildEntry, BuildRules } from './rules.ts';
import { earnedBonuses, type EarnedBonus } from './boostsetbonus.ts';
import { affectsSelf, eachAttribMod } from './effects.ts';
import { runTimes } from './powerinfo/redirect.ts';

/** One contribution to a totals line: the power or bonus that gives it, and how much. */
export interface Source {
  name: string; // display name of the contributing power or bonus
  value: number;
}

/** A source that only sometimes applies (a roll each time its power ticks): listed, never summed. */
export interface ChanceSource {
  name: string; // display name of the piece or power
  chance: number; // 0..1, rolled each time the power applies
  value: number; // what it gives when the roll succeeds, in the line's unit
  duration?: number; // seconds it lasts once it lands
}

/** One stat's total: its summed and capped value, its cap, the sources that add up to it and its chance sources. */
export interface TotalsLine {
  key: string; // e.g. 'def.Smashing', 'res.Fire', 'rech'
  label: string;
  value: number; // raw sum (fractions: 0.45 = 45%)
  capped: number; // after the archetype cap
  cap?: number;
  sources: Source[];
  chances?: ChanceSource[]; // chance sources, kept out of value and sources (alphabetical)
}

/** One aggregated stat of a set's bonuses ("Energy (Res)" 1.5%, "Max HP" 1.13%, "Knockback (Prot)" 4). */
export interface BoostSetBonusFigure {
  label: string;
  value: number; // fraction for '%', a plain magnitude for 'magnitude', feet for 'ft'
  unit: '%' | 'magnitude' | 'ft';
}

/** Every bonus one set gives the build, summed over the powers it is slotted in. */
export interface BoostSetBonusGroup {
  boostSet: BoostSet;
  counts: number[]; // pieces slotted per power that earns a set bonus (2+), largest first: Decimation (6) (3) (2)
  figures: BoostSetBonusFigure[];
}

/** A build's finished totals at a level: the totals lines, hit points, regeneration, recovery, speeds, set bonuses. */
export interface Totals {
  level: number;
  lines: Map<string, TotalsLine>;
  hpMax: number;
  hpBase: number;
  regenerationPerSecond: number;
  recoveryPerSecond: number;
  regenerationPerSecondRaw: number; // before the archetype's regeneration cap
  recoveryPerSecondRaw: number; // before the recovery cap
  hpRaw: number; // max HP before the HP cap
  setGroups: BoostSetBonusGroup[]; // active set bonuses by set (rule-of-5 copies and unique pieces' globals left out)
  bonusesOver5: number; // bonus copies suppressed by the rule of 5
  speeds: { run: number; fly: number; jump: number; jumpHeight: number }; // x 21 ft/s (height: x 4 ft), capped
  perception: number; // feet, capped
  enduranceMax: number;
  enduranceUsePerSecond: number;
  bonuses: EarnedBonus[];
}

/**
 * A granted toggle that runs one at a time with its siblings (Bio Armor's Adaptations, Dual
 * Pistols' ammunition, Staff Fighting's forms): auto-issued, with a GroupMembership the game uses
 * to switch the others off. These start off; the overview offers one switch per group.
 */
export function isExclusiveToggle(power: Power): boolean {
  return power.type === 'Toggle' && !!power.auto && (power.gm?.length ?? 0) > 0;
}

/**
 * Whether a power is counted in totals by default: autos and toggles, except the inherent
 * utility toggles (Rest, Walk, Sprint), which would otherwise apply their resting/walking
 * penalties, and exclusive granted toggles (none of a group runs until one is chosen). Every
 * power can still be switched on or off per build.
 */
export function defaultOn(power: Power): boolean {
  if (isExclusiveToggle(power)) return false;
  if (power.type === 'Auto') return true;
  if (power.type !== 'Toggle') return false;
  return !power.n.startsWith('Inherent.Inherent.');
}

// what a last-ditch toggle does to its user while it runs: makes it untouchable, intangible, or
// able to affect only itself
const EMERGENCY = new Set(['Untouchable', 'Intangible', 'OnlyAffectsSelf']);

/**
 * Whether a toggle is an emergency mode (Hibernate, Icy Bastion, Geode, Phase Shift, Personal
 * Force Field, Nebulous Form): while it runs its user is untouchable, intangible or can affect only
 * itself. Players switch these on for a moment to survive, so counting one as always running
 * would swell regeneration, defense and resistance past anything a fight sees.
 *
 * @param gd Game data (attribute names).
 * @param power The power.
 * @return True for a toggle that gives its user one of those states.
 */
export function isEmergencyToggle(gd: GameData, power: Power): boolean {
  if (power.type !== 'Toggle') return false;
  // whether any mod, sub-groups included, gives the caster an emergency state
  const gives = (effects: Effect[] | undefined): boolean => {
    for (const m of eachAttribMod(effects))
      if (m.tg === 'Caster' && m.a.some((a) => EMERGENCY.has(gd.attribName.get(a) ?? ''))) return true;
    return false;
  };
  return gives(power.eff) || gives(power.act);
}

/**
 * The build's toggles that switch each other off, as groups of two or more.
 *
 * Switching a toggle on shuts off every running toggle that shares any GroupMembership with it
 * (character_ShutOffAllTogglePowersInSameGroup, character_combat.c): Kheldian forms, the Rest
 * group (Phase Shift, Personal Force Field, Nebulous Form), travel toggles. Toggles join one group
 * through any shared membership. The granted exclusive toggles (isExclusiveToggle) have a switch
 * of their own and are left out.
 *
 * @param entries The build's entries.
 * @return Each group, earliest picked first.
 */
export function exclusiveGroups(entries: BuildEntry[]): BuildEntry[][] {
  const toggles = entries.filter(
    (e) => e.power.type === 'Toggle' && (e.power.gm?.length ?? 0) > 0 && !isExclusiveToggle(e.power),
  );
  const parent = toggles.map((_, i) => i);
  // the group a toggle belongs to (union-find root, shortening the path as it goes)
  const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i]!)));
  const byGroup = new Map<string, number>(); // membership -> first toggle holding it
  toggles.forEach((entry, i) => {
    for (const g of entry.power.gm!) {
      const j = byGroup.get(String(g));
      if (j === undefined) byGroup.set(String(g), i);
      else parent[root(i)] = root(j);
    }
  });
  const groups = new Map<number, BuildEntry[]>();
  toggles.forEach((e, i) => groups.set(root(i), [...(groups.get(root(i)) ?? []), e]));
  // sort key: earliest level first, then pick index
  const order = (entry: BuildEntry) => entry.level * 1000 + (entry.pickIndex ?? 999);
  return [...groups.values()].filter((g) => g.length > 1).map((g) => g.sort((a, b) => order(a) - order(b)));
}

/**
 * Whether a power upgrades pets (Equip Robot, Train Ninjas, ...): one of its grant or revoke mods sits
 * in a group whose requirements name a pet (`MastermindPets_Droid target.VillainName>`).
 *
 * @param gd Game data (attribute offsets).
 * @param power The power.
 * @return True for a pet upgrade.
 */
export function isPetUpgrade(gd: GameData, power: Power): boolean {
  const known = upgrades.get(power);
  if (known !== undefined) return known;
  const grants = new Set(
    ['GrantPower', 'GrantBoostedPower', 'RevokePower']
      .map((n) => gd.attribByName.get(n))
      .filter((a): a is number => a !== undefined),
  );
  // whether a mod grants or revokes a power in a group that names a pet (itself or an enclosing one)
  const walk = (effects: Effect[] | undefined, named: boolean): boolean =>
    (effects ?? []).some((effect) => {
      const here = named || namesVillain(effect.req);
      return (here && (effect.m ?? []).some((m) => m.a.some((a) => grants.has(a)))) || walk(effect.sub, here);
    });
  const is = walk(power.eff, false) || walk(power.act, false);
  upgrades.set(power, is);
  return is;
}

// isPetUpgrade's answers, per power: defaultsOf asks for every power of a build on each change
const upgrades = new WeakMap<Power, boolean>();

/**
 * Whether each of a build's powers counts in the totals by default: defaultOn, except emergency
 * toggles (off), and in each exclusive group only the earliest picked of those still on. A pet
 * upgrade is on: switched off, its pets go without it (petcards.ts).
 *
 * @param gd Game data.
 * @param entries The build's entries.
 * @return Entry key -> on by default.
 */
export function defaultsOf(gd: GameData, entries: BuildEntry[]): Map<string, boolean> {
  const out = new Map<string, boolean>();
  for (const entry of entries)
    out.set(
      entry.key,
      (defaultOn(entry.power) || isPetUpgrade(gd, entry.power)) && !isEmergencyToggle(gd, entry.power),
    );
  for (const g of exclusiveGroups(entries)) {
    let kept = false;
    for (const entry of g) {
      if (!out.get(entry.key)) continue;
      if (kept) out.set(entry.key, false);
      kept = true;
    }
  }
  return out;
}

// kept here too: other code imports it from the totals
export { affectsSelf };

/**
 * Whether an effect group can land on the character while its power runs: not one that reaches
 * only targets other than the main one (SecondaryTargetsOnly: Group Fly's lift for teammates, a
 * toggle's slow on nearby foes), since a self power's main target is the character.
 */
const onCharacter = (effect: Effect) => !effect.fl?.includes('SecondaryTargetsOnly');

/**
 * Whether a mod is a standing effect of a running power: applied as it ticks or activates, not
 * the burst it gives when switched off or when it runs out (OnDeactivate, OnExpire).
 */
const standing = (attribMod: AttribMod) => attribMod.app !== 'OnDeactivate' && attribMod.app !== 'OnExpire';

/**
 * Walk the standing mods of effect groups that always land: no chance below 1, no PPM, not only on
 * secondary targets, requirements met.
 *
 * A group tagged StealthCrit is left out: the bonus of a strike from stealth (Mask Presence's +50%
 * damage, Shinobi's +25%, each lasting 0.75 s), which a toggle would otherwise give as if always
 * there (the owner's decision, November 20, 2026).
 *
 * @param effects The groups.
 * @param ctx Requirement context.
 * @param visit Called per mod.
 */
export function walkEffects(
  effects: Effect[] | undefined,
  ctx: EvalContext,
  visit: (attribMod: AttribMod) => void,
): void {
  for (const effect of effects ?? []) {
    if (effect.ch !== undefined && effect.ch < 1) continue;
    if (effect.ppm) continue;
    if (!onCharacter(effect)) continue;
    if (effect.tag?.some((t) => t.toLowerCase() === 'stealthcrit')) continue;
    if (!evalRequirement(effect.req, ctx)) continue;
    // a mod stopped by an event the combat state has just set off (Hide's defense in combat)
    for (const attribMod of effect.m ?? [])
      if (standing(attribMod) && !(attribMod.sup && ctx.suppressed?.(attribMod.sup, attribMod.a))) visit(attribMod);
    walkEffects(effect.sub, ctx, visit);
  }
}

/**
 * Walk the status-effect mods (protection or resistance) of a power's chance effects, with the
 * chance each lands at: the effects walkEffects leaves out.
 *
 * A unique piece's global power is an auto power that rolls its chance every time it ticks, for
 * an effect lasting until the next tick (Shield Wall's and Gladiator's Armor's 20% chance of
 * teleport resistance). The game rolls each power's chance on its own, so these are listed beside
 * the line rather than summed or averaged into it. Chance damage, heals and absorbs are procs, not
 * standing protection, and are left out.
 *
 * @param gd Game data (attribute names).
 * @param effects The effects.
 * @param ctx Requirement context.
 * @param visit Called per status-effect mod with the chance it lands at (0..1).
 * @param chance The chance of the effect holding these (for sub effects).
 */
function walkChanceStatus(
  gd: GameData,
  effects: Effect[] | undefined,
  ctx: EvalContext,
  visit: (attribMod: AttribMod, chance: number) => void,
  chance = 1,
): void {
  for (const effect of effects ?? []) {
    if (effect.ppm || !onCharacter(effect) || !evalRequirement(effect.req, ctx)) continue;
    const groupChance = chance * (effect.ch ?? 1);
    if (groupChance < 1) {
      for (const attribMod of effect.m ?? []) {
        if (!standing(attribMod)) continue;
        const status = attribMod.a.every((a) => MEZ_NAMES.includes(gd.attribName.get(a) ?? ''));
        if (status && (attribMod.asp === 'Resistance' || attribMod.asp === 'Current')) visit(attribMod, groupChance);
      }
    }
    walkChanceStatus(gd, effect.sub, ctx, visit, groupChance);
  }
}

/** Compare display names alphabetically, ignoring case ("Positron's Blast" before "Preventive Medicine"). */
const byName = (a: string, b: string): number => a.localeCompare(b, 'en', { sensitivity: 'base', numeric: true });

/**
 * Whether a mod only carries a number for help text: a unique piece's "Null" attribute effect
 * (Luck of the Gambler's 7.5% recharge, whose real effect is the set's global bonus power).
 *
 * @param gd Game data.
 * @param attribMod The mod.
 * @return True when every attribute it touches is Null.
 */
function isNullAttribMod(gd: GameData, attribMod: AttribMod): boolean {
  return attribMod.a.every((a) => gd.attribName.get(a) === 'Null');
}

// Maximum-aspect mods that raise a current value's cap (Super Speed, Fly, Long Jump): attribute
// name -> the line key the raise is kept under, `max.<key>`
const CAP_RAISE: Record<string, string> = {
  SpeedRunning: 'run',
  SpeedFlying: 'fly',
  SpeedJumping: 'jumpspd',
  JumpHeight: 'jumph',
  Regeneration: 'regen',
  Recovery: 'recov',
  PerceptionRadius: 'perc',
};

// status effects: attribute name -> label (Current aspect: protection, Resistance aspect: resistance)
export const MEZ: Record<string, string> = {
  Held: 'Hold',
  Immobilized: 'Immobilize',
  Stunned: 'Stun',
  Sleep: 'Sleep',
  Knock: 'Knockback',
  Knockup: 'Knockup',
  Confused: 'Confuse',
  Terrorized: 'Terrorize',
  Repel: 'Repel',
  Teleport: 'Teleport',
};
const MEZ_NAMES = Object.keys(MEZ);

/** What one mod adds to one totals line. */
export interface AttribModLine {
  key: string; // the line's key: 'def.03', 'res.00', 'rech', 'mezprot.Knock'
  label: string;
  value: number; // in the line's unit (fractions: 0.05 = 5%)
}

// a damage type's display name
const damageNameOf = (gd: GameData, i: number) => gd.core.attribNames.Damage[i]?.dn ?? `Type ${i}`;
// a defense type's display name
const defenseNameOf = (gd: GameData, i: number) => gd.core.attribNames.Defense[i]?.dn ?? `Type ${i}`;

/**
 * The totals lines one mod of a power adds to when it lands on the character.
 *
 * magnitude = class table[level] x scale x (1 + enhancement strength unless IgnoreStrength), filed
 * under the line its attribute and aspect belong to. "All" defense is filed under 'def.base';
 * computeTotals folds it into each typed defense at the end.
 *
 * @param gd Game data.
 * @param at The character's archetype (its mod tables).
 * @param level 0-based level the tables are read at.
 * @param power The power the mod belongs to.
 * @param attribMod The mod.
 * @param strength The power's enhancement strength by attribute, or null for none (set bonuses).
 * @return One entry per line the mod touches (a zero value included).
 */
function attribModLines(
  gd: GameData,
  at: Archetype,
  level: number,
  power: Power,
  attribMod: AttribMod,
  strength: Map<number, number> | null,
): AttribModLine[] {
  if (!affectsSelf(power, attribMod)) return [];
  return attribLines(gd, attribMod, gd.table(at, attribMod.tbl, level) * attribMod.sc, strength);
}

/**
 * The totals lines a mod adds to when it lands, its magnitude read from some class's table: the
 * character's own (attribModLines), or a pet's or its creator's (a pet's stats, pettotals.ts).
 *
 * @param gd Game data.
 * @param attribMod The mod.
 * @param base Its unenhanced magnitude: the caster's class table at its level x the mod's scale.
 * @param strength The caster's enhancement strength for the power by attribute, or null for none.
 * @return One entry per line the mod touches (a zero value included).
 */
export function attribLines(
  gd: GameData,
  attribMod: AttribMod,
  base: number,
  strength: Map<number, number> | null,
): AttribModLine[] {
  if (attribMod.t !== 'Magnitude' && attribMod.t !== 'Duration') return [];
  const out: AttribModLine[] = [];
  /**
   * Adds one line to the result.
   *
   * @param key The line's key.
   * @param label The line's label.
   * @param value The value, in the line's unit.
   */
  const add = (key: string, label: string, value: number) => out.push({ key, label, value });
  for (const attrib of attribMod.a) {
    const name = gd.attribName.get(attrib) ?? '';
    let magnitude = attribMod.t === 'Duration' ? (attribMod.mag ?? 1) : base;
    if (attribMod.t === 'Magnitude' && strength && !attribMod.fl?.includes('IgnoreStrength')) {
      magnitude *= 1 + (strength.get(attrib) ?? 0);
    }
    const dm = /^DamageType(\d+)$/.exec(name);
    const df = /^DefenseType(\d+)$/.exec(name);
    switch (attribMod.asp) {
      case 'Current':
        if (df) add(`def.${df[1]}`, defenseNameOf(gd, Number(df[1])), magnitude);
        else if (name === 'Defense') add('def.base', 'All', magnitude);
        else if (name === 'ToHit') add('tohit', 'ToHit', magnitude);
        else if (name === 'Regeneration') add('regen', 'Regeneration', magnitude);
        else if (name === 'Recovery') add('recov', 'Recovery', magnitude);
        else if (name === 'SpeedRunning') add('run', 'Run Speed', magnitude);
        else if (name === 'SpeedFlying') add('fly', 'Fly Speed', magnitude);
        else if (name === 'SpeedJumping') add('jumpspd', 'Jump Speed', magnitude);
        else if (name === 'JumpHeight') add('jumph', 'Jump Height', magnitude);
        else if (name === 'StealthRadius') add('stealth', 'Stealth', magnitude);
        else if (name === 'PerceptionRadius') add('perc', 'Perception', magnitude);
        else if (MEZ_NAMES.includes(name)) {
          if (magnitude < 0) add(`mezprot.${name}`, MEZ[name]!, -magnitude);
        }
        break;
      case 'Resistance':
        if (dm) add(`res.${dm[1]}`, damageNameOf(gd, Number(dm[1])), magnitude);
        else if (MEZ_NAMES.includes(name)) {
          add(`mezres.${name}`, MEZ[name]!, magnitude);
        } else add(`resx.${name}`, `${name} resistance`, magnitude);
        break;
      case 'Strength':
        if (dm) add(`dmg.${dm[1]}`, damageNameOf(gd, Number(dm[1])), magnitude);
        else if (name === 'RechargeTime') add('rech', 'Recharge', magnitude);
        else if (name === 'Accuracy') add('acc', 'Accuracy', magnitude);
        else if (name === 'EnduranceDiscount') add('endrdx', 'Endurance Reduction', magnitude);
        else if (name === 'Range') add('range', 'Range', magnitude);
        else if (name === 'HitPoints') add('heal', 'Healing', magnitude);
        break;
      case 'Maximum':
        if (name === 'HitPoints') add('hp', 'Max HP', magnitude);
        else if (name === 'Endurance') add('endmax', 'Max Endurance', magnitude);
        else if (name === 'Absorb') add('absorb', 'Absorb', magnitude);
        else if (CAP_RAISE[name]) add(`max.${CAP_RAISE[name]}`, `${name} cap`, magnitude);
        break;
      case 'Absolute':
        if (name === 'Absorb') add('absorb', 'Absorb', magnitude);
        break;
      default:
        break;
    }
  }
  return out;
}

/**
 * Walk the mods of an earned bonus that land on its owner.
 *
 * A set bonus lands on its owner. Homecoming aims its effects at Caster (its Affected mods are the
 * share for pets, ea MyPet); Thunderspy's +Damage bonuses are Affected mods of a power whose target
 * is the caster, so they count by affectsSelf. A piece's global keeps to Caster: its other mods are
 * what it does to others when it fires.
 *
 * @param bonus The earned bonus (its power, and whether it is a piece's global).
 * @param ctx Requirement context of the character.
 * @param visit Called with each mod.
 */
function walkBonusAttribMods(
  bonus: { power: Power; global: boolean },
  ctx: EvalContext,
  visit: (attribMod: AttribMod) => void,
): void {
  walkEffects(
    bonus.power.eff,
    ctx,
    (m) => (m.tg === 'Caster' || (!bonus.global && affectsSelf(bonus.power, m))) && visit(m),
  );
  walkEffects(bonus.power.act, ctx, visit);
}

/**
 * What one earned bonus adds to the totals lines, as computeTotals counts it (the rule of 5 aside:
 * a suppressed copy is the caller's to leave out).
 *
 * "All" defense is folded into every typed defense line here, so the keys are the ones the
 * finished totals carry.
 *
 * @param gd Game data.
 * @param at The character's archetype.
 * @param bonus The bonus: its power, and whether it is a unique piece's global.
 * @param level 0-based level the tables are read at.
 * @param ctx Requirement context of the character (BuildRules.ctx).
 * @return One entry per line, values summed; lines the bonus leaves at zero are left out.
 */
export function bonusLines(
  gd: GameData,
  at: Archetype,
  bonus: { power: Power; global: boolean },
  level: number,
  ctx: EvalContext,
): AttribModLine[] {
  const sum = lineSum(gd);
  walkBonusAttribMods(bonus, ctx, (attribMod) => {
    for (const l of attribModLines(gd, at, level, bonus.power, attribMod, null)) sum.add(l);
  });
  return sum.lines();
}

/**
 * Sums mod lines by key, with "All" defense ('def.base') folded into every typed defense line, as
 * the finished totals carry it.
 *
 * @param gd Game data (the defense types).
 * @return `add` to take a line, `lines` for the sums (zero lines left out).
 */
function lineSum(gd: GameData): { add: (l: AttribModLine) => void; lines: () => AttribModLine[] } {
  const sum = new Map<string, AttribModLine>();
  // adds a line's value to the sum under its key
  const put = (l: AttribModLine) => {
    const current = sum.get(l.key);
    if (current) current.value += l.value;
    else sum.set(l.key, { ...l });
  };
  return {
    add: (l) => {
      if (l.key !== 'def.base') put(l);
      else
        for (let i = 0; i < gd.core.attribNames.Defense.length; i++)
          put({ key: `def.${String(i).padStart(2, '0')}`, label: defenseNameOf(gd, i), value: l.value });
    },
    lines: () => [...sum.values()].filter((l) => l.value !== 0),
  };
}

/**
 * What a caller that reads the same running powers many times over one state (the set finder)
 * keeps between reads: everything here depends on the state's context and level alone, never on
 * what a power has slotted.
 */
export interface TotalsMemo {
  own: Map<Effect[], AttribMod[]>; // effect groups -> their standing mods that land, in walkEffects' order
  boosts: Map<number, AttribMod[]>; // boost id -> the mods of its own effects that count
  strength: StrengthMemo; // powerStrength's memo, for the state's archetype and level
}

/** @return An empty TotalsMemo. */
export function totalsMemo(): TotalsMemo {
  return { own: new Map(), boosts: new Map(), strength: strengthMemo() };
}

/** What the totals are worked out from: the powers counted at a level and whether each runs. */
export interface TotalsState {
  level: number; // 0-based level the totals are worked out at
  xpLevel: number; // the character's real level, which a slotted piece's own effects must work at
  ctx: EvalContext; // requirement context, with the modes the running powers set
  entries: BuildEntry[]; // the powers owned at the level
  isOn: (entry: BuildEntry) => boolean; // whether a power counts as running
  outOfCombat: CombatState; // the combat state it was made for
  build: Build; // the build it was made for
  memo?: TotalsMemo; // set by a caller that reads the state many times (the set finder's runningLines calls)
}

/**
 * The state computeTotals sums from: who is asking (requirement context), which powers the build
 * has at the level, and which of them run.
 *
 * @param gd Game data.
 * @param rules Rules view of the build.
 * @param build The build (for per-power toggles).
 * @param level 0-based level (default 49, or the exemplar or stop level).
 * @param outOfCombat The combat state (CombatState): by default the character is in combat, so a
 *   bonus a fight stops isn't counted; true counts it (the Out of Combat switch), and 'travel'
 *   counts only travel speed and stealth (the set finder).
 * @return The state.
 */
export function totalsState(
  gd: GameData,
  rules: BuildRules,
  build: Build,
  level = build.exemplar ?? build.endLevel ?? 49,
  outOfCombat: CombatState = false,
): TotalsState {
  const owned = rules.ownedAt(level);
  // what the totals count lands on the character: the target is a player, and is the source
  const ctx = inCombatState(aimedAt(rules.ctx(level, owned), { type: 'player', isSource: true }), gd, outOfCombat);
  // defaults from the whole build, so which form of an exclusive group runs doesn't change with
  // the level the totals are worked out at
  const defaults = defaultsOf(gd, rules.entries());
  const entries: BuildEntry[] = rules.entries().filter((e) => e.level <= level);
  // whether a power counts as running: its own switch, else the build's default for it
  const isOn = (entry: BuildEntry) => entry.on ?? defaults.get(entry.key) ?? defaultOn(entry.power);

  // Power modes the running powers set (SetMode, e.g. Bio Armor's Adaptations): other powers'
  // effects test them with `k<Mode> Source.Mode?`
  const setMode = gd.attribByName.get('SetMode') ?? 473;
  const modeNames = gd.core.attribNames.Mode ?? [];
  const modes = new Set<string>();
  for (const entry of entries) {
    if (!isOn(entry)) continue;
    for (const effects of [entry.power.eff, entry.power.act]) {
      walkEffects(effects, ctx, (attribMod) => {
        if (attribMod.a.includes(setMode) && attribMod.mag !== undefined) {
          const modeName = modeNames[attribMod.mag]?.n;
          if (modeName) modes.add(modeName.toLowerCase());
        }
      });
    }
  }
  ctx.inMode = inModeOf(modes);

  // a slotted piece's own effects work at the character's real level, which exemplaring leaves alone
  const xpLevel = build.exemplar !== undefined && level === build.exemplar ? (build.endLevel ?? 49) : level;
  return { level, xpLevel, ctx, entries, isOn, outOfCombat, build };
}

/**
 * Walk what one running power adds to the totals: its own effects at its slotted strength, then
 * its slotted pieces' own effects.
 *
 * A slotted piece's own effects (Miracle's +Recovery, Kismet's +ToHit, the travel sets' stealth)
 * land on the character each time the power holding it applies, while the piece works at the
 * character's real level (character_AccrueBoosts tests boost_Effectiveness at
 * character_CalcExperienceLevel and sets bBonusAttributes; character_ApplyPower attaches the
 * piece's non-boost templates). They stack by replacement, so a piece in two running powers counts
 * once: `boostApplied` carries the pieces already counted.
 *
 * @param gd Game data.
 * @param at The character's archetype.
 * @param state The totals state.
 * @param e The power and its slots.
 * @param boostApplied Boost ids whose own effects are already counted; this power's are added.
 * @param visit Called with each line and the display name of its source (the power, or the piece).
 * @return The power's enhancement strength by attribute (after ED).
 */
function walkRunning(
  gd: GameData,
  at: Archetype,
  state: TotalsState,
  e: { power: Power; slots: Slot[] },
  boostApplied: Set<number>,
  visit: (l: AttribModLine, source: string) => void,
): Map<number, number> {
  const power = e.power;
  const memo = state.memo;
  const slots = e.slots.filter((s) => s.level <= state.level);
  const strength = powerStrength(
    gd,
    at,
    power,
    slots.map((s) => s.enh),
    state.level,
    memo?.strength,
  ).post;
  // visits the lines of one mod at the power's slotted strength
  const take = (attribMod: AttribMod, source: string) => {
    for (const l of attribModLines(gd, at, state.level, power, attribMod, strength)) visit(l, source);
  };
  /**
   * Visit the mods of a power's own effects that land.
   *
   * They are the same on every read of a state: with a memo they are listed once.
   *
   * @param effects The effects, if any.
   */
  const own = (effects: Effect[] | undefined): void => {
    if (!effects) return;
    if (!memo) return walkEffects(effects, state.ctx, (m) => take(m, power.dn));
    let attribMods = memo.own.get(effects);
    if (!attribMods) {
      const list: AttribMod[] = [];
      walkEffects(effects, state.ctx, (m) => list.push(m));
      memo.own.set(effects, (attribMods = list));
    }
    for (const m of attribMods) take(m, power.dn);
  };
  own(power.eff);
  own(power.act);
  for (const id of workingBoosts(gd, state, e.slots)) {
    if (boostApplied.has(id)) continue;
    boostApplied.add(id);
    const boost = gd.power(id);
    let attribMods = memo?.boosts.get(id);
    if (!attribMods) {
      const list: AttribMod[] = [];
      const enhancing = new Set(boostAttribMods(boost));
      walkEffects(
        boost.eff,
        state.ctx,
        (m) => m.tg === 'Caster' && !enhancing.has(m) && !isNullAttribMod(gd, m) && list.push(m),
      );
      memo?.boosts.set(id, list);
      attribMods = list;
    }
    for (const m of attribMods) take(m, boost.dn);
  }
  return strength;
}

/**
 * The slotted pieces of a power whose own effects can count: in a slot the character has at the
 * totals' level, and working at the character's real level.
 *
 * @param gd Game data.
 * @param state The totals state.
 * @param slots The power's slots.
 * @return Their enhancement ids, in slot order (a piece slotted twice is listed twice).
 */
export function workingBoosts(gd: GameData, state: TotalsState, slots: readonly Slot[]): number[] {
  const out: number[] = [];
  for (const slot of slots) {
    const boost = slot.enh && slot.level <= state.level ? gd.powerById.get(slot.enh.boost) : undefined;
    if (slot.enh && boost && effectiveness(gd, boost, slot.enh, state.xpLevel) > 0) out.push(boost.id);
  }
  return out;
}

/**
 * What one running power adds to the totals lines with a given slotting, as computeTotals counts
 * it: the power's own effects and its pieces' own effects (set bonuses and a toggle's endurance
 * cost aside).
 *
 * @param gd Game data.
 * @param at The character's archetype.
 * @param state The totals state of the build the power is in.
 * @param e The power and the slots to read it with.
 * @param skip Enhancement ids whose own effects another running power already gives (a piece in
 *   two running powers counts once).
 * @return The lines, summed by key ("All" defense folded into each type), and the power's
 *   enhancement strength by attribute.
 */
export function runningLines(
  gd: GameData,
  at: Archetype,
  state: TotalsState,
  e: { power: Power; slots: Slot[] },
  skip?: Iterable<number>,
): { lines: AttribModLine[]; strength: Map<number, number> } {
  const sum = lineSum(gd);
  const strength = walkRunning(gd, at, state, e, new Set<number>(skip), (l) => sum.add(l));
  return { lines: sum.lines(), strength };
}

/**
 * The attribute tables a character's totals read: an archetype's, or a pet's class's (PetClass,
 * whose missing tables are empty: every value then falls back to its default).
 */
export type ClassTables = Pick<Archetype, 'base' | 'min' | 'max' | 'maxMax' | 'strMax' | 'resMax'>;

// Defense past this buys nothing against an enemy of the character's level: its base chance to hit
// is 50% and the final chance never goes under 5% (CalcToHit, character_combat.c). It is a soft
// cap: defense above it still counts against a foe with a to-hit buff or of a higher level, so the
// totals never cut a defense value to it; they only mark that it has been reached.
export const DEFENSE_SOFT_CAP = 0.45;

/** @return Whether a defense value has reached the soft cap (within a float's rounding). */
export const atDefenseSoftCap = (defense: number): boolean => defense >= DEFENSE_SOFT_CAP - 1e-6;

/**
 * The archetype's cap on a totals line, for the lines that have one: damage resistance, damage
 * and recharge.
 *
 * @param tables The archetype (or a pet's class tables).
 * @param key The line's key ('res.03', 'dmg.00', 'rech').
 * @param level 0-based level.
 * @return The cap in the line's unit, or undefined for a line without one.
 */
export function lineCap(tables: ClassTables, key: string, level: number): number | undefined {
  const dm = /^res\.(\d+)$/.exec(key);
  if (dm) return GameData.attribAt(tables.resMax, `DamageType${dm[1]}`, level, 0.75);
  const dd = /^dmg\.(\d+)$/.exec(key);
  if (dd) return GameData.attribAt(tables.strMax, `DamageType${dd[1]}`, level, 5) - 1;
  if (key === 'rech') return GameData.attribAt(tables.strMax, 'RechargeTime', level, 5) - 1;
  return undefined;
}

/** A power's recharge enhancement measured against the recharge strength cap. */
export interface RechargeWaste {
  cap: number; // the archetype's recharge strength cap as a bonus (0-based: 4 = +400%)
  combined: number; // this power's own recharge (after ED) plus the build's global recharge
  wasted: number; // how much of this power's own recharge enhancement does nothing (0.45 = +45%; 0 when none)
}

/**
 * How much of a power's own recharge enhancement is thrown away at the recharge strength cap.
 *
 * The game makes a power's recharge strength from the character's (the global recharge, not yet
 * clamped for a player) plus the power's own slotted recharge after ED, then clamps the sum to
 * the class's RechargeTime strength cap (character_AccrueBoosts, character_mods.c: AggregateStrength
 * then ClampStrength; lineCap 'rech'). Recharge past the cap changes nothing, so any of the power's
 * own recharge enhancement above the room the global recharge leaves (cap - global) is wasted.
 *
 * @param localRecharge The power's own recharge enhancement strength after ED (0.95 = +95%).
 * @param globalRecharge The build's global recharge (totals 'rech' line value, uncapped; 0.7 = +70%).
 * @param cap The recharge strength cap as a bonus (lineCap(at, 'rech', level), e.g. 4 = +400%).
 * @return The wall figures, or null when the power has no recharge enhancement that could be wasted.
 */
export function rechargeWaste(localRecharge: number, globalRecharge: number, cap: number): RechargeWaste | null {
  if (!(localRecharge > 0)) return null;
  const combined = localRecharge + globalRecharge;
  const room = Math.max(0, cap - globalRecharge); // local recharge that still shortens the cooldown
  return { cap, combined, wasted: Math.max(0, localRecharge - room) };
}

// the least waste a power is listed for at a cap: under a tenth of a percent rounds away
export const WASTE_LISTED = 0.0005;

/** A power whose recharge or damage reaches its strength cap. */
export interface CappedPower {
  key: string; // the power's entry key
  power: Power; // the power
  stat: 'rech' | 'dmg'; // the cap reached: recharge, or damage (of the type it deals that is nearest it)
  local: number; // its own enhancement of that stat after ED (0.95 = +95%)
  waste: RechargeWaste; // the cap, the combined strength and what is wasted
}

/** @return The damage types (indexes, 0 = Smashing) a power's own effects deal to others, procs and pets left out. */
function ownDamageTypes(gd: GameData, power: Power): number[] {
  const first = gd.attribByName.get('DamageType00') ?? 0;
  const hp = gd.attribByName.get('HitPoints') ?? 80;
  const heal = gd.attribByName.get('DamageType07');
  const out = new Set<number>();
  for (const effects of [power.eff, power.act])
    for (const attribMod of eachAttribMod(effects))
      if (attribMod.asp === 'Absolute' && attribMod.tg !== 'Caster')
        for (const attrib of attribMod.a)
          if (attrib >= first && attrib < hp && attrib !== heal) out.add((attrib - first) / 4);
  return [...out];
}

/**
 * The powers of a build whose own recharge or damage enhancement plus the build's global bonus
 * reaches the strength cap (rechargeWaste: the game clamps damage strength the same way, per
 * damage type), recharge first, each most wasted first.
 *
 * Powers with no recharge time (passives, a power that never recharges) are left out of the
 * recharge list; powers whose own effects deal no damage (pets' and procs' damage aside), of the
 * damage list. A power dealing several types is measured on the one nearest its cap.
 *
 * @param gd Game data.
 * @param rules Rules view of the build.
 * @param totals The build's totals at the level (its 'rech' and 'dmg.NN' lines are the global bonuses, uncapped).
 * @param level 0-based level the totals were worked out at.
 * @return The powers at or past a cap.
 */
export function strengthCapped(gd: GameData, rules: BuildRules, totals: Totals, level: number): CappedPower[] {
  const rechCap = lineCap(rules.at, 'rech', level);
  const rechAttrib = gd.attribByName.get('RechargeTime');
  const first = gd.attribByName.get('DamageType00') ?? 0;
  const globalRech = totals.lines.get('rech')?.value ?? 0;
  const rech: CappedPower[] = [];
  const dmg: CappedPower[] = [];
  // at the cap counts too: one more point of global bonus would be wasted there; a power with none of
  // its own enhancement wastes nothing, even where the global bonus alone reaches the cap
  const reaches = (waste: RechargeWaste | null, local: number): waste is RechargeWaste =>
    !!waste && local > 0 && waste.combined >= waste.cap - WASTE_LISTED;
  for (const entry of rules.entries()) {
    const power = entry.power;
    if (entry.level > level || power.type === 'Auto') continue;
    const enhs = entry.slots.filter((slot) => slot.level <= level).map((slot) => slot.enh);
    const post = powerStrength(gd, rules.at, power, enhs, level).post;
    // (a redirecting power's recharge may sit on a redirect: runTimes)
    if (rechCap !== undefined && rechAttrib !== undefined && runTimes(gd, power).recharge > 0) {
      const local = post.get(rechAttrib) ?? 0;
      const waste = rechargeWaste(local, globalRech, rechCap);
      if (reaches(waste, local)) rech.push({ key: entry.key, power, stat: 'rech', local, waste });
    }
    let nearest: CappedPower | null = null;
    for (const type of ownDamageTypes(gd, power)) {
      const key = `dmg.${String(type).padStart(2, '0')}`;
      const cap = lineCap(rules.at, key, level);
      const local = post.get(first + type * 4) ?? 0;
      const waste = cap === undefined ? null : rechargeWaste(local, totals.lines.get(key)?.value ?? 0, cap);
      if (reaches(waste, local) && (!nearest || waste.wasted > nearest.waste.wasted))
        nearest = { key: entry.key, power, stat: 'dmg', local, waste };
    }
    if (nearest) dmg.push(nearest);
  }
  // most wasted first
  const order = (a: CappedPower, b: CappedPower) => b.waste.wasted - a.waste.wasted;
  return [...rech.sort(order), ...dmg.sort(order)];
}

/** Totals lines being summed: each made on first use, every contribution kept as a source. */
export interface LineBook {
  lines: Map<string, TotalsLine>;
  lineOf: (key: string, label: string) => TotalsLine; // the line, made on first use
  add: (key: string, label: string, value: number, source: string) => void; // a nonzero contribution and its source
}

/** @return An empty LineBook. */
export function lineBook(): LineBook {
  const lines = new Map<string, TotalsLine>();
  // the line for a key, made on first use
  const lineOf = (key: string, label: string): TotalsLine => {
    let line = lines.get(key);
    if (!line) {
      line = { key, label, value: 0, capped: 0, sources: [] };
      lines.set(key, line);
    }
    return line;
  };
  /**
   * Adds a contribution to a line, with its source; a zero value is dropped.
   *
   * @param key The line's key.
   * @param label The line's label (used when the line is made).
   * @param value The value, in the line's unit.
   * @param source The display name of the power or bonus giving it.
   */
  const add = (key: string, label: string, value: number, source: string) => {
    if (!value) return;
    const line = lineOf(key, label);
    line.value += value;
    line.sources.push({ name: source, value });
  };
  return { lines, lineOf, add };
}

/** A running toggle's endurance cost before the character-wide End Discount. */
export interface ToggleCost {
  name: string; // the power's display name
  perSecond: number; // its base endurance cost per second
  slotted: number; // its own slotted End Reduction
}

/**
 * Compute totals for a build.
 *
 * @param gd Game data.
 * @param rules Rules view of the build.
 * @param build The build (for per-power toggles).
 * @param level 0-based level to compute at (default 49, or the exemplar level).
 * @param outOfCombat The combat state (totalsState): in combat by default, out of it for the
 *   Out of Combat switch, or travelling for the set finder.
 * @param given The totals state of that build at that level and combat state, when the caller has
 *   it already (totalsState); one made for another build, level or combat state is passed over.
 * @return The totals.
 */
export function computeTotals(
  gd: GameData,
  rules: BuildRules,
  build: Build,
  level = build.exemplar ?? build.endLevel ?? 49,
  outOfCombat: CombatState = false,
  given?: TotalsState,
): Totals {
  const at: Archetype = rules.at;
  const { lines, lineOf, add } = lineBook();

  // a damage type's display name
  const damageName = (i: number) => damageNameOf(gd, i);
  // a defense type's display name
  const defenseName = (i: number) => defenseNameOf(gd, i);

  const state =
    given && given.level === level && given.outOfCombat === outOfCombat && given.build === build
      ? given
      : totalsState(gd, rules, build, level, outOfCombat);
  const { ctx, entries, isOn } = state;

  /**
   * Adds the lines one mod gives the character.
   *
   * @param power The power the mod belongs to.
   * @param attribMod The mod.
   * @param strength The power's enhancement strength by attribute, or null for none.
   * @param sourceName The display name the lines are listed under.
   */
  const apply = (power: Power, attribMod: AttribMod, strength: Map<number, number> | null, sourceName: string) => {
    for (const l of attribModLines(gd, at, level, power, attribMod, strength)) add(l.key, l.label, l.value, sourceName);
  };
  /**
   * Lists a chance status effect (walkChanceStatus) on the protection or resistance line it would
   * raise, apart: the line's value counts only what is always there.
   *
   * @param power The power the mod belongs to.
   * @param attribMod The mod.
   * @param chance The chance it lands, 0 to 1.
   * @param sourceName The display name the chance is listed under.
   */
  const addChance = (power: Power, attribMod: AttribMod, chance: number, sourceName: string) => {
    if (!affectsSelf(power, attribMod) || attribMod.t !== 'Magnitude') return;
    const magnitude = gd.table(at, attribMod.tbl, level) * attribMod.sc;
    for (const attrib of attribMod.a) {
      const name = gd.attribName.get(attrib) ?? '';
      const key =
        attribMod.asp === 'Resistance'
          ? 'mezres'
          : attribMod.asp === 'Current' && magnitude < 0
            ? 'mezprot'
            : undefined;
      if (!key || !MEZ[name]) continue;
      (lineOf(`${key}.${name}`, MEZ[name]).chances ??= []).push({
        name: sourceName,
        chance,
        value: Math.abs(magnitude),
        duration: attribMod.dur,
      });
    }
  };

  // Active powers
  let enduranceUse = 0;
  // running toggles' base cost per second and their own slotted End Reduction; the cost needs the
  // character-wide End Discount too, known once set bonuses are in (below)
  const toggles: ToggleCost[] = [];
  const boostApplied = new Set<number>();
  for (const entry of entries) {
    if (!isOn(entry)) continue;
    const power = entry.power;
    const strength = walkRunning(gd, at, state, entry, boostApplied, (l, source) =>
      add(l.key, l.label, l.value, source),
    );
    if (power.type === 'Toggle' && power.end && power.ap) {
      toggles.push({
        name: power.dn,
        perSecond: power.end / power.ap,
        slotted: strength.get(gd.attribByName.get('EnduranceDiscount') ?? 368) ?? 0,
      });
    }
  }

  // Set bonuses, also summed per set for the breakdown (rule-of-5 copies count for neither). A
  // unique piece's global effect (Luck of the Gambler's recharge) counts under the piece's name but
  // is no set bonus: it adds no piece count or stat to its set's group.
  const hpBase0 = GameData.attribAt(at.max, 'HitPoints', level);
  const bonuses = earnedBonuses(gd, entries, level);
  type Group = { boostSet: BoostSet; counts: Map<string, number>; figures: Map<string, BoostSetBonusFigure> };
  const groups = new Map<number, Group>();
  // the set's group in the breakdown, made on first use
  const groupOf = (boostSet: BoostSet): Group => {
    let g = groups.get(boostSet.id);
    if (!g) groups.set(boostSet.id, (g = { boostSet, counts: new Map(), figures: new Map() }));
    return g;
  };
  // the readable figures of one bonus mod, in this build's terms
  const bonusFigures = (power: Power, attribMod: AttribMod): BoostSetBonusFigure[] =>
    describeBonusAttribMod(gd, at, power, attribMod, level, hpBase0, damageName, defenseName);
  let bonusesOver5 = 0;
  for (const earnedBonus of bonuses) {
    const g = earnedBonus.global ? undefined : groupOf(earnedBonus.boostSet);
    g?.counts.set(earnedBonus.entryKey, earnedBonus.slotted);
    if (earnedBonus.suppressed) {
      bonusesOver5++;
      continue;
    }
    // a set bonus is named by its set and piece count; a piece's global by the piece itself
    const label = g
      ? `${earnedBonus.boostSet.dn} (${earnedBonus.slotted})`
      : (earnedBonus.boost ?? earnedBonus.power).dn;
    // adds a bonus mod to the lines and, for a set bonus, to its set's figures
    const take = (attribMod: AttribMod) => {
      apply(earnedBonus.power, attribMod, null, label);
      if (!g) return;
      for (const figure of bonusFigures(earnedBonus.power, attribMod)) {
        const current = g.figures.get(figure.label);
        if (current) current.value += figure.value;
        else g.figures.set(figure.label, { ...figure });
      }
    };
    walkBonusAttribMods(earnedBonus, ctx, take);
    // a global's chance of a status effect at each tick is listed beside its line (walkChanceStatus)
    if (earnedBonus.global)
      walkChanceStatus(
        gd,
        earnedBonus.power.eff,
        ctx,
        (m, chance) => m.tg === 'Caster' && addChance(earnedBonus.power, m, chance, label),
      );
  }
  // every list in alphabetical order, so a source is easy to find: the sets, each set's bonuses
  const setGroups: BoostSetBonusGroup[] = [...groups.values()]
    .filter((g) => g.figures.size > 0)
    .map((g) => ({
      boostSet: g.boostSet,
      counts: [...g.counts.values()].sort((a, b) => b - a),
      figures: [...g.figures.values()].sort((a, b) => byName(a.label, b.label)),
    }))
    .sort((a, b) => byName(a.boostSet.dn, b.boostSet.dn));

  // Toggle costs: a power's End Reduction is the character's End Discount (set bonuses, Conserve
  // Power, ...) plus its own slotted pieces, and its cost per activation is divided by 1 + that
  // (character_tick.c: fEnduranceCost / pattrStrength->fEnduranceDiscount, where the power's
  // strength starts from the character's, character_mods.c)
  const globalDiscount = lines.get('endrdx')?.value ?? 0;
  for (const t of toggles) {
    const cost = t.perSecond / Math.max(0.01, 1 + globalDiscount + t.slotted);
    enduranceUse += cost;
    add('enduse', 'End use', -cost, t.name); // per toggle, negative: what drains the endurance bar
  }

  return {
    ...finishTotals(gd, at, level, { lines, lineOf, add }),
    setGroups,
    bonusesOver5,
    enduranceUsePerSecond: enduranceUse,
    bonuses,
  };
}

/** What finishTotals works out from summed lines: everything in Totals but the set bonuses and toggle costs. */
export type FinishedTotals = Omit<Totals, 'setGroups' | 'bonusesOver5' | 'enduranceUsePerSecond' | 'bonuses'>;

/**
 * Finish summed totals lines against a class: "All" defense folded into each type, caps applied,
 * and hit points, endurance, regeneration, recovery, movement and perception worked out from the
 * class's base values, minimums and caps.
 *
 * @param gd Game data.
 * @param tables The class's attribute tables (the character's archetype, or a pet's class).
 * @param level 0-based level.
 * @param book The summed lines; their sources are sorted and their caps set here.
 * @return The finished totals.
 */
export function finishTotals(gd: GameData, tables: ClassTables, level: number, book: LineBook): FinishedTotals {
  const { lines, lineOf } = book;
  // a defense type's display name
  const defenseName = (i: number) => defenseNameOf(gd, i);
  // Fold the "all types" defense into each typed defense, apply caps.
  const allDefense = lines.get('def.base');
  for (let i = 0; i < gd.core.attribNames.Defense.length; i++) {
    const line = lineOf(`def.${String(i).padStart(2, '0')}`, defenseName(i));
    if (allDefense) {
      line.value += allDefense.value;
      line.sources.push(...allDefense.sources);
    }
  }
  const hpBase = GameData.attribAt(tables.max, 'HitPoints', level);
  const hpCap = GameData.attribAt(tables.maxMax, 'HitPoints', level);
  for (const line of lines.values()) {
    line.sources.sort((a, b) => byName(a.name, b.name)); // stable: one name's entries keep their order
    line.chances?.sort((a, b) => byName(a.name, b.name));
    line.capped = line.value;
    const cap = lineCap(tables, line.key, level);
    if (cap !== undefined) {
      line.cap = cap;
      line.capped = Math.min(line.value, cap);
    }
  }
  const hpMax = Math.min(hpBase + (lines.get('hp')?.value ?? 0), hpCap);
  const hpLine = lineOf('hp', 'Max HP');
  hpLine.cap = hpCap;
  hpLine.capped = hpMax;
  // a class's maximum endurance (every archetype's is 100) and what its powers add
  const enduranceMax = GameData.attribAt(tables.max, 'Endurance', level, 100) + (lines.get('endmax')?.value ?? 0);
  /**
   * CalcCur: the class base times (1 + the summed mods), e.g. Fly's 1.5 x (1 + 1.61).
   *
   * @param attribName The attribute's name in the class tables.
   * @param fallback The base when the class table has none.
   * @param key The totals line holding the summed mods.
   * @return The value before any cap.
   */
  const currentValue = (attribName: string, fallback: number, key: string) =>
    GameData.attribAt(tables.base, attribName, level, fallback) * (1 + (lines.get(key)?.value ?? 0));
  // ClampCur against attrMax: the class maximum plus Maximum-aspect raises, which ClampMax holds
  // under the class's MaxMax (Super Speed lifts the run cap from 6.46 to 8.398)
  const capOf = (attribName: string, key: string) =>
    Math.min(
      GameData.attribAt(tables.max, attribName, level, 1e9) + (lines.get(`max.${key}`)?.value ?? 0),
      GameData.attribAt(tables.maxMax, attribName, level, 1e9),
    );
  // ClampCur against attrMin too: the class minimum (one it doesn't list is 0), so a class that
  // can't regenerate (the Maintenance Drone's -999999 regeneration) shows none, not a loss
  const floorOf = (attribName: string) => GameData.attribAt(tables.min, attribName, level, 0);
  /**
   * The value held between the class minimum and its cap.
   *
   * @param attribName The attribute's name in the class tables.
   * @param fallback The base when the class table has none.
   * @param key The totals line holding the summed mods.
   * @return The value after the cap and the floor.
   */
  const capped = (attribName: string, fallback: number, key: string) =>
    Math.max(floorOf(attribName), Math.min(currentValue(attribName, fallback, key), capOf(attribName, key)));
  const regenerationRaw = currentValue('Regeneration', 0.25, 'regen');
  const recoveryRaw = currentValue('Recovery', 1, 'recov');
  // per second: the regeneration or recovery value as a share of max HP or endurance
  const perSecond = (value: number, max: number) => value * (1 / 0.6) * (max / 100);
  return {
    level,
    lines,
    hpMax,
    hpBase,
    regenerationPerSecond: perSecond(
      Math.max(floorOf('Regeneration'), Math.min(regenerationRaw, capOf('Regeneration', 'regen'))),
      hpMax,
    ),
    recoveryPerSecond: perSecond(
      Math.max(floorOf('Recovery'), Math.min(recoveryRaw, capOf('Recovery', 'recov'))),
      enduranceMax,
    ),
    regenerationPerSecondRaw: perSecond(regenerationRaw, hpMax),
    recoveryPerSecondRaw: perSecond(recoveryRaw, enduranceMax),
    hpRaw: hpBase + (lines.get('hp')?.value ?? 0),
    speeds: {
      run: capped('SpeedRunning', 1, 'run'),
      fly: capped('SpeedFlying', 1.5, 'fly'),
      jump: capped('SpeedJumping', 1, 'jumpspd'),
      jumpHeight: capped('JumpHeight', 1, 'jumph'),
    },
    // perception mods are fractions of the base radius (+0.6 = +60%), unlike stealth's feet
    perception: capped('PerceptionRadius', 500, 'perc'),
    enduranceMax,
  };
}

/**
 * A set bonus mod as readable stats for the per-set breakdown: damage and defense types one by
 * one, a mod covering five or more status effects as "Mez", Max HP as a share of the base HP.
 */
function describeBonusAttribMod(
  gd: GameData,
  at: Archetype,
  power: Power,
  attribMod: AttribMod,
  level: number,
  hpBase: number,
  damageName: (i: number) => string,
  defenseName: (i: number) => string,
): BoostSetBonusFigure[] {
  if (!affectsSelf(power, attribMod) || (attribMod.t !== 'Magnitude' && attribMod.t !== 'Duration')) return [];
  const magnitude =
    attribMod.t === 'Duration' ? (attribMod.mag ?? 1) : gd.table(at, attribMod.tbl, level) * attribMod.sc;
  const names = attribMod.a.map((a) => gd.attribName.get(a) ?? '');
  const out: BoostSetBonusFigure[] = [];
  // adds a percentage figure (the mod's magnitude unless another value is given)
  const pct = (label: string, value = magnitude) => out.push({ label, value, unit: '%' });
  const mez = names.filter((n) => MEZ_NAMES.includes(n));
  const damageTypes = names.filter((n) => /^DamageType\d+$/.test(n));
  const defenseTypes = names.filter((n) => /^DefenseType\d+$/.test(n));
  const other = names.filter((n) => !mez.includes(n) && !damageTypes.includes(n) && !defenseTypes.includes(n));
  // a damage type attribute's display name, underscores as spaces
  const damageLabel = (attribName: string) =>
    damageName(Number(attribName.slice('DamageType'.length))).replace(/_/g, ' ');
  // a defense type attribute's display name, underscores as spaces
  const defenseLabel = (attribName: string) =>
    defenseName(Number(attribName.slice('DefenseType'.length))).replace(/_/g, ' ');
  // an attribute's label: its table name, else its name split into words
  const nice = (attribName: string) => BONUS_LABEL[attribName] ?? attribName.replace(/([a-z])([A-Z])/g, '$1 $2');
  switch (attribMod.asp) {
    case 'Resistance':
      for (const attribName of damageTypes) pct(`${damageLabel(attribName)} (Res)`);
      if (mez.length >= 5) pct('Mez (Res)');
      else for (const attribName of mez) pct(`${MEZ[attribName]} (Res)`);
      if (defenseTypes.length) pct('Defense (Res)');
      for (const attribName of other)
        pct(`${/^Speed(Running|Flying)$/.test(attribName) ? 'Slow' : nice(attribName)} (Res)`);
      break;
    case 'Current':
      for (const attribName of defenseTypes) pct(`${defenseLabel(attribName)} (Def)`);
      if (magnitude < 0 && mez.length >= 5) out.push({ label: 'Mez (Prot)', value: -magnitude, unit: 'magnitude' });
      else if (magnitude < 0)
        for (const attribName of mez)
          out.push({ label: `${MEZ[attribName]} (Prot)`, value: -magnitude, unit: 'magnitude' });
      for (const attribName of other) {
        if (attribName === 'Defense') pct('All (Def)');
        else if (attribName === 'StealthRadius') out.push({ label: 'Stealth', value: magnitude, unit: 'ft' });
        else if (attribName === 'PerceptionRadius') pct('Perception');
        else pct(nice(attribName));
      }
      break;
    case 'Strength':
      if (damageTypes.length >= 8) pct('Damage');
      else for (const attribName of damageTypes) pct(`${damageLabel(attribName)} Damage`);
      for (const attribName of other) pct(nice(attribName));
      break;
    case 'Maximum':
      for (const attribName of other) {
        if (attribName === 'HitPoints') pct('Max HP', magnitude / hpBase);
        else if (attribName === 'Endurance') pct('Max End', magnitude / 100);
        else pct(`Max ${nice(attribName)}`);
      }
      break;
    default:
      break;
  }
  return out;
}

const BONUS_LABEL: Record<string, string> = {
  Regeneration: 'Regeneration',
  Recovery: 'Recovery',
  ToHit: 'ToHit',
  RechargeTime: 'Recharge',
  Accuracy: 'Accuracy',
  EnduranceDiscount: 'End Discount',
  Range: 'Range',
  SpeedRunning: 'Run Speed',
  SpeedFlying: 'Fly Speed',
  SpeedJumping: 'Jump Speed',
  JumpHeight: 'Jump Height',
  HitPoints: 'Healing',
  Endurance: 'Endurance',
};
