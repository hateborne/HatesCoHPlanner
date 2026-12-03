import type { GameData } from '../../src/data/gamedata.ts';
import { addSlot, setPick } from '../../src/engine/actions.ts';
import { newBuild, type Alignment, type Build } from '../../src/engine/build.ts';
import { BuildRules, MAX_BOUGHT_SLOTS } from '../../src/engine/rules.ts';

/**
 * Level a new build from 1 to 50 the way a player clicking the first choice on every screen would:
 * each pick takes the first available power of the primary, the secondary, their branch sets, the
 * pools and epics already owned, then a new pool or epic; each slot level puts its slots on the
 * first powers that can take one.
 *
 * @param gd Game data.
 * @param classKey Archetype full name ("Class_Blaster").
 * @param primary Primary powerset id.
 * @param secondary Secondary powerset id.
 * @param alignment Alignment (default Hero).
 * @param prefer Power sets to take from before the primary, in this order, from the pick the game
 *   first offers each at: a branch set, or a pool or epic set that may be added then (default none).
 * @return The build, every pick made and every slot placed.
 * @throws When some pick has nothing available.
 */
export function walkTo50(
  gd: GameData,
  classKey: string,
  primary: number,
  secondary: number,
  alignment: Alignment = 'Hero',
  prefer: readonly number[] = [],
): Build {
  const at = gd.archetypeByName.get(classKey.toLowerCase());
  if (!at) throw new Error(`no archetype ${classKey}`);
  let build = newBuild({
    dataVersion: gd.core.manifest.dataVersion,
    at: at.id,
    origin: gd.core.origins[0]!.id,
    alignment,
    primary,
    secondary,
    pickCount: gd.core.schedule.power.length,
  });
  for (let i = 0; i < gd.core.schedule.power.length; i++) {
    const rules = new BuildRules(gd, build);
    // the first listed power that is not auto-granted and may be taken at this pick
    const first = (ids: readonly number[]) =>
      ids.find((p) => !gd.power(p).auto && rules.powerOption(p, i).state === 'available');
    const owned = rules.ownedSets(rules.ownedAt(rules.pickLevel(i), i));
    // the pool and epic sets that may be added at this pick, looked up only when some set is preferred
    const offered = new Set(
      prefer.length
        ? (['pool', 'epic'] as const).flatMap((kind) =>
            rules
              .newSetChoices(kind, i)
              .filter((c) => !c.block)
              .map((c) => c.powerSet.id),
          )
        : [],
    );
    const powerSets = [
      ...prefer.map((id) => gd.powerset(id)).filter((s) => owned.has(s.id) || s.spa || offered.has(s.id)),
      gd.powerset(primary),
      gd.powerset(secondary),
      ...gd.setsInCategory(at.cats.pri).filter((s) => s.spa),
      ...gd.setsInCategory(at.cats.sec).filter((s) => s.spa),
      ...[at.cats.pool, at.cats.epic].flatMap((c) => gd.setsInCategory(c)).filter((s) => owned.has(s.id)),
    ];
    let pickIndex: number | undefined;
    for (const powerSet of powerSets) if (pickIndex === undefined) pickIndex = first(powerSet.p);
    for (const kind of ['pool', 'epic'] as const) {
      for (const c of pickIndex === undefined ? rules.newSetChoices(kind, i) : [])
        if (pickIndex === undefined && !c.block) pickIndex = first(c.powerSet.p);
    }
    if (pickIndex === undefined) throw new Error(`${classKey}: nothing to pick at pick ${i + 1}`);
    build = setPick(gd, build, i, pickIndex);
  }
  // slots planned from one rules view (a new one per slot recomputes the granted powers every time);
  // BuildRules.issues() is what checks the result
  const rules = new BuildRules(gd, build);
  const entries = rules.entries();
  const count = new Map(entries.map((e) => [e.key, e.slots.length]));
  for (let level = 0; level <= 49; level++) {
    for (let remaining = rules.slotsGranted(level); remaining > 0; remaining--) {
      const entry = entries.find(
        (entry) =>
          entry.level <= level &&
          rules.slottable(entry.power) &&
          count.get(entry.key)! < Math.min(entry.power.maxB ?? 0, MAX_BOUGHT_SLOTS + 1),
      );
      if (!entry) break;
      count.set(entry.key, count.get(entry.key)! + 1);
      build = addSlot(build, entry.key, level, entry.level);
    }
  }
  return build;
}
