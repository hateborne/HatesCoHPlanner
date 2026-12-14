/**
 * The Planner API's openShareCode: a share code opens exactly as the site opens its link, and a code
 * with no power picked yet opens at the start of leveling.
 */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DataFolder } from '../api/datafolder.ts';
import { openShareCode } from '../api/openbuild.ts';
import { newBuild, type Build } from '../src/engine/build.ts';
import { continueTarget } from '../src/engine/levelup.ts';
import { levelSteps } from '../src/engine/schedule.ts';
import { ImportProblem } from '../src/io/importproblem.ts';
import { decodeShare, encodeShare } from '../src/io/share.ts';
import { buildDigest, readCorpus, type LinkVariant } from './helpers/corpus.ts';
import { sid } from './helpers/data.ts';

const folder = new DataFolder({ siteRoot: join(process.cwd(), 'public') });
const links = readCorpus<LinkVariant>('links.json');

/** @return The newest recorded link of the first build on record for a corpus key ("homecoming/i28p4"). */
function firstLink(key: string): string {
  const variants = Object.values(links[key]!)[0]!;
  return variants[variants.length - 1]!.link;
}

/**
 * A Radiation Melee / Fiery Aura Brute with no power picked yet: what a new build is before its
 * first step.
 *
 * @param respecTo The level a respec stops at, if it is one.
 * @return The build.
 */
function freshBrute(respecTo?: number): Build {
  const gd = folder.gameData('homecoming', 'i28p4');
  return newBuild({
    dataVersion: 'i28p4',
    name: 'Fresh',
    at: gd.archetypeByName.get('class_brute')!.id,
    origin: gd.core.origins[0]!.id,
    alignment: 'Villain',
    primary: sid(gd, 'Brute_Melee.Radiation_Melee'),
    secondary: sid(gd, 'Brute_Defense.Fiery_Aura'),
    pickCount: gd.core.schedule.power.length,
    ...(respecTo !== undefined ? { respecTo } : {}),
  });
}

describe('openShareCode', () => {
  it('opens every recorded link as the build its release held', async () => {
    const changed: string[] = [];
    for (const [key, builds] of Object.entries(links)) {
      const serverId = key.split('/')[0]!;
      for (const [name, variants] of Object.entries(builds)) {
        for (const variant of variants) {
          const opened = await openShareCode(folder, serverId, variant.link);
          if (buildDigest(opened.build) !== variant.opens) changed.push(`${key} ${name} (${variant.tags.join(', ')})`);
        }
      }
    }
    expect(changed, 'these links open as other builds through the API').toEqual([]);
  }, 120_000);

  it("refuses a code made on another server's data", async () => {
    const problem = await openShareCode(folder, 'homecoming', firstLink('thunderspy/ts9-6')).catch((e: unknown) => e);
    expect(problem).toBeInstanceOf(ImportProblem);
    expect((problem as ImportProblem).reason).toBe(
      "the build was made on Thunderspy's game data, but the request names Homecoming",
    );
    expect((problem as ImportProblem).fix).toBe('Send it with the server "thunderspy".');
  });

  it('reads the server in any case', async () => {
    const link = firstLink('thunderspy/ts9-6');
    const opened = await openShareCode(folder, 'Thunderspy', link);
    expect(opened.build.server).toBe('thunderspy');
    expect(buildDigest(opened.build)).toBe(buildDigest((await openShareCode(folder, 'thunderspy', link)).build));
  });

  it("refuses a server the site doesn't carry, and a damaged code, in the planner's words", async () => {
    await expect(openShareCode(folder, 'rebirth', firstLink('homecoming/i28p4'))).rejects.toThrow(ImportProblem);
    await expect(openShareCode(folder, 'homecoming', 'eJwd0UtPE2EYBeBzvplvh')).rejects.toThrow(
      'the share link is damaged or cut short',
    );
  });

  it('opens a code with no power picked yet at the first step of leveling', async () => {
    const opened = await openShareCode(folder, 'homecoming', await encodeShare(freshBrute()));
    expect(opened.build.picks.every((p) => p === null)).toBe(true);
    expect(opened.build.name).toBe('Fresh');
    expect(opened.build.alignment).toBe('Villain');
    expect(opened.build.endLevel).toBeUndefined();
    const next = continueTarget(opened.gd, opened.build, levelSteps(opened.gd.core));
    expect(next?.step).toBe(0);
    expect(next?.flow).toBeUndefined();
  });

  it('keeps what checkBuild keeps of a code with no power picked yet', async () => {
    const build = freshBrute();
    build.exemplar = 19;
    build.petOn = { 'Pets.Test.Power': false };
    const opened = await openShareCode(folder, 'homecoming', await encodeShare(build));
    expect(opened.build.exemplar).toBe(19);
    expect(opened.build.petOn).toEqual({ 'Pets.Test.Power': false });
  });

  // to 50, the respec has no stop level and is made again like a new build; short of 50 checkBuild keeps it
  it.each([49, 29])('keeps the level a respec with no power picked yet stops at (%i)', async (respecTo) => {
    const opened = await openShareCode(folder, 'homecoming', await encodeShare(freshBrute(respecTo)));
    expect(opened.build.respecTo).toBe(respecTo);
    const next = continueTarget(opened.gd, opened.build, levelSteps(opened.gd.core));
    expect(next?.flow).toBeDefined();
    expect(next?.step).toBe(0);
  });

  it('opens a code for a version the site lacks on the default version, with the note', async () => {
    const build = await decodeShare(firstLink('homecoming/i28p4'));
    build.dataVersion = 'i28p1';
    const opened = await openShareCode(folder, 'homecoming', await encodeShare(build));
    expect(opened.version.id).toBe(folder.versions('homecoming').default);
    expect(opened.note).toMatch(/Issue 28, Page 1, which the planner no longer has/);
  });
});
