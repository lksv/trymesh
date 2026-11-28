// The sketch tool `offset` (D81) against the real solver: the hold of the copy (every curve held by
// its own source with oriented constraints, docs/gridfinity/m6-sketch-offset-tool.md as revised
// after the review of the implementation) on every shape of the design's table of counts, on both
// sides; the distance through 0 and past the fit; the limits of cases 24 and 27 pinned; the patch of
// the features that read the region the copy lies in; scenario 18. The sweep of large steps is
// sketch-offset-sweep.test.ts.
import { describe, expect, it } from 'vitest';
import { type Command, type Engine, type Id } from '@trymesh/engine';
import { XY, addExtrude, addSketch, batch, circle, constrain, extrude, newEngine, rectLoop, rectangle, run, status, volume } from './kit';
import { type Made, SHAPES, at, drawn, offset, offsetIn, parameterCommands, shapeEngine, sketchOf, solved } from './offset-kit';
import { copyCheck } from './offset-sweep';

const typesOf = (engine: Engine, ids: Id[]): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const id of ids) {
    const type = sketchOf(engine).constraints[id].type;
    out[type] = (out[type] ?? 0) + 1;
  }
  return out;
};
const step = (engine: Engine, params: Record<string, number>): void => void run(engine, batch(...parameterCommands(params)));
const stands = (engine: Engine): boolean => engine.getState().evaluation.features.S.status === 'ok' && solved(engine).valid;

// The design's table of counts: the helpers (construction lines and points) and the constraints of
// one copy by type, the distances among them.
const TABLE: Record<string, { helpers: number; constraints: Record<string, number> }> = {
  rectangle: { helpers: 0, constraints: { angle: 4, verticalDistance: 2, horizontalDistance: 2 } },
  L: { helpers: 0, constraints: { angle: 6, verticalDistance: 3, horizontalDistance: 3 } },
  'rounded rectangle': { helpers: 4, constraints: { parallel: 4, verticalDistance: 2, horizontalDistance: 2, verticalPoints: 6, horizontalPoints: 6 } },
  'two round corners': { helpers: 2, constraints: { angle: 3, parallel: 1, verticalDistance: 2, horizontalDistance: 2, verticalPoints: 3, horizontalPoints: 3 } },
  hexagon: { helpers: 12, constraints: { angle: 12, pointOnCurve: 6, distance: 6 } },
  triangle: { helpers: 4, constraints: { angle: 5, pointOnCurve: 2, distance: 2, verticalDistance: 1 } },
  slot: { helpers: 6, constraints: { parallel: 2, angle: 4, distance: 2, pointOnCurve: 2 } },
  'triangle with round corners': { helpers: 7, constraints: { parallel: 3, angle: 4, distance: 2, pointOnCurve: 2, verticalDistance: 1, verticalPoints: 3 } },
  circle: { helpers: 4, constraints: { pointOnCurve: 2, angle: 2, horizontalDistance: 1 } },
};

describe('the hold on the shapes of the table of counts, both sides', () => {
  for (const [name, expected] of Object.entries(TABLE)) {
    for (const side of ['outside', 'inside'] as const) {
      it(`${name}, ${side}: no freedom added or taken, nothing redundant, the copy right through the steps of the distance and of the outline`, () => {
        const engine = shapeEngine(name, 1);
        const freedom = solved(engine).degreesOfFreedom;
        const made = offset(engine, { curve: SHAPES[name].curve, distance: 'd', side });
        expect({ helpers: made.ids.helpers.length, constraints: typesOf(engine, [...made.ids.distances, ...made.ids.constraints]) }).toEqual(expected);
        expect(made.ids.distances).toHaveLength(made.ids.sources.filter((id) => sketchOf(engine).curves[id].type !== 'arc').length);
        expect(made.ids.unheld).toEqual([]);
        expect(made.ids.ring).toEqual(side === 'outside' ? made.ids.curves : made.ids.sources);
        const base = copyCheck(engine, made, 1);
        expect(base.right).toBe(true);
        // a slot of radius 5 and a triangle with corners of 4 cannot take an inside copy at 5
        const round = name === 'slot' || name === 'triangle with round corners';
        for (const d of side === 'inside' && round ? [0.2, 3, 1] : [0.2, 3, 5, 1]) {
          step(engine, { d });
          const diagnosis = engine.diagnoseSketch('S');
          expect({ conflicting: solved(engine).conflicting, freedom: solved(engine).degreesOfFreedom, redundant: diagnosis.redundant, removable: diagnosis.removable, valid: solved(engine).valid, right: copyCheck(engine, made, d, base.signs).right }).toEqual({ conflicting: [], freedom, redundant: [], removable: [], valid: true, right: true });
        }
        // the first step of the outline the sweep takes
        step(engine, SHAPES[name].steps[0]);
        expect(stands(engine)).toBe(true);
        expect(copyCheck(engine, made, 1, base.signs).right).toBe(true);
      });
    }
  }

  it('the same constraints from every curve of an outline', () => {
    const set = (curve: Id): string[] => {
      const engine = shapeEngine('two round corners', 1);
      const made = offset(engine, { curve, distance: 1 });
      return [...made.ids.distances, ...made.ids.constraints].map((id) => sketchOf(engine).constraints[id].type).sort();
    };
    const curves = Object.keys(sketchOf(shapeEngine('two round corners', 1)).curves);
    const first = set(curves[0]);
    for (const curve of curves.slice(1)) expect(set(curve)).toEqual(first);
  });
});

describe('the distance through 0 and past the fit', () => {
  it('case 22: at 0 the sketch says so; every value above it afterwards is right again, on the side of before', () => {
    for (const name of ['rectangle', 'rounded rectangle', 'two round corners', 'L', 'hexagon', 'triangle', 'triangle with round corners', 'tilted slot', 'quad of tilted lines', 'circle']) {
      for (const side of ['outside', 'inside'] as const) {
        const engine = shapeEngine(name, 1);
        const made = offset(engine, { curve: SHAPES[name].curve, distance: 'd', side });
        const base = copyCheck(engine, made, 1);
        for (const d of [0, 3, 0, 1, 0.001, 2]) {
          step(engine, { d });
          if (d === 0) expect(stands(engine), `${name}, ${side} at 0`).toBe(false);
          else expect({ stands: stands(engine), right: copyCheck(engine, made, d, base.signs).right }, `${name}, ${side} at ${d}`).toEqual({ stands: true, right: true });
        }
      }
    }
  });

  it('case 22, the slot: a second value of 0 is solved with its construction lines of no length, and the values after it are conflicts until undo', () => {
    for (const side of ['outside', 'inside'] as const) {
      const engine = shapeEngine('slot', 1);
      const made = offset(engine, { curve: 'sl1', distance: 'd', side });
      const base = copyCheck(engine, made, 1);
      const outcomes: string[] = [];
      for (const d of [0, 3, 0, 1]) {
        step(engine, { d });
        outcomes.push(`${d}: ${engine.getState().evaluation.features.S.status === 'ok' ? '' : 'conflict, '}${solved(engine).valid ? 'valid' : 'invalid'}`);
      }
      expect(outcomes).toEqual(['0: conflict, valid', '3: valid', '0: invalid', '1: conflict, invalid']);
      engine.undo();
      engine.undo();
      expect({ stands: stands(engine), right: copyCheck(engine, made, 3, base.signs).right }).toEqual({ stands: true, right: true });
    }
  });

  it('case 21: a distance past the fit is a conflict or an invalid profile, never a copy turned inside out; a value that fits recovers it', () => {
    const cases: [string, number][] = [['rectangle', 25], ['rectangle', 50], ['L', 10], ['hexagon', 25], ['hexagon', 50], ['circle', 10], ['circle', 20], ['rounded rectangle', 7]];
    for (const [name, d] of cases) {
      const engine = shapeEngine(name, 1);
      const made = offset(engine, { curve: SHAPES[name].curve, distance: 'd', side: 'inside' });
      const base = copyCheck(engine, made, 1);
      step(engine, { d });
      expect(stands(engine), `${name} inside at ${d}`).toBe(false);
      step(engine, { d: 1 });
      expect({ stands: stands(engine), right: copyCheck(engine, made, 1, base.signs).right }, `${name} back at 1`).toEqual({ stands: true, right: true });
    }
  });
});

describe('the limits pinned as they are', () => {
  it('case 24: the hold of a side to its axis removed later, the side turned by 0.3 rad: the copy keeps its direction, at 1.32 in place of 2', () => {
    const engine = shapeEngine('rectangle', 2);
    const made = offset(engine, { curve: 'ra', distance: 'd', side: 'outside' });
    run(engine, { type: 'removeConstraint', sketch: 'S', id: 'rh1' }, constrain('S', 'tilt', { type: 'angle', a: 'origin/x', b: 'ra', value: 0.3, driving: true }));
    expect(solved(engine)).toMatchObject({ conflicting: [], valid: true, degreesOfFreedom: 0 });
    const [ra, copy] = [sketchOf(engine).curves.ra, sketchOf(engine).curves[made.ids.curves[0]]] as { a: Id; b: Id }[];
    const [a, b] = [at(engine, ra.a), at(engine, ra.b)];
    const off = (p: [number, number]): number => ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / Math.hypot(b[0] - a[0], b[1] - a[1]);
    expect([off(at(engine, copy.a)), off(at(engine, copy.b))]).toEqual([expect.closeTo(-1.3196, 4), expect.closeTo(-1.3196, 4)]);
  });

  it('case 27: an unheld joint whose source stops being tangent: the lines of the copy stay at the distance, its arc stays on its own centre', () => {
    const engine = newEngine();
    const P = (id: Id, x: number, y: number): Command => ({ type: 'addPoint', sketch: 'S', id, x, y });
    const fix = (p: Id, x: number, y: number): Command => constrain('S', `f${p}`, { type: 'fixed', point: p, x, y });
    run(engine, addSketch('S', XY), batch(
      P('s1', -10, -5), P('s2', 10, -5), P('s3', 10, 5), P('s4', -10, 5), P('sc1', 10, 0), P('sc2', -10, 0),
      { type: 'addCurve', sketch: 'S', id: 'l1', curve: { type: 'line', a: 's1', b: 's2' } }, { type: 'addCurve', sketch: 'S', id: 'a1', curve: { type: 'arc', center: 'sc1', start: 's2', end: 's3' } },
      { type: 'addCurve', sketch: 'S', id: 'l2', curve: { type: 'line', a: 's3', b: 's4' } }, { type: 'addCurve', sketch: 'S', id: 'a2', curve: { type: 'arc', center: 'sc2', start: 's4', end: 's1' } },
      fix('s1', -10, -5), fix('s2', 10, -5), fix('s3', 10, 5), fix('s4', -10, 5), fix('sc1', 10, 0), fix('sc2', -10, 0),
    ));
    const made = offset(engine, { curve: 'l1', distance: 2, side: 'outside' });
    expect(made.ids.unheld).toEqual(['s1', 's2', 's3', 's4']);
    expect(solved(engine).degreesOfFreedom).toBe(0);
    expect(engine.diagnoseSketch('S').redundant).toEqual([]);
    const arc = sketchOf(engine).curves[made.ids.curves[1]] as { center: Id; start: Id; end: Id };
    // the centre of the source arc moved by 1: valid, the copy's arc still on (10, 0) with radius 7
    run(engine, { type: 'setField', feature: 'S', path: 'constraints/fsc1/x', value: 11 });
    expect(solved(engine)).toMatchObject({ conflicting: [], valid: true, degreesOfFreedom: 0 });
    expect(at(engine, arc.center)).toEqual([expect.closeTo(10, 9), expect.closeTo(0, 9)]);
    expect([at(engine, arc.start), at(engine, arc.end)]).toEqual([[expect.closeTo(10, 9), expect.closeTo(-7, 9)], [expect.closeTo(10, 9), expect.closeTo(7, 9)]]);
    // by 3: the source arc reaches the copy, an invalid profile
    run(engine, { type: 'setField', feature: 'S', path: 'constraints/fsc1/x', value: 13 });
    expect(solved(engine)).toMatchObject({ conflicting: [], valid: false });
  });
});

// An engine with an empty sketch `S`.
const sketched = (): Engine => {
  const engine = newEngine();
  run(engine, addSketch('S', XY));
  return engine;
};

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

  it('case 26: a copy is removed in one batch, its helpers after its curves and its region taken off the patched features', () => {
    const engine = sketched();
    run(engine, rectangle('S', 'r', 0, 0, 60, 40));
    drawn(engine, 'fillet', { corners: ['r1', 'r2', 'r3', 'r4'], radius: 6 }, 'f');
    const outline = Object.keys(sketchOf(engine).curves).sort();
    run(engine, addExtrude('E', 'S', [outline], 10));
    const document = sketchOf(engine);
    const before = bodyOf(engine, 'E').volume;
    const made = offset(engine, { curve: 'ra', distance: 2, side: 'inside' });
    expect(made.ids.patched).toEqual(['E']);
    expect(made.ids.helpers).toHaveLength(4); // the centres of the arcs of the copy
    run(engine, batch(
      ...[...made.ids.curves, ...made.ids.helpers, ...made.ids.points].map((id): Command => ({ type: 'removeEntity', sketch: 'S', id })),
      { type: 'updateFeature', id: 'E', patch: { profile: { regions: [{ outerLoop: outline }] } } } as Command,
    ));
    expect({ points: Object.keys(sketchOf(engine).points).sort(), curves: sketchOf(engine).curves, constraints: sketchOf(engine).constraints }).toEqual({ points: Object.keys(document.points).sort(), curves: document.curves, constraints: document.constraints });
    expect(status(engine.getState()).E).toBe('ok');
    expect(bodyOf(engine, 'E').volume).toBeCloseTo(before, 6);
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
    drawn(engine, 'fillet', { corners: ['r1', 'r2', 'r3', 'r4'], radius: 8 }, 'f');
    const made = offset(engine, { curve: 'ra', distance: 'wall', side: 'inside' });
    expect(made.ids.patched).toEqual([]);
    expect(made.ids.distances).toHaveLength(4); // one per line, all `wall`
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
