// Writes pre-compressed copies (name.br, name.gz) beside a built site's text files, for a web
// server that hands them out as they are (hosting/Caddyfile), so nothing is compressed per request.
// The API and its doc blocks are in precompress.d.mts; docs/hosting.md says where it is used.
// Plain Node with no dependencies. Usage: node scripts/precompress.mjs <folder> [br] [gz]
// (both kinds of copy when none is named)
import { readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';

const brotli = promisify(brotliCompress);
const gz = promisify(gzip);

// what compresses well: text, the WebAssembly module and the fonts (art and sounds are compressed
// already, and a copy of a copy is never made)
export const COMPRESSIBLE = /\.(html|js|mjs|css|json|svg|txt|xml|wasm|ttf)$/i;
// below this a copy saves next to nothing
export const MIN_BYTES = 1024;
// files compressed at a time (brotli at its best quality is slow, and each holds its file in memory)
const AT_ONCE = 4;
// a copy's name: its file's, with one of these after it
const COPY = /\.(br|gz)$/;
// the kinds of copy
export const FORMATS = ['br', 'gz'];

/**
 * Whether a file gets pre-compressed copies.
 *
 * @param name The file's name or path.
 * @param size Its size in bytes.
 * @return True for a compressible kind of file that is large enough to gain from it.
 */
export function wantsCopies(name, size) {
  return COMPRESSIBLE.test(name) && size >= MIN_BYTES;
}

/**
 * List a folder's files, at any depth.
 *
 * @param directory The folder.
 * @return Every file under it, as full paths.
 */
async function filesUnder(directory) {
  const out = [];
  for (const e of await readdir(directory, { withFileTypes: true })) {
    const p = join(directory, e.name);
    if (e.isDirectory()) out.push(...(await filesUnder(p)));
    else if (e.isFile()) out.push(p);
  }
  return out;
}

/**
 * Write a brotli copy (name.br) and a gzip copy (name.gz) beside every file under a folder that
 * wants them, each at its format's best setting.
 *
 * A copy that would be no smaller than its file is not written. Copies left by an earlier run are
 * removed first, so running it again leaves exactly the copies the files as they are now call for.
 *
 * @param directory The built site's folder.
 * @param formats The kinds of copy to write (both when omitted).
 * @return How many files were compressed, and their bytes as they are, as gzip and as brotli (0 for
 *   a kind not asked for). A copy that came out no smaller is not written: its file still counts,
 *   at its own size.
 * @raise Error for a kind of copy other than "br" or "gz", or none at all.
 */
export async function precompress(directory, formats = FORMATS) {
  const odd = formats.filter((f) => !FORMATS.includes(f));
  if (odd.length || !formats.length)
    throw new Error(`The copies to write are "br", "gz" or both, not ${JSON.stringify(formats)}.`);
  const all = await filesUnder(directory);
  const names = new Set(all);
  // A copy left by an earlier run goes first: one that outlived a change to its file would be
  // handed out in the file's place.
  const copies = new Set(all.filter((p) => COPY.test(p) && names.has(p.replace(COPY, ''))));
  for (const p of copies) await rm(p);
  const todo = [];
  for (const p of all) {
    if (copies.has(p)) continue;
    const { size } = await stat(p);
    if (wantsCopies(p, size)) todo.push(p);
  }
  const total = { files: 0, bytes: 0, br: 0, gz: 0 };
  /**
   * Compress one file into the kinds of copy asked for and add it to the totals.
   *
   * @param p The file's path.
   */
  const one = async (p) => {
    const data = await readFile(p);
    const [b, g] = await Promise.all([
      formats.includes('br')
        ? brotli(data, {
            params: {
              [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY,
              [constants.BROTLI_PARAM_SIZE_HINT]: data.length,
            },
          })
        : null,
      formats.includes('gz') ? gz(data, { level: constants.Z_BEST_COMPRESSION }) : null,
    ]);
    // a copy no smaller than its file is not written: the file itself is sent
    if (b && b.length < data.length) await writeFile(`${p}.br`, b);
    if (g && g.length < data.length) await writeFile(`${p}.gz`, g);
    total.files++;
    total.bytes += data.length;
    if (b) total.br += Math.min(b.length, data.length);
    if (g) total.gz += Math.min(g.length, data.length);
  };
  let next = 0;
  // takes the next file to do until none is left; AT_ONCE of them run side by side
  const worker = async () => {
    while (next < todo.length) await one(todo[next++]);
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  return total;
}

// run as a script, not when a test imports it
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [directory, ...named] = process.argv.slice(2);
  if (!directory) {
    console.error('Usage: node scripts/precompress.mjs <folder> [br] [gz]');
    process.exit(1);
  }
  const formats = named.length ? named : FORMATS;
  // a byte count as megabytes with two decimals
  const mb = (byteCount) => (byteCount / 1048576).toFixed(2);
  precompress(directory, formats).then(
    (t) =>
      console.log(
        `Pre-compressed ${t.files} files: ${mb(t.bytes)} MB as they are${formats.includes('gz') ? `, ${mb(t.gz)} MB as gzip` : ''}${formats.includes('br') ? `, ${mb(t.br)} MB as brotli` : ''}.`,
      ),
    (e) => {
      console.error(`${process.env.GITHUB_ACTIONS ? '::error::' : ''}${e instanceof Error ? e.message : String(e)}`);
      process.exit(1);
    },
  );
}
