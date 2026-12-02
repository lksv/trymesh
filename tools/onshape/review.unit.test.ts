// Regressions from the reviews of the implementation of 6h (each test names its finding). Fixtures
// only: nothing here comes from a real document.
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test, vi } from 'vitest';
import { expressionValue } from '../../packages/engine/src/index';
import { AssemblyConverter } from './assembly';
import { sketchChanges } from './check';
import { documentFile, engineNow, expression, newEngine } from './common';
import { planEntries } from './derived';
import { type ExtentInput, extentFor } from './extent-start';
import { type Summary, compareSummaries, readBaseline, tally } from './fates';
import { dumpScript, folderProblem, missingKeys, nextHop, request, sendsKeys } from './fetch';
import { SketchKit, StudioKit, circleEdge, writeDump } from './kit';
import { encode } from './operands';
import { namesIn, parametersNamed } from './probe';
import { cutPieces, settleRemoved, sketchFrame, toBase } from './sketch';
import { convertStudio } from './studio';

const XY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const XZ = [1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1]; // X along X, Y along Z, the normal −Y
const YZ = [0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1];

const one = async (s: SketchKit, regions = 0, variables: { name: string; expression: string }[] = []) => {
  const studio = new StudioKit('S');
  studio.sketch(s, regions);
  const { input, report } = writeDump([studio], variables);
  await newEngine();
  const result = await convertStudio(input, studio.eid, report);
  const sketch = result.document.features.find((f: any) => f.id === 'Sketch_1');
  return { report, result, records: report.records, sketch, summary: report.sketches['S/Sketch_1'] };
};
// Two sketches of one studio, the second naming the first; the regions of each.
const two = async (build: (s1: SketchKit, s2: SketchKit, op: string) => void, regions: [number, number] = [0, 0], m2 = XY) => {
  const studio = new StudioKit('S');
  const s1 = new SketchKit('Sketch 1', 'F1');
  const s2 = new SketchKit('Sketch 2', 'F2', m2);
  build(s1, s2, 'F');
  studio.sketch(s1, regions[0]);
  studio.sketch(s2, regions[1]);
  const { input, report } = writeDump([studio]);
  await newEngine();
  const result = await convertStudio(input, studio.eid, report);
  return { report, records: report.records.filter((r) => r.sketch === 'Sketch_2'), doc: result.document, sketch: result.document.features.find((f: any) => f.id === 'Sketch_2') };
};
const ring = (k: number, n = 6, r = 10): [number, number] => [r * Math.cos((2 * k * Math.PI) / n), r * Math.sin((2 * k * Math.PI) / n)];

describe('patterns and mirrors (review C1, C2, C3, C6, A2)', () => {
  test('C1: a pattern about a projected pivot is no entry: its images are own curves, the pattern lost, the regions Onshape\'s', async () => {
    const s = new SketchKit('Sketch 1', 'F1', XY);
    const holes = Array.from({ length: 6 }, (_, k) => s.circle(ring(k), 1.5));
    s.pattern('', '6', [holes.map((h) => h.id), holes.map((h) => h.center)], { pivotExternal: encode('Q', 'vertex', 0) });
    const { records, sketch, summary } = await one(s, 6);
    expect(records[0]).toMatchObject({ fate: 'lost', cause: 'pattern' });
    expect(summary.entries[0]).toMatchObject({ entry: false, why: expect.stringMatching(/projected point/) });
    expect(Object.keys(sketch.curves)).toHaveLength(6);
    expect(summary.regions).toBe(6);
  });

  test('A4: a sketch with nothing to cut gets the check after the cut, reported when it fails', async () => {
    const s = new SketchKit('Sketch 1', 'F1', XY);
    s.circle([0, 0], 5);
    const { report, summary } = await one(s, 2);
    expect(summary.cut).toMatchObject({ commands: 0, failed: '1 regions, Onshape 2' });
    expect(report.tail.Cuts[0]).toMatch(/nothing to cut, and the sketch does not pass/);
  });

  test('C2: a mirror of two splines is no entry: the sketch is written, the mirror lost', async () => {
    const s = new SketchKit('Sketch 1', 'F1', XY);
    const axis = s.line([0, -50], [0, 50], { construction: true });
    const knots = [0, 0, 0, 0, 1.3, 2, 3, 3, 3, 3];
    const c: [number, number][] = [[5, 0], [10, 10], [20, 12], [25, 5], [22, -5], [15, -8]];
    const a = s.spline(c, knots, 3);
    const b = s.spline(c.map(([x, y]) => [-x, y] as [number, number]), knots, 3);
    s.constrain('MIRROR', { localFirst: a.id, localSecond: b.id, localMirror: axis.id });
    const { records, sketch, summary } = await one(s);
    expect(sketch).toBeDefined();
    expect(sketch.external ?? {}).toEqual({});
    expect(records[0]).toMatchObject({ fate: 'lost', cause: 'mirror' });
    expect(summary.entries[0].why).toMatch(/not a point, a line, a circle or an arc/);
  });

  test('C3: two patterns by spokes that share a point have spokes of their own, both written', async () => {
    const s = new SketchKit('Sketch 1', 'F1', XY);
    const o1 = s.point([0, 0]);
    const o2 = s.point([20, 0]);
    const a = s.line([5, 0], [10, 0]);
    const a2 = s.line([-5, 0], [-10, 0]);
    s.pattern(o1, '2', [[a.id, a2.id], [a.start, a2.start], [a.end, a2.end]]);
    const b = s.line([10, 0], [15, 0]);
    const b2 = s.line([30, 0], [25, 0]);
    s.pattern(o2, '2', [[b.id, b2.id], [b.start, b2.start], [b.end, b2.end]]);
    s.constrain('DISTANCE', { localFirst: a2.start, localSecond: b2.start, direction: 'MINIMUM', length: { q: '35 mm' } }); // names both images: no entry
    s.constrain('COINCIDENT', { localFirst: a.end, localSecond: b.start });
    const { records, sketch } = await one(s);
    expect(records.slice(0, 2).map((r) => [r.fate, r.detail])).toEqual([['written', 'by spokes'], ['written', 'by spokes']]);
    const spokes = Object.keys(sketch.curves).filter((c) => c.includes('.spoke'));
    // the shared point (a's end, b's start) has a spoke from each pivot
    expect(spokes.filter((c) => c.endsWith('.l3.end'))).toEqual(['Sketch_1.spoke0.l3.end', 'Sketch_1.spoke1.l3.end']);
    expect(sketch.curves['Sketch_1.spoke0.l3.end'].a).toBe('Sketch_1.p1');
    expect(sketch.curves['Sketch_1.spoke1.l3.end'].a).toBe('Sketch_1.p2');
  });

  test('C6: a mirror about the Front plane in a sketch on the Right plane reflects in the 2D of the base plane', () => {
    // the Onshape sketch: X along the model's Y, Y along Z (the base YZ); Front is seen as origin/y
    const s = new SketchKit('Sketch 1', 'F1', YZ);
    const a = s.line([2, 1], [4, 3]);
    const b = s.line([-2, 1], [-4, 3]);
    s.constrain('MIRROR', { localFirst: a.id, localSecond: b.id, externalMirror: { ext: 'JCC' } });
    const frame = sketchFrame(YZ)!;
    const [plan] = planEntries(s.feature(), s.geometry(), new Set(), { axisOf: (x) => (x === 'JCC' ? 'origin/y' : undefined), pivotKnown: () => false, toBase: (p) => toBase(frame, p) });
    expect(plan.why).toBeUndefined();
    expect(plan.info.get(b.start)).toEqual({ j: 1, seed: a.start });
    expect(plan.info.get(b.end)).toEqual({ j: 1, seed: a.end });
  });

  test('A2: a pattern by spokes about the origin with curve rows is asserted; an entry is listed as asserting nothing', async () => {
    const s = new SketchKit('Sketch 1', 'F1', XY);
    const lines = [0, 1, 2].map((k) => s.line(ring(k, 3, 5), ring(k, 3, 10)));
    s.pattern('', '3', [lines.map((l) => l.id)], { pivotExternal: 'IB' });
    s.constrain('LENGTH', { localFirst: lines[1].id, length: { q: '5 mm' } }); // names an image: no entry
    const holes = [0, 1, 2, 3].map((k) => s.circle(ring(k, 4, 20), 1));
    s.pattern('', '4', [holes.map((h) => h.id)], { pivotExternal: 'IB' });
    const { report } = await one(s);
    const [p] = report.promises.S.patterns;
    expect(p).toMatchObject({ pivot: 'origin', count: 3, constraint: 'S/Sketch_1#0' });
    expect(p.rows).toHaveLength(2); // the starts and the ends of the three lines
    expect(report.tail['Pattern assertions']).toEqual(['S, Sketch 1: CIRCULAR_PATTERN #2 asserts nothing: an entry: the engine turns its sources, and no image is a point of the sketch']);
  });
});

describe('found operands (review B1, B2, B3, B8, B9)', () => {
  test('B1: a derived sketch held on an edge of a body of its source studio: lost, not found on a body here', async () => {
    const src = new StudioKit('Source', 'e00000000000000000000002');
    const a = new SketchKit('Sketch 1', 'G1');
    a.circle([0, 0], 6);
    const { faces } = src.sketch(a, 1);
    const { op } = src.extrude('GX', 'Extrude 1', [{ id: faces[0], area: Math.PI * 36, edges: [circleEdge([0, 0], 6)] }], '5 mm');
    const b = new SketchKit('Sketch 2', 'G2', [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0.005, 0, 0, 0, 1]);
    const p = b.point([6, 0]);
    b.circle([6, 0], 1);
    b.constrain('COINCIDENT', { localFirst: p, externalSecond: { ext: encode(op, 'edge', 3) } });
    src.sketch(b, 1);
    const dst = new StudioKit('Dest');
    const d1 = new SketchKit('Own 1', 'H1');
    d1.circle([0, 0], 6);
    const r = dst.sketch(d1, 1);
    dst.extrude('HX', 'Own Extrude', [{ id: r.faces[0], area: Math.PI * 36, edges: [circleEdge([0, 0], 6)] }], '5 mm');
    dst.derive('D1', 'Derived', src, ['G2'], 1);
    const { input, report } = writeDump([dst, src]);
    await newEngine();
    const res = await convertStudio(input, dst.eid, report);
    const rec = report.records.find((x) => x.sketch.startsWith('Derived'))!;
    expect(rec).toMatchObject({ fate: 'lost', cause: 'edge', detail: expect.stringMatching(/a body of another studio/) });
    expect(res.document.features.find((f: any) => f.id.startsWith('Derived')).external ?? {}).toEqual({});
  });

  test('B2: a projection of the source sketch is no candidate: the own point at its place is the answer', async () => {
    const studio = new StudioKit('S');
    const s1 = new SketchKit('Sketch 1', 'F1');
    const s2 = new SketchKit('Sketch 2', 'F2');
    const s3 = new SketchKit('Sketch 3', 'F3');
    s1.circle([0, 0], 5);
    const { op: op1 } = studio.sketch(s1, 1);
    const p = s2.point([0, 0]);
    s2.point([3, 3]);
    s2.constrain('COINCIDENT', { localFirst: p, externalSecond: { ext: encode(op1, 'vertex', 0) } });
    const { op: op2 } = studio.sketch(s2, 0);
    const q = s3.point([0, 0]);
    s3.constrain('COINCIDENT', { localFirst: q, externalSecond: { ext: encode(op2, 'vertex', 0) } });
    studio.sketch(s3, 0);
    const { input, report } = writeDump([studio]);
    await newEngine();
    const result = await convertStudio(input, studio.eid, report);
    const rec = report.records.find((r) => r.sketch === 'Sketch_3')!;
    expect(rec.fate).toBe('written');
    expect(rec.operands[1].candidates).toHaveLength(1);
    expect(Object.values(result.document.features.find((f: any) => f.id === 'Sketch_3').external)).toEqual([{ type: 'sketch', sketch: 'Sketch_2', entity: 'Sketch_2.p1', kind: 'point', regions: false }]);
  });

  test('B3: EQUAL to a circle the cut made arcs of, PARALLEL to a line it made pieces of: the piece that kept the ID', async () => {
    const { records, sketch } = await two((s1, s2, op) => {
      s1.circle([0, 0], 5);
      s1.line([-10, 0], [10, 0]);
      const c = s2.circle([30, 30], 5);
      const l = s2.line([0, 20], [10, 20]);
      s2.constrain('EQUAL', { localFirst: c.id, externalSecond: { ext: encode(op, 'edge', 1) } });
      s2.constrain('PARALLEL', { localFirst: l.id, externalSecond: { ext: encode(op, 'edge', 0) } });
    }, [2, 0]);
    expect(records.map((r) => r.fate)).toEqual(['written', 'written']);
    expect(Object.values(sketch.external).map((x: any) => x.entity)).toEqual(['Sketch_1.c1', 'Sketch_1.l2']);
    expect(records[0].operands[1].note).toMatch(/pieces of one curve the cut made/);
    expect(records[1].operands[1].candidates).toHaveLength(3);
  });

  test('B8: a projection whose constraint is lost on its kind is not written', async () => {
    const { records, sketch } = await two((s1, s2, op) => {
      s1.line([0, 0], [10, 0]);
      const l = s2.line([0, 5], [10, 5]);
      s2.constrain('TANGENT', { localFirst: l.id, externalSecond: { ext: encode(op, 'edge', 0) } });
    });
    expect(records[0]).toMatchObject({ fate: 'lost' });
    expect(records[0].operands[1].resolved).toBe('Sketch_2.ref0');
    expect(sketch.external ?? {}).toEqual({});
  });

  test('B9: an entity of a sketch on another base plane: lost with the cause sketch', async () => {
    const { records } = await two((s1, s2, op) => {
      s1.circle([0, 0], 5);
      const p = s2.point([0, 0]);
      s2.constrain('COINCIDENT', { localFirst: p, externalSecond: { ext: encode(op, 'vertex', 0) } });
    }, [1, 0], XZ);
    expect(records[0]).toMatchObject({ fate: 'lost', cause: 'sketch', detail: expect.stringMatching(/on another base plane/) });
  });

  test('B12: a point beyond the end of a line and on a circle: the circle', async () => {
    const { records, sketch } = await two((s1, s2, op) => {
      s1.line([0, 0], [10, 0]);
      s1.circle([20, 0], 5);
      const p = s2.point([15, 0]);
      s2.constrain('COINCIDENT', { localFirst: p, externalSecond: { ext: encode(op, 'edge', 0) } });
    });
    expect(records[0].fate).toBe('written');
    expect(Object.values(sketch.external)).toEqual([{ type: 'sketch', sketch: 'Sketch_1', entity: 'Sketch_1.c2', kind: 'circle', regions: false }]);
  });
});

describe('kinds and expressions (review B4, B6, B10, A10, B12)', () => {
  test('B4: a digit inside a variable is no number; scientific notation; a variable times a unit', () => {
    const P = [{ name: 'a', expr: '2' }, { name: 'gap_2mm', expr: '4' }, { name: 'H2m', expr: '1' }, { name: 'R1in', expr: '1' }];
    expect(['#gap_2mm', '#H2m', '#R1in', '#a2 * deg', '#a * deg', '#a deg', '1.5e-3 m', '1E2 mm', '#a * 2 in', '2x'].map(expression)).toEqual(['gap_2mm', 'H2m', 'R1in', 'a2 * deg(1)', 'a * deg(1)', 'a * deg(1)', '1.5e-3 * 1000', '1E2', 'a * 2 * 25.4', undefined]);
    expect(expressionValue(expression('1.5e-3 m')!, P as any)).toBeCloseTo(1.5, 12);
    expect(expressionValue(expression('#a * deg')!, P as any)).toBeCloseTo((2 * Math.PI) / 180, 12);
  });

  test('B6: an angle of exactly 180° fits its expression; B10: a diameter whose expression does not convert takes the measured value', async () => {
    const s = new SketchKit('Sketch 1', 'F1', XY);
    const a = s.line([0, 0], [-10, 0]);
    const b = s.line([0, 0], [10, 0]);
    s.constrain('ANGLE', { localFirst: a.id, localSecond: b.id, angle: { q: '180 deg' } });
    const c = s.circle([30, 0], 2);
    s.constrain('DIAMETER', { localFirst: c.id, length: { q: '4 furlong' } });
    const { records, sketch } = await one(s);
    expect(records[0].extra?.form).toBe('e');
    expect(sketch.constraints[records[0].ids[0]].value).toBeCloseTo(Math.PI, 12);
    expect(records[1].numbers?.[0]).toMatch(/does not convert, the measured 4/);
  });

  test('A10: a mirror of an own point and the origin about an axis holds the point at the origin', async () => {
    const s = new SketchKit('Sketch 1', 'F1', XY);
    const p = s.point([0, 0]);
    s.constrain('MIRROR', { localFirst: p, externalSecond: { ext: 'IB' }, externalMirror: { ext: 'JEC' } });
    const { records, sketch } = await one(s);
    expect(records[0].fate).toBe('written');
    expect(sketch.constraints[records[0].ids[0]]).toMatchObject({ type: 'coincident', a: 'Sketch_1.p1', b: 'origin' });
  });

  test('B12: VERTICAL of a point and the origin; a horizontal distance on XZ', async () => {
    const s = new SketchKit('Sketch 1', 'F1', XY);
    const p = s.point([0, 4]);
    s.constrain('VERTICAL', { localFirst: p, externalSecond: { ext: 'IB' } });
    const { records, sketch } = await one(s);
    expect(sketch.constraints[records[0].ids[0]]).toMatchObject({ type: 'pointOnCurve', point: 'Sketch_1.p1', curve: 'origin/y' });
    const t = new SketchKit('Sketch 1', 'F1', XZ);
    const a = t.point([1, 2]);
    const b = t.point([4, 7]);
    t.constrain('DISTANCE', { localFirst: b, localSecond: a, direction: 'HORIZONTAL', length: { q: '3 mm' } });
    t.constrain('DISTANCE', { localFirst: a, localSecond: b, direction: 'VERTICAL', length: { q: '5 mm' } });
    const xz = await one(t);
    expect(xz.records.map((r) => xz.sketch.constraints[r.ids[0]])).toEqual([
      { type: 'horizontalDistance', a: 'Sketch_1.p1', b: 'Sketch_1.p2', value: 3, driving: true },
      { type: 'verticalDistance', a: 'Sketch_1.p1', b: 'Sketch_1.p2', value: 5, driving: true },
    ]);
  });
});

describe('the check (review A1, A5, C5)', () => {
  test('A1: a piece of a cut circle off its radius, a new point off its place: problems of the cut', async () => {
    const s = new SketchKit('Sketch 1', 'F1', XY);
    s.circle([0, 0], 5);
    s.line([-10, 0], [10, 0]);
    const { result } = await one(s, 2);
    const engine = engineNow();
    engine.load(JSON.stringify(result.document));
    const sk: any = result.document.features.find((f: any) => f.id === 'Sketch_1');
    const pts = new Map<string, [number, number]>(Object.entries(engine.getState().evaluation.features.Sketch_1.sketch!.points).map(([k, q]) => [k, [q.x, q.y]]));
    const arcs = Object.keys(sk.curves).filter((c) => sk.curves[c].type === 'arc');
    const lines = Object.keys(sk.curves).filter((c) => sk.curves[c].type === 'line');
    const before = [{ id: 'Sketch_1.c1', src: 'c1', construction: false, circle: { c: 'Sketch_1.c1.center', r: 5 } }, { id: 'Sketch_1.l2', src: 'l2', construction: false, line: ['Sketch_1.l2.start', 'Sketch_1.l2.end'] as [string, string] }];
    const done = { ids: { changed: ['Sketch_1.c1', 'Sketch_1.l2'], added: [...arcs, ...lines].filter((c) => c.includes('.cut.')) }, commands: [] };
    const good = cutPieces(engine, 'Sketch_1', before, { points: pts, radii: new Map() }, done);
    expect(good.problems).toEqual([]);
    expect([...good.of.values()].sort()).toEqual(['Sketch_1.c1', 'Sketch_1.c1', 'Sketch_1.l2', 'Sketch_1.l2', 'Sketch_1.l2']);
    const bad = cutPieces(engine, 'Sketch_1', [{ ...before[0], circle: { c: 'Sketch_1.c1.center', r: 5.5 } }, before[1]], { points: pts, radii: new Map() }, { ...done, commands: [{ type: 'addPoint', sketch: 'Sketch_1', id: 'Sketch_1.l2.start', x: 1, y: 1 } as any] });
    expect(bad.problems.filter((x) => /off the radius of Sketch_1.c1/.test(x))).toHaveLength(2);
    expect(bad.problems.some((x) => /the point Sketch_1.l2.start of the cut moved/.test(x))).toBe(true);
  });

  test('A5: the sketch\'s probe leaves out a second step outside the range; a count read by an entry steps by one', async () => {
    const s = new SketchKit('Sketch 1', 'F1', XY);
    const a = s.line([0, 0], [10, 0]);
    const b = s.line([0, 0], [-10 * Math.cos(Math.PI / 18), 10 * Math.sin(Math.PI / 18)]); // 170°
    s.constrain('ANGLE', { localFirst: a.id, localSecond: b.id, angle: { q: '170 deg' } });
    const o = s.point([30, 0]);
    const holes = [0, 1, 2, 3].map((k) => s.circle([30 + ring(k, 4, 5)[0], ring(k, 4, 5)[1]], 1));
    s.pattern(o, '#N', [holes.map((h) => h.id), holes.map((h) => h.center)]);
    const { result } = await one(s, 0, [{ name: 'N', expression: '4' }]);
    const engine = engineNow();
    engine.load(JSON.stringify(result.document));
    const changes = sketchChanges(engine, 'Sketch_1', new Set());
    const angle = changes.filter((c) => c.label.startsWith('dimension'));
    expect(angle.map((c) => c.steps.length)).toEqual([1, 2]); // up: 175.1° and 180.2° (out of range); down: two
    const n = changes.find((c) => c.label === 'parameter N up')!;
    expect(n.steps.map((x: any) => x.expr)).toEqual(['5', '6']);
  });

  test('C5: a sketch built again after a dropped entry reports its sections once', async () => {
    const s = new SketchKit('Sketch 1', 'F1', XY);
    const o = s.point([0, 0]);
    const a = s.circle([10, 0], 1);
    const b = s.circle([0, 10], 1); // a quarter turn, where a count of 6 asks for a sixth: rule 5
    s.pattern(o, '6', [[a.id, b.id], [a.center, b.center]]);
    s.line([20, 0], [30, 0]);
    s.line([20, 0], [30, 0]); // an exact duplicate: a line of the section Duplicates
    s.spline([[40, 0], [45, 5], [50, 0]], [0, 0, 0, 1, 1, 1], 2, { rational: true }); // not converted: a note of the sketch's own lines
    const { report } = await one(s);
    expect(report.lines.join('\n')).toMatch(/rule 5/);
    expect(report.tail.Duplicates).toHaveLength(1);
    expect(report.lines.filter((l) => /entities without a counterpart, left out/.test(l))).toHaveLength(1);
  });
});

// The second round of review of the implementation (R2-1 to R2-6), and the fixtures the first round's
// fixes lacked (R2-5).
describe('the second round of review', () => {
  test('R2-1: a new piece of a cut is of the outline curve the cut touched, not of a construction line over it', async () => {
    const s = new SketchKit('Sketch 1', 'F1', XY);
    s.line([-20, 0], [20, 0], { construction: true });
    s.line([-20, 0], [20, 0]);
    s.circle([0, 0], 5);
    const { result } = await one(s, 2);
    const engine = engineNow();
    engine.load(JSON.stringify(result.document));
    const sk: any = result.document.features.find((f: any) => f.id === 'Sketch_1');
    const pts = new Map<string, [number, number]>(Object.entries(engine.getState().evaluation.features.Sketch_1.sketch!.points).map(([k, q]) => [k, [q.x, q.y]]));
    const before = [
      { id: 'Sketch_1.l1', src: 'l1', construction: true, line: ['Sketch_1.l1.start', 'Sketch_1.l1.end'] as [string, string] },
      { id: 'Sketch_1.l2', src: 'l2', construction: false, line: ['Sketch_1.l1.start', 'Sketch_1.l1.end'] as [string, string] },
      { id: 'Sketch_1.c3', src: 'c3', construction: false, circle: { c: 'Sketch_1.c3.center', r: 5 } },
    ];
    const added = Object.keys(sk.curves).filter((c) => c.includes('.cut.'));
    expect(added.length).toBeGreaterThan(1);
    const r = cutPieces(engine, 'Sketch_1', before, { points: pts, radii: new Map() }, { ids: { changed: ['Sketch_1.l2', 'Sketch_1.c3'], added }, commands: [] });
    expect(r.problems).toEqual([]);
    expect(added.map((c) => [sk.curves[c].type, r.of.get(c)])).toEqual(added.map((c) => [sk.curves[c].type, sk.curves[c].type === 'line' ? 'Sketch_1.l2' : 'Sketch_1.c3']));
  });

  test('R2-1: a point the cut makes a junction of two new arcs of a circle is shared, with a construction circle over it drawn first', async () => {
    const s = new SketchKit('Sketch 1', 'F1', XY);
    s.circle([10, 0], 3, { construction: true });
    const L = s.line([-20, 0], [20, 0]);
    s.line([10, -10], [10, 10]);
    const c = s.circle([10, 0], 3);
    const p = s.point([7, 0]);
    s.constrain('COINCIDENT', { localFirst: p, localSecond: c.id });
    s.constrain('COINCIDENT', { localFirst: p, localSecond: L.id });
    const { records } = await one(s, 4);
    expect(records.map((r) => [r.fate, r.detail])).toEqual([['shared', 'by the cut'], ['shared', 'by the cut']]);
  });

  test('R2-1: a new arc is of the arc of its circle whose span holds it, not of the first arc on that centre', async () => {
    const s = new SketchKit('Sketch 1', 'F1', XY);
    s.arc([0, 0], 5, Math.PI / 18, (8 * Math.PI) / 18);
    s.arc([0, 0], 5, (10 * Math.PI) / 18, (17 * Math.PI) / 18);
    s.line([-10, 3], [10, 3]); // crosses each arc once
    const { result } = await one(s, 0);
    const engine = engineNow();
    engine.load(JSON.stringify(result.document));
    const sk: any = result.document.features.find((f: any) => f.id === 'Sketch_1');
    const pts = new Map<string, [number, number]>(Object.entries(engine.getState().evaluation.features.Sketch_1.sketch!.points).map(([k, q]) => [k, [q.x, q.y]]));
    const before = [
      { id: 'Sketch_1.a1', src: 'a1', construction: false, arc: ['Sketch_1.a1.center', 'Sketch_1.a1.start', 'Sketch_1.a1.end'] as [string, string, string] },
      { id: 'Sketch_1.a2', src: 'a2', construction: false, arc: ['Sketch_1.a1.center', 'Sketch_1.a2.start', 'Sketch_1.a2.end'] as [string, string, string] },
      { id: 'Sketch_1.l3', src: 'l3', construction: false, line: ['Sketch_1.l3.start', 'Sketch_1.l3.end'] as [string, string] },
    ];
    const arcs = Object.keys(sk.curves).filter((c) => c.includes('.cut.') && sk.curves[c].type === 'arc');
    expect(arcs).toHaveLength(2);
    const r = cutPieces(engine, 'Sketch_1', before, { points: pts, radii: new Map() }, { ids: { changed: ['Sketch_1.a1', 'Sketch_1.a2', 'Sketch_1.l3'], added: arcs }, commands: [] });
    expect(r.problems).toEqual([]);
    // each new arc ends where its arc ended
    expect(arcs.map((c) => r.of.get(c))).toEqual(arcs.map((c) => sk.curves[c].end.replace(/\.end$/, '')));
  });

  test('R2-2: a unit is a factor after what it follows, also after a division; the degree sign', () => {
    expect(['#a/2 deg', '360/6 deg', '30 °', '30°', '#a °', '(#a + 1)°', 'pi °', '30 deg'].map(expression)).toEqual(['a/2 * deg(1)', '360/6 * deg(1)', '30 * deg(1)', '30 * deg(1)', 'a * deg(1)', '(a + 1) * deg(1)', undefined, '30 * deg(1)']);
    expect(expressionValue(expression('360/6 deg')!, [])).toBeCloseTo(Math.PI / 3, 12);
    expect(expressionValue(expression('#a/2 deg')!, [{ name: 'a', expr: '60' }] as any)).toBeCloseTo(Math.PI / 6, 12);
  });

  test('R2-3: a number in scientific notation names no parameter', () => {
    expect(namesIn('1E-3')).toEqual([]);
    expect(namesIn('1E2 * E + 2e-3')).toEqual(['E']);
    const doc = { features: [{ id: 'F', expressions: { 'constraints/c/value': '1E-3 * 2' } }], parameters: [{ name: 'E', expr: '5' }, { name: 'E2', expr: '1' }] };
    expect([...parametersNamed(doc).names]).toEqual([]);
  });

  test('R2-6: a constraint of a point the cut removed is not "its curve went"', () => {
    const doc = { id: 'S', curves: { 'S.l1': { type: 'line', a: 'S.p2', b: 'S.p3' } }, points: { 'S.p2': {}, 'S.p3': {} }, constraints: {} };
    const engine: any = { getState: () => ({ document: { features: [doc] } }) };
    const record: any = { key: 'k', ids: ['S.c1', 'S.c2'], commands: [{ id: 'S.c1', constraint: { type: 'coincident', a: 'S.p1', b: 'S.p2' } }, { id: 'S.c2', constraint: { type: 'horizontal', line: 'S.l1' } }], fate: 'written' };
    settleRemoved(engine, 'S', [record], { removed: ['S.c1', 'S.p1'] }, new Map(), [{ id: 'S.l1', src: 'l1', construction: false, line: ['S.p2', 'S.p3'] }] as any);
    expect(record.extra.cut).toEqual(['S.c1: lost (removed by the cut (reason not identified))']);
  });

  test('R2-5 (C1): a pattern whose local pivot is no point is no entry: its images are own curves, the pattern lost', async () => {
    const s = new SketchKit('Sketch 1', 'F1', XY);
    const o = s.line([-1, 0], [1, 0]);
    const holes = [0, 1, 2, 3].map((k) => s.circle(ring(k, 4), 1));
    s.pattern(o.id, '4', [holes.map((h) => h.id), holes.map((h) => h.center)]);
    const { records, sketch, summary } = await one(s);
    expect(summary.entries[0]).toMatchObject({ entry: false, why: 'the pivot is not a point of the sketch' });
    expect(records[0]).toMatchObject({ fate: 'lost', cause: 'pattern' });
    expect(Object.keys(sketch.curves)).toHaveLength(5);
  });

  test('R2-5 (B5): a parameter that only a helper copy reads is in use when a sketch of the part projects from that copy', async () => {
    const src = new StudioKit('Source', 'e00000000000000000000002');
    const a = new SketchKit('Sketch 1', 'G1');
    const c = a.circle([0, 0], 6);
    a.constrain('DIAMETER', { localFirst: c.id, length: { q: '#P' } });
    const { op } = src.sketch(a, 1);
    const b = new SketchKit('Sketch 2', 'G2');
    const p = b.point([6, 0]);
    b.circle([20, 0], 1);
    b.constrain('COINCIDENT', { localFirst: p, externalSecond: { ext: encode(op, 'edge', 0) } });
    src.sketch(b, 1);
    const dst = new StudioKit('Dest');
    dst.derive('D1', 'Derived', src, ['G2'], 1);
    const { input, report } = writeDump([dst, src], [{ name: 'P', expression: '12 mm' }]);
    await newEngine();
    const res = await convertStudio(input, dst.eid, report);
    expect(report.promises.Dest.helpers).toEqual(['Derived_Sketch_1']);
    expect(Object.values(res.document.features.find((f: any) => f.id === 'Derived_Sketch_2').external)).toMatchObject([{ type: 'sketch', sketch: 'Derived_Sketch_1' }]);
    expect(report.parametersInUse.Dest).toEqual(['P']);
  });
});

describe('the reviews of 2026-11-30: the converter from Onshape', () => {
  const atZ = (mm: number) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, mm / 1000, 0, 0, 0, 1];
  const place = (x = 0) => [1, 0, 0, x / 1000, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; // a transform of an assembly, metres
  const write = (dir: string, file: string, v: unknown) => { mkdirSync(join(dir, file, '..'), { recursive: true }); writeFileSync(join(dir, file), v instanceof Uint8Array ? v : JSON.stringify(v)); };
  const volumes = async (document: any) => {
    const engine = await newEngine();
    expect(engine.load(JSON.stringify(document)).ok).toBe(true);
    return Object.values(engine.getState().evaluation.bodies).map((b: any) => b.volume as number).sort((a, b) => a - b);
  };
  const refused = (report: { lines: string[] }) => report.lines.filter((l) => l.includes('REFUSED'));
  // A binary STL of a box a × a × h at the origin.
  const box = (a: number, h: number): Uint8Array => {
    const v = (x: number, y: number, z: number) => [x * a, y * a, z * h];
    const quad = (p: number[][]) => [[p[0], p[1], p[2]], [p[0], p[2], p[3]]];
    const tris = [
      ...quad([v(0, 0, 0), v(0, 1, 0), v(1, 1, 0), v(1, 0, 0)]), ...quad([v(0, 0, 1), v(1, 0, 1), v(1, 1, 1), v(0, 1, 1)]),
      ...quad([v(0, 0, 0), v(1, 0, 0), v(1, 0, 1), v(0, 0, 1)]), ...quad([v(0, 1, 0), v(0, 1, 1), v(1, 1, 1), v(1, 1, 0)]),
      ...quad([v(0, 0, 0), v(0, 0, 1), v(0, 1, 1), v(0, 1, 0)]), ...quad([v(1, 0, 0), v(1, 1, 0), v(1, 1, 1), v(1, 0, 1)]),
    ];
    const buf = new DataView(new ArrayBuffer(84 + 50 * tris.length));
    buf.setUint32(80, tris.length, true);
    tris.forEach((t, i) => t.flat().forEach((c, k) => buf.setFloat32(84 + 50 * i + 12 + 4 * k, c, true)));
    return new Uint8Array(buf.buffer);
  };
  const partKey = (i: any) => createHash('sha1').update(JSON.stringify([i.documentId, i.documentVersion ?? i.documentMicroversion, i.elementId, i.partId, i.configuration ?? 'default'])).digest('hex').slice(0, 12);

  test('two part studios whose names sanitize alike are two stored documents', async () => {
    // X23
    const studio = (name: string, eid: string, r: number) => {
      const st = new StudioKit(name, eid);
      const s = new SketchKit('Sketch 1', 'F1');
      s.circle([0, 0], r);
      const { faces } = st.sketch(s, 1);
      return { st, body: st.extrude('X1', 'Extrude 1', [{ id: faces[0], area: Math.PI * r * r, edges: [circleEdge([0, 0], r)] }], '1 mm').body };
    };
    const a = studio('Part A', 'e0000000000000000000000a', 2);
    const b = studio('Part_A', 'e0000000000000000000000b', 8);
    const { dir, input, report } = writeDump([a.st, b.st]);
    write(dir, 'meta.json', { name: 'Asm', type: 'ASSEMBLY', document: 'd1', element: 'a1', url: 'x', fetched: 'y' });
    write(dir, 'assembly.json', {
      rootAssembly: {
        instances: [
          { id: 'I1', type: 'Part', documentId: 'd1', elementId: a.st.eid, partId: a.body, name: 'A <1>', suppressed: false },
          { id: 'I2', type: 'Part', documentId: 'd1', elementId: b.st.eid, partId: b.body, name: 'B <1>', suppressed: false },
        ],
        occurrences: [{ path: ['I1'], transform: place() }, { path: ['I2'], transform: place(50) }],
      },
      subAssemblies: [],
    });
    await newEngine();
    const document = await new AssemblyConverter(input, report, {}).root();
    expect(Object.keys(document.documents).sort()).toEqual(['studio_Part_A', 'studio_Part_A_2']);
    const [small, large] = await volumes(document);
    expect(large / small).toBeGreaterThan(10); // radius 8 against 2
  });

  test('two versions of one subassembly are two documents', async () => {
    // X47
    const { dir, input, report } = writeDump([new StudioKit('Unused', 'e0000000000000000000000c')]);
    write(dir, 'meta.json', { name: 'Asm', type: 'ASSEMBLY', document: 'd1', element: 'a1', url: 'x', fetched: 'y' });
    const part = (version: string) => ({ id: 'P', type: 'Part', documentId: 'dlib', documentVersion: version, elementId: 'elib', partId: 'JHD', configuration: 'default', name: 'Box <1>', suppressed: false });
    write(dir, `stl/${partKey(part('lv1'))}.stl`, box(10, 8)); // 800 mm³
    write(dir, `stl/${partKey(part('lv2'))}.stl`, box(10, 16)); // 1600 mm³
    const sub = (microversion: string, version: string) => ({ documentId: 'dsub', elementId: 'esub', documentMicroversion: microversion, configuration: 'default', fullConfiguration: 'default', instances: [part(version)] });
    const instance = (id: string, version: string, microversion: string) => ({ id, type: 'Assembly', documentId: 'dsub', elementId: 'esub', documentVersion: version, documentMicroversion: microversion, configuration: 'default', fullConfiguration: 'default', name: `Sub <${id.slice(1)}>`, suppressed: false });
    write(dir, 'assembly.json', {
      rootAssembly: {
        instances: [instance('S1', 'v1', 'm1'), instance('S2', 'v2', 'm2')],
        occurrences: [{ path: ['S1'], transform: place() }, { path: ['S1', 'P'], transform: place() }, { path: ['S2'], transform: place(50) }, { path: ['S2', 'P'], transform: place(50) }],
      },
      subAssemblies: [sub('m1', 'lv1'), sub('m2', 'lv2')],
    });
    await newEngine();
    const document = await new AssemblyConverter(input, report, {}).root();
    expect(Object.keys(document.documents)).toHaveLength(2);
    // the first keeps the ID it had before versions were told apart, the second gets a suffix
    // (the review of B10: the microversion must not rename the document of every subassembly)
    const [one, other] = Object.keys(document.documents);
    expect(one).toMatch(/^asm_Sub_[0-9a-f]{6}$/);
    expect(other).toBe(`${one}_2`);
    const [first, second] = await volumes(document);
    expect(first).toBeCloseTo(800, 3);
    expect(second).toBeCloseTo(1600, 3);
  });

  test('sketches on planes 0.0003 mm apart are on two plane features', async () => {
    // X24
    const studio = new StudioKit('S');
    const a = new SketchKit('Sketch 1', 'F1', atZ(1.0001));
    a.circle([0, 0], 3);
    const b = new SketchKit('Sketch 2', 'F2', atZ(1.0004));
    b.circle([0, 0], 3);
    studio.sketch(a, 0);
    studio.sketch(b, 0);
    const { input, report } = writeDump([studio]);
    await newEngine();
    const { document } = await convertStudio(input, studio.eid, report);
    const planes = document.features.filter((f: any) => f.type === 'plane');
    expect(planes.map((f: any) => f.offset)).toEqual([1.0001, 1.0004]);
    const sketches = document.features.filter((f: any) => f.type === 'sketch');
    expect(sketches.map((f: any) => f.plane.feature)).toEqual(planes.map((f: any) => f.id));
    // the ID is of three decimals as before, the second with a suffix (the review of B10)
    expect(planes.map((f: any) => f.id)).toEqual(['plane_XY_1', 'plane_XY_1_2']);
    expect(refused(report)).toEqual([]);
  });

  test('features whose names sanitize alike get IDs of their own', async () => {
    // X25, C25 item 2
    const studio = new StudioKit('S');
    const a = new SketchKit('Front A', 'F1');
    a.circle([0, 0], 3);
    const b = new SketchKit('Front_A', 'F2');
    b.circle([10, 0], 3);
    studio.sketch(a, 0);
    const { faces } = studio.sketch(b, 1);
    studio.extrude('X1', 'Front A', [{ id: faces[0], area: Math.PI * 9, edges: [circleEdge([10, 0], 3)] }], '2 mm');
    const { input, report } = writeDump([studio]);
    await newEngine();
    const { document, bodies } = await convertStudio(input, studio.eid, report);
    expect(document.features.map((f: any) => [f.id, f.type])).toEqual([['Front_A', 'sketch'], ['Front_A_2', 'sketch'], ['Front_A_3', 'extrude']]);
    expect(document.features[2].profile.sketch).toBe('Front_A_2');
    expect([...bodies.values()]).toEqual(['Front_A_3']);
    expect(refused(report)).toEqual([]);
  });

  test('a start offset and an offset from the end face given by expressions of variables', async () => {
    // C25 item 1
    const studio = new StudioKit('S');
    const s = new SketchKit('Sketch 1', 'F1');
    s.circle([0, 0], 6);
    const { faces } = studio.sketch(s, 1);
    const region = [{ id: faces[0], area: Math.PI * 36, edges: [circleEdge([0, 0], 6)] }];
    studio.extrude('X1', 'Boss', region, '5 mm');
    studio.features[1].parameters.push({ parameterId: 'startOffset', value: true }, { parameterId: 'startOffsetBound', value: 'BLIND' }, { parameterId: 'startOffsetDistance', value: 0, expression: '#wall + 1 mm' });
    // up to a face at Z 20 less the gap: an end the converter writes as a length
    studio.extrude('X2', 'Post', region, '1 mm');
    const end = 'JZZ';
    studio.features[2].parameters.find((p: any) => p.parameterId === 'endBound').value = 'UP_TO_FACE';
    studio.features[2].parameters.push({ parameterId: 'endBoundEntityFace', queries: [{ deterministicIds: [end] }] }, { parameterId: 'hasOffset', value: true }, { parameterId: 'offsetDistance', value: 0, expression: '#wall' });
    studio.at.X2.ids[end] = { kind: 'face', area: 1, plane: { origin: [0, 0, 20], normal: [0, 0, -1] }, edges: [] };
    const { input, report } = writeDump([studio], [{ name: 'wall', expression: '2 mm' }]);
    await newEngine();
    const { document } = await convertStudio(input, studio.eid, report);
    expect(refused(report)).toEqual([]);
    const boss = document.features.find((f: any) => f.id === 'Boss');
    expect(boss.extent).toMatchObject({ type: 'distance', start: 3, distance: 5 });
    expect(Object.values(boss.expressions ?? {})).toContain('wall + 1'); // the start stays parametric
    const post = document.features.find((f: any) => f.id === 'Post');
    expect(post.extent).toMatchObject({ type: 'distance', start: 0 });
    expect(post.extent.distance).toBeCloseTo(18, 9);
    expect(report.lines.some((l) => /Post: up to a face, converted to the length 18\.000 mm/.test(l))).toBe(true);
  });

  test('a variable whose expression uses a function the engine lacks is noted, not refused', async () => {
    // X31
    expect(['exp(1)', 'log(10)', 'sqrt(2) * pi', 'if(1 > 0, 2, 3)'].map(expression)).toEqual([undefined, undefined, 'sqrt(2) * pi', 'if(1 > 0, 2, 3)']);
    const studio = new StudioKit('S');
    const s = new SketchKit('Sketch 1', 'F1');
    s.circle([0, 0], 3);
    studio.sketch(s, 0);
    const { input, report } = writeDump([studio], [{ name: 'fact', expression: 'exp(1)' }, { name: 'half', expression: '1 mm / 2' }]);
    await newEngine();
    const { document } = await convertStudio(input, studio.eid, report);
    expect(document.parameters.map((p: any) => p.name)).toEqual(['half']);
    expect(refused(report)).toEqual([]);
    expect(report.lines).toContain('- parameter fact: the expression `exp(1)` does not convert, left out');
  });

  test('a start given by an expression stays one in a symmetric extent too', () => {
    // C25 item 1
    const x: ExtentInput = { endBound: 'BLIND', symmetric: true, dir: 1, s: -1, start: 3, startExpr: 'wall + 1', depth: 5, startPlane: () => ({ kind: 'base', plane: 'XY' }) };
    const extent = extentFor(x);
    expect(extent).toEqual({ type: 'distance', start: '-(wall + 1) + (5) / 2', distance: -5 });
    expect(expressionValue(extent.start, [{ name: 'wall', expr: '2' }])).toBeCloseTo(extentFor({ ...x, startExpr: undefined }).start, 12);
  });

  test('the document of a model named summary or comparison does not take the name of the summary', () => {
    // X45
    expect(['summary', 'Comparison', 'Summary 2', 'Model A'].map(documentFile)).toEqual(['summary_document.json', 'Comparison_document.json', 'Summary_2.json', 'Model_A.json']);
  });

  test('a baseline that is the summary.json a run replaces is compared as it was before the run', () => {
    // X46: the run reads its baseline when it starts, then writes its summary over the same file
    const file = join(mkdtempSync(join(tmpdir(), 'onshape-baseline-')), 'summary.json');
    const before = { tally: tally([]), helperTally: tally([]), perSketch: {}, constraints: [], sketches: {}, parts: {}, outcomes: {}, parametersInUse: {}, promises: {}, loaded: { loads: true, inError: [], bodies: 5 } } as unknown as Summary;
    writeFileSync(file, JSON.stringify(before));
    const baseline = readBaseline(file)!;
    const run = { ...before, loaded: { loads: true, inError: [], bodies: 1 } };
    writeFileSync(file, JSON.stringify(run));
    expect(compareSummaries(baseline, run).strict).toEqual(['bodies: 5 -> 1']);
    expect(readBaseline(undefined)).toBeUndefined();
  });

  test('a second download into a folder of another element, version or workspace is refused', () => {
    // X44
    const now = { document: 'd1', wvm: 'w/w1', element: 'bbb' };
    expect(folderProblem(undefined, now, '/m')).toBeUndefined();
    expect(folderProblem({ ...now }, now, '/m')).toBeUndefined();
    expect(folderProblem({ ...now, element: 'aaa' }, now, '/m')).toBe('/m holds the download of another element (element aaa, not bbb); use another folder');
    expect(folderProblem({ ...now, wvm: 'v/v1' }, now, '/m')).toMatch(/wvm v\/v1, not w\/w1/);
    // a run that stopped before it knew its element (the review of B10): the document and the
    // version still decide
    expect(folderProblem({ document: 'd1', wvm: 'w/w1' }, now, '/m')).toBeUndefined();
    expect(folderProblem({ document: 'd0', wvm: 'w/w1' }, now, '/m')).toMatch(/document d0, not d1/);
  });

  test('the keys go over https to Onshape only; a 303 is followed with GET and no body; missing keys are named', async () => {
    // X43, R-P0.3
    const api = 'https://cad.onshape.com';
    expect(['https://cad.onshape.com/api/x', 'https://us-east-1.files.onshape.com/f', 'https://onshape.com/', 'https://company.onshape.com/', 'https://my.cad.example/api'].map((u) => sendsKeys(u, u.includes('example') ? 'https://my.cad.example' : api))).toEqual([true, true, true, true, true]);
    expect(['http://cad.onshape.com/api/x', 'https://bucket.s3.amazonaws.com/x', 'https://evil-onshape.com/', 'https://onshape.com.evil.net/', 'https://cad.onshape.com.evil.net/'].map((u) => sendsKeys(u, api))).toEqual([false, false, false, false, false]);
    const post = { url: `${api}/api/a`, method: 'POST', body: '{"a":1}' };
    expect(nextHop(post, 303, '/api/b')).toEqual({ url: `${api}/api/b`, method: 'GET' });
    expect(nextHop(post, 307, 'https://x.onshape.com/c')).toEqual({ ...post, url: 'https://x.onshape.com/c' });
    expect(nextHop(post, 200, null)).toBeUndefined();
    expect(missingKeys({})).toMatch(/^set ONSHAPE_ACCESS_KEY and ONSHAPE_SECRET_KEY /);
    expect(missingKeys({ ONSHAPE_ACCESS_KEY: 'a' })).toMatch(/^set ONSHAPE_SECRET_KEY /);
    expect(missingKeys({ ONSHAPE_ACCESS_KEY: 'a', ONSHAPE_SECRET_KEY: 's' })).toBeUndefined();
    // the loop of requests over a stubbed fetch: no request leaves the process
    const API = process.env.ONSHAPE_API ?? api;
    const calls: { url: string; method: string; keys: boolean; body: boolean }[] = [];
    const answers: Response[] = [
      new Response(null, { status: 303, headers: { location: 'https://us-east-1.files.onshape.com/f' } }),
      new Response(null, { status: 302, headers: { location: 'https://bucket.s3.amazonaws.com/x' } }),
      new Response('ok'),
    ];
    vi.stubGlobal('fetch', async (u: string, init: RequestInit) => {
      calls.push({ url: u, method: String(init.method), keys: 'Authorization' in (init.headers as Record<string, string>), body: init.body !== undefined });
      return answers.shift()!;
    });
    try {
      expect(await (await request('/api/v10/x', { method: 'POST', body: { a: 1 } })).text()).toBe('ok');
    } finally {
      vi.unstubAllGlobals();
    }
    expect(calls).toEqual([
      { url: `${API}/api/v10/x`, method: 'POST', keys: new URL(API).protocol === 'https:', body: true },
      { url: 'https://us-east-1.files.onshape.com/f', method: 'GET', keys: true, body: false },
      { url: 'https://bucket.s3.amazonaws.com/x', method: 'GET', keys: false, body: false },
    ]);
  });

  test('the script of the dump takes IDs as they are', () => {
    // R-P0.3
    const script = dumpScript(["$'FEATURES$&"], ['F1']);
    expect(script).toContain(`for (var id in ["$'FEATURES$&"])`);
    expect(script).toContain('for (var fid in ["F1"])');
  });
});
