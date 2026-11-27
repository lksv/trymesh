// A PNG of rows of RGB bytes (D81), for the picture the server draws. The image data is compressed
// by a `Deflater` the caller gives (the port of D54: a raw DEFLATE stream); without one, or when it
// fails, the data goes into stored blocks, which every reader takes: a picture is never lost to
// the compressor, it is only larger.
//
// This module has no dependency on Node or on a browser.
import { type Deflater, crc32 } from '@trymesh/engine';

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const STORED_BLOCK = 65_535; // the most bytes a stored block holds (RFC 1951, 3.2.4)

// The PNG of `rgb` (the rows from the top, three bytes per pixel): the signature; `IHDR` with
// 8 bits per channel, colour type 2 (RGB) and no interlace; one `IDAT`; `IEND`. Every chunk has the
// CRC-32 of its type and data. The data is the rows, each after the filter byte 0, as a zlib stream
// (RFC 1950): the bytes 78 9C, the raw stream, and the Adler-32 of the rows, big-endian.
export function pngOf(rgb: Uint8Array, width: number, height: number, deflater?: Deflater): Uint8Array {
  if (rgb.length !== width * height * 3) throw new Error(`pngOf: ${rgb.length} bytes are not ${width} × ${height} pixels of three bytes`);
  const stride = 3 * width + 1;
  const rows = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) rows.set(rgb.subarray(3 * width * y, 3 * width * (y + 1)), stride * y + 1);
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header.set([8, 2, 0, 0, 0], 8);
  return concat([Uint8Array.from(SIGNATURE), chunk('IHDR', header), chunk('IDAT', zlibOf(rows, deflater)), chunk('IEND', new Uint8Array(0))]);
}

// A zlib stream of `bytes`: the raw stream of the deflater, or stored blocks without a deflater, or
// when it throws or answers with something that is not bytes.
export function zlibOf(bytes: Uint8Array, deflater?: Deflater): Uint8Array {
  let raw: Uint8Array | undefined;
  if (deflater) {
    try {
      const out: unknown = deflater.deflate(bytes);
      if (out instanceof Uint8Array) raw = out;
    } catch {
      raw = undefined;
    }
  }
  const trailer = new Uint8Array(4);
  new DataView(trailer.buffer).setUint32(0, adler32(bytes));
  return concat([Uint8Array.of(0x78, 0x9c), raw ?? stored(bytes), trailer]);
}

// Bytes as stored blocks of DEFLATE (RFC 1951, 3.2.4): each a byte with the final bit and the type
// 00, the length and its complement (little-endian), and the bytes. No bytes: one empty block.
export function stored(bytes: Uint8Array): Uint8Array {
  const blocks = Math.max(1, Math.ceil(bytes.length / STORED_BLOCK));
  const out = new Uint8Array(bytes.length + 5 * blocks);
  let at = 0;
  for (let k = 0; k < blocks; k++) {
    const part = bytes.subarray(k * STORED_BLOCK, (k + 1) * STORED_BLOCK);
    out[at] = k === blocks - 1 ? 1 : 0;
    out[at + 1] = part.length & 255;
    out[at + 2] = part.length >> 8;
    out[at + 3] = ~part.length & 255;
    out[at + 4] = (~part.length >> 8) & 255;
    out.set(part, at + 5);
    at += 5 + part.length;
  }
  return out;
}

// The checksum of a zlib stream (RFC 1950, 8.2).
export function adler32(bytes: Uint8Array): number {
  let a = 1;
  let b = 0;
  // 5552 bytes are the most that cannot overflow before the remainder is taken
  for (let start = 0; start < bytes.length; start += 5552) {
    const end = Math.min(bytes.length, start + 5552);
    for (let i = start; i < end; i++) {
      a += bytes[i];
      b += a;
    }
    a %= 65521;
    b %= 65521;
  }
  return ((b << 16) | a) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
