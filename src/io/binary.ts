/** Little-endian byte writer/reader with .NET BinaryWriter string and varint support. */
import { IMPORT_LIMITS } from './limits.ts';

export class ByteWriter {
  private buf = new Uint8Array(1024);
  private offset = 0;

  private grow(k: number): void {
    if (this.offset + k <= this.buf.length) return;
    const nb = new Uint8Array(Math.max(this.buf.length * 2, this.offset + k));
    nb.set(this.buf);
    this.buf = nb;
  }
  u8(value: number): void {
    this.grow(1);
    this.buf[this.offset++] = value & 0xff;
  }
  i8(value: number): void {
    this.u8(value < 0 ? value + 256 : value);
  }
  bool(value: boolean): void {
    this.u8(value ? 1 : 0);
  }
  i32(value: number): void {
    this.grow(4);
    new DataView(this.buf.buffer).setInt32(this.offset, value, true);
    this.offset += 4;
  }
  f32(value: number): void {
    this.grow(4);
    new DataView(this.buf.buffer).setFloat32(this.offset, value, true);
    this.offset += 4;
  }
  bytes(b: Uint8Array): void {
    this.grow(b.length);
    this.buf.set(b, this.offset);
    this.offset += b.length;
  }
  /** Unsigned LEB128 (also .NET's 7-bit encoded int). */
  varint(value: number): void {
    let x = value >>> 0;
    while (x >= 0x80) {
      this.u8((x & 0x7f) | 0x80);
      x >>>= 7;
    }
    this.u8(x);
  }
  /** .NET BinaryWriter.Write(string): 7-bit length prefix + UTF-8 bytes. */
  netString(s: string): void {
    const b = new TextEncoder().encode(s);
    this.varint(b.length);
    this.bytes(b);
  }
  done(): Uint8Array {
    return this.buf.slice(0, this.offset);
  }
}

/** Reading ran past the end of the data: what was read was cut short or isn't what it claims to be. */
export class EndOfData extends Error {
  constructor() {
    super('unexpected end of data');
    this.name = 'EndOfData';
  }
}

export class ByteReader {
  private offset = 0;
  private dv: DataView;
  constructor(private buf: Uint8Array) {
    this.dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  get pos(): number {
    return this.offset;
  }
  get left(): number {
    return this.buf.length - this.offset;
  }
  u8(): number {
    if (this.offset >= this.buf.length) throw new EndOfData();
    return this.buf[this.offset++]!;
  }
  i8(): number {
    const value = this.u8();
    return value > 127 ? value - 256 : value;
  }
  bool(): boolean {
    return this.u8() !== 0;
  }
  /** @raise EndOfData when fewer than `k` bytes are left. */
  private need(k: number): void {
    if (k < 0 || this.offset + k > this.buf.length) throw new EndOfData();
  }
  i32(): number {
    this.need(4);
    const value = this.dv.getInt32(this.offset, true);
    this.offset += 4;
    return value;
  }
  f32(): number {
    this.need(4);
    const value = this.dv.getFloat32(this.offset, true);
    this.offset += 4;
    return value;
  }
  bytes(k: number): Uint8Array {
    this.need(k);
    const b = this.buf.slice(this.offset, this.offset + k);
    this.offset += k;
    return b;
  }
  varint(): number {
    let value = 0;
    let shift = 0;
    for (;;) {
      const b = this.u8();
      value |= (b & 0x7f) << shift;
      if (!(b & 0x80)) return value >>> 0;
      shift += 7;
    }
  }
  netString(): string {
    const len = this.varint();
    return new TextDecoder().decode(this.bytes(len));
  }
}

/** Decompressed data larger than the caller's limit (IMPORT_LIMITS.inflated unless it names one). */
export class TooLarge extends Error {}

/**
 * Run bytes through a CompressionStream / DecompressionStream format.
 *
 * Decompression stops as soon as the output passes `limit`, so a small stream that would inflate
 * to gigabytes never gets the chance to.
 *
 * @param data The input bytes.
 * @param format The zlib format.
 * @param compress Compress (true) or decompress (false).
 * @param limit The most bytes the output may hold (default: IMPORT_LIMITS.inflated when
 *   decompressing: a stream that inflates past it is damaged, or built to exhaust the tab's memory).
 * @return The output bytes.
 * @raise TooLarge when the output passes `limit`.
 */
export async function streamBytes(
  data: Uint8Array,
  format: 'deflate' | 'deflate-raw',
  compress: boolean,
  limit = compress ? Infinity : IMPORT_LIMITS.inflated,
): Promise<Uint8Array> {
  const stream = compress ? new CompressionStream(format) : new DecompressionStream(format);
  const reader = new Blob([data]).stream().pipeThrough(stream).getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > limit) {
      void reader.cancel().catch(() => undefined);
      throw new TooLarge(`decompressed data passed ${limit} bytes`);
    }
    chunks.push(value);
  }
  return concatBytes(chunks, total);
}

/** @return The chunks joined into one array of `total` bytes. */
export function concatBytes(chunks: Uint8Array[], total = chunks.reduce((n, c) => n + c.length, 0)): Uint8Array {
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

export function toBase64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

export function fromBase64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function toBase64Url(b: Uint8Array): string {
  return toBase64(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(s: string): Uint8Array {
  const t = s.replace(/-/g, '+').replace(/_/g, '/');
  return fromBase64(t + '='.repeat((4 - (t.length % 4)) % 4));
}
