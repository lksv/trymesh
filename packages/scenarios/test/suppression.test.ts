// D84 in the recompute, against the real adapters: a feature suppressed by a condition over the
// parameters (the flip, the write-back and undo, the memo, the error of a condition, a preview and
// a state at a feature), and the warning `unconditionalDependent` (who gets it and when, one case
// per kind of reference, the cases it does not catch). The engine's own tests have no kernel, so
// what the design (docs/gridfinity/m4-suppression-expression.md, section 5) put into a file of
// packages/engine/test that runs the evaluator is here; the document level is in
// packages/engine/test/parameters.test.ts.
import { type Command, type Engine, type EngineState, type FaceName, type Feature, type Id, type Issue } from '@trymesh/engine';
import { createManifoldKernel } from '@trymesh/kernel-manifold';
import { createPlanegcsSolver } from '@trymesh/solver-planegcs';
import { describe, expect, it } from 'vitest';
import { Evaluator } from '../../engine/src/evaluate';
import { type RefKind, refFeature } from '../../engine/src/document';
import { specOf } from '../../engine/src/features/index';
import { chamfer, edge } from './blend-kit';
import { combine, cylinder, onFace, plane, sketchOn } from './combine-kit';
import { XY, addSketch, cap, circle, newEngine, side, status, volume } from './kit';

const deps = { solver: await createPlanegcsSolver(), kernel: await createManifoldKernel() };

const exec = (engine: Engine, ...commands: Command[]): EngineState => {
  const result = engine.execute(commands.length === 1 ? commands[0] : { type: 'batch', commands });
  if (!result.ok) throw new Error(result.error.message);
  return result.state;
};
const param = (name: string, expr: string): Command => ({ type: 'setParameter', name, expr });
const suppress = (id: Id, suppressed: boolean | string): Command => ({ type: 'setSuppressed', id, suppressed });
const featureOf = (state: EngineState, id: Id): Feature => state.document.features.find((f) => f.id === id) as Feature;
const dependent = (state: EngineState, id: Id): Issue[] => state.evaluation.features[id].warnings.filter((w) => w.code === 'unconditionalDependent');
const bodyVolume = (state: EngineState, body: Id): number => volume(state.evaluation.bodies[body].solid);
const pattern = (id: Id, source: object, count = 3): Command => ({ type: 'addFeature', feature: { id, name: id, suppressed: false, type: 'pattern', source, transform: { type: 'circular', axis: { kind: 'base', axis: 'Z' }, count, span: { type: 'full' } } } as never });
// the features whose result is another object than before: the steps the command computed
const recomputed = (before: EngineState, after: EngineState): Id[] => Object.keys(after.evaluation.features).filter((id) => after.evaluation.features[id] !== before.evaluation.features[id]);

// A plate 30 in radius, 10 high; a boss 8 in radius on it, 10 high, its height the parameter `bh`;
// a sketch on the top of the boss with a pin on it. `boss` is 1, `other` is a parameter nothing uses.
function plateWithBoss(engine: Engine = newEngine()): EngineState {
  return exec(
    engine,
    param('boss', '1'),
    param('bh', '10'),
    param('other', '1'),
    ...cylinder('base', 0, 0, 30, 0, 10),
    ...cylinder('boss', 0, 0, 8, 10, 20, 'add', ['base']),
    { type: 'setField', feature: 'boss', path: 'extent/distance', value: 'bh' },
    ...sketchOn('top', onFace('base', cap('boss'))),
    { type: 'addPoint', sketch: 'top', id: 'q', x: 0, y: 0 },
    { type: 'addConstraint', sketch: 'top', id: 'qFix', constraint: { type: 'fixed', point: 'q', x: 0, y: 0 } },
    { type: 'addCurve', sketch: 'top', id: 'pc', curve: { type: 'circle', center: 'q' }, radius: 2 },
    { type: 'addFeature', feature: { id: 'pin', name: 'pin', suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: 'top', regions: [{ outerLoop: ['pc'] }] }, extent: { type: 'distance', start: 0, distance: 3 }, operation: 'add', targets: ['base'] } },
  );
}

describe('a feature suppressed by a condition (D84)', () => {
  it('flips with a parameter; the boolean is written back in the undo step of the parameter; values publish no flag', () => {
    const engine = newEngine();
    plateWithBoss(engine);
    let state = exec(engine, suppress('boss', 'boss == 0'), suppress('top', 'boss == 0'), suppress('pin', 'boss == 0'));
    expect(status(state)).toMatchObject({ base: 'ok', boss: 'ok', top: 'ok', pin: 'ok' });
    expect(featureOf(state, 'boss')).toMatchObject({ suppressed: false, expressions: { 'extent/distance': 'bh', suppressed: 'boss == 0' } });
    expect(state.evaluation.features.boss.values).toEqual({ 'extent/distance': 10 });
    const withBoss = bodyVolume(state, 'base');

    state = exec(engine, param('boss', '0'));
    expect(status(state)).toMatchObject({ base: 'ok', boss: 'suppressed', top: 'suppressed', pin: 'suppressed' });
    expect(featureOf(state, 'boss').suppressed).toBe(true);
    expect(featureOf(state, 'top').suppressed).toBe(true);
    expect(bodyVolume(state, 'base')).toBeLessThan(withBoss - 1000);
    // the values of the numeric fields are there in every status, the flag never
    expect(state.evaluation.features.boss.values).toEqual({ 'extent/distance': 10 });

    // one undo step holds the parameter and the rewritten booleans
    engine.undo();
    state = engine.getState();
    expect(state.document.parameters.find((p) => p.name === 'boss')?.expr).toBe('1');
    expect(featureOf(state, 'boss').suppressed).toBe(false);
    expect(featureOf(state, 'pin').suppressed).toBe(false);
    expect(status(state)).toMatchObject({ boss: 'ok', top: 'ok', pin: 'ok' });
    engine.redo();
    expect(featureOf(engine.getState(), 'boss').suppressed).toBe(true);
  });

  it('the memo: setting or removing a condition recomputes what follows in that command; a parameter that flips nothing recomputes nothing', () => {
    const engine = newEngine();
    const built = plateWithBoss(engine);
    // the condition of the boss set: the boss and everything after it (the replay is linear), the
    // sketch on its top warned in that command
    const set = exec(engine, suppress('boss', 'boss == 0'));
    expect(recomputed(built, set)).toEqual(['boss', 'top', 'pin']);
    expect(dependent(set, 'top').map((w) => w.refs)).toEqual([['boss']]);
    // a parameter nothing uses, and a value of `boss` that leaves the condition false: no step
    const unrelated = exec(engine, param('other', '2'));
    expect(recomputed(set, unrelated)).toEqual([]);
    const same = exec(engine, param('boss', '2'));
    expect(recomputed(unrelated, same)).toEqual([]);
    expect(dependent(same, 'top')).toHaveLength(1);
    // the size changes the boss and what stands on it, not the plate
    const taller = exec(engine, param('bh', '12'));
    expect(recomputed(same, taller)).toEqual(['boss', 'top', 'pin']);
    // the condition removed: the warning is gone in that command
    const removed = exec(engine, suppress('boss', false));
    expect(recomputed(taller, removed)).toEqual(['boss', 'top', 'pin']);
    expect(dependent(removed, 'top')).toEqual([]);
    expect(featureOf(removed, 'boss').expressions).toEqual({ 'extent/distance': 'bh' });
    // a flip recomputes the feature and what follows it
    exec(engine, suppress('boss', 'boss == 0'));
    const before = engine.getState();
    const off = exec(engine, param('boss', '0'));
    expect(recomputed(before, off)).toEqual(['boss', 'top', 'pin']);
    expect(status(off)).toMatchObject({ boss: 'suppressed', top: 'error:brokenReference', pin: 'error:brokenReference' });
    // the step after the write-back is the one remembered: a parameter nothing uses, nothing
    expect(recomputed(off, exec(engine, param('other', '3')))).toEqual([]);
  });

  it('a condition that cannot be evaluated is invalidExpression of every type, the sketch too, and wins over a stored true', () => {
    const engine = newEngine();
    plateWithBoss(engine);
    exec(engine, suppress('boss', 'boss == 0'), suppress('top', 'boss == 0'), param('boss', '0'));
    expect(featureOf(engine.getState(), 'boss').suppressed).toBe(true);
    const state = exec(engine, { type: 'removeParameter', name: 'boss' });
    expect(status(state)).toMatchObject({ boss: 'error:invalidExpression', top: 'error:invalidExpression', pin: 'error:brokenReference' });
    for (const id of ['boss', 'top']) {
      const result = state.evaluation.features[id];
      expect(result.error?.refs?.[0]).toBe('suppressed');
      expect(Object.keys(result.fieldErrors ?? {})[0]).toBe('suppressed');
      expect(result.fieldErrors?.suppressed).toMatchObject({ code: 'unknownName' });
    }
    // the stored booleans stay what they were: nothing evaluated to write back
    expect(featureOf(state, 'boss').suppressed).toBe(true);
    // the sketch in error has no evaluated state
    expect(state.evaluation.features.top.sketch).toBeUndefined();
  });

  it('a preview, a state with another parameter and a state at a feature: the status is right, the stored boolean stale', () => {
    const engine = newEngine();
    plateWithBoss(engine);
    exec(engine, suppress('boss', 'boss == 0'));
    const preview = engine.preview(param('boss', '0'));
    if (!preview.ok) throw new Error(preview.error.message);
    expect(preview.state.evaluation.features.boss.status).toBe('suppressed');
    expect(featureOf(preview.state, 'boss').suppressed).toBe(false); // stale: nothing is written back
    expect(featureOf(engine.getState(), 'boss').suppressed).toBe(false);
    // a query in that state (the tool query with `after`) reads the variant
    const plate = engine.query('body', { body: 'base' }, { state: preview.state });
    if (!plate.ok) throw new Error(plate.error.message);
    expect(plate.result.volume).toBeCloseTo(bodyVolume(preview.state, 'base'), 3);
    // the warning in a preview and at a feature
    const taller = engine.preview(param('bh', '11'));
    if (!taller.ok) throw new Error(taller.error.message);
    expect(dependent(taller.state, 'top').map((w) => w.refs)).toEqual([['boss']]);
    expect(dependent(engine.getState('top'), 'top').map((w) => w.refs)).toEqual([['boss']]);
  });
});

describe('the warning unconditionalDependent (D84)', () => {
  it('on a feature without a condition that refers to one with a condition: while it is on, and not while it is off', () => {
    const engine = newEngine();
    plateWithBoss(engine);
    let state = exec(engine, suppress('boss', 'boss == 0'));
    expect(status(state)).toMatchObject({ boss: 'ok', top: 'warning:unconditionalDependent', pin: 'ok' });
    const [warning] = dependent(state, 'top');
    expect(warning.refs).toEqual(['boss']);
    expect(warning.message).toMatch(/^The feature refers to a feature that a condition can suppress/);
    expect(warning.message).toMatch(/\("boss" at plane\)$/);
    // the result is built as without the warning: the sketch has its state, the pin stands on it
    expect(state.evaluation.features.top.sketch).toBeDefined();
    // the pin refers to the sketch, which has no condition: not transitive
    expect(dependent(state, 'pin')).toEqual([]);

    // the switch off: the sketch has lost its plane, an error carries no warnings
    state = exec(engine, param('boss', '0'));
    expect(status(state)).toMatchObject({ boss: 'suppressed', top: 'error:brokenReference' });
    expect(state.evaluation.features.top.warnings).toEqual([]);

    // the chain: the sketch gets its condition, then the pin is warned, and with its own the model is clean
    state = exec(engine, param('boss', '1'), suppress('top', 'boss == 0'));
    expect(status(state)).toMatchObject({ top: 'ok', pin: 'warning:unconditionalDependent' });
    expect(dependent(state, 'pin')[0].message).toMatch(/\("top" at profile\/sketch\)$/);
    state = exec(engine, suppress('pin', 'boss == 0'));
    expect(status(state)).toMatchObject({ base: 'ok', boss: 'ok', top: 'ok', pin: 'ok' });
  });

  it('not on a feature with any condition of its own (a constant too), nor for a feature suppressed by hand', () => {
    const engine = newEngine();
    plateWithBoss(engine);
    exec(engine, suppress('boss', 'boss == 0'));
    // another condition, and a constant that switches nothing
    expect(status(exec(engine, suppress('top', 'other == 5')))).toMatchObject({ top: 'ok' });
    expect(status(exec(engine, suppress('top', '0 > 1')))).toMatchObject({ top: 'ok' });
    // the sketch suppressed by hand: off; the boss suppressed by hand: not in the switched set
    let state = exec(engine, suppress('top', true));
    expect(status(state)).toMatchObject({ top: 'suppressed' });
    state = exec(engine, suppress('top', false), suppress('boss', true));
    expect(status(state)).toMatchObject({ boss: 'suppressed', top: 'error:brokenReference' });
    state = exec(engine, suppress('boss', false));
    expect(status(state)).toMatchObject({ boss: 'ok', top: 'ok' });
    // the condition set and removed again, each in one command
    expect(status(exec(engine, suppress('boss', 'boss == 0')))).toMatchObject({ top: 'warning:unconditionalDependent' });
    expect(status(exec(engine, suppress('boss', false)))).toMatchObject({ top: 'ok' });
  });

  it('a feature with a condition is marked in the state in every status; FeatureResult has no new member', () => {
    const evaluator = new Evaluator(deps);
    const engine = newEngine();
    plateWithBoss(engine);
    const switched = (commands: Command[]): Record<Id, true> => {
      exec(engine, ...commands);
      return evaluator.evaluate(engine.getState().document).state.switched;
    };
    expect(switched([suppress('boss', 'boss == 0')])).toEqual({ boss: true }); // ok
    expect(switched([param('boss', '0')])).toEqual({ boss: true }); // suppressed
    expect(switched([{ type: 'removeParameter', name: 'boss' }])).toEqual({ boss: true }); // error
    expect(status(engine.getState())).toMatchObject({ boss: 'error:invalidExpression', top: 'error:brokenReference' });
    expect(switched([param('boss', '1'), suppress('boss', false)])).toEqual({});
    const keys = new Set(Object.values(engine.getState().evaluation.features).flatMap((result) => Object.keys(result)));
    for (const key of keys) expect(['status', 'error', 'warnings', 'bodies', 'plane', 'sketch', 'fieldErrors', 'values', 'facts']).toContain(key);
  });

  it('two warnings on one feature: notJoined (D79) first, then this one, each once', () => {
    const engine = newEngine();
    exec(engine, param('lid', '1'), ...cylinder('base', 0, 0, 10, 0, 5), ...cylinder('lid', 30, 0, 5, 0, 5), suppress('lid', 'lid == 0'), combine('join', { operation: 'union', target: 'base', tools: ['lid'], keepTools: false }));
    const state = engine.getState();
    expect(state.evaluation.features.join.status).toBe('warning');
    expect(state.evaluation.features.join.warnings.map((w) => w.code)).toEqual(['notJoined', 'unconditionalDependent']);
    expect(dependent(state, 'join')[0].message).toMatch(/\("lid" at tools\)$/);
  });

  it('a gear meshed with a switched gear keeps the warning while that one is off, beside gearMesh', () => {
    const engine = newEngine();
    const gear = (id: Id, curve: Id, teeth: number, meshWith?: Id): Command => ({
      type: 'addFeature',
      feature: { id, name: id, suppressed: false, type: 'extrude', profile: { type: 'generated', generator: 'involuteGear', sketch: 'G', operands: { circle: curve }, params: { teeth, backlash: 0.05 }, ...(meshWith ? { refs: { meshWith } } : {}) }, extent: { type: 'distance', start: 0, distance: 5 }, operation: 'new' } as never,
    });
    exec(engine, param('sun', '1'), addSketch('G', XY), circle('G', 's', 0, 0, 9), circle('G', 'p', 22.5, 0, 13.5), gear('sunGear', 's', 18), gear('planet', 'p', 27, 'sunGear'), suppress('sunGear', 'sun == 0'));
    let state = engine.getState();
    expect(status(state)).toMatchObject({ sunGear: 'ok', planet: 'warning:unconditionalDependent' });
    expect(dependent(state, 'planet')[0].message).toMatch(/\("sunGear" at profile\/refs\/meshWith\)$/);
    state = exec(engine, param('sun', '0'));
    expect(status(state)).toMatchObject({ sunGear: 'suppressed', planet: 'warning:gearMesh+unconditionalDependent' });
  });
});

// One case per kind of reference (RefKind): how a feature X refers to a feature Y with a condition,
// or 'none' for a kind that leads to no feature. A new kind does not compile until it says which.
interface RefCase {
  what: string;
  build: (engine: Engine) => { x: Id; y: Id; at: string };
}
const PLATE = cylinder('base', 0, 0, 30, 0, 10);
const REF_KINDS: Record<RefKind, RefCase[] | 'none'> = {
  plane: [
    {
      what: 'the plane of a sketch: a plane feature',
      build: (engine) => (exec(engine, plane('Y', 'XY', 20), suppress('Y', 'on == 0'), addSketch('X', { kind: 'plane', feature: 'Y' })), { x: 'X', y: 'Y', at: 'plane' }),
    },
  ],
  sketch: [
    {
      what: 'the sketch of an extrusion',
      build: (engine) => (exec(engine, ...cylinder('X', 0, 0, 5, 0, 10), suppress('XSketch', 'on == 0')), { x: 'X', y: 'XSketch', at: 'profile/sketch' }),
    },
  ],
  body: [
    {
      what: 'a target of a cut',
      build: (engine) => (exec(engine, ...cylinder('Y', 0, 0, 30, 0, 10), suppress('Y', 'on == 0'), ...cylinder('X', 0, 0, 3, -1, 11, 'cut', ['Y'])), { x: 'X', y: 'Y', at: 'targets' }),
    },
    {
      what: 'a tool of a combine',
      build: (engine) => (exec(engine, ...PLATE, ...cylinder('Y', 0, 0, 3, 5, 15), suppress('Y', 'on == 0'), combine('X', { operation: 'union', target: 'base', tools: ['Y'], keepTools: false })), { x: 'X', y: 'Y', at: 'tools' }),
    },
    {
      what: 'the source body of a pattern',
      build: (engine) => (exec(engine, ...cylinder('Y', 20, 0, 3, 0, 5), suppress('Y', 'on == 0'), pattern('X', { type: 'body', body: 'Y' })), { x: 'X', y: 'Y', at: 'source/body' }),
    },
  ],
  faceSource: [
    {
      what: 'a face a sketch stands on (and its body)',
      build: (engine) => (exec(engine, ...cylinder('Y', 0, 0, 10, 0, 10), suppress('Y', 'on == 0'), ...sketchOn('X', onFace('Y', cap('Y')))), { x: 'X', y: 'Y', at: 'plane' }),
    },
  ],
  entity: 'none',
  generated: [
    {
      what: 'meshWith of a gear',
      build: (engine) => {
        const gear = (id: Id, curve: Id, teeth: number, meshWith?: Id): Command => ({
          type: 'addFeature',
          feature: { id, name: id, suppressed: false, type: 'extrude', profile: { type: 'generated', generator: 'involuteGear', sketch: 'G', operands: { circle: curve }, params: { teeth, backlash: 0.05 }, ...(meshWith ? { refs: { meshWith } } : {}) }, extent: { type: 'distance', start: 0, distance: 5 }, operation: 'new' } as never,
        });
        exec(engine, addSketch('G', XY), circle('G', 's', 0, 0, 9), circle('G', 'p', 22.5, 0, 13.5), gear('Y', 's', 18), gear('X', 'p', 27, 'Y'), suppress('Y', 'on == 0'));
        return { x: 'X', y: 'Y', at: 'profile/refs/meshWith' };
      },
    },
  ],
  tool: [
    {
      what: 'the source features of a pattern',
      build: (engine) => (exec(engine, ...PLATE, ...cylinder('Y', 20, 0, 3, -1, 11, 'cut', ['base']), suppress('Y', 'on == 0'), pattern('X', { type: 'features', features: ['Y'] })), { x: 'X', y: 'Y', at: 'source/features' }),
    },
  ],
  pattern: [
    {
      what: 'the copy tag of a face',
      build: (engine) => {
        const face: FaceName = { feature: 'B', role: 'endCap', copy: [{ pattern: 'Y', index: 1 }] };
        exec(engine, ...PLATE, ...cylinder('B', 20, 0, 4, 10, 15, 'add', ['base']), pattern('Y', { type: 'features', features: ['B'] }), suppress('Y', 'on == 0'), ...sketchOn('X', onFace('base', face)));
        return { x: 'X', y: 'Y', at: 'plane' };
      },
    },
  ],
  mesh: 'none',
  document: 'none',
  insertion: [
    {
      what: 'a face of an inserted body (and the body, owned by the insertion)',
      build: (engine) => {
        const part = newEngine();
        exec(part, ...cylinder('ring', 0, 0, 10, 0, 5));
        exec(
          engine,
          { type: 'addDocument', id: 'part', document: JSON.parse(part.save()) },
          { type: 'addFeature', feature: { id: 'Y', name: 'Y', suppressed: false, type: 'insert', document: 'part', placement: { frame: XY } } as never },
          suppress('Y', 'on == 0'),
          ...sketchOn('X', onFace('Y/ring', { feature: 'Y/ring', role: 'endCap' })),
        );
        return { x: 'X', y: 'Y', at: 'plane' };
      },
    },
  ],
  parameter: 'none',
  documentBody: 'none',
  copies: [
    {
      what: 'every copy of a pattern as tools of a combine (D83)',
      build: (engine) => (exec(engine, ...PLATE, ...cylinder('peg', 20, 0, 3, 5, 15), pattern('Y', { type: 'body', body: 'peg' }), suppress('Y', 'on == 0'), combine('X', { operation: 'union', target: 'base', tools: [{ copiesOf: 'Y' }], keepTools: false })), { x: 'X', y: 'Y', at: 'tools' }),
    },
  ],
};

describe('every kind of reference that leads to a feature carries the warning (D84)', () => {
  for (const [kind, cases] of Object.entries(REF_KINDS) as [RefKind, RefCase[] | 'none'][]) {
    if (cases === 'none') {
      it(`${kind}: leads to no feature`, () => expect(refFeature({ path: 'p', id: 'a', kind })).toBeUndefined());
      continue;
    }
    for (const { what, build } of cases) {
      it(`${kind}: ${what}`, () => {
        const engine = newEngine();
        exec(engine, param('on', '1'));
        const { x, y, at } = build(engine);
        const state = engine.getState();
        const feature = featureOf(state, x);
        // the kind is one of the references of X, and it leads to Y
        expect(specOf(feature).refs(feature).some((ref) => ref.kind === kind && refFeature(ref) === y)).toBe(true);
        expect(state.evaluation.features[y].status).toBe('ok');
        expect(dependent(state, x)).toHaveLength(1);
        expect(dependent(state, x)[0].refs).toEqual([y]);
        expect(dependent(state, x)[0].message).toContain(`("${y}" at ${at})`);
        expect(state.evaluation.features[x].warnings.at(-1)?.code).toBe('unconditionalDependent');
      });
    }
  }
});

describe('what the warning does not catch (D84, "What stays uncaught")', () => {
  it('(a) a cut of the base body that belongs to a switched group: no issue in any variant; the cut is made without the lip', () => {
    const engine = newEngine();
    exec(engine, param('lip', '1'), ...PLATE, ...cylinder('lipRing', 0, 0, 30, 10, 13, 'add', ['base']), suppress('lipRing', 'lip == 0'), ...cylinder('lipCut', 20, 0, 2, 5, 14, 'cut', ['base']));
    const on = engine.getState();
    expect(status(on)).toEqual({ baseSketch: 'ok', base: 'ok', lipRingSketch: 'ok', lipRing: 'ok', lipCutSketch: 'ok', lipCut: 'ok' });
    const off = exec(engine, param('lip', '0'));
    expect(status(off)).toEqual({ baseSketch: 'ok', base: 'ok', lipRingSketch: 'ok', lipRing: 'suppressed', lipCutSketch: 'ok', lipCut: 'ok' });
    // the silent effect: the plate without the lip has the cut, 5 deep, which it should not have
    const plate = Math.PI * 30 * 30 * 10;
    const cut = Math.PI * 2 * 2 * 5;
    expect(bodyVolume(off, 'base') / (plate - cut)).toBeCloseTo(1, 2);
  });

  it('(b) the maker of the tool body of a conditional combine: no issue; the tool stays in the model while the combine is off', () => {
    const engine = newEngine();
    exec(engine, param('knob', '1'), ...PLATE, ...cylinder('knob', 0, 0, 3, 5, 15), combine('join', { operation: 'union', target: 'base', tools: ['knob'], keepTools: false }), suppress('join', 'knob == 0'));
    const on = engine.getState();
    expect(status(on)).toEqual({ baseSketch: 'ok', base: 'ok', knobSketch: 'ok', knob: 'ok', join: 'ok' });
    expect(Object.keys(on.evaluation.bodies).sort()).toEqual(['base']);
    const off = exec(engine, param('knob', '0'));
    expect(status(off)).toEqual({ baseSketch: 'ok', base: 'ok', knobSketch: 'ok', knob: 'ok', join: 'suppressed' });
    // the silent effect: a body of its own, printed and counted
    expect(Object.keys(off.evaluation.bodies).sort()).toEqual(['base', 'knob']);
  });

  it('(c) a chamfer on a hole through an optional boss: no unconditionalDependent while the boss is on; off, the hole and its edge are not what it expects', () => {
    const engine = newEngine();
    // the hole is cut from a sketch on XY, from 12 to 21: only into the boss, never into the plate
    exec(engine, param('boss', '1'), ...PLATE, ...cylinder('B', 0, 0, 8, 10, 20, 'add', ['base']), suppress('B', 'boss == 0'), ...cylinder('H', 0, 0, 3, 12, 21, 'cut', ['base']), chamfer('X', 'base', [edge(side('H', 'HCircle'), cap('H', 'startCap'))], 0.5));
    const on = engine.getState();
    expect(status(on)).toEqual({ baseSketch: 'ok', base: 'ok', BSketch: 'ok', B: 'ok', HSketch: 'ok', H: 'ok', X: 'ok' });
    const off = exec(engine, param('boss', '0'));
    expect(status(off)).toMatchObject({ B: 'suppressed', H: 'warning:noEffect', X: 'error:brokenReference' });
    expect(off.evaluation.features.H.warnings.map((w) => w.code)).toEqual(['noEffect']);
  });
});

// The probes of the review of D84: the engine after every step against a fresh engine that loads
// what it saves, a load of a stale stored boolean, a batch that flips a condition and adds a feature
// on the flipped one, and a conditional sketch edited while it is off.
describe('the review of D84: incremental against fresh', () => {
  const issueOf = (issue: Issue) => ({ code: issue.code, refs: issue.refs, message: issue.message });
  const picture = (state: EngineState) => ({
    status: status(state),
    issues: Object.fromEntries(Object.entries(state.evaluation.features).map(([id, result]) => [id, { error: result.error && issueOf(result.error), warnings: result.warnings.map(issueOf) }])),
    volumes: Object.fromEntries(Object.entries(state.evaluation.bodies).map(([id, body]) => [id, Math.round(body.volume * 1e3) / 1e3])),
  });
  // the engine as it is, and a fresh one that loads its document, agree in everything they show
  const sameAsFresh = (engine: Engine): void => {
    const fresh = newEngine();
    const loaded = fresh.load(engine.save());
    if (!loaded.ok) throw new Error(loaded.error.message);
    expect(picture(fresh.getState())).toEqual(picture(engine.getState()));
    expect(fresh.save()).toBe(engine.save());
  };
  const step = (engine: Engine, ...commands: Command[]): void => {
    exec(engine, ...commands);
    sameAsFresh(engine);
  };

  it('flips, a condition changed to another of the same value, a group of three, a move, a removal, by hand, undo and redo', () => {
    const engine = newEngine();
    plateWithBoss(engine);
    exec(engine, ...cylinder('side', 50, 0, 3, 0, 5));
    sameAsFresh(engine);
    step(engine, suppress('boss', 'boss == 0'));
    step(engine, param('boss', '0'));
    step(engine, param('boss', '1'));
    step(engine, suppress('boss', 'boss > 5')); // another condition, the same value
    step(engine, suppress('top', 'boss > 5'), suppress('pin', 'boss > 5'));
    step(engine, param('boss', '9'));
    expect(status(engine.getState())).toMatchObject({ boss: 'suppressed', top: 'suppressed', pin: 'suppressed' });
    step(engine, { type: 'moveFeature', id: 'sideSketch', index: 0 }, { type: 'moveFeature', id: 'side', index: 1 });
    step(engine, suppress('pin', false)); // removed by false: the pin runs, on a sketch that is off
    expect(status(engine.getState())).toMatchObject({ pin: 'error:brokenReference' });
    step(engine, suppress('pin', true)); // suppressed by hand
    expect(status(engine.getState())).toMatchObject({ pin: 'suppressed' });
    step(engine, param('boss', '1'));
    expect(status(engine.getState())).toMatchObject({ boss: 'ok', top: 'ok', pin: 'suppressed' });
    step(engine, suppress('top', true));
    for (const action of ['undo', 'undo', 'redo', 'undo', 'undo', 'redo'] as const) {
      engine[action]();
      sameAsFresh(engine);
    }
  });

  it('a seeded random walk over conditions, parameters, undo and redo', () => {
    const engine = newEngine();
    plateWithBoss(engine);
    let seed = 83;
    const random = (n: number): number => ((seed = (seed * 1103515245 + 12345) % 2147483648), seed % n);
    const conditions: (string | boolean)[] = ['boss == 0', 'boss > 5', 'boss < 3 || bh > 11', false, true];
    for (let i = 0; i < 40; i++) {
      const choice = random(4);
      if (choice === 0) exec(engine, param('boss', String(random(10))));
      else if (choice === 1) exec(engine, param('bh', String(8 + random(6))));
      else if (choice === 2) exec(engine, suppress(['boss', 'top', 'pin'][random(3)], conditions[random(conditions.length)]));
      else if (random(2) === 0) engine.undo();
      else engine.redo();
      sameAsFresh(engine);
    }
  });

  it('a load of a stale stored boolean: rewritten, the status right, nothing to undo; with the condition in error the stored true stays', () => {
    const engine = newEngine();
    plateWithBoss(engine);
    exec(engine, suppress('boss', 'boss == 0'));
    const json = JSON.parse(engine.save());
    const boss = json.features.find((f: { id: string }) => f.id === 'boss');
    boss.suppressed = true; // stale: the condition does not hold
    const fresh = newEngine();
    const loaded = fresh.load(JSON.stringify(json));
    if (!loaded.ok) throw new Error(loaded.error.message);
    expect(featureOf(loaded.state, 'boss').suppressed).toBe(false);
    expect(status(loaded.state)).toMatchObject({ boss: 'ok', top: 'warning:unconditionalDependent', pin: 'ok' });
    expect(loaded.state.canUndo).toBe(false);
    // the condition in error: invalidExpression, and the stored true is kept
    boss.expressions.suppressed = 'gone == 0';
    const broken = newEngine().load(JSON.stringify(json));
    if (!broken.ok) throw new Error(broken.error.message);
    expect(status(broken.state)).toMatchObject({ boss: 'error:invalidExpression', top: 'error:brokenReference' });
    expect(featureOf(broken.state, 'boss').suppressed).toBe(true);
  });

  it('a batch that flips a condition and adds a feature on the flipped one', () => {
    const engine = newEngine();
    plateWithBoss(engine);
    exec(engine, suppress('boss', 'boss == 0'), param('boss', '0'));
    const onTop = (id: Id): Command[] => sketchOn(id, onFace('base', cap('boss')));
    step(engine, param('boss', '1'), ...onTop('more'));
    expect(status(engine.getState())).toMatchObject({ boss: 'ok', more: 'warning:unconditionalDependent' });
    step(engine, param('boss', '0'), ...onTop('again'));
    expect(status(engine.getState())).toMatchObject({ boss: 'suppressed', more: 'error:brokenReference', again: 'error:brokenReference' });
  });

  it('a conditional sketch edited while it is off, then switched on: the solve writes back as for a fresh engine', () => {
    const engine = newEngine();
    plateWithBoss(engine);
    step(engine, suppress('boss', 'boss == 0'), suppress('top', 'boss == 0'), suppress('pin', 'boss == 0'), param('boss', '0'));
    step(
      engine,
      { type: 'addPoint', sketch: 'top', id: 'q2', x: 4.3, y: 0.2 },
      { type: 'addCurve', sketch: 'top', id: 'pc2', curve: { type: 'circle', center: 'q2' }, radius: 1.3 },
      { type: 'addConstraint', sketch: 'top', id: 'q2y', constraint: { type: 'verticalDistance', a: 'q', b: 'q2', value: 0, driving: true } },
      { type: 'addConstraint', sketch: 'top', id: 'q2x', constraint: { type: 'horizontalDistance', a: 'q', b: 'q2', value: 'bh / 2', driving: true } },
      { type: 'addConstraint', sketch: 'top', id: 'r2', constraint: { type: 'radius', curve: 'pc2', value: 1, driving: true } },
    );
    expect(status(engine.getState())).toMatchObject({ top: 'suppressed' });
    step(engine, param('boss', '1'));
    const state = engine.getState();
    expect(status(state)).toMatchObject({ top: 'ok', pin: 'ok' });
    const top = featureOf(state, 'top') as Extract<Feature, { type: 'sketch' }>;
    expect(top.points.q2.x).toBeCloseTo(5, 6);
    expect(top.radii.pc2).toBeCloseTo(1, 6);
    expect(top.solved.inputs).not.toBe('');
  });
});
