// A known limit, pinned (D76, docs/gridfinity/m8-flush-union-repro.md): a union of two bodies that
// meet flush at a round rim both have, the rim divided into different polygons by the two, and
// a face of either that leaves the rim at a slope. The shifted flush face of the tool meets the
// sloped face to the side of the rim, the two polygons cross each other many times around it, and
// the restore puts every vertex back from the unshifted geometry, where those crossings do not
// exist: neighbouring vertices pass each other and a triangle turns over. `verify` refuses it.
//
// The case in four primitives: a plate W × 30 × 2 with a round hole of n1 sides, and under it,
// flush, a block 20 × 20 × 2 with a conical hole that ends in the same circle at the contact, of
// n2 sides. Every row runs in the identity frame and 20 others, and both ways: the plate the
// target (the sloped face in the tool) and the block the target (the sloped face in the target).
//
// Two kinds of checks, and what a failure means:
// - Robust: case 2 (the clean neighbours), cases 6 and 7, and "never a wrong mesh" in cases 3 to 5
//   (every position refused by the adapter's checks, or closed, sound and near the volume). A
//   failure there is a real regression of the adapter: a wrong mesh, or a union that joined cleanly
//   and no longer does.
// - Measured: case 1 (refused in every position), the join of 24 / 44 at W = 40 in all 21 positions
//   in case 3, and "at least one refused" in cases 3 and 4. A refusal depends on the last bit of
//   a coordinate, so these can flip without anything being wrong. When one flips: if the change was
//   meant to repair this limit, move the row to case 2 (it is then held to join cleanly); otherwise
//   check that the polygons are unchanged (the counts and the builder below) and replace the row by
//   a neighbour of table b of the design that is refused in 21 of 21, rather than loosen it.
// The builder is part of the pin: with the hole of the plate cut from z 5 instead of 7 (the same
// shape, another mesh of the plate), 24 / 48 joins with the block the target in all 21 positions
// and 24 / 44 at W = 40 is refused in 2 with the plate the target.
import { describe as suite, expect, it } from 'vitest';
import type { Solid } from '@trymesh/engine';
import { randomFrame, rng } from './fuzz';
import { frustum } from './taper-fuzz';
import { IDENTITY, type TestFrame, circle, describe, inspect, kernel, prism, rect } from './testkit';

const box = (first: number) => ({ start: first, end: first + 1, sides: [first + 2, first + 3, first + 4, first + 5] });
const round = (first: number, n: number) => ({ start: first, end: first + 1, sides: Array.from({ length: n }, () => first + 2) });

// The block with its conical hole: `slope` is how much the cone widens per mm (1 = 45°, 0 = a
// cylinder); its radius at the contact (z = 8) is r.
const block = (frame: TestFrame, W: number, r: number, n2: number, slope: number): Solid =>
  kernel.boolean('difference', prism(frame, rect(W / 2 - 10, 5, W / 2 + 10, 25), 6, 8, box(21)), frustum(frame, circle(W / 2, 15, r + 3 * slope, n2), circle(W / 2, 15, r - 0.5 * slope, n2), 5, 8.5, 30));
const slab = (frame: TestFrame, W: number): Solid => prism(frame, rect(0, 0, W, 30), 8, 10, box(1));
const hole = (frame: TestFrame, W: number, r: number, n1: number): Solid => prism(frame, circle(W / 2, 15, r, n1), 7, 11, round(11, n1));

// The identity frame and the first 20 others of `randomFrame(rng(11))`, which answers the
// identity for a fifth of its draws. The rows that pin no count run on the first FEW only.
const FRAMES: TestFrame[] = [IDENTITY];
for (const r = rng(11); FRAMES.length < 21; ) {
  const frame = randomFrame(r);
  if (frame !== IDENTITY) FRAMES.push(frame);
}
const ALL = FRAMES.length;
const FEW = 7;

type Row = [W: number, r: number, n1: number, n2: number, slope?: number];
interface Pose {
  frame: TestFrame;
  plate: Solid;
  block: Solid;
  volume: number; // the two volumes together: they share none
}
// The poses of a row in the first `count` frames, each built once.
const built = new Map<string, Pose[]>();
function poses([W, r, n1, n2, slope = 1]: Row, count = ALL): Pose[] {
  const key = [W, r, n1, n2, slope].join();
  const found = built.get(key) ?? [];
  built.set(key, found);
  for (const frame of FRAMES.slice(found.length, count)) {
    const plate = kernel.boolean('difference', slab(frame, W), hole(frame, W, r, n1));
    const under = block(frame, W, r, n2, slope);
    found.push({ frame, plate, block: under, volume: describe(plate, frame).volume + describe(under, frame).volume });
  }
  return found.slice(0, count);
}

type Target = 'plate' | 'block';
type Outcome = { refused: string } | { closed: boolean; sound: boolean; components: number; off: number };
const union = (pose: Pose, target: Target): Outcome => {
  try {
    const out = target === 'plate' ? kernel.boolean('union', pose.plate, pose.block) : kernel.boolean('union', pose.block, pose.plate);
    const d = describe(out, pose.frame);
    return { closed: d.closed, sound: d.sound, components: inspect(out).components, off: Math.abs(d.volume - pose.volume) };
  } catch (error) {
    return { refused: error instanceof Error ? error.message : String(error) };
  }
};
const FLUSH_RIM = /folded triangle|not a closed surface/;
const BOTH: Target[] = ['plate', 'block'];
const name = (row: Row) => `W ${row[0]}, r ${row[1]}, ${row[2]} / ${row[3]}${row[4] === 0 ? ', a cylinder' : ''}`;

// Refused by the adapter's checks in every position.
function expectRefused(row: Row, target: Target): void {
  const found: string[] = [];
  poses(row).forEach((pose, i) => {
    const o = union(pose, target);
    if (!('refused' in o)) found.push(`#${i} joined: closed ${o.closed}, sound ${o.sound}, ${o.components} components, ${o.off.toFixed(4)} mm³ off`);
    else if (!FLUSH_RIM.test(o.refused)) found.push(`#${i} refused otherwise: ${o.refused}`);
  });
  expect(found).toEqual([]);
}
// What a joined result has to be in every position: closed, sound and within `slack` mm³ of the
// two volumes together, and with `one` a single component (no crumbs), in the first `count`
// positions. A refusal fails the row.
function expectJoined(row: Row, target: Target, slack: number, one: boolean, count = ALL): void {
  const found: string[] = [];
  poses(row, count).forEach((pose, i) => {
    const o = union(pose, target);
    if ('refused' in o) found.push(`#${i} refused: ${o.refused}`);
    else if (!o.closed || !o.sound || o.off > slack || (one && o.components !== 1)) found.push(`#${i} closed ${o.closed}, sound ${o.sound}, ${o.components} components, ${o.off.toFixed(4)} mm³ off`);
  });
  expect(found).toEqual([]);
}
// Never a wrong mesh: every position is refused by the adapter's checks or joins closed, sound and
// within 0.1 mm³, in the first `count` positions. Answers how many were refused.
function expectRefusedOrSound(row: Row, target: Target, count = ALL): number {
  const found: string[] = [];
  let refused = 0;
  poses(row, count).forEach((pose, i) => {
    const o = union(pose, target);
    if ('refused' in o) {
      refused++;
      if (!FLUSH_RIM.test(o.refused)) found.push(`#${i} refused otherwise: ${o.refused}`);
    } else if (!o.closed || !o.sound || o.off > 0.1) found.push(`#${i} closed ${o.closed}, sound ${o.sound}, ${o.off.toFixed(4)} mm³ off`);
  });
  expect(found).toEqual([]);
  return refused;
}

suite('D76: a union at a round rim that the two operands divide differently', () => {
  // 1. Refused in every position. The first two rows are the counts the engine gives these circles
  // (a prism of r = 1.15 has 24 sides, a cone that starts on it and widens by 2 mm 40; for r = 5,
  // 50 and 59), both ways; the other two are the role with the sloped face in the target, where
  // half the size is refused too (no safe size was found). On the day the adapter or the engine
  // answers a row, turn it into the check of case 2.
  const REFUSED: [Row, Target[]][] = [
    [[80, 1.15, 24, 40], BOTH],
    [[80, 5, 50, 59], BOTH],
    [[40, 1.15, 24, 44], ['block']],
    [[40, 1.15, 24, 40], ['block']],
  ];
  it.each(REFUSED)('1. %j, the target %j: refused in every position', (row, targets) => {
    for (const target of targets) expectRefused(row, target);
  });

  // 2. The neighbours that join cleanly, both ways, in every position: equal polygons coarser than
  // the overlap, and the cylinder (flush faces and two polygons alone are fine).
  const CLEAN: Row[] = [
    [80, 1.15, 24, 24],
    [40, 1.15, 24, 24],
    [80, 5, 50, 50],
    [80, 1.15, 24, 44, 0],
    [160, 1.15, 24, 44, 0],
  ];
  it.each(CLEAN.map((row) => [name(row), row] as const))('2. %s: joined both ways, one component, the volume within 0.005 mm³', (_, row) => {
    for (const target of BOTH) expectJoined(row, target, 0.005, true);
  });

  // 3. The roles. 24 / 44 at W = 40 joins with the sloped face in the tool (6 of the 21 results
  // hold crumbs, so components are not pinned) and is refused the other way (case 1). Equal
  // polygons finer than the overlap (96 / 96 at r = 5: the sagitta 0.0027, the overlap 0.0064)
  // join with the plate the target (21 of 21); with the block the target they are refused in 20 of
  // 21. The row of 96 sides runs on the first 7 positions (joined, and 6 refused the other way); at
  // least one refusal is a lower bound on purpose.
  it('3. the roles: the sloped face in the tool joins where in the target it is refused', () => {
    expectJoined([40, 1.15, 24, 44], 'plate', 0.02, false);
    expectJoined([80, 5, 96, 96], 'plate', 0.002, true, FEW);
    expect(expectRefusedOrSound([80, 5, 96, 96], 'block', FEW)).toBeGreaterThan(0);
  });

  // 4. Counts that are multiples of each other are no cure: with the plate the target they join, but
  // the crescents between the polygons go missing (measured up to 0.025 mm³; 0.070 for 50 / 100 at
  // r = 5) and up to 15 of 21 results hold crumbs (closed shells of a few triangles and next to no
  // volume); with the block the target 20 of 21 are refused. Run on the first 7 positions (all
  // joined with the plate the target, 6 refused the other way); at least one refusal is a lower
  // bound on purpose.
  it('4. 24 / 48: joined with the plate the target and short by a sliver; refused with the block the target', () => {
    const row: Row = [80, 1.15, 24, 48];
    expectJoined(row, 'plate', 0.1, false, FEW);
    expect(expectRefusedOrSound(row, 'block', FEW)).toBeGreaterThan(0);
  });

  // 5. Never a wrong mesh: rows that are refused in some positions only, on the first 7 positions.
  // No count is pinned.
  it.each([
    [[80, 1.15, 24, 44] as Row],
    [[80, 3, 32, 44] as Row],
    [[160, 3, 32, 64] as Row],
  ])('5. %j: every position refused or closed, sound and within 0.1 mm³, both ways', (row) => {
    for (const target of BOTH) expectRefusedOrSound(row, target, FEW);
  });

  // 6. The fold is made by the restore: without it the refused case is closed, sound and one piece.
  it('6. without the restore the refused union is closed, sound and one component', () => {
    const [pose] = poses([80, 1.15, 24, 44]);
    expect(union(pose, 'plate')).toMatchObject({ refused: expect.stringMatching(FLUSH_RIM) });
    const out = kernel.boolean('union', pose.plate, pose.block, { restore: false });
    const d = describe(out, IDENTITY);
    expect([d.closed, d.sound, inspect(out).components]).toEqual([true, true, 1]);
  });

  // 7. The cure by order: the plate without its hole joined with the block, and the hole of 24 sides
  // cut through both afterwards. Both ways, in every position, at W = 80 (r = 1.15, the cone of 44
  // sides): closed, sound, one piece, 5560.752 mm³.
  it('7. joined first and the rim cut through both afterwards: one body in every position, both ways', () => {
    const found: string[] = [];
    FRAMES.forEach((frame, i) => {
      const [plate, under] = [slab(frame, 80), block(frame, 80, 1.15, 44, 1)];
      for (const target of BOTH) {
        try {
          const joined = target === 'plate' ? kernel.boolean('union', plate, under) : kernel.boolean('union', under, plate);
          const out = kernel.boolean('difference', joined, hole(frame, 80, 1.15, 24));
          const d = describe(out, frame);
          const components = inspect(out).components;
          if (!d.closed || !d.sound || components !== 1 || Math.abs(d.volume - 5560.752) > 0.01) found.push(`#${i} the ${target} the target: closed ${d.closed}, sound ${d.sound}, ${components} components, ${d.volume.toFixed(4)} mm³`);
        } catch (error) {
          found.push(`#${i} the ${target} the target: ${error}`);
        }
      }
    });
    expect(found).toEqual([]);
  });
});
