/**
 * Open a share code for the Planner API exactly as the site opens a link (the load flow in
 * src/state/store.ts): the server it is asked for, the code's own game version, then checkBuild
 * against that version's data.
 */
import type { GameData } from '../src/data/gamedata.ts';
import { versionServer, withServer } from '../src/data/servers.ts';
import { normalizeVersion, resolveVersion, type GameVersion } from '../src/data/versions.ts';
import type { Build } from '../src/engine/build.ts';
import { checkBuild } from '../src/engine/validate.ts';
import { refusedBuild } from '../src/io/importproblem.ts';
import { decodeShare } from '../src/io/share.ts';
import { missingNote, shareServer } from '../src/state/store/buildserver.ts';
import type { DataFolder } from './datafolder.ts';
import { wrongServerField } from './problems.ts';

// checkBuild's last repair note for a build with no power picked yet
const NO_PICKS = 'no powers picked yet';

/** A share code opened for the API: the checked build and the data it is checked against. */
export interface OpenedBuild {
  gd: GameData; // the build's game version's data
  build: Build; // the build as checkBuild leaves it
  version: GameVersion; // the game version it opened on
  fixes: string[]; // what checkBuild repaired
  note?: string; // the site's note when the code asked for a version the site no longer has
}

/**
 * Open a share code on a server.
 *
 * Unlike the site, a code with no power picked yet is opened: it is a new build at the start of
 * leveling, and the API levels it from there. checkBuild refuses it only for having no picks, so it
 * is checked again as if stopped at level 1, which keeps all checkBuild keeps; then the stop is
 * taken off again.
 *
 * @param folder The site's game data on disk.
 * @param serverId The server the caller names (required, like a link's address; any case).
 * @param shareCode The text after "#b=".
 * @return The opened build.
 * @raise ImportProblem in the planner's own words: a server the site doesn't carry, a damaged code,
 *   a code made on another server's data, a build checkBuild refuses.
 */
export async function openShareCode(folder: DataFolder, serverId: string, shareCode: string): Promise<OpenedBuild> {
  const server = folder.server(serverId);
  const linked = await decodeShare(shareCode);
  // the site's own check (shareServer, below) words this for a link's address
  const made = linked.dataVersion ? versionServer(normalizeVersion(linked.dataVersion)) : undefined;
  if (made && made.id !== server.id) throw wrongServerField(made, server);
  const raw = withServer(linked, shareServer({ server }, linked.dataVersion));
  const { version, missing } = resolveVersion(
    folder.versions(server.id),
    typeof raw.dataVersion === 'string' ? raw.dataVersion : undefined,
  );
  const gd = folder.gameData(server.id, version.id);
  const note = missingNote(missing, version);
  const checked = checkBuild(gd, raw);
  if (checked.build) return { gd, build: checked.build, version, fixes: checked.fixes, ...(note ? { note } : {}) };
  if (checked.fixes[checked.fixes.length - 1] !== NO_PICKS) throw refusedBuild(checked.fixes);
  // it had no valid stop level (else checkBuild keeps it): the one given here is taken off again
  const started = checkBuild(gd, { ...raw, endLevel: 0 });
  if (!started.build) throw refusedBuild(started.fixes);
  const { endLevel: _stop, ...build } = started.build;
  return { gd, build, version, fixes: started.fixes, ...(note ? { note } : {}) };
}
