import { describe, expect, it } from 'vitest';
import { powerInfo, segText } from '../src/engine/powerinfo.ts';
import { loadData } from './helpers/data.ts';

// Turns a figures or rows list into an object of its values' text by label.
const rows = (r: { label: string; value: { text: string }[] }[]) =>
  Object.fromEntries(r.map((x) => [x.label, segText(x.value)]));

describe("powerInfo: a power with redirects shows its last one (Homecoming, the owner's screenshots, December 1, 2026)", () => {
  const gd = loadData();

  it("shows Adrenaline Boost's rez, title included (a level 27 Defender)", () => {
    const defender = gd.archetypeByName.get('class_defender')!;
    const info = powerInfo(gd, defender, gd.powerNamed('Defender_Buff.Empathy.Adrenalin_Boost')!, 26, new Map());
    expect(segText(info.title)).toBe('Adrenalin Boost as used by level 27 Defender');
    expect(rows(info.target)['Target Type:']).toBe('Target Incapacitated Friendly Player');
    expect(info.effects.map((e) => segText(e.line))).toEqual([
      '402.45 heal on target',
      '+50.00% endurance on target',
      '+800.00% recovery rate for 1m 30s on target',
      '+500.00% regeneration rate for 1m 30s on target',
      '+100.00% strength to recharge for 1m 30s on target',
      '80.00% resistance to run speed for 1m 30s on target',
      '80.00% resistance to fly speed for 1m 30s on target',
      '80.00% resistance to jump speed for 1m 30s on target',
      '80.00% resistance to jump height for 1m 30s on target',
      '+80.00% resistance to recharge for 1m 30s on target',
      '+30000.00% stealth radius for 15.00s on target',
    ]);
  });

  it("shows Assassin's Blow's stealth strike, not the quick one its first redirect runs (a level 2 Stalker)", () => {
    const stalker = gd.archetypeByName.get('class_stalker')!;
    const info = powerInfo(gd, stalker, gd.powerNamed('Stalker_Melee.Martial_Arts.Assassins_Blow')!, 1, null);
    expect(segText(info.title)).toBe("Assassin's Blow as used by level 2 Stalker");
    const figures = rows(info.figures);
    expect(figures['Damage Per Cast Cycle:']).toBe('1.65');
    expect(figures['Activation Time:']).toBe('3.00s');
    expect(figures['Interrupt Time:']).toBe('2.00s');
    expect(rows(info.target)['Aggro Type:']).toBe('Enemies will not notice this attack');
    const damage = info.effects.map((e) => segText(e.line)).filter((l) => l.includes('damage'));
    expect(damage).toEqual([
      '26.84 smashing damage on target',
      '64.41 smashing damage on target',
      '29.63 smashing damage on target',
    ]);
  });
});

describe('powerInfo: every redirecting power lists effects', () => {
  for (const server of ['homecoming', 'thunderspy']) {
    it(server, () => {
      const gd = loadData(undefined, server);
      const blank: string[] = [];
      for (const at of gd.core.archetypes) {
        for (const category of Object.values(at.cats)) {
          for (const powerSet of gd.setsInCategory(category)) {
            for (const pid of powerSet.p) {
              const power = gd.power(pid);
              if (!power.redir?.length) continue;
              if (!powerInfo(gd, at, power, 49, null).effects.length) blank.push(`${at.n} ${power.n}`);
            }
          }
        }
      }
      expect(blank).toEqual([]);
    });
  }
});
