/**
 * Enhancements: what a power accepts, how strong a slotted enhancement is, and Enhancement
 * Diversification. Ported from boost.c (power_IsValidBoost, boost_Effectiveness),
 * character_mods.c (boost magnitude) and character_attribs.c (AggregateStrength / ED).
 */
import type { GameData } from '../data/gamedata.ts';
import { clamp } from '../data/numbers.ts';
import { serverById } from '../data/servers.ts';
import type { Archetype, BoostSet, DimReturnSet, AttribMod, Power } from '../data/types.ts';
import type { SlottedEnh } from './build.ts';
import { eachAttribMod } from './effects.ts';

export const ORIGIN_COUNT = 5;

/** The picker family an enhancement belongs to: its group of tabs and sections in the enhancement picker. */
export type BoostFamily =
  | 'Training'
  | 'Origin'
  | 'Invention'
  | 'Set'
  | 'Hamidon'
  | 'Hydra'
  | 'Titan'
  | 'DSync'
  | 'Synthetic'
  | 'Talisman'
  | 'Other';

/** @return The picker family of an enhancement power. */
export function boostFamily(gd: GameData, boost: Power): BoostFamily {
  if (gd.boostSetOf.has(boost.id)) return 'Set';
  const short = boost.n.split('.')[1] ?? '';
  // Generic_* covers Training enhancements and a few event pieces; only the plain-framed
  // "Training:" ones are TOs.
  if (short.startsWith('Generic_')) return /^Training/i.test(boost.dn) ? 'Training' : 'Other';
  if (/^(Magic|Mutation|Natural|Science|Technology)_/.test(short)) return 'Origin';
  if (short.startsWith('Crafted_')) return 'Invention';
  if (short.startsWith('Hamidon_')) return 'Hamidon';
  if (short.startsWith('Hydra_')) return 'Hydra';
  if (short.startsWith('Titan_')) return 'Titan';
  if (short.startsWith('DSync_')) return 'DSync';
  if (short.startsWith('Synthetic_')) return 'Synthetic';
  if (short.startsWith('Yins_')) return 'Talisman';
  return 'Other';
}

/** @return Short (middle) name of a power: "Boosts.X.X" -> "X". */
export function shortName(power: Power): string {
  return power.n.split('.')[1] ?? power.n;
}

// each power's short name in lower case, kept after the first look (a power's name never changes)
const lowerShort = new WeakMap<Power, string>();

/** @return A power's short name in lower case, as requirement expressions compare it. */
export function lowerShortName(power: Power): string {
  let name = lowerShort.get(power);
  if (name === undefined) lowerShort.set(power, (name = shortName(power).toLowerCase()));
  return name;
}

/**
 * @return The mods of an enhancement that strengthen the power it is slotted in.
 *
 * A "Recharge/Chance for X" piece keeps its recharge value in the same PPM group as its proc
 * (Attuned_Avalanche_F); the engine applies Boost-flagged Strength mods whatever group holds them
 * (uiCombineSpec.c ClientCalcBoosts), so in a PPM group only the mods flagged Boost count -- the
 * proc's own effect (Basilisk's Gaze's -Recharge on its target) is not flagged and stays out.
 */
export function boostAttribMods(boost: Power): AttribMod[] {
  const out: AttribMod[] = [];
  /**
   * Collects the Strength mods that count, through nested sub-effects.
   *
   * @param effects The effects to read.
   * @param inProc Whether an enclosing effect is a proc (PPM) group.
   */
  const walk = (effects: Power['eff'], inProc: boolean) => {
    for (const effect of effects ?? []) {
      if (effect.ch !== undefined && effect.ch < 1) continue;
      const proc = inProc || !!effect.ppm;
      for (const attribMod of effect.m ?? []) {
        const flagged = attribMod.fl?.includes('Boost');
        if (attribMod.asp === 'Strength' && (proc ? flagged === true : (flagged ?? true))) out.push(attribMod);
      }
      walk(effect.sub, proc);
    }
  };
  walk(boost.eff, false);
  return out;
}

/**
 * Whether an enhancement may be slotted into a power (engine power_IsValidBoost).
 *
 * @param gd Game data.
 * @param power Target power.
 * @param boost Enhancement power.
 * @param originIndex Character origin index (position in core.origins).
 */
export function canSlot(gd: GameData, power: Power, boost: Power, originIndex: number): boolean {
  const pba = power.ba ?? [];
  if (pba.length === 0 || (power.maxB ?? 0) === 0) return false;
  const ref = gd.boostSetOf.get(boost.id);
  if (ref && !ref.boostSet.elig.includes(power.id)) return false;
  const bba = boost.ba ?? [];
  const originOk = bba.some((v) => v < ORIGIN_COUNT && v === originIndex);
  const typeOk = bba.some((v) => v >= ORIGIN_COUNT && pba.includes(v));
  return originOk && typeOk;
}

/** Why a power takes no piece of a kind: the piece's type and the types the power takes (typeMismatch). */
export interface TypeMismatch {
  type: string; // the piece's type: its set's type ("Melee Damage"), else its enhancement type ("Damage")
  accepted: string[]; // the power's types of the same kind, in name order (empty: it takes none)
}

/**
 * Whether a power refuses a piece for its type, and the types on both sides when it does.
 *
 * A set piece goes only on a power its set lists (BoostSet.elig): the types compared are set types,
 * the power's being every type of set it takes. Any other piece compares its enhancement types
 * (Boost attribute names, "Enhance " left off) with the ones the power takes (power_IsValidBoost).
 *
 * @param gd Game data.
 * @param power The power.
 * @param boost The piece.
 * @return The two sides, or null when the power takes the piece's type.
 */
export function typeMismatch(gd: GameData, power: Power, boost: Power): TypeMismatch | null {
  const ref = gd.boostSetOf.get(boost.id);
  if (ref) {
    if (ref.boostSet.elig.includes(power.id)) return null;
    const accepted = new Set(gd.boostSets.filter((x) => x.elig.includes(power.id)).map((x) => x.grp));
    return { type: ref.boostSet.grp, accepted: [...accepted].sort((x, y) => x.localeCompare(y)) };
  }
  // an enhancement type's name, as the game lists it without its "Enhance " ("Damage")
  const typeName = (v: number) => (gd.core.attribNames.Boost[v - ORIGIN_COUNT]?.dn ?? '').replace(/^Enhance /, '');
  const pba = (power.maxB ?? 0) > 0 ? (power.ba ?? []) : [];
  const types = (boost.ba ?? []).filter((v) => v >= ORIGIN_COUNT);
  if (types.some((v) => pba.includes(v))) return null;
  const accepted = new Set(pba.filter((v) => v >= ORIGIN_COUNT).map(typeName));
  return {
    type: types.map(typeName).join(' / '),
    accepted: [...accepted].filter(Boolean).sort((x, y) => x.localeCompare(y)),
  };
}

/** IO set rarity tiers, one per Enhancement Converter group. */
export type RarityKind =
  'uncommon' | 'rare' | 'veryRare' | 'pvp' | 'archetype' | 'superiorArchetype' | 'winter' | 'superiorWinter' | 'event';

/** An IO set's rarity: its tier and the name the tooltip shows for it. */
export interface SetRarity {
  kind: RarityKind;
  name: string; // "Very Rare", "Archetype Origin", "Event", ...
  event?: string; // event sets only: which event the set came from ("Summer Blockbuster")
}

// Enhancement Converter group (BoostSet.conv, from boostsets.bin) -> tier. "Very Rare" is the
// game's own rarity name (menuMessages.ms); the rest follow the Homecoming wiki's Enhancement
// Sets legend, which sorts sets by the same converter groups.
const RARITY_BY_GROUP: Record<string, { kind: RarityKind; name: string }> = {
  ECUncommon: { kind: 'uncommon', name: 'Uncommon' },
  ECRare: { kind: 'rare', name: 'Rare' },
  ECVeryRare: { kind: 'veryRare', name: 'Very Rare' },
  ECPvP: { kind: 'pvp', name: 'PvP' },
  ECATO: { kind: 'archetype', name: 'Archetype Origin' },
  ECSATO: { kind: 'superiorArchetype', name: 'Superior Archetype Origin' },
  // Thunderspy files its newer archetype sets (Defiant Barrage, Gauntleted Fist, ...) in a second group
  ECATO2: { kind: 'archetype', name: 'Archetype Origin' },
  ECSATO2: { kind: 'superiorArchetype', name: 'Superior Archetype Origin' },
  ECWinter: { kind: 'winter', name: 'Winter Pack' },
  ECSWinter: { kind: 'superiorWinter', name: 'Superior Winter Pack' },
  ECUniversalDamage: { kind: 'event', name: 'Event' },
};

// The event sets share one converter group, so the game data can't say which event each came
// from; the owner chose the wiki's event names, keyed by set.
const EVENT_OF_SET: Record<string, string> = {
  Overwhelming_Force: 'Summer Blockbuster',
  Cupids_Crush: 'Spring Event Wedding',
};

/**
 * The rarity of an IO set, from its Enhancement Converter group.
 *
 * @param boostSet The set.
 * @return Its tier and name, or undefined when none of its groups is a known tier.
 */
export function setRarity(boostSet: BoostSet): SetRarity | undefined {
  for (const g of boostSet.conv) {
    const r = RARITY_BY_GROUP[g];
    if (!r) continue;
    const event = r.kind === 'event' ? EVENT_OF_SET[boostSet.n] : undefined;
    return event ? { ...r, event } : { ...r };
  }
  return undefined;
}

/** IO set level range as 0-based enhancement levels (boostsets.bin stores 1-based levels). */
export function setLevelRange(set: { minL: number; maxL: number }): [number, number] {
  return [Math.max(0, set.minL - 1), Math.max(0, set.maxL - 1)];
}

/**
 * Whether an IO's level is the one it was crafted at: a set piece or a common IO (Crafted_X).
 *
 * The Going Rogue pre-order pieces (Generic_X: Might of the Empire, Clockwork Efficiency,
 * Resistance Tactics, Syndicate Techniques, Will of the Seers) are IOs too, but they are handed
 * out, not crafted: /build_save lists them at level 1, and Homecoming's client hides their level
 * (BoostHideLevel). Attuned pieces follow the character.
 *
 * @param gd Game data.
 * @param boost Enhancement power.
 * @return True for a crafted (non-attuned) set piece or common IO.
 */
export function isCraftedInvention(gd: GameData, boost: Power): boolean {
  if (!boost.bie || boost.bup) return false;
  return gd.boostSetOf.has(boost.id) || shortName(boost).startsWith('Crafted_');
}

/**
 * The levels an IO is made at (0-based), for enhancements whose level is chosen.
 *
 * @param gd Game data.
 * @param boost Enhancement power.
 * @return A set piece's set range, a common IO's 10 to its maximum; null for attuned pieces (they
 *   follow the character), for the handed-out pre-order pieces (see isCraftedInvention) and for
 *   enhancements without an IO level (TO/DO/SO, HOs, ...).
 */
export function enhLevelRange(gd: GameData, boost: Power): [number, number] | null {
  if (!isCraftedInvention(gd, boost)) return null;
  const ref = gd.boostSetOf.get(boost.id);
  return ref ? setLevelRange(ref.boostSet) : [9, Math.min(49, (boost.maxBL ?? 50) - 1)];
}

/**
 * Bring a level the piece is to be made at down to one it is made at.
 *
 * Common IOs (Crafted_X outside a set) are made only at multiples of 5 (10, 15, ..., 50); set
 * pieces at any level of their set's range.
 *
 * @param gd Game data.
 * @param boost Enhancement power.
 * @param level The wanted level (0-based), already within enhLevelRange.
 * @return The highest level it is made at that is no higher, kept within its range.
 */
export function madeLevel(gd: GameData, boost: Power, level: number): number {
  const r = enhLevelRange(gd, boost);
  if (!r || gd.boostSetOf.has(boost.id)) return level;
  return Math.max(r[0], Math.floor((level + 1) / 5) * 5 - 1);
}

/**
 * How many levels above the character an IO or set piece still works (power_MinBoostUseLevel).
 *
 * Homecoming's client takes the boost effect table's length (3 levels). Thunderspy's client gives
 * these pieces none (its table has 50 flat entries, which only TO/DO/SO-style pieces use), so its
 * server entry says so (`enhLevelsAbove`).
 *
 * @param gd Game data (its server and boost effect tables).
 * @return The number of levels.
 */
export function levelsAbove(gd: GameData): number {
  return serverById(gd.serverId)?.enhLevelsAbove ?? gd.core.boostEffect.above.length - 1;
}

/**
 * The highest level (0-based) in a crafted piece's level range that a build at its last level can
 * use: as far above the character as an IO still works (levelsAbove), kept within the range.
 *
 * @param gd Game data.
 * @param range The piece's level range (enhLevelRange).
 * @param last The build's last level (0-based).
 * @return The level, not yet brought to one the piece is made at (madeLevel).
 */
export function highestIoLevel(gd: GameData, range: readonly [number, number], last: number): number {
  return clamp(last + levelsAbove(gd), range[0], range[1]);
}

/** Default enhancement level for a newly placed enhancement (0-based). */
export function defaultLevel(gd: GameData, boost: Power): number | undefined {
  if (boost.bup) return undefined; // attuned: scales with the character
  const ref = gd.boostSetOf.get(boost.id);
  if (ref) return setLevelRange(ref.boostSet)[1];
  // a handed-out pre-order piece comes at level 1 (isCraftedInvention)
  if (boost.bie) return isCraftedInvention(gd, boost) ? Math.min(49, (boost.maxBL ?? 50) - 1) : 0;
  return undefined;
}

/**
 * Level-effectiveness of an enhancement at a character level (boost_Effectiveness).
 *
 * @param gd Game data (boost effect tables).
 * @param boost Enhancement power.
 * @param enh Slotted enhancement settings.
 * @param charLevel 0-based character (combat) level.
 * @return Multiplier, 0 when the enhancement does nothing at this level.
 */
export function effectiveness(gd: GameData, boost: Power, enh: SlottedEnh, charLevel: number): number {
  const be = gd.core.boostEffect;
  const boosters = clamp(enh.boosters ?? 0, 0, be.boosters.length - 1);
  if (boost.bie) {
    // power_MinBoostUseLevel / power_MaxBoostUseLevel
    const [minSlot, maxSlot] = boost.slot ?? [-3, 49];
    const level = boostLevel(boost, enh, charLevel);
    const minUse = boost.bup ? minSlot : Math.max(minSlot, level - levelsAbove(gd));
    if (charLevel < minUse || charLevel > maxSlot) return 0;
    return boost.bb ? (be.boosters[boosters] ?? 1) : 1;
  }
  const rel = boostLevel(boost, enh, charLevel) + boosters - charLevel;
  const table = rel < 0 ? be.below : be.above;
  return table[Math.abs(rel)] ?? 0;
}

/** Level used to look up an enhancement's table value (character_mods.c iLevelBoost). */
export function boostLevel(boost: Power, enh: SlottedEnh, charLevel: number): number {
  if (boost.bup) return Math.min(charLevel, (boost.maxBL ?? 50) - 1);
  if (boost.bie) return enh.ioLevel ?? Math.min(49, (boost.maxBL ?? 50) - 1);
  return charLevel + (enh.rel ?? 0);
}

/**
 * Color of an enhancement's level number (font_color in drawEnhancementOriginLevelEx):
 * paragon = an IO (CLR_PARAGON), even = at the character's level (white over light blue),
 * below / above = weaker (yellow) / stronger (green) for its level, unusable = red.
 */
export type EnhLevelTone = 'paragon' | 'even' | 'below' | 'above' | 'unusable';

/** The level number the game prints on a slotted enhancement. */
export interface EnhLevelLabel {
  text: string; // "50", or "50+5" with boosters
  top: boolean; // IOs print it over the piece's top edge, other enhancements at its bottom
  tone: EnhLevelTone;
}

/**
 * The level number the game prints on a slotted enhancement, as drawEnhancementOriginLevelEx
 * (uiCombineSpec.c) does.
 *
 * Attuned pieces print nothing (BoostUsePlayerLevel), nor do Homecoming's BoostHideLevel pieces.
 * A boostable piece with boosters reads "level+boosters". The planner keeps no combines for
 * TO/DO/SO-style enhancements, so their "50++" form never comes up: their level is the
 * character's plus the relative level.
 *
 * @param gd Game data (boost effect tables).
 * @param boost Enhancement power.
 * @param enh Slotted enhancement settings.
 * @param charLevel 0-based character level (character_CalcExperienceLevel, not an exemplar level).
 * @return The label, or undefined when the game prints none.
 */
export function enhLevelLabel(
  gd: GameData,
  boost: Power,
  enh: SlottedEnh,
  charLevel: number,
): EnhLevelLabel | undefined {
  if (boost.bup || boost.bhl) return undefined;
  const level = boostLevel(boost, enh, charLevel) + 1;
  const boosters = boost.bb ? (enh.boosters ?? 0) : 0;
  const factor = effectiveness(gd, boost, enh, charLevel);
  const tone: EnhLevelTone =
    factor === 0 ? 'unusable' : boost.bie ? 'paragon' : factor < 1 ? 'below' : factor > 1 ? 'above' : 'even';
  return { text: boosters > 0 ? `${level}+${boosters}` : String(level), top: !!boost.bie, tone };
}

/** Per-attribute enhancement strength from one slotted enhancement. */
export interface EnhContribution {
  attrib: number;
  value: number;
  ignoreED: boolean;
}

/**
 * Strength values a slotted enhancement adds to its power, before ED.
 *
 * @param gd Game data.
 * @param at Character archetype (mod tables).
 * @param power Power the enhancement sits in (its BoostsAllowed gates BoostModAllowed mods).
 * @param enh Slotted enhancement.
 * @param charLevel 0-based character level.
 */
export function enhValues(
  gd: GameData,
  at: Archetype,
  power: Power,
  enh: SlottedEnh,
  charLevel: number,
): EnhContribution[] {
  const boost = gd.powerById.get(enh.boost);
  if (!boost) return [];
  const factor = effectiveness(gd, boost, enh, charLevel);
  if (factor <= 0) return [];
  const level = boostLevel(boost, enh, charLevel);
  const pba = power.ba ?? [];
  const out: EnhContribution[] = [];
  for (const attribMod of boostAttribMods(boost)) {
    if (attribMod.bma && !pba.includes(attribMod.bma)) continue;
    const value = gd.table(at, attribMod.tbl, level) * attribMod.sc * factor;
    const ignoreED = attribMod.fl?.includes('BoostIgnoreDiminishing') ?? false;
    for (const attrib of attribMod.a) out.push({ attrib, value, ignoreED });
  }
  return out;
}

// The game's enhancement value lines (Game/src/UI/uiCombineSpec.c boostLines): one line per
// attribute, labelled by the enhancement type -- the second type (resist / debuff / slow) when the
// enhancement is that kind. Damage shows once, by its first type (Smashing); the other damage and
// defense types, knockup, placate, ... are enhanced alongside and hidden, as the game hides them.
// Labels are the client's messages for the type keys ("Damage_Boost" -> "Damage",
// "Recharge_Boost" -> "Recharge Time", ...).
const BOOST_LINES: { attrib: string; type1: string; type2?: string; label1: string; label2?: string }[] = [
  {
    attrib: 'DamageType00',
    type1: 'Damage_Boost',
    type2: 'Res_Damage_Boost',
    label1: 'Damage',
    label2: 'Resist Damage',
  },
  { attrib: 'DamageType07', type1: 'Heal_Boost', label1: 'Heal' },
  {
    attrib: 'Endurance',
    type1: 'Recovery_Boost',
    type2: 'Endurance_Drain_Boost',
    label1: 'Endurance',
    label2: 'Endurance Drain',
  },
  { attrib: 'ToHit', type1: 'Buff_ToHit_Boost', type2: 'Debuff_ToHit_Boost', label1: 'To Hit', label2: 'To Hit' },
  {
    attrib: 'Defense',
    type1: 'Buff_Defense_Boost',
    type2: 'Debuff_Defense_Boost',
    label1: 'Defense',
    label2: 'Defense Debuff',
  },
  { attrib: 'SpeedRunning', type1: 'SpeedRunning_Boost', type2: 'Slow_Boost', label1: 'Run Speed', label2: 'Slow Run' },
  { attrib: 'SpeedFlying', type1: 'SpeedFlying_Boost', type2: 'Slow_Boost', label1: 'Fly Speed', label2: 'Slow Fly' },
  { attrib: 'SpeedJumping', type1: 'Jump_Boost', type2: 'Slow_Boost', label1: 'Jump Speed', label2: 'Slow Jump' },
  { attrib: 'Taunt', type1: 'Taunt_Boost', label1: 'Threat Duration' },
  { attrib: 'Confused', type1: 'Confuse_Boost', label1: 'Confuse Duration' },
  { attrib: 'Terrorized', type1: 'Fear_Boost', label1: 'Fear Duration' },
  { attrib: 'Held', type1: 'Hold_Boost', label1: 'Hold Duration' },
  { attrib: 'Immobilized', type1: 'Immobilized_Boost', label1: 'Immobilize Duration' },
  { attrib: 'Stunned', type1: 'Stunned_Boost', label1: 'Disorient Duration' },
  { attrib: 'Sleep', type1: 'Sleep_Boost', label1: 'Sleep Duration' },
  { attrib: 'Intangible', type1: 'Intangible_Boost', label1: 'Intangible Duration' },
  { attrib: 'Knock', type1: 'Knockback_Boost', label1: 'KnockBack' },
  { attrib: 'Accuracy', type1: 'Accuracy_Boost', label1: 'Accuracy' },
  { attrib: 'Range', type1: 'Range_Boost', label1: 'Range' },
  {
    attrib: 'RechargeTime',
    type1: 'Recharge_Boost',
    type2: 'Slow_Boost',
    label1: 'Recharge Time',
    label2: 'Slow Attack Speed',
  },
  { attrib: 'InterruptTime', type1: 'Interrupt_Boost', label1: 'Interrupt Time' },
  { attrib: 'EnduranceDiscount', type1: 'EnduranceDiscount_Boost', label1: 'Endurance Discount' },
  {
    attrib: 'Recovery',
    type1: 'Recovery_Boost',
    type2: 'Endurance_Drain_Boost',
    label1: 'Endurance',
    label2: 'Endurance Drain',
  },
];

/** One line of enhancement strength as the game lists it ("Damage", "Recharge Time"). */
export interface StrengthLine {
  label: string; // the line's label
  value: number; // its strength (0.95 = +95%)
}

/**
 * An enhancement's values as the game lists them: one labelled line per attribute group
 * ("Damage", "Recharge Time", ...), instead of one per internal attribute (DamageType00 ... 09).
 *
 * @param gd Game data.
 * @param at The character's archetype (its tables scale the values).
 * @param power The power the enhancement goes in.
 * @param enh The enhancement as slotted (level, boosters).
 * @param charLevel 0-based character level (attuned pieces follow it).
 * @return Lines in the game's order, each label once.
 */
export function enhLines(
  gd: GameData,
  at: Archetype,
  power: Power,
  enh: SlottedEnh,
  charLevel: number,
): StrengthLine[] {
  const byAttrib = new Map<number, number>();
  for (const c of enhValues(gd, at, power, enh, charLevel))
    byAttrib.set(c.attrib, (byAttrib.get(c.attrib) ?? 0) + c.value);
  return strengthLines(gd, power, byAttrib);
}

/**
 * Enhancement strength as the game lists it (enhLines' lines), from values summed per attribute:
 * one piece's, or several pieces' together after ED (powerStrength's `post`).
 *
 * @param gd Game data.
 * @param power The power the values are for.
 * @param byAttrib Strength per attribute offset (0.95 = +95%).
 * @return Lines in the game's order, each label once.
 */
export function strengthLines(gd: GameData, power: Power, byAttrib: Map<number, number>): StrengthLine[] {
  // getEffectiveString: a line shows only when the power accepts one of its types, named by the
  // type the power accepts (both names when it accepts both)
  const allowed = new Set(
    (power.ba ?? []).filter((v) => v >= ORIGIN_COUNT).map((v) => gd.core.attribNames.Boost[v - ORIGIN_COUNT]?.n),
  );
  const byName = new Map<string, number>();
  for (const [attrib, value] of byAttrib) {
    const attribName = gd.attribName.get(attrib) ?? '';
    byName.set(attribName, (byName.get(attribName) ?? 0) + value); // the engine adds every mod on an attribute
  }
  const out: StrengthLine[] = [];
  // adds a line once per label
  const add = (label: string, value: number) => {
    if (!out.some((o) => o.label === label)) out.push({ label, value });
  };
  for (const line of BOOST_LINES) {
    const value = byName.get(line.attrib);
    if (value === undefined) continue;
    if (allowed.has(line.type1)) add(line.label1, value);
    if (line.type2 && line.label2 && allowed.has(line.type2)) add(line.label2, value);
  }
  return out;
}

/**
 * Whether an enhancement is a legacy copy the picker should not offer.
 *
 * Three families: the fixed-level common IOs (Crafted_X_10 ... _50, not set pieces); the legacy
 * "Cone" range enhancements (Generic_Cone, Magic_Cone, ...), each listed under the same name as
 * its "Range" twin (ten are exact copies; Mutation_Magic_Cone, "Helmet (Range)", gives twice its
 * twin's range in the game data and is hidden as well, the owner's call); and the
 * "_Drain_Endurance" Endurance Modification enhancements, exact copies of their "_Recovery" twin.
 *
 * @param gd Game data.
 * @param boost An enhancement (Boost power).
 * @return True when an identical current enhancement covers it.
 */
export function isLegacyDuplicate(gd: GameData, boost: Power): boolean {
  const inner = boost.n.split('.')[1] ?? '';
  if (/^Crafted_[A-Za-z_]+_\d+$/.test(inner) && !gd.boostSetOf.has(boost.id)) return true;
  if (inner.endsWith('_Cone')) {
    const twin = gd.powerNamed(boost.n.replace(/_Cone/g, '_Range'));
    return !!twin && twin.dn === boost.dn;
  }
  if (inner.endsWith('_Drain_Endurance')) {
    const twin = gd.powerNamed(boost.n.replace(/_Drain_Endurance/g, '_Recovery'));
    return (
      !!twin && twin.dn === boost.dn && JSON.stringify(boostAttribMods(twin)) === JSON.stringify(boostAttribMods(boost))
    );
  }
  return false;
}

/**
 * A set piece's own name, without the set name in front ("Damage/Recharge" for "Decimation:
 * Damage/Recharge"). Names that don't start with the set's name ("Superior: Brute's Fury: ...")
 * keep what follows their last ": ".
 *
 * @param boost The piece.
 * @param setName Its set's display name.
 */
export function boostName(boost: Power, setName: string): string {
  if (boost.dn.startsWith(`${setName}:`)) return boost.dn.slice(setName.length + 1).trim();
  const i = boost.dn.lastIndexOf(': ');
  return i >= 0 ? boost.dn.slice(i + 2).trim() : boost.dn;
}

/** One diminishing-returns curve with its precomputed basis values. */
export interface DimCurve {
  start: number[];
  h: number[];
  basis: number[];
}

/**
 * Precomputes a diminishing-returns curve's basis: the enhanced total at the start of each segment,
 * from the slopes of the segments before it.
 *
 * @param ret The curve's segments: where each starts and its slope (h) from there.
 * @return The curve with its basis values (the enhanced total at each segment start).
 */
function makeCurve(ret: { start: number; h: number }[]): DimCurve {
  const start: number[] = [];
  const h: number[] = [];
  const basis: number[] = [];
  let b = 0;
  let lastStart = 0;
  let lastH = 1;
  for (const r of ret) {
    b += lastH * (r.start - lastStart);
    start.push(r.start);
    h.push(r.h);
    basis.push(b);
    lastStart = r.start;
    lastH = r.h;
  }
  return { start, h, basis };
}

/** Apply a diminishing-returns curve to a summed enhancement value (AggregateStrength). */
export function applyED(value: number, c: DimCurve | undefined): number {
  if (!c || c.start.length === 0) return value;
  const s0 = c.start[0] ?? 0;
  if (value <= s0) return value;
  for (let i = 0; i < c.start.length; i++) {
    const next = c.start[i + 1];
    if (next === undefined || value < next) {
      return (c.basis[i] ?? 0) + (value - (c.start[i] ?? 0)) * (c.h[i] ?? 1);
    }
  }
  return value;
}

/**
 * The ED curve for each attribute of a power, chosen from its BoostsAllowed exactly as
 * powers_load.c assigns apppDimReturns.
 */
export function edCurves(dims: DimReturnSet[], power: Power): (attrib: number) => DimCurve | undefined {
  const pba = power.ba ?? [];
  const byAttrib = new Map<number, DimCurve>();
  let fallback: DimCurve | undefined;
  const defaultSet = dims.find((d) => d.default);
  for (const d of dims) {
    if (d === defaultSet) continue;
    if (!d.boost.some((b) => pba.includes(b))) continue;
    for (const s of d.sets) {
      const c = makeCurve(s.ret);
      for (const attrib of s.a) byAttrib.set(attrib, c);
    }
  }
  if (defaultSet) {
    for (const s of defaultSet.sets) {
      const c = makeCurve(s.ret);
      if (s.default) {
        fallback = c;
        continue;
      }
      for (const attrib of s.a) if (!byAttrib.has(attrib)) byAttrib.set(attrib, c);
    }
  }
  return (attrib) => byAttrib.get(attrib) ?? fallback;
}

/** Enhancement strength of one power after ED: attribute offset -> bonus (0.95 = +95%). */
export interface PowerStrength {
  pre: Map<number, number>;
  post: Map<number, number>;
}

/**
 * What a caller that works out the strength of the same powers many times (the set finder) keeps
 * between calls. One memo serves one game data, archetype and character level: the caller never
 * passes it with another.
 */
export interface StrengthMemo {
  values: Map<string, EnhContribution[]>; // power id and slotted enhancement -> what enhValues gave
  curves: Map<number, (attrib: number) => DimCurve | undefined>; // power id -> its ED curves
}

/** @return An empty StrengthMemo. */
export function strengthMemo(): StrengthMemo {
  return { values: new Map(), curves: new Map() };
}

/**
 * Sum every slotted enhancement in a power and apply ED.
 *
 * @param gd Game data.
 * @param at Archetype.
 * @param power The power.
 * @param slots Enhancements in its slots (undefined entries are empty slots).
 * @param charLevel 0-based character level.
 * @param memo What earlier calls for the same game data, archetype and level worked out (optional).
 */
export function powerStrength(
  gd: GameData,
  at: Archetype,
  power: Power,
  slots: (SlottedEnh | undefined)[],
  charLevel: number,
  memo?: StrengthMemo,
): PowerStrength {
  const pre = new Map<number, number>();
  const raw = new Map<number, number>();
  const noED = new Map<number, number>();
  for (const enh of slots) {
    if (!enh) continue;
    let values: EnhContribution[] | undefined;
    if (memo) {
      const key = `${power.id}|${enh.boost}|${enh.ioLevel ?? ''}|${enh.rel ?? ''}|${enh.boosters ?? ''}`;
      values = memo.values.get(key);
      if (!values) memo.values.set(key, (values = enhValues(gd, at, power, enh, charLevel)));
    } else {
      values = enhValues(gd, at, power, enh, charLevel);
    }
    for (const c of values) {
      pre.set(c.attrib, (pre.get(c.attrib) ?? 0) + c.value);
      const target = c.ignoreED ? noED : raw;
      target.set(c.attrib, (target.get(c.attrib) ?? 0) + c.value);
    }
  }
  let curve = memo?.curves.get(power.id);
  if (!curve) {
    curve = edCurves(gd.core.dimReturns, power);
    memo?.curves.set(power.id, curve);
  }
  const post = new Map<number, number>();
  for (const attrib of new Set([...raw.keys(), ...noED.keys()])) {
    post.set(attrib, applyED(raw.get(attrib) ?? 0, curve(attrib)) + (noED.get(attrib) ?? 0));
  }
  return { pre, post };
}

/** @return The power's slot-able enhancement types in the game's order (BoostsAllowed). */
export function allowedTypes(gd: GameData, power: Power): string[] {
  const out: string[] = [];
  for (const allowed of power.ba ?? []) {
    const displayName = allowed >= 5 ? gd.core.attribNames.Boost[allowed - 5]?.dn : undefined;
    if (displayName && !out.includes(displayName)) out.push(displayName);
  }
  return out;
}

/**
 * @return The categories of the enhancement sets the power accepts: archetype sets first, then
 *   universal sets, then the rest (the order the game's tooltip lists them in).
 */
export function allowedSetCategories(gd: GameData, power: Power): string[] {
  const seen: string[] = [];
  for (const boostSet of gd.boostSets)
    if (boostSet.elig.includes(power.id) && !seen.includes(boostSet.grp)) seen.push(boostSet.grp);
  // sort rank of a category: archetype sets, then universal sets, then the rest
  const rank = (g: string) => (/archetype/i.test(g) ? 0 : /universal/i.test(g) ? 1 : 2);
  const rest = seen.filter((g) => rank(g) === 2).reverse();
  return [...seen.filter((g) => rank(g) === 0), ...seen.filter((g) => rank(g) === 1), ...rest];
}

// help-text placeholders {Boost.Attrib.<group>.Scale} -> attribute names the group covers
// (Threat and Intangibility enhancements name their taunt / intangibility "Mez"; End Mod pieces
// their recovery "Endurance"; Regenerative Tissue its regeneration "Heal")
const HELP_GROUPS: Record<string, string[]> = {
  mez: ['held', 'stunned', 'sleep', 'immobilized', 'confused', 'terrorized', 'taunt', 'intangible'],
  movement: ['speed', 'jump', 'fly'],
  heal: ['heal', 'hitpoints', 'regeneration'],
  regen: ['regeneration'],
  knock: ['knock'],
  endurance: ['endurance', 'recovery'],
};

/**
 * An enhancement's help text with its {Boost.Attrib.<group>.Scale} placeholders filled in
 * (character_BoostGetHelpText): the enhancement's own value for that attribute group at its
 * level, as a percentage with one decimal ("Increases flight speed by 42.4%.").
 *
 * @param enh The slotted enhancement (level, boosters).
 * @param charLevel 0-based character level (attuned pieces follow it).
 */
export function boostHelpText(gd: GameData, at: Archetype, enh: SlottedEnh, charLevel: number): string {
  const boost = gd.powerById.get(enh.boost);
  if (!boost) return '';
  const factor = Math.max(0, effectiveness(gd, boost, enh, charLevel)) || 1;
  const level = boostLevel(boost, enh, charLevel);
  // an effect's number: its table value at the level times scale and effectiveness, else its flat scale
  const value = (attribMod: AttribMod) =>
    attribMod.tbl ? gd.table(at, attribMod.tbl, level) * attribMod.sc * factor : attribMod.sc;
  // the effects' values tagged with their lowercase attribute names
  const named = (attribMods: AttribMod[]) =>
    attribMods.flatMap((m) => m.a.map((a) => ({ name: (gd.attribName.get(a) ?? '').toLowerCase(), value: value(m) })));
  // The game looks the placeholder up by template name among all of the piece's effects
  // (commonLangUtil.c formatHandlerP, basepower_GetAttribByName). The data keeps no template
  // names, so: the piece's enhancement values first, then its other effects, then the "Null"
  // effects that exist only to carry a global unique's number for this text (Steadfast
  // Protection's 3% defense, Gift of the Ancients' 7.5% run speed), in order.
  const values = named(boostAttribMods(boost));
  // every effect's mods, sub-effects included
  const all: AttribMod[] = [...eachAttribMod(boost.eff)];
  // a mod that only carries a number for the help text (every attribute is "Null")
  const isNull = (attribMod: AttribMod) => attribMod.a.every((a) => gd.attribName.get(a) === 'Null');
  const others = named(all.filter((m) => !isNull(m)));
  const holders = all.filter(isNull);
  let nextHolder = 0;
  return (boost.lh || '').replace(/\{Boost\.Attrib\.([A-Za-z]+)\.Scale\}/g, (_, g: string) => {
    const key = g.toLowerCase();
    const names = HELP_GROUPS[key] ?? [key];
    // the first value whose attribute name contains one of the group's names
    const match = (list: { name: string; value: number }[]) => list.find((x) => names.some((n) => x.name.includes(n)));
    const hit = match(values) ?? match(others);
    if (hit) return (hit.value * 100).toFixed(1);
    const holder = holders[nextHolder++];
    // nothing carries it: say so rather than borrow another effect's number
    return holder ? (value(holder) * 100).toFixed(1) : '?';
  });
}

/**
 * The enhancement's type disc (the client's "pog", drawEnhancementOriginLevelEx): the icon of the
 * first enhancement type it allows (attrib_names Boost), drawn between the origin / invention
 * frame and the icon -- the yellow accuracy or red damage disc of an SO or IO.
 *
 * @return Texture name (no extension), or undefined when it allows no type.
 */
export function boostPog(gd: GameData, boost: Power): string | undefined {
  const allowed = (boost.ba ?? []).find((x) => x >= ORIGIN_COUNT);
  const name = allowed !== undefined ? gd.core.attribNames.Boost[allowed - ORIGIN_COUNT]?.icon : undefined;
  return name ? name.replace(/\.tga$/i, '') : undefined;
}
