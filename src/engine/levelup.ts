/**
 * Where the level-up flow stands, read from the build alone: which step is done, where Continue
 * Leveling or Continue Respec picks up, and the levels a step's slots take. The screens' flow
 * (src/state/store/levelflow.ts) and the Planner API (api/) both use these.
 */
import type { GameData } from '../data/gamedata.ts';
import type { Build } from './build.ts';
import { BuildRules } from './rules.ts';
import { lowestFreeLevels, respecSteps, stepSlotLevels, type LevelStep } from './schedule.ts';

/**
 * Give each slot placed on a step its level. Outside a respec that is the step's level; a respec
 * screen merges several slot levels, and each slot takes the lowest one its power is owned at.
 *
 * @param step The step the slots are placed on.
 * @param owned For each slot, the level its power was taken.
 * @param taken Levels already held by slots kept on the screen (ones holding enhancements stay
 *   put when it is reopened): not handed out again.
 * @return One level per slot, in the same order.
 */
export function spreadSlots(step: LevelStep, owned: number[], taken: number[] = []): number[] {
  if (!step.slotLevels) return owned.map(() => step.level);
  const free = [...step.slotLevels];
  for (const level of taken) {
    const k = free.indexOf(level);
    if (k >= 0) free.splice(k, 1);
  }
  return lowestFreeLevels(free, owned, step.level);
}

/** @return Whether a step's picks are made and its slots (if it grants any) are all placed. */
function stepDone(rules: BuildRules, build: Build, s: LevelStep): boolean {
  return s.picks.every((k) => build.picks[k]) && (s.slots === 0 || rules.slotsLeft(stepSlotLevels(s)) <= 0);
}

/**
 * Where Continue Leveling / Continue Respec picks up: the first level that isn't finished (the one
 * after the stop level when everything up to it is done); an unfinished respec where it stopped
 * (powers, then slots), after which leveling goes on.
 *
 * @param gd Game data.
 * @param build The build.
 * @param steps The leveling steps.
 * @return The respec flow (undefined when leveling), the step's index in it and the step; null
 *   when every step is done.
 */
export function continueTarget(
  gd: GameData,
  build: Build,
  steps: LevelStep[],
): { flow: LevelStep[] | undefined; step: number; target: LevelStep } | null {
  const rules = new BuildRules(gd, build);
  const rflow = build.respecTo !== undefined ? respecSteps(steps, build.respecTo) : undefined;
  const ri = rflow ? rflow.findIndex((s) => !stepDone(rules, build, s)) : -1;
  const flow = ri >= 0 ? rflow : undefined;
  const step = flow ? ri : steps.findIndex((s) => !stepDone(rules, build, s));
  return step < 0 ? null : { flow, step, target: (flow ?? steps)[step]! };
}

/** @return Whether a Respec build still has powers or slots to place (it offers Continue Respec). */
export function respecUnfinished(gd: GameData, build: Build, steps: LevelStep[]): boolean {
  if (build.respecTo === undefined) return false;
  const rules = new BuildRules(gd, build);
  return respecSteps(steps, build.respecTo).some((s) => !stepDone(rules, build, s));
}
