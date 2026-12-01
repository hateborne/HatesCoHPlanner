/**
 * The shape check of a version's real pets file (henchmen/<version>.json, written by the
 * pipeline's Exporter.build_henchmen). The file is optional and loads apart from the version's own
 * files, so the planner takes it only when every part the Pets and Minions cards read has the right
 * type: anything else leaves the cards out rather than breaking the totals.
 */
import { isEffects } from './pets.ts';
import type { HenchmenFile, PetClass, PetCreation, PetKind, PetMake, Power } from './types.ts';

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
// one finite number or an array of them
const isFiniteNumberOrNumbers = (value: unknown) => isFiniteNumber(value) || isFiniteNumbers(value);

// the numeric fields of a pet's power the power info reads
const POWER_NUMBERS = [
  'acc',
  'rech',
  'end',
  'rng',
  'cast',
  'ap',
  'rad',
  'arc',
  'maxT',
  'intr',
  'ign',
  'si',
  'life',
] as const;

/** @return Whether a pet's power has every field the power info and the cards read, with the right types. */
function isPetPower(value: unknown): boolean {
  return (
    isRec(value) &&
    isString(value.dn) &&
    isString(value.type) &&
    isString(value.tgt) &&
    POWER_NUMBERS.every((k) => optional(value[k], isFiniteNumber)) &&
    optional(value.area, isString) &&
    optional(value.ea, isStrings) &&
    optional(value.atk, isFiniteNumbers) &&
    isEffects(value.eff) &&
    isEffects(value.act)
  );
}

/** @return Whether an EntCreate mod's entry is well formed. */
function isMake(value: unknown): value is PetMake {
  return (
    isRec(value) &&
    isString(value.pet) &&
    optional(value.req, (r) => Array.isArray(r) && r.every(isStrings)) &&
    ['ch', 'dur', 'pseudo', 'del'].every((k) => optional(value[k], isFiniteNumber))
  );
}

/** @return Whether a kind of pet is well formed. */
function isKind(value: unknown): value is PetKind {
  return (
    isRec(value) &&
    isString(value.dn) &&
    optional(value.vd, isString) &&
    optional(value.grp, isString) &&
    optional(value.cls, isString) &&
    isStrings(value.p) &&
    optional(value.def, isFiniteNumber)
  );
}

/** @return Whether a pseudo-pet creation (the pets file's shape) is well formed. */
function isCreation(value: unknown): value is PetCreation {
  return (
    isRec(value) &&
    isStrings(value.p) &&
    ['dur', 'def', 'boosts', 'pseudo', 'hid'].every((k) => optional(value[k], isFiniteNumber)) &&
    optional(value.cls, isString)
  );
}

// a pet class's attribute tables (PetClass)
const CLASS_TABLES = ['base', 'min', 'max', 'maxMax', 'strMax', 'resMax'] as const;

/** @return A copy of a record without a prototype, so a name like "constructor" finds nothing. */
function bare<T>(r: Rec): Record<string, T> {
  return Object.assign(Object.create(null) as Record<string, T>, r);
}

/** @return A pet class with its lookup records (tables, mod tables) made without prototypes. */
function bareClass(c: PetClass): PetClass {
  const out: PetClass = { mod: bare(c.mod) };
  for (const k of CLASS_TABLES) if (c[k]) out[k] = bare(c[k] as Rec);
  return out;
}

/**
 * Check a parsed real pets file and make it safe to look names up in.
 *
 * Its powers become Power records (id -1, named by their key) so the power info can run them.
 *
 * @param raw The parsed JSON.
 * @return The file (its lookup records without prototypes), or null when any part is malformed or
 *   a pet or a power names something the file lacks.
 */
export function readHenchmenFile(raw: unknown): HenchmenFile | null {
  if (!isRec(raw) || !optional(raw.plus, isFiniteNumber)) return null;
  const { makes, pets, powers, classes, tables, pseudo, collective } = raw;
  if (!isRec(makes) || !Object.values(makes).every((ms) => Array.isArray(ms) && ms.every(isMake))) return null;
  if (!isRec(pets) || !Object.values(pets).every(isKind)) return null;
  if (!isRec(powers) || !Object.values(powers).every(isPetPower)) return null;
  if (!optional(pseudo, (p) => isRec(p) && Object.values(p).every((cs) => Array.isArray(cs) && cs.every(isCreation))))
    return null;
  if (!Array.isArray(tables) || !tables.every(isFiniteNumbers)) return null;
  if (!optional(collective, (c) => isRec(c) && Object.values(c).every(isFiniteNumbers))) return null;
  // an integer that points into the file's shared tables list
  const isIndex = (i: unknown) => Number.isInteger(i) && (i as number) >= 0 && (i as number) < tables.length;
  // an attribute table: a record of numbers or number lists
  const isAttribTable = (r: unknown) => isRec(r) && Object.values(r).every(isFiniteNumberOrNumbers);
  // a pet class: optional attribute tables plus a mod record of table indexes
  const isClass = (c: unknown): c is PetClass =>
    isRec(c) &&
    CLASS_TABLES.every((k) => optional(c[k], isAttribTable)) &&
    isRec(c.mod) &&
    Object.values(c.mod).every(isIndex);
  if (!isRec(classes) || !Object.values(classes).every(isClass)) return null;
  // every name the cards follow must be in the file
  const has = (r: Rec, k: string) => Object.prototype.hasOwnProperty.call(r, k);
  if (!Object.values(makes).every((ms) => (ms as PetMake[]).every((m) => has(pets, m.pet)))) return null;
  if (!Object.values(pets).every((k) => (k as PetKind).p.every((p) => has(powers, p)))) return null;
  const named: Record<string, Power> = Object.create(null) as Record<string, Power>;
  for (const [fullName, p] of Object.entries(powers))
    named[fullName] = {
      ...(p as Omit<Power, 'id' | 'n' | 'sh' | 'lh' | 'icon'>),
      id: -1,
      n: fullName,
      sh: '',
      lh: '',
      icon: '',
    };
  const file: HenchmenFile = {
    makes: bare(makes),
    pets: bare(pets),
    powers: named,
    classes: bare(Object.fromEntries(Object.entries(classes).map(([k, c]) => [k, bareClass(c as PetClass)]))),
    tables: tables as number[][],
  };
  if (raw.plus !== undefined) file.plus = raw.plus as number;
  if (pseudo !== undefined) file.pseudo = bare(pseudo as Rec);
  if (collective !== undefined) file.collective = bare(collective as Rec);
  return file;
}
