// The sketch tool `offset` (D80) without adapters: the batches over a sketch whose solved positions
// are the positions of its points (a hand-made result). The design is
// docs/gridfinity/m6-sketch-offset-tool.md; the cases with the solver are in
// packages/scenarios/test/sketch-offset.test.ts.
import { describe, expect, it } from 'vitest';
import { applyCommand, emptyDocument, emptySketch } from '../src/document';
import { evaluateParameters } from '../src/expression';
import { detectProfile } from '../src/sketch';
import { NEARLY_TANGENT } from '../src/sketch-offset';
import { SKETCH_TOOLS, type SketchToolInputs, freshIds, sketchTool } from '../src/sketch-tools';
import { chainOfCurves } from '../src/recompute/outline';
import { sketchWorld, toolBase } from '../src/references/world';
import type { Command, Constraint, Curve, Document, Id, SketchFeature, SketchResult } from '../src/types';

const S = 'S';
const XY = { kind: 'base', plane: 'XY' } as const;
type Input = SketchToolInputs['offset'];

function build(points: Record<Id, [number, number]>, curves: Record<Id, Curve | [Curve, number]>, constraints: Record<Id, Constraint | Record<string, unknown>> = {}, more: Command[] = []): Document {
  const commands: Command[] = [
    { type: 'setParameter', name: 'wall', expr: '1.5' },
    { type: 'addFeature', feature: emptySketch(S, S, XY) },
    ...Object.entries(points).map(([id, [x, y]]): Command => ({ type: 'addPoint', sketch: S, id, x, y })),
    ...Object.entries(curves).map(([id, c]): Command => (Array.isArray(c) ? { type: 'addCurve', sketch: S, id, curve: c[0], radius: c[1] } : { type: 'addCurve', sketch: S, id, curve: c })),
    ...Object.entries(constraints).map(([id, constraint]): Command => ({ type: 'addConstraint', sketch: S, id, constraint: constraint as Constraint })),
    ...more,
  ];
  return commands.reduce<Document>(applyCommand, emptyDocument());
}
const sketchOf = (doc: Document): SketchFeature => doc.features.find((f) => f.id === S) as SketchFeature;
// The positions of the document as the solved ones, and the profile of the sketch over them.
function resultOf(doc: Document, more: Partial<SketchResult> = {}): SketchResult {
  const sketch = sketchOf(doc);
  const points = { origin: { x: 0, y: 0 }, ...sketch.points };
  const profile = detectProfile(sketch, { points, radii: sketch.radii }, doc.settings.chordTolerance);
  return { points, radii: { ...sketch.radii }, curves: {}, degreesOfFreedom: 0, conflicting: [], redundant: [], measurements: {}, valid: profile.valid, regions: profile.regions.map((region) => ({ ref: region.ref, loops: [] })), ...more };
}
const context = (doc: Document, more: Partial<SketchResult> = {}) => ({ sketch: sketchOf(doc), result: resultOf(doc, more), parameters: evaluateParameters(doc.parameters), document: doc, features: {} });
function offset(doc: Document, input: Input, more: Partial<SketchResult> = {}): { doc: Document; ids: Record<string, Id[]>; commands: Command[] } {
  const made = sketchTool('offset', context(doc, more), input, freshIds(doc, 'x_'));
  if (!made.ok) throw new Error(made.message);
  return { doc: applyCommand(doc, { type: 'batch', commands: made.commands }), ids: made.ids, commands: made.commands };
}
function refusal(doc: Document, input: unknown, more: Partial<SketchResult> = {}): string {
  const made = sketchTool('offset', context(doc, more), input as Input, freshIds(doc, 'x_'));
  if (made.ok) throw new Error(`offset was not refused: ${JSON.stringify(made.ids)}`);
  return made.message;
}
const line = (a: Id, b: Id, construction = false): Curve => (construction ? { construction: true, type: 'line', a, b } : { type: 'line', a, b });
const arc = (center: Id, start: Id, end: Id): Curve => ({ type: 'arc', center, start, end });
const extrude = (id: Id, regions: Id[][]): Command => ({ type: 'addFeature', feature: { id, name: id, suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: S, regions: regions.map((outerLoop) => ({ outerLoop: [...outerLoop].sort() })) }, extent: { type: 'distance', start: 0, distance: 5 }, operation: 'new' } });
const RECT: Record<Id, [number, number]> = { r1: [0, 0], r2: [60, 0], r3: [60, 40], r4: [0, 40] };
const RECT_LINES: Record<Id, Curve> = { ra: line('r1', 'r2'), rb: line('r2', 'r3'), rc: line('r3', 'r4'), rd: line('r4', 'r1') };
const HELD: Record<Id, Constraint> = { h1: { type: 'horizontal', line: 'ra' }, v1: { type: 'vertical', line: 'rb' }, h2: { type: 'horizontal', line: 'rc' }, v2: { type: 'vertical', line: 'rd' } };
// what the batch made, in a form to compare
const constraintsOf = (doc: Document, ids: Id[]) => ids.map((id) => sketchOf(doc).constraints[id]);
const at = (doc: Document, id: Id): [number, number] => [sketchOf(doc).points[id].x, sketchOf(doc).points[id].y];

// A rectangle 60 × 40 with corners of radius 6 at the corners named (r2 and r3: the right side).
function rounded(corners: ('r1' | 'r2' | 'r3' | 'r4')[], tangents = true, held = false): Document {
  const points: Record<Id, [number, number]> = {};
  const curves: Record<Id, Curve> = {};
  const constraints: Record<Id, Constraint> = {};
  // per corner: the point on the line before it (in the order r1 r2 r3 r4) and after it, the centre
  const cut = { r1: { before: [0, 6], after: [6, 0], center: [6, 6] }, r2: { before: [54, 0], after: [60, 6], center: [54, 6] }, r3: { before: [60, 34], after: [54, 40], center: [54, 34] }, r4: { before: [6, 40], after: [0, 34], center: [6, 34] } } as const;
  const order = ['r1', 'r2', 'r3', 'r4'] as const;
  const names = ['ra', 'rb', 'rc', 'rd'];
  const ends = order.map((corner) => (corners.includes(corner) ? { in: `${corner}i`, out: `${corner}o` } : { in: corner, out: corner }));
  order.forEach((corner, i) => {
    if (corners.includes(corner)) {
      points[`${corner}i`] = [...cut[corner].before];
      points[`${corner}o`] = [...cut[corner].after];
      points[`${corner}c`] = [...cut[corner].center];
      curves[`${corner}a`] = arc(`${corner}c`, `${corner}i`, `${corner}o`);
      const before = names[(i + 3) % 4];
      if (tangents) {
        constraints[`${corner}t1`] = { type: 'tangent', a: before, b: `${corner}a` };
        constraints[`${corner}t2`] = { type: 'tangent', a: names[i], b: `${corner}a` };
      }
    } else points[corner] = RECT[corner];
  });
  names.forEach((name, i) => (curves[name] = line(ends[i].out, ends[(i + 1) % 4].in)));
  if (held) names.forEach((name, i) => (constraints[`${name}hv`] = { type: i % 2 === 0 ? 'horizontal' : 'vertical', line: name }));
  return build(points, curves, constraints);
}

describe('the catalog entry', () => {
  it('takes a curve, a distance and a side, and returns its lists in order', () => {
    expect(SKETCH_TOOLS.offset.inputs).toEqual({
      curve: { kind: 'curve' },
      distance: { kind: 'number', spec: { title: 'Distance', unit: 'mm', min: { value: 0, open: true } }, expression: true },
      side: { kind: 'option', options: ['outside', 'inside'], optional: true },
    });
    expect(Object.keys(SKETCH_TOOLS.offset.ids)).toEqual(['sources', 'curves', 'ring', 'points', 'distances', 'constraints', 'helpers', 'unheld', 'patched']);
    expect(Object.keys(SKETCH_TOOLS)).toEqual(['rectangle', 'polygon', 'fillet', 'offset', 'trim', 'extend', 'split', 'projectSketch']);
  });

  it('checks the inputs as the catalog says', () => {
    const doc = build(RECT, RECT_LINES);
    expect(refusal(doc, { curve: 'r1', distance: 1 })).toBe('curve: "r1" is a point, not a curve');
    expect(refusal(doc, { curve: 'ra', distance: 0 })).toBe('distance: the value must be positive');
    expect(refusal(doc, { curve: 'ra', distance: 1, side: 'left' })).toBe('side: one of outside, inside is expected');
    expect(refusal(doc, { curve: 'ra' })).toBe('the input "distance" is missing');
    expect(refusal(doc, { curve: 'ra', distance: 'nope + 1' })).toContain('distance: ');
    expect(refusal(doc, { curve: 'ra', distance: 'wall - 2' })).toBe('distance: the value must be positive');
  });
});

describe('the walk, the copy and its constraints', () => {
  it('a rectangle held to the axes: four points, four lines in the direction of their sources, per line an angle of 0 and an oriented distance', () => {
    const { doc, ids } = offset(build(RECT, RECT_LINES, HELD), { curve: 'rb', distance: 'wall', side: 'inside' });
    expect(ids.sources).toEqual(['rb', 'rc', 'rd', 'ra']);
    expect(ids.curves).toEqual(['x_c1', 'x_c2', 'x_c3', 'x_c4']);
    expect(ids.ring).toEqual(ids.sources);
    expect(ids.points.map((p) => at(doc, p))).toEqual([[58.5, 1.5], [58.5, 38.5], [1.5, 38.5], [1.5, 1.5]]);
    expect(ids.curves.map((c) => sketchOf(doc).curves[c])).toEqual([line(ids.points[0], ids.points[1]), line(ids.points[1], ids.points[2]), line(ids.points[2], ids.points[3]), line(ids.points[3], ids.points[0])]);
    // the distance at the first end in the walk (no end is tangent), from the lower or the left point
    expect(constraintsOf(doc, ids.distances)).toEqual([
      { type: 'horizontalDistance', a: ids.points[0], b: 'r2', value: 1.5, driving: true },
      { type: 'verticalDistance', a: ids.points[1], b: 'r3', value: 1.5, driving: true },
      { type: 'horizontalDistance', a: 'r4', b: ids.points[2], value: 1.5, driving: true },
      { type: 'verticalDistance', a: 'r1', b: ids.points[3], value: 1.5, driving: true },
    ]);
    expect(sketchOf(doc).expressions?.[`constraints/${ids.distances[0]}/value`]).toBe('wall');
    expect(constraintsOf(doc, ids.constraints)).toEqual(ids.sources.map((source, i) => ({ type: 'angle', a: source, b: ids.curves[i], value: 0, driving: true })));
    expect([ids.helpers, ids.unheld, ids.patched]).toEqual([[], [], []]);
    // outside: the copy is the outer loop
    const out = offset(build(RECT, RECT_LINES, HELD), { curve: 'ra', distance: 2 });
    expect(out.ids.ring).toEqual(out.ids.curves);
    expect(out.ids.points.map((p) => at(out.doc, p))).toEqual([[-2, -2], [62, -2], [62, 42], [-2, 42]]);
  });

  it('a line that lies along an axis but is not held to it takes the helper of a tilted line: a point on the copy, a construction line square to the source', () => {
    const { doc, ids } = offset(build(RECT, RECT_LINES, { h: { type: 'horizontal', line: 'rc' } }), { curve: 'ra', distance: 2 });
    // three lines not held: a construction line and a helper point each; the held one has none
    expect(ids.helpers).toHaveLength(6);
    const [lines, points] = [ids.helpers.slice(0, 3), ids.helpers.slice(3)];
    expect(lines.every((c) => sketchOf(doc).curves[c].construction === true)).toBe(true);
    expect(points.map((p) => at(doc, p))).toEqual([[0, -2], [62, 0], [-2, 40]]);
    expect(constraintsOf(doc, ids.constraints).filter((c) => c.type === 'angle' && c.a === 'ra')).toEqual([
      { type: 'angle', a: 'ra', b: ids.curves[0], value: 0, driving: true },
      { type: 'angle', a: 'ra', b: lines[0], value: -Math.PI / 2, driving: true },
    ]);
    expect(constraintsOf(doc, ids.distances)).toEqual([
      { type: 'distance', a: 'r1', b: points[0], value: 2, driving: true },
      { type: 'distance', a: 'r2', b: points[1], value: 2, driving: true },
      { type: 'verticalDistance', a: 'r3', b: ids.points[2], value: 2, driving: true },
      { type: 'distance', a: 'r4', b: points[2], value: 2, driving: true },
    ]);
  });

  it('an outline drawn clockwise is walked counter-clockwise, each copy in the direction of its source', () => {
    const doc = build(RECT, { ra: line('r2', 'r1'), rb: line('r1', 'r4'), rc: line('r4', 'r3'), rd: line('r3', 'r2') });
    const { doc: after, ids } = offset(doc, { curve: 'ra', distance: 1 });
    expect(ids.sources).toEqual(['ra', 'rd', 'rc', 'rb']);
    const copy = sketchOf(after).curves[ids.curves[0]] as Extract<Curve, { type: 'line' }>;
    expect([at(after, copy.a), at(after, copy.b)]).toEqual([[61, -1], [-1, -1]]);
  });

  it('a vertex of two points joined by a coincident is one point of the copy', () => {
    const doc = build({ ...RECT, r2b: [60, 0] }, { ...RECT_LINES, rb: line('r2b', 'r3') }, { j: { type: 'coincident', a: 'r2', b: 'r2b' } });
    const { ids } = offset(doc, { curve: 'ra', distance: 1 });
    expect(ids.points).toHaveLength(4);
  });

  it('a circle: a copy on its centre and a gauge of two points on two rays held to origin/x', () => {
    const doc = build({ c: [5, 5] }, { ci: [{ type: 'circle', center: 'c' }, 8] });
    for (const side of ['outside', 'inside'] as const) {
      const { doc: after, ids } = offset(doc, { curve: 'ci', distance: 3, side });
      const radius = side === 'outside' ? 11 : 5;
      expect(sketchOf(after).curves[ids.curves[0]]).toEqual({ type: 'circle', center: 'c' });
      expect(sketchOf(after).radii[ids.curves[0]]).toBe(radius);
      expect(ids.points).toEqual([]);
      const [rayP, rayQ, p, q] = ids.helpers;
      expect([at(after, p), at(after, q)]).toEqual([[13, 5], [5 + radius, 5]]);
      expect([sketchOf(after).curves[rayP], sketchOf(after).curves[rayQ]]).toEqual([line('c', p, true), line('c', q, true)]);
      expect(constraintsOf(after, ids.constraints)).toEqual([
        { type: 'pointOnCurve', point: p, curve: 'ci' },
        { type: 'pointOnCurve', point: q, curve: ids.curves[0] },
        { type: 'angle', a: 'origin/x', b: rayP, value: 0, driving: true },
        { type: 'angle', a: 'origin/x', b: rayQ, value: 0, driving: true },
      ]);
      // from the point on the smaller circle to the one on the larger: positive on both sides
      expect(constraintsOf(after, ids.distances)).toEqual([{ type: 'horizontalDistance', a: side === 'outside' ? p : q, b: side === 'outside' ? q : p, value: 3, driving: true }]);
    }
  });

  it('a rounded rectangle held to the axes: per line a parallel and a distance at its first tangent end, per joint the vertex across the line, per arc a centre of its own', () => {
    const { doc, ids } = offset(rounded(['r1', 'r2', 'r3', 'r4'], true, true), { curve: 'ra', distance: 1 });
    expect(ids.sources).toEqual(['ra', 'r2a', 'rb', 'r3a', 'rc', 'r4a', 'rd', 'r1a']);
    expect(ids.helpers).toHaveLength(4);
    // the arc of the copy on its own centre, drawn on the centre of its source
    const arcOfCopy = sketchOf(doc).curves[ids.curves[1]] as Extract<Curve, { type: 'arc' }>;
    expect(arcOfCopy.center).toBe(ids.helpers[0]);
    expect(at(doc, arcOfCopy.center)).toEqual([54, 6]);
    const types = constraintsOf(doc, ids.constraints).map((c) => c.type);
    expect(['parallel', 'verticalPoints', 'horizontalPoints'].map((type) => types.filter((t) => t === type).length)).toEqual([4, 6, 6]);
    // the bottom line: its distance at its start (a tangent end), from the copy below it
    expect(constraintsOf(doc, [ids.distances[0]])).toEqual([{ type: 'verticalDistance', a: ids.points[0], b: 'r1o', value: 1, driving: true }]);
  });

  it('a construction outline gives a construction copy, patches nothing, and is not held back by an invalid profile', () => {
    const doc = build({ ...RECT, x1: [-5, 20], x2: [70, 20] }, { ra: line('r1', 'r2', true), rb: line('r2', 'r3', true), rc: line('r3', 'r4', true), rd: line('r4', 'r1', true), cross: line('x1', 'x2'), other: line('x1', 'r4') }, {}, [extrude('E', [['cross']])]);
    const { doc: after, ids } = offset(doc, { curve: 'ra', distance: 1, side: 'inside' }, { valid: false, invalidCurves: ['cross'] });
    expect(ids.curves.every((c) => sketchOf(after).curves[c].construction === true)).toBe(true);
    expect(ids.patched).toEqual([]);
  });

  it('the same constraints from every curve of an outline', () => {
    // each constraint by its type and the sources of the copies it names, so that the IDs do not matter
    const set = (doc: Document, curve: Id): string[] => {
      const { doc: after, ids } = offset(doc, { curve, distance: 1 });
      const sourceOf = new Map(ids.curves.map((c, i) => [c, ids.sources[i]]));
      const named = (x: unknown): string => (typeof x !== 'string' ? '' : (sourceOf.get(x) ?? (ids.helpers.includes(x) || ids.points.includes(x) ? '*' : `=${x}`)));
      return [...ids.distances, ...ids.constraints].map((id) => {
        const c = sketchOf(after).constraints[id] as Record<string, unknown>;
        return `${c.type}:${['a', 'b', 'curve', 'line', 'point'].map((key) => named(c[key])).filter(Boolean).sort().join(',')}`;
      }).sort();
    };
    for (const doc of [rounded(['r2', 'r3'], true, true), rounded(['r1', 'r2', 'r3', 'r4'], true, true), rounded(['r2'], true, false)]) {
      const curves = Object.keys(sketchOf(doc).curves);
      const first = set(doc, curves[0]);
      for (const curve of curves.slice(1)) expect(set(doc, curve)).toEqual(first);
    }
  });

  it('`unheld`: the tangent joints of the source that no tangent constraint names', () => {
    expect(offset(rounded(['r2', 'r3']), { curve: 'ra', distance: 1 }).ids.unheld).toEqual([]);
    expect(offset(rounded(['r2', 'r3'], false), { curve: 'ra', distance: 1 }).ids.unheld).toEqual(['r2i', 'r2o', 'r3i', 'r3o']);
  });
});

describe('what is refused', () => {
  it('an outline that is open, branches, passes a spline, or closes only through copies', () => {
    expect(refusal(build(RECT, { ra: RECT_LINES.ra, rb: RECT_LINES.rb, rc: RECT_LINES.rc }), { curve: 'rb', distance: 1 })).toBe('the outline of "rb" is open at "r1": an offset needs a closed outline');
    const branch = build({ ...RECT, m1: [30, 0], m2: [30, 40] }, { ra: line('r1', 'm1'), rb: line('m1', 'r2'), rc: line('r2', 'r3'), rd: line('r3', 'm2'), re: line('m2', 'r4'), rf: line('r4', 'r1'), split: line('m1', 'm2') });
    expect(refusal(branch, { curve: 'ra', distance: 1 })).toBe('the outline of "ra" branches at "m1" ("ra", "rb", "split"), and the tool cannot choose a way through: an outline with dividers has no one loop. Draw the loop in a sketch of its own, or project it there (projectSketch with `as: "own"`)');
    const spline = build({ ...RECT, k: [30, 50] }, { ra: RECT_LINES.ra, rb: RECT_LINES.rb, rd: RECT_LINES.rd, sp: { type: 'spline', points: ['r3', 'k', 'r4'] } as Curve });
    expect(refusal(spline, { curve: 'ra', distance: 1 })).toBe('the outline of "ra" passes the spline "sp", which has no offset that is a curve of the sketch');
    expect(refusal(spline, { curve: 'sp', distance: 1 })).toMatch(/^curve: "sp" is a spline/);
    // half a rectangle mirrored about the Y axis: the own half is open where the copies close it
    const half = build({ h1: [0, -10], h2: [10, -10], h3: [10, 10], h4: [0, 10] }, { ha: line('h1', 'h2'), hb: line('h2', 'h3'), hc: line('h3', 'h4') }, {}, [{ type: 'addExternal', sketch: S, id: 'm', ref: { type: 'pattern', sources: ['ha', 'hb', 'hc'], transform: { type: 'mirror', axis: 'origin/y' } } } as Command]);
    expect(refusal(half, { curve: 'hb', distance: 1 })).toBe('the outline of "hb" is open at "h1": an offset needs a closed outline; projected curves and copies are not part of an outline here: draw an own outline over them (projectSketch with `as: "own"`)');
  });

  it('a vertex joined to the origin is named by an end point of a curve of the outline, not by `origin`', () => {
    const open = build(RECT, { ra: RECT_LINES.ra, rb: RECT_LINES.rb, rc: RECT_LINES.rc }, { o: { type: 'coincident', a: 'r1', b: 'origin' } });
    expect(refusal(open, { curve: 'rb', distance: 1 })).toBe('the outline of "rb" is open at "r1": an offset needs a closed outline');
    const branch = build({ ...RECT, m: [0, 20] }, { ...RECT_LINES, x: line('r1', 'm') }, { o: { type: 'coincident', a: 'r1', b: 'origin' } });
    expect(refusal(branch, { curve: 'ra', distance: 1 })).toMatch(/^the outline of "ra" branches at "r1" \("ra", "rd", "x"\)/);
  });

  it('an outline that crosses itself, a curve of no length', () => {
    const bow = build({ a: [0, 0], b: [10, 10], c: [10, 0], d: [0, 10] }, { l1: line('a', 'b'), l2: line('b', 'c'), l3: line('c', 'd'), l4: line('d', 'a') });
    expect(refusal(bow, { curve: 'l1', distance: 1 })).toMatch(/^the outline of "l1" crosses itself \("l\d", "l\d"\): it has no inside to offset$/);
    const flat = build({ ...RECT, r2b: [60, 0] }, { ...RECT_LINES, rb: line('r2b', 'r3'), z: line('r2', 'r2b') });
    expect(refusal(flat, { curve: 'ra', distance: 1 })).toBe('the curve "z" of the outline has no length.');
  });

  it('two lines in one straight line, two arcs that meet tangent', () => {
    const straight = build({ ...RECT, m: [30, 0] }, { ra: line('r1', 'm'), rx: line('m', 'r2'), rb: RECT_LINES.rb, rc: RECT_LINES.rc, rd: RECT_LINES.rd });
    expect(refusal(straight, { curve: 'rb', distance: 1 })).toBe('"ra" and "rx" lie in one straight line and meet at "m": the copy of "m" would have no place of its own; join them into one line first');
    const disc = build({ c: [0, 0], e: [5, 0], w: [-5, 0] }, { top: arc('c', 'e', 'w'), bottom: arc('c', 'w', 'e') });
    expect(refusal(disc, { curve: 'top', distance: 1 })).toBe('"bottom" and "top" are arcs that meet tangent at "e": the tool holds an arc by the lines it is joined to. Use the offset of the feature (`profile/offset`)');
  });

  it('an arc that meets a line or an arc in a corner: an arc with its chord, a concave side, a cap off tangent, nearly tangent under 5°', () => {
    const [p, q] = [-Math.PI / 6, (7 * Math.PI) / 6];
    const chord = build({ c: [0, 0], e: [20 * Math.cos(p), 20 * Math.sin(p)], s: [20 * Math.cos(q), 20 * Math.sin(q)] }, { a: arc('c', 'e', 's'), l: line('s', 'e') });
    expect(refusal(chord, { curve: 'l', distance: 1 })).toBe('"a" and "l" meet in a corner (at 60°) at "s": the tool holds an arc only where it is joined tangent to a line at both its ends, or is a whole circle. The copy of this corner would have two places, the two crossings of its line and its circle, and no constraint chooses between them. Make the joint tangent (a `tangent` constraint), or use the offset of the feature (`profile/offset`), which needs no second loop in the sketch');
    const concave = build({ ...RECT, qc: [80, 20] }, { ra: RECT_LINES.ra, rb: arc('qc', 'r3', 'r2'), rc: RECT_LINES.rc, rd: RECT_LINES.rd });
    expect(refusal(concave, { curve: 'ra', distance: 1 })).toMatch(/^"ra" and "rb" meet in a corner \(at 135°\) at "r2": /);
    // two lines 10 apart closed on the right by a cap arc off tangent by θ at both ends
    const capped = (degrees: number): Document => {
      const theta = (degrees * Math.PI) / 180;
      return build({ k1: [-20, -5], k2: [0, -5], k3: [0, 5], k4: [-20, 5], kc: [-5 * Math.tan(theta), 0] }, { l1: line('k1', 'k2'), cap: arc('kc', 'k2', 'k3'), l2: line('k3', 'k4'), l3: line('k4', 'k1') });
    };
    expect(refusal(capped(2), { curve: 'l1', distance: 1 })).toMatch(/^"l1" and "cap" meet nearly tangent \(at 2°\) at "k2": /);
    expect(refusal(capped(20), { curve: 'l1', distance: 1 })).toMatch(/^"l1" and "cap" meet in a corner \(at 20°\) at "k2": .*use the offset of the feature \(`profile\/offset`\)/);
    expect(NEARLY_TANGENT).toBeCloseTo((5 * Math.PI) / 180, 12);
  });

  it('a distance the outline cannot take, a copy that crosses itself or another curve, a copy out of range', () => {
    expect(refusal(build(RECT, RECT_LINES), { curve: 'ra', distance: 25, side: 'inside' })).toBe('The offset of 25 mm to the inside leaves no length for the curves "rb", "rd": their neighbours meet before them, so they vanish. Give a smaller distance.');
    // two squares joined by a corridor 2 wide: an inside copy of 1.5 brings its walls across each other
    const dumbbell = build(
      { a: [0, 0], b: [10, 0], c: [10, 4], d: [20, 4], e: [20, 0], f: [30, 0], g: [30, 10], h: [20, 10], i: [20, 6], j: [10, 6], k: [10, 10], l: [0, 10] },
      Object.fromEntries('abcdefghijkl'.split('').map((p, n, all) => [`w${p}`, line(p, all[(n + 1) % all.length])])),
    );
    expect(refusal(dumbbell, { curve: 'wa', distance: 1.5, side: 'inside' })).toMatch(/^The offset of 1\.5 mm to the inside makes the copy touch or cross itself \(the copies of "w\w", "w\w"\)\. Give a smaller distance\.$/);
    const beside = build({ ...RECT, c: [70, 20] }, { ...RECT_LINES, ci: [{ type: 'circle', center: 'c' }, 5] });
    expect(refusal(beside, { curve: 'ra', distance: 6 })).toBe('The offset of 6 mm to the outside makes the copy touch or cross "ci", which forms regions: the profile of the sketch would be invalid there. Give a smaller distance.');
    expect(offset(beside, { curve: 'ra', distance: 4 }).ids.curves).toHaveLength(4);
    const far = build({ r1: [999999990, 0], r2: [999999999, 0], r3: [999999999, 10], r4: [999999990, 10] }, RECT_LINES);
    expect(refusal(far, { curve: 'ra', distance: 5 })).toBe('the copy reaches out of the range ±1000000000');
  });

  it('a sketch in conflict; an invalid profile while a feature reads its regions, and not without one', () => {
    const doc = build(RECT, RECT_LINES);
    expect(refusal(doc, { curve: 'ra', distance: 1 }, { conflicting: ['k1', 'k2'] })).toBe('the sketch "S" is in conflict (k1, k2): its positions are not a solution to copy; resolve the conflict first');
    const crossed = build({ ...RECT, x1: [-5, 20], x2: [70, 20] }, { ...RECT_LINES, cross: line('x1', 'x2') });
    const invalid = { valid: false, invalidCurves: ['cross', 'ra', 'rb', 'rc', 'rd'] };
    expect(offset(crossed, { curve: 'ra', distance: 1 }, invalid).ids.curves).toHaveLength(4);
    const read = applyCommand(crossed, extrude('E', [['ra', 'rb', 'rc', 'rd']]));
    expect(refusal(read, { curve: 'ra', distance: 1 }, invalid)).toBe('the profile of the sketch "S" is invalid (the curves of its faulty parts: "cross", "ra", "rb", "rc", "rd"), so the features over it ("E") cannot be kept as they are: repair it first (the query sketchContacts says where)');
  });

  it('D79: where the outline stands in a partly invalid sketch, a copy that would spoil it is refused; where it is faulty, only its own crossing counts', () => {
    // two lines crossing far from the rectangle make a faulty part of their own
    const stray: Record<Id, [number, number]> = { x1: [100, 0], x2: [110, 10], x3: [100, 10], x4: [110, 0] };
    const doc = build({ ...RECT, ...stray, c: [70, 20] }, { ...RECT_LINES, s1: line('x1', 'x2'), s2: line('x3', 'x4'), ci: [{ type: 'circle', center: 'c' }, 5] });
    const partly = { valid: false, invalidCurves: ['s1', 's2'] };
    expect(refusal(doc, { curve: 'ra', distance: 6 }, partly)).toBe('The offset of 6 mm to the outside makes the copy touch or cross "ci", which forms regions: the profile of the sketch would be invalid there. Give a smaller distance.');
    expect(offset(doc, { curve: 'ra', distance: 4 }, partly).ids.curves).toHaveLength(4);
    // the rectangle itself faulty (a result before D79 has no list): the copy against its source alone
    expect(offset(doc, { curve: 'ra', distance: 6 }, { valid: false }).ids.curves).toHaveLength(4);
  });
});

describe('the features that read the region the copy lies in', () => {
  it('an inside copy of a plate: the feature over the plate gets the region of the copy', () => {
    const doc = applyCommand(build(RECT, RECT_LINES), extrude('E', [['ra', 'rb', 'rc', 'rd']]));
    const { doc: after, ids, commands } = offset(doc, { curve: 'ra', distance: 2, side: 'inside' });
    expect(ids.patched).toEqual(['E']);
    expect(commands[commands.length - 1]).toEqual({ type: 'updateFeature', id: 'E', patch: { profile: { regions: [{ outerLoop: ['ra', 'rb', 'rc', 'rd'] }, { outerLoop: [...ids.curves].sort() }] } } });
    expect(after.features.find((f) => f.id === 'E')).toMatchObject({ profile: { regions: [{ outerLoop: ['ra', 'rb', 'rc', 'rd'] }, { outerLoop: [...ids.curves].sort() }] } });
    // outside: the copy lies in no region
    expect(offset(doc, { curve: 'ra', distance: 2 }).ids.patched).toEqual([]);
  });

  it('the copy of a hole: inside, what reads the hole; outside, what reads the plate around it; never loop by loop', () => {
    const doc = [extrude('E', [['ra', 'rb', 'rc', 'rd']]), extrude('P', [['ci']])].reduce<Document>(applyCommand, build({ ...RECT, c: [30, 20] }, { ...RECT_LINES, ci: [{ type: 'circle', center: 'c' }, 5] }));
    expect(offset(doc, { curve: 'ci', distance: 1, side: 'inside' }).ids.patched).toEqual(['P']);
    expect(offset(doc, { curve: 'ci', distance: 1, side: 'outside' }).ids.patched).toEqual(['E']);
  });
});

describe('the chain builder shared with the wall', () => {
  it('names the outline in its texts', () => {
    const doc = build({ a: [0, 0], b: [0, 0] }, { z: line('a', 'b') });
    const sketch = sketchOf(doc);
    const world = sketchWorld(toolBase(sketch, resultOf(doc)));
    expect(chainOfCurves(world.curves, world.joins, world.geometry, ['z'], 'outline')).toMatchObject({ message: 'The curve "z" of the outline has no length.' });
    expect(chainOfCurves(world.curves, world.joins, world.geometry, ['z'], 'wall')).toMatchObject({ message: 'The curve "z" of the wall has no length.' });
  });
});
