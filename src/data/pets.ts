/**
 * The shape check of a version's pseudo-pet file (pets/<version>.json, written by the pipeline's
 * Exporter.build_pets). The file is optional and loads apart from the version's own files, so the
 * planner takes it only when every part the power info reads has the right type: anything else
 * leaves pet damage out rather than breaking a tooltip.
 */
import type { PetsFile } from './types.ts';

/** A parsed JSON object whose fields are still unchecked. */
type Rec = Record<string, unknown>;

// a plain object: not null, not an array
const isRec = (value: unknown): value is Rec => typeof value === 'object' && value !== null && !Array.isArray(value);
// a number that is neither NaN nor infinite
const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
// a string
const isString = (value: unknown): value is string => typeof value === 'string';
// an array whose every item passes the item check
const isList = <T>(value: unknown, item: (x: unknown) => x is T): value is T[] =>
  Array.isArray(value) && value.every(item);
// a field that may be left out, but passes the test when present
const optional = (value: unknown, test: (x: unknown) => boolean) => value === undefined || test(value);
// an array of strings
const isStrings = (value: unknown): value is string[] => isList(value, isString);
// an array of finite numbers
const isFiniteNumbers = (value: unknown): value is number[] => isList(value, isFiniteNumber);

// how deep effect groups may nest (the client's deepest is a few levels)
const MAX_NESTING = 32;

/** @return Whether a mod has every field the power info reads, with the right types. */
function isAttribMod(value: unknown): boolean {
  if (!isRec(value)) return false;
  return (
    isFiniteNumbers(value.a) &&
    isString(value.asp) &&
    isString(value.t) &&
    isString(value.tbl) &&
    isFiniteNumber(value.sc) &&
    optional(value.tg, isString) &&
    ['dur', 'mag', 'del', 'tc'].every((k) => optional(value[k], isFiniteNumber)) &&
    // a tick period divides the duration: none or a damaged one (0, negative) is no period at all
    optional(value.per, (p) => isFiniteNumber(p) && p > 0) &&
    ['fl', 'mx', 'pwn'].every((k) => optional(value[k], isStrings)) &&
    optional(value.pw, isFiniteNumbers) &&
    optional(value.sup, Array.isArray)
  );
}

/** @return Whether an effect group (and every group in it) is well formed. */
function isEffect(value: unknown, depth: number): boolean {
  if (!isRec(value) || depth > MAX_NESTING) return false;
  return (
    ['ch', 'ppm', 'del'].every((k) => optional(value[k], isFiniteNumber)) &&
    ['req', 'tag', 'fl'].every((k) => optional(value[k], isStrings)) &&
    optional(value.m, (m) => Array.isArray(m) && m.every(isAttribMod)) &&
    optional(value.sub, (sub) => Array.isArray(sub) && sub.every((e) => isEffect(e, depth + 1)))
  );
}

/** @return Whether a list of effect groups (or none) is well formed. */
export const isEffects = (value: unknown) =>
  optional(value, (effects) => Array.isArray(effects) && effects.every((e) => isEffect(e, 0)));

/** @return Whether a pet power is well formed. */
function isPetPower(value: unknown): boolean {
  return (
    isRec(value) &&
    isString(value.type) &&
    optional(value.ap, isFiniteNumber) &&
    isEffects(value.eff) &&
    isEffects(value.act)
  );
}

/** @return Whether a pet creation is well formed. */
function isCreation(value: unknown): boolean {
  return (
    isRec(value) &&
    isStrings(value.p) &&
    ['dur', 'def', 'boosts', 'pseudo', 'hid'].every((k) => optional(value[k], isFiniteNumber)) &&
    optional(value.cls, isString)
  );
}

/** @return A copy of a record without a prototype, so a name like "constructor" finds nothing. */
function bare<T>(r: Rec): Record<string, T> {
  return Object.assign(Object.create(null) as Record<string, T>, r);
}

/**
 * Check a parsed pets file and make it safe to look names up in.
 *
 * @param raw The parsed JSON.
 * @return The file (its lookup records without prototypes), or null when any part is malformed.
 */
export function readPetsFile(raw: unknown): PetsFile | null {
  if (!isRec(raw) || !optional(raw.plus, isFiniteNumber)) return null;
  const { pets, powers, classes, tables } = raw;
  if (!isRec(pets) || !Object.values(pets).every((cs) => Array.isArray(cs) && cs.every(isCreation))) return null;
  if (!isRec(powers) || !Object.values(powers).every(isPetPower)) return null;
  if (!Array.isArray(tables) || !tables.every(isFiniteNumbers)) return null;
  if (!optional(raw.names, (n) => isRec(n) && Object.values(n).every(isString))) return null;
  // an exec entry: a list of power names and an optional boosts count
  const isExec = (x: unknown) => isRec(x) && isStrings(x.p) && optional(x.boosts, isFiniteNumber);
  if (!optional(raw.exec, (e) => isRec(e) && Object.values(e).every((xs) => Array.isArray(xs) && xs.every(isExec))))
    return null;
  // an integer that points into the file's shared tables list
  const isIndex = (i: unknown) => Number.isInteger(i) && (i as number) >= 0 && (i as number) < tables.length;
  if (!isRec(classes) || !Object.values(classes).every((t) => isRec(t) && Object.values(t).every(isIndex))) return null;
  const file: PetsFile = {
    pets: bare(pets),
    powers: bare(powers),
    classes: bare(Object.fromEntries(Object.entries(classes).map(([k, t]) => [k, bare(t as Rec)]))),
    tables: tables as number[][],
  };
  if (raw.plus !== undefined) file.plus = raw.plus as number;
  if (raw.names !== undefined) file.names = bare(raw.names as Rec);
  if (raw.exec !== undefined) file.exec = bare(raw.exec as Rec);
  return file;
}
