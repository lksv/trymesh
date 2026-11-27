// The warning `notJoined` (D78) against the real adapters: added material that touches its target
// nowhere, or only along an edge or at a point, judged once at the end of the step of an add, a
// revolve, a pattern of features and a combine `union`; the rows of the tables of
// docs/gridfinity/m5-disconnected-add.md, and the regression of the Gridfinity bin.
import type { Command, Engine, EngineState, Id, Issue } from '@trymesh/engine';
import { describe, expect, it } from 'vitest';
import { batch, box, combine, plane, prism, split } from './combine-kit';
import { XY, addSketch, circle, newEngine, run, status } from './kit';

const XZ = { kind: 'base', plane: 'XZ' } as const;
const warnings = (state: EngineState, id: Id): Issue[] => state.evaluation.features[id].warnings;
const notJoinedOf = (state: EngineState, id: Id): Issue | undefined => warnings(state, id).find((w) => w.code === 'notJoined');
const pieces = (engine: Engine, body: Id, at?: Id): number => {
  const answer = engine.query('body', { body }, at === undefined ? {} : { at });
  if (!answer.ok) throw new Error(answer.error.message);
  return answer.result.pieces;
};
const volumeOf = (state: EngineState, body: Id): number => state.evaluation.bodies[body].volume;
// A plate 40 × 30 × 10 at the origin, the body `P`.
const withPlate = (...commands: Command[]): { engine: Engine; state: EngineState } => {
  const engine = newEngine();
  const state = run(engine, batch(...box('P', 0, 0, 40, 30, 0, 10)), ...commands);
  return { engine, state };
};
// An add of a box to the plate.
const added = (x0: number, y0: number, x1: number, y1: number, from: number, to: number, id = 'B'): Command => batch(...box(id, x0, y0, x1, y1, from, to, 'add', ['P']));
const linear = (id: Id, features: Id[], count: number, spacing: number): Command => ({
  type: 'addFeature',
  feature: { id, name: id, suppressed: false, type: 'pattern', source: { type: 'features', features }, transform: { type: 'linear', direction: { kind: 'base', axis: 'X' }, count, span: { type: 'spacing', spacing } } },
});

describe('an add and its target (D78)', () => {
  it('beside the plate: notJoined with the target in refs, the piece, its volume and where it is', () => {
    const { engine, state } = withPlate(added(50, 0, 60, 10, 0, 10));
    expect(status(state).B).toBe('warning:notJoined');
    const warning = notJoinedOf(state, 'B') as Issue;
    expect(warning.refs).toEqual(['P']);
    expect(warning.message).toMatch(/\(1 piece of 1000 mm³ around \(55, 5, 5\)\)$/);
    expect(pieces(engine, 'P')).toBe(2);
  });

  it.each([
    ['1 mm above the plate', 10, 10, 20, 20, 11, 16, 'warning:notJoined'],
    ['0.002 mm above (outside the band of guarantee 3)', 10, 10, 20, 20, 10.002, 16, 'warning:notJoined'],
    ['0.0001 mm above (inside the band: the kernel joins it)', 10, 10, 20, 20, 10.0001, 16, 'ok'],
    ['touching the plate along one edge', 40, 0, 50, 30, 10, 20, 'warning:notJoined'],
    ['touching the plate at one vertex', 40, 30, 50, 40, 10, 20, 'warning:notJoined'],
    ['touching the plate at a whole face', 40, 0, 50, 30, 0, 10, 'ok'],
    ['around the whole plate, flush at the bottom', -5, -5, 45, 35, 0, 15, 'ok'],
    ['inside the plate', 10, 10, 20, 20, 2, 8, 'warning:noEffect'],
  ] as const)('%s', (_what, x0, y0, x1, y1, from, to, expected) => {
    const { engine, state } = withPlate(added(x0, y0, x1, y1, from, to));
    expect(status(state).B).toBe(expected);
    expect(pieces(engine, 'P')).toBe(expected === 'warning:notJoined' ? 2 : 1);
  });

  it('a block in a closed cavity of the plate: notJoined, rightly; the cavity alone is one piece', () => {
    const { engine, state } = withPlate(batch(...box('C', 10, 10, 30, 20, 3, 7, 'cut', ['P'])));
    expect(status(state).C).toBe('ok');
    expect(pieces(engine, 'P')).toBe(1);
    const after = run(engine, added(12, 12, 18, 18, 4, 6));
    expect(notJoinedOf(after, 'B')?.refs).toEqual(['P']);
    expect(pieces(engine, 'P')).toBe(2);
  });

  it('a block in the air of a pocket, its box inside the box of the body: warned, by the kernel', () => {
    const { state } = withPlate(batch(...box('C', 10, 5, 30, 25, 4, 12, 'cut', ['P'])), added(15, 10, 20, 15, 6, 8));
    expect(status(state).B).toBe('warning:notJoined');
  });

  it('two regions of which one misses: the detail counts the loose one only', () => {
    const engine = newEngine();
    run(engine, batch(...box('P', 0, 0, 40, 30, 0, 10)));
    // one sketch, two squares: one on the plate, one beside it
    const corners = (p: string, x: number): Command[] =>
      [[x, 10], [x + 5, 10], [x + 5, 15], [x, 15]].flatMap(([px, py], i): Command[] => [
        { type: 'addPoint', sketch: 'two', id: `${p}${i}`, x: px, y: py },
        { type: 'addConstraint', sketch: 'two', id: `${p}${i}Fix`, constraint: { type: 'fixed', point: `${p}${i}`, x: px, y: py } },
      ]);
    const lines = (p: string): Command[] => [0, 1, 2, 3].map((i): Command => ({ type: 'addCurve', sketch: 'two', id: `${p}L${i}`, curve: { type: 'line', a: `${p}${i}`, b: `${p}${(i + 1) % 4}` } }));
    const state = run(engine, addSketch('two', { kind: 'base', plane: 'XY' }), batch(...corners('a', 10), ...corners('b', 50), ...lines('a'), ...lines('b')), {
      type: 'addFeature',
      feature: { id: 'B', name: 'B', suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: 'two', regions: [{ outerLoop: ['aL0', 'aL1', 'aL2', 'aL3'] }, { outerLoop: ['bL0', 'bL1', 'bL2', 'bL3'] }] }, extent: { type: 'distance', start: 10, distance: 5 }, operation: 'add', targets: ['P'] },
    });
    expect(notJoinedOf(state, 'B')?.message).toMatch(/\(1 piece of 125 mm³ around \(52\.5, 12\.5, 12\.5\)\)$/);
  });

  it('a second add that bridges: no warning on it, the first keeps its own; pieces 2 at the first and 1 at the end', () => {
    const { engine } = withPlate(added(45, 0, 55, 30, 0, 10));
    const state = run(engine, added(38, 10, 47, 20, 0, 10, 'bridge'));
    expect(status(state)).toMatchObject({ B: 'warning:notJoined', bridge: 'ok' });
    expect([pieces(engine, 'P', 'B'), pieces(engine, 'P')]).toEqual([2, 1]);
  });

  it('a body of two pieces and a tool on one of them: not judged loose (the piece holds faces of the body before)', () => {
    const { engine } = withPlate(added(50, 0, 60, 10, 0, 10));
    const state = run(engine, added(52, 2, 58, 8, 10, 15, 'top'));
    expect(status(state).top).toBe('ok');
    expect(pieces(engine, 'P')).toBe(2);
  });

  it('a revolve that adds a ring apart from the plate: notJoined, the box of the ring holds the plate', () => {
    const { state } = withPlate(
      addSketch('R', XZ),
      batch(
        ...[[55, 0], [60, 0], [60, 10], [55, 10]].map(([x, y], i): Command => ({ type: 'addPoint', sketch: 'R', id: `r${i}`, x, y })),
        ...[0, 1, 2, 3].map((i): Command => ({ type: 'addCurve', sketch: 'R', id: `rl${i}`, curve: { type: 'line', a: `r${i}`, b: `r${(i + 1) % 4}` } })),
      ),
      {
        type: 'addFeature',
        feature: { id: 'ring', name: 'ring', suppressed: false, type: 'revolve', profile: { type: 'regions', sketch: 'R', regions: [{ outerLoop: ['rl0', 'rl1', 'rl2', 'rl3'] }] }, axis: { kind: 'base', axis: 'Z' }, extent: { type: 'full' }, operation: 'add', targets: ['P'] },
      },
    );
    expect(notJoinedOf(state, 'ring')?.refs).toEqual(['P']);
  });
});

describe('a pattern of features (D78): judged once after all copies', () => {
  // a boss 6 × 6 on the plate, its copies 10 apart along X: copy 4 (x 42 to 48) is off the plate
  const boss = (): Command => added(2, 2, 8, 8, 10, 15, 'K');

  it('the copy past the edge is named by { copy, feature, targets }; the count lowered clears it, raised names more', () => {
    const { engine } = withPlate(boss());
    let state = run(engine, linear('row', ['K'], 5, 10));
    expect(status(state).K).toBe('ok');
    expect(notJoinedOf(state, 'row')?.refs).toEqual([{ copy: 4, feature: 'K', targets: ['P'] }]);
    state = run(engine, { type: 'updateFeature', id: 'row', patch: { transform: { count: 4 } } });
    expect(status(state).row).toBe('ok');
    state = run(engine, { type: 'updateFeature', id: 'row', patch: { transform: { count: 6 } } });
    expect(notJoinedOf(state, 'row')?.refs).toEqual([{ copy: 4, feature: 'K', targets: ['P'] }, { copy: 5, feature: 'K', targets: ['P'] }]);
    expect(notJoinedOf(state, 'row')?.message).toMatch(/\(2 pieces of 360 mm³ together, the largest around /);
  });

  it('noEffect and notJoined are independent warnings of one pattern', () => {
    // a cut through the plate that copy 4 misses, beside the boss
    const { engine } = withPlate(boss(), batch(...box('H', 2, 12, 8, 18, 0, 10, 'cut', ['P'])));
    const state = run(engine, linear('row', ['K', 'H'], 5, 10));
    expect(warnings(state, 'row').map((w) => [w.code, w.refs])).toEqual([
      ['noEffect', [{ copy: 4, feature: 'H', targets: ['P'] }]],
      ['notJoined', [{ copy: 4, feature: 'K', targets: ['P'] }]],
    ]);
  });

  it('a cut of the same pattern that trims the loose copy: refs name the add only', () => {
    const { engine } = withPlate(boss(), batch(...box('H', 4, 4, 6, 6, 12, 15, 'cut', ['P'])));
    const state = run(engine, linear('row', ['K', 'H'], 5, 10));
    expect(notJoinedOf(state, 'row')?.refs).toEqual([{ copy: 4, feature: 'K', targets: ['P'] }]);
    expect(warnings(state, 'row').map((w) => w.code)).toEqual(['notJoined']);
  });
});

describe('a combine union (D78): judged once after all tools', () => {
  it.each([true, false])('a tool apart from the target, keepTools %s: notJoined with the tool', (keepTools) => {
    const { state } = withPlate(batch(...box('T', 50, 0, 60, 10, 0, 10)), combine('C', { operation: 'union', target: 'P', tools: ['T'], keepTools }));
    expect(status(state).C).toBe('warning:notJoined');
    expect(notJoinedOf(state, 'C')?.refs).toEqual(['T']);
  });

  it.each([
    [['a', 'b']],
    [['b', 'a']],
  ])('tools %j, a touching only b and b the target: no warning in either order', (tools) => {
    const { engine, state } = withPlate(batch(...box('b', 40, 0, 50, 30, 0, 10)), batch(...box('a', 50, 0, 60, 30, 0, 10)), combine('C', { operation: 'union', target: 'P', tools, keepTools: false }));
    expect(status(state).C).toBe('ok');
    expect(pieces(engine, 'P')).toBe(1);
  });

  it('three tools of which one is apart: only it in refs', () => {
    const { state } = withPlate(batch(...box('b', 40, 0, 50, 30, 0, 10)), batch(...box('far', 100, 0, 110, 10, 0, 10)), batch(...box('a', 50, 0, 60, 30, 0, 10)), combine('C', { operation: 'union', target: 'P', tools: ['b', 'far', 'a'], keepTools: false }));
    expect(notJoinedOf(state, 'C')?.refs).toEqual(['far']);
  });

  it('two tools that share all the numbers of the loose piece are both named: the limit of the naming', () => {
    // A (touching the plate) takes a copy of B (apart) by a union that keeps B, so the piece of B
    // carries numbers both tools have and neither alone. B goes first, so both change the target
    // (in the other order B lands on its copy and is noEffect, and only A is named).
    const { engine, state } = withPlate(
      batch(...box('A', 40, 0, 50, 30, 0, 10)),
      batch(...box('B', 70, 0, 80, 10, 0, 10)),
      combine('AB', { operation: 'union', target: 'A', tools: ['B'], keepTools: true }),
      combine('C', { operation: 'union', target: 'P', tools: ['B', 'A'], keepTools: false }),
    );
    expect(notJoinedOf(state, 'AB')?.refs).toEqual(['B']);
    expect(warnings(state, 'C').map((w) => [w.code, w.refs])).toEqual([['notJoined', ['B', 'A']]]);
    const other = run(engine, { type: 'updateFeature', id: 'C', patch: { tools: ['A', 'B'] } });
    expect(warnings(other, 'C').map((w) => [w.code, w.refs])).toEqual([['noEffect', ['B']], ['notJoined', ['A']]]);
  });

  it('a target and a tool that share face numbers (the two halves of a split): only the block apart is named', () => {
    // the plate split at x = 20 into P and S, which share the numbers of the sides, the caps and
    // the cut; S is joined back with a block apart beside it
    const { state } = withPlate(plane('mid', 'YZ', 20), split('S', { body: 'P', plane: { kind: 'plane', feature: 'mid' }, side: 'forward' }), batch(...box('far', 100, 0, 110, 10, 0, 10)), combine('C', { operation: 'union', target: 'P', tools: ['S', 'far'], keepTools: false }));
    expect(notJoinedOf(state, 'C')?.refs).toEqual(['far']);
  });

  it('a difference and an intersection are not judged', () => {
    const { state } = withPlate(batch(...box('T', 30, 0, 50, 30, 0, 10)), combine('C', { operation: 'difference', target: 'P', tools: ['T'], keepTools: true }));
    expect(status(state).C).toBe('ok');
  });
});

describe('the Gridfinity regression (D78): three stacked feet under a bin', () => {
  // A bin from z 4.75 up and two sets of feet in three layers under it (the layers of the saved
  // bin's foot: 0 to 0.8, 0.8 to 2.6, 2.6 to 4.75), the second set a pattern of the first.
  const bin = (): Engine => {
    const engine = newEngine();
    run(engine, batch(...box('bin', 0, 0, 84, 42, 4.75, 10)));
    return engine;
  };
  const LAYERS = [
    ['foot1', 4, 4, 38, 38, 0, 0.8],
    ['foot2', 3, 3, 39, 39, 0.8, 2.6],
    ['foot3', 2, 2, 40, 40, 2.6, 4.75],
  ] as const;
  const foot = ([id, x0, y0, x1, y1, from, to]: (typeof LAYERS)[number]): Command => batch(...box(id, x0, y0, x1, y1, from, to, 'add', ['bin']));

  it('from the bottom up: the first foot warns and nothing else; the pattern of the three does not', () => {
    const engine = bin();
    let state = run(engine, ...LAYERS.map(foot));
    expect(status(state)).toMatchObject({ foot1: 'warning:notJoined', foot2: 'ok', foot3: 'ok' });
    expect(notJoinedOf(state, 'foot1')?.refs).toEqual(['bin']);
    state = run(engine, linear('feet', ['foot1', 'foot2', 'foot3'], 2, 42));
    expect(status(state).feet).toBe('ok');
    expect([pieces(engine, 'bin', 'foot1'), pieces(engine, 'bin', 'foot2'), pieces(engine, 'bin', 'foot3'), pieces(engine, 'bin')]).toEqual([2, 2, 1, 1]);
  });

  it('from the top down: no warning at all, and the same volume', () => {
    const up = bin();
    const fromBottom = run(up, ...LAYERS.map(foot), linear('feet', ['foot1', 'foot2', 'foot3'], 2, 42));
    const down = bin();
    const fromTop = run(down, ...[...LAYERS].reverse().map(foot), linear('feet', ['foot3', 'foot2', 'foot1'], 2, 42));
    expect(Object.values(status(fromTop)).every((s) => s === 'ok')).toBe(true);
    expect(volumeOf(fromTop, 'bin')).toBeCloseTo(volumeOf(fromBottom, 'bin'), 6);
    expect(pieces(down, 'bin')).toBe(1);
  });
});

// The cases of the independent review of D78, pinned: those most likely to become false alarms.
describe('the probes of the review (D78)', () => {
  const grid = (id: Id, features: Id[], count: number, spacing: number): Command => ({
    type: 'addFeature',
    feature: { id, name: id, suppressed: false, type: 'pattern', source: { type: 'features', features }, transform: { type: 'linear', direction: { kind: 'base', axis: 'X' }, count, span: { type: 'spacing', spacing }, second: { direction: { kind: 'base', axis: 'Y' }, count, span: { type: 'spacing', spacing } } } },
  });

  it('a pattern [a, b] whose copy 1 of a is joined only by copy 2 of b: refs exactly copy 2 of a', () => {
    // a floats 2 mm above a plate 60 long, b is a step under it 20 mm back; each copy of b lifts
    // the copy of a before it onto the plate, and copy 2 of a is left
    const { state } = withPlate(batch(...box('Q', 40, 0, 60, 30, 0, 10, 'add', ['P'])), added(2, 2, 8, 8, 12, 15, 'a'), added(-18, 2, -12, 8, 10, 12, 'b'), linear('row', ['a', 'b'], 3, 20));
    expect(notJoinedOf(state, 'row')?.refs).toEqual([{ copy: 2, feature: 'a', targets: ['P'] }]);
  });

  it('a chain of copies of which only the source touches the body: ok', () => {
    const { engine, state } = withPlate(added(38, 10, 44, 16, 2, 8, 'K'), linear('chain', ['K'], 4, 5));
    expect(status(state)).toMatchObject({ K: 'ok', chain: 'ok' });
    expect(pieces(engine, 'P')).toBe(1);
  });

  it('a mirror pattern whose copy lands off the body: { copy: 1 }', () => {
    const { state } = withPlate(added(2, 2, 8, 8, 10, 15, 'K'), { type: 'addFeature', feature: { id: 'M', name: 'M', suppressed: false, type: 'pattern', source: { type: 'features', features: ['K'] }, transform: { type: 'mirror', plane: { kind: 'base', plane: 'YZ' } } } });
    expect(notJoinedOf(state, 'M')?.refs).toEqual([{ copy: 1, feature: 'K', targets: ['P'] }]);
  });

  it.each([
    [0.09, 'ok'],
    [0.11, 'warning:notJoined'],
  ])('the floor of the volume against the adapter: a block 0.1 × 0.1 × %s apart', (height, expected) => {
    const { state } = withPlate(added(-1, 1, -0.9, 1.1, 1, 1 + height));
    expect(status(state).B).toBe(expected);
  });

  it('bosses of a circular pattern flush on the faces of a 7-sided prism: ok, one piece', () => {
    const corner = (k: number): [number, number] => [20 * Math.cos((2 * Math.PI * k) / 7), 20 * Math.sin((2 * Math.PI * k) / 7)];
    const [p0, p1] = [corner(0), corner(1)];
    const along = (t: number): [number, number] => [p0[0] + t * (p1[0] - p0[0]), p0[1] + t * (p1[1] - p0[1])];
    // the outward normal of the side from corner 0 to corner 1 (the prism runs counter-clockwise)
    const length = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    const out: [number, number] = [(p1[1] - p0[1]) / length, -(p1[0] - p0[0]) / length];
    const [a, b] = [along(0.3), along(0.7)];
    const lifted = (p: [number, number]): [number, number] => [p[0] + 3 * out[0], p[1] + 3 * out[1]];
    const engine = newEngine();
    const state = run(
      engine,
      batch(...prism('H', [0, 1, 2, 3, 4, 5, 6].map(corner), 0, 10)),
      batch(...prism('K', [a, lifted(a), lifted(b), b], 2, 8, 'add', ['H'])),
      { type: 'addFeature', feature: { id: 'R', name: 'R', suppressed: false, type: 'pattern', source: { type: 'features', features: ['K'] }, transform: { type: 'circular', axis: { kind: 'base', axis: 'Z' }, count: 7, span: { type: 'full' } } } },
    );
    expect(status(state)).toMatchObject({ K: 'ok', R: 'ok' });
    expect(pieces(engine, 'H')).toBe(1);
  });

  it('an add extruded up to a tilted face of its target: ok, one piece', () => {
    const engine = newEngine();
    const state = run(
      engine,
      addSketch('X', { kind: 'base', plane: 'XZ' }),
      batch(
        ...[[0, 20], [40, 24], [40, 30], [0, 30]].map(([x, y], i): Command => ({ type: 'addPoint', sketch: 'X', id: `w${i}`, x, y })),
        ...[0, 1, 2, 3].map((i): Command => ({ type: 'addCurve', sketch: 'X', id: `wl${i}`, curve: { type: 'line', a: `w${i}`, b: `w${(i + 1) % 4}` } })),
      ),
      // the plane XZ has its normal along −y: a distance of −30 runs over y 0 to 30
      { type: 'addFeature', feature: { id: 'W', name: 'W', suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: 'X', regions: [{ outerLoop: ['wl0', 'wl1', 'wl2', 'wl3'] }] }, extent: { type: 'distance', start: 0, distance: -30 }, operation: 'new' } },
      addSketch('T', XY),
      circle('T', 'p', 10, 15, 3),
      { type: 'addFeature', feature: { id: 'post', name: 'post', suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: 'T', regions: [{ outerLoop: ['p'] }] }, extent: { type: 'upTo', plane: { kind: 'face', body: 'W', face: { feature: 'W', role: 'side', curve: 'wl0' } }, start: 0 }, operation: 'add', targets: ['W'] } },
    );
    expect(status(state).post).toBe('ok');
    expect(pieces(engine, 'W')).toBe(1);
  });

  it.each([
    ['a tool sunk 0.0005 mm into the plate', [], added(10, 10, 20, 20, 9.9995, 15)],
    ['a tool that holds the plate whole, flush nowhere', [], added(-5, -5, 45, 35, -5, 15)],
    ['a tool standing on the floor of a closed cavity', [batch(...box('C', 10, 10, 30, 20, 3, 7, 'cut', ['P']))], added(12, 12, 18, 18, 3, 5)],
  ] as const)('%s: ok', (_what, before, tool) => {
    const { engine, state } = withPlate(...before, tool);
    expect(status(state).B).toBe('ok');
    expect(pieces(engine, 'P')).toBe(1);
  });

  it('the bound in a real pattern: 35 loose copies in a pocket give 30 refs and 5 not measured', () => {
    const { state } = withPlate(batch(...box('C', 2, 2, 38, 28, 4, 10, 'cut', ['P'])), added(3, 3, 3.5, 3.5, 6, 8, 'K'), grid('G', ['K'], 6, 4));
    const warning = notJoinedOf(state, 'G') as Issue;
    expect(warning.refs).toHaveLength(30);
    expect(warning.message).toMatch(/\(at least 30 pieces of .* mm³ together, the largest around \(.*\); 5 more pieces were not measured /);
  });
});
