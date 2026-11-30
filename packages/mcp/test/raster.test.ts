// The rasteriser of the server's picture (D82): the floor of the shade of a colour (D85) against
// its name and the colours of the lines, the faces, the edges, the cut and its fill, a hollow, a
// transform; and a detail (D85). Pixels are compared, and the bytes of two pictures with each
// other, never with bytes pinned in a test.
import type { Command, Engine, Solid, Vec3 } from '@trymesh/engine';
import { describe, expect, it } from 'vitest';
import { BACKGROUND, CUT_SHADE, EDGE_COLOR, type Fill, LINE_APART, LOWEST_SHADE, type LineSet, PALETTE, type PictureModel, THREAD_COLOR, cameraOf, colorName, fittedCamera, pictureModel, shadeFloor } from '../src/picture';
import { SHADE_FLOOR, detailAllowance, rasterPicture } from '../src/picture/raster';
import { VIEWS, imageRequest } from '../src/view-image';
import { newEngine } from './kit';

const rgbOf = (color: number): number[] => [(color >> 16) & 255, (color >> 8) & 255, color & 255];
const times = (color: number, factor: number): number[] => rgbOf(color).map((value) => Math.round(value * factor));
const colorOf = ([r, g, b]: number[]): number => (r << 16) | (g << 8) | b;
const apart = (a: number, b: number): number => Math.max(...rgbOf(a).map((value, k) => Math.abs(value - rgbOf(b)[k])));
const pixel = (rgb: Uint8Array, width: number, x: number, y: number): number[] => [...rgb.subarray(3 * (y * width + x), 3 * (y * width + x) + 3)];
const unit = (a: Vec3): Vec3 => {
  const length = Math.hypot(...a);
  return [a[0] / length, a[1] / length, a[2] / length];
};
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// A mesh of quads, each given by its corners and the direction its outside faces; the triangles
// are turned so that their normals point there.
function mesh(quads: { corners: Vec3[]; out: Vec3 }[]): Solid {
  const positions: number[] = [];
  const triangles: number[] = [];
  for (const { corners, out } of quads) {
    const base = positions.length / 3;
    for (const corner of corners) positions.push(...corner);
    const [a, b, c] = corners;
    const n: Vec3 = [(b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])];
    const turned = dot(n, out) < 0;
    for (const [i, j, k] of [[0, 1, 2], [0, 2, 3]]) triangles.push(base + i, ...(turned ? [base + k, base + j] : [base + j, base + k]));
  }
  return { positions: Float32Array.from(positions), triangles: Uint32Array.from(triangles), faceIds: new Uint32Array(triangles.length / 3) };
}
function box(min: Vec3, max: Vec3): Solid {
  const at = (x: number, y: number, z: number): Vec3 => [x ? max[0] : min[0], y ? max[1] : min[1], z ? max[2] : min[2]];
  return mesh([
    { corners: [at(0, 0, 0), at(1, 0, 0), at(1, 1, 0), at(0, 1, 0)], out: [0, 0, -1] },
    { corners: [at(0, 0, 1), at(1, 0, 1), at(1, 1, 1), at(0, 1, 1)], out: [0, 0, 1] },
    { corners: [at(0, 0, 0), at(1, 0, 0), at(1, 0, 1), at(0, 0, 1)], out: [0, -1, 0] },
    { corners: [at(0, 1, 0), at(1, 1, 0), at(1, 1, 1), at(0, 1, 1)], out: [0, 1, 0] },
    { corners: [at(0, 0, 0), at(0, 1, 0), at(0, 1, 1), at(0, 0, 1)], out: [-1, 0, 0] },
    { corners: [at(1, 0, 0), at(1, 1, 0), at(1, 1, 1), at(1, 0, 1)], out: [1, 0, 0] },
  ]);
}
// The twelve edges of a box as a set of lines.
function boxEdges(min: Vec3, max: Vec3): LineSet {
  const at = (x: number, y: number, z: number): number[] => [x ? max[0] : min[0], y ? max[1] : min[1], z ? max[2] : min[2]];
  const segments: number[] = [];
  for (const [a, b] of [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]]) segments.push(...at(a & 1, (a >> 1) & 1, (a >> 2) & 1), ...at(b & 1, (b >> 1) & 1, (b >> 2) & 1));
  return { segments, color: EDGE_COLOR, width: 1.5 };
}
const TOP = { from: [0, 0, 1] as Vec3, up: [0, 1, 0] as Vec3 };
const RIGHT = { from: [1, 0, 0] as Vec3, up: [0, 0, 1] as Vec3 };
const LEFT = { from: [-1, 0, 0] as Vec3, up: [0, 0, 1] as Vec3 };
// The light of a camera from the top: 0.4 right, 0.7 up, 1 back, with right X, up Y and back Z.
const LIGHT_TOP = unit([0.4, 0.7, 1]);
// The factor of a face of the colour `color` with the normal `normal`, from the top.
const shadeOf = (normal: Vec3, color: number): number => shadeFloor(color) + (1 - shadeFloor(color)) * Math.max(0, dot(unit(normal), LIGHT_TOP));
// The factor a pixel is a shade of a colour by: its three bytes are those of the colour times one
// factor, as the rasteriser rounds them. Undefined for a pixel that is none (a line, a blend).
const factorOf = (value: number[], color: number): number | undefined => {
  const base = rgbOf(color);
  const low = Math.max(...value.map((v, k) => (v - 0.5) / base[k]));
  const high = Math.min(...value.map((v, k) => (v + 0.5) / base[k]));
  return low < high && times(color, (low + high) / 2).join() === value.join() ? (low + high) / 2 : undefined;
};
// The largest double under a positive number.
const below = (value: number): number => {
  const word = new BigInt64Array(Float64Array.of(value).buffer);
  word[0] -= 1n;
  return new Float64Array(word.buffer)[0];
};
// Every colour the factors from `floor` to 1 give, by the bytes, written apart from the rule: the
// colour at the floor as the rasteriser computes it, the colour itself, one colour between each
// two factors at which a byte changes ((k + 0.5) / c), and the colours at each such factor and at
// the double under it, where two bytes that change at one factor can round apart (review).
function shadesFrom(color: number, floor: number): number[] {
  const changes = rgbOf(color).flatMap((c) => Array.from({ length: c }, (_, k) => (k + 0.5) / c)).filter((f) => f > floor && f < 1);
  const ends = [...new Set([1, ...changes, floor])].sort((a, b) => b - a);
  const out = [colorOf(times(color, floor)), color];
  for (let i = 0; i + 1 < ends.length; i++) out.push(colorOf(times(color, (ends[i] + ends[i + 1]) / 2)));
  for (const at of changes) for (const factor of [at, below(at)]) if (factor >= floor) out.push(colorOf(times(color, factor)));
  return out;
}
// What the floor of a colour promises of every shade of it: its own name, and the colours of the lines kept apart.
const fits = (shade: number, color: number): boolean => colorName(shade) === colorName(color) && apart(shade, EDGE_COLOR) >= LINE_APART && apart(shade, THREAD_COLOR) >= LINE_APART;
// The colour of the cut of each entry of the palette, as `pictureModel` gives it (`cutColor`):
// ten bodies of the palette, every one cut.
const CUTS: number[] = (() => {
  const empty: Solid = { positions: new Float32Array(), triangles: new Uint32Array(), faceIds: new Uint32Array() };
  const bodies = Object.fromEntries(PALETTE.map((_, i) => [`b${i}`, { solid: empty, edges: [], bounds: { min: [0, -1, 0], max: [0, 1, 0] } }]));
  const frame = { origin: [0, 0, 0], x: [1, 0, 0], y: [0, 0, 1], normal: [0, -1, 0] };
  const regions = PALETTE.map((_, i) => ({ body: `b${i}`, loops: [[0, 0, 1, 0, 1, 1]] }));
  const { bodies: legend } = pictureModel({ state: { evaluation: { bodies } }, camera: 'current', width: 800, height: 600, cut: { frame, regions } } as never);
  return legend.map((entry) => Number.parseInt((entry.cutColor ?? '#000000').slice(1), 16));
})();
const model = (bodies: PictureModel['bodies'], extra: Partial<PictureModel> = {}): PictureModel => ({ bodies, lines: [], fills: [], ...extra });

describe('the floor of the shade of a colour (D85)', () => {
  it('the palette: pink from 0.87, every other entry from the lowest shade; each keeps its own name at every colour its faces take, so none takes the name of another', () => {
    expect([LOWEST_SHADE, SHADE_FLOOR, LINE_APART]).toEqual([0.75, 0.88, 16]);
    for (const entry of PALETTE) {
      const floor = shadeFloor(entry.color);
      expect(floor, entry.name).toBe(entry.name === 'pink' ? 0.87 : LOWEST_SHADE);
      for (const shade of shadesFrom(entry.color, floor)) expect(colorName(shade), `${entry.name}: #${shade.toString(16)}`).toBe(entry.name);
    }
  });

  it('the colour at the floor itself, as the rasteriser computes it, has the name of its body: #4b24bd, and every byte whose product with a hundredth is a whole number and a half', () => {
    // 75 · 0.82 is 61.49999999999999 in a double: a face of this purple at 0.82 would be blue
    expect(Math.round(75 * 0.82)).toBe(61);
    expect(colorName(colorOf(times(0x4b24bd, 0.82)))).toBe('blue');
    expect(shadeFloor(0x4b24bd)).toBe(0.83);
    expect(colorName(colorOf(times(0x4b24bd, 0.83)))).toBe('purple');
    // the bytes and hundredths a double can round the other way, taken from the arithmetic
    const ties: [number, number][] = [];
    for (let hundredths = Math.round(LOWEST_SHADE * 100); hundredths <= Math.round(SHADE_FLOOR * 100); hundredths++) for (let byte = 1; byte < 256; byte++) if ((byte * hundredths) % 100 === 50) ties.push([byte, hundredths]);
    expect(ties).toContainEqual([75, 82]);
    let checked = 0;
    for (const [byte] of ties) {
      for (const [a, b] of [[0, 30], [30, 200], [75, 128], [128, 255], [200, 0], [255, 255]]) {
        for (const color of [colorOf([byte, a, b]), colorOf([a, byte, b]), colorOf([a, b, byte])]) {
          const floor = shadeFloor(color);
          if (floor >= SHADE_FLOOR) continue;
          checked++;
          expect(fits(colorOf(times(color, floor)), color), `#${color.toString(16)} at ${floor}`).toBe(true);
        }
      }
    }
    expect(checked).toBeGreaterThan(100);
    // where two bytes change at one factor one can round up and the other down there, a colour of
    // neither stretch about it (review): #4b18e1, purple, is blue at exactly 0.82, and #21e6a5 is
    // green at 0.9848484848484848, above 0.88, so it is drawn from 0.88 as by D82; the floor lies
    // above both
    expect(colorName(0x4b18e1)).toBe('purple');
    expect(colorName(colorOf(times(0x4b18e1, 0.82)))).toBe('blue');
    expect(shadeFloor(0x4b18e1)).toBe(0.83);
    expect(colorName(0x21e6a5)).toBe('teal');
    expect(colorName(colorOf(times(0x21e6a5, 0.9848484848484848)))).toBe('green');
    expect(shadeFloor(0x21e6a5)).toBe(SHADE_FLOOR);
    for (const shade of shadesFrom(0x4b18e1, 0.83)) expect(fits(shade, 0x4b18e1), `#${shade.toString(16)}`).toBe(true);
    // and the enumeration of the test sees what a walk of the stretches alone missed
    expect(shadesFrom(0x4b18e1, 0.75).every((shade) => fits(shade, 0x4b18e1))).toBe(false);
    expect(shadesFrom(0x21e6a5, 0.79).every((shade) => fits(shade, 0x21e6a5))).toBe(false);
  });

  it('colours of a model: one that loses its name sooner is drawn from 0.88 and no higher; #00b6d9 from 0.78; a dark slate from 0.81, a navy from 0.88, a mid grey and black from the lowest shade', () => {
    // silver is grey just under its own colour, a light blue blue under 0.95: as D82 draws them
    expect(colorName(0xc0c0c0)).toBe('light grey');
    expect(shadeFloor(0xc0c0c0)).toBe(SHADE_FLOOR);
    expect(colorName(0xadd8e6)).toBe('light blue');
    expect(shadeFloor(0xadd8e6)).toBe(SHADE_FLOOR);
    // teal, and blue in a stretch a few ten-thousandths wide about 0.7168, which a scan by steps of 0.01 passes
    expect(colorName(colorOf(times(0x00b6d9, 0.7168)))).toBe('blue');
    expect(shadeFloor(0x00b6d9)).toBe(0.78);
    // a slate the name alone would bring 11 from the colour of an edge stops 16 from it
    expect(apart(colorOf(times(0x34495e, LOWEST_SHADE)), EDGE_COLOR)).toBe(11);
    expect(shadeFloor(0x34495e)).toBe(0.81);
    expect(apart(colorOf(times(0x34495e, 0.81)), EDGE_COLOR)).toBeGreaterThanOrEqual(LINE_APART);
    // a navy D82 draws 10 from the colour of an edge is drawn as by D82
    expect(shadeFloor(0x2c3e50)).toBe(SHADE_FLOOR);
    expect(shadeFloor(0x555555)).toBe(LOWEST_SHADE);
    expect(apart(colorOf(times(0x555555, LOWEST_SHADE)), EDGE_COLOR)).toBeGreaterThanOrEqual(LINE_APART);
    expect(shadeFloor(0x000000)).toBe(LOWEST_SHADE);
    // the colours of the lines themselves can come no nearer than themselves
    expect(shadeFloor(EDGE_COLOR)).toBe(SHADE_FLOOR);
    expect(shadeFloor(THREAD_COLOR)).toBe(SHADE_FLOOR);
  });

  it('over a grid of colours: the floor is between the lowest shade and 0.88, it is the lowest that holds, and below 0.88 every shade keeps the name and stays apart from both colours of the lines', () => {
    const values = [0, 9, 26, 43, 60, 77, 94, 111, 128, 145, 162, 179, 196, 213, 230, 247, 255];
    let under = 0;
    for (const r of values) {
      for (const g of values) {
        for (const b of values) {
          const color = colorOf([r, g, b]);
          const floor = shadeFloor(color);
          expect(floor).toBeGreaterThanOrEqual(LOWEST_SHADE);
          expect(floor).toBeLessThanOrEqual(SHADE_FLOOR);
          expect(Math.round(floor * 100) / 100).toBe(floor);
          if (floor >= SHADE_FLOOR) continue;
          under++;
          for (const shade of shadesFrom(color, floor)) if (!fits(shade, color)) expect.fail(`#${color.toString(16)} from ${floor}: #${shade.toString(16)}`);
          // a hundredth lower some shade would not hold
          if (floor > LOWEST_SHADE) expect(shadesFrom(color, Math.round(floor * 100 - 1) / 100).every((shade) => fits(shade, color)), `#${color.toString(16)} below ${floor}`).toBe(false);
        }
      }
    }
    expect(under).toBeGreaterThan(values.length ** 3 / 2);
  });

  it('a face turned from the light is drawn at exactly the floor of its body, and two bodies of two floors in one picture each at its own', () => {
    // steep quads side by side seen from the top: two face away from the light (normal −1, −1, 0.3), one to it
    const away: Vec3 = [-1, -1, 0.3];
    const toward: Vec3 = [1, 1, 0.3];
    const quad = (x0: number, normal: Vec3): Solid => {
      const z = (x: number, y: number): number => -(normal[0] * x + normal[1] * y) / normal[2];
      return mesh([{ corners: [[x0, 0, z(x0, 0)], [x0 + 10, 0, z(x0 + 10, 0)], [x0 + 10, 10, z(x0 + 10, 10)], [x0, 10, z(x0, 10)]], out: normal }]);
    };
    expect(dot(unit(away), LIGHT_TOP)).toBeLessThan(0);
    const [blue, pink] = [PALETTE[0].color, PALETTE[7].color]; // 0.75 and 0.87
    const solids = [quad(0, away), quad(20, away), quad(40, toward)];
    const { rgb } = rasterPicture(model([{ solid: solids[0], color: blue }, { solid: solids[1], color: pink }, { solid: solids[2], color: pink }]), TOP, 300, 100);
    const cam = fittedCamera(TOP.from, TOP.up, solids.map((solid) => ({ solid })), 300, 100);
    const at = (x: number, y: number): number[] => pixel(rgb, 300, Math.floor(150 + (x - cam.center[0]) / cam.scale), Math.floor(50 - (y - cam.center[1]) / cam.scale));
    expect(at(5, 5)).toEqual(times(blue, LOWEST_SHADE));
    expect(at(25, 5)).toEqual(times(pink, 0.87));
    expect(at(45, 5)).toEqual(times(pink, shadeOf(toward, pink)));
    expect(at(45, 5)[0]).toBeGreaterThan(at(25, 5)[0]);
  });

  it('no face of a body of the palette is drawn in the colour of its cut; a cut beside a wall turned from the light, seen askew, differs from it by more than 20 of 255', () => {
    // the cut lies under every shade of a face (calls.ts, c), and is that factor of its colour
    expect(CUT_SHADE).toBeLessThan(LOWEST_SHADE);
    PALETTE.forEach((entry, i) => {
      expect(CUTS[i], entry.name).toBe(colorOf(times(entry.color, CUT_SHADE)));
      expect(shadesFrom(entry.color, shadeFloor(entry.color)), entry.name).not.toContain(CUTS[i]);
    });
    // a box with x > 0 cut away, seen from below at the front right: the fill in the plane x = 0
    // and, beside it along the edge at z = −5, the bottom face, turned from the light
    const solid = box([-5, -5, -5], [5, 5, 5]);
    const view = { from: [1, -0.6, -0.5] as Vec3, up: [0, 0, 1] as Vec3 };
    const cam = fittedCamera(view.from, view.up, [{ solid }], 400, 300);
    const light = unit([0, 1, 2].map((k) => 0.4 * cam.right[k] + 0.7 * cam.up[k] + cam.back[k]) as Vec3);
    expect(dot([0, 0, -1], light)).toBeLessThan(0);
    const project = (p: Vec3): number[] => [0, 1].map((axis) => {
      const along = axis === 0 ? cam.right : cam.up;
      const d = (p[0] - cam.center[0]) * along[0] + (p[1] - cam.center[1]) * along[1] + (p[2] - cam.center[2]) * along[2];
      return Math.floor(axis === 0 ? 200 + d / cam.scale : 150 - d / cam.scale);
    });
    const frame = { origin: [0, 0, 0], x: [0, 1, 0], y: [0, 0, 1], normal: [1, 0, 0] } as never;
    for (const [i, entry] of PALETTE.entries()) {
      const cut = CUTS[i];
      const { rgb } = rasterPicture(model([{ solid, color: entry.color }], { clip: { origin: [0, 0, 0], normal: [1, 0, 0] }, fills: [{ frame, loops: [[-5, -5, 5, -5, 5, 5, -5, 5]], color: cut, opacity: 1 }] }), view, 400, 300);
      const [fill, wall] = [pixel(rgb, 400, ...(project([0, 0, -3]) as [number, number])), pixel(rgb, 400, ...(project([-2.5, 0, -5]) as [number, number]))];
      expect(colorOf(fill), entry.name).toBe(cut);
      expect(wall, entry.name).toEqual(times(entry.color, shadeFloor(entry.color)));
      expect(apart(colorOf(fill), colorOf(wall)), entry.name).toBeGreaterThan(20);
    }
  });

  it('a hollow shows: a tube from iso, its inner wall on the dark side more than a tenth darker than its outer wall under it', () => {
    // a tube of radius 10 outside and 8 inside, 10 high, of 64 sides
    const quads: { corners: Vec3[]; out: Vec3 }[] = [];
    const sides = 64;
    for (let i = 0; i < sides; i++) {
      const [a, b, m] = [(2 * Math.PI * i) / sides, (2 * Math.PI * (i + 1)) / sides, (2 * Math.PI * (i + 0.5)) / sides];
      const at = (radius: number, angle: number, z: number): Vec3 => [radius * Math.cos(angle), radius * Math.sin(angle), z];
      quads.push({ corners: [at(10, a, 0), at(10, b, 0), at(10, b, 10), at(10, a, 10)], out: [Math.cos(m), Math.sin(m), 0] });
      quads.push({ corners: [at(8, a, 0), at(8, b, 0), at(8, b, 10), at(8, a, 10)], out: [-Math.cos(m), -Math.sin(m), 0] });
      quads.push({ corners: [at(8, a, 10), at(10, a, 10), at(10, b, 10), at(8, b, 10)], out: [0, 0, 1] });
      quads.push({ corners: [at(8, a, 0), at(10, a, 0), at(10, b, 0), at(8, b, 0)], out: [0, 0, -1] });
    }
    const solid = mesh(quads);
    const color = PALETTE[0].color;
    const ISO = { from: VIEWS.iso.from as Vec3, up: VIEWS.iso.up as Vec3 };
    const { rgb } = rasterPicture(model([{ solid, color }]), ISO, 800, 600);
    const cam = fittedCamera(ISO.from, ISO.up, [{ solid }], 800, 600);
    const factorAt = (p: Vec3): number => {
      const across = (axis: Vec3): number => (p[0] - cam.center[0]) * axis[0] + (p[1] - cam.center[1]) * axis[1] + (p[2] - cam.center[2]) * axis[2];
      const value = pixel(rgb, 800, Math.floor(400 + across(cam.right) / cam.scale), Math.floor(300 - across(cam.up) / cam.scale));
      const factor = factorOf(value, color);
      if (factor === undefined) return expect.fail(`a sampled pixel is not a shade of the tube: ${value}`);
      return factor;
    };
    // as in scenario 20: points of the inner wall on the far side and of the outer wall on the
    // near side, 25° apart; the inner point at θ and the outer at −θ lie on one side of the picture
    const towards = Math.atan2(cam.back[1], cam.back[0]);
    const angles = [-50, -25, 0, 25, 50].map((degrees) => (degrees * Math.PI) / 180);
    const inner = angles.map((angle) => factorAt([8 * Math.cos(towards + Math.PI + angle), 8 * Math.sin(towards + Math.PI + angle), 7]));
    const outer = angles.map((angle) => factorAt([10 * Math.cos(towards + angle), 10 * Math.sin(towards + angle), 3]));
    const dark = inner.indexOf(Math.min(...inner));
    expect(1 - inner[dark] / outer[4 - dark]).toBeGreaterThan(0.1);
    expect(inner[4 - dark]).toBeGreaterThan(outer[dark]);
  });
});

describe('faces', () => {
  it('a box from the top is a rectangle of its colour on the background, at the scale of the fitted camera', () => {
    const solid = box([-5, -10, 0], [5, 10, 5]);
    const color = PALETTE[0].color;
    const { rgb, scale } = rasterPicture(model([{ solid, color }]), TOP, 200, 200);
    expect(scale).toBe(fittedCamera(TOP.from, TOP.up, [{ solid }], 200, 200).scale);
    expect(scale).toBeCloseTo(20 / 180, 12);
    const face = times(color, shadeOf([0, 0, 1], color));
    expect(pixel(rgb, 200, 100, 100)).toEqual(face);
    // 5 mm is 45 pixels across, 10 mm 90 up
    expect(pixel(rgb, 200, 100 + 43, 100)).toEqual(face);
    expect(pixel(rgb, 200, 100 + 47, 100)).toEqual(rgbOf(BACKGROUND));
    expect(pixel(rgb, 200, 100, 100 - 88)).toEqual(face);
    expect(pixel(rgb, 200, 100, 100 - 92)).toEqual(rgbOf(BACKGROUND));
    expect(pixel(rgb, 200, 0, 0)).toEqual(rgbOf(BACKGROUND));
  });

  it('of two boxes the nearer covers the farther', () => {
    const [low, high] = [box([-5, -5, 0], [5, 5, 5]), box([-2, -2, 0], [2, 2, 10])];
    const { rgb } = rasterPicture(model([{ solid: high, color: PALETTE[1].color }, { solid: low, color: PALETTE[0].color }]), TOP, 100, 100);
    expect(pixel(rgb, 100, 50, 50)).toEqual(times(PALETTE[1].color, shadeOf([0, 0, 1], PALETTE[1].color)));
    expect(pixel(rgb, 100, 50 + 30, 50)).toEqual(times(PALETTE[0].color, shadeOf([0, 0, 1], PALETTE[0].color)));
  });

  it('faces of two bodies in one plane: the body drawn first wins the overlap, in one colour (review of D82)', () => {
    const [first, second] = [box([-10, -5, 0], [4, 5, 5]), box([-4, -5, 0], [10, 5, 5])];
    for (const [a, b] of [[0, 1], [1, 0]]) {
      const { rgb } = rasterPicture(model([{ solid: a === 0 ? first : second, color: PALETTE[a].color }, { solid: a === 0 ? second : first, color: PALETTE[b].color }]), TOP, 200, 100);
      const cam = fittedCamera(TOP.from, TOP.up, [{ solid: first }, { solid: second }], 200, 100);
      const face = times(PALETTE[a].color, shadeOf([0, 0, 1], PALETTE[a].color));
      // every pixel of the overlap, x from −4 to 4 and y from −5 to 5, short of its border
      let wrong = 0;
      for (let y = Math.ceil(50 - 5 / cam.scale) + 1; y <= Math.floor(50 + 5 / cam.scale) - 2; y++) {
        for (let x = Math.ceil(100 - 4 / cam.scale) + 1; x <= Math.floor(100 + 4 / cam.scale) - 2; x++) if (pixel(rgb, 200, x, y).join() !== face.join()) wrong++;
      }
      expect(wrong, `drawn first: ${PALETTE[a].name}`).toBe(0);
      // and no hole at the shared edges of the triangles of one body
      for (let y = 10; y < 90; y++) for (let x = 15; x < 185; x++) expect(pixel(rgb, 200, x, y)).not.toEqual(rgbOf(BACKGROUND));
    }
  });

  it('a transform moves a body; an empty model is all background; 64 × 64 and 1600 × 1600 run', () => {
    const solid = box([-5, -5, 0], [5, 5, 5]);
    const moved = { matrix: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], translation: [30, 0, 0] } as never;
    const { rgb } = rasterPicture(model([{ solid, color: PALETTE[0].color }, { solid, color: PALETTE[1].color, transform: moved }]), TOP, 400, 100);
    const cam = fittedCamera(TOP.from, TOP.up, [{ solid }, { solid, transform: moved }], 400, 100);
    const at = (x: number): number[] => pixel(rgb, 400, Math.floor(200 + (x - cam.center[0]) / cam.scale), 50);
    expect(at(0)).toEqual(times(PALETTE[0].color, shadeOf([0, 0, 1], PALETTE[0].color)));
    expect(at(30)).toEqual(times(PALETTE[1].color, shadeOf([0, 0, 1], PALETTE[1].color)));
    expect(at(15)).toEqual(rgbOf(BACKGROUND));
    const empty = rasterPicture(model([]), TOP, 64, 64);
    expect(empty.rgb).toHaveLength(64 * 64 * 3);
    for (let i = 0; i < 64 * 64; i++) expect(pixel(empty.rgb, 64, i % 64, Math.floor(i / 64))).toEqual(rgbOf(BACKGROUND));
    const large = rasterPicture(model([{ solid, color: PALETTE[0].color }], { lines: [boxEdges([-5, -5, 0], [5, 5, 5])] }), { from: [0.55, -0.7, 0.45], up: [0, 0, 1] }, 1600, 1600);
    expect(large.rgb).toHaveLength(1600 * 1600 * 3);
    expect(pixel(large.rgb, 1600, 800, 800)).not.toEqual(rgbOf(BACKGROUND));
  });
});

describe('the orientation of a picture (review of D82)', () => {
  // A plate with a block off its centre towards +X, +Y and +Z, reaching past the plate in X and Y,
  // so that every named view shows the block on one side of the plate and above or below it.
  const plate = box([-10, -10, 0], [10, 10, 2]);
  const block = box([6, 6, 2], [14, 14, 8]);
  const shot = (view: { from: Vec3; up: Vec3 }) => {
    const { rgb } = rasterPicture(model([{ solid: plate, color: PALETTE[0].color }, { solid: block, color: PALETTE[1].color }]), view, 200, 200);
    // the mean place of the pixels of each colour: the block orange, the plate blue
    const mean = (is: (p: number[]) => boolean): { x: number; y: number; n: number } => {
      let [x, y, n] = [0, 0, 0];
      for (let j = 0; j < 200; j++) for (let i = 0; i < 200; i++) if (is(pixel(rgb, 200, i, j))) [x, y, n] = [x + i, y + j, n + 1];
      return { x: x / n, y: y / n, n };
    };
    return { block: mean(([r, , b]) => r > b + 60), plate: mean(([r, , b]) => b > r + 40) };
  };
  // The camera of the app is `fittedCamera`, drawn by three.js with `right` to the right and `up`
  // up on the screen (`makeBasis(right, up, back)` of `Viewport.image`); the rows of a picture run
  // from the top, so a part higher on the screen has a smaller row.
  const VIEWS_OF: Record<string, { from: Vec3; up: Vec3; right: Vec3; screenUp: Vec3 }> = {
    front: { from: [0, -1, 0], up: [0, 0, 1], right: [1, 0, 0], screenUp: [0, 0, 1] },
    left: { from: [-1, 0, 0], up: [0, 0, 1], right: [0, -1, 0], screenUp: [0, 0, 1] },
    top: { from: [0, 0, 1], up: [0, 1, 0], right: [1, 0, 0], screenUp: [0, 1, 0] },
    bottom: { from: [0, 0, -1], up: [0, 1, 0], right: [-1, 0, 0], screenUp: [0, 1, 0] },
  };

  it('the camera of the app has the axes the views are said to have', () => {
    for (const [name, view] of Object.entries(VIEWS_OF)) {
      const cam = fittedCamera(view.from, view.up, [{ solid: plate }], 100, 100);
      expect(cam.right.map((v) => v + 0), name).toEqual(view.right);
      expect(cam.up.map((v) => v + 0), name).toEqual(view.screenUp);
    }
  });

  it('front: X right, Z up; left: +Y on the left, Z up; top: X right, Y up; bottom: +X on the left, Y up', () => {
    const front = shot(VIEWS_OF.front);
    expect(front.block.x).toBeGreaterThan(front.plate.x + 20); // +X to the right
    expect(front.block.y).toBeLessThan(front.plate.y - 20); // +Z up
    const left = shot(VIEWS_OF.left);
    expect(left.block.x).toBeLessThan(left.plate.x - 20); // +Y to the left
    expect(left.block.y).toBeLessThan(left.plate.y - 20); // +Z up
    const top = shot(VIEWS_OF.top);
    expect(top.block.x).toBeGreaterThan(top.plate.x + 20); // +X to the right
    expect(top.block.y).toBeLessThan(top.plate.y - 20); // +Y up
    const bottom = shot(VIEWS_OF.bottom);
    expect(bottom.block.n).toBeGreaterThan(0); // the part of the block past the plate
    expect(bottom.block.x).toBeLessThan(bottom.plate.x - 20); // +X to the left
    expect(bottom.block.y).toBeLessThan(bottom.plate.y - 20); // +Y up
  });
});

describe('edges', () => {
  const [min, max]: [Vec3, Vec3] = [[-5, -10, 0], [5, 10, 5]];
  const solid = box(min, max);
  const edge = rgbOf(EDGE_COLOR);

  it('an edge on the rim is drawn and one well behind the body is not', () => {
    const behind: LineSet = { segments: [-2, 0, -3, 2, 0, -3], color: EDGE_COLOR, width: 1.5 };
    const { rgb } = rasterPicture(model([{ solid, color: PALETTE[3].color }], { lines: [boxEdges(min, max), behind] }), TOP, 200, 200);
    // the rim at x = 5 is 45 pixels right of the middle: the pixel it falls in is all edge
    expect([144, 145, 146].map((x) => pixel(rgb, 200, x, 100))).toContainEqual(edge);
    expect(pixel(rgb, 200, 100, 100)).toEqual(times(PALETTE[3].color, shadeOf([0, 0, 1], PALETTE[3].color)));
    // seen from below the line is in front of the bottom face: drawn
    const below = rasterPicture(model([{ solid, color: PALETTE[3].color }], { lines: [behind] }), { from: [0, 0, -1], up: [0, 1, 0] }, 200, 200);
    expect(pixel(below.rgb, 200, 100, 100)).toEqual(edge);
  });

  it('an edge just behind a face steep to the view is drawn within the reach of the test, and hidden beyond it (case 9)', () => {
    // the plane z = −4x from the top: its depth falls by 4 mm per millimetre to the right
    const slope = 4;
    const quad = mesh([{ corners: [[-10, -10, 40], [10, -10, -40], [10, 10, -40], [-10, 10, 40]], out: [slope, 0, 1] }]);
    const cam = fittedCamera(TOP.from, TOP.up, [{ solid: quad }], 200, 200);
    const sample = cam.scale / 2; // mm
    const allowance = 0.001 * Math.hypot(20, 20, 80);
    // the farthest of the nine samples about a step lies half a sample to a sample and a half to the right
    const [least, most] = [slope * 0.5 * sample + allowance, slope * 1.5 * sample + allowance];
    const x0 = 0.3;
    const drawn = (behind: number): boolean => {
      const line: LineSet = { segments: [x0, -5, -slope * x0 - behind, x0, 5, -slope * x0 - behind], color: EDGE_COLOR, width: 1.5 };
      const { rgb } = rasterPicture(model([{ solid: quad, color: PALETTE[9].color }], { lines: [line] }), TOP, 200, 200);
      const x = Math.floor(100 + (x0 - cam.center[0]) / cam.scale);
      return [x - 1, x, x + 1].some((at) => pixel(rgb, 200, at, 100).join() === edge.join());
    };
    expect(drawn(0)).toBe(true);
    expect(drawn(0.7 * least)).toBe(true);
    expect(drawn(1.5 * most)).toBe(false);
  });
});

describe('the cut', () => {
  const [min, max]: [Vec3, Vec3] = [[-5, -5, -5], [5, 5, 5]];
  const solid = box(min, max);
  const clip = { origin: [0, 0, 0] as Vec3, normal: [1, 0, 0] as Vec3 }; // x > 0 is cut away
  const fill: Fill = { frame: { origin: [0, 0, 0], x: [0, 1, 0], y: [0, 0, 1], normal: [1, 0, 0] } as never, loops: [[-5, -5, 5, -5, 5, 5, -5, 5]], color: 0x123456, opacity: 1 };
  const cut = model([{ solid, color: PALETTE[2].color }], { clip, fills: [fill] });

  it('removes the half that is cut away, through the triangles', () => {
    const { rgb } = rasterPicture(cut, TOP, 100, 100);
    expect(pixel(rgb, 100, 30, 50)).toEqual(times(PALETTE[2].color, shadeOf([0, 0, 1], PALETTE[2].color)));
    expect(pixel(rgb, 100, 70, 50)).toEqual(rgbOf(BACKGROUND));
    // the plane is seen edge on from the top: not filled
    for (let x = 0; x < 100; x++) expect(pixel(rgb, 100, x, 50)).not.toEqual(rgbOf(0x123456));
  });

  it('shows the fill in its colour from the side that is removed, and none from the side that is kept', () => {
    const removed = rasterPicture(cut, RIGHT, 100, 100);
    expect(pixel(removed.rgb, 100, 50, 50)).toEqual(rgbOf(0x123456));
    const kept = rasterPicture(cut, LEFT, 100, 100);
    expect(pixel(kept.rgb, 100, 50, 50)).not.toEqual(rgbOf(0x123456));
    expect(pixel(kept.rgb, 100, 50, 50)[0]).toBeGreaterThanOrEqual(Math.round(rgbOf(PALETTE[2].color)[0] * shadeFloor(PALETTE[2].color)));
    // without the fill the inside of the body shows through the cut, lit from its other side
    const open = rasterPicture(model([{ solid, color: PALETTE[2].color }], { clip }), RIGHT, 100, 100);
    expect(pixel(open.rgb, 100, 50, 50)).not.toEqual(rgbOf(BACKGROUND));
  });
});

// ---------------------------------------------------------------- a detail (D85)

describe('a detail (D85)', () => {
  const ISO = VIEWS.iso;
  const detail = (view: { from: Vec3; up: Vec3 }, at: Vec3, span: number) => ({ from: view.from as Vec3, up: view.up as Vec3, detail: { at, span } });
  const same = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((value, i) => value === b[i]);
  const count = (rgb: Uint8Array, color: number[]): number => {
    let n = 0;
    for (let i = 0; i < rgb.length; i += 3) if (rgb[i] === color[0] && rgb[i + 1] === color[1] && rgb[i + 2] === color[2]) n++;
    return n;
  };
  const edge = rgbOf(EDGE_COLOR);
  const background = rgbOf(BACKGROUND);

  it('a corner in the middle of the picture, and an edge of 1 mm 100 pixels long at 0.01 mm a pixel', () => {
    // a bar 1 × 1 × 10 from the top, its corner (10, 10, 10) in the middle of 400 × 300 pixels showing 4 mm across
    const solid = box([9, 9, 0], [10, 10, 10]);
    const color = PALETTE[0].color;
    const { rgb, scale } = rasterPicture(model([{ solid, color }]), detail(TOP, [10, 10, 10], 4), 400, 300);
    expect(scale).toBe(4 / 400);
    const face = times(color, shadeOf([0, 0, 1], color));
    // the corner is the corner of the pixels 199 and 200 across, 149 and 150 down: the bar lies left of it and below it
    expect(pixel(rgb, 400, 199, 150)).toEqual(face);
    expect(pixel(rgb, 400, 200, 150)).toEqual(background);
    expect(pixel(rgb, 400, 199, 149)).toEqual(background);
    // its top is 1 mm wide: 100 pixels of a row, 100 of a column
    let across = 0;
    let down = 0;
    for (let x = 0; x < 400; x++) if (pixel(rgb, 400, x, 200).join() === face.join()) across++;
    for (let y = 0; y < 300; y++) if (pixel(rgb, 400, 150, y).join() === face.join()) down++;
    expect([across, down]).toEqual([100, 100]);
    for (let x = 0; x < 400; x++) if (pixel(rgb, 400, x, 200).join() === face.join()) expect(x).toBeGreaterThanOrEqual(100);
  });

  it('the hidden edges of a box stay hidden at a tenth and a hundredth of the model; a line a tenth of a millimetre under a face is hidden in a detail and shown in the fitted view', () => {
    // from iso the corner (−5, 5, 0) is the one turned away: its three edges are behind the box
    const solid = box([-5, -5, 0], [5, 5, 10]);
    const size = Math.hypot(10, 10, 10);
    const hidden: LineSet = { segments: [-5, 5, 0, 5, 5, 0, -5, 5, 0, -5, -5, 0, -5, 5, 0, -5, 5, 10], color: EDGE_COLOR, width: 1.5 };
    const drawn = model([{ solid, color: PALETTE[0].color }], { lines: [hidden] });
    for (const span of [size / 10, size / 100]) {
      const { rgb } = rasterPicture(drawn, detail(ISO, [-5, 5, 0], span), 800, 600);
      expect(count(rgb, edge), `a span of ${span}`).toBe(0);
    }
    // (the fitted view shows a few pixels of them where they meet the silhouette: a known limit of D82)
    // a plate 200 × 200 × 10 from the top and a line 0.1 mm under its top face: D82's allowance is
    // a thousandth of the size of the model, 0.28 mm, so the fitted view shows the line; a detail
    // 10 mm across 800 pixels allows a pixel, 0.0125 mm, and hides it
    const plate = box([-100, -100, 0], [100, 100, 10]);
    const under: LineSet = { segments: [-50, 0.3, 9.9, 50, 0.3, 9.9], color: EDGE_COLOR, width: 1.5 };
    const both = model([{ solid: plate, color: PALETTE[0].color }], { lines: [under] });
    expect(detailAllowance(Math.hypot(200, 200, 10), 10 / 800)).toBe(10 / 800);
    expect(count(rasterPicture(both, TOP, 800, 600).rgb, edge)).toBeGreaterThan(100);
    expect(count(rasterPicture(both, detail(TOP, [0, 0, 10], 10), 800, 600).rgb, edge)).toBe(0);
    // the same line just above the face is drawn in the detail
    const over: LineSet = { ...under, segments: [-50, 0.3, 10.001, 50, 0.3, 10.001] };
    expect(count(rasterPicture(model([{ solid: plate, color: PALETTE[0].color }], { lines: [over] }), detail(TOP, [0, 0, 10], 10), 800, 600).rgb, edge)).toBeGreaterThan(100);
  });

  it('two bodies with faces in one plane, seen askew in a detail on that plane: one colour over the face, and the same bytes with the point 90 mm behind it', () => {
    // the internal reviewer's, codex's and agy's case: the tops of two boxes share the plane z = 5 over x from −4 to 4
    const [first, second] = [box([-10, -5, 0], [4, 5, 5]), box([-4, -5, 0], [10, 5, 5])];
    const drawn = model([{ solid: first, color: PALETTE[0].color }, { solid: second, color: PALETTE[1].color }], { lines: [boxEdges([-10, -5, 0], [4, 5, 5]), boxEdges([-4, -5, 0], [10, 5, 5])] });
    const back = fittedCamera(ISO.from as Vec3, ISO.up as Vec3, drawn.bodies, 800, 600).back;
    const at: Vec3 = [0.3, -0.2, 5];
    const behind: Vec3 = [at[0] - 90 * back[0], at[1] - 90 * back[1], at[2] - 90 * back[2]];
    for (const span of [2, 0.2, 0.02]) {
      const near = rasterPicture(drawn, detail(ISO, at, span), 800, 600).rgb;
      // the top face from iso is lit otherwise than from the top: its colour is that of the middle
      // pixel, a shade of the body drawn first
      const top = pixel(near, 800, 400, 300);
      expect(count(near, top), `a span of ${span}: one colour over the face`).toBe(800 * 600);
      expect(rgbOf(PALETTE[0].color).every((value, k) => top[k] <= value && top[k] >= Math.floor(value * shadeFloor(PALETTE[0].color)))).toBe(true);
      expect(same(near, rasterPicture(drawn, detail(ISO, behind, span), 800, 600).rgb), `a span of ${span}: the point behind`).toBe(true);
    }
  });

  it('the size of the model does not move with the frame: a detail of two small bodies far from a large one is drawn with the tie and the allowance of all three', () => {
    // the two share the plane z = 2 about x = 501, half a metre from a plate of a metre
    const [a, b, large] = [box([500, 0, 0], [502, 2, 2]), box([501, 0, 0], [503, 2, 2]), box([-500, -500, -10], [-400, -400, 0])];
    const corners: Solid = { positions: Float32Array.from([-500, -500, -10, -400, -400, 0]), triangles: new Uint32Array(), faceIds: new Uint32Array() };
    const lines = [boxEdges([500, 0, 0], [502, 2, 2]), boxEdges([501, 0, 0], [503, 2, 2])];
    const camera = detail(ISO, [501.5, 1, 2], 0.5);
    const whole = rasterPicture(model([{ solid: a, color: PALETTE[0].color }, { solid: b, color: PALETTE[1].color }, { solid: large, color: PALETTE[2].color }], { lines }), camera, 800, 600).rgb;
    // the large plate drawn as its corners alone: the same box, so the same size of the model and
    // the same camera, and nothing of it to draw
    const bare = rasterPicture(model([{ solid: a, color: PALETTE[0].color }, { solid: b, color: PALETTE[1].color }, { solid: corners, color: PALETTE[2].color }], { lines }), camera, 800, 600).rgb;
    expect(same(whole, bare)).toBe(true);
    // and the face the two share is one colour, that of the body drawn first
    const top = pixel(whole, 800, 400, 300);
    expect(count(whole, top)).toBe(800 * 600);
    expect(top[2]).toBeGreaterThan(top[0]); // blue, the first body
  });

  it('a hidden line that crosses the border of a detail leaves no pixel on it', () => {
    // a line 2 mm under the top of a block, across the whole picture and far beyond it
    const solid = box([-50, -50, 0], [50, 50, 10]);
    const under: LineSet = { segments: [-40, -3, 8, 40, 3.5, 8, 0.2, -40, 8, -0.3, 40, 8], color: EDGE_COLOR, width: 1.5 };
    for (const view of [TOP, ISO]) {
      const { rgb } = rasterPicture(model([{ solid, color: PALETTE[3].color }], { lines: [under] }), detail(view as { from: Vec3; up: Vec3 }, [0, 0, 10], 5), 640, 480);
      expect(count(rgb, edge)).toBe(0);
      // no pixel of the border differs from the face beside it
      for (let x = 0; x < 640; x++) for (const y of [0, 479]) expect(pixel(rgb, 640, x, y)).toEqual(pixel(rgb, 640, 320, 240));
      for (let y = 0; y < 480; y++) for (const x of [0, 639]) expect(pixel(rgb, 640, x, y)).toEqual(pixel(rgb, 640, 320, 240));
    }
  });

  it('a segment that only passes by the picture draws nothing; long slanted segments draw what the whole walk draws; a detail at the smallest span of long edges is quick', () => {
    // The walk of D82 as the oracle: every step of the whole segment, three samples wide, with
    // nothing to hide a line (no bodies), averaged by the pixel as the rasteriser averages.
    const whole = (segments: number[], camera: { from: Vec3; up: Vec3; detail: { at: Vec3; span: number } }, width: number, height: number): Uint8Array => {
      const { right, up, center, scale } = cameraOf(camera, [], width, height);
      const [W, H] = [2 * width, 2 * height];
      const perMm = 2 / scale;
      const cx = center[0] * right[0] + center[1] * right[1] + center[2] * right[2];
      const cy = center[0] * up[0] + center[1] * up[1] + center[2] * up[2];
      const lit = new Uint8Array(W * H);
      for (let k = 0; k + 5 < segments.length; k += 6) {
        const [x0, y0, x1, y1] = [0, 3].flatMap((o) => [W / 2 + (segments[k + o] * right[0] + segments[k + o + 1] * right[1] + segments[k + o + 2] * right[2] - cx) * perMm, H / 2 - (segments[k + o] * up[0] + segments[k + o + 1] * up[1] + segments[k + o + 2] * up[2] - cy) * perMm]);
        const steps = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
        for (let step = 0; step <= steps; step++) {
          const t = step / steps;
          const [i, j] = [Math.floor(x0 + t * (x1 - x0)), Math.floor(y0 + t * (y1 - y0))];
          for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) if (i + di >= 0 && j + dj >= 0 && i + di < W && j + dj < H) lit[(j + dj) * W + i + di] = 1;
        }
      }
      const rgb = new Uint8Array(3 * width * height);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          for (let c = 0; c < 3; c++) {
            let sum = 0;
            for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) sum += lit[(2 * y + j) * W + 2 * x + i] ? edge[c] : background[c];
            rgb[3 * (y * width + x) + c] = Math.round(sum / 4);
          }
        }
      }
      return rgb;
    };
    // a segment 3 pixels right of a detail, along its height and far beyond it: nothing
    const camera = detail(TOP, [0, 0, 0], 8);
    const by: LineSet = { segments: [4 + 3 * (8 / 400), -100, 0, 4 + 3 * (8 / 400), 100, 0], color: EDGE_COLOR, width: 1.5 };
    expect(count(rasterPicture(model([], { lines: [by] }), camera, 400, 300).rgb, background)).toBe(400 * 300);
    // a fan of 60 slanted segments 400 mm long through a picture 2 mm across, from iso: 320 000 steps each
    const fan: number[] = [];
    for (let k = 0; k < 60; k++) {
      const angle = (k * Math.PI) / 60 + 0.013;
      const [dx, dy, dz] = [Math.cos(angle), Math.sin(angle) * 0.8, Math.sin(angle) * 0.6];
      const [ox, oy, oz] = [0.01 * (k % 7) - 0.03, 0.013 * (k % 5) - 0.02, 0.011 * (k % 3)];
      fan.push(ox - 200 * dx, oy - 200 * dy, oz - 200 * dz, ox + 200 * dx, oy + 200 * dy, oz + 200 * dz);
    }
    const close = detail(ISO, [0, 0, 0], 2);
    const drawn = rasterPicture(model([], { lines: [{ segments: fan, color: EDGE_COLOR, width: 1.5 }] }), close, 640, 480).rgb;
    expect(count(drawn, edge)).toBeGreaterThan(1000);
    expect(same(drawn, whole(fan, close, 640, 480))).toBe(true);
    // the twelve edges of a box of 2 m at the smallest span: the whole walk is about 300 million
    // steps a picture; the steps that can land in it a few thousand (1 ms of lines measured; the
    // call 23 to 48 ms alone, against 1.2 s with the whole walk: the bound leaves room for load)
    const large = boxEdges([-1000, -1000, -1000], [1000, 1000, 1000]);
    const started = performance.now();
    const corner = rasterPicture(model([], { lines: [large] }), detail(ISO, [1000, -1000, 1000], 0.1), 800, 600).rgb;
    expect(performance.now() - started).toBeLessThan(600);
    expect(count(corner, edge)).toBeGreaterThan(1000);
  });

  it('a section in a detail, straight on and from iso, of a posed body too, with the offset and with the flip: the fill meets the faces it bounds', () => {
    // a block 40 × 40 × 40 on the origin (`block`), and a small one far off (`stand`), on which the
    // block turns about Z (the joint `turn`)
    const engine = newEngine();
    const sketch = (id: string): Command => ({ type: 'addFeature', feature: { id, name: id, suppressed: false, type: 'sketch', plane: { kind: 'base', plane: 'XY' }, points: {}, radii: {}, curves: {}, constraints: {}, external: {}, solved: { inputs: '', external: {} } } });
    const rectangle = (into: string, id: string, [x0, y0]: number[], [x1, y1]: number[]): Command[] => [
      ...[[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y], k): Command => ({ type: 'addPoint', sketch: into, id: `${id}p${k}`, x, y })),
      ...[0, 1, 2, 3].map((k): Command => ({ type: 'addCurve', sketch: into, id: `${id}${k + 1}`, curve: { type: 'line', a: `${id}p${k}`, b: `${id}p${(k + 1) % 4}` } })),
    ];
    const extrude = (id: string, from: string, prefix: string): Command => ({ type: 'addFeature', feature: { id, name: id, suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: from, regions: [{ outerLoop: [1, 2, 3, 4].map((k) => `${prefix}${k}`) }] }, extent: { type: 'distance', start: 0, distance: 40 }, operation: 'new' } });
    const done = engine.execute({
      type: 'batch',
      commands: [
        sketch('s'),
        ...rectangle('s', 'r', [-20, -20], [20, 20]),
        extrude('block', 's', 'r'),
        sketch('t'),
        ...rectangle('t', 'q', [100, 0], [104, 4]),
        extrude('stand', 't', 'q'),
        { type: 'setLink', id: 'base', bodies: ['stand'] },
        { type: 'setLink', id: 'arm', bodies: ['block'] },
        { type: 'setJoint', id: 'turn', joint: { type: 'revolute', parent: 'base', child: 'arm', axis: { kind: 'base', axis: 'Z' }, lower: -1, upper: 1, value: 0 } },
      ],
    });
    if (!done.ok) throw new Error(done.error.message);
    const XZ = { kind: 'base', plane: 'XZ' } as const;
    // A pixel is the fill, a shade of the block, the background, or something else (a line, a
    // blend at a rim). Along every row the fill and what lies beside it at the rim are at most
    // three pixels of something else apart (the outline is a pixel and a half wide): nothing of
    // the background or of another face stands between them.
    const shade = (value: number[], color: number): boolean => {
      const base = rgbOf(color);
      const low = Math.max(...value.map((v, k) => (v - 0.5) / base[k]));
      const high = Math.min(...value.map((v, k) => (v + 0.5) / base[k]));
      return low < high && times(color, (low + high) / 2).join() === value.join();
    };
    const check = (label: string, args: Record<string, unknown>, after: Command | undefined, beside: 'face' | 'background') => {
      const state = after ? (engine.preview(after) as { ok: true; state: ReturnType<Engine['getState']> }).state : engine.getState();
      const request = imageRequest({ engine }, { width: 400, height: 300, ...args } as never, state);
      if ('ok' in request) throw new Error(request.error.message);
      const { model: drawn } = pictureModel(request);
      const camera = request.camera as { from: Vec3; up: Vec3 };
      const { rgb } = rasterPicture(drawn, camera, 400, 300);
      const fill = rgbOf(drawn.fills.find((entry) => request.cut?.regions[drawn.fills.indexOf(entry)]?.body === 'block')?.color ?? -1);
      const color = drawn.bodies[0].color;
      const kind = (x: number, y: number): 'fill' | 'face' | 'background' | 'other' => {
        const value = pixel(rgb, 400, x, y);
        if (value.join() === fill.join()) return 'fill';
        if (value.join() === background.join()) return 'background';
        return shade(value, color) ? 'face' : 'other';
      };
      let rows = 0;
      for (let y = 0; y < 300; y++) {
        const kinds = Array.from({ length: 400 }, (_, x) => kind(x, y));
        const last = kinds.lastIndexOf('fill');
        if (last < 0) continue;
        rows++;
        let x = last + 1;
        while (x < 400 && kinds[x] === 'other') x++;
        expect(x - last - 1, `${label}, row ${y}: pixels between the fill and what is beside it`).toBeLessThanOrEqual(3);
        expect(kinds[x], `${label}, row ${y}`).toBe(beside);
        expect(kinds.slice(0, last).includes('background') || kinds.slice(0, last).includes('face'), `${label}, row ${y}: the fill is whole`).toBe(false);
      }
      expect(rows, label).toBe(300);
    };
    // y = 1 is cut, what lies at y < 1 is cut away: the fill x from −20 to 20, z from 0 to 40;
    // its rim at x = 20 has the face +X beside it from iso and the background straight on
    for (const span of [1, 0.3, 0.1]) {
      check(`iso, ${span}`, { view: 'iso', section: { plane: XZ, offset: -1 }, detail: { at: [20, 1, 20], span } }, undefined, 'face');
      check(`front, ${span}`, { view: 'front', section: { plane: XZ, offset: -1 }, detail: { at: [20, 1, 20], span } }, undefined, 'background');
      // flipped: y > 1 cut away, seen from the back, where +X is on the left: the rim the other way round
      check(`back, flipped, ${span}`, { view: 'back', section: { plane: XZ, offset: -1, flip: true }, detail: { at: [-20, 1, 20], span } }, undefined, 'background');
    }
    // the block turned by 0.3 about Z: its face +X meets the plane y = 1 at x = (20 − sin 0.3) / cos 0.3
    const turned: Command = { type: 'setPose', values: { turn: 0.3 } };
    const x = (20 - Math.sin(0.3)) / Math.cos(0.3);
    for (const span of [1, 0.1]) {
      check(`posed, iso, ${span}`, { view: 'iso', section: { plane: XZ, offset: -1 }, detail: { at: [x, 1, 20], span } }, turned, 'face');
      check(`posed, front, ${span}`, { view: 'front', section: { plane: XZ, offset: -1 }, detail: { at: [x, 1, 20], span } }, turned, 'background');
    }
  });

  it('a triangle that a cut removes whole changes no byte; a face in the plane of the cut is still drawn', () => {
    const clip = { origin: [0, 0, 0] as Vec3, normal: [1, 0, 0] as Vec3 }; // x > 0 is cut away
    const solid = box([-5, -5, -5], [5, 5, 5]);
    // the box and a triangle beyond the plane, nearer the camera from the right than anything kept
    const extra = mesh([{ corners: [[1, -4, -4], [4, -4, -4], [4, 4, 4], [1, 4, 4]], out: [1, 0, 0] }]);
    const joined: Solid = {
      positions: Float32Array.from([...solid.positions, ...extra.positions]),
      triangles: Uint32Array.from([...solid.triangles, ...Array.from(extra.triangles, (index) => index + solid.positions.length / 3)]),
      faceIds: new Uint32Array((solid.triangles.length + extra.triangles.length) / 3),
    };
    for (const view of [RIGHT, LEFT, ISO]) {
      const one = rasterPicture(model([{ solid, color: PALETTE[2].color }], { clip }), view as { from: Vec3; up: Vec3 }, 200, 150).rgb;
      const two = rasterPicture(model([{ solid: joined, color: PALETTE[2].color }], { clip }), view as { from: Vec3; up: Vec3 }, 200, 150).rgb;
      expect(same(one, two)).toBe(true);
    }
    // a lone quad in the plane: all three corners of its triangles are on it, so it is not cut
    // away, and nothing else of the model could show in its place
    const flush = mesh([{ corners: [[0, -5, -5], [0, 5, -5], [0, 5, 5], [0, -5, 5]], out: [1, 0, 0] }]);
    const { rgb } = rasterPicture(model([{ solid: flush, color: PALETTE[2].color }], { clip }), RIGHT, 200, 150);
    expect(pixel(rgb, 200, 100, 75)).toEqual(times(PALETTE[2].color, shadeFloor(PALETTE[2].color) + (1 - shadeFloor(PALETTE[2].color)) / Math.hypot(1, 0.4, 0.7)));
  });
});
