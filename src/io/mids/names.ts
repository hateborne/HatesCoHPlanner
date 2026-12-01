/** Mids' names for alignments, levels and grades, and the epic pools it keeps under names of its own. */

export const MIDS_ALIGNMENTS = ['Hero', 'Rogue', 'Vigilante', 'Villain', 'Loyalist', 'Resistance'];
export const RELATIVE = [
  'None',
  'MinusThree',
  'MinusTwo',
  'MinusOne',
  'Even',
  'PlusOne',
  'PlusTwo',
  'PlusThree',
  'PlusFour',
  'PlusFive',
];
export const GRADES = ['None', 'TrainingO', 'DualO', 'SingleO'];

/** @return A name for comparing: lower case, whitespace runs made one space, trimmed. */
export const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Epic pools MidsReborn keeps under its own names, with the game's name for each. Its database and
 * a table in its code use these; CrypticPowerNames.mhd, which mids-map.json's renames come from,
 * lists none of them. Each was matched to the one game pool with its powers (tests/io.test.ts
 * checks that every target exists). Mids name first, as it writes it.
 */
export const MIDS_EPIC_POOLS: readonly (readonly [mids: string, game: string])[] = [
  ['Epic.Dark_Mastery_Blaster', 'Epic.Blaster_Dark_Mastery'],
  ['Epic.Dark_Mastery_Controller', 'Epic.Controller_Dark_Mastery'],
  ['Epic.Dark_Mastery_Dominator', 'Epic.Dominator_Dark_Mastery'],
  ['Epic.Dark_Mastery_Mastermind', 'Epic.Mastermind_Dark_Mastery'],
  ['Epic.Dark_Mastery_TankBrute', 'Epic.Tank_Dark_Mastery'],
  ['Epic.Ice_Mastery_DefCorr', 'Epic.Defender_Ice_Mastery'],
  ['Epic.Ice_Mastery_ScrapStalk', 'Epic.Scrapper_Ice_Mastery'],
  ['Epic.Psionic_Mastery_ScrapStalk', 'Epic.Melee_Psionic_Mastery'],
  ['Epic.Psionic_Mastery_TankBrute', 'Epic.Tank_Psionic_Mastery'],
];
export const EPIC_TO_GAME = new Map(MIDS_EPIC_POOLS.map(([m, g]) => [m.toLowerCase(), g]));
export const EPIC_TO_MIDS = new Map(MIDS_EPIC_POOLS.map(([m, g]) => [g.toLowerCase(), m]));

/** @return A full power or set name with its set part swapped through `table`, or undefined when it isn't listed. */
export function swapEpic(name: string, table: Map<string, string>): string | undefined {
  const parts = name.split('.');
  const set = table.get(parts.slice(0, 2).join('.').toLowerCase());
  return set ? [set, ...parts.slice(2)].join('.') : undefined;
}

export const ORIGIN_PREFIX = /^((Generic|Magic|Mutation|Natural|Science|Technology)_)+/;
