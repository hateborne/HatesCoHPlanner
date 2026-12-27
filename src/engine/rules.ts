/**
 * Power-pick, auto-grant and slot rules, ported from the engine (see docs/game-rules.md).
 *
 * A BuildRules instance is a read-only view over one Build: create a new one after every edit.
 */
import { GameData } from '../data/gamedata.ts';
import { DEFAULT_SERVER } from '../data/servers.ts';
import type { Archetype, Power, PowerSet } from '../data/types.ts';
import { toAlignment, type Build, type BuildPick, type Slot, type SlottedEnh } from './build.ts';
import { canSlot, enhLevelRange, levelsAbove, lowerShortName, madeLevel } from './enhance.ts';
import { aimedAt, nobody, withProps, withSlotted } from './context.ts';
import { evalRequirement, type EvalContext } from './requirement.ts';
import { countAtLevel, countForLevel } from './schedule.ts';
import { isExclusiveToggle } from './totals.ts';

export const MAX_LEVEL = 49;
export const MAX_BOUGHT_SLOTS = 5;

/** What a power set is to a build: primary, secondary, a pool, an epic or patron pool, an inherent, or other. */
export type SetKind = 'primary' | 'secondary' | 'branch' | 'pool' | 'epic' | 'inherent' | 'other';
/** Whether a power is already in the build, can be picked now, or can't be. */
export type PowerState = 'owned' | 'available' | 'unavailable';

/** A power as shown on a "Choose a New Power" panel. */
export interface PowerOption {
  power: Power;
  av: number;
  state: PowerState;
  reason?: string;
}

/** One powerset column/section on the power-pick screen. */
export interface SetOption {
  powerSet: PowerSet;
  kind: SetKind;
  column: 0 | 1 | 2; // screen column: primary category, secondary category, everything else
  owned: boolean;
  powers: PowerOption[];
}

/** A power that exists in the build (picked or auto-granted) with its slots. */
export interface BuildEntry {
  key: string; // 'pick:<index>' | 'grant:<powerId>'
  power: Power;
  level: number;
  slots: Slot[]; // includes the free slot first when the power is slottable
  source: 'pick' | 'grant';
  pickIndex?: number;
  on?: boolean;
  inherent?: boolean; // a piece of the archetype's inherent: always on (isArchetypeInherent)
}

/**
 * Take an entry key ('pick:<index>' / 'grant:<powerId>', as entries() makes them) apart.
 *
 * @param key The entry key.
 * @return Its kind (the text before the colon) and the number after it (NaN when there is none).
 */
export function parseEntryKey(key: string): { kind: string | undefined; keyNumber: number } {
  const [kind, raw] = key.split(':');
  return { kind, keyNumber: Number(raw) };
}

/** A rule a build breaks, shown in red with its reason. */
export interface Issue {
  key: string; // entry key or 'build'
  slot?: number;
  message: string;
}

const INHERENT_SETS = ['Inherent.Inherent', 'Inherent.Fitness'];
// Badges a plan takes as earned (`Owned?`): the Patron arcs' accolades. Any one of them opens all
// four Patron Power Pools (each pool's first two powers ask for one), and a character keeps them
// after changing alignment, so a build planning a Patron pool has done an arc. Every other badge
// counts as not earned (the veteran sprints' VetSprints, the beta server's Beta_AutoLevel50).
const PLANNED_BADGES = new Set(['spiderskisspatron', 'thestingerpatron', 'bloodinthewaterpatron', 'miragepatron']);

/**
 * Whether a set is a Patron Power Pool: one of its powers asks for a Patron arc's accolade.
 *
 * @param gd Game data.
 * @param powerSet The set.
 * @return True for the Patron pools (Leviathan, Mace, Mu and Soul Mastery, every archetype's).
 */
export function isPatronSet(gd: GameData, powerSet: PowerSet): boolean {
  return powerSet.p.some((pid) => {
    const br = gd.power(pid).br ?? [];
    return br.some((t, i) => PLANNED_BADGES.has(t.toLowerCase()) && br[i + 1]?.toLowerCase() === 'owned?');
  });
}

// the Homecoming wiki's page on the Patron pools, linked from the hero note
export const PATRON_WIKI = 'https://homecoming.wiki/wiki/Patron_Power_Pools';

/**
 * What a build choosing a Patron pool should know: in game the pools unlock through a villain story
 * arc, and a non-villain has to change alignment to run it.
 *
 * Homecoming only: the arcs' level and the wiki page describe Homecoming's game (the owner's choice,
 * November 25, 2026).
 *
 * @param gd Game data.
 * @param build The build.
 * @param powerSet The epic set chosen.
 * @return The note, with "Patron Power Pools" linking to the wiki's page, or null when there is
 *   nothing to say (not a Patron pool, or another server).
 */
export function patronArcNote(
  gd: GameData,
  build: Build,
  powerSet: PowerSet,
): { text: string; link: { phrase: string; href: string } } | null {
  if (gd.serverId !== DEFAULT_SERVER || !isPatronSet(gd, powerSet)) return null;
  const arcs = 'Patron Power Pools are unlocked by completing villain-only story arcs that unlock at level 35.';
  const text =
    toAlignment(build.alignment) === 'Villain'
      ? arcs
      : `${arcs} One must change alignment to unlock these permanently.`;
  return { text, link: { phrase: 'Patron Power Pools', href: PATRON_WIKI } };
}

/**
 * Whether a power is a piece of an archetype's inherent (Defiance, Fury, Assassination, ...).
 *
 * The data marks them: auto powers of the Inherent set whose BuyRequires asks for the archetype
 * alone ("$archetype @Class_Blaster =="). In the game they are always running, so the planner
 * counts them on whatever a build stores (a Mids import's StatInclude included).
 *
 * @param gd Game data.
 * @param at The build's archetype.
 * @param power The power.
 * @return True for the archetype's own inherent pieces.
 */
export function isArchetypeInherent(gd: GameData, at: Archetype, power: Power): boolean {
  if (power.type !== 'Auto' || !power.auto) return false;
  const br = power.br ?? [];
  if (
    br.length !== 3 ||
    br[0]?.toLowerCase() !== '$archetype' ||
    br[1]?.toLowerCase() !== `@${at.n.toLowerCase()}` ||
    br[2] !== '=='
  )
    return false;
  return gd.setOfPower.get(power.id)?.powerSet.n === 'Inherent.Inherent';
}

// levelUpRespec() per archetype (undefined is kept too: the archetype never respecs on training)
const forcedRespecs = new WeakMap<Archetype, number | undefined>();

/**
 * The 0-based level an archetype's training forces a respec at (the class's LevelUpRespecs), or
 * undefined when it never does.
 *
 * The export leaves LevelUpRespecs out, so it is read from the archetype's specialization sets:
 * every class that has them (Arachnos Soldier and Widow, on Homecoming and Thunderspy) respecs on
 * training to the level they open at (SpecializeAt 23, LevelUpRespecs 24), and no other class
 * respecs. The pipeline warns if a client ever breaks that (forced_respec_warnings). Each game
 * version has its own Archetype objects, so the answer is kept per archetype.
 *
 * @param gd Game data.
 * @param at The archetype.
 * @return The respec's level, or undefined.
 */
export function levelUpRespec(gd: GameData, at: Archetype): number | undefined {
  if (forcedRespecs.has(at)) return forcedRespecs.get(at);
  let level: number | undefined;
  for (const category of [at.cats.pri, at.cats.sec]) {
    for (const powerSet of gd.setsInCategory(category))
      if (powerSet.spa && (level === undefined || powerSet.spa < level)) level = powerSet.spa;
  }
  forcedRespecs.set(at, level);
  return level;
}

/**
 * Why New Build makes an archetype whose training forces a respec (levelUpRespec) a Respec build:
 * in the game it trains to that level only through a respec (contactInteraction.c:
 * class_IsRespecLevelUp offers TrainRespecNow instead of TrainNow), which chooses every power and
 * slot up to it again, so the planner plans its builds as a respec from the start.
 *
 * Each path is named by its primary branch set, less the set's last word ("Crab Spider Soldier"
 * is Crab Spider, "Night Widow Training" Night Widow), in the order the screens list them. The
 * secondary sets can't name them: Night Widow's is "Widow Teamwork".
 *
 * @param gd Game data.
 * @param at The archetype.
 * @return The dialog's title and text, or null for an archetype that never respecs on training.
 */
export function respecOnlyNote(gd: GameData, at: Archetype): { title: string; text: string } | null {
  const level = levelUpRespec(gd, at);
  if (level === undefined) return null;
  const names = gd
    .setsInCategory(at.cats.pri)
    .filter((s) => s.spa)
    .map((s) => s.dn.replace(/\s+\S+$/, '') || s.dn);
  const paths =
    names.length > 1 ? `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}` : (names[0] ?? 'a branch');
  const shownLevel = level + 1;
  return {
    title: `Respec at Level ${shownLevel}`,
    text: `${at.dn}s must Respec at level ${shownLevel} to select their archetype path, ${paths}. To avoid confusion, ${at.dn} builds will only be planned as a Respec build.`,
  };
}

/**
 * The power sets a new character can start with in a category (New Build's lists).
 *
 * The game's own tests at level 1: SetRequires (false for a set the game hides, such as Wind
 * Control) and SetBuyRequires, and a level-1 power whose BuyRequires a player passes (Thunderspy
 * hides its staff-only sets that way). VEAT branches (SpecializeAt) and empty sets are left out.
 *
 * @param gd Game data.
 * @param category The category (the archetype's primary or secondary).
 * @param at The archetype.
 * @return The sets, in the data's order.
 */
export function startingSets(gd: GameData, category: string, at: Archetype): PowerSet[] {
  const ctx = nobody((n) => (n === 'archetype' ? at.n : n === 'level' ? 1 : 0));
  // a level-1 power a player can buy: Thunderspy's client has no SetRequires, and hides its staff-only
  // sets (Organic Armor) by their powers' BuyRequires ("accesslevel char> 0 >") instead
  return gd
    .setsInCategory(category)
    .filter((s) => !s.spa && s.p.length > 0 && evalRequirement(s.sr, ctx) && evalRequirement(s.sbr, ctx))
    .filter((s) => s.p.some((p, i) => s.av[i] === 0 && evalRequirement(gd.power(p).br, ctx)));
}

// enhRefusal's reason when the power takes no enhancement of that type, whatever the origin
export const NOT_THIS_POWER = "This power can't take it";

/**
 * The rules view of one build: its entries, what each pick may offer, slots, and the issues it breaks.
 * Read-only; a changed build gets a new instance (reslotted() for a slot change).
 */
export class BuildRules {
  readonly at: Archetype;
  readonly pickLevels: number[];
  private grantedCache: Map<number, number> | null = null;
  private slottedCache: { counts: Map<string, number>; ctx: EvalContext } | null = null;

  constructor(
    readonly gd: GameData,
    readonly build: Build,
  ) {
    this.at = gd.archetype(build.at);
    this.pickLevels = gd.core.schedule.power;
  }

  /**
   * The rules of the same build with other enhancements in its slots.
   *
   * Which powers are granted depends on the picks and power sets alone, so the copy keeps this
   * one's granted powers instead of working them out again (the costly part of a new BuildRules).
   *
   * @param build A build that differs from this one in its slots' enhancements only.
   * @return Its rules.
   */
  reslotted(build: Build): BuildRules {
    const rules = new BuildRules(this.gd, build);
    rules.grantedCache = this.granted();
    return rules;
  }

  // ---- basic lookups ---------------------------------------------------------------------------

  /** @return The 0-based level of pick `i`. */
  pickLevel(i: number): number {
    return this.pickLevels[i] ?? MAX_LEVEL;
  }

  /** @return How the build relates to a powerset (primary, pool, branch, ...). */
  setKind(powerSet: PowerSet): SetKind {
    if (powerSet.id === this.build.primary) return 'primary';
    if (powerSet.id === this.build.secondary) return 'secondary';
    const category = this.gd.categoryOfSet.get(powerSet.id) ?? '';
    const categories = this.at.cats;
    if (category === categories.pri || category === categories.sec) return powerSet.spa ? 'branch' : 'other';
    if (category === categories.pool) return 'pool';
    if (category === categories.epic) return 'epic';
    if (category === categories.inherent) return 'inherent';
    return 'other';
  }

  /**
   * The screen column a set is drawn in. The client places sets by their category (pcatParent):
   * the AT's primary category (the primary and its VEAT branches), its secondary category, and
   * everything else (pools, epics, inherents).
   *
   * @param powerSet The powerset.
   * @return 0, 1 or 2.
   */
  column(powerSet: PowerSet): 0 | 1 | 2 {
    const category = this.gd.categoryOfSet.get(powerSet.id) ?? '';
    if (category === this.at.cats.pri) return 0;
    if (category === this.at.cats.sec) return 1;
    return 2;
  }

  /** @return Whether a power can take enhancement slots at all. */
  slottable(power: Power): boolean {
    return (power.maxB ?? 0) > 0 && (power.ba?.length ?? 0) > 0;
  }

  /** @return Picks with a power, at or below level L, optionally excluding one pick index. */
  picksAt(level: number, exclude?: number): { i: number; pick: BuildPick }[] {
    const out: { i: number; pick: BuildPick }[] = [];
    this.build.picks.forEach((pick, i) => {
      if (pick && i !== exclude && pick.level <= level) out.push({ i, pick });
    });
    return out;
  }

  /** @return PowerSet ids owned at level L given a set of owned powers. */
  ownedSets(owned: Set<number>): Set<number> {
    const sets = new Set<number>([this.build.primary, this.build.secondary]);
    for (const fullName of INHERENT_SETS) {
      const powerSet = this.gd.powerSetNamed(fullName);
      if (powerSet) sets.add(powerSet.id);
    }
    for (const pid of owned) {
      const ref = this.gd.setOfPower.get(pid);
      if (ref) sets.add(ref.powerSet.id);
    }
    return sets;
  }

  /**
   * Evaluation context for requirement expressions at a level.
   *
   * @param level 0-based level.
   * @param owned Power ids owned at that level.
   */
  ctx(level: number, owned: Set<number>): EvalContext {
    return characterContext(this.gd, this.at, this.build, level, owned, this.ownedSets(owned));
  }

  // ---- auto-granted powers ---------------------------------------------------------------------

  /**
   * Auto-issued powers and the level each is granted (engine character_GrantAutoIssuePowers,
   * run level by level to a fixpoint).
   *
   * @return Map of power id to 0-based grant level.
   */
  granted(): Map<number, number> {
    if (this.grantedCache) return this.grantedCache;
    const granted = new Map<number, number>();
    const chosen = new Map<number, number>();
    this.build.picks.forEach((pick) => {
      if (pick) chosen.set(pick.power, pick.level);
    });
    for (let level = 0; level <= MAX_LEVEL; level++) {
      let changed = true;
      while (changed) {
        changed = false;
        const owned = new Set<number>();
        for (const [pid, l] of chosen) if (l <= level) owned.add(pid);
        for (const pid of granted.keys()) owned.add(pid);
        const ctx = this.ctx(level, owned);
        for (const sid of this.ownedSets(owned)) {
          const powerSet = this.gd.setById.get(sid);
          if (!powerSet) continue;
          powerSet.p.forEach((pid, index) => {
            if (owned.has(pid) || granted.has(pid)) return;
            const power = this.gd.powerById.get(pid);
            if (!power || !power.auto) return;
            const av = powerSet.av[index] ?? 0;
            if (av > level) return;
            if (!evalRequirement(power.br, ctx)) return;
            granted.set(pid, level);
            changed = true;
          });
        }
      }
    }
    this.grantedCache = granted;
    return granted;
  }

  /** @return Power ids owned at a level (picks at or below it plus grants), minus one pick. */
  ownedAt(level: number, excludePick?: number): Set<number> {
    const owned = new Set<number>();
    for (const { pick } of this.picksAt(level, excludePick)) owned.add(pick.power);
    for (const [pid, l] of this.granted()) if (l <= level) owned.add(pid);
    return owned;
  }

  // ---- picking powers --------------------------------------------------------------------------

  /** @return Pool (or epic) sets owned through picks at or below a level. */
  private ownedOfKind(kind: SetKind, level: number, excludePick?: number): Set<number> {
    const out = new Set<number>();
    for (const { pick } of this.picksAt(level, excludePick)) {
      const ref = this.gd.setOfPower.get(pick.power);
      if (ref && this.setKind(ref.powerSet) === kind) out.add(ref.powerSet.id);
    }
    return out;
  }

  /**
   * Whether a new (not yet owned) pool/epic/branch set may be added at this pick.
   *
   * @param powerSet Candidate set.
   * @param pickIndex Pick being made.
   * @return Null when allowed, otherwise the reason.
   */
  newSetBlock(powerSet: PowerSet, pickIndex: number): string | null {
    const level = this.pickLevel(pickIndex);
    const kind = this.setKind(powerSet);
    const owned = this.ownedAt(level, pickIndex);
    const ctx = this.ctx(level, owned);
    if (!evalRequirement(powerSet.sr, ctx)) return 'Not available';
    if (kind === 'pool' || kind === 'epic') {
      const sched = kind === 'pool' ? this.gd.core.schedule.pool : this.gd.core.schedule.epic;
      const have = this.ownedOfKind(kind, level, pickIndex);
      if (have.has(powerSet.id)) return null;
      if (have.size >= countForLevel(level, sched)) {
        return kind === 'pool' ? 'No more power pools at this level' : 'No epic pool at this level';
      }
      // level 1's two picks are its primary and secondary power (powerOption), so a pool its
      // schedule opens at level 1 (Thunderspy's) can't be chosen there
      if (level === this.pickLevel(0) && (pickIndex === 0 || pickIndex === 1))
        return 'Level 1 takes a primary and a secondary power';
    } else if (kind === 'branch') {
      if (this.specLevel(level) < (powerSet.spa ?? 0)) return `Available at level ${(powerSet.spa ?? 0) + 1}`;
      if (!evalRequirement(powerSet.spr, ctx)) return 'Another specialization is chosen';
    } else if (kind !== 'primary' && kind !== 'secondary') {
      return 'Not available to this archetype';
    }
    if (!evalRequirement(powerSet.sbr, ctx)) return powerSet.sbrt || 'Requirements not met';
    const anyOk = powerSet.p.some((pid, index) => {
      const power = this.gd.powerById.get(pid);
      const av = powerSet.av[index] ?? 0;
      return !!power && !power.auto && av >= 0 && av <= level && evalRequirement(power.br, ctx);
    });
    return anyOk ? null : 'No powers available yet';
  }

  /**
   * State of one power for a pick (owned / available / unavailable + reason).
   *
   * @param pid Power id.
   * @param pickIndex Pick being made.
   */
  powerOption(pid: number, pickIndex: number): PowerOption {
    const power = this.gd.power(pid);
    const ref = this.gd.setOfPower.get(pid);
    const av = ref ? (ref.powerSet.av[ref.index] ?? 0) : 0;
    const level = this.pickLevel(pickIndex);
    const current = this.build.picks[pickIndex];
    const owned = this.ownedAt(level, pickIndex);
    // Owned anywhere in the build (later picks too) shows as owned; it can't be picked twice.
    const ownedLater = this.build.picks.some((pk, i) => pk && i !== pickIndex && pk.power === pid);
    if (current?.power === pid) return { power, av, state: 'owned' };
    if (owned.has(pid) || ownedLater) return { power, av, state: 'owned' };
    // the power as unavailable, with the reason
    const fail = (reason: string): PowerOption => ({ power, av, state: 'unavailable', reason });
    if (!ref) return fail('Unknown powerset');
    if (power.auto || av < 0) return fail('Granted automatically');
    if (av > level) return fail(`Available at level ${av + 1}`);
    const kind = this.setKind(ref.powerSet);
    if (level === this.pickLevel(0) && (pickIndex === 0 || pickIndex === 1)) {
      // the level-1 picks lock a column (category), not a set: a branch in the primary category
      // (a respec at 24+) may take the primary pick, as its trunk may
      const category = this.gd.categoryOfSet.get(ref.powerSet.id);
      const isPri = kind === 'primary' || (kind === 'branch' && category === this.at.cats.pri);
      const isSec = kind === 'secondary' || (kind === 'branch' && category === this.at.cats.sec);
      if (pickIndex === 0 && !isPri) return fail('Choose a primary power now');
      if (pickIndex === 1 && !isSec) return fail('Choose a secondary power now');
    }
    const block = this.newSetBlock(ref.powerSet, pickIndex);
    if (block) return fail(block);
    if (!evalRequirement(power.br, this.ctx(level, owned))) return fail('Requirements not met');
    return { power, av, state: 'available' };
  }

  /**
   * Panels for the "Choose a New Power" screen at a pick: the primary and the VEAT branches of its
   * category, the same for the secondary, then owned pool / epic sets.
   *
   * A branch is listed while the character owns a power from it or may still specialize in it
   * (uiLevelPower.c: character_WillBeAllowedToSpecializeInPowerSet checks SpecializeRequires, not
   * the level): both branches show, greyed, until they open, and once one is chosen the other is
   * gone.
   *
   * @param pickIndex Pick being made.
   */
  setOptions(pickIndex: number): SetOption[] {
    const level = this.pickLevel(pickIndex);
    const owned = this.ownedAt(level, pickIndex);
    const ownedSets = this.ownedSets(owned);
    const ctx = this.ctx(level, owned);
    const out: SetOption[] = [];
    // granted powers (Bio Armor's Adaptations, Jaunt, Kheldian form attacks) can't be bought,
    // so they are left off the lists
    const buyable = (powerSet: PowerSet) =>
      powerSet.p.filter((pid, index) => (powerSet.av[index] ?? 0) >= 0 && !this.gd.powerById.get(pid)?.auto);
    // adds a power set's option with its buyable powers
    const add = (powerSet: PowerSet) => {
      out.push({
        powerSet,
        kind: this.setKind(powerSet),
        column: this.column(powerSet),
        owned: ownedSets.has(powerSet.id),
        powers: buyable(powerSet).map((pid) => this.powerOption(pid, pickIndex)),
      });
    };
    for (const [main, category] of [
      [this.build.primary, this.at.cats.pri],
      [this.build.secondary, this.at.cats.sec],
    ] as const) {
      add(this.gd.powerset(main));
      for (const powerSet of this.gd.setsInCategory(category))
        if (powerSet.spa && (ownedSets.has(powerSet.id) || evalRequirement(powerSet.spr, ctx))) add(powerSet);
    }
    for (const kind of ['pool', 'epic'] as const) {
      const category = kind === 'pool' ? this.at.cats.pool : this.at.cats.epic;
      for (const powerSet of this.gd.setsInCategory(category)) if (ownedSets.has(powerSet.id)) add(powerSet);
    }
    return out;
  }

  /**
   * Pool or epic sets that could be newly added at this pick (the "Choose a Pool Power Set"
   * screen), with the reason each one is blocked.
   */
  newSetChoices(kind: 'pool' | 'epic', pickIndex: number): { powerSet: PowerSet; block: string | null }[] {
    const level = this.pickLevel(pickIndex);
    const ownedSets = this.ownedSets(this.ownedAt(level, pickIndex));
    const category = kind === 'pool' ? this.at.cats.pool : this.at.cats.epic;
    const ctx = this.ctx(level, this.ownedAt(level, pickIndex));
    return (
      this.gd
        .setsInCategory(category)
        .filter((s) => !ownedSets.has(s.id))
        // Hide sets the game hides: SetRequires ['0'] (Gadgetry, Utility Belt), the retired
        // Pool.Fitness, AT-gated epics. Sets blocked only by SetBuyRequires (one specialized pool)
        // stay listed but greyed with the game's reason.
        .filter((s) => evalRequirement(s.sr, ctx))
        .filter((s) => !s.spa || evalRequirement(s.spr, ctx))
        .filter((s) => kind === 'pool' || s.p.some((pid) => evalRequirement(this.gd.power(pid).br, ctx)))
        .map((s) => ({ powerSet: s, block: this.newSetBlock(s, pickIndex) }))
    );
  }

  /** @return Whether another pool (or epic) set can be added at this pick. */
  canAddNewSet(kind: 'pool' | 'epic', pickIndex: number): boolean {
    return this.newSetChoices(kind, pickIndex).some((c) => c.block === null);
  }

  /**
   * Exclusive granted toggles (see isExclusiveToggle) the build owns, grouped under the power
   * that grants them (the power named in their BuyRequires), in set order. Only groups of two or
   * more are returned.
   *
   * @return Map of granting power id to its group members.
   */
  toggleGroups(): Map<number, Power[]> {
    const by = new Map<string, { owner: number; members: Power[] }>();
    for (const pid of this.granted().keys()) {
      const power = this.gd.power(pid);
      if (!isExclusiveToggle(power)) continue;
      const owner = (power.br ?? []).map((t) => this.gd.powerNamed(t)).find((x) => !!x);
      if (!owner) continue;
      const key = `${owner.id}:${power.gm!.join(',')}`;
      const g = by.get(key) ?? { owner: owner.id, members: [] };
      g.members.push(power);
      by.set(key, g);
    }
    // the power's position in its power set
    const index = (power: Power) => this.gd.setOfPower.get(power.id)?.index ?? 0;
    const out = new Map<number, Power[]>();
    for (const g of by.values()) {
      if (g.members.length >= 2)
        out.set(
          g.owner,
          [...(out.get(g.owner) ?? []), ...g.members].sort((a, b) => index(a) - index(b)),
        );
    }
    return out;
  }

  // ---- entries and slots -----------------------------------------------------------------------

  /** Slots for a power, with the free first slot materialised at the power's level. */
  private normSlots(power: Power, level: number, slots: Slot[] | undefined): Slot[] {
    if (!this.slottable(power)) return [];
    const s = (slots ?? []).map((x) => ({ ...x }));
    if (s.length === 0) s.push({ level });
    const first = s[0];
    if (first) first.level = level;
    return s;
  }

  /** Every power in the build (picks in order, then auto-granted powers by grant level). */
  entries(): BuildEntry[] {
    const out: BuildEntry[] = [];
    this.build.picks.forEach((pick, i) => {
      if (!pick) return;
      const power = this.gd.power(pick.power);
      out.push({
        key: `pick:${i}`,
        power,
        level: pick.level,
        slots: this.normSlots(power, pick.level, pick.slots),
        source: 'pick',
        pickIndex: i,
        on: pick.on,
      });
    });
    const grants = [...this.granted()].sort((a, b) => a[1] - b[1] || a[0] - b[0]);
    for (const [pid, level] of grants) {
      const power = this.gd.power(pid);
      const granted = this.build.granted[pid];
      const inherent = isArchetypeInherent(this.gd, this.at, power);
      out.push({
        key: `grant:${pid}`,
        power,
        level,
        slots: this.normSlots(power, level, granted?.slots),
        source: 'grant',
        // the inherent always runs; a switch an older build stored for it is not read here, and is
        // dropped when the build is checked (checkBuild), so a link made from it carries none
        on: inherent ? true : granted?.on,
        ...(inherent ? { inherent: true } : {}),
      });
    }
    return out;
  }

  /**
   * The archetype's inherent as the overview's Inherent section lists it: one power per name
   * (Domination is six pieces in the data), the first of each in set order, of the pieces the
   * game hides from Manage.
   *
   * @return Keys of the entries to list.
   */
  inherentShown(): Set<string> {
    const names = new Set<string>();
    const out = new Set<string>();
    // the entry's power's position in its power set
    const index = (entry: BuildEntry) => this.gd.setOfPower.get(entry.power.id)?.index ?? 0;
    for (const entry of this.entries()
      .filter((x) => x.inherent && x.power.sm === 0)
      .sort((a, b) => index(a) - index(b))) {
      if (names.has(entry.power.dn)) continue;
      names.add(entry.power.dn);
      out.add(entry.key);
    }
    return out;
  }

  /** @return Enhancement slots the schedule grants at exactly this level. */
  slotsGranted(level: number): number {
    return countAtLevel(level, this.gd.core.schedule.slot);
  }

  /** @return Bought (non-free) slots already placed at exactly this level. */
  slotsUsed(level: number): number {
    let count = 0;
    for (const entry of this.entries()) {
      entry.slots.forEach((slot, i) => {
        if (i > 0 && slot.level === level) count++;
      });
    }
    return count;
  }

  /**
   * Whether a slot may be added to an entry at a slot level.
   *
   * A slot moved to another power (`moving`) is one the build already holds at that level, taken off
   * its power: putting it back leaves the level's count as it was, so the level's slots left are not
   * asked (a level an import over-booked, or one that grants none, stays flagged but keeps its slots
   * movable).
   *
   * @param entry The entry.
   * @param level The slot level (a respec screen: the last of its merged levels).
   * @param levels Every level the screen places slots at (a respec's merged levels; default `level`).
   * @param moving Whether the slot is one taken off another power to be moved (default false).
   * @return Null when allowed, or the in-game refusal ('Full', 'No Slots', ...).
   */
  slotBlock(entry: BuildEntry, level: number, levels: number[] = [level], moving = false): string | null {
    if (!this.slottable(entry.power)) return 'Full';
    if (entry.level > level && !this.slotsAnyPower(level)) return 'Not owned yet';
    const bought = Math.max(0, entry.slots.length - 1);
    if (bought >= MAX_BOUGHT_SLOTS || entry.slots.length >= (entry.power.maxB ?? 0)) return 'Full';
    if (!moving && this.slotsLeft(levels) <= 0) return 'No Slots';
    return null;
  }

  /**
   * The level of the last respec the build's powers and slots up to it come from: a Respec
   * build's own, or the one its archetype's training forces (levelUpRespec) once the build has
   * trained to that level, whichever is higher.
   *
   * New Build makes those archetypes (Arachnos Soldier and Widow) Respec builds; a leveling build
   * of one (from before that, a link or an import) that holds a power picked at 24 or later has
   * chosen its powers and slots up to 24 again in game, so it is judged as respecced there. The
   * picks decide it, not the stop level: a leveling walk short of 24 holds no later pick yet, so
   * its branches stay shut until the walk gets there.
   *
   * @return The 0-based level, or undefined for a leveling build that hasn't respecced.
   */
  respecLevel(): number | undefined {
    const forced = levelUpRespec(this.gd, this.at);
    const trained =
      forced !== undefined &&
      this.lastLevel() >= forced &&
      this.build.picks.some((p, i) => !!p && this.pickLevel(i) >= forced);
    const reached = trained ? forced : undefined;
    if (this.build.respecTo === undefined) return reached;
    return reached === undefined ? this.build.respecTo : Math.max(this.build.respecTo, reached);
  }

  /**
   * The level a specialization (VEAT branch) set's SpecializeAt is checked against.
   *
   * The game checks the character's own level, never the level of the pick being made: the
   * level-up screen passes the current level, and a respec its pre-respec level (uiReSpec.c
   * powerLevelSelector with respec.maxLevel; character_respec.c with iExpLevel). So a respec at
   * that level or above takes branch powers from its first pick, the branch powers keeping their
   * own levels.
   *
   * @param level 0-based level of the pick.
   * @return The pick's level, or the respec's level (respecLevel) when that is higher.
   */
  specLevel(level: number): number {
    return Math.max(level, this.respecLevel() ?? level);
  }

  /**
   * @return Whether slots gained at this level may go on any power, even one taken after it: a
   *   respec's (Homecoming's respec places every slot on one screen; see respecSteps), the Respec
   *   build's own or the one an Arachnos build had on training to 24 (respecLevel).
   */
  slotsAnyPower(level: number): boolean {
    const r = this.respecLevel();
    return r !== undefined && level <= r;
  }

  /** @return Slots granted at these levels and not yet placed. */
  slotsLeft(levels: number[]): number {
    return levels.reduce((n, l) => n + this.slotsGranted(l) - this.slotsUsed(l), 0);
  }

  // ---- validation ------------------------------------------------------------------------------

  /** Every rule the build currently breaks (flagged, never auto-fixed). */
  issues(): Issue[] {
    const out: Issue[] = [];
    this.build.picks.forEach((pick, i) => {
      if (!pick) return;
      const option = this.powerOption(pick.power, i);
      // powerOption reports the current pick as 'owned'; re-check it as if unpicked.
      const probe = new BuildRules(this.gd, {
        ...this.build,
        picks: this.build.picks.map((p, j) => (j === i ? null : p)),
      }).powerOption(pick.power, i);
      if (option.state !== 'owned' || probe.state !== 'available') {
        out.push({ key: `pick:${i}`, message: probe.reason ?? 'Not allowed at this level' });
      }
    });
    const used = new Map<number, number>();
    for (const entry of this.entries()) {
      entry.slots.forEach((slot, si) => {
        if (si === 0) return;
        if (slot.level < entry.level && !this.slotsAnyPower(slot.level))
          out.push({ key: entry.key, slot: si, message: 'Slot is below the power level' });
        used.set(slot.level, (used.get(slot.level) ?? 0) + 1);
      });
      if (entry.slots.length > (entry.power.maxB ?? 0) || entry.slots.length - 1 > MAX_BOUGHT_SLOTS) {
        out.push({ key: entry.key, message: 'Too many slots' });
      }
    }
    for (const [level, count] of used) {
      if (count > this.slotsGranted(level)) {
        out.push({
          key: 'build',
          message: `Level ${level + 1} has ${count} slots placed but grants ${this.slotsGranted(level)}`,
        });
      }
    }
    out.push(...this.boostIssues());
    return out;
  }

  // ---- enhancement pieces ----------------------------------------------------------------------

  /** @return The build's last level (0-based): its stop level, else 50. Slotting is judged there. */
  lastLevel(): number {
    return this.build.endLevel ?? MAX_LEVEL;
  }

  /** @return Every slotted enhancement the game would refuse in its slot (see enhRefusal). */
  private boostIssues(): Issue[] {
    const out: Issue[] = [];
    const last = this.lastLevel();
    for (const entry of this.entries()) {
      if (entry.level > last) continue;
      entry.slots.forEach((slot, si) => {
        const why = slot.enh && slot.level <= last ? this.enhRefusal(entry, si, slot.enh) : null;
        if (why) out.push({ key: entry.key, slot: si, message: why });
      });
    }
    return out;
  }

  /**
   * Why the game would refuse a slotted enhancement as the build stands, if it would.
   *
   * In order: the power must take it (power_IsValidBoost), its own settings must be possible
   * (valueRefusal), and the build must allow the piece (slotRefusal). The app never makes the first
   * two; share links, saved builds and imports can carry them.
   *
   * @param entry The power.
   * @param slot Index into entry.slots.
   * @param enh The enhancement in that slot.
   * @return Null when allowed, else a short reason.
   */
  enhRefusal(entry: BuildEntry, slot: number, enh: SlottedEnh): string | null {
    const gd = this.gd;
    const boost = gd.powerById.get(enh.boost);
    if (!boost) return 'Unknown enhancement';
    const originIndex = gd.core.origins.findIndex((o) => o.id === this.build.origin);
    if (!canSlot(gd, entry.power, boost, originIndex)) {
      return gd.core.origins.some((_, i) => canSlot(gd, entry.power, boost, i))
        ? 'Not for this origin'
        : NOT_THIS_POWER;
    }
    return this.valueRefusal(enh, boost) ?? this.slotRefusal(entry, slot, boost, enh.ioLevel);
  }

  /**
   * Why an enhancement's own settings are impossible, if they are.
   *
   * Boosters go on boostable pieces only (attuned pieces, procs and TO/DO/SO take none), +5 at most
   * (boost_IsBoostable: the boosters table). A TO/DO/SO-style piece reaches 3 levels above the
   * character: Homecoming combines one 3 times (its client refuses a 4th), so a level-50 SO reaches
   * 50+3 (boost_IsValidCombination, boost_EffectivenessLevel). One 4 or more levels below is
   * outleveled, not impossible: the game keeps it slotted and it gives nothing (effectiveness 0,
   * its level drawn red), so it isn't refused. An IO is made only at its set's levels (a common IO
   * from 10); a handed-out pre-order piece has no made level (isCraftedInvention).
   *
   * @param enh The enhancement as slotted.
   * @param boost Its enhancement power.
   * @return Null when possible, else a short reason.
   */
  private valueRefusal(enh: SlottedEnh, boost: Power): string | null {
    const be = this.gd.core.boostEffect;
    const boosters = enh.boosters ?? 0;
    if (boosters !== 0) {
      if (!boost.bb) return boost.bup ? 'Attuned pieces take no boosters' : 'Takes no boosters';
      if (boosters < 0 || boosters > be.boosters.length - 1) return `Boosters go from +0 to +${be.boosters.length - 1}`;
    }
    if (!boost.bie) {
      const hi = be.above.length - 1;
      if ((enh.rel ?? 0) > hi) return `Relative level goes up to +${hi}`;
    }
    const range = enhLevelRange(this.gd, boost);
    if (range && enh.ioLevel !== undefined && (enh.ioLevel < range[0] || enh.ioLevel > range[1])) {
      return `Made at levels ${range[0] + 1} to ${range[1] + 1}`;
    }
    if (range && enh.ioLevel !== undefined && madeLevel(this.gd, boost, enh.ioLevel) !== enh.ioLevel) {
      return 'Made only at levels that are multiples of 5';
    }
    return null;
  }

  /**
   * Why a piece can't be used at the build's last level, if it can't (boost_IsValidToSlotAtLevel).
   *
   * The character's level must be within the piece's MinSlotLevel..MaxSlotLevel, and an IO works
   * from `levelsAbove` levels below its own (boost_Effectiveness: 3 on Homecoming, none on
   * Thunderspy); attuned pieces and TO/DO/SO-style pieces follow the character. A handed-out
   * pre-order piece is judged at its own level when it has one, as boost_Effectiveness counts it.
   *
   * @param boost The piece.
   * @param ioLevel Its IO level when it has one; else the lowest level it is made at.
   * @return Null when usable, else a short reason.
   */
  private levelRefusal(boost: Power, ioLevel: number | undefined): string | null {
    const last = this.lastLevel();
    const [minSlot, maxSlot] = boost.slot ?? [-3, MAX_LEVEL];
    const level = boost.bie && !boost.bup ? (ioLevel ?? enhLevelRange(this.gd, boost)?.[0]) : undefined;
    const from = level === undefined ? minSlot : Math.max(minSlot, level - levelsAbove(this.gd));
    if (last < from) return `Usable from level ${from + 1}`;
    if (last > maxSlot) return `Usable up to level ${maxSlot + 1}`;
    return null;
  }

  /** @return Pieces slotted in the build by short name (lower case) and the context their requirements read. */
  private slotted(): { counts: Map<string, number>; ctx: EvalContext } {
    if (this.slottedCache) return this.slottedCache;
    const last = this.build.endLevel ?? MAX_LEVEL;
    const counts = new Map<string, number>();
    for (const entry of this.entries()) {
      if (entry.level > last) continue;
      for (const slot of entry.slots) {
        const boost = slot.enh && slot.level <= last ? this.gd.powerById.get(slot.enh.boost) : undefined;
        if (!boost) continue;
        const k = lowerShortName(boost);
        counts.set(k, (counts.get(k) ?? 0) + 1);
      }
    }
    this.slottedCache = { counts, ctx: this.ctx(last, this.ownedAt(last)) };
    return this.slottedCache;
  }

  /**
   * Why the game would refuse a piece in a power's slot as the build stands, if it would.
   *
   * A power holds one of each set piece, any version of it (power_ValidBoostSlotRequired). Then the
   * piece's slot requirements (power_BoostCheckRequires): unique pieces may not already be in the
   * build (`BoostsSlotted>` counts every power), archetype origin pieces need their archetype, and
   * superior and very rare pieces need level 50 (the build's last level: the game checks the
   * character's level when the piece goes in). The slot's current piece is left out of the counts,
   * as it would be replaced. Last, the piece must work at the build's last level (levelRefusal).
   *
   * @param entry The power.
   * @param slot Index into entry.slots.
   * @param boost The piece to test (the slot's own piece to check the build).
   * @param ioLevel The piece's IO level when known (one already slotted); else its lowest.
   * @return Null when allowed, else a short reason.
   */
  slotRefusal(entry: BuildEntry, slot: number, boost: Power, ioLevel?: number): string | null {
    return this.boostRefusal(entry, slot, boost) ?? this.levelRefusal(boost, ioLevel);
  }

  /** @return slotRefusal without the level test: one of each piece per power, and the piece's SlotRequires. */
  private boostRefusal(entry: BuildEntry, slot: number, boost: Power): string | null {
    const gd = this.gd;
    const ref = gd.boostSetOf.get(boost.id);
    const others = entry.slots.filter((s, i) => i !== slot && s.enh).map((s) => gd.power(s.enh!.boost));
    if (
      ref &&
      others.some((o) => {
        const r = gd.boostSetOf.get(o.id);
        return r?.boostSet.id === ref.boostSet.id && r.letter === ref.letter;
      })
    ) {
      return 'Set piece slotted twice';
    }
    if (!boost.slr?.length) return null;
    const { counts, ctx: base } = this.slotted();
    const last = this.lastLevel();
    const current = entry.slots[slot];
    const currentName =
      current?.enh && current.level <= last && entry.level <= last ? lowerShortName(gd.power(current.enh.boost)) : '';
    const inPower = others.map((o) => lowerShortName(o));
    const ctx = withSlotted(base, {
      all: (n) => {
        const k = n.toLowerCase();
        return (counts.get(k) ?? 0) - (k === currentName ? 1 : 0);
      },
      inPower: (n) => inPower.filter((x) => x === n.toLowerCase()).length,
    });
    if (evalRequirement(boost.slr, ctx)) return null;

    // which part failed: the same test with nothing else slotted, then also at level 50
    const alone = withSlotted(ctx, { all: () => 0, inPower: () => 0 });
    if (evalRequirement(boost.slr, alone)) {
      const named = new Set(boost.slr.map((t) => t.toLowerCase()));
      const where = this.entries().find((o) =>
        o.slots.some(
          (other, i) =>
            (o.key !== entry.key || i !== slot) && !!other.enh && named.has(lowerShortName(gd.power(other.enh.boost))),
        ),
      );
      return where ? `Unique, also slotted in ${where.power.dn}` : 'Unique piece';
    }
    if (
      evalRequirement(
        boost.slr,
        withProps(alone, (n) => (n === 'level' ? MAX_LEVEL + 1 : undefined)),
      )
    )
      return 'Needs level 50';
    const classNames = boost.slr.filter((t) => /^Class_/i.test(t)).map((t) => gd.atNamed(t)?.dn ?? t);
    return classNames.length ? `Only for ${classNames.join(' or ')}` : 'Not slottable by this character';
  }
}

/** What a requirement expression can read about a character besides its powers and sets. */
export interface CharacterTraits {
  origin?: number; // origin id (unset on New Build before one is chosen)
  alignment?: Build['alignment']; // unset reads as Hero
}

/**
 * The engine's answers to a requirement expression's questions about a character: the powers and
 * sets it owns, and its archetype, origin, alignment and level. BuildRules and New Build's pair
 * test both use it, so they read the data alike.
 *
 * @param gd Game data.
 * @param at The archetype.
 * @param who Its origin and alignment.
 * @param level 0-based level.
 * @param owned Power ids owned.
 * @param ownedSets PowerSet ids owned.
 * @return The context.
 */
function characterContext(
  gd: GameData,
  at: Archetype,
  who: CharacterTraits,
  level: number,
  owned: Set<number>,
  ownedSets: Set<number>,
): EvalContext {
  const originData = gd.core.origins.find((o) => o.id === who.origin);
  const alignmentName = toAlignment(who.alignment).toLowerCase();
  const self: EvalContext = {
    ownsPower: (name) => {
      const power = gd.powerNamed(name);
      return !!power && owned.has(power.id);
    },
    hasBadge: (name) => PLANNED_BADGES.has(name.toLowerCase()),
    ownsSet: (name) => {
      const powerSet = gd.powerSetNamed(name);
      return !!powerSet && ownedSets.has(powerSet.id);
    },
    ownedPowerCount: (name) => {
      const lowerName = name.toLowerCase();
      const power = gd.powerByName.get(lowerName);
      if (power) return owned.has(power.id) ? 1 : 0;
      let count = 0;
      for (const pid of owned) {
        const ref = gd.setOfPower.get(pid);
        if (!ref) continue;
        const category = (gd.categoryOfSet.get(ref.powerSet.id) ?? '').toLowerCase();
        if (category === lowerName || ref.powerSet.n.toLowerCase() === lowerName) count++;
      }
      return count;
    },
    prop: (name) => {
      // engine: anything starting with "arch" or "rank" is the class name ($archtype appears in data)
      if (name.startsWith('arch') || name.startsWith('rank')) return at.n;
      switch (name) {
        case 'class':
          return at.n;
        case 'origin':
          return originData?.n ?? '';
        case 'level':
          return level + 1;
        case 'alignment':
          return alignmentName === 'villain' ? 'villain' : 'hero';
        case 'type':
          return alignmentName === 'villain' ? 'villain' : 'hero';
        case 'subtype':
          return alignmentName === 'praetorian' ? 'paragon' : 'normal';
        default:
          return 0;
      }
    },
  };
  // until someone aims it (the totals at the character, a pet card at a pet), a power lands on a foe
  return aimedAt(self, { type: 'critter', isSource: false });
}

/**
 * Whether a new character of an archetype could start with a set while owning another: the
 * character creator's test for each set it lists.
 *
 * Some sets forbid each other through their powers' BuyRequires (on Homecoming, Shield Defense with
 * Claws, Dual Blades, Katana, Spines, Staff Fighting or Titan Weapons). The creator buys the set
 * chosen in one list before it lists the other, and greys every set the character could then not
 * have (initPowerSetSelector in Game/src/UI/Hybrid/uiPower.c, which asks
 * character_IsAllowedToHavePowerSetHypothetically): its SetBuyRequires fails, or none of its
 * level-1 powers' BuyRequires passes. Only the listed set's own requirements count, so a pair can
 * fail one way only (a set whose powers forbid the other, while the other's don't forbid it).
 *
 * @param gd Game data.
 * @param at The archetype.
 * @param powerSet The set listed.
 * @param other The set chosen in the other list; none tests the set on its own.
 * @param who The character's origin and alignment, when known.
 * @return True when `set` has a level-1 power to pick with both sets (and the inherent ones) owned.
 */
export function setFitsWith(
  gd: GameData,
  at: Archetype,
  powerSet: PowerSet,
  other?: PowerSet,
  who: CharacterTraits = {},
): boolean {
  const owned = new Set([powerSet.id]);
  if (other) owned.add(other.id);
  for (const fullName of INHERENT_SETS) {
    const inherent = gd.powerSetNamed(fullName);
    if (inherent) owned.add(inherent.id);
  }
  // a new character: level 1, no powers bought yet
  const ctx = characterContext(gd, at, who, 0, new Set(), owned);
  // a power level 1 can pick: auto-issued powers come free (as in BuildRules.newSetBlock)
  return (
    evalRequirement(powerSet.sbr, ctx) &&
    powerSet.p.some((pid, i) => {
      const power = gd.powerById.get(pid);
      return !!power && powerSet.av[i] === 0 && !power.auto && evalRequirement(power.br, ctx);
    })
  );
}

/**
 * Whether a set fits on its own but not with another: the other set is what keeps it out
 * (setFitsWith both ways round).
 *
 * @param gd Game data.
 * @param at The archetype.
 * @param powerSet The set listed.
 * @param other The set chosen in the other list.
 * @param who The character's origin and alignment, when known.
 * @return True when `other` is the reason `set` can't start a build.
 */
function setClashes(gd: GameData, at: Archetype, powerSet: PowerSet, other: PowerSet, who?: CharacterTraits): boolean {
  return !setFitsWith(gd, at, powerSet, other, who) && setFitsWith(gd, at, powerSet, undefined, who);
}

/**
 * Whether a new character of an archetype can start with this primary and secondary: each fits
 * with the other (setFitsWith), so level 1's two picks can be made.
 *
 * @param gd Game data.
 * @param at The archetype.
 * @param primary The primary.
 * @param secondary The secondary.
 * @param who The character's origin and alignment, when known.
 * @return True when the pair goes together.
 */
export function setsGoTogether(
  gd: GameData,
  at: Archetype,
  primary: PowerSet,
  secondary: PowerSet,
  who?: CharacterTraits,
): boolean {
  return setFitsWith(gd, at, primary, secondary, who) && setFitsWith(gd, at, secondary, primary, who);
}

/**
 * What stops a primary and secondary from starting a build because of each other, naming the set
 * New Build greys: the secondary when it clashes with the primary, else the primary
 * (startingLocks).
 *
 * A set that can't start a build on its own (a staff-only set, hidden by its powers' BuyRequires) is
 * no clash: it fits with nothing, so the other set isn't to blame.
 *
 * @param gd Game data.
 * @param at The archetype.
 * @param primary The primary.
 * @param secondary The secondary.
 * @param who The character's origin and alignment, when known.
 * @return "<set> can't be taken with <other set>", or null when neither set keeps the other out.
 */
export function pairProblem(
  gd: GameData,
  at: Archetype,
  primary: PowerSet,
  secondary: PowerSet,
  who?: CharacterTraits,
): string | null {
  if (setClashes(gd, at, secondary, primary, who)) return `${secondary.dn} can't be taken with ${primary.dn}`;
  if (setClashes(gd, at, primary, secondary, who)) return `${primary.dn} can't be taken with ${secondary.dn}`;
  return null;
}

/**
 * pairProblem for a build's own primary and secondary: a build from before New Build greyed such
 * pairs (an older link, a saved build, an import) can hold one.
 *
 * @param gd The build's game data.
 * @param build The build.
 * @return What is wrong, or null when its sets go together (or aren't in this data).
 */
export function buildPairProblem(gd: GameData, build: Build): string | null {
  const at = gd.archetypeById.get(build.at);
  const primary = gd.setById.get(build.primary);
  const secondary = gd.setById.get(build.secondary);
  return at && primary && secondary ? pairProblem(gd, at, primary, secondary, build) : null;
}

/**
 * The sets New Build greys, and why: each offered primary or secondary that clashes with the set
 * chosen in the other list (fits on its own, but not with that set).
 *
 * A chosen set that is greyed itself (an older build's pair, or a pair that clashes one way only)
 * counts as none chosen, as a greyed set does in the game, so it greys nothing in the other list.
 * When both clash, the primary keeps its place and the secondary is the one greyed.
 *
 * @param gd Game data.
 * @param at The archetype.
 * @param primaries The primaries offered (startingSets).
 * @param secondaries The secondaries offered.
 * @param primary The chosen primary, if any.
 * @param secondary The chosen secondary, if any.
 * @param who The character's origin and alignment, when known.
 * @return Map of greyed set id to the reason ("Can't be taken with <set>").
 */
export function startingLocks(
  gd: GameData,
  at: Archetype,
  primaries: PowerSet[],
  secondaries: PowerSet[],
  primary?: PowerSet,
  secondary?: PowerSet,
  who?: CharacterTraits,
): Map<number, string> {
  const secOff = !!(primary && secondary && setClashes(gd, at, secondary, primary, who));
  const priOff = !!(primary && secondary && !secOff && setClashes(gd, at, primary, secondary, who));
  const out = new Map<number, string>();
  if (primary && !priOff)
    for (const powerSet of secondaries)
      if (setClashes(gd, at, powerSet, primary, who)) out.set(powerSet.id, `Can't be taken with ${primary.dn}`);
  if (secondary && !secOff)
    for (const powerSet of primaries)
      if (setClashes(gd, at, powerSet, secondary, who)) out.set(powerSet.id, `Can't be taken with ${secondary.dn}`);
  return out;
}

export { GameData };
