// The PNG of the server's picture (D81): the chunks with their checksums, the image data as a zlib
// stream that Node's zlib inflates back to the rows, with every kind of deflater and without one.
import { crc32 as zlibCrc32, deflateRawSync, deflateSync, inflateRawSync, inflateSync } from 'node:zlib';
import { createPakoDeflater } from '@trymesh/deflate-pako';
import type { Deflater } from '@trymesh/engine';
import { describe, expect, it } from 'vitest';
import { adler32, pngOf, stored, zlibOf } from '../src/picture/png';

// The chunks of a PNG after its signature: type, data, and whether the CRC stored is that of
// Node's zlib over the type and the data.
function chunks(png: Uint8Array): { type: string; data: Uint8Array; crcRight: boolean }[] {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const out: { type: string; data: Uint8Array; crcRight: boolean }[] = [];
  for (let at = 8; at < png.length; ) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...png.subarray(at + 4, at + 8));
    const data = png.subarray(at + 8, at + 8 + length);
    out.push({ type, data, crcRight: view.getUint32(at + 8 + length) === zlibCrc32(png.subarray(at + 4, at + 8 + length)) });
    at += 12 + length;
  }
  return out;
}
// A picture of `width` × `height` with something in every byte.
function picture(width: number, height: number): Uint8Array {
  const rgb = new Uint8Array(width * height * 3);
  for (let i = 0; i < rgb.length; i++) rgb[i] = (i * 7 + (i >> 9) * 13) & 255;
  return rgb;
}
// The rows as the PNG holds them: each after the filter byte 0.
function rows(rgb: Uint8Array, width: number, height: number): Uint8Array {
  const out = new Uint8Array((3 * width + 1) * height);
  for (let y = 0; y < height; y++) out.set(rgb.subarray(3 * width * y, 3 * width * (y + 1)), (3 * width + 1) * y + 1);
  return out;
}

const NODE: Deflater = { deflate: (bytes) => deflateRawSync(bytes, { level: 6 }) };
const THROWS: Deflater = {
  deflate: () => {
    throw new Error('no memory');
  },
};
const NOT_BYTES = { deflate: () => 'compressed' } as unknown as Deflater;

describe('the PNG of a picture', () => {
  it('has the signature, IHDR, one IDAT and IEND, each with the CRC-32 of its type and data', () => {
    const png = pngOf(picture(5, 3), 5, 3, NODE);
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const found = chunks(png);
    expect(found.map((chunk) => chunk.type)).toEqual(['IHDR', 'IDAT', 'IEND']);
    expect(found.every((chunk) => chunk.crcRight)).toBe(true);
    // width, height, 8 bits, colour type 2 (RGB), compression 0, filter 0, no interlace
    expect([...found[0].data]).toEqual([0, 0, 0, 5, 0, 0, 0, 3, 8, 2, 0, 0, 0]);
    expect(found[2].data).toHaveLength(0);
    expect(() => pngOf(new Uint8Array(10), 5, 3)).toThrow('pngOf: 10 bytes are not 5 × 3 pixels of three bytes');
  });

  it('the data inflates to the rows with the deflater of the engine, one over Node, none, one that throws and one that answers no bytes', () => {
    const [width, height] = [64, 48];
    const rgb = picture(width, height);
    const sizes: Record<string, number> = {};
    for (const [name, deflater] of Object.entries({ pako: createPakoDeflater(), node: NODE, none: undefined, throws: THROWS, notBytes: NOT_BYTES })) {
      const data = chunks(pngOf(rgb, width, height, deflater))[1].data;
      expect([data[0], data[1]], name).toEqual([0x78, 0x9c]);
      // inflateSync checks the Adler-32 at the end
      expect(new Uint8Array(inflateSync(data)), name).toEqual(rows(rgb, width, height));
      sizes[name] = data.length;
    }
    // a failing deflater gives the stored stream, the same as none
    expect(sizes.throws).toBe(sizes.none);
    expect(sizes.notBytes).toBe(sizes.none);
    expect(sizes.none).toBe(rows(rgb, width, height).length + 5 + 6);
  });

  it('stored blocks hold at most 65 535 bytes each; an input with no bytes is one empty block', () => {
    const bytes = rows(picture(200, 200), 200, 200); // 120 200 bytes
    const out = stored(bytes);
    expect(out.length).toBe(bytes.length + 2 * 5);
    expect([out[0], out[1], out[2], out[3], out[4]]).toEqual([0, 0xff, 0xff, 0, 0]);
    expect(out[5 + 65_535]).toBe(1); // the second block is the last
    expect(new Uint8Array(inflateRawSync(out))).toEqual(bytes);
    expect([...stored(new Uint8Array(0))]).toEqual([1, 0, 0, 0xff, 0xff]);
    expect(new Uint8Array(inflateSync(zlibOf(new Uint8Array(0))))).toEqual(new Uint8Array(0));
    const large = pngOf(picture(200, 200), 200, 200);
    expect(new Uint8Array(inflateSync(chunks(large)[1].data))).toEqual(bytes);
  });

  it('Adler-32 of known vectors', () => {
    const text = (value: string): Uint8Array => new TextEncoder().encode(value);
    expect(adler32(new Uint8Array(0))).toBe(1);
    expect(adler32(text('abc'))).toBe(0x024d0127);
    expect(adler32(text('Wikipedia'))).toBe(0x11e60398);
    // a million bytes of 0xff, past the blocks of 5552 the sums are reduced by
    const ones = new Uint8Array(1_000_000).fill(255);
    const stream = deflateSync(ones); // Node writes the Adler-32 at the end of a zlib stream
    expect(adler32(ones)).toBe(stream.readUInt32BE(stream.length - 4));
  });
});
