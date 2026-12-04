/**
 * The recharge strength cap: the game clamps a power's recharge strength (its own slotted recharge
 * after ED plus the build's global recharge) to the class's RechargeTime cap (+400%). Any of a
 * power's own recharge enhancement past it is wasted; rechargeWaste measures it and the power
 * info's recharge row notes it when the caller passes the build's global recharge. Beside it, the
 * defense soft cap the totals mark.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { importMidsText } from '../src/io/mids.ts';
import { powerInfo, segText } from '../src/engine/powerinfo.ts';
import { BuildRules } from '../src/engine/rules.ts';
import {
  atDefenseSoftCap,
  computeTotals,
  DEFENSE_SOFT_CAP,
  lineCap,
  strengthCapped,
  rechargeWaste,
} from '../src/engine/totals.ts';
import { loadData, loadMidsMapFile } from './helpers/data.ts';

const gd = loadData();
const at = gd.archetypeByName.get('class_controller')!;
const power = gd.powerByName.get('controller_control.gravity_control.crushing_field')!; // 8s base recharge
const RECHARGE = gd.attribByName.get('RechargeTime')!;

// the recharge row's text in a power info's figures
const rechargeRow = (info: ReturnType<typeof powerInfo>) =>
  segText(info.figures.find((r) => r.label === 'Recharge Time:')!.value);

describe('rechargeWaste', () => {
  it('wastes nothing while the combined strength stays under the cap', () => {
    expect(rechargeWaste(0.95, 0.7, 4)).toEqual({ cap: 4, combined: 1.65, wasted: 0 });
  });

  it('wastes only the recharge past the headroom the global recharge leaves', () => {
    // global +350% leaves +50% of headroom; a power slotted +95% wastes the +45% above it
    expect(rechargeWaste(0.95, 3.5, 4)).toEqual({ cap: 4, combined: 4.45, wasted: 0.95 - 0.5 });
  });

  it("wastes a power's whole recharge enhancement once global recharge alone hits the cap", () => {
    expect(rechargeWaste(0.95, 4, 4)).toEqual({ cap: 4, combined: 4.95, wasted: 0.95 });
    expect(rechargeWaste(0.95, 5, 4)).toEqual({ cap: 4, combined: 5.95, wasted: 0.95 });
  });

  it('returns null for a power with no recharge enhancement to waste', () => {
    expect(rechargeWaste(0, 5, 4)).toBeNull();
  });
});

describe('recharge cap is +400% for a controller', () => {
  it('lineCap rech is 4 (strMax 5 minus the 1.0 baseline)', () => {
    expect(lineCap(at, 'rech', 49)).toBe(4);
  });
});

describe('powerInfo recharge-wall flag', () => {
  const localRecharge = new Map([[RECHARGE, 0.95]]); // the power slotted for +95% recharge (post-ED)

  it('flags wasted recharge slotting when global + local passes the wall', () => {
    const info = powerInfo(gd, at, power, 49, localRecharge, undefined, undefined, 3.5);
    expect(rechargeRow(info)).toContain('[45.0% over cap]');
  });

  it('does not flag when the combined strength stays under the wall', () => {
    const info = powerInfo(gd, at, power, 49, localRecharge, undefined, undefined, 0.5);
    expect(rechargeRow(info)).not.toContain('over cap');
  });

  it('does not flag without the build context (no global recharge passed)', () => {
    const info = powerInfo(gd, at, power, 49, localRecharge);
    expect(rechargeRow(info)).not.toContain('over cap');
  });

  it('does not flag an unenhanced (base-only) power even with global recharge', () => {
    const info = powerInfo(gd, at, power, 49, null, undefined, undefined, 5);
    expect(rechargeRow(info)).not.toContain('over cap');
  });

  it('does not note a pet running the power (its class has its own cap and recharge)', () => {
    const run = { classKey: 'Class_Minion_Pets', creator: 'Class_Controller' };
    const info = powerInfo(gd, at, power, 49, localRecharge, run, undefined, 5);
    expect(rechargeRow(info)).not.toContain('over cap');
  });
});

describe('the defense soft cap', () => {
  it('is 45%, reached at the cap and past it, not just under', () => {
    expect(DEFENSE_SOFT_CAP).toBe(0.45);
    expect(atDefenseSoftCap(0.45)).toBe(true);
    expect(atDefenseSoftCap(0.15 + 0.3)).toBe(true); // a float sum a hair off 0.45
    expect(atDefenseSoftCap(0.6)).toBe(true);
    expect(atDefenseSoftCap(0.449)).toBe(false);
    expect(atDefenseSoftCap(0)).toBe(false);
  });
});

describe('strengthCapped', () => {
  it('lists the powers whose own recharge plus the global recharge reaches the cap, most wasted first', async () => {
    const text = readFileSync(
      join(process.cwd(), 'tests', 'fixtures', 'builds', 'symphony-dark-dominator.txt'),
      'utf-8',
    );
    const build = (await importMidsText(gd, loadMidsMapFile(gd.core.manifest.dataVersion), text)).build;
    const rules = new BuildRules(gd, build);
    const totals = computeTotals(gd, rules, build, 49);
    // the build as it is stays under the cap
    expect(strengthCapped(gd, rules, totals, 49)).toEqual([]);
    // with the global recharge pushed to the cap's edge, every power slotted for recharge reaches it
    const pushed = { ...totals, lines: new Map(totals.lines) };
    pushed.lines.set('rech', { ...totals.lines.get('rech')!, value: 3.9 });
    const capped = strengthCapped(gd, rules, pushed, 49);
    expect(capped.length).toBeGreaterThan(0);
    expect(capped.every((c) => c.stat === 'rech')).toBe(true);
    for (const c of capped) {
      expect(c.waste.cap).toBe(lineCap(rules.at, 'rech', 49));
      // a power with none of its own recharge enhancement wastes nothing, so it isn't listed
      expect(c.local).toBeGreaterThan(0);
      expect(c.waste.wasted).toBeCloseTo(Math.max(0, c.local - 0.1), 6);
    }
    for (let i = 1; i < capped.length; i++)
      expect(capped[i - 1]!.waste.wasted).toBeGreaterThanOrEqual(capped[i]!.waste.wasted);
  });

  it('lists the attacks whose own damage plus the global damage reaches the damage cap, after recharge', async () => {
    const text = readFileSync(
      join(process.cwd(), 'tests', 'fixtures', 'builds', 'symphony-dark-dominator.txt'),
      'utf-8',
    );
    const build = (await importMidsText(gd, loadMidsMapFile(gd.core.manifest.dataVersion), text)).build;
    const rules = new BuildRules(gd, build);
    const totals = computeTotals(gd, rules, build, 49);
    // every damage type's global bonus at the cap: each attack slotted for damage wastes all of it
    const pushed = { ...totals, lines: new Map(totals.lines) };
    const dmgKeys: string[] = [];
    for (let type = 0; type < 20; type++) {
      const key = `dmg.${String(type).padStart(2, '0')}`;
      const cap = lineCap(rules.at, key, 49);
      if (cap === undefined) continue;
      dmgKeys.push(key);
      pushed.lines.set(key, { key, label: key, value: cap, capped: cap, sources: [] });
    }
    pushed.lines.set('rech', { ...totals.lines.get('rech')!, value: 3.9 });
    const capped = strengthCapped(gd, rules, pushed, 49);
    const dmg = capped.filter((c) => c.stat === 'dmg');
    expect(dmg.length).toBeGreaterThan(0);
    // recharge first, then damage
    expect(capped.findIndex((c) => c.stat === 'dmg')).toBe(capped.length - dmg.length);
    for (const c of dmg) {
      expect(c.power.type).not.toBe('Auto');
      // the global damage alone is at the cap: only attacks with their own damage enhancement are listed
      expect(c.local).toBeGreaterThan(0);
      expect(c.waste.wasted).toBeCloseTo(c.local, 6);
    }
    for (let i = 1; i < dmg.length; i++) expect(dmg[i - 1]!.waste.wasted).toBeGreaterThanOrEqual(dmg[i]!.waste.wasted);
  });
});
