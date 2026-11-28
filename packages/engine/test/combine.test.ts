// D56 at the document level (no recompute): the feature types `combine` and `split`, the role
// `splitFace`, the copy tag of a combine, and the box a split is made of.
import { describe, expect, it } from 'vitest';
import type { Command, CombineFeature, Document, Engine, SketchSolver, SolidKernel, ExtrudeFeature, FaceName, Feature, FeaturePatch, Input, PlaneRef, SplitFeature } from '../src/types';
import { createEngine } from '../src/engine';
import { storedMesh } from '../src/mesh';
import { applyCommand, emptyDocument, emptySketch, featureInput, featureRefs, fieldsOf, validateDocument } from '../src/document';
import { FEATURE_TYPE_INFO, bodyProblem, bodyRefs, bodySource, copiesBody, namesBody } from '../src/features/index';
import { halfSpaceBox } from '../src/recompute/body-boolean';
import { volumeOf } from '../src/solid';
import { faceKey } from '../src/util';

const XY: PlaneRef = { kind: 'base', plane: 'XY' };
const run = (doc: Document, ...commands: Command[]): Document => commands.reduce(applyCommand, doc);
const extrude = (id: string, extra: Partial<Input<ExtrudeFeature>> = {}): Input<ExtrudeFeature> => ({
  id,
  name: id,
  suppressed: false,
  type: 'extrude',
  profile: { type: 'regions', sketch: 'S1', regions: [{ outerLoop: ['c'] }] },
  extent: { type: 'distance', start: 0, distance: 10 },
  operation: 'new',
  ...extra,
});
const combine = (id: string, extra: Partial<Input<CombineFeature>> = {}): Input<CombineFeature> => ({ id, name: id, suppressed: false, type: 'combine', operation: 'difference', target: 'A', tools: ['B'], keepTools: true, ...extra });
const split = (id: string, extra: Partial<Input<SplitFeature>> = {}): Input<SplitFeature> => ({ id, name: id, suppressed: false, type: 'split', body: 'A', plane: XY, side: 'backward', ...extra });
const add = (feature: Input<ExtrudeFeature> | Input<CombineFeature> | Input<SplitFeature>, index?: number): Command => ({ type: 'addFeature', feature, ...(index === undefined ? {} : { index }) });
const update = (id: string, patch: FeaturePatch): Command => ({ type: 'updateFeature', id, patch });
const invalid = (doc: Document, command: Command, message: RegExp) => expect(() => applyCommand(doc, command)).toThrow(message);
const featureOf = <F extends Feature = Feature>(doc: Document, id: string): F => doc.features.find((f) => f.id === id) as F;

// A sketch with a circle, the parameter `fit`, the bodies A, B and C (C a cut, no body).
function base(): Document {
  return run(
    emptyDocument(),
    { type: 'setParameter', name: 'fit', expr: '0.3' },
    { type: 'addFeature', feature: emptySketch('S1', 'S1', XY) },
    { type: 'addCurve', sketch: 'S1', id: 'c', curve: { type: 'circle', center: 'origin' }, radius: 5 },
    add(extrude('A')),
    add(extrude('B')),
    add(extrude('C', { operation: 'cut', targets: ['A'] })),
  );
}

describe('the feature combine (D56)', () => {
  it('a boolean of finished bodies; the registry describes it and its references', () => {
    const doc = run(base(), add(combine('K', { tools: ['B'], clearance: 'fit' })));
    expect(featureOf(doc, 'K')).toEqual({ ...combine('K'), clearance: 0.3, expressions: { clearance: 'fit' } });
    expect(featureRefs(featureOf(doc, 'K'))).toEqual(['A', 'B']);
    expect(FEATURE_TYPE_INFO.combine).toMatchObject({ title: 'Combine', bodies: 'none', updatable: ['operation', 'target', 'tools', 'keepTools', 'clearance'] });
    expect(FEATURE_TYPE_INFO.combine.fields).toEqual([{ path: 'clearance', spec: { title: 'Clearance', unit: 'mm', min: { value: 0 }, default: 0 }, when: { path: 'operation', equals: 'difference' } }]);
    expect(fieldsOf(featureOf(doc, 'K')).map((f) => [f.path, f.value, f.expr])).toEqual([['clearance', 0.3, 'fit']]);
    expect(featureInput(featureOf(doc, 'K'))).toEqual({ ...combine('K'), clearance: 'fit' });
    expect(validateDocument(JSON.parse(JSON.stringify(doc)))).toEqual(doc);
    // a combine creates no body and leaves no tool a pattern could repeat
    expect(bodyProblem(doc, 'K')).toMatch(/does not create a body "K"/);
    invalid(doc, add({ id: 'P', name: 'P', suppressed: false, type: 'pattern', source: { type: 'features', features: ['K'] }, transform: { type: 'circular', axis: { kind: 'base', axis: 'Z' }, count: 2, span: { type: 'full' } } } as never), /not a feature that applies a tool/);
  });

  it('what the command refuses', () => {
    const doc = base();
    invalid(doc, add(combine('K', { operation: 'union', clearance: 0.3 })), /only a difference has a clearance/);
    invalid(doc, add(combine('K', { clearance: -0.1 })), /clearance/);
    invalid(doc, add(combine('K', { tools: ['A'] })), /is not its own tool/);
    invalid(doc, add(combine('K', { tools: ['B', 'B'] })), /listed twice/);
    invalid(doc, add(combine('K', { tools: [] })), /non-empty list/);
    invalid(doc, add(combine('K', { tools: ['C'] })), /is not a body/); // a cut creates no body
    invalid(doc, add(combine('K', { target: 'X' })), /does not exist/);
    invalid(doc, add(combine('K', { operation: 'xor' as never })), /operation/);
    invalid(doc, add({ ...combine('K'), keepTools: undefined } as never), /keepTools: say whether/);
    // a body is one a feature before this one creates
    invalid(doc, add(combine('K'), 1), /must lie before/);
  });

  it('the clearance is an optional field: setField reaches it while absent, null removes it, another operation drops it', () => {
    const doc = run(base(), add(combine('K')));
    expect(featureOf<CombineFeature>(doc, 'K').clearance).toBeUndefined();
    const set = run(doc, { type: 'setField', feature: 'K', path: 'clearance', value: 'fit' });
    expect(featureOf(set, 'K')).toMatchObject({ clearance: 0.3, expressions: { clearance: 'fit' } });
    expect(featureOf<CombineFeature>(run(doc, { type: 'setField', feature: 'K', path: 'clearance', value: 0 }), 'K').clearance).toBe(0);
    const removed = run(set, update('K', { clearance: null }));
    expect(featureOf(removed, 'K')).toEqual(combine('K'));
    expect(featureOf(run(doc, update('K', { clearance: null })), 'K')).toEqual(combine('K')); // also where there is none
    const union = run(set, update('K', { operation: 'union' }));
    expect(featureOf(union, 'K')).toEqual(combine('K', { operation: 'union' }));
    invalid(union, { type: 'setField', feature: 'K', path: 'clearance', value: 0.3 }, /is not a numeric field/);
    invalid(doc, update('K', { tools: ['A'] }), /is not its own tool/);
    expect(featureOf(run(doc, update('K', { tools: ['B'], keepTools: false })), 'K')).toEqual(combine('K', { keepTools: false }));
  });
});

describe('every copy of a pattern as a tool: `{ copiesOf }` (D83)', () => {
  const pattern = (id: string, source: object): Command => ({ type: 'addFeature', feature: { id, name: id, suppressed: false, type: 'pattern', source, transform: { type: 'circular', axis: { kind: 'base', axis: 'Z' }, count: 3, span: { type: 'full' } } } as never });
  // the pattern of a body P (of B), the pattern of features F (of the cut C), the body D after them
  const withPatterns = (): Document => run(base(), pattern('P', { type: 'body', body: 'B' }), pattern('F', { type: 'features', features: ['C'] }), add(extrude('D')));

  it('an entry of each kind: the references, the registry readers, the round trip', () => {
    const doc = run(withPatterns(), add(combine('K', { tools: ['D', { copiesOf: 'P' }] })));
    const k = featureOf<CombineFeature>(doc, 'K');
    expect(k.tools).toEqual(['D', { copiesOf: 'P' }]);
    expect(featureRefs(k)).toEqual(['A', 'D', 'P']);
    expect(bodyRefs(k)).toEqual(['A', 'D']);
    expect([namesBody(k, 'P/1'), namesBody(k, 'P/7'), namesBody(k, 'D'), namesBody(k, 'P'), namesBody(k, 'B'), namesBody(k, 'F/1'), namesBody(k, 'P/x')]).toEqual([true, true, true, false, false, false, false]);
    expect(['P', 'F', 'B', 'K'].map((id) => copiesBody(featureOf(doc, id)))).toEqual([true, false, false, false]);
    expect(featureInput(k)).toEqual(combine('K', { tools: ['D', { copiesOf: 'P' }] }));
    expect(featureOf(run(withPatterns(), add(featureInput(k))), 'K')).toEqual(k);
    expect(validateDocument(JSON.parse(JSON.stringify(doc)))).toEqual(doc);
    // a part joined with its own copies
    expect(featureOf<CombineFeature>(run(withPatterns(), add(combine('J', { operation: 'union', target: 'B', tools: [{ copiesOf: 'P' }] }))), 'J').tools).toEqual([{ copiesOf: 'P' }]);
    // a document of today loads unchanged
    const today = run(base(), add(combine('K', { tools: ['B'] })));
    expect(validateDocument(JSON.parse(JSON.stringify(today)))).toEqual(today);
  });

  it('what the command refuses', () => {
    const doc = withPatterns();
    invalid(doc, add(combine('K', { tools: [{ copiesOf: 'P' }, { copiesOf: 'P' }] })), /tools: the copies of a pattern are listed twice/);
    invalid(doc, add(combine('K', { tools: ['P/1', { copiesOf: 'P' }] })), /tools: "P\/1" is among the copies of "P", which the list names as a whole/);
    invalid(doc, add(combine('K', { target: 'P/2', tools: [{ copiesOf: 'P' }] })), /feature\.target: the target "P\/2" is one of the copies of "P", which the tools name as a whole/);
    // a patch that changes the target names the target
    invalid(run(doc, add(combine('K', { tools: [{ copiesOf: 'P' }] }))), update('K', { target: 'P/1' }), /updateFeature\.patch\.target: the target "P\/1"/);
    invalid(doc, add(combine('K', { tools: [{ copiesOf: 'F' }] })), /tools\[0\]\.copiesOf: feature "F" is not a pattern of a body/);
    invalid(doc, add(combine('K', { tools: [{ copiesOf: 'B' }] })), /feature "B" is not a pattern of a body/);
    invalid(doc, add(combine('K', { tools: [{ copiesOf: 'X' }] })), /feature "X" does not exist/);
    invalid(doc, add(combine('K', { tools: [{ copiesOf: 'P' }] }), 4), /feature "P" must lie before the referring feature/);
    invalid(doc, add(combine('K', { tools: [{ copiesOf: 'P', body: 'B' } as never] })), /tools\[0\]\.body: an entry of every copy of a pattern has no such field/);
    invalid(doc, add(combine('K', { tools: [{ copiesOf: 3 } as never] })), /tools\[0\]\.copiesOf: a string is expected/);
    invalid(doc, add(combine('K', { tools: [7 as never] })), /tools\[0\]: a body ID or \{ copiesOf/);
    // a load checks the form: a copy next to its set, also without the registry
    const loaded = JSON.parse(JSON.stringify(run(doc, add(combine('K', { tools: [{ copiesOf: 'P' }] })))));
    loaded.features.at(-1).tools = ['P/1', { copiesOf: 'P' }];
    expect(() => validateDocument(loaded)).toThrow(/is among the copies of "P"/);
  });

  it('moveFeature keeps the combine behind the pattern, both ways; updateFeature repeats a reference without checking it again', () => {
    const doc = run(withPatterns(), add(combine('K', { tools: [{ copiesOf: 'P' }] })));
    invalid(doc, { type: 'moveFeature', id: 'K', index: 3 }, /would get before the feature "P"/);
    invalid(doc, { type: 'moveFeature', id: 'P', index: 7 }, /would get behind the feature "K"|refers to it/);
    // the pattern removed: the reference is broken, and a patch that repeats it is accepted
    const removed = run(doc, { type: 'removeFeature', id: 'P' });
    expect(featureOf<CombineFeature>(run(removed, update('K', { keepTools: false, tools: [{ copiesOf: 'P' }] })), 'K').tools).toEqual([{ copiesOf: 'P' }]);
    invalid(removed, update('K', { tools: [{ copiesOf: 'F' }] }), /not a pattern of a body/);
    expect(featureOf<CombineFeature>(run(doc, update('K', { tools: ['D', { copiesOf: 'P' }] })), 'K').tools).toEqual(['D', { copiesOf: 'P' }]);
  });
});

describe('the feature split (D56)', () => {
  it('a body by a plane; the new body has the ID of the feature and takes after the body', () => {
    const doc = run(base(), add(split('L')));
    expect(featureOf(doc, 'L')).toEqual(split('L'));
    expect(featureRefs(featureOf(doc, 'L'))).toEqual(['A']);
    expect(FEATURE_TYPE_INFO.split).toMatchObject({ title: 'Split', bodies: 'self', fields: [], updatable: ['body', 'plane', 'side'] });
    expect(bodyProblem(doc, 'L')).toBeUndefined();
    expect(bodyProblem(doc, 'L/1')).toMatch(/does not create a body/);
    expect(bodySource(doc, 'L')).toBe('A');
    expect(validateDocument(JSON.parse(JSON.stringify(doc)))).toEqual(doc);
    // the new body can be a target, a pattern source, named by body properties
    const later = run(doc, add(combine('K', { target: 'L', tools: ['B'] })), { type: 'setBodyProperties', body: 'L', patch: { name: 'Lower shell' } });
    expect(later.bodyProperties.L).toEqual({ name: 'Lower shell' });
  });

  it('what the command refuses', () => {
    const doc = base();
    invalid(doc, add(split('L', { side: 'both' as never })), /side/);
    invalid(doc, add(split('L', { plane: 'P' as never })), /plane/);
    invalid(doc, add(split('L', { body: 'C' })), /is not a body/);
    invalid(doc, add(split('L', { plane: { kind: 'plane', feature: 'X' } })), /does not exist/);
  });

  it('the cut face is a role of its own; a copy tag of a combine names a difference before it', () => {
    const cut: FaceName = { feature: 'L', role: 'splitFace' };
    expect(faceKey(cut)).toBe('L/splitFace');
    const doc = run(base(), add(split('L')), add(combine('K', { tools: ['B'] })), add(combine('U', { operation: 'union', tools: ['B'] })));
    const onCut = run(doc, { type: 'addFeature', feature: emptySketch('S2', 'S2', { kind: 'face', body: 'L', face: cut }) });
    expect(featureRefs(featureOf(onCut, 'S2'))).toEqual(['L']);
    const tagged: FaceName = { feature: 'B', role: 'endCap', copy: [{ pattern: 'K', index: 1 }] };
    expect(() => run(doc, { type: 'addFeature', feature: emptySketch('S3', 'S3', { kind: 'face', body: 'A', face: tagged }) })).not.toThrow();
    // a union tags nothing, nor does a feature after the reference
    invalid(doc, { type: 'addFeature', feature: emptySketch('S3', 'S3', { kind: 'face', body: 'A', face: { ...tagged, copy: [{ pattern: 'U', index: 1 }] } }) }, /a pattern, or a combine as a difference/);
  });

  it('the box of a split: one face in the plane numbered first, five outside the body', () => {
    const body = { positions: Float32Array.from([0, 0, 0, 10, 0, 0, 10, 10, 0, 0, 10, 0, 0, 0, 10, 10, 0, 10, 10, 10, 10, 0, 10, 10]), triangles: Uint32Array.from([0, 3, 2, 0, 2, 1, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7]), faceIds: new Uint32Array(12) };
    const plane = { origin: [0, 0, 4] as [number, number, number], x: [1, 0, 0] as [number, number, number], y: [0, 1, 0] as [number, number, number], normal: [0, 0, 1] as [number, number, number] };
    const forward = halfSpaceBox(body, plane, 'forward', 7) as NonNullable<ReturnType<typeof halfSpaceBox>>;
    const backward = halfSpaceBox(body, plane, 'backward', 7) as NonNullable<ReturnType<typeof halfSpaceBox>>;
    // margin max(1, 5 % of the diagonal of the body in the frame)
    expect(volumeOf(forward)).toBeCloseTo(12 * 12 * 7, 4);
    expect(volumeOf(backward)).toBeCloseTo(12 * 12 * 5, 4);
    expect([...new Set(forward.faceIds)]).toEqual([7, 8, 9, 10, 11, 12]);
    // the face numbered first lies in the plane
    for (let t = 0; t < 12; t++) if (forward.faceIds[t] === 7) for (let k = 0; k < 3; k++) expect(forward.positions[3 * forward.triangles[3 * t + k] + 2]).toBe(4);
    expect(halfSpaceBox(body, { ...plane, origin: [0, 0, 10] }, 'forward', 7)).toBeUndefined();
    expect(halfSpaceBox(body, { ...plane, origin: [0, 0, -1] }, 'backward', 7)).toBeUndefined();
  });
});

// What 3b (D55) and 3d meet on: no feature changes an imported body, and a tool of one would make
// the target imported. The step of a mesh calls no kernel, so the refusals are seen here with a
// kernel that counts any call.
describe('an imported body in a combine and a split (D55, D56)', () => {
  const TETRA = storedMesh({ positions: Float32Array.from([0, 0, 0, 10, 0, 0, 0, 10, 0, 0, 0, 10]), triangles: Uint32Array.from([0, 2, 1, 0, 1, 3, 1, 2, 3, 0, 3, 2]) });
  const placed = (id: string): Command => ({ type: 'addFeature', feature: { id, name: id, suppressed: false, type: 'mesh', mesh: 'tetra', placement: { frame: XY } } as never });
  let calls = 0;
  const kernel = new Proxy({}, { get: () => () => (calls++, Promise.reject(new Error('no kernel'))) }) as SolidKernel;
  const solver = { solve: () => ({ status: 'failed', points: {}, radii: {}, degreesOfFreedom: 0, conflicting: [], redundant: [] }) } as unknown as SketchSolver;
  const engineOf = (...commands: Command[]): Engine => {
    const engine = createEngine({ solver, kernel });
    const result = engine.execute({ type: 'batch', commands: [{ type: 'addMesh', id: 'tetra', mesh: TETRA }, placed('a'), placed('b'), ...commands] });
    if (!result.ok) throw new Error(result.error.message);
    return engine;
  };
  const errorOf = (engine: Engine, id: string) => engine.getState().evaluation.features[id].error;

  it('a combine names every imported body, the target and each tool, also with a clearance, and changes nothing', () => {
    calls = 0;
    for (const extra of [{ operation: 'union' as const }, { operation: 'difference' as const, clearance: 0.3 }, { operation: 'intersection' as const, keepTools: true }]) {
      const engine = engineOf(add(combine('K', { target: 'a', tools: ['b'], ...extra })));
      expect(errorOf(engine, 'K')).toMatchObject({ code: 'importedTarget', refs: ['a', 'b'] });
      const { bodies } = engine.getState().evaluation;
      expect(Object.keys(bodies).sort()).toEqual(['a', 'b']);
    }
    expect(calls).toBe(0);
  });

  it('a split of an imported body: importedTarget, no new body', () => {
    calls = 0;
    const engine = engineOf(add(split('P', { body: 'a' })));
    expect(errorOf(engine, 'P')).toMatchObject({ code: 'importedTarget', refs: ['a'] });
    expect(engine.getState().evaluation.bodies.P).toBeUndefined();
    expect(calls).toBe(0);
  });
});
