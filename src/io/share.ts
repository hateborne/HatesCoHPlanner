/**
 * Share-URL format: the whole build bit-packed with the pipeline's stable IDs, deflated and
 * base64url-encoded (zlib deflate) into `#b=...`. No server involved.
 *
 * Layout (v1): u8 version, varint at, origin, alignment, primary, secondary, name, exemplar+1,
 * varint pickCount, picks, varint grantedCount, granted; each pick/grant: varint power (0 empty),
 * u8 on (0 default, 1 on, 2 off), varint slotCount, slots: u8 level, enh.
 * enh: varint boost (0 none), u8 flags (1 ioLevel, 2 rel, 4 boosters), then the flagged values.
 * Optional trailer: varint endLevel+1 (0: planned to 50), then the game version id as a string,
 * then varint respecTo+1 (0: a leveling build), then, only for a build with a pet power switched
 * in the pet pane, varint petCount and per switch the pet power's full name as a string and u8 on
 * (1 on, 2 off).
 * Links made before the trailer end after the granted list or after endLevel; they open with
 * LEGACY_GAME_VERSION (the only data that existed then). A link without pet switches ends after
 * respecTo, as every link made before them does.
 * The code carries no game server: the link's address does (/HatesCoHPlanner/Homecoming/#b=...),
 * and a code with none in front of it is Homecoming's (serverInLink, serverFromPath).
 */
import { defaultServer, serverById, serverHref, serverOf } from '../data/servers.ts';
import { LEGACY_GAME_VERSION } from '../data/versions.ts';
import { MIN_REL_LEVEL, toAlignment, type Build, type Slot } from '../engine/build.ts';
import { ByteReader, ByteWriter, fromBase64Url, streamBytes, toBase64Url } from './binary.ts';
import { ImportProblem } from './importproblem.ts';
import { IMPORT_LIMITS } from './limits.ts';

const VERSION = 1;

// counts no real build comes near: a link past them is damaged, refused before it can grow huge arrays
const LIMITS = IMPORT_LIMITS.link;

/**
 * Read a count from the link, refusing one past `max`.
 *
 * @param r The reader.
 * @param max The largest count a real build could have.
 * @return The count.
 * @raise RangeError when it is larger (decodeShare reports it as a damaged link).
 */
function count(r: ByteReader, max: number): number {
  const value = r.varint();
  if (value > max) throw new RangeError(`count ${value} past ${max}`);
  return value;
}

/**
 * Write a power's slots into a share code: each slot's level and its enhancement, if any.
 *
 * The layout is the one in this file's header; an old link must keep decoding, so it only grows by
 * optional trailing fields.
 *
 * @param w The writer.
 * @param slots The power's slots.
 */
function writeSlots(w: ByteWriter, slots: Slot[]): void {
  w.varint(slots.length);
  for (const slot of slots) {
    w.u8(slot.level);
    const enh = slot.enh;
    w.varint(enh ? enh.boost : 0);
    if (!enh) continue;
    const flags = (enh.ioLevel !== undefined ? 1 : 0) | (enh.rel ? 2 : 0) | (enh.boosters ? 4 : 0);
    w.u8(flags);
    if (flags & 1) w.u8(enh.ioLevel!);
    // one byte offset by 8: a lower (outleveled) level is kept at MIN_REL_LEVEL, never wrapped
    if (flags & 2) w.u8(Math.max(MIN_REL_LEVEL, enh.rel!) + 8);
    if (flags & 4) w.u8(enh.boosters!);
  }
}

/**
 * Read a power's slots from a share code (the inverse of writeSlots).
 *
 * @param r The reader.
 * @return The slots.
 * @raise RangeError when the slot count is past what a real build has.
 */
function readSlots(r: ByteReader): Slot[] {
  const slotCount = count(r, LIMITS.slots);
  const out: Slot[] = [];
  for (let i = 0; i < slotCount; i++) {
    const level = r.u8();
    const boost = r.varint();
    if (!boost) {
      out.push({ level });
      continue;
    }
    const flags = r.u8();
    const enh: Slot['enh'] = { boost };
    if (flags & 1) enh.ioLevel = r.u8();
    if (flags & 2) enh.rel = r.u8() - 8;
    if (flags & 4) enh.boosters = r.u8();
    out.push({ level, enh });
  }
  return out;
}

// v1 alignment codes, kept from before Vigilante / Rogue / Loyalist / Resistance were folded in
const SHARE_ALIGNMENTS = ['Hero', 'Vigilante', 'Villain', 'Rogue', 'Praetorian', 'Resistance'];

// a power's on/off switch as its code byte: 0 default (undefined), 1 on, 2 off
const onCode = (on: boolean | undefined) => (on === undefined ? 0 : on ? 1 : 2);
// a code byte back to the switch (the inverse of onCode)
const onValue = (c: number) => (c === 0 ? undefined : c === 1);

/** Encode a build as the share fragment payload (without '#b='). */
export async function encodeShare(build: Build): Promise<string> {
  const w = new ByteWriter();
  w.u8(VERSION);
  w.varint(build.at);
  w.varint(build.origin);
  w.varint(Math.max(0, SHARE_ALIGNMENTS.indexOf(build.alignment)));
  w.varint(build.primary);
  w.varint(build.secondary);
  w.netString(build.name);
  w.varint(build.exemplar === undefined ? 0 : build.exemplar + 1);
  w.varint(build.picks.length);
  for (const pick of build.picks) {
    w.varint(pick ? pick.power : 0);
    if (!pick) continue;
    w.u8(pick.level);
    w.u8(onCode(pick.on));
    writeSlots(w, pick.slots);
  }
  const grants = Object.entries(build.granted).filter(
    ([, granted]) => granted.slots.length || granted.on !== undefined,
  );
  w.varint(grants.length);
  for (const [pid, granted] of grants) {
    w.varint(Number(pid));
    w.u8(onCode(granted.on));
    writeSlots(w, granted.slots);
  }
  w.varint(build.endLevel === undefined ? 0 : build.endLevel + 1);
  w.netString(build.dataVersion);
  w.varint(build.respecTo === undefined ? 0 : build.respecTo + 1);
  // written only when there are any, so every other build's link stays as it was
  const pets = Object.entries(build.petOn ?? {});
  if (pets.length) {
    w.varint(pets.length);
    for (const [name, on] of pets) {
      w.netString(name);
      w.u8(onCode(on));
    }
  }
  return toBase64Url(await streamBytes(w.done(), 'deflate', true));
}

/**
 * Decode a share payload back into a build; dataVersion is the game version the link carries.
 *
 * @param shareCode The code after '#b='.
 * @return The build, not yet checked against its game data (checkBuild).
 * @raise ImportProblem when the link is damaged, cut short, or from a newer planner.
 */
export async function decodeShare(shareCode: string): Promise<Build> {
  try {
    return await readShare(shareCode);
  } catch (e) {
    if (e instanceof ImportProblem) throw e;
    // bad Base64, a stream that won't inflate (or inflates past IMPORT_LIMITS.inflated), bytes that run out
    // or counts no build has: all a damaged link
    throw new ImportProblem(
      'the share link is damaged or cut short',
      'Copy the whole link again (it ends with the long code after #b=) and paste it.',
    );
  }
}

/**
 * Inflate and read a share code field by field, without catching anything: decodeShare turns what
 * this throws into a plain-words problem.
 *
 * Links made before the optional trailer (end level, game version, respec level, pet switches)
 * simply end early, and read as LEGACY_GAME_VERSION and no extras.
 *
 * @param shareCode The code after '#b='.
 * @return The build, not yet checked against its game data (checkBuild).
 * @raise ImportProblem when the code is from a newer planner.
 * @raise Error (any) when the code is too long, will not inflate, runs out or holds absurd counts.
 */
async function readShare(shareCode: string): Promise<Build> {
  if (shareCode.length > LIMITS.payload) throw new RangeError(`link ${shareCode.length} characters long`);
  const r = new ByteReader(await streamBytes(fromBase64Url(shareCode), 'deflate', false));
  const formatVersion = r.u8();
  if (formatVersion !== VERSION)
    throw new ImportProblem(
      'the share link was made by a newer version of the planner',
      'Reload the page to get the newest version, then try again.',
    );
  const atId = r.varint();
  const originId = r.varint();
  const alignment = toAlignment(SHARE_ALIGNMENTS[r.varint()]);
  const primary = r.varint();
  const secondary = r.varint();
  const name = r.netString();
  const ex = r.varint();
  const pickCount = count(r, LIMITS.picks);
  const picks: Build['picks'] = [];
  for (let i = 0; i < pickCount; i++) {
    const powerId = r.varint();
    if (!powerId) {
      picks.push(null);
      continue;
    }
    const level = r.u8();
    const on = onValue(r.u8());
    picks.push({ power: powerId, level, on, slots: readSlots(r) });
  }
  const granted: Build['granted'] = {};
  const g = count(r, LIMITS.granted);
  for (let i = 0; i < g; i++) {
    const pid = r.varint();
    const on = onValue(r.u8());
    granted[pid] = { on, slots: readSlots(r) };
  }
  const end = r.left > 0 ? r.varint() : 0;
  const dataVersion = r.left > 0 ? r.netString() : LEGACY_GAME_VERSION;
  const rs = r.left > 0 ? r.varint() : 0;
  // no prototype: a name from the link is only ever a key (checkBuild keeps the well-formed ones)
  const petOn = Object.create(null) as Record<string, boolean>;
  const pc = r.left > 0 ? count(r, LIMITS.petSwitches) : 0;
  for (let i = 0; i < pc; i++) {
    const len = r.varint();
    if (len > LIMITS.petName) throw new RangeError(`pet power name ${len} bytes long`);
    const pet = new TextDecoder().decode(r.bytes(len));
    const on = onValue(r.u8());
    if (on !== undefined) petOn[pet] = on;
  }
  return {
    v: 1,
    dataVersion,
    name,
    at: atId,
    origin: originId,
    alignment,
    primary,
    secondary,
    picks,
    granted,
    exemplar: ex ? ex - 1 : undefined,
    endLevel: end ? end - 1 : undefined,
    ...(rs ? { respecTo: rs - 1 } : {}),
    ...(Object.keys(petOn).length ? { petOn } : {}),
  };
}

/** @return The full share link for a build, on its server's address. */
export async function shareLink(build: Build): Promise<string> {
  const server = serverById(serverOf(build)) ?? defaultServer();
  return `${location.origin}${serverHref(server, import.meta.env.BASE_URL)}#b=${await encodeShare(build)}`;
}
