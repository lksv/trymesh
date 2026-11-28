// The shapes of the sweep of the sketch tool `offset` (D81; docs/gridfinity/m6-sketch-offset-tool.md,
// section 7): each fully constrained in the sketch `S`, its sizes and its place parameters of the
// document, with the steps of the outline the sweep takes from its base. Shared by the tests of the
// scheme (sketch-offset.test.ts) and the sweep (sketch-offset-sweep.test.ts).
import { type Command, type Constraint, type Engine, type Id, type SketchFeature, type SketchResult, type SketchToolInputs, type SketchToolName, type SketchToolResult, freshIds, sketchTool } from '@trymesh/engine';
import { XY, addSketch, batch, constrain, newEngine, run } from './kit';

export type Made = Extract<SketchToolResult, { ok: true }>;
export type Vec = [number, number];
export type Params = Record<string, number>;

export const sketchOf = (engine: Engine, id: Id = 'S'): SketchFeature => engine.getState().document.features.find((f) => f.id === id) as SketchFeature;
export const solved = (engine: Engine, id: Id = 'S'): SketchResult => engine.getState().evaluation.features[id].sketch as SketchResult;
export const at = (engine: Engine, id: Id): Vec => [solved(engine).points[id].x, solved(engine).points[id].y];

// Runs a tool of the engine in `S` with the values of the parameters, IDs under `prefix`.
export function tool<K extends SketchToolName>(engine: Engine, name: K, input: SketchToolInputs[K], prefix = ''): SketchToolResult {
  const state = engine.getState();
  return sketchTool(name, { sketch: sketchOf(engine), result: solved(engine), parameters: state.evaluation.parameters, document: state.document, features: state.evaluation.features }, input, freshIds(state.document, prefix));
}
export function drawn<K extends SketchToolName>(engine: Engine, name: K, input: SketchToolInputs[K], prefix = ''): Made {
  const made = tool(engine, name, input, prefix);
  if (!made.ok) throw new Error(`${name}: ${made.message}`);
  run(engine, batch(...made.commands));
  return made;
}

const S = 'S';
const point = (id: Id, x: number, y: number): Command => ({ type: 'addPoint', sketch: S, id, x, y });
const line = (id: Id, a: Id, b: Id): Command => ({ type: 'addCurve', sketch: S, id, curve: { type: 'line', a, b } });
const arc = (id: Id, center: Id, start: Id, end: Id): Command => ({ type: 'addCurve', sketch: S, id, curve: { type: 'arc', center, start, end } });
const held = (id: Id, constraint: Constraint): Command => constrain(S, id, constraint);
const dim = (id: Id, shape: Record<string, unknown>, value: string): Command => ({ type: 'addConstraint', sketch: S, id, constraint: { ...shape, value, driving: true } } as Command);
const fromOrigin = (p: Id): Command[] => [dim(`${p}mx`, { type: 'horizontalDistance', a: 'origin', b: p }, 'mx'), dim(`${p}my`, { type: 'verticalDistance', a: 'origin', b: p }, 'my')];

export interface Shape {
  base: Params;
  build(engine: Engine, p: Params): void;
  curve: Id; // a curve of the outline, named to the tool
  steps: Params[]; // the steps of the outline from the base, each one batch of setParameter
  distances?: number[]; // the base distances of the sweep (1 and 5 if not given)
}

function rectangle(engine: Engine, p: Params): void {
  run(engine, batch(
    point('r1', p.mx, p.my), point('r2', p.mx + p.w, p.my), point('r3', p.mx + p.w, p.my + p.h), point('r4', p.mx, p.my + p.h),
    line('ra', 'r1', 'r2'), line('rb', 'r2', 'r3'), line('rc', 'r3', 'r4'), line('rd', 'r4', 'r1'),
    held('rh1', { type: 'horizontal', line: 'ra' }), held('rv1', { type: 'vertical', line: 'rb' }), held('rh2', { type: 'horizontal', line: 'rc' }), held('rv2', { type: 'vertical', line: 'rd' }),
    dim('rw', { type: 'horizontalDistance', a: 'r1', b: 'r2' }, 'w'), dim('rh', { type: 'verticalDistance', a: 'r2', b: 'r3' }, 'h'), ...fromOrigin('r1'),
  ));
}
function triangle(engine: Engine, p: Params): void {
  run(engine, batch(
    point('t0', p.mx, p.my), point('t1', p.mx + p.w, p.my), point('t2', p.mx + p.a, p.my + p.h),
    line('tl0', 't0', 't1'), line('tl1', 't1', 't2'), line('tl2', 't2', 't0'),
    held('th', { type: 'horizontal', line: 'tl0' }),
    dim('tw', { type: 'horizontalDistance', a: 't0', b: 't1' }, 'w'), dim('ta', { type: 'horizontalDistance', a: 't0', b: 't2' }, 'a'), dim('tz', { type: 'verticalDistance', a: 't0', b: 't2' }, 'h'), ...fromOrigin('t0'),
  ));
}
function hexagon(heldSide: boolean) {
  return (engine: Engine, p: Params): void => {
    run(engine, batch(point('hc', p.mx, p.my), ...fromOrigin('hc')));
    const made = drawn(engine, 'polygon', { center: { at: [p.mx, p.my], snap: { kind: 'point', id: 'hc' } }, vertex: { at: [p.mx + p.s / 2, p.my] }, sides: 6, sizeKind: 'circumscribed', size: 's' }, 'h');
    run(engine, heldSide ? held('hh', { type: 'horizontal', line: made.ids.lines[1] }) : held('hl', { type: 'horizontalPoints', a: made.ids.points[0], b: 'hc' }));
  };
}
function slot(tilted: boolean) {
  return (engine: Engine, p: Params): void => {
    const [lx, ly] = tilted ? [p.lx, p.ly] : [p.l, 0];
    const length = Math.hypot(lx, ly);
    const right: Vec = [(ly / length) * p.r, (-lx / length) * p.r];
    const c1: Vec = [p.mx, p.my];
    const c2: Vec = [p.mx + lx, p.my + ly];
    run(engine, batch(
      point('c1', ...c1), point('c2', ...c2),
      point('q1', c1[0] + right[0], c1[1] + right[1]), point('q2', c2[0] + right[0], c2[1] + right[1]), point('q3', c2[0] - right[0], c2[1] - right[1]), point('q4', c1[0] - right[0], c1[1] - right[1]),
      line('sl1', 'q1', 'q2'), arc('sa1', 'c2', 'q2', 'q3'), line('sl2', 'q3', 'q4'), arc('sa2', 'c1', 'q4', 'q1'),
      held('st1', { type: 'tangent', a: 'sl1', b: 'sa1' }), held('st2', { type: 'tangent', a: 'sl2', b: 'sa1' }), held('st3', { type: 'tangent', a: 'sl2', b: 'sa2' }), held('st4', { type: 'tangent', a: 'sl1', b: 'sa2' }),
      held('se', { type: 'equalRadius', a: 'sa1', b: 'sa2' }), dim('sr', { type: 'radius', curve: 'sa1' }, 'r'), ...fromOrigin('c1'),
      ...(tilted ? [dim('slx', { type: 'horizontalDistance', a: 'c1', b: 'c2' }, 'lx'), dim('sly', { type: 'verticalDistance', a: 'c1', b: 'c2' }, 'ly')] : [held('slv', { type: 'horizontalPoints', a: 'c1', b: 'c2' }), dim('sll', { type: 'horizontalDistance', a: 'c1', b: 'c2' }, 'l')]),
    ));
  };
}
const filleted = (build: (engine: Engine, p: Params) => void, corners: Id[], radius: string) => (engine: Engine, p: Params): void => {
  build(engine, p);
  drawn(engine, 'fillet', { corners, radius }, 'f');
};
const bin = (rounded: boolean) => (engine: Engine): void => {
  const made = drawn(engine, 'rectangle', { first: { at: [0, 0], snap: { kind: 'point', id: 'origin' } }, width: '42*u-0.5', height: '42*u-0.5' }, 'b');
  if (rounded) drawn(engine, 'fillet', { corners: made.ids.points, radius: 3.75 }, 'f');
};

// The steps of the rectangle (`R` of the design).
const R: Params[] = [
  ...[61, 65, 70, 90, 160, 260, 40, 20].map((w) => ({ w })),
  ...[45, 80, 240, 20].map((h) => ({ h })),
  { w: 90, h: 60 }, { w: 160, h: 140 }, { w: 260, h: 240 }, { w: 30, h: 20 },
  ...[5, -5, 30, -30, 500, -500, 1000, -1000].map((mx) => ({ mx })),
  { mx: 30, my: 30 }, { mx: 500, my: -500 }, { mx: -1000, my: 1000 },
  { mx: 500, w: 160, h: 140 },
];
const MOVES: Params[] = [{ mx: 5 }, { mx: 30 }, { mx: 500 }, { mx: -1000 }, { mx: 500, my: -500 }];
const PLACE = { mx: 0, my: 0 };

export const SHAPES: Record<string, Shape> = {
  rectangle: { base: { w: 60, h: 40, ...PLACE }, build: rectangle, curve: 'ra', steps: R },
  'rounded rectangle': { base: { w: 60, h: 40, ...PLACE, r: 6 }, build: filleted(rectangle, ['r1', 'r2', 'r3', 'r4'], 'r'), curve: 'ra', steps: [...R, { r: 3 }, { r: 12 }, { r: 12, w: 160, h: 140 }] },
  'two round corners': { base: { w: 60, h: 40, ...PLACE, r: 6 }, build: filleted(rectangle, ['r2', 'r3'], 'r'), curve: 'ra', steps: [...R, { r: 3 }, { r: 12 }] },
  bin: { base: { u: 1 }, build: bin(false), curve: 'bc1', steps: [2, 3, 5, 10].map((u) => ({ u })), distances: [0.95, 1.2, 2] },
  'bin from 3': { base: { u: 3 }, build: bin(false), curve: 'bc1', steps: [4, 1, 10].map((u) => ({ u })), distances: [0.95, 1.2, 2] },
  'rounded bin': { base: { u: 1 }, build: bin(true), curve: 'bc1', steps: [2, 3, 5, 10].map((u) => ({ u })), distances: [0.95, 1.2, 2] },
  'rounded bin from 3': { base: { u: 3 }, build: bin(true), curve: 'bc1', steps: [4, 1, 10].map((u) => ({ u })), distances: [0.95, 1.2, 2] },
  L: {
    base: { w: 60, h: 40, t: 15, ...PLACE },
    build: (engine, p) =>
      run(engine, batch(
        point('l0', p.mx, p.my), point('l1', p.mx + p.w, p.my), point('l2', p.mx + p.w, p.my + p.t), point('l3', p.mx + p.t, p.my + p.t), point('l4', p.mx + p.t, p.my + p.h), point('l5', p.mx, p.my + p.h),
        ...[0, 1, 2, 3, 4, 5].map((k) => line(`ll${k}`, `l${k}`, `l${(k + 1) % 6}`)),
        ...[0, 1, 2, 3, 4, 5].map((k) => held(`lhv${k}`, { type: k % 2 === 0 ? 'horizontal' : 'vertical', line: `ll${k}` })),
        dim('lw', { type: 'horizontalDistance', a: 'l0', b: 'l1' }, 'w'), dim('lh', { type: 'verticalDistance', a: 'l0', b: 'l5' }, 'h'),
        dim('lt1', { type: 'verticalDistance', a: 'l1', b: 'l2' }, 't'), dim('lt2', { type: 'horizontalDistance', a: 'l5', b: 'l4' }, 't'), ...fromOrigin('l0'),
      )),
    curve: 'll0',
    steps: [...R, { t: 5 }, { t: 30 }],
  },
  hexagon: {
    base: { s: 50, ...PLACE },
    build: hexagon(false),
    curve: 'hc2',
    steps: [...[55, 60, 75, 100, 200, 500, 30, 20].map((s) => ({ s })), ...MOVES.slice(0, 4), { mx: 500, my: -500 }, { s: 100, mx: 30 }, { s: 200, mx: -500, my: 500 }],
  },
  'hexagon with a side held': {
    base: { s: 50, ...PLACE },
    build: hexagon(true),
    curve: 'hc2',
    steps: [...[60, 100, 200, 20].map((s) => ({ s })), { mx: 30 }, { mx: 500 }, { mx: -1000 }, { s: 200, mx: -500, my: 500 }],
  },
  triangle: {
    base: { w: 60, h: 50, a: 20, ...PLACE },
    build: triangle,
    curve: 'tl0',
    steps: [...[65, 70, 90, 160, 30].map((w) => ({ w })), ...[80, 200, 20].map((h) => ({ h })), ...[50, -30, 100].map((a) => ({ a })), { w: 90, h: 80 }, { w: 160, h: 200, a: 100 }, ...MOVES.slice(0, 4), { mx: 500, my: -500 }, { mx: 500, w: 160, h: 200 }],
  },
  'quad of tilted lines': {
    base: { a: 50, b: 10, c: 60, e: 45, f: 15, g: 35, ...PLACE },
    build: (engine, p) =>
      run(engine, batch(
        point('u0', p.mx, p.my), point('u1', p.mx + p.a, p.my + p.b), point('u2', p.mx + p.c, p.my + p.e), point('u3', p.mx + p.f, p.my + p.g),
        ...[0, 1, 2, 3].map((k) => line(`ul${k}`, `u${k}`, `u${(k + 1) % 4}`)),
        dim('ua', { type: 'horizontalDistance', a: 'u0', b: 'u1' }, 'a'), dim('ub', { type: 'verticalDistance', a: 'u0', b: 'u1' }, 'b'),
        dim('uc', { type: 'horizontalDistance', a: 'u0', b: 'u2' }, 'c'), dim('ue', { type: 'verticalDistance', a: 'u0', b: 'u2' }, 'e'),
        dim('uf', { type: 'horizontalDistance', a: 'u0', b: 'u3' }, 'f'), dim('ug', { type: 'verticalDistance', a: 'u0', b: 'u3' }, 'g'), ...fromOrigin('u0'),
      )),
    curve: 'ul0',
    steps: [...[55, 80, 150, 30].map((a) => ({ a })), { e: 60 }, { e: 145 }, { c: 160, e: 145 }, { a: 150, c: 160, e: 145, g: 135 }, { b: -10 }, { b: 30 }, ...MOVES.slice(0, 4), { mx: 500, my: -500 }, { mx: 500, a: 150, c: 160, e: 145, g: 135 }],
  },
  'triangle with round corners': {
    base: { w: 60, h: 50, a: 20, ...PLACE, r: 4 },
    build: filleted(triangle, ['t0', 't1', 't2'], 'r'),
    curve: 'tl0',
    steps: [...[65, 90, 160].map((w) => ({ w })), { h: 80 }, { h: 200 }, { a: 50 }, { w: 90, h: 80 }, { w: 160, h: 200, a: 100 }, { r: 2 }, { r: 8 }, ...MOVES.slice(0, 4), { mx: 500, my: -500 }, { mx: 500, w: 160, h: 200 }],
  },
  slot: {
    base: { l: 20, r: 5, ...PLACE },
    build: slot(false),
    curve: 'sl1',
    steps: [...[25, 40, 120, 8].map((l) => ({ l })), ...[6, 12, 3].map((r) => ({ r })), { l: 120, r: 12 }, ...MOVES.slice(0, 4), { mx: 500, my: -500 }, { l: 120, mx: 500 }],
  },
  'tilted slot': {
    base: { lx: 20, ly: 12, r: 5, ...PLACE },
    build: slot(true),
    curve: 'sl1',
    steps: [...[25, 40, 120].map((lx) => ({ lx })), { ly: 30 }, { ly: -12 }, ...[6, 12, 3].map((r) => ({ r })), { lx: 120, ly: 60 }, { lx: 120, r: 12 }, ...MOVES.slice(0, 4), { mx: 500, my: -500 }, { lx: 120, mx: 500 }],
  },
  circle: {
    base: { r: 8, ...PLACE },
    build: (engine, p) =>
      run(engine, batch(point('cc', p.mx, p.my), { type: 'addCurve', sketch: S, id: 'ci', curve: { type: 'circle', center: 'cc' }, radius: p.r }, dim('cr', { type: 'radius', curve: 'ci' }, 'r'), ...fromOrigin('cc'))),
    curve: 'ci',
    steps: [...[9, 12, 30, 100, 4].map((r) => ({ r })), ...[5, 30, -30, 500, -1000].map((mx) => ({ mx })), { my: 30 }, { my: -500 }, { mx: 500, my: -500 }, { r: 30, mx: 100 }, { r: 100, mx: -500, my: 500 }],
  },
};

// The parameters of a shape as commands, the distance `d` among them.
export const parameterCommands = (params: Params): Command[] => Object.entries(params).map(([name, value]): Command => ({ type: 'setParameter', name, expr: String(value) }));

// An engine with the shape at its base in `S`, the distance `d` a parameter.
export function shapeEngine(name: string, d: number): Engine {
  const shape = SHAPES[name];
  const engine = newEngine();
  run(engine, ...parameterCommands({ ...shape.base, d }), addSketch(S, XY));
  shape.build(engine, shape.base);
  return engine;
}

export const offsetIn = (engine: Engine, input: { curve: Id; distance: number | string; side?: 'outside' | 'inside' }, prefix = 'o'): SketchToolResult => tool(engine, 'offset', input, prefix);
export function offset(engine: Engine, input: { curve: Id; distance: number | string; side?: 'outside' | 'inside' }, prefix = 'o'): Made {
  const made = offsetIn(engine, input, prefix);
  if (!made.ok) throw new Error(made.message);
  run(engine, batch(...made.commands));
  return made;
}
