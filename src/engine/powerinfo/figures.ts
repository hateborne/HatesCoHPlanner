/**
 * The power info's figures (the client's power_AddBaseStats): damage, activation, recharge,
 * endurance, accuracy, interrupt and available level, and the numbers they are written from.
 */
import { affectsSelf } from '../effects.ts';
import { lineCap, rechargeWaste } from '../totals.ts';
import { ASPECT } from './attribs.ts';
import { expectedHits, type Damage } from './damage.ts';
import { TEXT, f2, prettyDuration } from './markup.ts';
import { bonusOf, pair, row } from './rows.ts';
import type { InfoRun } from './run.ts';
import { magnitudeAndDuration, requirementNotes, type Tmpl } from './templates.ts';
import type { BaseAndEnhanced, InfoRow, PowerNumbers } from './types.ts';

/**
 * The heal a power gives its caster (the "heal ... on self" sentences), counted as getTotalDamage
 * counts damage: effects that need a condition left out, chances and ticks by expectedHits.
 *
 * @param infoRun The power info's shared state.
 * @param all The power's templates.
 * @return The heal per activation, base and enhanced.
 */
function healOf(infoRun: InfoRun, all: readonly Tmpl[]): BaseAndEnhanced {
  const { gd, power, boost, strengthAt, ownTable } = infoRun;
  const HEAL = gd.attribByName.get('DamageType07') ?? 28;
  let healBase = 0;
  let healEnhanced = 0;
  for (const t of all) {
    if (!t.counted || t.attrib !== HEAL || ASPECT[t.attribMod.asp] !== 'Abs' || !affectsSelf(power, t.attribMod))
      continue;
    if (requirementNotes(t.requirements, true).length) continue;
    const { magnitude, duration } = magnitudeAndDuration(ownTable(t.attribMod.tbl), t.attribMod);
    if (!(magnitude > 0)) continue;
    const hits = expectedHits(boost, t, duration);
    healBase += magnitude * hits;
    healEnhanced += magnitude * hits * (1 + (t.attribMod.fl?.includes('IgnoreStrength') ? 0 : strengthAt(t.attrib)));
  }
  return { base: healBase, enhanced: healEnhanced };
}

// the colour of the recharge wall note: the totals' colour for a figure at its cap (the palette's ATTENTION)
const CAP_NOTE_COLOR = '#ffd24a';
// wasted recharge under this (0.05%) would read "+0.0%": no note
const WASTE_SHOWN = 0.0005;

/** @return A strength as a percentage with one decimal (0.45 -> "45.0"). */
const trimPercent = (strength: number): string => (strength * 100).toFixed(1);

/**
 * power_AddBaseStats: a power's figures rows and the numbers behind them.
 *
 * @param infoRun The power info's shared state.
 * @param all The power's templates.
 * @param damage Its damage totals (totalDamage).
 * @param globalRecharge The build's global recharge (the totals' 'rech' line, uncapped), when the
 *   caller has the build: the recharge row then notes what the wall wastes; left out: no note.
 * @return The numbers and the rows.
 */
export function powerFigures(
  infoRun: InfoRun,
  all: readonly Tmpl[],
  damage: Damage,
  globalRecharge?: number,
): { numbers: PowerNumbers; figures: InfoRow[] } {
  const { gd, at, power, level, runAs, boost, O, showBoth, strengthAt } = infoRun;
  const { base: damageBase, total: damageTotal, boosted: damageBoosted } = damage;
  const rechargeStrength = strengthAt(O['RechargeTime']);
  const enhancedRecharge = power.rech !== undefined ? (power.rech ?? 0) / (1 + rechargeStrength) : 0;
  const baseRecharge = power.rech ?? 0;
  const baseEndurance = power.end ?? 0;
  const enhancedEndurance = baseEndurance / (1 + strengthAt(O['EnduranceDiscount']));
  const baseAccuracy = power.acc ?? 1;
  const enhancedAccuracy = baseAccuracy * (1 + strengthAt(O['Accuracy']));
  const baseInt = power.intr ?? 0;
  const enhancedInterrupt = baseInt / (1 + strengthAt(O['InterruptTime']));
  const cast = power.cast ?? 0;

  const numbers: PowerNumbers = {
    damage: { base: damageBase, enhanced: damageTotal },
    damageBoosted,
    heal: healOf(infoRun, all),
    recharge: { base: baseRecharge, enhanced: enhancedRecharge },
    endurance: { base: baseEndurance, enhanced: enhancedEndurance },
    accuracy: { base: baseAccuracy, enhanced: enhancedAccuracy },
    cast,
  };

  const figures: InfoRow[] = [];
  // with the build's damage boosts the damage rows read the boosted damage in place of the
  // enhanced one: "boosted (base)"
  const damageShown = boost ? damageBoosted : damageTotal;
  if (damageBase) {
    // its bonus is read back from the damage: parts of it (a pet's) may take no enhancement
    figures.push(
      row(
        TEXT.totalDamage,
        `<color #ff4b4b>${pair(showBoth, damageShown, damageBase, f2)}`,
        bonusOf(showBoth, damageTotal / damageBase - 1, damageTotal, damageBase),
      ),
    );
  }
  const timed = power.type !== 'Auto';
  if (timed && damageBase && cast) {
    figures.push(row(TEXT.damagePerAct, `<color #ff4b4b>${pair(showBoth, damageShown / cast, damageBase / cast, f2)}`));
  }
  // a power with neither a cast time nor a recharge has no cycle to divide by (a pet's Self
  // Destruct): the row is left out, as the one above is for a power with no cast time
  if (timed && damageBase && cast + baseRecharge > 0 && cast + enhancedRecharge > 0) {
    const dpc = damageBase / (cast + baseRecharge);
    const dpcEnhanced = damageShown / (cast + enhancedRecharge);
    figures.push(row(TEXT.damagePerCast, `<color #ff4b4b>${pair(showBoth, dpcEnhanced, dpc, f2)}`));
  }
  if (timed) {
    figures.push(row(TEXT.activationTime, `<color #ffffff>${prettyDuration(cast)}`));
    const rechargeRow = row(
      TEXT.rechargeTime,
      `<color #ffffff>${pair(showBoth, enhancedRecharge, baseRecharge, prettyDuration)}`,
      bonusOf(showBoth, rechargeStrength, enhancedRecharge, baseRecharge),
    );
    // the planner's own note (not the client's): the power's own recharge enhancement that the
    // recharge strength cap leaves no room for, beside the build's global recharge
    if (globalRecharge !== undefined && showBoth && !runAs && baseRecharge > 0) {
      const cap = lineCap(at, 'rech', level);
      const waste = cap !== undefined ? rechargeWaste(rechargeStrength, globalRecharge, cap) : null;
      if (waste && waste.wasted > WASTE_SHOWN) {
        rechargeRow.value.push({
          text: `  [+${(waste.cap * 100).toFixed(0)}% recharge cap: +${trimPercent(waste.wasted)}% of this power's +${trimPercent(rechargeStrength)}% recharge enhancement does nothing]`,
          color: CAP_NOTE_COLOR,
          italic: true,
        });
      }
    }
    figures.push(rechargeRow);
    if (baseEndurance) {
      if (power.type === 'Toggle') {
        const ap = power.ap || 1;
        figures.push(
          row(
            TEXT.enduranceCost,
            `<color #45bdff>${pair(showBoth, enhancedEndurance / ap, baseEndurance / ap, f2, '/s')}`,
            bonusOf(showBoth, strengthAt(O['EnduranceDiscount']), enhancedEndurance, baseEndurance),
          ),
        );
      } else {
        figures.push(
          row(
            TEXT.enduranceCost,
            `<color #45bdff>${pair(showBoth, enhancedEndurance, baseEndurance, f2)}`,
            bonusOf(showBoth, strengthAt(O['EnduranceDiscount']), enhancedEndurance, baseEndurance),
          ),
        );
      }
    }
  }
  if (baseAccuracy)
    figures.push(
      row(
        TEXT.accuracy,
        `<color #ffed61>${pair(showBoth, enhancedAccuracy, baseAccuracy, f2, 'X')}`,
        bonusOf(showBoth, strengthAt(O['Accuracy']), enhancedAccuracy, baseAccuracy),
      ),
    );
  if (baseInt)
    figures.push(
      row(
        TEXT.interruptTime,
        `<color #ffffff>${pair(showBoth, enhancedInterrupt, baseInt, prettyDuration)}`,
        bonusOf(showBoth, strengthAt(O['InterruptTime']), enhancedInterrupt, baseInt),
      ),
    );
  const ref = gd.setOfPower.get(power.id);
  const av = ref?.powerSet.av[ref.index] ?? 0;
  if (av > 0) figures.push(row(TEXT.availableLevel, `<color #ffffff>${av + 1}`));
  return { numbers, figures };
}
