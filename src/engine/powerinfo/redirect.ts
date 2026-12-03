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
