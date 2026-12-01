/**
 * The page's downloads of game data: one per server's version list and one per game version,
 * kept for the page and watched while under way (retryLoad looks through them).
 */
import { loadGameData, type GameData } from '../../data/gamedata.ts';
import { dataRoot, type GameServer } from '../../data/servers.ts';
import { loadVersions, resolveVersion, type GameVersion, type GameVersions } from '../../data/versions.ts';
import { STALLED_MS, Watch } from '../../data/watch.ts';

/** A download behind one of the two caches below, while it is under way. */
interface UnderWay {
  made: Promise<unknown>; // the download, as its cache holds it
  watch: Watch; // hears of what the download receives, and gives it up
}
// the downloads behind the two caches below that have not ended yet (retryLoad looks through them)
export const underWay = new Set<UnderWay>();

/**
 * Keep one download per key for the page, watched while it is under way.
 *
 * A download that fails leaves its cache, so the next ask fetches again. With `retry`, so does one
 * that has stalled (nothing received for STALLED_MS): it is given up and started anew, as Try again
 * would do. New Build's picks ask that way, since New Build has no Try again of its own; nothing
 * else does, so a download someone else waits for is never given up behind their back.
 *
 * @param cache The cache.
 * @param key What the download is kept under.
 * @param start Starts the download, handed the watch on it.
 * @param retry Whether a cached download that has stalled is given up and started anew.
 * @return The cached download, or the one just started.
 */
function kept<T>(
  cache: Map<string, Promise<T>>,
  key: string,
  start: (watch: Watch) => Promise<T>,
  retry: boolean,
): Promise<T> {
  const have = cache.get(key);
  if (have) {
    const stalled = retry ? [...underWay].find((u) => u.made === have && u.watch.quiet(STALLED_MS)) : undefined;
    if (!stalled) return have;
    underWay.delete(stalled);
    cache.delete(key);
    stalled.watch.cancel();
  }
  const watch = new Watch();
  const made = start(watch);
  const d: UnderWay = { made, watch };
  underWay.add(d);
  made.then(
    () => underWay.delete(d),
    () => {
      underWay.delete(d);
      // a failed fetch may be retried (unless a retry already put a newer one in its place)
      if (cache.get(key) === made) cache.delete(key);
    },
  );
  cache.set(key, made);
  return made;
}

// one fetch of each server's version list per page (revalidated on every visit: see loadVersions)
export const versionCache = new Map<string, Promise<GameVersions>>();
/** @return A server's game version list, kept once per page (`retry` as for `kept`). */
export function versionsFor(server: GameServer, retry = false): Promise<GameVersions> {
  return kept(
    versionCache,
    server.id,
    (watch) => loadVersions(dataRoot(server, import.meta.env.BASE_URL), watch),
    retry,
  );
}

// one fetch per game version per page: switching back to a version already seen is instant
export const dataCache = new Map<string, Promise<GameData>>();
/**
 * Fetch (once per page) the game data of one game version on one server.
 *
 * @param server The server.
 * @param version The game version.
 * @param retry Whether a cached download that has stalled is given up and started anew (see `kept`).
 * @return The game data.
 */
export function dataFor(server: GameServer, version: GameVersion, retry = false): Promise<GameData> {
  return kept(
    dataCache,
    `${server.id}/${version.id}`,
    (watch) => loadGameData(server, import.meta.env.BASE_URL, version, watch),
    retry,
  );
}

/** A server's game version list with one of its versions and that version's game data. */
interface ServerData {
  versions: GameVersions; // the server's game version list
  version: GameVersion; // the version used: the one asked for, or the default when it is unknown
  missing?: string; // the version id asked for, when the server has no such version
  gd: GameData; // the game data of the version used
}

/**
 * Fetch a server's version list, then the game data of the version asked for on it.
 *
 * The list first, the version resolved against it (`resolveVersion`: an unknown one falls to the
 * server's default and is named in `missing`), then that version's data. Both downloads go through
 * the page's caches. A failure of either rejects with that download's own error.
 *
 * Only for a caller nothing else can be waiting beside: the background `prefetch` and New Build at
 * the end of the store's `load`. A caller of this resumes one turn later than one that awaits the
 * downloads itself, so `selectServer`, `selectVersion`, `openBuild` and the loop in `load` keep
 * their own awaits: two of them waiting on the same download finish in the order they always did.
 *
 * @param server The server.
 * @param versionId The game version id asked for (a build's `dataVersion`), or undefined for the
 *   server's default.
 * @return The version list, the version used, the id asked for when the server lacks it, and the data.
 */
export async function serverData(server: GameServer, versionId: string | undefined): Promise<ServerData> {
  const versions = await versionsFor(server);
  const { version, missing } = resolveVersion(versions, versionId);
  const gd = await dataFor(server, version);
  return { versions, version, missing, gd };
}

/**
 * Start loading a server's game data in the background (the server list's likely pick), so the
 * screen behind it shows sooner once it is picked. The caches above keep it; a failure is dropped
 * from them and left for the real load to report.
 *
 * @param server The server.
 * @param version The game version a build asks for (its default when none or unknown).
 */
export function prefetch(server: GameServer, version?: unknown): void {
  serverData(server, typeof version === 'string' ? version : undefined).catch(() => undefined);
}
