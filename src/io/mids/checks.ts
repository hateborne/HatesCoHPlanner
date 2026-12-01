/** The checks on a Mids build file from outside, and the problem for a share code that won't decode. */
import { isRec } from '../../data/guards.ts';
import { ImportProblem } from '../importproblem.ts';
import { IMPORT_LIMITS } from '../limits.ts';
import type { Mbd } from './types.ts';

/** A Mids share code whose data won't decode. */
export const DAMAGED_CODE = () =>
  new ImportProblem('the Mids share code is damaged', 'Copy it again from where it was posted, or ask for a new one.');

// counts no real Mids build comes near
export const LIMITS = IMPORT_LIMITS.mids;

// a field that is a string when it is there (a missing or null one is fine)
const optionalString = (value: unknown) => value === undefined || value === null || typeof value === 'string';
// a field that is a finite number when it is there (a missing or null one is fine)
const optionalNumber = (value: unknown) =>
  value === undefined || value === null || (typeof value === 'number' && Number.isFinite(value));

/** @return Whether a Mids slot entry has the shape importMbd reads. */
function isMbdSlot(s: unknown): boolean {
  if (!isRec(s) || typeof s.Level !== 'number' || !Number.isFinite(s.Level)) return false;
  const e = s.Enhancement;
  if (e === undefined || e === null) return true;
  return (
    isRec(e) &&
    optionalString(e.Uid) &&
    optionalString(e.Enhancement) &&
    optionalString(e.Grade) &&
    optionalString(e.RelativeLevel) &&
    optionalNumber(e.IoLevel)
  );
}

/**
 * Whether parsed JSON is a Mids build file importMbd can read: every field it reads has the type
 * it expects and no list is longer than a real build's, so a damaged or hostile file is refused
 * as such instead of failing part way through the import.
 *
 * @param j The parsed JSON.
 * @return True for a readable build file.
 */
export function isMbd(j: unknown): j is Mbd {
  if (
    !isRec(j) ||
    typeof j.Class !== 'string' ||
    !optionalString(j.Origin) ||
    !optionalString(j.Alignment) ||
    !optionalString(j.Name)
  )
    return false;
  if (
    j.BuiltWith !== undefined &&
    j.BuiltWith !== null &&
    !(isRec(j.BuiltWith) && optionalString(j.BuiltWith.Database) && optionalString(j.BuiltWith.GameVersion))
  )
    return false;
  if (
    j.PowerSets !== undefined &&
    !(Array.isArray(j.PowerSets) && j.PowerSets.length <= LIMITS.sets && j.PowerSets.every(optionalString))
  )
    return false;
  const entries = j.PowerEntries;
  if (!Array.isArray(entries) || entries.length > LIMITS.powers) return false;
  return entries.every(
    (p) =>
      isRec(p) &&
      optionalString(p.PowerName) &&
      optionalNumber(p.Level) &&
      (p.StatInclude === undefined || p.StatInclude === null || typeof p.StatInclude === 'boolean') &&
      Array.isArray(p.SlotEntries) &&
      p.SlotEntries.length <= LIMITS.slots &&
      p.SlotEntries.every(isMbdSlot),
  );
}
