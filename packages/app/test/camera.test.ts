// The arithmetic of a picture (D43): the camera of every named view (what is right and what is up
// in the picture), the fit with its margin, the scale of a picture from the user's camera, the
// rows read back from a render target, and the side of a cut that is kept.
import type { Solid, Vec3 } from '@trymesh/engine';
import { VIEWS } from '@trymesh/mcp/view-image';
import { placedCorners, reachedBy } from '@trymesh/mcp/picture';
import { describe, expect, it } from 'vitest';
import { cameraOf, currentScale, fittedCamera, keptSide, topDown } from '../src/camera';

const near = (values: readonly number[], digits = 9) => values.map((value) => expect.closeTo(value, digits));
// a body that is only its corners: 40 along X, 20 along Y, 10 along Z, from (10, 0, 0)
const BLOCK: Solid = { positions: Float32Array.from([10, 0, 0, 50, 0, 0, 50, 20, 0, 10, 20, 0, 10, 0, 10, 50, 0, 10, 50, 20, 10, 10, 20, 10]), triangles: new Uint32Array(), faceIds: new Uint32Array() };
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

describe('the camera of a picture', () => {
  it('the named views: what is to the right and what is up in the picture', () => {
    const basis = (name: keyof typeof VIEWS) => fittedCamera(VIEWS[name].from, VIEWS[name].up, [{ solid: BLOCK }], 800, 600);
    // front is seen from −Y with X to the right; back from +Y, so X runs to the left
    expect(basis('front')).toMatchObject({ right: near([1, 0, 0]), up: near([0, 0, 1]), back: near([0, -1, 0]) });
    expect(basis('back')).toMatchObject({ right: near([-1, 0, 0]), up: near([0, 0, 1]), back: near([0, 1, 0]) });
    expect(basis('left')).toMatchObject({ right: near([0, -1, 0]), up: near([0, 0, 1]), back: near([-1, 0, 0]) });
    expect(basis('right')).toMatchObject({ right: near([0, 1, 0]), up: near([0, 0, 1]), back: near([1, 0, 0]) });
    // top from above with Y up in the picture and X to the right; bottom is the same sheet seen from below
    expect(basis('top')).toMatchObject({ right: near([1, 0, 0]), up: near([0, 1, 0]), back: near([0, 0, 1]) });
    expect(basis('bottom')).toMatchObject({ right: near([-1, 0, 0]), up: near([0, 1, 0]), back: near([0, 0, -1]) });
    // every view: three unit vectors at right angles, right × up = back, and Z or Y as far up as it goes
    for (const name of Object.keys(VIEWS) as (keyof typeof VIEWS)[]) {
      const { right, up, back } = basis(name);
      expect(cross(right, up), name).toEqual(near(back));
      expect(Math.hypot(...right), name).toBeCloseTo(1, 9);
      expect(Math.hypot(...up), name).toBeCloseTo(1, 9);
      expect(up[0] * VIEWS[name].up[0] + up[1] * VIEWS[name].up[1] + up[2] * VIEWS[name].up[2], name).toBeGreaterThan(0.5);
    }
    const iso = basis('iso');
    expect(iso.back).toEqual(near([0.55, -0.7, 0.45].map((part) => part / Math.hypot(0.55, 0.7, 0.45))));
    expect(iso.right[2]).toBeCloseTo(0, 9); // the horizon is level
    expect(iso.up[2]).toBeGreaterThan(0);
  });

  it('fitted to the bodies: their middle in the middle of the picture, a twentieth of margin on the tighter side', () => {
    // from the front the block is 40 wide and 10 high: the width decides in a picture of 800 by 600
    const front = fittedCamera(VIEWS.front.from, VIEWS.front.up, [{ solid: BLOCK }], 800, 600);
    expect(front.center).toEqual(near([30, 10, 5]));
    expect(front.scale).toBeCloseTo(40 / (800 * 0.9), 12);
    // in a picture that is narrow the same; in one that is flat the height decides
    expect(fittedCamera(VIEWS.front.from, VIEWS.front.up, [{ solid: BLOCK }], 100, 600).scale).toBeCloseTo(40 / 90, 12);
    expect(fittedCamera(VIEWS.front.from, VIEWS.front.up, [{ solid: BLOCK }], 1600, 64).scale).toBeCloseTo(10 / (64 * 0.9), 12);
    // from above: 40 by 20
    const top = fittedCamera(VIEWS.top.from, VIEWS.top.up, [{ solid: BLOCK }], 800, 600);
    expect(top.scale).toBeCloseTo(Math.max(40 / 720, 20 / 540), 12);
    // several bodies: the box of all of them
    const far: Solid = { ...BLOCK, positions: Float32Array.from([-30, 0, 0, -30, 0, 40]) };
    const both = fittedCamera(VIEWS.front.from, VIEWS.front.up, [{ solid: BLOCK }, { solid: far }], 800, 600);
    expect(both.center).toEqual(near([10, 10, 20]));
    expect(both.scale).toBeCloseTo(Math.max(80 / 720, 40 / 540), 12);
    // the direction may have any length
    expect(fittedCamera([0, -7, 0], [0, 0, 3], [{ solid: BLOCK }], 800, 600)).toEqual(front);
  });

  it('a body in a pose (D49) is fitted where its transform puts it', () => {
    // the block turned a quarter about Z and shifted by 100 along X: from above it lies across, 20 by 40
    const turned = { matrix: [[0, -1, 0], [1, 0, 0], [0, 0, 1]] as [Vec3, Vec3, Vec3], translation: [100, 0, 0] as Vec3 };
    const top = fittedCamera(VIEWS.top.from, VIEWS.top.up, [{ solid: BLOCK, transform: turned }], 800, 600);
    expect(top.center).toEqual(near([90, 30, 5]));
    expect(top.scale).toBeCloseTo(Math.max(20 / 720, 40 / 540), 12);
  });

  it('nothing to draw is a box of 40 mm about the origin; a point still has a scale', () => {
    const empty = fittedCamera(VIEWS.iso.from, VIEWS.iso.up, [], 800, 600);
    expect(empty.center).toEqual(near([0, 0, 0]));
    expect(empty.scale).toBeCloseTo(40 / 540, 12);
    const none: Solid = { positions: new Float32Array(), triangles: new Uint32Array(), faceIds: new Uint32Array() };
    expect(fittedCamera(VIEWS.iso.from, VIEWS.iso.up, [{ solid: none }], 800, 600)).toEqual(empty);
    const point: Solid = { ...none, positions: Float32Array.from([5, 6, 7]) };
    const dot = fittedCamera(VIEWS.top.from, VIEWS.top.up, [{ solid: point }], 800, 600);
    expect(dot.center).toEqual(near([5, 6, 7]));
    expect(dot.scale).toBe(1e-6);
  });

  it('from the camera of the user: at least all the window shows', () => {
    // a window of 1000 by 500 at 4 pixels a millimetre shows 250 by 125 mm
    expect(currentScale(4, 1000, 500, 800, 600)).toBeCloseTo(250 / 800, 12); // the width decides
    expect(currentScale(4, 1000, 500, 1600, 100)).toBeCloseTo(125 / 100, 12); // the height decides
    expect(currentScale(4, 800, 600, 800, 600)).toBe(0.25); // the same shape: the scale of the window
    expect(currentScale(4, 0, 0, 800, 600)).toBeCloseTo(1 / 600 / 4, 12); // a window without a size
  });
});

describe('the camera of a detail (D85)', () => {
  const NAMES = Object.keys(VIEWS) as (keyof typeof VIEWS)[];
  const SIZES = [[800, 600], [64, 1600], [1600, 64]] as const;
  const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const minus = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const bodies = [{ solid: BLOCK }];

  it('without a detail it is the fitted camera; with one the same three vectors, the span over the width as the scale, the point on the line of sight of the middle at the depth of the fitted middle', () => {
    const at: Vec3 = [12, 3, 7];
    for (const name of NAMES) {
      for (const [width, height] of SIZES) {
        const fitted = fittedCamera(VIEWS[name].from, VIEWS[name].up, bodies, width, height);
        expect(cameraOf(VIEWS[name], bodies, width, height)).toEqual(fitted);
        const close = cameraOf({ ...VIEWS[name], detail: { at, span: 16 } }, bodies, width, height);
        expect([close.right, close.up, close.back]).toEqual([fitted.right, fitted.up, fitted.back]);
        expect(close.scale).toBe(16 / width);
        // across the view the middle is the point, along it the middle of the fitted view
        expect(dot(minus(close.center, at), close.right), `${name} ${width}`).toBeCloseTo(0, 9);
        expect(dot(minus(close.center, at), close.up), `${name} ${width}`).toBeCloseTo(0, 9);
        expect(dot(close.center, close.back), `${name} ${width}`).toBeCloseTo(dot(fitted.center, fitted.back), 9);
      }
    }
  });

  it('a point moved along the view gives the same camera: exactly in the six views along an axis, to the last digits in iso', () => {
    for (const name of NAMES) {
      const at: Vec3 = [-40, 0, 35];
      const back = fittedCamera(VIEWS[name].from, VIEWS[name].up, bodies, 800, 600).back;
      const one = cameraOf({ ...VIEWS[name], detail: { at, span: 16 } }, bodies, 800, 600);
      for (const along of [90, -300, 1e6]) {
        const other = cameraOf({ ...VIEWS[name], detail: { at: [at[0] + along * back[0], at[1] + along * back[1], at[2] + along * back[2]], span: 16 } }, bodies, 800, 600);
        if (name === 'iso') expect(other.center).toEqual(near(one.center));
        else expect(other, `${name} ${along}`).toEqual(one);
      }
    }
  });

  it('reachedBy: a box in the frame, beside it, reached only by its rectangle across a turned view, posed, a third of a pixel and two pixels outside; without a detail every box', () => {
    // from the front, 20 mm across 800 pixels about (0, 0, 0): x from −10 to 10, z from −7.5 to 7.5, a pixel 0.025 mm
    const front = { ...VIEWS.front, detail: { at: [0, 0, 0] as Vec3, span: 20 } };
    const box = (min: Vec3, max: Vec3): Vec3[] => placedCorners({ min, max }, undefined);
    expect(reachedBy(front, 800, 600, box([-1, -1, -1], [1, 1, 1]))).toBe(true);
    expect(reachedBy(front, 800, 600, box([-50, -50, -50], [50, 50, 50]))).toBe(true); // larger than the frame
    expect(reachedBy(front, 800, 600, box([30, 0, 0], [40, 5, 5]))).toBe(false); // beside it
    expect(reachedBy(front, 800, 600, box([0, 0, 20], [5, 5, 30]))).toBe(false); // above it
    expect(reachedBy(front, 800, 600, box([-1, 500, -1], [1, 600, 1]))).toBe(true); // far behind the point: depth is not asked
    // a box a third of a pixel to the right of the frame is reached (a line on it colours a column of the picture), one two pixels off is not
    const pixel = 20 / 800;
    expect(reachedBy(front, 800, 600, box([10 + 0.3 * pixel, 0, 0], [12, 1, 1]))).toBe(true);
    expect(reachedBy(front, 800, 600, box([10 + 2 * pixel, 0, 0], [12, 1, 1]))).toBe(false);
    expect(reachedBy(front, 800, 600, box([0, 0, -9], [1, 1, -7.5 - 0.3 * pixel]))).toBe(true);
    expect(reachedBy(front, 800, 600, box([0, 0, -9], [1, 1, -7.5 - 2 * pixel]))).toBe(false);
    // from iso a long thin bar along X passes above the corner of the frame: its rectangle across
    // the view covers the frame though nothing of the bar is in it, and it is kept
    const iso = { ...VIEWS.iso, detail: { at: [0, 0, 0] as Vec3, span: 4 } };
    const cam = cameraOf(iso, [], 800, 600);
    const bar = box([-20, 0, 3], [20, 0.1, 3.1]);
    const across = (point: Vec3): [number, number] => [dot(point, cam.right) - dot(cam.center, cam.right), dot(point, cam.up) - dot(cam.center, cam.up)];
    // the frame is 2 by 1.5 mm about the middle; no point of the bar along its length is in it
    for (let t = 0; t <= 1000; t++) {
      for (const [y, z] of [[0, 3], [0.1, 3], [0, 3.1], [0.1, 3.1]]) {
        const [u, v] = across([-20 + (40 * t) / 1000, y, z]);
        expect(Math.abs(u) > 2.05 || Math.abs(v) > 1.55).toBe(true);
      }
    }
    expect(reachedBy(iso, 800, 600, bar)).toBe(true);
    // posed: a box far off, moved into the frame by its transform
    const moved = { matrix: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] as [Vec3, Vec3, Vec3], translation: [-100, 0, 0] as Vec3 };
    expect(reachedBy(front, 800, 600, box([99, 0, 0], [101, 1, 1]))).toBe(false);
    expect(reachedBy(front, 800, 600, placedCorners({ min: [99, 0, 0], max: [101, 1, 1] }, moved))).toBe(true);
    // without a detail the view is fitted: every box
    expect(reachedBy(VIEWS.front, 800, 600, box([1e4, 1e4, 1e4], [1e4 + 1, 1e4 + 1, 1e4 + 1]))).toBe(true);
  });
});

describe('the pixels of a picture', () => {
  it('the rows read back from the bottom up are turned top down; a row keeps its order', () => {
    // 2 wide, 3 high: the pixel (column, row from the bottom) holds [10·row + column, 0, 0, 255]
    const pixels = new Uint8Array(4 * 2 * 3);
    for (let row = 0; row < 3; row++) for (let column = 0; column < 2; column++) pixels.set([10 * row + column, 0, 0, 255], 4 * (2 * row + column));
    const image = topDown(pixels, 2, 3);
    expect(Array.from(image).filter((_, index) => index % 4 === 0)).toEqual([20, 21, 10, 11, 0, 1]);
    expect(image).toHaveLength(pixels.length);
    expect(Array.from(image).filter((_, index) => index % 4 === 3)).toEqual([255, 255, 255, 255, 255, 255]);
    expect(Array.from(pixels.subarray(0, 4))).toEqual([0, 0, 0, 255]); // what was read is left as it was
  });

  it('a cut keeps the side its normal points away from', () => {
    // cut away what lies above z = 6
    const { normal, constant } = keptSide({ origin: [3, 4, 6], normal: [0, 0, 1] });
    const kept = (point: Vec3): boolean => normal[0] * point[0] + normal[1] * point[1] + normal[2] * point[2] + constant >= 0;
    expect(kept([0, 0, 5])).toBe(true);
    expect(kept([100, -50, 6])).toBe(true); // in the plane
    expect(kept([0, 0, 7])).toBe(false);
    // a plane that leans
    const slanted = keptSide({ origin: [1, 1, 1], normal: [Math.SQRT1_2, 0, Math.SQRT1_2] });
    // oxlint-disable-next-line oxc/erasing-op -- the plane's equation at the point (0, 0, 0), written out
    expect(slanted.normal[0] * 0 + slanted.normal[2] * 0 + slanted.constant).toBeGreaterThan(0); // the origin of the model is kept
    expect(slanted.normal[0] * 5 + slanted.normal[2] * 5 + slanted.constant).toBeLessThan(0);
  });
});
