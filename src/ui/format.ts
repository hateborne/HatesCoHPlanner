/**
 * A fraction as a percentage with two decimals, as the totals and the picker write it (0.25 -> "25.00%").
 *
 * @param value The fraction.
 * @return The percentage's text.
 */
export function percentText(value: number): string {
  return `${(value * 100).toFixed(2)}%`;
}
