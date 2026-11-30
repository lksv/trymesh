// The view of the server (D82) with the real adapters: `view_image` run in the host
// `{ engine, view: serverView() }`, its PNG decoded and read pixel by pixel. A plate with a hole
// from the top, its section from the front, the state before the hole, and a pose by `after`.
import { deflateRawSync, inflateSync } from 'node:zlib';
import type { Command, Engine } from '@trymesh/engine';
import { describe, expect, it } from 'vitest';
import { callHostOperation } from '../src/host';
import { BACKGROUND, PALETTE, serverView, shadeFloor } from '../src/picture';
import { newEngine } from './kit';

const sketch = (id: string): Command => ({ type: 'addFeature', feature: { id, name: id, suppressed: false, type: 'sketch', plane: { kind: 'base', plane: 'XY' }, points: {}, radii: {}, curves: {}, constraints: {}, external: {}, solved: { inputs: '', external: {} } } });
// a rectangle of four lines in the sketch `in`, its curves `<id>1` … `<id>4`
const rectangle = (into: string, id: string, [x0, y0]: number[], [x1, y1]: number[]): Command[] => [
  ...[[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y], k): Command => ({ type: 'addPoint', sketch: into, id: `${id}p${k}`, x, y })),
  ...[0, 1, 2, 3].map((k): Command => ({ type: 'addCurve', sketch: into, id: `${id}${k + 1}`, curve: { type: 'line', a: `${id}p${k}`, b: `${id}p${(k + 1) % 4}` } })),
];
const extrude = (id: string, from: string, loop: string[], operation: 'new' | 'cut' = 'new', targets?: string[]): Command => ({
  type: 'addFeature',
  feature: { id, name: id, suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: from, regions: [{ outerLoop: loop }] }, extent: { type: 'distance', start: 0, distance: 5 }, operation, ...(targets ? { targets } : {}) },
});
// A plate 40 × 20 × 5 about the origin (`plate`), a hole of radius 4 through it at the origin
// (`hole`), a block 4 × 4 × 5 at x 30 to 34 (`block`), and the block on a revolute joint about Z.
function model(): Engine {
  const engine = newEngine();
  const done = engine.execute({
    type: 'batch',
    commands: [
      sketch('s'),
      ...rectangle('s', 'r', [-20, -10], [20, 10]),
      extrude('plate', 's', ['r1', 'r2', 'r3', 'r4']),
      sketch('t'),
      { type: 'addCurve', sketch: 't', id: 'k', curve: { type: 'circle', center: 'origin' }, radius: 4 },
      extrude('hole', 't', ['k'], 'cut', ['plate']),
      sketch('u'),
      ...rectangle('u', 'b', [30, -2], [34, 2]),
      extrude('block', 'u', ['b1', 'b2', 'b3', 'b4']),
      { type: 'setLink', id: 'base', bodies: ['plate'] },
      { type: 'setLink', id: 'arm', bodies: ['block'] },
      { type: 'setJoint', id: 'turn', joint: { type: 'revolute', parent: 'base', child: 'arm', axis: { kind: 'base', axis: 'Z' }, lower: -4, upper: 4, value: 0 } },
    ],
  });
  if (!done.ok) throw new Error(done.error.message);
  expect(Object.keys(engine.getState().evaluation.bodies)).toEqual(['plate', 'block']);
  return engine;
}

// The pixels of a PNG the server wrote: one IDAT, every row with the filter 0.
function decoded(base64: string): { width: number; height: number; at(x: number, y: number): number[] } {
  const png = Buffer.from(base64, 'base64');
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  let at = 8;
  let data = Buffer.alloc(0);
  while (at < png.length) {
    const length = png.readUInt32BE(at);
    if (png.toString('latin1', at + 4, at + 8) === 'IDAT') data = Buffer.concat([data, png.subarray(at + 8, at + 8 + length)]);
    at += 12 + length;
  }
  const rows = inflateSync(data);
  return { width, height, at: (x, y) => [...rows.subarray((3 * width + 1) * y + 1 + 3 * x, (3 * width + 1) * y + 1 + 3 * x + 3)] };
}
const rgbOf = (color: number): number[] => [(color >> 16) & 255, (color >> 8) & 255, color & 255];
const hexOf = (rgb: number[]): string => `#${rgb.map((value) => value.toString(16).padStart(2, '0')).join('')}`;
// the top face of a body from the top: its colour at the shade of a face turned up, from the floor of its colour (D85)
const LIGHT_UP = 1 / Math.hypot(0.4, 0.7, 1);
const topFace = (color: number): number[] => rgbOf(color).map((value) => Math.round(value * (shadeFloor(color) + (1 - shadeFloor(color)) * LIGHT_UP)));

describe('the view of the server with the real adapters', () => {
  const engine = model();
  const host = { engine, view: serverView({ deflater: { deflate: (bytes) => deflateRawSync(bytes) } }) };
  const picture = async (args: Record<string, unknown>) => {
    const outcome = await callHostOperation(host, 'view_image', args);
    if (!outcome.ok) throw new Error(outcome.error);
    const result = outcome.result as { base64: string; about: Record<string, any> };
    return { ...decoded(result.base64), about: result.about };
  };

  it('a plate with a hole from the top: the background in the hole, the plate beside it; before the hole no hole', async () => {
    const { at, about } = await picture({ view: 'top', bodies: ['plate'], width: 400, height: 200 });
    expect(about).toMatchObject({ width: 400, height: 200, drawnBy: 'server', bodies: [{ body: 'plate', color: '#4e79a7', colorName: 'blue' }] });
    expect(about.scale).toBeCloseTo(40 / 360, 6);
    // the middle of the picture is the centre of the hole; 10 mm right of it is 90 pixels
    expect(at(200, 100)).toEqual(rgbOf(BACKGROUND));
    expect(at(290, 100)).toEqual(topFace(PALETTE[0].color));
    const before = await picture({ view: 'top', bodies: ['plate'], width: 400, height: 200, at: 'plate' });
    expect(before.at(200, 100)).toEqual(topFace(PALETTE[0].color));
  });

  it('a section by XZ from the front: the cut colour of the legend where the plate is cut', async () => {
    const { at, about } = await picture({ view: 'front', bodies: ['plate'], section: { plane: { kind: 'base', plane: 'XZ' }, offset: 0 }, width: 400, height: 200 });
    expect(about.section).toEqual({ cut: ['plate'], cutAway: [] });
    // x = 10 mm, z = 2.5 mm: the middle of the cut wall right of the hole
    expect(hexOf(at(290, 100))).toBe(about.bodies[0].cutColor);
    // 0.6 of the colour of the body (D85; 0.7, #375575, in D82)
    expect(about.bodies[0].cutColor).toBe('#2f4964');
  });

  it('a pose by `after` moves the body in the picture, and nothing is written', async () => {
    // fitted to the plate and the block: x from −20 to 34, 0.15 mm per pixel, the middle at x = 7
    const still = await picture({ view: 'top', width: 400, height: 200 });
    expect(still.about.scale).toBeCloseTo(0.15, 6);
    expect(still.at(Math.floor(200 + (32 - 7) / 0.15), 100)).toEqual(topFace(PALETTE[1].color));
    // turned by a half turn the block lies at x −34 to −30, and the middle at x = −7
    const turned = await picture({ view: 'top', width: 400, height: 200, after: { type: 'setPose', values: { turn: Math.PI } } });
    expect(turned.about).toMatchObject({ pose: { turn: Math.PI } });
    expect(turned.at(Math.floor(200 + (-32 + 7) / 0.15), 100)).toEqual(topFace(PALETTE[1].color));
    // where the block was drawn before, x = 17.9 now: the plate
    expect(turned.at(Math.floor(200 + (32 - 7) / 0.15), 100)).toEqual(topFace(PALETTE[0].color));
    expect(engine.getState().evaluation.mechanism.joints.turn.value).toBe(0);
  });
});
