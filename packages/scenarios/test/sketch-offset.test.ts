// The sketch tool `offset` (D80) against the real solver: the constraint scheme on every shape of
// the table of the design (docs/gridfinity/m6-sketch-offset-tool.md, section 7), on both sides, the
// patch of the features that read the region the copy lies in, and the measured limits.
import { describe, expect, it } from 'vitest';
import { type Command, type Engine, type Id, type SketchFeature, type SketchResult, type SketchToolResult, freshIds, sketchTool } from '@trymesh/engine';
import { XY, addExtrude, addSketch, batch, circle, constrain, extrude, newEngine, rectLoop, rectangle, run, status, volume } from './kit';

type Made = Extract<SketchToolResult, { ok: true }>;
type Vec = [number, number];
const sketchOf = (engine: Engine, id: Id = 'S'): SketchFeature => engine.getState().document.features.find((f) => f.id === id) as SketchFeature;
const solved = (engine: Engine, id: Id = 'S'): SketchResult => engine.getState().evaluation.features[id].sketch as SketchResult;
const offsetIn = (engine: Engine, input: { curve: Id; distance: number | string; side?: 'outside' | 'inside' }, prefix = ''): SketchToolResult => {
  const state = engine.getState();
  return sketchTool('offset', { sketch: sketchOf(engine), result: solved(engine), parameters: state.evaluation.parameters, document: state.document, features: state.evaluation.features }, input, freshIds(state.document, prefix));
};
const offset = (engine: Engine, input: { curve: Id; distance: number | string; side?: 'outside' | 'inside' }, prefix = ''): Made => {
  const made = offsetIn(engine, input, prefix);
  if (!made.ok) throw new Error(made.message);
  run(engine, batch(...made.commands));
  return made;
};
const at = (engine: Engine, id: Id): Vec => [solved(engine).points[id].x, solved(engine).points[id].y];
const sketched = (): Engine => {
  const engine = newEngine();
  run(engine, { type: 'setParameter', name: 'w', expr: '1' }, addSketch('S', XY));
  return engine;
};
const point = (id: Id, x: number, y: number): Command => ({ type: 'addPoint', sketch: 'S', id, x, y });
const line = (id: Id, a: Id, b: Id): Command => ({ type: 'addCurve', sketch: 'S', id, curve: { type: 'line', a, b } });
const arc = (id: Id, center: Id, start: Id, end: Id): Command => ({ type: 'addCurve', sketch: 'S', id, curve: { type: 'arc', center, start, end } });
const tangent = (id: Id, a: Id, b: Id): Command => constrain('S', id, { type: 'tangent', a, b });
const fillet = (engine: Engine, corners: Id[], radius: number): void => {
  const state = engine.getState();
  const made = sketchTool('fillet', { sketch: sketchOf(engine), result: solved(engine), document: state.document, features: state.evaluation.features }, { corners, radius }, freshIds(state.document, 'f'));
  if (!made.ok) throw new Error(made.message);
  run(engine, batch(...made.commands));
};

// The shapes of the table of the design, each in the sketch `S`; `curve` is a curve of the outline.
const SHAPES: Record<string, { build(engine: Engine): void; curve: Id; steps: number[] }> = {
  rectangle: { build: (engine) => run(engine, rectangle('S', 'r', 0, 0, 60, 40)), curve: 'ra', steps: [3, 0.2, 5, 1] },
  'rounded rectangle': {
    build: (engine) => {
      run(engine, rectangle('S', 'r', 0, 0, 60, 40));
      fillet(engine, ['r1', 'r2', 'r3', 'r4'], 6);
    },
    curve: 'ra',
    steps: [3, 0.2, 5, 1],
  },
  slot: {
    build: (engine) =>
      run(
        engine,
        batch(
          point('s1', -10, -5), point('s2', 10, -5), point('s3', 10, 5), point('s4', -10, 5), point('sc1', 10, 0), point('sc2', -10, 0),
          line('l1', 's1', 's2'), arc('a1', 'sc1', 's2', 's3'), line('l2', 's3', 's4'), arc('a2', 'sc2', 's4', 's1'),
          tangent('t1', 'l1', 'a1'), tangent('t2', 'l2', 'a1'), tangent('t3', 'l2', 'a2'), tangent('t4', 'l1', 'a2'),
          constrain('S', 'h1', { type: 'horizontal', line: 'l1' }),
          constrain('S', 'fc', { type: 'coincident', a: 'sc2', b: 'origin' }),
        ),
      ),
    curve: 'l1',
    steps: [3, 0.2, 4.5, 1],
  },
  'rectangle with two round corners': {
    build: (engine) => {
      run(engine, rectangle('S', 'r', 0, 0, 60, 40));
      fillet(engine, ['r2', 'r3'], 6);
    },
    curve: 'ra',
    steps: [3, 0.2, 5, 1],
  },
  'arc with its chord': {
    build: (engine) => {
      const [p, q] = [-Math.PI / 6, (7 * Math.PI) / 6];
      run(engine, batch(point('ac', 0, 0), point('ae', 20 * Math.cos(p), 20 * Math.sin(p)), point('as', 20 * Math.cos(q), 20 * Math.sin(q)), arc('aa', 'ac', 'ae', 'as'), line('al', 'as', 'ae'), constrain('S', 'ah', { type: 'horizontal', line: 'al' }), constrain('S', 'af', { type: 'coincident', a: 'ac', b: 'origin' })));
    },
    curve: 'al',
    steps: [3, 0.2, 3.5, 1],
  },
  circle: { build: (engine) => run(engine, circle('S', 'ci', 0, 0, 8)), curve: 'ci', steps: [3, 0.05, 5, 1] },
  'rectangle with a concave arc': {
    build: (engine) =>
      run(
        engine,
        batch(
          point('q1', 0, 0), point('q2', 60, 0), point('q3', 60, 40), point('q4', 0, 40), point('qc', 80, 20),
          line('qa', 'q1', 'q2'), arc('qb', 'qc', 'q3', 'q2'), line('qc2', 'q3', 'q4'), line('qd', 'q4', 'q1'),
          constrain('S', 'qh1', { type: 'horizontal', line: 'qa' }), constrain('S', 'qh2', { type: 'horizontal', line: 'qc2' }), constrain('S', 'qv', { type: 'vertical', line: 'qd' }),
          constrain('S', 'qf', { type: 'coincident', a: 'q1', b: 'origin' }),
        ),
      ),
    curve: 'qa',
    steps: [3, 0.2, 4, 1],
  },
};

// The distance of every curve of the copy from its source as solved: of both ends of a line from
// the infinite line of its source; of a round curve the difference of the radii, signed (positive:
// the copy has the larger radius). The centres must be one point.
function gaps(engine: Engine, made: Made): number[] {
  const s = sketchOf(engine);
  const result = solved(engine);
  const radius = (id: Id): number => {
    const c = s.curves[id];
    if (c.type === 'circle') return result.radii[id];
    if (c.type === 'arc') return Math.hypot(at(engine, c.start)[0] - at(engine, c.center)[0], at(engine, c.start)[1] - at(engine, c.center)[1]);
    throw new Error('not round');
  };
  return made.ids.sources.flatMap((source, i) => {
    const [was, now] = [s.curves[source], s.curves[made.ids.curves[i]]];
    if (was.type === 'line' && now.type === 'line') {
      const [a, b] = [at(engine, was.a), at(engine, was.b)];
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const off = (p: Vec): number => Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / length;
      return [off(at(engine, now.a)), off(at(engine, now.b))];
    }
    if ((was.type === 'arc' || was.type === 'circle') && (now.type === 'arc' || now.type === 'circle')) {
      expect(now.center).toBe(was.center);
      return [radius(made.ids.curves[i]) - radius(source)];
    }
    throw new Error(`${source} and its copy are of different kinds`);
  });
}

// The signed area of the outer polygon of a region of the result.
function areaOf(engine: Engine, loop: Id[]): number | undefined {
  const key = [...loop].sort().join(',');
  const region = solved(engine).regions.find((r) => r.ref.outerLoop.join(',') === key);
  if (!region) return undefined;
  const xy = region.loops[0];
  let sum = 0;
  for (let i = 0, n = xy.length / 2; i < n; i++) sum += xy[2 * i] * xy[2 * ((i + 1) % n) + 1] - xy[2 * ((i + 1) % n)] * xy[2 * i + 1];
  return sum / 2;
}


// The constraints of one copy by type, as the table of the design counts them.
const TABLE: Record<string, { points: number; helpers: number; distances: Record<string, number>; constraints: Record<string, number> }> = {
  rectangle: { points: 4, helpers: 0, distances: { distanceLineLine: 4 }, constraints: {} },
  'rounded rectangle': { points: 8, helpers: 0, distances: { distanceLineLine: 1 }, constraints: { parallel: 2, tangent: 8 } },
  slot: { points: 4, helpers: 0, distances: { distanceLineLine: 1 }, constraints: { tangent: 4 } },
  'rectangle with two round corners': { points: 6, helpers: 0, distances: { distanceLineLine: 2 }, constraints: { parallel: 2, tangent: 4 } },
  'arc with its chord': { points: 2, helpers: 2, distances: { distanceLineLine: 1, horizontalDistance: 1 }, constraints: { pointOnCurve: 2, horizontalPoints: 2 } },
  circle: { points: 0, helpers: 2, distances: { horizontalDistance: 1 }, constraints: { pointOnCurve: 2, horizontalPoints: 2 } },
  'rectangle with a concave arc': { points: 4, helpers: 2, distances: { distanceLineLine: 3, horizontalDistance: 1 }, constraints: { pointOnCurve: 2, horizontalPoints: 2 } },
};
const typesOf = (engine: Engine, ids: Id[]): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const id of ids) {
    const type = sketchOf(engine).constraints[id].type;
    out[type] = (out[type] ?? 0) + 1;
  }
  return out;
};
// The state of the sketch after a step: what the solver and the diagnosis say, and whether every
// curve of the copy is at the distance from its source.
function measured(engine: Engine, made: Made, value: number) {
  const result = solved(engine);
  const diagnosis = engine.diagnoseSketch('S');
  return { conflicting: result.conflicting, freedom: result.degreesOfFreedom, redundant: diagnosis.redundant, removable: diagnosis.removable, valid: result.valid, atDistance: gaps(engine, made).every((x) => Math.abs(Math.abs(x) - value) < 1e-6) };
}

describe('the scheme on the shapes of the design, both sides', () => {
  for (const [name, shape] of Object.entries(SHAPES)) {
    for (const side of ['outside', 'inside'] as const) {
      it(`${name}, ${side}: no freedom added or taken, nothing redundant, the copy at the distance through the steps of the parameter`, () => {
        const engine = sketched();
        shape.build(engine);
        const freedom = solved(engine).degreesOfFreedom;
        const made = offset(engine, { curve: shape.curve, distance: 'w', side });
        expect({ points: made.ids.points.length, helpers: made.ids.helpers.length, distances: typesOf(engine, made.ids.distances), constraints: typesOf(engine, made.ids.constraints) }).toEqual(TABLE[name]);
        expect(made.ids.curves).toHaveLength(made.ids.sources.length);
        expect(made.ids.unheld).toEqual([]);
        expect(made.ids.ring).toEqual(side === 'outside' ? made.ids.curves : made.ids.sources);
        for (const value of [1, ...shape.steps]) {
          run(engine, { type: 'setParameter', name: 'w', expr: String(value) });
          expect(measured(engine, made, value)).toEqual({ conflicting: [], freedom, redundant: [], removable: [], valid: true, atDistance: true });
          expect(solved(engine).redundant.filter((id) => [...made.ids.distances, ...made.ids.constraints].includes(id))).toEqual([]);
          // the side: the ring is the region with the larger outer loop
          const inner = areaOf(engine, side === 'outside' ? made.ids.sources : made.ids.curves) as number;
          expect(areaOf(engine, made.ids.ring)).toBeGreaterThan(inner);
        }
      });
    }
  }

  it('the copy follows a dimension of its source', () => {
    const engine = sketched();
    SHAPES.rectangle.build(engine);
    const made = offset(engine, { curve: 'ra', distance: 2, side: 'outside' });
    run(engine, { type: 'setField', feature: 'S', path: 'constraints/rw/value', value: 65 });
    expect(measured(engine, made, 2)).toMatchObject({ conflicting: [], freedom: 0, valid: true, atDistance: true });
    expect(at(engine, made.ids.points[1])).toEqual([expect.closeTo(67, 9), expect.closeTo(-2, 9)]);
    const round = sketched();
    SHAPES.circle.build(round);
    const ring = offset(round, { curve: 'ci', distance: 2, side: 'inside' });
    run(round, { type: 'setField', feature: 'S', path: 'constraints/cir/value', value: 12 });
    expect(solved(round).radii[ring.ids.curves[0]]).toBeCloseTo(10, 9);
  });

  it('a joint of a line and an arc at 6°, sharp, holds through the steps of the distance', () => {
    // two lines 10 apart closed on the right by a cap arc 6° off tangent at both ends, and by a line
    const engine = sketched();
    const theta = (6 * Math.PI) / 180;
    const [cx, r] = [-5 * Math.tan(theta), 5 / Math.cos(theta)];
    run(engine, batch(point('k1', -20, -5), point('k2', 0, -5), point('k3', 0, 5), point('k4', -20, 5), point('kc', cx, 0),
      line('kl1', 'k1', 'k2'), arc('ka', 'kc', 'k2', 'k3'), line('kl2', 'k3', 'k4'), line('kl3', 'k4', 'k1')));
    expect(Math.hypot(at(engine, 'k2')[0] - cx, at(engine, 'k2')[1])).toBeCloseTo(r, 9);
    const made = offset(engine, { curve: 'kl1', distance: 'w', side: 'inside' });
    for (const value of [0.5, 2.5, 1, 2, 0.5]) {
      run(engine, { type: 'setParameter', name: 'w', expr: String(value) });
      expect(measured(engine, made, value)).toMatchObject({ conflicting: [], valid: true, atDistance: true, redundant: [] });
      // the corners of the cap stay on their branch: right of the centre (the other crossing of the
      // line and the circle lies left of it)
      const i = made.ids.sources.indexOf('ka');
      for (const corner of [made.ids.points[i], made.ids.points[(i + 1) % made.ids.points.length]]) expect(at(engine, corner)[0]).toBeGreaterThan(cx);
    }
  });
});

describe('the measured limits (pinned as they are)', () => {
  const step = (engine: Engine, value: number): void => void run(engine, { type: 'setParameter', name: 'w', expr: String(value) });
  const copyOf = (name: string, curve: Id, side: 'outside' | 'inside', distance: number | string = 'w'): { engine: Engine; made: Made } => {
    const engine = sketched();
    SHAPES[name].build(engine);
    return { engine, made: offset(engine, { curve, distance, side }) };
  };
  const short = (engine: Engine, made: Made, value: number) => {
    const m = measured(engine, made, value);
    return { conflict: m.conflicting.length > 0, valid: m.valid, atDistance: m.atDistance };
  };

  it('a distance that no longer fits: a conflict, an invalid profile, or a rectangle turned inside out; a value that fits recovers each', () => {
    const rounded = copyOf('rounded rectangle', 'ra', 'inside');
    step(rounded.engine, 6);
    expect(solved(rounded.engine).conflicting.length).toBeGreaterThan(0);
    step(rounded.engine, 7);
    expect(solved(rounded.engine)).toMatchObject({ conflicting: [], valid: false, regions: [] });
    step(rounded.engine, 1);
    expect(short(rounded.engine, rounded.made, 1)).toEqual({ conflict: false, valid: true, atDistance: true });
    const plain = copyOf('rectangle', 'ra', 'inside');
    step(plain.engine, 20);
    expect(solved(plain.engine).conflicting.length).toBeGreaterThan(0);
    // 25 is more than half the height of 40: the copy turns inside out, with a valid profile
    step(plain.engine, 25);
    expect(short(plain.engine, plain.made, 25)).toEqual({ conflict: false, valid: true, atDistance: true });
    expect(at(plain.engine, plain.made.ids.points[0])).toEqual([expect.closeTo(25, 6), expect.closeTo(25, 6)]);
    step(plain.engine, 1);
    expect(at(plain.engine, plain.made.ids.points[0])).toEqual([expect.closeTo(1, 6), expect.closeTo(1, 6)]);
    // a circle lowered under its inside copy folds the copy through the centre
    const circle = copyOf('circle', 'ci', 'inside', 1);
    run(circle.engine, { type: 'setField', feature: 'S', path: 'constraints/cir/value', value: 0.8 });
    expect(solved(circle.engine).radii[circle.made.ids.curves[0]]).toBeCloseTo(0.2, 9);
    run(circle.engine, { type: 'setField', feature: 'S', path: 'constraints/cir/value', value: 8 });
    expect(solved(circle.engine).radii[circle.made.ids.curves[0]]).toBeCloseTo(7, 9);
  });

  it('the gauge is signed: a circle through 0 and back keeps its side', () => {
    for (const side of ['outside', 'inside'] as const) {
      const { engine, made } = copyOf('circle', 'ci', side);
      for (const value of [0.05, 5, 0, 3, 0, 1]) {
        step(engine, value);
        expect(solved(engine).conflicting).toEqual([]);
        expect(engine.diagnoseSketch('S').redundant).toEqual([]);
        expect(solved(engine).valid).toBe(value > 0); // at 0 the copy lies on its source
        expect(solved(engine).radii[made.ids.curves[0]]).toBeCloseTo(8 + (side === 'outside' ? value : -value), 9);
      }
    }
  });

  it('a line held by distanceLineLine can come back on the other side after 0, or after a large reduction in one step; undo recovers it', () => {
    // through 0: the rectangle and the rectangle with a concave arc lose a side outside
    for (const [name, curve] of [['rectangle', 'ra'], ['rectangle with a concave arc', 'qa']] as const) {
      const { engine, made } = copyOf(name, curve, 'outside');
      step(engine, 0);
      expect(solved(engine).valid).toBe(false);
      step(engine, 3);
      expect(short(engine, made, 3)).toEqual({ conflict: false, valid: false, atDistance: true });
    }
    // a large reduction in one step: the rectangle loses two lines from 19 to 0.05, from 19 to 1 and
    // from 5 to 0.01, and held from 19 to 5 and from 10 to 0.001
    const lost = (from: number, to: number): boolean => {
      const { engine, made } = copyOf('rectangle', 'ra', 'outside');
      step(engine, from);
      step(engine, to);
      return !short(engine, made, to).valid;
    };
    expect([lost(19, 0.05), lost(19, 1), lost(5, 0.01), lost(19, 5), lost(10, 0.001)]).toEqual([true, true, true, false, false]);
    // the rounded rectangle, with one distance and its tangencies, held every reduction tried
    const rounded = copyOf('rounded rectangle', 'ra', 'outside');
    for (const [from, to] of [[19, 0.05], [10, 0.001], [5, 0.01]]) {
      step(rounded.engine, from);
      step(rounded.engine, to);
      expect(short(rounded.engine, rounded.made, to)).toEqual({ conflict: false, valid: true, atDistance: true });
    }
    // a larger value afterwards does not bring the side back; undo does
    const { engine, made } = copyOf('rectangle', 'ra', 'outside');
    step(engine, 19);
    step(engine, 1);
    step(engine, 3);
    expect(short(engine, made, 3).valid).toBe(false);
    engine.undo();
    engine.undo();
    expect(short(engine, made, 19)).toEqual({ conflict: false, valid: true, atDistance: true });
  });

  it('a source line moved past its copy in one step can leave the copy line on the other side', () => {
    const moved = (width: number, shape = 'rectangle'): boolean => {
      const { engine, made } = copyOf(shape, 'ra', 'outside', 2);
      run(engine, { type: 'setField', feature: 'S', path: 'constraints/rw/value', value: width });
      return short(engine, made, 2).valid;
    };
    // 60 to 65 under a copy at 2 holds, 60 to 70 does not; the rounded rectangle holds both
    expect([moved(65), moved(70), moved(65, 'rounded rectangle'), moved(70, 'rounded rectangle')]).toEqual([true, false, true, true]);
  });

  it('an unheld tangent joint: when the source stops being tangent, the copy stays tangent and leaves the distance', () => {
    const engine = sketched();
    const fix = (p: Id, x: number, y: number): Command => constrain('S', `f${p}`, { type: 'fixed', point: p, x, y });
    run(engine, batch(
      point('s1', -10, -5), point('s2', 10, -5), point('s3', 10, 5), point('s4', -10, 5), point('sc1', 10, 0), point('sc2', -10, 0),
      line('l1', 's1', 's2'), arc('a1', 'sc1', 's2', 's3'), line('l2', 's3', 's4'), arc('a2', 'sc2', 's4', 's1'),
      fix('s1', -10, -5), fix('s2', 10, -5), fix('s3', 10, 5), fix('s4', -10, 5), fix('sc1', 10, 0), fix('sc2', -10, 0),
    ));
    const made = offset(engine, { curve: 'l1', distance: 2, side: 'outside' });
    expect(made.ids.unheld).toEqual(['s1', 's2', 's3', 's4']);
    expect(solved(engine).degreesOfFreedom).toBe(0);
    const gapOfArc = (): number => {
      const c = at(engine, 'sc1');
      const start = (sketchOf(engine).curves[made.ids.curves[1]] as { start: Id }).start;
      return Math.hypot(at(engine, start)[0] - c[0], at(engine, start)[1] - c[1]) - Math.hypot(at(engine, 's2')[0] - c[0], at(engine, 's2')[1] - c[1]);
    };
    for (const [x, gap] of [[11, 1.901], [13, 1.169]]) {
      run(engine, { type: 'setField', feature: 'S', path: 'constraints/fsc1/x', value: x });
      expect(solved(engine)).toMatchObject({ conflicting: [], degreesOfFreedom: 0, valid: true });
      expect(gapOfArc()).toBeCloseTo(gap, 3);
    }
  });
});

describe('the features over the region the copy lies in keep their bodies', () => {
  const bodyOf = (engine: Engine, id: Id): { volume: number; faces: number } => {
    const body = engine.getState().evaluation.bodies[id];
    return { volume: volume(body.solid), faces: body.faces.length };
  };
  const plate = (more: Partial<ReturnType<typeof extrude>> = {}): Engine => {
    const engine = sketched();
    run(engine, rectangle('S', 'r', 0, 0, 60, 40), { type: 'addFeature', feature: { ...extrude('E', 'S', [rectLoop('r')], 10), ...more } });
    return engine;
  };

  it('a plate keeps its volume under an inside copy; without the patch it would be a frame', () => {
    const engine = plate();
    expect(bodyOf(engine, 'E').volume).toBeCloseTo(24000, 6);
    const made = offsetIn(engine, { curve: 'ra', distance: 2, side: 'inside' }) as Made;
    expect(made.ids.patched).toEqual(['E']);
    const unpatched = made.commands.filter((command) => command.type !== 'updateFeature');
    const frame = plate();
    run(frame, batch(...unpatched));
    expect(bodyOf(frame, 'E').volume).toBeCloseTo(3840, 6);
    run(engine, batch(...made.commands));
    expect(bodyOf(engine, 'E').volume).toBeCloseTo(24000, 6);
    const regions = (engine.getState().document.features.find((f) => f.id === 'E') as ReturnType<typeof extrude>).profile;
    expect(regions).toMatchObject({ regions: [{ outerLoop: rectLoop('r') }, { outerLoop: [...made.ids.curves].sort() }] });
    // the ring between the two is a region of its own
    expect(solved(engine).regions.map((r) => r.ref.outerLoop.join(','))).toContain([...made.ids.ring].sort().join(','));
    // removed again, the copy leaves the feature without its profile until its region goes too
    run(engine, batch(...made.ids.curves.map((id): Command => ({ type: 'removeEntity', sketch: 'S', id }))));
    expect(status(engine.getState()).E).toBe('error:noProfile');
    run(engine, { type: 'updateFeature', id: 'E', patch: { profile: { regions: [{ outerLoop: rectLoop('r') }] } } as never });
    expect(bodyOf(engine, 'E').volume).toBeCloseTo(24000, 6);
  });

  it('a plate with a profile offset and a taper keeps its body; without the patch it is an error', () => {
    const tapered = { profile: { type: 'regions' as const, sketch: 'S', regions: [{ outerLoop: [...rectLoop('r')].sort() }], offset: -1 }, extent: { type: 'distance' as const, start: 0, distance: 10, taper: 0.1 } };
    const engine = plate(tapered);
    const before = bodyOf(engine, 'E');
    const made = offsetIn(engine, { curve: 'ra', distance: 2, side: 'inside' }) as Made;
    const unpatched = plate(tapered);
    run(unpatched, batch(...made.commands.filter((command) => command.type !== 'updateFeature')));
    expect(status(unpatched.getState()).E).toBe('error:invalidProfile');
    run(engine, batch(...made.commands));
    expect(status(engine.getState()).E).toBe('ok');
    expect(bodyOf(engine, 'E').faces).toBe(before.faces);
    expect(bodyOf(engine, 'E').volume).toBeCloseTo(before.volume, 6);
  });

  it('the copy of a hole: inside it patches what reads the hole, outside what reads the plate around it', () => {
    for (const side of ['inside', 'outside'] as const) {
      const engine = sketched();
      run(engine, rectangle('S', 'r', 0, 0, 60, 40), circle('S', 'ci', 30, 20, 5), addExtrude('E', 'S', [rectLoop('r')], 10), addExtrude('P', 'S', [['ci']], 10));
      const before = { E: bodyOf(engine, 'E').volume, P: bodyOf(engine, 'P').volume };
      const regionsOf = (id: Id) => (engine.getState().document.features.find((f) => f.id === id) as ReturnType<typeof extrude>).profile;
      const plateRegions = regionsOf('E');
      const made = offset(engine, { curve: 'ci', distance: 1, side });
      expect(made.ids.patched).toEqual(side === 'inside' ? ['P'] : ['E']);
      if (side === 'inside') expect(regionsOf('E')).toEqual(plateRegions);
      expect({ E: bodyOf(engine, 'E').volume, P: bodyOf(engine, 'P').volume }).toEqual({ E: expect.closeTo(before.E, 6), P: expect.closeTo(before.P, 6) });
    }
  });

  it('a copy outside the outermost outline patches nothing', () => {
    const engine = plate();
    const made = offset(engine, { curve: 'rb', distance: 2, side: 'outside' });
    expect(made.ids.patched).toEqual([]);
    expect(bodyOf(engine, 'E').volume).toBeCloseTo(24000, 6);
  });

  it('one batch is one step of undo, with the patches', () => {
    const engine = plate();
    const document = engine.getState().document;
    offset(engine, { curve: 'ra', distance: 2, side: 'inside' });
    engine.undo();
    expect(engine.getState().document).toBe(document);
  });
});

// Scenario 18 (docs/requirements.md): a tray whose wall is the ring between an outline and its
// inside copy, with the thickness of the wall a parameter.
describe('scenario 18: a tray with its wall as the ring of an offset', () => {
  it('a floor under the whole outline, the wall on it as the ring; the wall follows the parameter', () => {
    const engine = newEngine();
    run(engine, { type: 'setParameter', name: 'wall', expr: '2' }, addSketch('S', XY), rectangle('S', 'r', 0, 0, 80, 50));
    fillet(engine, ['r1', 'r2', 'r3', 'r4'], 8);
    const made = offset(engine, { curve: 'ra', distance: 'wall', side: 'inside' });
    expect(made.ids.patched).toEqual([]);
    expect(made.ids.distances).toHaveLength(1);
    const outer = [...made.ids.sources].sort();
    const inner = [...made.ids.curves].sort();
    // the floor reads both regions, so it is the whole outline; the wall is the ring, standing on it
    run(engine, addExtrude('floor', 'S', [outer, inner], 2), { type: 'addFeature', feature: { ...extrude('wall', 'S', [made.ids.ring], 20, 'add', 'floor'), extent: { type: 'distance', start: 2, distance: 18 } } });
    const rounded = (w: number, h: number, r: number): number => w * h - (4 - Math.PI) * r * r;
    for (const wall of [2, 3.5, 1.2]) {
      run(engine, { type: 'setParameter', name: 'wall', expr: String(wall) });
      expect(status(engine.getState())).toEqual({ S: 'ok', floor: 'ok', wall: 'ok' });
      const expected = rounded(80, 50, 8) * 2 + (rounded(80, 50, 8) - rounded(80 - 2 * wall, 50 - 2 * wall, 8 - wall)) * 18;
      expect(volume(engine.getState().evaluation.bodies.floor.solid) / expected).toBeCloseTo(1, 2);
      expect(engine.diagnoseSketch('S').redundant).toEqual([]);
    }
    // the outline grows: the wall goes with it
    run(engine, { type: 'setField', feature: 'S', path: 'constraints/rw/value', value: 84 });
    const expected = rounded(84, 50, 8) * 2 + (rounded(84, 50, 8) - rounded(84 - 2.4, 50 - 2.4, 6.8)) * 18;
    expect(volume(engine.getState().evaluation.bodies.floor.solid) / expected).toBeCloseTo(1, 2);
  });
});
