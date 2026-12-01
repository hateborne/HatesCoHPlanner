/**
 * The power info's effect sentences (the client's power_AddEffects): a power's lines, after those
 * of the pseudo-pets it makes (power_AddPetEffects).
 */
import { ASPECT, attribNameAt, type Offsets } from './attribs.ts';
import { copiesAttribMods, petTemplates, strengthWith } from './damage.ts';
import { NOTE_COLOR, TEXT, f2, parseMarkup, prettyDuration } from './markup.ts';
import { MAX_PET_DEPTH, contextFor, creationsOf, petPower, type InfoRun } from './run.ts';
import {
  ALL_KINDS,
  allKey,
  attribValueMarkup,
  magnitudeAndDuration,
  markAllTypes,
  requirementNotes,
  tickCount,
  type AllKind,
  type Tmpl,
} from './templates.ts';
import type { InfoEffect, Seg } from './types.ts';

// whether an attribute offset is a status effect (mez) or knock
const isStatus = (O: Offsets, o: number) =>
  (o >= (O['Confused'] ?? 256) && o <= (O['OnlyAffectsSelf'] ?? 304)) ||
  (o >= (O['Knockup'] ?? 324) && o <= (O['Repel'] ?? 332));
// whether an attribute offset is a damage type (before hit points)
const isDamageOff = (hp: number, o: number) => o >= 0 && o < hp;

// the sentence's "N% chance for" lead-in with the chance filled in
const chanceText = (pct: number) => TEXT.chanceForMiss.replace('{chance}', f2(pct));
// whether a percentage is anything but 100
const off100 = (pct: number) => Math.abs(pct - 100) > 1e-6;

/**
 * power_AddEffects: a power's effect sentences, after those of the pseudo-pets it makes
 * (petLines, the client's power_AddPetEffects pass at the start).
 *
 * A pet's power (`pet`) is listed as the live client lists it (decompiled): effects on the pet
 * itself are left out; its damage ticks for the pet's lifetime, floor(lifetime / its
 * ActivatePeriod) + 1 times; an effect that doesn't suppress itself lasts the lifetime, or as
 * many of its own durations as fit in it plus one; and every pet effect with a duration says so.
 *
 * Every line reads its chance by the live client's rule: its own group's chance when its
 * template's own Duration field is 0, else its tick chance unless it CancelOnMiss. A group with
 * tags is left out at chance 0 unless it has a tag mode (tagMode), which it then reads as its
 * group's chance, its note first; a group without tags is listed at any chance.
 *
 * @param infoRun The power info's shared state.
 * @param name The power's full name (its pets are listed under it).
 * @param tmpls Its templates.
 * @param type Its power type.
 * @param ap Its ActivatePeriod.
 * @param table A mod table's value for the class running it, at the level shown.
 * @param classKey That class's name.
 * @param both Show enhanced values with the base in parentheses.
 * @param pet The pet's lifetime (its EntCreate mod's Duration) when the power is a pet's.
 * @param depth How many pets deep the power runs.
 * @param out Where the sentences go.
 * @param takesStrength Its runner takes the character's damage strength: with the build's boosts, its
 *   damage lines read the boosted value in place of the enhanced one (strengthWith).
 */
export function effectLines(
  infoRun: InfoRun,
  name: string,
  tmpls: readonly Tmpl[],
  type: string,
  ap: number,
  table: (tableName: string) => number,
  classKey: string,
  both: boolean,
  pet: { duration: number } | null,
  depth: number,
  out: InfoEffect[],
  takesStrength: boolean,
): void {
  const { gd, O, hp, runAs, boost, strengthAt, friendNotes, hiddenGrants } = infoRun;
  petLines(infoRun, name, classKey, both, depth, out, takesStrength);
  const groups = markAllTypes(tmpls, O);
  // the power's own notes came from the info file (none until it arrives, or where its groups differ)
  const noted = !!gd.info?.notes[name];
  for (const t of tmpls) {
    const attribMod = t.attribMod;
    const offset = t.attrib;
    const eType = ASPECT[attribMod.asp];
    if (!eType) continue;
    if (t.hide) continue;
    if (!t.chance && t.tags.length && !t.mode) continue; // the client skips only a tagged group of chance 0
    if (pet && attribMod.tg === 'Caster') continue; // the client doesn't list what a pet does to itself
    if (!pet && depth === 0 && runAs?.omit?.(attribMod, offset)) continue;

    if (
      offset === 481 ||
      offset === 486 ||
      offset === (gd.attribByName.get('GrantPower') ?? 481) ||
      offset === (gd.attribByName.get('GrantBoostedPower') ?? 486)
    ) {
      // a pet's grant is named; one the version's own data lacks has its name in the pets file
      const pn = attribMod.pwn?.[0];
      // the client lists a grant only when the granted power shows in the inventory (info file)
      const granted = attribMod.pw?.[0] !== undefined ? gd.powerById.get(attribMod.pw[0])?.n : pn;
      if (granted && hiddenGrants.has(granted.toLowerCase())) continue;
      const displayName =
        attribMod.pw?.[0] !== undefined
          ? gd.powerById.get(attribMod.pw[0])?.dn
          : pn !== undefined
            ? (gd.powerNamed(pn)?.dn ?? gd.pets?.names?.[pn] ?? gd.henchmen?.powers[pn]?.dn)
            : undefined;
      if (displayName) {
        out.push({
          line: parseMarkup(`<color #52ff7d>${TEXT.powerGrant.replace('{powerName}', displayName)}`),
          notes: [],
        });
      }
      continue;
    }

    const attribName = attribNameAt(gd, O, offset);
    if (
      !attribName ||
      (offset >= (O['Translucency'] ?? 468) && offset !== O['DropToggles']) ||
      offset === O['MovementControl'] ||
      offset === O['MovementFriction'] ||
      offset === O['NullBool'] ||
      offset === O['StealthRadiusPlayer'] || // PvE shows StealthRadius, PvP the player variant
      offset === O['Fly'] // Homecoming does not list the fly-status lines (screenshot)
    )
      continue;

    const { magnitude: fMagnitude, duration: fDuration } = magnitudeAndDuration(table(attribMod.tbl), attribMod);
    if (attribMod.fl?.includes('HideZero') && fMagnitude === 0) continue;
    // damage dealt only (a negative magnitude): a heal is a damage type too, and takes no damage boost
    const damageLine = isDamageOff(hp, offset) && eType === 'Abs' && fMagnitude < 0;
    const boosted = !both
      ? 0
      : damageLine
        ? strengthWith(boost, t, takesStrength, strengthAt(offset)) - 1
        : strengthAt(offset);
    const cancelOnMiss = !!attribMod.fl?.includes('CancelOnMiss');
    const fChance = t.shown * 100;
    const fTick = t.tick * 100;

    let pchChance = '';
    let pchTicks = '';
    let pchChance2 = '';
    // the live client's rule: the group's chance when the template's own Duration field is 0 (a
    // duration from a table doesn't count), else the tick chance
    if (off100(fChance) && !attribMod.dur) pchChance = chanceText(fChance);
    else if (off100(fTick) && !cancelOnMiss) pchChance = chanceText(fTick);
    // "all damage" / "all defense" (markAllTypes): a group's first type reads "all", the rest of
    // its kind for the same target and aspect are left out
    let allKind: AllKind['name'] | null = null;
    const kind = ALL_KINDS.find((k) => k.has(offset, O));
    const group = kind && groups.get(allKey(attribMod, kind));
    if (kind && group && group.flag > 1) {
      if (++group.shown >= kind.count && --group.sets > 0) {
        group.flag = 1;
        group.shown = 0;
      }
      continue;
    }
    if (kind && group && group.flag === 1) {
      group.flag++;
      group.shown++;
      allKind = kind.name;
    }
    let iTicks = 0;
    if (isDamageOff(hp, offset) && eType === 'Abs') {
      if (pet && pet.duration && ap) iTicks = Math.floor(Math.fround(Math.fround(pet.duration) / Math.fround(ap))) + 1;
      else if (fDuration) iTicks = tickCount(fDuration, attribMod.per);
      if (iTicks > 1) {
        pchTicks = TEXT.ticksOf.replace('{ticks}', String(iTicks));
        if (off100(fTick) && cancelOnMiss) pchChance2 = chanceText(fTick);
      }
    }
    // how long it is shown to last: a pet's effect lasts its lifetime unless it suppresses itself
    let shownDuration = fDuration;
    if (pet && pet.duration && !(Array.isArray(attribMod.sup) && attribMod.sup.length)) {
      if (iTicks > 1) shownDuration = pet.duration;
      else
        shownDuration = fDuration
          ? fDuration * (Math.trunc(Math.fround(Math.fround(pet.duration) / Math.fround(fDuration))) + 1)
          : 0;
    }

    // typed name
    let pchType: string;
    if (isDamageOff(hp, offset)) {
      if (eType === 'Str') pchType = `strength to ${allKind ? 'all damage' : attribName}`;
      else if (eType === 'Cur') pchType = allKind ? 'all damage' : attribName;
      else if (eType === 'Res') pchType = `resistance to ${allKind ? 'all damage' : attribName}`;
      else if (eType === 'Abs') pchType = offset === 28 ? 'heal' : attribName;
      else pchType = attribName;
    } else if (offset >= (O['DefenseType00'] ?? 104) && offset < (O['Defense'] ?? 184)) {
      const defenseLabel = allKind ? 'all defense' : attribName;
      // both live clients word a Current defense as a Strength one (GenericStr; Homecoming
      // 0x1404e37e0, Thunderspy 0x1404da680): "+9.75% strength to ranged defense", as in game
      pchType = eType === 'Str' || eType === 'Cur' ? `strength to ${defenseLabel}` : attribName;
    } else if (isStatus(O, offset)) {
      if (eType === 'Cur') pchType = fMagnitude < 0 ? `${attribName} protection` : `magnitude ${attribName}`;
      else if (eType === 'Str') pchType = `strength to ${attribName}`;
      else if (eType === 'Res') pchType = `resistance to ${attribName}`;
      else pchType = attribName;
    } else if (eType === 'Res') pchType = `resistance to ${attribName}`;
    else if (eType === 'Max') pchType = `max ${attribName}`;
    else if (eType === 'Str') pchType = `strength to ${attribName}`;
    else pchType = attribName;

    // special magnitude strings (expressions)
    let pchMagnitude: string | null = null;
    if (attribMod.mx && attribMod.mx.length) {
      const joined = attribMod.mx.join('');
      if (joined.toLowerCase() === '60kHitPointssource>-0100minmax60/0.2*'.toLowerCase())
        pchMagnitude = '.3 per Health Percentage Point below 60% ';
      else if (joined.toLowerCase() === '75kHitPointssource>-0100minmax60/0.5*'.toLowerCase())
        pchMagnitude = '.8 per Health Percentage Point below 75% ';
      else pchMagnitude = 'Special '; // trailing space like the two client strings above
    }

    // whether the line prints an enhanced value apart from its base
    let moved = false;
    const value = attribValueMarkup(
      O,
      eType,
      attribMod,
      offset,
      fMagnitude,
      boosted,
      both,
      pchMagnitude,
      (enhancedValue, baseValue) => {
        if (enhancedValue !== baseValue) moved = true;
      },
    );

    let pchTail = '';
    if (iTicks > 1) {
      pchTail = TEXT.overTime.replace('{duration}', prettyDuration(shownDuration));
    } else if ((pet || type === 'Click') && shownDuration) {
      if (both && eType === 'Cur' && isStatus(O, offset)) {
        // boosted hold effects lengthen the duration instead of the magnitude
        pchTail =
          TEXT.forDurationBoosted.replace('{boostedDuration}', prettyDuration(shownDuration * (1 + boosted))) +
          `(${prettyDuration(shownDuration)})<color #aaaaaa>`;
        if (boosted) moved = true;
      } else pchTail = TEXT.forDuration.replace('{duration}', prettyDuration(shownDuration));
    }
    const pchTarget = attribMod.tg === 'Caster' ? TEXT.onSelf : TEXT.onTarget;
    const pchDelay = t.delay ? TEXT.afterDelay.replace('{seconds}', prettyDuration(t.delay)) : '';

    const line = parseMarkup(pchChance + pchTicks + pchChance2 + value + pchType + pchTail + pchTarget + pchDelay);
    // the power's own enhancements behind the value: a damage line's `boosted` counts the build's boosts too
    const own = damageLine ? strengthAt(offset) : boosted;
    // the sentence starts in the default (white) color unless the markup says otherwise
    const notes: Seg[][] = [];
    // adds an italic note line
    const note = (text: string) => notes.push([{ text, color: NOTE_COLOR, italic: true }]);
    // the client's order: the tag mode, the requirement notes, the effect's own note, the flags
    if (t.mode) note(t.mode);
    if (t.tags.includes('Overpower') && !noted) note('Overpower'); // else the effect's own note says it, as in game
    for (const noteText of requirementNotes(t.requirements, false, friendNotes)) note(noteText);
    if (t.info) notes.push(parseMarkup(t.info, NOTE_COLOR).map((g) => ({ ...g, italic: true })));
    const flagNotes = !runAs?.noFlagNotes;
    if (flagNotes && attribMod.fl?.includes('IgnoreStrength'))
      note(gd.info?.text.IgnoresBuffsAndEnhancements ?? TEXT.ignoresBuffs);
    if (flagNotes && attribMod.fl?.includes('IgnoreResistance')) note(gd.info?.text.Unresistable ?? TEXT.unresistable);
    out.push(moved && own ? { line, notes, bonus: own } : { line, notes });
  }
}

/**
 * power_AddPetEffects as the live client runs it (decompiled): before a power's own sentences,
 * those of each pseudo-pet it makes, in the order of its template list.
 *
 * A pet whose EntCreate mod sits under a HideFromInfo group isn't listed (its damage still
 * counts), nor one that runs a power other than Auto. Each of its powers is listed as the pet's
 * (effectLines, `pet`), its villain def's powers first, then the mod's own (their order in the
 * file). Enhanced values show for the villain def's powers whenever the power's do, and for the
 * mod's own only with CopyBoosts.
 *
 * @param infoRun The power info's shared state.
 * @param name The creating power's full name.
 * @param classKey The class running it.
 * @param both The creating power shows enhanced values.
 * @param depth How many pets deep it runs.
 * @param out Where the sentences go.
 * @param takesStrength The creating power's runner takes the character's damage strength.
 */
function petLines(
  infoRun: InfoRun,
  name: string,
  classKey: string,
  both: boolean,
  depth: number,
  out: InfoEffect[],
  takesStrength: boolean,
): void {
  const { gd, power, level } = infoRun;
  if (depth >= MAX_PET_DEPTH) return;
  const source = name === power.n ? power : (petPower(gd, name) ?? {});
  for (const c of creationsOf(gd, name)) {
    if (c.hid) continue;
    const powers = c.p.map((pn) => [pn, petPower(gd, pn)] as const);
    if (powers.some(([, pp]) => pp && pp.type !== 'Auto')) continue;
    const petClassKey = c.pseudo ? classKey : c.cls;
    if (!petClassKey) continue;
    const pctx = contextFor(level, petClassKey, classKey);
    powers.forEach(([pn, pp], i) => {
      if (!pp) return;
      const shown = both && (i < (c.def ?? 0) || !!c.boosts);
      // a table value for the pet's class at the level
      const table = (tableName: string) => gd.classTable(petClassKey, tableName, level);
      effectLines(
        infoRun,
        pn,
        petTemplates(infoRun, pn, pp, pctx),
        pp.type,
        pp.ap ?? 0,
        table,
        petClassKey,
        shown,
        { duration: c.dur ?? 0 },
        depth + 1,
        out,
        takesStrength && copiesAttribMods(gd, source, c),
      );
    });
  }
}
