/** The shapes Mids import and export share: the Mids map, .mbd files and what an import gives back. */
import type { Build } from '../../engine/build.ts';

/**
 * A game version's mids-map.json: how MidsReborn's powers and enhancements (its StaticIndex and
 * uids) line up with the game's ids and names. Only Mids import and export read it.
 */
export interface MidsMap {
  dbVersion: string;
  renames: Record<string, string>;
  powers: [number, number][]; // [mids StaticIndex, game power id]
  enh: { si: number; uid: string; name: string; long?: string; type: number; boost?: number; normal?: string }[];
  // Mids power -> game power where the names differ ('' for one the game lacks); maps made before it have none
  names?: Record<string, string>;
  // game power -> the Mids name an export writes, where it isn't the game's own ('' for none)
  exportNames?: Record<string, string>;
}

/** What a Mids import gives back: the build, and the plain-words notes on what could not be brought over. */
export interface ImportResult {
  build: Build;
  warnings: string[];
}

// ---- .mbd JSON --------------------------------------------------------------------------------

/** One enhancement in a Mids .mbd slot, as the file writes it (all fields are untrusted until read). */
export interface MbdEnh {
  Uid?: string;
  Enhancement?: string;
  Grade?: string;
  IoLevel?: number;
  RelativeLevel?: string;
  Obtained?: boolean;
}

/** One slot of a power in a Mids .mbd file: the level it was added at and its enhancement, if any. */
export interface MbdSlot {
  Level: number;
  IsInherent?: boolean;
  Enhancement: MbdEnh | null;
  FlippedEnhancement?: MbdEnh | null;
}

/** One power entry of a Mids .mbd file: the power's name, the level it was taken at and its slots. */
export interface MbdPower {
  PowerName: string;
  Level: number;
  StatInclude?: boolean;
  ProcInclude?: boolean;
  VariableValue?: number;
  InherentSlotsUsed?: number;
  SubPowerEntries?: unknown[];
  SlotEntries: MbdSlot[];
}

/** A MidsReborn build file (.mbd) as JSON: the character's fields, its power sets and its power entries. */
export interface Mbd {
  // GameVersion: the planner's game version id, in its own exports (Mids ignores unknown fields)
  BuiltWith?: { App?: string; Version?: string; Database?: string; DatabaseVersion?: string; GameVersion?: string };
  Level?: string;
  Class: string;
  Origin: string;
  Alignment: string;
  Name?: string;
  // the build comment Mids shows and keeps; the planner's exports put the build's share link in it
  Comment?: string;
  PowerSets: string[];
  LastPower?: number;
  PowerEntries: MbdPower[];
}

/** How importMbd reads a build file beyond its Mids fields. */
export interface MbdReading {
  // the build behind the share link in the file's comment (linkedBuild): what Mids still holds
  // as the planner exported it comes back exactly from it
  linked?: Build;
  // power names are the game's own (a legacy code read through the Mids database's indexes)
  gameNames?: boolean;
}

/** One power line of a posted Hero Plan: the level it was taken at (1-based) and its display name. */
export interface PlanEntry {
  level: number;
  name: string;
}

/** Mids text decoded into a build file, before it is matched against a game version's data. */
export type MidsParsed = { kind: 'mbd'; mbd: Mbd } | { kind: 'mxdz'; raw: Uint8Array; plan?: PlanEntry[] };
