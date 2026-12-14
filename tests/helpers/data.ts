import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DataFolder } from '../../api/datafolder.ts';
import type { GameData } from '../../src/data/gamedata.ts';
import { DEFAULT_SERVER } from '../../src/data/servers.ts';
import type { GameVersions } from '../../src/data/versions.ts';
import type { MidsMap } from '../../src/io/mids.ts';

// the checkout's public/ as the site serves it, every version kept loaded for the whole run
const folder = new DataFolder({ siteRoot: join(process.cwd(), 'public') });

/** @return A server's data folder on disk (public/data, or public/data/<server>/), as the site serves it. */
export function dataDirectory(serverId: string = DEFAULT_SERVER): string {
  return folder.directory(serverId);
}

/**
 * Load an exported data set (the same files the site serves), with its pseudo-pet and power-info
 * extras files when it has them, as the site attaches them (DataFolder.gameData).
 *
 * @param versionId Game version id (default: the server's newest export, from its latest.json).
 * @param serverId Game server id (default: Homecoming).
 * @return That version's data (cached per server and version).
 */
export function loadData(versionId?: string, serverId: string = DEFAULT_SERVER): GameData {
  const id =
    versionId ??
    (JSON.parse(readFileSync(join(folder.directory(serverId), 'latest.json'), 'utf-8')) as { dataVersion: string })
      .dataVersion;
  return folder.gameData(serverId, id);
}

/**
 * Attach a version's real pets file (henchmen/<version>.json) to its data, as the site does once a
 * build asks for it (GameData.requestHenchmen).
 *
 * @param gd The version's data (loadData).
 * @param _serverId Kept for the callers that name it: the data knows its own server.
 * @return The same data, with the file taken (throws when the file is missing or refused).
 */
export function withHenchmen(gd: GameData, _serverId?: string): GameData {
  return folder.withHenchmen(gd);
}

/** @return A server's versions.json as the site reads it (default: Homecoming's public/data/versions.json). */
export function loadVersionIndex(serverId: string = DEFAULT_SERVER): GameVersions {
  return folder.versions(serverId);
}

/** @return A Homecoming version's mids-map.json. */
export function loadMidsMapFile(versionId: string): MidsMap {
  return folder.midsMap(DEFAULT_SERVER, versionId);
}

/** @return Power id by full name (throws when missing). */
export function pid(gd: GameData, name: string): number {
  const power = gd.powerByName.get(name.toLowerCase());
  if (!power) throw new Error(`no power ${name}`);
  return power.id;
}

/** @return PowerSet id by full name (throws when missing). */
export function sid(gd: GameData, name: string): number {
  const powerSet = gd.setByName.get(name.toLowerCase());
  if (!powerSet) throw new Error(`no powerset ${name}`);
  return powerSet.id;
}
