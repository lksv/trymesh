// The grid of the search by place (grid.ts): a query gives every item that comes near the point, in
// ascending order, also for sets that are flat, on a line or a single point, and for points outside
// the grid. Checked against a pass over every item.
import { expect, it } from 'vitest';
import { type V3, add, dot, len, mul, sub } from '../src/geometry';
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
  // queries on the segments, beside them within the reach, and away from everything
  const queries: V3[] = [];
  for (let i = 0; i < 3000; i++) {
    const [a, b] = list[Math.floor(r() * list.length)];
    const on = add(a, mul(sub(b, a), r()));
    const off: V3 = [(r() - 0.5) * ACCEPT, (r() - 0.5) * ACCEPT, (r() - 0.5) * ACCEPT];
    queries.push(i % 3 === 2 ? [r() * 300 - 150, r() * 300 - 150, r() * 300 - 150] : add(on, mul(off, i % 3)));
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
