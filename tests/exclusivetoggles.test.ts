/**
 * Which powers the totals count by default: of toggles that switch each other off in the game
 * (character_ShutOffAllTogglePowersInSameGroup: a shared GroupMembership), only the earliest
 * picked; and no emergency toggle (untouchable, intangible or self-only while it runs).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { newBuild, type Build } from '../src/engine/build.ts';
import { BuildRules } from '../src/engine/rules.ts';
import { computeTotals, defaultsOf, exclusiveGroups, isEmergencyToggle } from '../src/engine/totals.ts';
import { exportMbd, importMbd, type MidsMap } from '../src/io/mids.ts';
import { loadData, pid, sid } from './helpers/data.ts';

const gd = loadData();
const P = gd.core.schedule.power;
const map = JSON.parse(
  readFileSync(join(process.cwd(), 'public', 'data', gd.core.manifest.dataVersion, 'mids-map.json'), 'utf-8'),
) as MidsMap;

/** A new level-50 build. */
function makeBuild(classKey: string, primary: string, secondary: string): Build {
  return newBuild({
    dataVersion: gd.core.manifest.dataVersion,
    at: gd.archetypeByName.get(classKey)!.id,
    origin: gd.core.origins[0]!.id,
    alignment: 'Hero',
    primary: sid(gd, primary),
    secondary: sid(gd, secondary),
    pickCount: P.length,
  });
}
/**
 * Put a power in pick i with one empty slot.
 *
 * @param build Build to change.
 * @param i Pick index.
 * @param power Full name of the power.
 */
const put = (build: Build, i: number, power: string) => {
  build.picks[i] = { power: pid(gd, power), level: P[i]!, slots: [{ level: P[i]! }] };
};
const NOVA = 'Warshade_Offensive.Umbral_Blast.Dark_Nova';
const DWARF = 'Warshade_Defensive.Umbral_Aura.Black_Dwarf';
// a new Umbral Blast / Umbral Aura Warshade build
const warshade = () => makeBuild('class_warshade', 'Warshade_Offensive.Umbral_Blast', 'Warshade_Defensive.Umbral_Aura');
// which toggles count by default for a build, by entry key
const defaults = (build: Build) => defaultsOf(gd, new BuildRules(gd, build).entries());
// the entry key of the pick holding a power
const keyOf = (build: Build, power: string) => `pick:${build.picks.findIndex((p) => p?.power === pid(gd, power))}`;
// the names of the sources the totals count on a line
const counted = (build: Build, key: string) =>
  computeTotals(gd, new BuildRules(gd, build), build)
    .lines.get(key)
    ?.sources.map((s) => s.name) ?? [];

describe('toggles that switch each other off', () => {
  it('groups the Kheldian forms, and counts only the earliest picked', () => {
    const build = warshade();
    put(build, 5, NOVA);
    put(build, 10, DWARF);
    const groups = exclusiveGroups(new BuildRules(gd, build).entries()).map((g) => g.map((e) => e.power.n));
    expect(groups).toContainEqual([NOVA, DWARF]);
    const d = defaults(build);
    expect(d.get(keyOf(build, NOVA))).toBe(true);
    expect(d.get(keyOf(build, DWARF))).toBe(false);
    expect(counted(build, 'hp')).not.toContain('Black Dwarf');
  });

  it('keeps whichever form was picked first on', () => {
    const build = warshade();
    put(build, 5, DWARF);
    put(build, 10, NOVA);
    const d = defaults(build);
    expect(d.get(keyOf(build, DWARF))).toBe(true);
    expect(d.get(keyOf(build, NOVA))).toBe(false);
  });
});

describe('emergency toggles', () => {
  it('finds the untouchable, intangible and self-only toggles from their effects', () => {
    // whether the power is an emergency toggle
    const is = (fullName: string) => isEmergencyToggle(gd, gd.power(pid(gd, fullName)));
    for (const fullName of [
      'Tanker_Defense.Ice_Armor.Hibernate',
      'Pool.Invisibility.Phase_Shift',
      'Defender_Buff.Force_Field.Personal_Force_Field',
      'Warshade_Defensive.Umbral_Aura.Nebulous_Form',
    ])
      expect(is(fullName), fullName).toBe(true);
    for (const fullName of [
      'Tanker_Defense.Invulnerability.Temp_Invulnerability',
      'Pool.Fighting.Weave',
      'Pool.Leaping.Combat_Jumping',
      NOVA,
    ])
      expect(is(fullName), fullName).toBe(false);
  });

  it('leaves them out of the totals until switched on', () => {
    const build = makeBuild('class_tanker', 'Tanker_Defense.Ice_Armor', 'Tanker_Melee.Super_Strength');
    put(build, 3, 'Tanker_Defense.Ice_Armor.Hibernate');
    expect(defaults(build).get('pick:3')).toBe(false);
    expect(counted(build, 'regen')).not.toContain('Icy Bastion');
    build.picks[3]!.on = true;
    expect(counted(build, 'regen')).toContain('Icy Bastion');
  });
});

describe('Mids files', () => {
  it('keeps only the earliest form Mids counts (Mids counts every toggle)', () => {
    const build = warshade();
    put(build, 5, NOVA);
    put(build, 10, DWARF);
    const { mbd } = exportMbd(gd, map, build);
    for (const midsPower of mbd.PowerEntries) if (midsPower.PowerName) midsPower.StatInclude = true;
    const back = importMbd(gd, map, mbd).build;
    const d = defaults(back);
    // whether the imported build counts the power: its own switch, else the default
    const on = (power: string) => back.picks.find((p) => p?.power === pid(gd, power))?.on ?? d.get(keyOf(back, power));
    expect(on(NOVA)).toBe(true);
    expect(on(DWARF)).toBe(false);
  });

  it('keeps a later form Mids counts when the earlier one is off', () => {
    const build = warshade();
    put(build, 5, NOVA);
    put(build, 10, DWARF);
    const { mbd } = exportMbd(gd, map, build);
    for (const midsPower of mbd.PowerEntries) {
      if (midsPower.PowerName.endsWith('Dark_Nova')) midsPower.StatInclude = false;
      if (midsPower.PowerName.endsWith('Black_Dwarf')) midsPower.StatInclude = true;
    }
    const back = importMbd(gd, map, mbd).build;
    expect(back.picks[5]?.on).toBe(false);
    expect(back.picks[10]?.on).toBe(true);
  });

  it('round-trips the defaults unchanged', () => {
    const build = warshade();
    put(build, 5, NOVA);
    put(build, 10, DWARF);
    const back = importMbd(gd, map, exportMbd(gd, map, build).mbd).build;
    expect(back.picks[5]?.on).toBeUndefined();
    expect(back.picks[10]?.on).toBeUndefined();
  });
});
