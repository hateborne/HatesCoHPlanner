/**
 * Plain questions about a power's effects, shared by the totals, the power info, the pet cards and
 * the set finder: who a power affects, whether a mod lands on its caster, and every mod of its
 * effect groups.
 */
import type { GameData } from '../data/gamedata.ts';
import type { AttribMod, Effect, PetPower, Power } from '../data/types.ts';

/**
 * Every mod of some effect groups and the groups in them, with no filter on chance, requirements
 * or flags (walkEffects and the other walkers that filter are separate).
 *
 * The order is fixed: for each group, its own mods first, then its sub-groups', depth first.
 *
 * @param effects The groups (none: no mods).
 * @return The mods, in that order.
 */
export function* eachAttribMod(effects: readonly Effect[] | undefined): Generator<AttribMod> {
  for (const effect of effects ?? []) {
    yield* effect.m ?? [];
    yield* eachAttribMod(effect.sub);
  }
}

/** @return Who a power affects: its entities affected, else its target (Caster, Teammate, Foe, ...). */
export function affectedBy(power: Power): string[] {
  return power.ea ?? [power.tgt];
}

/** @return Whether a mod lands on the caster (self buffs, own auras, PBAoE team buffs). */
export function affectsSelf(power: Power, attribMod: AttribMod): boolean {
  if (attribMod.tg === 'Caster') return true;
  if (attribMod.tg !== 'Affected') return false;
  return affectedBy(power).includes('Caster');
}

/**
 * The power a mod executes by full name (its pwn): the pseudo-pet file's, else the game's own,
 * else the real pets file's.
 *
 * @param gd Game data.
 * @param fullName The power's full name.
 * @return The power, or undefined when none of them has it.
 */
export function executedPower(gd: GameData, fullName: string): PetPower | Power | undefined {
  return gd.pets?.powers[fullName] ?? gd.powerNamed(fullName) ?? gd.henchmen?.powers[fullName];
}
