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
// The default run takes about 40 seconds (most of it building the models) and writes nothing: it
// is one of the checks before a commit, so it keeps what is quick and guards something: tests 1
// to 9 with every picture drawn once, and of test 10 the byte check of the patched copy of the
// rasteriser of D82 against `rasterPicture` and the floors of the colours.
// PICTURE_SPIKE_OUT=<directory> writes the sample pictures there (PNG).
// PICTURE_SPIKE_FULL=1 adds the synthetic meshes of 14 000 and 4 000 000 triangles, one and nine
// samples a pixel, the pictures of 1600 by 1200 and the stack of a hundred plates of test 8, five
// repeats for the times, the grid of colours of test 10 and tests 11 to 15 (about eleven minutes
// more): those are the record of a measurement, not a guard.
// Tests 10 to 15 ("round 2") were added on 2026-11-29 for the three revisions of the design
// after its reviews: they draw with a copy of the rasteriser of D82 patched at run time (see there).
// The first commit of the implementation that edits a replaced line of `raster.ts` retires them:
// test 10 reported as skipped means that a replacement no longer hits, and is not a pass.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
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
  table(`9 the lowest floor of every entry of the palette (the one floor of D82 is ${SHADE_FLOOR})`, ['entry', 'colour', 'floor', 'its name at the floor', 'its name a step lower'], rows);
  const shots: [string, Engine, Args][] = [
    ['bowl-alone', bowlAndLid(14), { bodies: ['bowl'] }],
    ['bowl-iso', bowlAndLid(14), {}],
    ['joint-iso', joint(), {}],
    ['plain-top', plainPart(), { view: 'top' }],
  ];
  for (const [name, engine, args] of shots) {
    // the prototype with the shade of D82 at its one floor, and with the floor of each colour; no outline, as D82 has none
    const one = shot(engine, args, { ...DEFAULTS, outline: false, floor: () => SHADE_FLOOR });
    const each = shot(engine, args, { ...DEFAULTS, outline: false, floor: (color) => floorOf(color) });
    write(`floor-${name}-one`, png(one.drawn.rgb, one.drawn.width, one.drawn.height, deflater.deflate));
    write(`floor-${name}-each`, png(each.drawn.rgb, each.drawn.width, each.drawn.height, deflater.deflate));
  }
});

// ================================================================ round 2: after the first reviews of D85
//
// The reviews of D85 (design.md, "Reviews") asked for what follows to be measured with the
// rasteriser of D82 itself, not with the prototype above. D82's `rasterPicture` takes no camera
// of a detail, no floor of the shade and none of the changes D85 weighs, and a design may not
// change `packages/`. So the tests below draw with a copy of `raster.ts` made at run time: its
// source read as text, a handful of named replacements, each of which must hit exactly once, and
// the result imported from a temporary directory. Without a `Probe` the copy is D82's code line
// for line (test 10 holds it to the same bytes). When `raster.ts` changes so that a replacement no
// longer hits, tests 10 to 15 are skipped with a line that says so: they are the record of a
// measurement on the commit named in spike.md, not a guard of the rasteriser.
// (The way of patching is that of the probe of the internal reviewer of round 1.)

interface ProbeStats {
  lineSteps: number; // samples of lines walked
  tested: number; // samples of triangles tested (the boxes walked)
  ms: { bodies: number; lines: number; fills: number };
}
interface Probe {
  camera?: FittedCamera; // in place of the fitted one: the camera of a detail
  floor?: (color: number) => number; // the floor of the shade of a body, in place of SHADE_FLOOR
  allowance?: (size: number, sample: number) => number; // mm, from the size of the model and of a sample; in place of ALLOWANCE · size
  tie?: (size: number, sample: number) => number; // mm; in place of SAME_DEPTH · size
  clipLines?: boolean; // a segment is clipped to the picture before it is walked
  innerNine?: boolean; // a neighbour of a line outside the picture is left out of the nine, not counted as the background
  skipCutAway?: boolean; // a triangle whose three corners are cut away is not walked
  stats?: ProbeStats;
}
type Patched = (model: PictureModel, camera: { from: Vec3; up: Vec3 }, width: number, height: number, probe?: Probe) => { rgb: Uint8Array; scale: number };

async function patchedRaster(): Promise<Patched> {
  const directory = fileURLToPath(new URL('../packages/mcp/src/picture/', import.meta.url));
  let source = readFileSync(join(directory, 'raster.ts'), 'utf8');
  const replace = (from: string, to: string): void => {
    if (source.split(from).length !== 2) throw new Error(`not found exactly once: ${from.slice(0, 70)}`);
    source = source.replace(from, () => to);
  };
  for (const module of ['camera', 'model', 'pose']) replace(`from './${module}'`, `from ${JSON.stringify(join(directory, module))}`);
  replace(`import type { Vec3 } from '@trymesh/engine';`, 'type Vec3 = [number, number, number];');
  replace(
    `width: number, height: number): { rgb: Uint8Array; scale: number } {\n  const fitted = fittedCamera(camera.from, camera.up, model.bodies, width, height);`,
    `width: number, height: number, probe: any = {}): { rgb: Uint8Array; scale: number } {\n  const fitted = probe.camera ?? fittedCamera(camera.from, camera.up, model.bodies, width, height);\n  let clock = performance.now();`,
  );
  replace('const allowance = ALLOWANCE * size;', 'const allowance = probe.allowance ? probe.allowance(size, scale / SAMPLES) : ALLOWANCE * size;');
  replace('const tie = SAME_DEPTH * size;', 'const tie = probe.tie ? probe.tie(size, scale / SAMPLES) : SAME_DEPTH * size;');
  replace(
    'const factor = SHADE_FLOOR + (1 - SHADE_FLOOR) * Math.max(0, dot(n, light));',
    'const floor = probe.floor ? probe.floor(body.color) : SHADE_FLOOR;\n      const factor = floor + (1 - floor) * Math.max(0, dot(n, light));',
  );
  replace(
    `  for (const set of model.lines) if (!set.overFills) line(set);\n  for (const fill of model.fills) region(fill);\n  for (const set of model.lines) if (set.overFills) line(set);`,
    `  const lap = (): number => { const now = performance.now(); const ms = now - clock; clock = now; return ms; };
  if (probe.stats) probe.stats.ms.bodies = lap();
  for (const set of model.lines) if (!set.overFills) line(set);
  if (probe.stats) probe.stats.ms.lines = lap();
  for (const fill of model.fills) region(fill);
  if (probe.stats) probe.stats.ms.fills = lap();
  for (const set of model.lines) if (set.overFills) line(set);
  if (probe.stats) probe.stats.ms.lines += lap();`,
  );
  // the early exit of a triangle that is cut away whole, and the count of the samples tested
  replace(
    '    const [sa, sb, sc] = side ? [side[a], side[b], side[c]] : [0, 0, 0];',
    `    const [sa, sb, sc] = side ? [side[a], side[b], side[c]] : [0, 0, 0];
    if (probe.skipCutAway && side && sa < 0 && sb < 0 && sc < 0) return;
    if (probe.stats && x1 >= x0 && y1 >= y0) probe.stats.tested += (x1 - x0 + 1) * (y1 - y0 + 1);`,
  );
  // a segment clipped to the picture (and the reach of a line about it): the same steps, of
  // which only those that can land in the picture are walked
  replace(
    '      for (let step = 0; step <= steps; step++) {',
    `      let first = 0;
      let last = steps;
      if (probe.clipLines) {
        let [t0, t1] = [0, 1];
        for (const [from, to, size] of [[ends[0], ends[3], W], [ends[1], ends[4], H]]) {
          const [low, high] = [-reach, size + reach];
          if (from === to) {
            if (from < low || from > high) t1 = -1;
            continue;
          }
          const [a, b] = [(low - from) / (to - from), (high - from) / (to - from)];
          t0 = Math.max(t0, Math.min(a, b));
          t1 = Math.min(t1, Math.max(a, b));
        }
        first = Math.max(0, Math.floor(t0 * steps) - 1);
        last = t1 < t0 ? -1 : Math.min(steps, Math.ceil(t1 * steps) + 1);
      }
      if (probe.stats) probe.stats.lineSteps += Math.max(0, last - first + 1);
      for (let step = first; step <= last; step++) {`,
  );
  replace(
    'farthest = x < 0 || y < 0 || x >= W || y >= H ? -Infinity : Math.min(farthest, depth[y * W + x]);',
    'if (x < 0 || y < 0 || x >= W || y >= H) { if (!probe.innerNine) farthest = -Infinity; } else farthest = Math.min(farthest, depth[y * W + x]);',
  );
  const temporary = mkdtempSync(join(tmpdir(), 'trymesh-picture-spike-'));
  try {
    const file = join(temporary, 'raster-patched.ts');
    writeFileSync(file, source);
    return ((await import(/* @vite-ignore */ file)) as { rasterPicture: Patched }).rasterPicture;
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}
const patched: Patched | undefined = await patchedRaster().catch((error: unknown) => {
  console.warn(`\nTests 10 to 15 are skipped: the rasteriser of D82 could not be patched (${String(error)}). They measured packages/mcp/src/picture/raster.ts as it stood at 1ed7b8d; see docs/decisions/D85-picture-detail/spike.md.`);
  return undefined;
});
// Test 10 guards something and is quick: it runs by default. Tests 11 to 15 are the record of
// measurements and run with PICTURE_SPIKE_FULL=1 only.
const guard = patched ? test : test.skip;
const round2 = patched && FULL ? test : test.skip;
const d82 = (model: PictureModel, view: { from: Vec3; up: Vec3 }, width: number, height: number, probe: Probe = {}): { rgb: Uint8Array; scale: number } => {
  if (!patched) throw new Error('not patched');
  return patched(model, view, width, height, probe);
};
const newStats = (): ProbeStats => ({ lineSteps: 0, tested: 0, ms: { bodies: 0, lines: 0, fills: 0 } });
const timed = (make: () => unknown, repeats = REPEATS): number => {
  let ms = Infinity;
  for (let i = 0; i < repeats; i++) {
    const started = performance.now();
    make();
    ms = Math.min(ms, performance.now() - started);
  }
  return ms;
};
const keep = (name: string, rgb: Uint8Array, width: number, height: number): void => write(name, pngOf(rgb, width, height, deflater));
const packed = (rgb: Uint8Array, i: number): number => (rgb[i] << 16) | (rgb[i + 1] << 8) | rgb[i + 2];
const countRgb = (rgb: Uint8Array, color: number): number => {
  let count = 0;
  for (let i = 0; i < rgb.length; i += 3) if (packed(rgb, i) === color) count++;
  return count;
};
const differing = (a: Uint8Array, b: Uint8Array): number => {
  let count = 0;
  for (let i = 0; i < a.length; i += 3) if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2]) count++;
  return count;
};
const hexOf = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;
const parse = (hex: string): number => Number.parseInt(hex.slice(1), 16);
const channels = (color: number): [number, number, number] => [(color >> 16) & 255, (color >> 8) & 255, color & 255];
const timesColor = (color: number, factor: number): number => {
  const [r, g, b] = channels(color);
  return (Math.round(r * factor) << 16) | (Math.round(g * factor) << 8) | Math.round(b * factor);
};
// The size of a model as the rasteriser of D82 takes it: the diagonal of the box of its bodies.
function diagonalOf(model: PictureModel): number {
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  for (const { solid } of model.bodies) {
    for (let i = 0; i < solid.positions.length; i++) {
      low[i % 3] = Math.min(low[i % 3], solid.positions[i]);
      high[i % 3] = Math.max(high[i % 3], solid.positions[i]);
    }
  }
  return Math.hypot(high[0] - low[0], high[1] - low[1], high[2] - low[2]);
}
// A request as `shot` makes it, without drawing it with the prototype.
interface Asked {
  model: PictureModel;
  view: ViewCamera;
  fitted: FittedCamera;
  legend: ReturnType<typeof pictureModel>['bodies'];
  width: number;
  height: number;
  regions: { body: Id; loops: number[][] }[]; // of the cut, in the plane
}
function ask(engine: Engine, args: Args): Asked {
  const state = engine.getState();
  const checked = checkArgs(VIEW_IMAGE_ARGS, args, { document: state.document, evaluation: state.evaluation });
  if (!checked.ok) throw new Error(checked.message);
  const request = imageRequest({ engine }, checked.value as ViewImageArgs, state);
  if ('ok' in request) throw new Error(request.error.message);
  const { model, bodies } = pictureModel(request);
  const view = request.camera as ViewCamera;
  return { model, view, fitted: fittedCamera(view.from, view.up, model.bodies, request.width, request.height), legend: bodies, width: request.width, height: request.height, regions: (request.cut?.regions ?? []).map((region) => ({ body: region.body, loops: region.loops })) };
}

// ---------------------------------------------------------------- the camera of a detail, as D85 has it after round 1

// The point `at` in the middle of the picture and `span` millimetres across its width, from the
// direction of the fitted view. Along the view the middle stays where the fitted camera has it
// (the middle of the bodies): a parallel picture does not depend on where along the view its
// camera stands, so `at` says nothing there, and the depths keep the size they have in a fitted
// view whatever point is given.
function detailCamera(fitted: FittedCamera, at: Vec3, span: number, width: number): FittedCamera {
  // built in the basis of the camera (review, round 2): across the view from the point, along it
  // from the fitted middle. The depth of the point is not read at all, so in a view along an axis
  // a point moved along the view gives the same numbers, and in an oblique one the same to rounding.
  const { right, up, back, center } = fitted;
  const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const [u, v, w] = [dot(at, right), dot(at, up), dot(center, back)];
  return { ...fitted, center: [0, 1, 2].map((k) => right[k] * u + up[k] * v + back[k] * w) as Vec3, scale: span / width };
}
// The same with the middle at the point itself, as the design of round 1 had it.
const cameraAt = (fitted: FittedCamera, at: Vec3, span: number, width: number): FittedCamera => ({ ...fitted, center: at, scale: span / width });
// The rule of D85 after round 1 for the allowance of a line and of a fill in a detail: two samples
// of depth (one pixel across the picture, as millimetres), not more than D82's thousandth of the
// size of the model and not less than its millionth (`SAME_DEPTH`, the rounding of a depth).
const LINE_SAMPLES = 2;
const allowanceOfDetail = (size: number, sample: number): number => Math.min(0.001 * size, Math.max(LINE_SAMPLES * sample, 1e-6 * size));
// What a detail is drawn with after round 1.
const DETAIL: Probe = { allowance: allowanceOfDetail, clipLines: true, innerNine: true };

// ---------------------------------------------------------------- the floor of a colour, exactly

// Every colour a face of `color` can be drawn in between two factors: the factors at which one of
// its three bytes changes (round(c · f) changes at f = (k + 0.5) / c) cut the range into stretches
// of one colour each. Each stretch with its name, from the top down.
function shadesOf(color: number, lowest: number): { from: number; to: number; name: string }[] {
  const cuts = new Set<number>([lowest, 1]);
  for (const c of channels(color)) for (let k = 0; k < c; k++) if ((k + 0.5) / c > lowest && (k + 0.5) / c < 1) cuts.add((k + 0.5) / c);
  const sorted = [...cuts].sort((a, b) => b - a);
  return sorted.slice(1).map((from, i) => ({ from, to: sorted[i], name: colorName(timesColor(color, (from + sorted[i]) / 2)) }));
}
// The lowest hundredth from which every shade of a colour, up to 1, passes `ok`, over every colour
// the factors give (not a scan by steps); 1 when the colour itself does not.
function floorWhere(color: number, ok: (shade: number) => boolean, lowest: number, asComputed = true): number {
  const cuts = new Set<number>([lowest, 1]);
  for (const c of channels(color)) for (let k = 0; k < c; k++) if ((k + 0.5) / c > lowest && (k + 0.5) / c < 1) cuts.add((k + 0.5) / c);
  const sorted = [...cuts].sort((a, b) => b - a);
  let floor = 1;
  for (let i = 1; i < sorted.length; i++) {
    if (!ok(timesColor(color, (sorted[i] + sorted[i - 1]) / 2))) break;
    floor = sorted[i];
  }
  // The hundredth itself is the factor of every face turned from the light, and the rasteriser
  // multiplies in floating point: 75 · 0.82 is 61.49999999999999 and rounds to 61, the colour of
  // the stretch below (review, round 2: #4b24bd, "purple", was drawn "blue"). So the hundredth is
  // asked as it is computed, and the next one taken when it does not pass there.
  let hundredths = Math.ceil(floor * 100 - 1e-9);
  while (asComputed && hundredths < 100 && !ok(timesColor(color, hundredths / 100))) hundredths++;
  return Math.min(1, hundredths / 100);
}
// The lowest hundredth from which a colour keeps a name `allowed` accepts at every factor up to 1.
const floorBy = (color: number, allowed: (name: string) => boolean, lowest: number, asComputed = true): number => floorWhere(color, (shade) => allowed(colorName(shade)), lowest, asComputed);
// The criterion the internal reviewer proposed: the colour keeps its own name.
const ownFloor = (color: number, lowest = 0.3): number => floorBy(color, (name) => name === colorName(color), lowest);
// The criterion of the design of round 1 (D82's, asked of one colour): no name of another entry of the palette.
const othersFloor = (color: number, lowest = 0.3): number => {
  const own = colorName(color);
  const others = new Set(PALETTE.map((entry) => entry.name).filter((name) => name !== own));
  return floorBy(color, (name) => !others.has(name), lowest);
};
// How far two colours are apart: the largest difference of a byte.
const apartOf = (a: number, b: number): number => Math.max(...channels(a).map((value, k) => Math.abs(value - channels(b)[k])));
// The colours of the lines of a picture (`EDGE_COLOR` and `THREAD_COLOR` of its model: the edges,
// and the helix of a cosmetic thread) and how near them a face may come: the largest difference of
// a byte. Round 3 of the reviews: 24, which round 2 took, holds a slate at D82's floor; at 16 no
// colour comes within 16 of an edge that D82 does not have there, and a slate gains shade.
const EDGE = 0x26303c;
const THREAD = 0x0f766e;
const LINES = [EDGE, THREAD];
const LINE_APART = 16;
// The lowest hundredth from which no shade of the colour, up to 1, is nearer one of `lines` than
// `apart`: under it the lines on a body sink into its faces. Asked as the floor of the name is, of
// every colour the factors give and of the hundredth as it is computed (round 3: asked by
// hundredths alone, a shade between two of them could come a step nearer).
const lineFloor = (color: number, lowest: number, apart: number, lines: readonly number[] = LINES): number => floorWhere(color, (shade) => lines.every((line) => apartOf(shade, line) >= apart), lowest);
// The floor of D85: by the own name and by the distance from the colours of the lines, not under
// the lowest shade and not above D82's floor. `rule`: true for the rule as proposed, false for the
// name alone, a number for another distance; `lines`: the colours it keeps apart from.
const HIGHEST = 0.88;
const floors = new Map<string, number>(); // the rasteriser asks for every triangle
const shadeFloorOf = (color: number, lowest: number, rule: boolean | number = true, lines: readonly number[] = LINES): number => {
  const apart = rule === true ? LINE_APART : rule === false ? 0 : rule;
  const key = `${color} ${lowest} ${apart} ${lines.join()}`;
  let floor = floors.get(key);
  if (floor === undefined) floors.set(key, (floor = Math.min(HIGHEST, Math.max(lowest, ownFloor(color, lowest), apart > 0 ? lineFloor(color, lowest, apart, lines) : 0))));
  return floor;
};

guard('10 the copy of the rasteriser of D82 draws what D82 draws; the floor of a colour, exactly', () => {
  for (const [engine, args] of [[plainPart(), { section: cutBy(XZ, -25) }], [bowlAndLid(14), {}]] as [Engine, Args][]) {
    const s = ask(engine, args);
    const theirs = rasterPicture(s.model, s.view, s.width, s.height).rgb;
    expect(Buffer.compare(d82(s.model, s.view, s.width, s.height).rgb, theirs)).toBe(0);
    // and what D85 changes for every picture changes no pixel of a fitted view: the lines clipped
    // to the picture, the neighbours outside it left out, the triangles cut away whole left out
    expect(Buffer.compare(d82(s.model, s.view, s.width, s.height, { clipLines: true, innerNine: true, skipCutAway: true }).rgb, theirs)).toBe(0);
  }
  // the palette
  const rows = PALETTE.map((entry) => {
    const own = ownFloor(entry.color);
    const next = shadesOf(entry.color, 0.3).find((stretch) => stretch.name !== entry.name);
    return [entry.name, hexOf(entry.color), floorOf(entry.color).toFixed(2), othersFloor(entry.color).toFixed(2), own.toFixed(2), next ? `${next.name} under ${next.to.toFixed(4)}` : 'none down to 0.3', ...[0.5, 0.64, 0.72, 0.75].map((lowest) => shadeFloorOf(entry.color, lowest, false).toFixed(2))];
  });
  table('10 the floors of the palette', ['entry', 'colour', 'round 1, by steps (not under 0.5)', 'no other entry, exact', 'its own name, exact', 'the first other name', 'at 0.5', '0.64', '0.72', '0.75'], rows);
  // colours of a model the reviews named, and the one that a scan by steps of 0.01 passes wrongly
  const colours: [string, number][] = [['silver', 0xc0c0c0], ['', 0xcccccc], ['light grey', 0xd3d3d3], ['', 0xd0d5db], ['', 0xe5e4e2], ['light blue', 0xadd8e6], ['', 0x9ecae1], ['salmon', 0xfa8072], ['', 0xffffa0], ['thistle', 0xd8bfd8], ['', 0xf08a8a], ['codex 5', 0x00b6d9], ['a dark housing', 0x34495e], ['', 0x1abc9c], ['', 0xc0392b], ['round 2', 0x4b24bd], ['navy', 0x2c3e50], ['', 0x555555], ['anthracite', 0x404040], ['', 0x1f1f1f], ['slate', 0x708090], ['', 0x4b3621], ['', 0x8b0000]];
  const scan = (color: number): number => {
    const others = new Set(PALETTE.map((entry) => entry.name).filter((name) => name !== colorName(color)));
    let floor = 1;
    for (let step = 100; step >= 50; step--) {
      if (others.has(colorName(timesColor(color, step / 100)))) break;
      floor = step / 100;
    }
    return floor;
  };
  table(
    '10b colours of a model',
    ['colour', 'its name', 'round 1 by steps', 'round 1 exact', 'own name exact', 'the first other name', 'drawn from, at a lowest shade of 0.5', '0.64', '0.72', '0.75', 'D82', 'at 0.75 with the rule of the lines, apart 16', 'apart 24', 'the darkest face from the colour of an edge: by the name alone / at 16 / at 24 / D82', 'from the colour of a helix: by the name alone / at 16 / D82'],
    colours.map(([label, color]) => {
      const next = shadesOf(color, 0.3).find((stretch) => stretch.name !== colorName(color));
      return [`${hexOf(color)}${label ? ` (${label})` : ''}`, colorName(color), scan(color).toFixed(2), Math.max(0.5, othersFloor(color)).toFixed(2), ownFloor(color).toFixed(2), next ? `${next.name} under ${next.to.toFixed(4)}` : 'none', ...[0.5, 0.64, 0.72, 0.75].map((lowest) => shadeFloorOf(color, lowest, false).toFixed(2)), '0.88', shadeFloorOf(color, 0.75).toFixed(2), shadeFloorOf(color, 0.75, 24).toFixed(2), `${apartOf(timesColor(color, shadeFloorOf(color, 0.75, false)), EDGE)} / ${apartOf(timesColor(color, shadeFloorOf(color, 0.75)), EDGE)} / ${apartOf(timesColor(color, shadeFloorOf(color, 0.75, 24)), EDGE)} / ${apartOf(timesColor(color, 0.88), EDGE)}`, `${apartOf(timesColor(color, shadeFloorOf(color, 0.75, false)), THREAD)} / ${apartOf(timesColor(color, shadeFloorOf(color, 0.75)), THREAD)} / ${apartOf(timesColor(color, 0.88), THREAD)}`];
    }),
  );
  // a grid of colours, every fifth value of each byte: 52³ (the full run: a quarter of a minute)
  const lowests = [0.5, 0.64, 0.72, 0.75];
  if (FULL) grid(lowests);
  // the floor never lets a face take another name, and is never above D82's
  for (const entry of PALETTE) {
    for (const lowest of lowests) {
      const floor = shadeFloorOf(entry.color, lowest, false);
      expect(floor).toBeLessThanOrEqual(HIGHEST);
      if (ownFloor(entry.color) <= HIGHEST) for (const stretch of shadesOf(entry.color, floor)) expect(stretch.name).toBe(entry.name);
    }
    // the rule of the lines moves no entry of the palette, at 16 or at 24: every entry at 0.75 but pink
    expect(shadeFloorOf(entry.color, 0.75, 24)).toBe(entry.name === 'pink' ? 0.87 : 0.75);
    expect(shadeFloorOf(entry.color, 0.75)).toBe(entry.name === 'pink' ? 0.87 : 0.75);
    for (const line of LINES) expect(apartOf(timesColor(entry.color, shadeFloorOf(entry.color, 0.75)), line)).toBeGreaterThanOrEqual(24);
  }
  // The floor itself, as the rasteriser multiplies it: the colour of a face turned from the light
  // has the name of its body. The colours the reviews of round 2 found, and a grid.
  const before = (color: number): number => floorBy(color, (name) => name === colorName(color), 0.75, false); // as round 1 had it
  const found = [0x4b24bd, 0x4b348d, 0x094b34, 0x0d4b56].map((color) => `${hexOf(color)} "${colorName(color)}": ${before(color).toFixed(2)} gave ${hexOf(timesColor(color, before(color)))} "${colorName(timesColor(color, before(color)))}", now ${ownFloor(color, 0.75).toFixed(2)} "${colorName(timesColor(color, ownFloor(color, 0.75)))}"`);
  console.log(`\n10d the floor as the rasteriser computes it: ${found.join('; ')}`);
  let [asked, wrong] = [0, 0];
  for (let r = 0; r < 256; r += 15) for (let g = 0; g < 256; g += 15) for (let b = 0; b < 256; b += 15) {
    for (const color of [(r << 16) | (g << 8) | b, (75 << 16) | (g << 8) | b, (r << 16) | (75 << 8) | b, (r << 16) | (g << 8) | 75]) {
      const own = ownFloor(color, 0.75);
      if (own > HIGHEST) continue;
      asked++;
      if (colorName(timesColor(color, own)) !== colorName(color)) wrong++;
    }
  }
  console.log(`10d of ${asked} colours of a grid (and the same with each byte at 75) with a floor of their own name not above ${HIGHEST}, ${wrong} have another name at the floor itself`);
  expect(wrong).toBe(0);
  // the greys: how many of the 256 levels are drawn from 0.88, as by D82
  const greys = (edges: boolean | number): number => Array.from({ length: 256 }, (_, level) => shadeFloorOf((level << 16) | (level << 8) | level, 0.75, edges)).filter((floor) => floor === HIGHEST).length;
  console.log(`10e of the 256 levels of grey, drawn from ${HIGHEST} as by D82 at a lowest shade of 0.75: ${greys(false)} by the name alone, ${greys(16)} with the rule of the lines at 16, ${greys(24)} at 24`);
});
function grid(lowests: number[]): void {
  const counts = { all: 0, round1Above: 0, ownAbove: 0, ownAt: [0, 0, 0, 0] };
  for (let r = 0; r < 256; r += 5) for (let g = 0; g < 256; g += 5) for (let b = 0; b < 256; b += 5) {
    const color = (r << 16) | (g << 8) | b;
    counts.all++;
    const own = ownFloor(color, 0.5);
    if (Math.max(0.5, othersFloor(color, 0.5)) > HIGHEST) counts.round1Above++;
    if (own > HIGHEST) counts.ownAbove++;
    lowests.forEach((lowest, i) => {
      if (own <= lowest) counts.ownAt[i]++;
    });
  }
  const share = (count: number): string => `${count} (${fmt((100 * count) / counts.all, 1)} %)`;
  console.log(`\n10c of ${counts.all} colours of a grid: by the rule of round 1 a floor above ${HIGHEST} (flatter than D82): ${share(counts.round1Above)}; by the own name a floor above ${HIGHEST} before the clamp (drawn from ${HIGHEST}, as by D82): ${share(counts.ownAbove)}; drawn from the lowest shade itself: ${lowests.map((lowest, i) => `${lowest}: ${share(counts.ownAt[i])}`).join(', ')}`);
  // The rule of the lines by how far a face is kept from a line (round 3 of the reviews): what it
  // holds above the floor of the name, and how near the darkest face of a colour still comes.
  const colours: number[] = [];
  for (let r = 0; r < 256; r += 5) for (let g = 0; g < 256; g += 5) for (let b = 0; b < 256; b += 5) colours.push((r << 16) | (g << 8) | b);
  const percent = (count: number): string => `${fmt((100 * count) / colours.length, 2)} %`;
  const within = (floorOf: (color: number) => number, line: number, near: number): number => colours.filter((color) => apartOf(timesColor(color, floorOf(color)), line) < near).length;
  const row = (label: string, floorOf: (color: number) => number): string[] => {
    const held = colours.filter((color) => floorOf(color) > shadeFloorOf(color, 0.75, false));
    const greys = Array.from({ length: 256 }, (_, level) => floorOf((level << 16) | (level << 8) | level)).filter((floor) => floor === HIGHEST).length;
    return [label, `${held.length} (${percent(held.length)})`, `${held.filter((color) => floorOf(color) === HIGHEST).length} (${percent(held.filter((color) => floorOf(color) === HIGHEST).length)})`, floorOf(0x34495e).toFixed(2), floorOf(0x2c3e50).toFixed(2), floorOf(0x404040).toFixed(2), `${within(floorOf, EDGE, 12)} / ${within(floorOf, EDGE, 16)}`, `${within(floorOf, THREAD, 12)} / ${within(floorOf, THREAD, 16)} / ${within(floorOf, THREAD, 24)}`, String(greys)];
  };
  table('10f the rule of the lines by its distance, over the grid, at a lowest shade of 0.75', ['the rule', 'held above the floor of the name', 'of them drawn from 0.88', 'slate #34495e from', 'navy #2c3e50', 'anthracite #404040', 'the darkest face within 12 / 16 of an edge', 'within 12 / 16 / 24 of a helix', 'greys drawn from 0.88'], [
    row('D82 (0.88 for every colour)', () => HIGHEST),
    row('the name alone', (color) => shadeFloorOf(color, 0.75, false)),
    ...[13, 16, 20, 24, 32].map((apart) => row(`from an edge, ${apart}`, (color) => shadeFloorOf(color, 0.75, apart, [EDGE]))),
    ...[16, 24].map((apart) => row(`from an edge and a helix, ${apart}`, (color) => shadeFloorOf(color, 0.75, apart))),
  ]);
  // the share held at the other lowest shades of question 60, and what the helix adds
  const heldAt = (lowest: number, apart: number, lines: readonly number[]): number => colours.filter((color) => shadeFloorOf(color, lowest, apart, lines) > shadeFloorOf(color, lowest, false)).length;
  console.log(`10f held above the floor of the name by the rule (an edge and a helix / an edge alone), at 16: ${[0.8, 0.75, 0.64].map((lowest) => `${lowest}: ${percent(heldAt(lowest, 16, LINES))} / ${percent(heldAt(lowest, 16, [EDGE]))}`).join(', ')}; at 24: ${[0.8, 0.75, 0.64].map((lowest) => `${lowest}: ${percent(heldAt(lowest, 24, LINES))} / ${percent(heldAt(lowest, 24, [EDGE]))}`).join(', ')}`);
  console.log(`10f the palette, the darkest face of an entry from the colour of an edge / of a helix at 0.75: ${PALETTE.map((entry) => `${entry.name} ${apartOf(timesColor(entry.color, shadeFloorOf(entry.color, 0.75)), EDGE)} / ${apartOf(timesColor(entry.color, shadeFloorOf(entry.color, 0.75)), THREAD)}`).join(', ')}`);
}

// The mean of the three bytes of a pixel.
const lightAt = (rgb: Uint8Array, width: number, x: number, y: number): number => (rgb[3 * (y * width + x)] + rgb[3 * (y * width + x) + 1] + rgb[3 * (y * width + x) + 2]) / 3;

round2('11 the hollow bowl by the rasteriser of D82 at candidates of the lowest shade', () => {
  const s = ask(bowlAndLid(14), { bodies: ['bowl'] });
  const rows: string[][] = [];
  for (const floor of [0.88, 0.8, 0.75, 0.72, 0.64, 0.5]) {
    const { rgb } = d82(s.model, s.view, s.width, s.height, { floor: () => floor });
    keep(`bowl-alone-${floor}`, rgb, s.width, s.height);
    // across the pocket (row 200) and across the outer wall (row 480), as the internal reviewer sampled them
    const inner = [150, 250, 400, 550, 650].map((x) => lightAt(rgb, s.width, x, 200));
    const outer = [150, 250, 400, 550, 650].map((x) => lightAt(rgb, s.width, x, 480));
    const [dark, lit] = [Math.min(...inner), Math.max(...outer)];
    rows.push([floor.toFixed(2), inner.map((v) => fmt(v)).join(' '), outer.map((v) => fmt(v)).join(' '), fmt(dark), fmt(lit), `${fmt(100 * (1 - dark / lit))} %`, `${fmt(Math.max(...inner) - Math.min(...inner))}`]);
  }
  table('11 the bowl alone, iso, 800 x 600: the brightness (0 to 255) across the pocket and across the outer wall', ['floor', 'the pocket at x = 150, 250, 400, 550, 650', 'the outer wall', 'the darkest of the pocket', 'the lightest of the wall', 'apart', 'from side to side of the pocket'], rows);
  // other views of it at the candidates, and the assembly
  for (const [name, engine, args] of [['bowl-front', bowlAndLid(14), { bodies: ['bowl'], view: 'front' }], ['bowl-top', bowlAndLid(14), { bodies: ['bowl'], view: 'top' }], ['joint-iso', joint(), {}], ['plain-iso', plainPart(), {}], ['tapped-iso', tappedPlate(), {}]] as [string, Engine, Args][]) {
    const other = ask(engine, args);
    for (const lowest of [0.88, 0.75, 0.64, 0.5]) keep(`${name}-${lowest}`, d82(other.model, other.view, other.width, other.height, { floor: (color) => shadeFloorOf(color, lowest) }).rgb, other.width, other.height);
  }
});

// The cut of a body in another colour: the fills of the model, which carry D82's (0.7 of the
// colour), given the colour `of` makes of the colour of their body.
function recut(s: Asked, of: (color: number) => number): { model: PictureModel; cutOf: Map<number, number> } {
  const cutOf = new Map<number, number>(); // by the colour of the body
  const byOld = new Map<number, number>();
  for (const entry of s.legend) {
    if (!entry.cutColor) continue;
    cutOf.set(parse(entry.color), of(parse(entry.color)));
    byOld.set(parse(entry.cutColor), of(parse(entry.color)));
  }
  return { model: { ...s.model, fills: s.model.fills.map((fill) => ({ ...fill, color: byOld.get(fill.color) ?? fill.color })) }, cutOf };
}
const towardsWhite = (color: number, part: number): number => {
  const [r, g, b] = channels(color);
  return (Math.round(r + (255 - r) * part) << 16) | (Math.round(g + (255 - g) * part) << 8) | Math.round(b + (255 - b) * part);
};

round2('12 the cut beside the faces: the colour of a cut inside the range of the shades, and the ways out', () => {
  const views: [string, Engine, Args][] = [
    ['bowl-cut-iso', bowlAndLid(14), { section: cutBy(XZ, 0) }],
    ['bowl-cut-front', bowlAndLid(0), { view: 'front', section: cutBy(XZ, 0) }],
    ...(FULL ? ([['joint-cut-iso', joint(), { section: cutBy(XZ, 0) }], ['plain-cut-iso', plainPart(), { section: cutBy(XZ, -25) }]] as [string, Engine, Args][]) : []),
  ];
  // [the label, the lowest shade, the colour of a cut from the colour of its body]
  const ways: [string, number, (color: number) => number][] = [
    ['0.88, the cut 0.7 (D82)', 0.88, (color) => timesColor(color, 0.7)],
    ['0.80, the cut 0.7', 0.8, (color) => timesColor(color, 0.7)],
    ['0.75, the cut 0.7', 0.75, (color) => timesColor(color, 0.7)],
    ['0.72, the cut 0.7', 0.72, (color) => timesColor(color, 0.7)],
    ['0.64, the cut 0.7', 0.64, (color) => timesColor(color, 0.7)],
    ['0.50, the cut 0.7 (round 1)', 0.5, (color) => timesColor(color, 0.7)],
    ['0.75, the cut 0.6', 0.75, (color) => timesColor(color, 0.6)],
    ['0.64, the cut 0.5', 0.64, (color) => timesColor(color, 0.5)],
    ['0.64, the cut half way to white', 0.64, (color) => towardsWhite(color, 0.5)],
    ['0.50, the cut half way to white', 0.5, (color) => towardsWhite(color, 0.5)],
  ];
  const rows: string[][] = [];
  for (const [name, engine, args] of views) {
    const s = ask(engine, args);
    for (const [label, lowest, of] of ways) {
      const { model, cutOf } = recut(s, of);
      const floor = (color: number): number => shadeFloorOf(color, lowest);
      const whole = d82(model, s.view, s.width, s.height, { floor });
      keep(`${name}-${label.replace(/[ ,()]+/g, '-').replace(/-$/, '')}`, whole.rgb, s.width, s.height);
      // the faces alone: no fill and no line
      const faces = d82({ ...model, fills: [], lines: [] }, s.view, s.width, s.height, { floor }).rgb;
      let [exact, near] = [0, 0];
      for (let i = 0; i < faces.length; i += 3) {
        for (const cut of cutOf.values()) {
          const apart = apartOf(packed(faces, i), cut);
          if (apart === 0) exact++;
          if (apart <= 8) near++;
        }
      }
      // how far the colour of a cut is from the nearest shade of a face of its own body, and from the colour of a line
      const gaps = [...cutOf].map(([color, cut]) => Math.min(...shadesOf(color, floor(color)).map((stretch) => apartOf(timesColor(color, (stretch.from + stretch.to) / 2), cut))));
      const toLine = [...cutOf.values()].map((cut) => apartOf(cut, 0x26303c));
      rows.push([name, label, String(exact), String(near), String(Math.min(...gaps)), String(Math.min(...toLine))]);
    }
  }
  table('12 pixels of faces (no fill, no line drawn) in the colour of a cut of the picture', ['picture', 'the lowest shade and the cut', 'exactly', 'within 8 of 255', 'the cut from the nearest shade of its body, of 255', 'the cut from the colour of a line, of 255'], rows);
  // the names of the colours of a cut: what a reader would call them
  table('12b the colour of a cut by the entry of the palette', ['entry', '0.7', 'its name', '0.6', 'its name', '0.5', 'its name', 'half way to white', 'its name', 'from the background, of 255'], PALETTE.map((entry) => [entry.name, ...[0.7, 0.6, 0.5].flatMap((factor) => [hexOf(timesColor(entry.color, factor)), colorName(timesColor(entry.color, factor))]), hexOf(towardsWhite(entry.color, 0.5)), colorName(towardsWhite(entry.color, 0.5)), String(apartOf(towardsWhite(entry.color, 0.5), BACKGROUND))]));
});

// The rules of the shade that 12c and 12d compare: D82's, a lowest shade of 0.75 by the name alone,
// and the same with a face kept 16 and 24 from the colours of the lines.
const RULES: [string, number, number, boolean | number][] = [['D82: 0.88, the cut 0.7', 0.88, 0.7, false], ['0.75 by the name alone, the cut 0.6', 0.75, 0.6, false], ['0.75, a face 16 from a line, the cut 0.6', 0.75, 0.6, 16], ['0.75, a face 24 from a line, the cut 0.6', 0.75, 0.6, 24]];
// The pixels of a picture that are the colour of an edge, by what they are drawn over (the same
// picture without its lines): a pure face (an exact shade of a body, not under its floor), a cut,
// or anything else (a blend at a rim). `weak`: within 12 of 255 of the colour of an edge.
function edgesOver(model: PictureModel, view: ViewCamera, width: number, height: number, floor: (color: number) => number, cuts: Set<number>): { face: number; weakFace: number; cut: number; weakCut: number; blend: number; weakBlend: number; darkest: number; lightest: number } {
  const whole = d82(model, view, width, height, { floor }).rgb;
  const noLines = d82({ ...model, lines: [] }, view, width, height, { floor }).rgb;
  const pureFace = (pixel: number): boolean => model.bodies.some((body) => (shadeOfColor(pixel, body.color) ?? 0) >= floor(body.color) - 0.005);
  const counts = { face: 0, weakFace: 0, cut: 0, weakCut: 0, blend: 0, weakBlend: 0, darkest: 255, lightest: 0 };
  for (let i = 0; i < whole.length; i += 3) {
    const under = packed(noLines, i);
    if (under !== BACKGROUND && !cuts.has(under) && pureFace(under)) {
      // the brightness of the faces of the picture, lines or not: how much shade the bodies have
      const light = (noLines[i] + noLines[i + 1] + noLines[i + 2]) / 3;
      counts.darkest = Math.min(counts.darkest, light);
      counts.lightest = Math.max(counts.lightest, light);
    }
    if (packed(whole, i) !== EDGE || under === BACKGROUND || under === EDGE) continue;
    const weak = apartOf(under, EDGE) < 12 ? 1 : 0;
    if (cuts.has(under)) (counts.cut++, (counts.weakCut += weak));
    else if (pureFace(under)) (counts.face++, (counts.weakFace += weak));
    else (counts.blend++, (counts.weakBlend += weak));
  }
  return counts;
}

round2('12c dark colours of a model: the edges on the faces and on the cut', () => {
  // The bowl and the lid in colours a model gives them (`colors: "model"`), cut, from iso. A pixel
  // of an edge is weak when what it is drawn over is within 12 of 255 of the colour of a line.
  const s = ask(bowlAndLid(14), { section: cutBy(XZ, 0) });
  const rows: string[][] = [];
  for (const [label, bowl, lid] of [['the palette', 0x4e79a7, 0xf28e2b], ['a dark housing', 0x34495e, 0x555555], ['navy and brown', 0x2c3e50, 0x4b3621], ['slate and anthracite', 0x708090, 0x404040]] as [string, number, number][]) {
    const byOld = new Map<number, number>(s.legend.map((entry, i) => [parse(entry.color), [bowl, lid][i]]));
    const cutBody = new Map<number, number>(s.legend.filter((entry) => entry.cutColor).map((entry) => [parse(entry.cutColor as string), byOld.get(parse(entry.color)) as number]));
    for (const [way, lowest, cut, rule] of RULES) {
      const model: PictureModel = { ...s.model, bodies: s.model.bodies.map((body) => ({ ...body, color: byOld.get(body.color) as number })), fills: s.model.fills.map((fill) => ({ ...fill, color: timesColor(cutBody.get(fill.color) as number, cut) })) };
      const floor = (color: number): number => shadeFloorOf(color, lowest, rule);
      const over = edgesOver(model, s.view, s.width, s.height, floor, new Set([bowl, lid].map((color) => timesColor(color, cut))));
      keep(`dark-${label.replace(/ /g, '-')}-${way.replace(/[ ,:]+/g, '-')}`, d82(model, s.view, s.width, s.height, { floor }).rgb, s.width, s.height);
      rows.push([label, way, [bowl, lid].map((color) => `${hexOf(color)} ${floor(color).toFixed(2)}`).join(', '), [bowl, lid].map((color) => String(apartOf(timesColor(color, floor(color)), EDGE))).join(', '), [bowl, lid].map((color) => String(apartOf(timesColor(color, cut), EDGE))).join(', '), `${over.weakFace} of ${over.face}`, `${over.weakBlend} of ${over.blend}`, `${over.weakCut} of ${over.cut}`]);
    }
  }
  table('12c the bowl and the lid, cut, iso, in colours of a model: the pixels of edges that are weak', ['colours', 'the lowest shade and the cut', 'the floors', 'the darkest face from an edge, of 255', 'the cut from an edge', 'weak pixels of edges over a pure face', 'over a blend at a rim', 'over a cut'], rows);
});

round2('12d dark colours of a model, not cut: the edges on the faces and the shade the body gains, by the rule', () => {
  // Pictures with no cut, so that what is under an edge is a face or a blend of two faces: the
  // slate bowl alone, the bowl with the lid lifted, the plain part and the tapped plate in slate.
  const rows: string[][] = [];
  for (const [label, engine, args, colours] of [
    ['the bowl alone, slate', bowlAndLid(14), { bodies: ['bowl'] }, [0x34495e]],
    ['the bowl and the lid lifted, slate and anthracite', bowlAndLid(14), {}, [0x34495e, 0x404040]],
    ['the bowl alone, navy', bowlAndLid(14), { bodies: ['bowl'] }, [0x2c3e50]],
    ['the plain part, slate', plainPart(), {}, [0x34495e]],
    ['the tapped plate, slate', tappedPlate(), {}, [0x34495e]],
  ] as [string, Engine, Args, number[]][]) {
    const s = ask(engine, args);
    const byOld = new Map<number, number>(s.legend.map((entry, i) => [parse(entry.color), colours[i % colours.length]]));
    const model: PictureModel = { ...s.model, bodies: s.model.bodies.map((body) => ({ ...body, color: byOld.get(body.color) as number })) };
    for (const [way, lowest, , rule] of RULES) {
      const floor = (color: number): number => shadeFloorOf(color, lowest, rule);
      const over = edgesOver(model, s.view, s.width, s.height, floor, new Set());
      keep(`dark-not-cut-${label.replace(/[ ,]+/g, '-')}-${way.replace(/[ ,:]+/g, '-')}`, d82(model, s.view, s.width, s.height, { floor }).rgb, s.width, s.height);
      rows.push([label, way.replace(/, the cut 0\.\d/, ''), colours.map((color) => `${hexOf(color)} ${floor(color).toFixed(2)}`).join(', '), `${over.weakFace} of ${over.face}`, `${over.weakBlend} of ${over.blend}`, `${fmt(over.darkest)} to ${fmt(over.lightest)}`, `${fmt(100 * (1 - over.darkest / over.lightest))} %`]);
    }
  }
  table('12d colours of a model, not cut, iso: the pixels of edges that are weak, and the shade of the faces', ['picture', 'the rule', 'the floors', 'weak pixels of edges over a pure face', 'over a blend at a rim', 'the brightness of the faces', 'from the darkest to the lightest'], rows);
});

round2('13 a detail by the rasteriser of D82: the tolerances, the lines, the border, the time', () => {
  const cut = cutBy(XZ, 0);
  // ---- the rule of the allowance: D82's (by the model), round 1's (by the picture), and in samples
  const byPicture = (width: number, height: number): Probe['allowance'] => (size, sample) => 0.001 * Math.min(size, Math.hypot(width, height) * sample * 2);
  const cases: [string, Engine, Args, Vec3, number[]][] = [
    ['threads-seated', bowlAndLid(0), { view: 'front', section: cut }, [-40, 0, 35], [16, 4, 1]],
    ['threads-collide', bowlAndLid(0, false), { view: 'front', section: cut }, [-40, 0, 35], [16, 4, 1]],
    ['bowl-wall-iso', bowlAndLid(14), { bodies: ['bowl'] }, [0, -40, 34], [16, 4]],
    ['bowl-wall-front', bowlAndLid(14), { bodies: ['bowl'], view: 'front' }, [-40, 0, 34], [16, 4]],
    ['tapped-cosmetic-cut', tappedPlate(), { section: cutBy(XZ, -20) }, [60, 20, 5], [30, 10, 4]],
    ['tapped-modelled-cut', tappedPlate(), { section: cutBy(XZ, -20) }, [100, 20, 5], [30, 10]],
    ['tapped-cosmetic-top', tappedPlate(), { view: 'top' }, [60, 20, 10], [20, 8]],
    ['tapped-cosmetic-iso', tappedPlate(), {}, [60, 20, 10], [20, 8]],
    ['chamfer-iso', plainPart(), {}, [55, 12, 19], [8, 2]],
    ['chamfer-front', plainPart(), { view: 'front' }, [42, 0, 19], [8, 2]],
  ];
  const rows: string[][] = [];
  const fittedRows: string[][] = []; // the allowance of D82 in the fitted view of the same request, in samples
  let [same, count] = [0, 0];
  for (const size of [[800, 600], [1600, 1200]] as const) {
    if (size[0] === 1600 && !FULL) continue;
    for (const [name, engine, args, at, spans] of cases) {
      const s = ask(engine, { ...args, width: size[0], height: size[1] });
      fittedRows.push([name, `${size[0]}x${size[1]}`, fmt((0.001 * diagonalOf(s.model)) / (s.fitted.scale / 2), 1)]);
      for (const span of spans) {
        const camera = detailCamera(s.fitted, at, span, s.width);
        const stats = newStats();
        const model = d82(s.model, s.view, s.width, s.height, { camera, clipLines: true, stats });
        const picture = d82(s.model, s.view, s.width, s.height, { camera, clipLines: true, allowance: byPicture(s.width, s.height) });
        const samples = d82(s.model, s.view, s.width, s.height, { camera, clipLines: true, allowance: allowanceOfDetail });
        const whole = d82(s.model, s.view, s.width, s.height, { camera, ...DETAIL });
        const ms = timed(() => d82(s.model, s.view, s.width, s.height, { camera, ...DETAIL }), FULL ? REPEATS : 1);
        if (size[0] === 800) {
          keep(`detail-${name}-${span}`, whole.rgb, s.width, s.height);
          keep(`detail-${name}-${span}-by-the-model`, model.rgb, s.width, s.height);
        }
        count++;
        if (differing(model.rgb, samples.rgb) === 0) same++;
        const sample = span / s.width / 2;
        const diagonal = diagonalOf(s.model);
        rows.push([name, `${size[0]}x${size[1]}`, String(span), fmt((0.001 * diagonal) / sample, 1), fmt(allowanceOfDetail(diagonal, sample) / sample, 1), String(differing(model.rgb, samples.rgb)), String(differing(picture.rgb, samples.rgb)), String(differing(samples.rgb, whole.rgb)), fmt(ms), fmt(stats.ms.bodies), fmt(stats.ms.lines), fmt(stats.ms.fills)]);
      }
    }
  }
  table('13 details by the rasteriser of D82', ['detail', 'size', 'span mm', 'allowance of D82 in samples', 'in the rule of D85', 'pixels: D82 against two samples', 'round 1 against two samples', 'changed by the border rule', 'draw ms', 'bodies', 'lines', 'fills'], rows);
  console.log(`\n13 of ${count} details, ${same} are the same picture by D82's allowance and by two samples`);
  table('13a the allowance of D82 in the fitted view of each of these requests', ['request', 'size', 'samples of depth'], fittedRows);
});

round2('13b a detail: the lines walked and clipped, the smallest span, and where along the view the point lies', () => {
  const s = ask(bowlAndLid(0), { view: 'front', section: cutBy(XZ, 0) });
  // a point on the outline of the cut of the bowl: the middle of the longest slanted side of its
  // loops between z = 30 and z = 38, a flank of its thread on the left
  const flank = ((): Vec3 => {
    let [best, length] = [[0, 0, 0] as Vec3, 0];
    for (const fill of s.model.fills.slice(0, 1)) {
      const world = (u: number, v: number): Vec3 => [0, 1, 2].map((k) => fill.frame.origin[k] + u * fill.frame.x[k] + v * fill.frame.y[k]) as Vec3;
      for (const loop of fill.loops) {
        for (let i = 0; i < loop.length; i += 2) {
          const [a, b] = [world(loop[i], loop[i + 1]), world(loop[(i + 2) % loop.length], loop[(i + 3) % loop.length])];
          const [dx, dz] = [Math.abs(b[0] - a[0]), Math.abs(b[2] - a[2])];
          if (a[0] > 0 || Math.min(a[2], b[2]) < 30 || Math.max(a[2], b[2]) > 38 || dx < 0.2 || dz < 0.2 || Math.hypot(dx, dz) <= length) continue;
          [best, length] = [[(a[0] + b[0]) / 2, 0, (a[2] + b[2]) / 2], Math.hypot(dx, dz)];
        }
      }
    }
    return best;
  })();
  console.log(`\n13b the point of the details below: [${flank.map((value) => value.toFixed(4)).join(', ')}], on a flank of the thread of the bowl in the plane of the cut`);
  const rows: string[][] = [];
  for (const span of [133, 16, 2, 0.5, 0.1, 0.02, 0.005]) {
    const camera = detailCamera(s.fitted, flank, span, s.width);
    const [walked, clipped] = [newStats(), newStats()];
    // the lines as D82 walks them: not below a span of 0.02 mm, where it takes seconds
    const slow = span >= 0.02 ? d82(s.model, s.view, s.width, s.height, { camera, stats: walked }) : undefined;
    const fast = d82(s.model, s.view, s.width, s.height, { camera, clipLines: true, stats: clipped });
    if (slow) expect(Buffer.compare(slow.rgb, fast.rgb)).toBe(0);
    rows.push([String(span), slow ? String(walked.lineSteps) : '', slow ? fmt(walked.ms.lines) : '', String(clipped.lineSteps), fmt(clipped.ms.lines, 1), fmt(clipped.ms.bodies), fmt(clipped.ms.fills, 1)]);
    if (span <= 0.5) keep(`detail-span-${span}`, d82(s.model, s.view, s.width, s.height, { camera, ...DETAIL }).rgb, s.width, s.height);
  }
  table('13b the threads of the bowl and the lid, cut, 800 x 600: the steps of the lines by the span', ['span mm', 'steps as D82 walks', 'lines ms', 'steps clipped', 'lines ms', 'bodies ms', 'fills ms'], rows);

  // Where the fill of a cut ends against where the faces end, by the prototype, which counts both:
  // the samples the loops of the section fill and the back faces do not, and the other way round.
  const mismatch: string[][] = [];
  for (const span of [16, 1, 0.3, 0.1, 0.03, 0.01, 0.003]) {
    const own = shot(bowlAndLid(0), { view: 'front', section: cutBy(XZ, 0) }, { ...DEFAULTS, outline: false, lines: false }, { at: flank, span });
    const { both, onlyFill, onlyInside } = own.drawn.cap;
    // the outline crosses the picture: about the height of the picture in samples, or more, long
    mismatch.push([String(span), fmt((span / 800) * 1000, 3), String(both), String(onlyFill), String(onlyInside), fmt((onlyFill + onlyInside) / (2 * 600) / 2, 2)]);
    if (span <= 0.1) write(`detail-flank-${span}-prototype`, png(own.drawn.rgb, own.drawn.width, own.drawn.height, deflater.deflate));
  }
  const state = bowlAndLid(0).getState();
  const largest = Math.max(...Object.values(state.evaluation.bodies).flatMap((body) => [...body.bounds.min, ...body.bounds.max].map(Math.abs)));
  table(`13c the same place by the prototype: samples of the cut by the loops and by the back faces (the precision of the coordinates of this model is ${(1e-6 * Math.max(1, largest) * 1000).toFixed(3)} µm)`, ['span mm', 'a pixel in µm', 'by both', 'by the loops alone', 'by the back faces alone', 'apart, in pixels across an outline that crosses the picture'], mismatch);

  // The point moved along the view: the picture must not change. Two faces of two bodies in one
  // plane, as the internal reviewer drew them, and a face of each of two bodies at one depth, as codex did.
  const boxOf = (x0: number, y0: number, x1: number, y1: number, z0: number, z1: number): Solid => ({
    positions: new Float32Array([x0, y0, z0, x1, y0, z0, x1, y1, z0, x0, y1, z0, x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1]),
    triangles: new Uint32Array([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7]),
    faceIds: new Uint32Array(12),
  });
  const model: PictureModel = { bodies: [{ solid: boxOf(0, 0, 100, 100, 0, 100), color: PALETTE[0].color }, { solid: boxOf(40, 40, 60, 60, 50, 100), color: PALETTE[2].color }], lines: [], fills: [] };
  const along: string[][] = [];
  for (const [view, name] of [[VIEWS.iso, 'iso'], [VIEWS.top, 'top']] as const) {
    const fitted = fittedCamera(view.from, view.up, model.bodies, 800, 600);
    const on: Vec3 = [50, 50, 100];
    for (const span of [16, 2, 1, 0.3, 0.01]) {
      for (const back of [0, -0.000002, -90]) {
        const at: Vec3 = [on[0] + back * fitted.back[0], on[1] + back * fitted.back[1], on[2] + back * fitted.back[2]];
        const red = (camera: FittedCamera, probe: Probe): number => {
          const { rgb } = d82(model, view, 800, 600, { camera, ...probe });
          let count = 0;
          for (let i = 0; i < rgb.length; i += 3) if (rgb[i] > rgb[i + 2]) count++;
          return count;
        };
        const byPictureTie: Probe = { tie: (size, sample) => 1e-6 * Math.min(size, Math.hypot(800, 600) * sample * 2) };
        along.push([name, String(span), String(back), String(red(cameraAt(fitted, at, span, 800), byPictureTie)), String(red(cameraAt(fitted, at, span, 800), {})), String(red(detailCamera(fitted, at, span, 800), {}))]);
      }
    }
  }
  // The same two boxes with their edges as lines, the bytes compared (review, round 2): the point
  // inside the shared face and on a corner of the small box, which lands on the boundary of four
  // samples in the middle of the picture, where the rounding of the last bit of the camera decides.
  const edgesOf = (x0: number, y0: number, x1: number, y1: number, z0: number, z1: number): number[] => {
    const c: Vec3[] = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
    return [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]].flatMap(([a, b]) => [...c[a], ...c[b]]);
  };
  const lined: PictureModel = { ...model, lines: [{ segments: [...edgesOf(0, 0, 100, 100, 0, 100), ...edgesOf(40, 40, 60, 60, 50, 100)], color: EDGE, width: 1.5 }] };
  const moved: string[][] = [];
  for (const [view, name] of [[VIEWS.iso, 'iso'], [VIEWS.top, 'top'], [VIEWS.front, 'front']] as const) {
    const fitted = fittedCamera(view.from, view.up, lined.bodies, 800, 600);
    for (const [label, on] of [['inside the face', [50, 50, 100]], ['on a corner', [60, 60, 100]]] as [string, Vec3][]) {
      for (const span of [16, 1]) {
        const drawn = (back: number): Uint8Array => d82(lined, view, 800, 600, { camera: detailCamera(fitted, [on[0] + back * fitted.back[0], on[1] + back * fitted.back[1], on[2] + back * fitted.back[2]], span, 800), ...DETAIL }).rgb;
        const still = drawn(0);
        moved.push([name, label, String(span), ...[-0.000002, -90, 300, 1e6].map((back) => String(differing(still, drawn(back))))]);
        if (label === 'inside the face' && name !== 'iso') for (const back of [-90, 300, 1e6]) expect(differing(still, drawn(back))).toBe(0);
      }
    }
  }
  table('13e the same boxes with their edges drawn: pixels that change when the point moves along the view, of 480 000', ['view', 'the point', 'span mm', 'moved by -0.000002 mm', '-90 mm', '300 mm', '1 000 000 mm'], moved);
  table('13d two bodies with their tops in one plane (the one drawn first is blue): pixels of the second, red, body in a detail on that plane, of 480 000', ['view', 'span mm', 'the point moved along the view, mm', 'round 1: the middle at the point, the tie by the picture', 'the middle at the point, the tie by the model', 'D85 now: the middle slid to the middle of the bodies, the tie by the model'], along);
});

// Whether the frame of a detail reaches a box (`reachedBy` of the contract): the eight corners
// across the view, their rectangle against that of the picture grown by `grow` pixels.
function reaches(camera: FittedCamera, width: number, height: number, corners: Vec3[], grow = 1): boolean {
  const across = (axis: Vec3, half: number): boolean => {
    const along = corners.map((corner) => (corner[0] - camera.center[0]) * axis[0] + (corner[1] - camera.center[1]) * axis[1] + (corner[2] - camera.center[2]) * axis[2]);
    return Math.min(...along) <= half && Math.max(...along) >= -half;
  };
  return across(camera.right, (width / 2 + grow) * camera.scale) && across(camera.up, (height / 2 + grow) * camera.scale);
}
const cornersOf = (bounds: { min: Vec3; max: Vec3 }): Vec3[] => [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [i & 1 ? bounds.max[0] : bounds.min[0], i & 2 ? bounds.max[1] : bounds.min[1], i & 4 ? bounds.max[2] : bounds.min[2]] as Vec3);

round2('13f a detail of an assembly: every body of the request in the model, or only those the frame reaches', () => {
  const engine = joint();
  const state = engine.getState();
  const ids = Object.keys(state.evaluation.bodies);
  const rows: string[][] = [];
  for (const [name, args] of [['iso', {}], ['cut, iso', { section: cutBy(XZ, 0) }], ['top', { view: 'top' }]] as [string, Args][]) {
    const s = ask(engine, args);
    const housing = state.evaluation.bodies.housing.bounds;
    // a point on the rim of the housing, and one at its middle
    for (const [where, at] of [['the rim of the housing', [housing.max[0] - 3, 0, housing.max[2]]], ['the middle of the top', [0, 0, housing.max[2]]]] as [string, Vec3][]) {
      for (const span of [20, 4]) {
        const camera = detailCamera(s.fitted, at, span, s.width);
        const drawnIds = s.legend.map((entry) => entry.body);
        const reached = drawnIds.filter((id) => reaches(camera, s.width, s.height, cornersOf(state.evaluation.bodies[id].bounds)));
        const only: PictureModel = { ...s.model, bodies: s.model.bodies.filter((_, i) => reached.includes(drawnIds[i])) };
        const all = d82(s.model, s.view, s.width, s.height, { camera, ...DETAIL }).rgb;
        // the same camera and the same sizes of the tolerances, so that only the bodies differ
        const size = diagonalOf(s.model);
        const fewer = d82(only, s.view, s.width, s.height, { camera, ...DETAIL, allowance: (_, sample) => allowanceOfDetail(size, sample), tie: () => 1e-6 * size }).rgb;
        // which of the listed bodies have any of their shape in the frame: each drawn alone in it
        const showing = reached.filter((id) => {
          const alone: PictureModel = { bodies: [s.model.bodies[drawnIds.indexOf(id)]], lines: [], fills: [], ...(s.model.clip ? { clip: s.model.clip } : {}) };
          const { rgb } = d82(alone, s.view, s.width, s.height, { camera });
          return countRgb(rgb, BACKGROUND) < s.width * s.height;
        });
        rows.push([name, where, String(span), `${drawnIds.length} of ${ids.length}`, String(reached.length), String(showing.length), String(differing(all, fewer)), fmt(timed(() => d82(s.model, s.view, s.width, s.height, { camera, ...DETAIL }))), fmt(timed(() => d82(only, s.view, s.width, s.height, { camera, ...DETAIL })))]);
      }
    }
  }
  table('13f details of the joint, 800 x 600', ['view', 'the point', 'span mm', 'bodies drawn', 'reached by the frame', 'of them with any of their shape in the frame', 'pixels that differ without the bodies not reached', 'every body ms', 'the reached ms'], rows);
});

round2('14 a cut by the rasteriser of D82 with the triangles that are cut away whole left out', () => {
  const cut = cutBy(XZ, 0);
  const shots: [string, Engine, Args][] = [
    ['plain-cut-iso', plainPart(), { section: cutBy(XZ, -25) }],
    ['bowl-cut-iso', bowlAndLid(14), { section: cut }],
    ['bowl-cut-front', bowlAndLid(0), { view: 'front', section: cut }],
    ['tapped-cut-iso', tappedPlate(), { section: cutBy(XZ, -20) }],
    ['joint-cut-top', joint(), { view: 'top', section: cutBy(XY, 40) }],
    ['joint-cut-iso', joint(), { section: cutBy(XZ, 0) }],
    ...(FULL
      ? ([
          ['bowl-seated-cut-1600', bowlAndLid(0), { view: 'front', section: cut, width: 1600, height: 1200 }],
          ['tapped-cut-front-1600', tappedPlate(), { view: 'front', section: cutBy(XZ, -20), width: 1600, height: 1200 }],
          ['joint-cut-iso-1600', joint(), { section: cutBy(XZ, 0), width: 1600, height: 1200 }],
        ] as [string, Engine, Args][])
      : []),
  ];
  const rows: string[][] = [];
  for (const [name, engine, args] of shots) {
    const s = ask(engine, args);
    const [asIs, left] = [newStats(), newStats()];
    const before = d82(s.model, s.view, s.width, s.height, { stats: asIs });
    const after = d82(s.model, s.view, s.width, s.height, { skipCutAway: true, stats: left });
    expect(Buffer.compare(before.rgb, after.rgb)).toBe(0);
    const { section: _section, ...whole } = args;
    const uncut = ask(engine, whole);
    const [a, b, c, d] = [timed(() => d82(s.model, s.view, s.width, s.height)), timed(() => d82(s.model, s.view, s.width, s.height, { skipCutAway: true })), timed(() => d82(uncut.model, uncut.view, uncut.width, uncut.height)), fastest(() => shot(engine, args)).drawn.ms.total];
    rows.push([name, `${s.width}x${s.height}`, String(asIs.tested), String(left.tested), fmt(a), fmt(b), fmt(c), fmt(d)]);
  }
  table('14 a cut: the samples of triangles tested and the time, as D82 has it and with the triangles cut away whole left out', ['picture', 'size', 'samples tested by D82', 'left out', 'D82 ms', 'left out ms', 'the same view not cut, D82 ms', 'the prototype, cut, ms'], rows);
  // the worst case D82 records, with a cut: plates seen face on, the cut across the stack (half of
  // the plates are cut away whole) and along it (every plate is cut in two)
  const stack = (plates: number): PictureModel['bodies'] => Array.from({ length: plates }, (_, i) => {
    const z = 2 * i;
    const positions = new Float32Array([0, 0, z, 100, 0, z, 100, 100, z, 0, 100, z, 0, 0, z + 1, 100, 0, z + 1, 100, 100, z + 1, 0, 100, z + 1]);
    const triangles = new Uint32Array([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7]);
    return { solid: { positions, triangles, faceIds: new Uint32Array(12) }, color: 0x4e79a7 };
  });
  const stackRows: string[][] = [];
  for (const plates of FULL ? [10, 100] : [10]) {
    const bodies = stack(plates);
    for (const [label, clip] of [['not cut', undefined], ['cut across the stack, the upper half away', { origin: [0, 0, plates - 0.5] as Vec3, normal: [0, 0, 1] as Vec3 }], ['cut along the stack, half of every plate away', { origin: [50, 0, 0] as Vec3, normal: [1, 0, 0] as Vec3 }]] as const) {
      const model: PictureModel = { bodies, lines: [], fills: [], ...(clip ? { clip } : {}) };
      const camera = fittedCamera(VIEWS.top.from, VIEWS.top.up, bodies, 1600, 1600);
      let before: Uint8Array = new Uint8Array(0);
      let after: Uint8Array = new Uint8Array(0);
      const repeats = FULL ? 2 : 1;
      const times = [timed(() => (before = d82(model, VIEWS.top, 1600, 1600).rgb), repeats), timed(() => (after = d82(model, VIEWS.top, 1600, 1600, { skipCutAway: true }).rgb), repeats), timed(() => draw(model, camera, 1600, 1600), repeats)];
      expect(Buffer.compare(before, after)).toBe(0);
      stackRows.push([String(plates), label, ...times.map((ms) => fmt(ms))]);
    }
  }
  table('14b plates of 100 x 100 stacked, from the top at 1600 x 1600', ['plates', 'cut', 'D82 ms', 'left out ms', 'the prototype ms'], stackRows);
});

// The pixel a point of the model lands in, by the camera of the picture.
const pixelOf = (camera: FittedCamera, width: number, height: number, point: Vec3): [number, number] => {
  const across = (axis: Vec3): number => (point[0] - camera.center[0]) * axis[0] + (point[1] - camera.center[1]) * axis[1] + (point[2] - camera.center[2]) * axis[2];
  return [Math.floor(width / 2 + across(camera.right) / camera.scale), Math.floor(height / 2 - across(camera.up) / camera.scale)];
};
// Whether a pixel is a shade of a colour: its three bytes are those of the colour times one factor.
const shadeOfColor = (pixel: number, color: number): number | undefined => {
  // each byte of the pixel allows a stretch of factors; a shade is where the three stretches meet
  const [p, c] = [channels(pixel), channels(color)];
  const low = Math.max(...p.map((value, k) => (value - 0.5) / c[k]));
  const high = Math.min(...p.map((value, k) => (value + 0.5) / c[k]));
  return low < high && timesColor(color, (low + high) / 2) === pixel ? (low + high) / 2 : undefined;
};

round2('15d the hollow of the bowl by points derived from the camera', () => {
  // The bowl alone, iso. Five points on the inner wall of its pocket (radius 37, z = 30) on the
  // side away from the camera, and five on its outer wall under the thread (radius 40, z = 14) on
  // the side of the camera, each 25° from the next; where they land is asked of the camera.
  const rows: string[][] = [];
  // the points 25° apart, as the scenario has them, and (at 800 x 600) other spreads: the window
  // in which the assertion holds (round 3 of the reviews)
  for (const [width, height, apart] of [[800, 600, 25], [1600, 1200, 25], [400, 300, 25], [800, 600, 20], [800, 600, 22.5], [800, 600, 27.5], [800, 600, 30], [800, 600, 32.5], [800, 600, 35], [800, 600, 40]] as const) {
    const s = ask(bowlAndLid(14), { bodies: ['bowl'], width, height });
    const color = parse(s.legend[0].color);
    const towards = Math.atan2(s.fitted.back[1], s.fitted.back[0]); // the side of the camera, about the axis of the bowl
    const angles = [-2, -1, 0, 1, 2].map((step) => (step * apart * Math.PI) / 180);
    const pocket = angles.map((angle) => pixelOf(s.fitted, width, height, [37 * Math.cos(towards + Math.PI + angle), 37 * Math.sin(towards + Math.PI + angle), 30]));
    const outer = angles.map((angle) => pixelOf(s.fitted, width, height, [40 * Math.cos(towards + angle), 40 * Math.sin(towards + angle), 14]));
    for (const floor of width === 800 && apart === 25 ? [0.88, 0.8, 0.78, 0.77, 0.75, 0.64] : [0.88, 0.8, 0.75, 0.64]) {
      const { rgb } = d82(s.model, s.view, width, height, { floor: () => floor });
      const at = ([x, y]: [number, number]): number => packed(rgb, 3 * (y * width + x));
      const shades = [...pocket, ...outer].map((pixel) => shadeOfColor(at(pixel), color));
      const lights = (pixels: [number, number][]): number[] => pixels.map(([x, y]) => lightAt(rgb, width, x, y)).sort((a, b) => a - b);
      const [inside, outside] = [lights(pocket), lights(outer)];
      rows.push([`${width}x${height}`, `${apart}°`, floor.toFixed(2), shades.every((shade) => shade !== undefined) ? 'all ten' : `${shades.filter((shade) => shade === undefined).length} are not`, inside.map((v) => fmt(v)).join(' '), outside.map((v) => fmt(v)).join(' '), `${fmt(100 * (1 - inside[2] / outside[4]), 1)} %`, `${fmt(100 * (1 - inside[0] / outside[4]), 1)} %`, `${fmt(100 * (1 - Math.min(...shades.map((shade) => shade ?? 1)) / Math.max(...shades.map((shade) => shade ?? 0))), 1)} %`, ((): string => {
        // the pair the scenario asserts: the pocket on its dark side against the wall in the same column, by their shades
        const [inner, wall] = [shades.slice(0, 5).map((shade) => shade ?? 1), shades.slice(5).map((shade) => shade ?? 1)];
        const dark = inner.indexOf(Math.min(...inner));
        return `${fmt(100 * (1 - inner[dark] / wall[4 - dark]), 2)} % (columns ${pocket[dark][0]} and ${outer[4 - dark][0]}); the other side ${fmt(100 * (1 - wall[dark] / inner[4 - dark]), 2)} % the other way`;
      })(), // a point of the pocket and the point of the wall at its angle share a normal: how far their two shades are apart
      fmt(Math.max(...[0, 1, 2, 3, 4].map((i) => Math.abs((shades[i] ?? 9) - (shades[5 + i] ?? 0)))), 3)]);
    }
    if (width === 800 && apart === 25) console.log(`\n15d at 800 x 600 the points of the pocket land at ${pocket.map((p) => p.join(',')).join(' ')} and those of the wall at ${outer.map((p) => p.join(',')).join(' ')}`);
  }
  table('15d the bowl alone, iso: five pixels of the pocket and five of the outer wall, by the camera', ['size', 'the points apart', 'floor', 'shades of the body', 'the pocket, sorted', 'the outer wall, sorted', 'the median of the pocket under the lightest of the wall', 'the darkest of the pocket under it', 'the darkest shade under the lightest, of the ten', 'the pocket on its dark side under the wall in its column, by the factors', 'a point of the pocket against the point of the wall at its angle: the largest difference of the two factors'], rows);
});

// The length of the loops of a region, in millimetres.
const perimeterOf = (loops: number[][]): number => loops.reduce((sum, loop) => {
  let length = 0;
  for (let i = 0; i < loop.length; i += 2) length += Math.hypot(loop[(i + 2) % loop.length] - loop[i], loop[(i + 3) % loop.length] - loop[i + 1]);
  return sum + length;
}, 0);

round2('15 what scenario 20 would assert, measured on the pictures as the operation draws them', () => {
  // ---- the area of a cut by its pixels against the query `section`
  const rows: string[][] = [];
  for (const [name, engine, offset] of [['bowl and lid', bowlAndLid(0), 0], ['plain part', plainPart(), -25], ['tapped plate', tappedPlate(), -20], ['joint', joint(), 0]] as [string, Engine, number][]) {
    const section = engine.query('section', { plane: XZ, offset });
    if (!section.ok) throw new Error(section.error.message);
    for (const [width, height] of [[800, 600], [1600, 1200]] as const) {
      if (width === 1600 && !FULL && name !== 'bowl and lid') continue;
      const s = ask(engine, { view: 'front', section: cutBy(XZ, offset), width, height });
      const drawn = d82(s.model, s.view, width, height);
      const lowered = d82(s.model, s.view, width, height, { floor: (color) => shadeFloorOf(color, 0.75) });
      const bare = d82({ ...s.model, lines: [] }, s.view, width, height);
      for (const entry of s.legend) {
        if (!entry.cutColor) continue;
        const area = section.result.bodies.find((body) => body.body === entry.body)?.area ?? Number.NaN;
        const perimeter = perimeterOf(s.regions.filter((region) => region.body === entry.body).flatMap((region) => region.loops));
        const mm2 = (rgb: Uint8Array): number => countRgb(rgb, parse(entry.cutColor as string)) * drawn.scale * drawn.scale;
        const per = (value: number): string => `${fmt((100 * (value - area)) / area, 2)} %`;
        // the strip along the outline that is not in the colour of the cut, in pixels
        const strip = (value: number): string => fmt((area - value) / (perimeter * drawn.scale), 2);
        rows.push([name, entry.body, `${width}x${height}`, fmt(area, 1), fmt(perimeter, 1), per(mm2(bare.rgb)), strip(mm2(bare.rgb)), per(mm2(drawn.rgb)), strip(mm2(drawn.rgb)), strip(mm2(lowered.rgb))]);
        if (name !== 'joint') {
          expect((area - mm2(drawn.rgb)) / (perimeter * drawn.scale)).toBeGreaterThan(0.75);
          expect((area - mm2(drawn.rgb)) / (perimeter * drawn.scale)).toBeLessThan(2);
        }
      }
    }
  }
  table('15 the area of a cut from the front by its pixels against the query section', ['model', 'body', 'size', 'section mm2', 'its outline mm', 'without the lines', 'the strip lost, pixels of the outline', 'as the operation draws it', 'the strip lost, pixels', 'the same with a lowest shade of 0.75'], rows);

  // ---- no face in the colour of a cut: the same view not cut, as the operation draws it (with
  // its lines, whose pixels are blends), at the lowest shade and the cut the design recommends
  const notCut = ask(bowlAndLid(0), { view: 'front' });
  const asRecommended = d82(notCut.model, notCut.view, notCut.width, notCut.height, { floor: (color) => shadeFloorOf(color, 0.75) }).rgb;
  const inCutColor = notCut.legend.map((entry) => `${entry.body} ${countRgb(asRecommended, timesColor(parse(entry.color), 0.6))} at 0.6 and ${countRgb(asRecommended, timesColor(parse(entry.color), 0.7))} at 0.7`);
  console.log(`\n15a the bowl and the lid from the front, not cut, at a lowest shade of 0.75: pixels in the colour a cut of each body would have: ${inCutColor.join('; ')}`);
  for (const entry of notCut.legend) expect(countRgb(asRecommended, timesColor(parse(entry.color), 0.6))).toBe(0);

  // ---- the threads 16 mm across: do the two cuts keep apart?
  const gapRows: string[][] = [];
  for (const [name, engine] of [['seated', bowlAndLid(0)], ['the default phase', bowlAndLid(0, false)]] as [string, Engine][]) {
    const s = ask(engine, { view: 'front', section: cutBy(XZ, 0) });
    const camera = detailCamera(s.fitted, [-40, 0, 35], 16, s.width);
    const { rgb } = d82(s.model, s.view, s.width, s.height, { camera, ...DETAIL });
    const [first, second] = s.legend.filter((entry) => entry.cutColor).map((entry) => parse(entry.cutColor as string));
    // along every row, the fewest pixels between a pixel of one cut and a pixel of the other,
    // and of what colours they are
    let least = Infinity;
    let rowsWithBoth = 0;
    let touching = 0;
    for (let y = 0; y < s.height; y++) {
      let [lastFirst, lastSecond, here] = [-1, -1, Infinity];
      for (let x = 0; x < s.width; x++) {
        const color = packed(rgb, 3 * (y * s.width + x));
        if (color === first) {
          lastFirst = x;
          if (lastSecond >= 0) here = Math.min(here, x - lastSecond - 1);
        } else if (color === second) {
          lastSecond = x;
          if (lastFirst >= 0) here = Math.min(here, x - lastFirst - 1);
        }
      }
      if (here < Infinity) {
        rowsWithBoth++;
        least = Math.min(least, here);
        if (here <= 4) touching++;
      }
    }
    const interference = engine.query('interference', { bodies: ['bowl', 'lid'] });
    gapRows.push([name, String(rowsWithBoth), String(least), String(touching), interference.ok ? JSON.stringify(interference.result).slice(0, 110) : interference.error.message.slice(0, 110)]);
  }
  table('15b the threads of the bowl and the lid, cut, 16 mm across 800 pixels (0.02 mm a pixel): between the two cuts along a row', ['the lid', 'rows with both cuts', 'the fewest pixels between them', 'rows with 4 pixels or fewer between', 'the query interference'], gapRows);

  // ---- the bowl alone from the front, its threaded wall: the silhouette along the rows
  const s = ask(bowlAndLid(14), { bodies: ['bowl'], view: 'front' });
  const camera = detailCamera(s.fitted, [-40, 0, 30], 24, s.width);
  const { rgb } = d82(s.model, s.view, s.width, s.height, { camera, ...DETAIL });
  keep('detail-bowl-silhouette', rgb, s.width, s.height);
  const edge: number[] = [];
  for (let y = 0; y < s.height; y++) {
    let x = 0;
    while (x < s.width && packed(rgb, 3 * (y * s.width + x)) === BACKGROUND) x++;
    edge.push(x);
  }
  // rows of the picture by the height of the model: z = 30 in the middle, 0.03 mm a pixel
  const zOf = (y: number): number => 30 + (s.height / 2 - y - 0.5) * (24 / s.width);
  const stretch = (from: number, to: number): number[] => edge.filter((_, y) => zOf(y) >= from && zOf(y) <= to);
  const turns = (values: number[]): number => {
    // the times the silhouette passes its middle going out
    const middle = (Math.min(...values) + Math.max(...values)) / 2;
    let count = 0;
    for (let i = 1; i < values.length; i++) if (values[i - 1] >= middle && values[i] < middle) count++;
    return count;
  };
  // (over three whole pitches, 29 to 38, the count does not depend on where the window starts)
  console.log(`\n15c over three whole pitches (z from 29 to 38) the silhouette goes out ${turns(stretch(29, 38))} times; over 29 to 38.5: ${turns(stretch(29, 38.5))}; over 29.7 to 38.7: ${turns(stretch(29.7, 38.7))}; over 28.6 to 38.1: ${turns(stretch(28.6, 38.1))}`);
  const [threaded, plain] = [stretch(29, 38.5), stretch(22, 26)];
  console.log(`\n15c the bowl alone from the front, 24 mm across 800 pixels (0.03 mm a pixel): the first pixel that is not background, row by row. On the thread (z from 29 to 38.5): from ${Math.min(...threaded)} to ${Math.max(...threaded)}, ${(Math.max(...threaded) - Math.min(...threaded)) * 0.03} mm, going out ${turns(threaded)} times; on the plain wall (z from 22 to 26): from ${Math.min(...plain)} to ${Math.max(...plain)}`);
});

// The type of a command stays named in the file for the kits of the scenarios it builds with.
export type { Command };
