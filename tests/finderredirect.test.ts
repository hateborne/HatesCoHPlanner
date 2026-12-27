/**
 * The set finder's times for a power with redirects (runTimes): the shown redirect's, as the info
 * shows them, except where that redirect has none of its own (Remote Bomb's exists only to be shown),
 * so no power that recharges somewhere is counted as one that never does.
 */
import { describe, expect, it } from 'vitest';
import { slottedNumbers } from '../src/engine/finder/powernumbers.ts';
import { rolesOf } from '../src/engine/finder/roles.ts';
import { powerInfo } from '../src/engine/powerinfo.ts';
import { runTimes, shownPower } from '../src/engine/powerinfo/redirect.ts';
import { loadData } from './helpers/data.ts';

const gd = loadData();
// an archetype by its internal name
const at = (name: string) => gd.archetypeByName.get(name)!;
// a power by its full internal name
const power = (name: string) => gd.powerNamed(name)!;

describe('runTimes: the recharge and activation time a power takes', () => {
  it("is the shown redirect's, as the info shows them", () => {
    for (const name of [
      'Tanker_Defense.Psionic_Armor.Memento_Mori',
      'Blaster_Ranged.Dual_Pistols.Suppressive_Fire',
      'Blaster_Ranged.Archery.Ranged_Shot',
    ]) {
      const shown = shownPower(gd, power(name));
      expect(runTimes(gd, power(name))).toEqual({ recharge: shown.rech, cast: shown.cast });
    }
  });

  it('takes a time the shown redirect lacks from the power or another redirect (Remote Bomb)', () => {
    // the shown redirect exists only to be shown and has no recharge: the 360s sits on the third
    expect(runTimes(gd, power('Blaster_Support.Gadgets.Time_Bomb'))).toEqual({ recharge: 360, cast: 2.77 });
    expect(runTimes(gd, power('Defender_Buff.Traps.Time_Bomb'))).toEqual({ recharge: 150, cast: 2.77 });
  });

  it("is a power without redirects' own times", () => {
    const flames = power('Brute_Defense.Fiery_Aura.Healing_Flames');
    expect(runTimes(gd, flames)).toEqual({ recharge: flames.rech, cast: flames.cast });
  });

  for (const server of ['homecoming', 'thunderspy']) {
    it(`gives every redirecting click power that deals damage a recharge (${server})`, () => {
      const data = loadData(undefined, server);
      const none: string[] = [];
      for (const archetype of data.core.archetypes) {
        for (const category of Object.values(archetype.cats)) {
          for (const powerSet of data.setsInCategory(category)) {
            for (const pid of powerSet.p) {
              const p = data.power(pid);
              if (!p.redir?.length || p.type !== 'Click') continue;
              if (powerInfo(data, archetype, p, 49, null).numbers.damage.base > 0 && runTimes(data, p).recharge <= 0)
                none.push(`${archetype.n} ${p.n}`);
            }
          }
        }
      }
      expect(none).toEqual([]);
    });
  }
});

describe("slottedNumbers: a power's times are runTimes', the rest the info's", () => {
  it('counts Remote Bomb over its 360s recharge, not as a power that never recharges', () => {
    const bomb = power('Blaster_Support.Gadgets.Time_Bomb');
    const n = slottedNumbers(gd, at('class_blaster'), bomb, [], 49, 0);
    expect(n.damage.base).toBeGreaterThan(200);
    expect(n.recharge).toEqual({ base: 360, enhanced: 360 });
    expect(n.rechargeGlobal).toBe(360);
    expect(n.cast).toBe(2.77);
    // the info itself shows the last redirect, which carries no recharge
    expect(powerInfo(gd, at('class_blaster'), bomb, 49, null).numbers.recharge.base).toBe(0);
    // and its recharge slotting counts (the cap warning and the finder's roles read the same)
    expect(rolesOf(gd, bomb).recharge).toBe(true);
  });

  it('leaves every other power as the info has it, slotted or not', () => {
    const flames = power('Brute_Defense.Fiery_Aura.Healing_Flames');
    const brute = at('class_brute');
    const recharge = gd.powerNamed('Boosts.Crafted_Recharge.Crafted_Recharge')!.id;
    for (const slots of [[], [{ level: 0, enh: { boost: recharge, ioLevel: 49 } }]]) {
      const n = slottedNumbers(gd, brute, flames, slots, 49, 0);
      const strength = slots.length ? undefined : null;
      const info = powerInfo(gd, brute, flames, 49, strength ?? null).numbers;
      if (!slots.length) {
        expect(n.recharge).toEqual(info.recharge);
        expect(n.cast).toBe(info.cast);
      } else {
        expect(n.recharge.enhanced).toBeLessThan(n.recharge.base);
        expect(n.recharge.base).toBe(info.recharge.base);
      }
    }
    const mori = power('Tanker_Defense.Psionic_Armor.Memento_Mori');
    const shown = shownPower(gd, mori);
    expect(slottedNumbers(gd, at('class_tanker'), mori, [], 49, 1).rechargeGlobal).toBe(shown.rech! / 2);
  });
});
