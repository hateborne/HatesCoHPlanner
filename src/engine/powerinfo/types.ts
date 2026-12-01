/**
 * The result types of the power info: runs of text, rows, effect sentences and the numbers behind
 * them, and who runs a power that isn't the character's own.
 */
import type { AttribMod } from '../../data/types.ts';

/** A run of text, optionally colored (CSS hex) and italic. */
export interface Seg {
  text: string;
  color?: string;
  italic?: boolean;
}

/** One "Label: value" line of the figures or the target table. */
export interface InfoRow {
  label: string;
  value: Seg[];
  bonus?: number; // the strength of the power's own enhancements behind the value (0.587 = +58.7%), when they change it
}

/** One effect sentence with its italic notes (requirements, "Ignores buffs and enhancements", ...). */
export interface InfoEffect {
  line: Seg[];
  notes: Seg[][];
  bonus?: number; // the strength of the power's own enhancements behind its value, when they change it
}

/** A number of a power without its enhancements and with them. */
export interface BaseAndEnhanced {
  base: number;
  enhanced: number; // equal to base when the power is shown unenhanced
}

/** The numbers behind a power's figures, for code that compares two slottings of it. */
export interface PowerNumbers {
  damage: BaseAndEnhanced; // average damage per activation (the "Average Damage" row)
  damageBoosted: number; // the same with the build's damage boosts (equal to damage.enh without any)
  heal: BaseAndEnhanced; // hit points its heal gives the caster back per activation
  recharge: BaseAndEnhanced; // seconds
  endurance: BaseAndEnhanced; // cost per activation (a toggle's: per activation period)
  accuracy: BaseAndEnhanced; // multiplier
  cast: number; // activation time in seconds
}

/** The full detailed-info content of one power. */
export interface PowerInfo {
  title: Seg[];
  figures: InfoRow[];
  target: InfoRow[];
  effects: InfoEffect[];
  numbers: PowerNumbers; // what the figures are written from
}

/** Who runs a power that isn't the character's own: a real pet, with its class and its creator's. */
export interface RunAs {
  classKey: string; // the class it runs with (its tables, `arch` requirements)
  creator: string; // the class of the character that made it (`source.owner>` requirements)
  // effect lines of the power itself to leave out, by mod and attribute (a pet card shows the pet's
  // own resistance and defense in its rows); none: every line
  omit?: (attribMod: AttribMod, attrib: number) => boolean;
  // leave out the flag notes ("Ignores buffs and enhancements", "Unresistable"): nearly every
  // effect of a pet's own powers has them, and a card has no room for them
  noFlagNotes?: boolean;
}
