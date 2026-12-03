/**
 * Behaviours added after the adversarial review: the enhancement lock on picks (including powers
 * a pick grants), checking builds from outside the app, game versions in links and saved builds,
 * and the Mids power on/off round trip.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LEGACY_GAME_VERSION, normalizeVersion, resolveVersion, type GameVersions } from '../src/data/versions.ts';
import { capLevel, raiseToCap, swapPick } from '../src/engine/actions.ts';
import { newBuild, type Build } from '../src/engine/build.ts';
import { madeLevel } from '../src/engine/enhance.ts';
import { defaultOn } from '../src/engine/totals.ts';
import { checkBuild } from '../src/engine/validate.ts';
import { exportMbd, importMbd, type MidsMap } from '../src/io/mids.ts';
import { decodeShare, encodeShare } from '../src/io/share.ts';
import { loadData, pid, sid } from './helpers/data.ts';

const gd = loadData();
const P = gd.core.schedule.power;
const VERSION = gd.core.manifest.dataVersion;

/** A Peacebringer with Gleaming Bolt / Incandescence at 1 and Bright Nova at pick 6. */
function peacebringer(): Build {
  const build = newBuild({
    dataVersion: VERSION,
    name: 'Nova',
    at: gd.archetypeByName.get('class_peacebringer')!.id,
    origin: gd.core.origins[0]!.id,
    alignment: 'Hero',
    primary: sid(gd, 'Peacebringer_Offensive.Luminous_Blast'),
    secondary: sid(gd, 'Peacebringer_Defensive.Luminous_Aura'),
    pickCount: P.length,
  });
  build.picks[0] = {
    power: pid(gd, 'Peacebringer_Offensive.Luminous_Blast.Gleaming_Bolt'),
    level: P[0]!,
    slots: [{ level: 0 }],
  };
  build.picks[1] = {
    power: pid(gd, 'Peacebringer_Defensive.Luminous_Aura.Incandescence'),
    level: P[1]!,
    slots: [{ level: 0 }],
  };
  build.picks[5] = {
    power: pid(gd, 'Peacebringer_Offensive.Luminous_Blast.Bright_Nova'),
    level: P[5]!,
    slots: [{ level: P[5]! }],
  };
  return build;
}
// the id of the common IO damage enhancement
const DAMAGE_BOOST = () => pid(gd, 'Boosts.Crafted_Damage.Crafted_Damage');

// the id of the common IO recharge enhancement
const RECHARGE_BOOST = () => pid(gd, 'Boosts.Crafted_Recharge.Crafted_Recharge');
// the id of the Peacebringer's Bright Nova Bolt power
const NOVA_BOLT = () => pid(gd, 'Peacebringer_Offensive.Luminous_Blast.Bright_Nova_Bolt');

describe('swapping a pick that holds enhancements', () => {
  it('keeps what the new power takes and drops the rest (Gleaming Bolt -> Inner Light)', () => {
    const build = peacebringer();
    build.picks[0]!.slots = [
      { level: 0, enh: { boost: DAMAGE_BOOST(), ioLevel: 49 } },
      { level: 2, enh: { boost: RECHARGE_BOOST(), ioLevel: 49 } },
      { level: 4 },
    ];
    const sw = swapPick(gd, build, 0, pid(gd, 'Peacebringer_Offensive.Luminous_Blast.Build_Up'));
    expect(sw.dropped.map((d) => [d.slot, d.enh.boost])).toEqual([[0, DAMAGE_BOOST()]]);
    expect(sw.kept.map((d) => [d.slot, d.enh.boost])).toEqual([[1, RECHARGE_BOOST()]]);
    expect(sw.freed).toEqual([]);
    // every slot stays, the damage one emptied
    expect(sw.build.picks[0]!.slots).toEqual([
      { level: 0 },
      { level: 2, enh: { boost: RECHARGE_BOOST(), ioLevel: 49 } },
      { level: 4 },
    ]);
    expect(build.picks[0]!.slots[0]!.enh).toBeDefined(); // the old build is untouched
  });
  it('frees every bought slot when the new power takes none (Incandescence -> Quantum Acceleration)', () => {
    const build = peacebringer();
    build.picks[1]!.slots = [{ level: 0 }, { level: 6, enh: { boost: RECHARGE_BOOST(), ioLevel: 49 } }, { level: 2 }];
    const sw = swapPick(gd, build, 1, pid(gd, 'Peacebringer_Defensive.Luminous_Aura.Quantum_Boost'));
    expect(sw.build.picks[1]!.slots).toEqual([]);
    expect(sw.freed).toEqual([2, 6]); // lowest first
    expect(sw.dropped).toHaveLength(1);
  });
  it('drops the powers the old one granted, with their slots (Bright Nova -> Bright Nova Bolt)', () => {
    const build = peacebringer();
    build.granted[NOVA_BOLT()] = {
      slots: [{ level: P[5]!, enh: { boost: DAMAGE_BOOST(), ioLevel: 49 } }, { level: 30 }],
    };
    const sw = swapPick(gd, build, 5, pid(gd, 'Peacebringer_Offensive.Luminous_Blast.Radiant_Strike'));
    expect(sw.dropped.map((d) => d.key)).toEqual([`grant:${NOVA_BOLT()}`]);
    expect(sw.freed).toEqual([30]);
    expect(sw.build.granted[NOVA_BOLT()]!.slots).toEqual([]);
    // picking the same power again changes nothing
    const same = swapPick(gd, build, 5, build.picks[5]!.power);
    expect(same.dropped).toEqual([]);
    expect(same.freed).toEqual([]);
  });
});

describe('Build Level or Set Max Level', () => {
  // the id of the Titanium Coating piece A enhancement
  const TC = () => pid(gd, 'Boosts.Crafted_Titanium_Coating_A.Crafted_Titanium_Coating_A');
  // the id of the Steadfast Protection piece A enhancement
  const SP = () => pid(gd, 'Boosts.Crafted_Steadfast_Protection_A.Crafted_Steadfast_Protection_A');
  it('caps a piece at the build level plus 3, or its set top', () => {
    expect(capLevel(gd, gd.power(TC()), 31)).toBe(34); // a level 32 build: Titanium Coating at 35
    expect(capLevel(gd, gd.power(TC()), 49)).toBe(49);
    expect(capLevel(gd, gd.power(SP()), 49)).toBe(29); // Steadfast Protection stops at 30
    expect(
      capLevel(gd, gd.power(pid(gd, 'Boosts.Attuned_Titanium_Coating_A.Attuned_Titanium_Coating_A')), 49),
    ).toBeNull();
  });
  it('caps a common IO at a multiple of 5, the only levels it is made at', () => {
    expect(capLevel(gd, gd.power(DAMAGE_BOOST()), 19)).toBe(19); // a level 20 build: level 23 -> 20
    expect(capLevel(gd, gd.power(DAMAGE_BOOST()), 21)).toBe(24); // a level 22 build: 25
    expect(capLevel(gd, gd.power(DAMAGE_BOOST()), 4)).toBe(9); // below 10: its lowest, 10
    expect(madeLevel(gd, gd.power(DAMAGE_BOOST()), 33)).toBe(29);
    expect(madeLevel(gd, gd.power(TC()), 33)).toBe(33); // a set piece: any level of its set
    const build = peacebringer();
    build.picks[1]!.slots = [{ level: 0, enh: { boost: DAMAGE_BOOST(), ioLevel: 9 } }];
    expect(raiseToCap(gd, { ...build, endLevel: 31 }).picks[1]!.slots[0]!.enh!.ioLevel).toBe(34);
    expect(raiseToCap(gd, { ...build, endLevel: 30 }).picks[1]!.slots[0]!.enh!.ioLevel).toBe(29);
  });
  it('raises pieces to the cap and never lowers one', () => {
    const build = peacebringer();
    build.picks[1]!.slots = [
      { level: 0, enh: { boost: TC(), ioLevel: 24 } },
      { level: 2, enh: { boost: SP(), ioLevel: 29 } },
    ];
    build.granted[NOVA_BOLT()] = { slots: [{ level: P[5]!, enh: { boost: DAMAGE_BOOST(), ioLevel: 49 } }] };
    const up = raiseToCap(gd, { ...build, endLevel: 31 });
    expect(up.picks[1]!.slots.map((s) => s.enh!.ioLevel)).toEqual([34, 29]);
    expect(up.granted[NOVA_BOLT()]!.slots[0]!.enh!.ioLevel).toBe(49); // above a level 32 cap: kept
    expect(build.picks[1]!.slots[0]!.enh!.ioLevel).toBe(24); // the old build is untouched
    const done = raiseToCap(gd, up);
    expect(raiseToCap(gd, done)).toBe(done); // nothing to raise: the same build
  });
});

describe('checking builds from outside the app', () => {
  it('rejects what it cannot repair', () => {
    expect(checkBuild(gd, null).build).toBeNull();
    expect(checkBuild(gd, { ...peacebringer(), at: 999999 }).build).toBeNull();
    expect(checkBuild(gd, { ...peacebringer(), primary: 999999 }).build).toBeNull();
    expect(checkBuild(gd, { ...peacebringer(), origin: 999999 }).build).toBeNull();
  });
  it('repairs unknown powers / enhancements, extra slots and the pick count', () => {
    const build = peacebringer();
    build.endLevel = 49;
    build.picks[2] = { power: 999999, level: P[2]!, slots: [] };
    build.picks[0]!.slots = Array.from({ length: 8 }, (_, i) => ({
      level: i,
      enh: i === 1 ? { boost: 999999 } : undefined,
    }));
    const c = checkBuild(gd, { ...build, picks: [...build.picks, null, null] });
    expect(c.build).not.toBeNull();
    expect(c.build!.picks).toHaveLength(P.length);
    expect(c.build!.picks[2]).toBeNull();
    expect(c.build!.picks[0]!.slots).toHaveLength(6);
    expect(c.build!.picks[0]!.slots[1]!.enh).toBeUndefined();
    expect(c.fixes.length).toBeGreaterThanOrEqual(3);
  });
  it('still refuses a leveling build missing its first pick (only a respec picks pick 1 first)', () => {
    const build = peacebringer();
    build.picks[0] = null;
    expect(checkBuild(gd, build).build).toBeNull();
    expect(checkBuild(gd, { ...build, respecTo: 49 }).build).not.toBeNull();
  });
  it('treats an unfinished build as stopped before its first missing pick', () => {
    const build = peacebringer(); // picks 1, 2 and 6: pick 3 (index 2) is the first missing
    const c = checkBuild(gd, build);
    expect(c.build!.endLevel).toBe(P[2]! - 1);
    expect(checkBuild(gd, { ...build, picks: build.picks.map(() => null) }).build).toBeNull();
  });
  it('ties the checked build to the data it was checked against', () => {
    expect(checkBuild(gd, { ...peacebringer(), dataVersion: '20261017-f94d0e09' }).build!.dataVersion).toBe(VERSION);
  });
  it("drops an enhancement value that isn't a whole number, and keeps whole numbers for the rules to flag", () => {
    const build = peacebringer();
    build.picks[0]!.slots = [
      { level: 0, enh: { boost: DAMAGE_BOOST(), ioLevel: 2.5, boosters: '5' as unknown as number } },
      { level: 2, enh: { boost: DAMAGE_BOOST(), ioLevel: 49, boosters: 9 } },
    ];
    const c = checkBuild(gd, build);
    expect(c.build!.picks[0]!.slots.map((s) => s.enh)).toEqual([
      { boost: DAMAGE_BOOST() },
      { boost: DAMAGE_BOOST(), ioLevel: 49, boosters: 9 },
    ]);
    expect(c.fixes.filter((f) => f.includes('dropped a bad enhancement'))).toHaveLength(2);
  });
});

describe('game versions', () => {
  const vs: GameVersions = { default: 'i28p4', versions: [{ id: 'i28p4', label: 'Issue 28, Page 4', hash: 'x' }] };
  it('maps builds from before versions existed to Issue 28, Page 4', () => {
    expect(LEGACY_GAME_VERSION).toBe('i28p4');
    expect(normalizeVersion(undefined)).toBe('i28p4');
    expect(normalizeVersion('20261017-f94d0e09')).toBe('i28p4');
    expect(normalizeVersion('i29p1')).toBe('i29p1');
  });
  it('opens a build on its own version, else the default with a note', () => {
    expect(resolveVersion(vs, 'i28p4')).toEqual({ version: vs.versions[0] });
    expect(resolveVersion(vs, undefined)).toEqual({ version: vs.versions[0] });
    expect(resolveVersion(vs, 'i99p9')).toEqual({ version: vs.versions[0], missing: 'i99p9' });
  });
  it('carries the version in share links; links made before that open as Issue 28, Page 4', async () => {
    const build = { ...peacebringer(), dataVersion: 'i29p1' };
    expect((await decodeShare(await encodeShare(build))).dataVersion).toBe('i29p1');
    // the user's Blaster link, made before links carried a version
    const OLD =
      'eJwdzMtOwkAAQNE71BmeIowUCgq0WCwVW-y6nX_T-Ds-EhUXJkYTF8b_MUaJojI5yV1eIQTSBe_egGKtRVT63mSlRbT1ucmHFpF61yI6L4ClESiBokKFGjXOCgfujERJGjRo0iTjxpRRZVq08FmQcWuqqCo-AQGLf9emjqrTocM-I0acFtvwm-_AW9jGaaPRvIa7sM5dlEuXLh4eIT95D6dHSMyF6aP6DBjYjc9LuAdf-RA1JCSyYi7NmNKYgOd0gppwYCVkPKVT5JRDK-ExnSFnxBxZD-kcOefYSrgyKazyE-APA8cpuQ';
    expect((await decodeShare(OLD)).dataVersion).toBe(LEGACY_GAME_VERSION);
    expect((await decodeShare(OLD)).respecTo).toBeUndefined(); // a link from before build types: leveling
  });
  it('keeps a stop level and no build type through a leveling link', async () => {
    const build = { ...peacebringer(), endLevel: 19 };
    const back = await decodeShare(await encodeShare(build));
    expect([back.endLevel, back.respecTo, back.dataVersion]).toEqual([19, undefined, VERSION]);
  });
});

describe('Mids power on/off', () => {
  const map = JSON.parse(
    readFileSync(join(process.cwd(), 'public', 'data', VERSION, 'mids-map.json'), 'utf-8'),
  ) as MidsMap;
  it('round-trips switched-off powers and leaves defaults alone', () => {
    const build = peacebringer();
    build.endLevel = 49;
    const toggle = pid(gd, 'Peacebringer_Defensive.Luminous_Aura.Incandescence');
    expect(defaultOn(gd.power(toggle))).toBe(true);
    build.picks[1]!.on = false;
    const back = importMbd(gd, map, exportMbd(gd, map, build).mbd).build;
    expect(back.picks[1]!.on).toBe(false);
    expect(back.picks[0]!.on).toBeUndefined(); // still the default, not written as an override
  });
  it('exports a toggle left at its default (on) as included, not switched off', () => {
    const build = peacebringer();
    build.endLevel = 49;
    const { mbd } = exportMbd(gd, map, build);
    const row = mbd.PowerEntries.find((p) => /incandescence$/i.test(p.PowerName));
    expect(row).toBeDefined();
    expect(row!.StatInclude).toBe(true);
  });
});
