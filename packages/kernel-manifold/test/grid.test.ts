// The grid of the search by place (grid.ts): a query gives every item that comes near the point, in
// ascending order, also for sets that are flat, on a line or a single point, and for points outside
// the grid. Checked against a pass over every item.
import { expect, it } from 'vitest';
import { triangleRegionBox } from '../src/coplanar';
import { type V3, add, cross, dot, len, mul, sub, triWidth, unit } from '../src/geometry';
import { boxGrid, segmentGrid } from '../src/grid';
import { rng } from './fuzz';

const REACH = 1e-3;
// what the caller accepts: within half the reach, as the restore accepts within half of its reach
const ACCEPT = REACH / 2;
const nearest = (p: V3, a: V3, b: V3): V3 => {
  const ab = sub(b, a);
  const l2 = dot(ab, ab);
  const s = l2 === 0 ? 0 : Math.min(1, Math.max(0, dot(sub(p, a), ab) / l2));
  return add(a, mul(ab, s));
};

// Segments in one of the shapes of the sets; long ones among them, as the diagonals of a cap.
function segments(shape: string, count: number, r: () => number): [V3, V3][] {
  const point = (): V3 => {
    const [x, y, z] = [r() * 100 - 50, r() * 100 - 50, r() * 10];
    if (shape === 'plane') return [x, y, 3];
    if (shape === 'line') return [x, 2, 3];
    if (shape === 'point') return [1, 2, 3];
    return [x, y, z];
  };
  return Array.from({ length: count }, () => {
    const a = point();
    if (r() < 0.2) return [a, point()]; // long
    if (r() < 0.2) return [a, a]; // a point
    const b = point();
    return [a, add(a, mul(sub(b, a), 0.02))];
  });
}

it.each(['space', 'plane', 'line', 'point'])('segments %s: every segment near a query is given, ascending', (shape) => {
  const r = rng(shape.length * 101);
  const list = segments(shape, 2000, r);
  const ends = new Float64Array(list.flatMap(([a, b]) => [...a, ...b]));
  const grid = segmentGrid(ends, REACH, 4 * REACH);
  // queries on the segments, beside them within the reach, just inside the accepted distance (across
  // the segment, or past an end), and away from everything
  const queries: V3[] = [];
  for (let i = 0; i < 4000; i++) {
    const [a, b] = list[Math.floor(r() * list.length)];
    const s = i % 4 === 3 ? (r() < 0.5 ? 0 : 1) : r();
    const on = add(a, mul(sub(b, a), s));
    const off: V3 = [(r() - 0.5) * ACCEPT, (r() - 0.5) * ACCEPT, (r() - 0.5) * ACCEPT];
    if (i % 4 === 2) queries.push([r() * 300 - 150, r() * 300 - 150, r() * 300 - 150]);
    else if (i % 4 === 3) {
      // a direction across the segment (any for a point, outwards past the end it is at)
      let u = unit([r() - 0.5, r() - 0.5, r() - 0.5]);
      const ab = sub(b, a);
      if (dot(ab, ab) > 0) u = unit(sub(u, mul(ab, (dot(u, ab) / dot(ab, ab)) * (r() < 0.5 ? 1 : 0))));
      queries.push(add(on, mul(u, ACCEPT * (1 - 1e-9))));
    } else queries.push(add(on, mul(off, i % 4)));
  }
  let given = 0;
  const missed: string[] = [];
  for (const p of queries) {
    const near = grid.near(p);
    if (near.some((k, i) => i > 0 && k <= near[i - 1])) missed.push(`not ascending at ${p}`);
    const got = new Set(near);
    list.forEach(([a, b], i) => {
      if (!got.has(i) && len(sub(p, nearest(p, a, b))) <= ACCEPT) missed.push(`${i} not given at ${p}`);
    });
    given += near.length;
  }
  expect(missed.slice(0, 5)).toEqual([]);
  // and it narrows: far fewer than all items per query (one point holds them all)
  if (shape !== 'point') expect(given / queries.length).toBeLessThan(list.length / 10);
});

it('boxes: a point in a box finds it, also outside the grid and for a box that is one point', () => {
  const r = rng(7);
  const boxes: number[] = [];
  for (let i = 0; i < 1000; i++) {
    const lo: V3 = [r() * 100, r() * 100, i % 2 ? 5 : r() * 100];
    const size: V3 = i % 10 === 0 ? [0, 0, 0] : [r() * 5, r() * 5, i % 2 ? 0 : r() * 5];
    boxes.push(...lo, ...add(lo, size));
  }
  const grid = boxGrid(boxes, 0.01);
  for (let i = 0; i < 1000; i++) {
    const lo: V3 = [boxes[6 * i], boxes[6 * i + 1], boxes[6 * i + 2]];
    const hi: V3 = [boxes[6 * i + 3], boxes[6 * i + 4], boxes[6 * i + 5]];
    for (const t of [0, 0.5, 1]) expect(grid.near(add(lo, mul(sub(hi, lo), t)))).toContain(i);
  }
  expect(grid.near([1e6, -1e6, 0])).toBeDefined();
  expect(boxGrid([], 1).near([0, 0, 0])).toEqual([]);
});

// The test of `bodyPlanesAt` in coplanar.ts, as it is there: up to `onPlane` off the plane and up to
// `onPlane` outside each side.
function accepts(tri: { v: [V3, V3, V3]; n: V3; d: number }, p: V3, onPlane: number): boolean {
  if (Math.abs(dot(tri.n, p) - tri.d) > onPlane) return false;
  for (let q = 0; q < 3; q++) {
    const e = sub(tri.v[(q + 1) % 3], tri.v[q]);
    if (dot(cross(e, sub(p, tri.v[q])), tri.n) < -onPlane * len(e)) return false;
  }
  return true;
}

// The box of a triangle (`triangleRegionBox`, with the margin twice `onPlane` as the restore passes
// it) holds every point the test accepts. Probed at the extreme points of the region: the corners of
// the triangle with its sides moved out by `onPlane` (and a little less and more), lifted by up to
// `onPlane` along the normal, also rounded to float32; many triangles as narrow as the weld with an
// apex near the middle or near an end (a sharp corner), at sizes 1e-3 to 1e5 and far from the
// origin, with the tolerances the adapter derives. None may miss the grid. (From the review of B11.)
it('the box of a triangle holds the region its test accepts, also for triangles as narrow as the weld', () => {
  let accepted = 0;
  const misses: string[] = [];
  for (const [L, O] of [
    [10, 0],
    [1e-3, 0],
    [1e5, 0],
    [10, 3000],
    [100, 1e5],
  ] as const) {
    const r = rng(Math.round(L * 1000 + O));
    const D = Math.max(L * 1.7, 2 * (O + L));
    const t = { onPlane: D * 5e-6, weld: D * 1e-6 };
    const reach = 2 * t.onPlane;
    const f = (x: number) => Math.fround(x);
    const planes: { v: [V3, V3, V3]; n: V3; d: number }[] = [];
    while (planes.length < 1500) {
      const a: V3 = [f(O + (r() - 0.5) * L), f(O + (r() - 0.5) * L), f(O + (r() - 0.5) * L)];
      const b: V3 = [f(O + (r() - 0.5) * L), f(O + (r() - 0.5) * L), f(O + (r() - 0.5) * L)];
      const k = r();
      let c: V3;
      if (k < 0.6) {
        // thin: the apex 1 to 3 welds off a–b, near its middle or near an end
        const dir = unit([r() - 0.5, r() - 0.5, r() - 0.5]);
        const w = t.weld * (1 + r() * 2);
        const s = k < 0.3 ? r() : r() < 0.5 ? 1e-3 : 1 - 1e-3;
        c = [f(a[0] + (b[0] - a[0]) * s + dir[0] * w), f(a[1] + (b[1] - a[1]) * s + dir[1] * w), f(a[2] + (b[2] - a[2]) * s + dir[2] * w)];
      } else c = [f(O + (r() - 0.5) * L), f(O + (r() - 0.5) * L), f(O + (r() - 0.5) * L)];
      const v: [V3, V3, V3] = r() < 0.5 ? [a, b, c] : [c, b, a];
      const normal = cross(sub(v[1], v[0]), sub(v[2], v[0]));
      if (triWidth(v, normal) < t.weld) continue; // as the restore keeps them
      const n = unit(normal);
      planes.push({ v, n, d: dot(n, v[0]) });
    }
    const boxes = new Float64Array(6 * planes.length);
    planes.forEach(({ v }, i) => {
      const [lo, hi] = triangleRegionBox(v, reach);
      boxes.set(lo, 6 * i);
      boxes.set(hi, 6 * i + 3);
    });
    const grid = boxGrid(boxes, 4 * reach);
    planes.forEach((tri, i) => {
      const [a, b, c] = tri.v;
      const [la, lb, lc] = [len(sub(b, c)), len(sub(c, a)), len(sub(a, b))];
      const perimeter = la + lb + lc;
      const centre = mul(add(add(mul(a, la), mul(b, lb)), mul(c, lc)), 1 / perimeter);
      const inradius = len(cross(sub(b, a), sub(c, a))) / perimeter;
      // a little beyond the exact region too: the test may accept there by rounding
      for (const grow of [1 - 1e-9, 1 + 1e-6, 1.5]) {
        const scale = 1 + (t.onPlane * grow) / inradius;
        for (const corner of [a, b, c]) {
          const base = add(centre, mul(sub(corner, centre), scale));
          for (const h of [-1, 0, 1]) {
            const p = add(base, mul(tri.n, h * t.onPlane * grow));
            for (const q of [p, p.map(f) as V3]) {
              if (!accepts(tri, q, t.onPlane)) continue;
              accepted++;
              if (!grid.near(q).includes(i)) misses.push(`size ${L} at ${O}, triangle ${i}, grown ${grow}, lifted ${h}`);
            }
          }
        }
      }
    });
  }
  expect(misses.slice(0, 5)).toEqual([]);
  expect(accepted).toBeGreaterThan(10_000);
});
