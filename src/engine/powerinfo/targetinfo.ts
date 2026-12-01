/**
 * The power info's target table (the client's power_AddTargetInfo): power type, target type,
 * range, effect area, attack types and aggro type.
 */
import { POWER_TYPE, TARGET_TYPE, attribNameAt } from './attribs.ts';
import { TEXT, f2 } from './markup.ts';
import { bonusOf, pair, row } from './rows.ts';
import type { InfoRun } from './run.ts';
import type { InfoRow } from './types.ts';

/**
 * power_AddTargetInfo: a power's target rows.
 *
 * @param infoRun The power info's shared state.
 * @return The rows.
 */
export function targetRows(infoRun: InfoRun): InfoRow[] {
  const { gd, power, O, showBoth, strengthAt } = infoRun;
  const target: InfoRow[] = [];
  target.push(row(TEXT.powerType, `<color #ffffff>${POWER_TYPE[power.type] ?? 'Unknown'}`));
  target.push(row(TEXT.targetType, `<color #ffffff>${TARGET_TYPE[power.tgt] ?? 'Unknown'}`));
  if (power.rng) {
    const enhancedRange = power.rng * (1 + strengthAt(O['Range']));
    target.push(
      row(
        TEXT.powerRange,
        `<color #ffffff>${pair(showBoth, enhancedRange, power.rng, f2, ' ft.')}`,
        bonusOf(showBoth, strengthAt(O['Range']), enhancedRange, power.rng),
      ),
    );
  }
  const area = power.area;
  // the client's EffectArea row (power_AddTargetInfo): Character, Cone, Sphere, Location and Chain;
  // none for Map and later kinds
  if (area === undefined || area === 'Sphere' || area === 'Cone' || area === 'Location' || area === 'Chain') {
    let a: string;
    if (area === 'Chain') a = `Chain -- ${f2(power.rad ?? 0)} ft. jump distance`;
    else if (area === 'Cone') {
      a = `Cone -- ${f2(power.rad ?? 0)} ft. radius<br>${f2(((power.arc ?? 0) * 180) / Math.PI)} degree arc`;
    } else if (area === 'Sphere') a = `AoE -- ${f2(power.rad ?? 0)} ft. radius`;
    else if (area === 'Location') a = TEXT.locationTarget;
    else a = TEXT.singleTarget;
    if (power.maxT) a += `<br>${TEXT.maxTargets.replace('{max}', String(power.maxT))}`;
    target.push(row(TEXT.effectArea, `<color #ffffff>${a}`));
  }
  if (power.atk && power.atk.length) {
    const names = power.atk.map((o) => {
      return attribNameAt(gd, O, o) ?? String(o);
    });
    target.push(row(TEXT.attackTypes, `<color #ffffff>${names.join(', ')}`));
  }
  // the "Aggro Type" row (AIReport), from the version's info file
  const aggro = gd.info?.aggro[power.n];
  if (aggro) target.push(row(gd.info?.text.AggroReport ?? 'Aggro Type:', `<color #ffffff>${aggro}`));
  return target;
}
