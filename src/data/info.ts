/**
 * The shape check of a version's power-info extras file (info/<version>.json, written by the
 * pipeline's Exporter.build_info). Like the pets file it is optional and loads apart from the
 * version's own files, so the planner takes it only when every part the power info reads has the
 * right type: anything else leaves the extras out rather than breaking a tooltip.
 */
import { isEffects } from './pets.ts';
import type { InfoFile, InfoNode } from './types.ts';

/** A parsed JSON object whose fields are still unchecked. */
type Rec = Record<string, unknown>;

// a plain object: not null, not an array
const isRec = (value: unknown): value is Rec => typeof value === 'object' && value !== null && !Array.isArray(value);
// a string
const isString = (value: unknown): value is string => typeof value === 'string';
// a record whose values are all strings
const isStringMap = (value: unknown): value is Record<string, string> =>
  isRec(value) && Object.values(value).every(isString);

// how deep effect groups may nest (the client's deepest is a few levels)
const MAX_NESTING = 32;

/** @return Whether a notes node (and every node in it) is well formed. */
function isNode(value: unknown, depth: number): value is InfoNode {
  if (value === null) return true;
  if (!isRec(value) || depth > MAX_NESTING) return false;
  const notesOk = value.m === undefined || (Array.isArray(value.m) && value.m.every((x) => x === null || isString(x)));
  const subNodesOk = value.s === undefined || (Array.isArray(value.s) && value.s.every((x) => isNode(x, depth + 1)));
  return notesOk && subNodesOk;
}

// a list of notes nodes, or none
const isNodes = (value: unknown) => value === undefined || (Array.isArray(value) && value.every((x) => isNode(x, 0)));

/** @return A copy of a record without a prototype, so a name like "constructor" finds nothing. */
function bare<T>(r: Rec): Record<string, T> {
  return Object.assign(Object.create(null) as Record<string, T>, r);
}

/**
 * Check a parsed info file and make it safe to look names up in.
 *
 * A file that names another version (one copied to the wrong place) is refused: its notes would
 * land on another version's lines.
 *
 * @param raw The parsed JSON.
 * @param versionId The id of the version it was fetched for.
 * @return The file (its lookup records without prototypes), or null when any part is malformed.
 */
export function readInfoFile(raw: unknown, versionId: string): InfoFile | null {
  if (!isRec(raw) || raw.version !== versionId) return null;
  const { notes, hiddenGrants, aggro, attr: attribNames, text, groups } = raw;
  if (!isRec(notes) || !Object.values(notes).every((n) => isRec(n) && isNodes(n.e) && isNodes(n.a))) return null;
  if (!Array.isArray(hiddenGrants) || !hiddenGrants.every(isString)) return null;
  if (!isStringMap(aggro) || !isStringMap(attribNames) || !isStringMap(text)) return null;
  if (
    groups !== undefined &&
    !(isRec(groups) && Object.values(groups).every((g) => isRec(g) && isEffects(g.eff) && isEffects(g.act)))
  )
    return null;
  const file: InfoFile = {
    notes: bare(notes),
    hiddenGrants: hiddenGrants as string[],
    aggro: bare(aggro),
    attr: bare(attribNames),
    text: bare(text),
  };
  if (groups !== undefined) file.groups = bare(groups as Rec);
  return file;
}
