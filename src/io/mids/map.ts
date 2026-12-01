/** The Mids map's loading, and the problems for Mids on a server MidsReborn has no database for. */
import type { GameData } from '../../data/gamedata.ts';
import { dataRoot, defaultServer, serverById, SERVERS, type GameServer } from '../../data/servers.ts';
import { ImportProblem, noMids, readableOn, tooLong } from '../importproblem.ts';
import { IMPORT_LIMITS } from '../limits.ts';
import type { MidsMap } from './types.ts';

const mapPromises = new Map<string, Promise<MidsMap>>(); // one per server and game version

/** @return The server a data set is for (Homecoming when it names one the site doesn't carry). */
export const serverOfData = (gd: GameData): GameServer => serverById(gd.serverId) ?? defaultServer();

/** @return The problem for Mids on a server MidsReborn has no database for. */
export function midsUnavailable(server: GameServer): ImportProblem {
  return noMids(
    server,
    SERVERS.filter((x) => x.midsDb),
  );
}

// the problem to report for pasted text too long to be a build
export const TOO_LONG = tooLong;

/**
 * The problem to report for pasted text on a server MidsReborn has no database for, which reads
 * share links only: Mids text (a share code, or a .mbd file's JSON) is refused as Mids, anything
 * else as text the planner doesn't read there.
 *
 * @param server The server.
 * @param text The pasted text (no share link in it).
 * @return The problem.
 */
export function notReadableOn(server: GameServer, text: string): ImportProblem {
  const t = text.trim();
  // the same limits as everywhere (parseMidsText), before anything looks at the text
  if (!t) return new ImportProblem("there's nothing to import", 'Paste a share link.');
  if (t.length > IMPORT_LIMITS.text) return TOO_LONG();
  if (/\|(MBD|MxDz);/.test(t) || t.startsWith('{')) return midsUnavailable(server);
  return new ImportProblem("it isn't a build the planner recognizes", readableOn(server));
}

/**
 * Load mids-map.json for the current data version (once). MidsReborn is an untrusted reference,
 * so a missing or broken map rejects with a readable message and the next call tries again.
 */
export function loadMidsMap(gd: GameData): Promise<MidsMap> {
  const server = serverOfData(gd);
  // no Mids database for this server (Thunderspy): every Mids import and export stops here, in words
  if (!server.midsDb) return Promise.reject(midsUnavailable(server));
  const versionId = gd.core.manifest.dataVersion;
  const key = `${server.id}/${versionId}`;
  const hit = mapPromises.get(key);
  if (hit) return hit;
  const p = fetch(
    `${dataRoot(server, import.meta.env.BASE_URL)}${versionId}/mids-map.json?v=${gd.core.manifest.hash ?? ''}`,
  )
    .then(async (r) => {
      if (!r.ok) throw new Error(`Mids data is not available for this game version (HTTP ${r.status})`);
      const m = (await r.json()) as MidsMap;
      if (!m || !Array.isArray(m.enh) || !Array.isArray(m.powers)) throw new Error('Mids data is incomplete');
      return m;
    })
    .catch((e: unknown) => {
      mapPromises.delete(key);
      throw e instanceof Error ? e : new Error(String(e));
    });
  mapPromises.set(key, p);
  return p;
}
