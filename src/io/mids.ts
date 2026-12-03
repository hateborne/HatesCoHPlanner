/**
 * MidsReborn interop: .mbd JSON files, |MBD; share codes (Brotli + Base64) and legacy |MxDz;
 * data chunks (zlib + hex, .NET BinaryWriter payload, MidsCharacterFileFormat.cs v3.20).
 * Names and IDs go through mids-map.json; anything that can't be mapped is reported, never
 * silently dropped.
 */
import type { GameData } from '../data/gamedata.ts';
import { EndOfData } from './binary.ts';
import { DAMAGED_CODE } from './mids/checks.ts';
import { mxdzToMbd } from './mids/chunks.ts';
import { linkedBuild } from './mids/comment.ts';
import { importMbd } from './mids/importmbd.ts';
import { parseMidsText } from './mids/text.ts';
import type { ImportResult, Mbd, MidsMap, MidsParsed } from './mids/types.ts';

export type { ImportResult, Mbd, MbdReading, MidsMap, MidsParsed, PlanEntry } from './mids/types.ts';
export { loadMidsMap, midsUnavailable, notReadableOn } from './mids/map.ts';
export { MIDS_EPIC_POOLS } from './mids/names.ts';
export { linkedBuild } from './mids/comment.ts';
export { importMbd } from './mids/importmbd.ts';
export { exportMbd } from './mids/exportmbd.ts';
export { buildToMxDz, mbdToChunk } from './mids/chunks.ts';
export { parseMidsText } from './mids/text.ts';

/**
 * Import a decoded Mids build against one game version's data.
 *
 * @param gd That version's data.
 * @param map That version's mids-map.json.
 * @param p The decoded build (parseMidsText).
 * @return The build and the warnings for anything that could not be mapped.
 */
export async function importParsed(gd: GameData, map: MidsMap, p: MidsParsed): Promise<ImportResult> {
  if (p.kind === 'mbd') return importMbd(gd, map, p.mbd, { linked: await linkedBuild(gd, p.mbd) });
  let legacy: { mbd: Mbd; warnings: string[] };
  try {
    legacy = await mxdzToMbd(gd, map, p.raw, p.plan);
  } catch (e) {
    throw e instanceof EndOfData ? DAMAGED_CODE() : e; // the data ran out: a damaged code
  }
  const { mbd, warnings } = legacy;
  const result = importMbd(gd, map, mbd, { gameNames: true });
  return { build: result.build, warnings: [...warnings, ...result.warnings] };
}

/** Import any Mids text (parseMidsText, then importParsed) against one game version's data. */
export async function importMidsText(gd: GameData, map: MidsMap, text: string): Promise<ImportResult> {
  return importParsed(gd, map, await parseMidsText(text));
}
