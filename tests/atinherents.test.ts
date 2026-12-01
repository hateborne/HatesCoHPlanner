/**
 * Each archetype's inherent (Defiance, Fury, Assassination, ...): listed once in the overview's
 * Inherent section, always counted in the totals, and never stored in a build or its link.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { GameData } from '../src/data/gamedata.ts';
import { newBuild, type Build } from '../src/engine/build.ts';
import { BuildRules, isArchetypeInherent, startingSets } from '../src/engine/rules.ts';
import { computeTotals } from '../src/engine/totals.ts';
import { checkBuild } from '../src/engine/validate.ts';
import { exportMbd, importMbd, type MidsMap } from '../src/io/mids.ts';
import { decodeShare, encodeShare } from '../src/io/share.ts';
import { loadData, pid } from './helpers/data.ts';

const gd = loadData();

/** A new build of an archetype with its first starting sets and their first level 1 powers. */
function makeBuild(data: GameData, classKey: string): Build {
  const at = data.archetypeByName.get(classKey.toLowerCase())!;
  const primary = startingSets(data, at.cats.pri, at)[0]!;
  const secondary = startingSets(data, at.cats.sec, at)[0]!;
  const build = newBuild({
    dataVersion: data.core.manifest.dataVersion,
    at: at.id,
    origin: data.core.origins[0]!.id,
    alignment: 'Hero',
    primary: primary.id,
    secondary: secondary.id,
    pickCount: data.core.schedule.power.length,
  });
  build.picks[0] = { power: primary.p[primary.av.indexOf(0)]!, level: 0, slots: [{ level: 0 }] };
  build.picks[1] = { power: secondary.p[secondary.av.indexOf(0)]!, level: 0, slots: [{ level: 0 }] };
  return build;
}

/** @return The names the Inherent section lists for the archetype's own inherent. */
const shown = (data: GameData, build: Build) => {
  const rules = new BuildRules(data, build);
  const keys = rules.inherentShown();
  return rules
    .entries()
    .filter((e) => keys.has(e.key))
    .map((e) => e.power.dn);
};

describe('archetype inherents', () => {
  it('lists one inherent per Homecoming archetype', () => {
    const want: Record<string, string> = {
      Class_Blaster: 'Defiance',
      Class_Brute: 'Fury',
      Class_Controller: 'Containment',
      Class_Corruptor: 'Scourge',
      Class_Defender: 'Vigilance',
      Class_Dominator: 'Domination',
      Class_Mastermind: 'Supremacy',
      Class_Scrapper: 'Critical Hit',
      Class_Sentinel: 'Opportunity',
      Class_Stalker: 'Assassination',
      Class_Tanker: 'Gauntlet',
      Class_Arachnos_Soldier: 'Conditioning',
      Class_Arachnos_Widow: 'Conditioning',
      Class_Peacebringer: 'Cosmic Balance',
      Class_Warshade: 'Dark Sustenance',
    };
    for (const at of gd.core.archetypes) expect([at.n, shown(gd, makeBuild(gd, at.n))]).toEqual([at.n, [want[at.n]]]);
  });

  it('lists one inherent per Thunderspy archetype', () => {
    const thunderspyGd = loadData(undefined, 'thunderspy');
    for (const at of thunderspyGd.core.archetypes)
      expect([at.n, shown(thunderspyGd, makeBuild(thunderspyGd, at.n)).length]).toEqual([at.n, 1]);
  });

  it('counts the inherent whatever switch an older link stores, and leaves the switch out of new links', async () => {
    const build = makeBuild(gd, 'Class_Brute');
    const fury = pid(gd, 'Inherent.Inherent.Rage');
    expect(isArchetypeInherent(gd, gd.archetype(build.at), gd.power(fury))).toBe(true);
    const plain = await encodeShare(build);
    // an older link may carry a switch for it (a Mids import's StatInclude)
    build.granted[fury] = { slots: [], on: false };
    const shareCode = await encodeShare(build);
    expect(shareCode).not.toBe(plain);
    // it still decodes as it did
    const raw = await decodeShare(shareCode);
    expect(raw.granted[fury]?.on).toBe(false);
    // counted all the same: the same totals as with no switch stored
    const lines = (given: Build) => JSON.stringify([...computeTotals(gd, new BuildRules(gd, given), given).lines]);
    expect(new BuildRules(gd, raw).entries().find((x) => x.key === `grant:${fury}`)?.on).toBe(true);
    expect(lines(raw)).toBe(lines(makeBuild(gd, 'Class_Brute')));
    // opened, it is the same build less the switch, and shares as the plain code
    const opened = checkBuild(gd, raw).build!;
    const plainOpened = checkBuild(gd, await decodeShare(plain)).build!;
    expect(opened.granted[fury]?.on).toBeUndefined();
    expect(await encodeShare(opened)).toBe(await encodeShare(plainOpened));
    expect(lines(opened)).toBe(lines(plainOpened));
  });

  it('keeps the switch of a granted power that is not the inherent', async () => {
    const build = makeBuild(gd, 'Class_Brute');
    const sprint = pid(gd, 'Inherent.Inherent.Sprint');
    build.granted[sprint] = { slots: [], on: true };
    expect(checkBuild(gd, await decodeShare(await encodeShare(build))).build!.granted[sprint]?.on).toBe(true);
  });

  it('leaves a new build and its link as they were', async () => {
    const build = makeBuild(gd, 'Class_Stalker');
    const before = JSON.stringify(build);
    new BuildRules(gd, build).entries();
    expect(JSON.stringify(build)).toBe(before);
    expect(Object.keys(build.granted)).toEqual([]);
    expect(await encodeShare(await decodeShare(await encodeShare(build)))).toBe(await encodeShare(build));
  });

  it('stores no switch from a Mids import and exports the inherent as counted', () => {
    const map = JSON.parse(
      readFileSync(join(process.cwd(), 'public', 'data', gd.core.manifest.dataVersion, 'mids-map.json'), 'utf-8'),
    ) as MidsMap;
    const build = makeBuild(gd, 'Class_Blaster');
    const defiance = pid(gd, 'Inherent.Inherent.Defiance');
    const { mbd } = exportMbd(gd, map, build);
    const row = mbd.PowerEntries.find((p) => /\.Defiance$/i.test(p.PowerName));
    expect(row?.StatInclude).toBe(true);
    row!.StatInclude = false;
    const back = importMbd(gd, map, mbd);
    expect(back.build.granted[defiance]?.on).toBeUndefined();
  });
});
