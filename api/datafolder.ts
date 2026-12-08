/**
 * Game data read from disk, for the Planner API and the tests: the same files the site serves, read
 * from the folder that holds its `data/` (public/ in a checkout, the built site on the server).
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { GameData, HENCHMEN_FOLDER, INFO_FOLDER, PETS_FOLDER } from '../src/data/gamedata.ts';
import { SERVERS, type GameServer } from '../src/data/servers.ts';
import type { BoostsFile, Core, Power, PowerSet } from '../src/data/types.ts';
import { checkVersions, type GameVersions } from '../src/data/versions.ts';
import type { MidsMap } from '../src/io/mids.ts';
import { unknownServerField } from './problems.ts';

/** How a DataFolder is set up. */
export interface DataFolderOptions {
  siteRoot: string; // the folder holding the site's data/ (public/, or the built site)
  keep?: number; // how many game versions stay loaded, least recently used dropped first (default: all)
}

/**
 * One site's game data on disk, loaded on demand and cached.
 *
 * Every server and version id is checked against the server list and the server's own
 * versions.json before any file is read, so an id from outside never becomes a path. A server's
 * versions.json is read again when it changes on disk (a deploy adds a version); a version's own
 * files never change once published, so its loaded data stays.
 */
export class DataFolder {
  private readonly siteRoot: string; // the folder holding the site's data/
  private readonly keep: number; // most game versions kept loaded
  private readonly loaded = new Map<string, GameData>(); // by "<server>/<version>", least recently used first
  private readonly indexes = new Map<string, { index: GameVersions; changed: number }>(); // each server's checked versions.json, with its file's time

  /** @param options Where the site's files are, and how many versions to keep loaded. */
  constructor(options: DataFolderOptions) {
    this.siteRoot = options.siteRoot;
    this.keep = options.keep ?? Infinity;
  }

  /**
   * A server the site carries, its id written in any case (like a link's address).
   *
   * @param serverId The server's id.
   * @return The server.
   * @raise ImportProblem when the site doesn't carry it.
   */
  server(serverId: string): GameServer {
    const wanted = serverId.toLowerCase();
    const server = SERVERS.find((s) => s.id.toLowerCase() === wanted);
    if (!server) throw unknownServerField(serverId);
    return server;
  }

  /** @return A server's data folder on disk (data/, or data/<server>/). */
  directory(serverId: string): string {
    return join(this.siteRoot, this.server(serverId).data);
  }

  /**
   * A server's version index, as the site reads it (checkVersions).
   *
   * @param serverId The server's id.
   * @return The index (cached until its file changes).
   */
  versions(serverId: string): GameVersions {
    const id = this.server(serverId).id;
    const path = join(this.directory(id), 'versions.json');
    const changed = statSync(path).mtimeMs;
    const hit = this.indexes.get(id);
    if (hit && hit.changed === changed) return hit.index;
    const index = checkVersions(this.readJson(path));
    this.indexes.set(id, { index, changed });
    return index;
  }

  /**
   * One game version's data, with its pseudo-pet and power-info extras files when it has them, as
   * the site attaches them.
   *
   * @param serverId The server's id.
   * @param versionId A version id its versions.json lists.
   * @return The version's data (cached; past `keep`, the least recently used is dropped).
   * @raise Error when the server's index doesn't list the version.
   */
  gameData(serverId: string, versionId: string): GameData {
    const id = this.server(serverId).id;
    const key = `${id}/${versionId}`;
    const hit = this.loaded.get(key);
    if (hit) {
      // used again: it moves to the end, the most recently used
      this.loaded.delete(key);
      this.loaded.set(key, hit);
      return hit;
    }
    const root = this.versionRoot(id, versionId);
    // a version folder's JSON file, parsed
    const read = <T>(name: string): T => this.readJson(join(root, versionId, name)) as T;
    const gd = new GameData(
      {
        core: read<Core>('core.json'),
        powerSets: read<PowerSet[]>('powersets.json'),
        powers: read<Power[]>('powers.json'),
        boosts: read<BoostsFile>('boosts.json'),
      },
      id,
    );
    const pets = join(root, PETS_FOLDER, `${versionId}.json`);
    if (existsSync(pets)) gd.setPets(this.readJson(pets));
    const info = join(root, INFO_FOLDER, `${versionId}.json`);
    if (existsSync(info)) gd.setInfo(this.readJson(info), versionId);
    this.loaded.set(key, gd);
    while (this.loaded.size > this.keep) this.loaded.delete(this.loaded.keys().next().value!);
    return gd;
  }

  /**
   * Attach a version's real pets file (henchmen/<version>.json), as the site does once a build asks
   * for it (GameData.requestHenchmen).
   *
   * @param gd The version's data (gameData).
   * @return The same data, with the file taken.
   * @raise Error when the file is missing or refused.
   */
  withHenchmen(gd: GameData): GameData {
    if (gd.henchmen) return gd;
    const versionId = gd.core.manifest.dataVersion;
    const root = this.versionRoot(gd.serverId, versionId);
    if (!gd.setHenchmen(this.readJson(join(root, HENCHMEN_FOLDER, `${versionId}.json`))))
      throw new Error(`henchmen/${versionId}.json was refused`);
    return gd;
  }

  /**
   * A version's mids-map.json.
   *
   * @param serverId The server's id.
   * @param versionId A version id its versions.json lists.
   * @return The map.
   */
  midsMap(serverId: string, versionId: string): MidsMap {
    return this.readJson(join(this.versionRoot(serverId, versionId), versionId, 'mids-map.json')) as MidsMap;
  }

  /**
   * The data folder of a version its server lists.
   *
   * @param serverId The server's id.
   * @param versionId The version's id.
   * @return The server's data folder.
   * @raise Error when the server's index doesn't list the version.
   */
  private versionRoot(serverId: string, versionId: string): string {
    const id = this.server(serverId).id;
    if (!this.versions(id).versions.some((v) => v.id === versionId))
      throw new Error(`${id} has no game version ${versionId}`);
    return this.directory(id);
  }

  /** @return A JSON file's contents, parsed. */
  private readJson(path: string): unknown {
    return JSON.parse(readFileSync(path, 'utf-8'));
  }
}
