/**
 * Shapes of the JSON written by pipeline/export.py (public/data/<version>/*.json).
 * Short keys keep the payload small; absent optional keys mean the game default.
 */

/** One AttribMod: an attribute change applied by an effect. */
export interface AttribMod {
  a: number[]; // attribute byte offsets (see Core.attribs)
  asp: string; // Current | Maximum | Strength | Resistance | Absolute
  t: string; // Magnitude | Duration | Constant | Expression | SkillMagnitude
  tg: string; // Caster | Affected | Focus | ...
  tbl: string; // class mod table name
  sc: number; // scale
  app?: string; // application type when not OnTick
  dur?: number;
  mag?: number;
  del?: number;
  per?: number;
  tc?: number; // tick chance
  stk?: string; // stack type when not Stack
  stkL?: number;
  stkK?: number;
  dx?: string[]; // duration expression
  mx?: string[]; // magnitude expression
  dreq?: string[];
  sup?: unknown;
  fl?: string[]; // flag names (IgnoreStrength, Boost, BoostIgnoreDiminishing, ...)
  bma?: number;
  pw?: number[]; // power ids for grant/revoke/execute mods
  pwn?: string[]; // a pseudo-pet's power's grants, by full name (the pets file allocates no ids)
}

/** An effect group: chance, requirements and its mods. */
export interface Effect {
  ch?: number;
  ppm?: number;
  del?: number;
  req?: string[];
  tag?: string[];
  fl?: string[]; // PVEOnly | PVPOnly | ...
  ef?: number;
  m?: AttribMod[];
  sub?: Effect[];
}

/** A power (also used for enhancements, type "Boost", and set-bonus powers). */
export interface Power {
  id: number;
  n: string; // full name Category.Set.Power
  dn: string;
  sh: string;
  lh: string;
  icon: string;
  type: string; // Click | Auto | Toggle | Boost | Inspiration | GlobalBoost
  tgt: string;
  ea?: string[]; // entities affected when different from tgt (Caster, Teammate, Foe, ...)
  auto?: number;
  free?: number;
  na?: number;
  acc?: number; // default 1
  rech?: number;
  end?: number;
  rng?: number;
  rng2?: number;
  cast?: number;
  ap?: number;
  rad?: number;
  arc?: number;
  maxT?: number;
  intr?: number;
  ign?: number;
  proc?: number;
  flb?: number;
  maxB?: number;
  sm?: number; // 0 = hidden from Manage
  si?: number;
  ilb?: number;
  area?: string;
  br?: string[];
  actr?: string[];
  slr?: string[];
  ba?: number[]; // BoostsAllowed: <5 origin index, >=5 boost type (attribNames.Boost[v-5])
  gm?: string[];
  atk?: number[];
  rg?: string[];
  modr?: number[];
  modd?: number[];
  slot?: [number, number]; // min/max character level (0-based) this enhancement may be slotted
  maxBL?: number;
  redir?: { p: number; req: string[] }[];
  // a pet's power (real pets file): it lasts this long once the pet has it (Materialization's spawn
  // shield)
  life?: number;
  eff?: Effect[];
  act?: Effect[];
  // enhancement-only
  bf?: [string, string];
  pog?: string;
  bb?: number; // boostable (accepts boosters)
  bup?: number; // uses player level (attuned)
  bie?: number; // ignores level effectiveness (IOs)
  bac?: number;
  bll?: number;
  bhl?: number;
  bcc?: number; // catalyst conversion target id
  bcm?: number; // BoostCombinable (TO/DO/SO style); IOs and set pieces can't be combined
  ntr?: number; // not tradeable
  bab?: number; // account bound
  cat?: string; // the enhancement's category line (its Boosts.* set's short help: "Invention", ...)
}

/** A power set (primary, secondary, pool, epic and so on): its powers in display order and when each opens. */
export interface PowerSet {
  id: number;
  n: string;
  dn: string;
  sh: string;
  lh: string;
  icon: string;
  p: number[]; // power ids in display order
  av: number[]; // 0-based level available per power; -1 = granted with the set
  sbr?: string[];
  sbrt?: string; // the game's message when SetBuyRequires fails
  sr?: string[];
  spr?: string[];
  spa?: number; // SpecializeAt (0-based)
  sm?: number;
}

/** An archetype: its power categories and its attribute tables (base values, minimums, caps, mod table index). */
export interface Archetype {
  id: number;
  n: string; // Class_Blaster
  dn: string;
  sh: string;
  lh: string;
  icon: string;
  cats: { pri: string; sec: string; pool: string; epic: string; inherent: string };
  base: Record<string, number | number[]>;
  min: Record<string, number | number[]>;
  strMin: Record<string, number | number[]>;
  resMin: Record<string, number | number[]>;
  max: Record<string, number | number[]>;
  maxMax: Record<string, number | number[]>;
  strMax: Record<string, number | number[]>;
  resMax: Record<string, number | number[]>;
  mod: Record<string, number>; // lower-cased table name -> index into Core.modTables
}

/** A character origin, with the names and icon the screens show. */
export interface Origin {
  id: number;
  n: string;
  dn: string;
  sh: string;
  lh: string;
  icon: string;
}

/** One name in one of the core's name lists (Core.attribNames): its full name, display name and icon. */
export interface NamedEntry {
  n: string;
  dn: string;
  icon: string;
}

/**
 * One set of diminishing-returns (ED) curves: the enhancement types it applies to (`boost`) and,
 * per group of attributes (`a`), the curve's start and slope steps. The `default` one is the fallback.
 */
export interface DimReturnSet {
  default: number;
  boost: number[];
  sets: { default: number; a: number[]; ret: { start: number; h: number }[] }[];
}

/**
 * A game version's core file (core.json): what is shared by every power set and power of the
 * version, such as the archetypes, origins, attribute names, level schedules, diminishing-returns
 * curves and the version's manifest.
 */
export interface Core {
  archetypes: Archetype[];
  modTables: number[][];
  origins: Origin[];
  attribs: Record<string, { name: string; aliases: string[]; kind: string }>;
  attribNames: {
    Damage: NamedEntry[];
    Defense: NamedEntry[];
    Boost: NamedEntry[];
    Elusivity: NamedEntry[];
    Group: NamedEntry[];
    Mode?: NamedEntry[]; // power modes: SetMode's magnitude indexes this list
  };
  categories: Record<string, number[]>;
  schedule: { power: number[]; slot: number[]; pool: number[]; epic: number[]; freeSlots: number[] };
  dimReturns: DimReturnSet[];
  boostEffect: { above: number[]; below: number[]; boosters: number[] };
  exemplar: { Limits: number[]; Weights: number[]; PreClamp: number[]; PostClamp: number[] };
  manifest: {
    dataVersion: string; // the game version id (its folder under public/data/)
    hash?: string; // content hash of this version's data files
    generated: string;
    counts: Record<string, number>;
    // an approximate version (pipeline/overlay.py): its base version, the patch it stands for and
    // the Mids database its power levels came from
    approximate?: { base: string; patch: string; midsDb: string; from: string };
    framesFrom?: string; // the version whose enhancement frames it borrowed (its client had none)
  };
}

/**
 * A pseudo-pet one EntCreate mod creates, as the client's power info totals its damage
 * (getTotalDamage's pet branch; see Exporter.build_pets). Only pets whose every power is Auto are
 * listed, as only those count.
 */
export interface PetCreation {
  p: string[]; // the pet's powers (keys of PetsFile.powers), in the order the client lists them
  def?: number; // how many of them (the first) come from its villain def; the rest are the mod's own
  dur?: number; // the mod's Duration: each pet power counts max(1, floor(dur / its ap) + PetsFile.plus) times
  boosts?: number; // 1: CopyBoosts, the pet's damage takes the caster's enhancements
  mods?: number; // 1: CopyCreatorMods (its mod's or its villain def's), the pet takes the caster's strength buffs
  pseudo?: number; // 1: PseudoPet, the pet runs with its caster's class
  cls?: string; // otherwise the class it runs with (the mod's Class, else its villain def's)
  // 1: the client lists none of its effects (Homecoming's, for a mod under a HideFromInfo group);
  // its damage counts
  hid?: number;
}

/** A pet's power: what its damage total needs. */
export interface PetPower {
  type: string; // Click | Auto | Toggle | ...
  ap?: number; // ActivatePeriod
  eff?: Effect[];
  act?: Effect[];
}

/**
 * One game version's pseudo-pets (<server data>/pets/<version>.json), kept beside the version's
 * folder so a published folder never changes. Optional: without it powers show no pet damage.
 */
export interface PetsFile {
  plus?: number; // the server's client counts each pet power max(1, floor(dur / ap) + plus) times (Thunderspy's 1)
  pets: Record<string, PetCreation[]>; // creating power (full name) -> the pets its EntCreate mods make
  powers: Record<string, PetPower>; // pet powers by full name, and the powers they execute
  names?: Record<string, string>; // display names of what pet powers grant that the version's own data lacks
  // per power, the executions its PvP-only groups hold (the export drops those groups; the client's
  // damage total counts every execution): what each runs, and 1 when it copies boosts
  exec?: Record<string, { p: string[]; boosts?: number }[]>;
  classes: Record<string, Record<string, number>>; // class -> lower-cased table name -> index into tables
  tables: number[][];
}

/** One EntCreate mod of a power that makes a real pet (HenchmenFile.makes), in the client's template order. */
export interface PetMake {
  pet: string; // key into HenchmenFile.pets
  req?: string[][]; // the requirements of each group around the mod (Battle Drones' second drone: combatlevel past 5)
  ch?: number; // the chance of its groups all landing (Gang War's extra posse members)
  del?: number; // seconds after the power before it spawns (Hell on Earth: one every 10 s)
  dur?: number; // its lifetime in seconds, for a pet that doesn't stay (none: until dismissed or defeated)
  pseudo?: number; // 1: PseudoPet, it runs with its creator's class
}

/** One kind of real pet: what the client's power info names and runs it with. */
export interface PetKind {
  dn: string; // its name (its villain def's, else the EntCreate mod's own)
  vd?: string; // its villain def (what `<name> target.VillainName>` requirements test)
  grp?: string; // its villain def's group (`group target>`: Supremacy reaches "MastermindPets")
  cls?: string; // the class it runs with (none for a PseudoPet: its creator's)
  p: string[]; // its powers (keys of HenchmenFile.powers), as the client lists them
  def?: number; // how many of them (the first) come from its villain def
}

/**
 * A real pet's class: the attribute tables its stats read and the tables its powers read. The
 * attribute tables are an archetype's (Archetype.base, max, ...) cut to what the totals read; a pet
 * that runs with an archetype's class has none here (the version's core.json has them).
 */
export interface PetClass {
  base?: Record<string, number | number[]>; // attribute -> base value per 0-based level (one number: every level)
  min?: Record<string, number | number[]>; // attribute -> minimum (the speed floors; one not listed is 0)
  max?: Record<string, number | number[]>; // attribute -> maximum (max hit points, endurance, speed caps)
  maxMax?: Record<string, number | number[]>; // attribute -> the cap on the maximum
  strMax?: Record<string, number | number[]>; // DamageTypeNN, RechargeTime -> strength cap
  resMax?: Record<string, number | number[]>; // DamageTypeNN -> resistance cap
  mod: Record<string, number>; // lower-cased table name -> index into HenchmenFile.tables
}

/**
 * One game version's real pets (<server data>/henchmen/<version>.json): the pets with powers of
 * their own (Mastermind henchmen, Phantom Army, a patron pool's summon) that the Pets and Minions
 * cards show. Kept beside the version's folder, so a published folder never changes, and fetched
 * only for a build with a power that makes a pet. Optional: without it the cards don't show.
 */
export interface HenchmenFile {
  plus?: number; // the server's client's extra pseudo-pet activation (as PetsFile.plus)
  makes: Record<string, PetMake[]>; // power full name -> the real pets its EntCreate mods make
  pets: Record<string, PetKind>;
  powers: Record<string, Power>; // the pets' powers by full name (id -1: no build names them), and what they execute
  pseudo?: Record<string, PetCreation[]>; // pseudo-pets the pets' powers make, as PetsFile.pets
  // power full name -> its mods that stack once whoever casts them (two Protector Bots' Force
  // Shields), by place: its eff groups then its act groups, each group's mods before its sub-groups
  collective?: Record<string, number[]>;
  classes: Record<string, PetClass>;
  tables: number[][];
}

/**
 * One effect group's place in a version's info file: its mods' own notes and its sub-groups', laid
 * out as the power's groups are (null: neither it nor a group in it has a note).
 */
export type InfoNode = { m?: (string | null)[]; s?: InfoNode[] } | null;

/**
 * One game version's power-info extras (<server data>/info/<version>.json): what the client's power
 * info reads from fields the version's own files don't carry. Kept beside the version's folder, like
 * the pets file, so a published folder never changes. Optional: without it the power info shows no
 * effect notes, every grant line and the planner's own wording.
 */
export interface InfoFile {
  // per power full name (the version's own and its pets file's), each mod's own note
  // (Messages.DisplayInfo: "Within 20ft radius", "Main Target Only"), laid out as its eff (e) and
  // act (a) groups; on a power in `groups`, as those groups
  notes: Record<string, { e?: InfoNode[]; a?: InfoNode[] }>;
  hiddenGrants: string[]; // granted powers (full names) whose grant the client lists no line for (ShowInInventory 0)
  aggro: Record<string, string>; // power full name -> the "Aggro Type" row's text (AIReport)
  attr: Record<string, string>; // attribute offset -> its name as the client writes it ("knock", "to&nbsp;hit")
  text: Record<string, string>; // the client's texts for the planner's own notes (Unresistable, ...)
  // per power full name, its groups as the client lists them where the version's file differs
  // (Thunderspy's client lists PvP-only groups); granted powers by name (pwn)
  groups?: Record<string, { eff?: Effect[]; act?: Effect[] }>;
}

/**
 * One bonus of an enhancement set: active when the number of different pieces slotted in a power
 * is from `min` to `max`, and when its requirement (`req`) holds. Grants the powers in `auto`.
 */
export interface BoostSetBonus {
  min: number;
  max: number;
  auto: number[];
  req?: string[];
  bp?: number;
  txt?: string;
}

/** An enhancement set: its pieces (per piece letter), the powers that accept it and its bonuses. */
export interface BoostSet {
  id: number;
  n: string;
  dn: string;
  grp: string;
  conv: string[];
  minL: number;
  maxL: number;
  slots: number[][]; // per piece letter: [crafted, attuned, ...] boost power ids
  elig: number[]; // power ids that accept this set
  bon: BoostSetBonus[];
}

/** A game version's enhancement file (boosts.json): the enhancements, the bonus powers and the enhancement sets. */
export interface BoostsFile {
  boosts: Power[];
  bonusPowers: Power[];
  sets: BoostSet[];
}
