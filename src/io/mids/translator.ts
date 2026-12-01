/** The lookups between Mids' names and the game data's, built from a version's Mids map. */
import type { GameData } from '../../data/gamedata.ts';
import { boostFamily, enhLevelRange, shortName } from '../../engine/enhance.ts';
import { EPIC_TO_GAME, EPIC_TO_MIDS, norm, ORIGIN_PREFIX, swapEpic } from './names.ts';
import type { MidsMap } from './types.ts';

/** How an enhancement Mids has no record of goes to Mids: the nearest piece it has, and why. */
interface StandIn {
  // the Mids record and grade written
  midsEntry: MidsMap['enh'][number];
  grade: string;
  // the IO level written (a set piece's top level), when it has one
  ioLevel?: number;
  // the warning it is counted under, and its ending for one piece and for several ('#' is the count)
  key: string;
  one: string;
  many: string;
}

/** Lookups built from the map + game data. */
export class Translator {
  readonly renames = new Map<string, string>();
  readonly reverseRenames = new Map<string, string>();
  // the map's names and exportNames, by lower-cased name
  readonly names = new Map<string, string>();
  readonly exportNames: Map<string, string> | undefined;
  readonly byUid = new Map<string, MidsMap['enh'][number]>();
  readonly bySi = new Map<number, MidsMap['enh'][number]>();
  readonly byName = new Map<string, MidsMap['enh'][number]>();
  readonly boostToMids = new Map<number, MidsMap['enh'][number]>();
  readonly normalBySuffix = new Map<string, MidsMap['enh'][number]>();
  readonly powerBySi = new Map<number, number>();
  readonly siByPower = new Map<number, number>();
  readonly boostByDisplay = new Map<string, number>();
  // every boost under its display name (a set piece's crafted and attuned versions share one)
  readonly boostsByDisplay = new Map<string, number[]>();

  constructor(
    readonly gd: GameData,
    readonly map: MidsMap,
  ) {
    for (const [a, b] of Object.entries(map.renames)) {
      this.renames.set(a.toLowerCase(), b);
      this.reverseRenames.set(b.toLowerCase(), a);
    }
    for (const [a, b] of Object.entries(map.names ?? {})) this.names.set(a.toLowerCase(), b);
    if (map.exportNames)
      this.exportNames = new Map(Object.entries(map.exportNames).map(([a, b]) => [a.toLowerCase(), b]));
    for (const boost of gd.boosts) {
      this.boostByDisplay.set(norm(boost.dn), boost.id);
      this.boostsByDisplay.set(norm(boost.dn), [...(this.boostsByDisplay.get(norm(boost.dn)) ?? []), boost.id]);
    }
    for (const midsEntry of map.enh) {
      this.byUid.set(midsEntry.uid.toLowerCase(), midsEntry);
      this.bySi.set(midsEntry.si, midsEntry);
      if (midsEntry.boost !== undefined) this.boostToMids.set(midsEntry.boost, midsEntry);
      if (midsEntry.normal) this.normalBySuffix.set(midsEntry.normal.toLowerCase(), midsEntry);
      if (midsEntry.long) this.byName.set(norm(midsEntry.long), midsEntry);
      if (midsEntry.type === 1) this.byName.set(norm(midsEntry.name), midsEntry);
    }
    // a set piece Mids keeps under another internal name (Crafted_Shrapnel_A is the game's
    // Crafted_Artillery_A) exports by the same full-name match the import uses
    for (const midsEntry of map.enh) {
      if (midsEntry.boost !== undefined || midsEntry.normal) continue;
      const boost = this.boostByLongName(midsEntry);
      if (boost !== undefined && !this.boostToMids.has(boost)) this.boostToMids.set(boost, midsEntry);
    }
    for (const [si, pid] of map.powers) {
      this.powerBySi.set(si, pid);
      if (!this.siByPower.has(pid)) this.siByPower.set(pid, si);
    }
  }

  /**
   * The game power a Mids power name is.
   *
   * Mids' names go through the map's names first: Mids and the game give some powers different
   * names, and the game has moved names around inside a set (pipeline/mids_map.py). The planner's
   * own exports from before the map had them wrote the game's names, and are read as they always
   * were (`legacy`).
   *
   * @param name A Mids power's full name.
   * @param legacy Read it as the planner's exports before the map's names did.
   * @return The power id, or undefined.
   */
  power(name: string, legacy = false): number | undefined {
    const named = legacy ? undefined : this.names.get(name.toLowerCase());
    if (named !== undefined) return named ? this.gd.powerNamed(named)?.id : undefined;
    const n = this.renames.get(name.toLowerCase()) ?? swapEpic(name, EPIC_TO_GAME) ?? name;
    return this.gd.powerNamed(n)?.id;
  }

  /**
   * @return The name an export gives a power in Mids ('' when Mids has no such power and gives its
   *   name to another).
   */
  midsPowerName(pid: number): string {
    const fullName = this.gd.power(pid).n;
    if (this.exportNames) return this.exportNames.get(fullName.toLowerCase()) ?? fullName;
    return this.reverseRenames.get(fullName.toLowerCase()) ?? swapEpic(fullName, EPIC_TO_MIDS) ?? fullName;
  }

  /** @return Whether Mids has the power (the map gives it a Mids index). */
  midsHas(pid: number): boolean {
    return this.siByPower.has(pid);
  }

  /**
   * Game enhancement for a Mids enhancement (normal grades resolve by origin).
   *
   * A DualO is the game's two-origin piece of that type that the origin can use: each origin is
   * one of the two in two of them (Mutation_Magic, Natural_Magic), and the first in the data's
   * order is taken (they are the same strength).
   */
  boostFor(midsEntry: MidsMap['enh'][number] | undefined, grade: string, originName: string): number | undefined {
    if (!midsEntry) return undefined;
    if (midsEntry.boost !== undefined) return midsEntry.boost;
    if (!midsEntry.normal) return this.boostByLongName(midsEntry);
    if (grade === 'DualO') {
      const want = midsEntry.normal.toLowerCase();
      const lowerName = originName.toLowerCase();
      const dual = this.gd.boosts.find((boost) => {
        const boostShortName = shortName(boost);
        const prefix = ORIGIN_PREFIX.exec(boostShortName)?.[0] ?? '';
        const origins = prefix.toLowerCase().split('_').filter(Boolean);
        return (
          origins.length === 2 &&
          origins.includes(lowerName) &&
          boostShortName.slice(prefix.length).toLowerCase() === want
        );
      });
      if (dual) return dual.id;
    }
    const prefix = grade === 'TrainingO' ? 'Generic' : originName;
    return this.gd.powerNamed(`boosts.${prefix}_${midsEntry.normal}.${prefix}_${midsEntry.normal}`)?.id;
  }

  /**
   * A set piece the map couldn't link to the game data because Mids keeps another internal name
   * for it (its Crafted_Shrapnel_A is the game's Crafted_Artillery_A): matched by its full name
   * ("Artillery: Accuracy/Damage"), the version (crafted, attuned, superior) by the Mids id's prefix.
   *
   * @param midsEntry The Mids enhancement record.
   * @return The game's boost id, or undefined.
   */
  boostByLongName(midsEntry: MidsMap['enh'][number]): number | undefined {
    if (!midsEntry.long) return undefined;
    // the version prefix of a piece's name (crafted, attuned, superior), or ''
    const version = (boostShortName: string) =>
      /^(Superior_Attuned|Superior|Attuned|Crafted)_/.exec(boostShortName)?.[1] ?? '';
    const want = version(midsEntry.uid);
    return (this.boostsByDisplay.get(norm(midsEntry.long)) ?? []).find(
      (id) => version(shortName(this.gd.power(id))) === want,
    );
  }

  /** Mids record + grade for one of our enhancements (a two-origin piece is a DO, one origin an SO). */
  midsFor(boostId: number): { midsEntry: MidsMap['enh'][number]; grade: string } | undefined {
    const direct = this.boostToMids.get(boostId);
    if (direct) return { midsEntry: direct, grade: 'None' };
    const boost = this.gd.power(boostId);
    const kind = boostFamily(this.gd, boost);
    if (kind === 'Training' || kind === 'Origin') {
      const prefix = ORIGIN_PREFIX.exec(shortName(boost))?.[0] ?? '';
      const midsEntry = this.normalBySuffix.get(shortName(boost).slice(prefix.length).toLowerCase());
      const origins = prefix.split('_').filter(Boolean).length;
      if (midsEntry) return { midsEntry, grade: kind === 'Training' ? 'TrainingO' : origins > 1 ? 'DualO' : 'SingleO' };
    }
    return undefined;
  }

  /**
   * The nearest Mids piece for an enhancement Mids has no record of: an attuned or superior set
   * piece goes as the crafted piece at the top of its set's range, a Synthetic Hamidon
   * enhancement as its Hamidon one, a Yin's talisman as the Single Origin piece of its type.
   *
   * @param boostId The enhancement.
   * @return The stand-in, or undefined when Mids has nothing near it.
   */
  standIn(boostId: number): StandIn | undefined {
    const boostShortName = shortName(this.gd.power(boostId));
    const prefixed = /^(Superior_Attuned|Superior|Attuned)_(.+)$/.exec(boostShortName);
    if (prefixed) {
      const crafted = this.gd.powerNamed(`boosts.Crafted_${prefixed[2]}.Crafted_${prefixed[2]}`);
      const m = crafted && this.midsFor(crafted.id);
      if (crafted && m) {
        const ioLevel = enhLevelRange(this.gd, crafted)?.[1] ?? 49;
        const kind = prefixed[1] === 'Attuned' ? 'attuned' : 'superior';
        const set = this.gd.boostSetOf.get(crafted.id)?.boostSet.dn ?? crafted.dn;
        const tail = `to Mids as crafted at level ${ioLevel + 1}`;
        return {
          ...m,
          ioLevel,
          key: `${set}: Mids has no ${kind} version of this set, so`,
          one: `its ${kind} piece goes ${tail}`,
          many: `its # ${kind} pieces go ${tail}`,
        };
      }
    }
    if (boostShortName.startsWith('Synthetic_')) {
      const real = this.gd.powerNamed(`boosts.${boostShortName.slice(10)}.${boostShortName.slice(10)}`);
      const m = real && this.midsFor(real.id);
      if (m)
        return {
          ...m,
          key: 'Synthetic Hamidon enhancements: Mids has none, so',
          one: 'one goes to Mids as the Hamidon enhancement it copies',
          many: '# go to Mids as the Hamidon enhancements they copy',
        };
    }
    if (boostShortName.startsWith('Yins_')) {
      const midsEntry = this.normalBySuffix.get(boostShortName.slice(5).replace(ORIGIN_PREFIX, '').toLowerCase());
      if (midsEntry)
        return {
          midsEntry,
          grade: 'SingleO',
          key: "Yin's talismans: Mids has none, so",
          one: 'one goes to Mids as a Single Origin enhancement of its type',
          many: '# go to Mids as Single Origin enhancements of their types',
        };
    }
    return undefined;
  }
}

/**
 * Find the game's power set for a Mids power set name, going by a renamed power under it when the
 * set's own name is not the game's.
 *
 * @param gd Game data.
 * @param t The translator holding the map's power renames.
 * @param name The Mids power set name.
 * @return The power set's id, or undefined when the game has no such set.
 */
export function setIdFor(gd: GameData, t: Translator, name: string): number | undefined {
  const direct = gd.powerSetNamed(name);
  if (direct) return direct.id;
  // a renamed set: find a renamed power under it
  for (const [from, to] of t.renames) {
    if (from.startsWith(`${name.toLowerCase()}.`)) {
      const s = gd.setOfPower.get(gd.powerNamed(to)?.id ?? -1);
      if (s) return s.powerSet.id;
    }
  }
  return undefined;
}
