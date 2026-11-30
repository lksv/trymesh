// A uniform grid for a search by place (the restore of the shifted faces in coplanar.ts). An item is
// given as boxes, its pieces, and goes into every cell one of them overlaps; a query reads the one
// cell of the point. So a query returns every item a box of which holds the point, and others beside
// them; the caller runs its own exact test on what it gets. The cell of a coordinate is a floor of a
// subtraction and a division, clamped to the grid, and each of those steps keeps the order of
// numbers: a point inside a box always falls into one of the cells the box was put into, rounding or
// not, even a point outside the grid. The items come in ascending order, the order they were given
// in, so the caller can keep the rules of choice of a pass over all of them (the first match, the
// first of equal ones).
import type { V3 } from './geometry';

export interface BoxGrid {
  // the items that may lie at p, ascending; the caller must not change the array
  near(p: V3): readonly number[];
}

// What a grid is built from.
interface Items {
  count: number;
  lo: V3; // the box of all items
  hi: V3;
  // about how many entries the items make with cells of the side `size` (it only sets the size)
  entries(size: number): number;
  // the pieces of every item for cells of the side `size`, in the order of the items, all pieces of an
  // item one after another
  pieces(size: number, each: (item: number, lo: V3, hi: V3) => void): void;
}

const NONE: readonly number[] = [];
// The cells per axis at most: the key of a cell stays an exact integer.
const MAX_CELLS = 1 << 16;
// The entries of all cells may be this many times the items before the cells are made larger.
const ENTRIES_PER_ITEM = 32;

// The cells start at `minCell`, a few times the margin the boxes were grown by, and double while
// the items would make too many entries: the items of the restore lie on surfaces, where a cell from
// the volume per item would be much coarser than their spacing.
function build(items: Items, minCell: number): BoxGrid {
  const { count, lo, hi } = items;
  if (count === 0) return { near: () => NONE };
  const extent: V3 = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]];
  let size = Math.max(minCell, Math.max(...extent) / MAX_CELLS);
  if (!(size > 0)) size = 1; // every box is the same point
  while (size < Math.max(...extent) && items.entries(size) > ENTRIES_PER_ITEM * count) size *= 2;
  const n = extent.map((e) => Math.min(MAX_CELLS, Math.floor(e / size) + 1)) as V3;
  const cell = (x: number, k: number): number => Math.min(n[k] - 1, Math.max(0, Math.floor((x - lo[k]) / size)));
  const cells = new Map<number, number[]>();
  items.pieces(size, (item, a, b) => {
    const [x0, y0, z0, x1, y1, z1] = [cell(a[0], 0), cell(a[1], 1), cell(a[2], 2), cell(b[0], 0), cell(b[1], 1), cell(b[2], 2)];
    for (let z = z0; z <= z1; z++) {
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const key = x + n[0] * (y + n[1] * z);
          const list = cells.get(key);
          if (!list) cells.set(key, [item]);
          else if (list[list.length - 1] !== item) list.push(item); // another piece of the same item
        }
      }
    }
  });
  return {
    near: (p) => cells.get(cell(p[0], 0) + n[0] * (cell(p[1], 1) + n[1] * cell(p[2], 2))) ?? NONE,
  };
}

function bounds(values: ArrayLike<number>, count: number, low: number, high: number): [V3, V3] {
  const lo: V3 = [Infinity, Infinity, Infinity];
  const hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], values[6 * i + low + k], values[6 * i + high + k]);
      hi[k] = Math.max(hi[k], values[6 * i + low + k], values[6 * i + high + k]);
    }
  }
  return [lo, hi];
}

// Items given each as one box: six numbers per item, the low corner, then the high one.
export function boxGrid(boxes: ArrayLike<number>, minCell: number): BoxGrid {
  const count = boxes.length / 6;
  const [lo, hi] = bounds(boxes, count, 0, 3);
  const box = (i: number): [V3, V3] => [
    [boxes[6 * i], boxes[6 * i + 1], boxes[6 * i + 2]],
    [boxes[6 * i + 3], boxes[6 * i + 4], boxes[6 * i + 5]],
  ];
  return build(
    {
      count,
      lo,
      hi,
      entries: (size) => {
        let sum = 0;
        for (let i = 0; i < count; i++) {
          const [a, b] = box(i);
          sum += ((b[0] - a[0]) / size + 1) * ((b[1] - a[1]) / size + 1) * ((b[2] - a[2]) / size + 1);
        }
        return sum;
      },
      pieces: (_, each) => {
        for (let i = 0; i < count; i++) each(i, ...box(i));
      },
    },
    minCell,
  );
}

// Segments given by their ends (six numbers per item), each standing for every point within `reach`
// of it. A long segment is cut into pieces no longer than a cell, and each piece is its box grown by
// `reach`: a slanted edge across a face then fills the cells along it, not those of its whole box.
// The ends of the pieces are points of the segment up to rounding, far below any reach used.
export function segmentGrid(ends: ArrayLike<number>, reach: number, minCell: number): BoxGrid {
  const count = ends.length / 6;
  const [lo, hi] = bounds(ends, count, 0, 3);
  for (let k = 0; k < 3; k++) {
    lo[k] -= reach;
    hi[k] += reach;
  }
  const delta = (i: number): V3 => [ends[6 * i + 3] - ends[6 * i], ends[6 * i + 4] - ends[6 * i + 1], ends[6 * i + 5] - ends[6 * i + 2]];
  const partsOf = (d: V3, size: number) => Math.max(1, Math.ceil(Math.hypot(d[0], d[1], d[2]) / size));
  return build(
    {
      count,
      lo,
      hi,
      entries: (size) => {
        let sum = 0;
        for (let i = 0; i < count; i++) {
          const d = delta(i);
          const parts = partsOf(d, size);
          sum += parts * d.reduce((product, x) => product * ((Math.abs(x) / parts + 2 * reach) / size + 1), 1);
        }
        return sum;
      },
      pieces: (size, each) => {
        for (let i = 0; i < count; i++) {
          const a: V3 = [ends[6 * i], ends[6 * i + 1], ends[6 * i + 2]];
          const d = delta(i);
          const parts = partsOf(d, size);
          let from = a;
          for (let j = 1; j <= parts; j++) {
            const to: V3 = j === parts ? [ends[6 * i + 3], ends[6 * i + 4], ends[6 * i + 5]] : [a[0] + (d[0] * j) / parts, a[1] + (d[1] * j) / parts, a[2] + (d[2] * j) / parts];
            each(
              i,
              [Math.min(from[0], to[0]) - reach, Math.min(from[1], to[1]) - reach, Math.min(from[2], to[2]) - reach],
              [Math.max(from[0], to[0]) + reach, Math.max(from[1], to[1]) + reach, Math.max(from[2], to[2]) + reach],
            );
            from = to;
          }
        }
      },
    },
    minCell,
  );
}
