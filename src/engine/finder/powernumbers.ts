/**
 * A power's own numbers with a slotting: the figures its detailed info is written from
 * (powerInfo), plus its recharge time with the build's global recharge counted.
 */
import type { GameData } from '../../data/gamedata.ts';
import type { Archetype, Power } from '../../data/types.ts';
import type { Slot } from '../build.ts';
import { powerStrength } from '../enhance.ts';
import { powerInfo, type PowerNumbers } from '../powerinfo.ts';
import { runTimes } from '../powerinfo/redirect.ts';

/** A power's numbers for the finder. */
export interface SlottedNumbers extends PowerNumbers {
  rechargeGlobal: number; // seconds to recharge with the build's global recharge added to its own
}

/**
 * A power's info numbers with the recharge and activation time its use takes (runTimes): the info's
 * own, except for a power whose shown redirect has none (Remote Bomb), which the finder would
 * otherwise count as a power that never recharges.
 *
 * @param gd Game data.
 * @param power The power.
 * @param numbers Its info numbers (powerInfo).
 * @param rechargeStrength Its own recharge strength (the enhanced recharge divides by 1 + it).
 * @return The numbers, their recharge and activation time the power's own.
 */
export function withRunTimes(
  gd: GameData,
  power: Power,
  numbers: PowerNumbers,
  rechargeStrength: number,
): PowerNumbers {
  const { recharge, cast } = runTimes(gd, power);
  return { ...numbers, recharge: { base: recharge, enhanced: recharge / (1 + rechargeStrength) }, cast };
}

/**
 * A power's numbers with a slotting.
 *
 * The game divides a power's recharge time by 1 + its recharge strength, and a power's strength
 * starts from the character's (character_mods.c), so the build's global recharge adds to the
 * slotted enhancement.
 *
 * @param gd Game data.
 * @param at The character's archetype.
 * @param power The power.
 * @param slots Its slots.
 * @param level 0-based level the numbers are read at.
 * @param globalRecharge The build's recharge total (the 'rech' line, after its cap).
 * @return The numbers.
 */
export function slottedNumbers(
  gd: GameData,
  at: Archetype,
  power: Power,
  slots: readonly Slot[],
  level: number,
  globalRecharge: number,
): SlottedNumbers {
  const usable = slots.filter((s) => s.level <= level).map((s) => s.enh);
  const strength = powerStrength(gd, at, power, usable, level).post;
  const own = strength.get(gd.attribByName.get('RechargeTime') ?? 360) ?? 0;
  const numbers = withRunTimes(gd, power, powerInfo(gd, at, power, level, strength).numbers, own);
  const speed = 1 + own + globalRecharge;
  // (slowed to nothing or past it: the power never recharges, never a negative time)
  return { ...numbers, rechargeGlobal: speed > 0 ? numbers.recharge.base / speed : Infinity };
}
