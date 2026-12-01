/**
 * The power info's names of power types, target types and attributes, and the attribute offsets it
 * reads (from the game data, with the client's own as a fallback).
 */
import type { GameData } from '../../data/gamedata.ts';

export const POWER_TYPE: Record<string, string> = {
  Click: 'Click',
  Auto: 'Auto',
  Toggle: 'Toggle',
  Inspiration: 'Inspiration',
  Boost: 'Enhancement',
  GlobalBoost: 'Global Enhancement',
};

export const TARGET_TYPE: Record<string, string> = {
  None: 'None',
  Caster: 'Self',
  Player: 'Target Player',
  PlayerHero: 'Target Hero Player',
  PlayerVillain: 'Target Villain Player',
  DeadPlayer: 'Target Incapacitated Player',
  DeadPlayerFriend: 'Target Incapacitated Friendly Player',
  DeadPlayerFoe: 'Target Incapacitated Enemy Player',
  Villain: 'Target Villain',
  DeadVillain: 'Target Incapacitated Villain',
  NPC: 'Target NPC',
  DeadOrAliveFriend: 'Friendlies',
  DeadFriend: 'Incapacitated Friendlies',
  Friend: 'Friendlies',
  DeadOrAliveFoe: 'Enemies',
  DeadFoe: 'Incapacitated Enemies',
  Foe: 'Enemies',
  Location: 'Location',
  Teleport: 'Location',
  Position: 'Position',
  Teammate: 'Teammates',
  DeadOrAliveTeammate: 'Teammates',
  DeadTeammate: 'Incapacitated Teammates',
  Leaguemate: 'Leaguemates',
  DeadOrAliveLeaguemate: 'Leaguemates',
  DeadLeaguemate: 'Incapacitated Leaguemates',
  DeadOrAliveMyPet: 'Pet',
  MyPet: 'Pet',
  DeadMyPet: 'Incapacitated Pets',
  Any: 'Any',
  DeadOrAliveAny: 'Any',
  LiterallyAnything: 'Any',
  MyOwner: 'Owner',
  MyCreator: 'Creator',
  MyCreation: 'Creator',
  DeadMyCreation: 'Incapacitated Creator',
  DeadOrAliveMyCreation: 'Creation',
};

const DAMAGE_NAMES = [
  'smashing damage',
  'lethal damage',
  'fire damage',
  'cold damage',
  'energy damage',
  'negative energy damage',
  'psionic damage',
  'healing',
  'special damage',
  'toxic damage',
];

// Homecoming's attack-type list reads "AoE defense, smashing defense".
const DEFENSE_NAMES = [
  'ranged',
  'melee',
  'AoE',
  'smashing',
  'lethal',
  'fire',
  'cold',
  'energy',
  'negative energy',
  'psionic',
];

const ATTRIB_NAMES: Record<string, string> = {
  Rage: 'rage',
  ToHit: 'to hit',
  HitPoints: 'hit points',
  Absorb: 'absorption',
  Endurance: 'endurance',
  Defense: 'defense',
  SpeedRunning: 'run speed',
  SpeedFlying: 'fly speed',
  SpeedSwimming: 'swim speed',
  SpeedJumping: 'jump speed',
  JumpHeight: 'jump height',
  StealthRadius: 'stealth radius',
  StealthRadiusPlayer: 'stealth radius',
  PerceptionRadius: 'perception radius',
  Regeneration: 'regeneration rate',
  Recovery: 'recovery rate',
  ThreatLevel: 'threat level',
  Taunt: 'taunt',
  Placate: 'placate',
  Confused: 'confuse',
  Afraid: 'fear',
  Terrorized: 'terrorize',
  Held: 'hold',
  Immobilized: 'immobilize',
  Stunned: 'stun',
  Sleep: 'sleep',
  Fly: 'fly',
  Jumppack: 'jumppack',
  Teleport: 'teleport',
  Untouchable: 'untouchable',
  Intangible: 'intangible',
  OnlyAffectsSelf: 'only affect self',
  Knockup: 'knockup',
  Knock: 'knockback',
  Repel: 'repel',
  Accuracy: 'accuracy',
  Range: 'range',
  RechargeTime: 'recharge',
  EnduranceDiscount: 'Endurance Cost',
};

// ---- attribute offsets -------------------------------------------------------------------------

const ATTRIB_FALLBACK: Record<string, number> = {
  HitPoints: 80,
  Defense: 184,
  DefenseType00: 104,
  Regeneration: 232,
  Recovery: 236,
  PerceptionRadius: 228,
  Confused: 256,
  OnlyAffectsSelf: 304,
  Fly: 284,
  Knockup: 324,
  Repel: 332,
  Accuracy: 336,
  Range: 348,
  RechargeTime: 360,
  InterruptTime: 364,
  EnduranceDiscount: 368,
  Translucency: 468,
  DropToggles: 480,
  MovementControl: 208,
  MovementFriction: 212,
  NullBool: 320,
  StealthRadius: 220,
  StealthRadiusPlayer: 224,
  Endurance: 88,
  ToHit: 100,
};

/** Attribute offsets by attribute name. */
export interface Offsets {
  [k: string]: number;
}

/** @return The attribute offsets from the game data, falling back to ATTRIB_FALLBACK for a name it lacks. */
export function offsets(gd: GameData): Offsets {
  const o: Offsets = {};
  for (const [k, value] of Object.entries(ATTRIB_FALLBACK)) o[k] = gd.attribByName.get(k) ?? value;
  return o;
}

/** The aspect of a mod: current, maximum, strength, resistance or absolute. */
export type AType = 'Cur' | 'Max' | 'Str' | 'Res' | 'Abs';

export const ASPECT: Record<string, AType> = {
  Current: 'Cur',
  Maximum: 'Max',
  Strength: 'Str',
  Resistance: 'Res',
  Absolute: 'Abs',
};

/**
 * An attribute's name as the power info writes it: the client's own ("Attr" + its field name, from
 * the version's info file: "knock", "defense debuff") when the file has it, else the planner's.
 *
 * @param gd Game data.
 * @param O The attribute offsets.
 * @param offset The attribute's offset.
 * @return The name (a typed defense's with " defense"), or null for one the planner can't name.
 */
export function attribNameAt(gd: GameData, O: Offsets, offset: number): string | null {
  const client = gd.info?.attr[String(offset)];
  if (client) return client;
  if (offset >= 0 && offset < 80) {
    const name = DAMAGE_NAMES[offset / 4];
    if (name) return name;
    const displayName = gd.core.attribNames.Damage[offset / 4]?.dn;
    return displayName
      ? /unique/i.test(displayName)
        ? 'unique'
        : `${displayName.replace(/_/g, ' ').toLowerCase()} damage`
      : null;
  }
  const d0 = O['DefenseType00'] ?? 104;
  if (offset >= d0 && offset < d0 + 80) {
    const i = (offset - d0) / 4;
    const displayName = DEFENSE_NAMES[i] ?? gd.core.attribNames.Defense[i]?.dn.replace(/_/g, ' ').toLowerCase();
    return `${displayName || 'unique'} defense`;
  }
  const raw = gd.attribName.get(offset);
  if (!raw) return null;
  const known = ATTRIB_NAMES[raw];
  if (known) return known;
  return raw.replace(/([a-z])([A-Z0-9])/g, '$1 $2').toLowerCase();
}
