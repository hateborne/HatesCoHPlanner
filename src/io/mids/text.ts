/** Reading Mids text: a .mbd file's JSON, a |MBD; chunk, a bare MBD share string or a legacy |MxDz; chunk. */
import { stripHidden } from '../../engine/build.ts';
import { fromBase64, streamBytes } from '../binary.ts';
import { ImportProblem, READABLE } from '../importproblem.ts';
import { IMPORT_LIMITS } from '../limits.ts';
import { DAMAGED_CODE, isMbd } from './checks.ts';
import { brotli, brotliDecompress } from './chunks.ts';
import { TOO_LONG } from './map.ts';
import type { MidsParsed, PlanEntry } from './types.ts';

// the text after a code's header match, without its line bars and whitespace
function payloadAfterHeader(text: string, header: RegExpMatchArray): string {
  return text.slice((header.index ?? 0) + header[0].length).replace(/[|\s]/g, '');
}

/**
 * The power lines of a "Hero Plan by Mids' Hero Designer" post ("Level 8: Unyielding -- <enhancements>").
 *
 * @param header The text above the data chunk.
 * @return The lines' levels and names, in order (a power with no enhancements has no "--").
 */
function parseHeroPlan(header: string): PlanEntry[] {
  // it comes from a stranger: read within IMPORT_LIMITS.mids.plan
  const lim = IMPORT_LIMITS.mids.plan;
  const out: PlanEntry[] = [];
  for (const raw of header.slice(0, lim.chars).split('\n')) {
    if (out.length >= lim.entries) break;
    if (raw.length > lim.line) continue;
    const m = /^\s*Level\s+(\d{1,2})\s*:\s*(.*)$/.exec(stripHidden(raw));
    if (!m) continue;
    const level = Number(m[1]);
    const name = m[2]!.split(' -- ')[0]!.replace(/\s+/g, ' ').trim();
    if (level < 1 || level > 50 || !name || name.length > lim.name) continue;
    out.push({ level, name });
  }
  return out;
}

/**
 * Decode any Mids text: a .mbd JSON document, a |MBD; chunk, a raw MBD share string, or a legacy
 * |MxDz; chunk. Separate from the import so the game version can be chosen from what it says.
 *
 * @param text The pasted or loaded text.
 * @return The decoded build file (a legacy chunk stays raw: reading it needs a version's data).
 */
export async function parseMidsText(text: string): Promise<MidsParsed> {
  const trimmed = text.trim();
  if (!trimmed)
    throw new ImportProblem(
      "there's nothing to import",
      'Paste a share link, a Mids share code or a build file, or drop a file on the box.',
    );
  if (trimmed.length > IMPORT_LIMITS.text) throw TOO_LONG();
  if (trimmed.startsWith('{')) {
    let json: unknown;
    try {
      json = JSON.parse(trimmed);
    } catch {
      throw new ImportProblem(
        "it isn't valid Mids build data (it looks damaged or cut short)",
        'Open the build in MidsReborn, save it again, and import the new file.',
      );
    }
    if (!isMbd(json)) throw new ImportProblem("it isn't a Mids build", READABLE);
    return { kind: 'mbd', mbd: json };
  }
  const mbdHeader = trimmed.match(/\|MBD;(\d+);(\d+);(\d+);BASE64;\|/);
  const mxdHeader = trimmed.match(/\|MxDz;(\d+);(\d+);(\d+);HEX;\|/);
  if (mxdHeader) {
    const hex = codeBody(trimmed, mxdHeader, /^[0-9A-Fa-f]*$/);
    const comp = new Uint8Array(hex.length / 2);
    for (let i = 0; i < comp.length; i++) comp[i] = parseInt(hex.substr(i * 2, 2), 16);
    try {
      const plan = parseHeroPlan(trimmed.slice(0, mxdHeader.index ?? 0));
      return { kind: 'mxdz', raw: await streamBytes(comp, 'deflate', false), ...(plan.length ? { plan } : {}) };
    } catch {
      throw DAMAGED_CODE();
    }
  }
  let b64: string;
  if (mbdHeader) b64 = codeBody(trimmed, mbdHeader, /^[A-Za-z0-9+/=]*$/);
  else {
    // no header: a bare MBD share string, or nothing the planner reads
    if (looksBinary(trimmed)) throw new ImportProblem("it isn't a text file the planner can read", READABLE);
    b64 = trimmed.replace(/\s/g, '');
    if (!/^[A-Za-z0-9+/]{16,}={0,2}$/.test(b64))
      throw new ImportProblem("it isn't a build the planner recognizes", READABLE);
  }
  await brotli(); // outside the try: a decoder that won't load says so itself (reload the page)
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder().decode(await brotliDecompress(fromBase64(b64), /*limit=*/ IMPORT_LIMITS.text)));
  } catch {
    throw mbdHeader ? DAMAGED_CODE() : new ImportProblem("it isn't a build the planner recognizes", READABLE);
  }
  if (!isMbd(json)) throw DAMAGED_CODE();
  return { kind: 'mbd', mbd: json };
}

/**
 * Whether text came from a binary file (an old .mxd, an image): control characters other than tabs
 * and line breaks, or the replacement character a binary file turns into when read as text.
 */
function looksBinary(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 9 || (c > 13 && c < 32) || c === 0xfffd) return true;
  }
  return false;
}

/**
 * The data of a |MBD; or |MxDz; chunk: the lines after its header, without the '|' bookends and
 * line breaks, cut to the length the header gives.
 *
 * @param text The pasted text.
 * @param header The header match; its third number is the data's length.
 * @param alphabet The characters the data may hold.
 * @return The data.
 * @raise ImportProblem when the data is shorter than the header says, or holds other characters.
 */
function codeBody(text: string, header: RegExpMatchArray, alphabet: RegExp): string {
  const want = Number(header[3]);
  const body = payloadAfterHeader(text, header).slice(0, want);
  if (!alphabet.test(body)) {
    throw new ImportProblem(
      "the Mids share code has characters a share code can't have",
      'It may have been changed while it was copied (a forum or chat app can do that). Copy it again from where it was posted.',
    );
  }
  if (body.length < want)
    throw new ImportProblem(
      'part of the Mids share code is missing',
      'Copy the whole code again, from its first line (|MBD; or |MxDz;) to its last.',
    );
  return body;
}
