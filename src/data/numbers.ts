/** Small number helpers the data, the engine, the imports and the screens share. */

/**
 * Keep a number between two bounds: Math.max(lo, Math.min(hi, value)).
 *
 * When hi < lo, lo wins (the result is lo). NaN stays NaN.
 *
 * @param value The number.
 * @param lo The lowest it may be.
 * @param hi The highest it may be.
 * @return The number, raised to lo or lowered to hi.
 */
export function clamp(value: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, value));
}
