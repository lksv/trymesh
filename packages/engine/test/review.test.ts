// Findings of the review of the engine: cases that used to give a wrong result or an exception.
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CommandError, applyCommand, emptyDocument, emptySketch, validateDocument } from '../src/document';
import { MAX_UNDO_STEPS, createEngine } from '../src/engine';
import { type Deps, type DragTarget, type EvaluateOptions, Evaluator, type Placement, type SketchState, type ToolRecipe, type Trace, type WriteBack } from '../src/evaluate';
import { FEATURE_TYPE_INFO, MAX_PATTERN_COUNT, atPath, bodyOwner, constraintKey, constraintOperands, constraintPath, curvePoints, documentIds, duplicateOf, entityOf, featureInput, featureRefs, fieldsOf, isDimension, isDriving, withPath, SCHEMA_VERSION } from '../src/document';
import type { Entity, EntityKind, FeatureRef, FeatureTypeInfo, FieldInfo, RefKind } from '../src/document';
import { generatorOf, producesTool } from '../src/index';
import { type OutlineOutcome, importOutline, outlineEntryId } from '../src/import/outline-formats';
import { stl } from '../src/import/stl';
import { readSvg } from '../src/import/svg';
import { OUTLINE_REFUSALS, curveProblem } from '../src/imported-curve';
import { storedCurves } from '../src/references/outline';
import { type CatalogTable, DATA_CATALOGS, catalogTable } from '../src/data-catalogs';
import { type Move, movedOutline, nestingOf, outlineRegions, selectionOutline, wallOutline } from '../src/recompute/outline';
import type { Outline, ProfileProblem } from '../src/recompute/state';
import { type Region, type SketchGeometry, detectProfile } from '../src/sketch';
import { holeCounts } from '../src/query/parts-list';
import type { ArgSpecs } from '../src/query/args';
import { checkArgs } from '../src/query/check';
import type { EntityShape } from '../src/query/entity';
import { exactBetween } from '../src/query/measure';
import { closest, closestOnTriangle, coordinatePrecisionAlong } from '../src/mesh-distance';
import { type CutLoop, corners, nested } from '../src/query/section';
import { box, cutOf, moved, planeAt, regular, together, turned, prism } from './section-kit';
import { type Environment, analyzeExpression, evaluateNumber, evaluateParameters } from '../src/expression';
import { namedBySections, takenOver } from '../src/sections/index';
import { freshIds } from '../src/sketch-tools';
import { edgeName, faceName } from '../src/validation';
import { piecesOfArc, sweepSlack } from '../src/export/outline';
import { QueryFailure } from '../src/query/spec';
import { decimals, exactDecimal, float32Text, significant, xmlText } from '../src/export/text';
import { baseMaterials } from '../src/export/threemf';
import { inertiaTexts } from '../src/export/robot';
import { frameOfDirection, printPass } from '../src/query/print';
import { BASE, loosePieces } from '../src/recompute/services';
import { Memo, queryContext } from '../src/query/context';
import { QUERIES } from '../src/query/index';
import { POSE_STATS } from '../src/query/pose';
import type { QueryName } from '../src/query/spec';
import type { State } from '../src/recompute/state';
import { DOCUMENT_SECTIONS } from '../src/sections/index';
import { blockedText, poseNote } from '../src/sections/mechanism';
import { type FaceInfo, IDENTITY, analyzeBody, areaOf, nearestOnSurface, penetration, volumeOf } from '../src/solid';
import { areaOfReference, nearestOnSurfaceReference, penetrationReference } from './nearest-reference';
import { INTERFERENCE_THRESHOLD, bodyPieces, interferenceReport, pieceCount, sharedBy } from '../src/interference';
import type { BodyResult, Id, Joint, Mechanism } from '../src/types';
import type { Command, Curve, Document, EngineState, Evaluation, ExtrudeFeature, Feature, Input, PatternFeature, PlaneFeature, SketchFeature, SketchSolver, Solid, SolidKernel, Vec3 } from '../src/types';
import { MAX_PROFILE_POINTS, generateProfile } from '../src/generators';
import { smallestCurvatureRadius } from '../src/generators/cycloid';
import type { Frame } from '../src/types';
import { faceKey } from '../src/face-roles';
import { type ExactCurve, exactStart, planeLevel } from '../src/recompute/extent';
import type { Loop } from '../src/sketch';
import { LENGTH_TOLERANCE, add3, cross3, dot3, mul3, sub3 } from '../src/util';
import { splinePolyline } from '../src/spline';
import type { ImportedCurve, Vec2 } from '../src/types';
import type { EdgeProjection, FaceName } from '../src/types';
import { midplaneFrame } from '../src/features/plane';

type Entry = [id: string, curve: Curve, radius?: number];
const apply = (commands: Command[], doc: Document = emptyDocument()): Document => commands.reduce<Document>(applyCommand, doc);
function sketch(points: Record<string, [number, number]>, curves: Entry[]): SketchFeature {
  return apply([
    { type: 'addFeature', feature: emptySketch('S', 'S', { kind: 'base', plane: 'XY' }) },
    ...Object.entries(points).map(([id, [x, y]]): Command => ({ type: 'addPoint', sketch: 'S', id, x, y })),
    ...curves.map(([id, curve, radius]): Command => ({ type: 'addCurve', sketch: 'S', id, curve, ...(radius === undefined ? {} : { radius }) })),
  ]).features[0] as SketchFeature;
}
const geometry = (s: SketchFeature): SketchGeometry => ({ points: { origin: { x: 0, y: 0 }, ...s.points }, radii: { ...s.radii } });
const profile = (s: SketchFeature, tolerance = 0.01) => detectProfile(s, geometry(s), tolerance);
const line = (a: string, b: string): Curve => ({ type: 'line', a, b });
const outer = (s: SketchFeature) => profile(s).regions.map((r) => r.ref.outerLoop.join(','));

describe('profile', () => {
  it('a line and an arc leaving a vertex tangentially in the same direction: the regions do not depend on the rotation', () => {
    // a quarter circle centred at the origin and two tangents that complete it to a square
    for (let i = 0; i < 200; i++) {
      const angle = 0.0137 + i * 0.0314;
      const turn = (x: number, y: number): [number, number] => [x * Math.cos(angle) - y * Math.sin(angle), x * Math.sin(angle) + y * Math.cos(angle)];
      const s = sketch({ v: turn(10, 0), w: turn(0, 10), z: turn(10, 10) }, [
        ['arc', { type: 'arc', center: 'origin', start: 'v', end: 'w' }],
        ['wc', line('w', 'origin')],
        ['cv', line('origin', 'v')],
        ['vz', line('v', 'z')],
        ['zw', line('z', 'w')],
      ]);
      expect(outer(s), `rotation ${angle}`).toEqual(['arc,cv,wc', 'arc,vz,zw']);
    }
  });

  it('a giant radius is divided into at most 4096 segments', () => {
    const s = sketch({}, [['k', { type: 'circle', center: 'origin' }, 1e9]]);
    expect(profile(s).regions[0].outer.keys).toHaveLength(4096);
    expect(() => sketch({}, [['k', { type: 'circle', center: 'origin' }, 1e15]])).toThrow(CommandError);
  });

  it('a curve closer to an arc than its division can resolve invalidates the profile', () => {
    const square = (radius: number): SketchFeature => {
      const corners = [0, 1, 2, 3].map((i): [number, number] => [radius * Math.cos(0.02 + (i * Math.PI) / 2), radius * Math.sin(0.02 + (i * Math.PI) / 2)]);
      return sketch(Object.fromEntries(corners.map((p, i) => [`q${i}`, p])), [['k', { type: 'circle', center: 'origin' }, 10], ...corners.map((_, i): Entry => [`s${i}`, line(`q${i}`, `q${(i + 1) % 4}`)])]);
    };
    // the corners of the square 0.003 below the circle: the exact curves do not touch, but the polyline of the circle crosses them
    expect(profile(square(9.997))).toEqual({ valid: false, regions: [] });
    expect(outer(square(9.9))).toEqual(['k', 's0,s1,s2,s3']);
    expect(profile(square(9.9)).regions[0].holes).toHaveLength(1);
  });

  it('a region thinner than the tolerance of the division of an arc invalidates the profile', () => {
    const at = (angle: number): [number, number] => [100 * Math.cos(angle), 100 * Math.sin(angle)];
    const lens = (half: number) => sketch({ s: at(-half), e: at(half) }, [['arc', { type: 'arc', center: 'origin', start: 's', end: 'e' }], ['chord', line('e', 's')]]);
    expect(profile(lens(0.01))).toEqual({ valid: false, regions: [] }); // the height of the circular segment 0.005 < 0.01
    expect(outer(lens(0.1))).toEqual(['arc,chord']);
  });
});

describe('document', () => {
  const rejects = (run: () => unknown) => expect(run).toThrow(CommandError);
  const base = sketch({ a: [0, 0.5], b: [5, 0.5] }, [['l', line('a', 'b')]]);
  const doc: Document = { ...emptyDocument(), features: [base] };

  it('an ID must not be the name of a property of every object', () => {
    for (const id of ['constructor', 'toString', 'hasOwnProperty', 'valueOf', '__proto__']) {
      rejects(() => apply([{ type: 'addFeature', feature: emptySketch(id, 'x', { kind: 'base', plane: 'XY' }) }]));
      rejects(() => apply([{ type: 'addPoint', sketch: 'S', id, x: 0, y: 0 }], doc));
    }
  });

  it('the construction flag does not change the order of keys: save, load and save give the same text', () => {
    const flagged = apply([{ type: 'setConstruction', sketch: 'S', id: 'l', construction: true }], doc);
    expect(JSON.stringify(validateDocument(JSON.parse(JSON.stringify(flagged))))).toBe(JSON.stringify(flagged));
  });

  it('negative zero is stored as zero and numbers out of range are refused', () => {
    const s = apply([{ type: 'addPoint', sketch: 'S', id: 'n', x: -0, y: 3 }], doc).features[0] as SketchFeature;
    expect(Object.is(s.points.n.x, 0)).toBe(true);
    rejects(() => apply([{ type: 'addPoint', sketch: 'S', id: 'n', x: 1e300, y: 0 }], doc));
    rejects(() => apply([{ type: 'addFeature', feature: { id: 'P', name: 'P', suppressed: false, type: 'plane', base: { kind: 'base', plane: 'XY' }, offset: 2e9 } }], doc));
  });

  it('a new point and a new curve clear the stamp of the solution', () => {
    const solved: Document = { ...doc, features: [{ ...base, solved: { inputs: 'imprint', external: {} } }] };
    const stamp = (commands: Command[]) => (apply(commands, solved).features[0] as SketchFeature).solved.inputs;
    expect(stamp([{ type: 'addPoint', sketch: 'S', id: 'n', x: 1, y: 1 }])).toBe('');
    expect(stamp([{ type: 'addCurve', sketch: 'S', id: 'k', curve: { type: 'circle', center: 'a' }, radius: 2 }])).toBe('');
    expect(stamp([{ type: 'setConstruction', sketch: 'S', id: 'l', construction: true }])).toBe('imprint');
  });

  it('the same region twice is one region', () => {
    const extrude: ExtrudeFeature = { id: 'E', name: 'E', suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: 'S', regions: [{ outerLoop: ['l', 'm'] }, { outerLoop: ['m', 'l', 'l'] }] }, extent: { type: 'distance', start: 0, distance: 5 }, operation: 'new' };
    expect(apply([{ type: 'addFeature', feature: extrude }], doc).features[1]).toMatchObject({ profile: { regions: [{ outerLoop: ['l', 'm'] }] } });
  });

  it('a frozen projected circle must have a positive radius', () => {
    const frozen = { ...base, solved: { inputs: '', external: { x: { kind: 'circle', center: [0, 0], radius: -5 } } } };
    rejects(() => validateDocument(JSON.parse(JSON.stringify({ ...doc, features: [frozen] }))));
  });

  it('a sketch on a face must not lie before the extrude that created the face', () => {
    const extrude = (id: string, sketchId: string, rest: Partial<ExtrudeFeature> = {}): ExtrudeFeature => ({ id, name: id, suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: sketchId, regions: [{ outerLoop: ['l'] }] }, extent: { type: 'distance', start: 0, distance: 5 }, operation: 'new', ...rest });
    const pocket = { kind: 'face' as const, body: 'E1', face: { feature: 'E2', role: 'endCap' as const } };
    const model = apply(
      [
        { type: 'addFeature', feature: extrude('E1', 'S') },
        { type: 'addFeature', feature: emptySketch('S2', 'S2', { kind: 'base', plane: 'XY' }) },
        { type: 'addFeature', feature: extrude('E2', 'S2', { operation: 'cut', targets: ['E1'] }) },
        { type: 'addFeature', feature: emptySketch('S3', 'S3', pocket) },
      ],
      doc,
    );
    expect(model.features.map((f) => f.id)).toEqual(['S', 'E1', 'S2', 'E2', 'S3']);
    rejects(() => apply([{ type: 'moveFeature', id: 'S3', index: 3 }], model)); // before E2
    rejects(() => apply([{ type: 'moveFeature', id: 'E2', index: 4 }], model)); // E2 after the sketch on its own face
    rejects(() => apply([{ type: 'addFeature', feature: emptySketch('S4', 'S4', pocket), index: 3 }], model));
    rejects(() => apply([{ type: 'setSketchPlane', sketch: 'S2', plane: pocket }], model));
    const edge = { type: 'edge' as const, body: 'E1', edge: { a: { feature: 'E1', role: 'endCap' as const }, b: { feature: 'E2', role: 'side' as const, curve: 'l' } }, kind: 'line' as const };
    rejects(() => apply([{ type: 'addExternal', sketch: 'S2', id: 'x', ref: edge }], model));
    expect(() => apply([{ type: 'addExternal', sketch: 'S3', id: 'x', ref: edge }], model)).not.toThrow();
  });
});

// Stand-in adapters: the solver returns the input unchanged, on a drag it moves the point or fails.
function mockEngine(options: { failDrag?: boolean } = {}) {
  const solver: SketchSolver = {
    solve: (input) => {
      const result = { points: input.points, radii: input.radii, degreesOfFreedom: 2, conflicting: [], redundant: [] };
      if (!input.drag) return { status: 'solved', ...result };
      if (options.failDrag) return { status: 'failed', ...result };
      return { status: 'solved', ...result, points: { ...input.points, [input.drag.point]: input.drag.target } };
    },
  };
  const kernel: SolidKernel = {
    boolean: () => {
      throw new Error('the stand-in kernel cannot do booleans');
    },
    intersectionAsComputed: () => {
      throw new Error('the stand-in kernel has no intersection');
    },
    triangulate: () => new Uint32Array(),
  };
  const engine = createEngine({ solver, kernel });
  const run = (...commands: Command[]) => commands.forEach((command) => expect(engine.execute(command)).toMatchObject({ ok: true }));
  run(
    { type: 'addFeature', feature: emptySketch('S', 'S', { kind: 'base', plane: 'XY' }) },
    { type: 'addPoint', sketch: 'S', id: 'a', x: 1, y: 2 },
    { type: 'addPoint', sketch: 'S', id: 'b', x: 5, y: 2 },
    { type: 'addCurve', sketch: 'S', id: 'l', curve: { type: 'line', a: 'a', b: 'b' } },
    { type: 'addConstraint', sketch: 'S', id: 'd', constraint: { type: 'distance', a: 'a', b: 'b', value: 4, driving: true } },
    { type: 'addFeature', feature: { id: 'P', name: 'P', suppressed: false, type: 'plane', base: { kind: 'base', plane: 'XY' }, offset: 3 } },
  );
  expect(engine.load(engine.save())).toMatchObject({ ok: true }); // an empty history
  return { engine, run };
}

describe('the facade of the engine', () => {
  it('a drag the solver does not solve leaves no conflict in the state', () => {
    const { engine } = mockEngine({ failDrag: true });
    const before = engine.getState();
    const seen: EngineState[] = [];
    engine.subscribe((state) => seen.push(state));
    expect(engine.execute({ type: 'dragPoint', sketch: 'S', point: 'a', x: 9, y: 9 })).toMatchObject({ ok: true });
    const after = engine.getState();
    expect(after.document).toBe(before.document);
    expect(after.evaluation).toBe(before.evaluation);
    expect(after.evaluation.features.S.status).toBe('ok');
    expect(after.canUndo).toBe(false);
    expect(seen).toHaveLength(1);
    // a preview of the same drag shows the conflict, the state of the engine does not change
    const preview = engine.preview({ type: 'dragPoint', sketch: 'S', point: 'a', x: 9, y: 9 }, 'S');
    expect(preview.ok && preview.state.evaluation.features.S.warnings.map((w) => w.code)).toEqual(['sketchConflict']);
  });

  it('an undo step comes only from a change of the content of the document', () => {
    const { engine } = mockEngine();
    const noop: Command[] = [
      { type: 'renameFeature', id: 'P', name: 'P' },
      { type: 'setSuppressed', id: 'P', suppressed: false },
      { type: 'updateFeature', id: 'P', patch: {} },
      { type: 'setConstraintValue', sketch: 'S', id: 'd', value: 4 },
      { type: 'setConstruction', sketch: 'S', id: 'l', construction: false },
      { type: 'moveFeature', id: 'P', index: 1 },
      { type: 'batch', commands: [] },
      { type: 'dragPoint', sketch: 'S', point: 'a', x: 1, y: 2 }, // to the place where the point already is
    ];
    for (const command of noop) {
      expect(engine.execute(command), command.type).toMatchObject({ ok: true });
      expect(engine.getState().canUndo, command.type).toBe(false);
    }
    expect(engine.execute({ type: 'dragPoint', sketch: 'S', point: 'a', x: 2, y: 2 })).toMatchObject({ ok: true });
    expect(engine.getState().canUndo).toBe(true);
    expect((engine.getState().document.features[0] as SketchFeature).points.a).toEqual({ x: 2, y: 2 });
  });

  it('an exception of a listener does not deprive the others of the message; a nested change reaches all in the right order', () => {
    const { engine } = mockEngine();
    const names = (state: EngineState) => state.document.features[1].name;
    const first: string[] = [];
    const last: string[] = [];
    let nested = false;
    engine.subscribe((state) => {
      first.push(names(state));
      if (!nested) {
        nested = true;
        engine.execute({ type: 'renameFeature', id: 'P', name: 'nested' });
      }
    });
    engine.subscribe(() => {
      throw new Error('the listener failed');
    });
    engine.subscribe((state) => last.push(names(state)));
    expect(() => engine.execute({ type: 'renameFeature', id: 'P', name: 'outer' })).toThrow('the listener failed');
    expect(first).toEqual(['outer', 'nested']);
    expect(last).toEqual(['outer', 'nested']);
    expect(names(engine.getState())).toBe('nested');
    expect(engine.getState().canUndo).toBe(true);
  });

  it('an unknown feature in getState and preview is an error, not a silent recompute of the whole timeline', () => {
    const { engine } = mockEngine();
    expect(() => engine.getState('missing')).toThrow('does not exist');
    expect(engine.preview({ type: 'renameFeature', id: 'P', name: 'x' }, 'missing')).toMatchObject({ ok: false, error: { code: 'invalidCommand' } });
    expect(engine.preview({ type: 'removeFeature', id: 'P' }, 'P')).toMatchObject({ ok: false, error: { code: 'invalidCommand' } });
    expect(engine.preview({ type: 'renameFeature', id: 'P', name: 'x' }, 'S')).toMatchObject({ ok: true });
  });

  it('a reference to a missing feature named like a property of an object is brokenReference, not an exception', () => {
    const { engine } = mockEngine();
    const doc = JSON.parse(engine.save()) as Document;
    doc.features.push(
      { id: 'E', name: 'E', suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: 'toString', regions: [{ outerLoop: ['l'] }] }, extent: { type: 'distance', start: 0, distance: 5 }, operation: 'cut', targets: ['valueOf'] },
      { id: 'Q', name: 'Q', suppressed: false, type: 'plane', base: { kind: 'plane', feature: 'hasOwnProperty' }, offset: 1 },
      { ...emptySketch('T', 'T', { kind: 'face', body: 'constructor', face: { feature: 'E', role: 'endCap' } }) },
    );
    expect(engine.load(JSON.stringify(doc))).toMatchObject({ ok: true });
    const features = engine.getState().evaluation.features;
    expect([features.E.error?.code, features.Q.error?.code, features.T.error?.code]).toEqual(['brokenReference', 'brokenReference', 'brokenReference']);
  });
});

// The review of the move of the feature types into modules (D37, part 2) found no change of
// behaviour, and named what no test would have caught had there been one.
describe('a module per feature type (D37): what the move could have changed unseen', () => {
  const XY = { kind: 'base', plane: 'XY' } as const;
  const extrusion = (id: string, extra: Partial<Input<ExtrudeFeature>> = {}): Input<ExtrudeFeature> => ({
    id,
    name: id,
    suppressed: false,
    type: 'extrude',
    profile: { type: 'regions', sketch: 'S1', regions: [{ outerLoop: ['c'] }] },
    extent: { type: 'distance', start: 0, distance: 10 },
    operation: 'new',
    ...extra,
  });
  const planeFeature: PlaneFeature = { id: 'PL', name: 'PL', suppressed: false, type: 'plane', base: XY, offset: 5 };
  const pattern = (id: string, features: string[]): Input<PatternFeature> => ({ id, name: id, suppressed: false, type: 'pattern', source: { type: 'features', features }, transform: { type: 'circular', axis: { kind: 'base', axis: 'Z' }, count: 3, span: { type: 'full' } } });
  const rim = (feature: string) => ({ a: { feature, role: 'side', curve: 'c' }, b: { feature, role: 'endCap' } }) as const;
  // S1 with a circle; the body A, a cut H into it, a plane, a pattern of the cut, a gear G; then
  // the sketch S2 with the rim of A projected, and a body Z after it.
  const model = (): Document =>
    apply([
      { type: 'addFeature', feature: emptySketch('S1', 'S1', XY) },
      { type: 'addCurve', sketch: 'S1', id: 'c', curve: { type: 'circle', center: 'origin' }, radius: 5 },
      { type: 'addFeature', feature: extrusion('A') },
      { type: 'addFeature', feature: extrusion('H', { operation: 'cut', targets: ['A'] }) },
      { type: 'addFeature', feature: planeFeature },
      { type: 'addFeature', feature: pattern('P', ['H']) },
      { type: 'addFeature', feature: extrusion('G', { profile: { type: 'generated', generator: 'involuteGear', sketch: 'S1', operands: { circle: 'c' }, params: { teeth: 10 } } }) },
      { type: 'addFeature', feature: emptySketch('S2', 'S2', XY) },
      { type: 'addExternal', sketch: 'S2', id: 'x', ref: { type: 'edge', body: 'A', edge: rim('A'), kind: 'circle' } },
      { type: 'addFeature', feature: extrusion('Z') },
    ]);
  const refused = (doc: Document, command: Command, message: RegExp) => expect(() => applyCommand(doc, command)).toThrow(message);
  const feature = (doc: Document, id: string): Feature => doc.features.find((f) => f.id === id) as Feature;

  it('updateExternal checks the reference against the place of its sketch', () => {
    const doc = model();
    const to = (body: string, source = body): Command => ({ type: 'updateExternal', sketch: 'S2', id: 'x', ref: { type: 'edge', body, edge: rim(source), kind: 'circle' } });
    refused(doc, to('Z'), /feature "Z" must lie before the referring feature/);
    refused(doc, to('nope'), /feature "nope" does not exist/);
    refused(doc, to('S1', 'A'), /feature "S1" is not a body/);
    refused(doc, to('A', 'PL'), /feature "PL" is not a feature that names faces/);
    expect(((feature(applyCommand(doc, to('A', 'H')), 'S2') as SketchFeature).external.x as EdgeProjection).edge.a.feature).toBe('H');
  });

  it('only an extrusion that adds or cuts is a source of a pattern or says so', () => {
    const doc = model();
    for (const id of ['PL', 'P', 'S1', 'A', 'G']) refused(doc, { type: 'addFeature', feature: pattern('P2', [id]) }, new RegExp(`feature "${id}" is not a feature that applies a tool \\(an extrusion or a revolve with the operation add or cut, a hole\\)`));
    expect(doc.features.filter(producesTool).map((f) => f.id)).toEqual(['H']);
    expect(doc.features.map((f) => [f.id, generatorOf(f)]).filter(([, generator]) => generator !== undefined)).toEqual([['G', 'involuteGear']]);
  });

  it('the order of the registry and of the fields of a type is what clients were told', () => {
    expect(Object.keys(FEATURE_TYPE_INFO)).toEqual(['plane', 'sketch', 'extrude', 'pattern', 'hole', 'mesh', 'combine', 'split', 'revolve', 'chamfer', 'fillet', 'insert', 'thread']);
    refused(emptyDocument(), { type: 'addFeature', feature: { ...planeFeature, type: 'nope' } as unknown as PlaneFeature }, /one of the values plane, sketch, extrude, pattern, hole, mesh, combine, split, revolve/);
    const paths = FEATURE_TYPE_INFO.extrude.fields.map((field) => field.path);
    expect(paths.slice(-5)).toEqual(['extent/start', 'extent/distance', 'extent/taper', 'extent/start', 'extent/gap']);
    // the offset of regions and the thickness of a wall (D44) come first, then the parameters of the generators
    expect(paths.slice(0, 2)).toEqual(['profile/offset', 'profile/thickness']);
    expect(paths.slice(2, -5).every((path) => path.startsWith('profile/params/'))).toBe(true);
    expect(paths.length).toBeGreaterThan(7);
    expect(FEATURE_TYPE_INFO.extrude.updatable).toEqual(['profile', 'extent', 'operation', 'targets']);
    expect(FEATURE_TYPE_INFO.plane.updatable).toEqual(['base', 'offset', 'midplaneWith', 'tilt']);
    expect(FEATURE_TYPE_INFO.pattern.updatable).toEqual(['source', 'transform']);
    expect(FEATURE_TYPE_INFO.sketch.updatable).toEqual([]);
  });

  it('what document.ts and evaluate.ts exported before the move is still exported there', () => {
    // the types are checked by the compiler: this file imports each of them from its old path
    type Kept = [Deps, DragTarget, EvaluateOptions, Placement, SketchState, ToolRecipe, Trace, WriteBack, Entity, EntityKind, FeatureRef, FeatureTypeInfo, FieldInfo, RefKind];
    const kept: Kept | undefined = undefined;
    expect(kept).toBeUndefined();
    // `derivedPoints` was dropped on purpose (review of D64): the points of an entry are its point entities by the registry of kinds
    const values = { Evaluator, FEATURE_TYPE_INFO, MAX_PATTERN_COUNT, SCHEMA_VERSION, CommandError, applyCommand, atPath, bodyOwner, constraintKey, constraintOperands, constraintPath, curvePoints, documentIds, duplicateOf, emptyDocument, emptySketch, entityOf, featureInput, featureRefs, fieldsOf, isDimension, isDriving, validateDocument, withPath };
    for (const [name, value] of Object.entries(values)) expect(value, name).toBeDefined();
  });
});

// Findings of the review of the registries (D37, parts 1 and 4).
describe('the checker of arguments', () => {
  const XY = { kind: 'base', plane: 'XY' } as const;
  const document = (
    [
      { type: 'addFeature', feature: emptySketch('S1', 'S1', XY) },
      { type: 'addCurve', sketch: 'S1', id: 'c', curve: { type: 'circle', center: 'origin' }, radius: 5 },
      { type: 'addConstraint', sketch: 'S1', id: 'r', constraint: { type: 'radius', curve: 'c', value: 5, driving: true } },
    ] as Command[]
  ).reduce(applyCommand, emptyDocument());
  const scope = { document, evaluation: { features: { S1: {} }, bodies: {}, faceNames: [] } as unknown as Evaluation };
  const problem = (specs: ArgSpecs, args: unknown) => {
    const checked = checkArgs(specs, args, scope);
    return checked.ok ? checked.value : [checked.code, checked.arg, checked.message];
  };
  const CONSTRAINT = { kind: 'constraint', of: 'sketch', title: 'C' } as const;
  const SKETCH = { kind: 'sketch', title: 'S' } as const;

  it('the sketch of a constraint inside a list, a record or an alternative is the argument next to that list', () => {
    const inList: ArgSpecs = { all: { kind: 'list', of: CONSTRAINT, title: 'All' }, sketch: SKETCH };
    expect(problem(inList, { all: ['r'], sketch: 'S1' })).toEqual({ all: ['r'], sketch: 'S1' });
    expect(problem(inList, { all: ['r'], sketch: 'nope' })).toEqual(['notAvailable', ['sketch'], 'sketch: the sketch "nope" is not in the state asked about']);
    expect(problem(inList, { all: ['r'] })).toEqual(['invalidArguments', ['sketch'], 'sketch: the argument is required']);
    expect(problem(inList, { all: ['nope'], sketch: 'S1' })).toEqual(['notAvailable', ['all', 0], 'all[0]: the sketch "S1" has no constraint "nope"']);
    const inRecord: ArgSpecs = { by: { kind: 'record', keys: 'text', of: CONSTRAINT, title: 'By' }, sketch: SKETCH };
    expect(problem(inRecord, { by: { a: 'r' }, sketch: 'nope' })).toEqual(['notAvailable', ['sketch'], expect.any(String)]);
    const inChoice: ArgSpecs = { pick: { kind: 'oneOf', options: { one: CONSTRAINT }, title: 'Pick' }, sketch: SKETCH };
    expect(problem(inChoice, { pick: { one: 'r' }, sketch: 'nope' })).toEqual(['notAvailable', ['sketch'], expect.any(String)]);
    // inside fields the sketch is among those fields, also when the constraint sits in a list of them
    const inRows: ArgSpecs = { rows: { kind: 'list', of: { kind: 'fields', fields: { cs: { kind: 'list', of: CONSTRAINT }, sketch: { kind: 'sketch' } } }, title: 'Rows' } };
    expect(problem(inRows, { rows: [{ cs: ['r'], sketch: 'S1' }] })).toEqual({ rows: [{ cs: ['r'], sketch: 'S1' }] });
    expect(problem(inRows, { rows: [{ cs: ['r'], sketch: 'nope' }] })).toEqual(['notAvailable', ['rows', 0, 'sketch'], 'rows[0].sketch: the sketch "nope" is not in the state asked about']);
  });

  it('a hole in a list or in a vector is refused', () => {
    // oxlint-disable-next-line no-sparse-arrays -- the hole is the case
    expect(problem({ f: { kind: 'list', of: { kind: 'flag' }, title: 'F' } }, { f: [true, , false] })).toEqual(['invalidArguments', ['f', 1], 'f[1]: true or false is expected']);
    // oxlint-disable-next-line no-sparse-arrays -- the hole is the case
    expect(problem({ v: { kind: 'vector', title: 'V' } }, { v: [1, , 3] })).toEqual(['invalidArguments', ['v'], 'v: three finite numbers are expected']);
    expect(problem({ v: { kind: 'vector', title: 'V' } }, { v: [1, 2, 3] })).toEqual({ v: [1, 2, 3] });
  });
});

// Findings of the review of D39 (the query `measure` and the distances on the mesh).
describe('measuring: the review of D39', () => {
  type Triangle = [Vec3, Vec3, Vec3];
  const mesh = (triangles: Triangle[], faces: number[]): Solid => ({
    positions: Float32Array.from(triangles.flat(2)),
    triangles: Uint32Array.from(triangles.flatMap((_, i) => [3 * i, 3 * i + 1, 3 * i + 2])),
    faceIds: Uint32Array.from(faces),
  });
  const plane = (origin: Vec3, normal: Vec3): EntityShape => ({ is: 'plane', origin, normal });
  const line = (from: Vec3, direction: Vec3): EntityShape => ({ is: 'line', from, to: [from[0] + direction[0], from[1] + direction[1], from[2] + direction[2]], direction });
  const tilt = (angle: number): Vec3 => [Math.sin(angle), 0, Math.cos(angle)];

  it('what counts as parallel is measured the same whichever entity is named first', () => {
    // two planes 5e-5 rad apart whose origins lie a metre apart sideways
    for (const gap of [10, 0.01]) {
      const [a, b] = [plane([0, 0, 0], [0, 0, 1]), plane([1000, 0, gap], tilt(Math.PI - 5e-5))];
      const [there, back] = [exactBetween(a, b, 1e-6), exactBetween(b, a, 1e-6)];
      expect(back.distance).toBeCloseTo(there.distance as number, 9);
      expect(back.facing).toBe(there.facing);
      expect(there.facing).toBeDefined();
    }
    // two lines 5e-5 rad apart
    const [first, second] = [line([0, 0, 0], [0, 0, 1]), line([5, 0, 1000], tilt(5e-5))];
    expect(exactBetween(second, first, 1e-6).distance).toBeCloseTo(exactBetween(first, second, 1e-6).distance as number, 9);
    // the tolerance from both sides: at half of it two planes have a distance, at twice it they cross
    expect(exactBetween(plane([0, 0, 0], [0, 0, 1]), plane([0, 0, 5], tilt(5e-5)), 1e-6).distance).toBeCloseTo(5, 6);
    expect(exactBetween(plane([0, 0, 0], [0, 0, 1]), plane([0, 0, 5], tilt(2e-4)), 1e-6).distance).toBeUndefined();
    // planes that look opposite ways only roughly have no facing, and no distance
    expect(exactBetween(plane([0, 0, 0], [0, 0, 1]), plane([0, 0, 5], tilt((5 * Math.PI) / 6)), 1e-6)).toEqual({ angle: expect.closeTo((5 * Math.PI) / 6, 12) });
    // skew lines that are not at a right angle: the common perpendicular, not the offset of their points
    const skew = exactBetween(line([0, 0, 0], [1, 0, 0]), line([3, 7, 6], [Math.SQRT1_2, Math.SQRT1_2, 0]), 1e-6);
    expect(skew).toEqual({ distance: expect.closeTo(6, 12), angle: expect.closeTo(Math.PI / 4, 12) });
  });

  it('`within` is a bound: a pair further than it is not found, one exactly that far is', () => {
    const [low, high] = [mesh([[[0, 0, 0], [4, 0, 0], [0, 4, 0]]], [0]), mesh([[[0, 0, 3], [4, 0, 3], [0, 4, 3]]], [0])];
    expect(closest({ solid: low }, { solid: high }, 3 - 5e-7)).toBeUndefined();
    expect(closest({ solid: low }, { solid: high }, 3)?.distance).toBe(3);
  });

  it('the face named is among the pairs as close as the answer, whatever the order of the triangles', () => {
    // above the point: a triangle of face 1 that faces it, a hair further than the two that stand
    // edge-on over it (faces 2 and 3); the improvements are each smaller than the tolerance
    const facing: Triangle = [[-1, -1, 1.0000016], [0, 1, 1.0000016], [1, -1, 1.0000016]];
    const upright = (height: number): Triangle => [[0, 0, height], [1, 0, height + 1], [-1, 0, height + 1]];
    const found = closest({ point: [0, 0, 0] }, { solid: mesh([facing, upright(1.0000008), upright(1)], [1, 2, 3]) });
    expect(found?.distance).toBe(1);
    expect(found?.faceB).toBe(2); // faces 2 and 3 are equally edge-on: the smaller number; face 1 is too far
    // parts that touch: the faces of the pair at zero, not of one that was merely close before it
    const near: Triangle = [[-1, -1, 5e-7], [1, -1, 5e-7], [0, 1, 5e-7]];
    const touching: Triangle = [[0, 0, 0], [1, 0, 1], [-1, 0, 1]];
    expect(closest({ point: [0, 0, 0] }, { solid: mesh([near, touching], [9, 4]) })).toMatchObject({ distance: 0, faceB: 4 });
    // two faces that face the point equally (it lies on the bisector of their edge)
    const top: Triangle = [[0, 0, 10], [10, 0, 10], [10, 10, 10]];
    const side: Triangle = [[10, 0, 10], [10, 0, 0], [10, 10, 10]];
    expect(closest({ solid: mesh([top, side], [1, 5]) }, { point: [13, 5, 13] })?.faceA).toBe(1);
    expect(closest({ solid: mesh([side, top], [5, 1]) }, { point: [13, 5, 13] })?.faceA).toBe(1);
  });

  it('a triangle without an area is as close as its sides', () => {
    // two corners in one place: the closest point is on the side that is left
    expect(closest({ point: [2, 1, 0] }, { solid: mesh([[[0, 0, 0], [0, 0, 0], [5, 0, 0]]], [0]) })).toMatchObject({ distance: 1, b: [2, 0, 0] });
    // three corners in a line
    expect(closest({ point: [3, 0, 2] }, { solid: mesh([[[0, 0, 0], [2, 0, 0], [5, 0, 0]]], [0]) })).toMatchObject({ distance: 2, b: [3, 0, 0] });
    expect(closest({ point: [7, 0, 0] }, { solid: mesh([[[0, 0, 0], [2, 0, 0], [5, 0, 0]]], [0]) })?.distance).toBe(2);
  });
});

describe('the section: the review of D38', () => {
  type Vec2 = [number, number];
  const cornersOf = (chain: Vec2[], faces: number[], precision: number): Vec2[] | undefined => corners(chain, faces, precision)?.points as Vec2[] | undefined;

  it('a long straight run and a large loop on one face take a time that grows with their points, not with the square', () => {
    // a square of four faces with 5000 points on every side: 3.4 s before
    const side = (from: Vec2, to: Vec2): Vec2[] => Array.from({ length: 5000 }, (_, i): Vec2 => [from[0] + ((to[0] - from[0]) * i) / 5000, from[1] + ((to[1] - from[1]) * i) / 5000]);
    const straight = [...side([0, 0], [90, 0]), ...side([90, 0], [90, 90]), ...side([90, 90], [0, 90]), ...side([0, 90], [0, 0])];
    let started = performance.now();
    expect(cornersOf(straight, straight.map((_, i) => Math.floor(i / 5000)), 1e-6)).toEqual([[0, 0], [90, 0], [90, 90], [0, 90]]);
    expect(performance.now() - started).toBeLessThan(1000);
    // a loop on one face where every point is a corner (the teeth of a gear): 1.6 s for 20 000 points before
    const teeth = regular(20000, 100).map(([x, y], i): Vec2 => (i % 2 ? [x * 0.99, y * 0.99] : [x, y]));
    started = performance.now();
    expect(cornersOf(teeth, teeth.map(() => 0), 1e-6)).toHaveLength(20000);
    expect(performance.now() - started).toBeLessThan(1000);
    // and a loop of more points than a call takes arguments is no exception
    const fine = regular(130_000, 100);
    expect(cornersOf(fine, fine.map(() => 0), 1e-6)?.length).toBeGreaterThan(1000);
  });

  it('a point of the mesh in line beside a corner is never a corner, also where a loop on one face starts', () => {
    // a polygon of 36 sides with a point on every side just beside its corner: that point is as
    // far from the middle as the corner within the precision, and was taken as the start and kept
    const polygon = regular(36, 2.5);
    const withPointsBeside = (beside: number): Vec2[] =>
      polygon.flatMap((corner, i): Vec2[] => {
        const next = polygon[(i + 1) % 36];
        const length = Math.hypot(next[0] - corner[0], next[1] - corner[1]);
        return [corner, [corner[0] + ((next[0] - corner[0]) * beside) / length, corner[1] + ((next[1] - corner[1]) * beside) / length]];
      });
    // 4.4e-4 beside: a corner is further than the precision from the segment past it, so the
    // corners are the 36 of the polygon (37 before, with the point the list started at)
    const chain = withPointsBeside(4.4e-4);
    for (const by of [0, 1, 17, 40]) {
      const kept = cornersOf(turned(chain, by), chain.map(() => 0), 5e-5) ?? [];
      expect(kept).toHaveLength(36);
      for (const point of kept) expect(polygon).toContainEqual(point);
    }
    // 2.2e-4 beside: a corner is within the precision of the segment to the point after it, so
    // that point may stand for it; still 36, and the same 36 wherever the chain starts
    const closer = withPointsBeside(2.2e-4);
    const kept = cornersOf(closer, closer.map(() => 0), 5e-5) ?? [];
    expect(kept).toHaveLength(36);
    for (const point of kept) expect(Math.min(...polygon.map((corner) => Math.hypot(corner[0] - point[0], corner[1] - point[1])))).toBeLessThan(2.3e-4);
    for (const by of [1, 17, 40]) expect(cornersOf(turned(closer, by), closer.map(() => 0), 5e-5)).toEqual(kept);
    // the start does not follow how a side is divided: a square, and the same with three points on its left side
    const square: Vec2[] = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
    const divided: Vec2[] = [[1, 1], [-1, 1], [-1, 0.5], [-1, 0], [-1, -0.5], [-1, -1], [1, -1]];
    expect(cornersOf(square, [0, 0, 0, 0], 1e-6)).toEqual([[-1, -1], [1, -1], [1, 1], [-1, 1]]);
    expect(cornersOf(divided, divided.map(() => 0), 1e-6)).toEqual([[-1, -1], [1, -1], [1, 1], [-1, 1]]);
  });

  it('the corners do not depend on where the mesh starts the chain, also where points lie nearer than the precision', () => {
    // a corner of three points 0.7 of the precision apart, each on a face of its own: four corners
    // from one start and five from the others before
    const chain: Vec2[] = [[0, 0], [10, 0], [10.0007, 0], [10.0014, 0], [10, 10], [0, 10]];
    const faces = [0, 1, 2, 3, 4, 5];
    const loop = corners(chain, faces, 1e-3) as CutLoop;
    expect(loop.points).toEqual([[0, 0], [10, 0], [10.0014, 0], [10, 10], [0, 10]]);
    for (let by = 1; by < 6; by++) expect(corners(turned(chain, by), turned(faces, by), 1e-3)).toEqual(loop); // to the last digit, the area included
  });

  it('the furthest point is decided by the distances from the segment, not by the first point that fails or by the line', () => {
    // a later point holds after an earlier one fails
    expect(cornersOf([[0, 0], [1, 0.0007], [2, -0.0007], [3, 0], [3, 5], [0, 5]], [0, 0, 0, 1, 2, 3], 1e-3)).toEqual([[0, 0], [3, 0], [3, 5], [0, 5]]);
    // a spike: the point at its tip lies on the line of the segment back, and far from the segment
    expect(cornersOf([[0, 0], [5, 0], [2, 0.0005], [2, 3], [0, 3]], [0, 0, 1, 2, 3], 1e-3)).toEqual([[0, 0], [5, 0], [2, 0.0005], [2, 3], [0, 3]]);
    expect(cornersOf([[0, 0], [5, 0], [2, 0.0001], [3, 0.0001], [3, 3], [0, 3]], [0, 0, 0, 1, 2, 3], 1e-3)).toHaveLength(6); // the run doubles back twice
    // a change of face in line with its neighbours is kept
    expect(cornersOf([[0, 0], [2, 0], [4, 0], [4, 3], [0, 3]], [0, 1, 2, 3, 4], 1e-6)).toEqual([[0, 0], [2, 0], [4, 0], [4, 3], [0, 3]]);
    // a point a rounding error over the precision from the kept one: the directions alone ruled
    // out the point after it, which the distances accept
    expect(cornersOf([[0, 0], [0.0010000000000000002, 0], [5.4e-11, -0.003], [10, 10], [-10, 10]], [0, 0, 0, 1, 2], 1e-3)).toHaveLength(4);
  });

  it('what is thinner than the precision is not a loop, and such a chain cannot fail the query as a hole in nothing', () => {
    // three corners in a line, each a change of face: an area of zero, taken for a hole before
    expect(corners([[0, 0], [5, 0], [10, 0]], [0, 1, 2], 1e-6)).toBeUndefined();
    expect(corners([[0, 0], [5, 2e-7], [10, 0], [5, -2e-7]], [0, 1, 2, 3], 1e-6)).toBeUndefined(); // a diamond 4e-7 wide
    expect(corners([[0, 0], [5, 2e-6], [10, 0], [5, -2e-6]], [0, 1, 2, 3], 1e-6)?.points).toHaveLength(4); // and one 4e-6 wide
    // a hole whose first point lies a rounding error outside its outer loop still finds it
    const outer: CutLoop = { points: [[0, 0], [10, 0], [10, 10], [0, 10]], faces: [0, 1, 2, 3], lengths: [10, 10, 10, 10], area: 100 };
    const hole: CutLoop = { points: [[-1e-12, 5], [3, 7], [3, 3]], faces: [4, 5, 6], lengths: [3.6, 4, 3.6], area: -6 };
    expect(nested([hole, outer])).toEqual([{ outer, holes: [hole] }]);
  });

  it('the loops of a body are in one order however the mesh lists them, also where their first points are a hair apart', () => {
    // three boxes whose first corners differ in u by 0.6 of the precision each, written in the six
    // possible orders: three different orders came back when two points were compared with a tolerance
    const boxes = [moved(box(), [0, 20, 0]), moved(box(), [1.8e-5, 10, 0]), moved(box(), [3.6e-5, 0, 0])];
    const orders = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
    const seen = orders.map((order) => cutOf(together(...order.map((i) => boxes[i])), planeAt(5)).map((loop) => Math.round(loop.points[0][1])));
    // the precision is 3e-5 (the boxes reach 30 mm): the first two are level in u, so the lower one
    // comes first; the third is further in u than the precision
    for (const order of seen) expect(order).toEqual([10, 20, 0]);
  });
});

// The review of D44 (package 2a of D36): the offset of a profile and a wall along curves.
describe('the offset of a profile and a wall (D44): findings of the review', () => {
  const MOVE: Move = { subject: 'The move', cure: 'Do something else.' };
  const flat = (points: Record<string, [number, number]>, curves: [string, Curve][]): SketchFeature => sketch(points, curves.map(([id, curve]): Entry => [id, curve]));
  const moved = (s: SketchFeature, d: number): Region[] | ProfileProblem => {
    const found = profile(s);
    expect(found.valid).toBe(true);
    const outline = selectionOutline(found.regions) as Outline;
    const there = movedOutline(outline, d, MOVE);
    return 'code' in there ? there : outlineRegions(there, nestingOf(outline), 0.01, MOVE);
  };
  const areaOf = (regions: Region[]): number => {
    const { xy } = regions[0].outer;
    let sum = 0;
    for (let i = 0; i < xy.length / 2; i++) {
      const j = (i + 1) % (xy.length / 2);
      sum += xy[2 * i] * xy[2 * j + 1] - xy[2 * j] * xy[2 * i + 1];
    }
    return sum / 2;
  };

  // A cusp: a line that ends where an arc touches it and the loop turns back. The old corner is the
  // point of contact, which lies on the axis the two candidates for the new corner mirror about; its
  // side was read from noise, so the offset was refused for an end point at y = 0 and at y = -1e-9
  // and built for y = +1e-9.
  it('a cusp between a line and an arc: the corner is on the side the loop goes on to', () => {
    for (const y of [0, 1e-9, -1e-9]) {
      // the wedge between the line y = 0 and a circle of radius 5 that touches it at the origin
      const s = flat({ a: [-8, 0], o: [0, y], c: [0, 5], q: [-5, 5] }, [['l', { type: 'line', a: 'a', b: 'o' }], ['r', { type: 'arc', center: 'c', start: 'q', end: 'o' }], ['back', { type: 'line', a: 'q', b: 'a' }]]);
      for (const d of [-0.2, -0.05]) {
        const regions = moved(s, d);
        expect('code' in regions ? regions.message : '', `y ${y}, d ${d}`).toBe('');
        if ('code' in regions) continue;
        // the new corner is where the line y = |d| meets the circle of radius 5 + |d|, on the side of the wedge
        const corner = -Math.sqrt((5 - d) ** 2 - (5 + d) ** 2);
        const at = regions[0].outer.exact?.find((curve) => curve.key === 'r');
        expect(at).toMatchObject({ type: 'arc', radius: 5 - d });
        expect(at?.type === 'arc' ? at.from[0] : NaN).toBeCloseTo(corner, 6);
        expect(areaOf(regions)).toBeGreaterThan(0);
        expect(areaOf(regions)).toBeLessThan(areaOf(moved(s, d / 2) as Region[]));
      }
      // outwards the line and the circle part
      expect(moved(s, 0.2)).toMatchObject({ code: 'invalidProfile', refs: ['l', 'r'], message: expect.stringMatching(/no longer meet/) });
    }
  });

  it('a cusp between two arcs', () => {
    // two circles of radius 5 that touch at the origin from both sides of the y axis, closed far above
    const s = flat({ o: [0, 0], cl: [-5, 0], cr: [5, 0], tl: [-5, 5], tr: [5, 5] }, [['left', { type: 'arc', center: 'cl', start: 'o', end: 'tl' }], ['right', { type: 'arc', center: 'cr', start: 'tr', end: 'o' }], ['top', { type: 'line', a: 'tl', b: 'tr' }]]);
    const regions = moved(s, -0.2);
    expect('code' in regions ? regions.message : '').toBe('');
    if ('code' in regions) return;
    // the loop passes both arcs clockwise, so they grow to 5.2 and meet at x = 0, y = +sqrt(5.2² − 5²),
    // above the old corner: the end of `left` as the loop passes it
    const corner = regions[0].outer.exact?.find((curve) => curve.key === 'left');
    expect(corner).toMatchObject({ type: 'arc', radius: 5.2, forward: false });
    expect(corner?.type === 'arc' ? corner.to : []).toEqual([expect.closeTo(0, 9), expect.closeTo(Math.sqrt(5.2 ** 2 - 25), 9)]);
    // outwards the circles shrink away from each other, and from the line above them
    expect(moved(s, 0.2)).toMatchObject({ code: 'invalidProfile', message: expect.stringMatching(/no longer meet/) });
  });

  // A wall refused by the tests of its polylines named the keys of its outline (`R|ab`, `E|e`) in the
  // message and in `refs`, where a caller expects curves of the sketch.
  it('a wall refused for its polylines names the curves of the sketch', () => {
    const wall = (s: SketchFeature, ids: string[], thickness: number): Region[] | ProfileProblem => {
      const found = wallOutline(s, geometry(s), ids, thickness, MOVE);
      return 'code' in found ? found : outlineRegions(found.outline, found.nesting, 0.01, MOVE, found.curveOf);
    };
    const line = (a: string, b: string): Curve => ({ type: 'line', a, b });
    // the last line crosses the first
    const cross = flat({ a: [0, 0], b: [20, 0], c: [20, 10], d: [10, 10], e: [10, -10] }, [['ab', line('a', 'b')], ['bc', line('b', 'c')], ['cd', line('c', 'd')], ['de', line('d', 'e')]]);
    expect(wall(cross, ['ab', 'bc', 'cd', 'de'], 1)).toMatchObject({ refs: ['ab', 'de'], message: expect.stringMatching(/makes the curves "ab", "de" touch or cross/) });
    // the free end of the chain comes back to within the thickness of its start: an end is named by its curve
    const back = flat({ a: [0, 0], b: [20, 0], c: [20, 10], d: [0.5, 10], e: [0.5, 0.9] }, [['ab', line('a', 'b')], ['bc', line('b', 'c')], ['cd', line('c', 'd')], ['de', line('d', 'e')]]);
    const refused = wall(back, ['ab', 'bc', 'cd', 'de'], 2) as ProfileProblem;
    expect(refused.code).toBe('invalidProfile');
    expect(refused.refs.every((ref) => ['ab', 'bc', 'cd', 'de'].includes(ref as string))).toBe(true);
    expect(refused.message).not.toMatch(/[RLE]\|/);
    // a wall thinner than the tolerance: the two sides of its one curve
    const thin = flat({ a: [0, 0], b: [20, 0] }, [['ab', line('a', 'b')]]);
    expect(wall(thin, ['ab'], 1e-7)).toMatchObject({ refs: ['ab'], message: expect.stringMatching(/the (two sides of the )?curve "ab"/) });
  });
});

// The review of D46 (package 2c of D36), what needs no adapter.
describe('the hardware catalogs: the review of D46', () => {
  it('catalogTable takes catalogs, not any object', () => {
    // @ts-expect-error a map of numbers is no map of catalogs
    const wrong = (): unknown => catalogTable({ nuts: 7 }, 'nuts');
    expect(typeof wrong).toBe('function');
    expect(catalogTable(DATA_CATALOGS, 'hexNuts', 'M3')).toMatchObject({ rows: { M3: { acrossFlats: 5.5 } } });
    // the source of the inserts says where its check differs and where it has none
    expect(DATA_CATALOGS.heatSetInserts.source).toMatch(/0\.1 mm smaller at 5 \(M3\) and 6 \(M4\)/);
    expect(DATA_CATALOGS.heatSetInserts.source).toMatch(/for M4 with an outer diameter of 5 and 5\.5 no second source/);
  });
});

describe('the mechanism: the review of D49', () => {
  // Boxes 10 × 10 × 10 from meshes written by hand, one link each, in a chain of continuous joints
  // about Z (or of prismatic joints along Z), asked through the context of a query with a kernel
  // that counts its booleans and finds nothing shared.
  const infos: FaceInfo[] = Array.from({ length: 6 }, () => ({ planar: true, origin: [0, 0, 0], y: [0, 1, 0], normal: [0, 0, 1] }));
  const names = infos.map((_, i) => ({ feature: 'b', role: 'side', curve: String(i) }));
  const boxAt = (x: number, y: number): BodyResult => analyzeBody(prism([[x, y], [x + 10, y], [x + 10, y + 10], [x, y + 10]], 0, 10, (side) => 2 + side), names as never, infos, 0.01).result;
  const EMPTY: Solid = { positions: new Float32Array(0), triangles: new Uint32Array(0), faceIds: new Uint32Array(0) };
  let booleans = 0;
  const kernel = { boolean: () => (booleans++, EMPTY) } as unknown as SolidKernel;
  const memo = new Memo();
  // `ids` are the bodies, `perLink` how many bodies a link has; the joint `j<k>` moves the link `L<k>`
  const world = (ids: Id[], placed: (i: number) => BodyResult, perLink: number, joint: (k: number) => Joint) => {
    const bodies = Object.fromEntries(ids.map((id, i) => [id, placed(i)]));
    const links = Array.from({ length: Math.ceil(ids.length / perLink) }, (_, k) => `L${k}`);
    const section: Mechanism = {
      links: Object.fromEntries(links.map((link, k) => [link, { bodies: ids.slice(k * perLink, (k + 1) * perLink) }])),
      joints: Object.fromEntries(links.slice(1).map((link, k) => [`j${k + 1}`, { ...joint(k + 1), parent: links[k], child: link } as Joint])),
    };
    const document = { ...emptyDocument(), mechanism: section };
    const mechanism = DOCUMENT_SECTIONS.mechanism.evaluate(section, document, bodies, {}, { sketches: {} } as unknown as State).result;
    const evaluation = { bodies, faceSurfaces: [], faceNames: names, features: {}, parameters: {}, checks: {}, bodyProperties: {}, mechanism, threads: [] } as unknown as Evaluation;
    const internals = { document, state: { faceIds: new Map(), sketches: {} } as unknown as State };
    return (name: QueryName, args: object) => QUERIES[name].run(queryContext(name, evaluation, internals, { kernel, memo }), args as never);
  };

  it('a state asked again computes nothing, also with more links than eight (the memory of moved copies is sized by the links)', () => {
    const ids = Array.from({ length: 12 }, (_, i) => `b${String(i).padStart(2, '0')}`);
    const ask = world(ids, () => boxAt(0, 0), 1, () => ({ type: 'continuous', parent: '', child: '', axis: { kind: 'base', axis: 'Z' }, value: 0.05 }) as Joint);
    booleans = 0;
    expect(ask('interference', { threshold: 0.001 })).toMatchObject({ checked: 66, pairs: [] });
    expect(booleans).toBe(66); // every pair overlaps
    booleans = 0;
    ask('interference', { threshold: 0.001 });
    expect(booleans).toBe(0);
  });

  it('a pair whose bodies are far apart in the pose builds no moved mesh, for the collisions and for the gap', () => {
    const ids = Array.from({ length: 40 }, (_, i) => `b${String(i).padStart(2, '0')}`);
    const ask = world(ids, (i) => boxAt((i % 8) * 50, Math.floor(i / 8) * 50), 4, () => ({ type: 'prismatic', parent: '', child: '', axis: { kind: 'base', axis: 'Z' }, lower: 0, upper: 1000, value: 500 }) as Joint);
    const built = POSE_STATS.meshesMoved;
    booleans = 0;
    expect(ask('interference', { threshold: 0.001 })).toMatchObject({ checked: 780, pairs: [] });
    expect(ask('gap', { within: 5, maxPairs: 50 })).toMatchObject({ checked: 780, apart: 780 });
    expect([POSE_STATS.meshesMoved - built, booleans]).toEqual([0, 0]);
  });

  it('the note of a pose lists the joints that move the model, with the values they move it by', () => {
    const doc = base9({ ...ARM9, joints: { ...ARM9.joints, shoulder: { ...ARM9.joints.shoulder, value: 0.5 }, elbow: { ...ARM9.joints.elbow, value: 0.3 } } }, [{ name: 'q', expr: '3' }]);
    const layout = { sketches: { layout: { frame: BASE.XY, geometry: { points: { shoulder: { x: 0, y: 0 }, elbow: { x: 120, y: 0 } } } } } } as unknown as State;
    const of = (d: Document) => DOCUMENT_SECTIONS.mechanism.evaluate(d.mechanism, d, {}, evaluateParameters(d.parameters), layout).result;
    expect(poseNote(of(doc), doc.mechanism)).toEqual({ pose: { shoulder: 0.5, elbow: 0.3 } });
    // the elbow out of its limits by a parameter: in error, it moves nothing; the out-of-range number is not listed
    const out = { ...doc, mechanism: { ...doc.mechanism, joints: { ...doc.mechanism.joints, elbow: { ...doc.mechanism.joints.elbow, expressions: { value: 'q' } } } } };
    expect(poseNote(of(out), out.mechanism)).toEqual({ pose: { shoulder: 0.5 } });
    // the shoulder out of its limits: the elbow beyond it moves nothing a query reads either
    const blocked = { ...doc, mechanism: { ...doc.mechanism, joints: { ...doc.mechanism.joints, shoulder: { ...doc.mechanism.joints.shoulder, expressions: { value: 'q' } } } } };
    expect(poseNote(of(blocked), blocked.mechanism)).toBeUndefined();
  });

  it('a body beyond two joints without a motion: the text names both, the nearest the root first, and one step of its hint reads the body', () => {
    const turned = base9({ links: ARM9.links, joints: { shoulder: { ...ARM9.joints.elbow, parent: 'base', child: 'upper', axis: { kind: 'sketchPoint', sketch: 'layout', point: 'shoulder' }, value: 0.5 }, elbow: { ...ARM9.joints.elbow, value: 0.3 } } });
    const of = (d: Document) => DOCUMENT_SECTIONS.mechanism.evaluate(d.mechanism, d, {}, {}, { sketches: {} } as unknown as State).result;
    const text = blockedText(turned.mechanism, of(turned), 'forearm');
    expect(text).toMatch(/^the pose of the body "forearm" is not known: the joints "shoulder", "elbow" have no motion \("shoulder": brokenReference: .*; "elbow": brokenReference: .*\)\. The bodies beyond them can be read with these joints at zero, which writes nothing: after: \{ "type": "setPose", "values": \{ "shoulder": 0, "elbow": 0 \} \}; or as modelled/);
    const atZero = applyCommand(turned, { type: 'setPose', values: { shoulder: 0, elbow: 0 } });
    expect(of(atZero).links.forearm.blockedBy).toBeUndefined();
    // a joint whose limits do not allow zero: no hint of a pose, only the model as modelled
    const away = base9({ links: ARM9.links, joints: { shoulder: { ...ARM9.joints.elbow, parent: 'base', child: 'upper', lower: 0.2, upper: 1, value: 0.5 } } });
    expect(blockedText(away.mechanism, of(away), 'upper')).toMatch(/The bodies beyond it can be read as modelled with geometry: 'modelled'$/);
  });

  it('setPose with the expression the value already has keeps it without evaluation, as setJoint does', () => {
    const doc = applyCommand(base9(ARM9, [{ name: 'q', expr: '0.5' }]), { type: 'setPose', values: { elbow: 'q' } });
    const broken = applyCommand(doc, { type: 'removeParameter', name: 'q' });
    expect(applyCommand(broken, { type: 'setPose', values: { elbow: ' q ' } })).toBe(broken);
    expect(() => applyCommand(broken, { type: 'setPose', values: { elbow: 'q * 2' } })).toThrow(/unknown name "q"/);
  });

  it('the identity every root link shares as its transform cannot be changed', () => {
    expect([Object.isFrozen(IDENTITY), Object.isFrozen(IDENTITY.matrix), Object.isFrozen(IDENTITY.matrix[0]), Object.isFrozen(IDENTITY.translation)]).toEqual([true, true, true, true]);
    expect(() => {
      IDENTITY.translation[0] = 5;
    }).toThrow(TypeError);
  });
});

// The arm of the engine test of the mechanism: the extrusions `base`, `upper`, `forearm`, the sketch
// `layout`, and three links with two revolute joints, the elbow about a point of `layout`.
const extrusion9 = (id: string) => ({ id, name: id, suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: 's', regions: [{ outerLoop: ['c'] }] }, extent: { type: 'distance', start: 0, distance: 8 }, operation: 'new' });
const ARM9: Mechanism = {
  links: { base: { bodies: ['base'] }, upper: { bodies: ['upper'] }, forearm: { bodies: ['forearm'] } },
  joints: {
    shoulder: { type: 'revolute', parent: 'base', child: 'upper', axis: { kind: 'base', axis: 'Z' }, lower: -1, upper: 1, value: 0 },
    elbow: { type: 'revolute', parent: 'upper', child: 'forearm', axis: { kind: 'sketchPoint', sketch: 'layout', point: 'elbow' }, lower: -2, upper: 2, value: 0 },
  },
};
const base9 = (mechanism: unknown, parameters: object[] = []): Document =>
  validateDocument({ ...JSON.parse(JSON.stringify(emptyDocument())), parameters, features: [extrusion9('base'), extrusion9('upper'), extrusion9('forearm'), { ...emptySketch('layout', 'layout', { kind: 'base', plane: 'XY' }), points: { shoulder: { x: 0, y: 0 }, elbow: { x: 120, y: 0 } } }], mechanism });

describe('the second opinion of the kernel: the review of D50', () => {
  // Two blocks 10 mm apart along X that overlap by 1 mm, from meshes written by hand, and a kernel
  // whose intersection answers with the block they share and counts its calls.
  const block = (x: number, width: number, face: number): Solid => prism([[x, 0], [x + width, 0], [x + width, 10], [x, 10]], 0, 10, () => face);
  const bodyOf = (solid: Solid, face: number): BodyResult => ({ solid, faces: [0, 1, face].map((id) => ({ id, planar: true })), edges: [], volume: 0, bounds: { min: [Math.min(...solid.positions.filter((_, i) => i % 3 === 0)), 0, 0], max: [Math.max(...solid.positions.filter((_, i) => i % 3 === 0)), 10, 10] } });
  const [a, b] = [bodyOf(block(0, 10, 2), 2), bodyOf(block(9, 10, 3), 3)];
  const calls = { boolean: 0, asComputed: 0 };
  const answering: SolidKernel = {
    boolean: () => (calls.boolean++, block(9, 1, 3)),
    intersectionAsComputed: () => (calls.asComputed++, { unverified: block(9, 1, 3) }),
    triangulate: () => new Uint32Array(),
  };
  const ask = (threshold: number) => interferenceReport({ A: a, B: b }, undefined, threshold, 0.01, () => ({ a, b }), (x, y) => sharedBy(answering, x, y, 0.01));

  it('a report of a pair the kernel answers has no field `cleared`, and the threshold moves the pair between no list and `pairs` without the second opinion', () => {
    const colliding = ask(0.001);
    expect(Object.keys(colliding)).toEqual(['pairs', 'fits', 'failed', 'checked']);
    expect(colliding.pairs).toEqual([{ a: 'A', b: 'B', volume: expect.closeTo(100, 4), depth: expect.closeTo(1, 4) }]);
    const below = ask(200);
    expect(Object.keys(below)).toEqual(['pairs', 'fits', 'failed', 'checked']);
    expect([below.pairs, below.fits, below.failed]).toEqual([[], [], []]);
    expect(calls).toEqual({ boolean: 2, asComputed: 0 });
  });
});

describe('the numbers, texts and arcs of an export: the review of D54', () => {
  it('decimals with no places keeps the zeros of a whole number', () => {
    expect([100, 1050, 0, -0, 2.5, -7].map((value) => decimals(value, 0))).toEqual(['100', '1050', '0', '0', '3', '-7']);
    expect(decimals(1.5, 3)).toBe('1.5');
  });

  it('float32Text refuses a finite number beyond the range of a float32 instead of writing "Infinity"', () => {
    for (const value of [1e39, -1e39]) expect(() => float32Text(value)).toThrow(QueryFailure);
  });

  it('a tab, a line feed or a carriage return in a name is written as a space, which lib3mf reads', () => {
    expect(xmlText('Lid\tA\nB\rC')).toBe('Lid A B C');
    expect(xmlText('x\ty')).not.toContain('&#');
  });

  it('the number of pieces of an arc allows for the precision of its ends', () => {
    const slack = sweepSlack(8.5e-5, 5); // a slot about 85 mm from the origin, radius 5
    for (const off of [-6.45e-7, 5.87e-7]) expect(piecesOfArc(Math.PI + off, slack)).toBe(2);
    expect(piecesOfArc(Math.PI + 5.87e-7)).toBe(3); // without it, as before the review
    expect(piecesOfArc(Math.PI + 0.01, slack)).toBe(3);
    expect(sweepSlack(1e-6, 0)).toBe(0);
  });
});

describe('the grid: the review of D53', () => {
  const XY = { kind: 'base', plane: 'XY' } as const;
  const X = { kind: 'base', axis: 'X' } as const;
  const Y = { kind: 'base', axis: 'Y' } as const;
  // a body A and a pattern P of it with the given transform
  const withPattern = (transform: object): Document => {
    const commands: Command[] = [
      { type: 'addFeature', feature: emptySketch('S', 'S', XY) },
      { type: 'addCurve', sketch: 'S', id: 'c', curve: { type: 'circle', center: 'origin' }, radius: 5 },
      { type: 'addFeature', feature: { id: 'A', name: 'A', suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: 'S', regions: [{ outerLoop: ['c'] }] }, extent: { type: 'distance', start: 0, distance: 2 }, operation: 'new' } },
      { type: 'addFeature', feature: { id: 'P', name: 'P', suppressed: false, type: 'pattern', source: { type: 'body', body: 'A' }, transform } as never },
    ];
    return commands.reduce(applyCommand, emptyDocument());
  };
  const row = { type: 'linear', direction: X, count: 3, span: { type: 'spacing', spacing: 5 } };

  // the test of the fields checked only that each read field is listed, not the conditions
  it('the conditions of the registry give exactly the fields the validator reads, for every kind and both spans of a grid', () => {
    for (const transform of [
      row,
      { ...row, span: { type: 'length', length: 20 } },
      { ...row, second: { direction: Y, count: 2, span: { type: 'spacing', spacing: 7 } } },
      { ...row, span: { type: 'length', length: 20 }, second: { direction: Y, count: 2, span: { type: 'length', length: 30 } } },
      { type: 'circular', axis: { kind: 'base', axis: 'Z' }, count: 4, span: { type: 'angle', angle: 1 } },
      { type: 'mirror', plane: { kind: 'base', plane: 'YZ' } },
    ]) {
      const f = withPattern(transform).features[2];
      const listed = FEATURE_TYPE_INFO.pattern.fields.filter((field) => !field.when || atPath(f, field.when.path) === field.when.equals);
      expect(fieldsOf(f).map((field) => [field.path, field.spec])).toEqual(listed.map((field) => [field.path, field.spec]));
    }
  });

  // `second: null` in a feature was refused with the Czech message of a generic object
  it('a feature with `second: null` is refused in English: a row leaves the field out', () => {
    expect(() => withPattern({ ...row, second: null })).toThrow(/transform\.second: an object \{ direction, count, span \} is expected; leave the field out for a row/);
    const doc = withPattern(row);
    const saved = JSON.parse(JSON.stringify(doc));
    saved.features[2].transform.second = null;
    expect(() => validateDocument(saved)).toThrow(/leave the field out for a row/);
    // removing it by a patch stays accepted
    expect(applyCommand(doc, { type: 'updateFeature', id: 'P', patch: { transform: { second: null } } } as Command).features[2]).toEqual(doc.features[2]);
  });
});

// ---------------------------------------------------------------- the parts list (D57)

describe('the review of D57: the count of holes', () => {
  type V = [number, number, number];
  const unit = (v: V): V => {
    const length = Math.hypot(...v);
    return [v[0] / length, v[1] / length, v[2] / length];
  };
  const crossOf = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const plus = (a: V, b: V, by = 1): V => [a[0] + by * b[0], a[1] + by * b[1], a[2] + by * b[2]];
  const doc = { ...emptyDocument(), features: [{ id: 'h', name: 'h', suppressed: false, type: 'hole' } as never] };
  // One cut per body: a triangle with two corners on the line and a surface of the given kind.
  interface Given {
    surface: { kind: 'cylinder'; origin: V; axis: V; radius: number } | { kind: 'cone'; apex: V; axis: V; halfAngle: number };
    corners: V[];
  }
  const inputs = (cuts: Given[]) => ({
    bodies: Object.fromEntries(cuts.map((cut, i) => [`b${i}`, { solid: { positions: Float32Array.from(cut.corners.flat()), triangles: Uint32Array.from([0, 1, 2]), faceIds: Uint32Array.from([i]) }, faces: [{ id: i }] }])),
    names: cuts.map((_, i) => ({ feature: 'h', role: 'holeBore' as const, point: `p${i}` })),
    surface: (_body: string, face: number) => cuts[face].surface,
  });
  const counted = (cuts: Given[]): number | undefined => {
    const { bodies, names, surface } = inputs(cuts);
    return holeCounts(doc, bodies, names, surface).get('h');
  };

  it('a surface point that is not finite is no cut, and the others are still joined', () => {
    const along = (z0: number): V[] => [[1, 0, z0], [1, 0, z0 + 5], [2, 0, z0 + 5]];
    for (const bad of [Infinity, NaN]) {
      const cuts: Given[] = [
        { surface: { kind: 'cylinder', origin: [0, 0, 0], axis: [0, 0, 1], radius: 1 }, corners: along(0) },
        { surface: { kind: 'cylinder', origin: [0, 0, 5], axis: [0, 0, 1], radius: 1 }, corners: along(5) },
        { surface: { kind: 'cylinder', origin: [bad, 0, 0], axis: [1, 0, 0], radius: 1 }, corners: along(0) },
      ];
      // before the fix the cut at infinity made the bound NaN and nothing was joined: 3
      expect(counted(cuts), String(bad)).toBe(1);
    }
  });

  it('the comparison of sorted lines counts as the comparison of all pairs: random near lines, leaning up to the tolerance, far along, far out', () => {
    // all pairs, written out as calls.ts of the design has them
    const reference = (cuts: Given[]): number => {
      const lines = cuts.map((cut) => {
        const point = cut.surface.kind === 'cylinder' ? cut.surface.origin : cut.surface.apex;
        const direction = unit(cut.surface.axis);
        let [from, to] = [Infinity, -Infinity];
        const reach: V = [0, 0, 0];
        for (const corner of cut.corners) {
          const at: V = [Math.fround(corner[0]), Math.fround(corner[1]), Math.fround(corner[2])];
          const t = (at[0] - point[0]) * direction[0] + (at[1] - point[1]) * direction[1] + (at[2] - point[2]) * direction[2];
          [from, to] = [Math.min(from, t), Math.max(to, t)];
          for (let axis = 0; axis < 3; axis++) reach[axis] = Math.max(reach[axis], Math.abs(at[axis]));
        }
        return { point, direction, from, to, reach };
      });
      type Line = (typeof lines)[number];
      const length = (v: V): number => Math.hypot(...v);
      const sameLine = (a: Line, b: Line): boolean => length(crossOf(a.direction, b.direction)) <= 1e-4 && length(crossOf(plus(b.point, a.point, -1), a.direction)) <= Math.max(1e-6, 1e-9 * Math.max(length(crossOf(a.point, a.direction)), length(crossOf(b.point, b.direction))));
      const touch = (a: Line, b: Line): boolean => {
        const offset = (b.point[0] - a.point[0]) * a.direction[0] + (b.point[1] - a.point[1]) * a.direction[1] + (b.point[2] - a.point[2]) * a.direction[2];
        const alike = a.direction[0] * b.direction[0] + a.direction[1] * b.direction[1] + a.direction[2] * b.direction[2] > 0;
        const [from, to] = alike ? [offset + b.from, offset + b.to] : [offset - b.to, offset - b.from];
        const precision = Math.max(1e-6, 1e-6 * a.direction.reduce((sum, part, axis) => sum + Math.abs(part) * Math.max(a.reach[axis], b.reach[axis]), 0));
        return from <= a.to + precision && a.from <= to + precision;
      };
      const group = lines.map((_, i) => i);
      const find = (i: number): number => (group[i] === i ? i : (group[i] = find(group[i])));
      for (let a = 0; a < lines.length; a++) for (let b = a + 1; b < lines.length; b++) if (sameLine(lines[a], lines[b]) && touch(lines[a], lines[b])) group[find(a)] = find(b);
      return new Set(lines.map((_, i) => find(i))).size;
    };
    let seed = 1;
    const random = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const direction = (): V => unit([random() * 2 - 1, random() * 2 - 1, random() * 2 - 1]);
    let joined = 0;
    for (let trial = 0; trial < 1500; trial++) {
      const far = [1, 1e3, 1e5, 1e7, 1e9][trial % 5];
      const base = direction();
      const middle: V = [(random() * 2 - 1) * far, (random() * 2 - 1) * far, (random() * 2 - 1) * far];
      const cuts: Given[] = Array.from({ length: 2 + Math.floor(random() * 8) }, (_, i) => {
        const lean = i === 0 || random() < 0.3 ? 0 : (random() < 0.5 ? 0.9999 : random()) * 1e-4;
        const about = unit(crossOf(base, direction()));
        let axis = plus([base[0] * Math.cos(lean), base[1] * Math.cos(lean), base[2] * Math.cos(lean)], crossOf(about, base), Math.sin(lean));
        if (random() < 0.5) axis = [-axis[0], -axis[1], -axis[2]];
        const precision = Math.max(1e-6, 1e-9 * far);
        const point = plus(plus(middle, base, (random() * 2 - 1) * far * 3), unit(crossOf(base, direction())), (random() < 0.5 ? 0.5 : random()) * precision);
        const half = far * 10 + 10;
        const corners = [plus(middle, axis, -half), plus(middle, axis, half), plus(plus(middle, axis, half), unit(crossOf(axis, [0.3, 0.5, 0.7])))];
        return { surface: random() < 0.5 ? { kind: 'cylinder', origin: point, axis, radius: 1 } : { kind: 'cone', apex: point, axis, halfAngle: 0.5 }, corners };
      });
      const expected = reference(cuts);
      if (expected < cuts.length) joined++;
      expect(counted(cuts), `trial ${trial}`).toBe(expected);
    }
    // the test tests something: most features join some of their cuts
    expect(joined).toBeGreaterThan(1000);
  });
});

describe('the review of D59: the drive of a joint', () => {
  // A document with the sketch `layout` and two links on a joint with a drive, loaded as a file is.
  const layout = { id: 'layout', name: 'layout', suppressed: false, type: 'sketch', plane: { kind: 'base', plane: 'XY' }, points: { elbow: { x: 120, y: 0 } }, radii: {}, curves: {}, constraints: {}, external: {}, solved: { inputs: '', external: {} } };
  const elbow = { type: 'revolute', parent: 'upper', child: 'forearm', axis: { kind: 'base', axis: 'Z' }, lower: -1, upper: 1, value: 0, effort: 1100, velocity: 6.2 };
  const doc = () => validateDocument({ ...JSON.parse(JSON.stringify(emptyDocument())), features: [layout], mechanism: { links: { upper: { bodies: [] }, forearm: { bodies: [] } }, joints: { elbow } } });

  it('a setPose or a setJoint that changes nothing returns the section as it was: the value keeps its place before the drive', () => {
    const before = doc();
    expect(applyCommand(before, { type: 'setPose', values: { elbow: 0 } }).mechanism).toBe(before.mechanism);
    expect(applyCommand(before, { type: 'setJoint', id: 'elbow', joint: elbow as never }).mechanism).toBe(before.mechanism);
    // a value that changes keeps the canonical order of the fields, so setting it back is no change either
    const posed = applyCommand(before, { type: 'setPose', values: { elbow: 0.5 } });
    expect(Object.keys(posed.mechanism.joints.elbow)).toEqual(['type', 'parent', 'child', 'axis', 'lower', 'upper', 'value', 'effort', 'velocity']);
    expect(applyCommand(posed, { type: 'setJoint', id: 'elbow', joint: { ...elbow, value: 0.5 } as never }).mechanism).toBe(posed.mechanism);
  });
});

describe('the review of D61: the generators of 5d', () => {
  const XY: Frame = { origin: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], normal: [0, 0, 1] };
  const disc = (params: Record<string, number>, chordTolerance = 0.01) => generateProfile('cycloidalDisc', { operands: { circle: { kind: 'circle', center: [0, 0], radius: params.R ?? 25 } }, params: { pins: 12, pinRadius: 2.5, eccentricity: 1, ...params }, refs: {}, frame: XY, chordTolerance });
  const pulley = (teeth: number, chordTolerance: number) => generateProfile('gt2Pulley', { operands: { center: { kind: 'point', at: [0, 0] } }, params: { teeth }, refs: {}, frame: XY, chordTolerance });

  it('a pulley too large is refused before its polygon exists, with the count it would have', () => {
    for (const tolerance of [1e-6, 1e-9, 1e-12]) {
      const started = performance.now();
      const result = pulley(500, tolerance);
      expect(performance.now() - started).toBeLessThan(50);
      expect(result.ok ? '' : result.message).toMatch(new RegExp(`the generated profile has \\d+ points, more than ${MAX_PROFILE_POINTS}; lower the number of grooves`));
    }
    // the count told beforehand is that of the polygon: the same points in every groove, and the
    // polygon at a tolerance where it is built has the count of its grooves times that
    const refused = pulley(500, 1e-4);
    expect(refused.ok ? 0 : Number(refused.message.match(/has (\d+) points/)?.[1]) % 500).toBe(0);
  });

  it('the disc at the edge of undercut builds; a hair closer it is refused near the limit, not past it', () => {
    const limit = smallestCurvatureRadius(25, 2, 12);
    const edge = disc({ eccentricity: 2, pinRadius: 2.5737 });
    expect(edge.ok).toBe(true);
    if (edge.ok) expect(25 - edge.regions[0].outer.xy[0]).toBeLessThan(limit);
    for (const hair of [1e-6, 1e-7, 1e-9]) {
      const result = disc({ eccentricity: 2, pinRadius: limit - hair });
      expect(result.ok ? '' : result.message).toMatch(/the disc is within the chord tolerance of the limit of undercut .* within 50000 points; lower the pin radius or the eccentricity/);
    }
  });

  it('a disc too fine for the limit of points says so without a count it did not reach, and without fewer than three pins', () => {
    const three = disc({ pins: 3, R: 10, pinRadius: 1, eccentricity: 0.5 }, 1e-9);
    expect(three.ok ? '' : three.message).toBe('the disc would need more than 50000 points to keep its chords within the chord tolerance; raise the chord tolerance of the document (the command setSettings)');
    const many = disc({ pins: 500, R: 600, pinRadius: 2, eccentricity: 1 }, 1e-7);
    expect(many.ok ? '' : many.message).toMatch(/would need more than 50000 points .*raise the chord tolerance of the document \(the command setSettings\) or lower the number of pins$/);
  });
});

// ---------------------------------------------------------------- the review of 3b (D55)

describe('the import of a mesh: regressions of the review of 3b (D55)', async () => {
  const { storedMesh } = await import('../src/mesh');
  const { importMesh } = await import('../src/import/index');
  const { toStl } = await import('../src/solid');
  type Box = number[];
  // an axis-aligned box as corners, outwards or inside out
  const box = (min: number[], max: number[], outward = true): Box => {
    const out: Box = [];
    for (let k = 0; k < 3; k++) {
      const [u, v] = [(k + 1) % 3, (k + 2) % 3];
      for (const high of [false, true]) {
        const at = (a: boolean, b: boolean): number[] => {
          const p = [0, 0, 0];
          p[k] = high ? max[k] : min[k];
          p[u] = a ? max[u] : min[u];
          p[v] = b ? max[v] : min[v];
          return p;
        };
        const [p00, p10, p11, p01] = [at(false, false), at(true, false), at(true, true), at(false, true)];
        out.push(...(high === outward ? [p00, p10, p11, p00, p11, p01] : [p00, p11, p10, p00, p01, p11]).flat());
      }
    }
    return out;
  };
  const stl = (corners: Box): Uint8Array => {
    const count = corners.length / 9;
    return toStl([{ positions: Float32Array.from(corners), triangles: Uint32Array.from({ length: 3 * count }, (_, i) => i), faceIds: new Uint32Array(count) }]);
  };
  const solver = { solve: () => ({ status: 'failed', points: {}, radii: {}, degreesOfFreedom: 0, conflicting: [], redundant: [] }) } as never;
  const newEngine = () => createEngine({ solver, kernel: {} as never });
  const XY = { kind: 'base', plane: 'XY' } as const;
  const TETRA = storedMesh({ positions: Float32Array.from([0, 0, 0, 10, 0, 0, 0, 10, 0, 0, 0, 10]), triangles: Uint32Array.from([0, 2, 1, 0, 1, 3, 1, 2, 3, 0, 3, 2]) });
  const ok = (engine: ReturnType<typeof newEngine>, command: Command) => {
    const result = engine.execute(command);
    if (!result.ok) throw new Error(result.error.message);
    return result.state;
  };

  it('six features placing one stored mesh keep their bodies across an edit before them (the kept solids are per feature)', () => {
    const engine = newEngine();
    const ids = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6'];
    const before = ok(engine, {
      type: 'batch',
      commands: [{ type: 'addMesh', id: 'servo', mesh: TETRA }, ...ids.map((id, i): Command => ({ type: 'addFeature', feature: { id, name: id, suppressed: false, type: 'mesh', mesh: 'servo', placement: { frame: XY, x: 20 * i } } }))],
    });
    const after = ok(engine, { type: 'addFeature', feature: { id: 'p', name: 'p', suppressed: false, type: 'plane', base: XY, offset: 3 }, index: 0 });
    expect(ids.map((id) => after.evaluation.bodies[id].solid === before.evaluation.bodies[id].solid)).toEqual(ids.map(() => true));
  });

  it('the remembered step of a mesh feature is reused through its input: an unrelated change after a write-back recomputes nothing', () => {
    const engine = newEngine();
    ok(engine, { type: 'batch', commands: [{ type: 'addMesh', id: 'servo', mesh: TETRA }, { type: 'setParameter', name: 'h', expr: '5' }, { type: 'addFeature', feature: { id: 'm', name: 'm', suppressed: false, type: 'mesh', mesh: 'servo', placement: { frame: XY, z: 'h' as never } } }] });
    const first = engine.getState();
    expect(first.document.features[0]).toMatchObject({ placement: { z: 5 } }); // written back: a new feature object
    const other = ok(engine, { type: 'setParameter', name: 'unused', expr: '2' });
    expect(other.evaluation.features.m).toBe(first.evaluation.features.m);
    expect(other.evaluation.bodies.m).toBe(first.evaluation.bodies.m);
  });

  it('a part inside out in the hollow of a solid is turned over (a second level of turning), not refused', () => {
    // a box, its hollow (inwards, correct) and a part in the hollow written inside out
    const corners = [...box([0, 0, 0], [30, 30, 30]), ...box([5, 5, 5], [25, 25, 25], false), ...box([10, 10, 10], [20, 20, 20], false)];
    const outcome = importMesh('stl', stl(corners));
    if (!outcome.ok) throw new Error(outcome.error.message);
    expect(outcome.report).toMatchObject({ shells: 3, cavities: 1, turned: 1 });
    expect(outcome.report.volume).toBeCloseTo(27000 - 8000 + 1000, 6);
    // and the inverted box with the same inside: turned with what it contains, the part then on its own
    const inverted = [...box([0, 0, 0], [30, 30, 30], false), ...box([5, 5, 5], [25, 25, 25]), ...box([10, 10, 10], [20, 20, 20], false)];
    const again = importMesh('stl', stl(inverted));
    if (!again.ok) throw new Error(again.error.message);
    expect(again.report.volume).toBeCloseTo(20000, 6);
  });

  it('turning many shells over takes one pass over their containers: 4000 boxes, half inside out', () => {
    const corners: number[] = [];
    for (let i = 0; i < 4000; i++) corners.push(...box([3 * (i % 64), 3 * Math.floor(i / 64), 0], [3 * (i % 64) + 1, 3 * Math.floor(i / 64) + 1, 1], i % 2 === 0));
    const started = performance.now();
    const outcome = importMesh('stl', stl(corners));
    if (!outcome.ok) throw new Error(outcome.error.message);
    expect(outcome.report).toMatchObject({ shells: 4000, turned: 2000 });
    expect(outcome.report.volume).toBeCloseTo(4000, 3);
    expect(performance.now() - started).toBeLessThan(20_000); // a generous bound: it was quadratic
  });

  it('the ASCII reader: `solid` in any case, a coordinate only as a decimal number, the limit said as "more than"', () => {
    const ascii = (head: string, coordinate = '0') => new TextEncoder().encode(`${head}\n${[0, 1, 2, 3].map(() => `facet normal 0 0 1 outer loop vertex ${coordinate} 0 0 vertex 1 0 0 vertex 0 1 0 endloop endfacet`).join('\n')}\nendsolid`);
    expect(importMesh('stl', ascii('SOLID part'))).toMatchObject({ ok: false, error: { code: 'notASolid' } }); // read, then refused as no solid
    expect(importMesh('stl', ascii('solid part', '0x1A'))).toMatchObject({ ok: false, error: { code: 'unreadable', message: expect.stringContaining('"0x1A"') } });
    expect(importMesh('stl', ascii('solid part', '1e2'))).toMatchObject({ ok: false, error: { code: 'notASolid' } });
  });

  it('a load refuses a stored mesh with more triangles than its limit before it decodes it', () => {
    const big = { positions: TETRA.positions, triangles: 'A'.repeat(16 * 100_000 + 4) };
    expect(() => validateDocument({ ...emptyDocument(), meshes: { big } })).toThrow(/document\.meshes\.big: the mesh has more than 100000 triangles/);
  });
});

describe('review of 3c (D62): inserting another document', () => {
  // a part with the extrusion `ring` and a pattern of its body, `p/1`
  const XYPLANE = { kind: 'base', plane: 'XY' } as const;
  const part = (): Document =>
    JSON.parse(
      JSON.stringify({
        ...emptyDocument(),
        parameters: [{ name: 'D', expr: '22' }],
        features: [
          emptySketch('S', 'S', XYPLANE),
          { id: 'ring', name: 'Ring', suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: 'S', regions: [{ outerLoop: ['outer'] }] }, extent: { type: 'distance', start: 0, distance: 7 }, operation: 'new' },
          { id: 'p', name: 'Copies', suppressed: false, type: 'pattern', source: { type: 'body', body: 'ring' }, transform: { type: 'linear', direction: { kind: 'base', axis: 'X' }, count: 2, span: { type: 'spacing', spacing: 30 } } },
        ],
      }),
    );
  const insertion = (more: Record<string, unknown> = {}): Command => ({ type: 'addFeature', feature: { id: 'b1', name: 'b1', suppressed: false, type: 'insert', document: 'a', placement: { frame: XYPLANE }, ...more } as never });
  const stored = (): Document => [{ type: 'addDocument', id: 'a', document: part() } as Command, { type: 'addDocument', id: 'other', document: { ...part(), parameters: [] } } as Command].reduce(applyCommand, emptyDocument());

  it('a listed body is checked by a command as setBodyProperties checks it, and again for another stored document', () => {
    expect(() => applyCommand(stored(), insertion({ bodies: ['typo'] }))).toThrow(/addFeature\.feature\.bodies\[0\]: the stored document "a" cannot make the body "typo"/);
    const doc = applyCommand(stored(), insertion({ bodies: ['p/1'] }));
    expect(() => applyCommand(doc, { type: 'updateFeature', id: 'b1', patch: { bodies: ['ring', 'typo'] } })).toThrow(/updateFeature\.patch\.bodies\.1: the stored document "a" cannot make the body "typo"/);
    // the list stays valid for another stored document that makes the same bodies
    expect((applyCommand(doc, { type: 'updateFeature', id: 'b1', patch: { document: 'other' } }).features[0] as { document: string }).document).toBe('other');
    // a load checks the form only: a list the stored document lost by a revision is the recompute's error
    expect(validateDocument(JSON.parse(JSON.stringify({ ...doc, features: [{ ...doc.features[0], bodies: ['typo'] }] }))).features[0]).toMatchObject({ bodies: ['typo'] });
    expect(featureRefs(doc.features[0])).toEqual([]);
  });

  it('the key of an inserted face is kept by its name object and is the key computed afresh', () => {
    const name: FaceName = { feature: 'kit/b/ring', role: 'endCap', copy: [{ pattern: 'kit/b/p', index: 1 }] };
    const first = faceKey(name);
    expect(faceKey(name)).toBe(first);
    expect(faceKey({ ...name })).toBe(first);
    expect(first).toBe('kit/' + JSON.stringify('b/' + JSON.stringify('ring/endCap/@p:1')));
  });
});

describe('the midplane: the review of D60', () => {
  // The product of two perpendicular normals turned about an oblique axis is noise of either sign;
  // the bisector chosen at a right angle depended on it and could flip on an unrelated edit.
  it('two perpendicular planes turned about an oblique axis give the n1 − n2 bisector at every angle', () => {
    const axis = [1, 2, 3].map((v) => v / Math.sqrt(14)) as Vec3;
    const turn = (v: Vec3, angle: number): Vec3 => {
      const [c, s] = [Math.cos(angle), Math.sin(angle)];
      const k = axis;
      const cross: Vec3 = [k[1] * v[2] - k[2] * v[1], k[2] * v[0] - k[0] * v[2], k[0] * v[1] - k[1] * v[0]];
      const dot = k[0] * v[0] + k[1] * v[1] + k[2] * v[2];
      return [0, 1, 2].map((i) => v[i] * c + cross[i] * s + k[i] * dot * (1 - c)) as Vec3;
    };
    const frame = (normal: Vec3, x: Vec3): Frame => ({ origin: [0, 0, 0], x, y: [normal[1] * x[2] - normal[2] * x[1], normal[2] * x[0] - normal[0] * x[2], normal[0] * x[1] - normal[1] * x[0]], normal });
    let noisy = 0;
    for (let degrees = 1; degrees < 360; degrees++) {
      const angle = (degrees * Math.PI) / 180;
      const [n1, n2] = [turn([1, 0, 0], angle), turn([0, 1, 0], angle)];
      if (n1[0] * n2[0] + n1[1] * n2[1] + n1[2] * n2[2] !== 0) noisy++;
      const mid = midplaneFrame(frame(n1, turn([0, 1, 0], angle)), frame(n2, turn([0, 0, 1], angle)));
      const expected = [0, 1, 2].map((i) => (n1[i] - n2[i]) / Math.SQRT2);
      mid.normal.forEach((value, i) => expect(Math.abs(value - expected[i])).toBeLessThan(1e-12));
    }
    expect(noisy).toBeGreaterThan(100); // the case is real: most turns leave noise in the product
  });
});

describe('the start of an extent at a plane: the design reviews of D66', () => {
  const FRAME: Frame = { origin: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], normal: [0, 0, 1] };
  // a plane through (0, 0, z) whose normal is turned from Z by `tilt` towards the direction `towards`
  const tilted = (z: number, tilt: number, towards = 0) => ({ point: [0, 0, z] as Vec3, normal: [Math.sin(tilt) * Math.cos(towards), Math.sin(tilt) * Math.sin(towards), Math.cos(tilt)] as Vec3 });
  const circleLoop = (cx: number, cy: number, r: number, n: number, start = 0): Loop => {
    const xy: number[] = [];
    for (let k = 0; k < n; k++) xy.push(cx + r * Math.cos(start + (2 * Math.PI * k) / n), cy + r * Math.sin(start + (2 * Math.PI * k) / n));
    return { xy, keys: xy.filter((_, i) => i % 2 === 0).map((_, k) => `c:${k}`), curves: xy.filter((_, i) => i % 2 === 0).map(() => 'c'), exact: [{ key: 'c', forward: true, type: 'circle', center: [cx, cy], radius: r, ccw: true }] };
  };
  const region = (outer: Loop): Region => ({ ref: { outerLoop: ['c'] }, outer, holes: [] });
  const levelOf = (plane: ReturnType<typeof tilted>, outline: ExactCurve[]) => planeLevel(plane, FRAME, outline);

  it('the exact circle, not the vertices of the regions: a spread under the tolerance on an octagon is over it on the circle (round 1)', () => {
    // a circle of radius 0.1 as an octagon with its vertices at multiples of π/4; the gradient points
    // between two of them, at π/8, so the octagon sees cos(π/8) of the circle's spread
    const tilt = Math.atan(1.04e-6 / 0.2);
    const loop = circleLoop(0, 0, 0.1, 8);
    const octagon: ExactCurve[] = [{ type: 'points', xy: loop.xy }];
    const vertices = levelOf(tilted(0, tilt, Math.PI / 8), octagon);
    expect('level' in vertices).toBe(true);
    expect(levelOf(tilted(0, tilt, Math.PI / 8), exactStart([region(loop)]))).toEqual({ detail: expect.stringMatching(/its level differs by 1.04e-6 mm/) });
    // accepted on the exact circle: every resampled ring of a taper (any vertices on the circle) stays within it
    const accepted = Math.atan(0.98e-6 / 0.2);
    const level = levelOf(tilted(0, accepted, Math.PI / 8), exactStart([region(loop)]));
    expect('level' in level).toBe(true);
    for (const n of [8, 23, 97]) {
      const ring = circleLoop(0, 0, 0.1, n, 0.3);
      const levels: number[] = [];
      for (let k = 0; k < ring.xy.length; k += 2) {
        const p = tilted(0, accepted, Math.PI / 8);
        levels.push(-(p.normal[0] * ring.xy[k] + p.normal[1] * ring.xy[k + 1]) / p.normal[2]);
      }
      if ('level' in level) for (const at of levels) expect(Math.abs(at - level.level)).toBeLessThanOrEqual(LENGTH_TOLERANCE / 2 + 1e-15);
    }
  });

  it('the ends of an arc are tested as points: an end joined off the circle widens the spread (round 2)', () => {
    // an arc of the circle of radius 1 whose end the profile joined 1e-4 outside the circle
    const tilt = Math.atan(0.99999e-6 / 2);
    const loop: Loop = {
      xy: [1.0001, 0, 0, 1, -1, 0],
      keys: ['v:a', 'c:1', 'v:b'],
      curves: ['arc', 'arc', 'line'],
      exact: [
        { key: 'arc', forward: true, type: 'arc', from: [1.0001, 0], to: [-1, 0], ends: ['a', 'b'], center: [0, 0], radius: 1, start: 0, sweep: Math.PI },
        { key: 'line', forward: true, type: 'line', from: [-1, 0], to: [1.0001, 0], ends: ['b', 'a'] },
      ],
    };
    const curves = exactStart([region(loop)]);
    expect(curves).toEqual([
      { type: 'circle', center: [0, 0], radius: 1 },
      { type: 'points', xy: [1.0001, 0, -1, 0] },
      { type: 'line', a: [-1, 0], b: [1.0001, 0] },
    ]);
    // the circle alone is within the tolerance; with the joined end it is not
    expect('level' in levelOf(tilted(0, tilt), [curves[0]])).toBe(true);
    expect(levelOf(tilted(0, tilt), curves)).toEqual({ detail: expect.stringMatching(/tilted against the sketch plane/) });
  });
});

describe('the review of the implementation of 6a (D64)', () => {
  // a box E1 from a rectangle l1..l4, and a sketch S2 on its top face with a point q and a projected line x1 and circle x2
  const run = (doc: Document, ...commands: Command[]): Document => commands.reduce(applyCommand, doc);
  const corners: [string, number, number][] = [
    ['p1', 0, 0],
    ['p2', 40, 0],
    ['p3', 40, 30],
    ['p4', 0, 30],
  ];
  const top = { feature: 'E1', role: 'endCap' } as const;
  const doc = run(
    emptyDocument(),
    { type: 'addFeature', feature: emptySketch('S1', 'S1', { kind: 'base', plane: 'XY' }) },
    ...corners.map(([id, x, y]): Command => ({ type: 'addPoint', sketch: 'S1', id, x, y })),
    ...corners.map(([id], i): Command => ({ type: 'addCurve', sketch: 'S1', id: `l${i + 1}`, curve: { type: 'line', a: id, b: corners[(i + 1) % 4][0] } })),
    { type: 'addFeature', feature: { id: 'E1', name: 'E1', suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: 'S1', regions: [{ outerLoop: ['l1', 'l2', 'l3', 'l4'] }] }, extent: { type: 'distance', start: 0, distance: 10 }, operation: 'new' } },
    { type: 'addFeature', feature: emptySketch('S2', 'S2', { kind: 'face', body: 'E1', face: top }) },
    { type: 'addPoint', sketch: 'S2', id: 'q', x: 5, y: 5 },
    { type: 'addExternal', sketch: 'S2', id: 'x1', ref: { type: 'edge', body: 'E1', edge: { a: top, b: { feature: 'E1', role: 'side', curve: 'l2' } }, kind: 'line' } },
    { type: 'addExternal', sketch: 'S2', id: 'x2', ref: { type: 'edge', body: 'E1', edge: { a: top, b: { feature: 'E1', role: 'startCap' } }, kind: 'circle' } },
  );

  it('the points of an entry for the rule of a constraint come from the registry of kinds: the ends of a projected line', () => {
    expect(() => applyCommand(doc, { type: 'addConstraint', sketch: 'S2', id: 'k', constraint: { type: 'midpoint', point: 'x1/a', line: 'x1' } })).toThrow(/the midpoint of a line cannot be its end/);
    expect(() => applyCommand(doc, { type: 'addConstraint', sketch: 'S2', id: 'k', constraint: { type: 'symmetric', a: 'q', b: 'x1/b', line: 'x1' } })).toThrow(/a symmetric point must not be an end of the axis/);
    // the centre of the projected circle is no point of the line (an own operand, so the rule really runs)
    expect(() => applyCommand(doc, { type: 'addConstraint', sketch: 'S2', id: 'k', constraint: { type: 'symmetric', a: 'q', b: 'x2/center', line: 'x1' } })).not.toThrow();
    expect(() => applyCommand(doc, { type: 'addConstraint', sketch: 'S2', id: 'k', constraint: { type: 'midpoint', point: 'q', line: 'x1' } })).not.toThrow();
  });

  it('a load refuses an entry of an unknown type and a malformed stored value with the texts of before', () => {
    const tampered = (change: (sketch: any) => void): unknown => {
      const copy = JSON.parse(JSON.stringify(doc));
      change(copy.features.find((f: Feature) => f.id === 'S2'));
      return copy;
    };
    expect(validateDocument(JSON.parse(JSON.stringify(doc)))).toEqual(doc);
    // the text lists the kinds (6b, D69, added `sketch`, and 6f, D72, `outline`; the value of a
    // projection from a sketch is a point, a line, a circle or an arc, and the text of an unknown form
    // says so)
    const unknown = 'external.x1: an entry of a sketch is the projection of an edge (`edge`), a mirror or pattern of the sketch (`pattern`), the projection of an entity of an earlier sketch (`sketch`) or an imported outline (`outline`)';
    expect(() => validateDocument(tampered((s) => (s.external.x1 = { type: 'ellipse', sketch: 'S1', entity: 'l1' })))).toThrow(unknown);
    expect(() => validateDocument(tampered((s) => (s.external.x1 = { body: 'E1' })))).toThrow(unknown);
    expect(() => validateDocument(tampered((s) => (s.solved.external = { x1: { kind: 'ellipse', center: [0, 0] } })))).toThrow(/solved\.external\.x1\.kind: point, line, circle or arc is expected/);
    // a stored point or arc never fits the projection of an edge
    expect(() => validateDocument(tampered((s) => (s.solved.external = { x1: { kind: 'point', at: [0, 0] } })))).toThrow(/does not match the projected geometry of the sketch/);
    expect(() => validateDocument(tampered((s) => (s.solved.external = { x2: { kind: 'arc', center: [0, 0], start: [1, 0], end: [0, 1] } })))).toThrow(/does not match the projected geometry of the sketch/);
    expect(() => validateDocument(tampered((s) => (s.solved.external = { x2: { kind: 'circle', center: [0, 0], radius: 0 } })))).toThrow(/solved\.external\.x2\.radius: the radius must be positive/);
    expect(() => validateDocument(tampered((s) => (s.solved.external = { x2: { kind: 'line', a: [0, 0], b: [1, 0] } })))).toThrow(/does not match the projected geometry of the sketch/);
    expect(validateDocument(tampered((s) => (s.solved.external = { x2: { kind: 'circle', center: [0, 0], radius: 2 } })))).toBeDefined();
  });
});

// The reviews of the design of 6d (D70): the cases of "Measured", F and G.
describe('the reviews of the design of 6d (D70): a spline in the profile', () => {
  const spline = (...points: string[]): Curve => ({ type: 'spline', points });
  const deg = (d: number): number => (d * Math.PI) / 180;

  it('a closed spline with a triangle of long lines at its point keeps its region (finding 1: both halves took one direction)', () => {
    for (const far of [16, 48, 96, 320]) {
      const s = sketch(
        { b1: [10, 0], b2: [30, 0], b3: [30, 20], b4: [10, 20], z1: [10 - far, -far * 1.3], z2: [10 - far, far * 1.3] },
        [
          ['s', spline('b1', 'b2', 'b3', 'b4', 'b1')],
          ['u1', line('b1', 'z1')],
          ['u2', line('z2', 'b1')],
          ['u3', line('z1', 'z2')],
        ],
      );
      const p = profile(s);
      expect(p.valid).toBe(true);
      expect(p.regions.map((r) => r.ref.outerLoop.join(','))).toEqual(['s', 'u1,u2,u3']);
    }
  });

  it('three control points at an end beside a line at 10°, and inside a spline as a corner of 10°, are valid at 0.01 and 1e-5 (G)', () => {
    const atEnd = sketch(
      { a: [0, 0], b: [0, 0], c: [0, 0], d: [10, 0], e: [20, 1], f: [10 * Math.cos(deg(10)), 10 * Math.sin(deg(10))] },
      [
        ['s', spline('a', 'b', 'c', 'd', 'e')],
        ['l', line('a', 'f')],
        ['m', line('f', 'e')],
      ],
    );
    const corner = sketch(
      { a: [0, 0], b: [10, 0], c: [10, 0], d: [10, 0], e: [10 - 10 * Math.cos(deg(10)), 10 * Math.sin(deg(10))] },
      [
        ['s', spline('a', 'b', 'c', 'd', 'e')],
        ['l', line('e', 'a')],
      ],
    );
    for (const tolerance of [0.01, 1e-5]) {
      expect(profile(atEnd, tolerance).valid).toBe(true);
      expect(profile(corner, tolerance).valid).toBe(true);
    }
  });

  it('a closed spline of two pieces out and back and an open fold back touch themselves; two long pieces at 2.3° do not (G)', () => {
    const tiny = sketch({ a: [0, 0], b: [0.02, 0], c: [0.02, 0.02] }, [['s', spline('a', 'b', 'c', 'a')]]);
    expect(profile(tiny, 0.01).valid).toBe(false);
    const fold = sketch({ a: [0, 0], b: [10, 0], c: [0, 1e-7] }, [['s', spline('a', 'b', 'c')]]);
    expect(profile(fold).valid).toBe(false);
    const narrow = sketch(
      { a: [0, 0], b: [10, 0], c: [10, 0], d: [10, 0], e: [10 - 10 * Math.cos(deg(2.3)), 10 * Math.sin(deg(2.3))] },
      [
        ['s', spline('a', 'b', 'c', 'd', 'e')],
        ['l', line('e', 'a')],
      ],
    );
    expect(profile(narrow, 0.1).valid).toBe(true);
  });

  // A spline that leaves the vertex of a neighbour, goes round and comes back to cross it near the
  // vertex: its last control point is moved along x until its polyline crosses the neighbour at the
  // distance `at` from the vertex (the light read of round 2: the vertex excuses only the pieces
  // that start within its reach along the polyline).
  function returning(neighbour: (p: Vec2) => number, at: number, tolerance: number): Record<string, [number, number]> {
    const points: Record<string, [number, number]> = { v: [0, 0], p1: [12, 14], p2: [-8, 14], e: [0, -3] };
    // the distance from the vertex along x of the last crossing of the neighbour, from above to below
    const crossing = (x: number): number => {
      const pts = splinePolyline([points.v, points.p1, points.p2, [x, points.e[1]]], tolerance);
      let cross: Vec2 | undefined;
      for (let k = 0; k + 1 < pts.length; k++) {
        const [f, g] = [neighbour(pts[k]), neighbour(pts[k + 1])];
        if (f > 0 && g <= 0) {
          const t = f / (f - g);
          cross = [pts[k][0] + t * (pts[k + 1][0] - pts[k][0]), pts[k][1] + t * (pts[k + 1][1] - pts[k][1])];
        }
      }
      if (!cross) throw new Error('the spline does not come back across its neighbour');
      return cross[0] - at;
    };
    // the secant method on the x of the last control point
    let [x0, x1] = [0, 2];
    let [f0, f1] = [crossing(x0), crossing(x1)];
    for (let round = 0; round < 40 && Math.abs(f1) > 1e-12; round++) {
      const x2 = x1 - (f1 * (x1 - x0)) / (f1 - f0);
      [x0, f0, x1, f1] = [x1, f1, x2, crossing(x2)];
    }
    expect(Math.abs(f1)).toBeLessThan(1e-9);
    points.e = [x1, points.e[1]];
    return points;
  }

  it('a spline that comes back to cross its neighbour line 5 µm from their vertex, and an arc of radius 50 at 0.015 mm, is invalid (G)', () => {
    const lineCase = returning((p) => p[1], 5e-6, 0.01);
    const s = sketch({ ...lineCase, w: [20, 0] }, [
      ['s', spline('v', 'p1', 'p2', 'e')],
      ['l', line('v', 'w')],
    ]);
    expect(profile(s).valid).toBe(false);
    const arcCase = returning((p) => 50 - Math.hypot(p[0], p[1] - 50), 0.015, 0.01);
    const t = sketch({ ...arcCase, c: [0, 50], w: [50, 50] }, [
      ['s', spline('v', 'p1', 'p2', 'e')],
      ['r', { type: 'arc', center: 'c', start: 'v', end: 'w' }],
    ]);
    expect(profile(t).valid).toBe(false);
  });
});

// The review of the implementation of 6d (D70).
describe('the review of the implementation of 6d (D70)', () => {
  const spline = (...points: string[]): Curve => ({ type: 'spline', points });

  it('a 64-point zigzag spline at a chord tolerance of 1e-6 (170,442 polyline points) is a valid profile; the reach of a half-edge took the points as arguments of one call (F1)', () => {
    const points: Record<string, [number, number]> = { z1: [315, -200], z2: [0, -200] };
    const ids: string[] = [];
    for (let i = 0; i < 64; i++) {
      points[`p${i}`] = [i * 5, i % 2 ? 30 : 0];
      ids.push(`p${i}`);
    }
    const s = sketch(points, [
      ['sp', spline(...ids)],
      ['l1', line('p63', 'z1')],
      ['l2', line('z1', 'z2')],
      ['l3', line('z2', 'p0')],
    ]);
    expect(splinePolyline(ids.map((id) => points[id]), 1e-6).length).toBeGreaterThan(150000);
    const p = profile(s, 1e-6);
    expect(p.valid).toBe(true);
    expect(p.regions).toHaveLength(1);
  });

  it('two 64-point splines with touching boxes at a chord tolerance of 1e-5 (45k pieces each) are tested by a sweep, not piece against every piece (F4)', () => {
    const points: Record<string, [number, number]> = {};
    const [a, b]: string[][] = [[], []];
    for (let i = 0; i < 64; i++) {
      points[`a${i}`] = [i * 2, 10 + (i % 2 === 0 ? 10 : -10)];
      points[`b${i}`] = [i * 2 + 1, 30 + (i % 2 === 0 ? 10 : -10)];
      a.push(`a${i}`);
      b.push(`b${i}`);
    }
    const s = sketch(points, [
      ['sa', spline(...a)],
      ['sb', spline(...b)],
      ['l1', line('a0', 'b0')],
      ['l2', line('a63', 'b63')],
    ]);
    const started = performance.now();
    const p = profile(s, 1e-5);
    // measured: 10.2 s with the double loop, 1.1 s with the sweep; the bound is loose for a loaded machine
    expect(performance.now() - started).toBeLessThan(6000);
    expect(p.valid).toBe(true);
    expect(p.regions).toHaveLength(1);
  });
});

describe('the review of the implementation of 6f (D72): the import and the kind', () => {
  const enc = (text: string): Uint8Array => new TextEncoder().encode(text);
  const dxfOf = (...groups: (string | number)[]): Uint8Array => enc(`${['0', 'SECTION', '2', 'ENTITIES', ...groups.map(String), '0', 'ENDSEC', '0', 'EOF'].join('\n')}\n`);
  const svgOf = (body: string, root = 'width="100mm" height="100mm" viewBox="0 0 100 100"'): Uint8Array => enc(`<svg xmlns="http://www.w3.org/2000/svg" ${root}>${body}</svg>`);
  // what the import answers, the validator takes: never a throw, never ok with a refused curve
  const taken = (outcome: OutlineOutcome): OutlineOutcome => {
    if (outcome.ok) expect(() => storedCurves(outcome.curves, 'o')).not.toThrow();
    return outcome;
  };
  const code = (outcome: OutlineOutcome): string => (outcome.ok ? 'ok' : `${outcome.error.code}: ${outcome.error.message}`);
  const square = (bulge: number): Uint8Array => dxfOf(0, 'LWPOLYLINE', 8, '0', 90, 4, 70, 1, 10, 0, 20, 0, 42, bulge, 10, 10, 20, 0, 10, 10, 20, 10, 10, 0, 20, 10);

  it('S1: a computed place that is not finite or out of range is unreadable with the line, never a throw', () => {
    expect(code(taken(importOutline('dxf', dxfOf(0, 'ARC', 8, '0', 10, 0, 20, 0, 40, 1, 50, 0, 51, '1e308'))))).toMatch(/^unreadable: dxf: line 5: ARC gives a place or a radius of NaN mm/);
    expect(code(taken(importOutline('dxf', dxfOf(0, 'CIRCLE', 8, '0', 10, 0, 20, 0, 40, '1e307'), { unit: 'ft' })))).toMatch(/^unreadable: dxf: line 5: CIRCLE .* Infinity mm/);
    expect(code(taken(importOutline('dxf', dxfOf(0, 'LINE', 8, '0', 10, 0, 20, 0, 11, '1e307', 21, 1), { unit: 'ft' })))).toMatch(/^unreadable/);
    expect(code(taken(importOutline('dxf', dxfOf(0, 'LINE', 8, '0', 10, 0, 20, 0, 11, '2e9', 21, 1))))).toMatch(/within ±1000000000/);
    expect(code(taken(importOutline('svg', svgOf('<line x2="2e9" y2="1"/>'))))).toMatch(/^unreadable: .* beyond ±1000000000 mm/);
  });

  it('S1: a bulge or an SVG arc whose arc lies within the join of its chord is a line', () => {
    for (const bulge of [1e-16, 1e-12, 1e-310]) {
      const outcome = taken(importOutline('dxf', square(bulge)));
      if (!outcome.ok) throw new Error(code(outcome));
      expect(Object.keys(outcome.curves)).toEqual(['l1', 'l2', 'l3', 'l4']);
      expect(outcome.report.bounds).toEqual({ min: [0, 0], max: [10, 10] });
    }
    // a bulge whose arc is above the join stays an arc
    const arc = taken(importOutline('dxf', square(1e-5)));
    expect(arc.ok && Object.keys(arc.curves)).toEqual(['a1', 'l1', 'l2', 'l3']);
    const svg = taken(importOutline('svg', svgOf('<path d="M0 0 A1e12 1e12 0 0 1 10 0 L10 10 L0 10 Z"/>')));
    expect(svg.ok && Object.values(svg.curves).map((curve) => curve.type)).toEqual(['line', 'line', 'line', 'line']);
  });

  it('S1: curveProblem refuses a number that is not finite or beyond the range, and is NaN-proof', () => {
    expect(curveProblem({ type: 'line', a: [0, 0], b: [Number.NaN, 1] }, 'c')).toBe(OUTLINE_REFUSALS.range('c'));
    expect(curveProblem({ type: 'arc', center: [0, 2.5e16], start: [0, 0], end: [10, 0] }, 'c')).toBe(OUTLINE_REFUSALS.range('c'));
    expect(curveProblem({ type: 'circle', center: [0, 0], radius: Number.POSITIVE_INFINITY }, 'c')).toBe(OUTLINE_REFUSALS.range('c'));
    expect(curveProblem({ type: 'spline', points: [[0, 0], [1, 1], [2, 1e10]] }, 'c')).toBe(OUTLINE_REFUSALS.range('c'));
  });

  // A bound near the cost of the fix, far under that of the code before it (the second review: the
  // bound of 2000 ms passed on that code). Measured alone, the best of three runs at 16,000 levels:
  // 600 to 700 ms with the copied path of names of each level, 10 to 15 ms with the layer carried
  // down the stack. A ratio of n against 2n was tried and is not used: under the load of the whole
  // suite the few milliseconds of the fix vary by more than the ratio tells apart. A depth the code
  // before the fix still finishes (its memory grows with the square: 32,000 levels run it out), so
  // that it fails on the bound and not by crashing the worker.
  it('S2: groups nested 16,000 deep, each with an id, are read in linear time', () => {
    const nested = (n: number): Uint8Array => svgOf(`${'<g id="g">'.repeat(n)}<circle r="1"/>${'</g>'.repeat(n)}`);
    const best = (n: number): number => {
      const bytes = nested(n);
      let fastest = Number.POSITIVE_INFINITY;
      for (let run = 0; run < 3; run++) {
        const started = performance.now();
        const outcome = importOutline('svg', bytes);
        fastest = Math.min(fastest, performance.now() - started);
        expect(outcome.ok && outcome.report.curves).toBe(1);
      }
      return fastest;
    };
    best(2000);
    expect(best(16000)).toBeLessThan(250);
  });

  it('S3: a length and a transform of 40,000 characters are refused in linear time', () => {
    for (const body of [`<circle r="${'1'.repeat(40000)}!"/>`, `<circle r="1" transform="${'a'.repeat(40000)}"/>`, `<circle r="1" transform="translate(1)${' a'.repeat(20000)}"/>`]) {
      const started = performance.now();
      expect(code(importOutline('svg', svgOf(body)))).toMatch(/^unreadable/);
      expect(performance.now() - started).toBeLessThan(500);
    }
  });

  it('S4: a rect whose rx and ry differ once each is clamped to its half side is left out and listed', () => {
    const left = importOutline('svg', svgOf('<rect width="10" height="40" rx="10"/>'));
    expect(left.ok).toBe(false);
    expect(!left.ok && left.error.about?.skipped).toEqual({ 'rect (rx and ry differ: elliptical corners)': 1 });
    // equal after the clamp: circular corners of 5 on a square of 10
    const round = taken(importOutline('svg', svgOf('<rect width="10" height="10" rx="7"/>')));
    expect(round.ok && round.report.byKind).toEqual({ line: 0, arc: 4, circle: 0, spline: 0 });
    const radius = round.ok ? Object.values(round.curves).find((curve) => curve.type === 'arc') : undefined;
    expect(radius?.type === 'arc' && Math.hypot(radius.start[0] - radius.center[0], radius.start[1] - radius.center[1])).toBeCloseTo(5, 9);
  });

  it('M1: a DXF that is not UTF-8 is decoded in the code page of its header, else in windows-1252, with a note', () => {
    const bytes = (header: string): Uint8Array => {
      const text = (s: string): number[] => Array.from(s, (c) => c.charCodeAt(0));
      return new Uint8Array([...text(`${header}0\nSECTION\n2\nENTITIES\n0\nCIRCLE\n8\nVrstva_`), 0xe8, ...text('\n10\n0\n20\n0\n40\n1\n0\nCIRCLE\n8\nVrstva_'), 0xf8, ...text('\n10\n5\n20\n0\n40\n2\n0\nENDSEC\n0\nEOF\n')]);
    };
    const named = importOutline('dxf', bytes('0\nSECTION\n2\nHEADER\n9\n$DWGCODEPAGE\n3\nANSI_1250\n0\nENDSEC\n'));
    if (!named.ok) throw new Error(code(named));
    expect(Object.keys(named.report.about.layers)).toEqual(['Vrstva_č', 'Vrstva_ř']);
    expect(named.report.notes.join(' ')).toContain('ANSI_1250');
    const chosen = importOutline('dxf', bytes('0\nSECTION\n2\nHEADER\n9\n$DWGCODEPAGE\n3\nANSI_1250\n0\nENDSEC\n'), { layers: ['Vrstva_ř'] });
    expect(chosen.ok && Object.values(chosen.curves)).toEqual([{ type: 'circle', center: [5, 0], radius: 2 }]);
    const plain = importOutline('dxf', bytes(''));
    if (!plain.ok) throw new Error(code(plain));
    expect(Object.keys(plain.report.about.layers)).toHaveLength(2);
    expect(plain.report.notes.join(' ')).toContain('windows-1252');
  });

  it('M2: the layer "" selects the shapes of an SVG outside any named group, and only them', () => {
    const outcome = importOutline('svg', svgOf('<circle r="1"/><g><circle r="3"/></g><g id="L"><circle r="2"/></g>'), { layers: [''] });
    expect(outcome.ok && Object.values(outcome.curves).map((curve) => curve.type === 'circle' && curve.radius)).toEqual([1, 3]);
  });

  it('M3: a root of width="100%" with a viewBox says why it gives no millimetres', () => {
    const outcome = importOutline('svg', svgOf('<circle r="1"/>', 'width="100%" height="100%" viewBox="0 0 210 297"'));
    expect(outcome.ok && outcome.report.notes[0]).toContain('in % is a share of the page, not a size');
  });

  it('M4, M5: a negative DXF radius and a number in hex, octal or binary are unreadable', () => {
    expect(code(importOutline('dxf', dxfOf(0, 'ARC', 8, '0', 10, 0, 20, 0, 40, -5, 50, 0, 51, 90)))).toBe('unreadable: dxf: line 5: ARC with the radius -5 (group 40), under 0');
    expect(code(importOutline('dxf', dxfOf(0, 'CIRCLE', 8, '0', 10, 0, 20, 0, 40, -5)))).toContain('under 0');
    for (const written of ['0x10', '0o7', '0b1', 'Infinity', '1_0']) expect(code(importOutline('dxf', dxfOf(0, 'LINE', 8, '0', 10, written, 20, 0, 11, 1, 21, 0)))).toContain('not a number');
    expect(code(importOutline('dxf', enc('0x0\nSECTION\n0\nEOF\n')))).toContain('a group code is expected');
  });

  it('M7, M8: CDATA before the root is unreadable; the tspans of a text are not counted on their own', () => {
    expect(code(importOutline('svg', enc('<![CDATA[ junk ]]><svg xmlns="http://www.w3.org/2000/svg"><circle r="1"/></svg>')))).toContain('CDATA section outside the root element');
    const outcome = importOutline('svg', svgOf('<circle r="1"/><text><tspan>a</tspan><tspan>b</tspan></text>'));
    expect(outcome.ok && outcome.report.about.skipped).toEqual({ text: 1 });
  });

  it('nits: the name and the layers of an entry are bounded, and null is no place', () => {
    const doc = applyCommand(emptyDocument(), { type: 'addFeature', feature: emptySketch('s', 's', { kind: 'base', plane: 'XY' }) });
    const add = (ref: Record<string, unknown>): Command => ({ type: 'addExternal', sketch: 's', id: 'o', ref: { type: 'outline', curves: { c1: { type: 'circle', center: [0, 0], radius: 1 } }, ...ref } }) as Command;
    expect(() => applyCommand(doc, add({ name: 'n'.repeat(201) }))).toThrow(/at most 200 characters/);
    expect(() => applyCommand(doc, add({ name: 'n'.repeat(200) }))).not.toThrow();
    expect(() => applyCommand(doc, add({ readWith: { format: 'dxf', layers: Array.from({ length: 101 }, (_, i) => `L${i}`) } }))).toThrow(/1 to 100 layer names/);
    expect(() => applyCommand(doc, add({ readWith: { format: 'dxf', layers: ['x'.repeat(201)] } }))).toThrow(/at most 200 characters/);
    for (const field of ['x', 'y', 'turn']) expect(() => applyCommand(doc, add({ [field]: null }))).toThrow();
    const placed = applyCommand(doc, add({ x: 4 }));
    expect(() => applyCommand(placed, { type: 'updateExternal', sketch: 's', id: 'o', ref: { type: 'outline', x: null } } as unknown as Command)).toThrow();
    // the import refuses what the validator would
    expect(code(importOutline('svg', svgOf('<circle r="1"/>'), { layers: ['x'.repeat(201)] }))).toMatch(/^invalidArguments/);
    expect(code(importOutline('svg', svgOf('<circle r="1"/>'), { layers: Array.from({ length: 101 }, (_, i) => `L${i}`) }))).toMatch(/^invalidArguments/);
  });
});

describe('the second review of the implementation of 6f (D72): the import', () => {
  const enc = (text: string): Uint8Array => new TextEncoder().encode(text);
  const dxfOf = (...groups: (string | number)[]): Uint8Array => enc(`${['0', 'SECTION', '2', 'ENTITIES', ...groups.map(String), '0', 'ENDSEC', '0', 'EOF'].join('\n')}\n`);
  const svgOf = (body: string, root = 'width="100mm" height="100mm" viewBox="0 0 100 100"'): Uint8Array => enc(`<svg xmlns="http://www.w3.org/2000/svg" ${root}>${body}</svg>`);
  const code = (outcome: OutlineOutcome): string => (outcome.ok ? 'ok' : `${outcome.error.code}: ${outcome.error.message}`);
  // the length of what the import answers, as it goes to the AI
  const size = (outcome: OutlineOutcome): number => JSON.stringify(outcome.ok ? outcome.report : outcome.error).length;

  // 2: a sagitta just above the join on a long segment put the centre beyond the range, and the whole
  // file was unreadable
  it('a bulge whose centre would lie beyond the range of the engine is a line; a nearer one stays an arc', () => {
    const rect = (w: number, bulge: number | string): Uint8Array => dxfOf(0, 'LWPOLYLINE', 8, '0', 90, 4, 70, 1, 10, 0, 20, 0, 42, bulge, 10, w, 20, 0, 10, w, 20, 100, 10, 0, 20, 100);
    for (const [w, bulge] of [[1000, '1e-8'], [1000, '2.1e-9'], [500, '1e-8'], [1000, '-1e-8']] as const) {
      const outcome = importOutline('dxf', rect(w, bulge));
      if (!outcome.ok) throw new Error(code(outcome));
      expect(Object.keys(outcome.curves)).toEqual(['l1', 'l2', 'l3', 'l4']);
      expect(outcome.report.bounds).toEqual({ min: [0, 0], max: [w, 100] });
      expect(() => storedCurves(outcome.curves, 'o')).not.toThrow();
    }
    // the centre 2.5e8 mm away, within the range: an arc as the file says
    const near = importOutline('dxf', rect(100, '1e-7'));
    expect(near.ok && Object.keys(near.curves)).toEqual(['a1', 'l1', 'l2', 'l3']);
    // a centre out of range only because the chord is far out: still unreadable
    expect(code(importOutline('dxf', dxfOf(0, 'LWPOLYLINE', 8, '0', 90, 2, 70, 0, 10, 999999999, 20, 0, 42, -0.5, 10, 999999999, 20, 1000)))).toMatch(/^unreadable: .*within ±1000000000/);
  });

  // 3: one long value of a file was echoed whole into the report, a note or an error
  it('a value of 4 MB is echoed cut: the root size, a number, a layer, a type of entity, a name of a tag', () => {
    const big = 4_000_000;
    const cases: [string, OutlineOutcome][] = [
      ['svg root width', importOutline('svg', svgOf('<circle r="1"/>', `width="${'x'.repeat(big)}" viewBox="0 0 1 1"`))],
      ['svg root width %', importOutline('svg', svgOf('<circle r="1"/>', `width="${' '.repeat(big)}%" height="1%" viewBox="0 0 1 1"`))],
      ['svg root no size', importOutline('svg', svgOf('<circle r="1"/>', `width="-${'1'.repeat(big)}"`))],
      ['svg number', importOutline('svg', svgOf(`<path d="M${'1'.repeat(big)} 0"/>`))],
      ['svg length', importOutline('svg', svgOf(`<circle r="1${'x'.repeat(big)}"/>`))],
      ['svg layer', importOutline('svg', svgOf(`<g id="${'L'.repeat(big)}"><circle r="1"/></g>`))],
      ['svg tag', importOutline('svg', svgOf(`<g></${'t'.repeat(big)}><circle r="1"/>`))],
      ['dxf value', importOutline('dxf', dxfOf(0, 'LINE', 8, '0', 10, `${'1'.repeat(big)}x`, 20, 0, 11, 1, 21, 1))],
      ['dxf layer', importOutline('dxf', dxfOf(0, 'LINE', 8, 'L'.repeat(big), 10, 0, 20, 0, 11, 1, 21, 1))],
      ['dxf type', importOutline('dxf', dxfOf(0, 'T'.repeat(big), 8, '0', 0, 'LINE', 8, '0', 10, 0, 20, 0, 11, 1, 21, 1))],
    ];
    for (const [what, outcome] of cases) expect([what, size(outcome) < 3000]).toEqual([what, true]);
    // a cut layer name is listed with what it holds; a name within the bound of an option is whole
    const layer = importOutline('dxf', dxfOf(0, 'LINE', 8, 'L'.repeat(big), 10, 0, 20, 0, 11, 1, 21, 1, 0, 'LINE', 8, 'M'.repeat(200), 10, 0, 20, 1, 11, 1, 21, 2));
    expect(layer.ok && layer.report.about.layers).toEqual({ [`${'L'.repeat(40)}…`]: { LINE: 1 }, ['M'.repeat(200)]: { LINE: 1 } });
  });

  // 5: with weld 0, step 0 closed an arc at JOIN and the validator refused one under JOIN + arcMost
  it('with weld 0 an arc of nearly a whole turn with a gap just over the join is a circle, not left out', () => {
    for (const gap of ['0.00000099', '0.00000105', '0.000001099']) {
      const outcome = importOutline('svg', svgOf(`<path d="M10 0 A10 10 0 1 1 10 ${gap}"/>`), { weld: 0 });
      if (!outcome.ok) throw new Error(`${gap}: ${code(outcome)}`);
      expect(Object.values(outcome.curves).map((curve) => curve.type)).toEqual(['circle']);
      expect(outcome.report.closed).toBe(1);
    }
  });

  // 6: the code page was found by its first appearance in the text, so a comment before the header hid it
  it('the code page of a DXF is the value of its header group, not the first text $DWGCODEPAGE', () => {
    const latin = (text: string): number[] => Array.from(text, (c) => c.charCodeAt(0));
    const bytes = new Uint8Array([...latin('999\nsee $DWGCODEPAGE\n0\nSECTION\n2\nHEADER\n9\n$DWGCODEPAGE\n3\nANSI_1250\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n0\nCIRCLE\n8\nVrstva_'), 0xe8, ...latin('\n10\n0\n20\n0\n40\n1\n0\nENDSEC\n0\nEOF\n')]);
    const outcome = importOutline('dxf', bytes);
    if (!outcome.ok) throw new Error(code(outcome));
    expect(Object.keys(outcome.report.about.layers)).toEqual(['Vrstva_č']);
    expect(outcome.report.notes.join(' ')).toContain('ANSI_1250 of its header');
  });
});

// The review of the implementation of D73: with the defaults of `NewFeature` a misspelt optional
// field would end in success without effect.
describe('the review of the implementation of D73: addFeature refuses a field the type does not know', () => {
  const sketchInput = { id: 's', type: 'sketch', plane: { kind: 'base', plane: 'XY' } };
  const added = (feature: Record<string, unknown>) => applyCommand(emptyDocument(), { type: 'addFeature', feature: feature as never });
  it('a typo of a field left to its default, or of a part of a sketch, is refused, naming the key and the fields', () => {
    for (const key of ['supressed', 'nmae', 'point']) {
      expect(() => added({ ...sketchInput, [key]: key === 'point' ? { a: { x: 1, y: 2 } } : key === 'nmae' ? 'Top' : true })).toThrow(`addFeature.feature.${key}: a feature of the type sketch has no field "${key}"; its fields are type, id, name, plane, suppressed, points, external, curves, radii, constraints, solved, expressions`);
    }
    // the fields themselves, an expression map and a key without a value are fine
    expect(added({ ...sketchInput, name: 'Top', suppressed: true, points: { a: { x: 1, y: 2 } } }).features[0]).toMatchObject({ name: 'Top', suppressed: true, points: { a: { x: 1, y: 2 } } });
    expect(added({ ...sketchInput, nmae: undefined }).features[0].name).toBe('s');
    // another type: a field of a sketch on a plane
    expect(() => added({ id: 'P', type: 'plane', base: { kind: 'base', plane: 'XY' }, offset: 5, plane: { kind: 'base', plane: 'XY' } })).toThrow(/^addFeature\.feature\.plane: a feature of the type plane has no field "plane"; its fields are type, id, name, suppressed, /);
  });
  it('updateFeature was strict already: a key the patch does not know is refused', () => {
    const doc = applyCommand(emptyDocument(), { type: 'addFeature', feature: { id: 'P', type: 'plane', base: { kind: 'base', plane: 'XY' }, offset: 5 } as never });
    expect(() => applyCommand(doc, { type: 'updateFeature', id: 'P', patch: { ofset: 3 } as never })).toThrow('updateFeature.patch.ofset: this plane has no such field');
  });
});

// The reviews of 2026-11-30 (carbon 8 and 16): a key a command, or an object inside one, does not
// have was dropped, and the command answered ok having done something else than what was sent.
// The owner's decision of that day (D86): refused everywhere.
describe('the reviews of 2026-11-30: a field nothing knows is refused, not dropped (D86)', () => {
  const XY = { kind: 'base', plane: 'XY' };
  const run = (doc: Document, ...commands: unknown[]): Document => commands.reduce<Document>((current, command) => applyCommand(current, command as Command), doc);
  const refused = (doc: Document, command: unknown, message: string | RegExp) => expect(() => applyCommand(doc, command as Command)).toThrow(message);
  // a sketch with a line p1–p2, a third point, and a driving length `d` of the line
  const base = (): Document =>
    run(
      emptyDocument(),
      { type: 'addFeature', feature: { id: 'S', type: 'sketch', plane: XY } },
      { type: 'addPoint', sketch: 'S', id: 'p1', x: 0, y: 0 },
      { type: 'addPoint', sketch: 'S', id: 'p2', x: 10, y: 0 },
      { type: 'addPoint', sketch: 'S', id: 'p3', x: 10, y: 10 },
      { type: 'addCurve', sketch: 'S', id: 'l', curve: { type: 'line', a: 'p1', b: 'p2' } },
      { type: 'addConstraint', sketch: 'S', id: 'd', constraint: { type: 'distance', a: 'p1', b: 'p2', value: 10, driving: true } },
    );
  const sketchOf = (doc: Document): SketchFeature => doc.features[0] as SketchFeature;

  it('a command: the key and the fields the command has are named; a key without a value is no field', () => {
    const doc = base();
    // carbon 16, the first example: the value stayed 10 and the answer was ok
    refused(doc, { type: 'setConstraintValue', sketch: 'S', id: 'd', val: 50 }, 'setConstraintValue.val: the command setConstraintValue has no field "val"; its fields are type, sketch, id, value, driving');
    refused(doc, { type: 'setConstraintValue', sketch: 'S', id: 'd', drivng: false }, 'setConstraintValue.drivng: the command setConstraintValue has no field "drivng"');
    // the feature went to the end of the timeline
    refused(doc, { type: 'addFeature', indx: 0, feature: { id: 'S0', type: 'sketch', plane: XY } }, 'addFeature.indx: the command addFeature has no field "indx"; its fields are type, feature, index');
    refused(doc, { type: 'setParameter', name: 'a', expr: '1', indx: 0 }, 'setParameter.indx: the command setParameter has no field "indx"; its fields are type, name, expr, index');
    refused(doc, { type: 'removeFeature', id: 'S', cascade: true }, 'removeFeature.cascade: the command removeFeature has no field "cascade"; its fields are type, id');
    refused(doc, { type: 'addPoint', sketch: 'S', id: 'q', x: 1, y: 2, z: 3 }, 'addPoint.z: the command addPoint has no field "z"');
    refused(doc, { type: 'dragPoint', sketch: 'S', point: 'p1', x: 1, y: 2, id: 'p1' }, 'dragPoint.id: the command dragPoint has no field "id"');
    // a command of a section, and a batch (its own key, and a command inside with its index)
    refused(doc, { type: 'setPose', values: {}, joint: 'J' }, 'setPose.joint: the command setPose has no field "joint"; its fields are type, values');
    refused(doc, { type: 'removeMesh', id: 'm', force: true }, 'removeMesh.force: the command removeMesh has no field "force"');
    refused(doc, { type: 'batch', commands: [], atomic: true }, 'batch.atomic: the command batch has no field "atomic"; its fields are type, commands');
    let thrown: unknown;
    try {
      applyCommand(doc, { type: 'batch', commands: [{ type: 'setParameter', name: 'a', expr: '1' }, { type: 'setParameter', name: 'b', expr: '2', indx: 0 }] } as unknown as Command);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(CommandError);
    expect([(thrown as CommandError).commandIndex, (thrown as CommandError).message]).toEqual([1, 'setParameter.indx: the command setParameter has no field "indx"; its fields are type, name, expr, index']);
    // a key without a value (an object built in the process) is fine; so is every field given
    expect(run(doc, { type: 'setParameter', name: 'a', expr: '1', index: undefined, indx: undefined }).parameters).toEqual([{ name: 'a', expr: '1' }]);
    expect(sketchOf(run(doc, { type: 'setConstraintValue', sketch: 'S', id: 'd', value: 50, driving: true })).constraints.d).toMatchObject({ value: 50, driving: true });
    // an unknown command is said as that, whatever its keys
    refused(doc, { type: 'setConstraint', sketch: 'S', id: 'd', val: 5 }, 'unknown command "setConstraint"');
  });

  it('setConstraintValue with neither a value nor the flag is refused: it changed nothing and said ok', () => {
    const doc = base();
    refused(doc, { type: 'setConstraintValue', sketch: 'S', id: 'd' }, 'setConstraintValue: `value`, `driving` or both are expected');
    expect(sketchOf(run(doc, { type: 'setConstraintValue', sketch: 'S', id: 'd', driving: false })).constraints.d).toMatchObject({ value: 10, driving: false });
    expect(sketchOf(run(doc, { type: 'setConstraintValue', sketch: 'S', id: 'd', value: 12 })).constraints.d).toMatchObject({ value: 12, driving: true });
  });

  it('a curve and a constraint: a key their kind does not have', () => {
    const doc = base();
    // carbon 16, the second example: the line was an ordinary one and formed regions
    refused(doc, { type: 'addCurve', sketch: 'S', id: 'c', curve: { type: 'line', a: 'p2', b: 'p3', constructon: true } }, 'addCurve.curve.constructon: a curve of the kind line has no such field');
    refused(doc, { type: 'addCurve', sketch: 'S', id: 'c', curve: { type: 'line', a: 'p2', b: 'p3', center: 'p1' } }, 'addCurve.curve.center: a curve of the kind line has no such field');
    refused(doc, { type: 'addCurve', sketch: 'S', id: 'c', radius: 3, curve: { type: 'circle', center: 'p3', radius: 3 } }, 'addCurve.curve.radius: a curve of the kind circle has no such field');
    refused(doc, { type: 'addCurve', sketch: 'S', id: 'c', curve: { type: 'arc', center: 'p1', start: 'p2', end: 'p3', clockwise: true } }, 'addCurve.curve.clockwise: a curve of the kind arc has no such field');
    refused(doc, { type: 'addCurve', sketch: 'S', id: 'c', curve: { type: 'spline', points: ['p1', 'p2', 'p3'], closed: true } }, 'addCurve.curve.closed: a curve of the kind spline has no such field');
    expect(sketchOf(run(doc, { type: 'addCurve', sketch: 'S', id: 'c', curve: { type: 'line', a: 'p2', b: 'p3', construction: true } })).curves.c).toEqual({ construction: true, type: 'line', a: 'p2', b: 'p3' });
    // a constraint: a value on one that has none, a flag on one that is no dimension, an operand of another
    refused(doc, { type: 'addConstraint', sketch: 'S', id: 'h', constraint: { type: 'horizontal', line: 'l', value: 0 } }, 'addConstraint.constraint.value: a constraint horizontal has no such field');
    refused(doc, { type: 'addConstraint', sketch: 'S', id: 'f', constraint: { type: 'fixed', point: 'p3', x: 10, y: 10, driving: true } }, 'addConstraint.constraint.driving: a constraint fixed has no such field');
    refused(doc, { type: 'addConstraint', sketch: 'S', id: 'k', constraint: { type: 'distance', a: 'p2', b: 'p3', value: 10, driving: true, line: 'l' } }, 'addConstraint.constraint.line: a constraint distance has no such field');
    expect(sketchOf(run(doc, { type: 'addConstraint', sketch: 'S', id: 'f', constraint: { type: 'fixed', point: 'p3', x: 10, y: 10 } })).constraints.f).toEqual({ type: 'fixed', point: 'p3', x: 10, y: 10 });
    // a constraint of a new sketch goes through the same reader
    refused(emptyDocument(), { type: 'addFeature', feature: { id: 'T', type: 'sketch', plane: XY, points: { a: { x: 0, y: 0 }, b: { x: 1, y: 0 } }, curves: { l: { type: 'line', a: 'a', b: 'b', dashed: true } } } }, /curves\.l\.dashed: a curve of the kind line has no such field/);
  });

  it('a plane, a face, an edge, a region and an extent: a key of another variant or a misspelt one', () => {
    const doc = run(
      base(),
      { type: 'addPoint', sketch: 'S', id: 'p4', x: 0, y: 10 },
      { type: 'addCurve', sketch: 'S', id: 'l2', curve: { type: 'line', a: 'p2', b: 'p3' } },
      { type: 'addCurve', sketch: 'S', id: 'l3', curve: { type: 'line', a: 'p3', b: 'p4' } },
      { type: 'addCurve', sketch: 'S', id: 'l4', curve: { type: 'line', a: 'p4', b: 'p1' } },
    );
    const loop = ['l', 'l2', 'l3', 'l4'];
    const extrude = (extra: Record<string, unknown> = {}) => ({ id: 'E', type: 'extrude', operation: 'new', profile: { type: 'regions', sketch: 'S', regions: [{ outerLoop: loop }] }, extent: { type: 'distance', start: 0, distance: 5 }, ...extra });
    // carbon 8: the sketch stayed on the base plane and the answer was ok
    refused(doc, { type: 'addFeature', feature: { id: 'S2', type: 'sketch', plane: { kind: 'base', plane: 'XY', offset: 25 } } }, 'addFeature.feature.plane.offset: a plane of the kind base has no such field');
    refused(doc, { type: 'setSketchPlane', sketch: 'S', plane: { kind: 'base', plane: 'XZ', feature: 'X' } }, 'setSketchPlane.plane.feature: a plane of the kind base has no such field');
    const withBody = run(doc, { type: 'addFeature', feature: extrude() });
    const cap = { feature: 'E', role: 'endCap' };
    refused(withBody, { type: 'setSketchPlane', sketch: 'S', plane: { kind: 'plane', feature: 'E', body: 'E' } }, 'setSketchPlane.plane.body: a plane of the kind plane has no such field');
    // `copies` for `copy` named the face that was copied, not its copy
    refused(withBody, { type: 'addFeature', feature: { id: 'S2', type: 'sketch', plane: { kind: 'face', body: 'E', face: { ...cap, copies: [{ pattern: 'P', index: 2 }] } } } }, 'addFeature.feature.plane.face.copies: a face of the role endCap has no such field');
    refused(withBody, { type: 'addFeature', feature: { id: 'S2', type: 'sketch', plane: { kind: 'face', body: 'E', face: cap, flip: true } } }, 'addFeature.feature.plane.flip: a plane of the kind face has no such field');
    expect(() => faceName({ ...cap, copy: [{ pattern: 'P', index: 2, of: 'E' }] }, 'face')).toThrow('face.copy[0].of: a copy tag has no such field');
    expect(() => edgeName({ a: cap, b: { feature: 'E', role: 'side', curve: 'l' }, c: 1 }, 'edge')).toThrow('edge.c: an edge has no such field; its fields are a, b');
    // the names there are go with the refusal: the parts of the role of a face
    expect(() => faceName({ feature: 'E', role: 'side', curve: 'l', point: 'p1' }, 'face')).toThrow('face.point: a face of the role side has no such field; its fields are feature, role, curve, copy');
    // an empty list of tags is the face itself, and a key without a value is no field, at any depth
    expect(faceName({ ...cap, copy: [], copies: undefined }, 'face')).toEqual(cap);
    expect(run(doc, { type: 'setSketchPlane', sketch: 'S', plane: { kind: 'base', plane: 'XZ', feature: undefined } }).features[0]).toMatchObject({ plane: { kind: 'base', plane: 'XZ' } });
    expect(run(doc, { type: 'addFeature', feature: extrude({ profile: { type: 'regions', sketch: 'S', regions: [{ outerLoop: loop }], generator: undefined } }) }).features).toHaveLength(2);
    // a change of an extent of the same variant with a key of another is refused, as before
    refused(withBody, { type: 'updateFeature', id: 'E', patch: { extent: { side: 'both' } } }, /updateFeature\.patch\.extent\.side: the extent distance has no such field; its fields are type, from, start, distance, taper/);
    // the second review of D86: a projection of an edge dropped `regions`, the flag of a projection from a sketch
    const projected = { type: 'edge', body: 'E', edge: { a: cap, b: { feature: 'E', role: 'side', curve: 'l' } }, kind: 'line' };
    const above = run(withBody, { type: 'addFeature', feature: { id: 'S2', type: 'sketch', plane: { kind: 'face', body: 'E', face: cap } } });
    refused(above, { type: 'addExternal', sketch: 'S2', id: 'e', ref: { ...projected, regions: true } }, 'addExternal.ref.regions: a projection of an edge has no such field; its fields are type, body, edge, kind');
    expect((run(above, { type: 'addExternal', sketch: 'S2', id: 'e', ref: projected }).features[2] as SketchFeature).external.e).toMatchObject({ type: 'edge', kind: 'line' });
    // and a point of a new sketch a third coordinate
    refused(doc, { type: 'addFeature', feature: { id: 'T', type: 'sketch', plane: XY, points: { p: { x: 0, y: 0, z: 5 } } } }, 'addFeature.feature.points.p.z: a point has no such field; its fields are x, y');
    expect(Object.keys(edgeName({ a: cap, b: { feature: 'E', role: 'side', curve: 'l' } }, 'edge'))).toEqual(['a', 'b']);
    // a region: its holes follow from the outer loop
    refused(doc, { type: 'addFeature', feature: extrude({ profile: { type: 'regions', sketch: 'S', regions: [{ outerLoop: loop, holes: [['x']] }] } }) }, 'addFeature.feature.profile.regions[0].holes: a region has no such field');
    // an extent: `symmetric` was dropped and the body went one way
    refused(doc, { type: 'addFeature', feature: extrude({ extent: { type: 'distance', start: 0, distance: 5, symmetric: true } }) }, 'addFeature.feature.extent.symmetric: the extent distance has no such field');
    refused(doc, { type: 'addFeature', feature: extrude({ extent: { type: 'distance', start: 0, distance: 5, side: 'both' } }) }, 'addFeature.feature.extent.side: the extent distance has no such field');
    refused(withBody, { type: 'addFeature', feature: extrude({ id: 'C', operation: 'cut', targets: ['E'], extent: { type: 'throughAll', side: 'both', start: 0 } }) }, 'addFeature.feature.extent.start: the extent throughAll has no such field');
    expect(run(withBody, { type: 'addFeature', feature: extrude({ id: 'C', operation: 'cut', targets: ['E'], extent: { type: 'throughAll', side: 'both' } }) }).features).toHaveLength(3);
  });

  it('a document that holds such a key is not loaded: no command stores one, so no saved document has it', () => {
    const doc = base();
    const withKey = { ...doc, features: [{ ...sketchOf(doc), curves: { l: { type: 'line', a: 'p1', b: 'p2', constructon: true } } }] };
    expect(() => validateDocument(JSON.parse(JSON.stringify(withKey)))).toThrow(/curves\.l\.constructon: a curve of the kind line has no such field/);
    expect(validateDocument(JSON.parse(JSON.stringify(doc)))).toEqual(doc);
  });

  it('an entity of a query: a key its kind does not have', () => {
    const specs = { what: { kind: 'entity', accepts: ['body', 'sketchPoint'], title: 'What' } } as const satisfies ArgSpecs;
    const document = base();
    const scope = { document, evaluation: { features: { S: {} }, bodies: {}, faceNames: [] } as unknown as Evaluation };
    expect(checkArgs(specs, { what: { kind: 'sketchPoint', sketch: 'S', point: 'p1', body: 'E' } }, scope)).toEqual({
      ok: false,
      code: 'invalidArguments',
      message: 'what.body: an entity of the kind sketchPoint has no field "body"; its fields are: kind, sketch, point',
      arg: ['what', 'body'],
    });
    expect(checkArgs(specs, { what: { kind: 'sketchPoint', sketch: 'S', point: 'p1', body: undefined } }, scope)).toEqual({ ok: true, value: { what: { kind: 'sketchPoint', sketch: 'S', point: 'p1' } } });
  });
});

// The reviews of 2026-11-30 (codex 26 and 9): expressions.
describe('the reviews of 2026-11-30: a rename that makes an expression too long, and a name behind a comparison that is not finite', () => {
  const run = (doc: Document, ...commands: unknown[]): Document => commands.reduce<Document>((current, command) => applyCommand(current, command as Command), doc);
  const uses = (count: number, name = 'x'): string => Array.from({ length: count }, () => name).join('+');

  // codex 26: 85 uses of `x` renamed to a name of 15 letters gave an expression of 1359 characters;
  // the command said ok, the parameter was in error, and the saved document could not be loaded
  it('renameParameter is refused when an expression would pass the limit of an expression, wherever the expression is', () => {
    const doc = run(emptyDocument(), { type: 'setParameter', name: 'x', expr: '1' }, { type: 'setParameter', name: 'total', expr: uses(85) });
    const rename = (to: string) => ({ type: 'renameParameter', name: 'x', to }) as Command;
    expect(() => applyCommand(doc, rename('plate_thickness'))).toThrow(
      `renameParameter.to: with "plate_thickness" in place of "x", the expression of the parameter "total" would have 1359 characters, more than the 1000 an expression may have ("${uses(30)}+…"); give a shorter name, or shorten that expression first`,
    );
    // at the limit the rename goes through and the document loads again: 85 × 10 + 84 = 934, and 11 letters give 1019
    const renamed = applyCommand(doc, rename('plate_thic'));
    expect(renamed.parameters[1].expr).toBe(uses(85, 'plate_thic'));
    expect(evaluateParameters(renamed.parameters).total).toMatchObject({ ok: true, value: 85 });
    expect(validateDocument(JSON.parse(JSON.stringify(renamed)))).toEqual(renamed);
    expect(() => applyCommand(doc, rename('plate_thick'))).toThrow(/the expression of the parameter "total" would have 1019 characters/);
    expect(() => applyCommand(doc, rename('plate_thick'))).toThrow(CommandError);
    // a check, an expression of a feature and one of a section (a limit of a joint) are guarded the same way
    const check = run(emptyDocument(), { type: 'setParameter', name: 'x', expr: '1' }, { type: 'setCheck', name: 'positive', expr: `${uses(85)} > 0` });
    expect(() => applyCommand(check, rename('plate_thickness'))).toThrow(/^renameParameter\.to: with "plate_thickness" in place of "x", the expression of the check "positive" would have 1363 characters/);
    const feature = run(emptyDocument(), { type: 'setParameter', name: 'x', expr: '1' }, { type: 'addFeature', feature: { id: 'P', type: 'plane', base: { kind: 'base', plane: 'XY' }, offset: uses(85) } });
    expect((feature.features[0] as PlaneFeature).expressions).toEqual({ offset: uses(85) });
    expect(() => applyCommand(feature, rename('plate_thickness'))).toThrow(/the expression of the field "offset" of the feature "P" would have 1359 characters/);
    expect(applyCommand(feature, rename('t')).features[0].expressions).toEqual({ offset: uses(85, 't') });
    // an expression that is over the limit already (a document of an older build) and does not name the parameter stays as it is
    const long = { ...doc, parameters: [...doc.parameters, { name: 'old', expr: uses(600, '1') }] };
    expect(applyCommand(long, rename('y')).parameters.map((p) => p.expr.length)).toEqual([1, 169, 1199]);
  });

  // codex 9: the comparison that is not finite ended the evaluation of the branch not taken, and the
  // names after it were never looked up, against the rule that both branches are always read
  it('if: an unknown name or a parameter in error after a comparison that is not finite in the branch not taken is an error', () => {
    const result = evaluateParameters([
      { name: 'bad', expr: '1/0' },
      { name: 'n', expr: '0' },
      { name: 'L', expr: '10' },
      { name: 'unknown', expr: 'if(1 == 1, 1, if(1 / 0 > 0, nosuch, 0))' },
      { name: 'inError', expr: 'if(1 == 1, 1, if(1 / 0 > 0, bad, 0))' },
      { name: 'deeper', expr: 'if(1 == 1, 1, if(1 / 0 > 0, 1, 2) + max(3, nosuch))' },
      { name: 'reached', expr: 'if(1 == 1, 1, if(1 > 0, nosuch, 0))' },
      // what the rule is for: a value that is not finite in the branch not taken is no error
      { name: 'guarded', expr: 'if(n > 0, if(L / n > 5, 1, 2), 0)' },
      { name: 'guardedNames', expr: 'if(n > 0, if(L / n > 5, L, n), 7)' },
      // a parameter that is in error because of the same zero is an error wherever the branch names
      // it: behind the comparison it was not one, though `if(n > 0, perPiece, 0)` always was
      { name: 'perPiece', expr: 'L / n' },
      { name: 'named', expr: 'if(n > 0, perPiece, 0)' },
      { name: 'namedBehind', expr: 'if(n > 0, if(L / n > 5, perPiece, 2), 0)' },
    ]);
    expect([result.named, result.namedBehind]).toMatchObject([{ ok: false, error: { code: 'dependsOnError' } }, { ok: false, error: { code: 'dependsOnError' } }]);
    expect(result.unknown).toMatchObject({ ok: false, error: { message: expect.stringContaining('nosuch') } });
    expect(result.inError).toMatchObject({ ok: false, error: { message: expect.stringContaining('bad') } });
    expect(result.deeper).toMatchObject({ ok: false, error: { message: expect.stringContaining('nosuch') } });
    expect(result.reached).toMatchObject({ ok: false, error: { code: (result.unknown as { error: { code: string } }).error.code, message: expect.stringContaining('nosuch') } });
    expect([result.guarded, result.guardedNames]).toMatchObject([{ ok: true, value: 0 }, { ok: true, value: 7 }]);
  });
});

// The reviews of 2026-11-30 (package B12): what the documentation and the configuration found in the engine.
describe('the reviews of 2026-11-30: documentation and configuration', () => {
  // R-P1.3: `schemaSteps: null` was read as no list (`?? []`) and the document loaded
  it('a document with schemaSteps null is refused, as one with any other value that is not a list of names', () => {
    const saved = JSON.parse(JSON.stringify(emptyDocument()));
    expect(() => validateDocument({ ...saved, schemaSteps: null })).toThrow(/^document\.schemaSteps: a list of names of upgrade steps is expected/);
    const engine = createEngine({ solver: {} as never, kernel: {} as never });
    expect(engine.load(JSON.stringify({ ...saved, schemaSteps: null }))).toMatchObject({ ok: false, error: { code: 'invalidDocument', message: expect.stringContaining('schemaSteps') } });
    // a document without the field is still one with no step to leave out
    expect(validateDocument(saved)).toEqual(emptyDocument());
  });
});

describe('the reviews of 2026-11-30: answers and messages of the engine', () => {
  // X08: the remainder was snapped to 0 when the quotient was within the tolerance of equality of an
  // integer, which took half of a large quotient and all of a small one for an integer. A tolerance
  // of rounding on the quotient (the first fix) missed the digits a subtraction loses before the `%`
  // (the review of the fix): the rule is now on the dividend
  it('the remainder is 0 when the dividend equals a multiple within the tolerance of equality and a millionth of the divisor', () => {
    const value = (expr: string): unknown => {
      const result = evaluateParameters([{ name: 'r', expr }]).r;
      return result.ok ? result.value : result.error.message;
    };
    expect(value('999999999 % 2')).toBe(1);
    expect(value('1 % 1000000000')).toBe(1);
    expect(value('(1e9 + 1) % 2')).toBe(1);
    // what the tolerance is for stays: a quotient that is an integer up to rounding
    expect(value('(0.3 / 0.1) % 3')).toBe(0);
    expect(value('0.3 % 0.1')).toBe(0);
    expect(value('3e9 % 2')).toBe(0);
    expect(value('7 % 3')).toBe(1);
    expect(value('(1e12 + 1) % 2')).toBe(1);
    // the digits a subtraction loses are no remainder: 0.2999999999992724 % 0.1 is 0, not almost 0.1
    expect(value('(10000.3 - 10000) % 0.1')).toBe(0);
    expect(value('(1000.006 - 1000) % 0.003')).toBe(0);
    expect(evaluateParameters([{ name: 'L', expr: '10000.3 - 10000' }, { name: 'ok', expr: 'if(L % 0.1 == 0, 1, 0)' }]).ok).toEqual({ ok: true, value: 1 });
    // a division by zero stays not finite
    expect(value('5 % 0')).toMatch(/not a finite number/);
  });

  // C19: `-y` at y = 0 is −0, and atan2(−0, −1) was −π, outside the interval (−π, π] of an angle,
  // while `atan2(0 - y, -1)` was π
  it('atan2 of a negative zero is π, as of a positive one', () => {
    const result = evaluateParameters([
      { name: 'y', expr: '0' },
      { name: 'a', expr: 'atan2(-y, -1)' },
      { name: 'b', expr: 'atan2(0 - y, -1)' },
    ]);
    expect([result.a, result.b]).toEqual([{ ok: true, value: Math.PI }, { ok: true, value: Math.PI }]);
  });

  // C23: the axis of a joint on a round face of a body an insertion brought (`x1/pin`, combined
  // into `housing`) did not name the insertion `x1`: a feature added as `x1` took it over unnoticed
  it('the axis of a joint on a face of an inserted body names the insertion', () => {
    const face = { feature: 'x1/pin', role: 'side', curve: 'c', copy: [{ pattern: 'x2/pat', index: 1 }] } as const;
    const mechanism = {
      links: { base: { bodies: ['housing'] }, arm: { bodies: [] } },
      joints: { j: { type: 'revolute', parent: 'base', child: 'arm', axis: { kind: 'face', body: 'housing', face }, value: 0, lower: 0, upper: 1 } },
    };
    const doc = { ...emptyDocument(), mechanism } as unknown as Parameters<typeof namedBySections>[0];
    expect(namedBySections(doc)).toEqual(expect.arrayContaining(['housing', 'x1/pin', 'x1', 'x2/pat', 'x2']));
    expect(freshIds(doc)('x')).toBe('x3');
    expect(takenOver(doc, { type: 'addFeature', feature: { id: 'x1', name: 'x1', suppressed: false, type: 'plane', base: { kind: 'base', plane: 'XY' }, offset: 0 } } as Command)).toEqual(['x1']);
  });

  // X41: a gap larger than the largest weld (1 mm) was answered with "import again with weld 1",
  // which closes nothing, and the import with weld 1 gave the same advice again
  it('the import of an outline does not advise a weld that cannot close the gap', () => {
    const enc = (text: string): Uint8Array => new TextEncoder().encode(text);
    const dxfOf = (...groups: (string | number)[]): Uint8Array => enc(`${['0', 'SECTION', '2', 'ENTITIES', ...groups.map(String), '0', 'ENDSEC', '0', 'EOF'].join('\n')}\n`);
    const notes = (bytes: Uint8Array, weld: number): string => {
      const outcome = importOutline('dxf', bytes, { weld });
      if (!outcome.ok) throw new Error(outcome.error.message);
      return outcome.report.notes.join(' | ');
    };
    const wide = dxfOf(0, 'LINE', 8, '0', 10, 0, 20, 0, 11, 8, 21, 0, 0, 'LINE', 8, '0', 10, 10, 20, 0, 11, 20, 21, 0);
    for (const weld of [0.1, 1]) {
      expect(notes(wide, weld)).not.toContain('import again with weld');
      expect(notes(wide, weld)).toContain('no weld closes a gap of 2 mm (the largest weld is 1 mm); join the ends by an own curve that ends at both, or mend the drawing');
    }
    // a gap a weld closes is still advised so
    const narrow = dxfOf(0, 'LINE', 8, '0', 10, 0, 20, 0, 11, 8, 21, 0, 0, 'LINE', 8, '0', 10, 8.5, 20, 0, 11, 20, 21, 0);
    expect(notes(narrow, 0.1)).toContain('import again with weld 0.505 to close the gaps up to it');
  });
});

describe('the reviews of 2026-11-30: imports of outlines and meshes', () => {
  const textBytes = (text: string): Uint8Array => new TextEncoder().encode(text);
  const svgText = (body: string, root = 'width="100mm" height="100mm" viewBox="0 0 100 100"'): string => `<svg xmlns="http://www.w3.org/2000/svg" ${root}>${body}</svg>`;
  const svgRead = (text: string | Uint8Array, options: Record<string, unknown> = {}) => readSvg(typeof text === 'string' ? textBytes(text) : text, options as never);
  const refusedWith = (run: () => unknown): string => {
    try {
      run();
      return 'read';
    } catch (error) {
      return `${(error as { code?: string }).code}: ${(error as Error).message}`;
    }
  };
  const extent = (curves: { curve: ImportedCurve }[]): [number, number] => {
    const xs: number[] = [];
    const ys: number[] = [];
    for (const { curve } of curves) for (const [x, y] of curve.type === 'line' ? [curve.a, curve.b] : []) {
      xs.push(x);
      ys.push(y);
    }
    return [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
  };

  // X22: a radius of 0 in one axis is a sharp corner (SVG draws round corners only when both are
  // above 0); the reader compared 0 with 2 first and left the rect out as elliptical
  it('svg: a rect with rx="0" and ry="2", or the other way, has sharp corners', () => {
    for (const radii of ['rx="0" ry="2"', 'rx="2" ry="0"']) {
      const outcome = importOutline('svg', textBytes(svgText(`<rect width="10" height="8" ${radii}/>`)));
      expect(outcome.ok && Object.values(outcome.curves).map((c) => c.type), radii).toEqual(['line', 'line', 'line', 'line']);
    }
  });

  // X19: the name on the line of `solid` and `endsolid` is no part of the facets; a name with the
  // word `vertex` in it was read as a corner
  it('stl: a solid named "vertex" or "my vertex model" is read', () => {
    const corners = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]];
    const faces = [[0, 2, 1], [0, 1, 3], [0, 3, 2], [1, 2, 3]];
    const tetrahedron = (name: string): string => `solid ${name}\n${faces.map((f) => `facet normal 0 0 0\nouter loop\n${f.map((i) => `vertex ${corners[i].join(' ')}`).join('\n')}\nendloop\nendfacet`).join('\n')}\nendsolid ${name}\n`;
    for (const name of ['vertex', 'my vertex model', 'VERTEX 1 2 3']) expect((stl.read(textBytes(tetrahedron(name)), {}).corners.length), name).toBe(4 * 9);
  });

  // X11: an ID of a property every object has (`constructor`) is refused by the validator of IDs,
  // and the default ID of an outline was taken from the name of the file as it was
  it('outline: the default ID of a file named after a property of every object is one the validator takes', () => {
    const doc = apply([{ type: 'addFeature', feature: emptySketch('S', 'S', { kind: 'base', plane: 'XY' }) }]);
    const sketchFeature = doc.features[0] as SketchFeature;
    for (const file of ['constructor.svg', 'toString.dxf', 'valueOf.svg', 'hasOwnProperty.svg', 'isPrototypeOf.svg']) {
      const id = outlineEntryId(doc, sketchFeature, file);
      expect(id in Object.prototype, `${file} → ${id}`).toBe(false);
      const read = importOutline('svg', textBytes(svgText('<rect width="10" height="8"/>')));
      if (!read.ok) throw new Error(read.error.message);
      expect(() => applyCommand(doc, { type: 'addExternal', sketch: 'S', id, ref: { type: 'outline', curves: read.curves, readWith: read.report.readWith, anchor: 'origin', regions: true } } as Command)).not.toThrow();
    }
    expect(outlineEntryId(doc, sketchFeature, 'constructor.svg')).toBe('constructor_2');
  });

  // C18: the bytes were decoded as UTF-8 without a check: two layers whose names differ in a letter
  // of windows-1250 became one, a file in UTF-16 was refused as text outside the root
  it('svg: a file in the encoding of its XML declaration or with a UTF-16 byte order mark is read; one that is not UTF-8 and names none is refused', () => {
    const head = '<?xml version="1.0" encoding="windows-1250"?>' + svgText('<g id="Vrstva_X"><rect width="1" height="1"/></g><g id="Vrstva_Y"><circle r="1"/></g>');
    const raw = textBytes(head);
    raw[head.indexOf('Vrstva_X') + 7] = 0xe8; // č in windows-1250
    raw[head.indexOf('Vrstva_Y') + 7] = 0xf8; // ř in windows-1250
    expect(Object.keys(svgRead(raw).about.layers)).toEqual(['Vrstva_č', 'Vrstva_ř']);
    // the same bytes without the declaration: not read as something else
    const bare = raw.slice(head.indexOf('<svg'));
    expect(refusedWith(() => svgRead(bare))).toMatch(/^unreadable: the file is not UTF-8/);
    // a declaration of an encoding the platform does not know
    expect(refusedWith(() => svgRead(new Uint8Array([...textBytes('<?xml version="1.0" encoding="x-no-such"?>'), ...bare])))).toMatch(/^unreadable: .*x-no-such/);
    // a declaration of UTF-8 over bytes that are not
    expect(refusedWith(() => svgRead(new Uint8Array([...textBytes('<?xml version="1.0" encoding="UTF-8"?>'), ...bare])))).toMatch(/^unreadable: the file is not UTF-8/);
    // UTF-16 with a byte order mark, little- and big-endian
    const text = svgText('<g id="Vrstva_č"><circle r="1"/></g>');
    const utf16 = (big: boolean): Uint8Array => {
      const out = new Uint8Array(2 + 2 * text.length);
      out.set(big ? [0xfe, 0xff] : [0xff, 0xfe]);
      for (let k = 0; k < text.length; k++) {
        const code = text.charCodeAt(k);
        out[2 + 2 * k + (big ? 1 : 0)] = code & 0xff;
        out[2 + 2 * k + (big ? 0 : 1)] = code >> 8;
      }
      return out;
    };
    for (const big of [false, true]) {
      const read = svgRead(utf16(big));
      expect([read.curves.length, Object.keys(read.about.layers)], big ? 'UTF-16BE' : 'UTF-16LE').toEqual([1, ['Vrstva_č']]);
    }
  });

  // X05: a transform on the root (SVG 2) was dropped; it is the transform of the content
  it('svg: a transform on the root applies to the drawing as on a group', () => {
    const rect = '<rect width="10" height="5"/>';
    const atRoot = svgRead(svgText(rect, 'width="100mm" height="100mm" viewBox="0 0 100 100" transform="scale(2)"'));
    const onGroup = svgRead(svgText(`<g transform="scale(2)">${rect}</g>`));
    expect(extent(atRoot.curves)).toEqual([20, 10]);
    expect(atRoot.curves).toEqual(onGroup.curves);
    expect(refusedWith(() => svgRead(svgText(rect, 'width="100mm" height="100mm" viewBox="0 0 100 100" transform="shear(2)"')))).toMatch(/^unreadable: the root: the transform shear/);
  });

  // X21: every child of a `switch` was read, where SVG renders only the first that applies
  it('svg: a switch reads its first child that draws, not the others', () => {
    const read = svgRead(svgText('<switch><desc>fallbacks</desc><rect width="10" height="5"/><circle r="3"/><g id="other"><line x2="1"/></g></switch><circle r="1"/>'));
    expect(read.curves.map((c) => c.curve.type)).toEqual(['line', 'line', 'line', 'line', 'circle']);
    expect(Object.keys(read.about.layers)).toEqual(['']);
    // a group as the first child is read whole; a switch in a switch chooses again
    const nested = svgRead(svgText('<switch><g id="first"><circle r="1"/><circle r="2"/></g><circle r="3"/></switch><switch><switch><line x2="1"/><circle r="4"/></switch><circle r="5"/></switch>'));
    expect(nested.curves.map((c) => c.curve.type)).toEqual(['circle', 'circle', 'line']);
  });

  // X54: an arc of 5e-10° on a radius of 1e8 mm was read as a whole circle (2e8 mm across): the
  // angles were taken as equal within 1e-9°, not within their rounding
  it('dxf: a short arc with a positive extent stays an arc; a whole turn written with decimals is a circle', () => {
    const dxfOf = (...entities: (string | number)[][]): Uint8Array => textBytes(['0', 'SECTION', '2', 'ENTITIES', ...entities.flat().map(String), '0', 'ENDSEC', '0', 'EOF', ''].join('\n'));
    const ARC = (r: number, from: number | string, to: number | string): (string | number)[] => [0, 'ARC', 8, '0', 10, 0, 20, 0, 40, r, 50, from, 51, to];
    const types = (outcome: OutlineOutcome): string[] => (outcome.ok ? Object.values(outcome.curves).map((c) => c.type) : [outcome.error.message]);
    expect(types(importOutline('dxf', dxfOf(ARC(1e8, 0, 5e-10)), { weld: 0 }))).toEqual(['arc']);
    expect(types(importOutline('dxf', dxfOf(ARC(1e8, 0, 1e-8)), { weld: 0 }))).toEqual(['arc']);
    for (const [from, to] of [['0.1', '360.1'], ['12.345678', '372.345678'], ['-170.3', '189.7'], ['45', '45']]) expect(types(importOutline('dxf', dxfOf(ARC(1, from, to)), { weld: 0 })), `${from} to ${to}`).toEqual(['circle']);
  });

  // X42: a group asked for holds every group in it; the report says which group a layer lies in, so
  // a form can show a nested layer as held by the group around it
  it('svg: the report gives the group each nested layer lies in', () => {
    const text = svgText('<g id="Parent"><line x2="10"/><g id="Child"><circle cx="50" cy="50" r="5"/><g id="Deep"><circle r="1"/></g></g></g><g id="Child"><circle r="2"/></g><g id="Lone"><g id="Under"><circle r="3"/></g></g>');
    const about = svgRead(text).about;
    expect(Object.keys(about.layers)).toEqual(['Parent', 'Child', 'Deep', 'Under']);
    // `Child` lies in `Parent` and also outside any named group (''); `Lone` holds no shape of its own
    expect(about.parents).toEqual({ Child: ['Parent', ''], Deep: ['Child'], Under: ['Lone'] });
    expect(svgRead(svgText('<g id="a"><circle r="1"/></g>')).about.parents).toBeUndefined();
    // the meaning of the choice stays: `Parent` brings `Child` and `Deep` that lie in it
    expect(svgRead(text, { layers: ['Parent'] }).curves.map((c) => c.layer)).toEqual(['Parent', 'Child', 'Deep']);
  });

  // X21, the review of the fix: the first child was taken whatever its conditions, so the
  // Illustrator pattern (a foreignObject that requires an extension, then the drawing) read nothing,
  // and the branches passed over were counted nowhere
  it('svg: a switch takes the first child whose conditions pass for a viewer with no extensions and English, and counts the others', () => {
    const kinds = (text: string) => {
      const read = svgRead(svgText(text));
      return [read.curves.map((c) => c.curve.type).join(','), { ...read.about.skipped }];
    };
    const illustrator = '<switch><foreignObject requiredExtensions="http://ns.adobe.com/AdobeIllustrator/10.0/" x="0" y="0" width="1" height="1"><i:pgfRef xmlns:i="x" xlink:href="#a"/></foreignObject><g><rect width="10" height="5"/><circle r="3"/></g></switch>';
    expect(kinds(illustrator)).toEqual(['line,line,line,line,circle', { 'switch (branch not taken)': 1 }]);
    // an empty requiredExtensions fails too; requiredFeatures is not tested
    expect(kinds('<switch><circle r="1" requiredExtensions=""/><circle r="2" requiredFeatures="http://www.w3.org/TR/SVG11/feature#Shape"/></switch>')).toEqual(['circle', { 'switch (branch not taken)': 1 }]);
    // languages: de fails, en-GB passes, the default after it is passed over
    const language = '<switch><line x2="1" systemLanguage="de"/><circle r="2" systemLanguage="fr, en-GB"/><circle r="3"/></switch>';
    expect(kinds(language)).toEqual(['circle', { 'switch (branch not taken)': 2 }]);
    expect(svgRead(svgText(language)).curves.map((c) => (c.curve as { radius: number }).radius)).toEqual([2]);
    expect(kinds('<switch><line x2="1" systemLanguage=""/><line x2="2" systemLanguage="de"/><circle r="3"/></switch>')).toEqual(['circle', { 'switch (branch not taken)': 2 }]);
    // draw.io: a foreignObject with requiredFeatures first (taken: it is listed), then the text
    expect(kinds('<switch><foreignObject requiredFeatures="http://www.w3.org/TR/SVG11/feature#Extensibility" width="1" height="1"><div xmlns="http://www.w3.org/1999/xhtml">A</div></foreignObject><text>A</text></switch>')).toEqual(['', { foreignObject: 1, 'switch (branch not taken)': 1 }]);
    // nested: the inner switch passes over its English-less child, the outer one its second child
    expect(kinds('<switch><switch><circle r="1" systemLanguage="cs"/><line x2="1"/></switch><circle r="5"/></switch>')).toEqual(['line', { 'switch (branch not taken)': 2 }]);
    // a branch on a layer that is not read is not counted; one that is a group asked for is
    const layered = '<g id="cut"><switch><circle r="1"/><circle r="2"/></switch></g><switch><circle r="3"/><g id="cut2"><line x2="1"/></g></switch>';
    expect({ ...svgRead(svgText(layered), { layers: ['cut'] }).about.skipped }).toEqual({ 'switch (branch not taken)': 1 });
    expect({ ...svgRead(svgText(layered), { layers: ['cut2'] }).about.skipped }).toEqual({ 'switch (branch not taken)': 1 });
    expect({ ...svgRead(svgText(layered), { layers: ['other'] }).about.skipped }).toEqual({});
  });

  // X19, the review of the fix: a file on one line lost its facets to the name of the solid
  it('stl: a solid written on one line keeps its facets; a name with the word facet keeps its name', () => {
    const corners = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]];
    const faces = [[0, 2, 1], [0, 1, 3], [0, 3, 2], [1, 2, 3]];
    const facets = (end: string) => faces.map((f) => `facet normal 0 0 0${end}outer loop${end}${f.map((i) => `vertex ${corners[i].join(' ')}`).join(end)}${end}endloop${end}endfacet`).join(end);
    expect(stl.read(textBytes(`solid x ${facets(' ')} endsolid x`), {}).corners.length).toBe(4 * 9);
    expect(stl.read(textBytes(`solid my vertex model ${facets(' ')} endsolid my vertex model`), {}).corners.length).toBe(4 * 9);
    expect(stl.read(textBytes(`solid my facet model\n${facets('\n')}\nendsolid my facet vertex model\n`), {}).corners.length).toBe(4 * 9);
    expect(stl.read(textBytes(`solid facet facet vertex\n${facets('\n')}\nendsolid\n`), {}).corners.length).toBe(4 * 9);
  });

  // C18, the review of the fix: UTF-16 without a byte order mark was "a < that starts no tag" or
  // garbage, and a UTF-8 byte order mark before bytes that are not UTF-8 said nothing of it
  it('svg: UTF-16 without a byte order mark and a UTF-8 mark before other bytes are refused by name', () => {
    const text = svgText('<circle r="1"/>');
    const utf16 = (big: boolean, prefix = ''): Uint8Array => {
      const all = prefix + text;
      const out = new Uint8Array(2 * all.length);
      for (let k = 0; k < all.length; k++) out[2 * k + (big ? 1 : 0)] = all.charCodeAt(k);
      return out;
    };
    for (const big of [false, true]) expect(refusedWith(() => svgRead(utf16(big)))).toMatch(/^unreadable: the file is UTF-16 without a byte order mark/);
    // a declaration of UTF-16 over bytes that are neither UTF-8 nor marked
    const declared = new Uint8Array([...textBytes('<?xml version="1.0" encoding="UTF-16"?>'), ...textBytes(text)]);
    declared[declared.length - 3] = 0xe8;
    expect(refusedWith(() => svgRead(declared))).toMatch(/^unreadable: the file is UTF-16 without a byte order mark/);
    const marked = new Uint8Array([0xef, 0xbb, 0xbf, ...textBytes('<svg id="Vrstva_X"/>')]);
    marked[marked.length - 4] = 0xe8;
    expect(refusedWith(() => svgRead(marked))).toMatch(/^unreadable: the file begins with the byte order mark of UTF-8 and is not UTF-8/);
  });

  // the second review of the fixes: a branch not taken was counted by the layer around the switch,
  // not by its own (X21); UTF-16 without a mark after white space was "text outside the root" (C18);
  // `facet normal` inside the name of a solid started a facet (X19)
  it('the second review: the count of a branch by its own layer, UTF-16 after white space, facet normal in a name', () => {
    const branches = (layers: string[]) => ({ ...svgRead(svgText('<switch><line x2="1"/><g id="X"><circle r="2"/></g></switch>'), { layers }).about.skipped });
    expect(branches([''])).toEqual({});
    expect(branches(['X'])).toEqual({ 'switch (branch not taken)': 1 });
    expect({ ...svgRead(svgText('<switch><line x2="1"/><line x2="2"/></switch>'), { layers: [''] }).about.skipped }).toEqual({ 'switch (branch not taken)': 1 });
    const text = `\n${svgText('<circle r="1"/>')}`;
    for (const big of [false, true]) {
      const out = new Uint8Array(2 * text.length);
      for (let k = 0; k < text.length; k++) out[2 * k + (big ? 1 : 0)] = text.charCodeAt(k);
      expect(refusedWith(() => svgRead(out)), big ? 'UTF-16BE' : 'UTF-16LE').toMatch(/^unreadable: the file is UTF-16 without a byte order mark/);
    }
    const corners = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]];
    const faces = [[0, 2, 1], [0, 1, 3], [0, 3, 2], [1, 2, 3]];
    const facets = (end: string) => faces.map((f) => `facet normal 0 0 0${end}outer loop${end}${f.map((i) => `vertex ${corners[i].join(' ')}`).join(end)}${end}endloop${end}endfacet`).join(end);
    expect(stl.read(textBytes(`solid my facet normal vertex model\n${facets('\n')}\nendsolid my facet normal vertex model\n`), {}).corners.length).toBe(4 * 9);
    expect(stl.read(textBytes(`solid x ${facets(' ')} endsolid x`), {}).corners.length).toBe(4 * 9);
    expect(stl.read(textBytes(`solid facet normal ${facets(' ')} endsolid`), {}).corners.length).toBe(4 * 9);
  });
});

describe('the reviews of 2026-11-30: queries and exports', () => {
  const solver = { solve: () => ({ status: 'failed', points: {}, radii: {}, degreesOfFreedom: 0, conflicting: [], redundant: [] }) } as never;
  const newEngine = () => createEngine({ solver, kernel: {} as never });

  // X50: what a query keeps was handed to the caller as it was kept; a caller that changed it
  // changed every later answer for the same state
  it('what a query keeps is frozen, and so is the diagnosis every engine gives a sketch that did not evaluate', () => {
    const memo = new Memo();
    const owner = {};
    const kept = memo.get([owner], 'k', () => ({ faces: [{ name: 'a', normal: [0, 0, 1] }], solid: { positions: new Float32Array(3) } }));
    expect(() => kept.faces.splice(0, 1)).toThrow(TypeError);
    expect(() => {
      (kept.faces[0].normal as number[])[2] = -1;
    }).toThrow(TypeError);
    expect(memo.get([owner], 'k', () => ({ faces: [], solid: { positions: new Float32Array(0) } })).faces).toEqual([{ name: 'a', normal: [0, 0, 1] }]);
    // a typed array cannot be frozen and is left as it is
    expect(kept.solid.positions.length).toBe(3);
    const engine = newEngine();
    engine.execute({ type: 'addFeature', feature: { ...emptySketch('S', 'S', { kind: 'base', plane: 'XY' }), suppressed: true } });
    const unavailable = engine.diagnoseSketch('S');
    expect(unavailable.status).toBe('unavailable');
    expect(() => unavailable.free.push({} as never)).toThrow(TypeError);
  });

  // X51: the query catalog copied the map of the columns but not the columns, which every engine
  // of the process shares
  it('a table of the query catalog cannot be changed, nor can the catalogs; catalogTable copies them', () => {
    const [first, second] = [newEngine(), newEngine()];
    const table = first.query('catalog', { name: 'materials' });
    if (!table.ok) throw new Error(table.error.message);
    const title = table.result.columns.density.title;
    expect(() => {
      // @ts-expect-error the answer is read-only in its type too
      table.result.columns.density.title = 'changed';
    }).toThrow(TypeError);
    expect(() => {
      (table.result.rows.PLA as Record<string, number | string>).density = 999;
    }).toThrow(TypeError);
    const again = second.query('catalog', { name: 'materials' });
    if (!again.ok) throw new Error(again.error.message);
    expect(again.result.columns.density.title).toBe(title);
    expect(again.result.rows.PLA.density).toBe(DATA_CATALOGS.materials.rows.PLA.density);
    expect(() => {
      // @ts-expect-error a catalog is read-only in its type too
      DATA_CATALOGS.materials.columns.density.title = 'changed';
    }).toThrow(TypeError);
    expect(Object.isFrozen(DATA_CATALOGS.metricThreads.rows.M3)).toBe(true);
    const nuts = catalogTable(DATA_CATALOGS, 'hexNuts') as CatalogTable;
    expect(nuts.columns).toEqual(DATA_CATALOGS.hexNuts.columns);
    expect(nuts.columns.thread).not.toBe((DATA_CATALOGS.hexNuts.columns as CatalogTable['columns']).thread);
  });

  // X48, second round: the contact with the bed was measured within the precision of the largest
  // coordinate too, so the foot of an L 0.5 mm above the bed lay on it once the body was 1e6 mm
  // along X. (With the real kernel such a step that far out is no step: the kernel merges its
  // wall into a ramp, measured in the review. The query itself is pinned with a mesh written by
  // hand in print.test.ts, "the precision of the contact".)
  it('print: the contact with the bed is measured to the precision along the normal of the face', () => {
    const normals: Vec3[] = [[0, 0, -1], [0, 0, 1], [0, -1, 0], [1, 0, 0], [0, 1, 0], [-1, 0, 0]];
    for (const x0 of [0, 1e6]) {
      const foot = moved(box(), [x0 + 4, 0, 0.5]);
      const solid = together(moved(box(), [x0, 0, 0]), { ...foot, faceIds: foot.faceIds.map((face) => face + 10) });
      const bounds = { min: [x0, 0, 0] as Vec3, max: [x0 + 8, 3, 10.5] as Vec3 };
      const pass = printPass(solid, frameOfDirection([0, 0, 1]), Math.PI / 4, (face) => normals[face % 10], (along) => coordinatePrecisionAlong(along, { bounds }));
      expect([...pass.contact.keys()], `at ${x0}`).toEqual([0]);
      expect(pass.overhang.get(10)?.from, `at ${x0}`).toBeCloseTo(0.5, 6);
    }
  });

  // X40, second round: with the products rounded to nine digits of the largest diagonal element,
  // the shaft of X40 laid along (1, 2, 3) was written with a negative eigenvalue, and a plate
  // 100 × 100 × 0.001 broke ixx + iyy ≥ izz (it did before X40 too). Third round: a test by
  // minors in doubles misjudged the tight triangle inequality of a skew shaft, and a rounded tensor
  // it let through could have an axial moment several times too large.
  describe('robot descriptions: the written inertia tensor has the principal moments of the computed one', () => {
    // the test's own eigenvalue solver: Jacobi rotations on the largest element, ascending
    const eigenvalues = (matrix: number[][]): number[] => {
      const a = matrix.map((row) => [...row]);
      for (let step = 0; step < 100; step++) {
        let [p, q] = [0, 1];
        for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) if (Math.abs(a[i][j]) > Math.abs(a[p][q])) [p, q] = [i, j];
        if (Math.abs(a[p][q]) < 1e-300) break;
        const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const [c, s] = [1 / Math.sqrt(t * t + 1), t / Math.sqrt(t * t + 1)];
        for (let k = 0; k < 3; k++) [a[k][p], a[k][q]] = [c * a[k][p] - s * a[k][q], s * a[k][p] + c * a[k][q]];
        for (let k = 0; k < 3; k++) [a[p][k], a[q][k]] = [c * a[p][k] - s * a[q][k], s * a[p][k] + c * a[q][k]];
      }
      return [a[0][0], a[1][1], a[2][2]].sort((x, y) => x - y);
    };
    const symmetric = ([xx, yy, zz, xy, xz, yz]: number[]): number[][] => [[xx, xy, xz], [xy, yy, yz], [xz, yz, zz]];
    // Asserts on the texts as a reader parses them. The tolerances of the test's own solver:
    // an eigenvalue is known to a few 1e−15 of the largest, so a difference of 1e−14 of the largest
    // is noise on top of the 1e−6 the rule allows, and the triangle inequality of the computed
    // tensor counts only when it holds by more than that noise.
    const written = (I: number[][]): { exactly: boolean; worst: number } => {
      const t = inertiaTexts(I);
      const texts = [t.xx, t.yy, t.zz, t.xy, t.xz, t.yz];
      for (const text of texts) expect(text).toMatch(/^-?\d+(\.\d+)?$/); // a plain decimal, no exponent
      const exact = [I[0][0], I[1][1], I[2][2], I[0][1], I[0][2], I[1][2]].map((value) => value / 1e9);
      const [want, got] = [eigenvalues(symmetric(exact)), eigenvalues(symmetric(texts.map(Number)))];
      const noise = 1e-14 * Math.abs(want[2]);
      let worst = 0;
      for (let k = 0; k < 3; k++) {
        expect(Math.abs(got[k] - want[k])).toBeLessThanOrEqual(1e-6 * Math.abs(want[k]) + noise);
        if (want[k] !== 0) worst = Math.max(worst, Math.abs(got[k] - want[k]) / Math.abs(want[k]));
      }
      if (want[0] > noise) expect(got[0]).toBeGreaterThan(0);
      if (want[0] + want[1] - want[2] > noise) expect(got[0] + got[1] - got[2]).toBeGreaterThanOrEqual(-noise);
      return { exactly: texts.every((text, k) => Number(text) === exact[k]) && texts.some((text, k) => text !== significant(exact[k], k < 3 ? exact[k] : Math.max(...exact.slice(0, 3)))), worst };
    };
    // a cylinder (g, mm) along the unit vector d, and a box turned by the rows of `turn`, in g·mm²
    const cylinder = (m: number, r: number, length: number, d: number[]): number[][] => {
      const [axial, across] = [(m * r * r) / 2, (m * (3 * r * r + length * length)) / 12];
      return [0, 1, 2].map((i) => [0, 1, 2].map((j) => across * ((i === j ? 1 : 0) - d[i] * d[j]) + axial * d[i] * d[j]));
    };
    const box = (m: number, a: number, b: number, c: number, turn: number[][] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]): number[][] => {
      const principal = [(m * (b * b + c * c)) / 12, (m * (a * a + c * c)) / 12, (m * (a * a + b * b)) / 12];
      return [0, 1, 2].map((i) => [0, 1, 2].map((j) => principal.reduce((sum, moment, k) => sum + turn[k][i] * moment * turn[k][j], 0)));
    };
    // seeded: the same directions and turns on every run
    let seed = 20261130;
    const random = (): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 2 ** 32;
    };
    const direction = (): number[] => {
      for (;;) {
        const v = [2 * random() - 1, 2 * random() - 1, 2 * random() - 1];
        const length = Math.hypot(...v);
        if (length > 0.1 && length <= 1) return v.map((x) => x / length);
      }
    };
    const rotation = (): number[][] => {
      const [w, x, y, z] = (() => {
        for (;;) {
          const q = [2 * random() - 1, 2 * random() - 1, 2 * random() - 1, 2 * random() - 1];
          const length = Math.hypot(...q);
          if (length > 0.1 && length <= 1) return q.map((v) => v / length);
        }
      })();
      return [
        [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)],
        [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)],
        [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)],
      ];
    };
    const shaftMass = (1.24 * Math.PI * 0.01 * 10000) / 1000;
    const unit = (v: number[]): number[] => v.map((x) => x / Math.hypot(...v));

    it('the shaft of X40 along fixed and random directions', () => {
      const fixed = [[1, 1, 1], [1, 1, 0], [1, 2, 2], [0, 1, 2], [1, 2, 3], [1, 0, 0], [0, 1, 0], [0, 0, 1]].map(unit);
      for (const d of [...fixed, ...Array.from({ length: 300 }, direction)]) written(cylinder(shaftMass, 0.1, 10000, d));
      // along an axis of the model the rounded texts are the computed tensor already
      expect(written(cylinder(shaftMass, 0.1, 10000, [0, 0, 1])).exactly).toBe(false);
      // across the axes the products cannot be rounded: the axial moment is below their step
      expect(written(cylinder(shaftMass, 0.1, 10000, unit([1, 1, 1]))).exactly).toBe(true);
    });

    it('a thin strip turned at random, and the thin plate', () => {
      for (let k = 0; k < 200; k++) written(box(1.24, 100, 1, 0.01, rotation()));
      expect(written(box(12.4, 100, 100, 0.001)).exactly).toBe(true);
    });

    it('an ordinary body is written rounded, as before', () => {
      const ordinary = [[3000.5, -12.25, 0], [-12.25, 2500.125, 1e-14], [0, 1e-14, 1800]];
      expect(inertiaTexts(ordinary)).toEqual({ xx: '0.0000030005', yy: '0.000002500125', zz: '0.0000018', xy: '-0.00000001225', xz: '0', yz: '0' });
      // and so is one that is exact as rounded, also without volume
      expect(inertiaTexts([[1, 0, 0], [0, 1, 0], [0, 0, 0]])).toEqual({ xx: '0.000000001', yy: '0.000000001', zz: '0', xy: '0', xz: '0', yz: '0' });
    });

    it('exactDecimal reads back every finite double, written without an exponent', () => {
      for (const value of [2.2e-308, 5e-324, -4.9e-324, 1.5e21, -1.7976931348623157e308, 1e-7, 1.2345678901234567e-12, 0.1, 123.456, Number.MAX_SAFE_INTEGER]) {
        const text = exactDecimal(value);
        expect(text).toMatch(/^-?\d+(\.\d+)?$/);
        expect(Number(text)).toBe(value);
      }
      expect(exactDecimal(1.5e21)).toBe('1500000000000000000000');
      expect(exactDecimal(1e-7)).toBe('0.0000001');
      expect(exactDecimal(-0)).toBe('0');
      expect(exactDecimal(0)).toBe('0');
    });
  });

  // X20: two IDs with lone surrogates (`a\ud800`, `a\ud801`) were accepted, and UTF-8 made both
  // U+FFFD, so the STL of each body had one name and the export threw
  it('an ID with half of a character is refused, in a command and in a loaded document', () => {
    const XY = { kind: 'base', plane: 'XY' } as const;
    for (const id of ['a\ud800', 'a\udc00', '\udfffa', 'a\ud800\ud800']) {
      expect(() => applyCommand(emptyDocument(), { type: 'addFeature', feature: emptySketch(id, 's', XY) })).toThrow(`addFeature.feature.id: the ID ${JSON.stringify(id)} is not allowed: it holds half of a character (a lone UTF-16 surrogate); an ID is whole text`);
    }
    const sketch = applyCommand(emptyDocument(), { type: 'addFeature', feature: emptySketch('S', 'S', XY) });
    expect(() => applyCommand(sketch, { type: 'addPoint', sketch: 'S', id: 'p\ud801', x: 0, y: 0 })).toThrow(/addPoint\.id: the ID "p\\ud801" is not allowed: it holds half of a character/);
    // a whole pair is one character and stays allowed, as do names and labels
    expect(applyCommand(sketch, { type: 'addPoint', sketch: 'S', id: 'p😀', x: 0, y: 0 }).features[0]).toMatchObject({ points: { 'p😀': { x: 0, y: 0 } } });
    expect(applyCommand(emptyDocument(), { type: 'addFeature', feature: emptySketch('S', 'name \ud800', XY) }).features[0].name).toBe('name \ud800');
    const saved = JSON.stringify(applyCommand(emptyDocument(), { type: 'addFeature', feature: emptySketch('S', 'S', XY) })).replace('"id":"S"', '"id":"S\\ud800"');
    expect(() => validateDocument(JSON.parse(saved))).toThrow(/the ID "S\\ud800" is not allowed: it holds half of a character/);
    const engine = newEngine();
    expect(engine.load(saved)).toMatchObject({ ok: false, error: { code: 'invalidDocument' } });
  });

  // X55: a material named as the shown name of another (`PLA #ff0000` beside red and blue PLA) gave
  // two base materials one name
  it('3MF: a base material name that repeats gets a number', () => {
    const { bases, indexOf } = baseMaterials([
      { body: 'a', name: 'a', color: '#ff0000', material: 'PLA' },
      { body: 'b', name: 'b', color: '#0000ff', material: 'PLA' },
      { body: 'c', name: 'c', color: '#808080', material: 'PLA #ff0000' },
      { body: 'd', name: 'd', color: '#808080', material: 'PLA #ff0000' },
      { body: 'e', name: 'e', color: '#00ff00', material: 'PLA #ff0000 (2)' },
    ]);
    expect(bases.map((base) => base.name)).toEqual(['PLA #ff0000', 'PLA #0000ff', 'PLA #ff0000 (2)', 'PLA #ff0000 (2) (2)']);
    expect(indexOf).toEqual([0, 1, 2, 2, 3]);
  });

  // X28: `pieces` kept only the shells above 0.001 mm³, so a cube of 0.09 mm (0.000729 mm³), made
  // by a successful extrude, was a body in no piece
  it('X28: a body smaller than the threshold is one piece; crumbs, the wall of a cavity and the warning stay as they were', () => {
    const cube = (edge: number, at: Vec3): Solid => moved(prism([[0, 0], [edge, 0], [edge, edge], [0, edge]], 0, edge, () => 2), at);
    const inverted = (solid: Solid): Solid => {
      const triangles = Uint32Array.from(solid.triangles);
      for (let i = 0; i < triangles.length; i += 3) [triangles[i + 1], triangles[i + 2]] = [triangles[i + 2], triangles[i + 1]];
      return { ...solid, triangles };
    };
    const tiny = cube(0.09, [0, 0, 0]);
    const tinyApart = cube(0.09, [1, 0, 0]);
    const plate = cube(10, [5, 5, 0]);
    expect(volumeOf(tiny)).toBeGreaterThan(0);
    expect(volumeOf(tiny)).toBeLessThan(INTERFERENCE_THRESHOLD);
    // a tiny body: one piece, alone or as two shells apart (they cannot be told from crumbs)
    expect(bodyPieces(tiny)).toHaveLength(0);
    expect(pieceCount(tiny)).toBe(1);
    expect(pieceCount(together(tiny, tinyApart))).toBe(1);
    // an ordinary body with a crumb beside it counts its real piece only
    expect(pieceCount(together(plate, tiny))).toBe(1);
    expect(pieceCount(together(plate, cube(10, [20, 0, 0])))).toBe(2);
    // the wall of a cavity is no piece: inside a body, alone, and an empty body
    expect(pieceCount(together(plate, inverted(cube(2, [9, 9, 4]))))).toBe(1);
    expect(pieceCount(inverted(plate))).toBe(0);
    expect(pieceCount(inverted(tiny))).toBe(0);
    // the fallback goes by the volume of the body, the `volume` of the same answer (the review of
    // the fix): the wall of a cavity with a tiny shell beside it has a negative volume and no piece
    expect(pieceCount(together(inverted(plate), tinyApart))).toBe(0);
    expect(pieceCount({ positions: new Float32Array(0), triangles: new Uint32Array(0), faceIds: new Uint32Array(0) })).toBe(0);
    // the warning `notJoined` still needs two pieces above the threshold: none for two tiny shells
    // or a crumb beside a body (the kernel is not asked)
    expect(loosePieces({} as never, tiny, together(tiny, tinyApart), () => false)).toEqual({ pieces: [], unmeasured: 0 });
    expect(loosePieces({} as never, plate, together(plate, tinyApart), () => false)).toEqual({ pieces: [], unmeasured: 0 });
  });
});

// B11 (the owner, 2026-11-30): every step keeps the whole document before it, and nothing was
// released until a load; a model of 31 bodies grew by about 0.65 MB per edit.
describe('the undo stack holds a limited number of steps', () => {
  const setP = (value: number): Command => ({ type: 'setParameter', name: 'p', expr: String(value) });
  const valueOf = (engine: ReturnType<typeof createEngine>, name = 'p') => engine.getState().document.parameters.find((parameter) => parameter.name === name)?.expr;
  const pOf = (engine: ReturnType<typeof createEngine>) => valueOf(engine);

  // the edges of the limit: with exactly as many commands as it holds every one is undone, with one
  // more the first is not
  it('200 commands are undone to the empty document, 201 to the document after the first', () => {
    for (const [commands, left] of [[199, undefined], [200, undefined], [201, '1']] as const) {
      const { engine, run } = mockEngine();
      for (let i = 1; i <= commands; i++) run(setP(i));
      let undos = 0;
      while (engine.getState().canUndo) {
        engine.undo();
        undos += 1;
      }
      expect([commands, undos, pOf(engine)]).toEqual([commands, Math.min(commands, MAX_UNDO_STEPS), left]);
    }
  });

  it('250 commands are 200 undos back to the document after the 50th, and redo brings all 200 back', () => {
    expect(MAX_UNDO_STEPS).toBe(200);
    const { engine, run } = mockEngine();
    for (let i = 1; i <= 250; i++) run(setP(i));
    let undos = 0;
    while (engine.getState().canUndo) {
      engine.undo();
      undos += 1;
    }
    expect(undos).toBe(200);
    expect(pOf(engine)).toBe('50');
    // an undo with nothing left changes nothing
    engine.undo();
    expect(pOf(engine)).toBe('50');
    let redos = 0;
    while (engine.getState().canRedo) {
      engine.redo();
      redos += 1;
    }
    expect(redos).toBe(200);
    expect(pOf(engine)).toBe('250');
    expect(engine.getState().canUndo).toBe(true);
  });

  it('a command after some undos clears redo; what was dropped stays dropped', () => {
    const { engine, run } = mockEngine();
    for (let i = 1; i <= 250; i++) run(setP(i));
    for (let i = 0; i < 10; i++) engine.undo();
    expect(pOf(engine)).toBe('240');
    expect(engine.getState().canRedo).toBe(true);
    run(setP(1000));
    expect(engine.getState().canRedo).toBe(false);
    // the stack holds the documents with 50 to 240 now (191); twenty more commands make 211, and
    // the eleven oldest are dropped
    for (let i = 1; i <= 20; i++) run(setP(2000 + i));
    let undos = 0;
    while (engine.getState().canUndo) {
      engine.undo();
      undos += 1;
    }
    expect(undos).toBe(200);
    expect(pOf(engine)).toBe('61');
  });

  it('a batch is one step', () => {
    const { engine, run } = mockEngine();
    for (let i = 1; i <= 250; i++) run({ type: 'batch', commands: [setP(i), { type: 'setParameter', name: 'q', expr: String(i) }] });
    let undos = 0;
    while (engine.getState().canUndo) {
      engine.undo();
      undos += 1;
    }
    expect(undos).toBe(200);
    expect(pOf(engine)).toBe('50');
    expect(valueOf(engine, 'q')).toBe('50');
  });

  it('load still empties both stacks', () => {
    const { engine, run } = mockEngine();
    for (let i = 1; i <= 5; i++) run(setP(i));
    engine.undo();
    expect(engine.load(engine.save())).toMatchObject({ ok: true, state: { canUndo: false, canRedo: false } });
  });
});

describe('the reviews of 2026-11-30: the cycles of parameters are found in one pass', () => {
  type Parameter = { name: string; expr: string };

  // The names an expression uses, of a number or of a comparison; none when it does not parse.
  const namesOf = (expr: string): string[] => {
    const asNumber = analyzeExpression(expr);
    if (asNumber.ok) return asNumber.names;
    const asCheck = analyzeExpression(expr, { kind: 'check' });
    return asCheck.ok ? asCheck.names : [];
  };

  // X30: evaluateParameters as it was before the fix, with its search for a cycle from each parameter
  // apart (the square of the length of a chain); the reference of the differential test.
  function referenceParameters(parameters: readonly Parameter[]): Environment {
    const exprs = new Map(parameters.map((p) => [p.name, p.expr]));
    const uses = new Map<string, string[]>();
    for (const [name, expr] of exprs) uses.set(name, namesOf(expr).filter((used) => exprs.has(used)));
    const onCycle = (start: string): boolean => {
      const seen = new Set<string>();
      const queue = [...(uses.get(start) as string[])];
      while (queue.length > 0) {
        const name = queue.pop() as string;
        if (name === start) return true;
        if (seen.has(name)) continue;
        seen.add(name);
        queue.push(...(uses.get(name) as string[]));
      }
      return false;
    };
    const done = new Map<string, Environment[string]>();
    for (const name of exprs.keys()) if (onCycle(name)) done.set(name, { ok: false, error: { code: 'cycle', message: `parameter "${name}" depends on itself` } });
    // the lookup over what is done, as the old function read its map
    const evaluate = (name: string): void => void done.set(name, evaluateNumber(exprs.get(name) as string, Object.fromEntries(done)));
    for (const root of exprs.keys()) {
      const path: { name: string; next: number }[] = [{ name: root, next: 0 }];
      while (path.length > 0) {
        const top = path[path.length - 1];
        if (done.has(top.name)) {
          path.pop();
          continue;
        }
        const pending = uses.get(top.name) as string[];
        while (top.next < pending.length && done.has(pending[top.next])) top.next++;
        if (top.next < pending.length) path.push({ name: pending[top.next++], next: 0 });
        else {
          evaluate(top.name);
          path.pop();
        }
      }
    }
    return Object.fromEntries(parameters.map((p) => [p.name, done.get(p.name) as Environment[string]]));
  }

  // A deterministic generator (the linear congruential one of outline.test.ts).
  let seed = 20261202;
  const random = (): number => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  const pick = <T,>(items: readonly T[]): T => items[Math.floor(random() * items.length)];

  // A table of up to ten parameters p0, p1, …: sums, differences, products and quotients of small
  // numbers, of the parameters (any of them, itself too) and of two names that are not parameters,
  // now and then a choice, a comparison where a number is expected or an expression that does not parse.
  function randomTable(): Parameter[] {
    const names = Array.from({ length: Math.floor(random() * 11) }, (_, i) => `p${i}`);
    const pool = [...names, ...names, 'x', 'nosuch'];
    const term = (): string => (random() < 0.3 ? String(Math.floor(random() * 4)) : pick(pool));
    const expression = (): string => {
      const kind = random();
      if (kind < 0.06) return pick(['(', `${pick(pool)} +`, '1 +* 2', 'nofunction(1)', '2 3', `${pick(pool)} ${pick(pool)}`]);
      if (kind < 0.09) return `${term()} > 1`;
      if (kind < 0.15) return `if(${term()} > 1, ${term()}, ${term()})`;
      let expr = term();
      for (let count = Math.floor(random() * 3); count > 0; count--) expr += ` ${pick(['+', '-', '*', '/'])} ${term()}`;
      return expr;
    };
    return names.map((name) => ({ name, expr: expression() }));
  }

  const parses = (expr: string): boolean => analyzeExpression(expr).ok || analyzeExpression(expr, { kind: 'check' }).ok;
  // every use of a name, as written
  const namesIn = (expr: string): string[] => expr.match(/\b(p\d+|x|nosuch)\b/g) ?? [];

  // What a table holds, for the count of the kinds the tables covered.
  function kindsOf(table: readonly Parameter[]): string[] {
    const inTable = new Set(table.map((p) => p.name));
    const uses = new Map(table.map((p) => [p.name, namesOf(p.expr).filter((used) => inTable.has(used))]));
    const reach = new Map<string, Set<string>>();
    for (const start of inTable) {
      const seen = new Set<string>();
      const queue = [...(uses.get(start) as string[])];
      while (queue.length > 0) {
        const name = queue.pop() as string;
        if (seen.has(name)) continue;
        seen.add(name);
        queue.push(...(uses.get(name) as string[]));
      }
      reach.set(start, seen);
    }
    const reaches = (a: string, b: string): boolean => (reach.get(a) as Set<string>).has(b);
    const cyclic = [...inTable].filter((name) => reaches(name, name));
    const together = (a: string, b: string): boolean => a === b || (reaches(a, b) && reaches(b, a));
    const sizes = cyclic.map((name) => cyclic.filter((other) => together(name, other)).length);
    const plain = [...inTable].filter((name) => !reaches(name, name));
    const kinds: [string, boolean][] = [
      ['empty', table.length === 0],
      ['no cycle', table.length > 0 && cyclic.length === 0],
      ['a self reference', table.some((p) => (uses.get(p.name) as string[]).includes(p.name))],
      ['a cycle of two', sizes.includes(2)],
      ['a cycle of many', sizes.some((size) => size > 2)],
      ['two cycles joined by a path', cyclic.some((a) => cyclic.some((b) => !together(a, b) && reaches(a, b)))],
      ['depends on a cycle, not on it', plain.some((name) => cyclic.some((on) => reaches(name, on)))],
      ['used by a cycle, not on it', plain.some((name) => cyclic.some((on) => reaches(on, name)))],
      ['a name that is not a parameter', table.some((p) => namesOf(p.expr).some((used) => !inTable.has(used)))],
      ['does not parse', table.some((p) => !parses(p.expr))],
      ['a name used twice', table.some((p) => parses(p.expr) && new Set(namesIn(p.expr)).size < namesIn(p.expr).length)],
    ];
    return kinds.filter(([, holds]) => holds).map(([kind]) => kind);
  }

  // X30
  it('the parameters on a cycle and every other answer are those of the search from each parameter, over 3000 random tables', () => {
    const counts = new Map<string, number>();
    for (let i = 0; i < 3000; i++) {
      const table = randomTable();
      for (const kind of kindsOf(table)) counts.set(kind, (counts.get(kind) ?? 0) + 1);
      const expected = referenceParameters(table);
      const actual = evaluateParameters(table);
      expect(Object.keys(actual)).toEqual(Object.keys(expected));
      expect(actual, JSON.stringify(table)).toStrictEqual(expected);
    }
    for (const kind of ['empty', 'no cycle', 'a self reference', 'a cycle of two', 'a cycle of many', 'two cycles joined by a path', 'depends on a cycle, not on it', 'used by a cycle, not on it', 'a name that is not a parameter', 'does not parse', 'a name used twice']) {
      expect(counts.get(kind) ?? 0, kind).toBeGreaterThanOrEqual(200);
    }
  });

  const chainOf = (n: number): Parameter[] => [{ name: 'p0', expr: '1' }, ...Array.from({ length: n - 1 }, (_, i) => ({ name: `p${i + 1}`, expr: `p${i} + 1` }))];

  // X30
  it('a chain of 100,000 parameters, in order and reversed, and a ring of as many, evaluate without running out of stack, in seconds', () => {
    const n = 100_000;
    const start = performance.now();
    const chain = chainOf(n);
    expect(evaluateParameters(chain)[`p${n - 1}`]).toEqual({ ok: true, value: n });
    // the last one first: both walks go the whole length of the chain from the first root
    const reversed = [...chain].reverse();
    expect(evaluateParameters(reversed)[`p${n - 1}`]).toEqual({ ok: true, value: n });
    // one component of 100,000 members
    const ring = [{ name: 'p0', expr: `p${n - 1} + 1` }, ...chain.slice(1)];
    const environment = evaluateParameters(ring);
    expect(Object.values(environment).filter((result) => !result.ok && result.error.code === 'cycle')).toHaveLength(n);
    // The three take about a second; the search from each parameter would take minutes for one. The
    // bound is asserted here because the time limit of a test does not stop one that never awaits
    // (the review of X30).
    expect(performance.now() - start).toBeLessThan(20_000);
  }, 60_000);

  // X30, its review: the table is read into a map, so of two parameters of one name the first keeps
  // the place and the last the expression; the random tables never repeat a name.
  it('a table that repeats a name gives the answers of the search from each parameter', () => {
    const tables: Parameter[][] = [
      [{ name: 'a', expr: '1' }, { name: 'a', expr: '2' }],
      [{ name: 'a', expr: 'b + 1' }, { name: 'b', expr: '2' }, { name: 'a', expr: 'a + 1' }],
      [{ name: 'a', expr: 'a' }, { name: 'b', expr: 'a + 1' }, { name: 'a', expr: '3' }],
      [{ name: 'a', expr: '1' }, { name: 'b', expr: 'a' }, { name: 'c', expr: 'b' }, { name: 'a', expr: 'c' }, { name: 'd', expr: 'a + nosuch' }],
    ];
    for (const table of tables) {
      const expected = referenceParameters(table);
      const actual = evaluateParameters(table);
      expect(Object.keys(actual), JSON.stringify(table)).toEqual(Object.keys(expected));
      expect(actual, JSON.stringify(table)).toStrictEqual(expected);
    }
    // the last expression of `a` closes the ring a, b, c; d depends on it and on an unknown name
    expect(Object.values(evaluateParameters(tables[3])).map((result) => (result.ok ? 'ok' : result.error.code))).toEqual(['cycle', 'cycle', 'cycle', 'dependsOnError']);
  });

  // X30: the search from each parameter took 50, 173 and 728 ms for chains of 1,000, 2,000 and 4,000
  it('the cost grows with the length of a chain, not with its square', () => {
    // the best of three, each over a table of its own (the result is memoised by the identity of the table)
    const best = (n: number): number => {
      let least = Infinity;
      for (let i = 0; i < 3; i++) {
        const table = chainOf(n);
        const start = performance.now();
        evaluateParameters(table);
        least = Math.min(least, performance.now() - start);
      }
      return least;
    };
    best(10_000); // warm-up
    const short = best(10_000);
    const long = best(40_000);
    // four times as long: linear is four times the time, the square sixteen times
    expect(long / short).toBeLessThan(10);
  }, 60_000);
});

describe('the reviews of 2026-11-30: the nearest triangle of a surface is searched by place', () => {
  // R-P2.3: `nearestOnSurface` narrows the triangles it measures by a tree of boxes, and `areaOf`
  // with `eps` the partners of a sheet. Both must answer as the passes over every triangle did
  // (nearest-reference.ts), to the bit: the same distance by Object.is and the same face, since the
  // face of the nearest triangle decides `planar` of `penetration`, and at an edge two faces share
  // the two candidates differ by rounding alone. The solids are made by hand and by a seeded
  // generator; the points are where ties and rounding live.
  const rng = (start: number) => {
    let state = start >>> 0;
    return (): number => {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };
  interface Built {
    positions: number[];
    triangles: number[];
    faceIds: number[];
  }
  const empty = (): Built => ({ positions: [], triangles: [], faceIds: [] });
  const solidOf = (b: Built, move: (p: Vec3) => Vec3 = (p) => p): Solid => {
    const positions = new Float32Array(b.positions.length);
    for (let v = 0; v < b.positions.length; v += 3) positions.set(move([b.positions[v], b.positions[v + 1], b.positions[v + 2]]), v);
    return { positions, triangles: Uint32Array.from(b.triangles), faceIds: Uint32Array.from(b.faceIds) };
  };
  // n × n cells of two triangles from `o` along u and v, with vertices of their own
  const quad = (b: Built, o: Vec3, u: Vec3, v: Vec3, n: number, face: number): void => {
    const first = b.positions.length / 3;
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) b.positions.push(...[0, 1, 2].map((k) => o[k] + (u[k] * i) / n + (v[k] * j) / n));
    const at = (i: number, j: number): number => first + i * (n + 1) + j;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        b.triangles.push(at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j), at(i + 1, j + 1), at(i, j + 1));
        b.faceIds.push(face, face);
      }
    }
  };
  // a box with a face of its own per side, each divided into its own number of cells
  const cuboid = ([x, y, z]: Vec3, cells: number[], origin: Vec3 = [0, 0, 0]): Built => {
    const b = empty();
    const o = (dx: number, dy: number, dz: number): Vec3 => [origin[0] + dx, origin[1] + dy, origin[2] + dz];
    quad(b, o(0, 0, 0), [0, y, 0], [x, 0, 0], cells[0], 0);
    quad(b, o(0, 0, z), [x, 0, 0], [0, y, 0], cells[1], 1);
    quad(b, o(0, 0, 0), [x, 0, 0], [0, 0, z], cells[2], 2);
    quad(b, o(0, y, 0), [0, 0, z], [x, 0, 0], cells[3], 3);
    quad(b, o(0, 0, 0), [0, 0, z], [0, y, 0], cells[4], 4);
    quad(b, o(x, 0, 0), [0, y, 0], [0, 0, z], cells[5], 5);
    return b;
  };
  // a cylinder of k sides along z: one round face, two caps as fans about their centres
  const cylinder = (radius: number, height: number, k: number): Built => {
    const b = empty();
    for (const z of [0, height]) {
      b.positions.push(0, 0, z);
      for (let i = 0; i < k; i++) b.positions.push(radius * Math.cos((2 * Math.PI * i) / k), radius * Math.sin((2 * Math.PI * i) / k), z);
    }
    const [low, high] = [(i: number): number => 1 + (i % k), (i: number): number => k + 2 + (i % k)];
    for (let i = 0; i < k; i++) {
      b.triangles.push(low(i), low(i + 1), high(i + 1), low(i), high(i + 1), high(i), 0, low(i + 1), low(i), k + 1, high(i), high(i + 1));
      b.faceIds.push(6, 6, 7, 8);
    }
    return b;
  };
  // triangles at random with the degenerate ones a mesh may hold: a repeated vertex, three on
  // a line, a needle, a coordinate that is not a number, and triangles repeated with another face
  const soup = (count: number, size: number, random: () => number): Built => {
    const b = empty();
    const point = (): number[] => [0, 1, 2].map(() => Math.fround(random() * size));
    for (let t = 0; t < count; t++) {
      const [a, c] = [point(), point()];
      const kind = t % 8;
      const middle = a.map((value, k) => value + (c[k] - value) * random());
      const second = kind === 1 ? a : kind === 2 ? middle : kind === 3 ? middle.map((value) => value + (random() - 0.5) * 1e-6 * size) : kind === 4 ? [Number.NaN, a[1], a[2]] : point();
      const first = b.positions.length / 3;
      b.positions.push(...a, ...second, ...c);
      b.triangles.push(first, first + 1, first + 2);
      b.faceIds.push(Math.floor(random() * 6));
      if (kind === 5) {
        b.triangles.push(first, first + 1, first + 2, first + 1, first + 2, first);
        b.faceIds.push(7, 8);
      }
    }
    return b;
  };
  // Triangles with a corner at an infinite coordinate (faces 50 and above) among finite ones of
  // a box: the box of such a triangle is not finite, so it is passed over always, and it can still
  // answer (its nearest point a finite vertex) where a NaN triangle never does.
  const withInfinity = (count: number, size: number, random: () => number): Built => {
    const b = cuboid([size, size, size], [3, 3, 3, 3, 3, 3]);
    const point = (): number[] => [0, 1, 2].map(() => Math.fround((random() * 1.4 - 0.2) * size));
    for (let t = 0; t < count; t++) {
      const [a, c] = [point(), point()];
      const far = [...a];
      far[t % 3] = t % 2 ? Infinity : -Infinity;
      const first = b.positions.length / 3;
      b.positions.push(...a, ...c, ...far);
      b.triangles.push(first, first + 1, first + 2);
      b.faceIds.push(50 + (t % 4));
    }
    return b;
  };
  // turned about a random axis and moved by `by`
  const turnedBy = (random: () => number, by: Vec3): ((p: Vec3) => Vec3) => {
    const q = [random() - 0.5, random() - 0.5, random() - 0.5, random() - 0.5];
    const n = Math.sqrt(q.reduce((sum, value) => sum + value * value, 0));
    const [w, x, y, z] = q.map((value) => value / n);
    const m = [
      [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)],
      [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)],
      [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)],
    ];
    return (p) => [0, 1, 2].map((k) => m[k][0] * p[0] + m[k][1] * p[1] + m[k][2] * p[2] + by[k]) as Vec3;
  };
  const shifted = (by: Vec3) => (p: Vec3): Vec3 => [p[0] + by[0], p[1] + by[1], p[2] + by[2]];
  const corner = (s: Solid, t: number, k: number): Vec3 => {
    const v = 3 * s.triangles[3 * t + k];
    return [s.positions[v], s.positions[v + 1], s.positions[v + 2]];
  };
  const sizeOf = (s: Solid): { center: Vec3; size: number; scale: number } => {
    const [min, max] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
    for (const value of s.positions.keys()) {
      const x = s.positions[value];
      if (!Number.isFinite(x)) continue;
      min[value % 3] = Math.min(min[value % 3], x);
      max[value % 3] = Math.max(max[value % 3], x);
    }
    const size = Math.max(1e-3, ...[0, 1, 2].map((k) => max[k] - min[k]).filter(Number.isFinite));
    return { center: [0, 1, 2].map((k) => (Number.isFinite(min[k]) ? (min[k] + max[k]) / 2 : 0)) as Vec3, size, scale: Math.max(1, ...[...min, ...max].filter(Number.isFinite).map(Math.abs)) };
  };
  const unit = (v: Vec3): Vec3 | undefined => {
    const length = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
    return length > 0 && Number.isFinite(length) ? [v[0] / length, v[1] / length, v[2] / length] : undefined;
  };
  const along = (p: Vec3, d: Vec3, by: number): Vec3 => [p[0] + d[0] * by, p[1] + d[1] * by, p[2] + d[2] * by];
  // Points on the surface (vertices, middles of edges, centroids, the corners of the box of a
  // triangle), off it along the normal and along the bisector of an edge two faces share (outside
  // and inside), a hair off a vertex, inside and around the box, far away, and points that are
  // not finite. At most `limit` of them, in a random order.
  const pointsOf = (s: Solid, random: () => number, limit: number, extra: Vec3[] = []): Vec3[] => {
    const { center, size } = sizeOf(s);
    const points: Vec3[] = [...extra];
    const byEdge = new Map<string, { face: number; normal: Vec3 }[]>();
    for (let t = 0; t < s.faceIds.length; t++) {
      const [a, b, c] = [corner(s, t, 0), corner(s, t, 1), corner(s, t, 2)];
      const normal = unit(cross3(sub3(b, a), sub3(c, a)));
      points.push(a, mul3(add3(add3(a, b), c), 1 / 3));
      const box: Vec3[] = [0, 1, 2, 3, 4, 5, 6, 7].map((bits) => [0, 1, 2].map((k) => ((bits >> k) & 1 ? Math.max : Math.min)(a[k], b[k], c[k])) as Vec3);
      points.push(box[Math.floor(random() * 8)]);
      points.push(along(a, [random() - 0.5, random() - 0.5, random() - 0.5], size * 1e-7));
      if (normal) for (const by of [1e-6, -1e-6, 1e-3, -1e-3, 0.3, -0.3]) points.push(along(mul3(add3(add3(a, b), c), 1 / 3), normal, by * size));
      for (const [p, q] of [[a, b], [b, c], [c, a]]) {
        points.push(mul3(add3(p, q), 0.5));
        const key = [p.join(), q.join()].sort().join(' ');
        if (normal) byEdge.set(key, [...(byEdge.get(key) ?? []), { face: s.faceIds[t], normal }]);
      }
    }
    for (const [key, sides] of byEdge) {
      const [p, q] = key.split(' ').map((text) => text.split(',').map(Number) as Vec3);
      for (let i = 1; i < sides.length; i++) {
        if (sides[i].face === sides[0].face) continue;
        const bisector = unit(add3(sides[0].normal, sides[i].normal));
        if (bisector) for (const by of [1e-5, 1e-3, 0.01, 0.1, 1]) for (const where of [0.5, random()]) for (const side of [1, -1]) points.push(along(along(p, sub3(q, p), where), bisector, side * by * size));
      }
    }
    for (let i = 0; i < 200; i++) points.push([0, 1, 2].map((k) => center[k] + (random() - 0.5) * 1.5 * size) as Vec3);
    for (const far of [1e3, 1e4]) for (let i = 0; i < 10; i++) points.push(along(center, unit([random() - 0.5, random() - 0.5, random() - 0.5]) ?? [1, 0, 0], far * size));
    for (let i = points.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [points[i], points[j]] = [points[j], points[i]];
    }
    return [...points.slice(0, limit), [Number.NaN, 0, 0], [Infinity, 0, 0], [-Infinity, Infinity, 1]];
  };
  // Whether two triangles of different faces lie within rounding of the least squared distance
  // the pass computes, and whether exactly at it.
  const tieAt = (s: Solid, point: Vec3, scale: number): 'none' | 'exact' | 'rounding' => {
    const squared: number[] = [];
    for (let t = 0; t < s.faceIds.length; t++) {
      const away = sub3(point, closestOnTriangle(point, corner(s, t, 0), corner(s, t, 1), corner(s, t, 2)));
      squared.push(dot3(away, away));
    }
    const least = Math.min(...squared.filter((value) => !Number.isNaN(value)));
    if (!Number.isFinite(least)) return 'none';
    const within = Math.sqrt(least) * (1 + 1e-12) + 1e-12 * scale;
    const faces = new Set<number>();
    const atLeast = new Set<number>();
    squared.forEach((value, t) => {
      if (Math.sqrt(value) <= within) faces.add(s.faceIds[t]);
      if (value === least) atLeast.add(s.faceIds[t]);
    });
    return atLeast.size > 1 ? 'exact' : faces.size > 1 ? 'rounding' : 'none';
  };

  const random = rng(20261202);
  const solids: [string, Solid, Vec3[]][] = [];
  const add = (name: string, b: Built, move?: (p: Vec3) => Vec3, extra: Vec3[] = []): void => {
    solids.push([name, solidOf(b, move), move ? extra.map(move) : extra]);
  };
  const plateMiddle = [...Array(60)].map((): Vec3 => [random() * 30, random() * 30, 0.005]);
  add('box', cuboid([10, 20, 5], [3, 3, 3, 3, 3, 3]));
  add('box of fine and coarse faces', cuboid([10, 20, 5], [1, 12, 1, 6, 2, 1]));
  add('box turned', cuboid([10, 20, 5], [2, 3, 2, 3, 2, 3]), turnedBy(random, [0, 0, 0]));
  add('box turned at 1,000 mm', cuboid([10, 20, 5], [2, 3, 2, 3, 2, 3]), turnedBy(random, [1000, -1000, 1000]));
  add('box turned at 100,000 mm', cuboid([10, 20, 5], [2, 2, 2, 2, 2, 2]), turnedBy(random, [1e5, 1e5, -1e5]));
  add('box at 100,000 mm', cuboid([10, 20, 5], [2, 2, 2, 2, 2, 2]), shifted([1e5, 0, 1e5]));
  add('plate 0.01 thick', cuboid([30, 30, 0.01], [4, 4, 1, 1, 1, 1]), undefined, plateMiddle);
  add('plate 0.01 thick, turned at 1,000 mm', cuboid([30, 30, 0.01], [4, 4, 1, 1, 1, 1]), turnedBy(random, [1000, 1000, 0]), plateMiddle);
  add('cylinder', cylinder(4, 10, 48));
  add('cylinder turned at 1,000 mm', cylinder(4, 10, 48), turnedBy(random, [-1000, 1000, 1000]));
  add('triangles at random with degenerate ones', soup(240, 20, random));
  add('triangles at random at 100,000 mm', soup(240, 20, random), shifted([1e5, 1e5, 1e5]));
  const twice = cuboid([4, 4, 4], [1, 1, 1, 1, 1, 1]);
  add('a box with every triangle twice, of another face', { positions: twice.positions, triangles: [...twice.triangles, ...twice.triangles], faceIds: [...twice.faceIds, ...twice.faceIds.map((face) => face + 10)] });
  add('one triangle', { positions: [0, 0, 0, 3, 0, 0, 0, 2, 0], triangles: [0, 1, 2], faceIds: [3] });
  add('one triangle of zero area', { positions: [0, 0, 0, 3, 0, 0, 6, 0, 0], triangles: [0, 1, 2], faceIds: [3] });
  add('triangles with a corner at an infinite coordinate', withInfinity(150, 20, random));
  add('triangles with a corner at an infinite coordinate, at 1,000 mm', withInfinity(150, 20, random), shifted([1000, -1000, 1000]));
  add('one point', { positions: [1, 1, 1], triangles: [0, 0, 0], faceIds: [3] });
  add('no triangles', empty());

  it('the same distance and face as the pass over every triangle, with a region, with `only`, in any order', () => {
    const differ: string[] = [];
    let [compared, exact, rounding, infinite] = [0, 0, 0, 0];
    for (const [name, s, extra] of solids) {
      const points = pointsOf(s, random, 3000, extra);
      const { center, size, scale } = sizeOf(s);
      const options: [string, { min: Vec3; max: Vec3 } | undefined, ((face: number) => boolean) | undefined][] = [
        ['', undefined, undefined],
        [' in a region', { min: center.map((value) => value - 0.3 * size) as Vec3, max: [center[0] + 0.1 * size, center[1] + 0.3 * size, center[2] + 0.3 * size] }, undefined],
        [' of the faces of an even number', undefined, (face) => face % 2 === 0],
        [' of no face', undefined, () => false],
        [' of the faces of an odd number in a region', { min: center, max: center.map((value) => value + size) as Vec3 }, (face) => face % 2 === 1],
      ];
      for (const [option, region, only] of options) {
        const was = nearestOnSurfaceReference(s, region, only);
        const now = nearestOnSurface(s, region, only);
        const backwards = nearestOnSurface(s, region, only);
        expect(now.all, name + option).toBe(was.all);
        const answers = points.map((point) => now.nearest(point));
        const reversed = [...points].reverse().map((point) => backwards.nearest(point)).reverse();
        points.forEach((point, i) => {
          const expected = was.nearest(point);
          // a triangle with an infinite corner is the nearest
          if (expected.face >= 50 && Number.isFinite(expected.distance)) infinite++;
          for (const got of [answers[i], reversed[i]]) {
            compared++;
            if (!Object.is(got.distance, expected.distance) || got.face !== expected.face) differ.push(`${name}${option} at ${point.join(', ')}: ${got.distance} on ${got.face} against ${expected.distance} on ${expected.face}`);
          }
        });
      }
      for (const point of points) {
        const tie = tieAt(s, point, scale);
        if (tie === 'exact') exact++;
        if (tie === 'rounding') rounding++;
      }
    }
    console.log(`nearestOnSurface against the pass over every triangle: ${compared} answers, ${differ.length} differ; ${exact} points at an exact tie of two faces, ${rounding} at a tie within rounding; ${infinite} answered by a triangle with an infinite corner`);
    expect(differ.slice(0, 10)).toEqual([]);
    expect(compared).toBeGreaterThan(200_000);
    // the ties: two triangles of different faces exactly at the least distance, or within rounding of it
    expect(exact).toBeGreaterThan(5000);
    expect(rounding).toBeGreaterThan(1000);
    // the triangles that are always passed over do answer
    expect(infinite).toBeGreaterThan(500);
  }, 120_000);

  it('the equality rests on the point closestOnTriangle gives lying in the box of its triangle, degenerate triangles too', () => {
    // with it the squared gap to the box the pass computes is never above the squared distance
    const next = rng(77);
    let [worst, measured] = [0, 0];
    for (let i = 0; i < 200_000; i++) {
      const scale = [1, 100, 1e4][i % 3];
      const size = scale * 10 ** (-next() * 5);
      const origin: Vec3 = [next() * scale, next() * scale, next() * scale];
      const [u, w]: Vec3[] = [unit([next() - 0.5, next() - 0.5, next() - 0.5]) ?? [1, 0, 0], unit([next() - 0.5, next() - 0.5, next() - 0.5]) ?? [0, 1, 0]];
      const flat = 10 ** (-next() * 14);
      const [a, b, c] = [0, 1, 2].map(() => along(along(origin, u, (next() - 0.3) * size), w, (next() - 0.5) * size * flat).map(Math.fround) as Vec3);
      const off: Vec3 = unit([next() - 0.5, next() - 0.5, next() - 0.5]) ?? [0, 0, 1];
      const tiny = size * 10 ** (-next() * 12);
      const base = [a, along(a, sub3(b, a), next() * 3 - 1), along(b, sub3(c, b), next() * 3 - 1), along(a, sub3(c, a), next() * 3 - 1), c][i % 5];
      const point = i % 7 === 0 ? along(origin, off, size * 10 ** (next() * 4)) : along(base, off, tiny);
      const q = closestOnTriangle(point, a, b, c);
      if (q.some(Number.isNaN)) continue;
      measured++;
      for (let k = 0; k < 3; k++) worst = Math.max(worst, (Math.min(a[k], b[k], c[k]) - q[k]) / scale, (q[k] - Math.max(a[k], b[k], c[k])) / scale);
    }
    expect(measured).toBeGreaterThan(150_000);
    expect(worst).toBeLessThanOrEqual(1e-15);
  });

  it('penetration gives the same depth and planar part as with the pass over every triangle', () => {
    const next = rng(5);
    const pairs: [string, Solid, Solid, Solid][] = [];
    const turn = turnedBy(next, [1000, -1000, 1000]);
    const at = (move: (p: Vec3) => Vec3) => (by: Vec3) => (p: Vec3): Vec3 => move(shifted(by)(p));
    pairs.push(['two boxes', solidOf(cuboid([10, 10, 10], [2, 2, 2, 2, 2, 2])), solidOf(cuboid([10, 10, 10], [3, 3, 3, 3, 3, 3], [5, 5, 5])), solidOf(cuboid([5, 5, 5], [2, 2, 2, 2, 2, 2], [5, 5, 5]))]);
    pairs.push(['two boxes turned at 1,000 mm', solidOf(cuboid([10, 10, 10], [2, 2, 2, 2, 2, 2]), turn), solidOf(cuboid([10, 10, 10], [3, 3, 3, 3, 3, 3]), at(turn)([5, 5, 5])), solidOf(cuboid([5, 5, 5], [2, 2, 2, 2, 2, 2]), at(turn)([5, 5, 5]))]);
    pairs.push(['a box inside another', solidOf(cuboid([40, 30, 10], [1, 1, 1, 1, 1, 1])), solidOf(cuboid([5, 5, 5], [1, 1, 1, 1, 1, 1], [25, 2, 2])), solidOf(cuboid([5, 5, 5], [1, 1, 1, 1, 1, 1], [25, 2, 2]))]);
    pairs.push(['a pin through a plate', solidOf(cuboid([20, 20, 4], [3, 3, 3, 3, 3, 3], [-10, -10, 0])), solidOf(cylinder(4, 10, 40)), solidOf(cylinder(4, 4, 40))]);
    pairs.push(['a pin through a plate turned at 1,000 mm', solidOf(cuboid([20, 20, 4], [3, 3, 3, 3, 3, 3], [-10, -10, 0]), turn), solidOf(cylinder(4, 10, 40), turn), solidOf(cylinder(4.005, 4, 37), turn)]);
    pairs.push(['triangles at random', solidOf(soup(150, 10, next)), solidOf(soup(150, 10, next)), solidOf(soup(60, 10, next))]);
    for (const [name, common, a, b] of pairs) {
      for (const excuse of [0, 0.01, 1]) {
        const isPlanar = (face: number): boolean => face < 6 || face > 7;
        const [now, was] = [penetration(common, a, b, isPlanar, excuse), penetrationReference(common, a, b, isPlanar, excuse)];
        expect([Object.is(now.depth, was.depth), Object.is(now.planar, was.planar)], `${name}, ${excuse}: ${JSON.stringify([now, was])}`).toEqual([true, true]);
      }
    }
  });

  it('areaOf with eps gives the same number as when it compared every triangle with every other', () => {
    // sheets: the top of a box lies back to back on the bottom of the box above it, both of one mesh
    const stacked = cuboid([10, 10, 10], [2, 3, 2, 2, 2, 2]);
    const upper = cuboid([10, 10, 5], [3, 2, 2, 2, 2, 2], [0, 0, 10]);
    const offset = stacked.positions.length / 3;
    const sheets: Built = { positions: [...stacked.positions, ...upper.positions], triangles: [...stacked.triangles, ...upper.triangles.map((v) => v + offset)], faceIds: [...stacked.faceIds, ...upper.faceIds.map((face) => face + 10)] };
    const next = rng(9);
    const cases: [string, Solid][] = [...solids.map(([name, s]): [string, Solid] => [name, s]), ['two boxes stacked', solidOf(sheets)], ['two boxes stacked, turned at 1,000 mm', solidOf(sheets, turnedBy(next, [1000, 0, -1000]))]];
    // A mesh with a triangle that has a coordinate that is not finite has an area that is not
    // finite (that triangle is never a sheet and its own area is Infinity or NaN), so the triangles
    // `areaOf` always looks at cannot change its answer; the solids with an infinite corner are
    // compared all the same.
    let sheetsFound = 0;
    for (const [name, s] of cases) {
      for (const eps of [undefined, 0, 1e-9, 1e-6, 1e-3, 0.5, Number.NaN]) {
        const [now, was] = [areaOf(s, eps), areaOfReference(s, eps)];
        expect(Object.is(now, was), `${name}, ${eps}: ${now} against ${was}`).toBe(true);
        if (eps === 1e-3 && name.startsWith('two boxes stacked')) sheetsFound += areaOfReference(s) - was;
      }
    }
    expect(sheetsFound).toBeGreaterThan(150); // the sheets were found: twice 100 mm² of each pair
  });
});

describe('O1: the chord tolerance is set by a command (D93)', () => {
  // A text that advises another chord tolerance names the command that sets it, setSettings: the
  // sources of the engine read as modules.test.ts reads them, a comment of several lines as one, and
  // the hand-written texts for the AI in packages/mcp/src/api.ts (the review of D93: they were not
  // read). A text that says only that something is too small or too large for the tolerance gives
  // the cure as well (the review of D93: one end face too large did not). The cure is looked for in
  // the rest of the line, where a message is one string.
  it('every text that advises a finer or coarser chord tolerance names setSettings', () => {
    const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '../src');
    const API = resolve(SRC, '../../mcp/src/api.ts');
    const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? files(join(dir, entry.name)) : entry.name.endsWith('.ts') ? [join(dir, entry.name)] : []));
    const advice = /\b(raise|lower|finer|coarser)( the| a)? chord tolerance|too (small|large) for the chord tolerance of the document|cannot be modelled at that tolerance|polygons that coarse/gi;
    const found: string[] = [];
    const missing: string[] = [];
    for (const file of [...files(SRC), API]) {
      const text = readFileSync(file, 'utf8').replace(/\n\s*\/\/ ?/g, ' ');
      for (const match of text.matchAll(advice)) {
        const place = `${relative(SRC, file)}: ${text.slice(match.index, match.index + 80)}`;
        found.push(place);
        const end = text.indexOf('\n', match.index);
        if (!text.slice(match.index, end < 0 ? undefined : end).includes('setSettings')) missing.push(place);
      }
    }
    // the messages and the comment of blendDoesNotFit in the engine, the paragraph of the revolve in api.ts
    expect(found.filter((place) => place.startsWith('../../mcp/')).length).toBeGreaterThanOrEqual(1);
    expect(found.length).toBeGreaterThanOrEqual(19);
    expect(missing).toEqual([]);
  });

  // the review of D93, finding 4: a batch that ended on the tolerance the document had stored a new
  // settings object of equal content; no undo step, but the recompute keys the state before the
  // first feature by that object, so the whole model was replayed
  it('a batch that ends on the current settings keeps the settings object', () => {
    const doc = applyCommand(emptyDocument(), { type: 'setSettings', chordTolerance: 0.001 });
    const there: Command = { type: 'batch', commands: [{ type: 'setSettings', chordTolerance: 0.002 }, { type: 'setSettings', chordTolerance: 0.001 }] };
    expect(applyCommand(doc, there).settings).toBe(doc.settings);
    expect(applyCommand(doc, { type: 'batch', commands: [{ type: 'setParameter', name: 'a', expr: '1' }, there] }).settings).toBe(doc.settings);
    expect(applyCommand(doc, { type: 'batch', commands: [{ type: 'setSettings', chordTolerance: 0.002 }] }).settings).toEqual({ chordTolerance: 0.002 });
    const engine = createEngine({ solver: {} as never, kernel: {} as never });
    expect(engine.execute({ type: 'setSettings', chordTolerance: 0.001 }).ok).toBe(true);
    const before = engine.getState();
    expect(engine.execute(there).ok).toBe(true);
    expect(engine.getState().document.settings).toBe(before.document.settings);
    expect(engine.getState().canUndo).toBe(before.canUndo);
  });
});
