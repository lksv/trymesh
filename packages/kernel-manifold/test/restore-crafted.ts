// Arguments for `restoreShifted` that no boolean makes (from the review of B11): ties under every rule
// of choice of the restore, so that the differential test sees a change of the order of candidates.
// The shifted vertices hold duplicates with different originals, the edges of the tool share ends,
// the body holds coplanar neighbours and the same triangle again under another face number, thin
// triangles as narrow as the weld and long ones across everything, and the vertices of the result
// lie at 0, 0.5, 0.999, 1, 1.001, 1.5 and 2.5 times `onPlane` from what they are placed by. Scales
// from 1e-4 to 1e6, far from the origin, flat sets, many long and many short segments.
import type { Solid } from '@trymesh/engine';
import type { Shift } from '../src/coplanar';
import type { Tolerances } from '../src/geometry';
import { rng } from './fuzz';

type V3 = [number, number, number];
const norm = (v: V3): V3 => {
  const l = Math.hypot(...v);
  return [v[0] / l, v[1] / l, v[2] / l];
};

export interface CraftedOptions {
  L: number; // the size of the set
  O: V3; // its centre
  flat: number; // 1: all in the plane z = O[2]; 2: all at z = 0
  nTool: number;
  nBody: number;
  nOut: number;
  onPlaneRel: number; // onPlane as a share of L
  long: number; // the share of long edges of the tool
}
export interface Crafted {
  out: Solid;
  shifts: Map<number, Shift>;
  original: Solid;
  shifted: Solid;
  body: Solid;
  t: Tolerances;
}

export function makeCase(seed: number, opts: CraftedOptions): Crafted {
  const r = rng(seed);
  const { L, O } = opts;
  const rnd = (): V3 => [O[0] + (r() - 0.5) * L, O[1] + (r() - 0.5) * L, O[2] + (opts.flat === 2 ? 0 : (r() - 0.5) * L * (opts.flat === 1 ? 0 : 1))];
  const onPlane = opts.onPlaneRel * L;
  const t: Tolerances = { tol: onPlane * 2, overlap: onPlane * 8, sliver: onPlane * 16, onPlane, weld: onPlane / 5 };
  // the tool: vertices, some duplicated (ties), triangles as triples; shifted copies
  const toolV: V3[] = [];
  for (let i = 0; i < opts.nTool; i++) {
    if (i > 0 && r() < 0.15) toolV.push([...toolV[Math.floor(r() * i)]] as V3); // a duplicate position
    else toolV.push(rnd());
  }
  const shiftedV: V3[] = toolV.map((v) => {
    const k = r();
    if (k < 0.3) return v;
    const d = norm([r() - 0.5, r() - 0.5, r() - 0.5]);
    const m = t.overlap * (k < 0.6 ? 1 : r() * 3);
    return [v[0] + d[0] * m, v[1] + d[1] * m, v[2] + d[2] * m];
  });
  // duplicates of shifted positions with different originals (vertex ties)
  for (let i = 0; i < opts.nTool / 10; i++) {
    const j = Math.floor(r() * toolV.length);
    toolV.push(rnd());
    shiftedV.push([...shiftedV[j]] as V3);
  }
  const toolTris: number[] = [];
  const toolFaces: number[] = [];
  const nv = toolV.length;
  for (let k = 0; k < nv; k++) {
    // chains so that edges share vertices (edge ties at a shared end); some long edges
    const a = k;
    const b = r() < opts.long ? Math.floor(r() * nv) : (k + 1) % nv;
    const c = (k + 2) % nv;
    if (a === b || b === c || a === c) continue;
    toolTris.push(a, b, c);
    toolFaces.push(1000 + (k % 7));
  }
  const solid = (vs: V3[], tris: number[], faces: number[]): Solid => ({
    positions: Float32Array.from(vs.flat()),
    triangles: Uint32Array.from(tris),
    faceIds: Uint32Array.from(faces),
  });
  const original = solid(toolV, toolTris, toolFaces);
  const shifted = solid(shiftedV, toolTris, toolFaces);
  // the body: vertices, triangles incl. thin ones and coplanar pairs of different faces
  const bodyV: V3[] = [];
  const bodyTris: number[] = [];
  const bodyFaces: number[] = [];
  for (let k = 0; k < opts.nBody; k++) {
    const a = rnd();
    const kind = r();
    let b: V3, c: V3;
    if (kind < 0.2) {
      // thin: width near the weld .. a few welds
      b = rnd();
      const w = t.weld * (0.5 + r() * 4);
      const dir = norm([r() - 0.5, r() - 0.5, r() - 0.5]);
      c = [(a[0] + b[0]) / 2 + dir[0] * w, (a[1] + b[1]) / 2 + dir[1] * w, (a[2] + b[2]) / 2 + dir[2] * w];
    } else if (kind < 0.5 && bodyV.length >= 3) {
      // shares an edge with an earlier triangle, nearly coplanar, another face (plane ties)
      const q = 3 * Math.floor(r() * (bodyTris.length / 3));
      const [i0, i1, i2] = [bodyTris[q], bodyTris[q + 1], bodyTris[q + 2]];
      const [p0, p1, p2] = [bodyV[i0], bodyV[i1], bodyV[i2]];
      // reflect p2 across the edge midpoint: coplanar neighbour
      b = p1;
      const m: V3 = [p0[0] + p1[0] - p2[0], p0[1] + p1[1] - p2[1], p0[2] + p1[2] - p2[2]];
      c = r() < 0.5 ? m : ([...p2] as V3); // or the same triangle again under another face
      bodyV.push(p0, b, c);
      bodyTris.push(bodyV.length - 3, bodyV.length - 2, bodyV.length - 1);
      bodyFaces.push(1 + Math.floor(r() * 5));
      continue;
    } else if (kind < 0.6) {
      // a long one across everything
      b = rnd();
      c = rnd();
    } else {
      const s = L * 0.05;
      b = [a[0] + (r() - 0.5) * s, a[1] + (r() - 0.5) * s, a[2] + (opts.flat ? 0 : (r() - 0.5) * s)];
      c = [a[0] + (r() - 0.5) * s, a[1] + (r() - 0.5) * s, a[2] + (opts.flat ? 0 : (r() - 0.5) * s)];
    }
    bodyV.push(a, b, c);
    bodyTris.push(bodyV.length - 3, bodyV.length - 2, bodyV.length - 1);
    bodyFaces.push(1 + Math.floor(r() * 5));
  }
  const body = solid(bodyV, bodyTris, bodyFaces);
  const bv = Array.from({ length: body.positions.length / 3 }, (_, i): V3 => [body.positions[3 * i], body.positions[3 * i + 1], body.positions[3 * i + 2]]);
  const sv = Array.from({ length: shifted.positions.length / 3 }, (_, i): V3 => [shifted.positions[3 * i], shifted.positions[3 * i + 1], shifted.positions[3 * i + 2]]);
  // out vertices placed near things, at distances around onPlane (the boundary)
  const jitter = (p: V3, m: number): V3 => {
    const d = norm([r() - 0.5, r() - 0.5, r() - 0.5]);
    const k = r() < 0.3 ? m : r() * m;
    return [p[0] + d[0] * k, p[1] + d[1] * k, p[2] + d[2] * k];
  };
  const outV: V3[] = [];
  for (let i = 0; i < opts.nOut; i++) {
    const kind = r();
    const m = onPlane * [0, 0.5, 0.999, 1, 1.001, 1.5, 2.5][Math.floor(r() * 7)];
    if (kind < 0.25) outV.push(jitter(sv[Math.floor(r() * sv.length)], m));
    else if (kind < 0.5) {
      const q = 3 * Math.floor(r() * (toolTris.length / 3));
      const [a, b] = [sv[toolTris[q]], sv[toolTris[q + 1]]];
      const s = r() < 0.2 ? (r() < 0.5 ? -0.01 : 1.01) : r();
      outV.push(jitter([a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s, a[2] + (b[2] - a[2]) * s], m));
    } else if (kind < 0.7) {
      const q = 3 * Math.floor(r() * (bodyTris.length / 3));
      const [a, b] = [bv[bodyTris[q]], bv[bodyTris[q + 1]]];
      const s = r();
      outV.push(jitter([a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s, a[2] + (b[2] - a[2]) * s], m));
    } else if (kind < 0.95) {
      const q = 3 * Math.floor(r() * (bodyTris.length / 3));
      const [a, b, c] = [bv[bodyTris[q]], bv[bodyTris[q + 1]], bv[bodyTris[q + 2]]];
      let u = r() * 1.2 - 0.1;
      let w = r() * 1.2 - 0.1;
      if (u + w > 1.1) [u, w] = [1 - u, 1 - w];
      outV.push(jitter([a[0] + (b[0] - a[0]) * u + (c[0] - a[0]) * w, a[1] + (b[1] - a[1]) * u + (c[1] - a[1]) * w, a[2] + (b[2] - a[2]) * u + (c[2] - a[2]) * w], m));
    } else outV.push(r() < 0.5 ? rnd() : [O[0] + (r() - 0.5) * L * 5, O[1], O[2] + L * 3]);
  }
  // out triangles: each vertex touches a tool face and a body face
  const outTris: number[] = [];
  const outFaces: number[] = [];
  for (let i = 0; i < outV.length; i++) {
    const j = (i + 1) % outV.length;
    const k = (i + 2) % outV.length;
    outTris.push(i, j, k);
    outFaces.push(1000 + Math.floor(r() * 7));
    outTris.push(i, k, j);
    outFaces.push(1 + Math.floor(r() * 5));
    if (r() < 0.3) {
      outTris.push(i, j, k);
      outFaces.push(1 + Math.floor(r() * 5));
    }
  }
  const out = solid(outV, outTris, outFaces);
  // shifts: planes through random points so that many vertices lie in a band
  const shifts = new Map<number, Shift>();
  for (let f = 0; f < 7; f++) {
    const n = norm([r() - 0.5, r() - 0.5, r() - 0.5]);
    const p = rnd();
    const d = n[0] * p[0] + n[1] * p[1] + n[2] * p[2];
    shifts.set(1000 + f, { r: (r() < 0.5 ? -1 : 1) * L * (0.2 + r()), n, d });
  }
  return { out, shifts, original, shifted, body, t };
}

export const CRAFTED: [string, CraftedOptions][] = [
  ['unit', { L: 10, O: [0, 0, 0], flat: 0, nTool: 60, nBody: 60, nOut: 200, onPlaneRel: 5e-6, long: 0.1 }],
  ['coarse tolerance (many ties)', { L: 10, O: [0, 0, 0], flat: 0, nTool: 60, nBody: 60, nOut: 300, onPlaneRel: 2e-2, long: 0.2 }],
  ['tiny', { L: 1e-4, O: [0, 0, 0], flat: 0, nTool: 60, nBody: 60, nOut: 200, onPlaneRel: 5e-6, long: 0.1 }],
  ['huge', { L: 1e6, O: [0, 0, 0], flat: 0, nTool: 60, nBody: 60, nOut: 200, onPlaneRel: 5e-6, long: 0.1 }],
  ['far', { L: 10, O: [5000, -3000, 2000], flat: 0, nTool: 60, nBody: 60, nOut: 200, onPlaneRel: 5e-3, long: 0.1 }],
  ['very far', { L: 1, O: [1e7, 1e7, -1e7], flat: 0, nTool: 60, nBody: 60, nOut: 200, onPlaneRel: 1e2, long: 0.1 }],
  ['flat', { L: 10, O: [1, 2, 3], flat: 1, nTool: 60, nBody: 60, nOut: 200, onPlaneRel: 5e-6, long: 0.2 }],
  ['flat z0', { L: 10, O: [0, 0, 0], flat: 2, nTool: 60, nBody: 60, nOut: 200, onPlaneRel: 1e-3, long: 0.2 }],
  ['many long (doubling)', { L: 100, O: [0, 0, 0], flat: 0, nTool: 1500, nBody: 1500, nOut: 1500, onPlaneRel: 5e-6, long: 0.9 }],
  ['many short', { L: 100, O: [3, 4, 5], flat: 0, nTool: 3000, nBody: 3000, nOut: 3000, onPlaneRel: 5e-6, long: 0.0 }],
];


// A ridge of the body: two triangles mirrored about the plane x = 0, so that a vertical edge of the
// tool crosses both at exactly the same angle (a tie of "the most transverse plane"), with a vertex
// of the result on that edge a little beside the ridge, where the two planes give different
// points. The two triangles carry one face number (`sameFace`) or two, and the vertex touches the
// faces in the order of the mesh or against it (`against`). All coordinates are exact in float32.
export function makeRidge(seed: number, sameFace: boolean, against: boolean): Crafted {
  const r = rng(seed);
  const onPlane = 2 ** -10;
  const t: Tolerances = { tol: onPlane * 2, overlap: onPlane * 8, sliver: onPlane * 16, onPlane, weld: onPlane / 5 };
  const a = 1 + Math.floor(r() * 4); // half the width of the roof
  const h = 1 + Math.floor(r() * 4); // its height
  const x = (r() < 0.5 ? -1 : 1) * onPlane * [0.25, 0.5, 0.75][Math.floor(r() * 3)]; // the vertex beside the ridge
  const y = Math.floor(r() * 8) / 8 - 0.5;
  const solid = (vs: V3[], tris: number[], faces: number[]): Solid => ({
    positions: Float32Array.from(vs.flat()),
    triangles: Uint32Array.from(tris),
    faceIds: Uint32Array.from(faces),
  });
  const [A, B] = sameFace ? [1, 1] : [1, 2];
  const body = solid(
    [
      [-a, -5, 0],
      [0, -5, h],
      [0, 5, h],
      [a, -5, 0],
      [0, -5, h],
      [0, 5, h],
    ],
    [0, 1, 2, 3, 4, 5],
    [A, B],
  );
  // the tool: a triangle with a vertical edge through the vertex, moved up by the overlap
  const tool = (dz: number): Solid =>
    solid(
      [
        [x, y, h - 2 + dz],
        [x, y, h + 2 + dz],
        [x + 3, y, h + dz],
      ],
      [0, 1, 2],
      [1000],
    );
  const out = solid(
    [
      [x, y, h],
      [x + 1, y, h],
      [x, y + 1, h],
    ],
    [0, 1, 2, 0, 2, 1, 0, 1, 2],
    [1000, ...(against ? [B, A] : [A, B])],
  );
  const shifts = new Map<number, Shift>([[1000, { r: t.overlap, n: [0, 0, 1], d: h }]]);
  return { out, shifts, original: tool(0), shifted: tool(t.overlap), body, t };
}
