/**
 * The Planner API's game data on disk (api/datafolder.ts) and the version index checks it shares
 * with the site (checkVersions).
 */
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DataFolder } from '../api/datafolder.ts';
import { checkVersions } from '../src/data/versions.ts';
import { ImportProblem } from '../src/io/importproblem.ts';

// the checkout's public/, as the site serves it
const SITE_ROOT = join(process.cwd(), 'public');

describe('checkVersions', () => {
  it('keeps well-formed entries and makes each field safe', () => {
    expect(
      checkVersions({
        default: 'b',
        versions: [
          { id: 'a', label: 'A', hash: 'h1' },
          { id: 'b', label: 7, patch: 'p', approx: true },
          { id: '../c' },
          { id: 'd e' },
          null,
          { label: 'no id' },
        ],
      }),
    ).toEqual({
      default: 'b',
      versions: [
        { id: 'a', label: 'A', hash: 'h1' },
        { id: 'b', label: 'b', hash: '', patch: 'p', approx: true },
      ],
    });
  });

  it('falls back to the first version when the default is not listed', () => {
    expect(checkVersions({ default: 'x', versions: [{ id: 'a' }, { id: 'b' }] }).default).toBe('a');
  });

  it('refuses an index that lists no version', () => {
    expect(() => checkVersions({ default: 'a', versions: [] })).toThrow('the game version list is empty');
    expect(() => checkVersions({})).toThrow('the game version list is empty');
  });
});

describe('DataFolder', () => {
  it('reads each server index as the site does', () => {
    const folder = new DataFolder({ siteRoot: SITE_ROOT });
    expect(folder.versions('homecoming').versions.map((v) => v.id)).toContain('i28p4');
    expect(folder.versions('thunderspy').default).toMatch(/^ts/);
  });

  it('refuses a server the site does not carry, in plain words', () => {
    const folder = new DataFolder({ siteRoot: SITE_ROOT });
    expect(() => folder.gameData('rebirth', 'i28p4')).toThrow(ImportProblem);
    expect(() => folder.gameData('rebirth', 'i28p4')).toThrow(/doesn't carry a game server named "rebirth"/);
  });

  it('reads a server id in any case, as the one server', () => {
    const folder = new DataFolder({ siteRoot: SITE_ROOT });
    const gd = folder.gameData('HomeComing', 'i28p4');
    expect(gd.serverId).toBe('homecoming');
    expect(folder.gameData('homecoming', 'i28p4')).toBe(gd);
    expect(folder.versions('THUNDERSPY')).toBe(folder.versions('thunderspy'));
  });

  it('reads a version index again once its file changes', () => {
    const siteRoot = mkdtempSync(join(tmpdir(), 'hcp-datafolder-'));
    try {
      mkdirSync(join(siteRoot, 'data'));
      const file = join(siteRoot, 'data', 'versions.json');
      writeFileSync(file, JSON.stringify({ default: 'i28p3', versions: [{ id: 'i28p3' }] }));
      utimesSync(file, 1_000_000, 1_000_000);
      const folder = new DataFolder({ siteRoot });
      expect(folder.versions('homecoming').default).toBe('i28p3');
      writeFileSync(file, JSON.stringify({ default: 'i28p4', versions: [{ id: 'i28p3' }, { id: 'i28p4' }] }));
      utimesSync(file, 2_000_000, 2_000_000);
      expect(folder.versions('homecoming').default).toBe('i28p4');
    } finally {
      rmSync(siteRoot, { recursive: true, force: true });
    }
  });

  it('refuses a version its server does not list, so an id never becomes a path', () => {
    const folder = new DataFolder({ siteRoot: SITE_ROOT });
    for (const versionId of ['i99p9', '../i28p4', 'ts9-6', 'finder', 'pets', ''])
      expect(() => folder.gameData('homecoming', versionId)).toThrow('homecoming has no game version');
    expect(() => folder.gameData('thunderspy', 'i28p4')).toThrow('thunderspy has no game version');
  });

  it('loads a version with its pseudo-pet and power-info extras files', () => {
    const gd = new DataFolder({ siteRoot: SITE_ROOT }).gameData('homecoming', 'i28p4');
    expect(gd.serverId).toBe('homecoming');
    expect(gd.core.manifest.dataVersion).toBe('i28p4');
    expect(gd.pets).not.toBeNull();
    expect(gd.info).not.toBeNull();
  });

  it('keeps versions loaded up to its limit, the least recently used dropped first', () => {
    const folder = new DataFolder({ siteRoot: SITE_ROOT, keep: 2 });
    const first = folder.gameData('homecoming', 'i28p4');
    const second = folder.gameData('homecoming', 'i28p3');
    expect(folder.gameData('homecoming', 'i28p4')).toBe(first); // used again: now the most recent
    folder.gameData('thunderspy', 'ts9-6'); // drops i28p3, the least recently used
    expect(folder.gameData('homecoming', 'i28p4')).toBe(first);
    expect(folder.gameData('homecoming', 'i28p3')).not.toBe(second);
  });

  it('attaches the real pets file on request', () => {
    const folder = new DataFolder({ siteRoot: SITE_ROOT });
    const gd = folder.withHenchmen(folder.gameData('homecoming', 'i28p4'));
    expect(gd.henchmen).not.toBeNull();
  });
});
