/**
 * Respec build type: the step order (every power, then the slots, with slot levels merged the way
 * uiReSpec.c merges them), the wizard walking it through the store, and the build field in links
 * and checks.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { rebookRespecSlots } from '../src/engine/actions.ts';
import { newBuild } from '../src/engine/build.ts';
import { BuildRules } from '../src/engine/rules.ts';
import { levelSteps, respecSteps, stepSlotLevels } from '../src/engine/schedule.ts';
import { checkBuild } from '../src/engine/validate.ts';
import { decodeShare, encodeShare } from '../src/io/share.ts';
import { currentPick, previewBuild, respecUnfinished, stepsOf, useStore } from '../src/state/store.ts';
import { loadData, pid, sid } from './helpers/data.ts';

vi.setConfig({ testTimeout: 30_000 }); // the wizard's tests walk a whole respec through the store: 3 to 5 s each

const gd = loadData();
const steps = levelSteps(gd.core);
const SLOTS = gd.core.schedule.slot.length;

/**
 * Starts a new Blaster (Fire Blast, Fire Manipulation) in the store, from an empty setup screen.
 *
 * @param respecTo The level the Respec build is made for (0-based), or undefined for a leveling build.
 */
const start = (respecTo: number | undefined) => {
  useStore.setState({ gd, steps, build: undefined, level: undefined, screenId: 'setup' });
  useStore.getState().startBuild({
    name: 'Respec',
    at: gd.archetypeByName.get('class_blaster')!.id,
    origin: gd.core.origins[0]!.id,
    alignment: 'Hero',
    primary: sid(gd, 'Blaster_Ranged.Fire_Blast'),
    secondary: sid(gd, 'Blaster_Support.Fire_Manipulation'),
    respecTo,
  });
};

/** Take the first legal power on the current power screen and press Next. */
const chooseAndNext = () => {
  const s = useStore.getState();
  const l = s.level!;
  const pickIndex = currentPick(s.steps, l);
  const rules = new BuildRules(gd, l.base);
  let chosen = rules
    .setOptions(pickIndex)
    .flatMap((o) => o.powers)
    .find((o) => o.state === 'available')?.power.id;
  if (chosen === undefined) {
    for (const c of rules.newSetChoices('pool', pickIndex).filter((c) => !c.block)) {
      chosen = c.powerSet.p.map((pid) => rules.powerOption(pid, pickIndex)).find((o) => o.state === 'available')
        ?.power.id;
      if (chosen !== undefined) break;
    }
  }
  expect(chosen, `a legal power at pick ${pickIndex}`).toBeDefined();
  s.choosePower(chosen);
  useStore.getState().finishLevel();
};

/** Place every slot of the current slot screen (spread over the powers) and press Next. */
const slotAndNext = () => {
  const l0 = useStore.getState().level!;
  const step = stepsOf(steps, l0)[l0.step]!;
  const levels = stepSlotLevels(step);
  for (let k = 0; k < 200; k++) {
    const rules = new BuildRules(gd, previewBuild(gd, steps, useStore.getState().level!));
    if (rules.slotsLeft(levels) <= 0) break;
    const cands = rules.entries().filter((e) => rules.slotBlock(e, step.level, levels) === null);
    expect(cands.length, `somewhere to put a slot at level ${step.level + 1}`).toBeGreaterThan(0);
    useStore.getState().addPendingSlot(cands[k % cands.length]!.key);
  }
  useStore.getState().finishLevel();
};

describe("booking a respec's slots again (rebookRespecSlots)", () => {
  const P = gd.core.schedule.power;
  const RECHARGE_BOOST = pid(gd, 'Boosts.Crafted_Recharge.Crafted_Recharge');
  const HASTEN = pid(gd, 'Pool.Speed.Hasten');
  /**
   * A Blaster whose Hasten (pick 6) holds empty slots at levels 2 and 41 and a slotted one at 28,
   * its level 1 power one at 20.
   */
  const blaster = (respecTo: number | undefined) => {
    const build = newBuild({
      dataVersion: gd.core.manifest.dataVersion,
      name: 'Rebook',
      at: gd.archetypeByName.get('class_blaster')!.id,
      origin: gd.core.origins[0]!.id,
      alignment: 'Hero',
      primary: sid(gd, 'Blaster_Ranged.Fire_Blast'),
      secondary: sid(gd, 'Blaster_Support.Fire_Manipulation'),
      pickCount: P.length,
      server: gd.serverId,
      respecTo,
    });
    build.picks[0] = {
      power: pid(gd, 'Blaster_Ranged.Fire_Blast.Flares'),
      level: P[0]!,
      slots: [{ level: P[0]! }, { level: 20 }],
    };
    build.picks[6] = {
      power: HASTEN,
      level: P[6]!,
      slots: [
        { level: P[6]! },
        { level: 2 },
        { level: 28, enh: { boost: RECHARGE_BOOST, ioLevel: 49 } },
        { level: 40 },
      ],
    };
    return build;
  };

  it("gives each empty slot a level at or after its power's when the respec's levels allow it", () => {
    const build = rebookRespecSlots(gd, blaster(29));
    expect(build.picks[0]!.slots.map((s) => s.level)).toEqual([P[0], 2]);
    // Hasten's: the slotted one keeps its level (locked), the level 41 one (after the respec) stays
    expect(build.picks[6]!.slots.map((s) => s.level)).toEqual([P[6], 20, 28, 40]);
    expect(build.picks[6]!.slots.map((s) => s.enh?.boost)).toEqual([undefined, undefined, RECHARGE_BOOST, undefined]);
  });

  it('keeps a slotted slot where it is, the empty ones moving round it in level order', () => {
    const build = blaster(29);
    // the empty slot below Hasten's level is the only one to move: to 20, past nothing
    build.picks[6]!.slots = [
      { level: P[6]! },
      { level: 2 },
      { level: 15, enh: { boost: RECHARGE_BOOST, ioLevel: 49 } },
    ];
    const after = rebookRespecSlots(gd, build);
    expect(after.picks[6]!.slots.map((s) => [s.level, s.enh?.boost])).toEqual([
      [P[6], undefined],
      [15, RECHARGE_BOOST],
      [20, undefined],
    ]);
  });

  it('leaves a Leveling build, and a respec already booked so, as they are', () => {
    const leveling = blaster(undefined);
    expect(rebookRespecSlots(gd, leveling)).toBe(leveling);
    const done = rebookRespecSlots(gd, blaster(29));
    expect(rebookRespecSlots(gd, done)).toBe(done);
  });
});

describe('respec step order (uiReSpec.c)', () => {
  const flow = respecSteps(steps, 49);
  const firstSlot = flow.findIndex((s) => !s.picks.length);

  it('asks for every power before any slot', () => {
    expect(flow.slice(0, firstSlot).every((s) => s.picks.length && s.slots === 0)).toBe(true);
    expect(flow.slice(firstSlot).every((s) => !s.picks.length && s.slots > 0)).toBe(true);
    // level 1's secondary (pick 1) comes before its primary (pick 0); then index order
    expect(flow.slice(0, firstSlot).flatMap((s) => s.picks)).toEqual([
      1,
      0,
      ...gd.core.schedule.power.map((_, i) => i).slice(2),
    ]);
    expect(flow.reduce((n, s) => n + s.slots, 0)).toBe(SLOTS);
  });

  it('puts every slot on one screen at the respec level (Homecoming)', () => {
    const slotSteps = flow.slice(firstSlot);
    expect(slotSteps).toHaveLength(1);
    expect(slotSteps[0]!.level).toBe(49);
    expect(slotSteps[0]!.slotLevels).toEqual([...gd.core.schedule.slot].sort((x, y) => x - y));
  });

  it('stops at the respec level', () => {
    const to30 = respecSteps(steps, 29);
    expect(Math.max(...to30.map((s) => s.level))).toBeLessThanOrEqual(29);
    expect(to30.flatMap((s) => s.picks).every((k) => gd.core.schedule.power[k]! <= 29)).toBe(true);
  });
});

describe('the respec wizard', () => {
  beforeEach(() => start(49));

  it('walks every power, then every slot screen, to a valid level 50 build', () => {
    const flow = useStore.getState().level!.flow!;
    const powers = flow.filter((s) => s.picks.length).reduce((n, s) => n + s.picks.length, 0);
    for (let i = 0; i < powers; i++) {
      expect(useStore.getState().level!.sub).toBe('power');
      chooseAndNext();
    }
    // every pick is made before the first slot screen
    expect(useStore.getState().level!.sub).toBe('slots');
    expect(useStore.getState().build!.picks.every((p) => p)).toBe(true);
    while (useStore.getState().screenId === 'level') slotAndNext();
    const build = useStore.getState().build!;
    expect(useStore.getState().screenId).toBe('overview');
    const rules = new BuildRules(gd, build);
    expect(rules.issues()).toEqual([]);
    expect(rules.slotsLeft([...new Set(gd.core.schedule.slot)])).toBe(0);
    expect(build.respecTo).toBe(49);
    expect(respecUnfinished(gd, build, steps)).toBe(false);
  });

  it('asks the level 1 secondary power first, with the primary column locked', () => {
    const s = useStore.getState();
    expect(currentPick(s.steps, s.level!)).toBe(1);
    const rules = new BuildRules(gd, s.level!.base);
    const options = rules.setOptions(1);
    expect(
      options
        .filter((o) => o.column === 0)
        .flatMap((o) => o.powers)
        .every((o) => o.state !== 'available'),
    ).toBe(true);
    expect(
      options
        .filter((o) => o.column === 1)
        .flatMap((o) => o.powers)
        .filter((o) => o.state === 'available').length,
    ).toBe(2);
    chooseAndNext();
    expect(currentPick(steps, useStore.getState().level!)).toBe(0);
  });

  it('Back from level 2 to the level 1 primary keeps the secondary chosen before it', () => {
    chooseAndNext(); // secondary (pick 1)
    chooseAndNext(); // primary (pick 0)
    useStore.getState().backLevel(); // from pick 2 back to pick 0
    const l = useStore.getState().level!;
    expect(currentPick(steps, l)).toBe(0);
    expect(l.base.picks[1]).not.toBeNull();
    expect(l.pendingPower).toBeDefined();
  });

  it('a respec with only its secondary chosen still reloads', () => {
    chooseAndNext();
    const build = useStore.getState().build!;
    expect(build.picks[1]).not.toBeNull();
    expect(build.picks[0]).toBeNull();
    expect(checkBuild(gd, build).build).not.toBeNull();
  });

  it('Back from the first slot screen returns to the last power with every pick kept', () => {
    const flow = useStore.getState().level!.flow!;
    const powers = flow.filter((s) => s.picks.length).reduce((n, s) => n + s.picks.length, 0);
    for (let i = 0; i < powers; i++) chooseAndNext();
    useStore.getState().addPendingSlot('pick:0');
    useStore.getState().backLevel();
    const l = useStore.getState().level!;
    expect(l.sub).toBe('power');
    expect(currentPick(steps, l)).toBe(gd.core.schedule.power.length - 1);
    expect(l.pendingPower).toBeDefined(); // the last pick comes back selected
    expect(l.base.picks.filter((p) => p).length).toBe(gd.core.schedule.power.length - 1);
  });

  it('lets any power take any slot: all of them on the last powers is a valid build', () => {
    const flow = useStore.getState().level!.flow!;
    const powers = flow.filter((s) => s.picks.length).reduce((n, s) => n + s.picks.length, 0);
    for (let i = 0; i < powers; i++) chooseAndNext();
    const l0 = useStore.getState().level!;
    const step = stepsOf(steps, l0)[l0.step]!;
    const levels = stepSlotLevels(step);
    // fill the latest picks first: far more slots than leveling could give them
    const late = new BuildRules(gd, l0.base)
      .entries()
      .filter((e) => e.source === 'pick')
      .sort((a, b) => b.level - a.level);
    for (const entry of late) {
      for (;;) {
        const rules = new BuildRules(gd, previewBuild(gd, steps, useStore.getState().level!));
        const current = rules.entries().find((x) => x.key === entry.key)!;
        if (rules.slotsLeft(levels) <= 0 || rules.slotBlock(current, step.level, levels) !== null) break;
        useStore.getState().addPendingSlot(entry.key);
      }
    }
    const last = gd.core.schedule.power.length - 1;
    expect(
      new BuildRules(gd, previewBuild(gd, steps, useStore.getState().level!))
        .entries()
        .find((x) => x.key === `pick:${last}`)!.slots.length,
    ).toBe(6);
    while (useStore.getState().screenId === 'level') slotAndNext();
    const build = useStore.getState().build!;
    const rules = new BuildRules(gd, build);
    expect(rules.entries().find((x) => x.key === `pick:${last}`)!.slots.length).toBe(6);
    expect(rules.slotsLeft([...new Set(gd.core.schedule.slot)])).toBe(0);
    expect(rules.issues()).toEqual([]);
    // the same slots on a leveling build break the leveling rule
    expect(
      new BuildRules(gd, { ...build, respecTo: undefined })
        .issues()
        .some((i) => i.message === 'Slot is below the power level'),
    ).toBe(true);
  });

  it('reopening a slot level on a finished respec shows just that level, its slots free to go on any power', () => {
    const flow = useStore.getState().level!.flow!;
    const powers = flow.filter((s) => s.picks.length).reduce((n, s) => n + s.picks.length, 0);
    for (let i = 0; i < powers; i++) chooseAndNext();
    while (useStore.getState().screenId === 'level') slotAndNext();
    const done = useStore.getState().build!;
    const level = gd.core.schedule.slot[0]!;
    const grantedAtLevel = new BuildRules(gd, done).slotsGranted(level);
    useStore.getState().editSlots(level);
    const l = useStore.getState().level!;
    expect(l.mode).toBe('edit');
    expect(l.flow).toBeUndefined(); // the leveling slot screen for that one level
    expect(l.pendingSlots).toHaveLength(grantedAtLevel); // only the slots booked at that level
    // move one to the last power, taken long after that level
    useStore.getState().removePendingSlot(0);
    const last = gd.core.schedule.power.length - 1;
    const rules = new BuildRules(gd, previewBuild(gd, steps, useStore.getState().level!));
    const lastEntry = rules.entries().find((x) => x.key === `pick:${last}`)!;
    expect(lastEntry.level).toBeGreaterThan(level);
    const before = lastEntry.slots.length;
    if (before < 6) {
      expect(rules.slotBlock(lastEntry, level)).toBeNull();
      useStore.getState().addPendingSlot(lastEntry.key);
    }
    useStore.getState().finishLevel();
    const after = useStore.getState().build!;
    expect(useStore.getState().screenId).toBe('overview');
    expect(new BuildRules(gd, after).issues()).toEqual([]);
    // How many of the last pick's bought slots are booked at `level`.
    const atLevelOnLast = (build: typeof done) =>
      build.picks[last]!.slots.filter((sl, i) => i > 0 && sl.level === level).length;
    if (before < 6) expect(atLevelOnLast(after)).toBe(atLevelOnLast(done) + 1);
    // a leveling build still can't put a level-3 slot on a power it doesn't own yet
    expect(new BuildRules(gd, { ...after, respecTo: undefined }).slotBlock(lastEntry, level)).toBe('Not owned yet');
  });

  it('reopening slots with an enhancement placed keeps every slot level within what it grants', () => {
    const flow = useStore.getState().level!.flow!;
    const powers = flow.filter((s) => s.picks.length).reduce((n, s) => n + s.picks.length, 0);
    for (let i = 0; i < powers; i++) chooseAndNext();
    while (useStore.getState().screenId === 'level') slotAndNext();
    // put an enhancement in the last bought slot of a pick that has one
    const leveled = useStore.getState().build!;
    const k = leveled.picks.findIndex((p) => p && p.slots.length > 2);
    const pick = leveled.picks[k]!;
    const lastSlot = pick.slots.length - 1;
    const enhanced = {
      ...leveled,
      picks: leveled.picks.map((each, i) =>
        i === k
          ? {
              ...pick,
              slots: pick.slots.map((slot, j) =>
                j === lastSlot
                  ? { ...slot, enh: { boost: pid(gd, 'Boosts.Crafted_Damage.Crafted_Damage'), ioLevel: 49 } }
                  : slot,
              ),
            }
          : each,
      ),
    };
    useStore.getState().setBuild(enhanced);
    expect(new BuildRules(gd, enhanced).issues()).toEqual([]);
    useStore.getState().editSlots(gd.core.schedule.slot[0]!);
    useStore.getState().finishLevel();
    const after = useStore.getState().build!;
    expect(new BuildRules(gd, after).issues()).toEqual([]);
    expect(after.picks[k]!.slots[lastSlot]!.enh).toBeDefined();
  });

  it("won't open the slot screen while a respec still has powers to choose", () => {
    (globalThis as { window?: unknown }).window ??= globalThis; // notify() uses window.setTimeout
    chooseAndNext();
    chooseAndNext();
    useStore.getState().stopHere(false);
    useStore.getState().editSlots(gd.core.schedule.slot[0]!);
    expect(useStore.getState().screenId).toBe('overview');
    expect(useStore.getState().notice?.text).toMatch(/Continue Respec/);
  });

  it('a respec stopped part-way picks up where it stopped', () => {
    chooseAndNext();
    chooseAndNext();
    useStore.getState().stopHere(false);
    const stopped = useStore.getState().build!;
    expect(respecUnfinished(gd, stopped, steps)).toBe(true);
    useStore.getState().continueLeveling();
    const l = useStore.getState().level!;
    expect(l.flow).toBeDefined();
    expect(currentPick(steps, l)).toBe(2);
  });
});

describe('a respec to a lower level', () => {
  it('ends at that level', () => {
    start(29);
    const flow = useStore.getState().level!.flow!;
    expect(useStore.getState().build!.endLevel).toBe(29);
    const powers = flow.filter((s) => s.picks.length).reduce((n, s) => n + s.picks.length, 0);
    for (let i = 0; i < powers; i++) chooseAndNext();
    while (useStore.getState().screenId === 'level') slotAndNext();
    const build = useStore.getState().build!;
    expect(build.picks.every((p, i) => (gd.core.schedule.power[i]! <= 29 ? p : !p))).toBe(true);
    expect(new BuildRules(gd, build).issues()).toEqual([]);
  });
});

describe('the build type in links and checks', () => {
  // A Respec Blaster build made for level 35 (respecTo 34, 0-based), with no picks.
  const base = () =>
    newBuild({
      dataVersion: gd.core.manifest.dataVersion,
      at: gd.archetypeByName.get('class_blaster')!.id,
      origin: gd.core.origins[0]!.id,
      alignment: 'Hero',
      primary: sid(gd, 'Blaster_Ranged.Fire_Blast'),
      secondary: sid(gd, 'Blaster_Support.Fire_Manipulation'),
      pickCount: gd.core.schedule.power.length,
      respecTo: 34,
    });
  it('round-trips through a share link; leveling builds carry none', async () => {
    expect((await decodeShare(await encodeShare(base()))).respecTo).toBe(34);
    const leveling = { ...base(), respecTo: undefined, endLevel: undefined };
    expect((await decodeShare(await encodeShare(leveling))).respecTo).toBeUndefined();
  });
  it('survives checkBuild, and a bad value is dropped', () => {
    const build = base();
    build.picks[0] = { power: gd.powerset(build.primary).p[0]!, level: 0, slots: [{ level: 0 }] };
    expect(checkBuild(gd, build).build?.respecTo).toBe(34);
    expect(checkBuild(gd, { ...build, respecTo: 77 }).build?.respecTo).toBeUndefined();
  });
});
