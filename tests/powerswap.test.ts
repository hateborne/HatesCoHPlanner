/**
 * Swapping a power from the overview (store.finishSwap): the question listing the enhancements a
 * swap drops and keeps, Cancel staying on the power screen, the freed-slot screen, Advanced
 * Respec, which asks nothing, and the swaps refused because they would break a later pick.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { brokenPicks, earlierOption, laterPick, swapOption, swapPreview } from '../src/engine/actions.ts';
import { newBuild, type Build } from '../src/engine/build.ts';
import { BuildRules } from '../src/engine/rules.ts';
import { levelSteps } from '../src/engine/schedule.ts';
import { decodeShare } from '../src/io/share.ts';
import { autoAdvanceReady, previewBuild, useStore } from '../src/state/store.ts';
import { loadData, pid, sid } from './helpers/data.ts';

const gd = loadData();
const steps = levelSteps(gd.core);
const P = gd.core.schedule.power;
const DAMAGE_BOOST = pid(gd, 'Boosts.Crafted_Damage.Crafted_Damage');
const RECHARGE_BOOST = pid(gd, 'Boosts.Crafted_Recharge.Crafted_Recharge');
const BOLT = pid(gd, 'Peacebringer_Offensive.Luminous_Blast.Gleaming_Bolt');
const INNER_LIGHT = pid(gd, 'Peacebringer_Offensive.Luminous_Blast.Build_Up');
const QUANTUM = pid(gd, 'Peacebringer_Defensive.Luminous_Aura.Quantum_Boost');
// the first two levels the schedule grants slots at (0-based)
const [S1, S2] = [...new Set(gd.core.schedule.slot)];

/** A Peacebringer: Gleaming Bolt (Damage, Recharge, an empty slot) and Incandescence (two bought slots). */
function peacebringer(respecTo?: number): Build {
  const build = newBuild({
    dataVersion: gd.core.manifest.dataVersion,
    name: 'Nova',
    at: gd.archetypeByName.get('class_peacebringer')!.id,
    origin: gd.core.origins[0]!.id,
    alignment: 'Hero',
    primary: sid(gd, 'Peacebringer_Offensive.Luminous_Blast'),
    secondary: sid(gd, 'Peacebringer_Defensive.Luminous_Aura'),
    pickCount: P.length,
    server: gd.serverId,
    respecTo,
  });
  build.picks[0] = {
    power: BOLT,
    level: P[0]!,
    slots: [
      { level: 0, enh: { boost: DAMAGE_BOOST, ioLevel: 49 } },
      { level: S1!, enh: { boost: RECHARGE_BOOST, ioLevel: 49 } },
      { level: S1! },
    ],
  };
  build.picks[1] = {
    power: pid(gd, 'Peacebringer_Defensive.Luminous_Aura.Incandescence'),
    level: P[1]!,
    slots: [{ level: 0 }, { level: S2! }, { level: S2! }],
  };
  return build;
}

// Waits one timer turn so the store's pending work can finish.
const tick = () => new Promise((r) => setTimeout(r, 0));
// The store's current state.
const store = () => useStore.getState();

/** Open the overview on a build and reopen one of its picks with another power chosen. */
function swap(build: Build, pickIndex: number, powerId: number, advanced = false) {
  useStore.setState({
    gd,
    steps,
    build,
    screenId: 'overview',
    level: undefined,
    confirmDialog: null,
    advancedRespec: advanced,
  });
  store().editPick(pickIndex);
  store().choosePower(powerId);
  store().finishLevel();
}

beforeEach(() => useStore.setState({ confirmDialog: null, level: undefined }));

describe('swapping a power on the overview', () => {
  it('asks first, naming the powers and the enhancements dropped and kept', async () => {
    swap(peacebringer(), 0, INNER_LIGHT);
    const c = store().confirmDialog!;
    expect(c.title).toBe('Change power?');
    expect(c.text).toBe(
      'Changing Gleaming Bolt to Inner Light for the level 1 power choice will drop the following enhancements:',
    );
    expect(c.highlight).toEqual(['Gleaming Bolt', 'Inner Light']);
    expect(c.sections).toEqual([
      { heading: '', lines: ['Invention: Damage (50)'] },
      { heading: 'The following enhancements will be kept:', lines: ['Invention: Recharge Reduction (50)'] },
    ]);
    // Cancel stays on the power screen with nothing changed
    store().closeConfirm(false);
    await tick();
    expect(store().screenId).toBe('level');
    expect(store().build!.picks[0]!.power).toBe(BOLT);
    // OK makes the change
    store().finishLevel();
    store().closeConfirm(true);
    await tick();
    expect(store().screenId).toBe('overview');
    expect(store().build!.picks[0]!.power).toBe(INNER_LIGHT);
    expect(store().build!.picks[0]!.slots.map((s) => s.enh?.boost)).toEqual([undefined, RECHARGE_BOOST, undefined]);
  });

  it("asks nothing when the swap drops nothing (a power that isn't slotted)", async () => {
    swap(peacebringer(), 1, pid(gd, 'Peacebringer_Defensive.Luminous_Aura.Shining_Shield'));
    expect(store().confirmDialog).toBeNull();
    expect(store().screenId).toBe('overview');
  });

  it('takes the player to the slots it freed, each keeping its level', async () => {
    swap(peacebringer(), 1, QUANTUM);
    expect(store().confirmDialog!.text).toMatch(
      /^Changing Incandescence to Quantum Acceleration for the level 1 power choice frees 2 enhancement slots\. You'll place them next\.$/,
    );
    store().closeConfirm(true);
    await tick();
    const l = store().level!;
    expect([l.sub, l.mode, l.freed]).toEqual(['slots', 'edit', true]);
    expect(l.flow![0]!.slotLevels).toEqual([S2, S2]);
    store().addPendingSlot('pick:0');
    store().addPendingSlot('pick:0');
    store().finishLevel();
    const build = store().build!;
    expect(store().screenId).toBe('overview');
    expect(build.picks[1]!.slots).toEqual([]);
    expect(build.picks[0]!.slots.map((s) => s.level)).toEqual([0, S1, S1, S2, S2]);
  });

  it('Cancel on the freed-slot screen undoes the whole swap', async () => {
    const build = peacebringer();
    swap(build, 1, QUANTUM);
    store().closeConfirm(true);
    await tick();
    store().cancelLevel();
    expect(store().screenId).toBe('overview');
    expect(store().build).toBe(build);
  });

  it('asks nothing in Advanced Respec (a Respec build only)', async () => {
    swap(peacebringer(49), 0, INNER_LIGHT, /*advanced=*/ true);
    expect(store().confirmDialog).toBeNull();
    expect(store().build!.picks[0]!.power).toBe(INNER_LIGHT);
    swap(peacebringer(49), 1, QUANTUM, /*advanced=*/ true);
    expect(store().confirmDialog).toBeNull();
    expect(store().level!.freed).toBe(true);
    // a leveling build still asks
    swap(peacebringer(), 0, INNER_LIGHT, /*advanced=*/ true);
    expect(store().confirmDialog).not.toBeNull();
  });
});

describe('taking a power the build has later at an earlier pick', () => {
  const GLINT = pid(gd, 'Peacebringer_Offensive.Luminous_Blast.Glinting_Eye');
  const CJ = pid(gd, 'Pool.Leaping.Combat_Jumping');
  // a slot level between picks 3 and 6, and one after pick 6
  const slotBetween = gd.core.schedule.slot.find((l) => l > P[3]! && l < P[6]!)!;
  const slotAfter = gd.core.schedule.slot.find((l) => l > P[6]!)!;

  /** Combat Jumping at pick 3 (a slot gained before pick 6 and one after), Glinting Eye at pick 6. */
  function makeBuild(respecTo?: number): Build {
    const build = peacebringer(respecTo);
    build.picks[3] = {
      power: CJ,
      level: P[3]!,
      slots: [
        { level: P[3]!, enh: { boost: RECHARGE_BOOST, ioLevel: 49 } },
        { level: slotBetween, enh: { boost: RECHARGE_BOOST, ioLevel: 49 } },
        { level: slotAfter },
      ],
    };
    build.picks[6] = {
      power: GLINT,
      level: P[6]!,
      slots: [{ level: P[6]!, enh: { boost: DAMAGE_BOOST, ioLevel: 49 } }],
    };
    return build;
  }

  it('offers the later power on the earlier pick', () => {
    swap(makeBuild(), 3, GLINT);
    // it was offered: chosen and Finish pressed, the question is up
    expect(store().confirmDialog).not.toBeNull();
  });

  it('a leveling build moves the old power up, freeing the slots gained before its new level', async () => {
    swap(makeBuild(), 3, GLINT);
    const c = store().confirmDialog!;
    expect(c.text).toBe(
      `Taking Glinting Eye at level ${P[3]! + 1} moves Combat Jumping to level ${P[6]! + 1}. It frees 1 enhancement slot gained before level ${P[6]! + 1}; you'll place it next. The following enhancements will be dropped:`,
    );
    expect(c.sections).toEqual([{ heading: '', lines: ['Invention: Recharge Reduction (50)'] }]);
    store().closeConfirm(true);
    await tick();
    const l = store().level!;
    expect(l.freed).toBe(true);
    expect(l.flow![0]!.slotLevels).toEqual([slotBetween]);
    const build = l.base;
    expect(build.picks[3]).toEqual({
      power: GLINT,
      level: P[3],
      slots: [{ level: P[3], enh: { boost: DAMAGE_BOOST, ioLevel: 49 } }],
    });
    expect(build.picks[6]).toEqual({
      power: CJ,
      level: P[6],
      slots: [{ level: P[6], enh: { boost: RECHARGE_BOOST, ioLevel: 49 } }, { level: slotAfter }],
      on: undefined,
    });
  });

  it('a leveling build refuses when the old power cannot be taken at the later level', async () => {
    const build = makeBuild();
    // four other pools between the two picks: Combat Jumping's would be a fifth
    build.picks[4] = { power: pid(gd, 'Pool.Speed.Hasten'), level: P[4]!, slots: [{ level: P[4]! }] };
    build.picks[5] = { power: pid(gd, 'Pool.Fighting.Boxing'), level: P[5]!, slots: [{ level: P[5]! }] };
    build.picks[7] = { power: pid(gd, 'Pool.Leadership.Assault'), level: P[7]!, slots: [{ level: P[7]! }] };
    build.picks[8] = { power: pid(gd, 'Pool.Flight.Combat_Flight'), level: P[8]!, slots: [{ level: P[8]! }] };
    build.picks[9] = { power: GLINT, level: P[9]!, slots: [{ level: P[9]! }] };
    build.picks[6] = null;
    swap(build, 3, GLINT);
    const c = store().confirmDialog!;
    expect(c.title).toBe("Can't swap these powers");
    expect(c.text).toMatch(
      /^Taking Glinting Eye at level 4 would move Combat Jumping to level \d+, but Combat Jumping can't be taken there: /,
    );
    store().closeConfirm(true);
    await tick();
    expect(store().screenId).toBe('level');
    expect(store().level!.sub).toBe('power');
    expect(store().build).toBe(build);
  });

  it('a Respec build empties the later pick and has the old power chosen there again', async () => {
    const orig = makeBuild(49);
    swap(orig, 3, GLINT);
    const c = store().confirmDialog!;
    expect(c.text).toBe(
      `Selecting Glinting Eye instead of Combat Jumping at level ${P[3]! + 1} will require that Combat Jumping be reselected at level ${P[6]! + 1}, as well as reinserting enhancement slots.`,
    );
    expect(c.sections).toEqual([
      {
        heading: 'The following enhancements will be dropped:',
        lines: ['Invention: Recharge Reduction (50)', 'Invention: Recharge Reduction (50)'],
      },
    ]);
    store().closeConfirm(true);
    await tick();
    // the level-10 power screen, Combat Jumping offered first
    let l = store().level!;
    expect([l.sub, l.mode, l.pendingPower, l.chain?.freed]).toEqual(['power', 'edit', CJ, [slotBetween, slotAfter]]);
    expect(l.base.picks[6]).toBeNull();
    store().finishLevel();
    await tick();
    // then the freed slots
    l = store().level!;
    expect(l.freed).toBe(true);
    expect(l.flow![0]!.slotLevels).toEqual([slotBetween, slotAfter]);
    expect(l.base.picks[6]).toEqual({ power: CJ, level: P[6], slots: [], on: undefined });
    // Cancel undoes it all
    store().cancelLevel();
    expect(store().build).toBe(orig);
  });

  it('greys a later power that cannot be taken this early, saying why', () => {
    const build = makeBuild();
    // the primary's power that opens latest
    const powerSet = gd.powerset(sid(gd, 'Peacebringer_Offensive.Luminous_Blast'));
    const k = powerSet.av.indexOf(Math.max(...powerSet.av));
    const nova = powerSet.p[k]!;
    const late = P.findIndex((lv) => lv >= powerSet.av[k]!);
    build.picks[late + 2] = { power: nova, level: P[late + 2]!, slots: [{ level: P[late + 2]! }] };
    const base = { ...build, picks: build.picks.map((p, i) => (i === 3 ? null : p)) };
    const o = earlierOption(gd, base, 3, new BuildRules(gd, base).powerOption(nova, 3));
    expect(o.state).toBe('unavailable');
    expect(o.reason).toMatch(
      new RegExp(`^Your level ${P[late + 2]! + 1} power, and it can't be taken here: Available at level `),
    );
    expect(earlierOption(gd, base, 3, new BuildRules(gd, base).powerOption(GLINT, 3)).state).toBe('available');
  });

  it('asks nothing in Advanced Respec', () => {
    swap(makeBuild(49), 3, GLINT, /*advanced=*/ true);
    expect(store().confirmDialog).toBeNull();
    expect(store().level!.chain).toBeDefined();
  });

  it("a Respec build's freed slots placed on a later power are booked at or after its level when they can be", async () => {
    const orig = makeBuild(49);
    // Every slot after each entry's first, with the level it is booked at and its entry's level.
    const all = (given: Build) =>
      new BuildRules(gd, given)
        .entries()
        .flatMap((e) => e.slots.slice(1).map((s) => ({ owned: e.level, level: s.level })));
    // How many of those slots are booked below their entry's level.
    const below = (given: Build) => all(given).filter((s) => s.level < s.owned).length;
    expect(below(orig)).toBe(0);
    // Quantum Acceleration takes no bought slots: Incandescence's two (at an early level) are freed
    swap(orig, 1, QUANTUM);
    store().closeConfirm(true);
    await tick();
    // both go on Glinting Eye, taken later than that level
    store().addPendingSlot('pick:6');
    store().addPendingSlot('pick:6');
    const placed = previewBuild(gd, steps, store().level!);
    expect(below(placed)).toBe(2);
    store().finishLevel();
    const build = store().build!;
    expect(store().screenId).toBe('overview');
    // the same levels, handed out again: one empty slot level is past both Combat Jumping's and
    // Glinting Eye's levels, so one slot below its power's level is the fewest there can be
    expect(
      all(build)
        .map((s) => s.level)
        .sort((x, y) => x - y),
    ).toEqual(
      all(placed)
        .map((s) => s.level)
        .sort((x, y) => x - y),
    );
    expect(below(build)).toBe(1);
    expect(build.picks[6]!.slots.length).toBe(3);
    // the slotted ones kept their levels
    expect(build.picks[3]!.slots.filter((s) => s.enh).map((s) => s.level)).toEqual(
      orig.picks[3]!.slots.filter((s) => s.enh).map((s) => s.level),
    );
  });

  it('a pick chosen again may take a power the build has later still, chaining on to that pick', async () => {
    const HASTEN = pid(gd, 'Pool.Speed.Hasten');
    const orig = makeBuild(49);
    orig.picks[9] = {
      power: HASTEN,
      level: P[9]!,
      slots: [{ level: P[9]!, enh: { boost: RECHARGE_BOOST, ioLevel: 49 } }],
    };
    swap(orig, 3, GLINT);
    store().closeConfirm(true);
    await tick();
    // pick 6 chosen again: Hasten, taken at pick 9, is offered there
    let l = store().level!;
    const base = l.base;
    const rules = new BuildRules(gd, base);
    expect(earlierOption(gd, base, 6, rules.powerOption(HASTEN, 6)).state).toBe('available');
    store().choosePower(HASTEN);
    // the preview moves Hasten instead of counting it twice
    const shown = previewBuild(gd, steps, store().level!);
    expect(shown.picks.filter((p) => p?.power === HASTEN)).toHaveLength(1);
    expect(shown.picks[9]).toBeNull();
    store().finishLevel();
    const c = store().confirmDialog!;
    expect(c.text).toBe(
      `Selecting Hasten at level ${P[6]! + 1} will require that a power be reselected at level ${P[9]! + 1}.`,
    );
    store().closeConfirm(true);
    await tick();
    // pick 9 is chosen next, the slots to place still gathered
    l = store().level!;
    expect([l.sub, l.mode, l.chain?.freed]).toEqual(['power', 'edit', [slotBetween, slotAfter]]);
    expect(steps[l.step]!.picks[l.pickInStep]).toBe(9);
    expect(l.base.picks[6]).toMatchObject({ power: HASTEN, level: P[6] });
    expect(l.base.picks[6]!.slots[0]!.enh?.boost).toBe(RECHARGE_BOOST); // it moves with its enhancement
    expect(l.orig).toBe(orig);
    store().choosePower(CJ);
    store().finishLevel();
    await tick();
    l = store().level!;
    expect(l.freed).toBe(true);
    expect(l.flow![0]!.slotLevels).toEqual([slotBetween, slotAfter]);
    // Undo Swap still undoes it all
    store().cancelLevel();
    expect(store().build).toBe(orig);
  });
});

describe('review fixes', () => {
  const GLINT = pid(gd, 'Peacebringer_Offensive.Luminous_Blast.Glinting_Eye');
  const NOVA = pid(gd, 'Peacebringer_Offensive.Luminous_Blast.Bright_Nova');
  const BOLT = pid(gd, 'Peacebringer_Offensive.Luminous_Blast.Bright_Nova_Bolt');
  const CJ = pid(gd, 'Pool.Leaping.Combat_Jumping');
  const LEAP = pid(gd, 'Pool.Leaping.Leap');
  const between = gd.core.schedule.slot.find((l) => l > P[3]! && l < P[6]!)!;

  it('moving a form power up keeps what its granted powers hold, freeing only their early slots', async () => {
    const build = peacebringer();
    build.picks[3] = { power: NOVA, level: P[3]!, slots: [{ level: P[3]! }] };
    build.picks[6] = { power: GLINT, level: P[6]!, slots: [{ level: P[6]! }] };
    const after = gd.core.schedule.slot.find((l) => l > P[6]!)!;
    build.granted[BOLT] = {
      slots: [
        { level: P[3]!, enh: { boost: RECHARGE_BOOST, ioLevel: 49 } },
        { level: between, enh: { boost: DAMAGE_BOOST, ioLevel: 49 } },
        { level: after, enh: { boost: DAMAGE_BOOST, ioLevel: 49 } },
      ],
    };
    swap(build, 3, GLINT);
    const c = store().confirmDialog!;
    expect(c.text).toMatch(
      /^Taking Glinting Eye at level 4 moves Bright Nova to level 10\. It frees 1 enhancement slot gained before level 10; you'll place it next\. The following enhancements will be dropped:$/,
    );
    expect(c.sections![0]!.lines).toEqual(['Invention: Damage (50) (in Bright Nova Bolt)']);
    store().closeConfirm(true);
    await tick();
    const base = store().level!.base;
    expect(base.granted[BOLT]!.slots).toEqual([
      { level: P[3]!, enh: { boost: RECHARGE_BOOST, ioLevel: 49 } },
      { level: after, enh: { boost: DAMAGE_BOOST, ioLevel: 49 } },
    ]);
    expect(store().level!.flow![0]!.slotLevels).toEqual([between]);
  });

  /** A Peacebringer with Combat Jumping (level 4) and Long Jump (6), which its later Leap needs. */
  function leaper(respecTo?: number): { build: Build; leapAt: number } {
    const build = peacebringer(respecTo);
    const leapAt = P.findIndex((l) => l >= 13);
    build.picks[3] = { power: CJ, level: P[3]!, slots: [{ level: P[3]! }] };
    build.picks[4] = { power: pid(gd, 'Pool.Leaping.Long_Jump'), level: P[4]!, slots: [{ level: P[4]! }] };
    build.picks[leapAt] = { power: LEAP, level: P[leapAt]!, slots: [{ level: P[leapAt]! }] };
    return { build, leapAt };
  }
  const BLAST = pid(gd, 'Peacebringer_Offensive.Luminous_Blast.Gleaming_Blast');
  // a power's option on pick 3 reopened from the overview
  const offerAt3 = (build: Build, powerId: number) => {
    const base = { ...build, picks: build.picks.map((p, i) => (i === 3 ? null : p)) };
    return swapOption(gd, build, base, 3, new BuildRules(gd, base).powerOption(powerId, 3), /*chained=*/ false);
  };

  it('greys a power that would leave a later pick without its prerequisite, naming that pick', () => {
    const { build, leapAt } = leaper();
    expect(new BuildRules(gd, build).issues()).toEqual([]);
    const o = offerAt3(build, BLAST);
    expect(o.state).toBe('unavailable');
    expect(o.reason).toBe(
      `This would break your level ${P[leapAt]! + 1} power, ${gd.power(LEAP).dn} (Requirements not met). Change that one first.`,
    );
    // another Leaping power keeps the prerequisite, and the pick's own power stays on offer
    expect(offerAt3(build, pid(gd, 'Pool.Leaping.Jump_Kick')).state).toBe('available');
    expect(offerAt3(build, CJ).state).toBe('available');
  });

  it('refuses such a swap at Finish too, Advanced Respec included', async () => {
    for (const advanced of [false, true]) {
      const { build, leapAt } = leaper(/*respecTo=*/ advanced ? 49 : undefined);
      swap(build, 3, BLAST, advanced);
      await tick();
      expect(store().confirmDialog!.title).toBe("Can't change this power");
      expect(store().confirmDialog!.text).toContain(`your level ${P[leapAt]! + 1} power, ${gd.power(LEAP).dn}`);
      store().closeConfirm(true);
      await tick();
      // still on the power screen, the build as it was
      expect(store().screenId).toBe('level');
      expect(store().build).toBe(build);
    }
  });

  it("refuses the owner's case: Combat Flight swapped away under Evasive Maneuvers (Mastermind, Respec)", async () => {
    // the reported build, its Evasive Maneuvers given back the two Flight powers it needs
    const build = await decodeShare(
      'eJwdyMsuA1EcgPHvTNv_9KZqqnpnMEdP6RjTWFhb9EGEiBWJeg4REZF4BU9hISERFho7L-C2dalIT37Jt_iUm-TKuXS8zf3BoR_5_b5vto62d3cGHap_GgQcHJIkEZ6NHUKaNFmyDI0iociTZ6QTSIICBYoU8XgyKSR14anYO_dUPH02zqmn4pmTcY49FX9qF3GpUqVOnSaPJqMkQ5NZy-dd55AcPj7z1oeegAczCdfBFLzpElJi0QoIuDdlpEzAktXmVVeQCm3adKwXXUNqLFtdutyaBtKgS2hF3JgW0iIiIraGwRz8hgvwE2r4Dg3cmRX4CldhFK4BpPZ6GwfrvX-W9jFn',
    );
    const EM = pid(gd, 'Pool.Flight.Afterburner');
    const em = build.picks.findIndex((p) => p?.power === EM);
    const [a, c] = [em - 2, em - 1];
    const was = build.picks[a]!.power;
    build.picks[a] = { ...build.picks[a]!, power: pid(gd, 'Pool.Flight.Combat_Flight') };
    build.picks[c] = { ...build.picks[c]!, power: pid(gd, 'Pool.Flight.Fly') };
    expect(new BuildRules(gd, build).issues()).toEqual([]);
    swap(build, a, was, /*advanced=*/ true);
    await tick();
    expect(store().confirmDialog!.title).toBe("Can't change this power");
    expect(store().confirmDialog!.text).toBe(
      `This would break your level ${P[em]! + 1} power, ${gd.power(EM).dn} (Requirements not met). Change that one first.`,
    );
    expect(store().build!.picks[a]!.power).toBe(pid(gd, 'Pool.Flight.Combat_Flight'));
  });

  it('greys a later power taken earlier when the power it displaces is a prerequisite', () => {
    // a Respec build chooses the later pick again, Combat Jumping offered first there
    const offer = (at: number) => {
      const { build } = leaper(/*respecTo=*/ 49);
      build.picks[at] = { power: BLAST, level: P[at]!, slots: [{ level: P[at]! }] };
      return offerAt3(build, BLAST);
    };
    const { leapAt } = leaper();
    // before Leap: Combat Jumping taken there instead still comes before Leap
    expect(offer(5).state).toBe('available');
    // after Leap: Combat Jumping would come too late for it
    expect(offer(leapAt + 1).reason).toMatch(/^This would break your level \d+ power, /);
  });

  it('checks every pick at Finish, the screens only the picks a swap can reach', () => {
    const { build, leapAt } = leaper();
    const base = { ...build, picks: build.picks.map((p, i) => (i === 3 ? null : p)) };
    const after = swapPreview(gd, build, base, 3, BLAST, /*chained=*/ false)!;
    // only the picks change: the preview keeps the slots as they were
    expect(after.picks[3]).toEqual({ power: BLAST, level: P[3], slots: [] });
    const broken = [{ pickIndex: leapAt, reason: 'Requirements not met' }];
    expect(brokenPicks(gd, build, after)).toEqual(broken);
    expect(brokenPicks(gd, build, after, /*everyPick=*/ true)).toEqual(broken);
    // a swap within the primary (no grants change) breaks nothing
    const bolt = { ...build, picks: build.picks.map((p, i) => (i === 0 ? { ...p!, power: BLAST } : p)) };
    expect(brokenPicks(gd, build, bolt)).toEqual([]);
    expect(brokenPicks(gd, build, bolt, /*everyPick=*/ true)).toEqual([]);
  });

  it('asks nothing more when a swap breaks no later pick and drops nothing', () => {
    const { build } = leaper();
    swap(build, 3, pid(gd, 'Pool.Leaping.Jump_Kick'));
    expect(store().confirmDialog).toBeNull();
    expect(store().build!.picks[3]!.power).toBe(pid(gd, 'Pool.Leaping.Jump_Kick'));
  });

  it('a Respec build levels as usual past its respec level', () => {
    // respec to 4: picks 3 (level 4) and 6 (level 10) straddle it, so pick 6 takes the leveling path
    const build = peacebringer(P[3]!);
    build.picks[3] = { power: CJ, level: P[3]!, slots: [{ level: P[3]! }] };
    build.picks[6] = { power: GLINT, level: P[6]!, slots: [{ level: P[6]! }] };
    delete build.endLevel; // continued past its respec level
    swap(build, 3, GLINT, /*advanced=*/ true);
    expect(store().confirmDialog!.text).toMatch(/^Taking Glinting Eye at level 4 moves Combat Jumping to level 10\./);
  });

  it('the totals preview never holds the power twice', () => {
    const build = peacebringer();
    build.picks[3] = { power: CJ, level: P[3]!, slots: [{ level: P[3]! }] };
    build.picks[6] = { power: GLINT, level: P[6]!, slots: [{ level: P[6]! }] };
    useStore.setState({
      gd,
      steps,
      build,
      screenId: 'overview',
      level: undefined,
      confirmDialog: null,
      advancedRespec: false,
    });
    store().editPick(3);
    store().choosePower(GLINT);
    const pv = previewBuild(gd, steps, store().level!);
    expect(pv.picks.filter((p) => p?.power === GLINT)).toHaveLength(1);
    expect(pv.picks[6]?.power).toBe(CJ);
  });

  it('a pick past the stop level is not offered for taking earlier', () => {
    const build = peacebringer();
    build.picks[9] = { power: GLINT, level: P[9]!, slots: [{ level: P[9]! }] };
    expect(laterPick(build, 3, GLINT)).toBe(9);
    expect(laterPick({ ...build, endLevel: P[5]! }, 3, GLINT)).toBe(-1);
  });

  it('ignores the second click of a double-click in Advanced Respec', () => {
    expect(autoAdvanceReady()).toBe(true);
    expect(autoAdvanceReady()).toBe(false);
  });
});

describe("level 1's orb", () => {
  /** Reopen level 1 from its orb: its primary pick, then its secondary. */
  const reopenLevelOne = (build: Build) => {
    useStore.setState({
      gd,
      steps,
      build,
      screenId: 'overview',
      level: undefined,
      confirmDialog: null,
      advancedRespec: false,
    });
    const level1 = steps.find((s) => s.level === 0)!;
    store().editPick(level1.picks[0]!, level1.picks.slice(1));
    return level1;
  };

  it('opens the primary pick, then the secondary, then the overview', () => {
    const level1 = reopenLevelOne(peacebringer());
    expect(store().level).toMatchObject({ mode: 'edit', pickInStep: 0 });
    store().choosePower(BOLT); // unchanged: no question
    store().finishLevel();
    expect(store().screenId).toBe('level');
    expect(store().level).toMatchObject({ mode: 'edit', pickInStep: level1.picks.indexOf(1) });
    store().finishLevel();
    expect(store().screenId).toBe('overview');
    expect(store().level).toBeUndefined();
  });

  it('goes on to the secondary after a swap it asked about, keeping the swap', async () => {
    reopenLevelOne(peacebringer());
    store().choosePower(INNER_LIGHT);
    store().finishLevel();
    store().closeConfirm(true);
    await tick();
    expect(store().screenId).toBe('level');
    expect(store().level?.pickInStep).toBe(1);
    expect(store().build!.picks[0]!.power).toBe(INNER_LIGHT);
    // Cancel on the secondary keeps the primary's change
    store().cancelLevel();
    expect(store().screenId).toBe('overview');
    expect(store().build!.picks[0]!.power).toBe(INNER_LIGHT);
  });

  it('stops at the first screen on Cancel', () => {
    reopenLevelOne(peacebringer());
    store().cancelLevel();
    expect(store().screenId).toBe('overview');
    expect(store().build!.picks[0]!.power).toBe(BOLT);
  });
});
