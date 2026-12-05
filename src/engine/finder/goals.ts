/**
 * What a search's goals are worth, stat by stat.
 *
 * Everything is counted in "typical bonuses": a stat's unit is the size of one typical set bonus
 * in it (from the build statistics), so one unit of recharge and one unit of defense are each "one
 * set bonus worth". A goal is a bundle of stats and of power channels (what a power's own slotting
 * does for a role: an attack's damage, a heal's recharge). A chosen goal counts by its importance.
 * What the search did not name still counts: a little when gained (BASELINE), and in full when
 * given up (LOSS_WEIGHT), so a swap never looks cheap for what it takes away.
 */
import { GameData } from '../../data/gamedata.ts';
import type { FinderGroup, FinderStatistics } from '../../data/finderstatistics.ts';
import { chosenGoals, IMPORTANCE, type FinderQuery, type GoalId } from './query.ts';
import type { Aspect, Role } from './roles.ts';

// what a gain in a goal the search did not pick counts: half of Low
// UNCONFIRMED default
export const BASELINE = 0.25;
// the least a loss counts, in any goal, picked or not: as much as a Medium goal
// UNCONFIRMED default
export const LOSS_WEIGHT = 1;
// what the wanted bonus and each additional bonus add to their own stat's worth
// UNCONFIRMED defaults: the wanted bonus like two High goals, an additional one like High
export const MAIN_WEIGHT = 4;
export const EXTRA_WEIGHT = 2;
// the least a stat of a goal counts beside the goal's most used stat (defense and resistance
// types, weighed by how the archetype's builds spend on them)
export const SHARE_FLOOR = 0.25;
// one unit of a power's own output where no set bonus gives the same thing to measure it by
// (hold duration, a buff's strength): 4% enhancement
// UNCONFIRMED default: the totals carry no line for these, so the statistics have no unit for them
export const OUTPUT_UNIT = 0.04;

/** A power channel: a role and what enhancements change about it ('singleTarget.output', 'heal.recharge'). */
export type Channel = `${Role}.${Aspect}`;

const ROLES: Role[] = ['singleTarget', 'aoe', 'heal', 'control', 'other'];
const ASPECTS: Aspect[] = ['output', 'accuracy', 'recharge', 'endurance'];

/** Every channel. */
export const CHANNELS: Channel[] = ROLES.flatMap((r) => ASPECTS.map((a): Channel => `${r}.${a}`));

/** @return The family a stat key belongs to ('def', 'res', 'dmg', 'mezres', ...), or the key itself. */
export function familyOf(key: string): string {
  const dot = key.indexOf('.');
  return dot < 0 ? key : key.slice(0, dot);
}

/** One goal: the stats and channels it is made of, each with its part (1 = counts in full). */
interface GoalDefinition {
  lineWeights: Record<string, number>; // by stat key, or by family ('def', 'dmg') for every stat in it
  shares?: boolean; // weigh the family's stats by how the archetype's builds spend on them
  channels: Partial<Record<Channel, number>>; // the power channels it is made of, each with its part
}

// the channels of one aspect across every role, each with the same part
const each = (aspect: Aspect, part: number): Partial<Record<Channel, number>> =>
  Object.fromEntries(ROLES.map((r) => [`${r}.${aspect}`, part]));

// 'dmg' stands for the attack damage types only (see attackDamage); 'heal' for the healing bonus
const GOAL_DEFINITIONS: Record<GoalId | 'utility', GoalDefinition> = {
  defense: { lineWeights: { def: 1 }, shares: true, channels: {} },
  resistance: { lineWeights: { res: 1 }, shares: true, channels: {} },
  recharge: { lineWeights: { rech: 1 }, channels: each('recharge', 0.25) },
  singleTargetDamage: {
    lineWeights: { dmg: 1, acc: 0.5, tohit: 0.5, rech: 0.5 },
    channels: { 'singleTarget.output': 1, 'singleTarget.accuracy': 0.5, 'singleTarget.recharge': 0.5 },
  },
  aoeDamage: {
    lineWeights: { dmg: 1, acc: 0.5, tohit: 0.5, rech: 0.5 },
    channels: { 'aoe.output': 1, 'aoe.accuracy': 0.5, 'aoe.recharge': 0.5 },
  },
  balancedDamage: {
    lineWeights: { dmg: 1, acc: 0.5, tohit: 0.5, rech: 0.5 },
    channels: {
      'singleTarget.output': 0.5,
      'singleTarget.accuracy': 0.25,
      'singleTarget.recharge': 0.25,
      'aoe.output': 0.5,
      'aoe.accuracy': 0.25,
      'aoe.recharge': 0.25,
    },
  },
  sustain: { lineWeights: { hp: 1, regen: 1, heal: 1, absorb: 1 }, channels: { 'heal.output': 1, 'heal.recharge': 1 } },
  endurance: { lineWeights: { recov: 1, endmax: 1, endrdx: 1, enduse: 1 }, channels: each('endurance', 1) },
  accuracy: { lineWeights: { acc: 1, tohit: 1 }, channels: each('accuracy', 0.5) },
  control: {
    lineWeights: { rech: 0.25, acc: 0.25 },
    channels: { 'control.output': 1, 'control.accuracy': 0.5, 'control.recharge': 0.5 },
  },
  status: { lineWeights: { mezres: 1, mezprot: 1, resx: 1 }, channels: {} },
  movement: { lineWeights: { run: 0.25, fly: 0.25, jumpspd: 0.25, jumph: 0.25 }, channels: {} },
  // never offered: what the other powers' own slotting is for (a buff's strength, a debuff's)
  utility: { lineWeights: {}, channels: { 'other.output': 1 } },
};

/**
 * @return The name a goal knows a stat by: its family ('def', 'res'), the stat itself ('rech'),
 *   'dmg' or 'heal' for a damage bonus, or undefined for one no goal reads (a cap line).
 */
function goalStatName(gd: GameData, key: string): string | undefined {
  const family = familyOf(key);
  if (family === 'dmg') return damageKind(gd, key);
  return family === 'max' ? undefined : family === key ? key : family;
}

// namesLine's answer for a line the search names only as its wanted or an also-preferred bonus
export const NAMED_BONUS = -1;

/**
 * Which part of a search names a totals line: the first priority row it is chiefly made of (the
 * stats with the priority's largest part: damage for Area damage, not the recharge it also counts
 * at half), else the wanted bonus or one of the bonuses the search also prefers.
 *
 * @param gd Game data (which damage lines are healing).
 * @param q The search.
 * @param key The line's key ('rech', 'def.03').
 * @return The priority's row (its index in q.goals), NAMED_BONUS, or null when the search doesn't name it.
 */
export function namesLine(gd: GameData, q: FinderQuery, key: string): number | null {
  const name = goalStatName(gd, key);
  if (name) {
    const row = q.goals.findIndex((g) => {
      if (!g.goal) return false;
      const parts = GOAL_DEFINITIONS[g.goal].lineWeights;
      const most = Math.max(0, ...Object.values(parts));
      return most > 0 && (parts[name] ?? 0) >= most;
    });
    if (row >= 0) return row;
  }
  return q.main?.lineKey === key || q.extra.includes(key) ? NAMED_BONUS : null;
}

/** What a search's goals make each stat and channel worth. */
export interface Weights {
  lineWorth: Map<string, number>; // stat key -> worth of one unit gained
  lineLossWorth: Map<string, number>; // stat key -> worth of one unit lost (never less than a gain's)
  unit: Map<string, number>; // stat key -> the size of one typical bonus (stats without one are absent)
  channel: Map<Channel, number>; // channel -> worth of one unit gained
  channelLoss: Map<Channel, number>; // channel -> worth of one unit lost
  channelUnit: Record<Channel, number>; // channel -> enhancement strength that makes one unit
  // stat key -> the part of its worth the search itself names (its priorities and bonuses), without
  // BASELINE
  asked: Map<string, number>;
  askedChannel: Map<Channel, number>; // channel -> the part of its worth the search's priorities name
}

/**
 * The group of builds a character's weights come from: its archetype's, or every build's when the
 * archetype has too few (Kheldians, Arachnos).
 *
 * @param buildStatistics The build statistics.
 * @param classKey The archetype's internal name ('Class_Blaster').
 * @return The group.
 */
export function groupFor(buildStatistics: FinderStatistics, classKey: string): FinderGroup {
  const own = buildStatistics.groups[classKey];
  return own && own.n >= buildStatistics.minGroup ? own : (buildStatistics.groups['all'] ?? { n: 0, stats: {} });
}

/**
 * The stat a damage line key stands for in a goal: 'heal' for the Healing type (a healing bonus),
 * 'dmg' for the types attacks deal, none for the Special and Unique types.
 *
 * @param gd Game data (damage type names).
 * @param key A 'dmg.NN' key.
 * @return 'dmg', 'heal' or undefined.
 */
export function damageKind(gd: GameData, key: string): 'dmg' | 'heal' | undefined {
  const name = gd.core.attribNames.Damage[Number(key.slice(4))]?.dn ?? '';
  if (/^heal/i.test(name)) return 'heal';
  return /^(special|unique)/i.test(name) ? undefined : 'dmg';
}

/**
 * The size of one typical bonus for the stats no set bonus gives, from a stat that does the same
 * job.
 *
 * @param key The stat key.
 * @param unit The units known so far.
 * @param baseToHit The archetype's base ToHit (0.75 for players).
 * @return The unit, or undefined when there is nothing to go by.
 */
function borrowedUnit(key: string, unit: Map<string, number>, baseToHit: number): number | undefined {
  // the chance to hit is (base ToHit + to-hit - defense) x (1 + accuracy) (CalcToHit): a typical
  // accuracy bonus does what that much x the base ToHit does as to-hit
  if (key === 'tohit') return unit.has('acc') ? unit.get('acc')! * baseToHit : undefined;
  // endurance per second: recovery is a share of 100 endurance every 60 seconds
  if (key === 'enduse') return unit.has('recov') ? (unit.get('recov')! * 100) / 60 : undefined;
  if (key === 'absorb') return unit.get('hp');
  return undefined;
}

/**
 * Work out what each stat and channel is worth to a search.
 *
 * 1. A stat's unit is the typical bonus size in the archetype's group, else in every build's.
 * 2. A goal gives a stat its part, divided among the stats one bonus raises together (an "all
 *    damage" bonus counts once, not once per type; a defense or resistance bonus covers two types
 *    as a rule, so each type counts half). Defense and resistance types are also weighed by the
 *    share of set-bonus spend the archetype's builds give them, against the most used type.
 * 3. A stat's worth is the sum over the chosen goals of importance x part, plus BASELINE x its
 *    largest part in any goal, plus MAIN_WEIGHT / EXTRA_WEIGHT when it is a bonus the search names.
 *    A unit lost counts at least LOSS_WEIGHT x that largest part. The part of a worth that the
 *    search itself names (everything but BASELINE) is kept apart (`asked`): a result must be a gain
 *    by that part alone, so what the search did not name only orders the results.
 *
 * @param gd Game data.
 * @param buildStatistics The build statistics.
 * @param classKey The archetype's internal name.
 * @param q The search.
 * @return The weights.
 */
export function weightsFor(gd: GameData, buildStatistics: FinderStatistics, classKey: string, q: FinderQuery): Weights {
  const group = groupFor(buildStatistics, classKey);
  const all = buildStatistics.groups['all']?.stats ?? {};
  const unit = new Map<string, number>();
  for (const key of new Set([...Object.keys(all), ...Object.keys(group.stats)])) {
    const u = group.stats[key]?.unit || all[key]?.unit;
    if (u) unit.set(key, u);
  }
  const at = gd.atNamed(classKey);
  const baseToHit = at ? GameData.attribAt(at.base, 'ToHit', 49, 0.75) : 0.75;
  for (const key of ['tohit', 'enduse', 'absorb']) {
    const u = unit.has(key) ? undefined : borrowedUnit(key, unit, baseToHit);
    if (u) unit.set(key, u);
  }

  // the name a goal knows each stat by, and how many stats share one bonus
  const weightKey = (key: string): string | undefined => goalStatName(gd, key);
  const inFamily = new Map<string, number>();
  for (const key of unit.keys()) {
    const g = weightKey(key);
    if (g) inFamily.set(g, (inFamily.get(g) ?? 0) + 1);
  }
  // how much of a family's weight one of its stats takes: half for defense and resistance, else an even split
  const spread = (name: string): number => (name === 'def' || name === 'res' ? 0.5 : 1 / (inFamily.get(name) ?? 1));
  const topShare = new Map<string, number>();
  for (const key of unit.keys()) {
    const g = weightKey(key);
    if (g) topShare.set(g, Math.max(topShare.get(g) ?? 0, group.stats[key]?.share ?? 0));
  }
  // how much a stat counts toward a goal: its weight, the family split, and its share of the best in the family
  const part = (definition: GoalDefinition, key: string): number => {
    const name = weightKey(key);
    const p = name ? (definition.lineWeights[name] ?? 0) : 0;
    if (!p) return 0;
    const top = topShare.get(name!) ?? 0;
    const byShare = definition.shares && top > 0 ? Math.max(SHARE_FLOOR, (group.stats[key]?.share ?? 0) / top) : 1;
    return p * spread(name!) * byShare;
  };

  const chosen = chosenGoals(q).map((g) => ({
    definition: GOAL_DEFINITIONS[g.goal],
    importance: IMPORTANCE[g.importance],
  }));
  const definitions = Object.values(GOAL_DEFINITIONS);
  const lineWorth = new Map<string, number>();
  const lineLossWorth = new Map<string, number>();
  const asked = new Map<string, number>();
  const askedChannel = new Map<Channel, number>();
  for (const key of unit.keys()) {
    const most = Math.max(0, ...definitions.map((d) => part(d, key)));
    let named = 0;
    for (const c of chosen) named += c.importance * part(c.definition, key);
    if (q.main?.lineKey === key) named += MAIN_WEIGHT;
    if (q.extra.includes(key)) named += EXTRA_WEIGHT;
    if (named) asked.set(key, named);
    const w = BASELINE * most + named;
    if (!w) continue;
    lineWorth.set(key, w);
    lineLossWorth.set(key, Math.max(w, LOSS_WEIGHT * most));
  }
  const channel = new Map<Channel, number>();
  const channelLoss = new Map<Channel, number>();
  for (const channelKey of CHANNELS) {
    const most = Math.max(0, ...definitions.map((d) => d.channels[channelKey] ?? 0));
    let named = 0;
    for (const c of chosen) named += c.importance * (c.definition.channels[channelKey] ?? 0);
    if (named) askedChannel.set(channelKey, named);
    const w = BASELINE * most + named;
    if (!w) continue;
    channel.set(channelKey, w);
    channelLoss.set(channelKey, Math.max(w, LOSS_WEIGHT * most));
  }

  // a channel's unit: the global bonus that does the same for every power
  const firstUnit = (test: (key: string) => boolean): number | undefined => [...unit].find(([key]) => test(key))?.[1];
  const damage = firstUnit((key) => familyOf(key) === 'dmg' && damageKind(gd, key) === 'dmg') ?? OUTPUT_UNIT;
  const healing = firstUnit((key) => familyOf(key) === 'dmg' && damageKind(gd, key) === 'heal') ?? OUTPUT_UNIT;
  const outUnit: Record<Role, number> = {
    singleTarget: damage,
    aoe: damage,
    heal: healing,
    control: OUTPUT_UNIT,
    other: OUTPUT_UNIT,
  };
  const aspectUnit: Record<Exclude<Aspect, 'output'>, number> = {
    accuracy: unit.get('acc') ?? OUTPUT_UNIT,
    recharge: unit.get('rech') ?? OUTPUT_UNIT,
    endurance: unit.get('endrdx') ?? OUTPUT_UNIT,
  };
  const channelUnit = Object.fromEntries(
    ROLES.flatMap((r) => ASPECTS.map((a) => [`${r}.${a}`, a === 'output' ? outUnit[r] : aspectUnit[a]])),
  ) as Record<Channel, number>;
  return { lineWorth, lineLossWorth, unit, channel, channelLoss, channelUnit, asked, askedChannel };
}
