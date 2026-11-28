// The loose pieces of the warning `notJoined` (D78) on meshes made by hand, with a kernel written by
// hand that counts the calls of its two methods apart: the test of the boxes, the verified
// intersection, the intersection as computed only when that threw, the floor of the volume and the
// faces of the body before. The real adapter is asked in packages/scenarios/test/not-joined.test.ts.
import { describe, expect, it } from 'vitest';
import { looseTools } from '../src/features/combine';
import { sharesWith } from '../src/interference';
import { LOOSE_KERNEL_CHECKS, loosePieces, notJoined } from '../src/recompute/services';
import { volumeOf } from '../src/solid';
import type { CombineFeature, Solid, SolidKernel, Vec3 } from '../src/types';

// A box as a closed mesh, outward; its six sides are numbered from `first`.
function cuboid(min: Vec3, max: Vec3, first: number): Solid {
  const corner = (i: number): number[] => [i & 1 ? max[0] : min[0], i & 2 ? max[1] : min[1], i & 4 ? max[2] : min[2]];
  const quads = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]];
  return {
    positions: Float32Array.from([0, 1, 2, 3, 4, 5, 6, 7].flatMap(corner)),
    triangles: Uint32Array.from(quads.flatMap(([a, b, c, d]) => [a, b, c, a, c, d])),
    faceIds: Uint32Array.from([0, 1, 2, 3, 4, 5].flatMap((k) => [first + k, first + k])),
  };
}
const inverted = (solid: Solid): Solid => ({ ...solid, triangles: Uint32Array.from(solid.triangles, (_, i) => solid.triangles[i - (i % 3) + [0, 2, 1][i % 3]]) });
// Several meshes as one, over one list of positions, as a result of the kernel is.
function together(...solids: Solid[]): Solid {
  const positions: number[] = [];
  const triangles: number[] = [];
  const faceIds: number[] = [];
  for (const solid of solids) {
    const offset = positions.length / 3;
    positions.push(...solid.positions);
    triangles.push(...[...solid.triangles].map((vertex) => vertex + offset));
    faceIds.push(...solid.faceIds);
  }
  return { positions: Float32Array.from(positions), triangles: Uint32Array.from(triangles), faceIds: Uint32Array.from(faceIds) };
}
const EMPTY: Solid = { positions: new Float32Array(0), triangles: new Uint32Array(0), faceIds: new Uint32Array(0) };

// A kernel whose intersection answers `verified` (or throws without it) and whose intersection as
// computed answers `computed` (or throws without it), counting the calls of each.
function stub(verified?: Solid, computed?: Solid) {
  const calls = { boolean: 0, asComputed: 0 };
  const kernel: SolidKernel = {
    boolean: () => {
      calls.boolean++;
      if (verified) return verified;
      throw new Error('the kernel refused');
    },
    intersectionAsComputed: () => {
      calls.asComputed++;
      if (computed) return { unverified: computed };
      throw new Error('the kernel refused again');
    },
    triangulate: () => new Uint32Array(),
  };
  return { kernel, calls };
}

const looseOf = (...args: Parameters<typeof loosePieces>) => loosePieces(...args).pieces;

// The body before: faces below 10. A face of 10 or more is new.
const old = (face: number): boolean => face < 10;
const plate = cuboid([0, 0, 0], [10, 10, 10], 0);
// An L of two blocks (faces 0 to 11), whose box holds the corner (20, 20) to (30, 30) it does not.
const lShape = together(cuboid([0, 0, 0], [30, 10, 10], 0), cuboid([0, 10, 0], [10, 30, 10], 6));
const lOld = (face: number): boolean => face < 12;
const inCorner = cuboid([20, 20, 2], [28, 28, 8], 20);

describe('the loose pieces of a body (D78)', () => {
  it('a new block apart from the body is loose by the boxes alone: no call of the kernel', () => {
    const { kernel, calls } = stub(EMPTY, EMPTY);
    const block = cuboid([20, 0, 0], [25, 5, 5], 10);
    const loose = looseOf(kernel, plate, together(plate, block), old);
    expect(loose).toEqual([{ volume: 125, at: [22.5, 2.5, 2.5], faces: [10, 11, 12, 13, 14, 15] }]);
    expect(calls).toEqual({ boolean: 0, asComputed: 0 });
  });

  it('a new block inside the box of an L-shaped body and apart from it: one verified call, none as computed', () => {
    const { kernel, calls } = stub(EMPTY, EMPTY);
    expect(looseOf(kernel, lShape, together(lShape, inCorner), lOld).map((piece) => piece.faces)).toEqual([[20, 21, 22, 23, 24, 25]]);
    expect(calls).toEqual({ boolean: 1, asComputed: 0 });
  });

  it('the same with the verified intersection refused: loose by the intersection as computed', () => {
    const { kernel, calls } = stub(undefined, EMPTY);
    expect(looseOf(kernel, lShape, together(lShape, inCorner), lOld)).toHaveLength(1);
    expect(calls).toEqual({ boolean: 1, asComputed: 1 });
  });

  it('the intersection as computed that holds more than the threshold does not make a piece loose', () => {
    const { kernel, calls } = stub(undefined, cuboid([20, 20, 2], [21, 21, 3], 20));
    expect(looseOf(kernel, lShape, together(lShape, inCorner), lOld)).toEqual([]);
    expect(calls).toEqual({ boolean: 1, asComputed: 1 });
  });

  it('both refused: not loose, never a guess', () => {
    const { kernel, calls } = stub(undefined, undefined);
    expect(looseOf(kernel, lShape, together(lShape, inCorner), lOld)).toEqual([]);
    expect(calls).toEqual({ boolean: 1, asComputed: 1 });
  });

  it('a shell of new faces that holds the body is not loose; a block apart beside it is', () => {
    // the kernel says the large shell shares 12 000 mm³ with the body
    const shared = cuboid([0, 0, 0], [30, 40, 10], 0);
    expect(volumeOf(shared)).toBeCloseTo(12000, 6);
    const { kernel, calls } = stub(shared, EMPTY);
    const around = cuboid([-5, -5, -5], [25, 25, 25], 10);
    const apart = cuboid([100, 0, 0], [101, 1, 1], 20);
    expect(looseOf(kernel, plate, together(around, apart), old).map((piece) => piece.faces)).toEqual([[20, 21, 22, 23, 24, 25]]);
    expect(calls).toEqual({ boolean: 1, asComputed: 0 });
  });

  it('one shell only: nothing is asked', () => {
    const { kernel, calls } = stub(EMPTY, EMPTY);
    expect(looseOf(kernel, plate, cuboid([-5, -5, -5], [25, 25, 25], 10), old)).toEqual([]);
    expect(calls).toEqual({ boolean: 0, asComputed: 0 });
  });

  it('a crumb of new faces under the floor beside a sound body is not a piece: nothing is asked', () => {
    const { kernel, calls } = stub(EMPTY, EMPTY);
    const crumb = cuboid([20, 0, 0], [20.001, 0.001, 0.001], 10);
    expect(Math.abs(volumeOf(crumb))).toBeLessThan(1e-6);
    expect(looseOf(kernel, plate, together(plate, crumb), old)).toEqual([]);
    expect(calls).toEqual({ boolean: 0, asComputed: 0 });
  });

  it('a shell of new faces with a negative volume (the wall of a cavity) is not a piece: nothing is asked', () => {
    const { kernel, calls } = stub(EMPTY, EMPTY);
    const wall = inverted(cuboid([2, 2, 2], [8, 8, 8], 10));
    expect(volumeOf(wall)).toBeLessThan(0);
    expect(looseOf(kernel, plate, together(plate, wall), old)).toEqual([]);
    expect(calls).toEqual({ boolean: 0, asComputed: 0 });
  });

  it('a piece with a face of the body before is not asked about', () => {
    const { kernel, calls } = stub(EMPTY, EMPTY);
    // the body was in two pieces already; the tool joined the second (a face of it is old)
    const second = cuboid([0, 20, 0], [10, 30, 10], 6);
    const before = together(plate, second);
    const joined = { ...second, faceIds: Uint32Array.from(second.faceIds, (face, i) => (i < 6 ? face : face + 10)) };
    expect(looseOf(kernel, before, together(plate, joined), (face) => face < 12)).toEqual([]);
    expect(calls).toEqual({ boolean: 0, asComputed: 0 });
  });
});

describe('the bound of the calls of the kernel (D78)', () => {
  // 40 new blocks in a row inside the box of the L, in its open corner; the boxes clear none
  const row = Array.from({ length: 40 }, (_, i) => cuboid([20 + 0.2 * i, 20, 2], [20.1 + 0.2 * i, 28, 8], 20 + 6 * i));

  it('after LOOSE_KERNEL_CHECKS pieces the boxes do not clear, the others are not measured', () => {
    expect(LOOSE_KERNEL_CHECKS).toBe(30);
    const { kernel, calls } = stub(EMPTY, EMPTY);
    const judged = loosePieces(kernel, lShape, together(lShape, ...row), lOld);
    expect(calls).toEqual({ boolean: 30, asComputed: 0 });
    expect(judged.pieces).toHaveLength(30);
    expect(judged.unmeasured).toBe(10);
    expect(notJoined(['L'], judged.pieces, judged.unmeasured).message).toMatch(/\(at least 30 pieces of 144 mm³ together, the largest around \(.*\); 10 more pieces were not measured \(the kernel is asked about at most 30 per body, or refused\)\)$/);
  });

  it('pieces the boxes clear do not count towards the bound', () => {
    const { kernel, calls } = stub(EMPTY, EMPTY);
    const apart = Array.from({ length: 40 }, (_, i) => cuboid([100 + 2 * i, 0, 0], [101 + 2 * i, 1, 1], 400 + 6 * i));
    const judged = loosePieces(kernel, lShape, together(lShape, ...apart, ...row.slice(0, 30)), lOld);
    expect(calls).toEqual({ boolean: 30, asComputed: 0 });
    expect(judged).toMatchObject({ unmeasured: 0 });
    expect(judged.pieces).toHaveLength(70);
  });

  it('a piece whose calls were both refused counts towards the bound and among those not measured', () => {
    const { kernel, calls } = stub(undefined, undefined);
    const judged = loosePieces(kernel, lShape, together(lShape, ...row), lOld);
    expect(calls).toEqual({ boolean: 30, asComputed: 30 });
    expect(judged).toEqual({ pieces: [], unmeasured: 40 });
  });

  it('one loose piece and others refused: the numbers add up, and one piece is not "together"', () => {
    // the first call answers that nothing is shared, every later one is refused twice
    let first = true;
    const kernel: SolidKernel = {
      boolean: () => {
        if (!first) throw new Error('the kernel refused');
        first = false;
        return EMPTY;
      },
      intersectionAsComputed: () => {
        throw new Error('the kernel refused again');
      },
      triangulate: () => new Uint32Array(),
    };
    const judged = loosePieces(kernel, lShape, together(lShape, ...row.slice(0, 5)), lOld);
    expect([judged.pieces.length, judged.unmeasured]).toEqual([1, 4]);
    expect(notJoined(['L'], judged.pieces, judged.unmeasured).message).toMatch(/\(at least 1 piece of 4\.8 mm³ around \(20\.05, 24, 5\); 4 more pieces were not measured \(the kernel is asked about at most 30 per body, or refused\)\)$/);
  });
});

describe('the tools of a union named for a loose piece (D78)', () => {
  const feature: CombineFeature = { id: 'C', name: 'C', suppressed: false, type: 'combine', operation: 'union', target: 'T', tools: ['A', 'B', 'D'], keepTools: false };
  const bodies = { T: plate, A: cuboid([0, 20, 0], [10, 30, 10], 10), B: cuboid([40, 0, 0], [50, 10, 10], 20), D: cuboid([60, 0, 0], [70, 10, 10], 30) };

  it('a piece with a number one tool alone has names that tool', () => {
    const { kernel } = stub(EMPTY, EMPTY);
    expect(looseTools(feature.target, feature.tools as string[], bodies, together(plate, bodies.B), ['D'], kernel)?.refs).toEqual(['B']);
  });

  it('a piece whose numbers no tool that changed the target has names every such tool, never no tool', () => {
    // the piece carries numbers of the idle tool D only
    const { kernel } = stub(EMPTY, EMPTY);
    expect(looseTools(feature.target, feature.tools as string[], bodies, together(plate, bodies.D), ['D'], kernel)?.refs).toEqual(['A', 'B']);
  });
});

describe('what two solids share, for a loose piece (D78)', () => {
  it('boxes that only touch are apart', () => {
    const { kernel, calls } = stub(cuboid([0, 0, 0], [1, 1, 1], 0));
    expect(sharesWith(kernel, plate, cuboid([10, 0, 0], [20, 10, 10], 10))).toBe(0);
    expect(calls).toEqual({ boolean: 0, asComputed: 0 });
  });

  it('the box of a shell is the box of its triangles, not of all the positions it lies over', () => {
    const { kernel, calls } = stub(cuboid([0, 0, 0], [1, 1, 1], 0));
    const result = together(cuboid([0, 0, 0], [10, 10, 10], 0), cuboid([20, 0, 0], [25, 5, 5], 10));
    // the second shell over the positions of the whole result
    const shell: Solid = { positions: result.positions, triangles: result.triangles.slice(36), faceIds: result.faceIds.slice(12) };
    expect(sharesWith(kernel, plate, shell)).toBe(0);
    expect(calls).toEqual({ boolean: 0, asComputed: 0 });
  });

  it('the verified volume is taken without its sign', () => {
    const { kernel } = stub(inverted(cuboid([0, 0, 0], [2, 2, 2], 0)));
    expect(sharesWith(kernel, plate, cuboid([5, 5, 5], [15, 15, 15], 10))).toBeCloseTo(8, 6);
  });
});

describe('the detail of the warning (D78)', () => {
  it('one piece: its volume and where it is, to four significant digits', () => {
    expect(notJoined(['plate'], [{ volume: 125, at: [12.5, 12.5, 13.5], faces: [] }]).message).toMatch(/\(1 piece of 125 mm³ around \(12\.5, 12\.5, 13\.5\)\)$/);
    expect(notJoined(['plate'], [{ volume: 1234.5678, at: [1 / 3, -0, 2], faces: [] }]).message).toMatch(/\(1 piece of 1235 mm³ around \(0\.3333, 0, 2\)\)$/);
  });

  it('several pieces: how many, their volume together and where the largest is', () => {
    const issue = notJoined(['a', 'b'], [
      { volume: 1000, at: [1, 2, 3], faces: [] },
      { volume: 2000, at: [4, 5, 6], faces: [] },
      { volume: 180, at: [7, 8, 9], faces: [] },
    ]);
    expect(issue.code).toBe('notJoined');
    expect(issue.refs).toEqual(['a', 'b']);
    expect(issue.message).toMatch(/\(3 pieces of 3180 mm³ together, the largest around \(4, 5, 6\)\)$/);
  });
});
