// The rasteriser of the server's picture (D82): the floor of the shade against the names of the
// palette, the faces, the edges, the cut and its fill, a transform. Pixels are compared, never the
// bytes of a whole picture.
import type { Solid, Vec3 } from '@trymesh/engine';
import { describe, expect, it } from 'vitest';
import { BACKGROUND, EDGE_COLOR, type Fill, type LineSet, PALETTE, type PictureModel, colorName, fittedCamera } from '../src/picture';
import { SHADE_FLOOR, rasterPicture } from '../src/picture/raster';

const rgbOf = (color: number): number[] => [(color >> 16) & 255, (color >> 8) & 255, color & 255];
const times = (color: number, factor: number): number[] => rgbOf(color).map((value) => Math.round(value * factor));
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
const shadeOf = (normal: Vec3): number => SHADE_FLOOR + (1 - SHADE_FLOOR) * Math.max(0, dot(unit(normal), LIGHT_TOP));
const model = (bodies: PictureModel['bodies'], extra: Partial<PictureModel> = {}): PictureModel => ({ bodies, lines: [], fills: [], ...extra });

describe('the shade of a face and the names of the palette', () => {
  it('no colour of the palette takes the name of another entry at any shade a face is drawn in', () => {
    expect(SHADE_FLOOR).toBe(0.88);
    const names = PALETTE.map((entry) => entry.name);
    for (const entry of PALETTE) {
      for (let step = 0; SHADE_FLOOR + step / 100 <= 1 + 1e-9; step++) {
        const [r, g, b] = times(entry.color, Math.min(1, SHADE_FLOOR + step / 100));
        const name = colorName((r << 16) | (g << 8) | b);
        expect(names.filter((other) => other !== entry.name), `${entry.name} at ${SHADE_FLOOR + step / 100}`).not.toContain(name);
      }
    }
  });

  it('a face turned from the light has exactly the colour times SHADE_FLOOR; one turned to it is lighter, as the formula says', () => {
    // two steep quads side by side seen from the top: one faces away from the light (normal −1, −1, 0.3), one to it
    const away: Vec3 = [-1, -1, 0.3];
    const toward: Vec3 = [1, 1, 0.3];
    const quad = (x0: number, normal: Vec3): Solid => {
      const z = (x: number, y: number): number => -(normal[0] * x + normal[1] * y) / normal[2];
      return mesh([{ corners: [[x0, 0, z(x0, 0)], [x0 + 10, 0, z(x0 + 10, 0)], [x0 + 10, 10, z(x0 + 10, 10)], [x0, 10, z(x0, 10)]], out: normal }]);
    };
    expect(dot(unit(away), LIGHT_TOP)).toBeLessThan(0);
    const color = PALETTE[7].color; // pink, the entry nearest to the floor
    const { rgb } = rasterPicture(model([{ solid: quad(0, away), color }, { solid: quad(20, toward), color }]), TOP, 300, 100);
    const cam = fittedCamera(TOP.from, TOP.up, [{ solid: quad(0, away) }, { solid: quad(20, toward) }], 300, 100);
    const at = (x: number, y: number): number[] => pixel(rgb, 300, Math.floor(150 + (x - cam.center[0]) / cam.scale), Math.floor(50 - (y - cam.center[1]) / cam.scale));
    expect(at(5, 5)).toEqual(times(color, SHADE_FLOOR));
    expect(at(25, 5)).toEqual(times(color, shadeOf(toward)));
    expect(at(25, 5)[0]).toBeGreaterThan(at(5, 5)[0]);
  });
});

describe('faces', () => {
  it('a box from the top is a rectangle of its colour on the background, at the scale of the fitted camera', () => {
    const solid = box([-5, -10, 0], [5, 10, 5]);
    const color = PALETTE[0].color;
    const { rgb, scale } = rasterPicture(model([{ solid, color }]), TOP, 200, 200);
    expect(scale).toBe(fittedCamera(TOP.from, TOP.up, [{ solid }], 200, 200).scale);
    expect(scale).toBeCloseTo(20 / 180, 12);
    const face = times(color, shadeOf([0, 0, 1]));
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
    expect(pixel(rgb, 100, 50, 50)).toEqual(times(PALETTE[1].color, shadeOf([0, 0, 1])));
    expect(pixel(rgb, 100, 50 + 30, 50)).toEqual(times(PALETTE[0].color, shadeOf([0, 0, 1])));
  });

  it('faces of two bodies in one plane: the body drawn first wins the overlap, in one colour (review of D82)', () => {
    const [first, second] = [box([-10, -5, 0], [4, 5, 5]), box([-4, -5, 0], [10, 5, 5])];
    for (const [a, b] of [[0, 1], [1, 0]]) {
      const { rgb } = rasterPicture(model([{ solid: a === 0 ? first : second, color: PALETTE[a].color }, { solid: a === 0 ? second : first, color: PALETTE[b].color }]), TOP, 200, 100);
      const cam = fittedCamera(TOP.from, TOP.up, [{ solid: first }, { solid: second }], 200, 100);
      const face = times(PALETTE[a].color, shadeOf([0, 0, 1]));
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
    expect(at(0)).toEqual(times(PALETTE[0].color, shadeOf([0, 0, 1])));
    expect(at(30)).toEqual(times(PALETTE[1].color, shadeOf([0, 0, 1])));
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
    expect(pixel(rgb, 200, 100, 100)).toEqual(times(PALETTE[3].color, shadeOf([0, 0, 1])));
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
    expect(pixel(rgb, 100, 30, 50)).toEqual(times(PALETTE[2].color, shadeOf([0, 0, 1])));
    expect(pixel(rgb, 100, 70, 50)).toEqual(rgbOf(BACKGROUND));
    // the plane is seen edge on from the top: not filled
    for (let x = 0; x < 100; x++) expect(pixel(rgb, 100, x, 50)).not.toEqual(rgbOf(0x123456));
  });

  it('shows the fill in its colour from the side that is removed, and none from the side that is kept', () => {
    const removed = rasterPicture(cut, RIGHT, 100, 100);
    expect(pixel(removed.rgb, 100, 50, 50)).toEqual(rgbOf(0x123456));
    const kept = rasterPicture(cut, LEFT, 100, 100);
    expect(pixel(kept.rgb, 100, 50, 50)).not.toEqual(rgbOf(0x123456));
    expect(pixel(kept.rgb, 100, 50, 50)[0]).toBeGreaterThanOrEqual(Math.round(rgbOf(PALETTE[2].color)[0] * SHADE_FLOOR));
    // without the fill the inside of the body shows through the cut, lit from its other side
    const open = rasterPicture(model([{ solid, color: PALETTE[2].color }], { clip }), RIGHT, 100, 100);
    expect(pixel(open.rgb, 100, 50, 50)).not.toEqual(rgbOf(BACKGROUND));
  });
});
