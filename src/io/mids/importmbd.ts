/** Mids import: a .mbd build file into a build. */
import type { GameData } from '../../data/gamedata.ts';
import { clamp } from '../../data/numbers.ts';
import { DEFAULT_SERVER, serverByMidsDb, SERVERS } from '../../data/servers.ts';
import { toAlignment, type Build, type Slot, type SlottedEnh } from '../../engine/build.ts';
import { BuildRules, isArchetypeInherent, parseEntryKey } from '../../engine/rules.ts';
import { defaultOn, defaultsOf, exclusiveGroups, isPetUpgrade } from '../../engine/totals.ts';
import { ImportProblem, READABLE, readable, readablePower } from '../importproblem.ts';
import { PLANNER_APP } from '../midspatches.ts';
import { isMbd } from './checks.ts';
import { linkCodes } from './comment.ts';
import { exportMbd } from './exportmbd.ts';
import { serverOfData } from './map.ts';
import { norm, RELATIVE } from './names.ts';
import { setIdFor, Translator } from './translator.ts';
import type { ImportResult, Mbd, MbdEnh, MbdPower, MbdReading, MbdSlot, MidsMap } from './types.ts';

/**
 * Convert a Mids .mbd object into a build.
 *
 * With the build behind the planner's share link in the file's comment, every power and slot Mids
 * still holds as the planner exported it comes back exactly from the link (attuned pieces, the
 * levels Mids moves), the powers Mids lacks come back where the file left their place empty, and
 * whatever was changed in Mids is read from the file.
 *
 * @param gd Game data.
 * @param map Mids map.
 * @param m Parsed .mbd JSON.
 * @param reading The linked build and how names are read.
 */
export function importMbd(gd: GameData, map: MidsMap, m: Mbd, reading: MbdReading = {}): ImportResult {
  if (!isMbd(m))
    throw new ImportProblem("it isn't a Mids build file the planner can read (it looks damaged)", READABLE);
  const t = new Translator(gd, map);
  const warn: string[] = [];
  const at = gd.atNamed(m.Class);
  if (!at)
    throw new ImportProblem(
      `its archetype (${readable(m.Class.replace(/^Class_/i, ''))}) isn't one the planner has`,
      notOursHint(gd, m),
    );
  const originData =
    gd.core.origins.find((o) => o.n.toLowerCase() === (m.Origin ?? '').toLowerCase()) ?? gd.core.origins[0]!;
  const alignment = toAlignment(m.Alignment);
  const sets = Array.isArray(m.PowerSets) ? m.PowerSets : [];
  const primary = setIdFor(gd, t, sets[0] ?? '');
  const secondary = setIdFor(gd, t, sets[1] ?? '');
  if (primary === undefined || secondary === undefined) {
    // a power set's last name part for the message, made safe to show
    const name = (s: string | undefined) => readable((s ?? '').split('.').pop() || 'none');
    throw new ImportProblem(
      `its power sets (${name(sets[0])} / ${name(sets[1])}) aren't ones the planner has`,
      notOursHint(gd, m),
    );
  }
  const sched = gd.core.schedule.power;
  const build: Build = {
    v: 1,
    // mapped onto this server's data, so it is its build
    ...(gd.serverId !== DEFAULT_SERVER ? { server: gd.serverId } : {}),
    dataVersion: gd.core.manifest.dataVersion,
    name: m.Name ?? '',
    at: at.id,
    origin: originData.id,
    alignment,
    primary,
    secondary,
    picks: sched.map(() => null),
    granted: {},
  };

  // the planner's exports from before they carried a share link wrote the game's power names, and
  // are read as they were
  const legacy = m.BuiltWith?.App === PLANNER_APP && !linkCodes(m).length;
  // the game's power id for a name in the file, or undefined when the game lacks it
  const powerOf = (name: string): number | undefined => {
    if (!reading.gameNames) return t.power(name, legacy);
    const found = gd.powerNamed(name);
    return found && !/^boosts\./i.test(found.n) ? found.id : undefined;
  };
  // the linked build, when it is this build (same archetype and power sets), and what the planner
  // exports for it: the file's fields equal to those are as the planner wrote them
  const from =
    reading.linked &&
    reading.linked.at === at.id &&
    reading.linked.primary === primary &&
    reading.linked.secondary === secondary
      ? reading.linked
      : undefined;
  const ref = from ? exportMbd(gd, map, from) : undefined;
  const fromEntries = from ? new BuildRules(gd, from).entries() : [];
  /**
   * Turn one slot's Mids enhancement into the planner's, or drop it with a warning.
   *
   * It is found by its Mids uid or name, then by the game's own name for it; a TO/DO/SO/HO gets its
   * relative level from Mids' relative level, an IO its own level and, from a relative level above
   * Even, its boosters.
   *
   * @param e The file's enhancement (null or undefined: an empty slot).
   * @param where The power it is in, as the warning names it.
   * @return The slotted enhancement, or undefined when the slot is empty or the game lacks it.
   */
  const toEnh = (e: MbdEnh | null | undefined, where: string): SlottedEnh | undefined => {
    if (!e) return undefined;
    const midsEntry =
      (e.Uid ? t.byUid.get(e.Uid.toLowerCase()) : undefined) ??
      (e.Enhancement ? t.byName.get(norm(e.Enhancement)) : undefined);
    let boost = t.boostFor(midsEntry, e.Grade ?? 'None', originData.n);
    if (boost === undefined && e.Enhancement) boost = t.boostByDisplay.get(norm(e.Enhancement));
    // a set the Mids database the map was built from doesn't have at all: Mids normally names an
    // IO set piece by the game's own boost name, so look that up in the game data itself
    if (boost === undefined && e.Uid) boost = gd.powerNamed(`boosts.${e.Uid}.${e.Uid}`)?.id;
    if (boost === undefined) {
      warn.push(
        `${where}: an enhancement (${readable(e.Uid ?? e.Enhancement ?? '?')}) isn't in the planner's game data, so its slot is empty`,
      );
      return undefined;
    }
    const out: SlottedEnh = { boost };
    const boostPower = gd.power(boost);
    if (boostPower.bie && !boostPower.bup) out.ioLevel = clamp(e.IoLevel ?? 49, 0, 52);
    const rel = RELATIVE.indexOf(e.RelativeLevel ?? 'Even');
    if (!boostPower.bie && rel > 0 && rel !== 4) out.rel = rel - 4;
    if (boostPower.bb && rel > 4) out.boosters = rel - 4;
    return out;
  };
  // Mids' StatInclude, by entry key: applied once the build is put together (applyIncluded), since a
  // power's default can depend on the rest of the build
  const included = new Map<string, boolean>();
  // a Mids power's slots as build slots, each at its level (0-based) with its enhancement
  const toSlots = (midsPower: MbdPower, where: string): Slot[] =>
    midsPower.SlotEntries.map((s) => ({ level: Math.max(0, s.Level - 1), enh: toEnh(s.Enhancement, where) }));
  /**
   * A power's slots: the linked build's own when Mids holds them as the planner exported them,
   * else slot by slot, the link's where the slot is unchanged and the file's where it was changed.
   */
  const mergedSlots = (
    midsPower: MbdPower,
    refP: MbdPower | undefined,
    own: Slot[] | undefined,
    counted: Slot[] | undefined,
    where: string,
  ): Slot[] => {
    if (!refP || !counted) return toSlots(midsPower, where);
    if (own && sameSlots(midsPower, refP)) return own.map(copySlot);
    return midsPower.SlotEntries.map((s, k) => {
      const r = refP.SlotEntries[k];
      const c = counted[k];
      return r && c && sameSlot(s, r)
        ? copySlot(c)
        : { level: Math.max(0, s.Level - 1), enh: toEnh(s.Enhancement, where) };
    });
  };

  // the link's picks by their Mids name and level, and its auto-granted powers: Mids may leave out
  // the entries of powers it can't read, so the file's entries are matched by name, not by place
  const linkPicks = new Map<string, number>();
  const linkGrants = new Set<number>();
  ref?.powers.forEach((pid, k) => {
    if (pid === null) return;
    const r = ref.mbd.PowerEntries[k]!;
    if (k >= sched.length) linkGrants.add(pid);
    else if (r.PowerName) linkPicks.set(`${r.PowerName.toLowerCase()}|${r.Level}`, k);
  });
  const matched = new Set<number>(); // the link's picks the file still holds
  let changed = false; // a pick was read from the file: the link's build-wide fields may not fit it

  const used = new Set<number>();
  const seen = new Set<number>(); // auto-granted powers the file holds
  m.PowerEntries.forEach((midsPower, i) => {
    const k =
      from && midsPower.PowerName
        ? linkPicks.get(`${midsPower.PowerName.toLowerCase()}|${midsPower.Level}`)
        : undefined;
    // a pick the file holds as the planner exported it: the link's, exactly
    if (k !== undefined && !used.has(k)) {
      const fromPick = from!.picks[k]!;
      const refP = ref!.mbd.PowerEntries[k]!;
      const counted = fromEntries.find((e) => e.key === `pick:${k}`);
      used.add(k);
      matched.add(k);
      build.picks[k] = {
        power: fromPick.power,
        level: fromPick.level,
        slots: mergedSlots(midsPower, refP, fromPick.slots, counted?.slots, gd.power(fromPick.power).dn),
      };
      // the link's switch: Mids rewrites StatInclude for every power when it saves (MidsReborn 3.8)
      if (fromPick.on !== undefined) build.picks[k]!.on = fromPick.on;
      return;
    }
    if (!midsPower.PowerName) return;
    const pid = powerOf(midsPower.PowerName);
    if (pid === undefined) {
      // Auto-granted powers Mids names differently only matter if they carried enhancements.
      if (i < sched.length || midsPower.SlotEntries.some((s) => s.Enhancement)) {
        warn.push(`${readablePower(midsPower.PowerName)} isn't in the planner's game data, so it was left out`);
      }
      return;
    }
    const level = Math.max(0, midsPower.Level - 1);
    const name = gd.power(pid).dn;
    // an auto-granted power of the link moved into the picks' places is still one
    if (i < sched.length && !linkGrants.has(pid)) {
      changed = true;
      let index = sched[i] === level && !used.has(i) ? i : -1;
      if (index < 0) index = sched.findIndex((l, k) => l === level && !used.has(k));
      if (index < 0) {
        warn.push(
          `${name} was taken at level ${readable(String(midsPower.Level))}, which has no free power pick, so it was left out`,
        );
        return;
      }
      used.add(index);
      build.picks[index] = { power: pid, level, slots: toSlots(midsPower, name) };
      if (typeof midsPower.StatInclude === 'boolean') included.set(`pick:${index}`, midsPower.StatInclude);
    } else {
      seen.add(pid);
      const j = ref ? ref.powers.findIndex((x, k) => k >= sched.length && x === pid) : -1;
      const refG = j >= 0 ? ref!.mbd.PowerEntries[j] : undefined;
      const own = from?.granted[pid];
      if (refG && sameSlots(midsPower, refG)) {
        // as the planner exported it: the link's record, or none where the link had none
        if (own) build.granted[pid] = { ...own, slots: own.slots.map(copySlot) };
        return;
      }
      const counted = fromEntries.find((e) => e.key === `grant:${pid}`);
      build.granted[pid] = { slots: mergedSlots(midsPower, refG, own?.slots ?? [], counted?.slots, name) };
      if (refG) {
        if (own?.on !== undefined) build.granted[pid]!.on = own.on; // the link's switch, as for picks
      } else if (typeof midsPower.StatInclude === 'boolean') included.set(`grant:${pid}`, midsPower.StatInclude);
    }
  });
  if (from) {
    from.picks.forEach((fromPick, k) => {
      if (!fromPick || matched.has(k)) return;
      if (t.midsHas(fromPick.power)) {
        changed = true; // taken out or changed in Mids
        return;
      }
      // a pick Mids has no record of: the link's, where its place is still free
      if (!build.picks[k] && !build.picks.some((x) => x?.power === fromPick.power))
        build.picks[k] = { ...fromPick, slots: fromPick.slots.map(copySlot) };
      else
        warn.push(
          `${gd.power(fromPick.power).dn}, which Mids doesn't have, was left out: the build has another power in its place`,
        );
    });
    // auto-granted powers Mids has no record of come back from the link
    for (const [key, granted] of Object.entries(from.granted)) {
      const pid = Number(key);
      if (!seen.has(pid) && !t.midsHas(pid)) build.granted[pid] = { ...granted, slots: granted.slots.map(copySlot) };
    }
    // what Mids has no field for, while the picks are the link's
    if (m.Alignment === ref!.mbd.Alignment) build.alignment = from.alignment;
    if (from.petOn) build.petOn = { ...from.petOn };
    if (!changed) {
      if (from.exemplar !== undefined) build.exemplar = from.exemplar;
      if (from.endLevel !== undefined) build.endLevel = from.endLevel;
      if (from.respecTo !== undefined) build.respecTo = from.respecTo;
    }
  }
  applyIncluded(gd, build, included);
  return { build, warnings: warn };
}

/** @return A copy of a slot. */
const copySlot = (slot: Slot): Slot => (slot.enh ? { level: slot.level, enh: { ...slot.enh } } : { level: slot.level });

/** @return Whether two Mids enhancements are the same piece at the same level. */
function sameEnh(a: MbdEnh | null | undefined, b: MbdEnh | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  return (
    (a.Uid ?? '').toLowerCase() === (b.Uid ?? '').toLowerCase() &&
    (a.Grade ?? 'None') === (b.Grade ?? 'None') &&
    // an IO's level; Mids rewrites the unused IoLevel of other grades (an SO's as 1)
    ((a.Grade ?? 'None') !== 'None' || (a.IoLevel ?? 49) === (b.IoLevel ?? 49)) &&
    (a.RelativeLevel ?? 'Even') === (b.RelativeLevel ?? 'Even')
  );
}

/** @return Whether two Mids slots are the same. */
const sameSlot = (a: MbdSlot, b: MbdSlot): boolean => a.Level === b.Level && sameEnh(a.Enhancement, b.Enhancement);

/** @return Whether two Mids power entries hold the same slots. */
const sameSlots = (a: MbdPower, b: MbdPower): boolean =>
  a.SlotEntries.length === b.SlotEntries.length && a.SlotEntries.every((s, k) => sameSlot(s, b.SlotEntries[k]!));

/**
 * Set an imported build's on/off switches from Mids' StatInclude.
 *
 * Mids writes StatInclude for every power, so it is kept only where it differs from the
 * planner's default, and an export -> import round trip leaves the build unchanged. Mids counts
 * every toggle, so of toggles that switch each other off in the game (exclusiveGroups) only the
 * earliest one Mids counts stays on.
 *
 * @param gd Game data.
 * @param build The imported build (changed in place).
 * @param included StatInclude by entry key ('pick:<index>' / 'grant:<powerId>').
 */
function applyIncluded(gd: GameData, build: Build, included: Map<string, boolean>): void {
  // sets (or clears, with undefined) the on/off switch of the pick or granted power an entry key names
  const setOn = (key: string, on: boolean | undefined) => {
    const { kind, keyNumber } = parseEntryKey(key);
    if (kind === 'pick' && build.picks[keyNumber]) build.picks[keyNumber]!.on = on;
    if (kind === 'grant' && build.granted[keyNumber]) build.granted[keyNumber]!.on = on;
  };
  // the power id an entry key names (a pick's power, or the granted power's own id)
  const powerOf = (key: string) => {
    const { kind, keyNumber } = parseEntryKey(key);
    return kind === 'pick' ? build.picks[keyNumber]?.power : keyNumber;
  };
  let defaults = new Map<string, boolean>();
  try {
    const counted = new BuildRules(gd, build).entries();
    defaults = defaultsOf(gd, counted);
    for (const g of exclusiveGroups(counted)) {
      let kept = false;
      for (const entry of g) {
        if (!(included.get(entry.key) ?? defaults.get(entry.key))) continue;
        if (kept) included.set(entry.key, false);
        kept = true;
      }
    }
  } catch {
    // a build the rules can't read yet: per-power defaults below, and checkBuild decides later
  }
  const at = gd.core.archetypes.find((a) => a.id === build.at);
  for (const [key, on] of included) {
    const pid = powerOf(key);
    // a pet upgrade keeps its default (on): Mids leaves clicks out of its stats, upgrades included,
    // and its switch says nothing about the pets
    // so does the archetype's inherent: it always runs, and a switch stored for it would only grow links
    if (
      pid !== undefined &&
      gd.powerById.has(pid) &&
      (isPetUpgrade(gd, gd.power(pid)) || (at && isArchetypeInherent(gd, at, gd.power(pid))))
    ) {
      setOn(key, undefined);
      continue;
    }
    const d = defaults.get(key) ?? (pid !== undefined && gd.powerById.has(pid) ? defaultOn(gd.power(pid)) : on);
    setOn(key, on === d ? undefined : on);
  }
}

/**
 * Why a Mids build's archetype or sets may be missing: another server's database, else a newer patch.
 *
 * @param gd The data it was imported against (its server).
 * @param m The build file.
 * @return A sentence for the user.
 */
function notOursHint(gd: GameData, m: Mbd): string {
  const db = m.BuiltWith?.Database;
  if (!db || db.toLowerCase() === serverOfData(gd).midsDb?.toLowerCase())
    return 'It may come from a newer patch than the planner has.';
  const carried = serverByMidsDb(db);
  if (carried)
    return `It was made with Mids' ${carried.label} database: switch to ${carried.label} on New Build, then import it there.`;
  const ours = SERVERS.map((s) => s.label).join(', ');
  return `It was made with Mids' ${readable(db)} database, for another server; the planner covers ${ours} only.`;
}
