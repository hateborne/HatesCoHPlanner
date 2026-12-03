/**
 * The client's "Show Detailed Info" power panel (PvE, enhanced and (base) values), as structured
 * data. Ported from uiPowerInfo.c (displayPowerInfo, power_AddBaseStats, power_AddTargetInfo,
 * power_AddEffects, translateEffect, addAttribValue, getTotalDamage, getRequiresString) with the
 * strings and colors of menuMessages.ms. getTotalDamage's pseudo-pet damage follows the live
 * client (decompiled), which differs from that source. The list of real pets (power_AddPets), PvP,
 * the class selector and the level slider are not ported.
 *
 * The output is UI-agnostic: runs of text with an optional color (the client's `<color #xxxxxx>`
 * tags), grouped into rows and effect sentences.
 */
import type { GameData } from '../data/gamedata.ts';
import type { Archetype, Power } from '../data/types.ts';
import type { DamageBoost } from './boost.ts';
import { groupsOf, templates, totalDamage, type Runner } from './powerinfo/damage.ts';
import { effectLines } from './powerinfo/effectlines.ts';
import { powerFigures } from './powerinfo/figures.ts';
import { TEXT, parseMarkup } from './powerinfo/markup.ts';
import { shownPower } from './powerinfo/redirect.ts';
import { makeInfoRun } from './powerinfo/run.ts';
import { targetRows } from './powerinfo/targetinfo.ts';
import type { Tmpl } from './powerinfo/templates.ts';
import type { InfoEffect, PowerInfo, RunAs } from './powerinfo/types.ts';

export type { Seg, InfoRow, InfoEffect, BaseAndEnhanced, PowerNumbers, PowerInfo, RunAs } from './powerinfo/types.ts';
export { INFO_LABEL_COLOR, segText, prettyDuration } from './powerinfo/markup.ts';
export { MAX_TICKS, tickCount } from './powerinfo/templates.ts';

/**
 * Build the detailed-info content of a power, PvE, with enhanced and (base) values.
 *
 * @param gd Game data.
 * @param at Character archetype (mod tables, class name).
 * @param power The power. One with redirects shows its last redirect (shownPower), its name in the
 *   title included, as the client does.
 * @param level 0-based character level (the "as used by level" slider; tables are read at it).
 * @param strength Enhancement strength per attribute offset (powerStrength(...).post); null = unenhanced
 *   (base values only, as for a power the character does not own).
 * @param runAs A real pet that runs the power in the character's place (the client's power_AddPets
 *   lists a pet's powers so: its class's tables, the creator's class for `source.owner>`, every
 *   effect listed as for the character's own power); none: the character runs it.
 * @param boost The build's damage boosts (damageBoost): the tag modes its running powers raise
 *   count in the damage, and the damage rows and damage lines read the boosted damage in place of
 *   the enhanced one; none: neither.
 * @param globalRecharge The build's global recharge (the totals' 'rech' line value, uncapped), when
 *   the caller has the build: the recharge row then notes any of this power's own recharge
 *   enhancement wasted past the recharge strength cap. Left out: no note (no build, or a pet's power).
 */
export function powerInfo(
  gd: GameData,
  at: Archetype,
  power: Power,
  level: number,
  strength: Map<number, number> | null,
  runAs?: RunAs,
  boost?: DamageBoost,
  globalRecharge?: number,
): PowerInfo {
  const runs = shownPower(gd, power);
  const infoRun = makeInfoRun(gd, at, runs, level, strength, runAs, boost);
  const { showBoth, runClassKey, ctx, ownTable } = infoRun;

  // the damage totals (getTotalDamage): the power's templates, then its damage, its pets' and what it executes
  const all: Tmpl[] = [];
  const shown = groupsOf(gd, runs.n, runs.eff, runs.act);
  templates(infoRun, shown.eff, [], all, ctx, false, false, [], shown.ne);
  templates(infoRun, shown.act, [], all, ctx, false, false, [], shown.na);
  const own: Runner = { classKey: runClassKey, table: ownTable, ec: ctx, pet: false, takesStrength: true };
  const damage = totalDamage(infoRun, runs, all, own, 0, 0);

  // the figures (power_AddBaseStats) and the numbers behind them
  const { numbers, figures } = powerFigures(infoRun, all, damage, globalRecharge);

  // the target table (power_AddTargetInfo)
  const target = targetRows(infoRun);

  // the effect sentences (power_AddEffects), the pseudo-pets' first
  const effects: InfoEffect[] = [];
  effectLines(
    infoRun,
    runs.n,
    all,
    runs.type,
    runs.ap ?? 0,
    ownTable,
    runClassKey,
    showBoth,
    null,
    0,
    effects,
    /*takesStrength=*/ true,
  );

  const title = parseMarkup(
    TEXT.title
      .replace('{PowerName}', runs.dn)
      .replace('{level}', String(level + 1))
      .replace('{className}', at.dn),
  );
  return { title, figures, target, effects, numbers };
}
