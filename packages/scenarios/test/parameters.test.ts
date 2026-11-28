// Parameters and expressions in the recompute: writing values back to the document, cache, undo, errors and preview (D35 point 1).
import { describe, expect, it } from 'vitest';
import type { Command, Engine, EngineState, ExtrudeFeature, PlaneFeature, SketchFeature } from '@trymesh/engine';
import { XY, addExtrude, addSketch, circle, faceNames, newEngine, onFace, cap, rectLoop, rectangle, run, side, status, volume } from './kit';
import { box, combine, cylinder as column } from './combine-kit';
import { callTool } from '../../mcp/src/tools';

const param = (name: string, expr: string): Command => ({ type: 'setParameter', name, expr });
const extrudeBy = (id: string, sketch: string, curve: string, distance: number | string, start: number | string = 0): Command => ({
  type: 'addFeature',
  feature: { id, name: id, suppressed: false, type: 'extrude', profile: { type: 'regions', sketch, regions: [{ outerLoop: [curve] }] }, extent: { type: 'distance', start, distance }, operation: 'new' },
});

// A cylinder: diameter `d`, height `h`; a plane offset by `h / 2` and a second cylinder on its cap.
function model() {
  const engine = newEngine();
  run(engine, param('d', '20'), param('h', '10'), param('unused', '1'), addSketch('S1', XY), circle('S1', 'c', 0, 0, 10));
  run(engine, { type: 'setConstraintValue', sketch: 'S1', id: 'cr', value: 'd / 2' }, extrudeBy('E1', 'S1', 'c', 'h'));
  run(engine, { type: 'addFeature', feature: { id: 'P1', name: 'P1', suppressed: false, type: 'plane', base: XY, offset: 'h / 2' } });
  run(engine, addSketch('S2', onFace('E1', cap('E1'))), circle('S2', 'k', 0, 0, 3), extrudeBy('E2', 'S2', 'k', 4));
  return engine;
}
const cylinder = (d: number, h: number) => (Math.PI * d * d * h) / 4;
// The cylinder is a polyhedron: its volume is a fraction of a percent below the exact one.
const near = (actual: number | false, expected: number) => expect(Math.abs((actual as number) / expected - 1)).toBeLessThan(0.003);
const feature = <F>(engine: ReturnType<typeof newEngine>, id: string): F => engine.getState().document.features.find((f) => f.id === id) as F;

describe('parameters in the recompute', () => {
  it('changing a parameter recomputes the model and writes expression values back to the document', () => {
    const engine = model();
    let state = engine.getState();
    expect(status(state)).toEqual({ S1: 'ok', E1: 'ok', P1: 'ok', S2: 'ok', E2: 'ok' });
    near(volume(state.evaluation.bodies.E1.solid), cylinder(20, 10));
    expect(state.evaluation.features.E1.values).toEqual({ 'extent/distance': 10 });
    expect(state.evaluation.features.S1.values).toEqual({ 'constraints/cr/value': 10 });

    state = run(engine, param('h', '16'));
    expect(status(state)).toEqual({ S1: 'ok', E1: 'ok', P1: 'ok', S2: 'ok', E2: 'ok' });
    near(volume(state.evaluation.bodies.E1.solid), cylinder(20, 16));
    expect(feature<ExtrudeFeature>(engine, 'E1').extent).toMatchObject({ distance: 16 });
    expect(feature<PlaneFeature>(engine, 'P1').offset).toBe(8);
    expect(state.evaluation.features.P1.plane?.origin).toEqual([0, 0, 8]);
    // the second cylinder stands on the cap of the first one and moved with it
    const top = Math.max(...Array.from(state.evaluation.bodies.E2.solid.positions).filter((_, i) => i % 3 === 2));
    expect(top).toBeCloseTo(20, 5);

    state = run(engine, param('d', '30'));
    near(volume(state.evaluation.bodies.E1.solid), cylinder(30, 16));
    expect(feature<SketchFeature>(engine, 'S1').constraints.cr).toMatchObject({ value: 15 });
    expect(feature<SketchFeature>(engine, 'S1').radii.c).toBeCloseTo(15, 9);
  });

  it('the unchanged start of the timeline comes from the cache; an unused parameter recomputes nothing', () => {
    const engine = model();
    const before = engine.getState();
    // a parameter no feature uses: the feature results are the same objects
    let state = run(engine, param('unused', '2'));
    for (const id of ['S1', 'E1', 'P1', 'S2', 'E2']) expect(state.evaluation.features[id]).toBe(before.evaluation.features[id]);
    expect(state.evaluation.bodies.E1.solid).toBe(before.evaluation.bodies.E1.solid);
    expect(state.canUndo).toBe(true);

    // sketch S1 does not use `h`: it stays, the extrusion and everything after it is recomputed
    state = run(engine, param('h', '12'));
    expect(state.evaluation.features.S1).toBe(before.evaluation.features.S1);
    expect(state.evaluation.features.E1).not.toBe(before.evaluation.features.E1);

    // a recompute of the same document computes nothing: the state after the write-back is cached
    const again = engine.getState('E2');
    for (const id of ['S1', 'E1', 'P1', 'S2', 'E2']) expect(again.evaluation.features[id]).toBe(state.evaluation.features[id]);
    // a parameter with the same value from a different expression recomputes nothing
    const same = run(engine, param('h', '6 * 2'));
    for (const id of ['S1', 'E1', 'P1', 'S2', 'E2']) expect(same.evaluation.features[id]).toBe(state.evaluation.features[id]);
  });

  it('undo and redo restore the parameter and the field values', () => {
    const engine = model();
    const saved = engine.save();
    run(engine, param('h', '16'));
    const changed = engine.save();
    expect(changed).not.toBe(saved);
    engine.undo();
    expect(engine.save()).toBe(saved);
    expect(feature<ExtrudeFeature>(engine, 'E1').extent).toMatchObject({ distance: 10 });
    near(volume(engine.getState().evaluation.bodies.E1.solid), cylinder(20, 10));
    engine.redo();
    expect(engine.save()).toBe(changed);
    // a command that changes nothing adds no undo step
    engine.undo();
    const result = engine.execute(param('h', '10'));
    expect(result.ok && result.state.canRedo).toBe(true);
  });

  it('a bad expression: the feature is in error, a sketch keeps the last valid value, a fix restores everything', () => {
    const engine = model();
    let state = run(engine, { type: 'removeParameter', name: 'h' });
    // the extrusion and the plane are in error, what stands on the extrusion has a broken reference
    expect(status(state)).toEqual({ S1: 'ok', E1: 'error:invalidExpression', P1: 'error:invalidExpression', S2: 'error:brokenReference', E2: 'error:brokenReference' });
    expect(state.evaluation.features.E1.fieldErrors).toMatchObject({ 'extent/distance': { code: 'unknownName' } });
    expect(state.evaluation.features.E1.error?.refs).toEqual(['extent/distance']);
    // the number in the document stays the last valid value; the document can be saved and loaded
    expect(feature<ExtrudeFeature>(engine, 'E1').extent).toMatchObject({ distance: 10 });
    const other = newEngine();
    expect(other.load(engine.save()).ok).toBe(true);
    expect(status(other.getState())).toEqual(status(state));
    expect(other.save()).toBe(engine.save());

    // a sketch with a bad dimension expression stays visible and computes with the last valid value
    state = run(engine, { type: 'removeParameter', name: 'd' });
    expect(status(state).S1).toBe('warning:invalidExpression');
    expect(state.evaluation.features.S1.fieldErrors).toMatchObject({ 'constraints/cr/value': { code: 'unknownName' } });
    expect(state.evaluation.features.S1.sketch?.radii.c).toBeCloseTo(10, 9);
    expect(state.evaluation.features.S1.warnings[0].refs).toEqual(['constraints/cr/value']);

    // the result of a feature in error is memoised: another query computes nothing
    expect(engine.getState('E1').evaluation.features.E1).toBe(state.evaluation.features.E1);
    expect(engine.diagnoseSketch('S1')).toBe(engine.diagnoseSketch('S1'));

    // the fix: bring the parameters back, or a number instead of the expression
    state = run(engine, param('d', '20'), { type: 'setField', feature: 'E1', path: 'extent/distance', value: 10 }, { type: 'setField', feature: 'P1', path: 'offset', value: 'd / 4' });
    expect(status(state)).toEqual({ S1: 'ok', E1: 'ok', P1: 'ok', S2: 'ok', E2: 'ok' });
    expect(state.evaluation.features.E1.fieldErrors).toBeUndefined();
  });

  it('a value out of range, a cycle and division by zero are field errors, not a failed recompute', () => {
    const engine = model();
    let state = run(engine, param('h', '0'));
    expect(state.evaluation.features.E1.fieldErrors).toMatchObject({ 'extent/distance': { code: 'outOfRange' } });
    expect(status(state).P1).toBe('ok'); // a plane offset may be zero
    state = run(engine, param('h', 'd'), param('d', 'h'));
    expect(state.evaluation.parameters).toMatchObject({ h: { ok: false, error: { code: 'cycle' } }, d: { ok: false, error: { code: 'cycle' } } });
    expect(state.evaluation.features.E1.fieldErrors).toMatchObject({ 'extent/distance': { code: 'dependsOnError' } });
    expect(status(state).S1).toBe('warning:invalidExpression');
    state = run(engine, param('d', '20'), param('h', '1 / (d - 20)'));
    expect(state.evaluation.parameters.h).toMatchObject({ ok: false, error: { code: 'notFinite' } });
    state = run(engine, param('h', '10'));
    expect(status(state)).toEqual({ S1: 'ok', E1: 'ok', P1: 'ok', S2: 'ok', E2: 'ok' });
    // a negative radius from an expression: the sketch keeps the last valid value
    state = run(engine, param('d', '-4'));
    expect(state.evaluation.features.S1.fieldErrors).toMatchObject({ 'constraints/cr/value': { code: 'outOfRange' } });
    expect(state.evaluation.features.S1.sketch?.radii.c).toBeCloseTo(10, 9);
  });

  it('a preview returns field values and does not write to the document', () => {
    const engine = model();
    const saved = engine.save();
    const preview = engine.preview(param('h', '25'));
    expect(preview.ok && preview.state.evaluation.features.E1.values).toEqual({ 'extent/distance': 25 });
    near(preview.ok && volume(preview.state.evaluation.bodies.E1.solid), cylinder(20, 25));
    // the document in the preview still has the old field value
    expect(preview.ok && (preview.state.document.features.find((f) => f.id === 'E1') as ExtrudeFeature).extent).toMatchObject({ distance: 10 });
    const field = engine.preview({ type: 'setField', feature: 'E1', path: 'extent/distance', value: 'h * 3' }, 'E1');
    expect(field.ok && field.state.evaluation.features.E1.values).toEqual({ 'extent/distance': 30 });
    const bad = engine.preview({ type: 'setField', feature: 'E1', path: 'extent/distance', value: 'h *' });
    expect(bad).toMatchObject({ ok: false, error: { code: 'invalidCommand', expression: { path: 'extent/distance', error: { code: 'syntax', position: 3 } } } });
    expect(engine.save()).toBe(saved);
    // the state after the preview did not change and nothing is recomputed
    const state = engine.getState();
    expect(engine.getState('E2').evaluation.features.E2).toBe(state.evaluation.features.E2);
  });

  it('a batch: a parameter and a feature that uses it in one undo step', () => {
    const engine = newEngine();
    const result = engine.execute({ type: 'batch', commands: [param('r', '5'), addSketch('S1', XY), circle('S1', 'c', 0, 0, 4), { type: 'setConstraintValue', sketch: 'S1', id: 'cr', value: 'r' }, extrudeBy('E1', 'S1', 'c', 'r * 2', '-r')] });
    expect(result.ok).toBe(true);
    const state = engine.getState();
    near(volume(state.evaluation.bodies.E1.solid), cylinder(10, 10));
    expect(feature<ExtrudeFeature>(engine, 'E1').extent).toEqual({ type: 'distance', start: -5, distance: 10 });
    engine.undo();
    expect(engine.getState().document.features).toEqual([]);
    expect(engine.getState().document.parameters).toEqual([]);
    // an error in the middle of a batch says which command it was and where the expression error is
    const failed = engine.execute({ type: 'batch', commands: [param('r', '5'), { type: 'addFeature', feature: { id: 'P', name: 'P', suppressed: false, type: 'plane', base: XY, offset: 'q' } }] });
    expect(failed).toMatchObject({ ok: false, error: { commandIndex: 1, expression: { path: 'offset', error: { code: 'unknownName' } } } });
  });
});

// D84: a reduced model of the switches of a Gridfinity bin. Three switches: `lip`, `magnets`, and
// the tab by the derived parameter `tabOn = if(gz >= 3 && tabs != 0, 1, 0)` (a switch of two terms
// written once); the top of the lip by `if`. Every feature of a group gets the condition of its
// switch; the variants are stepped through and compared by their bodies.
describe('variants of one part by switches (D84)', () => {
  const suppress = (id: string, suppressed: boolean | string): Command => ({ type: 'setSuppressed', id, suppressed });
  const setField = (feature: string, path: string, value: string): Command => ({ type: 'setField', feature, path, value });
  const linear = (id: string, features: string[]): Command => ({ type: 'addFeature', feature: { id, name: id, suppressed: false, type: 'pattern', source: { type: 'features', features }, transform: { type: 'linear', direction: { kind: 'base', axis: 'X' }, count: 2, span: { type: 'spacing', spacing: 24 } } } as never });
  const GROUPS: Record<string, string[]> = {
    'lip == 0': ['lipRing', 'lipRingHole', 'lipJoin', 'lipCut'],
    'magnets == 0': ['magnetHole', 'holesGrid', 'magnet', 'magnetPocket'],
    'tabOn == 0': ['tab'],
  };
  const conditions = (forgotten: string[] = []): Command[] =>
    Object.entries(GROUPS).flatMap(([condition, ids]) => ids.filter((id) => !forgotten.includes(id)).map((id) => suppress(id, condition)));

  // A bin 40 × 40, `binH = gz * 7` high; the lip a ring on its top joined to it, with a notch cut
  // into the bin at a corner; two magnet holes in the floor by a pattern; a bought magnet in
  // a pocket of its own with a clearance, and a screw in a pocket that is always there; a tab on the
  // top of the lip, or of the bin without it.
  function bin(): Engine {
    const engine = newEngine();
    run(
      engine,
      param('lip', '1'),
      param('magnets', '1'),
      param('gz', '3'),
      param('tabs', '1'),
      param('tabOn', 'if(gz >= 3 && tabs != 0, 1, 0)'),
      param('binH', 'gz * 7'),
      param('lipTop', 'binH + if(lip != 0, 3, 0)'),
      ...box('bin', 0, 0, 40, 40, 0, 21),
      setField('bin', 'extent/distance', 'binH'),
      ...box('lipRing', 0, 0, 40, 40, 21, 24),
      setField('lipRing', 'extent/start', 'binH'),
      ...box('lipRingHole', 3, 3, 37, 37, 20, 25, 'cut', ['lipRing']),
      setField('lipRingHole', 'extent/start', 'binH - 1'),
      combine('lipJoin', { operation: 'union', target: 'bin', tools: ['lipRing'], keepTools: false }),
      ...column('lipCut', 2, 2, 1.5, 19, 30, 'cut', ['bin']),
      setField('lipCut', 'extent/start', 'binH - 2'),
      ...column('magnetHole', 8, 8, 3, -1, 2, 'cut', ['bin']),
      linear('holesGrid', ['magnetHole']),
      ...column('screw', 10, 30, 2, 5, 15),
      combine('pockets', { operation: 'difference', target: 'bin', tools: ['screw'], keepTools: true, clearance: 0.2 }),
      ...column('magnet', 30, 30, 3, 2, 5),
      combine('magnetPocket', { operation: 'difference', target: 'bin', tools: ['magnet'], keepTools: true, clearance: 0.1 }),
      ...box('tab', 15, 0, 25, 3, 24, 28, 'add', ['bin']),
      setField('tab', 'extent/start', 'lipTop'),
    );
    return engine;
  }
  type Variant = { lip: number; magnets: number; gz: number; tabs: number };
  const VARIANTS: Variant[] = [0, 1].flatMap((lip) => [0, 1].flatMap((magnets) => [2, 3].flatMap((gz) => [0, 1].map((tabs) => ({ lip, magnets, gz, tabs })))));
  // a variant read without writing it (as a query with `after: setParameter` reads it)
  const variant = (engine: Engine, v: Variant): EngineState => {
    const result = engine.preview({ type: 'batch', commands: Object.entries(v).map(([name, value]) => param(name, String(value))) });
    if (!result.ok) throw new Error(result.error.message);
    return result.state;
  };
  const issues = (state: EngineState): Record<string, string> => Object.fromEntries(Object.entries(status(state)).filter(([, s]) => s !== 'ok' && s !== 'suppressed'));
  const bodiesOf = (state: EngineState): string[] => Object.keys(state.evaluation.bodies).sort();
  const binVolume = (state: EngineState): number => volume(state.evaluation.bodies.bin.solid);

  it('the bin with every switch on is clean; a member forgotten in its group is warned while the switch is on and broken while it is off', () => {
    const engine = bin();
    expect(issues(engine.getState())).toEqual({});
    let state = run(engine, { type: 'batch', commands: conditions(['lipRingHole']) });
    expect(status(state)).toMatchObject({ lipRing: 'ok', lipRingHole: 'warning:unconditionalDependent', lipJoin: 'ok' });
    expect(state.evaluation.features.lipRingHole.warnings[0]).toMatchObject({ refs: ['lipRing'] });
    expect(state.evaluation.features.lipRingHole.warnings[0].message).toMatch(/\("lipRing" at targets\)$/);
    expect(issues(variant(engine, { lip: 0, magnets: 1, gz: 3, tabs: 1 }))).toEqual({ lipRingHole: 'error:brokenReference' });
    // given its condition, the model has no issue
    state = run(engine, suppress('lipRingHole', 'lip == 0'));
    expect(issues(state)).toEqual({});
  });

  it('every switch stepped through its values: no issue in any variant; the bodies differ as the switches say', () => {
    const engine = bin();
    run(engine, { type: 'batch', commands: conditions() });
    const tall = binVolume(variant(engine, { lip: 0, magnets: 0, gz: 3, tabs: 0 }));
    for (const v of VARIANTS) {
      const state = variant(engine, v);
      expect({ v, issues: issues(state) }).toEqual({ v, issues: {} });
      const tab = v.gz >= 3 && v.tabs !== 0;
      expect(state.evaluation.features.tab.status).toBe(tab ? 'ok' : 'suppressed');
      expect(state.evaluation.features.lipJoin.status).toBe(v.lip ? 'ok' : 'suppressed');
      expect(bodiesOf(state)).toEqual(v.magnets ? ['bin', 'magnet', 'screw'] : ['bin', 'screw']);
      // the tab stands on the lip, or on the bin without it (the size by `if`)
      if (tab) expect(state.evaluation.bodies.bin.bounds.max[2]).toBeCloseTo(v.gz * 7 + (v.lip ? 3 : 0) + 4, 4);
      else expect(state.evaluation.bodies.bin.bounds.max[2]).toBeCloseTo(v.gz * 7 + (v.lip ? 3 : 0), 4);
    }
    // the volumes tell the variants of a switch apart
    expect(binVolume(variant(engine, { lip: 1, magnets: 0, gz: 3, tabs: 0 }))).toBeGreaterThan(tall);
    expect(binVolume(variant(engine, { lip: 0, magnets: 1, gz: 3, tabs: 0 }))).toBeLessThan(tall);
    // the optional tool in a combine of its own: its pocket faces are tagged by that combine
    const names = faceNames(engine.getState(), 'bin');
    expect(names).toContain('magnet/side/magnetCircle@magnetPocket:1');
    expect(names).toContain('screw/side/screwCircle@pockets:1');
    expect(faceNames(variant(engine, { lip: 1, magnets: 0, gz: 3, tabs: 1 }), 'bin').some((name) => name.includes('@magnetPocket'))).toBe(false);
  });

  it('the variants read as MODELLING tells the AI: execute setParameter, read bodies of get_model, set it back (review)', () => {
    const engine = bin();
    run(engine, { type: 'batch', commands: conditions() });
    run(engine, suppress('lipCut', false), suppress('magnet', false)); // a forgotten cut and a forgotten maker
    const saved = engine.save();
    const tool = (name: string, args: Record<string, unknown> = {}): any => {
      const outcome = callTool(engine, name, args);
      if (!outcome.ok) throw new Error(outcome.error);
      return outcome.result;
    };
    const bodies = (): { id: string; volume: number }[] => (tool('get_model').bodies as { id: string; volume: number }[]).map(({ id, volume }) => ({ id, volume }));
    const variantBodies = (name: string, value: number): { id: string; volume: number }[] => {
      const before = (tool('get_parameters').parameters as { name: string; expr: string }[]).find((p) => p.name === name)?.expr as string;
      tool('execute', { command: param(name, String(value)) });
      const read = bodies();
      tool('execute', { command: param(name, before) });
      return read;
    };
    const on = bodies();
    const lipOff = variantBodies('lip', 0);
    const magnetsOff = variantBodies('magnets', 0);
    expect(on.map((b) => b.id)).toEqual(['bin', 'screw', 'magnet']);
    // the magnet left over: the variant without magnets should have one body less
    expect(magnetsOff.map((b) => b.id)).toEqual(['bin', 'screw', 'magnet']);
    // the notch left in the variant without the lip: less than the volume that variant should have
    const complete = bin();
    run(complete, { type: 'batch', commands: conditions() });
    const right = variant(complete, { lip: 0, magnets: 1, gz: 3, tabs: 1 });
    expect(lipOff.find((b) => b.id === 'bin')?.volume).toBeLessThan(binVolume(right) - 1);
    expect(bodiesOf(variant(complete, { lip: 1, magnets: 0, gz: 3, tabs: 1 }))).toEqual(['bin', 'screw']);
    // set back, the document is what it was
    expect(engine.save()).toBe(saved);
  });

  it('a forgotten cut and a forgotten maker of a tool body raise no issue; the bodies of the variants find them', () => {
    const engine = bin();
    run(engine, { type: 'batch', commands: conditions() });
    const right = { lipOff: variant(engine, { lip: 0, magnets: 1, gz: 3, tabs: 1 }), magnetsOff: variant(engine, { lip: 1, magnets: 0, gz: 3, tabs: 1 }) };
    run(engine, suppress('lipCut', false), suppress('magnet', false));
    for (const v of VARIANTS) expect({ v, issues: issues(variant(engine, v)) }).toEqual({ v, issues: {} });
    // the notch is cut into the bin without the lip: less volume, no issue
    const lipOff = variant(engine, { lip: 0, magnets: 1, gz: 3, tabs: 1 });
    expect(binVolume(lipOff)).toBeLessThan(binVolume(right.lipOff) - 1);
    // the magnet stays in the model without the magnets: one body more, no issue
    const magnetsOff = variant(engine, { lip: 1, magnets: 0, gz: 3, tabs: 1 });
    expect(bodiesOf(right.magnetsOff)).toEqual(['bin', 'screw']);
    expect(bodiesOf(magnetsOff)).toEqual(['bin', 'magnet', 'screw']);
  });
});

// D84: a sketch whose regions the base body is made of, that also projects an edge of an optional
// boss. The warning has two cures; here the second is right: the projection goes into a sketch of
// its own with the condition, and the base body keeps no condition.
describe('a base sketch that projects from an optional boss (D84)', () => {
  it('warned while the boss is on, warned with brokenProjection while it is off; cured by a sketch of its own for the projection', () => {
    const engine = newEngine();
    const rim = { a: side('boss', 'bossCircle'), b: cap('boss') };
    run(
      engine,
      param('boss', '1'),
      ...box('plate', 0, 0, 40, 30, 0, 5),
      ...column('boss', 20, 15, 5, 5, 12, 'add', ['plate']),
      { type: 'setSuppressed', id: 'boss', suppressed: 'boss == 0' },
      addSketch('layout', XY),
      rectangle('layout', 'f', 50, 0, 20, 30, null),
      { type: 'addExternal', sketch: 'layout', id: 'x1', ref: { type: 'edge', body: 'plate', edge: rim, kind: 'circle' } },
      addExtrude('foot', 'layout', [rectLoop('f')], 5),
    );
    let state = engine.getState();
    expect(status(state)).toMatchObject({ boss: 'ok', layout: 'warning:unconditionalDependent', foot: 'ok' });
    expect(state.evaluation.features.layout.warnings[0].message).toMatch(/\("boss" at external\/x1\)$/);
    state = run(engine, param('boss', '0'));
    expect(status(state)).toMatchObject({ boss: 'suppressed', layout: 'warning:brokenProjection+unconditionalDependent', foot: 'ok' });
    // the cure: the projection in a sketch of its own with the condition; the base sketch and the
    // foot have no condition and no warning, in both variants
    run(
      engine,
      param('boss', '1'),
      { type: 'removeExternal', sketch: 'layout', id: 'x1' },
      { type: 'addFeature', feature: { id: 'bossLayout', type: 'sketch', plane: XY, suppressed: 'boss == 0' } },
      { type: 'addExternal', sketch: 'bossLayout', id: 'x2', ref: { type: 'edge', body: 'plate', edge: rim, kind: 'circle' } },
    );
    for (const value of ['1', '0']) {
      state = run(engine, param('boss', value));
      expect(status(state)).toMatchObject({ layout: 'ok', foot: 'ok', bossLayout: value === '1' ? 'ok' : 'suppressed' });
      expect(state.document.features.find((f) => f.id === 'layout')?.expressions).toBeUndefined();
      expect(state.document.features.find((f) => f.id === 'foot')?.expressions).toBeUndefined();
    }
  });
});
