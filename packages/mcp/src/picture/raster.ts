// The picture of a model drawn without a renderer (D82): a z-buffer over the triangles of the
// bodies, for the server, which has no app to draw with. A parallel view, as the app's: the camera
// of a named view fitted to the bodies or held at a point (`cameraOf`, D85), the light hanging on
// the camera, the edges and the outlines of a cut as lines, the cut through the triangles sample
// by sample and its regions filled. Two by two samples per pixel, averaged.
//
// This module has no dependency on Node or on a browser.
import type { Vec3 } from '@trymesh/engine';
import type { ViewCamera } from '../view-image';
import { cameraOf, keptSide } from './camera';
import { BACKGROUND, type Fill, HIGHEST_FLOOR, type LineSet, type PictureModel, shadeFloor } from './model';
import { placePoint } from './pose';

// The highest floor of the shade (`HIGHEST_FLOOR` of `model.ts`): D82 drew every colour from it,
// and no colour is drawn from higher. The floor of a body is that of its colour (`shadeFloor`,
// D85): the lowest at which it keeps its own name and its faces stay apart from the colours of the
// lines, not under `LOWEST_SHADE`.
export const SHADE_FLOOR = HIGHEST_FLOOR;
// The light in the coordinates of the camera, as the app hangs it on its camera (`viewport.ts`):
// a little from the right, more from above, from the observer.
const LIGHT = { right: 0.4, up: 0.7, back: 1 };
const SAMPLES = 2; // per pixel, in each direction
const LINE_REACH = 1; // a line covers its sample and one on every side: three samples, 1.5 pixels
// Of the size of the model (the diagonal of its box): how far behind the faces about it a line, or
// a fill behind a face, may lie and still be drawn, in a fitted view. A detail has its own rule
// (`detailAllowance`).
const ALLOWANCE = 0.001;
// Of the size of the model: how much nearer a face must be than what a sample holds to be drawn
// over it. Above the rounding of a depth (stored in 32 bits), far below any gap that is modelled.
const SAME_DEPTH = 1e-6;

// The allowance of a line (and of a fill behind a face) in a detail (D85), in millimetres of
// depth, from the size of the model and the scale of the picture (mm per pixel): one pixel, two
// samples, as a depth, not more than the thousandth of the size of the model a fitted view allows
// and not less than its millionth, the rounding of a depth. A thousandth of a model is a few
// samples of depth in a fitted view and hundreds in a detail, where it would show a line that lies
// well behind a face of the thin things a detail is asked for. A fitted view keeps `ALLOWANCE`, so
// no picture without a detail changes.
export const detailAllowance = (size: number, scale: number): number => Math.min(ALLOWANCE * size, Math.max(scale, SAME_DEPTH * size));

const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const rgbOf = (color: number): [number, number, number] => [(color >> 16) & 255, (color >> 8) & 255, color & 255];

// The picture of `model` from the camera of a request at `width` × `height` pixels (`cameraOf`: a
// named view fitted to the bodies of the model, or a detail of it): the rows of the picture from
// the top, three bytes (red, green, blue) per pixel, and the scale in millimetres per pixel.
// - A point lands at x = width/2 + (p − center)·right / scale, y = height/2 − (p − center)·up /
//   scale, with the depth (p − center)·back: larger is nearer.
// - A face is drawn where it is nearer than what a sample holds, by more than a millionth of the
//   size of the model: of two faces at the same depth the one drawn first stays.
// - A face is its colour times floor + (1 − floor) · max(0, n · light), with the floor of the
//   colour of its body (`shadeFloor`, D85: 0.75 for every colour of the palette but pink, never
//   above D82's 0.88), asked once a body. Without a cut a face turned from the camera is not
//   drawn (a body is closed); with one it is, lit from its other side: the inside of a cut body
//   shows through the cut.
// - The cut (`clip`): a sample on the side that is cut away is skipped, so the cut goes through
//   the triangles. The fills of its regions lie in the plane, win over a face at the same depth and
//   are drawn in their colour as given, not lit; a plane seen edge on is not filled.
// - A line is drawn three samples wide where its depth, plus the allowance (a thousandth of the
//   size of the model; in a detail `detailAllowance`), is not behind the farthest of the nine
//   samples about it: so an edge on its two faces shows whatever their slope. Lines write no
//   depth; `onTop` lines are not tested. A hidden line can show where a face is steep to the
//   view, within about a sample and a half of depth along that face, and as a short stub where a
//   hidden curve meets a round silhouette (the background counts as farthest; leaving it out
//   would hide the outline edges of round bodies). Known limits. A neighbour outside the picture
//   is left out of the nine (D85): a detail has bodies at its border, where counting it as the
//   background showed every hidden line that crosses the border as a tick.
// - Of the walk of a segment only the steps that can land within the reach of the picture are
//   walked (D85): the walk is that of the whole segment, entered and left by the index of a step,
//   so the samples drawn are those of the whole walk, at any span of a detail in about the same
//   time. A triangle that a cut removes whole (all three corners on the side cut away) is not
//   walked. Neither changes a pixel.
export function rasterPicture(model: PictureModel, camera: ViewCamera, width: number, height: number): { rgb: Uint8Array; scale: number } {
  const fitted = cameraOf(camera, model.bodies, width, height);
  const { right, up, back, center, scale } = fitted;
  const W = width * SAMPLES;
  const H = height * SAMPLES;
  const perMm = SAMPLES / scale; // samples per millimetre
  const color = new Uint8Array(W * H * 3);
  const [br, bg, bb] = rgbOf(BACKGROUND);
  for (let i = 0; i < W * H; i++) {
    color[3 * i] = br;
    color[3 * i + 1] = bg;
    color[3 * i + 2] = bb;
  }
  const depth = new Float32Array(W * H).fill(-Infinity);
  // A point of the model in samples: its column and row (the centre of sample (i, j) is at
  // i + 0.5, j + 0.5) and its depth in millimetres.
  const cx = dot(center, right);
  const cy = dot(center, up);
  const cz = dot(center, back);
  const project = (x: number, y: number, z: number, out: Float64Array, at: number): void => {
    out[at] = W / 2 + (x * right[0] + y * right[1] + z * right[2] - cx) * perMm;
    out[at + 1] = H / 2 - (x * up[0] + y * up[1] + z * up[2] - cy) * perMm;
    out[at + 2] = x * back[0] + y * back[1] + z * back[2] - cz;
  };
  const light = ((): Vec3 => {
    const l: Vec3 = [0, 1, 2].map((k) => LIGHT.right * right[k] + LIGHT.up * up[k] + LIGHT.back * back[k]) as Vec3;
    const length = Math.hypot(l[0], l[1], l[2]);
    return [l[0] / length, l[1] / length, l[2] / length];
  })();
  const kept = model.clip ? keptSide(model.clip) : undefined;

  // ---- the bodies: their points in the model and in samples first, for the size of the model
  const low: Vec3 = [Infinity, Infinity, Infinity];
  const high: Vec3 = [-Infinity, -Infinity, -Infinity]; // the box of the model, for its size
  const placed = model.bodies.map((body) => {
    const { positions } = body.solid;
    const count = positions.length / 3;
    const world = new Float64Array(3 * count);
    const screen = new Float64Array(3 * count);
    const side = kept ? new Float64Array(count) : undefined; // ≥ 0: kept by the cut
    for (let v = 0; v < count; v++) {
      const [x, y, z] = body.transform ? placePoint(body.transform, positions[3 * v], positions[3 * v + 1], positions[3 * v + 2]) : [positions[3 * v], positions[3 * v + 1], positions[3 * v + 2]];
      world[3 * v] = x;
      world[3 * v + 1] = y;
      world[3 * v + 2] = z;
      project(x, y, z, screen, 3 * v);
      for (let k = 0; k < 3; k++) {
        low[k] = Math.min(low[k], world[3 * v + k]);
        high[k] = Math.max(high[k], world[3 * v + k]);
      }
      if (side && kept) side[v] = kept.normal[0] * x + kept.normal[1] * y + kept.normal[2] * z + kept.constant;
    }
    return { world, screen, side };
  });
  // the size of the model: the diagonal of its box (nothing to draw: of the picture)
  const size = low[0] <= high[0] ? Math.hypot(high[0] - low[0], high[1] - low[1], high[2] - low[2]) : Math.hypot(width, height) * scale;
  const allowance = camera.detail ? detailAllowance(size, scale) : ALLOWANCE * size;
  // A face is drawn over what a sample holds only when it is nearer by more than this: at the same
  // depth (two bodies with faces in one plane) the one drawn first stays, not bands of both.
  const tie = SAME_DEPTH * size;
  model.bodies.forEach((body, k) => {
    const { triangles } = body.solid;
    const { world, screen, side } = placed[k];
    const base = rgbOf(body.color);
    const floor = shadeFloor(body.color);
    for (let t = 0; t < triangles.length; t += 3) {
      const [a, b, c] = [triangles[t], triangles[t + 1], triangles[t + 2]];
      // the normal from the sides, in the model
      const u: Vec3 = [world[3 * b] - world[3 * a], world[3 * b + 1] - world[3 * a + 1], world[3 * b + 2] - world[3 * a + 2]];
      const w: Vec3 = [world[3 * c] - world[3 * a], world[3 * c + 1] - world[3 * a + 1], world[3 * c + 2] - world[3 * a + 2]];
      let n: Vec3 = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      const length = Math.hypot(n[0], n[1], n[2]);
      if (!(length > 0)) continue;
      n = [n[0] / length, n[1] / length, n[2] / length];
      const facing = dot(n, back);
      if (facing <= 0) {
        if (!kept) continue;
        n = [-n[0], -n[1], -n[2]];
      }
      const factor = floor + (1 - floor) * Math.max(0, dot(n, light));
      const r = Math.round(base[0] * factor);
      const g = Math.round(base[1] * factor);
      const bl = Math.round(base[2] * factor);
      triangle(screen, a, b, c, side, r, g, bl);
    }
  });

  // Fills over the bodies (the lines that belong to bodies first, so a fill covers those behind it),
  // then the lines drawn over the fills, as the app orders them.
  for (const set of model.lines) if (!set.overFills) line(set);
  for (const fill of model.fills) region(fill);
  for (const set of model.lines) if (set.overFills) line(set);

  // ---- the picture: the mean of the samples of every pixel
  const rgb = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      for (let k = 0; k < 3; k++) {
        let sum = 0;
        for (let j = 0; j < SAMPLES; j++) for (let i = 0; i < SAMPLES; i++) sum += color[3 * ((y * SAMPLES + j) * W + x * SAMPLES + i) + k];
        rgb[3 * (y * width + x) + k] = Math.round(sum / (SAMPLES * SAMPLES));
      }
    }
  }
  return { rgb, scale };

  // A triangle of three projected vertices: every sample whose centre has no negative barycentric
  // coordinate, with its depth, and with a cut only where the interpolated side is kept.
  function triangle(screen: Float64Array, a: number, b: number, c: number, side: Float64Array | undefined, r: number, g: number, bl: number): void {
    const [ax, ay, az] = [screen[3 * a], screen[3 * a + 1], screen[3 * a + 2]];
    const [bx, by, bz] = [screen[3 * b], screen[3 * b + 1], screen[3 * b + 2]];
    const [qx, qy, qz] = [screen[3 * c], screen[3 * c + 1], screen[3 * c + 2]];
    const area = (bx - ax) * (qy - ay) - (by - ay) * (qx - ax);
    if (!(Math.abs(area) > 1e-12)) return; // no area in the picture
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx, qx) - 0.5));
    const x1 = Math.min(W - 1, Math.ceil(Math.max(ax, bx, qx) - 0.5));
    const y0 = Math.max(0, Math.floor(Math.min(ay, by, qy) - 0.5));
    const y1 = Math.min(H - 1, Math.ceil(Math.max(ay, by, qy) - 0.5));
    const [sa, sb, sc] = side ? [side[a], side[b], side[c]] : [0, 0, 0];
    // cut away whole: every sample of it would be thrown away below (D85)
    if (side && sa < 0 && sb < 0 && sc < 0) return;
    for (let j = y0; j <= y1; j++) {
      const py = j + 0.5;
      for (let i = x0; i <= x1; i++) {
        const px = i + 0.5;
        const wa = ((bx - px) * (qy - py) - (by - py) * (qx - px)) / area;
        const wb = ((qx - px) * (ay - py) - (qy - py) * (ax - px)) / area;
        const wc = 1 - wa - wb;
        if (wa < 0 || wb < 0 || wc < 0) continue;
        if (side && wa * sa + wb * sb + wc * sc < 0) continue;
        const index = j * W + i;
        const d = wa * az + wb * bz + wc * qz;
        if (d <= depth[index] + tie) continue;
        depth[index] = d;
        color[3 * index] = r;
        color[3 * index + 1] = g;
        color[3 * index + 2] = bl;
      }
    }
  }

  // A set of lines: each segment stepped sample by sample.
  function line(set: LineSet): void {
    const [r, g, b] = rgbOf(set.color);
    const reach = LINE_REACH;
    const s = set.segments;
    const ends = new Float64Array(6);
    for (let k = 0; k + 5 < s.length; k += 6) {
      project(s[k], s[k + 1], s[k + 2], ends, 0);
      project(s[k + 3], s[k + 4], s[k + 5], ends, 3);
      const steps = Math.max(1, Math.ceil(Math.max(Math.abs(ends[3] - ends[0]), Math.abs(ends[4] - ends[1]))));
      // The steps that can land within the reach of the picture: where the segment is inside
      // the picture grown by the reach, a step more on each side for the rounding. In a detail
      // a segment can be millions of samples long on the screen and cross the picture in a few
      // thousand; the steps walked are those of the whole walk, so the samples are the same.
      let [t0, t1] = [0, 1];
      for (const [from, to, extent] of [[ends[0], ends[3], W], [ends[1], ends[4], H]]) {
        const [low, high] = [-reach, extent + reach];
        if (from === to) {
          if (!(from >= low && from <= high)) t1 = -1;
          continue;
        }
        const [p, q] = [(low - from) / (to - from), (high - from) / (to - from)];
        t0 = Math.max(t0, Math.min(p, q));
        t1 = Math.min(t1, Math.max(p, q));
      }
      if (!(t1 >= t0)) continue;
      const first = Math.max(0, Math.floor(t0 * steps) - 1);
      const last = Math.min(steps, Math.ceil(t1 * steps) + 1);
      for (let step = first; step <= last; step++) {
        const t = step / steps;
        const i = Math.floor(ends[0] + t * (ends[3] - ends[0]));
        const j = Math.floor(ends[1] + t * (ends[4] - ends[1]));
        if (i < -reach || j < -reach || i > W - 1 + reach || j > H - 1 + reach) continue;
        const d = ends[2] + t * (ends[5] - ends[2]);
        if (!set.onTop) {
          // the neighbours inside the picture; outside it nothing is known to be behind the line
          let farthest = Infinity;
          for (let dj = -reach; dj <= reach; dj++) for (let di = -reach; di <= reach; di++) {
            const [x, y] = [i + di, j + dj];
            if (x < 0 || y < 0 || x >= W || y >= H) continue;
            farthest = Math.min(farthest, depth[y * W + x]);
          }
          if (d + allowance < farthest) continue;
        }
        for (let dj = -reach; dj <= reach; dj++) for (let di = -reach; di <= reach; di++) {
          const [x, y] = [i + di, j + dj];
          if (x < 0 || y < 0 || x >= W || y >= H) continue;
          const index = 3 * (y * W + x);
          color[index] = r;
          color[index + 1] = g;
          color[index + 2] = b;
        }
      }
    }
  }

  // A fill: its loops in samples, filled by the even-odd rule row by row, at the depth of its plane.
  function region(fill: Fill): void {
    const { frame } = fill;
    const normal: Vec3 = [frame.x[1] * frame.y[2] - frame.x[2] * frame.y[1], frame.x[2] * frame.y[0] - frame.x[0] * frame.y[2], frame.x[0] * frame.y[1] - frame.x[1] * frame.y[0]];
    // the plane in samples: a point (u, v) of the frame lands at origin + u · du + v · dv
    const o = new Float64Array(3);
    const p = new Float64Array(3);
    const q = new Float64Array(3);
    project(frame.origin[0], frame.origin[1], frame.origin[2], o, 0);
    project(frame.origin[0] + frame.x[0], frame.origin[1] + frame.x[1], frame.origin[2] + frame.x[2], p, 0);
    project(frame.origin[0] + frame.y[0], frame.origin[1] + frame.y[1], frame.origin[2] + frame.y[2], q, 0);
    const du = [p[0] - o[0], p[1] - o[1], p[2] - o[2]];
    const dv = [q[0] - o[0], q[1] - o[1], q[2] - o[2]];
    const det = du[0] * dv[1] - du[1] * dv[0];
    // seen edge on: the frame maps to no area
    if (!(Math.abs(dot(normal, back)) > 1e-6) || !(Math.abs(det) > 1e-12)) return;
    // the depth of the plane at a sample, a linear function of its centre
    const depthAt = (x: number, y: number): number => {
      const u = ((x - o[0]) * dv[1] - (y - o[1]) * dv[0]) / det;
      const v = ((y - o[1]) * du[0] - (x - o[0]) * du[1]) / det;
      return o[2] + u * du[2] + v * dv[2];
    };
    const edges: number[] = []; // x0, y0, x1, y1 in samples
    for (const loop of fill.loops) {
      const n = Math.floor(loop.length / 2);
      for (let k = 0; k < n; k++) {
        const [u0, v0, u1, v1] = [loop[2 * k], loop[2 * k + 1], loop[2 * ((k + 1) % n)], loop[2 * ((k + 1) % n) + 1]];
        edges.push(o[0] + u0 * du[0] + v0 * dv[0], o[1] + u0 * du[1] + v0 * dv[1], o[0] + u1 * du[0] + v1 * dv[0], o[1] + u1 * du[1] + v1 * dv[1]);
      }
    }
    if (!edges.length) return;
    let top = Infinity;
    let bottom = -Infinity;
    for (let k = 0; k < edges.length; k += 4) {
      top = Math.min(top, edges[k + 1], edges[k + 3]);
      bottom = Math.max(bottom, edges[k + 1], edges[k + 3]);
    }
    const [r, g, b] = rgbOf(fill.color);
    const alpha = Math.min(1, Math.max(0, fill.opacity));
    const crossings: number[] = [];
    for (let j = Math.max(0, Math.floor(top - 0.5)); j <= Math.min(H - 1, Math.ceil(bottom - 0.5)); j++) {
      const py = j + 0.5;
      crossings.length = 0;
      for (let k = 0; k < edges.length; k += 4) {
        const [x0, y0, x1, y1] = [edges[k], edges[k + 1], edges[k + 2], edges[k + 3]];
        if (y0 > py !== y1 > py) crossings.push(x0 + ((py - y0) / (y1 - y0)) * (x1 - x0));
      }
      crossings.sort((m, n) => m - n);
      for (let k = 0; k + 1 < crossings.length; k += 2) {
        const from = Math.max(0, Math.ceil(crossings[k] - 0.5));
        const to = Math.min(W - 1, Math.ceil(crossings[k + 1] - 0.5) - 1);
        for (let i = from; i <= to; i++) {
          const index = j * W + i;
          const d = depthAt(i + 0.5, py);
          if (!fill.onTop && d + allowance < depth[index]) continue; // at the same depth the fill wins
          depth[index] = Math.max(depth[index], d);
          color[3 * index] = Math.round(color[3 * index] * (1 - alpha) + r * alpha);
          color[3 * index + 1] = Math.round(color[3 * index + 1] * (1 - alpha) + g * alpha);
          color[3 * index + 2] = Math.round(color[3 * index + 2] * (1 - alpha) + b * alpha);
        }
      }
    }
  }
}
