/** The power info's rows: a "Label: value" line, and the values of a stat with and without its enhancements. */
import { parseMarkup } from './markup.ts';
import type { InfoRow } from './types.ts';

/**
 * One figures (or target) row.
 *
 * @param label The row's label.
 * @param markup The value, in the client's markup.
 * @param bonus The stat's bonus from its own enhancements, when shown.
 * @return The row.
 */
export const row = (label: string, markup: string, bonus?: number): InfoRow =>
  bonus === undefined ? { label, value: parseMarkup(markup) } : { label, value: parseMarkup(markup), bonus };

/**
 * "enh (base)" when they differ and enhanced values are shown, else the base.
 *
 * @param showBoth Enhanced values are shown.
 * @param enhancedValue The value with the enhancements.
 * @param baseValue The value without them.
 * @param formatValue Writes a value.
 * @param suffix Written after each value.
 * @return The text.
 */
export const pair = (
  showBoth: boolean,
  enhancedValue: number,
  baseValue: number,
  formatValue: (value: number) => string,
  suffix = '',
): string =>
  showBoth && enhancedValue !== baseValue
    ? `${formatValue(enhancedValue)}${suffix} (${formatValue(baseValue)}${suffix})`
    : `${formatValue(showBoth ? enhancedValue : baseValue)}${suffix}`;

/**
 * A stat's bonus: its own enhancements' strength, when enhanced values show and they move it.
 *
 * @param showBoth Enhanced values are shown.
 * @param ownStrength The strength of the stat's own enhancements.
 * @param enhancedValue The value with them.
 * @param baseValue The value without them.
 * @return The bonus, or undefined when none shows.
 */
export const bonusOf = (
  showBoth: boolean,
  ownStrength: number,
  enhancedValue: number,
  baseValue: number,
): number | undefined => (showBoth && ownStrength && enhancedValue !== baseValue ? ownStrength : undefined);
