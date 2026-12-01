/** Mids export: a build into a .mbd build file. */
import type { GameData } from '../../data/gamedata.ts';
import type { Build, Slot } from '../../engine/build.ts';
import { BuildRules } from '../../engine/rules.ts';
import { defaultOn, defaultsOf } from '../../engine/totals.ts';
import { PLANNER_APP } from '../midspatches.ts';
import { numericVersion } from '../../version.ts';
import { linkComment } from './comment.ts';
import { serverOfData } from './map.ts';
import { EPIC_TO_MIDS, RELATIVE, swapEpic } from './names.ts';
import { Translator } from './translator.ts';
import type { Mbd, MbdEnh, MbdPower, MidsMap } from './types.ts';

/**
 * Convert a build into a Mids .mbd object (upstream format: enhancements by Uid).
 *
 * @param gd Game data.
 * @param map Mids map.
 * @param build Build.
 * @param shareLink The build's share link, for the build comment (the planner reads it back on import).
 * @return The file, the warnings, and each power entry's power (null for an empty pick).
 */
export function exportMbd(
  gd: GameData,
  map: MidsMap,
  build: Build,
  shareLink?: string,
): { mbd: Mbd; warnings: string[]; powers: (number | null)[] } {
  const t = new Translator(gd, map);
  const warn: string[] = [];
  const rules = new BuildRules(gd, build);
  const at = gd.archetype(build.at);
  const originData = gd.core.origins.find((o) => o.id === build.origin)!;
  const pools: string[] = [];
  let epic = '';
  for (const pick of build.picks) {
    if (!pick) continue;
    const ref = gd.setOfPower.get(pick.power);
    if (!ref) continue;
    const kind = rules.setKind(ref.powerSet);
    if (kind === 'pool' && !pools.includes(ref.powerSet.n)) pools.push(ref.powerSet.n);
    if (kind === 'epic') epic = swapEpic(ref.powerSet.n, EPIC_TO_MIDS) ?? ref.powerSet.n;
  }
  while (pools.length < 4) pools.push('');
  // pieces Mids has no record of, by warning: one warning per set or kind, not per piece
  const standIns = new Map<string, { one: string; many: string; count: number }>();
  /**
   * Note one more piece sent to Mids as a stand-in (or left empty), under the warning it belongs to.
   *
   * @param key The warning's lead, shared by every piece it covers.
   * @param one The warning's ending when a single piece is covered.
   * @param many The warning's ending for several pieces, with '#' for their count.
   */
  const count = (key: string, one: string, many: string) => {
    const c = standIns.get(key);
    standIns.set(key, { one, many, count: (c?.count ?? 0) + 1 });
  };
  /**
   * Write one slot's enhancement the way Mids holds it.
   *
   * A piece Mids has no record of goes as its nearest stand-in, or leaves the slot empty; either
   * way it is counted for a warning.
   *
   * @param slot The build's slot.
   * @return The Mids enhancement, or null for an empty slot or one Mids cannot hold.
   */
  const midsEnh = (slot: Slot): MbdEnh | null => {
    if (!slot.enh) return null;
    const boostPower = gd.power(slot.enh.boost);
    const rel = boostPower.bie ? 4 + (slot.enh.boosters ?? 0) : 4 + Math.max(-3, slot.enh.rel ?? 0);
    const m = t.midsFor(slot.enh.boost);
    if (!m) {
      // Mids has no such piece: the nearest one it has stands in, and the comment's link brings the real one back
      const sub = t.standIn(slot.enh.boost);
      if (!sub) {
        // "Set: Aspect" reads as "Set (Aspect)" before the warning's own colon
        count(
          `${boostPower.dn.replace(/^([^:]+): (.+)$/, '$1 ($2)')}: Mids has no such enhancement, so`,
          'its slot is empty in Mids (the planner keeps it)',
          '# slots are empty in Mids (the planner keeps them)',
        );
        return null;
      }
      count(sub.key, sub.one, sub.many);
      return {
        Uid: sub.midsEntry.uid,
        Grade: sub.grade,
        IoLevel: sub.ioLevel ?? 49,
        RelativeLevel: RELATIVE[rel] ?? 'Even',
        Obtained: false,
      };
    }
    // Mids goes down to -3: an outleveled piece (it gives nothing in the game) goes out at -3
    if (!boostPower.bie && (slot.enh.rel ?? 0) < -3)
      warn.push(
        `${boostPower.dn} is outleveled (it gives nothing); Mids has no level below -3, so it is exported at -3`,
      );
    return {
      Uid: m.midsEntry.uid,
      Grade: m.grade,
      IoLevel: slot.enh.ioLevel ?? 49,
      RelativeLevel: RELATIVE[rel] ?? 'Even',
      Obtained: false,
    };
  };
  // powers Mids has no record of, by set (Mids leaves them out, with their slots)
  const missing = new Map<number, number[]>();
  const entries = rules.entries();
  const defaults = defaultsOf(gd, rules.entries());
  const powers: (number | null)[] = [];
  /**
   * Write one power entry for the file, and record which power it holds.
   *
   * A power Mids has no record of is noted so its set can be warned about.
   *
   * @param key The entry key ('pick:<index>' or 'grant:<powerId>'; '' for an empty pick).
   * @param pid The power id, or null for an empty pick.
   * @param level The level the power was taken at (0-based).
   * @param slots The power's slots.
   * @param on The power's own on/off switch, when the build set one.
   * @return The Mids power entry.
   */
  const midsPowerFor = (
    key: string,
    pid: number | null,
    level: number,
    slots: Slot[],
    on: boolean | undefined,
  ): MbdPower => {
    powers.push(pid);
    if (pid !== null && !t.midsHas(pid) && (key.startsWith('pick:') || slots.some((s) => s.enh))) {
      const set = gd.setOfPower.get(pid)?.powerSet.id ?? -1;
      missing.set(set, [...(missing.get(set) ?? []), pid]);
    }
    return {
      PowerName: pid === null ? '' : t.midsPowerName(pid),
      Level: pid === null ? -1 : level + 1,
      // Mids has no "default": write what the planner actually counts (defaultsOf)
      StatInclude: pid === null ? false : (on ?? defaults.get(key) ?? defaultOn(gd.power(pid))),
      ProcInclude: false,
      VariableValue: 0,
      InherentSlotsUsed: 0,
      SubPowerEntries: [],
      SlotEntries: slots.map((slot) => ({
        Level: slot.level + 1,
        IsInherent: false,
        Enhancement: midsEnh(slot),
        FlippedEnhancement: null,
      })),
    };
  };
  const PowerEntries: MbdPower[] = build.picks.map((pick, i) => {
    const entry = entries.find((x) => x.key === `pick:${i}`);
    return pick && entry
      ? midsPowerFor(entry.key, pick.power, pick.level, entry.slots, pick.on ?? undefined)
      : midsPowerFor('', null, 0, [], false);
  });
  for (const entry of entries.filter((x) => x.source === 'grant')) {
    PowerEntries.push(midsPowerFor(entry.key, entry.power.id, entry.level, entry.slots, entry.on));
  }
  const mbd: Mbd = {
    // Version: the planner release, as X.Y.Z like the 0.1.0 it replaced
    BuiltWith: {
      App: PLANNER_APP,
      Version: numericVersion(),
      Database: serverOfData(gd).midsDb ?? '',
      DatabaseVersion: map.dbVersion,
      GameVersion: gd.core.manifest.dataVersion,
    },
    Level: '49',
    Class: at.n,
    Origin: originData.n,
    // Mids has no plain Praetorian; Loyalist and Resistance only differ in its colors and labels
    Alignment: build.alignment === 'Praetorian' ? 'Loyalist' : build.alignment,
    Name: build.name,
    Comment: shareLink ? linkComment(shareLink, gd.core.manifest.dataVersion) : '',
    PowerSets: [gd.powerset(build.primary).n, gd.powerset(build.secondary).n, '', ...pools.slice(0, 4), epic],
    LastPower: build.picks.length,
    PowerEntries,
  };
  for (const [setId, pids] of missing) {
    const powerSet = gd.setById.get(setId);
    const known = powerSet?.p.some((p) => t.midsHas(p));
    if (powerSet && !known)
      warn.push(
        `${powerSet.dn}: Mids has no such power set, so Mids leaves out its powers and their enhancements (the planner keeps them)`,
      );
    else if (pids.length === 1)
      warn.push(
        `${gd.power(pids[0]!).dn}${powerSet ? ` (${powerSet.dn})` : ''}: Mids has no such power, so Mids leaves it out with its enhancements (the planner keeps it)`,
      );
    // several of one set (a Kheldian form's attacks): one warning naming them all
    else
      warn.push(
        `${powerSet ? `${powerSet.dn}: ` : ''}Mids has no ${pids.map((x) => gd.power(x).dn).join(', ')}, so Mids leaves them out with their enhancements (the planner keeps them)`,
      );
  }
  for (const [key, { one, many, count: standInCount }] of standIns)
    warn.push(`${key} ${standInCount === 1 ? one : many.replace('#', String(standInCount))}`);
  return { mbd, warnings: warn, powers };
}
