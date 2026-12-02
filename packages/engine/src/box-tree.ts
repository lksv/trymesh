// A tree of boxes over the items of a mesh (its triangles), built once and searched by place:
// the items whose box passes a test, and the least of a distance over the items. `solid.ts` uses
// it to narrow what it measures; the measures themselves stay as they were (see
// docs/architecture/api.md, the depth of a collision). A leaf: it imports nothing.
// - A node is split at the median of the longest axis of the middles of its boxes, so the tree is
//   balanced whatever the shapes and sizes: its depth is the logarithm of the number of items,
//   and the recursion of the build goes no deeper.
// - The boxes must be finite: an item with a coordinate that is not a finite number is left to
//   the caller.

const LEAF = 6; // the most items of a leaf

export interface BoxTree {
  items: Int32Array; // the items in the order of the leaves
  nodeBoxes: Float64Array; // 6 numbers a node: the least x, y, z, then the largest
  first: Int32Array; // per node, its items are items[first, end)
  end: Int32Array;
  second: Int32Array; // per inner node, the index of its second child (the first one follows it); 0 for a leaf
}

// `boxes` holds 6 numbers an item (the least x, y, z, then the largest); `items` the items to
// put into the tree.
export function boxTree(boxes: ArrayLike<number>, items: readonly number[]): BoxTree {
  const count = items.length;
  const order = Int32Array.from(items);
  const capacity = 2 * count + 1; // a split leaves at least one item on each side
  const tree: BoxTree = { items: order, nodeBoxes: new Float64Array(6 * capacity), first: new Int32Array(capacity), end: new Int32Array(capacity), second: new Int32Array(capacity) };
  // the middles of the boxes, indexed by item
  let largest = -1;
  for (const item of items) largest = Math.max(largest, item);
  const middles = new Float64Array(3 * (largest + 1));
  for (const item of items) for (let axis = 0; axis < 3; axis++) middles[3 * item + axis] = (boxes[6 * item + axis] + boxes[6 * item + 3 + axis]) / 2;
  let nodes = 0;
  const build = (lo: number, hi: number): number => {
    const node = nodes++;
    const box = 6 * node;
    for (let axis = 0; axis < 3; axis++) [tree.nodeBoxes[box + axis], tree.nodeBoxes[box + 3 + axis]] = [Infinity, -Infinity];
    const low: number[] = [Infinity, Infinity, Infinity];
    const high: number[] = [-Infinity, -Infinity, -Infinity];
    for (let i = lo; i < hi; i++) {
      const item = order[i];
      for (let axis = 0; axis < 3; axis++) {
        tree.nodeBoxes[box + axis] = Math.min(tree.nodeBoxes[box + axis], boxes[6 * item + axis]);
        tree.nodeBoxes[box + 3 + axis] = Math.max(tree.nodeBoxes[box + 3 + axis], boxes[6 * item + 3 + axis]);
        low[axis] = Math.min(low[axis], middles[3 * item + axis]);
        high[axis] = Math.max(high[axis], middles[3 * item + axis]);
      }
    }
    tree.first[node] = lo;
    tree.end[node] = hi;
    if (hi - lo <= LEAF) return node;
    const spread = [0, 1, 2].map((axis) => high[axis] - low[axis]);
    const axis = spread.indexOf(Math.max(...spread));
    const mid = (lo + hi) >> 1;
    select(order, middles, axis, lo, hi, mid);
    build(lo, mid);
    tree.second[node] = build(mid, hi);
    return node;
  };
  if (count > 0) build(0, count);
  return tree;
}

// Puts the items of order[lo, hi) in such an order that the one at `k` has its middle on `axis`
// where a sort would put it, no item before it a larger one and none after it a smaller one
// (Hoare's selection; equal middles are spread to both sides, so many of them cost no more).
function select(order: Int32Array, middles: Float64Array, axis: number, lo: number, hi: number, k: number): void {
  const key = (i: number): number => middles[3 * order[i] + axis];
  let [left, right] = [lo, hi - 1];
  while (left < right) {
    const pivot = key((left + right) >> 1);
    let [i, j] = [left, right];
    while (i <= j) {
      while (key(i) < pivot) i++;
      while (key(j) > pivot) j--;
      if (i <= j) {
        [order[i], order[j]] = [order[j], order[i]];
        i++;
        j--;
      }
    }
    if (k <= j) right = j;
    else if (k >= i) left = i;
    else return;
  }
}

// Every item whose box passes `keeps`, handed to `found` in no particular order. `keeps` is asked
// about the boxes of nodes too, and must pass a box that holds a box it passes: then a node it
// refuses has no item it would pass.
export function searchBoxes(tree: BoxTree, boxes: ArrayLike<number>, keeps: (boxes: ArrayLike<number>, at: number) => boolean, found: (item: number) => void): void {
  if (tree.items.length === 0) return;
  const stack = [0];
  while (stack.length) {
    const node = stack.pop() as number;
    if (!keeps(tree.nodeBoxes, 6 * node)) continue;
    if (tree.second[node] === 0) {
      for (let i = tree.first[node]; i < tree.end[node]; i++) if (keeps(boxes, 6 * tree.items[i])) found(tree.items[i]);
      continue;
    }
    stack.push(tree.second[node], node + 1);
  }
}

// The squared distance of a point to a box, as the pass over the triangles of `nearestOnSurface`
// computes it.
export function gapSquared(boxes: ArrayLike<number>, at: number, point: readonly number[]): number {
  let far = 0;
  for (let axis = 0; axis < 3; axis++) {
    const gap = Math.max(boxes[at + axis] - point[axis], point[axis] - boxes[at + 3 + axis], 0);
    far += gap * gap;
  }
  return far;
}

// The least of `distance` over the items (`start` when none is less, so Infinity without items),
// and every item whose box lies within `reach(least)` of the point, handed to `found` with the
// squared gap to its box. `distance` is a squared distance of the point to the item, at least
// about the squared gap to its box; `reach` grows with what it is given and is not below it. The
// least found so far bounds the search, so `found` may also get items within the reach of a larger
// least: the caller keeps those within the reach of the least returned. The nearer child is taken
// first.
export function nearestItems(tree: BoxTree, boxes: ArrayLike<number>, point: readonly number[], distance: (item: number) => number, reach: (least: number) => number, found: (item: number, gap: number) => void, start = Infinity): number {
  let best = start;
  let bound = reach(best);
  if (tree.items.length === 0) return best;
  const stack = [0];
  const gaps = [gapSquared(tree.nodeBoxes, 0, point)];
  while (stack.length) {
    const node = stack.pop() as number;
    const gap = gaps.pop() as number;
    if (gap >= bound) continue;
    if (tree.second[node] === 0) {
      for (let i = tree.first[node]; i < tree.end[node]; i++) {
        const item = tree.items[i];
        const near = gapSquared(boxes, 6 * item, point);
        if (near >= bound) continue;
        found(item, near);
        if (near >= best) continue;
        const d = distance(item);
        if (d < best) {
          best = d;
          bound = reach(best);
        }
      }
      continue;
    }
    const [a, b] = [node + 1, tree.second[node]];
    const [gapA, gapB] = [gapSquared(tree.nodeBoxes, 6 * a, point), gapSquared(tree.nodeBoxes, 6 * b, point)];
    // the nearer child is taken first, so it goes on the stack last
    if (gapA <= gapB) {
      stack.push(b, a);
      gaps.push(gapB, gapA);
    } else {
      stack.push(a, b);
      gaps.push(gapA, gapB);
    }
  }
  return best;
}
