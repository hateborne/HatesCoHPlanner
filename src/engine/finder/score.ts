/**
 * What a change to one power's slots is worth to a search, in typical bonuses.
 *
 * Four parts, added up:
 * 1. Totals: each line's change (after caps) in units of the stat, times the stat's worth.
 * 2. The power's own job: what its slotting does for its role (an attack's damage and accuracy, a
 *    heal's strength and recharge), counted as the global bonus that would do the same for the
 *    build: the change in enhancement strength, times the power's share of the build's output in
 *    that role (its share of the attacks' damage per second, of the heals' healing per second).
 * 3. A mark-down when the change guts something the power is slotted for (its output, accuracy or
 *    recharge multiplier falls by a fifth or more), whatever the search's goals.
 * 4. Needs: stats nearly every build of the archetype or power set holds (knockback protection).
 *    Falling under the typical amount is marked down; climbing toward it is marked up.
 */
import type { GameData } from '../../data/gamedata.ts';
import { clamp } from '../../data/numbers.ts';
import type { Archetype, Power } from '../../data/types.ts';
import { powerInfo, type PowerNumbers } from '../powerinfo.ts';
import type { BuildEntry } from '../rules.ts';
import type { Vec } from './bonusvector.ts';
import type { BonusRef, EntryState, FinderBase } from './core.ts';
import type { Channel, Weights } from './goals.ts';
import { withRunTimes } from './powernumbers.ts';
import { rolesOf, type Aspect, type PowerRoles, type Role } from './roles.ts';

// a multiplier that falls to this share of what it was, or lower, counts as gutted
export const CRIPPLE_RATIO = 0.8;
// the mark-down for a gutted aspect: this many typical bonuses times the share lost
// UNCONFIRMED default
export const CRIPPLE_PENALTY = 10;
// what a need is worth from nothing to its typical amount, in typical bonuses
// UNCONFIRMED default
export const NEED_WEIGHT = 6;
// the knockback protection a build that needs any is held to: two knockback protection pieces
// (4 each). The owner's choice: the statistics' medians come out as fractions (7.5) no bonus gives
export const KNOCKBACK_NEED = 8;
// the least a power counts among the powers of its role, as a share of an even split: a power
// whose output the planner can't put a number on still matters
export const SHARE_FLOOR_OF_EVEN = 0.25;

// each power's unenhanced numbers by archetype and level, per game data: they depend on nothing
// else, and every search of a build (one per kept swap ticked) asks for the same ones again
const bareNumbers = new WeakMap<GameData, Map<string, PowerNumbers>>();

/**
 * A power's numbers with nothing slotted (kept after the first look).
 *
 * @param gd Game data.
 * @param at The archetype.
 * @param power The power.
 * @param level 0-based level.
 * @return Its numbers, as powerInfo gives them without slots.
 */
function bareNumbersOf(gd: GameData, at: Archetype, power: Power, level: number): PowerNumbers {
  let known = bareNumbers.get(gd);
  if (!known) bareNumbers.set(gd, (known = new Map()));
  const key = `${at.n}|${power.id}|${level}`;
  let numbers = known.get(key);
  if (!numbers) known.set(key, (numbers = withRunTimes(gd, power, powerInfo(gd, at, power, level, null).numbers, 0)));
  return numbers;
}

/** An aspect of a power that a change guts. */
export interface Crippled {
  role: Role; // the job that suffers
  aspect: Aspect; // what about it: its output, accuracy or recharge
  lost: number; // share of the multiplier lost (0.3 = 30% weaker)
  only: boolean; // the build has no other power of this role
}

/** A need a change moves. */
export interface NeedMove {
  lineKey: string; // the stat's totals line key
  before: number; // what the build holds
  after: number; // what it would hold
  typical: number; // what builds like it typically hold
}

/** A change to one power's slots, scored. */
export interface Scored {
  score: number; // in typical bonuses; higher is better
  // the part of the score from what the search names: its priorities and bonuses (no BASELINE, no
  // mark-downs)
  asked: number;
  lines: Vec; // the totals lines' changes, before caps
  wasted: BonusRef[]; // bonuses lost to the rule of five
  counted: Map<number, number>; // bonus power id -> change in the copies of it that count
  capLost: string[]; // stats that were at their cap (defense: the soft cap) and fall under it
  crippled: Crippled[]; // what the change guts
  needs: NeedMove[]; // needs the change takes under their typical amount, or lowers while under it
}

/** Scores changes to the powers of one build for one search. */
export class Scorer {
  private readonly roles = new Map<number, PowerRoles>(); // power id -> its roles
  // the build's powers per role
  private readonly counts: Record<Role, number> = { singleTarget: 0, aoe: 0, heal: 0, control: 0, other: 0 };
  private readonly shares = new Map<string, number>(); // entry key and role -> the power's share of the role's output
  private readonly accuracy: number; // attribute offset of Accuracy
  private readonly recharge: number; // attribute offset of RechargeTime
  private readonly enduranceDiscount: number; // attribute offset of EnduranceDiscount

  /**
   * Read the build's powers: their roles, and each one's share of its role's output.
   *
   * @param base The build.
   * @param weights What the search's goals make each stat and channel worth.
   * @param needs Stat key -> the typical amount builds like this one hold.
   */
  constructor(
    readonly base: FinderBase,
    readonly weights: Weights,
    readonly needs: ReadonlyMap<string, number>,
  ) {
    const gd = base.gd;
    this.accuracy = gd.attribByName.get('Accuracy') ?? 356;
    this.recharge = gd.attribByName.get('RechargeTime') ?? 360;
    this.enduranceDiscount = gd.attribByName.get('EnduranceDiscount') ?? 368;
    // each power's output per second in its roles, unenhanced: an attack's average damage or a
    // heal's hit points over its activation and recharge time (a toggle's: its activation period)
    const output = new Map<string, number>();
    const totals: Record<Role, number> = { singleTarget: 0, aoe: 0, heal: 0, control: 0, other: 0 };
    for (const entry of base.totalsState.entries) {
      if (!base.rules.slottable(entry.power)) continue;
      const roles = this.rolesOf(entry).roles;
      const n = roles.some((r) => r.role !== 'control' && r.role !== 'other')
        ? bareNumbersOf(gd, base.at, entry.power, base.level)
        : undefined;
      const cycle = entry.power.type === 'Click' ? (n?.cast ?? 0) + (n?.recharge.base ?? 0) : (entry.power.ap ?? 0);
      for (const r of roles) {
        this.counts[r.role]++;
        const amount =
          r.role === 'heal'
            ? (n?.heal.base ?? 0)
            : r.role === 'singleTarget' || r.role === 'aoe'
              ? (n?.damage.base ?? 0)
              : 1;
        const perSecond = r.role === 'control' || r.role === 'other' ? 1 : amount / Math.max(0.5, cycle);
        output.set(`${entry.key}|${r.role}`, perSecond);
        totals[r.role] += perSecond;
      }
    }
    for (const [key, perSecond] of output) {
      const role = key.slice(key.indexOf('|') + 1) as Role;
      const even = 1 / this.counts[role];
      const share = totals[role] > 0 ? perSecond / totals[role] : even;
      this.shares.set(key, Math.max(share, SHARE_FLOOR_OF_EVEN * even));
    }
  }

  /** @return A power's share of what the build's powers of a role put out (0..1). */
  shareOf(entry: BuildEntry, role: Role): number {
    return this.shares.get(`${entry.key}|${role}`) ?? 1 / Math.max(1, this.counts[role]);
  }

  /** @return A power's roles (kept after the first look). */
  rolesOf(entry: BuildEntry): PowerRoles {
    let r = this.roles.get(entry.power.id);
    if (!r) this.roles.set(entry.power.id, (r = rolesOf(this.base.gd, entry.power)));
    return r;
  }

  /** @return How many of the build's powers have a role. */
  roleCount(role: Role): number {
    return this.counts[role];
  }

  /**
   * Score one power going from the slotting the build has to another.
   *
   * @param entry The power's entry.
   * @param from Its state as the build has it.
   * @param to Its state with the other slotting.
   * @return The score with what it was made from.
   */
  score(entry: BuildEntry, from: EntryState, to: EntryState): Scored {
    const { base, weights } = this;
    const { lines, wasted, counted } = base.delta(entry, from, to);
    let score = 0;
    let asked = 0;

    const capLost: string[] = [];
    for (const [key, change] of lines) {
      const real = base.cappedChange(key, change);
      const cap = base.cap(key);
      if (cap !== undefined && base.value(key) >= cap - 1e-9 && base.value(key) + change < cap - 1e-9)
        capLost.push(key);
      const w = (real < 0 ? weights.lineLossWorth : weights.lineWorth).get(key);
      const unit = weights.unit.get(key);
      if (w && unit) score += (w * real) / unit;
      if (unit) asked += ((weights.asked.get(key) ?? 0) * real) / unit;
    }

    const roles = this.rolesOf(entry);
    const running = entry.level <= base.level && base.totalsState.isOn(entry);
    const crippled: Crippled[] = [];
    /**
     * Over the attributes an aspect is made of: the mean change in strength, and the largest share
     * of a multiplier lost (a debuff toggle slotted for one of the three things it takes is gutted
     * when that one goes).
     *
     * @param attribs The attribute ids the aspect is made of.
     * @return The mean strength change and the largest share lost.
     */
    const change = (attribs: number[]): { gain: number; lost: number } => {
      if (!attribs.length) return { gain: 0, lost: 0 };
      let gain = 0;
      let lost = 0;
      for (const attrib of attribs) {
        const s0 = from.strength.get(attrib) ?? 0;
        const s1 = to.strength.get(attrib) ?? 0;
        gain += s1 - s0;
        // (a strength of -100% or under has no multiplier left to lose a share of, and no more
        // than all of one can go)
        if (1 + s0 > 1e-9) lost = Math.max(lost, Math.min(1, 1 - (1 + s1) / (1 + s0)));
      }
      return { gain: gain / attribs.length, lost };
    };
    /**
     * Adds the score and asked-for amount of one role's aspect, and notes the role when the change
     * cripples it.
     *
     * @param role The role the power plays.
     * @param aspect The aspect (output, accuracy, recharge or endurance).
     * @param attribs The attribute ids the aspect is made of.
     * @param guard Whether a crippling loss counts against the swap (not for endurance).
     * @param part The part of the power's change this role stands for (1: all of it).
     */
    const count = (role: Role, aspect: Aspect, attribs: number[], guard: boolean, part = 1) => {
      const { gain, lost } = change(attribs);
      if (!gain) return;
      const channel: Channel = `${role}.${aspect}`;
      const w = (gain < 0 ? weights.channelLoss : weights.channel).get(channel) ?? 0;
      const share = this.shareOf(entry, role) * part;
      score += (w * gain * share) / weights.channelUnit[channel];
      asked += ((weights.askedChannel.get(channel) ?? 0) * gain * share) / weights.channelUnit[channel];
      if (guard && lost >= 1 - CRIPPLE_RATIO && !crippled.some((c) => c.aspect === aspect && aspect !== 'output')) {
        crippled.push({ role, aspect, lost, only: this.counts[role] === 1 });
        score -= CRIPPLE_PENALTY * lost;
      }
    };
    for (const r of roles.roles) {
      // a running power's buffs on its own user are already in the totals lines; one aimed at
      // enemies or allies (a debuff toggle) moves no line, so its strength counts here
      if (!(r.role === 'other' && running && roles.onSelf)) count(r.role, 'output', r.output, /*guard=*/ true);
      if (roles.accuracy) count(r.role, 'accuracy', [this.accuracy], /*guard=*/ true);
      if (roles.recharge) count(r.role, 'recharge', [this.recharge], /*guard=*/ true);
      // (a power pays its cost once, whatever roles it plays: each role stands for an even part of it)
      if (roles.endurance)
        count(r.role, 'endurance', [this.enduranceDiscount], /*guard=*/ false, 1 / roles.roles.length);
    }

    const needs: NeedMove[] = [];
    for (const [lineKey, typical] of this.needs) {
      const moved = lines.get(lineKey);
      if (!moved || typical <= 0) continue;
      const before = base.value(lineKey);
      const after = before + moved;
      // a value kept between 0 and the typical amount
      const held = (value: number) => clamp(value, 0, typical);
      score += (NEED_WEIGHT * (held(after) - held(before))) / typical;
      if (after < before && after < typical) needs.push({ lineKey, before, after, typical });
    }
    return { score, asked, lines, wasted, counted, capLost, crippled, needs };
  }
}

/**
 * The needs of a build: what builds of its archetype and of its two power sets nearly all hold.
 *
 * @param needs The statistics' needs, by archetype or power set internal name.
 * @param names The build's archetype, primary and secondary internal names.
 * @return Stat key -> the largest typical amount any of them asks for. Knockback protection, where
 *   the statistics name it at all, is held to KNOCKBACK_NEED whatever amount they give. Knockup
 *   protection is left to knockback's entry: the same enhancements give both.
 */
export function needsFor(
  needs: Record<string, Record<string, { typical: number }>>,
  names: string[],
): Map<string, number> {
  const out = new Map<string, number>();
  for (const name of names) {
    for (const [lineKey, need] of Object.entries(needs[name] ?? {}))
      out.set(lineKey, Math.max(out.get(lineKey) ?? 0, need.typical));
  }
  if (out.has('mezprot.Knock')) {
    out.set('mezprot.Knock', KNOCKBACK_NEED);
    out.delete('mezprot.Knockup');
  }
  return out;
}
