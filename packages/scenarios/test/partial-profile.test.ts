// The regions of a sketch stand apart from a fault elsewhere in it (D79, docs/gridfinity/
// m3-region-per-loop.md, "Tests the implementation owes"), against the real solver and kernel: the
// Gridfinity bin at `scoopW = 0` as a reduced model (the scoop and the label tab in one sketch),
// a plate with a slot that degenerates and a round hole of no extent, and the cut tools on a feature
// that is alive again.
import { describe, expect, it } from 'vitest';
import { type Command, type CutIds, type Engine, type EngineState, type Id, type SketchFeature, type SketchResult, type SketchToolInputs, freshIds, sketchTool } from '@trymesh/engine';
import { XY, addExtrude, addSketch, batch, constrain, faceNames, newEngine, rectLoop, rectangle, run, volume } from './kit';

type CutTool = 'trim' | 'extend' | 'split';
const sketchOf = (state: EngineState, id = 's'): SketchFeature => state.document.features.find((f) => f.id === id) as SketchFeature;
const solved = (state: EngineState, id = 's'): SketchResult => state.evaluation.features[id].sketch as SketchResult;
const contextOf = (state: EngineState, sketch = 's') => ({ sketch: sketchOf(state, sketch), result: solved(state, sketch), parameters: state.evaluation.parameters, document: state.document, features: state.evaluation.features });
function tool<K extends CutTool>(engine: Engine, name: K, input: SketchToolInputs[K]): { ok: true; ids: CutIds } | { ok: false; message: string } {
  const state = engine.getState();
  const made = sketchTool(name, contextOf(state), input, freshIds(state.document, 'x_'));
  if (!made.ok) return { ok: false, message: made.message };
  run(engine, batch(...made.commands));
  return { ok: true, ids: made.ids as CutIds };
}
const parameter = (name: string, expr: string): Command => ({ type: 'setParameter', name, expr });
const point = (id: Id, x: number, y: number): Command => ({ type: 'addPoint', sketch: 's', id, x, y });
const fixed = (id: Id, x: number | string, y: number | string): Command => constrain('s', `${id}Fix`, { type: 'fixed', point: id, x, y } as never);
const line = (id: Id, a: Id, b: Id, construction = false): Command => ({ type: 'addCurve', sketch: 's', id, curve: construction ? { type: 'line', a, b, construction: true } : { type: 'line', a, b } });
const arc = (id: Id, center: Id, start: Id, end: Id): Command => ({ type: 'addCurve', sketch: 's', id, curve: { type: 'arc', center, start, end } });
const errorOf = (state: EngineState, feature: Id) => state.evaluation.features[feature].error;
const bodyVolume = (state: EngineState, body: Id): number => volume(state.evaluation.bodies[body].solid);

// The scoop: a rectangle 30 × 20 whose top left corner is cut by a concave round of radius `scoopW`
// about (0, 20), its points placed by `fixed` (as the bin places them); at 0 the arc has no radius
// and the ends of its two lines lie at one place without being joined. The tab: a rectangle apart.
function bin(engine: Engine): void {
  run(
    engine,
    parameter('scoopW', '5'),
    addSketch('s', XY),
    batch(
      point('a', 0, 0),
      point('b', 30, 0),
      point('c', 30, 20),
      point('d', 5, 20),
      point('e', 0, 15),
      point('f', 0, 20),
      fixed('a', 0, 0),
      fixed('b', 30, 0),
      fixed('c', 30, 20),
      fixed('d', 'scoopW', 20),
      fixed('e', 0, '20 - scoopW'),
      fixed('f', 0, 20),
      line('sc_l1', 'a', 'b'),
      line('sc_l2', 'b', 'c'),
      line('sc_l3', 'c', 'd'),
      arc('sc_arc', 'f', 'e', 'd'),
      line('sc_l4', 'e', 'a'),
    ),
    rectangle('s', 'tb', 50, 0, 20, 10, null),
    addExtrude('scoop', 's', [['sc_arc', 'sc_l1', 'sc_l2', 'sc_l3', 'sc_l4']], 3),
    addExtrude('tab', 's', [rectLoop('tb')], 3),
  );
}

describe('two outlines in one sketch, one degenerates (the bin at scoopW = 0)', () => {
  it('the other body keeps its volume and its faces; the failed feature names the curves; back again (undo) both stand', () => {
    const engine = newEngine();
    bin(engine);
    const before = engine.getState();
    expect([before.evaluation.features.scoop.status, before.evaluation.features.tab.status]).toEqual(['ok', 'ok']);
    const [tabVolume, tabFaces] = [bodyVolume(before, 'tab'), faceNames(before, 'tab')];
    const zero = run(engine, parameter('scoopW', '0'));
    expect(solved(zero).valid).toBe(false);
    expect(solved(zero).invalidCurves).toEqual(['sc_arc', 'sc_l1', 'sc_l2', 'sc_l3', 'sc_l4']);
    expect(solved(zero).regions.map((r) => r.ref.outerLoop)).toEqual([rectLoop('tb')]);
    expect(zero.evaluation.features.scoop.status).toBe('error');
    expect(errorOf(zero, 'scoop')).toMatchObject({ code: 'invalidProfile', refs: ['s', 'sc_arc', 'sc_l1', 'sc_l2', 'sc_l3', 'sc_l4'] });
    expect(zero.evaluation.features.tab.status).toBe('ok');
    expect(bodyVolume(zero, 'tab')).toBeCloseTo(tabVolume, 9);
    expect(faceNames(zero, 'tab')).toEqual(tabFaces);
    expect(zero.evaluation.bodies.scoop).toBeUndefined();
    // back by undo: the solver does not bring an arc of no radius back by the parameter alone (the
    // backlog row "A sketch that does not always come back"), the document of before does
    engine.undo();
    const back = engine.getState();
    expect(solved(back).valid).toBe(true);
    expect(solved(back).invalidCurves).toBeUndefined();
    expect([back.evaluation.features.scoop.status, back.evaluation.features.tab.status]).toEqual(['ok', 'ok']);
    expect(bodyVolume(back, 'scoop')).toBeCloseTo(bodyVolume(before, 'scoop'), 9);
  });
});

describe('a plate with a slot that degenerates and a round hole of no extent', () => {
  // The plate 60 × 40; a slot from x 20 to 40 at y 20, `w` wide, its two half circles about
  // (20, 20) and (40, 20); a round hole of two half arcs about (50, 20) of the radius `hr`, its
  // points placed by `fixed` (a circle held by a point on it is a conflict of the solver at the
  // radius 0, and a radius dimension refuses 0). A pin is extruded over the hole's own region.
  function plate(engine: Engine): void {
    run(
      engine,
      parameter('w', '4'),
      parameter('hr', '3'),
      addSketch('s', XY),
      rectangle('s', 'pl', 0, 0, 60, 40),
      batch(
        point('s1', 20, 22),
        point('s2', 40, 22),
        point('s3', 40, 18),
        point('s4', 20, 18),
        point('m1', 20, 20),
        point('m2', 40, 20),
        fixed('s1', 20, '20 + w / 2'),
        fixed('s2', 40, '20 + w / 2'),
        fixed('s3', 40, '20 - w / 2'),
        fixed('s4', 20, '20 - w / 2'),
        fixed('m1', 20, 20),
        fixed('m2', 40, 20),
        line('st', 's1', 's2'),
        arc('sr', 'm2', 's3', 's2'),
        line('sb', 's3', 's4'),
        arc('sl', 'm1', 's1', 's4'),
        point('ko', 50, 20),
        point('k1', 53, 20),
        point('k2', 47, 20),
        fixed('ko', 50, 20),
        fixed('k1', '50 + hr', 20),
        fixed('k2', '50 - hr', 20),
        arc('ka', 'ko', 'k1', 'k2'),
        arc('kb', 'ko', 'k2', 'k1'),
      ),
      addExtrude('plate', 's', [rectLoop('pl')], 2),
      addExtrude('pin', 's', [['ka', 'kb']], 5),
    );
  }

  it('the slot degenerates partly: the plate it lies in is lost (invalidProfile), the pin stands', () => {
    const engine = newEngine();
    plate(engine);
    const before = engine.getState();
    expect([before.evaluation.features.plate.status, before.evaluation.features.pin.status]).toEqual(['ok', 'ok']);
    const pin = bodyVolume(before, 'pin');
    const zero = run(engine, parameter('w', '0'));
    expect(solved(zero).invalidCurves).toEqual(['sb', 'sl', 'sr', 'st']);
    expect(errorOf(zero, 'plate')).toMatchObject({ code: 'invalidProfile', refs: ['s'] });
    expect(zero.evaluation.features.pin.status).toBe('ok');
    expect(bodyVolume(zero, 'pin')).toBeCloseTo(pin, 9);
    engine.undo();
    expect(engine.getState().evaluation.features.plate.status).toBe('ok');
  });

  it('the hole has no extent: the plate stands without it, the pin over its region fails', () => {
    const engine = newEngine();
    plate(engine);
    const before = engine.getState();
    const zero = run(engine, parameter('hr', '0'));
    expect(solved(zero).valid).toBe(false);
    expect(solved(zero).invalidCurves).toEqual(['ka', 'kb']);
    expect(zero.evaluation.features.plate.status).toBe('ok');
    // the hole is gone (its polygon, a little less than the circle), the slot stays
    const filled = bodyVolume(zero, 'plate') - bodyVolume(before, 'plate');
    expect(filled / (Math.PI * 9 * 2)).toBeGreaterThan(0.99);
    expect(filled / (Math.PI * 9 * 2)).toBeLessThan(1);
    expect(errorOf(zero, 'pin')).toMatchObject({ code: 'invalidProfile', refs: ['s', 'ka', 'kb'] });
  });
});

describe('the cut tools on a feature that is alive again (the scoop faulty, the tab sound)', () => {
  it('split of the tab at construction lines keeps its body (pending); the trim that opens it leaves the tab in noProfile', () => {
    const engine = newEngine();
    bin(engine);
    run(engine, batch(point('k1a', 55, 5), point('k1b', 55, 15), point('k2a', 65, 5), point('k2b', 65, 15), line('k1', 'k1a', 'k1b', true), line('k2', 'k2a', 'k2b', true)));
    const zero = run(engine, parameter('scoopW', '0'));
    const tab = bodyVolume(zero, 'tab');
    const first = tool(engine, 'split', { curve: 'tbc', with: 'k1' });
    expect(first.ok && first.ids.pending).toEqual(['tab']);
    const second = tool(engine, 'split', { curve: 'tbc', with: 'k2' });
    expect(second.ok && second.ids.pending).toEqual(['tab']);
    const split = engine.getState();
    expect(split.evaluation.features.tab.status).toBe('ok');
    expect(bodyVolume(split, 'tab')).toBeCloseTo(tab, 9);
    // the trim of the middle piece opens the outline: the region is gone, the tab waits for a pick
    const trimmed = tool(engine, 'trim', { at: [60, 10] });
    expect(trimmed.ok && trimmed.ids.pending).toEqual(['tab']);
    expect(errorOf(engine.getState(), 'tab')?.code).toBe('noProfile');
    expect(engine.getState().evaluation.features.scoop.error?.code).toBe('invalidProfile');
  });

  it('the extend of a line onto a circle under a feature is refused with the text of a valid sketch; the feature and its body stay', () => {
    const engine = newEngine();
    bin(engine);
    run(engine, batch(point('qo', 60, 40), point('qa', 60, 25), point('qb', 60, 30), fixed('qo', 60, 40), fixed('qa', 60, 25), fixed('qb', 60, 30), { type: 'addCurve', sketch: 's', id: 'qc', curve: { type: 'circle', center: 'qo' }, radius: 4 }, line('ql', 'qa', 'qb')), addExtrude('disc', 's', [['qc']], 2));
    const text = 'the extension of "ql" would end on the circle "qc", which would then have that one point and cannot be cut: the profile would become invalid; draw across the circle and trim instead';
    const valid = tool(engine, 'extend', { curve: 'ql', end: 'b' });
    expect(!valid.ok && valid.message).toBe(text);
    const zero = run(engine, parameter('scoopW', '0'));
    const disc = bodyVolume(zero, 'disc');
    const refused = tool(engine, 'extend', { curve: 'ql', end: 'b' });
    expect(!refused.ok && refused.message).toBe(text);
    const after = engine.getState();
    expect(after.evaluation.features.disc.status).toBe('ok');
    expect(bodyVolume(after, 'disc')).toBeCloseTo(disc, 9);
  });
});

describe('the review of D79: a fault that comes and goes by a parameter, beside the readers of the sketch', () => {
  // The sketch s holds a triangle whose apex is at the height `h` (at 0 it collapses onto its base:
  // its lines lie on each other), a tab added into a base body, a pattern of the tab, a point of a
  // hole into the base; the sketch t projects the tab and extrudes it as a body of its own.
  it('only the triangle fails at h = 0, with its curves; everything else keeps its state and its faces; all is ok again at h = 10', () => {
    const engine = newEngine();
    const project = (id: Id, entity: Id): Command => ({ type: 'addExternal', sketch: 't', id, ref: { type: 'sketch', sketch: 's', entity, kind: 'line', regions: true } }) as Command;
    run(
      engine,
      parameter('h', '10'),
      addSketch('b', XY),
      rectangle('b', 'bs', 0, 0, 100, 40),
      addExtrude('base', 'b', [rectLoop('bs')], 5),
      addSketch('s', XY),
      batch(point('ta', 10, 50), point('tb', 30, 50), point('tc', 20, 60), fixed('ta', 10, 50), fixed('tb', 30, 50), fixed('tc', 20, '50 + h'), line('t1', 'ta', 'tb'), line('t2', 'tb', 'tc'), line('t3', 'tc', 'ta'), point('hp', 80, 20), fixed('hp', 80, 20)),
      rectangle('s', 'tab', 10, 10, 10, 10, null),
      addExtrude('tri', 's', [['t1', 't2', 't3']], 3),
      addExtrude('tabAdd', 's', [rectLoop('tab')], 8, 'add', 'base'),
      { type: 'addFeature', feature: { id: 'row', name: 'row', suppressed: false, type: 'pattern', source: { type: 'features', features: ['tabAdd'] }, transform: { type: 'linear', direction: { kind: 'base', axis: 'X' }, count: 3, span: { type: 'spacing', spacing: 25 } } } } as Command,
      { type: 'addFeature', feature: { id: 'hl', name: 'hl', suppressed: false, type: 'hole', sketch: 's', points: ['hp'], shape: { type: 'plain', diameter: 3 }, extent: { type: 'throughAll', side: 'forward' }, targets: ['base'] } } as Command,
      addSketch('t', XY),
      batch(project('pa', 'taba'), project('pb', 'tabb'), project('pc', 'tabc'), project('pd', 'tabd')),
      { type: 'addFeature', feature: { id: 'ptab', name: 'ptab', suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: 't', regions: [{ outerLoop: ['pa', 'pb', 'pc', 'pd'] }] }, extent: { type: 'distance', start: 20, distance: 2 }, operation: 'new' } } as Command,
    );
    const statuses = (state: EngineState) => Object.fromEntries(Object.entries(state.evaluation.features).map(([id, result]) => [id, result.status]));
    const before = engine.getState();
    const ok = Object.fromEntries(Object.keys(before.evaluation.features).map((id) => [id, 'ok']));
    expect(statuses(before)).toEqual(ok);
    const faces = { base: faceNames(before, 'base'), ptab: faceNames(before, 'ptab') };
    const volumes = { base: bodyVolume(before, 'base'), ptab: bodyVolume(before, 'ptab') };
    const zero = run(engine, parameter('h', '0'));
    expect(statuses(zero)).toEqual({ ...ok, tri: 'error' });
    expect(errorOf(zero, 'tri')).toMatchObject({ code: 'invalidProfile', refs: ['s', 't1', 't2', 't3'] });
    expect(solved(zero).invalidCurves).toEqual(['t1', 't2', 't3']);
    expect({ base: faceNames(zero, 'base'), ptab: faceNames(zero, 'ptab') }).toEqual(faces);
    expect(bodyVolume(zero, 'base')).toBeCloseTo(volumes.base, 6);
    expect(bodyVolume(zero, 'ptab')).toBeCloseTo(volumes.ptab, 6);
    const back = run(engine, parameter('h', '10'));
    expect(statuses(back)).toEqual(ok);
    expect(bodyVolume(back, 'tri')).toBeCloseTo(bodyVolume(before, 'tri'), 6);
  });
});
