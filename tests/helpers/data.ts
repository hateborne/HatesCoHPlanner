import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GameData, HENCHMEN_FOLDER, INFO_FOLDER, PETS_FOLDER } from '../../src/data/gamedata.ts';
import { DEFAULT_SERVER, serverById } from '../../src/data/servers.ts';
import type { BoostsFile, Core, Power, Powerset } from '../../src/data/types.ts';
import type { GameVersions } from '../../src/data/versions.ts';
import type { MidsMap } from '../../src/io/mids.ts';

const cached = new Map<string, GameData>();

/** @return A server's data folder on disk (public/data, or public/data/<server>/), as the site serves it. */
export function dataDirectory(server: string = DEFAULT_SERVER): string {
  const s = serverById(server);
  if (!s) throw new Error(`no server ${server}`);
  return join(process.cwd(), 'public', s.data);
}

/**
 * Load an exported data set (the same files the site serves), with its pseudo-pet file when
 * there is one (pets/<version>.json beside the version folders), as the site attaches it.
 *
 * @param version Game version id (default: the server's default version, from its latest.json).
 * @param server Game server id (default: Homecoming).
 * @return That version's data (cached per server and version).
 */
export function loadData(version?: string, server: string = DEFAULT_SERVER): GameData {
  const root = dataDirectory(server);
  const id =
    version ??
    (
      JSON.parse(readFileSync(join(root, 'latest.json'), 'utf-8')) as {
        dataVersion: string;
      }
    ).dataVersion;
  const key = `${server}/${id}`;
  const hit = cached.get(key);
  if (hit) return hit;
  const read = <T>(f: string): T => JSON.parse(readFileSync(join(root, id, f), 'utf-8')) as T;
  const gd = new GameData(
    {
      core: read<Core>('core.json'),
      powersets: read<Powerset[]>('powersets.json'),
      powers: read<Power[]>('powers.json'),
      boosts: read<BoostsFile>('boosts.json'),
    },
    server,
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
 * @param server Game server id (default: Homecoming).
 * @return The same data, with the file taken (throws when the file is missing or refused).
 */
export function withHenchmen(gd: GameData, server: string = DEFAULT_SERVER): GameData {
  if (gd.henchmen) return gd;
  const id = gd.core.manifest.dataVersion;
  const raw: unknown = JSON.parse(readFileSync(join(dataDirectory(server), HENCHMEN_FOLDER, `${id}.json`), 'utf-8'));
  if (!gd.setHenchmen(raw)) throw new Error(`henchmen/${id}.json was refused`);
  return gd;
}

/** @return A server's versions.json as the site reads it (default: Homecoming's public/data/versions.json). */
export function loadVersionIndex(server: string = DEFAULT_SERVER): GameVersions {
  return JSON.parse(readFileSync(join(dataDirectory(server), 'versions.json'), 'utf-8')) as GameVersions;
}

/** @return A version's mids-map.json. */
export function loadMidsMapFile(version: string): MidsMap {
  return JSON.parse(readFileSync(join(process.cwd(), 'public', 'data', version, 'mids-map.json'), 'utf-8')) as MidsMap;
}

/** @return Power id by full name (throws when missing). */
export function pid(gd: GameData, name: string): number {
  const power = gd.powerByName.get(name.toLowerCase());
  if (!power) throw new Error(`no power ${name}`);
  return power.id;
}

/** @return Powerset id by full name (throws when missing). */
export function sid(gd: GameData, name: string): number {
  const s = gd.setByName.get(name.toLowerCase());
  if (!s) throw new Error(`no powerset ${name}`);
  return s.id;
}
