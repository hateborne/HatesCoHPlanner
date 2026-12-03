import { describe, expect, it } from 'vitest';
import type { BoostSet } from '../src/data/types.ts';
import { costOf } from '../src/engine/finder/candidates.ts';
import { COST_STEP, costPenalty } from '../src/engine/finder/search.ts';
import { RARITY_COST, SET_COST } from '../src/engine/finder/setcosts.ts';
import { loadData } from './helpers/data.ts';

// the game version the table was made from: a later default version may add sets it lacks
const TABLE_VERSION = 'i28p4';

// a set from the data by its internal name
function named(sets: BoostSet[], n: string): BoostSet {
  const found = sets.find((s) => s.n === n);
  if (!found) throw new Error(`no set ${n}`);
  return found;
}

describe('set finder: set costs', () => {
  const gd = loadData(TABLE_VERSION);

  it('has figures for every set of the version it was made from', () => {
    const missing = gd.boostSets.filter((s) => !Object.hasOwn(SET_COST, s.n)).map((s) => s.n);
    expect(missing).toEqual([]);
  });

  it('names only sets that version has', () => {
    const names = new Set(gd.boostSets.map((s) => s.n));
    expect(Object.keys(SET_COST).filter((n) => !names.has(n))).toEqual([]);
  });

  it('never makes the cheapest way dearer than buying', () => {
    const table = [...Object.entries(SET_COST), ...Object.entries(RARITY_COST)];
    expect(table.filter(([, [cheapest, bought]]) => cheapest > bought)).toEqual([]);
  });

  it("orders sets by the table: a set's own figure, not its rarity's", () => {
    const luck = costOf(gd, named(gd.boostSets, 'Luck_of_the_Gambler'), false);
    const insult = costOf(gd, named(gd.boostSets, 'Triumphant_Insult'), false);
    expect(luck).toBeGreaterThan(insult);
    expect(costOf(gd, named(gd.boostSets, 'Armageddon'), false)).toBeGreaterThan(luck);
  });

  it('takes the bought figure for an attuned piece, which cannot be crafted', () => {
    const insult = named(gd.boostSets, 'Triumphant_Insult');
    expect(costOf(gd, insult, true)).toBe(SET_COST.Triumphant_Insult![1]);
    expect(costOf(gd, insult, true)).toBeGreaterThan(costOf(gd, insult, false));
  });

  it("falls back to the set's rarity, then to the dearest rarity", () => {
    const base = named(gd.boostSets, 'Luck_of_the_Gambler');
    expect(costOf(gd, { ...base, n: 'Not_In_The_Table' }, false)).toBe(RARITY_COST.rare[0]);
    expect(costOf(gd, { ...base, n: 'constructor' }, true)).toBe(RARITY_COST.rare[1]);
    const dearest = Math.max(...Object.values(RARITY_COST).map((f) => f[1]));
    expect(costOf(gd, { ...base, n: 'Not_In_The_Table', conv: [] }, true)).toBe(dearest);
  });

  it('uses the table on Homecoming only: other servers get the rarity estimate', () => {
    const thunderspy = loadData(undefined, 'thunderspy');
    const luck = named(thunderspy.boostSets, 'Luck_of_the_Gambler');
    expect(costOf(thunderspy, luck, false)).toBe(RARITY_COST.rare[0]);
  });

  it('grows with the pieces a swap puts in, and keeps uncommon ahead of rare', () => {
    const uncommon = named(gd.boostSets, 'Titanium_Coating');
    const rare = named(gd.boostSets, 'Reactive_Defenses');
    expect(costPenalty(gd, uncommon, 6, false)).toBeCloseTo(6 * costPenalty(gd, uncommon, 1, false));
    expect(costPenalty(gd, rare, 6, false) - costPenalty(gd, uncommon, 6, false)).toBeGreaterThan(0.005);
  });

  it('keeps the cost a tie-break: six pieces of the dearest set lose little more than 0.1', () => {
    const dearest = Math.max(...[...Object.values(SET_COST), ...Object.values(RARITY_COST)].map((f) => f[1]));
    expect(COST_STEP * 6 * Math.log1p(dearest)).toBeLessThanOrEqual(0.11);
  });
});
