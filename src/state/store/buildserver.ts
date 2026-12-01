/**
 * The server and game version a build or a share code opens on, and the note for a game version
 * the site no longer has.
 */
import { serverById, serverOf, versionServer, type GameServer } from '../../data/servers.ts';
import { missingVersionNote, normalizeVersion, type GameVersion } from '../../data/versions.ts';
import type { Build } from '../../engine/build.ts';
import { unknownServer, wrongServer } from '../../io/importproblem.ts';

/**
 * The server a decoded share code opens on: the one its address names, else the one its game
 * version belongs to (`versionServer`: the id's prefix tells it, so nothing is downloaded and a link
 * never fails because another server's files won't load).
 *
 * A link from before versions carries none and opens on the address's server, else Homecoming; an
 * older saved build's data id counts as Homecoming's i28p4.
 *
 * @param named What the link's address says about its server.
 * @param versionId The code's game version.
 * @return The server's id, or undefined for Homecoming.
 * @raise ImportProblem when the address names one server and the version another's: a Thunderspy
 *   code is never decoded against Homecoming's ids.
 */
export function shareServer(named: { server?: GameServer }, versionId: string | undefined): string | undefined {
  const made = versionId ? versionServer(normalizeVersion(versionId)) : undefined;
  if (named.server && made && made.id !== named.server.id) throw wrongServer(made, named.server);
  return (named.server ?? made)?.id;
}

/**
 * The server a build is for.
 *
 * @param build The build.
 * @return Its server.
 * @raise ImportProblem when the site doesn't carry it.
 */
export function buildServer(build: Build): GameServer {
  const server = serverById(serverOf(build));
  if (!server) throw unknownServer(String(build.server));
  return server;
}

/** Say so when a build asked for a game version this site no longer has. */
export function missingNote(missing: string | undefined, used: GameVersion): string | undefined {
  return missing ? missingVersionNote(missing, used) : undefined;
}
