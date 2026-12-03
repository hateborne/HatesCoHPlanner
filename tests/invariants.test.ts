/**
 * "Builds never break": published game versions stay byte for byte as published, stable ids stay
 * put, share links made today keep opening cleanly, and every archetype's power sets still level
 * to 50 without a rule broken.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SERVER, SERVERS } from '../src/data/servers.ts';
import type { BoostsFile, Core, Power, PowerSet } from '../src/data/types.ts';
import type { GameVersions } from '../src/data/versions.ts';
import { BuildRules, startingSets } from '../src/engine/rules.ts';
import { checkBuild } from '../src/engine/validate.ts';
import { decodeShare } from '../src/io/share.ts';
import { dataDirectory, loadData } from './helpers/data.ts';
import { RECORDED_LINKS } from './helpers/links.ts';
import { walkTo50 } from './helpers/walk.ts';

const FILES = ['core.json', 'powersets.json', 'powers.json', 'boosts.json'];

// each server keeps its own versions and stable ids (pipeline/ids.json, pipeline/ids-<server>.json)
describe.each(SERVERS.map((s) => [s.label, s] as const))('published game versions: %s', (_, server) => {
  const DATA = dataDirectory(server.id);
  // Reads a file under this server's data folder as text.
  const read = (...p: string[]) => readFileSync(join(DATA, ...p), 'utf-8');
  const versions = JSON.parse(read('versions.json')) as GameVersions;
  const idsFile = server.id === DEFAULT_SERVER ? 'ids.json' : `ids-${server.id}.json`;
  const ids = JSON.parse(readFileSync(join(process.cwd(), 'pipeline', idsFile), 'utf-8')) as Record<
    string,
    Record<string, number>
  >;

  it('has a folder for every listed version, and the default and latest.json name one of them', () => {
    const listed = versions.versions.map((v) => v.id);
    expect(listed).toContain(versions.default);
    expect(listed).toContain((JSON.parse(read('latest.json')) as { dataVersion: string }).dataVersion);
    // a Mids map only where MidsReborn has a database for the server
    const files = server.midsDb ? [...FILES, 'mids-map.json'] : FILES;
    for (const id of listed) for (const f of files) expect(existsSync(join(DATA, id, f)), `${id}/${f}`).toBe(true);
    if (!server.midsDb)
      for (const id of listed) expect(existsSync(join(DATA, id, 'mids-map.json')), `${id}/mids-map.json`).toBe(false);
  });

  it('uses version ids no other server uses (a share code tells its server by its version)', () => {
    for (const other of SERVERS.filter((s) => s.id !== server.id)) {
      const theirs = new Set(
        (
          JSON.parse(readFileSync(join(dataDirectory(other.id), 'versions.json'), 'utf-8')) as GameVersions
        ).versions.map((v) => v.id),
      );
      expect(
        versions.versions.filter((v) => theirs.has(v.id)).map((v) => v.id),
        other.label,
      ).toEqual([]);
    }
  });

  // pipeline/export.py content_hash: sha1 over core.json without its manifest.hash, then the other three files
  it.each(versions.versions)('$id still matches its published hash (version folders are never edited)', (version) => {
    const core = read(version.id, 'core.json');
    const h = createHash('sha1');
    h.update(core.replace(/,"hash":"[0-9a-f]{12}"\}\}\s*$/, '}}'), 'utf8');
    for (const f of FILES.slice(1)) h.update(read(version.id, f), 'utf8');
    const hash = h.digest('hex').slice(0, 12);
    expect(hash).toBe(version.hash);
    expect((JSON.parse(core) as Core).manifest.hash).toBe(version.hash);
  });

  // a renumbered or reused id would no longer match the (unchangeable) folders published with it
  it.each(versions.versions)(`$id agrees with pipeline/${idsFile}`, (version) => {
    const core = JSON.parse(read(version.id, 'core.json')) as Core;
    const boosts = JSON.parse(read(version.id, 'boosts.json')) as BoostsFile;
    const wrong: string[] = [];
    /**
     * Records a mismatch when the ids file has a different id for the name than the published folder.
     *
     * @param table The ids file's table (power, powerset, boostset, archetype or origin).
     * @param name The object's internal name (looked up in lower case).
     * @param id The numeric id the published version's data gives it.
     */
    const check = (table: string, name: string, id: number) => {
      if (ids[table]?.[name.toLowerCase()] !== id)
        wrong.push(`${table} ${name} = ${id}, ${idsFile} ${ids[table]?.[name.toLowerCase()]}`);
    };
    const powers = [
      ...(JSON.parse(read(version.id, 'powers.json')) as Power[]),
      ...boosts.boosts,
      ...boosts.bonusPowers,
    ];
    for (const power of powers) check('power', power.n, power.id);
    for (const powerSet of JSON.parse(read(version.id, 'powersets.json')) as PowerSet[])
      check('powerset', powerSet.n, powerSet.id);
    for (const boostSet of boosts.sets) check('boostset', boostSet.n, boostSet.id);
    for (const at of core.archetypes) check('archetype', at.n, at.id);
    for (const originData of core.origins) check('origin', originData.n, originData.id);
    expect(wrong.slice(0, 10)).toEqual([]);
  });

  it(`never gives two names the same id in pipeline/${idsFile}`, () => {
    for (const [table, m] of Object.entries(ids)) {
      const values = Object.values(m);
      expect(new Set(values).size, table).toBe(values.length);
    }
  });
});

describe('share links made today', () => {
  const gd = loadData();
  it.each(Object.entries(RECORDED_LINKS))('open %s with nothing repaired and no rule broken', async (_, g) => {
    const { build, fixes } = checkBuild(gd, await decodeShare(g.shareCode));
    expect(fixes).toEqual([]);
    expect(build).not.toBeNull();
    const checked = build!;
    expect(gd.archetype(checked.at).n).toBe(g.classKey);
    expect(checked.endLevel).toBe(g.endLevel);
    expect(checked.respecTo).toBe(g.respecTo);
    expect(checked.alignment).toBe(g.alignment ?? 'Hero');
    expect(new BuildRules(gd, checked).issues()).toEqual([]);
  });
});

describe('every power set levels to 50', () => {
  const gd = loadData();
  // every set New Build offers (sets the game hides, such as Wind Control, are not offered),
  // each primary and each secondary at least once, paired in turn
  it.each(gd.core.archetypes.map((a) => [a.dn, a] as const))(
    '%s: picking the first choice at every level breaks no rule',
    (_, at) => {
      const primaries = startingSets(gd, at.cats.pri, at);
      const secondaries = startingSets(gd, at.cats.sec, at);
      const bad: string[] = [];
      for (let k = 0; k < Math.max(primaries.length, secondaries.length); k++) {
        const primary = primaries[k % primaries.length]!;
        const secondary = secondaries[k % secondaries.length]!;
        const build = walkTo50(gd, at.n, primary.id, secondary.id);
        const rules = new BuildRules(gd, build);
        const unplaced = [...new Set(gd.core.schedule.slot)].reduce((n, l) => n + rules.slotsLeft([l]), 0);
        const issues = rules.issues().map((x) => x.message);
        if (issues.length || unplaced)
          bad.push(
            `${primary.n} / ${secondary.n}: ${issues.join('; ')}${unplaced ? ` (${unplaced} slots unplaced)` : ''}`,
          );
      }
      expect(bad).toEqual([]);
    },
    60_000,
  );
});
