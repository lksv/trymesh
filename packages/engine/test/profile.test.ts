// Detection of profiles and regions, reference dimensions, the input of the solver; the regions
// that stand when a part of the sketch is faulty (D79, docs/gridfinity/m3-region-per-loop.md).
import { describe, expect, it } from 'vitest';
import type { Command, Constraint, Curve, Document, SketchFeature } from '../src/types';
import { applyCommand, emptyDocument, emptySketch } from '../src/document';
import { type Loop, type Profile, type SketchGeometry, detectProfile, measure, pointJoins, profileOf, profileProblem, sketchCurves, solverSetup, standingRegions } from '../src/sketch';

type Entry = [id: string, curve: Curve, radius?: number];

function sketch(points: Record<string, [number, number]>, curves: Entry[], constraints: Record<string, Constraint> = {}): SketchFeature {
  const commands: Command[] = [
    { type: 'addFeature', feature: emptySketch('S', 'S', { kind: 'base', plane: 'XY' }) },
    ...Object.entries(points).map(([id, [x, y]]): Command => ({ type: 'addPoint', sketch: 'S', id, x, y })),
    ...curves.map(([id, curve, radius]): Command => ({ type: 'addCurve', sketch: 'S', id, curve, ...(radius === undefined ? {} : { radius }) })),
    ...Object.entries(constraints).map(([id, constraint]): Command => ({ type: 'addConstraint', sketch: 'S', id, constraint })),
  ];
  return commands.reduce<Document>(applyCommand, emptyDocument()).features[0] as SketchFeature;
}
const geometry = (s: SketchFeature): SketchGeometry => ({ points: { origin: { x: 0, y: 0 }, ...s.points }, radii: { ...s.radii } });
const profile = (s: SketchFeature, tolerance = 0.01) => detectProfile(s, geometry(s), tolerance);
const line = (a: string, b: string): Curve => ({ type: 'line', a, b });

function area(loop: Loop): number {
  let sum = 0;
  for (let i = 0; i < loop.xy.length / 2; i++) {
    const j = (i + 1) % (loop.xy.length / 2);
    sum += loop.xy[2 * i] * loop.xy[2 * j + 1] - loop.xy[2 * j] * loop.xy[2 * i + 1];
  }
  return sum / 2;
}
const outer = (s: SketchFeature) => profile(s).regions.map((r) => r.ref.outerLoop.join(','));

const RECT: Record<string, [number, number]> = { p1: [0, 0], p2: [40, 0], p3: [40, 30], p4: [0, 30] };
const RECT_LINES: Entry[] = [
  ['l1', line('p1', 'p2')],
  ['l2', line('p2', 'p3')],
  ['l3', line('p3', 'p4')],
  ['l4', line('p4', 'p1')],
];

describe('regions', () => {
  it('rectangle: one region, the outer loop counterclockwise', () => {
    const result = profile(sketch(RECT, RECT_LINES));
    expect(result.valid).toBe(true);
    expect(result.regions).toHaveLength(1);
    expect(result.regions[0].ref.outerLoop).toEqual(['l1', 'l2', 'l3', 'l4']);
    expect(area(result.regions[0].outer)).toBeCloseTo(1200, 9);
    expect(result.regions[0].holes).toEqual([]);
    expect(result.regions[0].outer.curves).toHaveLength(4);
  });

  it('the direction in which the lines are drawn does not change the result', () => {
    const reversed: Entry[] = [
      ['l1', line('p2', 'p1')],
      ['l2', line('p2', 'p3')],
      ['l3', line('p4', 'p3')],
      ['l4', line('p4', 'p1')],
    ];
    const result = profile(sketch(RECT, reversed));
    expect(result.regions).toHaveLength(1);
    expect(area(result.regions[0].outer)).toBeCloseTo(1200, 9);
  });

  it('a rectangle divided by a crossbar has two regions, not three', () => {
    const s = sketch({ ...RECT, m1: [20, 0], m2: [20, 30] }, [
      ['a1', line('p1', 'm1')],
      ['a2', line('m1', 'p2')],
      ['l2', line('p2', 'p3')],
      ['b1', line('p3', 'm2')],
      ['b2', line('m2', 'p4')],
      ['l4', line('p4', 'p1')],
      ['mid', line('m1', 'm2')],
    ]);
    expect(outer(s)).toEqual(['a1,b2,l4,mid', 'a2,b1,l2,mid']);
    expect(profile(s).regions.map((r) => area(r.outer))).toEqual([expect.closeTo(600, 9), expect.closeTo(600, 9)]);
  });

  it('a circle in a rectangle is a hole of the rectangle and a region of its own at the same time', () => {
    const s = sketch({ ...RECT, c: [10, 10] }, [...RECT_LINES, ['k', { type: 'circle', center: 'c' }, 4]]);
    const result = profile(s, 0.001);
    expect(result.regions.map((r) => r.ref.outerLoop.join(','))).toEqual(['k', 'l1,l2,l3,l4']);
    const [disk, rect] = result.regions;
    expect(area(disk.outer)).toBeCloseTo(Math.PI * 16, 1);
    expect(rect.holes).toHaveLength(1);
    expect(area(rect.holes[0])).toBeCloseTo(-Math.PI * 16, 1); // the hole goes clockwise
    expect(new Set(rect.holes[0].keys)).toEqual(new Set(disk.outer.keys)); // the same vertices
    expect(disk.holes).toEqual([]);
  });

  it('nested holes belong to the smallest region that contains them', () => {
    const s = sketch({ ...RECT, c: [20, 15] }, [...RECT_LINES, ['big', { type: 'circle', center: 'c' }, 10], ['small', { type: 'circle', center: 'c' }, 3]]);
    const byLoop = Object.fromEntries(profile(s).regions.map((r) => [r.ref.outerLoop.join(','), r]));
    expect(byLoop['l1,l2,l3,l4'].holes).toHaveLength(1);
    expect(byLoop.big.holes).toHaveLength(1);
    expect(byLoop.small.holes).toHaveLength(0);
    expect(Math.abs(area(byLoop.big.holes[0]))).toBeLessThan(Math.PI * 9 + 0.1);
  });

  it('construction curves and curves that close nothing are ignored', () => {
    const s = sketch({ ...RECT, q: [60, 40], r: [10, 5], t: [30, 25] }, [
      ...RECT_LINES,
      ['tail', line('p3', 'q')], // hangs out of the corner
      ['axis', { ...line('r', 't'), construction: true }], // crosses nothing, it is construction geometry
      ['diag', { ...line('p1', 'p3'), construction: true }],
    ]);
    expect(profile(s).valid).toBe(true);
    expect(outer(s)).toEqual(['l1,l2,l3,l4']);
  });

  it('two squares joined by a line: the link is not a boundary of any region', () => {
    const s = sketch({ a1: [0, 0], a2: [10, 0], a3: [10, 10], a4: [0, 10], b1: [20, 0], b2: [30, 0], b3: [30, 10], b4: [20, 10] }, [
      ['a12', line('a1', 'a2')],
      ['a23', line('a2', 'a3')],
      ['a34', line('a3', 'a4')],
      ['a41', line('a4', 'a1')],
      ['b12', line('b1', 'b2')],
      ['b23', line('b2', 'b3')],
      ['b34', line('b3', 'b4')],
      ['b41', line('b4', 'b1')],
      ['bridge', line('a2', 'b1')],
    ]);
    expect(outer(s)).toEqual(['a12,a23,a34,a41', 'b12,b23,b34,b41']);
  });

  it('a rounded corner: lines joined tangentially to an arc', () => {
    // a square 20×20 with the corner (20,20) rounded with the radius 5
    const s = sketch({ p1: [0, 0], p2: [20, 0], p3: [20, 15], p4: [15, 20], p5: [0, 20], c: [15, 15] }, [
      ['l1', line('p1', 'p2')],
      ['l2', line('p2', 'p3')],
      ['arc', { type: 'arc', center: 'c', start: 'p3', end: 'p4' }],
      ['l3', line('p4', 'p5')],
      ['l4', line('p5', 'p1')],
    ]);
    const result = profile(s, 0.001);
    expect(result.valid).toBe(true);
    expect(result.regions).toHaveLength(1);
    expect(area(result.regions[0].outer)).toBeCloseTo(400 - (25 - (Math.PI * 25) / 4), 1);
    expect(result.regions[0].outer.curves.filter((id) => id === 'arc').length).toBeGreaterThan(4);
  });

  it('an arc and a chord: the division of the arc does not depend on the direction it is passed in', () => {
    const s = sketch({ a: [-10, 0], b: [10, 0], c: [0, 0] }, [
      ['top', { type: 'arc', center: 'c', start: 'b', end: 'a' }], // the upper semicircle
      ['bottom', { type: 'arc', center: 'c', start: 'a', end: 'b' }], // the lower semicircle
      ['chord', line('a', 'b')],
    ]);
    const result = profile(s, 0.001);
    expect(result.regions.map((r) => r.ref.outerLoop.join(','))).toEqual(['bottom,chord', 'chord,top']);
    for (const region of result.regions) expect(area(region.outer)).toBeCloseTo((Math.PI * 100) / 2, 0);
    // joined points: the ends of the chord and of the arcs have the same keys
    expect(result.regions[0].outer.keys.filter((k) => k.startsWith('v:')).sort()).toEqual(['v:a', 'v:b']);
  });

  it('points joined by a satisfied coincident constraint form one vertex; an unsatisfied constraint does not join', () => {
    const points: Record<string, [number, number]> = { a1: [0, 0], a2: [40, 0], b1: [40, 0], b2: [40, 30], c1: [40, 30], c2: [0, 30], d1: [0, 30], d2: [0, 0] };
    const lines: Entry[] = [
      ['l1', line('a1', 'a2')],
      ['l2', line('b1', 'b2')],
      ['l3', line('c1', 'c2')],
      ['l4', line('d1', 'd2')],
    ];
    const joined = { k1: { type: 'coincident', a: 'a2', b: 'b1' }, k2: { type: 'coincident', a: 'b2', b: 'c1' }, k3: { type: 'coincident', a: 'c2', b: 'd1' }, k4: { type: 'coincident', a: 'd2', b: 'a1' } } as const;
    expect(outer(sketch(points, lines, joined))).toEqual(['l1,l2,l3,l4']);
    // without constraints the ends only touch: the profile is invalid
    expect(profile(sketch(points, lines)).valid).toBe(false);
    // a constraint that is not satisfied (conflicting) does not change the profile
    const extra = { ...joined, bad: { type: 'coincident', a: 'a1', b: 'b2' } } as const;
    expect(outer(sketch(points, lines, extra))).toEqual(['l1,l2,l3,l4']);
  });
});

describe('invalid profile', () => {
  const invalid = (points: Record<string, [number, number]>, curves: Entry[]) => expect(profile(sketch(points, curves))).toEqual({ valid: false, regions: [] });

  it('crossing lines', () => invalid({ a: [0, 0], b: [10, 10], c: [0, 10], d: [10, 0] }, [['x', line('a', 'b')], ['y', line('c', 'd')]]));
  it('the end of a line lies on another line (a T-joint without a shared point)', () => invalid({ ...RECT, t: [20, 0], u: [20, 10] }, [...RECT_LINES, ['stem', line('t', 'u')]]));
  it('two lines between the same points', () => invalid(RECT, [...RECT_LINES, ['dup', line('p1', 'p2')]]));
  it('collinear lines that overlap', () => invalid({ a: [0, 0], b: [10, 0], c: [5, 0], d: [20, 0] }, [['x', line('a', 'b')], ['y', line('c', 'd')]]));
  it('a circle tangent to an edge of the rectangle', () => invalid({ ...RECT, c: [10, 4] }, [...RECT_LINES, ['k', { type: 'circle', center: 'c' }, 4]]));
  it('a circle crossing the rectangle', () => invalid({ ...RECT, c: [0, 15] }, [...RECT_LINES, ['k', { type: 'circle', center: 'c' }, 5]]));
  it('two crossing circles', () => invalid({ a: [0, 0], b: [6, 0] }, [['k1', { type: 'circle', center: 'a' }, 5], ['k2', { type: 'circle', center: 'b' }, 5]]));
  it('two identical circles', () => invalid({ a: [0, 0] }, [['k1', { type: 'circle', center: 'a' }, 5], ['k2', { type: 'circle', center: 'a' }, 5]]));
  it('a circle internally tangent to another', () => invalid({ a: [0, 0], b: [2, 0] }, [['k1', { type: 'circle', center: 'a' }, 5], ['k2', { type: 'circle', center: 'b' }, 3]]));
  it('an arc crossing a line', () => invalid({ c: [0, 0], s: [5, 0], e: [-5, 0], a: [0, 0], b: [0, 10] }, [['arc', { type: 'arc', center: 'c', start: 's', end: 'e' }], ['x', line('a', 'b')]]));
  it('a line of zero length', () => invalid({ a: [1, 1], b: [1, 1] }, [['x', line('a', 'b')]]));

  it('concentric circles and separate shapes are valid', () => {
    const s = sketch({ a: [0, 0], b: [20, 0] }, [['k1', { type: 'circle', center: 'a' }, 5], ['k2', { type: 'circle', center: 'a' }, 3], ['k3', { type: 'circle', center: 'b' }, 5]]);
    expect(profile(s).valid).toBe(true);
    expect(outer(s)).toEqual(['k1', 'k2', 'k3']);
  });
});

describe('reference dimensions and the input of the solver', () => {
  const dims = {
    width: { type: 'distance', a: 'p1', b: 'p2', value: 1, driving: false },
    dx: { type: 'horizontalDistance', a: 'p3', b: 'p1', value: 1, driving: false },
    dy: { type: 'verticalDistance', a: 'p1', b: 'p3', value: 1, driving: false },
    far: { type: 'distancePointLine', point: 'p3', line: 'l1', value: 1, driving: false },
    turn: { type: 'angle', a: 'l1', b: 'l2', value: 1, driving: false },
    back: { type: 'angle', a: 'l2', b: 'l1', value: 1, driving: false },
    r: { type: 'radius', curve: 'k', value: 1, driving: false },
    d: { type: 'diameter', curve: 'k', value: 1, driving: false },
    drive: { type: 'distance', a: 'p1', b: 'p2', value: 40, driving: true },
    h: { type: 'horizontal', line: 'l1' },
  } as const;
  const s = sketch({ ...RECT, c: [10, 10] }, [...RECT_LINES, ['k', { type: 'circle', center: 'c' }, 4]], dims);

  it('measures from the positions used, does not measure driving dimensions', () => {
    const values = measure(s, s.curves, geometry(s));
    expect(values).toEqual({ width: 40, dx: -40, dy: 30, far: 30, turn: expect.closeTo(Math.PI / 2, 12), back: expect.closeTo(-Math.PI / 2, 12), r: 4, d: 8 });
  });

  it('reference dimensions are not sent to the solver and the stamp does not change with them', () => {
    const setup = solverSetup(s, {});
    expect(Object.keys(setup.input.constraints).sort()).toEqual(['drive', 'h']);
    expect(setup.input.fixed).toEqual(['origin']);
    expect(setup.input.points.origin).toEqual({ x: 0, y: 0 });
    const plain = sketch({ ...RECT, c: [10, 10] }, [...RECT_LINES, ['k', { type: 'circle', center: 'c' }, 4]], { drive: dims.drive, h: dims.h });
    expect(solverSetup(plain, {}).stamp).toBe(setup.stamp);
    const changed = sketch({ ...RECT, c: [10, 10] }, [...RECT_LINES, ['k', { type: 'circle', center: 'c' }, 4]], { drive: { ...dims.drive, value: 50 }, h: dims.h });
    expect(solverSetup(changed, {}).stamp).not.toBe(setup.stamp);
    // the positions of the points do not belong in the stamp
    const moved = sketch({ ...RECT, p3: [41, 31], c: [10, 10] }, [...RECT_LINES, ['k', { type: 'circle', center: 'c' }, 4]], dims);
    expect(solverSetup(moved, {}).stamp).toBe(setup.stamp);
  });
});

// D79: validity per part of the sketch. `judge` gives the profile with the partial result and the
// profile without it (what the sketch tools and master compute); `radii` overrides the radii of the
// sketch (a radius of 0, which the commands refuse).
describe('the regions that stand (D79)', () => {
  const judge = (s: SketchFeature, tolerance = 0.01, radii: Record<string, number> = {}) => {
    const g = { ...geometry(s), radii: { ...s.radii, ...radii } };
    const args = [sketchCurves(s, {}), pointJoins(s, g), g, tolerance] as const;
    const partial = profileOf(...args, undefined, { partial: true });
    const plain = profileOf(...args);
    // without the option: the answer of master (no partial; nothing when invalid)
    expect(plain.partial).toBeUndefined();
    if (!plain.valid) expect(plain).toEqual({ valid: false, regions: [] });
    else expect(partial).toEqual(plain);
    expect(partial.valid).toBe(plain.valid);
    expect(partial.regions).toEqual(plain.regions);
    return partial;
  };
  const loops = (regions: { ref: { outerLoop: string[] } }[]): string[] => regions.map((r) => r.ref.outerLoop.join(','));
  const summary = (p: Profile) => ({ valid: p.valid, standing: loops(standingRegions(p)), curves: p.partial?.curves ?? [], lost: loops(p.partial?.lost.map((ref) => ({ ref })) ?? []) });
  const circleAt = (id: string, center: string, r: number): Entry => [id, { type: 'circle', center }, r];
  const arc = (center: string, start: string, end: string): Curve => ({ type: 'arc', center, start, end });
  const square = (prefix: string, x: number, y: number, size: number): { points: Record<string, [number, number]>; curves: Entry[] } => ({
    points: { [`${prefix}1`]: [x, y], [`${prefix}2`]: [x + size, y], [`${prefix}3`]: [x + size, y + size], [`${prefix}4`]: [x, y + size] },
    curves: [
      [`${prefix}a`, line(`${prefix}1`, `${prefix}2`)],
      [`${prefix}b`, line(`${prefix}2`, `${prefix}3`)],
      [`${prefix}c`, line(`${prefix}3`, `${prefix}4`)],
      [`${prefix}d`, line(`${prefix}4`, `${prefix}1`)],
    ],
  });
  const TAB = square('t', 100, 0, 20);
  // an arc and its chord whose region is thinner than the chord tolerance 0.01 (a sagitta of 0.005):
  // the arc is one segment and the loop has two points
  const sliver = (prefix: string, x: number, y: number): { points: Record<string, [number, number]>; curves: Entry[] } => ({
    points: { [`${prefix}c`]: [x, y], [`${prefix}s`]: [x + 100 * Math.cos(-0.01), y + 100 * Math.sin(-0.01)], [`${prefix}e`]: [x + 100 * Math.cos(0.01), y + 100 * Math.sin(0.01)] },
    curves: [
      [`${prefix}A`, arc(`${prefix}c`, `${prefix}s`, `${prefix}e`)],
      [`${prefix}L`, line(`${prefix}e`, `${prefix}s`)],
    ],
  });

  it('no fault: the path of before, no partial result', () => {
    const p = judge(sketch({ ...RECT, ...TAB.points }, [...RECT_LINES, ...TAB.curves]));
    expect(p.valid).toBe(true);
    expect(p.partial).toBeUndefined();
    expect(loops(p.regions)).toEqual(['l1,l2,l3,l4', 'ta,tb,tc,td']);
  });

  it('two outlines apart, one degenerate (an arc of radius 0 between two lines, the scoop): the other stands with the polygon it has alone', () => {
    // the scoop: a rectangle whose corner round has shrunk to nothing; its lines end at one place unjoined
    const s = sketch({ ...TAB.points, a: [0, 0], b: [30, 0], c: [30, 20], d: [0, 20], e: [0, 20], f: [0, 20] }, [
      ...TAB.curves,
      ['sc_l1', line('a', 'b')],
      ['sc_l2', line('b', 'c')],
      ['sc_l3', line('c', 'd')],
      ['sc_arc', arc('f', 'e', 'd')],
      ['sc_l4', line('e', 'a')],
    ]);
    const p = judge(s);
    expect(summary(p)).toEqual({ valid: false, standing: ['ta,tb,tc,td'], curves: ['sc_arc', 'sc_l1', 'sc_l2', 'sc_l3', 'sc_l4'], lost: [] });
    expect(p.regions).toEqual([]);
    const alone = judge(sketch(TAB.points, TAB.curves));
    expect(standingRegions(p)).toEqual(alone.regions);
  });

  it('every part faulty: no region, as before', () => {
    const p = judge(sketch({ a: [0, 0], b: [10, 10], c: [0, 10], d: [10, 0] }, [['x', line('a', 'b')], ['y', line('c', 'd')]]));
    expect(summary(p)).toEqual({ valid: false, standing: [], curves: ['x', 'y'], lost: [] });
  });

  it('two outlines that cross or touch: both faulty, the rest stands; a circle tangent to an edge of a rectangle is the same', () => {
    const crossing = square('q', 30, 20, 20); // over the corner (40, 30) of RECT
    const p = judge(sketch({ ...RECT, ...crossing.points, ...TAB.points }, [...RECT_LINES, ...crossing.curves, ...TAB.curves]));
    expect(summary(p)).toEqual({ valid: false, standing: ['ta,tb,tc,td'], curves: ['l1', 'l2', 'l3', 'l4', 'qa', 'qb', 'qc', 'qd'], lost: [] });
    const tangent = judge(sketch({ ...RECT, c: [10, 4], ...TAB.points }, [...RECT_LINES, circleAt('k', 'c', 4), ...TAB.curves]));
    expect(summary(tangent)).toEqual({ valid: false, standing: ['ta,tb,tc,td'], curves: ['k', 'l1', 'l2', 'l3', 'l4'], lost: [] });
  });

  it('a faulty slot inside a plate (its arcs of no length, its lines on each other): the plate is lost by a sample, outlines elsewhere stand', () => {
    const s = sketch({ ...RECT, s1: [10, 15], s2: [30, 15], s3: [30, 15], s4: [10, 15], m1: [10, 15], m2: [30, 15], ...TAB.points }, [
      ...RECT_LINES,
      ['st', line('s1', 's2')],
      ['sr', arc('m2', 's2', 's3')],
      ['sb', line('s3', 's4')],
      ['sl', arc('m1', 's4', 's1')],
      ...TAB.curves,
    ]);
    expect(summary(judge(s))).toEqual({ valid: false, standing: ['ta,tb,tc,td'], curves: ['sb', 'sl', 'sr', 'st'], lost: ['l1,l2,l3,l4'] });
  });

  it('a spline that crosses itself inside a plate keeps its shape: the plate is lost; across an outline, that outline is faulty too', () => {
    const knot = { n1: [5, 5], n2: [35, 5], n3: [35, 25], n4: [15, 25], n5: [15, -5] } as Record<string, [number, number]>;
    // inside: the knot's lowest control point is outside, the curve itself stays above y = 0
    const inside = { ...knot, n5: [15, 2] } as Record<string, [number, number]>;
    const p = judge(sketch({ ...RECT, ...inside, ...TAB.points }, [...RECT_LINES, ['k', { type: 'spline', points: ['n1', 'n2', 'n3', 'n4', 'n5'] }], ...TAB.curves]));
    expect(summary(p)).toEqual({ valid: false, standing: ['ta,tb,tc,td'], curves: ['k'], lost: ['l1,l2,l3,l4'] });
    const across = judge(sketch({ ...RECT, ...knot, n5: [15, -10], ...TAB.points }, [...RECT_LINES, ['k', { type: 'spline', points: ['n1', 'n2', 'n3', 'n4', 'n5'] }], ...TAB.curves]));
    expect(summary(across)).toEqual({ valid: false, standing: ['ta,tb,tc,td'], curves: ['k', 'l1', 'l2', 'l3', 'l4'], lost: [] });
  });

  it('a sound hole inside a faulty outline stands; a line of no length joined to an outline makes the outline faulty', () => {
    const s = sketch({ ...RECT, z: [0, 0], c: [20, 15] }, [...RECT_LINES, ['zero', line('p1', 'z')], circleAt('k', 'c', 5)]);
    expect(summary(judge(s))).toEqual({ valid: false, standing: ['k'], curves: ['l1', 'l2', 'l3', 'l4', 'zero'], lost: [] });
  });

  it('a circle of radius 0 inside a plate: the plate stands without the hole; a stray line of no length spoils nothing', () => {
    const s = sketch({ ...RECT, c: [20, 15], z1: [60, 60], z2: [60, 60] }, [...RECT_LINES, circleAt('k', 'c', 5), ['stray', line('z1', 'z2')]]);
    const p = judge(s, 0.01, { k: 0 });
    expect(summary(p)).toEqual({ valid: false, standing: ['l1,l2,l3,l4'], curves: ['k', 'stray'], lost: [] });
    expect(standingRegions(p)[0].holes).toEqual([]);
    expect(standingRegions(p)[0]).toEqual(judge(sketch(RECT, RECT_LINES)).regions[0]);
  });

  it('two loops joined by a dangling line, one of them faulty: one part, both lost', () => {
    const a = square('a', 0, 0, 10);
    const b = square('b', 20, 0, 10);
    const s = sketch({ ...a.points, ...b.points, z: [30, 10], ...TAB.points }, [...a.curves, ...b.curves, ['bridge', line('a2', 'b1')], ['zero', line('b3', 'z')], ...TAB.curves]);
    expect(summary(judge(s))).toEqual({ valid: false, standing: ['ta,tb,tc,td'], curves: ['aa', 'ab', 'ac', 'ad', 'ba', 'bb', 'bc', 'bd', 'bridge', 'zero'], lost: [] });
  });

  it('a faulty construction curve is ignored', () => {
    const p = judge(sketch({ ...RECT, z1: [5, 5], z2: [5, 5] }, [...RECT_LINES, ['zero', { ...line('z1', 'z2'), construction: true }]]));
    expect(p.valid).toBe(true);
  });

  it('a sound part inside a face of a faulty part stands; a region that holds a sound part whose own face is lost stands with it as a hole', () => {
    // RECT holds the square q, and q holds a crossed pair of lines
    const q = square('q', 10, 5, 20);
    const s = sketch({ ...RECT, ...q.points, x1: [15, 10], x2: [25, 20], y1: [15, 20], y2: [25, 10] }, [...RECT_LINES, ...q.curves, ['x', line('x1', 'x2')], ['y', line('y1', 'y2')]]);
    const p = judge(s);
    expect(summary(p)).toEqual({ valid: false, standing: ['l1,l2,l3,l4'], curves: ['x', 'y'], lost: ['qa,qb,qc,qd'] });
    expect(standingRegions(p)[0].holes.map((hole) => [...new Set(hole.curves)].sort())).toEqual([['qa', 'qb', 'qc', 'qd']]);
  });

  it('many slivers and a sound region beside them: every sliver found in one pass', () => {
    const parts = [0, 1, 2, 3, 4].map((i) => sliver(`v${i}`, 200 + 10 * i, 50 * i));
    const s = sketch(Object.assign({ ...TAB.points }, ...parts.map((part) => part.points)), [...TAB.curves, ...parts.flatMap((part) => part.curves)]);
    const p = judge(s);
    expect(summary(p)).toEqual({ valid: false, standing: ['ta,tb,tc,td'], curves: parts.flatMap((part) => part.curves.map(([id]) => id)).sort(), lost: [] });
    // the first problem of the collecting path is the first sliver in the order of the regions
    const g = geometry(s);
    expect(profileProblem(sketchCurves(s, {}), pointJoins(s, g), g, 0.01, true)?.curves).toEqual(['v0A', 'v0L']);
  });

  it('three parts whose polygons cross in two pairs, in both orders along x: all three faulty', () => {
    // a D (an arc of radius 10, from -0.3 to 0.3, closed by a line) and two triangles whose tips lie
    // between the arc and its polygon, at the middles of two of its seven chords: the curves do not
    // touch, the polygons cross; mirrored in x the order of the sweep is the other
    const build = (mirror: number) => {
      const at = (r: number, angle: number, across = 0): [number, number] => [mirror * (r * Math.cos(angle) - across * Math.sin(angle)), r * Math.sin(angle) + across * Math.cos(angle)];
      const points: Record<string, [number, number]> = { o: [0, 0], ds: at(10, -0.3), de: at(10, 0.3) };
      const curves: Entry[] = [mirror > 0 ? ['D', arc('o', 'ds', 'de')] : ['D', arc('o', 'de', 'ds')], ['Dl', line('de', 'ds')]];
      for (const [name, k] of [['u', 3], ['w', 1]] as const) {
        const angle = -0.3 + (0.6 * (k + 0.5)) / 7;
        Object.assign(points, { [`${name}1`]: at(9.995, angle), [`${name}2`]: at(9.85, angle, -0.05), [`${name}3`]: at(9.85, angle, 0.05) });
        curves.push([`${name}a`, line(`${name}1`, `${name}2`)], [`${name}b`, line(`${name}2`, `${name}3`)], [`${name}c`, line(`${name}3`, `${name}1`)]);
      }
      return sketch({ ...points, ...TAB.points }, [...curves, ...TAB.curves]);
    };
    for (const mirror of [1, -1]) {
      const s = build(mirror);
      const p = judge(s);
      expect(summary(p)).toEqual({ valid: false, standing: ['ta,tb,tc,td'], curves: ['D', 'Dl', 'ua', 'ub', 'uc', 'wa', 'wb', 'wc'], lost: [] });
      // no pair of curves touches: the polygons are what fails
      const g = geometry(s);
      const tight = profileProblem(sketchCurves(s, {}), pointJoins(s, g), g, 0.01);
      expect(tight?.curves[0]).toBe('D');
    }
  });

  it('a sliver region with a faulty part inside it, whose part has another region: the sliver still makes its part faulty', () => {
    const v = sliver('v', 0, -50);
    // the triangle on the other side of the chord, and two short crossing lines inside the sliver
    const s = sketch({ ...v.points, t: [90, -50], x1: [99.997, -50.0005], x2: [99.998, -49.9995], y1: [99.997, -49.9995], y2: [99.998, -50.0005], ...TAB.points }, [
      ...v.curves,
      ['vt1', line('vs', 't')],
      ['vt2', line('t', 've')],
      ['x', line('x1', 'x2')],
      ['y', line('y1', 'y2')],
      ...TAB.curves,
    ]);
    expect(summary(judge(s))).toEqual({ valid: false, standing: ['ta,tb,tc,td'], curves: ['vA', 'vL', 'vt1', 'vt2', 'x', 'y'], lost: [] });
  });

  it('a sample whose ray passes through vertices of a sound region: outside a diamond through its two corners, inside a notched plate past two touching corners', () => {
    const cross = (x: number, y: number): { points: Record<string, [number, number]>; curves: Entry[] } => ({
      points: { x1: [x - 2, y - 1], x2: [x + 2, y + 1], y1: [x - 2, y + 1], y2: [x + 2, y - 1] },
      curves: [
        ['x', line('x1', 'x2')],
        ['y', line('y1', 'y2')],
      ],
    });
    const chain = (ids: string[]): Entry[] => ids.map((id, i): Entry => [`e${i}`, line(id, ids[(i + 1) % ids.length])]);
    // the diamond (0, 0), (10, 10), (20, 0), (10, -10); the crossing lines at (-8, 0): the ray of their
    // middles passes the corners (0, 0) and (20, 0)
    const diamond = { d0: [0, 0], d1: [10, -10], d2: [20, 0], d3: [10, 10] } as Record<string, [number, number]>;
    const outside = cross(-8, 0);
    expect(summary(judge(sketch({ ...diamond, ...outside.points }, [...chain(['d0', 'd1', 'd2', 'd3']), ...outside.curves])))).toEqual({ valid: false, standing: ['e0,e1,e2,e3'], curves: ['x', 'y'], lost: [] });
    // a plate notched twice from the top down to y = 0; the crossing lines at (10, 0): the ray passes
    // the bottoms of both notches, which it only touches
    const notched = { n0: [0, -10], n1: [50, -10], n2: [50, 10], n3: [45, 10], n4: [40, 0], n5: [35, 10], n6: [25, 10], n7: [20, 0], n8: [15, 10], n9: [0, 10] } as Record<string, [number, number]>;
    const inside = cross(10, 0);
    const ids = Object.keys(notched);
    expect(summary(judge(sketch({ ...notched, ...inside.points }, [...chain(ids), ...inside.curves])))).toEqual({ valid: false, standing: [], curves: ['x', 'y'], lost: [ids.map((_, i) => `e${i}`).sort().join(',')] });
  });

  it('a faulty part that could not be a hole (an open chain with a line of no length) still loses the region it lies in: conservative, a decision of D79', () => {
    const s = sketch({ ...RECT, o1: [10, 10], o2: [20, 10], o3: [20, 10] }, [...RECT_LINES, ['open', line('o1', 'o2')], ['zero', line('o2', 'o3')]]);
    expect(summary(judge(s))).toEqual({ valid: false, standing: [], curves: ['open', 'zero'], lost: ['l1,l2,l3,l4'] });
  });

  it('an arc of a sketch that is not solved (its end off the circle of its start) in a faulty part: read on the circle of its start', () => {
    // the arc of radius 5 about (20, 15) from (25, 15) to an end at radius 3; a line crosses it; the
    // middle of the arc is taken on the circle of its start, inside the plate: the plate is lost
    const s = sketch({ ...RECT, c: [20, 15], s: [25, 15], e: [17, 15], a: [20, 12], b: [20, 25] }, [...RECT_LINES, ['A', arc('c', 's', 'e')], ['x', line('a', 'b')]]);
    expect(summary(judge(s))).toEqual({ valid: false, standing: [], curves: ['A', 'x'], lost: ['l1,l2,l3,l4'] });
  });
});
