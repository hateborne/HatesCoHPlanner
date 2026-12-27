/**
 * The power a redirecting power's info shows. A power with redirects (Adrenaline Boost, a snipe, an
 * Assassin's strike) has no effects of its own: the game runs the first of its redirects whose
 * requirement passes. Its detailed info shows the last one, whatever the requirements, title
 * included (Homecoming's Adrenaline Boost shows its rez, Assassin's Blow its stealth strike, and Time
 * Bomb's last redirect, requirement `0`, exists only to be shown).
 */
import type { GameData } from '../../data/gamedata.ts';
import type { Power } from '../../data/types.ts';

// How many redirects deep the info follows (a redirect to a power that redirects again); a loop in
// damaged data must still end.
const MAX_REDIRECT_DEPTH = 4;

/**
 * The power whose info a power shows: itself, or its last redirect (followed again while that one
 * redirects too).
 *
 * @param gd Game data.
 * @param power The power.
 * @return The power to show (the power itself when it has no redirects).
 */
export function shownPower(gd: GameData, power: Power): Power {
  let shown = power;
  for (let depth = 0; depth < MAX_REDIRECT_DEPTH && shown.redir?.length; depth++) {
    const next = gd.powerById.get(shown.redir[shown.redir.length - 1]!.p);
    if (!next) break; // a redirect to a power the data lacks: show the power as it is
    shown = next;
  }
  return shown;
}

/** The times a power's use takes: its recharge and its activation, in seconds (0 when it has none). */
export interface RunTimes {
  recharge: number; // seconds until it can be used again
  cast: number; // seconds its activation takes
}

/**
 * The recharge and activation time a power's use takes, for what a build does over time (the set
 * finder's cycle and its procs' rate, whether its recharge slotting counts): the shown redirect's,
 * as the info shows them (an adaptive power's redirect carries the base recharge its text names,
 * the power itself the full one: Radiation Therapy 25s and 60s), or, where the shown redirect has
 * none of its own (Remote Bomb's exists only to be shown), the power's own, else the first of its
 * redirects that has it (Remote Bomb's 360s recharge sits on its third redirect). Never none for a
 * power that has one somewhere, so a power is not counted as one that never recharges.
 *
 * @TODO which recharge the game keeps for a redirecting power whose redirects differ (the base or
 * the full one, the standard or the special ammo's) is not confirmed in game.
 *
 * @param gd Game data.
 * @param power The power.
 * @return Its recharge and activation time (0: none anywhere).
 */
export function runTimes(gd: GameData, power: Power): RunTimes {
  const shown = shownPower(gd, power);
  const redirects = (power.redir ?? []).map((r) => gd.powerById.get(r.p)).filter((p) => p !== undefined);
  // a time's value: the shown redirect's, else the power's own, else the first redirect's that has one, else 0
  const first = (read: (p: Power) => number | undefined) =>
    read(shown) ?? read(power) ?? redirects.map(read).find((v) => v !== undefined) ?? 0;
  return { recharge: first((p) => p.rech), cast: first((p) => p.cast) };
}
