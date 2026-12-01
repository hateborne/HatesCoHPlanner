/**
 * Arachnos Soldier and Widow branches: their level 24 (SpecializeAt 23) checked against the
 * character's level, the respec their training to 24 forces (LevelUpRespecs, which makes New Build
 * plan them as Respec builds), the other branch hidden once one is chosen, and a power offered
 * again with its pool.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { setPick } from '../src/engine/actions.ts';
import { newBuild, type Build } from '../src/engine/build.ts';
import { checkBuild } from '../src/engine/validate.ts';
import { BuildRules, levelUpRespec, respecOnlyNote, startingSets } from '../src/engine/rules.ts';
import { levelSteps } from '../src/engine/schedule.ts';
import { currentPick, useStore } from '../src/state/store.ts';
import { loadData, loadVersionIndex, pid } from './helpers/data.ts';

const gd = loadData();
const steps = levelSteps(gd.core);
const AT24 = 23; // 0-based level 24
// the first pick at a level (0-based)
const pickAt = (level: number) => gd.core.schedule.power.findIndex((lv) => lv >= level);
const CHANNELGUN = 'Arachnos_Soldiers.Crab_Spider_Soldier.Channelgun';

/** @return A new Arachnos build on its trunk sets; a Respec build when `respecTo` is given (0-based). */
function arachnos(classKey: string, respecTo?: number): Build {
  const at = gd.archetypeByName.get(classKey)!;
  return newBuild({
    name: 'Arachnos',
    at: at.id,
    origin: gd.core.origins[0]!.id,
    alignment: 'Villain',
    primary: startingSets(gd, at.cats.pri, at)[0]!.id,
    secondary: startingSets(gd, at.cats.sec, at)[0]!.id,
    dataVersion: gd.core.manifest.dataVersion,
    pickCount: gd.core.schedule.power.length,
    server: gd.serverId,
    respecTo,
  });
}

/**
 * A power's option (its state and reason) at a pick of a build.
 *
 * @param build The build to read.
 * @param power The power's internal name.
 * @param pickIndex The pick the power would be taken at.
 * @return The power option.
 */
const state = (build: Build, power: string, pickIndex: number) =>
  new BuildRules(gd, build).powerOption(pid(gd, power), pickIndex);
// The internal names of the power sets offered at a pick.
const listed = (rules: BuildRules, pickIndex: number) => rules.setOptions(pickIndex).map((o) => o.powerSet.n);
// a build that has trained to 24: it holds the level-24 pick (a trunk power)
const trained = (build: Build) =>
  setPick(gd, build, pickAt(AT24), pid(gd, 'Arachnos_Soldiers.Arachnos_Soldier.Single_Shot'));

// the store tests leave no build or level behind for the next test
afterEach(() => useStore.setState({ build: undefined, level: undefined, screenId: 'loading', confirmDialog: null }));

describe('Arachnos branches (open at level 24)', () => {
  it('come with a respec on training to 24 (LevelUpRespecs), for the Arachnos archetypes only', () => {
    for (const at of gd.core.archetypes) {
      expect(levelUpRespec(gd, at), at.n).toBe(/arachnos/i.test(at.n) ? AT24 : undefined);
    }
  });

  it('make New Build plan those archetypes as a Respec, and say why', () => {
    const soldier = respecOnlyNote(gd, gd.archetypeByName.get('class_arachnos_soldier')!)!;
    expect(soldier.title).toBe('Respec at Level 24');
    expect(soldier.text).toBe(
      'Arachnos Soldiers must Respec at level 24 to select their archetype path, Bane Spider or Crab Spider. To avoid confusion, Arachnos Soldier builds will only be planned as a Respec build.',
    );
    expect(respecOnlyNote(gd, gd.archetypeByName.get('class_arachnos_widow')!)!.text).toBe(
      'Arachnos Widows must Respec at level 24 to select their archetype path, Night Widow or Fortunata. To avoid confusion, Arachnos Widow builds will only be planned as a Respec build.',
    );
    expect(respecOnlyNote(gd, gd.archetypeByName.get('class_arachnos_soldier')!)!.text).toContain(
      'path, Bane Spider or Crab Spider.',
    );
    expect(respecOnlyNote(gd, gd.archetypeByName.get('class_blaster')!)).toBeNull();
  });

  it('name the same paths on every published version (each path is its primary branch set, less its last word)', () => {
    for (const version of loadVersionIndex().versions) {
      const vgd = loadData(version.id);
      // The text of the note that says an archetype is planned as a Respec.
      const note = (classKey: string) => respecOnlyNote(vgd, vgd.archetypeByName.get(classKey)!)!.text;
      expect(note('class_arachnos_soldier'), version.id).toContain('path, Bane Spider or Crab Spider.');
      expect(note('class_arachnos_widow'), version.id).toContain('path, Night Widow or Fortunata.');
    }
  });

  it('start every build of those archetypes as a Respec, to 24 at least', () => {
    /**
     * Starts a new Villain build of an archetype in the store, from an empty setup screen.
     *
     * @param classKey The archetype's lower-case internal name.
     * @param respecTo The 0-based level to respec to, if the build is asked for as a Respec.
     * @return The store's state after the start.
     */
    const start = (classKey: string, respecTo?: number) => {
      const at = gd.archetypeByName.get(classKey)!;
      useStore.setState({ gd, steps, build: undefined, level: undefined, screenId: 'setup', confirmDialog: null });
      useStore.getState().startBuild({
        name: 'x',
        at: at.id,
        origin: gd.core.origins[0]!.id,
        alignment: 'Villain',
        primary: startingSets(gd, at.cats.pri, at)[0]!.id,
        secondary: startingSets(gd, at.cats.sec, at)[0]!.id,
        respecTo,
      });
      return useStore.getState();
    };
    const leveling = start('class_arachnos_widow');
    expect(leveling.build!.respecTo).toBe(49);
    expect(leveling.level!.flow).toBeDefined();
    expect(start('class_arachnos_soldier', 9).build!.respecTo).toBe(AT24);
    expect(start('class_arachnos_soldier', 30).build!.respecTo).toBe(30);
    expect(start('class_blaster').build!.respecTo).toBeUndefined();
  });

  it('open from the first pick of a respec at 24 or above, as the game checks the respec level', () => {
    for (const respecTo of [23, 49]) {
      const soldier = arachnos('class_arachnos_soldier', respecTo);
      expect(state(soldier, CHANNELGUN, 0).state, `Channelgun, respec to ${respecTo + 1}`).toBe('available');
      expect(state(soldier, 'Arachnos_Soldiers.Bane_Spider_Soldier.BS_Bash', 0).state).toBe('available');
      const widow = arachnos('class_arachnos_widow', respecTo);
      expect(state(widow, 'Widow_Training.Fortunata_Training.FRT_Mental_Blast', 0).state).toBe('available');
      expect(state(widow, 'Widow_Training.Night_Widow_Training.NW_Mental_Blast', 0).state).toBe('available');
    }
  });

  it('keep their own power levels in a respec', () => {
    const build = arachnos('class_arachnos_soldier', 49);
    const o = state(build, 'Arachnos_Soldiers.Crab_Spider_Soldier.Frenzy', pickAt(0));
    expect(o.state).toBe('unavailable');
    expect(o.reason).toBe('Available at level 22');
  });

  it('stay shut in a respec below 24', () => {
    const o = state(arachnos('class_arachnos_soldier', 19), CHANNELGUN, 0);
    expect(o.state).toBe('unavailable');
    expect(o.reason).toBe('Available at level 24');
  });

  it('open from level 1 in a leveling build (a link or an import) that has trained to 24, and stay shut in one stopped before', () => {
    const build = trained(arachnos('class_arachnos_soldier'));
    expect(state(build, CHANNELGUN, 0).state).toBe('available');
    expect(state({ ...build, endLevel: AT24 }, CHANNELGUN, 0).state).toBe('available');
    expect(state({ ...build, endLevel: 21 }, CHANNELGUN, 0).reason).toBe('Available at level 24');
    // a respec below 24 that levels on past it gets the training respec too
    const continued = trained({ ...arachnos('class_arachnos_soldier', 19), endLevel: undefined });
    expect(new BuildRules(gd, continued).respecLevel()).toBe(AT24);
    expect(new BuildRules(gd, arachnos('class_arachnos_soldier', 19)).respecLevel()).toBe(19);
  });

  it('stay shut in a leveling walk short of 24, until it gets there', () => {
    // the wizard's build holds only the picks before the one being made, and no stop level
    const walk = setPick(
      gd,
      arachnos('class_arachnos_soldier'),
      0,
      pid(gd, 'Arachnos_Soldiers.Arachnos_Soldier.Single_Shot'),
    );
    const at22 = pickAt(21);
    expect(state(walk, CHANNELGUN, at22).reason).toBe('Available at level 24');
    expect(new BuildRules(gd, walk).slotsAnyPower(4)).toBe(false);
    // the level-24 pick itself is at 24, and once it is made the earlier levels count as respecced
    expect(state(walk, CHANNELGUN, pickAt(AT24)).state).toBe('available');
    expect(state(trained(walk), CHANNELGUN, at22).state).toBe('available');
    // a respec below 24, continued: shut until the walk gets to 24
    const continued = { ...arachnos('class_arachnos_soldier', 19), endLevel: undefined };
    expect(new BuildRules(gd, continued).respecLevel()).toBe(19);
    expect(state(continued, CHANNELGUN, at22).reason).toBe('Available at level 24');
  });

  it('take the path from the first branch power: the other branch closes, and is no longer listed', () => {
    const fresh = new BuildRules(gd, arachnos('class_arachnos_soldier', 49));
    // both listed, as the game lists every branch the character may still take
    expect(listed(fresh, 0)).toEqual(
      expect.arrayContaining(['Arachnos_Soldiers.Bane_Spider_Soldier', 'Arachnos_Soldiers.Crab_Spider_Soldier']),
    );
    const build = setPick(gd, arachnos('class_arachnos_soldier', 49), 0, pid(gd, CHANNELGUN));
    const later = pickAt(1);
    expect(state(build, 'Arachnos_Soldiers.Crab_Spider_Soldier.Longfang', later).state).toBe('available');
    const bane = state(build, 'Arachnos_Soldiers.Bane_Spider_Soldier.Mace_Beam_Blast', later);
    expect(bane.state).toBe('unavailable');
    expect(bane.reason).toBe('Another specialization is chosen');
    const sets = listed(new BuildRules(gd, build), later);
    expect(sets).toContain('Arachnos_Soldiers.Crab_Spider_Soldier');
    expect(sets).toContain('Training_Gadgets.Crab_Spider_Training');
    expect(sets).not.toContain('Arachnos_Soldiers.Bane_Spider_Soldier');
    expect(sets).not.toContain('Training_Gadgets.Bane_Spider_Training');
    // re-making the pick that chose the path opens both again
    expect(listed(new BuildRules(gd, build), 0)).toContain('Arachnos_Soldiers.Bane_Spider_Soldier');
  });

  it('pass the build checks with a branch power at level 1 in a build past 24, and flag it in one stopped before', () => {
    const powerId = pid(gd, CHANNELGUN);
    for (const build of [
      setPick(gd, arachnos('class_arachnos_soldier', 49), 0, powerId),
      trained(setPick(gd, arachnos('class_arachnos_soldier'), 0, powerId)),
    ]) {
      expect(new BuildRules(gd, build).issues().filter((i) => i.key === 'pick:0')).toEqual([]);
      expect(checkBuild(gd, build).build?.picks[0]?.power).toBe(powerId);
    }
    const stopped = { ...trained(setPick(gd, arachnos('class_arachnos_soldier'), 0, powerId)), endLevel: 21 };
    expect(new BuildRules(gd, stopped).issues().find((i) => i.key === 'pick:0')?.message).toBe('Available at level 24');
  });

  it('let the slots up to 24 go on any power in a leveling build past 24', () => {
    const build = trained(arachnos('class_arachnos_soldier'));
    expect(new BuildRules(gd, build).slotsAnyPower(4)).toBe(true);
    expect(new BuildRules(gd, build).slotsAnyPower(AT24 + 1)).toBe(false);
    expect(new BuildRules(gd, { ...build, endLevel: 21 }).slotsAnyPower(4)).toBe(false);
    // other archetypes never respec on training
    const blaster = { ...build, at: gd.archetypeByName.get('class_blaster')!.id };
    expect(new BuildRules(gd, blaster).slotsAnyPower(4)).toBe(false);
  });
});

describe('a power offered again', () => {
  /** Starts a new Hero Blaster build in the store, from an empty setup screen, on its first sets. */
  const blaster = () => {
    useStore.setState({ gd, steps, build: undefined, level: undefined, screenId: 'setup', confirmDialog: null });
    const at = gd.archetypeByName.get('class_blaster')!;
    useStore.getState().startBuild({
      name: 'Blaster',
      at: at.id,
      origin: gd.core.origins[0]!.id,
      alignment: 'Hero',
      primary: startingSets(gd, at.cats.pri, at)[0]!.id,
      secondary: startingSets(gd, at.cats.sec, at)[0]!.id,
    });
  };

  it('brings its pool along on Back and on a level reopened from the overview, when it was the only one from it', () => {
    blaster();
    const pickIndex = pickAt(3);
    for (let g = 0; g < 100; g++) {
      const l = useStore.getState().level!;
      if (l.sub === 'power' && currentPick(steps, l) === pickIndex) break;
      if (l.sub === 'slots') {
        useStore.getState().finishLevel(); // no slots needed for this
        continue;
      }
      const rules = new BuildRules(gd, l.base);
      useStore.getState().choosePower(
        rules
          .setOptions(currentPick(steps, l))
          .flatMap((o) => o.powers)
          .find((o) => o.state === 'available')!.power.id,
      );
      useStore.getState().finishLevel();
    }
    // the walk stopped on the level-4 pick's power screen
    expect(useStore.getState().level!.sub).toBe('power');
    expect(currentPick(steps, useStore.getState().level!)).toBe(pickIndex);
    const cj = pid(gd, 'Pool.Leaping.Combat_Jumping');
    const leaping = gd.setOfPower.get(cj)!.powerSet.id;
    useStore.getState().closeSetPicker(leaping, cj);
    useStore.getState().finishLevel();
    useStore.getState().backLevel();
    expect(useStore.getState().level!.pendingPower).toBe(cj);
    expect(useStore.getState().level!.pendingSet).toBe(leaping);
    useStore.getState().finishLevel();
    useStore.getState().stopHere(/*openMenu=*/ false);
    useStore.getState().editPick(pickIndex);
    expect(useStore.getState().level!.pendingSet).toBe(leaping);
    // a power from the primary needs no set brought along
    useStore.getState().cancelLevel();
    useStore.getState().editPick(0);
    expect(useStore.getState().level!.pendingSet).toBeUndefined();
  });
});
