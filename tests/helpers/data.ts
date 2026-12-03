import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GameData, HENCHMEN_FOLDER, INFO_FOLDER, PETS_FOLDER } from '../../src/data/gamedata.ts';
import { DEFAULT_SERVER, serverById } from '../../src/data/servers.ts';
import type { BoostsFile, Core, Power, PowerSet } from '../../src/data/types.ts';
import type { GameVersions } from '../../src/data/versions.ts';
import type { MidsMap } from '../../src/io/mids.ts';

const cached = new Map<string, GameData>();

/** @return A server's data folder on disk (public/data, or public/data/<server>/), as the site serves it. */
export function dataDirectory(serverId: string = DEFAULT_SERVER): string {
  const server = serverById(serverId);
  if (!server) throw new Error(`no server ${serverId}`);
  return join(process.cwd(), 'public', server.data);
}

/**
 * Load an exported data set (the same files the site serves), with its pseudo-pet file when
 * there is one (pets/<version>.json beside the version folders), as the site attaches it.
 *
 * @param versionId Game version id (default: the server's default version, from its latest.json).
 * @param serverId Game server id (default: Homecoming).
 * @return That version's data (cached per server and version).
 */
export function loadData(versionId?: string, serverId: string = DEFAULT_SERVER): GameData {
  const root = dataDirectory(serverId);
  const id =
    versionId ??
    (
      JSON.parse(readFileSync(join(root, 'latest.json'), 'utf-8')) as {
        dataVersion: string;
      }
    ).dataVersion;
  const key = `${serverId}/${id}`;
  const hit = cached.get(key);
  if (hit) return hit;
  // a version folder's JSON file, parsed
  const read = <T>(f: string): T => JSON.parse(readFileSync(join(root, id, f), 'utf-8')) as T;
  const gd = new GameData(
    {
      core: read<Core>('core.json'),
      powerSets: read<PowerSet[]>('powersets.json'),
      powers: read<Power[]>('powers.json'),
      boosts: read<BoostsFile>('boosts.json'),
    },
    serverId,
  );
  const pets = join(root, PETS_FOLDER, `${id}.json`);
  if (existsSync(pets)) gd.setPets(JSON.parse(readFileSync(pets, 'utf-8')));
  const info = join(root, INFO_FOLDER, `${id}.json`);
  if (existsSync(info)) gd.setInfo(JSON.parse(readFileSync(info, 'utf-8')), id);
  cached.set(key, gd);
  return gd;
}

/**
 * Attach a version's real pets file (henchmen/<version>.json) to its data, as the site does once a
 * build asks for it (GameData.requestHenchmen).
 *
 * @param gd The version's data (loadData).
 * @param serverId Game server id (default: Homecoming).
 * @return The same data, with the file taken (throws when the file is missing or refused).
 */
export function withHenchmen(gd: GameData, serverId: string = DEFAULT_SERVER): GameData {
  if (gd.henchmen) return gd;
  const id = gd.core.manifest.dataVersion;
  const raw: unknown = JSON.parse(readFileSync(join(dataDirectory(serverId), HENCHMEN_FOLDER, `${id}.json`), 'utf-8'));
  if (!gd.setHenchmen(raw)) throw new Error(`henchmen/${id}.json was refused`);
  return gd;
}

/** @return A server's versions.json as the site reads it (default: Homecoming's public/data/versions.json). */
export function loadVersionIndex(serverId: string = DEFAULT_SERVER): GameVersions {
  return JSON.parse(readFileSync(join(dataDirectory(serverId), 'versions.json'), 'utf-8')) as GameVersions;
}

/** @return A version's mids-map.json. */
export function loadMidsMapFile(versionId: string): MidsMap {
  return JSON.parse(
    readFileSync(join(process.cwd(), 'public', 'data', versionId, 'mids-map.json'), 'utf-8'),
  ) as MidsMap;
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
