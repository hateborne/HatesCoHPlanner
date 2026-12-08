/**
 * The Planner API's own words for what is wrong with a request, where the site's would talk about a
 * link's address: the caller names a server in a field, not in an address.
 */
import { SERVERS } from '../src/data/servers.ts';
import { ImportProblem, readable } from '../src/io/importproblem.ts';

/**
 * The problem to report for a server the site doesn't carry.
 *
 * @param name The server as the request names it.
 * @return The problem, worded for the caller.
 */
export function unknownServerField(name: string): ImportProblem {
  // the name is the request's own text: shown only as cleaned
  return new ImportProblem(
    `the planner doesn't carry a game server named "${readable(name)}"`,
    `Name one of: ${SERVERS.map((s) => s.id).join(', ')}.`,
  );
}

/**
 * The problem to report for a share code made on one server's data, sent naming another server. Each
 * server numbers its powers on its own, so the code would read as other powers.
 *
 * @param made The server whose game version the code names.
 * @param named The server the request names.
 * @return The problem, worded for the caller.
 */
export function wrongServerField(made: { id: string; label: string }, named: { label: string }): ImportProblem {
  return new ImportProblem(
    `the build was made on ${made.label}'s game data, but the request names ${named.label}`,
    `Send it with the server "${made.id}".`,
  );
}
