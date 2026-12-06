// The tools for the AI over the real engine: the API description comes from the sources of the
// engine, queries on the model and the sketch return what the engine computed, and commands pass
// unchanged.
import { CONSTRAINTS, FEATURE_TYPE_INFO, GENERATORS, SKETCH_TOOLS, type Command, type Constraint, type Engine, type SolidKernel, createEngine, importMesh } from '@trymesh/engine';
import { createManifoldKernel } from '@trymesh/kernel-manifold';
import { createPlanegcsSolver } from '@trymesh/solver-planegcs';
import { describe, expect, it } from 'vitest';
import { apiDescription, apiIndex, apiSections, apiText, commandTypes, constraintCatalog, engineTypes, sketchToolCatalog } from '../src/api';
import { MUTATING, callTool, changesDocument, tools } from '../src/tools';
import { newEngine } from './kit';

const ok = (engine: Engine, name: string, args: Record<string, unknown> = {}): any => {
  const outcome = callTool(engine, name, args);
  if (!outcome.ok) throw new Error(outcome.error);
  return outcome.result;
};
const execute = (engine: Engine, command: Command) => ok(engine, 'execute', { command });
const sketch = (id: string): Command => ({ type: 'addFeature', feature: { id, name: id, suppressed: false, type: 'sketch', plane: { kind: 'base', plane: 'XY' }, points: {}, radii: {}, curves: {}, constraints: {}, external: {}, solved: { inputs: '', external: {} } } });
const constrain = (id: string, constraint: Constraint): Command => ({ type: 'addConstraint', sketch: 's', id, constraint });

// A freehand rectangle 40 × 30; `anchored` fixes it to the origin.
function rectangle(engine: Engine, anchored: boolean) {
  const corners: [string, number, number][] = [
    ['a', 0.4, -0.3],
    ['b', 39.2, 0.6],
    ['c', 40.7, 29.5],
    ['d', -0.6, 30.4],
  ];
  return execute(engine, {
    type: 'batch',
    commands: [
      sketch('s'),
      ...corners.map(([id, x, y]): Command => ({ type: 'addPoint', sketch: 's', id, x, y })),
      ...corners.map(([id], i): Command => ({ type: 'addCurve', sketch: 's', id: `${id}${corners[(i + 1) % 4][0]}`, curve: { type: 'line', a: id, b: corners[(i + 1) % 4][0] } })),
      constrain('h1', { type: 'horizontal', line: 'ab' }),
      constrain('v1', { type: 'vertical', line: 'bc' }),
      constrain('h2', { type: 'horizontal', line: 'cd' }),
      constrain('v2', { type: 'vertical', line: 'da' }),
      constrain('w', { type: 'horizontalDistance', a: 'a', b: 'b', value: 40, driving: true }),
      constrain('h', { type: 'verticalDistance', a: 'b', b: 'c', value: 30, driving: true }),
      ...(anchored ? [constrain('fix', { type: 'coincident', a: 'a', b: 'origin' })] : []),
    ],
  });
}

describe('the API description', () => {
  it('the catalog of constraints holds every constraint of the engine and the engine accepts every example', () => {
    const catalog = constraintCatalog();
    expect(catalog.map((entry) => entry.type).sort()).toEqual(Object.keys(CONSTRAINTS).sort());
    // A sketch with entities of all kinds; the example from the catalog is filled with real IDs and sent to the engine.
    const engine = newEngine();
    execute(engine, {
      type: 'batch',
      commands: [
        sketch('s'),
        ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((i): Command => ({ type: 'addPoint', sketch: 's', id: `p${i}`, x: 10 * i, y: 3 * i * (i % 2 ? 1 : -1) })),
        { type: 'addCurve', sketch: 's', id: 'l1', curve: { type: 'line', a: 'p1', b: 'p2' } },
        { type: 'addCurve', sketch: 's', id: 'l2', curve: { type: 'line', a: 'p3', b: 'p4' } },
        { type: 'addCurve', sketch: 's', id: 'k1', curve: { type: 'circle', center: 'p5' }, radius: 4 },
        { type: 'addCurve', sketch: 's', id: 'k2', curve: { type: 'circle', center: 'p6' }, radius: 6 },
      ],
    });
    const pick: Record<string, string[]> = { point: ['p7', 'p8', 'p9'], line: ['l1', 'l2'], circle: ['k1', 'k2'], arc: [] };
    for (const entry of catalog) {
      const used: Record<string, number> = {};
      const example = { ...entry.example };
      for (const operand of entry.operands) {
        // the first kind that still has an entity left; the engine does not take tangency of two lines, hence circles for it
        const kind = (entry.type === 'tangent' ? ['circle'] : operand.kinds).find((candidate) => (used[candidate] ?? 0) < pick[candidate].length) as string;
        example[operand.field] = pick[kind][used[kind] ?? 0];
        used[kind] = (used[kind] ?? 0) + 1;
      }
      const result = callTool(engine, 'preview', { command: { type: 'addConstraint', sketch: 's', id: `x-${entry.type}`, constraint: example } });
      expect(result, entry.type).toMatchObject({ ok: true, result: { ok: true } });
    }
  });

  it('the types are taken from the source of the engine: they hold the commands and the document, not the ports', () => {
    const types = engineTypes();
    expect(types).toContain('export type Command =');
    expect(types).toContain('export interface SketchFeature');
    expect(types).toContain('export interface SketchDiagnosis');
    expect(types).not.toContain('interface SolidKernel');
    expect(types).not.toContain('interface SketchSolver');
    // the mesh the kernel did not verify is the port's (D50); what the collisions report of it is not
    expect(types).not.toContain('ComputedMesh');
    expect(types).toContain('cleared?: Cleared[];');
    expect(types).toContain('export interface Cleared');
    // every type of constraint in the catalog is in the types too
    for (const type of Object.keys(CONSTRAINTS)) expect(types, type).toContain(`'${type}'`);
  });

  it('describe_api returns the conventions, the catalog and the types; the list of tools does not show internal tools', () => {
    // without arguments the index; the whole text is the sections one after another (D73)
    expect(ok(newEngine(), 'describe_api')).toBe(apiIndex());
    const description = apiText();
    expect(description).toBe(apiSections().map((entry) => ok(newEngine(), 'describe_api', { section: entry.key })).join('\n\n'));
    expect(description).toMatch(/^# Conventions\n- Lengths are in millimetres/);
    expect(description).toContain('export type Command =');
    for (const [type, spec] of Object.entries(CONSTRAINTS)) expect(description, type).toContain(`- ${type} (${spec.title}) {`);
    expect(description).toContain('- distance (Distance) { a: point, b: point; value: non-negative, mm }');
    // the feature types come from the registry of the engine
    for (const [type, info] of Object.entries(FEATURE_TYPE_INFO)) expect(description, type).toContain(`- ${type} (${info.title}): `);
    expect(description).toContain('updateFeature changes the fields: profile, extent, operation, targets.');
    expect(description).toMatch(/- sketch \(Sketch\): .* Its content is changed by its own commands, not by updateFeature\./);
    // D56: the two types of the boolean of bodies, their role and their error reach the AI from the registry and types.ts
    expect(description).toContain('export interface CombineFeature extends FeatureBase');
    expect(description).toContain('export interface SplitFeature extends FeatureBase');
    expect(description).toContain("role: 'splitFace'");
    expect(description).toContain('invalidClearance');
    expect(description).toMatch(/- combine \(Combine\): .*clearance/);
    expect(description).toContain('Finished bodies are combined by the feature type combine');
    // D58: the revolve, the axis of a line of a sketch, the sphere, the torus and the code invalidAxis
    expect(description).toContain("type: 'revolve';");
    expect(description).toContain("{ kind: 'sketchLine'; sketch: Id; line: Id }");
    expect(description).toContain("{ kind: 'sphere'; center: Vec3; radius: number }");
    expect(description).toContain("{ kind: 'torus'; center: Vec3; axis: Vec3; majorRadius: number; minorRadius: number }");
    expect(description).toContain("| 'invalidAxis'");
    expect(description).toContain('A turned part (a pulley, a knob, a cone, a ball, an O-ring groove, a countersink) is a feature of the type revolve');
    // D63: the chamfer and the fillet of edges, their roles and their two codes
    expect(description).toContain('export interface ChamferFeature extends FeatureBase');
    expect(description).toContain('export interface FilletFeature extends FeatureBase');
    expect(description).toContain("role: 'chamfer'; edge: number");
    expect(description).toContain("role: 'fillet'; edge: number");
    expect(description).toContain("| 'unsupportedEdge'");
    expect(description).toContain("| 'blendDoesNotFit'");
    expect(description).toMatch(/- fillet \(Fillet\): Rounds edges of one body/);
    expect(description).toContain('Edges are chamfered and rounded by the feature types chamfer and fillet');
    // D67: the run-outs past round faces and what is refused, in the conventions, the summaries and
    // the comments of types.ts
    expect(description).toContain('or run out past a round face it crosses at 10° or more (D67)');
    expect(description).toMatch(/Refused with the end face in the refs: a stop \(a convex edge into a wall, a concave edge past a rim/);
    expect(description).toMatch(/- chamfer \(Chamfer\):.*run out past a round face it crosses at 10° or more/);
    expect(description).toContain('// - Run-outs (D67): an edge may also end at a round face C');
    const listed = tools().filter((tool) => !tool.hidden).map((tool) => tool.name);
    expect(listed).toEqual(['describe_api', 'get_model', 'get_document', 'get_sketch', 'get_parameters', 'explain_constraint', 'get_body', 'check_interference', 'query', 'execute', 'preview', 'sketch_tool', 'new_document', 'undo', 'redo']);
    // the description of execute lists the constraints of the catalog
    const executeTool = tools().find((tool) => tool.name === 'execute')!;
    for (const type of Object.keys(CONSTRAINTS)) expect(executeTool.description).toContain(type);
  });
});

// D73: the description is too large for one answer, so describe_api answers with an index and
// a section, a command, a type, a query or a sketch tool on request.
describe('describe_api in sections (D73)', () => {
  // an answer of a tool well within what a client takes in one piece
  const LIMIT = 50_000;
  it('the index lists every section with its size; every section is within the limit and the sections make the whole text', () => {
    const index: string = ok(newEngine(), 'describe_api');
    expect(index.length).toBeLessThan(8_000);
    const sections = apiSections();
    expect(new Set(sections.map((entry) => entry.key)).size).toBe(sections.length);
    for (const entry of sections) {
      expect(entry.text.length, entry.key).toBeLessThan(LIMIT);
      expect(index).toContain(`- ${entry.key} (${entry.text.length}): ${entry.summary}`);
      // by key and by title, as the conventions name sections by their titles
      expect(ok(newEngine(), 'describe_api', { section: entry.key })).toBe(entry.text);
      expect(ok(newEngine(), 'describe_api', { section: entry.title })).toBe(entry.text);
    }
    // the types of every marker of types.ts are in a section of their own, but the ports
    expect(sections.filter((entry) => entry.key.startsWith('types-')).map((entry) => entry.key)).toEqual(['types-document', 'types-features', 'types-sketch', 'types-extrusion', 'types-revolve', 'types-placement', 'types-names', 'types-results', 'types-commands', 'types-queries', 'types-engine']);
    expect(apiText()).not.toContain('interface SolidKernel');
    expect(apiText()).toContain('The interfaces of the solver and of the geometric kernel are left out');
  });

  it('a command, a type, a query and a sketch tool by name; an unknown name lists the names there are', () => {
    const engine = newEngine();
    const add: string = ok(engine, 'describe_api', { command: 'addFeature' });
    expect(add).toContain("| { type: 'addFeature';");
    expect(add).toMatch(/Types it names \(describe_api \{ type \}\): .*Feature/);
    // a command of a group gets the comment that leads the group
    const material: string = ok(engine, 'describe_api', { command: 'setBodyMaterial' });
    expect(material).toContain('// - setBodyMaterial takes the row `material` of the catalog `materials`');
    expect(material).toContain("| { type: 'setBodyMaterial'; body: Id; material: string }");
    expect(material).not.toContain("type: 'removeBodyProperties'");
    // every command of the union is found
    for (const type of commandTypes()) expect(ok(engine, 'describe_api', { command: type }), type).toContain(`{ type: '${type}';`);
    expect(commandTypes()).toContain('batch');
    const extrude: string = ok(engine, 'describe_api', { type: 'ExtrudeFeature' });
    expect(extrude).toMatch(/^# The type ExtrudeFeature \(section types-extrusion\)/);
    expect(extrude).toContain('export interface ExtrudeFeature extends FeatureBase {');
    expect(extrude).toContain('Types it names: FeatureBase, ProfileSource, Extent, Id');
    // the comment above a declaration is part of it, the comment of the next one is not
    const joint: string = ok(engine, 'describe_api', { type: 'Joint' });
    expect(joint).toContain('// A joint moves its child link');
    expect(joint).not.toContain('export interface JointBase');
    expect(ok(engine, 'describe_api', { query: 'mass' })).toMatch(/^- mass \(/);
    expect(ok(engine, 'describe_api', { tool: 'rectangle' })).toMatch(/^- rectangle \(Rectangle\)/);
    expect(callTool(engine, 'describe_api', { command: 'addFeatur' })).toEqual({ ok: false, error: expect.stringMatching(/^there is no command "addFeatur"; the commands are: addFeature, removeFeature, /) });
    expect(callTool(engine, 'describe_api', { type: 'Nope' })).toEqual({ ok: false, error: expect.stringMatching(/^there is no declared type "Nope"; the types are: .*ExtrudeFeature/) });
    expect(callTool(engine, 'describe_api', { query: 'nope' })).toEqual({ ok: false, error: expect.stringMatching(/^there is no query "nope"; the queries are: .*mass/) });
    expect(callTool(engine, 'describe_api', { tool: 'nope' })).toEqual({ ok: false, error: expect.stringMatching(/^there is no sketch tool "nope"; the tools are: rectangle, /) });
    expect(callTool(engine, 'describe_api', { section: 'queries', query: 'mass' })).toEqual({ ok: false, error: 'give one of section, command, type, query, tool; given: section, query' });
  });
});

describe('a new feature with its defaults (D73)', () => {
  it('execute takes a sketch of id, type and plane and an extrusion without name and suppressed', () => {
    const engine = newEngine();
    const made = ok(engine, 'execute', { command: { type: 'addFeature', feature: { id: 's', type: 'sketch', plane: { kind: 'base', plane: 'XY' } } } });
    expect(made).toMatchObject({ ok: true, problems: [], sketches: [{ id: 's' }] });
    ok(engine, 'sketch_tool', { sketch: 's', tool: 'rectangle', input: { first: { at: [0, 0] }, opposite: { at: [10, 5] } } });
    const lines = ok(engine, 'get_sketch', { sketch: 's' }).curves.map((c: { id: string }) => c.id);
    expect(ok(engine, 'execute', { command: { type: 'addFeature', feature: { id: 'E', type: 'extrude', profile: { type: 'regions', sketch: 's', regions: [{ outerLoop: lines }] }, extent: { type: 'distance', start: 0, distance: 2 }, operation: 'new' } } })).toMatchObject({ ok: true, bodies: ['E'], problems: [] });
    expect(ok(engine, 'get_document', { feature: 'E' })).toMatchObject({ id: 'E', name: 'E', suppressed: false });
    expect(ok(engine, 'describe_api', { section: 'conventions' })).toContain('a new sketch needs only `id`, `type` and `plane`');
  });
});

describe('sketch tools', () => {
  const hexagon = { center: { at: [0, 0], snap: { kind: 'point', id: 'origin' } }, vertex: { at: [3.1, 0.4] }, sides: 6, sizeKind: 'acrossFlats', size: 5.5 };

  it('the description lists every tool of the engine with its inputs and IDs, and every example is accepted', () => {
    const catalog = sketchToolCatalog();
    expect(catalog.map((entry) => entry.tool)).toEqual(Object.keys(SKETCH_TOOLS));
    const text = apiText();
    expect(text).toContain('# Sketch tools');
    for (const entry of catalog) {
      const spec = SKETCH_TOOLS[entry.tool as keyof typeof SKETCH_TOOLS];
      expect(entry.inputs.map((input) => input.name)).toEqual(Object.keys(spec.inputs));
      expect(entry.ids.map((id) => id.name)).toEqual(Object.keys(spec.ids));
      expect(text).toContain(`- ${entry.tool} (${spec.title}): ${spec.summary}`);
      expect(text).toContain(`  example of input: ${JSON.stringify(entry.example)}`);
      const engine = newEngine();
      execute(engine, sketch('s'));
      // the fillet needs a corner: its example names the corner the example of the rectangle leaves
      if (entry.tool === 'fillet') ok(engine, 'sketch_tool', { sketch: 's', tool: 'rectangle', input: catalog[0].example });
      // the offset (D81) copies the outline of the rectangle of the example, by its first line
      if (entry.tool === 'offset') ok(engine, 'sketch_tool', { sketch: 's', tool: 'rectangle', input: catalog[0].example });
      // trim, extend and split (D65) need a rectangle and a line across its right side
      if (entry.tool === 'trim' || entry.tool === 'extend' || entry.tool === 'split') {
        ok(engine, 'sketch_tool', { sketch: 's', tool: 'rectangle', input: catalog[0].example });
        execute(engine, {
          type: 'batch',
          commands: [
            { type: 'addPoint', sketch: 's', id: 'xa', x: 20, y: 15 },
            { type: 'addPoint', sketch: 's', id: 'xb', x: 60, y: 15 },
            { type: 'addCurve', sketch: 's', id: 'x', curve: { type: 'line', a: 'xa', b: 'xb' } },
          ],
        });
      }
      // projectSketch (D69) needs an earlier sketch `base` with the rectangle of the example
      if (entry.tool === 'projectSketch') {
        execute(engine, { ...(sketch('base') as Extract<Command, { type: 'addFeature' }>), index: 0 });
        ok(engine, 'sketch_tool', { sketch: 'base', tool: 'rectangle', input: catalog[0].example });
      }
      const made = ok(engine, 'sketch_tool', { sketch: 's', tool: entry.tool, input: entry.example });
      expect(made, entry.tool).toMatchObject({ ok: true, problems: [] });
      // the own outline of projectSketch is held: one region and no freedom (the answer lists `base` too)
      if (entry.tool === 'projectSketch') expect(made.sketches.find((s: { id: string }) => s.id === 's'), entry.tool).toMatchObject({ solved: true, profileValid: true, regions: 1, degreesOfFreedom: 0 });
      else expect(made.sketches, entry.tool).toMatchObject([{ id: 's', solved: true }]);
      // the cuts leave a valid profile (trim and extend with `repair: 'on'`): one region, two after the extend
      if (entry.tool === 'trim' || entry.tool === 'extend' || entry.tool === 'split') expect(made.sketches, entry.tool).toMatchObject([{ profileValid: true, regions: entry.tool === 'extend' ? 2 : 1 }]);
      // the copy of the offset is held with no freedom of its own: the ring and the inside are two regions
      if (entry.tool === 'offset') expect(made.sketches, entry.tool).toMatchObject([{ profileValid: true, regions: 2, degreesOfFreedom: 0 }]);
      // the IDs the description promises are the IDs the tool returns (a list that only an input makes, only with that input)
      const madeBy: Record<string, Record<string, string>> = { polygon: { size: 'size' }, rectangle: { center: 'center', diagonal: 'center', width: 'width', height: 'height' }, fillet: { corners: 'corners' } };
      const only = (name: string): boolean => !(name in (madeBy[entry.tool] ?? {})) || madeBy[entry.tool][name] in entry.example;
      expect(Object.keys(made.ids).sort()).toEqual(Object.keys(spec.ids).filter(only).sort());
    }
    const polygon = catalog.find((entry) => entry.tool === 'polygon')!;
    expect(polygon.inputs).toEqual([
      { name: 'center', description: 'anchor `{ at: [x, y], snap? }`', required: true },
      { name: 'vertex', description: 'anchor `{ at: [x, y], snap? }`', required: true },
      { name: 'sides', description: 'a number, an integer, in the interval [3, 64]', required: true },
      { name: 'sizeKind', description: 'one of "circumscribed", "acrossFlats"', required: false },
      { name: 'size', description: 'a number, positive, mm, or an expression', required: false },
    ]);
    expect(text).toContain('  - size (optional): a number, positive, mm, or an expression');
    expect(catalog.find((entry) => entry.tool === 'fillet')!.inputs).toEqual([
      { name: 'corner', description: 'the ID of a point of the sketch (an own point or `origin`)', required: false },
      { name: 'corners', description: 'a list of IDs of points of the sketch (own points or `origin`), none twice', required: false },
      { name: 'radius', description: 'a number, positive, mm, or an expression', required: true },
    ]);
    expect(text).toContain('  exactly one of: corner, corners');
    expect(text).toContain('  exactly one of: first, center');
    // the two input kinds of trim, extend and split (D65)
    expect(catalog.find((entry) => entry.tool === 'trim')!.inputs).toEqual([
      { name: 'at', description: 'a place `[x, y]` in the sketch (coordinates; nothing snaps to it)', required: true },
      { name: 'curve', description: 'the ID of a curve of the sketch (an own curve)', required: false },
      { name: 'with', description: 'the ID of a curve of the sketch (an own curve, or reference geometry: a projected edge, an axis `origin/x` or `origin/y`)', required: false },
      { name: 'repair', description: 'one of "on", "off"', required: false },
    ]);
    expect(text).toContain('A tool may also change what is drawn: the fillet re-points two lines (setCurvePoint)');
    // D81: the index names the offset, and so do the texts of the profile offset and of the wall
    expect(apiIndex()).toContain('The tools of sketch_tool that draw (rectangle, polygon, fillet, offset, projectSketch)');
    expect(text).toContain('the offset draws a copy of a closed outline held at a distance from it and adds the region of the copy to every feature that reads the region the copy lies in');
    expect(text).toContain('This field is the robust way to a wall, a cavity or a clearance from one outline: use it whenever the second loop is not needed in the sketch itself. The sketch tool `offset` is for the case that needs it there');
    expect(text).toContain('is drawn with the sketch tool `offset` and extruded as the region `{ outerLoop: ids.ring }`');
    const tool = tools().find((candidate) => candidate.name === 'sketch_tool')!;
    expect((tool.inputSchema as any).properties.tool.enum).toEqual(Object.keys(SKETCH_TOOLS));
  });

  it('a hexagon: the returned IDs are usable in the next commands and one undo takes the shape back', () => {
    const engine = newEngine();
    execute(engine, sketch('s'));
    const empty = engine.save();
    const made = ok(engine, 'sketch_tool', { sketch: 's', tool: 'polygon', input: hexagon });
    expect(made.ids).toEqual({
      center: ['origin'],
      circle: ['c1'],
      points: ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'],
      lines: ['c2', 'c3', 'c4', 'c5', 'c6', 'c7'],
      constraints: ['k1', 'k2', 'k3', 'k4', 'k5', 'k6', 'k7', 'k8', 'k9', 'k10', 'k11'],
      size: ['k12'],
    });
    // centred on the origin and with a size: only the rotation is left
    expect(made).toMatchObject({ ok: true, problems: [], sketches: [{ id: 's', solved: true, degreesOfFreedom: 1, profileValid: true, regions: 1 }] });
    const turned = execute(engine, constrain('flat', { type: 'horizontal', line: made.ids.lines[1] }));
    expect(turned.sketches[0]).toMatchObject({ degreesOfFreedom: 0 });
    const detail = ok(engine, 'get_sketch', { sketch: 's' });
    // a regular hexagon 5.5 across flats: area = (√3 / 2) · s²
    expect(detail.regions).toEqual([{ ref: { outerLoop: expect.arrayContaining(made.ids.lines) }, area: expect.closeTo((Math.sqrt(3) / 2) * 5.5 ** 2, 4), holes: 0 }]);
    expect(detail.constraints.find((c: { id: string }) => c.id === made.ids.size[0])).toMatchObject({ type: 'distancePointLine', point: 'p1', line: 'c5', value: 5.5, driving: true });
    // the size is an ordinary dimension
    execute(engine, { type: 'setConstraintValue', sketch: 's', id: made.ids.size[0], value: 8 });
    expect(ok(engine, 'get_sketch', { sketch: 's' }).regions[0].area).toBeCloseTo((Math.sqrt(3) / 2) * 64, 4);
    ok(engine, 'undo');
    ok(engine, 'undo');
    ok(engine, 'undo');
    expect(engine.save()).toBe(empty);
  });

  it('a fillet (D52): the answer carries patched, moved and shortened and the problems after the batch; setCurvePoint through execute', () => {
    const engine = newEngine();
    rectangle(engine, true);
    execute(engine, { type: 'addFeature', feature: { id: 'E', name: 'E', suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: 's', regions: [{ outerLoop: ['ab', 'bc', 'cd', 'da'] }] }, extent: { type: 'distance', start: 0, distance: 5 }, operation: 'new' } });
    // a sketch on the side face of `cd`, which starts at the corner `c`, and a projection of the edge of `bc` with the top
    const top = { feature: 'E', role: 'endCap' };
    execute(engine, { type: 'addFeature', feature: { id: 'side', name: 'side', suppressed: false, type: 'sketch', plane: { kind: 'face', body: 'E', face: { feature: 'E', role: 'side', curve: 'cd' } }, points: {}, radii: {}, curves: {}, constraints: {}, external: {}, solved: { inputs: '', external: {} } } });
    execute(engine, { type: 'batch', commands: [{ type: 'addFeature', feature: { id: 'onTop', name: 'onTop', suppressed: false, type: 'sketch', plane: { kind: 'face', body: 'E', face: top }, points: {}, radii: {}, curves: {}, constraints: {}, external: {}, solved: { inputs: '', external: {} } } as never }, { type: 'addExternal', sketch: 'onTop', id: 'x', ref: { type: 'edge', body: 'E', edge: { a: top, b: { feature: 'E', role: 'side', curve: 'bc' } }, kind: 'line' } as never }] });
    const before = engine.save();
    const previewed = ok(engine, 'sketch_tool', { sketch: 's', tool: 'fillet', input: { corner: 'c', radius: 4 }, preview: true });
    expect(previewed).toMatchObject({ ok: true, problems: [], ids: { lines: ['bc', 'cd'], patched: ['E'], moved: ['side'], shortened: ['onTop'] } });
    expect(engine.save()).toBe(before);
    const made = ok(engine, 'sketch_tool', { sketch: 's', tool: 'fillet', input: { corner: 'c', radius: 4 } });
    expect(made.ids).toEqual(previewed.ids);
    expect(made).toMatchObject({ ok: true, problems: [] });
    expect(ok(engine, 'get_sketch', { sketch: 's' }).regions[0].ref.outerLoop).toContain(made.ids.arc[0]);
    // the radius is an ordinary dimension
    expect(execute(engine, { type: 'setConstraintValue', sketch: 's', id: made.ids.radius[0], value: 6 })).toMatchObject({ ok: true, problems: [] });
    // a refusal says why, and the corner that was filleted is no corner any more
    expect(() => ok(engine, 'sketch_tool', { sketch: 's', tool: 'fillet', input: { corner: 'c', radius: 4 } })).toThrow(/^fillet: "c" is not the common end of exactly two lines/);
    expect(() => ok(engine, 'sketch_tool', { sketch: 's', tool: 'fillet', input: { corner: { at: [0, 0] }, radius: 4 } })).toThrow(/corner: the ID of a point of the sketch is expected/);
    // the bare command
    execute(engine, { type: 'addPoint', sketch: 's', id: 'n', x: 10, y: -5 });
    expect(execute(engine, { type: 'setCurvePoint', sketch: 's', id: 'ab', point: 'a', to: 'n' })).toMatchObject({ ok: true });
    expect(() => execute(engine, { type: 'setCurvePoint', sketch: 's', id: 'ab', point: 'center', to: 'n' })).toThrow(/a line has the points a, b/);
  });

  it('the generated IDs avoid every ID of the document; a prefix names them', () => {
    const engine = newEngine();
    // `p1` is a point of another sketch, `c1` a feature, `k2` a constraint
    execute(engine, {
      type: 'batch',
      commands: [
        sketch('c1'),
        { type: 'addPoint', sketch: 'c1', id: 'p1', x: 1, y: 1 },
        { type: 'addPoint', sketch: 'c1', id: 'q', x: 5, y: 1 },
        { type: 'addConstraint', sketch: 'c1', id: 'k2', constraint: { type: 'horizontalDistance', a: 'p1', b: 'q', value: 4, driving: true } },
        sketch('s'),
      ],
    });
    const first = ok(engine, 'sketch_tool', { sketch: 's', tool: 'rectangle', input: { first: { at: [0, 0] }, opposite: { at: [40, 30] } } });
    expect(first.ids).toEqual({ points: ['p2', 'p3', 'p4', 'p5'], lines: ['c2', 'c3', 'c4', 'c5'], constraints: ['k1', 'k3', 'k4', 'k5'] });
    const second = ok(engine, 'sketch_tool', { sketch: 's', tool: 'rectangle', prefix: 'slot_', input: { first: { at: [5, 5] }, opposite: { at: [9, 8] } } });
    expect(second.ids).toEqual({ points: ['slot_p1', 'slot_p2', 'slot_p3', 'slot_p4'], lines: ['slot_c1', 'slot_c2', 'slot_c3', 'slot_c4'], constraints: ['slot_k1', 'slot_k2', 'slot_k3', 'slot_k4'] });
    // the same prefix again goes on counting
    const third = ok(engine, 'sketch_tool', { sketch: 's', tool: 'rectangle', prefix: 'slot_', input: { first: { at: [15, 5] }, opposite: { at: [19, 8] } } });
    expect(third.ids.points).toEqual(['slot_p5', 'slot_p6', 'slot_p7', 'slot_p8']);
    expect(third).toMatchObject({ ok: true, problems: [], sketches: [{ id: 'c1' }, { id: 's', solved: true, regions: 3 }] });
  });

  it('snapping uses the solved sketch: a corner on the end of a projected edge', () => {
    const engine = newEngine();
    rectangle(engine, true);
    const region = ok(engine, 'get_sketch', { sketch: 's' }).regions[0].ref;
    execute(engine, { type: 'addFeature', feature: { id: 'e', name: 'e', suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: 's', regions: [region] }, extent: { type: 'distance', start: 0, distance: 10 }, operation: 'new' } });
    execute(engine, { type: 'addFeature', feature: { ...(sketch('top') as Extract<Command, { type: 'addFeature' }>).feature, plane: { kind: 'face', body: 'e', face: { feature: 'e', role: 'endCap' } } } as never });
    execute(engine, { type: 'addExternal', sketch: 'top', id: 'x', ref: { type: 'edge', body: 'e', edge: { a: { feature: 'e', role: 'endCap' }, b: { feature: 'e', role: 'side', curve: 'bc' } }, kind: 'line' } });
    const corner = ok(engine, 'get_sketch', { sketch: 'top' }).external[0].at[0];
    const made = ok(engine, 'sketch_tool', { sketch: 'top', tool: 'rectangle', input: { first: { at: [99, 99], snap: { kind: 'point', id: 'x/a' } }, opposite: { at: [20, 15] } } });
    expect(made).toMatchObject({ ok: true, problems: [] });
    const detail = ok(engine, 'get_sketch', { sketch: 'top' });
    const first = detail.points.find((point: { id: string }) => point.id === made.ids.points[0]);
    expect(first.at).toEqual([expect.closeTo(corner[0], 6), expect.closeTo(corner[1], 6)]);
    expect(detail.constraints.find((c: { id: string }) => c.id === made.ids.constraints[0])).toMatchObject({ type: 'coincident', a: made.ids.points[0], b: 'x/a' });
  });

  it('a call that cannot be drawn says why and leaves the document as it was', () => {
    const engine = newEngine();
    execute(engine, sketch('s'));
    const before = engine.save();
    const error = (args: Record<string, unknown>) => {
      const outcome = callTool(engine, 'sketch_tool', args);
      expect(outcome.ok, JSON.stringify(args)).toBe(false);
      return outcome.ok ? '' : outcome.error;
    };
    expect(error({ tool: 'polygon', input: hexagon })).toMatch(/argument "sketch"/);
    expect(error({ sketch: 'nope', tool: 'polygon', input: hexagon })).toBe('the document has no sketch "nope"');
    expect(error({ sketch: '', tool: 'polygon', input: hexagon })).toBe('argument "sketch": a text that is not empty is expected');
    // what an anchor and a size may be
    expect(error({ sketch: 's', tool: 'polygon', input: { ...hexagon, center: { at: [0, 0], snap: { kind: 'point', id: 'origin', extra: 1 } } } })).toMatch(/center: `snap` must be/);
    expect(error({ sketch: 's', tool: 'polygon', input: { ...hexagon, center: { snap: { kind: 'point', id: 'origin' } } } })).toMatch(/center: `at` must be two finite numbers/);
    expect(error({ sketch: 's', tool: 'polygon', input: { ...hexagon, vertex: { at: [1e9 + 1, 0] } } })).toMatch(/vertex: `at` is out of the range ±1000000000/);
    expect(error({ sketch: 's', tool: 'polygon', input: { ...hexagon, size: 1e-9 } })).toBe('polygon: the polygon is too small: its sides would have no length');
    expect(error({ sketch: 's', tool: 'polygon', input: { center: { at: [0, 0] }, vertex: { at: [2e-6, 0] }, sides: 64 } })).toMatch(/too small/);
    expect(error({ sketch: 's', tool: 'polygon', input: { center: { at: [9e8, 9e8] }, vertex: { at: [-1e9, -1e9] }, sides: 6 } })).toMatch(/reaches out of the range/);
    // each of the four sides of the range by itself
    for (const [x, y] of [[999999999, 0], [-999999999, 0], [0, 999999999], [0, -999999999]]) {
      expect(error({ sketch: 's', tool: 'polygon', input: { center: { at: [x, y] }, vertex: { at: [x * (1 - 1e-9), y * (1 - 1e-9)] }, sides: 6, size: 10 } }), `${x} ${y}`).toMatch(/reaches out of the range/);
    }
    expect(error({ sketch: 's', input: hexagon })).toMatch(/argument "tool"/);
    expect(error({ sketch: 's', tool: 'star', input: hexagon })).toBe('star: unknown sketch tool "star"; the tools are rectangle, polygon, fillet, offset, trim, extend, split, projectSketch');
    expect(error({ sketch: 's', tool: 'toString', input: hexagon })).toMatch(/unknown sketch tool "toString"/);
    expect(error({ sketch: 's', tool: 'polygon' })).toMatch(/argument "input": an object/);
    expect(error({ sketch: 's', tool: 'polygon', input: [hexagon] })).toMatch(/argument "input"/);
    expect(error({ sketch: 's', tool: 'polygon', input: { ...hexagon, sides: 2 } })).toMatch(/^polygon: sides: the value 2 is not/);
    expect(error({ sketch: 's', tool: 'polygon', input: { ...hexagon, sides: 5 } })).toMatch(/even number of sides/);
    expect(error({ sketch: 's', tool: 'polygon', input: { ...hexagon, radius: 3 } })).toMatch(/Regular polygon has no input "radius"/);
    expect(error({ sketch: 's', tool: 'rectangle', input: { first: { at: [1, 1] }, opposite: { at: [1, 5] } } })).toMatch(/^rectangle: .*must differ/);
    expect(error({ sketch: 's', tool: 'polygon', input: { ...hexagon, vertex: { at: [3, 0], snap: { kind: 'point', id: 'nowhere' } } } })).toMatch(/nowhere/);
    expect(error({ sketch: 's', tool: 'polygon', input: hexagon, prefix: 'a/b' })).toMatch(/argument "prefix"/);
    expect(error({ sketch: 's', tool: 'polygon', input: hexagon, prefix: 5 })).toMatch(/argument "prefix": a string is expected/);
    expect(error({ sketch: 's', tool: 'polygon', input: hexagon, preview: 'yes' })).toMatch(/argument "preview": true or false is expected/);
    expect(error({ sketch: 's', tool: 'polygon', input: hexagon, dryRun: true })).toMatch(/unknown argument "dryRun"/);
    // a preview computes the shape and writes nothing; the same IDs come back when it is then written
    const previewed = ok(engine, 'sketch_tool', { sketch: 's', tool: 'polygon', input: hexagon, preview: true });
    expect(previewed).toMatchObject({ ok: true, ids: { points: ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'] }, sketches: [{ id: 's', solved: true, degreesOfFreedom: 1, regions: 1 }] });
    // an expression the document cannot evaluate is refused by the tool, as by the rectangle (C22 of
    // the reviews of 2026-11-30); before, the engine refused the whole batch
    expect(error({ sketch: 's', tool: 'polygon', input: { ...hexagon, size: 'nut * 2' } })).toMatch(/^polygon: size: unknown name "nut"/);
    expect(engine.save()).toBe(before);
    expect(engine.getState().canUndo).toBe(true); // only the sketch itself
    ok(engine, 'undo');
    expect(engine.getState().canUndo).toBe(false);
  });

  it('an ID that a feature still refers to is not handed out again, though its entity is gone', () => {
    const engine = newEngine();
    execute(engine, sketch('s'));
    const first = ok(engine, 'sketch_tool', { sketch: 's', tool: 'rectangle', prefix: '', input: { first: { at: [0, 0] }, opposite: { at: [40, 30] } } });
    expect(first.ids.lines).toEqual(['c1', 'c2', 'c3', 'c4']); // an empty prefix is the default
    execute(engine, { type: 'addFeature', feature: { id: 'e', name: 'e', suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: 's', regions: [{ outerLoop: first.ids.lines }] }, extent: { type: 'distance', start: 0, distance: 10 }, operation: 'new' } });
    expect(ok(engine, 'get_model').bodies[0].volume).toBeCloseTo(12000, 2);
    // the rectangle is removed; the extrusion keeps the names of its lines and is in error
    execute(engine, { type: 'batch', commands: [...first.ids.lines, ...first.ids.points].map((id: string): Command => ({ type: 'removeEntity', sketch: 's', id })) });
    expect(ok(engine, 'get_model').bodies).toEqual([]);
    // a new rectangle elsewhere must not become the profile of that extrusion
    const second = ok(engine, 'sketch_tool', { sketch: 's', tool: 'rectangle', input: { first: { at: [100, 100] }, opposite: { at: [105, 103] } } });
    expect(second.ids.lines).toEqual(['c5', 'c6', 'c7', 'c8']);
    expect(second.ids.points).toEqual(['p1', 'p2', 'p3', 'p4']); // nothing refers to the removed points, their IDs are free
    expect(second.problems).toEqual([expect.objectContaining({ id: 'e' })]);
    expect(ok(engine, 'get_model').bodies).toEqual([]);
  });

  it('a size given as an expression is drawn at its value', () => {
    const engine = newEngine();
    execute(engine, { type: 'batch', commands: [{ type: 'setParameter', name: 'nut', expr: '5.5' }, sketch('s')] });
    // the vertex is clicked eight times too far out: the drawn size comes from the parameter
    const made = ok(engine, 'sketch_tool', { sketch: 's', tool: 'polygon', input: { center: { at: [0, 0], snap: { kind: 'point', id: 'origin' } }, vertex: { at: [25, 1] }, sides: 12, sizeKind: 'acrossFlats', size: 'nut' } });
    expect(made).toMatchObject({ ok: true, problems: [], sketches: [{ id: 's', solved: true, degreesOfFreedom: 1, profileValid: true, regions: 1 }] });
    const detail = ok(engine, 'get_sketch', { sketch: 's' });
    // a regular dodecagon 5.5 across flats: area = 3 · s² · tan(15°)
    expect(detail.regions[0].area).toBeCloseTo(3 * 5.5 ** 2 * Math.tan(Math.PI / 12), 4);
    expect(detail.constraints.find((c: { id: string }) => c.id === made.ids.size[0])).toMatchObject({ value: 5.5, expressions: { value: 'nut' } });
    // the tool knows the value of the expression: it refuses a size too small to draw by itself
    const tiny = callTool(engine, 'sketch_tool', { sketch: 's', tool: 'polygon', prefix: 't', input: { center: { at: [50, 0] }, vertex: { at: [52, 0] }, sides: 6, size: 'nut * 1e-9' } });
    expect(tiny).toEqual({ ok: false, error: 'polygon: the polygon is too small: its sides would have no length' });
  });

  it('changesDocument: only a call that would be written counts', () => {
    const engine = newEngine();
    expect(changesDocument(engine, 'undo', {})).toBe(false);
    expect(changesDocument(engine, 'execute', { command: sketch('s') })).toBe(true);
    expect(changesDocument(engine, 'sketch_tool', { sketch: 's', tool: 'polygon', input: hexagon })).toBe(false); // no such sketch yet
    execute(engine, sketch('s'));
    expect(changesDocument(engine, 'undo', {})).toBe(true);
    expect(changesDocument(engine, 'redo', {})).toBe(false);
    expect(changesDocument(engine, 'execute', { command: sketch('s') })).toBe(false);
    expect(changesDocument(engine, 'execute', {})).toBe(false);
    const before = engine.save();
    expect(changesDocument(engine, 'sketch_tool', { sketch: 's', tool: 'polygon', input: hexagon })).toBe(true);
    expect(changesDocument(engine, 'sketch_tool', { sketch: 's', tool: 'polygon', input: hexagon, preview: true })).toBe(false);
    expect(changesDocument(engine, 'sketch_tool', { sketch: 's', tool: 'polygon', input: { ...hexagon, sides: 1 } })).toBe(false);
    expect(changesDocument(engine, 'sketch_tool', { sketch: 's', tool: 'polygon', input: { ...hexagon, size: 'nut' } })).toBe(false);
    expect(changesDocument(engine, '_load', {})).toBe(true);
    expect(changesDocument(engine, 'get_model', {})).toBe(false);
    // accepted, and nothing to write; refused before it runs
    expect(changesDocument(engine, 'execute', { command: { type: 'batch', commands: [] } })).toBe(false);
    expect(changesDocument(engine, 'execute', { command: sketch('other'), extra: 1 })).toBe(false);
    expect(changesDocument(engine, 'sketch_tool', { sketch: 's', tool: 'polygon', input: hexagon, dryRun: true })).toBe(false);
    expect(changesDocument(engine, 'undo', { steps: 2 })).toBe(false);
    expect(MUTATING).toEqual(['execute', 'sketch_tool', 'undo', 'redo', 'new_document', '_load', '_outline']);
    expect(engine.save()).toBe(before);
  });

  it('changesDocument answers as the call then does: a drag changes, a command that leaves the content does not', () => {
    const engine = newEngine();
    execute(engine, sketch('s'));
    execute(engine, { type: 'addPoint', sketch: 's', id: 'q', x: 1, y: 2 });
    const would = (command: Command): boolean => changesDocument(engine, 'execute', { command });
    // what the call does: whether the saved document is another one afterwards
    const does = (command: Command): boolean => {
      const before = engine.save();
      expect(engine.execute(command).ok).toBe(true);
      return engine.save() !== before;
    };
    // a drag moves the point through the solver, which a preview does not write into the document
    const drag: Command = { type: 'dragPoint', sketch: 's', point: 'q', x: 50, y: 60 };
    expect(would(drag)).toBe(true);
    expect(does(drag)).toBe(true);
    // accepted commands that leave the content as it is
    const name = engine.getState().document.features[0].name;
    for (const same of [
      { type: 'renameFeature', id: 's', name },
      { type: 'setSuppressed', id: 's', suppressed: false },
      { type: 'batch', commands: [{ type: 'addPoint', sketch: 's', id: 'gone', x: 0, y: 0 }, { type: 'removeEntity', sketch: 's', id: 'gone' }] },
    ] as Command[]) {
      expect(would(same), JSON.stringify(same)).toBe(false);
      expect(does(same), JSON.stringify(same)).toBe(false);
    }
    expect(would({ type: 'renameFeature', id: 's', name: 'another' })).toBe(true);
  });
});

describe('queries on a sketch', () => {
  it('get_sketch of an unanchored rectangle says what is free and how to fully constrain the sketch', () => {
    const engine = newEngine();
    expect(rectangle(engine, false)).toMatchObject({ ok: true, problems: [], sketches: [{ id: 's', degreesOfFreedom: 2, profileValid: true, regions: 1 }] });
    const detail = ok(engine, 'get_sketch', { sketch: 's' });
    expect(detail.status).toBe('ok');
    expect(detail.diagnosis).toMatchObject({ status: 'solved', degreesOfFreedom: 2, redundant: [], removable: [] });
    expect(detail.points).toEqual(['a', 'b', 'c', 'd'].map((id) => ({ id, at: [expect.any(Number), expect.any(Number)], freedom: 2 })));
    expect(detail.curves[0]).toEqual({ id: 'ab', type: 'line', a: 'a', b: 'b' });
    expect(detail.constraints.find((c: { id: string }) => c.id === 'w')).toEqual({ id: 'w', label: 'Horizontal distance (a, b)', type: 'horizontalDistance', a: 'a', b: 'b', value: 40, driving: true });
    expect(detail.regions).toEqual([{ ref: { outerLoop: ['ab', 'bc', 'cd', 'da'] }, area: expect.closeTo(1200, 4), holes: 0 }]);
    expect(detail.advice.join(' ')).toMatch(/2 degrees of freedom/);
    expect(detail.advice.join(' ')).toMatch(/position of one of the points a, b, c, d is set \(for example by a horizontal and a vertical dimension from the origin\)/);
  });

  it('the advice at one degree of freedom does not suggest a coincidence that would end in a conflict', () => {
    const engine = newEngine();
    rectangle(engine, true);
    execute(engine, { type: 'removeConstraint', sketch: 's', id: 'h' });
    const detail = ok(engine, 'get_sketch', { sketch: 's' });
    expect(detail.diagnosis.degreesOfFreedom).toBe(1);
    const advice = detail.advice.join(' ');
    expect(advice).toMatch(/1 degree of freedom/);
    expect(advice).toMatch(/position of one of the points c, d is set \(by one dimension or constraint/);
    expect(advice).not.toMatch(/\bcoincident\b/);
    // a coincidence with the origin really is a conflict, one dimension fully constrains the sketch
    expect(ok(engine, 'preview', { command: constrain('bad', { type: 'coincident', a: 'c', b: 'origin' }) }).sketches[0]).toMatchObject({ solved: false });
    expect(execute(engine, constrain('fixed', { type: 'verticalDistance', a: 'origin', b: 'c', value: 30, driving: true })).sketches[0]).toEqual({ id: 's', solved: true, degreesOfFreedom: 0, profileValid: true, regions: 1 });
  });

  it('the number of degrees of freedom is inflected', () => {
    const engine = newEngine();
    execute(engine, { type: 'batch', commands: [sketch('s'), { type: 'addPoint', sketch: 's', id: 'p', x: 1, y: 1 }, { type: 'addPoint', sketch: 's', id: 'q', x: 5, y: 1 }, { type: 'addPoint', sketch: 's', id: 'r', x: 9, y: 4 }] });
    expect(ok(engine, 'get_sketch', { sketch: 's' }).advice[0]).toMatch(/^The sketch has 6 degrees of freedom/);
  });

  it('once anchored the sketch is fully constrained; a surplus constraint is marked and explain_constraint explains it', () => {
    const engine = newEngine();
    rectangle(engine, true);
    expect(ok(engine, 'get_sketch', { sketch: 's' }).advice).toEqual(['The sketch is fully constrained.']);
    execute(engine, constrain('par', { type: 'parallel', a: 'ab', b: 'cd' }));
    const detail = ok(engine, 'get_sketch', { sketch: 's' });
    expect(detail.constraints.find((c: { id: string }) => c.id === 'par')).toMatchObject({ surplus: true, label: 'Parallel (ab, cd)' });
    expect(detail.advice.join(' ')).toMatch(/Surplus constraints: par\./);
    expect(ok(engine, 'explain_constraint', { sketch: 's', constraint: 'par' })).toEqual({
      constraint: { id: 'par', label: 'Parallel (ab, cd)' },
      redundant: true,
      impliedBy: [
        { id: 'h1', label: 'Horizontal (ab)', removableInstead: true },
        { id: 'h2', label: 'Horizontal (cd)', removableInstead: true },
      ],
      note: 'The constraint itself or any of the constraints in impliedBy can be removed; the geometry does not change.',
    });
    expect(ok(engine, 'explain_constraint', { sketch: 's', constraint: 'w' })).toMatchObject({ redundant: false, impliedBy: [] });
  });

  it('a fixed point and equal radii: coordinates as fields with expressions, explained when a dimension repeats them', () => {
    const engine = newEngine();
    execute(engine, { type: 'setParameter', name: 'margin', expr: '6' });
    execute(engine, {
      type: 'batch',
      commands: [
        sketch('s'),
        { type: 'addPoint', sketch: 's', id: 'c1', x: 5, y: 5 },
        { type: 'addPoint', sketch: 's', id: 'c2', x: 30, y: 4 },
        { type: 'addCurve', sketch: 's', id: 'q1', curve: { type: 'circle', center: 'c1' }, radius: 2 },
        { type: 'addCurve', sketch: 's', id: 'q2', curve: { type: 'circle', center: 'c2' }, radius: 3 },
      ],
    });
    // the coordinates may be expressions; without them the point is fixed where it is
    const added = execute(engine, { type: 'batch', commands: [constrain('f1', { type: 'fixed', point: 'c1', x: 'margin', y: 'margin * 2' } as never), constrain('f2', { type: 'fixed', point: 'c2' } as never), constrain('eq', { type: 'equalRadius', a: 'q1', b: 'q2' })] });
    expect(added.sketches[0]).toMatchObject({ id: 's', solved: true, degreesOfFreedom: 1 });
    let detail = ok(engine, 'get_sketch', { sketch: 's' });
    const constraintOf = (id: string) => detail.constraints.find((c: { id: string }) => c.id === id);
    expect(constraintOf('f1')).toEqual({ id: 'f1', label: 'Fixed point (c1)', type: 'fixed', point: 'c1', x: 6, y: 12, expressions: { x: 'margin', y: 'margin * 2' } });
    expect(constraintOf('f2')).toEqual({ id: 'f2', label: 'Fixed point (c2)', type: 'fixed', point: 'c2', x: 30, y: 4 });
    expect(constraintOf('eq')).toEqual({ id: 'eq', label: 'Equal radius (q1, q2)', type: 'equalRadius', a: 'q1', b: 'q2' });
    expect(detail.points.find((p: { id: string }) => p.id === 'c1')).toEqual({ id: 'c1', at: [6, 12] });
    expect(detail.curves.map((c: { radius: number }) => c.radius)).toEqual([expect.closeTo(detail.curves[0].radius, 6), expect.closeTo(detail.curves[0].radius, 6)]);
    // one coordinate is changed by setField; the parameter moves the other
    execute(engine, { type: 'setField', feature: 's', path: 'constraints/f1/x', value: 9.5 });
    execute(engine, { type: 'setParameter', name: 'margin', expr: '10' });
    detail = ok(engine, 'get_sketch', { sketch: 's' });
    expect(constraintOf('f1')).toMatchObject({ x: 9.5, y: 20, expressions: { y: 'margin * 2' } });
    expect(ok(engine, 'get_model').features[0].expressions).toEqual({ 'constraints/f1/y': 'margin * 2' });
    expect(callTool(engine, 'execute', { command: { type: 'setConstraintValue', sketch: 's', id: 'f1', value: 3 } })).toMatchObject({ ok: false, error: expect.stringContaining('is not a dimension') });
    // a dimension that repeats a coordinate is surplus and explained by the fixed point
    execute(engine, constrain('dx', { type: 'horizontalDistance', a: 'origin', b: 'c1', value: 9.5, driving: true }));
    expect(ok(engine, 'explain_constraint', { sketch: 's', constraint: 'dx' })).toMatchObject({ redundant: true, impliedBy: [{ id: 'f1', label: 'Fixed point (c1)' }] });
    // one that contradicts it is a conflict the outcome names
    const clash = execute(engine, { type: 'setConstraintValue', sketch: 's', id: 'dx', value: 12 });
    expect(clash.sketches[0]).toMatchObject({ solved: false });
    expect(clash.problems[0]).toMatchObject({ id: 's', warnings: [{ code: 'sketchConflict', refs: expect.arrayContaining(['dx', 'f1']) }] });
  });

  it('explain_constraint does not advise removing a constraint without which the sketch would come loose', () => {
    // the point on the line follows from the midpoint of the line, but the midpoint also sets the position of the point along the line
    const engine = newEngine();
    rectangle(engine, false);
    execute(engine, { type: 'addPoint', sketch: 's', id: 'm', x: 18, y: 1 });
    execute(engine, constrain('mid', { type: 'midpoint', point: 'm', line: 'ab' }));
    execute(engine, constrain('on', { type: 'pointOnCurve', point: 'm', curve: 'ab' }));
    const freedom = () => ok(engine, 'get_sketch', { sketch: 's' }).diagnosis.degreesOfFreedom;
    const before = freedom();
    const explained = ok(engine, 'explain_constraint', { sketch: 's', constraint: 'on' });
    expect(explained).toMatchObject({ redundant: true, impliedBy: [{ id: 'mid', removableInstead: false }] });
    expect(explained.note).toBe('Only the constraint itself can be removed; the geometry does not change. The constraints in impliedBy cannot be removed: they determine more than this constraint and the sketch would come loose.');
    // the advice holds: without `on` the freedom does not change, without `mid` it grows
    expect(ok(engine, 'preview', { command: { type: 'removeConstraint', sketch: 's', id: 'on' } }).sketches[0].degreesOfFreedom).toBe(before);
    expect(ok(engine, 'preview', { command: { type: 'removeConstraint', sketch: 's', id: 'mid' } }).sketches[0].degreesOfFreedom).toBe(before + 1);
    // a mixed case: one of the constraints it follows from is surplus itself, the other is not
    execute(engine, constrain('co', { type: 'coincident', a: 'a', b: 'origin' }));
    execute(engine, constrain('hd', { type: 'horizontalDistance', a: 'origin', b: 'a', value: 0, driving: true }));
    expect(ok(engine, 'explain_constraint', { sketch: 's', constraint: 'hd' })).toMatchObject({ impliedBy: [{ id: 'co', removableInstead: false }] });
  });

  it('a conflict and a reference dimension', () => {
    const engine = newEngine();
    rectangle(engine, true);
    execute(engine, constrain('ref', { type: 'distance', a: 'a', b: 'c', value: 1, driving: false }));
    expect(ok(engine, 'get_sketch', { sketch: 's' }).constraints.find((c: { id: string }) => c.id === 'ref').measured).toBeCloseTo(50, 5);
    const result = execute(engine, constrain('bad', { type: 'distance', a: 'a', b: 'd', value: 31, driving: true }));
    expect(result.problems).toEqual([expect.objectContaining({ id: 's', status: 'warning', warnings: [expect.objectContaining({ code: 'sketchConflict' })] })]);
    const detail = ok(engine, 'get_sketch', { sketch: 's' });
    expect(detail.diagnosis.status).toBe('conflict');
    // the summaries of an unsolved sketch do not state degrees of freedom
    expect(result.sketches).toEqual([{ id: 's', solved: false, conflicting: expect.arrayContaining(['bad']), profileValid: true, regions: 1 }]);
    expect(ok(engine, 'get_model').features[0]).toMatchObject({ id: 's', solved: false });
    expect(ok(engine, 'get_model').features[0]).not.toHaveProperty('degreesOfFreedom');
    expect(detail.constraints.find((c: { id: string }) => c.id === 'bad').conflicting).toBe(true);
    expect(detail.advice[0]).toMatch(/in conflict/);
  });

  it('the axes of the origin (D71): named by describe_api, a constraint on one through execute, not listed by get_sketch', () => {
    const engine = newEngine();
    const description: string = ok(engine, 'describe_api', { section: 'conventions' });
    expect(description).toContain('Every sketch has the lines `origin/x` and `origin/y` through its origin along its X and Y');
    expect(apiText()).toContain('every sketch has the lines `origin/x` and `origin/y` through its origin along');
    rectangle(engine, false);
    // the rectangle centred on the Y axis and standing on the X axis
    const result = execute(engine, {
      type: 'batch',
      commands: [constrain('sy', { type: 'symmetric', a: 'a', b: 'b', line: 'origin/y' }), constrain('on', { type: 'pointOnCurve', point: 'a', curve: 'origin/x' })],
    });
    expect(result).toMatchObject({ ok: true, problems: [], sketches: [{ id: 's', degreesOfFreedom: 0 }] });
    const detail = ok(engine, 'get_sketch', { sketch: 's' });
    expect(detail.points.find((p: { id: string }) => p.id === 'a').at).toEqual([-20, 0]);
    expect(JSON.stringify(detail.points)).not.toContain('origin/');
    expect(detail.curves.map((c: { id: string }) => c.id)).toEqual(['ab', 'bc', 'cd', 'da']);
    expect(detail.external).toEqual([]);
    // a snap of sketch_tool to an axis
    const made = ok(engine, 'sketch_tool', { sketch: 's', tool: 'rectangle', prefix: 'x', input: { first: { at: [100, 3], snap: { kind: 'curve', id: 'origin/x' } }, opposite: { at: [110, 10] } } });
    expect(made).toMatchObject({ ok: true, problems: [] });
    expect(ok(engine, 'get_sketch', { sketch: 's' }).points.find((p: { id: string }) => p.id === made.ids.points[0]).at).toEqual([100, 0]);
  });
});

describe('the edges of a body', () => {
  it('a circular edge has a centre and a radius, an edge interrupted by a cut-out has end points and the flag of gaps', () => {
    const engine = newEngine();
    rectangle(engine, true);
    execute(engine, {
      type: 'batch',
      commands: [
        { type: 'addPoint', sketch: 's', id: 'm', x: 12, y: 14 },
        { type: 'addCurve', sketch: 's', id: 'k', curve: { type: 'circle', center: 'm' }, radius: 5 },
        constrain('mx', { type: 'horizontalDistance', a: 'origin', b: 'm', value: 12, driving: true }),
        constrain('my', { type: 'verticalDistance', a: 'origin', b: 'm', value: 14, driving: true }),
        constrain('kr', { type: 'radius', curve: 'k', value: 5, driving: true }),
        { type: 'addFeature', feature: { id: 'e', name: 'Plate', suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: 's', regions: [{ outerLoop: ['ab', 'bc', 'cd', 'da'] }] }, extent: { type: 'distance', start: 0, distance: 10 }, operation: 'new' } },
      ],
    });
    let body = ok(engine, 'get_body', { body: 'e' });
    const rim = body.edges.find((edge: { label: string }) => edge.label === 'e/endCap | e/side/k');
    expect(rim).toMatchObject({ kind: 'circle', center: [expect.closeTo(12, 4), expect.closeTo(14, 4), 10], radius: expect.closeTo(5, 4) });
    expect(rim.length).toBeGreaterThan(2 * Math.PI * 5 * 0.999);
    expect(rim.length).toBeLessThan(2 * Math.PI * 5);
    expect(rim).not.toHaveProperty('from');

    // a notch in the middle of the front edge: the edge has two pieces
    const top = body.faces.find((face: { label: string }) => face.label === 'e/endCap').name;
    const notch: [string, number, number][] = [['n1', 15, -2], ['n2', 25, -2], ['n3', 25, 4], ['n4', 15, 4]];
    execute(engine, {
      type: 'batch',
      commands: [
        { type: 'addFeature', feature: { ...(sketch('s2') as Extract<Command, { type: 'addFeature' }>).feature, plane: { kind: 'face', body: 'e', face: top } } as never },
        ...notch.map(([id, x, y]): Command => ({ type: 'addPoint', sketch: 's2', id, x, y })),
        ...notch.map(([id], i): Command => ({ type: 'addCurve', sketch: 's2', id: `nl${i}`, curve: { type: 'line', a: id, b: notch[(i + 1) % 4][0] } })),
        { type: 'addFeature', feature: { id: 'cut', name: 'Notch', suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: 's2', regions: [{ outerLoop: ['nl0', 'nl1', 'nl2', 'nl3'] }] }, extent: { type: 'distance', start: 0, distance: -10 }, operation: 'cut', targets: ['e'] } },
      ],
    });
    body = ok(engine, 'get_body', { body: 'e' });
    const split = body.edges.find((edge: { label: string }) => edge.label === 'e/endCap | e/side/ab');
    expect(split).toMatchObject({ kind: 'line', gaps: true, length: expect.closeTo(30, 4) });
    expect([split.from, split.to].sort()).toEqual([[0, 0, 10], [40, 0, 10]]);
  });
});

describe('the model, bodies and commands', () => {
  it('get_model summarises a feature by its type, with the keys in the order the tools always printed', () => {
    const engine = newEngine();
    execute(engine, sketch('s'));
    execute(engine, { type: 'addCurve', sketch: 's', id: 'c', curve: { type: 'circle', center: 'origin' }, radius: 5 });
    const profile = { type: 'regions' as const, sketch: 's', regions: [{ outerLoop: ['c'] }] };
    const common = { suppressed: false, extent: { type: 'distance' as const, start: 0, distance: 10 } };
    execute(engine, { type: 'addFeature', feature: { ...common, id: 'a', name: 'a', type: 'extrude', profile, operation: 'new' } });
    execute(engine, { type: 'addFeature', feature: { ...common, id: 'h', name: 'h', type: 'extrude', profile, extent: { type: 'distance', start: 5, distance: 10 }, operation: 'cut', targets: ['a'] } });
    execute(engine, { type: 'addFeature', feature: { id: 'pl', name: 'pl', suppressed: false, type: 'plane', base: { kind: 'base', plane: 'XY' }, offset: 5 } });
    execute(engine, { type: 'addFeature', feature: { id: 'p', name: 'p', suppressed: false, type: 'pattern', source: { type: 'body', body: 'a' }, transform: { type: 'circular', axis: { kind: 'base', axis: 'Z' }, count: 2, span: { type: 'full' } } } });
    execute(engine, { type: 'addFeature', feature: { ...common, id: 'g', name: 'g', type: 'extrude', profile: { type: 'generated', generator: 'involuteGear', sketch: 's', operands: { circle: 'c' }, params: { teeth: 10 } }, operation: 'new' } });
    const keys = Object.fromEntries((ok(engine, 'get_model').features as { id: string }[]).map((feature) => [feature.id, Object.keys(feature).join(' ')]));
    expect(keys).toEqual({
      s: 'id name type status plane points curves constraints solved degreesOfFreedom profileValid regions',
      a: 'id name type status bodies profile extent operation',
      h: 'id name type status profile extent operation targets',
      pl: 'id name type status base offset',
      p: 'id name type status bodies source transform',
      g: 'id name type status bodies profile extent operation facts',
    });
  });

  it('gears: the generator catalog is in the description, its example is accepted, get_model returns the facts', () => {
    const description = apiDescription();
    expect(description.generators.map((entry) => entry.generator)).toEqual(Object.keys(GENERATORS));
    const text = apiText();
    expect(text).toContain('# Profile generators');
    expect(text).toContain('- involuteGear (Involute gear): ');
    expect(text).toContain('  - teeth (required): Number of teeth, count, an integer, in the interval [4, 500]');
    expect(text).toContain('  - pressureAngle: Pressure angle, rad, in the interval (0, π/2), default 0.3490658503988659');
    expect(text).toContain('  - internal: Internal (the cut that makes a ring gear): true or false, default false');
    expect(text).toContain('  - meshWith (In mesh with): ');
    expect(text).toContain('- extrude: profile/params/teeth (Number of teeth, count, an integer, in the interval [4, 500] (only when profile/generator is involuteGear))');
    for (const fact of Object.keys(GENERATORS.involuteGear.facts)) expect(text, fact).toContain(`  - ${fact}: `);

    const engine = newEngine();
    execute(engine, {
      type: 'batch',
      commands: [
        { type: 'setParameter', name: 'Zs', expr: '18' },
        sketch('s'),
        { type: 'addPoint', sketch: 's', id: 'cp', x: 20.25, y: 0 },
        { type: 'addCurve', sketch: 's', id: 'sun', curve: { type: 'circle', center: 'origin', construction: true }, radius: 8.1 },
        { type: 'addCurve', sketch: 's', id: 'planet', curve: { type: 'circle', center: 'cp', construction: true }, radius: 12.15 },
      ],
    });
    // the example of the catalog with real IDs in place of the placeholders
    const example = description.generators[0].example as { operands: Record<string, string>; params: Record<string, number> };
    const gear = (id: string, circle: string, params: object, refs?: object): Command => ({ type: 'addFeature', feature: { id, name: id, suppressed: false, type: 'extrude', profile: { ...example, sketch: 's', operands: { circle }, params: { ...example.params, ...params }, ...(refs ? { refs } : {}) }, extent: { type: 'distance', start: 0, distance: 8 }, operation: 'new' } as never });
    expect(execute(engine, gear('g1', 'sun', {}))).toMatchObject({ ok: true, bodies: ['g1'], problems: [] });
    expect(execute(engine, gear('g2', 'planet', { teeth: 27 }, { meshWith: 'g1' }))).toMatchObject({ ok: true, bodies: ['g1', 'g2'], problems: [] });
    const model = ok(engine, 'get_model');
    const [g1, g2] = ['g1', 'g2'].map((id) => model.features.find((f: { id: string }) => f.id === id));
    expect(g1).toMatchObject({ profile: { generator: 'involuteGear', params: { teeth: 18, backlash: 0 } }, facts: { module: 0.9, teeth: 18, pitchDiameter: 16.2, tipDiameter: 18, rootDiameter: 13.95, meshed: false, center: [0, 0, 0], axis: [0, 0, 1] } });
    expect(g2.facts).toMatchObject({ module: 0.9, teeth: 27, meshed: true, center: [20.25, 0, 0] });
    // an expression in a parameter and one changed entry
    expect(execute(engine, { type: 'updateFeature', id: 'g1', patch: { profile: { params: { teeth: 'Zs', backlash: 0.05 } } } })).toMatchObject({ ok: true, problems: [] });
    expect(ok(engine, 'get_model').features.find((f: { id: string }) => f.id === 'g1')).toMatchObject({ expressions: { 'profile/params/teeth': 'Zs' }, facts: { backlash: 0.05 } });
    // a mesh that does not hold is a warning in `problems`, with the reason
    const off = execute(engine, { type: 'setParameter', name: 'Zs', expr: '20' });
    expect(off.problems).toEqual([{ id: 'g2', name: 'g2', status: 'warning', warnings: [{ code: 'gearMesh', message: expect.stringContaining('the modules differ') }] }]);
    // a tooth count out of range is an invalid command with the range in the message
    expect(callTool(engine, 'execute', { command: gear('g3', 'sun', { teeth: 2 }) })).toMatchObject({ ok: false, error: expect.stringContaining('params.teeth: the value 2 is not in the interval [4, 500]') });
    // the side of the teeth is one face that is not planar
    expect(ok(engine, 'get_body', { body: 'g1' }).faces.map((face: { label: string; planar: boolean }) => [face.label, face.planar])).toEqual([['g1/startCap', true], ['g1/endCap', true], ['g1/side/teeth', false]]);
  });

  it('the start of an extent at a plane (D66): the field from types.ts and the rewritten paragraphs of CONVENTIONS', () => {
    const text = apiText();
    // the field and its comment are cut from types.ts, so they lie between the two markers
    expect(text).toContain("| { type: 'distance'; from?: PlaneRef; start: number; distance: number; taper?: number }");
    expect(text).toContain("export type HoleExtent = { type: 'distance'; from?: PlaneRef; start: number; distance: number } | { type: 'throughAll'; side: 'forward' | 'backward'; from?: PlaneRef };");
    expect(text).toContain('// `from` (optional, D66, on every variant): the plane the extent starts from instead of the sketch');
    expect(text).toContain('`start` is the offset of the start along the normal of the sketch plane, from the sketch plane or from `from`');
    expect(text).toContain('and with `from` the side is `forward` or `backward`');
    expect(text).toContain('Any extent may start from a plane instead of the sketch plane: `from`');
    expect(text).toContain('`{ type: "throughAll", side: "forward", from: <the top of the plate> }` cuts through a lid above the plate and leaves the plate whole');
    expect(text).not.toContain('leaves what lies below it');
    expect(text).toContain('while the start itself moves with the copy');
    expect(text).toContain('a copy of a feature with `from` carries its start');
    expect(text).toContain('`{ type: "throughAll", side: "backward", from: <the top face> }`, and `facts.depth` is then measured from the mouth');
    expect(text).toContain('Any extent may start from a plane or a planar face parallel to the sketch (extent.from)');
  });

  it('the generators of 5d (D61): every entry with its example, the optional shift, a point as an operand; each example is accepted', () => {
    const description = apiDescription();
    const text = apiText();
    for (const name of ['cycloidalDisc (Cycloidal disc)', 'gt2Pulley (GT2 pulley)']) expect(text).toContain(`- ${name}: `);
    expect(text).toContain('  operands: center: point');
    expect(text).toContain('  - shift: Profile shift coefficient, none, any, default 0; optional: stored only when given');
    expect(text).toContain('a parameter of a generator its catalog marks optional (the `shift` of a gear');
    expect(text).toContain('- extrude: profile/params/pinRadius (Radius of a ring pin, mm, positive (only when profile/generator is cycloidalDisc))');
    expect(text).toContain('- extrude: profile/params/teeth (Number of grooves, count, an integer, in the interval [12, 500] (only when profile/generator is gt2Pulley))');
    expect(description.generators.map((entry) => [entry.generator, entry.example.params])).toEqual([
      ['involuteGear', { teeth: 18 }],
      ['cycloidalDisc', { pins: 12, pinRadius: 2.5, eccentricity: 1 }],
      ['gt2Pulley', { teeth: 20 }],
    ]);
    const engine = newEngine();
    execute(engine, {
      type: 'batch',
      commands: [
        sketch('s'),
        { type: 'addPoint', sketch: 's', id: 'cp', x: 60, y: 0 },
        { type: 'addCurve', sketch: 's', id: 'pins', curve: { type: 'circle', center: 'origin', construction: true }, radius: 25 },
      ],
    });
    description.generators.forEach((entry, i) => {
      const example = entry.example as { operands: Record<string, string> };
      const operands = Object.fromEntries(Object.entries(example.operands).map(([field, kinds]) => [field, kinds === '<point>' ? 'cp' : 'pins']));
      const command = { type: 'addFeature', feature: { id: entry.generator, name: entry.generator, suppressed: false, type: 'extrude', profile: { ...entry.example, sketch: 's', operands }, extent: { type: 'distance', start: 10 * i, distance: 4 }, operation: 'new' } } as never;
      expect(execute(engine, command), entry.generator).toMatchObject({ ok: true, problems: [] });
    });
    const model = ok(engine, 'get_model');
    expect(model.features.find((f: { id: string }) => f.id === 'gt2Pulley').facts).toMatchObject({ teeth: 20, center: [60, 0, 0], outsideDiameter: expect.closeTo(40 / Math.PI - 0.508, 5) });
    expect(model.features.find((f: { id: string }) => f.id === 'cycloidalDisc').facts).toMatchObject({ lobes: 11, outerDiameter: expect.closeTo(47, 9) });
  });

  it('an add apart from its target (D79): the warning notJoined with the target in refs, and pieces in get_body', () => {
    const engine = newEngine();
    rectangle(engine, true);
    const block = (id: string, start: number, operation: 'new' | 'add'): Command => ({
      type: 'addFeature',
      feature: { id, name: id, suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: 's', regions: [{ outerLoop: ['ab', 'bc', 'cd', 'da'] }] }, extent: { type: 'distance', start, distance: 5 }, operation, ...(operation === 'add' ? { targets: ['plate'] } : {}) } as never,
    });
    execute(engine, block('plate', 0, 'new'));
    expect(ok(engine, 'get_body', { body: 'plate' }).pieces).toBe(1);
    const result = execute(engine, block('floating', 10, 'add'));
    expect(result.problems).toEqual([{ id: 'floating', name: 'floating', status: 'warning', warnings: [{ code: 'notJoined', message: expect.stringMatching(/\(1 piece of 6000 mm³ around \(20, 15, 12\.5\)\)$/), refs: ['plate'] }] }]);
    expect(ok(engine, 'get_model').features.find((f: { id: string }) => f.id === 'floating')).toMatchObject({ status: 'warning', warnings: [{ code: 'notJoined', refs: ['plate'] }] });
    expect(ok(engine, 'get_body', { body: 'plate' }).pieces).toBe(2);
    expect(ok(engine, 'get_body', { body: 'plate', at: 'plate' }).pieces).toBe(1);
  });

  it('every copy of a pattern as a tool (D83): execute takes `{ copiesOf }`; a loose copy is named by its body ID; describe_api tells it', () => {
    const engine = newEngine();
    rectangle(engine, true);
    const block = (id: string, start: number): Command => ({ type: 'addFeature', feature: { id, name: id, suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: 's', regions: [{ outerLoop: ['ab', 'bc', 'cd', 'da'] }] }, extent: { type: 'distance', start, distance: 5 }, operation: 'new' } as never });
    execute(engine, { type: 'batch', commands: [block('plate', 0), block('cube', 10), { type: 'addFeature', feature: { id: 'cubes', name: 'cubes', suppressed: false, type: 'pattern', source: { type: 'body', body: 'cube' }, transform: { type: 'linear', direction: { kind: 'base', axis: 'Z' }, count: 3, span: { type: 'spacing', spacing: 10 } } } }] });
    const result = execute(engine, { type: 'addFeature', feature: { id: 'U', name: 'U', suppressed: false, type: 'combine', operation: 'union', target: 'plate', tools: [{ copiesOf: 'cubes' }], keepTools: false } });
    expect(result.problems).toEqual([{ id: 'U', name: 'U', status: 'warning', warnings: [{ code: 'notJoined', message: expect.stringContaining('2 pieces'), refs: ['cubes/1', 'cubes/2'] }] }]);
    expect(ok(engine, 'get_model').bodies.map((b: { id: string }) => b.id).sort()).toEqual(['cube', 'plate']);
    expect(ok(engine, 'get_document').features.find((f: { id: string }) => f.id === 'U').tools).toEqual([{ copiesOf: 'cubes' }]);
    // the texts for the AI
    expect(ok(engine, 'describe_api', { section: 'conventions' })).toContain('As tools of a combine, name the copies all at once with `{ copiesOf: "<pattern>" }`, which follows the count (the source body is not among them; list it by its ID)');
    const modelling = apiText();
    expect(modelling).toContain('Copies that are tools of a combine are named there by `{ copiesOf: "<pattern>" }`, not one by one');
    expect(modelling).toContain('An entry of `tools` is a body ID or `{ copiesOf: "<pattern>" }`: every copy of a pattern of a body, whatever its count, without the source body.');
    expect(modelling).toContain('index: <the place of the entry in tools, from 1; the copies of one copiesOf share it');
    // the new sentences come before those of D79 and D77 in the combine paragraph
    expect(modelling.indexOf('`copiesOf` is for a union or a difference')).toBeLessThan(modelling.indexOf('warns `notJoined` with that tool in `refs`'));
    expect(ok(engine, 'describe_api', { type: 'BodyEntry' })).toContain('export type BodyEntry = Id | CopiesRef;');
    expect(ok(engine, 'describe_api', { type: 'CombineFeature' })).toContain('tools: BodyEntry[];');
  });

  it('a cut through all with two targets: the result names the target the tool missed', () => {
    const engine = newEngine();
    rectangle(engine, true);
    const region = { outerLoop: ['ab', 'bc', 'cd', 'da'] };
    const plate = (id: string, start: number): Command => ({ type: 'addFeature', feature: { id, name: id, suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: 's', regions: [region] }, extent: { type: 'distance', start, distance: 5 }, operation: 'new' } });
    execute(engine, { type: 'batch', commands: [plate('low', -5), plate('high', 10), sketch('s2'), { type: 'addPoint', sketch: 's2', id: 'm', x: 12, y: 14 }, { type: 'addCurve', sketch: 's2', id: 'k', curve: { type: 'circle', center: 'm' }, radius: 5 }] });
    const hole = (side: string): Command => ({ type: 'addFeature', feature: { id: 'hole', name: 'hole', suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: 's2', regions: [{ outerLoop: ['k'] }] }, extent: { type: 'throughAll', side }, operation: 'cut', targets: ['low', 'high'] } as never });
    // both sides: both plates are cut
    expect(execute(engine, hole('both'))).toMatchObject({ ok: true, bodies: ['low', 'high'], problems: [] });
    const volumes = () => Object.fromEntries(ok(engine, 'get_model').bodies.map((body: { id: string; volume: number }) => [body.id, Math.round(body.volume)]));
    expect(volumes()).toEqual({ low: 5608, high: 5608 });
    // forward only: the lower plate is on the other side and the warning names it
    const result = execute(engine, { type: 'updateFeature', id: 'hole', patch: { extent: { side: 'forward' } } });
    expect(result.problems).toEqual([{ id: 'hole', name: 'hole', status: 'warning', warnings: [{ code: 'noEffect', message: expect.any(String), refs: ['low'] }] }]);
    expect(volumes()).toEqual({ low: 6000, high: 5608 });
    expect(ok(engine, 'get_model').features.find((f: { id: string }) => f.id === 'hole')).toMatchObject({ extent: { type: 'throughAll', side: 'forward' }, targets: ['low', 'high'] });
    // through all outside a cut is an invalid command
    const add = callTool(engine, 'execute', { command: { type: 'updateFeature', id: 'hole', patch: { operation: 'add', targets: ['low'] } } });
    expect(add).toMatchObject({ ok: false, error: expect.stringContaining('throughAll is only for the operation cut') });
    // an error names what it is about as well: the target that is missing
    const broken = execute(engine, { type: 'removeFeature', id: 'low' });
    expect(broken.problems).toEqual([{ id: 'hole', name: 'hole', status: 'error', error: { code: 'brokenReference', message: expect.any(String), refs: ['low'] } }]);
    expect(ok(engine, 'get_model').features.find((f: { id: string }) => f.id === 'hole').error).toMatchObject({ code: 'brokenReference', refs: ['low'] });
    // the description of the API mentions both
    expect(apiText()).toContain('{ type: "throughAll", side }');
    expect(apiText()).toContain('one or more for `cut`');
  });

  it('a pattern: copies of features and of a body, derived body IDs and face names of copies', () => {
    const engine = newEngine();
    rectangle(engine, true);
    const region = { outerLoop: ['ab', 'bc', 'cd', 'da'] };
    const pattern = (id: string, source: object, count: number | string): Command => ({ type: 'addFeature', feature: { id, name: id, suppressed: false, type: 'pattern', source, transform: { type: 'circular', axis: { kind: 'sketchPoint', sketch: 's2', point: 'mid' }, count, span: { type: 'full' } } } as never });
    execute(engine, {
      type: 'batch',
      commands: [
        { type: 'addFeature', feature: { id: 'plate', name: 'plate', suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: 's', regions: [region] }, extent: { type: 'distance', start: 0, distance: 5 }, operation: 'new' } },
        sketch('s2'),
        { type: 'addPoint', sketch: 's2', id: 'mid', x: 20, y: 15 },
        { type: 'addPoint', sketch: 's2', id: 'm', x: 30, y: 15 },
        { type: 'addCurve', sketch: 's2', id: 'k', curve: { type: 'circle', center: 'm' }, radius: 2 },
        { type: 'addFeature', feature: { id: 'hole', name: 'hole', suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: 's2', regions: [{ outerLoop: ['k'] }] }, extent: { type: 'throughAll', side: 'both' }, operation: 'cut', targets: ['plate'] } },
      ],
    });
    // four holes around the middle of the plate
    expect(execute(engine, pattern('holes', { type: 'features', features: ['hole'] }, 4))).toMatchObject({ ok: true, bodies: ['plate'], problems: [] });
    const summary = (id: string) => ok(engine, 'get_model').features.find((f: { id: string }) => f.id === id);
    expect(summary('holes')).toEqual({ id: 'holes', name: 'holes', type: 'pattern', status: 'ok', source: { type: 'features', features: ['hole'] }, transform: { type: 'circular', axis: { kind: 'sketchPoint', sketch: 's2', point: 'mid' }, count: 4, span: { type: 'full' } } });
    expect(summary('plate')).toMatchObject({ bodies: ['plate'] });
    expect(summary('hole')).not.toHaveProperty('bodies');
    const labels = (body: string): string[] => ok(engine, 'get_body', { body }).faces.map((face: { label: string }) => face.label);
    expect(labels('plate').filter((label) => label.startsWith('hole/'))).toEqual(['hole/side/k', 'hole/side/k@holes:1', 'hole/side/k@holes:2', 'hole/side/k@holes:3']);
    const copied = ok(engine, 'get_body', { body: 'plate' }).faces.find((face: { label: string }) => face.label === 'hole/side/k@holes:2');
    expect(copied.name).toEqual({ feature: 'hole', role: 'side', curve: 'k', copy: [{ pattern: 'holes', index: 2 }] });
    // every circular edge of a hole and of its copies has a centre and the radius of the hole,
    // whatever the order of its segments (six holes around the middle; `mid` is at (20, 15))
    execute(engine, { type: 'updateFeature', id: 'holes', patch: { transform: { count: 6 } } });
    const rims = ok(engine, 'get_body', { body: 'plate' }).edges.filter((edge: { kind: string }) => edge.kind === 'circle');
    expect(rims).toHaveLength(12);
    for (const rim of rims) {
      expect(rim.radius).toBeCloseTo(2, 4);
      expect(Math.hypot(rim.center[0] - 20, rim.center[1] - 15)).toBeCloseTo(10, 4);
      expect([0, 5]).toContain(rim.center[2]);
    }
    execute(engine, { type: 'updateFeature', id: 'holes', patch: { transform: { count: 4 } } });
    // A hole another face cuts short is an arc: its two ends lie on a chord of the polygon, not on
    // the circle, and must not pull the centre. A hole of radius 50 that nicks the corner (40, 30)
    // of the plate, and a half hole of radius 3 on its lower edge.
    const cut = (id: string, x: number, y: number, radius: number): Command => ({
      type: 'batch',
      commands: [
        sketch(`s${id}`),
        { type: 'addPoint', sketch: `s${id}`, id: `m${id}`, x, y },
        { type: 'addCurve', sketch: `s${id}`, id: `k${id}`, curve: { type: 'circle', center: `m${id}` }, radius },
        { type: 'addFeature', feature: { id, name: id, suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: `s${id}`, regions: [{ outerLoop: [`k${id}`] }] }, extent: { type: 'throughAll', side: 'both' }, operation: 'cut', targets: ['plate'] } },
      ],
    });
    execute(engine, cut('nick', 75, 60, 50.2));
    execute(engine, cut('half', 12, 0, 3));
    const arcs = ok(engine, 'get_body', { body: 'plate' }).edges.filter((edge: { kind: string; name: { a: { feature: string }; b: { feature: string } } }) => edge.kind === 'circle' && [edge.name.a.feature, edge.name.b.feature].some((feature) => feature === 'nick' || feature === 'half'));
    expect(arcs).toHaveLength(4);
    for (const arc of arcs) {
      const nick = [arc.name.a.feature, arc.name.b.feature].includes('nick');
      expect(arc.radius).toBeCloseTo(nick ? 50.2 : 3, 2);
      expect([arc.center[0], arc.center[1]]).toEqual(nick ? [expect.closeTo(75, 2), expect.closeTo(60, 2)] : [expect.closeTo(12, 2), expect.closeTo(0, 2)]);
    }
    execute(engine, { type: 'removeFeature', id: 'half' });
    execute(engine, { type: 'removeFeature', id: 'nick' });
    // a copy that misses is named in the warning; a count that is not an integer is rejected
    expect(execute(engine, { type: 'updateFeature', id: 'holes', patch: { transform: { axis: { kind: 'base', axis: 'Z' }, count: 2 } } }).problems).toEqual([
      { id: 'holes', name: 'holes', status: 'warning', warnings: [{ code: 'noEffect', message: expect.any(String), refs: [{ copy: 1, feature: 'hole', targets: ['plate'] }] }] },
    ]);
    expect(callTool(engine, 'execute', { command: { type: 'updateFeature', id: 'holes', patch: { transform: { count: 2.5 } } } })).toMatchObject({ ok: false, error: expect.stringContaining('transform.count') });

    // copies of the plate: the pattern lists them, get_body takes the derived ID
    const result = execute(engine, pattern('plates', { type: 'body', body: 'plate' }, 3));
    expect(result).toMatchObject({ ok: true, bodies: ['plate', 'plates/1', 'plates/2'] });
    expect(summary('plates')).toMatchObject({ type: 'pattern', bodies: ['plates/1', 'plates/2'], source: { type: 'body', body: 'plate' } });
    expect(ok(engine, 'get_model').bodies.map((body: { id: string }) => body.id)).toEqual(['plate', 'plates/1', 'plates/2']);
    const top = ok(engine, 'get_body', { body: 'plates/1' }).faces.find((face: { label: string }) => face.label === 'plate/endCap@plates:1');
    expect(top).toMatchObject({ name: { feature: 'plate', role: 'endCap', copy: [{ pattern: 'plates', index: 1 }] }, planar: true, normal: [0, 0, 1] });
    // the name of a face of a copy is a plane for the next sketch, and the copy a target of a cut
    const onCopy = execute(engine, { type: 'addFeature', feature: { ...(sketch('s3') as { feature: object }).feature, plane: { kind: 'face', body: 'plates/1', face: top.name } } as never });
    expect(onCopy.problems.map((problem: { id: string }) => problem.id)).toEqual(['holes']); // the warning from above; the sketch is fine
    expect(callTool(engine, 'get_body', { body: 'plates/3' })).toMatchObject({ ok: false, error: expect.stringContaining('<pattern>/<number>') });
    expect(callTool(engine, 'execute', { command: { type: 'addFeature', feature: { ...(sketch('s4') as { feature: object }).feature, plane: { kind: 'face', body: 'plates/1', face: { ...top.name, copy: [{ pattern: 'holes', index: 0 }] } } } } })).toMatchObject({ ok: false, error: expect.stringContaining('the number of a copy is an integer from 1') });
    // the description of the API covers the feature, the derived IDs and the copy tags
    const text = apiText();
    expect(text).toContain('- pattern (Pattern)');
    expect(text).toContain('`<pattern>/<number>`');
    expect(text).toContain('copy: [{ pattern, index }]');
    expect(text).toContain('{ kind: "sketchPoint", sketch, point }');
    expect(text).toContain('PatternFeature');
    // the count once per kind that has one, the spans of a linear pattern, and the four fields of
    // the second direction of a grid (D53)
    expect(apiDescription().numericFields.filter((entry) => entry.owner === 'pattern').map((entry) => entry.path)).toEqual([
      'transform/count',
      'transform/span/angle',
      'transform/count',
      'transform/span/spacing',
      'transform/span/length',
      'transform/second/count',
      'transform/second/span/spacing',
      'transform/second/count',
      'transform/second/span/length',
    ]);
    expect(text).toContain("{ type: 'linear'; direction: AxisRef; count: number; span: LinearSpan; second?: { direction: AxisRef; count: number; span: LinearSpan } }");
    expect(text).toContain("export type LinearSpan = { type: 'spacing'; spacing: number } | { type: 'length'; length: number };");
    expect(text).toContain("{ type: 'mirror'; plane: PlaneRef }");
  });

  it('a linear pattern and a mirror through execute, and their summaries in get_model (D53)', () => {
    const engine = newEngine();
    rectangle(engine, true);
    const region = { outerLoop: ['ab', 'bc', 'cd', 'da'] };
    execute(engine, {
      type: 'batch',
      commands: [
        { type: 'setParameter', name: 'pitch', expr: '8' },
        { type: 'addFeature', feature: { id: 'plate', name: 'plate', suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: 's', regions: [region] }, extent: { type: 'distance', start: 0, distance: 5 }, operation: 'new' } },
        sketch('s2'),
        { type: 'addPoint', sketch: 's2', id: 'm', x: 6, y: 15 },
        { type: 'addCurve', sketch: 's2', id: 'k', curve: { type: 'circle', center: 'm' }, radius: 2 },
        { type: 'addFeature', feature: { id: 'hole', name: 'hole', suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: 's2', regions: [{ outerLoop: ['k'] }] }, extent: { type: 'throughAll', side: 'both' }, operation: 'cut', targets: ['plate'] } },
      ],
    });
    const linear = { type: 'linear', direction: { kind: 'base', axis: 'X' }, count: 3, span: { type: 'spacing', spacing: 'pitch' } };
    expect(execute(engine, { type: 'addFeature', feature: { id: 'row', name: 'row', suppressed: false, type: 'pattern', source: { type: 'features', features: ['hole'] }, transform: linear } as never })).toMatchObject({ ok: true, problems: [] });
    const mirror = { type: 'mirror', plane: { kind: 'base', plane: 'XZ' } };
    expect(execute(engine, { type: 'addFeature', feature: { id: 'mir', name: 'mir', suppressed: false, type: 'pattern', source: { type: 'body', body: 'plate' }, transform: mirror } as never })).toMatchObject({ ok: true, bodies: ['plate', 'mir/1'], problems: [] });
    const summary = (id: string) => ok(engine, 'get_model').features.find((f: { id: string }) => f.id === id);
    expect(summary('row')).toMatchObject({ status: 'ok', transform: { ...linear, span: { type: 'spacing', spacing: 8 } } });
    expect(summary('mir')).toMatchObject({ status: 'ok', transform: mirror, bodies: ['mir/1'] });
    const labels = (body: string): string[] => ok(engine, 'get_body', { body }).faces.map((face: { label: string }) => face.label);
    expect(labels('mir/1').filter((label) => label.startsWith('hole/'))).toEqual(['hole/side/k@mir:1', 'hole/side/k@row:1@mir:1', 'hole/side/k@row:2@mir:1']);
    // a mirror has one copy: a second one is no body a command may name
    expect(callTool(engine, 'execute', { command: { type: 'setBodyProperties', body: 'mir/2', patch: { color: '#000000' } } })).toMatchObject({ ok: false });
    expect(callTool(engine, 'execute', { command: { type: 'addFeature', feature: { id: 'm2', name: 'm2', suppressed: false, type: 'pattern', source: { type: 'body', body: 'plate' }, transform: { ...mirror, count: 2 } } } })).toMatchObject({ ok: false, error: expect.stringContaining('a transform of the type mirror has no such field') });
  });

  it('a grid through execute: the copies numbered i + 1000 · j in get_model, invalidPattern as a problem (D53)', () => {
    const engine = newEngine();
    rectangle(engine, true);
    execute(engine, {
      type: 'addFeature',
      feature: { id: 'plate', name: 'plate', suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: 's', regions: [{ outerLoop: ['ab', 'bc', 'cd', 'da'] }] }, extent: { type: 'distance', start: 0, distance: 5 }, operation: 'new' },
    });
    const transform = { type: 'linear', direction: { kind: 'base', axis: 'X' }, count: 3, span: { type: 'spacing', spacing: 50 }, second: { direction: { kind: 'base', axis: 'Y' }, count: 2, span: { type: 'spacing', spacing: 'h' } } };
    execute(engine, { type: 'setParameter', name: 'h', expr: '40' });
    expect(execute(engine, { type: 'addFeature', feature: { id: 'G', name: 'G', suppressed: false, type: 'pattern', source: { type: 'body', body: 'plate' }, transform } as never })).toMatchObject({
      ok: true,
      bodies: ['plate', 'G/1', 'G/2', 'G/1000', 'G/1001', 'G/1002'],
      problems: [],
    });
    const summary = ok(engine, 'get_model').features.find((f: { id: string }) => f.id === 'G');
    expect(summary).toMatchObject({ status: 'ok', bodies: ['G/1', 'G/2', 'G/1000', 'G/1001', 'G/1002'], transform: { second: { count: 2, span: { type: 'spacing', spacing: 40 } } } });
    const top = ok(engine, 'get_body', { body: 'G/1002' }).faces.find((face: { label: string }) => face.label === 'plate/endCap@G:1002');
    expect(top).toMatchObject({ name: { feature: 'plate', role: 'endCap', copy: [{ pattern: 'G', index: 1002 }] } });
    // the same step along one line: the error of the pattern names the copies
    const parallel = execute(engine, { type: 'updateFeature', id: 'G', patch: { transform: { second: { direction: { kind: 'base', axis: 'X' }, span: { type: 'spacing', spacing: 50 } } } } });
    expect(parallel.problems).toEqual([
      {
        id: 'G',
        name: 'G',
        status: 'error',
        error: {
          code: 'invalidPattern',
          message: 'The counts, the directions and the spans do not make a pattern. (the copies 1 and 1000 would stand in one place)',
          refs: ['transform/direction', 'transform/count', 'transform/span/spacing', 'transform/second/direction', 'transform/second/count', 'transform/second/span/spacing'],
        },
      },
    ]);
    // a row again
    expect(execute(engine, { type: 'updateFeature', id: 'G', patch: { transform: { second: null } } })).toMatchObject({ ok: true, bodies: ['plate', 'G/1', 'G/2'], problems: [] });
    // the paragraph of CONVENTIONS
    const text = apiText();
    expect(text).toContain('`second: { direction, count, span }` makes a grid');
    expect(text).toContain('i + 1000 · j');
  });

  it('check_interference: a tiny overlap under threshold 0 keeps its digits; planar bodies collide however shallow', () => {
    const engine = newEngine();
    // two boxes that share 0.002 × 0.002 × 0.1 mm at a corner; the corners are held by fixed points
    const box = (id: string, x: number, y: number, size: number, start: number): Command[] => {
      const corners: [number, number][] = [[x, y], [x + size, y], [x + size, y + size], [x, y + size]];
      return [
        sketch(`s${id}`),
        ...corners.map(([px, py], i): Command => ({ type: 'addPoint', sketch: `s${id}`, id: `${id}p${i}`, x: px, y: py })),
        ...corners.map((_, i): Command => ({ type: 'addCurve', sketch: `s${id}`, id: `${id}l${i}`, curve: { type: 'line', a: `${id}p${i}`, b: `${id}p${(i + 1) % 4}` } })),
        ...corners.map(([px, py], i): Command => ({ type: 'addConstraint', sketch: `s${id}`, id: `${id}f${i}`, constraint: { type: 'fixed', point: `${id}p${i}`, x: px, y: py } })),
        { type: 'addFeature', feature: { id, name: id, suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: `s${id}`, regions: [{ outerLoop: [0, 1, 2, 3].map((i) => `${id}l${i}`) }] }, extent: { type: 'distance', start, distance: 1 }, operation: 'new' } },
      ];
    };
    expect(execute(engine, { type: 'batch', commands: [...box('A', 0, 0, 10, 0), ...box('B', 9.998, 9.998, 10, 0.9)] })).toMatchObject({ ok: true, bodies: ['A', 'B'], problems: [] });
    // below the default threshold nothing is reported
    expect(ok(engine, 'check_interference')).toEqual({ pairs: [], fits: [], failed: [], checked: 1, tolerance: 0.01 });
    const tiny = ok(engine, 'check_interference', { threshold: 0 });
    expect(tiny).toEqual({ pairs: [{ a: 'A', b: 'B', volume: expect.any(Number), depth: expect.any(Number) }], fits: [], failed: [], checked: 1, tolerance: 0.01 });
    // 4e-7 mm³: six decimal places would have made it zero
    expect(tiny.pairs[0].volume).toBeGreaterThan(3.5e-7);
    expect(tiny.pairs[0].volume).toBeLessThan(4.5e-7);
    // 0.002 mm into each other, far below the chord tolerance, and still a collision: no round face
    expect(tiny.pairs[0].depth).toBeGreaterThan(0.0015);
    expect(tiny.pairs[0].depth).toBeLessThan(0.0025);
  });

  it('check_interference and query: a pair the kernel refuses is cleared or failed by its intersection as computed (D50), rounded like the others', async () => {
    // the real kernel, which refuses every intersection: the second opinion decides every pair
    const real = await createManifoldKernel();
    const kernel: SolidKernel = { ...real, triangulate: (loops) => real.triangulate(loops), boolean: (op, a, b) => (op === 'intersection' ? (() => { throw new Error('the kernel gave up'); })() : real.boolean(op, a, b)), intersectionAsComputed: (a, b) => real.intersectionAsComputed(a, b) };
    const engine = createEngine({ solver: await createPlanegcsSolver(), kernel });
    const box = (id: string, x: number, y: number, size: number, start: number): Command[] => {
      const corners: [number, number][] = [[x, y], [x + size, y], [x + size, y + size], [x, y + size]];
      return [
        sketch(`s${id}`),
        ...corners.map(([px, py], i): Command => ({ type: 'addPoint', sketch: `s${id}`, id: `${id}p${i}`, x: px, y: py })),
        ...corners.map((_, i): Command => ({ type: 'addCurve', sketch: `s${id}`, id: `${id}l${i}`, curve: { type: 'line', a: `${id}p${i}`, b: `${id}p${(i + 1) % 4}` } })),
        ...corners.map(([px, py], i): Command => ({ type: 'addConstraint', sketch: `s${id}`, id: `${id}f${i}`, constraint: { type: 'fixed', point: `${id}p${i}`, x: px, y: py } })),
        { type: 'addFeature', feature: { id, name: id, suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: `s${id}`, regions: [{ outerLoop: [0, 1, 2, 3].map((i) => `${id}l${i}`) }] }, extent: { type: 'distance', start, distance: 1 }, operation: 'new' } },
      ];
    };
    // the two boxes of the test above: 0.002 × 0.002 × 0.1 mm at a corner
    expect(execute(engine, { type: 'batch', commands: [...box('A', 0, 0, 10, 0), ...box('B', 9.998, 9.998, 10, 0.9)] })).toMatchObject({ ok: true, bodies: ['A', 'B'], problems: [] });
    const cleared = ok(engine, 'check_interference');
    expect(cleared).toEqual({ pairs: [], fits: [], failed: [], cleared: [{ a: 'A', b: 'B', kind: 'nothing', volume: expect.any(Number), depth: expect.any(Number) }], checked: 1, tolerance: 0.01 });
    // significant digits, as for `pairs` and `fits`: 4e-7 mm³ is not rounded to zero
    expect(cleared.cleared[0].volume).toBeGreaterThan(3.5e-7);
    expect(cleared.cleared[0].volume).toBe(Number(cleared.cleared[0].volume.toPrecision(6)));
    expect(cleared.cleared[0].depth).toBe(Number(cleared.cleared[0].depth.toPrecision(4)));
    expect(ok(engine, 'query', { query: 'interference', args: {} })).toEqual({ pairs: [], fits: [], failed: [], cleared: cleared.cleared, checked: 1 });
    // with the threshold 0 the same mesh is a collision, which the second opinion cannot report: failed, with what it measured
    const failed = ok(engine, 'check_interference', { threshold: 0 });
    expect(failed).toEqual({ pairs: [], fits: [], failed: [{ a: 'A', b: 'B', message: expect.stringMatching(/^the kernel gave up; as computed the two share 4(\.\d+)?e-7 mm³, 0\.002\d* mm deep, which the kernel could not verify$/) }], checked: 1, tolerance: 0.01 });
    expect(tools().find((tool) => tool.name === 'check_interference')?.description).toContain('`cleared`');
  });

  it('an extrusion: get_model and get_body describe the body and the names of faces can be used for another sketch', () => {
    const engine = newEngine();
    rectangle(engine, true);
    const region = ok(engine, 'get_sketch', { sketch: 's' }).regions[0].ref;
    const result = execute(engine, { type: 'addFeature', feature: { id: 'e', name: 'Plate', suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: 's', regions: [region] }, extent: { type: 'distance', start: 0, distance: 10 }, operation: 'new' } });
    expect(result).toMatchObject({ ok: true, bodies: ['e'], problems: [] });
    const model = ok(engine, 'get_model');
    expect(model.features.map((f: { id: string; status: string }) => [f.id, f.status])).toEqual([['s', 'ok'], ['e', 'ok']]);
    expect(model.bodies).toEqual([{ id: 'e', volume: expect.closeTo(12000, 2), min: [0, 0, 0], max: [40, 30, 10], faces: 6, edges: 12 }]);
    expect(ok(engine, 'get_model', { at: 's' }).bodies).toEqual([]);

    const body = ok(engine, 'get_body', { body: 'e' });
    const top = body.faces.find((face: { label: string }) => face.label === 'e/endCap');
    expect(top).toMatchObject({ name: { feature: 'e', role: 'endCap' }, planar: true, area: expect.closeTo(1200, 3), normal: [0, 0, 1] });
    expect(body.edges.every((edge: { kind: string }) => edge.kind === 'line')).toBe(true);
    // a straight edge: the length and the end points
    const front = body.edges.find((edge: { label: string }) => edge.label === 'e/endCap | e/side/ab');
    expect(front).toMatchObject({ segments: 1, length: 40 });
    expect([front.from, front.to].sort()).toEqual([[0, 0, 10], [40, 0, 10]]);
    expect(front).not.toHaveProperty('gaps');
    // the name of a face from get_body as the plane of another sketch
    const onTop = execute(engine, { type: 'addFeature', feature: { ...(sketch('s2') as Extract<Command, { type: 'addFeature' }>).feature, plane: { kind: 'face', body: 'e', face: top.name } } as never });
    expect(onTop).toMatchObject({ ok: true, problems: [] });
    expect(ok(engine, 'get_sketch', { sketch: 's2' }).frame).toMatchObject({ origin: [0, 0, 10], normal: [0, 0, 1] });
  });

  it('body properties (D48): get_model per body, errors and entries without a body; execute names what it took over', () => {
    const engine = newEngine();
    rectangle(engine, true);
    const region = ok(engine, 'get_sketch', { sketch: 's' }).regions[0].ref;
    const plate = (id: string): Command => ({ type: 'addFeature', feature: { id, name: 'Plate', suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: 's', regions: [region] }, extent: { type: 'distance', start: 0, distance: 10 }, operation: 'new' } });
    execute(engine, plate('e'));
    let answer = execute(engine, { type: 'batch', commands: [{ type: 'setParameter', name: 'w', expr: '280' }, { type: 'setBodyProperties', body: 'e', patch: { name: 'Motor', color: '#30343A', use: 'reference', material: 'steel', mass: 'w' } }] });
    expect(answer).not.toHaveProperty('takenOver');
    expect(ok(engine, 'get_model').bodies[0]).toEqual({ id: 'e', volume: expect.closeTo(12000, 2), min: [0, 0, 0], max: [40, 30, 10], faces: 6, edges: 12, name: 'Motor', color: '#30343a', material: 'steel', use: 'reference', mass: 280, massFrom: 'mass' });
    execute(engine, { type: 'setBodyMaterial', body: 'e', material: 'PETG' });
    execute(engine, { type: 'setBodyProperties', body: 'e', patch: { mass: null, use: null, name: null, color: null } });
    expect(ok(engine, 'get_model').bodies[0]).toMatchObject({ material: 'PETG', density: 1.27, mass: 15.24, massFrom: 'density' });
    expect(ok(engine, 'get_model').bodies[0]).not.toHaveProperty('use');
    // a mass that cannot be evaluated: in every answer that lists problems
    execute(engine, { type: 'setBodyProperties', body: 'e', patch: { mass: 'w' } });
    answer = execute(engine, { type: 'removeParameter', name: 'w' });
    expect(answer.bodyPropertyErrors).toEqual([{ body: 'e', field: 'mass', message: 'unknown name "w"' }]);
    expect(ok(engine, 'get_model').bodyPropertyErrors).toEqual([{ body: 'e', field: 'mass', message: 'unknown name "w"' }]);
    expect(ok(engine, 'preview', { command: { type: 'setBodyProperties', body: 'e', patch: { mass: 1 } } })).not.toHaveProperty('bodyPropertyErrors');
    // the feature removed: its entry stays and is listed, but not for a state after a feature
    answer = execute(engine, { type: 'removeFeature', id: 'e' });
    expect(answer.bodyPropertiesWithoutBody).toEqual(['e']);
    expect(ok(engine, 'get_model').bodyPropertiesWithoutBody).toEqual(['e']);
    expect(ok(engine, 'get_model', { at: 's' })).not.toHaveProperty('bodyPropertiesWithoutBody');
    // made again under the ID: execute says that it took the entry over
    answer = execute(engine, plate('e'));
    expect(answer.takenOver).toEqual(['e']);
    expect(ok(engine, 'get_model').bodies[0]).toMatchObject({ id: 'e', material: 'PETG' });
    // the generated description: the section, its commands and its fields
    const text = apiText();
    expect(text).toContain('# Sections of the document');
    expect(text).toContain('- bodyProperties (Body properties): ');
    expect(text).toContain('  commands: setBodyProperties, setBodyMaterial, removeBodyProperties');
    expect(text).toContain('- body properties of a body: <body>/density (Density, g/cm3, in the interval (0, 25])');
    expect(text).toContain('- materials (Printing materials): ');
    expect(text).toContain('setBodyMaterial (it copies the density, do not type a density from memory)');
  });

  it('the mechanism (D49): get_model, the problems, a query in the pose with the note beside it, a blocked body, as modelled', () => {
    const engine = newEngine();
    rectangle(engine, true);
    const region = ok(engine, 'get_sketch', { sketch: 's' }).regions[0].ref;
    const plate = (id: string, start: number): Command => ({ type: 'addFeature', feature: { id, name: id, suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: 's', regions: [region] }, extent: { type: 'distance', start, distance: 10 }, operation: 'new' } });
    // two plates of 40 × 30 stacked, the upper one turns about the vertical axis through the corner (40, 30)
    execute(engine, { type: 'batch', commands: [plate('e', 0), plate('f', 10), plate('g', 30), sketch('axes'), { type: 'addPoint', sketch: 'axes', id: 'pivot', x: 40, y: 30 }, { type: 'addConstraint', sketch: 'axes', id: 'pin', constraint: { type: 'fixed', point: 'pivot', x: 40, y: 30 } }] });
    let answer = execute(engine, {
      type: 'batch',
      commands: [
        { type: 'setLink', id: 'base', bodies: ['e'] },
        { type: 'setLink', id: 'arm', name: 'Arm', bodies: ['f'] },
        { type: 'setJoint', id: 'turn', joint: { type: 'revolute', parent: 'base', child: 'arm', axis: { kind: 'sketchPoint', sketch: 'axes', point: 'pivot' }, lower: 'deg(-180)', upper: 'deg(180)', value: 0 } },
      ],
    });
    expect(answer.bodiesInNoLink).toEqual(['g']);
    const model = ok(engine, 'get_model');
    expect(model.mechanism).toEqual({
      links: [
        { id: 'base', bodies: ['e'] },
        { id: 'arm', name: 'Arm', bodies: ['f'] },
      ],
      joints: [{ id: 'turn', type: 'revolute', parent: 'base', child: 'arm', axis: { kind: 'sketchPoint', sketch: 'axes', point: 'pivot' }, lower: -3.141593, upper: 3.141593, value: 0, expressions: { lower: 'deg(-180)', upper: 'deg(180)' } }],
    });
    expect(model.bodiesInNoLink).toEqual(['g']);
    // a limit read from get_model is accepted as a value (the tolerance is wider than the rounding)
    expect(callTool(engine, 'preview', { command: { type: 'setPose', values: { turn: model.mechanism.joints[0].upper } } }).ok).toBe(true);

    // a query in a pose that is not written: the answer is posed and the note says for which pose
    const bent = callTool(engine, 'query', { query: 'body', args: { body: 'f' }, after: { type: 'setPose', values: { turn: 'deg(90)' } } });
    if (!bent.ok) throw new Error(bent.error);
    expect(bent.about).toEqual({ pose: { turn: 1.570796 } });
    expect((bent.result as any).bounds).toEqual({ min: [40, -10, 10], max: [70, 30, 20] });
    const modelled = callTool(engine, 'query', { query: 'body', args: { body: 'f' }, after: { type: 'setPose', values: { turn: 'deg(90)' } }, geometry: 'modelled' });
    expect(modelled.ok && [modelled.about, (modelled.result as any).bounds]).toEqual([undefined, { min: [0, 0, 10], max: [40, 30, 20] }]);
    expect(callTool(engine, 'query', { query: 'body', args: { body: 'f' } })).not.toHaveProperty('about');
    expect(callTool(engine, 'query', { query: 'body', args: { body: 'f' }, geometry: 'posed' })).toEqual({ ok: false, error: 'argument "geometry": "modelled" or nothing is expected' });
    const beyond = ok(engine, 'query', { query: 'mechanism', args: { beyond: 'turn' } });
    expect(beyond.beyond).toEqual({ joint: 'turn', links: ['arm'], bodies: ['f'], missing: [] });

    // written: get_body and check_interference answer in the pose with the note; get_model stays as modelled
    execute(engine, { type: 'setPose', values: { turn: 'deg(90)' } });
    const body = callTool(engine, 'get_body', { body: 'f' });
    expect(body.ok && [body.about, (body.result as any).min, (body.result as any).max]).toEqual([{ pose: { turn: 1.570796 } }, [40, -10, 10], [70, 30, 20]]);
    const collisions = callTool(engine, 'check_interference', {});
    expect(collisions.ok && [collisions.about, (collisions.result as any).pairs]).toEqual([{ pose: { turn: 1.570796 } }, []]);
    expect(ok(engine, 'get_model').bodies.find((entry: { id: string }) => entry.id === 'f')).toMatchObject({ min: [0, 0, 10], max: [40, 30, 20] });
    // a query that reads no geometry of bodies says nothing of the pose (review of D49)
    for (const [query, args] of [['catalog', { name: 'materials' }], ['mechanism', {}], ['sketchDiagnosis', { sketch: 's' }]] as const) expect(callTool(engine, 'query', { query, args })).not.toHaveProperty('about');

    // the sketch of the axis removed while the arm is turned: the joint is in error and blocks the arm
    answer = execute(engine, { type: 'removeFeature', id: 'axes' });
    expect(answer.jointErrors).toEqual([{ joint: 'turn', code: 'brokenReference', message: expect.stringContaining('the axis of the joint "turn"') }]);
    // the state of a joint goes with jointErrors: at the end of the timeline, not at a point of the construction
    expect(ok(engine, 'get_model').mechanism.joints[0].status).toBe('error');
    expect(ok(engine, 'get_model', { at: 'g' }).mechanism.joints[0]).not.toHaveProperty('status');
    expect(callTool(engine, 'check_interference', {})).toEqual({ ok: false, error: expect.stringContaining('failed: the pose of the body "f" is not known: the joint "turn" has no motion') });
    expect(callTool(engine, 'get_body', { body: 'f' })).toEqual({ ok: false, error: expect.stringContaining("geometry: 'modelled'") });
    expect(callTool(engine, 'query', { query: 'body', args: { body: 'f' }, after: { type: 'setPose', values: { turn: 0 } } }).ok).toBe(true);
    expect(callTool(engine, 'get_body', { body: 'e' }).ok).toBe(true);
    // the sketch made again under its ID: execute says that it became the axis again
    answer = execute(engine, { type: 'batch', commands: [sketch('axes'), { type: 'addPoint', sketch: 'axes', id: 'pivot', x: 40, y: 30 }] });
    expect(answer.takenOver).toEqual(['axes', 'pivot']);
    expect(answer).not.toHaveProperty('jointErrors');
    // a body the link lists and the model does not have
    answer = execute(engine, { type: 'setSuppressed', id: 'f', suppressed: true });
    expect(answer.linksMissingBodies).toEqual([{ link: 'arm', missing: ['f'] }]);
    expect(ok(engine, 'get_model', { at: 'f' })).not.toHaveProperty('linksMissingBodies');
    // the description for the AI
    const text = apiText();
    expect(text).toContain('- mechanism (Mechanism): ');
    expect(text).toContain('  commands: setLink, removeLink, setJoint, removeJoint, setPose');
    expect(text).toContain('after: { type: "setPose", values: { elbow: 1.2 } }');
    expect(text).toContain("{ type: 'setPose'; values: Record<Id, number | Expr> }");

    // the drive of a joint (5b): in get_model as stored, and a field that fails in `jointDriveErrors`, not in `jointErrors`
    execute(engine, { type: 'setSuppressed', id: 'f', suppressed: false });
    answer = execute(engine, { type: 'batch', commands: [{ type: 'setParameter', name: 'torque', expr: '800' }, { type: 'setJoint', id: 'turn', joint: { type: 'revolute', parent: 'base', child: 'arm', axis: { kind: 'sketchPoint', sketch: 'axes', point: 'pivot' }, lower: 'deg(-180)', upper: 'deg(180)', value: 0, effort: 'torque', velocity: 3 } }] });
    expect(ok(engine, 'get_model').mechanism.joints[0]).toMatchObject({ effort: 800, velocity: 3, expressions: { effort: 'torque' } });
    answer = execute(engine, { type: 'removeParameter', name: 'torque' });
    expect(answer).not.toHaveProperty('jointErrors');
    expect(answer.jointDriveErrors).toEqual([{ joint: 'turn', field: 'effort', message: expect.stringContaining('torque') }]);
    expect(ok(engine, 'get_model').mechanism.joints[0]).not.toHaveProperty('status');
    expect(ok(engine, 'get_model', { at: 'f' })).not.toHaveProperty('jointDriveErrors');
  });

  it('an invalid command does not change the document and returns the reason; preview does not write; undo and redo', () => {
    const engine = newEngine();
    rectangle(engine, true);
    const before = engine.save();
    // an invalid command is an error of the call: the client gets it with the error flag
    expect(callTool(engine, 'execute', { command: constrain('h1', { type: 'vertical', line: 'ab' }) })).toEqual({ ok: false, error: 'invalidCommand: addConstraint.id: the ID "h1" is already in the document' });
    expect(callTool(engine, 'execute', { command: { type: 'batch', commands: [constrain('x', { type: 'parallel', a: 'ab', b: 'cd' }), constrain('y', { type: 'nope', a: 'ab' } as never)] } })).toEqual({
      ok: false,
      error: expect.stringMatching(/^invalidCommand: .*unknown constraint "nope" \(the command of the batch with the index 1\)$/),
    });
    expect(callTool(engine, 'preview', { command: { type: 'nope' } })).toMatchObject({ ok: false, error: expect.stringMatching(/^invalidCommand: /) });
    expect(ok(engine, 'preview', { command: { type: 'setConstraintValue', sketch: 's', id: 'w', value: 55 } })).toMatchObject({ ok: true });
    expect(engine.save()).toBe(before);
    execute(engine, { type: 'setConstraintValue', sketch: 's', id: 'w', value: 55 });
    expect(ok(engine, 'undo').canRedo).toBe(true);
    expect(engine.save()).toBe(before);
    ok(engine, 'redo');
    expect(JSON.parse(engine.save()).features[0].constraints.w.value).toBe(55);
  });

  it('parameters and checks: get_parameters, expressions in fields and what execute reports in addition', () => {
    const engine = newEngine();
    rectangle(engine, true);
    const param = (name: string, expr: string): Command => ({ type: 'setParameter', name, expr });
    expect(execute(engine, { type: 'batch', commands: [param('width', '40'), param('height', 'width / 2'), { type: 'setCheck', name: 'wider than tall', expr: 'width > height' }] })).not.toHaveProperty('failedChecks');
    execute(engine, { type: 'setConstraintValue', sketch: 's', id: 'w', value: 'width' });
    expect(ok(engine, 'get_parameters')).toEqual({
      parameters: [
        { name: 'width', expr: '40', value: 40 },
        { name: 'height', expr: 'width / 2', value: 20 },
      ],
      checks: [{ name: 'wider than tall', expr: 'width > height', status: 'ok' }],
    });
    // the dimension's expression shows on the constraint and on the feature
    expect(ok(engine, 'get_sketch', { sketch: 's' }).constraints.find((c: { id: string }) => c.id === 'w')).toMatchObject({ value: 40, expressions: { value: 'width' } });
    expect(ok(engine, 'get_model').features[0].expressions).toEqual({ 'constraints/w/value': 'width' });
    expect(ok(engine, 'get_sketch', { sketch: 's' }).constraints.find((c: { id: string }) => c.id === 'h')).not.toHaveProperty('expressions');
    expect(ok(engine, 'get_model').parameters).toEqual({ width: 40, height: 20 });

    // a failed check and a parameter in error are not a feature state: execute reports them separately
    const failed = execute(engine, param('height', 'width * 2'));
    expect(failed.failedChecks).toEqual([{ name: 'wider than tall', expr: 'width > height', status: 'failed' }]);
    expect(failed.problems).toEqual([]);
    const broken = execute(engine, { type: 'removeParameter', name: 'width' });
    expect(broken.parameterErrors).toEqual([{ name: 'height', expr: 'width * 2', error: 'unknown name "width"' }]);
    expect(broken.failedChecks).toMatchObject([{ status: 'error' }]);
    expect(broken.problems).toMatchObject([{ id: 's', status: 'warning', warnings: [{ code: 'invalidExpression' }], fieldErrors: { 'constraints/w/value': 'unknown name "width"' } }]);
    expect(ok(engine, 'get_model').parameterErrors).toHaveLength(1);
    expect(ok(engine, 'undo')).not.toHaveProperty('parameterErrors');

    // a rejected expression says where the error is
    expect(callTool(engine, 'execute', { command: { type: 'setConstraintValue', sketch: 's', id: 'w', value: 'width *' } })).toEqual({
      ok: false,
      error: 'invalidCommand: setConstraintValue.value: expression "width *": the expression is incomplete (character 8 of the expression)',
    });
    expect(callTool(engine, 'execute', { command: { type: 'setConstraintValue', sketch: 's', id: 'w', value: 'nothing' } })).toMatchObject({ ok: false, error: expect.stringMatching(/unknown name "nothing"/) });
  });

  it('the API description contains the expression syntax and numeric fields from the engine catalogs', () => {
    const description = apiText();
    expect(description).toContain('# Expressions');
    expect(description).toContain('- deg(x): Degrees to radians');
    expect(description).toContain('- atan2(y, x): ');
    expect(description).toContain('- min(a, b, …): ');
    expect(description).toContain('- pi: ');
    expect(description).toContain('- extrude: extent/distance (Distance, mm, non-zero (only when extent/type is distance))');
    expect(description).toContain('- plane: offset (Offset, mm, any)');
    expect(description).toContain('- sketch, constraint angle: constraints/<id>/value (Angle, rad, in the interval (−π, π] (driving dimension only))');
    expect(description).toContain("| { type: 'setParameter'; name: string; expr: Expr; index?: number }");
    // every value of a constraint in the catalog has its field: the value of a dimension, the coordinates of a fixed point
    const fields = apiDescription().numericFields;
    for (const [type, spec] of Object.entries(CONSTRAINTS)) expect(fields.some((field) => field.owner === `sketch, constraint ${type}`), type).toBe(spec.values !== undefined);
    expect(fields.filter((field) => field.owner === 'sketch, constraint fixed').map((field) => [field.path, field.description])).toEqual([
      ['constraints/<id>/x', 'X, mm, any'],
      ['constraints/<id>/y', 'Y, mm, any'],
    ]);
    expect(description).toContain('- fixed (Fixed point) { point: point; x: any, mm; y: any, mm }');
    expect(description).toContain('- equalRadius (Equal radius) { a: circle | arc, b: circle | arc }');
  });

  it('errors of a call come back as text, not as an exception', () => {
    const engine = newEngine();
    rectangle(engine, true);
    const error = (name: string, args: Record<string, unknown> = {}) => {
      const outcome = callTool(engine, name, args);
      expect(outcome.ok, name).toBe(false);
      return outcome.ok ? '' : outcome.error;
    };
    expect(error('nope')).toMatch(/unknown tool/);
    expect(error('get_sketch', {})).toMatch(/argument "sketch"/);
    expect(error('get_sketch', { sketch: 'nope' })).toMatch(/the sketch "nope"/);
    expect(error('get_sketch', { sketch: 'constructor' })).toMatch(/the sketch "constructor"/);
    expect(error('explain_constraint', { sketch: 's', constraint: 'toString' })).toMatch(/the constraint "toString"/);
    expect(error('get_body', { body: 'e' })).toMatch(/the body "e"/);
    expect(error('get_model', { at: 'nope' })).toMatch(/feature "nope"/);
    expect(error('get_document', { feature: 'nope' })).toMatch(/feature "nope"/);
    expect(error('execute', {})).toMatch(/argument "command"/);
    expect(error('execute', { command: 'addPoint' })).toMatch(/argument "command"/);
    expect(callTool(newEngine(), 'undo')).toEqual({ ok: false, error: 'there is nothing to undo' });
    expect(callTool(newEngine(), 'redo')).toEqual({ ok: false, error: 'there is nothing to redo' });
  });
});

// D70: a spline as the AI meets it: the curve and its comment in describe_api, where it runs in
// get_sketch, and why a profile with a spline is invalid in the query of the contacts.
describe('a spline over MCP (D70)', () => {
  const points = (list: [string, number, number][]): Command[] => list.map(([id, x, y]) => ({ type: 'addPoint', sketch: 's', id, x, y }));
  it('describe_api names the curve and says where it runs', () => {
    const description = apiText();
    expect(description).toContain("{ type: 'spline'; points: Id[] }");
    expect(description).toContain('`get_sketch` says where the curve');
  });

  it('get_sketch lists the control points of the grip, the five points it passes and its box', () => {
    const engine = newEngine();
    execute(engine, sketch('s'));
    execute(engine, {
      type: 'batch',
      commands: [
        ...points([
          ['a2', 42, 5],
          ['g1', 42, 15],
          ['g2', 38, 27],
          ['g3', 42, 39],
          ['a3', 42, 49],
        ]),
        { type: 'addCurve', sketch: 's', id: 'c2', curve: { type: 'spline', points: ['a2', 'g1', 'g2', 'g3', 'a3'] } },
      ],
    });
    const detail = ok(engine, 'get_sketch', { sketch: 's' });
    expect(detail.curves).toEqual([
      {
        id: 'c2',
        type: 'spline',
        points: ['a2', 'g1', 'g2', 'g3', 'a3'],
        through: [
          [42, 5],
          [41, 17.5],
          [40, 27],
          [41, 36.5],
          [42, 49],
        ],
        box: [40, 5, 42, 49],
      },
    ]);
  });

  // The review of the implementation (deviation 2, accepted): `through` and `box` are at the
  // positions `at` of the points shows, so an unsolved sketch lists them too.
  it('get_sketch of an unsolved sketch gives through and box at the positions at of the control points shows', () => {
    const engine = newEngine();
    execute(engine, sketch('s'));
    execute(engine, {
      type: 'batch',
      commands: [
        ...points([
          ['a2', 42, 5],
          ['g1', 42, 15],
          ['g2', 38, 27],
          ['g3', 42, 39],
          ['a3', 42, 49],
        ]),
        { type: 'addCurve', sketch: 's', id: 'c2', curve: { type: 'spline', points: ['a2', 'g1', 'g2', 'g3', 'a3'] } },
        constrain('d1', { type: 'distance', a: 'a2', b: 'a3', value: 44, driving: true }),
        constrain('d2', { type: 'horizontalDistance', a: 'a2', b: 'a3', value: 0, driving: true }),
        constrain('d3', { type: 'verticalDistance', a: 'a2', b: 'a3', value: 40, driving: true }),
      ],
    });
    const detail = ok(engine, 'get_sketch', { sketch: 's' });
    expect(detail.diagnosis.status).toBe('conflict');
    const at = (id: string): [number, number] => {
      const p = detail.points.find((q: { id: string }) => q.id === id).at;
      return Array.isArray(p) ? [p[0], p[1]] : [p.x, p.y];
    };
    const curve = detail.curves.find((c: { id: string }) => c.id === 'c2');
    expect(curve.through[0]).toEqual(at('a2'));
    expect(curve.through[curve.through.length - 1]).toEqual(at('a3'));
    // the joint of the two pieces, a quarter of g1, half of g2 and a quarter of g3
    const [g1, g2, g3] = [at('g1'), at('g2'), at('g3')];
    expect(curve.through[2]).toEqual([(g1[0] + 2 * g2[0] + g3[0]) / 4, (g1[1] + 2 * g2[1] + g3[1]) / 4]);
    expect(curve.box).toHaveLength(4);
  });

  it('sketchContacts says that a spline crosses itself', () => {
    const engine = newEngine();
    execute(engine, sketch('s'));
    execute(engine, {
      type: 'batch',
      commands: [
        ...points([
          ['n1', 0, 0],
          ['n2', 30, 0],
          ['n3', 30, 20],
          ['n4', 10, 20],
          ['n5', 10, -10],
        ]),
        { type: 'addCurve', sketch: 's', id: 'k', curve: { type: 'spline', points: ['n1', 'n2', 'n3', 'n4', 'n5'] } },
      ],
    });
    const answer = ok(engine, 'query', { query: 'sketchContacts', args: { sketch: 's' } });
    expect(answer.valid).toBe(false);
    expect(answer.contacts).toHaveLength(1);
    expect(answer.contacts[0]).toMatchObject({ kind: 'crossing', curves: ['k', 'k'], fix: 'none' });
    expect(answer.reason).toMatch(/the spline "k" crosses or touches itself/);
  });
});

describe('new_document (D73)', () => {
  it('empties a document with a stored mesh and a stored document placed by features; changesDocument says when it changes', () => {
    const part = newEngine();
    const disc: Command = {
      type: 'batch',
      commands: [
        { type: 'addFeature', feature: { id: 's', type: 'sketch', plane: { kind: 'base', plane: 'XY' } } },
        { type: 'addCurve', sketch: 's', id: 'k', curve: { type: 'circle', center: 'origin' }, radius: 5 },
        { type: 'addFeature', feature: { id: 'a', type: 'extrude', profile: { type: 'regions', sketch: 's', regions: [{ outerLoop: ['k'] }] }, extent: { type: 'distance', start: 0, distance: 3 }, operation: 'new' } },
      ],
    };
    expect(part.execute(disc).ok).toBe(true);
    const imported = importMesh('stl', part.exportMesh('stl', ['a']));
    if (!imported.ok) throw new Error(imported.error.message);
    const engine = newEngine();
    expect(changesDocument(engine, 'new_document', { discard: true })).toBe(false);
    const placement = { frame: { kind: 'base', plane: 'XY' } };
    ok(engine, 'execute', {
      command: {
        type: 'batch',
        commands: [
          { type: 'addMesh', id: 'm', mesh: imported.mesh },
          { type: 'addDocument', id: 'd', document: JSON.parse(part.save()) },
          { type: 'addFeature', feature: { id: 'mf', type: 'mesh', mesh: 'm', placement } },
          { type: 'addFeature', feature: { id: 'ins', type: 'insert', document: 'd', placement } },
        ],
      },
    });
    expect(changesDocument(engine, 'new_document', {})).toBe(false);
    expect(changesDocument(engine, 'new_document', { discard: true })).toBe(true);
    const before = engine.save();
    expect(ok(engine, 'new_document', { discard: true })).toMatchObject({ discarded: { features: 2, meshes: 1, documents: 1 }, note: 'Discarded 2 features, 1 mesh, 1 document; undo brings them back.' });
    expect(JSON.parse(engine.save())).toEqual(JSON.parse(newEngine().save()));
    ok(engine, 'undo');
    expect(engine.save()).toBe(before);
  });
});

// D73: what the session that built a gearbox asked about the answers of MCP
describe('edges, one feature of get_model, and the facts in the answer of execute (D73)', () => {
  const box = (engine: Engine) => {
    ok(engine, 'execute', { command: { type: 'addFeature', feature: { id: 's', type: 'sketch', plane: { kind: 'base', plane: 'XY' } } } });
    ok(engine, 'sketch_tool', { sketch: 's', tool: 'rectangle', input: { center: { at: [0, 0], snap: { kind: 'point', id: 'origin' } }, width: 40, height: 30 } });
    return ok(engine, 'execute', { command: { type: 'addFeature', feature: { id: 'E', type: 'extrude', profile: { type: 'regions', sketch: 's', regions: [{ outerLoop: ['c1', 'c2', 'c3', 'c4'] }] }, extent: { type: 'distance', start: 0, distance: 10 }, operation: 'new' } } });
  };

  it('an edge is taken with its two faces in either order and stored in one order', () => {
    const engine = newEngine();
    box(engine);
    const [cap, side] = [{ feature: 'E', role: 'endCap' }, { feature: 'E', role: 'side', curve: 'c1' }];
    const chamfer = (id: string, a: object, b: object) => ok(engine, 'preview', { command: { type: 'addFeature', feature: { id, type: 'chamfer', body: 'E', edges: [{ a, b }], distance: 1 } } });
    expect(chamfer('ch1', cap, side)).toMatchObject({ problems: [] });
    expect(chamfer('ch1', side, cap)).toMatchObject({ problems: [] });
    ok(engine, 'execute', { command: { type: 'addFeature', feature: { id: 'ch', type: 'chamfer', body: 'E', edges: [{ a: side, b: cap }], distance: 1 } } });
    const stored = ok(engine, 'get_document', { feature: 'ch' }).edges;
    ok(engine, 'undo');
    ok(engine, 'execute', { command: { type: 'addFeature', feature: { id: 'ch', type: 'chamfer', body: 'E', edges: [{ a: cap, b: side }], distance: 1 } } });
    expect(ok(engine, 'get_document', { feature: 'ch' }).edges).toEqual(stored);
    // a projected edge and a query take either order as well
    const projected = (edge: object) => {
      ok(engine, 'execute', { command: { type: 'batch', commands: [{ type: 'addFeature', feature: { id: 'top', type: 'sketch', plane: { kind: 'plane', feature: 'pl' } }, index: 3 }, { type: 'addExternal', sketch: 'top', id: 'x', ref: { type: 'edge', body: 'E', edge, kind: 'line' } }] } });
      const entry = ok(engine, 'get_document', { feature: 'top' }).external.x;
      ok(engine, 'undo');
      return entry;
    };
    ok(engine, 'execute', { command: { type: 'addFeature', feature: { id: 'pl', type: 'plane', base: { kind: 'base', plane: 'XY' }, offset: 15 }, index: 2 } });
    expect(projected({ a: side, b: cap })).toEqual(projected({ a: cap, b: side }));
    const measure = (edge: object) => ok(engine, 'query', { query: 'measure', args: { from: { kind: 'edge', body: 'E', edge }, to: { kind: 'face', body: 'E', face: { feature: 'E', role: 'startCap' } } }, at: 'E', geometry: 'modelled' });
    expect(measure({ a: side, b: cap })).toEqual(measure({ a: cap, b: side }));
  });

  it('get_model of some features; the facts of the features a command added or changed in its answer', () => {
    const engine = newEngine();
    box(engine);
    ok(engine, 'execute', { command: { type: 'addFeature', feature: { id: 'gs', type: 'sketch', plane: { kind: 'base', plane: 'XY' } } } });
    ok(engine, 'execute', { command: { type: 'addCurve', sketch: 'gs', id: 'pitch', curve: { type: 'circle', center: 'origin', construction: true }, radius: 9 } });
    const gear = { type: 'addFeature', feature: { id: 'g', type: 'extrude', profile: { type: 'generated', generator: 'involuteGear', sketch: 'gs', operands: { circle: 'pitch' }, params: { teeth: 18 } }, extent: { type: 'distance', start: 20, distance: 5 }, operation: 'new' } };
    // only the feature the command added, with its facts; the box it did not touch has none
    const made = ok(engine, 'execute', { command: gear });
    expect(Object.keys(made.facts)).toEqual(['g']);
    expect(made.facts.g).toMatchObject({ module: 1, teeth: 18, pitchDiameter: 18 });
    expect(made.factsNotListed).toBeUndefined();
    expect(ok(engine, 'preview', { command: { type: 'setField', feature: 'g', path: 'profile/params/teeth', value: 20 } }).facts.g).toMatchObject({ teeth: 20 });
    // a command that touches no feature with facts says none
    expect(ok(engine, 'execute', { command: { type: 'setParameter', name: 'p', expr: '1' } })).not.toHaveProperty('facts');
    // one feature of the model, with the bodies it makes
    const one = ok(engine, 'get_model', { features: ['g'] });
    expect(Object.keys(one)).toEqual(['features', 'bodies']);
    expect(one.features).toEqual([ok(engine, 'get_model').features.find((f: { id: string }) => f.id === 'g')]);
    expect(one.bodies.map((body: { id: string }) => body.id)).toEqual(['g']);
    expect(ok(engine, 'get_model', { features: ['s', 'E'] }).features.map((f: { id: string }) => f.id)).toEqual(['s', 'E']);
    expect(callTool(engine, 'get_model', { features: ['g'], at: 'E' })).toEqual({ ok: false, error: 'argument "features": the state has no feature "g"; it has s, E' });
    expect(callTool(engine, 'get_model', { features: [] })).toEqual({ ok: false, error: 'argument "features": a list of feature IDs that is not empty is expected' });
  });
});

// D80: a sketch of which a part makes no valid loops: a square that stands, and two crossing lines
// apart from it; an extrusion over the square is built.
describe('a partly invalid sketch (D80)', () => {
  function partly(): Engine {
    const engine = newEngine();
    const at = (id: string, x: number, y: number): Command => ({ type: 'addPoint', sketch: 's', id, x, y });
    const line = (id: string, a: string, b: string): Command => ({ type: 'addCurve', sketch: 's', id, curve: { type: 'line', a, b } });
    execute(engine, {
      type: 'batch',
      commands: [
        sketch('s'),
        ...(['p1', 'p2', 'p3', 'p4'] as const).map((id, i) => at(id, [0, 10, 10, 0][i], [0, 0, 10, 10][i])),
        line('a', 'p1', 'p2'),
        line('b', 'p2', 'p3'),
        line('c', 'p3', 'p4'),
        line('d', 'p4', 'p1'),
        at('x1', 20, 0),
        at('x2', 30, 10),
        at('y1', 20, 10),
        at('y2', 30, 0),
        line('x', 'x1', 'x2'),
        line('y', 'y1', 'y2'),
        { type: 'addFeature', feature: { id: 'e', name: 'e', suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: 's', regions: [{ outerLoop: ['a', 'b', 'c', 'd'] }] }, extent: { type: 'distance', start: 0, distance: 2 }, operation: 'new' } },
      ],
    });
    return engine;
  }

  it('get_sketch lists the regions that stand and the curves that make none, with the advice', () => {
    const shown = ok(partly(), 'get_sketch', { sketch: 's' });
    expect(shown.profileValid).toBe(false);
    expect(shown.invalidCurves).toEqual(['x', 'y']);
    expect(shown.regions).toEqual([{ ref: { outerLoop: ['a', 'b', 'c', 'd'] }, area: 100, holes: 0 }]);
    expect(shown.advice).toContain('Part of the profile is invalid: invalidCurves are the curves of the parts that make no valid loops (some of them cross, touch, lie on each other or have no length, or their polygons are too thin for the chord tolerance); the query sketchContacts says which and where. The regions listed can be extruded; a region those curves bound, or one they lie in (unless their part has no extent: a point is no hole), cannot.');
  });

  it('get_model counts the curves that make no loops beside the regions that stand; the extrusion is built', () => {
    const engine = partly();
    const model = ok(engine, 'get_model');
    expect(model.features.find((f: { id: string }) => f.id === 's')).toMatchObject({ profileValid: false, regions: 1, invalidCurves: 2 });
    expect(model.features.find((f: { id: string }) => f.id === 'e')).toMatchObject({ status: 'ok' });
    expect(model.bodies[0].volume).toBeCloseTo(200, 6);
    // a valid sketch has no count
    execute(engine, { type: 'removeEntity', sketch: 's', id: 'y' });
    expect(ok(engine, 'get_model').features.find((f: { id: string }) => f.id === 's').invalidCurves).toBeUndefined();
  });

  it('the conventions say that the regions listed can be extruded', () => {
    expect(ok(newEngine(), 'describe_api', { section: 'conventions' })).toContain(
      'A sketch may hold several outlines: when some of its curves make no valid loops (`profileValid: false`, the curves in `invalidCurves`), the regions get_sketch still lists can be extruded, and only a feature over a region those curves bound, or that they lie in (unless their part has no extent: a point, such as a circle of radius 0, is no hole), ends in invalidProfile (the query sketchContacts says where).',
    );
  });
});

// D84: a feature switched by a parameter through a condition in `suppressed`.
describe('a condition of the suppression (D84)', () => {
  // the rectangle 40 × 30 extruded, and a sketch on its top
  function switched(engine: Engine = newEngine()): Engine {
    rectangle(engine, true);
    execute(engine, {
      type: 'batch',
      commands: [
        { type: 'setParameter', name: 'lip', expr: '1' },
        { type: 'addFeature', feature: { id: 'e', type: 'extrude', profile: { type: 'regions', sketch: 's', regions: [{ outerLoop: ['ab', 'bc', 'cd', 'da'] }] }, extent: { type: 'distance', start: 0, distance: 10 }, operation: 'new' } },
        { type: 'addFeature', feature: { id: 'top', type: 'sketch', plane: { kind: 'face', body: 'e', face: { feature: 'e', role: 'endCap' } } } },
      ],
    });
    return engine;
  }

  it('execute of setSuppressed with a condition; get_model shows it under expressions.suppressed', () => {
    const engine = switched();
    const answer = execute(engine, { type: 'setSuppressed', id: 'e', suppressed: 'lip == 0' });
    expect(answer.problems).toEqual([{ id: 'top', name: 'top', status: 'warning', warnings: [{ code: 'unconditionalDependent', message: expect.stringMatching(/\("e" at plane\)$/), refs: ['e'] }] }]);
    expect(ok(engine, 'get_model').features.find((f: { id: string }) => f.id === 'e')).toMatchObject({ status: 'ok', expressions: { suppressed: 'lip == 0' } });
    // the member given its condition: the warning is gone in the next answer
    expect(execute(engine, { type: 'setSuppressed', id: 'top', suppressed: 'lip == 0' }).problems).toEqual([]);
    expect(execute(engine, { type: 'setParameter', name: 'lip', expr: '0' }).problems).toEqual([]);
    const model = ok(engine, 'get_model');
    expect(model.features.find((f: { id: string }) => f.id === 'e')).toMatchObject({ status: 'suppressed', expressions: { suppressed: 'lip == 0' } });
    expect(model.bodies).toEqual([]);
    // a number as the condition: an error of the call with the hint
    expect(callTool(engine, 'execute', { command: { type: 'setSuppressed', id: 'e', suppressed: 'lip' } })).toEqual({ ok: false, error: expect.stringContaining('for a parameter n as a switch write n != 0') });
  });

  it('describe_api: the command, the conventions, the modelling entry, the section leads', () => {
    const engine = newEngine();
    const command: string = ok(engine, 'describe_api', { command: 'setSuppressed' });
    expect(command).toContain("| { type: 'setSuppressed'; id: Id; suppressed: boolean | Expr }");
    expect(command).toContain('// The suppression of a feature (D84). A boolean suppresses the feature or not by hand and removes');
    expect(command).toContain('condition the feature has, sent again, changes nothing. setField and updateFeature do not set it.');
    const conventions: string = ok(engine, 'describe_api', { section: 'conventions' });
    expect(conventions).toContain('and so may `suppressed` (false; it also takes a condition, see Parameters)');
    expect(conventions).toContain('A feature is switched by a parameter with a condition in `suppressed`: `{ type: "setSuppressed", id, suppressed: "lip == 0" }`, or the field in addFeature.');
    expect(conventions).toContain('A boolean sent to `suppressed` removes the condition: to switch such a feature on or off, change the parameter.');
    const modelling: string = ok(engine, 'describe_api', { section: 'modelling' });
    // the lead of the section, in the index
    expect(ok(engine, 'describe_api')).toContain('combine, mirrors and projections in a sketch, variants by a switch.');
    expect(modelling).toContain('Variants of one part (with a lip and without, magnets or not)');
    expect(modelling).toContain('The condition is the switch of the group, never a constant.');
    expect(modelling).toContain('step each switch through its values: execute setParameter, read `bodies` of get_model (their count and the volume of each), then set the parameter back');
    expect(conventions).toContain('ends in brokenReference while it is off (a sketch that only projects from it, and a gear meshed with it, warn instead).');
    expect(modelling).toContain('If it must exist in every variant (a sketch whose regions the base body is made of), do not: take the reference out instead');
    expect(ok(engine, 'describe_api', { section: 'numeric-fields' })).toContain('One key of `expressions` is no numeric field: `suppressed`, the condition of the suppression, which the command setSuppressed sets and setField does not take.');
    // the warning with its comment in the types
    expect(ok(engine, 'describe_api', { type: 'WarningCode' })).toContain("| 'unconditionalDependent'");
  });
});

describe('threads through the tools (D76)', () => {
  it('get_model and get_body list the threads of a body; check_interference lists a threaded pair; the API describes the feature', () => {
    const engine = newEngine();
    const disc = (s: string, id: string, x: number, r: number): Command[] => [
      { type: 'addFeature', feature: { id: s, name: s, suppressed: false, type: 'sketch', plane: { kind: 'base', plane: 'XY' }, points: {}, radii: {}, curves: {}, constraints: {}, external: {}, solved: { inputs: '', external: {} } } },
      { type: 'addPoint', sketch: s, id: `${id}c`, x, y: 0 },
      { type: 'addConstraint', sketch: s, id: `${id}f`, constraint: { type: 'fixed', point: `${id}c`, x, y: 0 } },
      { type: 'addCurve', sketch: s, id, curve: { type: 'circle', center: `${id}c` }, radius: r },
      { type: 'addConstraint', sketch: s, id: `${id}r`, constraint: { type: 'radius', curve: id, value: r, driving: true } },
    ];
    const extrude = (id: string, s: string, curve: string, start: number, distance: number, operation: 'new' | 'cut', targets?: string[]): Command => ({ type: 'addFeature', feature: { id, name: id, suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: s, regions: [{ outerLoop: [curve] }] }, extent: { type: 'distance', start, distance }, operation, ...(targets ? { targets } : {}) } });
    execute(engine, {
      type: 'batch',
      commands: [
        ...disc('s1', 'nut', 0, 10),
        extrude('plate', 's1', 'nut', 0, 8, 'new'),
        ...disc('s2', 'b', 0, 2.5),
        extrude('bore', 's2', 'b', -1, 10, 'cut', ['plate']),
        { type: 'addFeature', feature: { id: 'm6', name: 'm6', suppressed: false, type: 'thread', body: 'plate', faces: [{ feature: 'bore', role: 'side', curve: 'b' }], modelled: false, diameter: 6, pitch: 1, hand: 'right', direction: 'backward', label: 'M6' } },
        ...disc('s3', 'r', 0, 3),
        extrude('bolt', 's3', 'r', -2, 12, 'new'),
      ],
    });
    const model = ok(engine, 'get_model');
    expect(model.bodies.find((b: { id: string }) => b.id === 'plate').threads).toEqual(['M6, internal, cosmetic, on bore/side/b (m6)']);
    expect(model.bodies.find((b: { id: string }) => b.id === 'bolt')).not.toHaveProperty('threads');
    const body = ok(engine, 'get_body', { body: 'plate' });
    expect(body.threads).toHaveLength(1);
    expect(body.threads[0]).toMatchObject({ line: 'M6, internal, cosmetic, on bore/side/b (m6)', feature: 'm6', internal: true, radius: 2.5, from: 0, to: 8 });
    const report = ok(engine, 'check_interference');
    expect(report.pairs).toEqual([]);
    expect(report.threaded).toEqual([{ a: 'bolt', b: 'plate', volume: expect.any(Number), threads: [{ feature: 'm6', face: { feature: 'bore', role: 'side', curve: 'b' }, body: 'plate' }] }]);
    expect(String(report.threaded[0].volume).replace('.', '').length).toBeLessThanOrEqual(7);
    expect(JSON.stringify(ok(engine, 'describe_api', { type: 'ThreadFeature' }))).toMatch(/copies/);
    expect(ok(engine, 'query', { query: 'hardwareHole', args: { use: 'tapped', size: 'M6' } })).toMatchObject({ shape: { type: 'plain', diameter: 5 }, thread: { diameter: 6, pitch: 1, label: 'M6' } });
  });
});

// O1 of the run of SolidCraft's reference parts: the chord tolerance had no command (D93)
describe('the chord tolerance set by setSettings (D93)', () => {
  const cylinder: Command = {
    type: 'batch',
    commands: [
      { type: 'addFeature', feature: { id: 's', type: 'sketch', plane: { kind: 'base', plane: 'XY' } } } as never,
      { type: 'addCurve', sketch: 's', id: 'k', curve: { type: 'circle', center: 'origin' }, radius: 5 },
      { type: 'addFeature', feature: { id: 'cyl', type: 'extrude', profile: { type: 'regions', sketch: 's', regions: [{ outerLoop: ['k'] }] }, extent: { type: 'distance', start: 0, distance: 10 }, operation: 'new' } } as never,
    ],
  };
  const exact = Math.PI * 25 * 10;

  it('the repro: the cylinder of radius 5 within 1e-3 after the command, get_model shows the setting, undo brings 0.01 back, the saved file holds it', () => {
    const engine = newEngine();
    execute(engine, cylinder);
    const coarse: number = ok(engine, 'get_body', { body: 'cyl' }).volume;
    expect((exact - coarse) / exact).toBeGreaterThan(1e-3);
    expect(ok(engine, 'get_model').settings).toEqual({ chordTolerance: 0.01 });
    expect(changesDocument(engine, 'execute', { command: { type: 'setSettings', chordTolerance: 0.001 } })).toBe(true);
    expect(changesDocument(engine, 'execute', { command: { type: 'setSettings', chordTolerance: 0.01 } })).toBe(false);
    expect(execute(engine, { type: 'setSettings', chordTolerance: 0.001 })).toMatchObject({ ok: true });
    const fine: number = ok(engine, 'get_body', { body: 'cyl' }).volume;
    expect((exact - fine) / exact).toBeLessThan(1e-3);
    expect(ok(engine, 'get_model').settings).toEqual({ chordTolerance: 0.001 });
    expect(JSON.parse(engine.save()).settings).toEqual({ chordTolerance: 0.001 });
    // a value out of the range is refused and changes nothing
    expect(callTool(engine, 'execute', { command: { type: 'setSettings', chordTolerance: 0.00001 } })).toMatchObject({ ok: false, error: expect.stringContaining('setSettings.chordTolerance: the value 0.00001 is not in the interval [0.0001, 1]') });
    ok(engine, 'undo');
    expect(ok(engine, 'get_model').settings).toEqual({ chordTolerance: 0.01 });
    expect(ok(engine, 'get_body', { body: 'cyl' }).volume).toBe(coarse);
  });

  it('describe_api: the command says what the tolerance is and what it costs; the conventions name it', () => {
    const engine = newEngine();
    const command: string = ok(engine, 'describe_api', { command: 'setSettings' });
    expect(command).toContain("| { type: 'setSettings'; chordTolerance?: number }");
    expect(command).toMatch(/setSettings changes the settings of the document/);
    expect(command).toMatch(/\[0\.0001, 1\]/);
    expect(command).toMatch(/ten times per decimal place/);
    expect(apiText()).toContain('The command `{ type: "setSettings", chordTolerance: 0.001 }` changes it (mm, in the interval [0.0001, 1])');
  });

  it('new_document brings the settings back to their defaults in the one undo step, with or without content', () => {
    const engine = newEngine();
    execute(engine, { type: 'setSettings', chordTolerance: 0.002 });
    // nothing but a setting: no discard needed
    expect(changesDocument(engine, 'new_document', {})).toBe(true);
    expect(ok(engine, 'new_document')).toMatchObject({ discarded: {}, note: 'The document was empty. Its chord tolerance went back to 0.01 mm. Undo brings the old value back.' });
    expect(JSON.parse(engine.save())).toEqual(JSON.parse(newEngine().save()));
    expect(changesDocument(engine, 'new_document', {})).toBe(false);
    ok(engine, 'undo');
    expect(ok(engine, 'get_model').settings).toEqual({ chordTolerance: 0.002 });
    // with content: discard is needed, and the note says both
    execute(engine, cylinder);
    expect(changesDocument(engine, 'new_document', {})).toBe(false);
    expect(callTool(engine, 'new_document', {})).toMatchObject({ ok: false });
    const before = engine.save();
    expect(ok(engine, 'new_document', { discard: true })).toMatchObject({ discarded: { features: 2 }, note: 'Discarded 2 features; undo brings them back. Its chord tolerance went back to 0.01 mm.' });
    expect(JSON.parse(engine.save())).toEqual(JSON.parse(newEngine().save()));
    ok(engine, 'undo');
    expect(engine.save()).toBe(before);
  });
});
