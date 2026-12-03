/**
 * The type guards the optional data files' shape checks share (the pets, real pets and power-info
 * extras files): each tests one parsed JSON value without trusting it.
 */

/** A parsed JSON object whose fields are still unchecked. */
export type Rec = Record<string, unknown>;

/** @return Whether a value is a plain object: not null, not an array. */
export const isRec = (value: unknown): value is Rec =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** @return Whether a value is a number that is neither NaN nor infinite. */
export const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** @return Whether a value is a string. */
export const isString = (value: unknown): value is string => typeof value === 'string';

/** @return Whether a value is an array whose every item passes the item check. */
export const isList = <T>(value: unknown, item: (x: unknown) => x is T): value is T[] =>
  Array.isArray(value) && value.every(item);

/** @return Whether a field that may be left out passes the test when present. */
export const optional = (value: unknown, test: (x: unknown) => boolean) => value === undefined || test(value);

/** @return Whether a value is an array of strings. */
export const isStrings = (value: unknown): value is string[] => isList(value, isString);

/** @return Whether a value is an array of finite numbers. */
export const isFiniteNumbers = (value: unknown): value is number[] => isList(value, isFiniteNumber);
