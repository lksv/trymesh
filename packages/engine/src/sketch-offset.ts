// The sketch tool `offset` (D80): a copy of a closed outline of own lines, arcs and circles, held at
// a distance from it by constraints, as one batch of existing commands. The features that read the
// region the copy lies in get the region of the copy in the same batch, so their bodies stay as
// they were. The design is docs/gridfinity/m6-sketch-offset-tool.md; the rules are in
// docs/architecture/sketch.md, "Sketch tools", Offset.
//
// - The outline: the own curves with the construction flag of `curve` reached from it through
//   joined ends, walked by the chain builder of the wall (`chainOfCurves`), counter-clockwise, turned
//   so that `curve` comes first.
// - The copy: `movedChain` of the outline, one point per vertex, a line in the direction of its
//   source, an arc and a circle on the centre point of their source.
// - The constraints: a run is a stretch of curves joined tangent, from the curve after a sharp
//   joint to the next sharp joint. The first line of a run gets `distanceLineLine` with its source,
//   the other lines `parallel` (in an outline with no sharp joint not the last one), every tangent
//   joint `tangent`; a run of one arc and a circle get the gauge: a point on the source and a point
//   on the copy, both level with the centre, and a `horizontalDistance` from the smaller circle to
//   the larger.
import { MAX_NUMBER } from './catalog';
import { applyCommand } from './document';
import { type Move, chainOfCurves, midpoint, movedChain, shown, tangent } from './recompute/outline';
import type { ProfileProblem } from './recompute/state';
import { sketchWorld, toolBase } from './references/world';
import { type OutlineCurve, type SketchCurve, curveEnds, curvesTouch, profileOf, profileProblem, sameRegion, touchingCurves } from './sketch';
import { profileSourceOf, regionHas } from './sketch-cut';
import type { NewId, SketchToolCall, SketchToolResult } from './sketch-tools';
import type { Command, Constraint, Expr, FeaturePatch, Id, RegionRef, SketchFeature } from './types';
import { ANGLE_TOLERANCE, cross2, dot2 } from './util';

export interface OffsetInput {
  curve: Id;
  distance: number | Expr;
  side?: 'outside' | 'inside';
}

// A sharp joint with an arc on either side whose directions differ by less than this is refused:
// its copy lies where two curves almost touch, and the solver moves it to their other crossing when
// the distance changes (measured at 0.5°, 1° and 2°; 5° held).
export const NEARLY_TANGENT = (5 * Math.PI) / 180;

export const OFFSET_IDS = {
  sources: 'the curves of the outline in the order of the walk (counter-clockwise), `curve` first',
  curves: 'the copies: `curves[i]` is the copy of `sources[i]`',
  ring: 'the outer loop of the two: `curves` with `outside`, `sources` with `inside`. The region between the outline and its copy (the wall, the groove) is `{ outerLoop: ring }`; the region inside the inner loop is named by the other list',
  points: 'the vertices of the copy: `points[i]` is the copy of the vertex where the walk enters `sources[i]` (empty for a circle)',
  distances: 'the dimensions that hold the distance: a distanceLineLine per run that has a line, the horizontalDistance of a gauge. Every value is positive. Change them all together (setField at `constraints/<id>/value`), or give `distance` as an expression',
  constraints: 'the other constraints the tool added: the parallels, the tangencies, those of the gauges',
  helpers: 'the two points of each gauge, the one on the source first (empty when there is none)',
  unheld: 'the vertices of the source whose joint is tangent as drawn while no tangent constraint names its two curves (see the summary); empty when every such joint has its tangent',
  patched: 'the features that read a region the copy lies in and were given the region of the copy, in the order of the timeline, so their bodies did not change',
} as const;

const failed = (message: string): SketchToolResult => ({ ok: false, message });
const quoted = (ids: readonly Id[]): string => ids.map((id) => `"${id}"`).join(', ');
const isProblem = (value: object): value is ProfileProblem => 'code' in value;
const problemText = (problem: ProfileProblem): string => problem.message ?? `the curves ${quoted(problem.refs as Id[])} have no solved position`;
const lower = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1);

type Open = Exclude<OutlineCurve, { type: 'circle' }>;

// The offset (D80). `d`: the value of `distance`, above 0, checked by the caller.
export function offsetTool(context: SketchToolCall, input: OffsetInput, d: number, newId: NewId): SketchToolResult {
  const { sketch, result, document } = context;
  const id = sketch.id;
  if (!result) return failed(`the sketch "${id}" has no solved state`);
  if (result.conflicting.length > 0) return failed(`the sketch "${id}" is in conflict (${result.conflicting.join(', ')}): its positions are not a solution to copy; resolve the conflict first`);
  const side = input.side ?? 'outside';
  const source = sketch.curves[input.curve];
  const construction = source.construction === true;
  const chord = document.settings.chordTolerance;

  // 1. The state of the sketch: a feature over regions of an invalid profile could not be patched
  //    (the region the copy lies in is not known), and its body would change with no message once
  //    the profile is repaired.
  const readers = document.features.filter((feature) => {
    const read = profileSourceOf(feature);
    return read?.type === 'regions' && read.sketch === id;
  });
  if (!construction && !result.valid && readers.length > 0) {
    const faulty = result.invalidCurves?.length ? ` (the curves of its faulty parts: ${quoted(result.invalidCurves)})` : '';
    return failed(`the profile of the sketch "${id}" is invalid${faulty}, so the features over it (${quoted(readers.map((f) => f.id))}) cannot be kept as they are: repair it first (the query sketchContacts says where)`);
  }

  // 2. The outline: the curves reached from `curve` through joined ends.
  const world = sketchWorld(toolBase(sketch, result));
  const ownIds = Object.keys(sketch.curves).filter((curve) => (sketch.curves[curve].construction === true) === construction);
  const at = new Map<string, Id[]>(); // the vertex, the curves that end there (a curve twice when both its ends are there)
  for (const curve of ownIds) for (const end of curveEnds(sketch.curves[curve]) ?? []) at.set(world.joins(end), [...(at.get(world.joins(end)) ?? []), curve]);
  const vertices = (curve: Id): string[] => (curveEnds(sketch.curves[curve]) ?? []).map((end) => world.joins(end));
  const reached = new Set<Id>([input.curve]);
  for (const queue = [input.curve]; queue.length > 0; ) {
    for (const vertex of vertices(queue.pop() as Id)) {
      for (const next of at.get(vertex) ?? []) {
        if (!reached.has(next)) {
          reached.add(next);
          queue.push(next);
        }
      }
    }
  }
  const sources = [...reached].sort();
  const touched = [...new Set(sources.flatMap(vertices))].sort();
  const branch = touched.find((vertex) => (at.get(vertex) as Id[]).length > 2);
  if (branch !== undefined) {
    return failed(`the outline of "${input.curve}" branches at "${branch}" (${quoted([...new Set(at.get(branch))].sort())}), and the tool cannot choose a way through: an outline with dividers has no one loop. Draw the loop in a sketch of its own, or project it there (projectSketch with \`as: "own"\`)`);
  }
  const open = touched.find((vertex) => (at.get(vertex) as Id[]).length === 1);
  if (open !== undefined) {
    // a projected curve or a copy that ends there would close it
    const foreign = [...world.curves.values()].some((curve) => curve.source !== 'own' && (curveEnds(curve.shape) ?? []).some((end) => world.joins(end) === open));
    const hint = foreign ? '; projected curves and copies are not part of an outline here: draw an own outline over them (projectSketch with `as: "own"`)' : '';
    return failed(`the outline of "${input.curve}" is open at "${open}": an offset needs a closed outline${hint}`);
  }
  const spline = sources.find((curve) => sketch.curves[curve].type === 'spline');
  if (spline !== undefined) return failed(`the outline of "${input.curve}" passes the spline "${spline}", which has no offset that is a curve of the sketch`);
  const found = chainOfCurves(world.curves, world.joins, world.geometry, sources, 'outline');
  if (isProblem(found)) return failed(lower(problemText(found)));
  const first = found.chain.findIndex((curve) => curve.key === input.curve);
  const loop = [...found.chain.slice(first), ...found.chain.slice(0, first)];
  const crossing = touchingCurves([loop]);
  if (crossing) return failed(`the outline of "${input.curve}" crosses itself (${quoted([crossing[0].key, crossing[1].key])}): it has no inside to offset`);

  // 3. The joints, by the directions of travel of their two curves at the vertex.
  const n = loop.length;
  const circle = loop[0].type === 'circle';
  const sharp: boolean[] = [];
  const unheld: Id[] = [];
  const tangentNamed = (a: Id, b: Id): boolean => Object.values(sketch.constraints).some((c) => c.type === 'tangent' && ((c.a === a && c.b === b) || (c.a === b && c.b === a)));
  if (!circle) {
    for (let i = 0; i < n; i++) {
      const [before, after] = [loop[(i + n - 1) % n] as Open, loop[i] as Open];
      const [u, v] = [tangent(before, true), tangent(after, false)];
      const angle = Math.atan2(Math.abs(cross2(u, v)), dot2(u, v));
      const vertex = after.ends[0];
      if (angle <= ANGLE_TOLERANCE) {
        if (before.type === 'line' && after.type === 'line') return failed(`"${before.key}" and "${after.key}" lie in one straight line and meet at "${vertex}": the copy of "${vertex}" would have no place of its own; join them into one line first`);
        if (before.type === 'arc' && after.type === 'arc') return failed(`"${before.key}" and "${after.key}" are arcs that meet tangent at "${vertex}": the solver does not hold such a joint of a copy when the distance changes`);
        if (!tangentNamed(before.key, after.key)) unheld.push(vertex);
        sharp.push(false);
        continue;
      }
      if ((before.type === 'arc' || after.type === 'arc') && angle < NEARLY_TANGENT) {
        return failed(`"${before.key}" and "${after.key}" meet at "${vertex}" at ${shown(Number(((angle * 180) / Math.PI).toFixed(2)))}°, nearly tangent: the copy of "${vertex}" would lie where its two curves almost touch, and it moves to their other crossing when the distance changes. Make the joint tangent (a \`tangent\` constraint), or sharper than ${shown((NEARLY_TANGENT * 180) / Math.PI)}°`);
      }
      sharp.push(true);
    }
  }

  // 4. The geometry of the copy.
  const move: Move = { subject: `The offset of ${shown(d)} mm to the ${side}`, cure: 'Give a smaller distance.' };
  const moved = movedChain(loop, side === 'outside' ? d : -d, true, move);
  if (isProblem(moved)) return failed(problemText(moved));
  const copy = moved;
  const copies = new Set<OutlineCurve>(copy);
  const touching = touchingCurves([loop, copy]);
  if (touching) {
    const [p, q] = touching;
    const what = copies.has(p) && copies.has(q) ? `itself (the copies of ${quoted([p.key, q.key])})` : `its source (the copy of "${(copies.has(p) ? p : q).key}" and "${(copies.has(p) ? q : p).key}")`;
    return failed(`${move.subject} makes the copy touch or cross ${what}. ${move.cure}`);
  }
  const far = (x: number): boolean => !(Math.abs(x) <= MAX_NUMBER);
  const outOfRange = copy.some((curve) => (curve.type === 'circle' ? far(curve.center[0] + curve.radius) || far(curve.center[0] - curve.radius) || far(curve.center[1] + curve.radius) || far(curve.center[1] - curve.radius) : [...curve.from, ...curve.to].some(far) || (curve.type === 'arc' && far(curve.radius))));
  if (outOfRange) return failed(`the copy reaches out of the range ±${MAX_NUMBER}`);

  // 5. The entities.
  const commands: Command[] = [];
  const points: Id[] = [];
  const helpers: Id[] = [];
  const curves: Id[] = loop.map(() => newId('c'));
  const flag = construction ? { construction: true } : {};
  if (!circle) {
    copy.forEach((curve) => {
      const point = newId('p');
      const [x, y] = (curve as Open).from;
      points.push(point);
      commands.push({ type: 'addPoint', sketch: id, id: point, x, y });
    });
  }
  loop.forEach((curve, i) => {
    const shape = sketch.curves[curve.key];
    const [from, to] = [points[i], points[(i + 1) % n]];
    if (shape.type === 'line') commands.push({ type: 'addCurve', sketch: id, id: curves[i], curve: { ...flag, type: 'line', a: curve.forward ? from : to, b: curve.forward ? to : from } });
    else if (shape.type === 'arc') commands.push({ type: 'addCurve', sketch: id, id: curves[i], curve: { ...flag, type: 'arc', center: shape.center, start: curve.forward ? from : to, end: curve.forward ? to : from } });
    else if (shape.type === 'circle') commands.push({ type: 'addCurve', sketch: id, id: curves[i], curve: { ...flag, type: 'circle', center: shape.center }, radius: (copy[i] as Extract<OutlineCurve, { type: 'circle' }>).radius });
  });

  // 6. The constraints.
  const distances: Id[] = [];
  const constraints: Id[] = [];
  const constrain = (constraint: Constraint | Extract<Command, { type: 'addConstraint' }>['constraint'], into: Id[]): void => {
    const constraintId = newId('k');
    commands.push({ type: 'addConstraint', sketch: id, id: constraintId, constraint } as Command);
    into.push(constraintId);
  };
  // a gauge of the curve i: a point on the source and one on the copy, level with the centre, at
  // the side of +x, and the signed distance from the one on the smaller circle to the other
  const gauge = (i: number): void => {
    const [was, now] = [loop[i], copy[i]] as Exclude<OutlineCurve, { type: 'line' }>[];
    const centre = (sketch.curves[was.key] as { center: Id }).center;
    const [p, q] = [newId('p'), newId('p')];
    commands.push({ type: 'addPoint', sketch: id, id: p, x: was.center[0] + was.radius, y: was.center[1] });
    commands.push({ type: 'addPoint', sketch: id, id: q, x: now.center[0] + now.radius, y: now.center[1] });
    helpers.push(p, q);
    constrain({ type: 'pointOnCurve', point: p, curve: was.key }, constraints);
    constrain({ type: 'pointOnCurve', point: q, curve: curves[i] }, constraints);
    constrain({ type: 'horizontalPoints', a: p, b: centre }, constraints);
    constrain({ type: 'horizontalPoints', a: q, b: centre }, constraints);
    const [small, large] = now.radius > was.radius ? [p, q] : [q, p];
    constrain({ type: 'horizontalDistance', a: small, b: large, value: input.distance, driving: true }, distances);
  };
  if (circle) gauge(0);
  else {
    // the runs: each from the curve after a sharp joint to the next one; with no sharp joint one run
    // from the first line at or after `curve`
    const starts = sharp.flatMap((isSharp, i) => (isSharp ? [i] : []));
    const runs: number[][] = [];
    if (starts.length === 0) {
      const start = loop.findIndex((curve) => curve.type === 'line');
      runs.push(Array.from({ length: n }, (_, k) => (start + k) % n));
    } else {
      for (const [k, start] of starts.entries()) {
        const end = k + 1 < starts.length ? starts[k + 1] : starts[0] + n;
        runs.push(Array.from({ length: end - start }, (_, j) => (start + j) % n));
      }
    }
    for (const run of runs) {
      const lines = run.filter((i) => loop[i].type === 'line');
      if (lines.length === 0) {
        gauge(run[0]); // a run of one arc: two arcs in a run would have been refused as a tangent joint
        continue;
      }
      constrain({ type: 'distanceLineLine', a: curves[lines[0]], b: loop[lines[0]].key, value: input.distance, driving: true }, distances);
      const rest = starts.length === 0 ? lines.slice(1, -1) : lines.slice(1);
      for (const i of rest) constrain({ type: 'parallel', a: curves[i], b: loop[i].key }, constraints);
    }
    for (let i = 0; i < n; i++) {
      if (sharp[i]) continue;
      const [b, a] = [(i + n - 1) % n, i];
      const [line, arc] = loop[b].type === 'line' ? [curves[b], curves[a]] : [curves[a], curves[b]];
      constrain({ type: 'tangent', a: line, b: arc }, constraints);
    }
  }

  // 7. The check of the profile after the batch, and the features that keep their bodies.
  let afterSketch: SketchFeature;
  try {
    afterSketch = applyCommand(document, { type: 'batch', commands }).features.find((f): f is SketchFeature => f.id === id) as SketchFeature;
  } catch (error) {
    return failed(error instanceof Error ? error.message : String(error));
  }
  const patched: Id[] = [];
  if (!construction) {
    // D79: the faults of the part that holds the outline. Where the outline stands (the profile is
    // valid, or the outline is no curve of a faulty part), a copy that would make a curve of the
    // outline or of the copy faulty is refused; where the outline is in a faulty part already, the
    // test of the copy against its source (above) is the only one.
    const sound = result.valid || (result.invalidCurves !== undefined && !sources.some((curve) => (result.invalidCurves as Id[]).includes(curve)));
    if (sound) {
      const after = sketchWorld(toolBase(afterSketch, result));
      const all = [...after.curves.values()];
      const profile = profileOf(all, after.joins, after.geometry, chord, undefined, { partial: true });
      const faulty = new Set(profile.valid ? [] : (profile.partial?.curves ?? all.filter((curve) => curve.regions).map((curve) => curve.id)));
      if ([...curves, ...sources].some((curve) => faulty.has(curve))) {
        const others = all.filter((curve) => curve.regions && !curves.includes(curve.id));
        const met = others.filter((other) => curves.some((mine) => curvesTouch(after.curves.get(mine) as SketchCurve, other, after.joins, after.geometry, chord))).map((other) => other.id);
        if (met.length > 0) return failed(`${move.subject} makes the copy touch or cross ${quoted(met)}, which ${met.length === 1 ? 'forms' : 'form'} regions: the profile of the sketch would be invalid there. ${move.cure}`);
        const tight = profileProblem(all, after.joins, after.geometry, chord, true);
        const where = tight ? ` at ${quoted(tight.curves)} near [${tight.at.map((v) => shown(v)).join(', ')}]` : '';
        return failed(`${move.subject} brings the copy too close to the other curves of the sketch${where}: the profile of the sketch would be invalid. ${move.cure}`);
      }
    }
    // the region the copy lies in, by the profile before the batch, which is valid when a feature
    // reads regions (step 1)
    if (readers.length > 0) {
      const before = profileOf([...world.curves.values()], world.joins, world.geometry, chord);
      const p = midpoint(copy[0]);
      const holder = before.regions.find((region) => regionHas(p, region, 2 * chord) === true);
      if (holder) {
        const added: RegionRef = { outerLoop: [...curves].sort() };
        for (const feature of readers) {
          const read = profileSourceOf(feature);
          if (read?.type !== 'regions' || !read.regions.some((region) => sameRegion(region, holder.ref))) continue;
          commands.push({ type: 'updateFeature', id: feature.id, patch: { profile: { regions: [...read.regions, added] } } as FeaturePatch });
          patched.push(feature.id);
        }
      }
    }
  }

  const ids: Record<keyof typeof OFFSET_IDS, Id[]> = {
    sources: loop.map((curve) => curve.key),
    curves,
    ring: side === 'outside' ? [...curves] : loop.map((curve) => curve.key),
    points,
    distances,
    constraints,
    helpers,
    unheld,
    patched,
  };
  return { ok: true, commands, ids };
}
