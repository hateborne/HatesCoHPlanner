/**
 * The power info's templates (one mod applied to one attribute) and the helpers that read them:
 * magnitude and duration, ticks, "all damage" / "all defense" groups, requirement notes and the
 * attribute-value formatter.
 */
import type { AttribMod } from '../../data/types.ts';
import type { AType, Offsets } from './attribs.ts';
import { f2, sf2 } from './markup.ts';

/**
 * Magnitude and duration of a mod (modGetMagnitudeAndDuration), enhancement not applied.
 *
 * @param table The mod's table value for the class running it, at the level shown.
 * @param attribMod The mod.
 * @return Its magnitude and duration.
 */
export function magnitudeAndDuration(table: number, attribMod: AttribMod): { magnitude: number; duration: number } {
  const value = table * attribMod.sc;
  switch (attribMod.t) {
    case 'Duration':
      return { magnitude: attribMod.mag ?? 1, duration: value };
    case 'Magnitude':
      return { magnitude: value, duration: attribMod.dur ?? 0 };
    // the mod's own magnitude, as for Duration: the pipeline leaves it out when it is 1 (the
    // Singularity's Gravitational Pull reads "1.00 magnitude repel" in game)
    case 'Constant':
    case 'Expression':
      return { magnitude: attribMod.mag ?? 1, duration: attribMod.dur ?? 0 };
    default:
      return { magnitude: 0, duration: 0 };
  }
}

/** A kind of attribute the client prints as "all ..." when a power covers every type of it alike. */
export interface AllKind {
  name: 'damage' | 'defense';
  has: (offset: number, O: Offsets) => boolean; // the attribute is of this kind (damage 0..79, defense types 104..183)
  bit: (offset: number, O: Offsets) => number; // its type's bit in the mask
  all: number; // the mask of every type the group needs (the source's damageTypes, defenseTypes)
  count: number; // how many types a group spans (damageTypesCount, defenseTypesCount)
}

export const ALL_KINDS: readonly AllKind[] = [
  // smashing, lethal, fire, cold, energy, negative energy, psionic and toxic: 639
  { name: 'damage', has: (o, O) => o >= 0 && o < (O['HitPoints'] ?? 80), bit: (o) => o / 4, all: 0x27f, count: 8 },
  // the first ten defense types: 1023
  {
    name: 'defense',
    has: (o, O) => o >= (O['DefenseType00'] ?? 104) && o < (O['Defense'] ?? 184),
    bit: (o, O) => (o - (O['DefenseType00'] ?? 104)) / 4,
    all: 0x3ff,
    count: 10,
  },
];

/** The state of one "all" group: the source's equalForAllTypes, equalSetsForAllTypes, displayedForAllTypes. */
interface AllGroup {
  flag: number; // 0 none, 1 the next type reads "all", 2 a group is being shown
  sets: number; // how many groups the power holds
  shown: number; // how many types of the current group have been passed
}

/** @return The key of a mod's "all" group: its target, kind and aspect. */
export const allKey = (attribMod: AttribMod, k: AllKind) => `${attribMod.tg}|${k.name}|${attribMod.asp}`;

/**
 * The client's markAllTypes: which target, kind and aspect of a power hold "all damage" / "all
 * defense" groups (uiPowerInfo.c; Homecoming's live client walks each effect's attribute list,
 * 0x1404e1540, decompiled).
 *
 * 1. For each target, kind and aspect, walk the power's effects in order, attribute by attribute.
 * 2. An attribute of that kind and aspect takes the group's value (Magnitude + Scale) when none is
 *    set; a different value passes over the rest of that effect. Otherwise it adds its type's bit.
 * 3. After each attribute of the target's effects, a mask that holds exactly every type counts one
 *    more group and clears the value, so a completed mask keeps counting until another type joins.
 *
 * @param tmpls The power's templates, one per mod x attribute, in the client's order.
 * @param O The attribute offsets.
 * @return The groups by allKey; a key with none is absent.
 */
export function markAllTypes(tmpls: readonly Tmpl[], O: Offsets): Map<string, AllGroup> {
  const out = new Map<string, AllGroup>();
  const targets = new Set(tmpls.map((t) => t.attribMod.tg));
  const aspects = new Set(tmpls.map((t) => t.attribMod.asp));
  for (const tg of targets) {
    for (const kind of ALL_KINDS) {
      for (const asp of aspects) {
        let value = 0;
        let mask = 0;
        let sets = 0;
        let passed: AttribMod | null = null;
        for (const t of tmpls) {
          if (t.attribMod.tg !== tg || t.attribMod === passed) continue;
          if (t.attribMod.asp === asp && kind.has(t.attrib, O)) {
            const own = (t.attribMod.mag ?? 1) + t.attribMod.sc;
            if (!value) value = own;
            else if (value !== own) {
              passed = t.attribMod;
              continue;
            }
            mask |= 1 << kind.bit(t.attrib, O);
          }
          if (mask === kind.all) {
            value = 0;
            sets++;
          }
        }
        if (sets) out.set(`${tg}|${kind.name}|${asp}`, { flag: 1, sets, shown: 0 });
      }
    }
  }
  return out;
}

/** One mod applied to one attribute, with the chance/requirements of its effect group. */
export interface Tmpl {
  attribMod: AttribMod;
  attrib: number;
  chance: number; // 0..1, its own group's chance (the client reads no parent's), the tick chance apart
  shown: number; // 0..1, the group chance its line reads: `chance`, or its group's tag mode's chance
  mode: string | null; // a tag mode's note (tagMode): its line is listed whatever its chance
  modeTag: string | null; // the tag that named the mode, in lower case
  tick: number; // 0..1, the mod's tick chance
  info: string | null; // the mod's own note (Messages.DisplayInfo, from the version's info file)
  hide: boolean; // a HideFromInfo or PPM group: not listed
  counted: boolean; // its damage counts in the total (a pet's hidden groups' does, the character's own don't)
  delay: number;
  requirements: string[][];
  tags: string[];
  evalOk: boolean;
}

/**
 * Notes the client derives from requirement tokens (getRequiresString).
 *
 * Thunderspy's client adds whom a line applies to, after the origin note (its getRequiresString,
 * 0x1404d2f00, decompiled): a requirement that names the target reads "Applies to enemies" when it
 * holds `target.isFriend?!` or `enttypetarget>crittereq`, else "Applies to allies" (its Stygian
 * Circle's heals vs lieutenants and bosses, in game). Its power_AddEffects asks for it; its
 * getTotalDamage doesn't, so it never takes a group out of the damage total.
 *
 * @param requirements The requirements the notes read (the group's and, on Homecoming, its parents').
 * @param assumeDefaults Leave out the notes of the default case (the damage total; Combo Level 0).
 * @param friendNotes Add Thunderspy's "Applies to" note (infoFriendNotes).
 * @return The notes, in the client's order, each once.
 */
export function requirementNotes(
  requirements: readonly string[][],
  assumeDefaults: boolean,
  friendNotes = false,
): string[] {
  const notes: string[] = [];
  for (const requirement of requirements) {
    const s = requirement.join('').toLowerCase();
    // whether the requirement's tokens, joined, contain the text (any case)
    const has = (t: string) => s.includes(t.toLowerCase());
    // adds a note once
    const add = (t: string) => {
      if (!notes.includes(t)) notes.push(t);
    };
    if (
      has(
        'archtarget>Class_Minion_Grunteqarchtarget>Class_Minion_Smalleq||archtarget>Class_Minion_Petseq||archtarget>Class_Minion_Swarmeq||enttypetarget>playereq||!',
      )
    )
      add('Only against targets tougher than minion class');
    else if (
      has(
        'archtarget>Class_Minion_Grunteqarchtarget>Class_Minion_Smalleq||archtarget>Class_Minion_Petseq||archtarget>Class_Minion_Swarmeq||',
      )
    )
      add('Only against minions and underlings');
    if (has('kMetersource>.9<') && has('kHeldtarget>0>kSleeptarget>0>||'))
      add('Only against held or sleeping targets when not hidden');
    else if (has('kMetersource>0>')) add('Only if hidden or target placated');
    if (has('kStealthsource>0.5>')) add('Only while domination is active');
    if (has('kHitPointstarget>10-100*5010-/0100minmaxrand100*'))
      add('2.5% chance per every percentage point targets health is below 50%');
    // one exact run of tokens, as the client and the source test it: Homecoming's own Containment
    // groups (kTerrorized first) carry no note, and their damage counts (Liquid Nitrogen, in game)
    if (has('kImmobilizedtarget>0>kHeldtarget>0>||kSleeptarget>0>||kStunnedtarget>0>||'))
      add('Only against immobilized, held, sleeping or stunned targets');
    if (has('originsource>')) {
      const origins: string[] = [];
      for (const originName of ['Magic', 'Mutation', 'Natural', 'Science', 'Technology']) {
        if (has(`originsource>${originName}`)) origins.push(originName.toLowerCase());
      }
      add(`Only if the player's origin is ${origins.join(', ')}`);
    }
    if (friendNotes && has('target'))
      add(has('target.isFriend?!') || has('enttypetarget>crittereq') ? 'Applies to enemies' : 'Applies to allies');
    if (has('Electronictarget.HasTag?')) add('Against electronic targets only');
    if (has('Undeadtarget.HasTag?')) add('Against undead targets only');
    if (has('Ghosttarget.HasTag?')) add('Against ghost targets only');
    if (has('kDD_BonusDotMode_2source.mode?')) add('Only when Attack Vitals combo is completed');
    if (has('kDD_DebuffMode_2source.mode?')) add('Only when Weaken combo is completed');
    if (has('kDD_BonusAoEMode_2source.mode?')) add('Only when Sweep combo is completed');
    if (has('kDD_StatusMode_2source.mode?')) add('Only when Empower combo is completed');
    // the tokens of the requirement that the character has Combo Level n
    const combo = (comboLevel: number) => `Temporary_Powers.Temporary_Powers.Combo_Level_${comboLevel}source.ownPower?`;
    const noCombo =
      has(combo(1) + '!' + combo(2) + '!&&' + combo(3) + '!&&') ||
      has(combo(1) + '!&&' + combo(2) + '!&&' + combo(3) + '!&&');
    if (noCombo) {
      if (!assumeDefaults) add('Only at Combo Level 0');
    } else {
      for (const comboLevel of [1, 2, 3]) if (has(combo(comboLevel))) add(`Only at Combo Level ${comboLevel}`);
    }
    /**
     * Adds the note for a temporary power the target is, or is not, affected by.
     *
     * @param power The temporary power's name.
     * @param off The note when the requirement needs the power off (skipped when assuming defaults).
     * @param on The note when the requirement needs the power on.
     */
    const toggled = (power: string, off: string, on: string) => {
      const base = `Temporary_Powers.Temporary_Powers.${power}target.ownPower?`;
      if (has(base + '!')) {
        if (!assumeDefaults) add(off);
      } else if (has(base)) add(on);
    };
    toggled('Temporal_Selection_Buff', 'Only when not Accelerated', 'Only when Accelerated');
    toggled('Time_Crawl_Debuff', 'Only when not Delayed', 'Only when Delayed');
    toggled('Beam_Rifle_Debuff', 'Only when not Disintegrated', 'Only when Disintegrated');
  }
  return notes;
}

/** Port of the client's attribute-value formatter (addAttribValue); returns markup. */
export function attribValueMarkup(
  O: Offsets,
  eType: AType,
  attribMod: AttribMod,
  offset: number,
  magnitudeIn: number,
  boosted: number,
  showBoth: boolean,
  pchMagnitude: string | null,
  seen?: (enhancedValue: number, baseValue: number) => void,
): string {
  let fMagnitude = magnitudeIn;
  const allowStrength = !attribMod.fl?.includes('IgnoreStrength');
  let both = showBoth && !!boosted && allowStrength && attribMod.t === 'Magnitude';
  if (offset === O['RechargeTime']) both = false;
  const isDamage = offset >= 0 && offset < (O['HitPoints'] ?? 80);
  const isDefense = offset >= (O['DefenseType00'] ?? 104) && offset <= (O['Defense'] ?? 184);
  const b1 = 1 + boosted;
  let s: string;
  /** "enh (base)", told to `seen` (whether the enhancements move the value). */
  const two = (
    formatValue: (value: number) => string,
    enhancedValue: number,
    baseValue: number,
    suffix: string,
  ): string => {
    seen?.(enhancedValue, baseValue);
    return `${formatValue(enhancedValue)}${suffix} (${formatValue(baseValue)}${suffix})`;
  };

  if (offset === 28 || offset === O['HitPoints'] || offset === O['Regeneration']) {
    s = '<color #58e849>';
  } else if (offset === O['Endurance'] || offset === O['Recovery']) {
    s = '<color #45bdff>';
  } else if (offset === O['Accuracy'] || offset === O['ToHit']) {
    s = '<color #ffed61>';
  } else if (isDamage) {
    if (eType === 'Res') s = '<color #ff944e>';
    else {
      if (eType === 'Abs') fMagnitude = -fMagnitude; // flip damage for readability
      s = '<color #ff4b4b>';
    }
  } else if (isDefense) {
    s = '<color #bd54d9>';
  } else if (
    (offset >= (O['Confused'] ?? 256) && offset <= (O['OnlyAffectsSelf'] ?? 304)) ||
    (offset >= (O['Knockup'] ?? 324) && offset <= (O['Repel'] ?? 332))
  ) {
    s = '<color #b594ff>';
    if (eType === 'Cur') {
      if (fMagnitude < 0) fMagnitude *= -1;
      return `${s}${f2(fMagnitude)}<color #aaaaaa> `;
    }
  } else if (offset >= (O['PerceptionRadius'] ?? 228)) {
    if (both) return `<color #ffffff>${two(sf2, fMagnitude * 100 * b1, fMagnitude * 100, '%')}<color #aaaaaa> `;
    return `<color #ffffff>${sf2(fMagnitude * 100 * (showBoth && !!boosted && allowStrength && attribMod.t === 'Magnitude' ? b1 : 1))}%<color #aaaaaa> `;
  } else {
    s = '<color #ffffff>';
  }

  if (pchMagnitude) return `${s}${pchMagnitude}<color #aaaaaa>`;

  const boostOnly = false; // ShowEnhance is "both" or "base" here, never "enhanced only"
  void boostOnly;
  switch (eType) {
    case 'Cur':
    case 'Str':
      return both
        ? `${s}${two(sf2, fMagnitude * 100 * b1, fMagnitude * 100, '%')}<color #aaaaaa> `
        : `${s}${sf2(fMagnitude * 100)}%<color #aaaaaa> `;
    case 'Res':
      return both
        ? `${s}${two(f2, fMagnitude * b1 * 100, fMagnitude * 100, '%')}<color #aaaaaa> `
        : `${s}${f2(fMagnitude * 100)}%<color #aaaaaa> `;
    default:
      return both
        ? `${s}${two(f2, fMagnitude * b1, fMagnitude, '')}<color #aaaaaa> `
        : `${s}${f2(fMagnitude)}<color #aaaaaa> `;
  }
}

// The most ticks one effect is counted for. Real effects tick a few hundred times at the very most
// (Rain of Fire: 76); the cap only keeps a damaged tick period (0, or next to it) from making the
// averages (expectedHits) count without end.
export const MAX_TICKS = 100_000;

/**
 * How many times an effect with a duration ticks: the client's floor(duration / period) + 1.
 *
 * @param duration The effect's duration in seconds.
 * @param per Its tick period in seconds (none: 1).
 * @return The ticks, MAX_TICKS at most.
 */
export function tickCount(duration: number, per: number | undefined): number {
  return Math.min(MAX_TICKS, Math.floor(duration / (per ?? 1)) + 1);
}
