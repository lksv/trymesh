// The sweep of the sketch tool `offset` (D80; docs/gridfinity/m6-sketch-offset-tool.md, section 7):
// every shape of offset-kit.ts, both sides, its base distances, and from each base one large step
// (of the outline, of the distance, or both), judged against the truth: the same step of the outline
// taken in 16 equal parts in a sketch without the copy.
import type { Engine, Id, SketchFeature } from '@trymesh/engine';
import { batch, run } from './kit';
import { type Made, type Params, SHAPES, type Vec, at, offsetIn, parameterCommands, shapeEngine, sketchOf, solved } from './offset-kit';

export type Verdict = 'right' | 'noCopy' | 'sourceFails' | 'notFollowed' | 'silent' | 'silentOfCase20';
export interface Trial {
  shape: string;
  side: 'outside' | 'inside';
  from: number; // the base distance
  step: Params; // the parameters changed, `d` the distance
  verdict: Verdict;
}
export const trialName = (t: Pick<Trial, 'shape' | 'side' | 'from' | 'step'>): string => `${t.shape}, ${t.side} at ${t.from}: ${Object.entries(t.step).map(([k, v]) => `${k} → ${v}`).join(', ') || 'the base'}`;

const DISTANCE_STEPS: Record<string, number[]> = { 1: [0.2, 1.5, 3, 5, 10, 19, 25, 50], 5: [0.2, 1, 6, 10, 19, 25, 50] };
const BIN_STEPS = [0.2, 1, 3, 5, 10, 19, 25, 50];

// The steps of one base: the steps of the outline, of the distance, and the first step of two or
// more parameters with the distance to 3.
export function stepsOf(shape: string, from: number): Params[] {
  const spec = SHAPES[shape];
  const distances = spec.distances ? BIN_STEPS.filter((d) => d !== from) : DISTANCE_STEPS[String(from)];
  const multi = spec.steps.find((step) => Object.keys(step).length >= 2);
  return [...spec.steps, ...distances.map((d) => ({ d })), ...(multi ? [{ ...multi, d: 3 }] : [])];
}

// The own points of the source as a step leaves them, and whether the sketch stands (ok, valid).
interface Outcome {
  points: Record<Id, Vec>;
  stands: boolean;
}
const sourceIds = new Map<string, Id[]>();
function outcome(engine: Engine, ids: Id[]): Outcome {
  const result = solved(engine);
  const stands = engine.getState().evaluation.features.S.status === 'ok' && result.valid;
  return { points: Object.fromEntries(ids.map((id) => [id, at(engine, id)])), stands };
}
const near = (p: Vec, q: Vec, tolerance: number): boolean => Math.hypot(p[0] - q[0], p[1] - q[1]) <= tolerance;
const samePoints = (a: Outcome, b: Outcome): boolean => Object.keys(a.points).every((id) => near(a.points[id], b.points[id], 1e-5));

// The truth of a step of the outline: 16 equal parts without the copy; and the same step in one.
const truths = new Map<string, Outcome>();
const singles = new Map<string, Outcome>();
const outlineOf = (step: Params): Params => Object.fromEntries(Object.entries(step).filter(([k]) => k !== 'd'));
function truthOf(shape: string, step: Params): Outcome {
  const outline = outlineOf(step);
  const key = `${shape}|${JSON.stringify(outline)}`;
  const known = truths.get(key);
  if (known) return known;
  const engine = shapeEngine(shape, 1);
  const ids = idsOf(shape, engine);
  const base = SHAPES[shape].base;
  for (let k = 1; k <= 16; k++) run(engine, batch(...parameterCommands(Object.fromEntries(Object.entries(outline).map(([name, value]) => [name, base[name] + ((value - base[name]) * k) / 16])))));
  const found = outcome(engine, ids);
  truths.set(key, found);
  return found;
}
function singleOf(shape: string, step: Params): Outcome {
  const outline = outlineOf(step);
  const key = `${shape}|${JSON.stringify(outline)}`;
  const known = singles.get(key);
  if (known) return known;
  const engine = shapeEngine(shape, 1);
  run(engine, batch(...parameterCommands(outline)));
  const found = outcome(engine, idsOf(shape, engine));
  singles.set(key, found);
  return found;
}
function idsOf(shape: string, engine: Engine): Id[] {
  let ids = sourceIds.get(shape);
  if (!ids) {
    ids = Object.keys(sketchOf(engine).points).sort();
    sourceIds.set(shape, ids);
  }
  return ids;
}
// Whether the tool makes a copy of the source of the truth at the distance `d`.
function copyExists(shape: string, step: Params, side: Trial['side'], d: number): boolean {
  const engine = shapeEngine(shape, 1);
  const outline = outlineOf(step);
  const base = SHAPES[shape].base;
  for (let k = 1; k <= 16 && Object.keys(outline).length > 0; k++) run(engine, batch(...parameterCommands(Object.fromEntries(Object.entries(outline).map(([name, value]) => [name, base[name] + ((value - base[name]) * k) / 16])))));
  return offsetIn(engine, { curve: SHAPES[shape].curve, distance: d, side }).ok;
}

// The signs of the copy at the base, by the source and its copy: of a line the side of each end of
// the copy against the line of the source, of a round curve the sign of the difference of radii.
type Signs = number[];
const radiusOf = (engine: Engine, sketch: SketchFeature, curve: Id): number => {
  const shape = sketch.curves[curve];
  if (shape.type === 'circle') return solved(engine).radii[curve];
  if (shape.type !== 'arc') throw new Error('not round');
  return Math.hypot(at(engine, shape.start)[0] - at(engine, shape.center)[0], at(engine, shape.start)[1] - at(engine, shape.center)[1]);
};
// Whether the copy is right at the distance `d`: per curve as the verdict of the design says.
export function copyCheck(engine: Engine, made: Made, d: number, signs?: Signs): { right: boolean; signs: Signs } {
  const sketch = sketchOf(engine);
  const tolerance = 1e-5 * Math.max(1, d);
  const out: Signs = [];
  let right = true;
  made.ids.sources.forEach((source, i) => {
    const [was, now] = [sketch.curves[source], sketch.curves[made.ids.curves[i]]];
    if (was.type === 'line' && now.type === 'line') {
      const [a, b] = [at(engine, was.a), at(engine, was.b)];
      const along: Vec = [b[0] - a[0], b[1] - a[1]];
      const length = Math.hypot(...along);
      const off = (p: Vec): number => (along[0] * (p[1] - a[1]) - along[1] * (p[0] - a[0])) / length;
      const [p, q] = [at(engine, now.a), at(engine, now.b)];
      for (const s of [off(p), off(q)]) {
        out.push(Math.sign(s));
        if (Math.abs(Math.abs(s) - d) > tolerance) right = false;
      }
      if ((q[0] - p[0]) * along[0] + (q[1] - p[1]) * along[1] <= 0) right = false;
    } else if (was.type === 'arc' && now.type === 'arc') {
      const c = at(engine, was.center);
      if (!near(at(engine, now.center), c, 1e-5)) right = false;
      const difference = radiusOf(engine, sketch, made.ids.curves[i]) - radiusOf(engine, sketch, source);
      out.push(Math.sign(difference));
      if (Math.abs(Math.abs(difference) - d) > tolerance) right = false;
      for (const [mine, its] of [[now.start, was.start], [now.end, was.end]]) {
        const [u, v] = [at(engine, mine), at(engine, its)];
        const [du, dv]: Vec[] = [[u[0] - c[0], u[1] - c[1]], [v[0] - c[0], v[1] - c[1]]];
        const turn = Math.atan2(du[0] * dv[1] - du[1] * dv[0], du[0] * dv[0] + du[1] * dv[1]);
        if (Math.abs(turn) > 1e-5) right = false;
      }
    } else if (was.type === 'circle' && now.type === 'circle') {
      const difference = solved(engine).radii[made.ids.curves[i]] - solved(engine).radii[source];
      out.push(Math.sign(difference));
      if (Math.abs(Math.abs(difference) - d) > tolerance) right = false;
    } else right = false;
  });
  if (signs && out.some((s, k) => s !== signs[k])) right = false;
  return { right, signs: out };
}

// The trials of one shape, both sides and every base distance.
export function sweepShape(shape: string): Trial[] {
  const spec = SHAPES[shape];
  const trials: Trial[] = [];
  for (const side of ['outside', 'inside'] as const) {
    for (const from of spec.distances ?? [1, 5]) {
      const engine = shapeEngine(shape, from);
      const ids = idsOf(shape, engine);
      const made = offsetIn(engine, { curve: spec.curve, distance: 'd', side });
      if (!made.ok) {
        trials.push({ shape, side, from, step: {}, verdict: 'noCopy' });
        continue;
      }
      run(engine, batch(...made.commands));
      const base = copyCheck(engine, made, from);
      if (!base.right) throw new Error(`${trialName({ shape, side, from, step: {} })}: the copy is not right at its base`);
      for (const step of stepsOf(shape, from)) {
        const d = step.d ?? from;
        const executed = engine.execute(batch(...parameterCommands(step)));
        if (!executed.ok) throw new Error(`${trialName({ shape, side, from, step })}: ${executed.error.message}`);
        const now = outcome(engine, ids);
        const truth = Object.keys(outlineOf(step)).length > 0 ? truthOf(shape, step) : undefined;
        let verdict: Verdict;
        if (!now.stands) {
          if ((truth && !truth.stands) || !copyExists(shape, step, side, d)) verdict = 'noCopy';
          else if (truth && !(singleOf(shape, step).stands && samePoints(singleOf(shape, step), truth))) verdict = 'sourceFails';
          else verdict = 'notFollowed';
        } else {
          const sourceRight = truth ? truth.stands && samePoints(now, truth) : samePoints(now, outcome(shapeBase(shape), ids));
          if (sourceRight && copyCheck(engine, made, d, base.signs).right) verdict = 'right';
          else verdict = !truth && !sourceRight ? 'silentOfCase20' : 'silent';
        }
        trials.push({ shape, side, from, step, verdict });
        engine.undo();
      }
    }
  }
  return trials;
}
const bases = new Map<string, Engine>();
function shapeBase(shape: string): Engine {
  let engine = bases.get(shape);
  if (!engine) {
    engine = shapeEngine(shape, 1);
    bases.set(shape, engine);
  }
  return engine;
}
