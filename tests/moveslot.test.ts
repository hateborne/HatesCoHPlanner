/**
 * Moving a slot to another power from the enhancement picker (takeSlot, store.moveSlot): the power
 * gives up the chosen slot, at its own level, its enhancement goes with it, and it lands in the slot
 * placed on the other power when that power can take it; otherwise the player is asked first.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { moveSlotTo, moveTargets, RESPEC_UNFINISHED, shiftPiece, takeSlot } from '../src/engine/actions.ts';
import { newBuild, type Build } from '../src/engine/build.ts';
import { typeMismatch } from '../src/engine/enhance.ts';
import { BuildRules } from '../src/engine/rules.ts';
import { levelSteps } from '../src/engine/schedule.ts';
import { moveQuestion, previewBuild, useStore } from '../src/state/store.ts';
import { loadData, pid, sid } from './helpers/data.ts';

const gd = loadData();
const steps = levelSteps(gd.core);
const P = gd.core.schedule.power;
const DAMAGE_BOOST = pid(gd, 'Boosts.Crafted_Damage.Crafted_Damage');
const RECHARGE_BOOST = pid(gd, 'Boosts.Crafted_Recharge.Crafted_Recharge');
const BOLT = pid(gd, 'Peacebringer_Offensive.Luminous_Blast.Gleaming_Bolt');
const BLAST = pid(gd, 'Peacebringer_Offensive.Luminous_Blast.Gleaming_Blast');
const SHIELD = pid(gd, 'Peacebringer_Defensive.Luminous_Aura.Shining_Shield');
// the first two levels the schedule grants slots at (0-based)
const [S1, S2] = [...new Set(gd.core.schedule.slot)];

/**
 * A Peacebringer: Gleaming Bolt (Damage, Recharge at S1, an empty slot at S2), Shining Shield and
 * Gleaming Blast with their own slots only.
 */
function peacebringer(): Build {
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
  });
  build.picks[0] = {
    power: BOLT,
    level: P[0]!,
    slots: [
      { level: 0, enh: { boost: DAMAGE_BOOST, ioLevel: 49 } },
      { level: S1!, enh: { boost: RECHARGE_BOOST, ioLevel: 49 } },
      { level: S2! },
    ],
  };
  build.picks[1] = { power: SHIELD, level: P[1]!, slots: [{ level: 0 }] };
  build.picks[2] = { power: BLAST, level: P[2]!, slots: [{ level: P[2]! }] };
  return build;
}

/** Gleaming Bolt with a Damage piece on its first bought ring too (one Shining Shield can't take). */
function damageOnRing1(): Build {
  const build = peacebringer();
  build.picks[0]!.slots[1] = { level: S1!, enh: { boost: DAMAGE_BOOST, ioLevel: 49 } };
  return build;
}

// Waits one timer turn so the store's pending work can finish.
const tick = () => new Promise((r) => setTimeout(r, 0));
// The store's current state.
const store = () => useStore.getState();

/** Open the overview on a build and move one of Gleaming Bolt's rings to another pick. */
function move(build: Build, ring: number, to: string) {
  useStore.setState({ gd, steps, build, screenId: 'overview', level: undefined, confirmDialog: null });
  store().moveSlot('pick:0', ring);
  store().addPendingSlot(to);
  store().finishLevel();
}

beforeEach(() => useStore.setState({ confirmDialog: null, level: undefined }));

describe('takeSlot', () => {
  it('takes the chosen slot itself, at its own level, with its enhancement', () => {
    const build = peacebringer();
    build.picks[0]!.slots[2] = { level: S2!, enh: { boost: DAMAGE_BOOST, ioLevel: 30 } };
    const taken = takeSlot(build, 'pick:0', 1)!;
    expect(taken.level).toBe(S1);
    expect(taken.enh).toEqual({ boost: RECHARGE_BOOST, ioLevel: 49 });
    expect(taken.build.picks[0]!.slots).toEqual([
      { level: 0, enh: { boost: DAMAGE_BOOST, ioLevel: 49 } },
      { level: S2, enh: { boost: DAMAGE_BOOST, ioLevel: 30 } },
    ]);
  });

  it("never takes the power's own ring, nor its enhancement", () => {
    expect(takeSlot(peacebringer(), 'pick:0', 0)).toBeNull();
  });

  it('takes an empty ring without an enhancement', () => {
    const taken = takeSlot(peacebringer(), 'pick:0', 2)!;
    expect(taken.level).toBe(S2);
    expect(taken.enh).toBeUndefined();
    expect(taken.build.picks[0]!.slots.map((s) => s.enh?.boost)).toEqual([DAMAGE_BOOST, RECHARGE_BOOST]);
  });

  it('refuses a power with no bought slot, or no such ring', () => {
    expect(takeSlot(peacebringer(), 'pick:1', 0)).toBeNull();
    expect(takeSlot(peacebringer(), 'pick:0', 3)).toBeNull();
    expect(takeSlot(peacebringer(), 'pick:5', 0)).toBeNull();
  });

  it('leaves the build it was given as it was', () => {
    const build = peacebringer();
    const before = JSON.stringify(build);
    takeSlot(build, 'pick:0', 1);
    expect(JSON.stringify(build)).toBe(before);
  });
});

describe('dragging a slot to another power (moveSlotTo, the desktop)', () => {
  it('moves the dragged slot itself, at its own level, with its enhancement', () => {
    const moved = moveSlotTo(gd, peacebringer(), 'pick:0', 1, 'pick:2');
    if ('block' in moved) throw new Error(moved.block);
    expect(moved.refusal).toBeNull();
    expect(moved.build.picks[0]!.slots).toEqual([
      { level: 0, enh: { boost: DAMAGE_BOOST, ioLevel: 49 } },
      { level: S2 },
    ]);
    expect(moved.build.picks[2]!.slots).toEqual([
      { level: P[2]! },
      { level: S1, enh: { boost: RECHARGE_BOOST, ioLevel: 49 } },
    ]);
  });

  it('refuses a power taken after the slot was gained, a full power and the power itself', () => {
    const build = peacebringer();
    const late = P.findIndex((l) => l > S1!);
    build.picks[late] = {
      power: pid(gd, 'Peacebringer_Offensive.Luminous_Blast.Incandescent_Strike'),
      level: P[late]!,
      slots: [],
    };
    expect(moveSlotTo(gd, build, 'pick:0', 1, `pick:${late}`)).toEqual({ block: 'Not owned yet' });
    build.picks[2]!.slots = [0, 1, 2, 3, 4, 5].map(() => ({ level: S1! }));
    expect(moveSlotTo(gd, build, 'pick:0', 1, 'pick:2')).toEqual({ block: 'Full' });
    expect('block' in moveSlotTo(gd, build, 'pick:0', 1, 'pick:0')).toBe(true);
    // the power's own slot never moves
    expect('block' in moveSlotTo(gd, build, 'pick:0', 0, 'pick:1')).toBe(true);
  });

  it("goes last when dropped on the power's bar, and takes a ring's place when dropped on it", () => {
    const build = peacebringer();
    build.picks[2]!.slots = [{ level: P[2]! }, { level: S2!, enh: { boost: DAMAGE_BOOST, ioLevel: 30 } }];
    const onBar = moveSlotTo(gd, build, 'pick:0', 1, 'pick:2');
    if ('block' in onBar) throw new Error(onBar.block);
    expect(onBar.slot).toBe(2);
    expect(onBar.build.picks[2]!.slots).toEqual([
      { level: P[2]! },
      { level: S1, enh: { boost: DAMAGE_BOOST, ioLevel: 30 } },
      { level: S2, enh: { boost: RECHARGE_BOOST, ioLevel: 49 } },
    ]);
    const onRing = moveSlotTo(gd, build, 'pick:0', 1, 'pick:2', 1);
    if ('block' in onRing) throw new Error(onRing.block);
    expect(onRing.slot).toBe(1);
    expect(onRing.build.picks[2]!.slots).toEqual([
      { level: P[2]! },
      { level: S1, enh: { boost: RECHARGE_BOOST, ioLevel: 49 } },
      { level: S2, enh: { boost: DAMAGE_BOOST, ioLevel: 30 } },
    ]);
    // the power's own ring: the first bought ring's place
    const onOwn = moveSlotTo(gd, build, 'pick:0', 1, 'pick:2', 0);
    if ('block' in onOwn) throw new Error(onOwn.block);
    expect(onOwn.slot).toBe(1);
  });

  it("refuses a respec's slot while a power of the respec is still to choose", () => {
    const build = { ...peacebringer(), respecTo: 49 };
    expect(moveSlotTo(gd, build, 'pick:0', 1, 'pick:2')).toEqual({ block: RESPEC_UNFINISHED });
  });

  it('moves the slot empty, with the reason, to a power that cannot take its enhancement', () => {
    const build = peacebringer();
    build.picks[0]!.slots[1] = { level: S1!, enh: { boost: DAMAGE_BOOST, ioLevel: 49 } };
    const moved = moveSlotTo(gd, build, 'pick:0', 1, 'pick:1');
    if ('block' in moved) throw new Error(moved.block);
    expect(moved.refusal).toBe("This power can't take it");
    expect(moved.enh!.boost).toBe(DAMAGE_BOOST);
    expect(moved.build.picks[1]!.slots).toEqual([{ level: 0 }, { level: S1 }]);
  });

  it('leaves the build it was given as it was', () => {
    const build = peacebringer();
    const before = JSON.stringify(build);
    moveSlotTo(gd, build, 'pick:0', 1, 'pick:2');
    expect(JSON.stringify(build)).toBe(before);
  });

  it("names the slot's ring after a respec's empty slots are booked again and re-sorted", () => {
    // a respec up to the sixth power, every power of it chosen; Gleaming Blast holds an empty slot at S1
    const build = { ...peacebringer(), respecTo: P[5]! };
    const more = ['Glinting_Eye', 'Radiant_Strike', 'Incandescent_Strike'];
    more.forEach((name, k) => {
      const i = k + 3;
      build.picks[i] = {
        power: pid(gd, `Peacebringer_Offensive.Luminous_Blast.${name}`),
        level: P[i]!,
        slots: [{ level: P[i]! }],
      };
    });
    build.picks[2]!.slots = [{ level: P[2]! }, { level: S1! }];
    const moved = moveSlotTo(gd, build, 'pick:0', 1, 'pick:2');
    if ('block' in moved) throw new Error(moved.block);
    // dropped last, but Gleaming Bolt's empty S2 slot and Gleaming Blast's S1 one swap levels, so the
    // moved slot sorts first
    expect(moved.build.picks[2]!.slots).toEqual([
      { level: P[2]! },
      { level: S1, enh: { boost: RECHARGE_BOOST, ioLevel: 49 } },
      { level: S2 },
    ]);
    expect(moved.slot).toBe(1);
  });
});

describe('moveTargets (the powers glowing while a slot is dragged)', () => {
  it('names exactly the powers moveSlotTo moves the slot to', () => {
    const build = peacebringer();
    const late = P.findIndex((l) => l > S1!);
    build.picks[late] = {
      power: pid(gd, 'Peacebringer_Offensive.Luminous_Blast.Incandescent_Strike'),
      level: P[late]!,
      slots: [{ level: P[late]! }],
    };
    for (const ring of [1, 2]) {
      const each = new BuildRules(gd, build)
        .entries()
        .filter((e) => !('block' in moveSlotTo(gd, build, 'pick:0', ring, e.key)))
        .map((e) => e.key);
      expect(moveTargets(gd, build, 'pick:0', ring)).toEqual(each);
    }
    expect(moveTargets(gd, build, 'pick:0', 1)).toContain('pick:2');
    expect(moveTargets(gd, build, 'pick:0', 1)).not.toContain(`pick:${late}`);
    expect(moveTargets(gd, build, 'pick:0', 0)).toEqual([]);
    expect(moveTargets(gd, { ...build, respecTo: 49 }, 'pick:0', 1)).toEqual([]);
  });
});

describe('moveQuestion', () => {
  it('names the type only when the type is the reason', () => {
    const rules = new BuildRules(gd, damageOnRing1());
    const [from, to] = ['pick:0', 'pick:1'].map((k) => rules.entries().find((e) => e.key === k)!);
    const ends = { from: from!, fromSlot: 1, to: to!, toSlot: 1 };
    const enh = { boost: DAMAGE_BOOST, ioLevel: 49 };
    expect(moveQuestion(gd, ends, enh, "This power can't take it").text).toContain(
      "due to incompatible type ('Damage'",
    );
    const other = moveQuestion(gd, ends, enh, 'Only one per build').text;
    expect(other).toContain('will be dropped (Only one per build).');
    expect(other).not.toContain('incompatible type');
  });
});

describe('moving a slot from the picker', () => {
  it('opens the slot screen for the chosen slot, carrying the enhancement', () => {
    useStore.setState({ gd, steps, build: peacebringer(), screenId: 'overview', level: undefined });
    store().moveSlot('pick:0', 1);
    const l = store().level!;
    expect(store().screenId).toBe('level');
    expect([l.sub, l.mode, l.freed]).toEqual(['slots', 'edit', true]);
    expect(l.flow![0]!.slotLevels).toEqual([S1]);
    expect(l.moved).toEqual({ key: 'pick:0', slot: 1, enh: { boost: RECHARGE_BOOST, ioLevel: 49 } });
  });

  it('puts the moved slot last on its new power, where the game adds a slot', () => {
    const build = damageOnRing1();
    build.picks[2]!.slots = [{ level: P[2]! }, { level: S2!, enh: { boost: RECHARGE_BOOST, ioLevel: 30 } }];
    move(build, 1, 'pick:2');
    expect(store().build!.picks[2]!.slots).toEqual([
      { level: P[2]! },
      { level: S1, enh: { boost: RECHARGE_BOOST, ioLevel: 30 } },
      { level: S2, enh: { boost: DAMAGE_BOOST, ioLevel: 49 } },
    ]);
  });

  it('counts the enhancement in the slot placed while the screen shows (its totals)', () => {
    useStore.setState({ gd, steps, build: damageOnRing1(), screenId: 'overview', level: undefined });
    store().moveSlot('pick:0', 1);
    store().addPendingSlot('pick:2');
    expect(previewBuild(gd, steps, store().level!).picks[2]!.slots[1]!.enh?.boost).toBe(DAMAGE_BOOST);
    // a power that can't take it shows the slot empty
    store().removePendingSlot(0);
    store().addPendingSlot('pick:1');
    expect(previewBuild(gd, steps, store().level!).picks[1]!.slots[1]).toEqual({ level: S1 });
  });

  it('puts the enhancement in the slot placed on a power that takes it', () => {
    move(damageOnRing1(), 1, 'pick:2');
    expect(store().confirmDialog).toBeNull();
    expect(store().screenId).toBe('overview');
    const build = store().build!;
    expect(build.picks[0]!.slots.map((s) => s.enh?.boost)).toEqual([DAMAGE_BOOST, undefined]);
    expect(build.picks[2]!.slots).toEqual([
      { level: P[2]! },
      { level: S1!, enh: { boost: DAMAGE_BOOST, ioLevel: 49 } },
    ]);
  });

  it("asks before a power that can't take it, and Cancel stays on the slot screen", async () => {
    move(damageOnRing1(), 1, 'pick:1');
    const c = store().confirmDialog!;
    expect(c.title).toBe('Move Slot Confirmation');
    expect(c.text).toBe(
      'Moving Gleaming Bolt Slot (#2) to Shining Shield (#2).\n\n' +
        'Enhancement "Invention: Damage" (50) will be dropped due to incompatible type ' +
        "('Damage' does not match: Damage Resistance, Recharge Speed, Reduce Endurance Cost).",
    );
    store().closeConfirm(false);
    await tick();
    expect(store().screenId).toBe('level');
    // OK moves the slot without it
    store().finishLevel();
    store().closeConfirm(true);
    await tick();
    expect(store().screenId).toBe('overview');
    const build = store().build!;
    expect(build.picks[1]!.slots).toEqual([{ level: 0 }, { level: S1 }]);
    expect(build.picks[0]!.slots.map((s) => s.enh?.boost)).toEqual([DAMAGE_BOOST, undefined]);
  });

  it('Cancel on the slot screen puts the slot and its enhancement back, and opens the picker again', () => {
    const build = peacebringer();
    useStore.setState({ gd, steps, build, screenId: 'overview', level: undefined });
    store().moveSlot('pick:0', 1);
    store().addPendingSlot('pick:2');
    store().backLevel();
    expect(store().screenId).toBe('overview');
    expect(store().build).toBe(build);
    expect(store().pickerAgain).toEqual({ key: 'pick:0', slot: 1 });
    store().pickerReopened();
    // Escape (cancelLevel) does the same
    store().moveSlot('pick:0', 2);
    store().cancelLevel();
    expect(store().pickerAgain).toEqual({ key: 'pick:0', slot: 2 });
  });
});

describe('shiftPiece', () => {
  it('moves one piece to another ring, the others closing up, every slot keeping its level', () => {
    const build = peacebringer();
    build.picks[0]!.slots[2] = { level: S2!, enh: { boost: DAMAGE_BOOST, ioLevel: 30 } };
    expect(shiftPiece(build, 'pick:0', 1, 2).picks[0]!.slots).toEqual([
      { level: 0, enh: { boost: DAMAGE_BOOST, ioLevel: 49 } },
      { level: S1, enh: { boost: DAMAGE_BOOST, ioLevel: 30 } },
      { level: S2, enh: { boost: RECHARGE_BOOST, ioLevel: 49 } },
    ]);
    // never the power's own ring
    expect(shiftPiece(build, 'pick:0', 0, 2)).toBe(build);
  });
});

describe("typeMismatch (the move question's types)", () => {
  it("compares a set piece's set type with every set type the power takes", () => {
    const mako = gd.powerById.get(pid(gd, 'Boosts.Crafted_Makos_Bite_F.Crafted_Makos_Bite_F'))!;
    const shield = gd.powerById.get(SHIELD)!;
    const types = typeMismatch(gd, shield, mako)!;
    expect(types.type).toBe('Melee Damage');
    const taken = new Set(gd.boostSets.filter((x) => x.elig.includes(SHIELD)).map((x) => x.grp));
    expect(types.accepted).toEqual([...taken].sort((x, y) => x.localeCompare(y)));
    expect(types.accepted).not.toContain('Melee Damage');
  });

  it('finds none for a piece the power takes', () => {
    const damage = gd.powerById.get(DAMAGE_BOOST)!;
    expect(typeMismatch(gd, gd.powerById.get(BOLT)!, damage)).toBeNull();
  });
});
