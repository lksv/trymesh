// Spike of a picture of the model drawn without the app (docs/decisions/D85-picture-detail/spike.md).
// It was written on 2026-11-28 for the row "A picture of the model without the app" of
// docs/backlog.md, to ask whether a rasteriser in plain TypeScript, with no library, draws the
// bodies of the engine well enough for an AI to check a shape by, and at what cost. While it was
// measured `master` took the row as D82 (`packages/mcp/src/picture/`: `rasterPicture`, `pngOf`,
// `serverView`). So the spike has two halves: tests 1 to 7 measure a prototype of its own, which
// lives in this file and is not engine code; tests 8 and 9 draw the same models with the
// rasteriser of D82 beside it and ask what the picture of the server still lacks.
// What a picture holds is the same in both: `imageRequest` of the operation `view_image` turns the
// arguments into a request, `pictureModel` turns the request into bodies in colours, lines and
// fills, and `fittedCamera` fits the view.
// Run from the repository root: npx vitest run --config spikes/vitest.config.ts spikes/picture.spike.ts
// The default run writes nothing: it is one of the checks before a commit, so it keeps what is
// quick and guards something: tests 1 to 9 with every picture drawn once.
// PICTURE_SPIKE_OUT=<directory> writes the sample pictures there (PNG).
// PICTURE_SPIKE_FULL=1 adds the synthetic meshes of 14 000 and 4 000 000 triangles, one and nine
// samples a pixel, the pictures of 1600 by 1200 and the stack of a hundred plates of test 8, and
// five repeats for the times: those are the record of a measurement, not a guard.
// Tests 10 to 15 ("round 2", 2026-11-29) drew with a copy of the rasteriser of D82 patched at run
// time by replacements of its text. Part 1 of the implementation of D85 edited the lines they
// replaced, and retired them: they measured packages/mcp/src/picture/raster.ts as it stood at
// 1ed7b8d, and their record is in spike.md ("Round 2"). Git has them.
// Since part 2 of D85 the rasteriser draws a colour from its own floor (`shadeFloor`) and a cut
// at 0.6 of its colour: test 8, titled as D82's rasteriser beside the prototype, draws with
// `rasterPicture` as it now is, so its `d82-*` pictures have D85's shade (the silhouettes, the
// times and the areas it measures do not depend on the shade; the sizes of its PNG a little). Test 9 still draws D82's one floor,
// which `SHADE_FLOOR` keeps as the highest floor (0.88).
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { expect, test } from 'vitest';
import { createPakoDeflater } from '../packages/deflate-pako/src/index';
import { type Command, type Engine, type EngineState, type Id, type RigidTransform, type Solid, type Vec3, checkArgs, crc32 } from '../packages/engine/src/index';
import { type FittedCamera, PALETTE, type PictureModel, SHADE_FLOOR, colorName, fittedCamera, pictureModel, pngOf, rasterPicture } from '../packages/mcp/src/picture/index';
import { VIEWS, VIEW_IMAGE_ARGS, type ViewCamera, type ViewImageArgs, imageRequest } from '../packages/mcp/src/view-image';
import { bodiesAndHoles, parametersAndGearSketch } from '../packages/scenarios/test/joint';
import { newEngine, run } from '../packages/scenarios/test/kit';
import { blindHole, bore, box, chamfer, hole, m6, rod, rodSide, thread, top } from '../packages/scenarios/test/thread-kit';

const OUT = process.env.PICTURE_SPIKE_OUT;
const FULL = process.env.PICTURE_SPIKE_FULL === '1';
const REPEATS = FULL ? 5 : 1; // the full run records the smallest of five times (the first run of a size pays for the compiler)
const deflater = createPakoDeflater();

// ---------------------------------------------------------------- the rasteriser

const BACKGROUND = 0xf2f4f7; // that of the app's view
// The light, in the coordinates of the camera (right, up, towards the observer): that of the app's
// pictures (viewport.ts, `lit`), as a plain Lambert term over an ambient one.
const LIGHT = ((x: number, y: number, z: number): Vec3 => {
  const length = Math.sqrt(x * x + y * y + z * z);
  return [x / length, y / length, z / length];
})(0.4, 0.7, 1);
const AMBIENT = 0.5;
const DIFFUSE = 0.56;
const INSIDE = 0.55; // a back face seen through a cut: the colour of its body this much darker, unlit

export interface Drawn {
  width: number;
  height: number;
  rgb: Uint8Array; // 3 bytes per pixel, rows from the top
  triangles: number; // given
  filled: number; // triangles that reached the scan
  samples: number;
  cap: { both: number; onlyFill: number; onlyInside: number }; // samples of the cut: by the loops, by the back faces
  ms: { bodies: number; outline: number; lines: number; fills: number; resolve: number; total: number };
}
export interface DrawOptions {
  ss: number; // samples per pixel along each axis
  lines: boolean; // the lines of the model (named edges, helices, the rim of a cut), tested against the depth
  outline: boolean; // from the buffers: where the body changes or the depth jumps
  fills: boolean; // the cut filled by the loops of the model
  inside: boolean; // the cut filled where a back face is the nearest thing kept
  // The shade of D82: a face is its colour times floor + (1 − floor) · max(0, n · l), with the
  // floor of its colour. Without it the shade of the prototype, 0.5 + 0.56 · max(0, n · l).
  floor?: (color: number) => number;
}
export const DEFAULTS: DrawOptions = { ss: 2, lines: true, outline: true, fills: true, inside: true };

// Draws the model of a picture into pixels. A parallel view: a point p of the model lands at
// x = (p − center)·right / scale, y = (p − center)·up / scale, and its depth is (p − center)·back,
// larger towards the observer. `ss`² samples per pixel, averaged at the end.
// Only + − × ÷ and the square root are used on the way to a pixel: all of them are exactly rounded
// by IEEE 754, so the same model gives the same pixels on every machine.
export function draw(model: PictureModel, camera: FittedCamera, width: number, height: number, options: DrawOptions = DEFAULTS): Drawn {
  const started = performance.now();
  const { ss } = options;
  const [W, H] = [width * ss, height * ss];
  const k = ss / camera.scale; // samples per millimetre
  const depth = new Float32Array(W * H).fill(-Infinity);
  // 0xBBRRGGBB: the colour of the sample and, above it, which body it belongs to (0: none, the
  // place of the body + 1; 255 for a cut)
  const color = new Uint32Array(W * H);
  const { right, up, back, center } = camera;
  const clip = model.clip;
  let [given, filled] = [0, 0];

  // ---- bodies
  let t0 = performance.now();
  model.bodies.forEach((body, place) => {
    const { positions, triangles } = body.solid;
    const count = positions.length / 3;
    const [sx, sy, sd] = [new Float64Array(count), new Float64Array(count), new Float64Array(count)];
    const sh = clip ? new Float64Array(count) : undefined; // the height above the plane of the cut: above is cut away
    const t = body.transform;
    for (let i = 0; i < count; i++) {
      let x = positions[3 * i];
      let y = positions[3 * i + 1];
      let z = positions[3 * i + 2];
      if (t) {
        const [a, b, c] = t.matrix;
        const [px, py, pz] = [x, y, z];
        x = a[0] * px + a[1] * py + a[2] * pz + t.translation[0];
        y = b[0] * px + b[1] * py + b[2] * pz + t.translation[1];
        z = c[0] * px + c[1] * py + c[2] * pz + t.translation[2];
      }
      if (sh && clip) sh[i] = (x - clip.origin[0]) * clip.normal[0] + (y - clip.origin[1]) * clip.normal[1] + (z - clip.origin[2]) * clip.normal[2];
      x -= center[0];
      y -= center[1];
      z -= center[2];
      sx[i] = (x * right[0] + y * right[1] + z * right[2]) * k + W / 2;
      sy[i] = H / 2 - (x * up[0] + y * up[1] + z * up[2]) * k;
      sd[i] = x * back[0] + y * back[1] + z * back[2];
    }
    const [r0, g0, b0] = [(body.color >> 16) & 255, (body.color >> 8) & 255, body.color & 255];
    const floor = options.floor?.(body.color);
    const id = (place + 1) << 24;
    const inside = id | (Math.round(r0 * INSIDE) << 16) | (Math.round(g0 * INSIDE) << 8) | Math.round(b0 * INSIDE);
    given += triangles.length / 3;
    for (let f = 0; f < triangles.length; f += 3) {
      let i0 = triangles[f];
      let i1 = triangles[f + 1];
      let i2 = triangles[f + 2];
      // twice the area on the screen; the rows run down, so a face seen from outside is negative
      const area = (sx[i1] - sx[i0]) * (sy[i2] - sy[i0]) - (sx[i2] - sx[i0]) * (sy[i1] - sy[i0]);
      if (area === 0 || !(area === area)) continue;
      const front = area < 0;
      if (!front && !clip) continue; // a closed body never shows a back face
      if (sh && sh[i0] > 0 && sh[i1] > 0 && sh[i2] > 0) continue; // all of it cut away
      // the normal in the coordinates of the camera (millimetres), from the edges on the screen
      const e1x = (sx[i1] - sx[i0]) / k;
      const e1y = (sy[i0] - sy[i1]) / k;
      const e1z = sd[i1] - sd[i0];
      const e2x = (sx[i2] - sx[i0]) / k;
      const e2y = (sy[i0] - sy[i2]) / k;
      const e2z = sd[i2] - sd[i0];
      const nx = e1y * e2z - e1z * e2y;
      const ny = e1z * e2x - e1x * e2z;
      const nz = e1x * e2y - e1y * e2x;
      const length = Math.sqrt(nx * nx + ny * ny + nz * nz);
      if (!(length > 0)) continue;
      let packed = inside;
      if (front) {
        const lit = Math.max(0, (nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]) / length);
        const shade = floor === undefined ? AMBIENT + DIFFUSE * lit : floor + (1 - floor) * lit;
        packed = id | (Math.min(255, Math.round(r0 * shade)) << 16) | (Math.min(255, Math.round(g0 * shade)) << 8) | Math.min(255, Math.round(b0 * shade));
      }
      // the depth and the height above the cut as planes over the screen
      const ax = sx[i0];
      const ay = sy[i0];
      const ux = sx[i1] - ax;
      const uy = sy[i1] - ay;
      const vx = sx[i2] - ax;
      const vy = sy[i2] - ay;
      const dgx = ((sd[i1] - sd[i0]) * vy - (sd[i2] - sd[i0]) * uy) / area;
      const dgy = ((sd[i2] - sd[i0]) * ux - (sd[i1] - sd[i0]) * vx) / area;
      const cutThrough = sh !== undefined && (sh[i0] > 0 || sh[i1] > 0 || sh[i2] > 0);
      const hgx = cutThrough && sh ? ((sh[i1] - sh[i0]) * vy - (sh[i2] - sh[i0]) * uy) / area : 0;
      const hgy = cutThrough && sh ? ((sh[i2] - sh[i0]) * ux - (sh[i1] - sh[i0]) * vx) / area : 0;
      const h0 = cutThrough && sh ? sh[i0] : 0;
      const d0 = sd[i0];
      // by rows: the corners from the top down. A side shared by two triangles is walked from the
      // same corner by the same expression in both, so they neither overlap nor leave a gap.
      let swap: number;
      if (sy[i1] < sy[i0]) {
        swap = i0;
        i0 = i1;
        i1 = swap;
      }
      if (sy[i2] < sy[i0]) {
        swap = i0;
        i0 = i2;
        i2 = swap;
      }
      if (sy[i2] < sy[i1]) {
        swap = i1;
        i1 = i2;
        i2 = swap;
      }
      const x0 = sx[i0];
      const y0 = sy[i0];
      const x1 = sx[i1];
      const y1 = sy[i1];
      const x2 = sx[i2];
      const y2 = sy[i2];
      const rowFrom = Math.max(0, Math.ceil(y0 - 0.5));
      const rowTo = Math.min(H - 1, Math.ceil(y2 - 0.5) - 1);
      if (rowTo < rowFrom) continue;
      filled++;
      const long = (x2 - x0) / (y2 - y0);
      const upper = y1 > y0 ? (x1 - x0) / (y1 - y0) : 0;
      const lower = y2 > y1 ? (x2 - x1) / (y2 - y1) : 0;
      for (let row = rowFrom; row <= rowTo; row++) {
        const yc = row + 0.5;
        const xa = x0 + (yc - y0) * long;
        const xb = yc < y1 ? x0 + (yc - y0) * upper : x1 + (yc - y1) * lower;
        const from = Math.max(0, Math.ceil((xa < xb ? xa : xb) - 0.5));
        const to = Math.min(W - 1, Math.ceil((xa < xb ? xb : xa) - 0.5) - 1);
        let d = d0 + (from + 0.5 - ax) * dgx + (yc - ay) * dgy;
        let h = h0 + (from + 0.5 - ax) * hgx + (yc - ay) * hgy;
        for (let at = row * W + from, end = row * W + to; at <= end; at++, d += dgx, h += hgx) {
          if (d > depth[at] && !(cutThrough && h > 0)) {
            depth[at] = d;
            color[at] = packed;
          }
        }
      }
    }
  });
  const msBodies = performance.now() - t0;

  // ---- the cut. What a sample of the screen shows of the plane of the cut, when the plane is not
  // seen edge-on: its depth there.
  const cap = { both: 0, onlyFill: 0, onlyInside: 0 };
  t0 = performance.now();
  const toScreen = (p: Vec3): Vec3 => {
    const [x, y, z] = [p[0] - center[0], p[1] - center[1], p[2] - center[2]];
    return [(x * right[0] + y * right[1] + z * right[2]) * k + W / 2, H / 2 - (x * up[0] + y * up[1] + z * up[2]) * k, x * back[0] + y * back[1] + z * back[2]];
  };
  // a back face that is the nearest thing kept is the inside of its body: the cut, at the depth of
  // the plane (so that an edge buried in the material behind it is not drawn over it)
  const insideOf = new Uint8Array(options.inside && clip ? W * H : 0);
  if (clip && options.inside) {
    // the depth of the plane over the screen: n·(p − o) = 0 with p = center + x·right + y·up + d·back
    const nb = clip.normal[0] * back[0] + clip.normal[1] * back[1] + clip.normal[2] * back[2];
    if (Math.abs(nb) > 1e-9) {
      const nr = clip.normal[0] * right[0] + clip.normal[1] * right[1] + clip.normal[2] * right[2];
      const nu = clip.normal[0] * up[0] + clip.normal[1] * up[1] + clip.normal[2] * up[2];
      const no = clip.normal[0] * (clip.origin[0] - center[0]) + clip.normal[1] * (clip.origin[1] - center[1]) + clip.normal[2] * (clip.origin[2] - center[2]);
      for (let row = 0; row < H; row++) {
        for (let col = 0; col < W; col++) {
          const at = row * W + col;
          const packed = color[at];
          if (packed === 0) continue;
          const body = model.bodies[(packed >>> 24) - 1];
          const [r0, g0, b0] = [(body.color >> 16) & 255, (body.color >> 8) & 255, body.color & 255];
          const flat = (Math.round(r0 * INSIDE) << 16) | (Math.round(g0 * INSIDE) << 8) | Math.round(b0 * INSIDE);
          if ((packed & 0xffffff) !== flat) continue; // lit: a front face. (A front face lit to exactly the unlit shade is taken for the inside; the engine code keeps a flag instead.)
          insideOf[at] = 1;
          depth[at] = (no - ((col + 0.5 - W / 2) / k) * nr - ((H / 2 - row - 0.5) / k) * nu) / nb;
        }
      }
    }
  }
  const msInside = performance.now() - t0;

  // ---- an outline from the buffers: where the body of two neighbouring samples differs, or the
  // depth jumps by more than a steep face explains
  t0 = performance.now();
  const edge = new Uint8Array(options.outline || options.lines ? W * H : 0); // 1: a line is drawn here
  if (options.outline) {
    const jump = 8 / k + 0.02; // millimetres between neighbours: a face steeper than 83° from facing, or a step
    // the line belongs to the nearer of the two samples, and with several samples per pixel it is two samples wide
    const between = (at: number, other: number, step: number): void => {
      const [a, b] = [color[at] >>> 24, color[other] >>> 24];
      if (a === 0 && b === 0) return;
      if (a === b && !(Math.abs(depth[at] - depth[other]) > jump)) return;
      if (depth[at] >= depth[other]) {
        edge[at] = 1;
        if (ss > 1) edge[at - step] = 1;
      } else {
        edge[other] = 1;
        if (ss > 1) edge[other + step] = 1;
      }
    };
    for (let row = 1; row < H - 2; row++) {
      for (let at = row * W + 1, end = row * W + W - 2; at < end; at++) {
        between(at, at + 1, 1);
        between(at, at + W, W);
      }
    }
  }
  const msOutline = performance.now() - t0;

  // ---- lines, tested against the depth of the bodies: a line lies on the face it bounds, so it is
  // hidden only when everything about it is nearer than it by more than a face explains
  const lineColor = new Uint32Array(options.lines ? W * H : 0);
  const stroke = (segments: ArrayLike<number>, packed: number, widthPx: number): void => {
    const half = Math.max(0.5, (widthPx * ss) / 2);
    const bias = 2 / k + 0.01; // millimetres: two samples of a face at 45° to the view
    for (let i = 0; i + 5 < segments.length; i += 6) {
      const a = toScreen([segments[i], segments[i + 1], segments[i + 2]]);
      const b = toScreen([segments[i + 3], segments[i + 4], segments[i + 5]]);
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
      const steep = Math.abs(dy) > Math.abs(dx);
      // walked along its longer side on the screen; across it, `half` on either side
      const [p0, q0, p1, q1] = steep ? [a[1], a[0], b[1], b[0]] : [a[0], a[1], b[0], b[1]];
      const [lo, hi] = p0 < p1 ? [p0, p1] : [p1, p0];
      const span = p1 - p0;
      const reach = half * Math.sqrt(1 + (span === 0 ? 0 : ((q1 - q0) / span) * ((q1 - q0) / span)));
      const limitP = steep ? H : W;
      const limitQ = steep ? W : H;
      for (let p = Math.max(0, Math.ceil(lo - 0.5)); p <= Math.min(limitP - 1, Math.ceil(hi - 0.5) - (span === 0 ? 0 : 1)); p++) {
        const s = span === 0 ? 0 : (p + 0.5 - p0) / span;
        const q = q0 + s * (q1 - q0);
        const d = a[2] + s * (b[2] - a[2]);
        const middle = Math.min(limitQ - 1, Math.max(0, Math.floor(q)));
        // visible where the line is not behind the middle sample or one of its four neighbours
        const [stepP, stepQ] = steep ? [W, 1] : [1, W];
        const at = steep ? p * W + middle : middle * W + p;
        let behind = depth[at];
        if (p > 0 && depth[at - stepP] < behind) behind = depth[at - stepP];
        if (p < limitP - 1 && depth[at + stepP] < behind) behind = depth[at + stepP];
        if (middle > 0 && depth[at - stepQ] < behind) behind = depth[at - stepQ];
        if (middle < limitQ - 1 && depth[at + stepQ] < behind) behind = depth[at + stepQ];
        if (d + bias < behind) continue;
        for (let across = Math.max(0, Math.ceil(q - reach - 0.5)); across <= Math.min(limitQ - 1, Math.ceil(q + reach - 0.5) - 1); across++) lineColor[steep ? p * W + across : across * W + p] = packed | 0xff000000;
      }
    }
  };
  t0 = performance.now();
  if (options.lines) for (const set of model.lines) if (!set.overFills) stroke(set.segments, set.color, set.width);
  let msLines = performance.now() - t0;

  // ---- the fills of the cut: the loops of every region by rows, in and out at every crossing
  t0 = performance.now();
  if (options.fills) {
    for (const fill of model.fills) {
      const edges: number[] = []; // x0, y0, x1, y1 on the screen, top first
      let plane: [Vec3, Vec3, Vec3] | undefined;
      const { frame } = fill;
      const at = (u: number, v: number): Vec3 => toScreen([frame.origin[0] + u * frame.x[0] + v * frame.y[0], frame.origin[1] + u * frame.x[1] + v * frame.y[1], frame.origin[2] + u * frame.x[2] + v * frame.y[2]]);
      plane = [at(0, 0), at(1, 0), at(0, 1)];
      let [top, bottom] = [Infinity, -Infinity];
      for (const loop of fill.loops) {
        for (let i = 0, j = loop.length - 2; i < loop.length; j = i, i += 2) {
          const [p, q] = [at(loop[j], loop[j + 1]), at(loop[i], loop[i + 1])];
          if (p[1] === q[1]) continue;
          if (p[1] < q[1]) edges.push(p[0], p[1], q[0], q[1]);
          else edges.push(q[0], q[1], p[0], p[1]);
          top = Math.min(top, p[1], q[1]);
          bottom = Math.max(bottom, p[1], q[1]);
        }
      }
      // the depth of the plane over the screen, from three of its points
      const [o, px, py] = plane;
      const det = (px[0] - o[0]) * (py[1] - o[1]) - (py[0] - o[0]) * (px[1] - o[1]);
      if (Math.abs(det) < 1e-9) continue; // seen edge-on
      const dgx = ((px[2] - o[2]) * (py[1] - o[1]) - (py[2] - o[2]) * (px[1] - o[1])) / det;
      const dgy = ((py[2] - o[2]) * (px[0] - o[0]) - (px[2] - o[2]) * (py[0] - o[0])) / det;
      const packed = 0xff000000 | fill.color;
      const crossings: number[] = [];
      for (let row = Math.max(0, Math.ceil(top - 0.5)); row <= Math.min(H - 1, Math.ceil(bottom - 0.5) - 1); row++) {
        const yc = row + 0.5;
        crossings.length = 0;
        for (let e = 0; e < edges.length; e += 4) if (edges[e + 1] <= yc && yc < edges[e + 3]) crossings.push(edges[e] + ((yc - edges[e + 1]) * (edges[e + 2] - edges[e])) / (edges[e + 3] - edges[e + 1]));
        crossings.sort((p, q) => p - q);
        for (let c = 0; c + 1 < crossings.length; c += 2) {
          for (let col = Math.max(0, Math.ceil(crossings[c] - 0.5)); col <= Math.min(W - 1, Math.ceil(crossings[c + 1] - 0.5) - 1); col++) {
            const index = row * W + col;
            const d = o[2] + (col + 0.5 - o[0]) * dgx + (yc - o[1]) * dgy;
            // nothing kept is in front of the plane where the cut is seen; a body in front hides it
            if (d + 1e-3 + 1 / k < depth[index] && !insideOf[index]) continue;
            color[index] = packed;
            depth[index] = Math.max(depth[index], d);
            lineColor[index] = 0;
            edge[index] = 0;
            if (insideOf[index]) insideOf[index] = 2;
            else cap.onlyFill++;
          }
        }
      }
    }
    for (let i = 0; i < insideOf.length; i++) {
      if (insideOf[i] === 2) cap.both++;
      else if (insideOf[i] === 1) cap.onlyInside++;
    }
  }
  const msFills = performance.now() - t0 + msInside;
  t0 = performance.now();
  if (options.lines) for (const set of model.lines) if (set.overFills) stroke(set.segments, set.color, set.width);
  msLines += performance.now() - t0;

  // ---- the samples of a pixel averaged
  t0 = performance.now();
  const rgb = new Uint8Array(width * height * 3);
  const [br, bg, bb] = [(BACKGROUND >> 16) & 255, (BACKGROUND >> 8) & 255, BACKGROUND & 255];
  const EDGE = 0x26303c; // COLOR.edge of the app
  const per = ss * ss;
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let j = 0; j < ss; j++) {
        for (let i = 0, at = (row * ss + j) * W + col * ss; i < ss; i++, at++) {
          const packed = options.lines && lineColor[at] !== 0 ? lineColor[at] : edge.length && edge[at] ? EDGE | 0xff000000 : color[at];
          if (packed >>> 24 === 0) {
            r += br;
            g += bg;
            b += bb;
          } else {
            r += (packed >> 16) & 255;
            g += (packed >> 8) & 255;
            b += packed & 255;
          }
        }
      }
      const out = 3 * (row * width + col);
      // the nearest whole number, halves up: integers only
      rgb[out] = (2 * r + per) / (2 * per);
      rgb[out + 1] = (2 * g + per) / (2 * per);
      rgb[out + 2] = (2 * b + per) / (2 * per);
    }
  }
  const msResolve = performance.now() - t0;
  return { width, height, rgb, triangles: given, filled, samples: W * H, cap, ms: { bodies: msBodies, outline: msOutline, lines: msLines, fills: msFills, resolve: msResolve, total: performance.now() - started } };
}

// ---------------------------------------------------------------- the PNG

// A PNG (ISO/IEC 15948, the W3C recommendation of 2003) of 8 bits per channel, truecolour without
// alpha: the signature, IHDR, one IDAT, IEND. The data of IDAT is a zlib stream (RFC 1950): two
// bytes of header, a DEFLATE stream (RFC 1951) and the Adler-32 of what it holds. The DEFLATE
// stream comes from the port `Deflater`; without one it is written in stored blocks, which need no
// compressor. `filter`: the filter type every row is written with (0 none, 1 sub, 2 up), or for
// every row the one of the three whose bytes are smallest in sum (`least`).
export function png(rgb: Uint8Array, width: number, height: number, deflate: ((bytes: Uint8Array) => Uint8Array) | undefined, filter: 0 | 1 | 2 | 'least' = 0): Uint8Array {
  const stride = 3 * width;
  const raw = new Uint8Array(height * (1 + stride));
  const tried = [new Uint8Array(stride), new Uint8Array(stride), new Uint8Array(stride)];
  for (let row = 0; row < height; row++) {
    const to = row * (1 + stride);
    const from = row * stride;
    const kinds = filter === 'least' ? [0, 1, 2] : [filter];
    let [best, least] = [kinds[0], Infinity];
    for (const kind of kinds) {
      const out = tried[kind];
      let sum = 0;
      for (let i = 0; i < stride; i++) {
        const value = (rgb[from + i] - (kind === 1 ? (i >= 3 ? rgb[from + i - 3] : 0) : kind === 2 ? (row > 0 ? rgb[from + i - stride] : 0) : 0)) & 255;
        out[i] = value;
        sum += value < 128 ? value : 256 - value; // the rule of thumb of the PNG specification (12.8)
      }
      if (sum < least) [best, least] = [kind, sum];
    }
    raw[to] = best;
    raw.set(tried[best], to + 1);
  }
  const stream = deflate ? deflate(raw) : stored(raw);
  const data = new Uint8Array(2 + stream.length + 4);
  // CMF 0x78: deflate with a window of 32K. FLG: no dictionary, and the check bits that make the
  // two bytes a multiple of 31; its level bits say "default" for a compressor and "fastest" for none.
  data.set(deflate ? [0x78, 0x9c] : [0x78, 0x01]);
  data.set(stream, 2);
  new DataView(data.buffer).setUint32(2 + stream.length, adler32(raw));
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header.set([8, 2, 0, 0, 0], 8); // bit depth, colour type truecolour, compression, filter method, no interlace
  const chunks = [chunk('IHDR', header), chunk('IDAT', data), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(8 + chunks.reduce((sum, bytes) => sum + bytes.length, 0));
  out.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  let at = 8;
  for (const bytes of chunks) {
    out.set(bytes, at);
    at += bytes.length;
  }
  return out;
}
// A chunk: the length of its data, its type, the data, and the CRC-32 of the type and the data
// (the CRC of the ZIP of the engine: the same polynomial).
function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}
// A DEFLATE stream of stored blocks (RFC 1951, 3.2.4): each at most 65 535 bytes, with its length
// and the complement of its length.
export function stored(bytes: Uint8Array): Uint8Array {
  const blocks = Math.max(1, Math.ceil(bytes.length / 0xffff));
  const out = new Uint8Array(bytes.length + 5 * blocks);
  for (let block = 0, at = 0; block < blocks; block++) {
    const length = Math.min(0xffff, bytes.length - block * 0xffff);
    out[at] = block === blocks - 1 ? 1 : 0; // the last block; the type "stored"
    out[at + 1] = length & 255;
    out[at + 2] = length >> 8;
    out[at + 3] = ~length & 255;
    out[at + 4] = (~length >> 8) & 255;
    out.set(bytes.subarray(block * 0xffff, block * 0xffff + length), at + 5);
    at += 5 + length;
  }
  return out;
}
// RFC 1950, 8.2 and 9: two sums modulo 65 521, taken every 5552 bytes at the latest.
export function adler32(bytes: Uint8Array): number {
  let [a, b] = [1, 0];
  for (let at = 0; at < bytes.length; ) {
    const end = Math.min(bytes.length, at + 5552);
    for (; at < end; at++) {
      a += bytes[at];
      b += a;
    }
    a %= 65521;
    b %= 65521;
  }
  return ((b << 16) | a) >>> 0;
}

// What a reader makes of a PNG of this writer: the pixels back, with every checksum checked.
function decode(bytes: Uint8Array): { width: number; height: number; rgb: Uint8Array } {
  expect([...bytes.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks: { type: string; data: Uint8Array }[] = [];
  for (let at = 8; at < bytes.length; ) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    expect(view.getUint32(at + 8 + length)).toBe(crc32(bytes.subarray(at + 4, at + 8 + length)));
    chunks.push({ type, data: bytes.subarray(at + 8, at + 8 + length) });
    at += 12 + length;
  }
  expect(chunks.map((entry) => entry.type)).toEqual(['IHDR', 'IDAT', 'IEND']);
  const header = new DataView(chunks[0].data.buffer, chunks[0].data.byteOffset, 13);
  const [width, height] = [header.getUint32(0), header.getUint32(4)];
  const raw = inflateSync(chunks[1].data); // checks the header of zlib and the Adler-32
  const stride = 3 * width;
  const rgb = new Uint8Array(stride * height);
  for (let row = 0; row < height; row++) {
    const filter = raw[row * (1 + stride)];
    for (let i = 0; i < stride; i++) {
      const value = raw[row * (1 + stride) + 1 + i];
      rgb[row * stride + i] = filter === 0 ? value : filter === 1 ? value + (i >= 3 ? rgb[row * stride + i - 3] : 0) : value + (row > 0 ? rgb[(row - 1) * stride + i] : 0);
    }
  }
  return { width, height, rgb };
}

// ---------------------------------------------------------------- from a state to a picture

type Args = Partial<Pick<ViewImageArgs, 'bodies' | 'section' | 'colors'>> & { view?: keyof typeof VIEWS; width?: number; height?: number };
interface Shot {
  drawn: Drawn;
  model: PictureModel;
  camera: FittedCamera;
  view: ViewCamera;
  legend: ReturnType<typeof pictureModel>['bodies'];
  msModel: number;
}
// A picture as the operation `view_image` asks for it: its arguments checked and turned into
// a request (the section through the query `section`), the request into what the app draws.
// `detail`: the camera moved to a point of the model and showing `span` millimetres across, which
// no argument of the operation asks for today.
function shot(engine: Engine, args: Args, options: DrawOptions = DEFAULTS, detail?: { at: Vec3; span: number }): Shot {
  const state = engine.getState();
  const checked = checkArgs(VIEW_IMAGE_ARGS, args, { document: state.document, evaluation: state.evaluation });
  if (!checked.ok) throw new Error(checked.message);
  const started = performance.now();
  const request = imageRequest({ engine }, checked.value as ViewImageArgs, state);
  if ('ok' in request) throw new Error(request.error.message);
  const { model, bodies } = pictureModel(request);
  const msModel = performance.now() - started;
  const view = request.camera as ViewCamera;
  const fitted = fittedCamera(view.from, view.up, model.bodies, request.width, request.height);
  const camera = detail ? { ...fitted, center: detail.at, scale: detail.span / request.width } : fitted;
  return { drawn: draw(model, camera, request.width, request.height, options), model, camera, view, legend: bodies, msModel };
}
const fastest = (make: () => Shot): Shot => {
  let best = make();
  for (let i = 1; i < REPEATS; i++) {
    const next = make();
    if (next.drawn.ms.total < best.drawn.ms.total) best = next;
  }
  return best;
};
const fmt = (value: number, digits = 0): string => value.toFixed(digits);
const kb = (bytes: number): string => `${(bytes / 1024).toFixed(1)} kB`;
function table(title: string, head: string[], rows: string[][]): void {
  const width = head.map((cell, i) => Math.max(cell.length, ...rows.map((row) => row[i].length)));
  const line = (row: string[]): string => row.map((cell, i) => cell.padEnd(width[i])).join('  ');
  console.log(['', `== ${title} ==`, line(head), line(width.map((w) => '-'.repeat(w))), ...rows.map(line)].join('\n'));
}
function write(name: string, bytes: Uint8Array): void {
  if (!OUT) return;
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, `${name}.png`), bytes);
}
function save(name: string, drawn: Drawn): { bytes: Uint8Array; ms: number } {
  let bytes: Uint8Array = new Uint8Array(0);
  let ms = Infinity;
  for (let i = 0; i < REPEATS; i++) {
    const started = performance.now();
    bytes = png(drawn.rgb, drawn.width, drawn.height, deflater.deflate);
    ms = Math.min(ms, performance.now() - started);
  }
  write(name, bytes);
  return { bytes, ms };
}
const HEAD = ['picture', 'size', 'triangles', 'segments', 'model ms', 'bodies', 'outline', 'lines', 'cut', 'resolve', 'draw ms', 'PNG ms', 'PNG', 'base64'];
function row(name: string, s: Shot): string[] {
  const { bytes, ms } = save(name, s.drawn);
  return [
    name,
    `${s.drawn.width}x${s.drawn.height}`,
    String(s.drawn.triangles),
    String(s.model.lines.reduce((sum, set) => sum + set.segments.length / 6, 0)),
    fmt(s.msModel, 1),
    fmt(s.drawn.ms.bodies, 1),
    fmt(s.drawn.ms.outline, 1),
    fmt(s.drawn.ms.lines, 1),
    fmt(s.drawn.ms.fills, 1),
    fmt(s.drawn.ms.resolve, 1),
    fmt(s.drawn.ms.total, 1),
    fmt(ms, 1),
    kb(bytes.length),
    String(Math.ceil(bytes.length / 3) * 4),
  ];
}
const countOf = (drawn: Drawn, color: number): number => {
  let count = 0;
  const [r, g, b] = [(color >> 16) & 255, (color >> 8) & 255, color & 255];
  for (let i = 0; i < drawn.rgb.length; i += 3) if (drawn.rgb[i] === r && drawn.rgb[i + 1] === g && drawn.rgb[i + 2] === b) count++;
  return count;
};
const capText = (drawn: Drawn): string => {
  const { both, onlyFill, onlyInside } = drawn.cap;
  const total = both + onlyFill + onlyInside;
  return `${total} samples of the cut: ${both} by the loops and by the back faces, ${onlyFill} by the loops alone, ${onlyInside} by the back faces alone (${fmt((100 * (onlyFill + onlyInside)) / Math.max(1, total), 2)} % apart)`;
};
const XZ = { kind: 'base', plane: 'XZ' } as const;
const XY = { kind: 'base', plane: 'XY' } as const;
// The model cut by a base plane moved by `offset` along its normal; the normal of XZ is −Y, so the
// plane y = c is the offset −c, and what is cut away is what lies in front of it.
const cutBy = (plane: typeof XZ | typeof XY, offset: number): Args['section'] => ({ plane, offset, flip: false });

// ---------------------------------------------------------------- the models

// Each model is built once for the file.
const built = new Map<string, Engine>();
function once(key: string, make: () => Engine): Engine {
  let engine = built.get(key);
  if (!engine) built.set(key, (engine = make()));
  return engine;
}

// The document of an engine with its chord tolerance divided by `factor`, loaded into a new
// engine: the same model with more triangles. (No command changes the settings of a document.)
function finer(engine: Engine, factor: number): Engine {
  const { document } = engine.getState();
  const other = newEngine();
  const loaded = other.load(JSON.stringify({ ...document, settings: { ...document.settings, chordTolerance: document.settings.chordTolerance / factor } }));
  if (!loaded.ok) throw new Error(loaded.error.message);
  return other;
}
// A plain part: a plate with a block on it, a round boss with a chamfer, a hole through the boss
// and the plate, and a blind hole in the top of the block.
const plainPart = (): Engine => once('plain', buildPlainPart);
function buildPlainPart(): Engine {
  const engine = newEngine();
  run(
    engine,
    box('plate', 0, 0, 80, 50, 0, 8),
    box('block', 0, 0, 20, 50, 8, 30, 'add', 'plate'),
    rod('boss', 55, 25, 14, 8, 20, 'add', 'plate'),
    hole('through', [['h1', 55, 25]], 10, 'plate'),
    blindHole('pocket', 10, 25, 8, 30, -12, 'plate'),
    chamfer('edge', 'plate', [{ a: top('boss'), b: rodSide('boss') }], 2),
  );
  return engine;
}
// The bowl and its screw-on lid of packages/scenarios/test/thread-bowl.test.ts (modelled threads,
// 80 x 3 with two starts, a lead-in chamfer on the rim), the lid lifted by `lift`. `seated`: the
// thread of the lid turned to the phase that seats it on the bowl's; otherwise the default phase,
// with which the two threads collide when the lid is down.
const bowlAndLid = (lift: number, seated = true): Engine => once(`bowl ${lift} ${seated}`, () => buildBowlAndLid(lift, seated));
function buildBowlAndLid(lift: number, seated: boolean): Engine {
  const engine = newEngine();
  const depth = (5 * 3) / 16;
  const common = { diameter: 80, pitch: 3, flankAngle: 'deg(90)', starts: 2, hand: 'right', direction: 'backward', modelled: true } as const;
  run(
    engine,
    rod('bowl', 0, 0, 40, 0, 40),
    rod('pocket', 0, 0, 37, 3, 40, 'cut', 'bowl'),
    rod('lid', 0, 0, 44, 30 + lift, 43 + lift),
    rod('socket', 0, 0, 40 - depth + 0.3, 30 + lift, 40 + lift, 'cut', 'lid'),
    chamfer('leadIn', 'bowl', [{ a: top('bowl'), b: rodSide('bowl') }], 1),
  );
  const state = run(engine, thread('bowlThread', { body: 'bowl', faces: [rodSide('bowl')], ...common, length: 12 }));
  const bowlStart = state.evaluation.threads.filter((entry) => entry.feature === 'bowlThread')[0].origin[2];
  run(engine, thread('lidThread', { body: 'lid', faces: [rodSide('socket')], ...common, clearance: 0.3, ...(seated ? { phase: (-2 * Math.PI * (40 + lift - bowlStart)) / 6 } : {}) }));
  return engine;
}
// A plate 120 x 80 with four holes of 5 mm: two with a cosmetic M6 thread, one with a modelled
// one, one plain; and an M10 pin with a modelled thread standing on it.
const HOLES: [Id, number, number][] = [['a', 20, 20], ['b', 60, 20], ['c', 100, 20], ['d', 20, 60]];
function tappedPlate(): Engine {
  const engine = newEngine();
  run(
    engine,
    box('plate', 0, 0, 120, 80, 0, 10),
    hole('holes', HOLES, 5, 'plate'),
    rod('pin', 80, 55, 5, 10, 30, 'add', 'plate'),
    thread('cosmetic', m6('plate', [bore('holes', 'a'), bore('holes', 'b')])),
    thread('cut', m6('plate', [bore('holes', 'c')], { modelled: true })),
    thread('pinThread', { body: 'plate', faces: [rodSide('pin')], modelled: true, diameter: 10, pitch: 1.5, hand: 'right', direction: 'backward', length: 14 }),
  );
  return engine;
}
// The robot joint of scenario 9: eight bodies with gears.
function joint(): Engine {
  const engine = newEngine();
  parametersAndGearSketch(engine);
  bodiesAndHoles(engine);
  return engine;
}
// A closed mesh of about `count` triangles: a torus with a wavy tube, so that triangles hide one
// another and none is large. Not a body of the engine: only the drawing is timed on it.
function torus(count: number): Solid {
  const around = Math.round(Math.sqrt(count / 2) * 2);
  const across = Math.round(count / 2 / around);
  const positions = new Float32Array(around * across * 3);
  const triangles = new Uint32Array(around * across * 6);
  for (let i = 0; i < around; i++) {
    for (let j = 0; j < across; j++) {
      const [u, v] = [(2 * Math.PI * i) / around, (2 * Math.PI * j) / across];
      const tube = 15 + 3 * Math.sin(9 * u) * Math.cos(5 * v);
      const at = 3 * (i * across + j);
      positions[at] = (50 + tube * Math.cos(v)) * Math.cos(u);
      positions[at + 1] = (50 + tube * Math.cos(v)) * Math.sin(u);
      positions[at + 2] = tube * Math.sin(v);
      const [a, b, c, d] = [i * across + j, ((i + 1) % around) * across + j, ((i + 1) % around) * across + ((j + 1) % across), i * across + ((j + 1) % across)];
      triangles.set([a, b, c, a, c, d], 6 * (i * across + j));
    }
  }
  return { positions, triangles, faceIds: new Uint32Array(triangles.length / 3) };
}
const trianglesOf = (state: EngineState): Record<Id, number> => Object.fromEntries(Object.entries(state.evaluation.bodies).map(([id, body]) => [id, body.solid.triangles.length / 3]));
const sumOf = (counts: Record<Id, number>): number => Object.values(counts).reduce((sum, n) => sum + n, 0);

// ---------------------------------------------------------------- the tests

test('1 a plain part: three views and a cut; the area of a view and of a cut against the part', () => {
  const engine = plainPart();
  const rows: string[][] = [];
  shot(engine, {}); // the first picture of the process pays for the compiler
  const cut = cutBy(XZ, -25); // the plane y = 25, through the boss and both holes
  const shots: [string, Args, DrawOptions?][] = [
    ['plain-iso', {}],
    ['plain-front', { view: 'front' }],
    ['plain-top', { view: 'top' }],
    ['plain-cut-iso', { section: cut }],
    ['plain-cut-front', { view: 'front', section: cut }],
    // what each part of the drawing adds
    ['plain-iso-bare', {}, { ...DEFAULTS, lines: false, outline: false }],
    ['plain-iso-lines', {}, { ...DEFAULTS, outline: false }],
    ['plain-iso-outline', {}, { ...DEFAULTS, lines: false }],
    ['plain-iso-1-sample', {}, { ...DEFAULTS, ss: 1 }],
  ];
  const taken = new Map<string, Shot>();
  for (const [name, args, options] of shots) {
    const s = fastest(() => shot(engine, args, options));
    taken.set(name, s);
    rows.push(row(name, s));
  }
  table(`1 a plain part (${sumOf(trianglesOf(engine.getState()))} triangles)`, HEAD, rows);

  // From the top the part is its outline: 80 x 50 less the through hole of diameter 10. The count
  // of pixels that are not background, times the square of the scale, is that area within the
  // pixels of the rim.
  const topView = shot(engine, { view: 'top' }, { ...DEFAULTS, lines: false, outline: false });
  const covered = topView.drawn.width * topView.drawn.height - countOf(topView.drawn, BACKGROUND);
  const area = covered * topView.camera.scale * topView.camera.scale;
  const exact = 80 * 50 - Math.PI * 25;
  console.log(`\nthe top view: ${covered} pixels of the part, ${fmt(area, 1)} mm2 at ${fmt(topView.camera.scale, 4)} mm per pixel; the outline holds ${fmt(exact, 1)} mm2`);
  expect(Math.abs(area - exact)).toBeLessThan(0.005 * exact);

  // The cut from the front, without lines: the pixels in the colour of the cut, times the square
  // of the scale, are the area of the section as the query `section` gives it.
  const cutFront = shot(engine, { view: 'front', section: cut }, { ...DEFAULTS, lines: false, outline: false });
  const cutColor = Number.parseInt((cutFront.legend[0].cutColor as string).slice(1), 16);
  const cutArea = countOf(cutFront.drawn, cutColor) * cutFront.camera.scale * cutFront.camera.scale;
  const section = engine.query('section', { plane: XZ, offset: -25 });
  if (!section.ok) throw new Error(section.error.message);
  const queried = section.result.bodies.reduce((sum, body) => sum + body.area, 0);
  console.log(`the cut from the front: ${fmt(cutArea, 1)} mm2 in the colour of the cut; the query section gives ${fmt(queried, 1)} mm2`);
  console.log(capText((taken.get('plain-cut-front') as Shot).drawn));
  expect(Math.abs(cutArea - queried)).toBeLessThan(0.01 * queried);
});

test('2 the PNG: read back, its size and time by the filter and by the compressor', () => {
  const pictures: [string, Drawn][] = [
    ['plain-iso', shot(plainPart(), {}).drawn],
    ['bowl-alone', shot(bowlAndLid(14), { bodies: ['bowl'] }).drawn],
    ['bowl-alone 1600x1200', shot(bowlAndLid(14), { bodies: ['bowl'], width: 1600, height: 1200 }).drawn],
    ['torus 100 000', draw({ bodies: [{ solid: torus(100_000), color: 0x4e79a7 }], lines: [], fills: [] }, fittedCamera(VIEWS.iso.from, VIEWS.iso.up, [{ solid: torus(100_000) }], 800, 600), 800, 600)],
  ];
  const rows: string[][] = [];
  for (const [name, { rgb, width, height }] of pictures) {
    const cells = [name];
    for (const filter of [0, 1, 2, 'least'] as const) {
      let bytes: Uint8Array = new Uint8Array(0);
      let ms = Infinity;
      for (let i = 0; i < 2; i++) {
        const started = performance.now();
        bytes = png(rgb, width, height, deflater.deflate, filter);
        ms = Math.min(ms, performance.now() - started);
      }
      const back = decode(bytes);
      expect([back.width, back.height]).toEqual([width, height]);
      expect(Buffer.compare(back.rgb, rgb)).toBe(0);
      cells.push(`${kb(bytes.length)} / ${fmt(ms)} ms`);
    }
    const started = performance.now();
    const plain = png(rgb, width, height, undefined);
    const ms = performance.now() - started;
    expect(Buffer.compare(decode(plain).rgb, rgb)).toBe(0);
    cells.push(`${kb(plain.length)} / ${fmt(ms)} ms`, String(Math.ceil(plain.length / 3) * 4));
    rows.push(cells);
    if (name === 'plain-iso') write('plain-iso-stored', plain);
  }
  table('2 the PNG by the filter of its rows (deflated by the port), and stored without a compressor', ['picture', 'none', 'sub', 'up', 'least of the three', 'stored', 'base64 stored'], rows);
  // the same pixels give the same bytes
  const { rgb, width, height } = pictures[0][1];
  expect(Buffer.compare(png(rgb, width, height, deflater.deflate), png(rgb, width, height, deflater.deflate))).toBe(0);
  expect(adler32(new TextEncoder().encode('Wikipedia'))).toBe(0x11e60398);
  // the smallest picture, and one whose rows end inside a stored block
  expect(decode(png(new Uint8Array(3), 1, 1, undefined)).rgb).toEqual(new Uint8Array(3));
  const noise = new Uint8Array(3 * 300 * 200).map((_, i) => (i * 2654435761) >>> 24);
  expect(Buffer.compare(decode(png(noise, 300, 200, undefined)).rgb, noise)).toBe(0);
  expect(Buffer.compare(decode(png(noise, 300, 200, deflater.deflate, 'least')).rgb, noise)).toBe(0);
});

test('3 a bowl and its lid with modelled threads: is the thread there, and does it seat?', () => {
  const engine = bowlAndLid(14);
  const counts = trianglesOf(engine.getState());
  console.log(`\ntriangles: ${JSON.stringify(counts)}`);
  const rows: string[][] = [];
  const cut = cutBy(XZ, 0);
  const shots: [string, Args, DrawOptions?][] = [
    ['bowl-iso', {}],
    ['bowl-front', { view: 'front' }],
    ['bowl-alone', { bodies: ['bowl'] }],
    ['bowl-alone-bare', { bodies: ['bowl'] }, { ...DEFAULTS, lines: false, outline: false }],
    ['bowl-alone-lines', { bodies: ['bowl'] }, { ...DEFAULTS, outline: false }],
    ['bowl-alone-outline', { bodies: ['bowl'] }, { ...DEFAULTS, lines: false }],
    ['bowl-lid-bottom', { bodies: ['lid'], view: 'bottom' }],
    ['bowl-cut-front', { view: 'front', section: cut }],
    ['bowl-cut-iso', { section: cut }],
    ['bowl-cut-front-1600', { view: 'front', section: cut, width: 1600, height: 1200 }],
    ['bowl-iso-1-sample', {}, { ...DEFAULTS, ss: 1 }],
    ['bowl-iso-9-samples', {}, { ...DEFAULTS, ss: 3 }],
    ['bowl-iso-1600', { width: 1600, height: 1200 }],
  ];
  for (const [name, args, options] of shots) rows.push(row(name, fastest(() => shot(engine, args, options))));
  // the lid down on the bowl, cut: seated by the phase, and with the default phase, which collides
  const seated = shot(bowlAndLid(0), { view: 'front', section: cut, width: 1600, height: 1200 });
  rows.push(row('bowl-seated-cut', seated));
  const collides = shot(bowlAndLid(0, false), { view: 'front', section: cut, width: 1600, height: 1200 });
  rows.push(row('bowl-collides-cut', collides));
  // the threads of both 16 mm across a picture: what a view of a detail would show
  rows.push(row('bowl-seated-detail', shot(bowlAndLid(0), { view: 'front', section: cut }, DEFAULTS, { at: [-40, 0, 35], span: 16 })));
  rows.push(row('bowl-collides-detail', shot(bowlAndLid(0, false), { view: 'front', section: cut }, DEFAULTS, { at: [-40, 0, 35], span: 16 })));
  table(`3 a bowl and its lid (${sumOf(counts)} triangles)`, HEAD, rows);
  console.log(`seated: ${capText(seated.drawn)}`);
  console.log(`colliding: ${capText(collides.drawn)}`);

  // the same model at a sixteenth of the chord tolerance: a real model of the engine near 100 000 triangles
  const fine = finer(engine, 16);
  const fineCounts = trianglesOf(fine.getState());
  const fineRows: string[][] = [];
  for (const [name, args] of [
    ['bowl-fine-iso', {}],
    ['bowl-fine-iso-1600', { width: 1600, height: 1200 }],
    ['bowl-fine-cut-iso', { section: cut }],
    ['bowl-fine-cut-iso-1600', { section: cut, width: 1600, height: 1200 }],
  ] as [string, Args][]) fineRows.push(row(name, fastest(() => shot(fine, args))));
  table(`3b the same at a chord tolerance of ${fine.getState().document.settings.chordTolerance} (${sumOf(fineCounts)} triangles: ${JSON.stringify(fineCounts)})`, HEAD, fineRows);
});

test('4 a plate with cosmetic and modelled M6 threads and a threaded pin: small threads on a large part', () => {
  const engine = tappedPlate();
  const counts = trianglesOf(engine.getState());
  const rows: string[][] = [];
  const cut = cutBy(XZ, -20); // through the three holes of the front row
  const shots: [string, Args, { at: Vec3; span: number }?][] = [
    ['tapped-iso', {}],
    ['tapped-top', { view: 'top' }],
    ['tapped-iso-1600', { width: 1600, height: 1200 }],
    ['tapped-cut-iso', { section: cut }],
    ['tapped-cut-front-1600', { view: 'front', section: cut, width: 1600, height: 1200 }],
    // a view of a detail: 30 mm across, at the cosmetic hole b and the modelled hole c
    ['tapped-detail-cosmetic', { section: cut }, { at: [60, 20, 5], span: 30 }],
    ['tapped-detail-modelled', { section: cut }, { at: [100, 20, 5], span: 30 }],
    ['tapped-detail-top', { view: 'top' }, { at: [80, 20, 10], span: 60 }],
  ];
  for (const [name, args, detail] of shots) rows.push(row(name, fastest(() => shot(engine, args, DEFAULTS, detail))));
  table(`4 a tapped plate (${sumOf(counts)} triangles)`, HEAD, rows);
});

test('5 the robot joint of scenario 9: eight bodies, whole, some, cut', () => {
  const engine = joint();
  const counts = trianglesOf(engine.getState());
  const rows: string[][] = [];
  const all = Object.keys(counts);
  const inner = all.filter((id) => !['housing', 'plate', 'motor'].includes(id));
  const shots: [string, Args][] = [
    ['joint-iso', {}],
    ['joint-iso-1600', { width: 1600, height: 1200 }],
    ['joint-inner-iso', { bodies: inner }],
    ['joint-inner-top', { bodies: inner, view: 'top' }],
    ['joint-cut-top', { view: 'top', section: cutBy(XY, 40) }],
    ['joint-cut-top-38', { view: 'top', section: cutBy(XY, 38) }],
    ['joint-cut-front', { view: 'front', section: cutBy(XZ, 0) }],
    ['joint-cut-iso', { section: cutBy(XZ, 0) }],
    ['joint-cut-front-1600', { view: 'front', section: cutBy(XZ, 0), width: 1600, height: 1200 }],
  ];
  const notes: string[] = [];
  for (const [name, args] of shots) {
    const s = fastest(() => shot(engine, args));
    rows.push(row(name, s));
    if (args.section) notes.push(`${name}: ${capText(s.drawn)}`);
  }
  table(`5 the robot joint (${sumOf(counts)} triangles: ${JSON.stringify(counts)})`, HEAD, rows);
  console.log(notes.join('\n'));
});

test('6 the cost by the count of triangles: a wavy torus of 100 000 and of 1 000 000 triangles', () => {
  const rows: string[][] = [];
  const sizes: [number, number][] = [[800, 600], [1600, 1200]];
  for (const count of FULL ? [14_000, 100_000, 1_000_000, 4_000_000] : [100_000, 1_000_000]) {
    const started = performance.now();
    const solid = torus(count);
    const msBuild = performance.now() - started;
    const model: PictureModel = { bodies: [{ solid, color: 0x4e79a7 }], lines: [], fills: [] };
    for (const [width, height] of sizes) {
      for (const ss of FULL ? [1, 2, 3] : [2]) {
        const camera = fittedCamera(VIEWS.iso.from, VIEWS.iso.up, model.bodies, width, height);
        let best: Drawn | undefined;
        for (let i = 0; i < REPEATS; i++) {
          const next = draw(model, camera, width, height, { ...DEFAULTS, ss });
          if (!best || next.ms.total < best.ms.total) best = next;
        }
        const drawn = best as Drawn;
        const { bytes, ms } = save(`torus-${count}-${width}-${ss}`, drawn);
        // what the prototype holds per sample: the depth (4 bytes), the colour and the body (4),
        // the outline (1), the lines (4); and three bytes per pixel of the picture
        const mb = (drawn.samples * 13 + width * height * 3) / 1e6;
        rows.push([String(solid.triangles.length / 3), `${width}x${height}`, String(ss * ss), String(drawn.filled), fmt(drawn.ms.bodies), fmt(drawn.ms.outline), fmt(drawn.ms.resolve), fmt(drawn.ms.total), fmt(ms), kb(bytes.length), fmt(mb), fmt(msBuild)]);
      }
    }
  }
  table('6 a wavy torus', ['triangles', 'size', 'samples', 'scanned', 'bodies ms', 'outline', 'resolve', 'draw ms', 'PNG ms', 'PNG', 'buffers MB', 'mesh ms'], rows);
});

test('7 the same model gives the same bytes; a pose moves a body', () => {
  const engine = plainPart();
  const [a, b] = [shot(engine, {}), shot(engine, {})];
  expect(Buffer.compare(png(a.drawn.rgb, 800, 600, deflater.deflate), png(b.drawn.rgb, 800, 600, deflater.deflate))).toBe(0);
  // a body drawn with a transform lands where the transform puts it: the same picture as the mesh moved
  const solid = engine.getState().evaluation.bodies.plate.solid;
  const transform: RigidTransform = { matrix: [[0, -1, 0], [1, 0, 0], [0, 0, 1]], translation: [10, 20, 30] };
  const moved: Solid = { ...solid, positions: new Float32Array(solid.positions.length) };
  for (let i = 0; i < solid.positions.length; i += 3) {
    moved.positions[i] = -solid.positions[i + 1] + 10;
    moved.positions[i + 1] = solid.positions[i] + 20;
    moved.positions[i + 2] = solid.positions[i + 2] + 30;
  }
  const posed: PictureModel = { bodies: [{ solid, color: 0x4e79a7, transform }], lines: [], fills: [] };
  const plain: PictureModel = { bodies: [{ solid: moved, color: 0x4e79a7 }], lines: [], fills: [] };
  const camera = fittedCamera(VIEWS.iso.from, VIEWS.iso.up, plain.bodies, 400, 300);
  expect(Buffer.compare(draw(posed, camera, 400, 300).rgb, draw(plain, camera, 400, 300).rgb)).toBe(0);
});

test('8 the rasteriser of the server (D82, `rasterPicture`) on the same models, beside the prototype', () => {
  const rows: string[][] = [];
  const cut = cutBy(XZ, 0);
  const shots: [string, Engine, Args][] = [
    ['plain-iso', plainPart(), {}],
    ['plain-top', plainPart(), { view: 'top' }],
    ['plain-cut-iso', plainPart(), { section: cutBy(XZ, -25) }],
    ['bowl-iso', bowlAndLid(14), {}],
    ['bowl-alone', bowlAndLid(14), { bodies: ['bowl'] }],
    ['bowl-cut-iso', bowlAndLid(14), { section: cut }],
    ...(FULL
      ? ([
          ['bowl-seated-cut', bowlAndLid(0), { view: 'front', section: cut, width: 1600, height: 1200 }],
          ['bowl-collides-cut', bowlAndLid(0, false), { view: 'front', section: cut, width: 1600, height: 1200 }],
          ['bowl-iso-1600', bowlAndLid(14), { width: 1600, height: 1200 }],
          ['tapped-cut-front-1600', tappedPlate(), { view: 'front', section: cutBy(XZ, -20), width: 1600, height: 1200 }],
        ] as [string, Engine, Args][])
      : []),
    ['tapped-iso', tappedPlate(), {}],
    ['joint-iso', joint(), {}],
    ['joint-cut-top', joint(), { view: 'top', section: cutBy(XY, 40) }],
    ['joint-cut-iso', joint(), { section: cutBy(XZ, 0) }],
    ['joint-iso-1600', joint(), { width: 1600, height: 1200 }],
  ];
  for (const [name, engine, args] of shots) {
    const own = fastest(() => shot(engine, args));
    const { width, height } = own.drawn;
    let ms = Infinity;
    let theirs = rasterPicture(own.model, own.view, width, height);
    for (let i = 0; i < REPEATS; i++) {
      const started = performance.now();
      theirs = rasterPicture(own.model, own.view, width, height);
      ms = Math.min(ms, performance.now() - started);
    }
    expect(theirs.scale).toBe(own.camera.scale);
    const bytes = pngOf(theirs.rgb, width, height, deflater);
    write(`d82-${name}`, bytes);
    const mine = png(own.drawn.rgb, width, height, deflater.deflate);
    // where the two put something: the pixels that are background in one and not in the other
    let apart = 0;
    const [br, bg, bb] = [(BACKGROUND >> 16) & 255, (BACKGROUND >> 8) & 255, BACKGROUND & 255];
    for (let i = 0; i < theirs.rgb.length; i += 3) {
      const a = theirs.rgb[i] === br && theirs.rgb[i + 1] === bg && theirs.rgb[i + 2] === bb;
      const b = own.drawn.rgb[i] === br && own.drawn.rgb[i + 1] === bg && own.drawn.rgb[i + 2] === bb;
      if (a !== b) apart++;
    }
    rows.push([name, `${width}x${height}`, String(own.drawn.triangles), fmt(ms, 1), fmt(own.drawn.ms.total, 1), kb(bytes.length), kb(mine.length), String(apart)]);
  }
  table('8 the rasteriser of D82 beside the prototype', ['picture', 'size', 'triangles', 'D82 draw ms', 'prototype draw ms', 'D82 PNG', 'prototype PNG', 'pixels background in one only'], rows);
  // The sizes of a picture of D82 against the part, as test 1 asks of the prototype: the top view
  // of the plain part without its lines, and its cut from the front in the colour of the cut.
  const part = plainPart();
  const topView = shot(part, { view: 'top' });
  const top = rasterPicture({ ...topView.model, lines: [] }, topView.view, 800, 600);
  let covered = 0;
  for (let i = 0; i < top.rgb.length; i += 3) if (((top.rgb[i] << 16) | (top.rgb[i + 1] << 8) | top.rgb[i + 2]) !== BACKGROUND) covered++;
  const exact = 80 * 50 - Math.PI * 25;
  const cutShot = shot(part, { view: 'front', section: cutBy(XZ, -25) });
  const front = rasterPicture({ ...cutShot.model, lines: [] }, cutShot.view, 800, 600);
  const cutColor = Number.parseInt((cutShot.legend[0].cutColor as string).slice(1), 16);
  let inCut = 0;
  for (let i = 0; i < front.rgb.length; i += 3) if (((front.rgb[i] << 16) | (front.rgb[i + 1] << 8) | front.rgb[i + 2]) === cutColor) inCut++;
  const section = part.query('section', { plane: XZ, offset: -25 });
  if (!section.ok) throw new Error(section.error.message);
  const queried = section.result.bodies.reduce((sum, body) => sum + body.area, 0);
  console.log(`\nD82, the top view: ${fmt(covered * top.scale * top.scale, 1)} mm2 of the part; the outline holds ${fmt(exact, 1)} mm2`);
  console.log(`D82, the cut from the front: ${fmt(inCut * front.scale * front.scale, 1)} mm2 in the colour of the cut; the query section gives ${fmt(queried, 1)} mm2`);
  expect(Math.abs(covered * top.scale * top.scale - exact)).toBeLessThan(0.005 * exact);
  expect(Math.abs(inCut * front.scale * front.scale - queried)).toBeLessThan(0.01 * queried);

  // the cost D82 records as its worst: plates seen face on, every sample covered by every plate
  const stack = (count: number): PictureModel => ({
    bodies: Array.from({ length: count }, (_, i) => {
      const z = 2 * i;
      const positions = new Float32Array([0, 0, z, 100, 0, z, 100, 100, z, 0, 100, z, 0, 0, z + 1, 100, 0, z + 1, 100, 100, z + 1, 0, 100, z + 1]);
      const triangles = new Uint32Array([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7]);
      return { solid: { positions, triangles, faceIds: new Uint32Array(12) }, color: 0x4e79a7 };
    }),
    lines: [],
    fills: [],
  });
  const stackRows: string[][] = [];
  for (const count of FULL ? [10, 100] : [10]) {
    const model = stack(count);
    const camera = fittedCamera(VIEWS.top.from, VIEWS.top.up, model.bodies, 1600, 1600);
    let [a, b] = [Infinity, Infinity];
    for (let i = 0; i < (FULL ? 2 : 1); i++) {
      let started = performance.now();
      rasterPicture(model, VIEWS.top, 1600, 1600);
      a = Math.min(a, performance.now() - started);
      started = performance.now();
      draw(model, camera, 1600, 1600);
      b = Math.min(b, performance.now() - started);
    }
    stackRows.push([String(count), fmt(a), fmt(b)]);
  }
  table('8b plates of 100 x 100 stacked and seen from the top at 1600 x 1600: every sample covered by every plate', ['plates', 'D82 draw ms', 'prototype draw ms'], stackRows);
});

// The lowest factor, not under `lowest`, from which a colour keeps a name that no other entry of
// the palette has, at every factor up to 1 in steps of 0.01: the criterion of D82 for its one
// floor, asked of one colour.
function floorOf(color: number, lowest = 0.5): number {
  const own = colorName(color);
  const others = new Set(PALETTE.map((entry) => entry.name).filter((name) => name !== own));
  const times = (factor: number): number => (Math.round(((color >> 16) & 255) * factor) << 16) | (Math.round(((color >> 8) & 255) * factor) << 8) | Math.round((color & 255) * factor);
  let floor = 1;
  for (let step = 100; step >= Math.round(lowest * 100); step--) {
    if (others.has(colorName(times(step / 100)))) break;
    floor = step / 100;
  }
  return floor;
}

test('9 the shade: one floor for every colour (D82) against a floor per colour by the same criterion', () => {
  const rows = PALETTE.map((entry) => {
    const floor = floorOf(entry.color);
    const times = (factor: number): number => (Math.round(((entry.color >> 16) & 255) * factor) << 16) | (Math.round(((entry.color >> 8) & 255) * factor) << 8) | Math.round((entry.color & 255) * factor);
    // at its floor the colour has a name no other entry has
    expect(PALETTE.some((other) => other.name !== entry.name && other.name === colorName(times(floor)))).toBe(false);
    return [entry.name, `#${entry.color.toString(16)}`, floor.toFixed(2), colorName(times(floor)), colorName(times(Math.max(0.5, floor - 0.01)))];
  });
  table(`9 the lowest floor of every entry of the palette (the one floor of D82, the highest floor since D85, is ${SHADE_FLOOR})`, ['entry', 'colour', 'floor', 'its name at the floor', 'its name a step lower'], rows);
  const shots: [string, Engine, Args][] = [
    ['bowl-alone', bowlAndLid(14), { bodies: ['bowl'] }],
    ['bowl-iso', bowlAndLid(14), {}],
    ['joint-iso', joint(), {}],
    ['plain-top', plainPart(), { view: 'top' }],
  ];
  for (const [name, engine, args] of shots) {
    // the prototype with the shade of D82 at its one floor (`SHADE_FLOOR`, the highest floor since
    // D85), and with the floor of each colour by D82's criterion; no outline, as D82 has none
    const one = shot(engine, args, { ...DEFAULTS, outline: false, floor: () => SHADE_FLOOR });
    const each = shot(engine, args, { ...DEFAULTS, outline: false, floor: (color) => floorOf(color) });
    write(`floor-${name}-one`, png(one.drawn.rgb, one.drawn.width, one.drawn.height, deflater.deflate));
    write(`floor-${name}-each`, png(each.drawn.rgb, each.drawn.width, each.drawn.height, deflater.deflate));
  }
});

// The type of a command stays named in the file for the kits of the scenarios it builds with.
export type { Command };
