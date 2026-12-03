/**
 * The exact gains and losses between a build and the same build with other enhancements in its
 * slots: both builds' full totals, and the own numbers of each power whose slots changed. This is
 * what a hovered swap and the final summary show; the search's ranking uses the quick figures.
 */
import type { GameData } from '../../data/gamedata.ts';
import type { Build, Slot } from '../build.ts';
import type { BuildRules } from '../rules.ts';
import { computeTotals, type TotalsLine, type Totals } from '../totals.ts';
import { DEFENSE_SOFT_CAP } from './core.ts';
import { damageTypesDealt } from './dealt.ts';
import { damageKind } from './goals.ts';
import { slottedNumbers } from './powernumbers.ts';
import { isDamageProc, procFigures } from './procs.ts';

/** One figure before and after. */
export interface DiffRow {
  // a totals line key ('rech', 'def.03', 'hp'), a power figure ('damage', 'recharge'), or a proc
  // ('proc:<boost>:<type>')
  key: string;
  label: string; // the totals' own label for the line, or the figure's name
  before: number; // the figure in the build as it is, held at its cap
  after: number; // the figure with the other enhancements, held at its cap
  lowerIsBetter: boolean; // endurance use, a recharge time, a cost
  rawBefore?: number; // the figure before its cap, when the build as it is holds more than the cap
  rawAfter?: number; // the same with the other enhancements
  atCap?: boolean; // with the other enhancements the figure is at its cap or past it (defense: the soft cap)
  wasAtCap?: boolean; // the same for the build as it is
  softCap?: boolean; // the cap is a soft one (defense's 45%): more still counts against enemies with more ToHit
  unused?: boolean; // a damage bonus of a type none of the build's powers deal
}

/** The changed figures of one power. */
export interface PowerDiff {
  key: string; // the power's entry key
  power: number; // its id
  slotted: boolean; // its own slots change (false: only its procs' rate moves, with the build's recharge)
  gains: DiffRow[]; // its own figures that get better
  losses: DiffRow[]; // its own figures that get worse
}

/** Everything a change of enhancements moves. */
export interface BuildDiff {
  gains: DiffRow[]; // totals that get better, in the totals' order
  losses: DiffRow[]; // totals that get worse
  powers: PowerDiff[]; // the powers whose slots changed, with their own figures, and those whose procs' rate moves
}

// the totals lines shown through a figure worked out from them, as the totals panel shows them
// (`raw`: the same figure before its cap)
const DERIVED: Record<
  string,
  { label: string; of: (totals: Totals) => number; raw?: (totals: Totals) => number; lowerIsBetter?: boolean }
> = {
  hp: { label: 'Max HP', of: (totals) => totals.hpMax, raw: (totals) => totals.hpRaw },
  endmax: { label: 'Max End', of: (totals) => totals.enduranceMax },
  regen: {
    label: 'Regeneration',
    of: (totals) => totals.regenerationPerSecond,
    raw: (totals) => totals.regenerationPerSecondRaw,
  },
  recov: { label: 'Recovery', of: (totals) => totals.recoveryPerSecond, raw: (totals) => totals.recoveryPerSecondRaw },
  enduse: { label: 'Endurance use', of: (totals) => totals.enduranceUsePerSecond, lowerIsBetter: true },
  run: { label: 'Running Speed', of: (totals) => totals.speeds.run },
  fly: { label: 'Flying Speed', of: (totals) => totals.speeds.fly },
  jumpspd: { label: 'Jumping Speed', of: (totals) => totals.speeds.jump },
  jumph: { label: 'Max Jump Height', of: (totals) => totals.speeds.jumpHeight },
  perc: { label: 'Perception', of: (totals) => totals.perception },
};

// smallest change worth a row
const EPSILON = 1e-9;
// how far past its cap a derived figure must be to count as over it (the totals panel's own margin)
const OVER = 1e-6;

/**
 * @return Whether a row is a gain (true), a loss (false) or no change (undefined). A figure that
 *   stays at its cap on both sides is judged by what it holds past the cap.
 */
function isGain(r: DiffRow): boolean | undefined {
  let d = r.after - r.before;
  if (Math.abs(d) <= EPSILON) d = (r.rawAfter ?? r.after) - (r.rawBefore ?? r.before);
  if (Math.abs(d) <= EPSILON) return undefined;
  return r.lowerIsBetter ? d < 0 : d > 0;
}

/** @return A totals line's value when it is past the line's cap, else undefined. */
function pastCap(line: TotalsLine | undefined): number | undefined {
  return line && line.cap !== undefined && line.value > line.cap + EPSILON ? line.value : undefined;
}

/** @return Rows split into gains and losses, unchanged rows dropped. */
function split(rows: DiffRow[]): { gains: DiffRow[]; losses: DiffRow[] } {
  return { gains: rows.filter((r) => isGain(r) === true), losses: rows.filter((r) => isGain(r) === false) };
}

/** @return Whether two slot lists hold the same enhancements. */
function sameSlots(a: readonly Slot[], b: readonly Slot[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((slot, i) => {
    const x = slot.enh;
    const y = b[i]!.enh;
    if (!x || !y) return !x && !y;
    return (
      x.boost === y.boost &&
      x.ioLevel === y.ioLevel &&
      (x.rel ?? 0) === (y.rel ?? 0) &&
      (x.boosters ?? 0) === (y.boosters ?? 0)
    );
  });
}

/**
 * Compare a build with the same build re-slotted.
 *
 * 1. Totals: every line after its cap, and the figures the totals panel works out from lines
 *    (max HP, regeneration and recovery per second, endurance use, speeds). Cap raises and the
 *    "all defense" helper line are left out. A figure past its cap also carries what it holds
 *    before the cap, and a row is kept when only that moves. Defense has no cap to show: it is
 *    marked at the soft cap (DEFENSE_SOFT_CAP). A damage bonus of a type none of the build's
 *    powers deal is marked unused (damageTypesDealt), unless a pet's damage can't be read.
 * 2. Powers: for each power whose slots differ, its average damage, heal, accuracy, endurance cost
 *    and recharge time (with the build's global recharge, each side's own), and each damage proc
 *    it holds on either side: its damage a minute (procFigures). A click power whose slots stay
 *    is listed too when the build's recharge moves and it holds a damage proc: the proc fires
 *    more or less often.
 *
 * Both sides are worked out at the build's last level, as the search is (FinderBase), whatever
 * exemplar level the build is set to show.
 *
 * @param gd Game data.
 * @param rules Rules of the build as it is.
 * @param after The build with other enhancements in its slots (same powers, same slots).
 * @param dealt The damage types the build's powers deal (damageTypesDealt), when the caller has
 *   them already: they are the same for every re-slotting of one build.
 * @param totalsGiven The totals of the build as it is, as the search reads them, when the caller
 *   has them already (a screen comparing one build with many: half the work of each comparison).
 * @return The gains and losses.
 */
export function buildDiff(
  gd: GameData,
  rules: BuildRules,
  after: Build,
  dealt: ReadonlySet<number> | null = damageTypesDealt(gd, rules),
  totalsGiven?: Totals,
): BuildDiff {
  const afterRules = rules.reslotted(after);
  const level = rules.lastLevel();
  // as the search reads them: in combat, travel speed and stealth counted (FinderBase)
  const totalsBefore = totalsGiven ?? computeTotals(gd, rules, rules.build, level, 'travel');
  const totalsAfter = computeTotals(gd, afterRules, after, level, 'travel');

  const rows: DiffRow[] = [];
  for (const key of new Set([...totalsBefore.lines.keys(), ...totalsAfter.lines.keys()])) {
    if (key === 'def.base' || key.startsWith('max.')) continue;
    const derived = DERIVED[key];
    const lineBefore = totalsBefore.lines.get(key);
    const lineAfter = totalsAfter.lines.get(key);
    const label = derived?.label ?? lineAfter?.label ?? lineBefore?.label ?? key;
    const of = derived ? derived.of : (totals: Totals) => totals.lines.get(key)?.capped ?? 0;
    const r: DiffRow = {
      key,
      label,
      before: of(totalsBefore),
      after: of(totalsAfter),
      lowerIsBetter: !!derived?.lowerIsBetter,
    };
    const raw = derived?.raw;
    if (raw) {
      // the uncapped figure when it is past the capped one, else undefined
      const past = (totals: Totals) => (raw(totals) > derived.of(totals) + OVER ? raw(totals) : undefined);
      r.rawBefore = past(totalsBefore);
      r.rawAfter = past(totalsAfter);
      // max HP has a cap of its own to stand at; regeneration and recovery only show when past theirs
      const hpCap = key === 'hp' ? lineAfter?.cap : undefined;
      r.atCap = r.rawAfter !== undefined || (hpCap !== undefined && raw(totalsAfter) >= hpCap - OVER);
      r.wasAtCap = r.rawBefore !== undefined || (hpCap !== undefined && raw(totalsBefore) >= hpCap - OVER);
    } else if (!derived) {
      r.rawBefore = pastCap(lineBefore);
      r.rawAfter = pastCap(lineAfter);
      // whether a line stands at its cap (a defense line, at the soft cap)
      const isAtCap = (line: TotalsLine | undefined) =>
        key.startsWith('def.')
          ? (line?.value ?? 0) >= DEFENSE_SOFT_CAP - EPSILON
          : !!line && line.cap !== undefined && line.value >= line.cap - EPSILON;
      r.atCap = isAtCap(lineAfter);
      r.wasAtCap = isAtCap(lineBefore);
      if (key.startsWith('def.')) r.softCap = true;
    }
    if (dealt && key.startsWith('dmg.') && damageKind(gd, key) === 'dmg' && !dealt.has(Number(key.slice(4))))
      r.unused = true;
    rows.push(r);
  }

  const before = new Map(rules.entries().map((e) => [e.key, e]));
  const recharge0 = totalsBefore.lines.get('rech')?.capped ?? 0;
  const recharge1 = totalsAfter.lines.get('rech')?.capped ?? 0;
  // whether a power's slots hold a damage proc that counts at the level worked out
  const holdsProc = (slots: readonly Slot[]) =>
    slots.some((slot) => {
      // an enhancement the data doesn't know holds no proc, nor does a slot placed past the level worked out
      const boost = slot.enh && slot.level <= level ? gd.powerById.get(slot.enh.boost) : undefined;
      return !!boost && isDamageProc(gd, boost);
    });
  const powers: PowerDiff[] = [];
  for (const entry of afterRules.entries()) {
    const was = before.get(entry.key);
    if (!was) continue;
    const changed = !sameSlots(was.slots, entry.slots);
    // a click's procs fire more or less often when the build's recharge moves, though its own slots stay
    if (
      !changed &&
      !(Math.abs(recharge1 - recharge0) > EPSILON && entry.power.type === 'Click' && holdsProc(entry.slots))
    )
      continue;
    const a = slottedNumbers(gd, rules.at, entry.power, was.slots, totalsBefore.level, recharge0);
    const b = slottedNumbers(gd, rules.at, entry.power, entry.slots, totalsAfter.level, recharge1);
    const own: DiffRow[] = [];
    /**
     * Adds one before-and-after row for this power.
     *
     * @param key Row key.
     * @param label Row label.
     * @param x The figure before.
     * @param y The figure after.
     * @param lowerIsBetter Whether a lower figure is the better one.
     */
    const row = (key: string, label: string, x: number, y: number, lowerIsBetter = false) => {
      // (a figure that is no number, such as a power that never recharges, is not shown)
      if (Number.isFinite(x) && Number.isFinite(y)) own.push({ key, label, before: x, after: y, lowerIsBetter });
    };
    if (changed) {
      if (a.damage.base) row('damage', 'Average damage', a.damage.enhanced, b.damage.enhanced);
      if (a.heal.base) row('heal', 'Heal', a.heal.enhanced, b.heal.enhanced);
      if (a.accuracy.base) row('accuracy', 'Accuracy', a.accuracy.enhanced, b.accuracy.enhanced);
      if (a.recharge.base)
        row('recharge', 'Recharge time', a.rechargeGlobal, b.rechargeGlobal, /*lowerIsBetter=*/ true);
      if (a.endurance.base)
        row('endurance', 'Endurance cost', a.endurance.enhanced, b.endurance.enhanced, /*lowerIsBetter=*/ true);
    }
    /**
     * Each damage proc on one side: its damage a minute, named with the rate it has where it is
     * slotted (two of one proc and type in a power are one row: their rates and damage added up).
     *
     * @param slots The power's slots on that side.
     * @param level The level the totals are worked out at.
     * @param n The power's slotted numbers on that side.
     * @return The proc rows by key, each with its damage type, procs a minute and damage.
     */
    const sum = (slots: readonly Slot[], level: number, n: typeof a) => {
      const by = new Map<string, { type: number; perMin: number; damage: number }>();
      for (const f of procFigures(gd, rules.at, entry.power, slots, level, n)) {
        const key = `proc:${f.boost}:${f.type}`;
        const current = by.get(key);
        if (current)
          by.set(key, { type: f.type, perMin: current.perMin + f.perMin, damage: current.damage + f.damage });
        else by.set(key, { type: f.type, perMin: f.perMin, damage: f.damage });
      }
      return by;
    };
    const procs0 = sum(was.slots, totalsBefore.level, a);
    const procs1 = sum(entry.slots, totalsAfter.level, b);
    for (const key of new Set([...procs0.keys(), ...procs1.keys()])) {
      const x = procs0.get(key);
      const y = procs1.get(key);
      const shown = (y ?? x)!;
      const type = (gd.core.attribNames.Damage[shown.type]?.dn ?? 'Proc').replace(/_/g, ' ');
      row(key, `${type} Damage (Proc, ${shown.perMin.toFixed(1)}/min)`, x?.damage ?? 0, y?.damage ?? 0);
    }
    const parts = split(own);
    if (changed || parts.gains.length || parts.losses.length)
      powers.push({ key: entry.key, power: entry.power.id, slotted: changed, ...parts });
  }
  return { ...split(rows), powers };
}
