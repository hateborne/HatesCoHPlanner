/**
 * The pre-compressed copies the deploy writes beside the site's files for its own domain
 * (scripts/precompress.mjs; the web server there hands them out as they are): which files get
 * them, and that each copy holds exactly its file.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { MIN_BYTES, precompress, wantsCopies } from '../scripts/precompress.mjs';

const made: string[] = [];

/** @return A new empty folder, removed after the test. */
function folder(): string {
  const directory = mkdtempSync(join(tmpdir(), 'hcp-precompress-'));
  made.push(directory);
  return directory;
}

afterEach(() => {
  for (const directory of made.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe('wantsCopies', () => {
  it('takes the text files, the WebAssembly module and the fonts', () => {
    for (const fileName of [
      'index.html',
      'assets/index-abc.js',
      'assets/index-abc.css',
      'data/i28p4/powers.json',
      'assets/brotli_wasm_bg-x.wasm',
      'assets/fonts/Game.ttf',
      'DATA/X.JSON',
    ]) {
      expect(wantsCopies(fileName, MIN_BYTES), fileName).toBe(true);
    }
  });

  it('leaves out art and sounds, small files, and copies themselves', () => {
    for (const fileName of [
      'assets/ui/frame.png',
      'assets/ui/frame.webp',
      'assets/sounds/select.ogg',
      'data/i28p4/powers.json.br',
      'data/i28p4/powers.json.gz',
      'json',
      'notes',
    ]) {
      expect(wantsCopies(fileName, 1_000_000), fileName).toBe(false);
    }
    expect(wantsCopies('index.html', MIN_BYTES - 1)).toBe(false);
  });
});

describe('precompress', () => {
  it('writes a brotli and a gzip copy that hold exactly their file, in every folder', async () => {
    const directory = folder();
    mkdirSync(join(directory, 'data', 'i28p4'), { recursive: true });
    const json = JSON.stringify({
      powers: Array.from({ length: 400 }, (_, i) => ({ id: i, name: `Power ${i}`, help: 'Deals moderate damage.' })),
    });
    const html = `<!doctype html><title>x</title>${'<p>planner</p>'.repeat(200)}`;
    writeFileSync(join(directory, 'data', 'i28p4', 'powers.json'), json);
    writeFileSync(join(directory, 'index.html'), html);
    const t = await precompress(directory);
    expect(t.files).toBe(2);
    expect(t.bytes).toBe(Buffer.byteLength(json) + Buffer.byteLength(html));
    expect(t.br).toBeLessThan(t.gz);
    expect(t.gz).toBeLessThan(t.bytes);
    for (const [p, text] of [
      [join(directory, 'data', 'i28p4', 'powers.json'), json],
      [join(directory, 'index.html'), html],
    ] as const) {
      expect(readFileSync(p, 'utf8')).toBe(text); // the file itself is untouched
      expect(brotliDecompressSync(readFileSync(`${p}.br`)).toString('utf8')).toBe(text);
      expect(gunzipSync(readFileSync(`${p}.gz`)).toString('utf8')).toBe(text);
    }
  });

  it('gives no copies to art, sounds or small files, and none to a copy when run again', async () => {
    const directory = folder();
    const noise = Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 7919 + (i >> 3) * 104729) & 0xff));
    writeFileSync(join(directory, 'frame.png'), noise);
    writeFileSync(join(directory, 'select.ogg'), noise);
    writeFileSync(join(directory, 'tiny.json'), '{"a":1}');
    writeFileSync(
      join(directory, 'big.json'),
      JSON.stringify(Array.from({ length: 500 }, (_, i) => ({ i, text: 'the same words again' }))),
    );
    expect((await precompress(directory)).files).toBe(1);
    const first = readdirSync(directory).sort();
    expect(first).toEqual(['big.json', 'big.json.br', 'big.json.gz', 'frame.png', 'select.ogg', 'tiny.json']);
    const br = readFileSync(join(directory, 'big.json.br'));
    expect((await precompress(directory)).files).toBe(1);
    expect(readdirSync(directory).sort()).toEqual(first);
    expect(readFileSync(join(directory, 'big.json.br')).equals(br)).toBe(true);
  });

  it('drops a copy whose file no longer calls for one, so no stale copy is handed out', async () => {
    const directory = folder();
    const p = join(directory, 'data.json');
    writeFileSync(p, JSON.stringify(Array.from({ length: 500 }, (_, i) => ({ i, text: 'the same words again' }))));
    await precompress(directory);
    expect(existsSync(`${p}.br`) && existsSync(`${p}.gz`)).toBe(true);
    // the file changes to one too small for copies: the old ones must not stay beside it
    writeFileSync(p, '{"a":1}');
    expect((await precompress(directory)).files).toBe(0);
    expect(readdirSync(directory)).toEqual(['data.json']);
    // a file that only looks like a copy (nothing of that name beside it) is left alone
    writeFileSync(join(directory, 'archive.gz'), 'not ours');
    await precompress(directory);
    expect(readdirSync(directory).sort()).toEqual(['archive.gz', 'data.json']);
  });

  it('writes only the kind of copy asked for (a host that makes gzip itself needs brotli alone)', async () => {
    const directory = folder();
    const p = join(directory, 'data.json');
    const text = JSON.stringify(Array.from({ length: 500 }, (_, i) => ({ i, text: 'the same words again' })));
    writeFileSync(p, text);
    const both = await precompress(directory);
    expect(readdirSync(directory).sort()).toEqual(['data.json', 'data.json.br', 'data.json.gz']);
    // brotli alone: the gzip copy an earlier run left goes too
    const br = await precompress(directory, ['br']);
    expect(readdirSync(directory).sort()).toEqual(['data.json', 'data.json.br']);
    expect(brotliDecompressSync(readFileSync(`${p}.br`)).toString('utf8')).toBe(text);
    expect([br.files, br.br, br.gz]).toEqual([1, both.br, 0]);
    const gz = await precompress(directory, ['gz']);
    expect(readdirSync(directory).sort()).toEqual(['data.json', 'data.json.gz']);
    expect([gz.br, gz.gz]).toEqual([0, both.gz]);
    // a kind that isn't one, or none, is refused before anything is touched
    await expect(precompress(directory, ['zip'])).rejects.toThrow(/"br", "gz" or both/);
    await expect(precompress(directory, [])).rejects.toThrow(/"br", "gz" or both/);
    expect(readdirSync(directory).sort()).toEqual(['data.json', 'data.json.gz']);
  });

  it('writes no copy that would be larger than its file', async () => {
    const directory = folder();
    // bytes with no pattern to them, under a name that would otherwise get copies
    let x = 0x2545f491;
    const noise = Buffer.from(
      Array.from({ length: 8192 }, () => (x = (Math.imul(x, 1664525) + 1013904223) | 0) >>> 24),
    );
    writeFileSync(join(directory, 'packed.wasm'), noise);
    const t = await precompress(directory);
    expect(t.files).toBe(1);
    expect(existsSync(join(directory, 'packed.wasm.br'))).toBe(false);
    expect(existsSync(join(directory, 'packed.wasm.gz'))).toBe(false);
    expect([t.br, t.gz]).toEqual([noise.length, noise.length]);
  });
});
