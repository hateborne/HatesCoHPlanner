/**
 * Pure edit operations on a Build. Each returns a new Build; validity problems are left in place
 * and reported by BuildRules.issues() (the build is flagged, never silently repaired).
 */
import type { GameData } from '../data/gamedata.ts';
import { cloneBuild, type Build, type BuildPick, type Slot, type SlottedEnh } from './build.ts';
import type { Power } from '../data/types.ts';
import { clamp } from '../data/numbers.ts';
import { canSlot, enhLevelRange, highestIoLevel, madeLevel } from './enhance.ts';
import { BuildRules, MAX_BOUGHT_SLOTS, MAX_LEVEL, parseEntryKey, type BuildEntry, type PowerOption } from './rules.ts';
import { lowestFreeLevels } from './schedule.ts';

// Index of the build's origin in the game data's origin list (-1 when it is not there).
function originIndexOf(gd: GameData, build: Build): number {
  return gd.core.origins.findIndex((o) => o.id === build.origin);
}

/** @return The slots array an entry key refers to (creating granted state on demand). */
export function slotsFor(build: Build, key: string): { slots: Slot[]; set: (slots: Slot[]) => void } | null {
  const { kind, keyNumber } = parseEntryKey(key);
  if (kind === 'pick') {
    const pick = build.picks[keyNumber];
    if (!pick) return null;
    return { slots: pick.slots, set: (slots) => (pick.slots = slots) };
  }
  if (kind === 'grant') {
    const granted = (build.granted[keyNumber] ??= { slots: [] });
    return { slots: granted.slots, set: (slots) => (granted.slots = slots) };
  }
  return null;
}

/**
 * Put a power in a pick. Replacing a power keeps its slots and the enhancements the new power
 * accepts (MidsReborn behaviour); the rest are emptied.
 *
 * @param gd Game data.
 * @param build Build.
 * @param i Pick index.
 * @param powerId Power id.
 * @param carry The pick being replaced when `build` no longer holds it (reopening a level from the
 *   overview clears the pick so the screen can offer it again); defaults to build.picks[i].
 */
export function setPick(gd: GameData, build: Build, i: number, powerId: number, carry?: BuildPick | null): Build {
  const updated = cloneBuild(build);
  const level = gd.core.schedule.power[i] ?? 49;
  const previous = updated.picks[i] ?? carry;
  const power = gd.power(powerId);
  const originIndex = originIndexOf(gd, updated);
  const slots: Slot[] = (previous?.slots ?? []).map((slot) => {
    if (!slot.enh) return { level: slot.level };
    const boost = gd.powerById.get(slot.enh.boost);
    return boost && canSlot(gd, power, boost, originIndex) ? { ...slot } : { level: slot.level };
  });
  if (slots[0]) slots[0].level = level;
  updated.picks[i] = { power: powerId, level, slots, on: undefined };
  return updated;
}

/** One enhancement a power swap drops or keeps. */
export interface SwapBoost {
  key: string; // the entry it sits in ('pick:<i>' or 'grant:<powerId>')
  slot: number; // its slot index there
  enh: SlottedEnh;
}

/** What swapping a pick's power does to the build (swapPick). */
export interface SwapResult {
  build: Build; // the build after the swap
  dropped: SwapBoost[]; // enhancements that leave the build (the new power can't take them, or their slot goes)
  kept: SwapBoost[]; // the pick's enhancements the new power keeps
  freed: number[]; // 0-based levels of the bought slots that leave the build, one per slot
}

/**
 * Swap the power in a pick, dropping what the new power can't hold.
 *
 * The pick keeps its slots and the enhancements the new power accepts (setPick). Slots past the new
 * power's maximum go, and a power that takes no slots keeps none; powers the old one granted
 * (Kheldian form attacks, ...) go with it, slots and all. The bought slots that leave are freed:
 * the caller has them placed again.
 *
 * @param gd Game data.
 * @param build The build with the old power still in the pick.
 * @param i 0-based pick index.
 * @param powerId The new power's id.
 * @return The new build, the enhancements dropped and kept, and the levels of the freed slots.
 */
export function swapPick(gd: GameData, build: Build, i: number, powerId: number): SwapResult {
  const before = new BuildRules(gd, build).entries();
  const updated = setPick(gd, build, i, powerId);
  const previous = build.picks[i]?.slots ?? [];
  const pick = updated.picks[i]!;
  const power = gd.power(powerId);
  const rules = new BuildRules(gd, updated);
  // a power that takes no slots holds none (the overview shows it without rings)
  pick.slots = rules.slottable(power) ? pick.slots.slice(0, clamp(power.maxB ?? 0, 1, MAX_BOUGHT_SLOTS + 1)) : [];
  const key = `pick:${i}`;
  const dropped: SwapBoost[] = [];
  const kept: SwapBoost[] = [];
  const freed: number[] = [];
  previous.forEach((slot, k) => {
    if (slot.enh) (pick.slots[k]?.enh ? kept : dropped).push({ key, slot: k, enh: slot.enh });
    if (k > 0 && k >= pick.slots.length) freed.push(slot.level);
  });
  dropGoneGrants(gd, before, updated, dropped, freed);
  return { build: updated, dropped, kept, freed: freed.sort((x, y) => x - y) };
}

/**
 * Empty the slots of granted powers a change took out of the build (Kheldian form attacks, ...),
 * so they don't come back holding enhancements; their pieces count as dropped and their bought
 * slots as freed.
 *
 * @param gd Game data.
 * @param before The build's entries before the change.
 * @param updated The changed build (its granted slots are emptied in place).
 * @param dropped Collects the pieces dropped.
 * @param freed Collects the freed slots' levels.
 */
function dropGoneGrants(
  gd: GameData,
  before: BuildEntry[],
  updated: Build,
  dropped: SwapBoost[],
  freed: number[],
): void {
  const after = new Set(new BuildRules(gd, updated).entries().map((e) => e.key));
  for (const entry of before) {
    if (entry.source !== 'grant' || after.has(entry.key)) continue;
    entry.slots.forEach((slot, k) => {
      if (slot.enh) dropped.push({ key: entry.key, slot: k, enh: slot.enh });
      if (k > 0) freed.push(slot.level);
    });
    const granted = updated.granted[entry.power.id];
    if (granted) granted.slots = [];
  }
}

/**
 * @param build The build.
 * @param pickIndex A pick index.
 * @param powerId A power id.
 * @return The later pick that holds the power, or -1 (also for one past the build's stop level,
 *   which the overview doesn't show).
 */
export function laterPick(build: Build, pickIndex: number, powerId: number): number {
  const end = build.endLevel ?? MAX_LEVEL;
  return build.picks.findIndex((p, i) => i > pickIndex && p?.power === powerId && p.level <= end);
}

/**
 * A power option on a pick reopened from the overview, for a power the build takes at a later pick:
 * offered (available) when it could be taken at this pick were that later pick empty, so it can be
 * taken earlier; else greyed with the reason. Every other option is returned as it is.
 *
 * @param gd Game data.
 * @param base The build without this pick.
 * @param pickIndex The pick reopened.
 * @param o The option as the screen lists it.
 * @return The option to show.
 */
export function earlierOption(gd: GameData, base: Build, pickIndex: number, o: PowerOption): PowerOption {
  if (o.state !== 'owned') return o;
  const later = laterPick(base, pickIndex, o.power.id);
  if (later < 0) return o;
  const probe = new BuildRules(gd, { ...base, picks: base.picks.map((p, i) => (i === later ? null : p)) }).powerOption(
    o.power.id,
    pickIndex,
  );
  if (probe.state === 'available') return probe;
  const shownLevel = (gd.core.schedule.power[later] ?? 0) + 1;
  return {
    ...probe,
    state: 'unavailable',
    reason: `Your level ${shownLevel} power, and it can't be taken here: ${probe.reason ?? 'not allowed at this level'}`,
  };
}

/**
 * Take a power the build has at a later pick at an earlier one instead: it moves with its slots and
 * enhancements (all gained at the later pick or after, so all still fine), the later pick is left
 * empty, and the earlier pick's own power leaves the build. Powers that one granted go with their
 * slots.
 *
 * @param gd Game data.
 * @param build The build as it is.
 * @param pickIndex The earlier pick.
 * @param later The later pick holding the power.
 * @return The build, with the earlier pick's power (its enhancements, and those of powers it
 *   granted) dropped and its bought slots freed.
 */
export function takeEarlier(gd: GameData, build: Build, pickIndex: number, later: number): SwapResult {
  const before = new BuildRules(gd, build).entries();
  const updated = cloneBuild(build);
  const moving = updated.picks[later];
  if (!moving) return { build, dropped: [], kept: [], freed: [] };
  const level = gd.core.schedule.power[pickIndex] ?? 0;
  const slots = moving.slots.map((s) => ({ ...s }));
  if (slots[0]) slots[0].level = level;
  const old = build.picks[pickIndex];
  updated.picks[pickIndex] = { ...moving, level, slots };
  updated.picks[later] = null;
  const key = `pick:${pickIndex}`;
  const dropped: SwapBoost[] = [];
  const freed: number[] = [];
  (old?.slots ?? []).forEach((slot, k) => {
    if (slot.enh) dropped.push({ key, slot: k, enh: slot.enh });
    if (k > 0) freed.push(slot.level);
  });
  dropGoneGrants(gd, before, updated, dropped, freed);
  return { build: updated, dropped, kept: [], freed: freed.sort((x, y) => x - y) };
}

/**
 * Put a power back at a later pick, as a leveling build's swap does with the power a later one
 * replaced: it keeps the slots gained at that pick's level or after (or in a respec), and their
 * enhancements; the slots gained before it can't belong to it and are freed, their enhancements
 * dropped.
 *
 * @param gd Game data.
 * @param build The build (the later pick empty).
 * @param later The later pick.
 * @param old The power as it was at its earlier pick.
 * @param key The entry key its pieces are reported under (its earlier pick's).
 * @return The build with it placed, the enhancements dropped and kept, and the freed slots' levels.
 */
export function putLater(gd: GameData, build: Build, later: number, old: BuildPick, key: string): SwapResult {
  const updated = cloneBuild(build);
  const level = gd.core.schedule.power[later] ?? 0;
  const rules = new BuildRules(gd, build);
  const dropped: SwapBoost[] = [];
  const kept: SwapBoost[] = [];
  const freed: number[] = [];
  const slots: Slot[] = [];
  old.slots.forEach((slot, k) => {
    // a slot from a respec (an Arachnos build's forced one at 24) may sit on any power
    const stays = k === 0 || slot.level >= level || rules.slotsAnyPower(slot.level);
    if (slot.enh) (stays ? kept : dropped).push({ key, slot: k, enh: slot.enh });
    if (stays) slots.push(k === 0 ? { ...slot, level } : { ...slot });
    else freed.push(slot.level);
  });
  updated.picks[later] = { power: old.power, level, slots, on: old.on };
  return { build: updated, dropped, kept, freed: freed.sort((x, y) => x - y) };
}

/**
 * A leveling build's "take it earlier": the power at a later pick (B) moves to the earlier pick, and
 * the earlier pick's power (A) moves up to the later one (putLater). Powers A grants (Kheldian form
 * attacks, ...) move up with it and keep their enhancements, but like A they lose the slots gained
 * before their new level (freed, their enhancements dropped).
 *
 * @param gd Game data.
 * @param build The build as it is.
 * @param pickIndex The earlier pick.
 * @param later The later pick holding B.
 * @return The result, and why A can't be taken at the later pick (null when it can).
 */
export function moveLater(
  gd: GameData,
  build: Build,
  pickIndex: number,
  later: number,
): { result: SwapResult; refusal: string | null } {
  const old = build.picks[pickIndex];
  const moving = build.picks[later];
  if (!old || !moving) return { result: { build, dropped: [], kept: [], freed: [] }, refusal: 'nothing to move' };
  const before = new Map(new BuildRules(gd, build).entries().map((e) => [e.key, e.level] as const));
  const updated = cloneBuild(build);
  const level = gd.core.schedule.power[pickIndex] ?? 0;
  const slots = moving.slots.map((s) => ({ ...s }));
  if (slots[0]) slots[0].level = level;
  updated.picks[pickIndex] = { ...moving, level, slots };
  updated.picks[later] = null;
  const option = new BuildRules(gd, updated).powerOption(old.power, later);
  const refusal = option.state === 'available' ? null : (option.reason ?? 'not allowed at that level');
  const put = putLater(gd, updated, later, old, `pick:${pickIndex}`);
  // granted powers now granted later: the slots gained before their new level go
  const rules = new BuildRules(gd, put.build);
  for (const entry of rules.entries()) {
    const was = before.get(entry.key);
    const granted = put.build.granted[entry.power.id];
    if (entry.source !== 'grant' || was === undefined || entry.level <= was || !granted?.slots.length) continue;
    granted.slots = granted.slots.filter((slot, k) => {
      const stays = k === 0 || slot.level >= entry.level || rules.slotsAnyPower(slot.level);
      if (!stays) {
        if (slot.enh) put.dropped.push({ key: entry.key, slot: k, enh: slot.enh });
        put.freed.push(slot.level);
      }
      return stays;
    });
  }
  put.freed.sort((x, y) => x - y);
  return { result: put, refusal };
}

/**
 * @return Whether a pick is in a Respec build's respec (at or below its respec level): there the
 *   player is trusted more (the respec flow, Advanced Respec); picks after it level as usual.
 */
export function inRespec(gd: GameData, build: Build, pickIndex: number): boolean {
  return build.respecTo !== undefined && (gd.core.schedule.power[pickIndex] ?? MAX_LEVEL) <= build.respecTo;
}

// per game data: the powers whose pick can change which powers the build is granted
const grantInputs = new WeakMap<GameData, Set<number>>();

/**
 * @return The powers whose pick can change which powers the build is granted (BuildRules.granted):
 *   those an automatic power's requirement names (or whose power set it names), and those in a power
 *   set that holds automatic powers.
 */
function grantSensitive(gd: GameData): Set<number> {
  let out = grantInputs.get(gd);
  if (out) return out;
  const found = new Set<number>();
  // adds every power of a power set
  const addSet = (powerSet: { p: number[] } | undefined) => powerSet?.p.forEach((pid) => found.add(pid));
  for (const power of gd.powerById.values()) {
    if (!power.auto) continue;
    addSet(gd.setOfPower.get(power.id)?.powerSet);
    for (const token of power.br ?? []) {
      const named = gd.powerByName.get(token.toLowerCase());
      if (named) found.add(named.id);
      addSet(gd.setByName.get(token.toLowerCase()));
    }
  }
  grantInputs.set(gd, (out = found));
  return out;
}

/**
 * Why a build's pick breaks a rule (a prerequisite gone, a set limit), as BuildRules.issues finds it:
 * the pick checked as if it were being made.
 *
 * @param gd Game data.
 * @param rules The build's rules (their granted powers are reused when the pick can't change them).
 * @param pickIndex The pick.
 * @return The reason, or null when it breaks none.
 */
function pickFault(gd: GameData, rules: BuildRules, pickIndex: number): string | null {
  const build = rules.build;
  const pick = build.picks[pickIndex];
  if (!pick) return null;
  const without = { ...build, picks: build.picks.map((p, j) => (j === pickIndex ? null : p)) };
  // working out the granted powers is the costly part of new rules, and most picks can't change them
  const probeRules = grantSensitive(gd).has(pick.power) ? new BuildRules(gd, without) : rules.reslotted(without);
  const probe = probeRules.powerOption(pick.power, pickIndex);
  return probe.state === 'available' ? null : (probe.reason ?? 'Not allowed at this level');
}

/**
 * @return Whether a pick of this power can break a rule because of the build's other picks: a
 *   primary or secondary power with no requirements (most picks) can't, so it needn't be checked.
 */
function leansOnOthers(gd: GameData, build: Build, powerId: number): boolean {
  const powerSet = gd.setOfPower.get(powerId)?.powerSet;
  if (!powerSet || (powerSet.id !== build.primary && powerSet.id !== build.secondary)) return true;
  return !!(gd.power(powerId).br?.length || powerSet.sr?.length || powerSet.sbr?.length);
}

// each build before a change: its rules, and its picks' faults by pick, power and level (brokenPicks)
const faultsBefore = new WeakMap<Build, { rules: BuildRules; faults: Map<string, string | null> }>();

/**
 * The picks a change leaves breaking a rule they met before (Evasive Maneuvers without a second
 * Flight power): only picks that keep the same power are looked at.
 *
 * The quick check (the screens') looks only from the level the change starts at, and skips the
 * primary and secondary powers that need nothing (leansOnOthers); the full one (Finish) looks at
 * every pick, so a rule the quick one misses still can't break a pick unseen.
 *
 * @param gd Game data.
 * @param before The build before the change.
 * @param after The build after it (only its picks are read).
 * @param everyPick Whether to look at every pick (the full check).
 * @return Each pick broken, with the reason.
 */
export function brokenPicks(
  gd: GameData,
  before: Build,
  after: Build,
  everyPick = false,
): { pickIndex: number; reason: string }[] {
  const count = Math.max(before.picks.length, after.picks.length);
  const changed: number[] = [];
  for (let i = 0; i < count; i++) {
    const [was, now] = [before.picks[i]?.power, after.picks[i]?.power];
    if (was === now) continue;
    if (was !== undefined) changed.push(was);
    if (now !== undefined) changed.push(now);
  }
  let first = 0;
  while (!everyPick && first < count && before.picks[first]?.power === after.picks[first]?.power) first++;
  // a pick sees the others made at its own level (level 1's two), so start at the first of those
  const at = gd.core.schedule.power;
  while (first > 0 && at[first - 1] === at[first]) first--;
  // the build before is the same for every option a screen checks: its picks are looked at once
  const had = faultsBefore.get(before) ?? {
    rules: new BuildRules(gd, before),
    faults: new Map<string, string | null>(),
  };
  faultsBefore.set(before, had);
  // a change of powers that can't change the grants leaves the granted powers as they were (their
  // working out is the costly part of new rules)
  const sensitive = grantSensitive(gd);
  const afterRules = changed.some((p) => sensitive.has(p)) ? new BuildRules(gd, after) : had.rules.reslotted(after);
  const out: { pickIndex: number; reason: string }[] = [];
  for (let i = first; i < count; i++) {
    const pick = after.picks[i];
    if (!pick || before.picks[i]?.power !== pick.power) continue;
    if (!everyPick && !leansOnOthers(gd, after, pick.power)) continue;
    const key = `${i}:${pick.power}:${pick.level}`;
    let was = had.faults.get(key);
    if (was === undefined) had.faults.set(key, (was = pickFault(gd, had.rules, i)));
    // (a pick that broke a rule already is the player's to fix, not this change's)
    if (was) continue;
    const why = pickFault(gd, afterRules, i);
    if (why) out.push({ pickIndex: i, reason: why });
  }
  return out;
}

/**
 * The picks Finish makes when a power is chosen on a pick reopened from the overview (store.finishSwap
 * and takeEarlierFlow), for checking what it does to the other picks.
 *
 * As previewBuild, but where the later pick is chosen again (within a Respec build's respec) the old
 * power is put back there when it can be taken there, as the screen offers it first: a different
 * choice there is checked when it is made. A plain swap's slots and enhancements are left as they
 * were: no rule a pick breaks reads them, and working them out costs more than the check.
 *
 * @param gd Game data.
 * @param orig The build before the swap.
 * @param base The build the screen picks into (in a chain, the swap so far).
 * @param pickIndex The pick reopened.
 * @param powerId The power chosen.
 * @param chained Whether this pick is being chosen again after a swap (LevelContext.chain).
 * @return The build, or null when the swap is refused anyway (moveLater's refusal).
 */
export function swapPreview(
  gd: GameData,
  orig: Build,
  base: Build,
  pickIndex: number,
  powerId: number,
  chained: boolean,
): Build | null {
  const start = chained ? base : orig;
  const later = laterPick(start, pickIndex, powerId);
  if (later < 0) {
    const picks = [...start.picks];
    picks[pickIndex] = { power: powerId, level: gd.core.schedule.power[pickIndex] ?? MAX_LEVEL, slots: [] };
    return { ...start, picks };
  }
  const old = start.picks[pickIndex];
  if (old && !inRespec(gd, start, later)) {
    const moved = moveLater(gd, start, pickIndex, later);
    return moved.refusal ? null : moved.result.build;
  }
  const taken = takeEarlier(gd, start, pickIndex, later).build;
  if (!old || new BuildRules(gd, taken).powerOption(old.power, later).state !== 'available') return taken;
  return putLater(gd, taken, later, old, `pick:${pickIndex}`).build;
}

/**
 * Why choosing a power on a pick reopened from the overview is refused: it would break a later pick
 * that keeps its power (a prerequisite it needs gone: Evasive Maneuvers without a second Flight
 * power). The player changes that pick first.
 *
 * @param gd Game data.
 * @param orig The build before the swap.
 * @param base The build the screen picks into.
 * @param pickIndex The pick reopened.
 * @param powerId The power chosen.
 * @param chained Whether this pick is being chosen again after a swap (LevelContext.chain).
 * @param everyPick Whether to look at every pick (Finish), not only the quick check the screens make
 *   (brokenPicks).
 * @return The reason, naming the picks it would break, or null when it breaks none.
 */
export function swapBreaks(
  gd: GameData,
  orig: Build,
  base: Build,
  pickIndex: number,
  powerId: number,
  chained: boolean,
  everyPick = false,
): string | null {
  const after = swapPreview(gd, orig, base, pickIndex, powerId, chained);
  const broken = after ? brokenPicks(gd, orig, after, everyPick) : [];
  if (!after || !broken.length) return null;
  const names = broken.map(
    (x) =>
      `your level ${(gd.core.schedule.power[x.pickIndex] ?? 0) + 1} power, ${gd.power(after.picks[x.pickIndex]!.power).dn} (${x.reason})`,
  );
  return `This would break ${names.join(', and ')}. Change ${broken.length > 1 ? 'those' : 'that one'} first.`;
}

/**
 * A power option on a pick reopened from the overview: earlierOption, then greyed with the reason
 * when choosing it would break a later pick (swapBreaks).
 *
 * @param gd Game data.
 * @param orig The build before the swap.
 * @param base The build the screen picks into.
 * @param pickIndex The pick reopened.
 * @param o The option as the screen lists it.
 * @param chained Whether this pick is being chosen again after a swap (LevelContext.chain).
 * @return The option to show.
 */
export function swapOption(
  gd: GameData,
  orig: Build,
  base: Build,
  pickIndex: number,
  o: PowerOption,
  chained: boolean,
): PowerOption {
  const option = earlierOption(gd, base, pickIndex, o);
  if (option.state !== 'available') return option;
  const why = swapBreaks(gd, orig, base, pickIndex, option.power.id, chained);
  return why ? { ...option, state: 'unavailable', reason: why } : option;
}

/**
 * Raise every crafted IO and set piece to the highest level the build can use (Build Level or Set
 * Max Level): its set's top level, or the build's last level plus the levels an IO works above the
 * character, whichever is lower. Pieces already at or above it stay as they are.
 *
 * @param gd Game data.
 * @param build The build.
 * @return The build with the pieces raised (the same object when none moves).
 */
export function raiseToCap(gd: GameData, build: Build): Build {
  const last = build.endLevel ?? MAX_LEVEL;
  // one slot at the cap level when it holds a crafted enhancement below it, else the slot itself
  const raise = (slot: Slot): Slot => {
    const boost = slot.enh ? gd.powerById.get(slot.enh.boost) : undefined;
    const cap = boost ? capLevel(gd, boost, last) : null;
    return slot.enh && cap !== null && (slot.enh.ioLevel ?? cap) < cap
      ? { ...slot, enh: { ...slot.enh, ioLevel: cap } }
      : slot;
  };
  let moved = false;
  // raises each slot, noting that something moved
  const mapSlots = (slots: Slot[]) => {
    const out = slots.map(raise);
    if (out.some((s, k) => s !== slots[k])) moved = true;
    return out;
  };
  const picks = build.picks.map((p) => (p ? { ...p, slots: mapSlots(p.slots) } : p));
  const granted = Object.fromEntries(
    Object.entries(build.granted).map(([k, grantedState]) => [
      k,
      { ...grantedState, slots: mapSlots(grantedState.slots) },
    ]),
  );
  return moved ? { ...build, picks, granted } : build;
}

/**
 * @param gd Game data.
 * @param boost An enhancement.
 * @param last The build's last level (0-based).
 * @return The highest level (0-based) the piece is made at that the build can use, or null when its
 *   level can't be chosen (attuned pieces, TO/DO/SO, ...).
 */
export function capLevel(gd: GameData, boost: Power, last: number): number | null {
  const r = enhLevelRange(gd, boost);
  return r ? madeLevel(gd, boost, highestIoLevel(gd, r, last)) : null;
}

/** Remove the power from a pick (its slots go with it). */
export function clearPick(build: Build, i: number): Build {
  const updated = cloneBuild(build);
  updated.picks[i] = null;
  return updated;
}

/**
 * Add an enhancement slot gained at `level` to an entry, keeping slots sorted by level.
 *
 * @param build Build.
 * @param key Entry key ('pick:<i>' or 'grant:<powerId>').
 * @param level 0-based level the slot is gained at.
 * @param freeLevel Level of the entry's free slot (created first when missing).
 */
export function addSlot(build: Build, key: string, level: number, freeLevel: number): Build {
  const updated = cloneBuild(build);
  const ref = slotsFor(updated, key);
  if (!ref) return build;
  const slots = ref.slots.length ? [...ref.slots] : [{ level: freeLevel }];
  const free = slots[0]!;
  const rest = [...slots.slice(1), { level }].sort((a, c) => a.level - c.level);
  ref.set([free, ...rest]);
  return updated;
}

/**
 * Book a Respec build's slots within its respec again, so each sits at or after the level its power
 * is taken whenever the respec's slot levels allow it.
 *
 * The game keeps no level for a slot, so within the respec a slot's level is the planner's own
 * bookkeeping: the levels the respec's empty slots hold are handed out again among them with
 * lowestFreeLevels, powers taken earliest first. Slots kept from earlier screens can otherwise hold
 * the levels a later power needs, and that power gets levels below its own (Protector Bots, taken at
 * 12, with slots at 3 and 9). A slot holding an enhancement keeps its level (it is locked where it
 * is, as the slot screens treat it); slots after the respec level, and Leveling builds, are left as
 * they are. Each power's slots stay in level order.
 *
 * @param gd Game data.
 * @param build The build.
 * @return The build with the respec's empty slots booked again (the same build when nothing moves).
 */
export function rebookRespecSlots(gd: GameData, build: Build): Build {
  return rebookTracking(gd, build).build;
}

/**
 * Book a Respec build's slots within its respec again (rebookRespecSlots), following one ring there.
 *
 * @param gd Game data.
 * @param build The build.
 * @param track The ring to follow: its entry and its index before.
 * @return The build booked again, and the followed ring's index after (its index before when
 *   nothing moved it).
 */
function rebookTracking(
  gd: GameData,
  build: Build,
  track?: { key: string; slot: number },
): { build: Build; slot: number } {
  const unmoved = { build, slot: track?.slot ?? -1 };
  const top = build.respecTo;
  if (top === undefined) return unmoved;
  // an empty slot the respec may re-book: not the power's first slot, at or below the respec level
  const movable = (slot: Slot, i: number) => i > 0 && slot.level <= top && !slot.enh;
  const held: { key: string; owned: number; level: number }[] = [];
  for (const entry of new BuildRules(gd, build).entries()) {
    const raw = entry.key.startsWith('grant:')
      ? build.granted[Number(entry.key.slice(6))]?.slots
      : build.picks[Number(entry.key.slice(5))]?.slots;
    raw?.forEach((slot, i) => {
      if (movable(slot, i)) held.push({ key: entry.key, owned: entry.level, level: slot.level });
    });
  }
  const levels = lowestFreeLevels(
    held.map((h) => h.level),
    held.map((h) => h.owned),
    top,
  );
  if (levels.every((lv, k) => lv === held[k]!.level)) return unmoved;
  const byKey = new Map<string, { was: number[]; now: number[] }>();
  held.forEach((h, k) => {
    const v = byKey.get(h.key) ?? { was: [], now: [] };
    v.was.push(h.level);
    v.now.push(levels[k]!);
    byKey.set(h.key, v);
  });
  const updated = cloneBuild(build);
  let slot = unmoved.slot;
  for (const [key, { was, now }] of byKey) {
    now.sort((x, y) => x - y);
    // a power whose empty slots keep the same levels is left exactly as it is
    if (now.join() === [...was].sort((x, y) => x - y).join()) continue;
    const ref = slotsFor(updated, key);
    if (!ref) continue;
    let j = 0;
    // each slot with its index before, so a followed ring is found again after a re-sort
    const moved = ref.slots.map((s, i) => ({ s: movable(s, i) ? { ...s, level: now[j++]! } : s, i }));
    // bought slots stay in level order: re-sorted only when a new level breaks it (an empty slot
    // moving past a locked one), so a slotted ring moves place only then
    const sorted = moved.slice(1).every((m, i, all) => !i || all[i - 1]!.s.level <= m.s.level);
    const order = sorted ? moved : [moved[0]!, ...moved.slice(1).sort((x, y) => x.s.level - y.s.level)];
    ref.set(order.map((m) => m.s));
    if (track?.key === key) slot = order.findIndex((m) => m.i === track.slot);
  }
  return { build: updated, slot };
}

/** Remove one bought slot (index >= 1) from an entry. */
export function removeSlot(build: Build, key: string, slotIndex: number): Build {
  if (slotIndex < 1) return build;
  const updated = cloneBuild(build);
  const ref = slotsFor(updated, key);
  if (!ref) return build;
  ref.set(ref.slots.filter((_, i) => i !== slotIndex));
  return updated;
}

/** Remove the last slot an entry gained at a level (used by the slot screen's undo click). */
export function removeSlotAtLevel(build: Build, key: string, level: number): Build {
  const ref = slotsFor(build, key);
  if (!ref) return build;
  for (let i = ref.slots.length - 1; i >= 1; i--) {
    if (ref.slots[i]?.level === level) return removeSlot(build, key, i);
  }
  return build;
}

/** A slot taken off a power to place on another (takeSlot). */
export interface TakenSlot {
  build: Build; // the build without the slot
  level: number; // 0-based level of the slot taken
  enh?: SlottedEnh; // the enhancement it held, if any
}

/**
 * Take one bought slot off a power, with its enhancement, to place on another.
 *
 * The slot keeps its level, and every other slot of the power stays as it was. The power's own slot
 * (ring 0) never moves: the game gives it with the power and removes only bought ones.
 *
 * @param build The build (left as it is).
 * @param key The entry's key.
 * @param slotIndex The slot's ring there (a bought one: 1 or more).
 * @return The build without the slot, its level and its enhancement, or null when the ring isn't a
 *   bought one.
 */
export function takeSlot(build: Build, key: string, slotIndex: number): TakenSlot | null {
  // read from a copy: slotsFor makes a granted power's slot list when it has none
  const slot = slotIndex >= 1 ? slotsFor(cloneBuild(build), key)?.slots[slotIndex] : undefined;
  if (!slot) return null;
  const without = removeSlot(build, key, slotIndex);
  return slot.enh ? { build: without, level: slot.level, enh: slot.enh } : { build: without, level: slot.level };
}

/**
 * Move one ring's enhancement to another ring of the same power, the pieces between closing up; every
 * slot keeps its level.
 *
 * The game keeps no level for a slot and adds a bought slot after the others (power_AddBoostSlot);
 * the planner keeps each power's slots in level order, so a slot placed by position moves its piece,
 * not its level.
 *
 * @param build The build (left as it is).
 * @param key The entry's key.
 * @param from The ring whose piece moves (a bought one: 1 or more).
 * @param to The ring it goes to (a bought one).
 * @return The build with the pieces moved (the same build when nothing moves).
 */
export function shiftPiece(build: Build, key: string, from: number, to: number): Build {
  if (from === to || from < 1 || to < 1) return build;
  const updated = cloneBuild(build);
  const ref = slotsFor(updated, key);
  if (!ref || from >= ref.slots.length || to >= ref.slots.length) return build;
  const pieces = ref.slots.map((s) => s.enh);
  const [piece] = pieces.splice(from, 1);
  pieces.splice(to, 0, piece);
  ref.set(ref.slots.map((s, i) => (pieces[i] ? { level: s.level, enh: pieces[i] } : { level: s.level })));
  return updated;
}

// moveSlotTo's refusal for a respec's slot while some power of the respec is still to choose
export const RESPEC_UNFINISHED = 'Respec unfinished';

/** A slot dragged from one power to another (moveSlotTo). */
export interface SlotMove {
  build: Build; // the build with the slot moved, its enhancement in it when the new power takes it
  enh?: SlottedEnh; // the enhancement the slot held
  slot: number; // the slot's ring on the new power
  refusal: string | null; // why the new power can't take that enhancement (the slot went empty), or null
}

/**
 * Move one bought slot, at its own level, to another power (the desktop overview's drag).
 *
 * The slot keeps its level, so outside a respec it can only go on a power owned by then; a power
 * already full, or one that takes no enhancements, refuses it too (BuildRules.slotBlock, as the
 * slot screen does). Its enhancement goes with it when the new power can take it (enhRefusal);
 * otherwise the slot goes empty and the reason is returned, for the caller to ask first. Within a
 * Respec build's respec the empty slots are booked again (rebookRespecSlots), as after its slot
 * screen. The slot takes the place of the ring it was dropped on, or goes last (where the game adds a
 * slot) when dropped on the power itself: its piece moves there, the slots keep their level order
 * (shiftPiece).
 *
 * @param gd Game data.
 * @param build The build (left as it is).
 * @param fromKey The entry the slot is on.
 * @param slotIndex The slot's ring there (a bought one: 1 or more).
 * @param toKey The entry it goes to.
 * @param toRing The ring there it was dropped on (absent: the power itself, so it goes last).
 * @return The move, or the refusal ('Full', 'Not owned yet', RESPEC_UNFINISHED, ...) when the slot
 *   can't go there.
 */
export function moveSlotTo(
  gd: GameData,
  build: Build,
  fromKey: string,
  slotIndex: number,
  toKey: string,
  toRing?: number,
): SlotMove | { block: string } {
  const taken = takeForMove(gd, build, fromKey, slotIndex);
  if ('block' in taken) return taken;
  const { slot, rules } = taken;
  if (fromKey === toKey) return { block: 'Same power' };
  const target = rules.entries().find((e) => e.key === toKey);
  const block = target ? rules.slotBlock(target, slot.level, [slot.level], /*moving=*/ true) : 'Not owned yet';
  if (block || !target) return { block: block ?? 'Not owned yet' };
  let moved = addSlot(slot.build, toKey, slot.level, target.level);
  // the slot just added: addSlot puts it after the others of its level
  const placed = new BuildRules(gd, moved).entries().find((e) => e.key === toKey)!;
  let at = -1;
  placed.slots.forEach((s, i) => {
    if (i > 0 && s.level === slot.level) at = i;
  });
  // where it was dropped: that ring's place, or last
  const last = placed.slots.length - 1;
  const place = toRing === undefined ? last : Math.min(Math.max(toRing, 1), last);
  moved = shiftPiece(moved, toKey, at, place);
  at = place;
  const after = new BuildRules(gd, moved);
  const entry = after.entries().find((e) => e.key === toKey)!;
  const refusal = slot.enh ? after.enhRefusal(entry, at, slot.enh) : null;
  if (slot.enh && !refusal) moved = setEnh(moved, toKey, at, slot.enh, placed.level);
  // booking the respec's empty slots again can re-sort the new power's rings: the slot is followed
  if (build.respecTo !== undefined && slot.level <= build.respecTo)
    ({ build: moved, slot: at } = rebookTracking(gd, moved, { key: toKey, slot: at }));
  return slot.enh ? { build: moved, enh: slot.enh, slot: at, refusal } : { build: moved, slot: at, refusal };
}

/**
 * Take a bought slot off its power for a move, refusing what moveSlotTo refuses whatever the new power.
 *
 * @param gd Game data.
 * @param build The build (left as it is).
 * @param fromKey The entry the slot is on.
 * @param slotIndex The slot's ring there.
 * @return The slot taken, with the rules of the build without it, or the refusal.
 */
function takeForMove(
  gd: GameData,
  build: Build,
  fromKey: string,
  slotIndex: number,
): { slot: TakenSlot; rules: BuildRules } | { block: string } {
  const slot = takeSlot(build, fromKey, slotIndex);
  if (!slot) return { block: 'Same power' };
  // a respec places its slots once every power of it is chosen (the store's editSlots says the same)
  const end = build.respecTo;
  if (
    end !== undefined &&
    slot.level <= end &&
    build.picks.some((p, i) => !p && (gd.core.schedule.power[i] ?? 99) <= end)
  )
    return { block: RESPEC_UNFINISHED };
  return { slot, rules: new BuildRules(gd, slot.build) };
}

/**
 * The powers a bought slot can be dragged to: the ones moveSlotTo takes it on, worked out over one
 * look at the build without the slot (the drag's glowing bars).
 *
 * @param gd Game data.
 * @param build The build.
 * @param fromKey The entry the slot is on.
 * @param slotIndex The slot's ring there.
 * @return The entries' keys.
 */
export function moveTargets(gd: GameData, build: Build, fromKey: string, slotIndex: number): string[] {
  const taken = takeForMove(gd, build, fromKey, slotIndex);
  if ('block' in taken) return [];
  const { slot, rules } = taken;
  return rules
    .entries()
    .filter((e) => e.key !== fromKey && rules.slotBlock(e, slot.level, [slot.level], /*moving=*/ true) === null)
    .map((e) => e.key);
}

/**
 * Place (or clear) an enhancement in a slot of a build the caller owns (a copy), in place.
 *
 * @param updated The build to change.
 * @param key The entry's key.
 * @param slotIndex The slot's index in the entry.
 * @param enh The enhancement, or undefined to empty the slot.
 * @param freeLevel Level of the entry's free slot (needed when the slot list doesn't exist yet).
 * @return False when the entry or the slot is not there: the build is left as it was.
 */
function placeEnh(
  updated: Build,
  key: string,
  slotIndex: number,
  enh: SlottedEnh | undefined,
  freeLevel: number,
): boolean {
  const [kind, raw] = key.split(':');
  // slotsFor makes a granted power's state on demand: taken out again when nothing is placed
  const made = kind === 'grant' && !(Number(raw) in updated.granted);
  const ref = slotsFor(updated, key);
  const slots = ref ? (ref.slots.length ? [...ref.slots] : [{ level: freeLevel }]) : undefined;
  const slot = slots?.[slotIndex];
  if (!ref || !slots || !slot) {
    if (made) delete updated.granted[Number(raw)];
    return false;
  }
  slots[slotIndex] = enh ? { level: slot.level, enh } : { level: slot.level };
  ref.set(slots);
  return true;
}

/**
 * Place (or clear) an enhancement in a slot.
 *
 * @param freeLevel Level of the entry's free slot (needed when the slot list doesn't exist yet).
 */
export function setEnh(
  build: Build,
  key: string,
  slotIndex: number,
  enh: SlottedEnh | undefined,
  freeLevel: number,
): Build {
  const updated = cloneBuild(build);
  return placeEnh(updated, key, slotIndex, enh, freeLevel) ? updated : build;
}

/** One enhancement to place with setEnhs. */
export interface EnhChange {
  key: string; // the entry's key
  slot: number; // the slot's index in the entry
  enh: SlottedEnh | undefined; // the enhancement, or undefined to empty the slot
  freeLevel: number; // level of the entry's free slot
}

/**
 * Place several enhancements, as setEnh would one after another, with one copy of the build.
 *
 * @param build The build (left as it is).
 * @param changes What goes where, in order; one whose entry or slot is not there is passed over.
 * @return The new build, or `build` itself when nothing was placed.
 */
export function setEnhs(build: Build, changes: readonly EnhChange[]): Build {
  if (!changes.length) return build;
  const updated = cloneBuild(build);
  let placed = false;
  // each enhancement is copied, so the build shares nothing with the list it was made from
  for (const change of changes) {
    const enh = change.enh ? { ...change.enh } : undefined;
    placed = placeEnh(updated, change.key, change.slot, enh, change.freeLevel) || placed;
  }
  return placed ? updated : build;
}

/** Switch a power's totals contribution on or off (undefined restores the default). */
export function setOn(build: Build, key: string, on: boolean | undefined): Build {
  const updated = cloneBuild(build);
  const { kind, keyNumber } = parseEntryKey(key);
  if (kind === 'pick' && updated.picks[keyNumber]) updated.picks[keyNumber]!.on = on;
  if (kind === 'grant') (updated.granted[keyNumber] ??= { slots: [] }).on = on;
  return updated;
}

/**
 * Switch a pet power's share of the pets' stats on or off (the pet pane).
 *
 * @param build Build.
 * @param name The pet power's full name.
 * @param on Whether it counts; undefined restores its default (petPowerDefault).
 * @return The build with the switch set.
 */
export function setPetOn(build: Build, name: string, on: boolean | undefined): Build {
  const updated = cloneBuild(build);
  const petOn = { ...(updated.petOn ?? {}) };
  if (on === undefined) delete petOn[name];
  else petOn[name] = on;
  if (Object.keys(petOn).length) updated.petOn = petOn;
  else delete updated.petOn;
  return updated;
}

/** Drop picks and slots above a level (the wizard's Back step). */
export function truncateAbove(build: Build, level: number): Build {
  const updated = cloneBuild(build);
  updated.picks = updated.picks.map((p) => (p && p.level > level ? null : p));
  for (const pick of updated.picks) if (pick) pick.slots = pick.slots.filter((s, i) => i === 0 || s.level <= level);
  for (const granted of Object.values(updated.granted))
    granted.slots = granted.slots.filter((s, i) => i === 0 || s.level <= level);
  return updated;
}

/**
 * Switch on one power of an exclusive toggle group and the rest off (they default to off, so
 * the others go back to their default).
 *
 * @param build Build.
 * @param members Power ids of the group.
 * @param chosen The power to switch on, or undefined for none.
 */
export function setExclusive(build: Build, members: number[], chosen: number | undefined): Build {
  const updated = cloneBuild(build);
  for (const pid of members) {
    const granted = (updated.granted[pid] ??= { slots: [] });
    granted.on = pid === chosen ? true : undefined;
  }
  return updated;
}
