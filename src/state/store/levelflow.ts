/**
 * The level-up flow's pure helpers: the steps it walks, the build its pending choices make, what
 * undoing a level drops, where Continue picks up, and the lines a swap's question shows.
 */
import type { GameData } from '../../data/gamedata.ts';
import {
  addSlot,
  inRespec,
  laterPick,
  moveLater,
  rebookRespecSlots,
  setEnh,
  setPick,
  shiftPiece,
  swapPick,
  takeEarlier,
  type SwapBoost,
} from '../../engine/actions.ts';
import { boostName, typeMismatch } from '../../engine/enhance.ts';
import { cloneBuild, type Build, type SlottedEnh } from '../../engine/build.ts';
import { BuildRules, type BuildEntry } from '../../engine/rules.ts';
import { lowestFreeLevels, respecSteps, stepSlotLevels, type LevelStep } from '../../engine/schedule.ts';
import type { LevelContext } from './types.ts';

export { inRespec };

/** @return The steps the level-up flow walks: a Respec's own order, else the leveling steps. */
export function stepsOf(steps: LevelStep[], l: LevelContext): LevelStep[] {
  return l.flow ?? steps;
}

/** @return The pick index the flow is on (power steps only). */
export function currentPick(steps: LevelStep[], l: LevelContext): number {
  return stepsOf(steps, l)[l.step]?.picks[l.pickInStep] ?? -1;
}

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
function spreadSlots(step: LevelStep, owned: number[], taken: number[] = []): number[] {
  if (!step.slotLevels) return owned.map(() => step.level);
  const free = [...step.slotLevels];
  for (const level of taken) {
    const k = free.indexOf(level);
    if (k >= 0) free.splice(k, 1);
  }
  return lowestFreeLevels(free, owned, step.level);
}

/** Where a moved slot's enhancement goes, and why it can't, if it can't (previewMove). */
export interface MovePreview {
  build: Build; // the slot screen's build, the enhancement in the slot placed when that power takes it
  entry?: BuildEntry; // the power given the slot (absent while it is unplaced)
  slot: number; // the slot placed there (-1 while unplaced)
  refusal: string | null; // why that power can't take the enhancement (enhRefusal), or null
}

/**
 * The build a moved slot's screen makes (store.moveSlot): the slot placed, its enhancement in it when
 * the power given it can take it.
 *
 * The slot goes last on that power, where the game adds a slot: addSlot puts it after the others of
 * its level, and its piece then moves to the last ring (shiftPiece), the slots keeping their levels.
 *
 * @param gd Game data.
 * @param steps The leveling steps.
 * @param l The slot screen.
 * @return The build, the slot placed and the refusal.
 */
export function previewMove(gd: GameData, steps: LevelStep[], l: LevelContext): MovePreview {
  const build = previewBuild(gd, steps, l, /*withMoved=*/ false);
  const enh = l.moved?.enh;
  const level = stepsOf(steps, l)[l.step]?.slotLevels?.[0];
  const rules = new BuildRules(gd, build);
  const entry = rules.entries().find((e) => e.key === l.pendingSlots[0]);
  let slot = -1;
  entry?.slots.forEach((s, i) => {
    if (i > 0 && s.level === level) slot = i;
  });
  if (!entry || slot < 1) return { build, entry, slot, refusal: null };
  const last = entry.slots.length - 1;
  const shifted = shiftPiece(build, entry.key, slot, last);
  if (!enh) return { build: shifted, entry, slot: last, refusal: null };
  const after = new BuildRules(gd, shifted);
  const placed = after.entries().find((e) => e.key === entry.key)!;
  const refusal = after.enhRefusal(placed, last, enh);
  return {
    build: refusal ? shifted : setEnh(shifted, entry.key, last, enh, entry.level),
    entry: placed,
    slot: last,
    refusal,
  };
}

/**
 * Build with this level's pending choices applied (what the screens draw).
 *
 * @param gd Game data.
 * @param steps The leveling steps.
 * @param l The screen.
 * @param withMoved Whether a moved slot goes last with its enhancement (previewMove).
 * @return The build.
 */
export function previewBuild(gd: GameData, steps: LevelStep[], l: LevelContext, withMoved = true): Build {
  const step = stepsOf(steps, l)[l.step];
  if (!step) return l.base;
  if (withMoved && l.moved && l.sub === 'slots') return previewMove(gd, steps, l).build;
  if (l.sub === 'slots') {
    let build = l.base;
    const entries = new BuildRules(gd, build).entries();
    const pending = l.pendingSlots.map((key) => entries.find((x) => x.key === key));
    const span = new Set(step.slotLevels ?? []);
    // a freed-slot screen offers exactly the freed levels: other slots at those levels aren't its own
    const taken = l.freed
      ? []
      : entries.flatMap((x) => x.slots.filter((sl, i) => i > 0 && span.has(sl.level)).map((sl) => sl.level));
    const levels = spreadSlots(
      step,
      pending.map((e) => e?.level ?? 0),
      taken,
    );
    pending.forEach((entry, i) => {
      if (entry) build = addSlot(build, entry.key, levels[i]!, entry.level);
    });
    return build;
  }
  const pickIndex = currentPick(steps, l);
  if (l.pendingPower === undefined || pickIndex < 0) return l.base;
  if (l.mode !== 'edit') return setPick(gd, l.base, pickIndex, l.pendingPower);
  // a level reopened from the overview: the build Finish would make (store.finishSwap), so the
  // totals never count a power twice or show slots the swap drops
  if (l.chain) {
    const next = laterPick(l.base, pickIndex, l.pendingPower);
    return next < 0
      ? swapPick(gd, l.base, pickIndex, l.pendingPower).build
      : takeEarlier(gd, l.base, pickIndex, next).build;
  }
  const later = laterPick(l.orig, pickIndex, l.pendingPower);
  if (later < 0) return swapPick(gd, l.orig, pickIndex, l.pendingPower).build;
  return l.orig.picks[pickIndex] && !inRespec(gd, l.orig, later)
    ? moveLater(gd, l.orig, pickIndex, later).result.build
    : takeEarlier(gd, l.orig, pickIndex, later).build;
}

/**
 * The build a finished slot screen leaves: within a Respec build's respec, where the planner picked
 * the slots' levels (the respec's slot screen, a swap's freed slots), its empty slots booked again
 * (rebookRespecSlots), as slots kept from earlier screens may hold the levels a later power needs.
 *
 * Done once the screen is finished, not while it shows (it tells its own slots by their levels), and
 * only on the flow's last screen (the respec's slot screen ends its flow; a freed-slot screen is a
 * flow of one), so Back never meets a screen whose slots were booked again under it. A slot level
 * reopened from the overview keeps the level the player placed: its slots may go on any power, at
 * that level.
 *
 * @param gd Game data.
 * @param steps The leveling steps.
 * @param l The screen being finished.
 * @param build The build it made (previewBuild).
 * @return The build to keep.
 */
export function booked(gd: GameData, steps: LevelStep[], l: LevelContext, build: Build): Build {
  const step = stepsOf(steps, l)[l.step];
  const top = build.respecTo;
  if (
    l.sub !== 'slots' ||
    !l.flow ||
    l.step !== l.flow.length - 1 ||
    !step ||
    top === undefined ||
    !l.pendingSlots.length
  )
    return build;
  return stepSlotLevels(step).some((lv) => lv <= top) ? rebookRespecSlots(gd, build) : build;
}

/**
 * Remove a level's choices so it can be redone: the pick itself, or slots gained at the level.
 *
 * @param keepEnhanced Keep slots that hold an enhancement (reopening a slot level: they stay
 *   placed and locked; only empty slots can be moved).
 * @param order Pick indices in the order the flow asks them (default: index order).
 */
export function withoutLevel(
  build: Build,
  step: LevelStep,
  pickIndex: number | null,
  dropLater: boolean,
  keepEnhanced = false,
  order?: number[],
): Build {
  const updated = cloneBuild(build);
  const levels = stepSlotLevels(step);
  const first = Math.min(...levels);
  // "later" follows the flow's own order (a respec asks level 1's pick 1 before pick 0)
  const rank = (i: number) => (order ? order.indexOf(i) : i);
  if (pickIndex !== null)
    updated.picks = updated.picks.map((p, i) =>
      i === pickIndex || (dropLater && rank(i) > rank(pickIndex)) ? null : p,
    );
  else if (dropLater) updated.picks = updated.picks.map((p) => (p && p.level > step.level ? null : p));
  // whether a slot at this level goes: the level's own, or (dropLater) this one and every later
  const drop = (level: number) => (dropLater ? level >= first : levels.includes(level));
  // a power's slots without the dropped ones (its first slot always stays; enhanced ones too if kept)
  const filt = <T extends { level: number; enh?: unknown }>(slots: T[]) =>
    slots.filter((s, i) => i === 0 || !drop(s.level) || (keepEnhanced && !!s.enh));
  for (const pick of updated.picks) if (pick) pick.slots = filt(pick.slots);
  for (const granted of Object.values(updated.granted)) granted.slots = filt(granted.slots);
  return updated;
}

/** @return Entry keys of the slots gained at these levels, one per slot (only empty ones if asked). */
export function slotKeysAt(gd: GameData, build: Build, levels: number[], emptyOnly = false): string[] {
  const keys: string[] = [];
  for (const entry of new BuildRules(gd, build).entries()) {
    entry.slots.forEach((slot, i) => {
      if (i > 0 && levels.includes(slot.level) && !(emptyOnly && slot.enh)) keys.push(entry.key);
    });
  }
  return keys;
}

/** @return Whether undoing a level (and, with dropLater, everything after it) would discard an enhancement. */
export function dropsEnhancements(
  gd: GameData,
  build: Build,
  step: LevelStep,
  pickIndex: number | null,
  dropLater: boolean,
  order?: number[],
): boolean {
  const after = withoutLevel(build, step, pickIndex, dropLater, false, order);
  // how many enhancements a build holds
  const count = (given: Build) =>
    new BuildRules(gd, given).entries().reduce((n, e) => n + e.slots.filter((s) => s.enh).length, 0);
  return count(after) < count(build);
}

/**
 * A power offered again on its pick's screen (Back, a level reopened from the overview), with the
 * pool or epic set it needs shown.
 *
 * The screen lists only the pool and epic sets the build owns without this pick, so a pick that
 * was the build's only power from its set brings the set along, as one chosen on the set picker.
 *
 * @param gd Game data.
 * @param base The build without the pick.
 * @param pickIndex The pick.
 * @param powerId The power it held, if any.
 * @return The flow's pending power, and its set when the screen wouldn't list it.
 */
export function offerAgain(
  gd: GameData,
  base: Build,
  pickIndex: number,
  powerId: number | undefined,
): Pick<LevelContext, 'pendingPower' | 'pendingSet'> {
  const powerSet = powerId !== undefined ? gd.setOfPower.get(powerId)?.powerSet : undefined;
  if (!powerSet) return { pendingPower: powerId };
  const rules = new BuildRules(gd, base);
  const kind = rules.setKind(powerSet);
  // setOptions lists a pool or epic set exactly when the build owns it at the pick without the pick
  const listed =
    (kind !== 'pool' && kind !== 'epic') ||
    rules.ownedSets(rules.ownedAt(rules.pickLevel(pickIndex), pickIndex)).has(powerSet.id);
  return listed ? { pendingPower: powerId } : { pendingPower: powerId, pendingSet: powerSet.id };
}

export const LOCKED = 'Remove enhancements first';

/**
 * A slotted enhancement's name and its level label, as the questions name it.
 *
 * @param gd Game data.
 * @param enh The enhancement.
 * @return Its name ("Mako's Bite: Chance for Lethal Damage", "Invention: Damage") and its level
 *   label ("50", "Attuned", "+2"; empty for none).
 */
export function enhLabel(gd: GameData, enh: SlottedEnh): { name: string; label: string } {
  const boost = gd.powerById.get(enh.boost);
  if (!boost) return { name: 'Unknown enhancement', label: '' };
  const ref = gd.boostSetOf.get(boost.id);
  // a set piece's name drops its set's ("Resistance"); others carry their kind ("Invention: Damage")
  const name = ref ? `${ref.boostSet.dn}: ${boostName(boost, ref.boostSet.dn) || boost.dn}` : boost.dn;
  const rel = enh.rel ?? 0;
  const label = boost.bup
    ? 'Attuned'
    : boost.bie
      ? enh.ioLevel !== undefined
        ? String(enh.ioLevel + 1)
        : ''
      : rel > 0
        ? `+${rel}`
        : rel < 0
          ? String(rel)
          : '';
  return { name, label };
}

/** A slot moved to a power that can't take its enhancement: the question's two ends (moveQuestion). */
export interface MoveEnds {
  from: BuildEntry; // the power the slot leaves
  fromSlot: number; // its ring there
  to: BuildEntry; // the power given the slot
  toSlot: number; // its ring there
}

/**
 * The question before a slot moves to a power that can't take its enhancement: which slot goes where,
 * the enhancement dropped, and why (for a type the power doesn't take, both sides' types).
 *
 * @param gd Game data.
 * @param ends The slot's ring before and after.
 * @param enh The enhancement it holds.
 * @param refusal Why the new power can't take it (enhRefusal).
 * @return The question's title, text and highlighted names.
 */
export function moveQuestion(
  gd: GameData,
  ends: MoveEnds,
  enh: SlottedEnh,
  refusal: string,
): { title: string; text: string; highlight: string[] } {
  const { from, fromSlot, to, toSlot } = ends;
  const { name, label } = enhLabel(gd, enh);
  const boost = gd.powerById.get(enh.boost);
  const types = boost ? typeMismatch(gd, to.power, boost) : null;
  const why = types
    ? `due to incompatible type ('${types.type}' does not match: ${types.accepted.join(', ') || 'none'})`
    : `(${refusal})`;
  return {
    title: 'Move Slot Confirmation',
    text:
      `Moving ${from.power.dn} Slot (#${fromSlot + 1}) to ${to.power.dn} (#${toSlot + 1}).\n\n` +
      `Enhancement "${name}"${label ? ` (${label})` : ''} will be dropped ${why}.`,
    highlight: [from.power.dn, to.power.dn],
  };
}

/**
 * How a power swap's question names an enhancement: "Unbreakable Guard: Resistance (50)",
 * "Invention: Recharge Reduction (50)", with the power it sits in when that isn't the pick itself
 * (a power the old one granted).
 *
 * @param gd Game data.
 * @param build The build before the swap.
 * @param swapBoost The enhancement, with its entry and slot.
 * @param pickKey The swapped pick's entry key.
 * @return The line.
 */
export function swapBoostLabel(gd: GameData, build: Build, swapBoost: SwapBoost, pickKey: string): string {
  const { name, label } = enhLabel(gd, swapBoost.enh);
  const where =
    swapBoost.key === pickKey
      ? ''
      : ` (in ${new BuildRules(gd, build).entries().find((e) => e.key === swapBoost.key)?.power.dn ?? 'a granted power'})`;
  return `${name}${label ? ` (${label})` : ''}${where}`;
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

/**
 * @return Whether the level-up flow is still on the screen a question was asked from (the same pick
 *   of the same swap), so its answer may still act.
 */
export function sameScreen(a: LevelContext | undefined, b: LevelContext): boolean {
  return (
    !!a &&
    a.orig === b.orig &&
    a.base === b.base &&
    a.step === b.step &&
    a.pickInStep === b.pickInStep &&
    a.sub === b.sub &&
    a.pendingPower === b.pendingPower
  );
}
