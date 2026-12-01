/** Mids' data chunks: the Brotli codec, |MBD; and legacy |MxDz; writing, and reading a legacy chunk. */
import type { GameData } from '../../data/gamedata.ts';
import type { Build } from '../../engine/build.ts';
import { ByteReader, ByteWriter, concatBytes, streamBytes, toBase64, TooLarge } from '../binary.ts';
import { ImportProblem, readablePower } from '../importproblem.ts';
import { DAMAGED_CODE, LIMITS } from './checks.ts';
import { exportMbd } from './exportmbd.ts';
import { GRADES, MIDS_ALIGNMENTS, RELATIVE } from './names.ts';
import { setIdFor, Translator } from './translator.ts';
import type { Mbd, MbdEnh, MbdPower, MbdSlot, MidsMap, PlanEntry } from './types.ts';

// ---- share codes ------------------------------------------------------------------------------

/** Mids BreakString(s, 67, bookend = true): "|<67 chars>|" lines joined by "\n". */
function breakString(s: string): string {
  const lines: string[] = [];
  for (let i = 0; i < s.length; i += 67) lines.push(`|${s.slice(i, i + 67)}|`);
  return lines.join('\n');
}

/**
 * The Brotli decoder, loaded on first use (only Mids codes need it).
 *
 * @return The decoder.
 * @raise ImportProblem when it won't load: a page opened before the site was updated asks for a
 *   file the update replaced, and a reload fixes it.
 */
export async function brotli() {
  try {
    const brotliModule = await import('brotli-wasm');
    return await brotliModule.default;
  } catch (e) {
    console.error("the Mids code reader didn't load", e);
    throw new ImportProblem(
      "the planner couldn't load its Mids code reader (the site may have been updated since this page was opened)",
      'Reload the page, then try again.',
    );
  }
}

const BROTLI_STEP = 64 * 1024; // output bytes asked of the decoder per call

/**
 * Brotli-decompress, stopping once the output passes `limit`: Brotli packs gigabytes into a few
 * KB, so a hostile share code must not be decompressed in one go.
 *
 * @param input The compressed bytes.
 * @param limit The most bytes the output may hold.
 * @return The decompressed bytes.
 * @raise TooLarge past `limit`; an Error when the data is damaged or cut short.
 */
export async function brotliDecompress(input: Uint8Array, limit: number): Promise<Uint8Array> {
  const br = await brotli();
  const codes = br.BrotliStreamResultCode;
  const ds = new br.DecompressStream();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let offset = 0;
  try {
    for (;;) {
      const result = ds.decompress(input.subarray(offset), BROTLI_STEP);
      const { buf, code } = result;
      offset += result.input_offset;
      result.free();
      total += buf.length;
      if (total > limit) throw new TooLarge(`decompressed data passed ${limit} bytes`);
      chunks.push(buf);
      if (code === codes.ResultSuccess) return concatBytes(chunks, total);
      if (code === codes.NeedsMoreInput && offset >= input.length) throw new Error('the data ends early');
    }
  } finally {
    ds.free();
  }
}

/** Encode a .mbd object as a Mids "|MBD;" data chunk (Brotli quality 11 + Base64). */
export async function mbdToChunk(mbd: Mbd): Promise<string> {
  const raw = new TextEncoder().encode(JSON.stringify(mbd));
  const br = await brotli();
  const comp = br.compress(raw, { quality: 11 });
  const b64 = toBase64(comp);
  return `|MBD;${raw.length};${comp.length};${b64.length};BASE64;|\r\n${breakString(b64)}`;
}

/** Encode the legacy |MxDz; chunk (zlib + uppercase hex) for older Mids versions. */
export async function buildToMxDz(
  gd: GameData,
  map: MidsMap,
  build: Build,
): Promise<{ text: string; warnings: string[] }> {
  const t = new Translator(gd, map);
  const { mbd, warnings, powers } = exportMbd(gd, map, build);
  const w = new ByteWriter();
  w.bytes(new Uint8Array([77, 120, 68, 12]));
  w.f32(3.2);
  w.bool(false); // qualified names
  w.bool(true); // old sub-power fields
  w.netString(mbd.Class);
  w.netString(mbd.Origin);
  w.i32(Math.max(0, MIDS_ALIGNMENTS.indexOf(mbd.Alignment)));
  w.netString(mbd.Name ?? '');
  w.i32(mbd.PowerSets.length - 1);
  for (const s of mbd.PowerSets) w.netString(s);
  w.i32(build.picks.length);
  w.i32(mbd.PowerEntries.length - 1);
  mbd.PowerEntries.forEach((midsPower, i) => {
    const pid = powers[i];
    const si = pid !== null && pid !== undefined ? t.siByPower.get(pid) : undefined;
    if (si === undefined) {
      // a power Mids has no record of: exportMbd has warned about it
      w.i32(-1);
    } else {
      w.i32(si);
      w.i8(Math.max(0, midsPower.Level - 1));
      w.bool(!!midsPower.StatInclude);
      w.bool(false);
      w.i32(0);
      w.i32(0);
      w.i8(-1); // no sub powers
    }
    w.i8(midsPower.SlotEntries.length - 1);
    for (const s of midsPower.SlotEntries) {
      w.i8(s.Level - 1);
      w.bool(false);
      const midsEntry = s.Enhancement ? t.byUid.get((s.Enhancement.Uid ?? '').toLowerCase()) : undefined;
      if (!midsEntry) w.i32(-1);
      else {
        w.i32(midsEntry.si);
        if (midsEntry.type === 1 || midsEntry.type === 3) {
          w.i8(RELATIVE.indexOf(s.Enhancement!.RelativeLevel ?? 'Even'));
          w.i8(GRADES.indexOf(s.Enhancement!.Grade ?? 'None'));
        } else {
          w.i8(s.Enhancement!.IoLevel ?? 49);
          w.i8(RELATIVE.indexOf(s.Enhancement!.RelativeLevel ?? 'Even'));
        }
      }
      w.bool(false); // no flipped enhancement
    }
  });
  const raw = w.done();
  const comp = await streamBytes(raw, 'deflate', true);
  const hex = [...comp]
    .map((x) => x.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
  return { text: `|MxDz;${raw.length};${comp.length};${hex.length};HEX;|\r\n${breakString(hex)}`, warnings };
}

/**
 * Name the chunk's unidentified powers from the Hero Plan text.
 *
 * For each, the unused plan lines at its level are matched against the powers a player picks in
 * the chunk's own sets and the inherent sets (display name first, then the internal name's last
 * part). It is named only when that is exactly one power the chunk hasn't already identified.
 *
 * @param gd Game data.
 * @param t The translator.
 * @param sets The chunk's power set names.
 * @param classKey The chunk's archetype name.
 * @param plan The Hero Plan's power lines.
 * @param known Powers the chunk identified itself (never reassigned).
 * @param lost The unidentified entries (their Level is 1-based).
 * @return The internal power name for each entry that could be named.
 */
function planNames(
  gd: GameData,
  t: Translator,
  sets: string[],
  classKey: string,
  plan: readonly PlanEntry[],
  known: Set<number>,
  lost: MbdPower[],
): Map<MbdPower, string> {
  const ids = new Set<number>();
  for (const powerSetName of sets) {
    const id = powerSetName ? setIdFor(gd, t, powerSetName) : undefined;
    if (id !== undefined) ids.add(id);
  }
  const inherent = gd.atNamed(classKey)?.cats.inherent;
  for (const id of (inherent && gd.core.categories[inherent]) || []) ids.add(id);
  // a power name for matching: whitespace made single, trimmed, lower case
  const key = (x: string) => x.replace(/\s+/g, ' ').trim().toLowerCase();
  const byDisplay = new Map<string, Set<number>>();
  const byInternal = new Map<string, Set<number>>();
  /**
   * Add a power id to the set of powers that share a name in one of the lookup maps.
   *
   * @param m The lookup map (by display name or by internal name).
   * @param k The name, as `key` writes it.
   * @param pid The power id.
   */
  const add = (m: Map<string, Set<number>>, k: string, pid: number) => m.set(k, (m.get(k) ?? new Set()).add(pid));
  for (const id of ids) {
    const powerSet = gd.setById.get(id);
    powerSet?.p.forEach((pid, i) => {
      if ((powerSet.av[i] ?? -1) < 0) return; // only powers a player picks
      const power = gd.power(pid);
      add(byDisplay, key(power.dn), pid);
      add(byInternal, key((power.n.split('.').pop() ?? '').replace(/_/g, ' ')), pid);
    });
  }
  const out = new Map<MbdPower, string>();
  const usedLines = new Set<number>();
  const taken = new Set<number>();
  for (const midsPower of lost) {
    const found = new Map<number, number>(); // power id -> plan line, over the unused lines at its level
    plan.forEach((pl, li) => {
      if (pl.level !== midsPower.Level || usedLines.has(li)) return;
      const k = key(pl.name);
      // a display name, even of a power already identified, is never read as an internal name
      const hit = byDisplay.has(k) ? byDisplay.get(k) : byInternal.get(k);
      for (const pid of hit ?? []) if (!taken.has(pid) && !known.has(pid)) found.set(pid, li);
    });
    if (found.size !== 1) continue;
    const [pid, li] = [...found][0]!;
    usedLines.add(li);
    taken.add(pid);
    out.set(midsPower, gd.power(pid).n);
  }
  return out;
}

/**
 * Read a legacy |MxDz; chunk into a build file.
 *
 * @param gd Game data.
 * @param map Mids map.
 * @param bytes The inflated chunk.
 * @param plan The Hero Plan lines posted above the chunk, naming powers its indexes can't identify.
 * @return The build file and the warnings.
 */
export async function mxdzToMbd(
  gd: GameData,
  map: MidsMap,
  bytes: Uint8Array,
  plan: readonly PlanEntry[] = [],
): Promise<{ mbd: Mbd; warnings: string[] }> {
  const t = new Translator(gd, map);
  const warn: string[] = [];
  const r = new ByteReader(bytes);
  const magic = r.bytes(4);
  if (magic[0] !== 77 || magic[1] !== 120 || magic[2] !== 68) throw DAMAGED_CODE();
  const formatVersion = r.f32();
  const qualified = r.bool();
  const hasSub = r.bool();
  const classKey = r.netString();
  const originName = r.netString();
  const alignment = MIDS_ALIGNMENTS[r.i32()] ?? 'Hero';
  const name = r.netString();
  const powerSetCount = r.i32();
  if (powerSetCount >= LIMITS.sets) throw DAMAGED_CODE();
  const sets: string[] = [];
  for (let i = 0; i <= powerSetCount; i++) sets.push(r.netString());
  r.i32(); // last power
  const powerCount = r.i32();
  if (powerCount >= LIMITS.powers) throw DAMAGED_CODE();
  // Mids added fields as its save format went on (MidsCharacterFileFormat: PriorVersion 3.10,
  // ThisVersion 3.20): a power's ProcInclude from 3.10, a power's InherentSlotsUsed and a slot's
  // IsInherent only from 3.20. A 3.10 code read with the 3.20 fields runs off its data.
  const hasProc = formatVersion >= 3.1 - 1e-4;
  const hasInherent = formatVersion >= 3.2 - 1e-4;
  const pickCount = gd.core.schedule.power.length;
  let held = false; // the current power's slots hold an enhancement (identified or not)
  /**
   * Read one slot's enhancement from the chunk: by its uid in a qualified chunk, else by its static index.
   *
   * Sets `held` when the slot holds an enhancement, identified or not.
   *
   * @return The enhancement, or null for an empty slot or one that could not be identified.
   */
  const readSlot = (): MbdEnh | null => {
    const si = qualified ? -2 : r.i32();
    if (qualified) {
      const uid = r.netString();
      const midsEntry = t.byUid.get(uid.toLowerCase());
      if (!uid) return null;
      held = true;
      return readTail(midsEntry);
    }
    if (si < 0) return null;
    held = true;
    return readTail(t.bySi.get(si));
  };
  /**
   * Read the two bytes that follow an enhancement's id and finish its record: a TO/DO/SO/HO has a
   * relative level and a grade, anything else an IO level and a relative level.
   *
   * @param e The Mids record the id named (undefined: unknown, so the slot is left empty with a warning).
   * @return The enhancement, or null when it is unknown.
   */
  const readTail = (e: MidsMap['enh'][number] | undefined): MbdEnh | null => {
    const a = r.i8();
    const bb = r.i8();
    if (!e) {
      warn.push("An enhancement couldn't be identified, so its slot is empty");
      return null;
    }
    if (e.type === 1 || e.type === 3)
      return { Uid: e.uid, RelativeLevel: RELATIVE[a] ?? 'Even', Grade: GRADES[bb] ?? 'None' };
    return { Uid: e.uid, IoLevel: a, RelativeLevel: RELATIVE[bb] ?? 'Even', Grade: 'None' };
  };
  const entries: MbdPower[] = [];
  const knownPids = new Set<number>(); // powers the chunk itself identified
  // unidentified powers; text is '' when they'd be left out quietly
  const lost: { midsPower: MbdPower; text: string }[] = [];
  for (let i = 0; i <= powerCount; i++) {
    let powerName = '';
    let level = -1;
    let included = false;
    let unknown = false;
    const si = qualified ? -2 : r.i32();
    const pname = qualified ? r.netString() : '';
    if (si >= 0 || (qualified && pname)) {
      const pid = qualified ? t.power(pname) : t.powerBySi.get(si);
      // the game's name: importMbd reads it as that (gameNames), not as a Mids name
      powerName = pid !== undefined ? gd.power(pid).n : '';
      unknown = pid === undefined;
      if (pid !== undefined) knownPids.add(pid);
      level = r.i8() + 1;
      included = r.bool();
      if (hasProc) r.bool(); // ProcInclude
      r.i32(); // VariableValue
      if (hasInherent) r.i32(); // InherentSlotsUsed
      if (hasSub) {
        const ns = r.i8();
        for (let k = 0; k <= ns; k++) {
          if (qualified) r.netString();
          else r.i32();
          r.bool();
        }
      }
    }
    const slotCount = r.i8();
    if (slotCount >= LIMITS.slots) throw DAMAGED_CODE();
    const slots: MbdSlot[] = [];
    held = false;
    for (let k = 0; k <= slotCount; k++) {
      const level = r.i8() + 1;
      if (hasInherent) r.bool(); // IsInherent
      const midsEnh = readSlot();
      if (r.bool()) readSlot();
      slots.push({ Level: level, Enhancement: midsEnh });
    }
    // as importMbd does: past the picks, an unknown power with no enhancements is one the game
    // grants that Mids names its own way (Afterburner) or the data lacks (Fast_Snipe), or one the
    // planner doesn't plan (Incarnate powers): nothing is lost, so it is left out without a warning
    const midsPower: MbdPower = { PowerName: powerName, Level: level, StatInclude: included, SlotEntries: slots };
    if (unknown)
      lost.push({
        midsPower,
        text:
          i < pickCount || held
            ? `A power couldn't be identified${pname ? ` (${readablePower(pname)})` : ''}, so it was left out`
            : '',
      });
    entries.push(midsPower);
  }
  // the posted plan names what the chunk's indexes couldn't; a name that isn't exactly one power stays lost
  const named =
    plan.length > 0 && lost.length > 0
      ? planNames(
          gd,
          t,
          sets,
          classKey,
          plan,
          knownPids,
          lost.filter((l) => l.midsPower.Level >= 1).map((l) => l.midsPower),
        )
      : new Map<MbdPower, string>();
  for (const l of lost) {
    const n = named.get(l.midsPower);
    if (n) l.midsPower.PowerName = n;
    else if (l.text) warn.push(l.text);
  }
  return {
    mbd: {
      Class: classKey,
      Origin: originName,
      Alignment: alignment,
      Name: name,
      PowerSets: sets,
      PowerEntries: entries,
    },
    warnings: warn,
  };
}
