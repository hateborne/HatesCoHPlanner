/** The tag modes of effect groups, as the client's power info reads them (getChanceModString, getChanceModValue). */
import type { Effect } from '../../data/types.ts';

// The note a tag mode adds, by the substrings (any case) that pick it, in the client's order
// (Homecoming i28p4 0x1404de5c0, i28p3 the same; Thunderspy 0x1404d1f90 has no ASTeamCrit). The
// texts are the client's messages (DualPistolsLethalMode, ..., FieryEmbraceMode, ASTeamCritStr).
const TAG_NOTES: readonly (readonly [readonly string[], string])[] = [
  [
    [
      'Lethal',
      'LethalKB10',
      'LethalKB25',
      'LethalKB50',
      'LethalKB70',
      'HailofBulletsKnockdown',
      'HailofBulletsEndKnockback',
    ],
    'Only using Standard Ammo',
  ],
  [['FireDamage', 'FireDamageDoT', 'HailofBulletsFire'], 'Only using Incendiary Ammo'],
  [['ColdDamage', 'HailofBulletsCold'], 'Only using Cryo Ammo'],
  [['ToxicDamage', 'HailofBulletsToxic'], 'Only using Chemical Ammo'],
  [['FieryEmbrace'], 'Only using Fiery Embrace'],
];
const TEAM_CRIT_NOTE: readonly [readonly string[], string] = [
  ['ASTeamCrit'],
  'Chance increases the more allies are nearby',
];
// The chance a tag mode shows instead of its group's, in the client's order (Homecoming 0x1404de9f0,
// Thunderspy 0x1404d2720). "Lethal" and "FireDamage" come first, so a LethalKB* or FireDamageDoT
// tag reads 1 as in the client; ASTeamCrit has no entry, so it reads 0. Single precision, as there.
const TAG_CHANCES: readonly (readonly [string, number])[] = [
  ['Lethal', 1],
  ['FieryEmbrace', 1],
  ['LethalKB10', Math.fround(0.1)],
  ['LethalKB25', 0.25],
  ['LethalKB50', 0.5],
  ['LethalKB70', Math.fround(0.7)],
  ['HailofBulletsKnockdown', Math.fround(0.05)],
  ['HailofBulletsEndKnockback', Math.fround(0.4)],
  ['FireDamage', 1],
  ['FireDamageDoT', Math.fround(0.8)],
  ['HailofBulletsFire', Math.fround(0.6)],
  ['ColdDamage', 1],
  ['HailofBulletsCold', Math.fround(0.6)],
  ['ToxicDamage', 1],
  ['HailofBulletsToxic', Math.fround(0.6)],
];

// The tables above in lower case (the client compares in any case), with and without ASTeamCrit.
const lower = (names: readonly string[]) => names.map((n) => n.toLowerCase());
const NOTES_OWN_TAG = TAG_NOTES.map(([names, note]) => [lower(names), note] as const);
const NOTES_ALL = [...NOTES_OWN_TAG, [lower(TEAM_CRIT_NOTE[0]), TEAM_CRIT_NOTE[1]] as const];
const CHANCES = TAG_CHANCES.map(([name, chance]) => [name.toLowerCase(), chance] as const);

/** A group's tag mode: the note its line gets and the chance it shows. */
interface TagMode {
  note: string;
  chance: number; // 0..1, shown in place of the group's chance
  tag: string; // the tag that named the mode, in lower case
}

/**
 * The tag mode of an effect group, as the client's power info reads it (getChanceModString and
 * getChanceModValue, decompiled).
 *
 * Only a group with tags has one. Homecoming's client reads the group's first tag, then each parent
 * group's first tag in turn (a parent without tags is passed over), until one names a mode; the
 * chance is looked up the same way, apart, so a mode with no chance entry (ASTeamCrit) reads 0.
 * Thunderspy's client (`ownTag`) reads the group's own first tag only and knows no ASTeamCrit.
 *
 * @param effect The group.
 * @param parents Its parent groups, nearest first.
 * @param ownTag The server's client reads the group's own first tag only (`tagModes`).
 * @return The mode, or null when the group has none.
 */
export function tagMode(effect: Effect, parents: readonly Effect[], ownTag: boolean): TagMode | null {
  if (!effect.tag?.length) return null;
  const firsts = (ownTag ? [effect] : [effect, ...parents]).flatMap((g) =>
    g.tag?.length ? [g.tag[0]!.toLowerCase()] : [],
  );
  const notes = ownTag ? NOTES_OWN_TAG : NOTES_ALL;
  let note: string | undefined;
  let tag = '';
  for (const t of firsts) {
    note = notes.find(([names]) => names.some((n) => t.includes(n)))?.[1];
    tag = t;
    if (note) break;
  }
  if (!note) return null;
  let chance = 0;
  for (const t of firsts) {
    const found = CHANCES.find(([name]) => t.includes(name));
    if (found) {
      chance = found[1];
      break;
    }
  }
  return { note, chance, tag };
}
