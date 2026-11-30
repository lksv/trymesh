// The sketch tool `offset` (D81): a copy of a closed outline held at a distance from it by
// constraints, as one batch of existing commands. The features that read the region the copy lies
// in get the region of the copy in the same batch, so their bodies stay as they were. The design is
// docs/gridfinity/m6-sketch-offset-tool.md (the hold as revised after the review of the
// implementation); the rules are in docs/architecture/sketch.md, "Sketch tools", Offset.
//
// - The outline: the own curves with the construction flag of `curve` reached from it through
//   joined ends, walked by the chain builder of the wall (`chainOfCurves`), counter-clockwise, turned
//   so that `curve` comes first. Lines, arcs joined tangent to a line at both their ends, or one
//   circle: an arc at a corner has two places for the copy of its vertex and is refused.
// - The copy: `movedChain` of the outline, one point per vertex, a line in the direction of its
//   source, an arc on a centre point of its own, a circle on the centre point of its source.
// - The hold: every curve of the copy is held by its own source with oriented constraints, so that
//   no equation has a second solution a large step could reach (only the rule of an arc, linear in
//   its centre once its ends stand). A line: its direction (an `angle` of 0 with its source when it
//   has a corner at either end, `parallel` between two tangent joints) and its distance, signed
//   (`verticalDistance` or `horizontalDistance` where its source is held `horizontal` or `vertical`;
//   else a `distance` along a construction line held square to the source by an `angle` of ±π/2,
//   to the vertex of the copy at a tangent end or to a helper point on the copy). A tangent joint:
//   the vertex of the copy across the line from the vertex of the source. An arc: its centre on the
//   normal of the line before it at their joint. A circle: a gauge of two points on two rays from
//   the centre held to `origin/x`, a `horizontalDistance` apart.
import { MAX_NUMBER } from './catalog';
import { applyCommand } from './document';
import { type Move, chainOfCurves, movedChain, placesOn, shown, tangent } from './recompute/outline';
import type { ProfileProblem } from './recompute/state';
import { sketchWorld, toolBase } from './references/world';
import { type OutlineCurve, type SketchCurve, curveEnds, curvesTouch, profileOf, profileProblem, sameRegion, touchingCurves } from './sketch';
import { profileSourceOf, regionHas } from './sketch-cut';
import type { NewId, SketchToolCall, SketchToolResult } from './sketch-tools';
import type { Command, Constraint, Curve, Expr, Feature, FeaturePatch, Id, RegionRef, SketchFeature, Vec2 } from './types';
import { ANGLE_TOLERANCE, cross2, dot2, isOriginAxis, sub2 } from './util';

export interface OffsetInput {
  curve: Id;
  distance: number | Expr;
  side?: 'outside' | 'inside';
}

// A corner with an arc on either side is refused; under this angle its text says "nearly tangent".
export const NEARLY_TANGENT = (5 * Math.PI) / 180;

export const OFFSET_IDS = {
  sources: 'the curves of the outline in the order of the walk (counter-clockwise), `curve` first',
  curves: 'the copies: `curves[i]` is the copy of `sources[i]`',
  ring: 'the outer loop of the two: `curves` with `outside`, `sources` with `inside`. The region between the outline and its copy (the wall, the groove) is `{ outerLoop: ring }`; the region inside the inner loop is named by the other list',
  points: 'the vertices of the copy: `points[i]` is the copy of the vertex where the walk enters `sources[i]` (empty for a circle)',
  distances: 'the dimensions that hold the distance: one per line of the outline in the order of `sources` (verticalDistance, horizontalDistance or distance), then the horizontalDistance of the gauge of a circle. Every value is positive. Change them all together (setField at `constraints/<id>/value`), or give `distance` as an expression',
  constraints: 'the other constraints the tool added: the directions of the lines, those of the joints, of the centres of the arcs, of the helpers and of the gauge',
  helpers: 'what the tool added besides the copy: its construction lines first, then its points (the helper point of a tilted line, the two of a gauge, the centre of every arc of the copy); empty for an outline of lines held to an axis',
  unheld: 'the vertices of the source (an end point of a curve of the outline there) whose joint is tangent as drawn while no tangent constraint names its two curves (see the summary); empty when every such joint has its tangent',
  patched: 'the features that read a region the copy lies in and were given the region of the copy, in the order of the timeline, so their bodies did not change',
} as const;

const failed = (message: string): SketchToolResult => ({ ok: false, message });
const quoted = (ids: readonly Id[]): string => ids.map((id) => `"${id}"`).join(', ');
const isProblem = (value: object): value is ProfileProblem => 'code' in value;
const problemText = (problem: ProfileProblem): string => problem.message ?? `the curves ${quoted(problem.refs as Id[])} have no solved position`;
const lower = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1);

type Open = Exclude<OutlineCurve, { type: 'circle' }>;

// The offset (D81). `d`: the value of `distance`, above 0, checked by the caller.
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
  // a vertex is named by an end point of a curve there (the first by ID), never by the key of the
  // joined vertex, which is `origin` for a vertex joined to the origin
  const pointOf = (vertex: string, among: readonly Id[]): Id =>
    among.flatMap((curve) => (curveEnds(sketch.curves[curve]) ?? []).filter((end) => world.joins(end) === vertex)).sort()[0] ?? vertex;
  const branch = touched.find((vertex) => (at.get(vertex) as Id[]).length > 2);
  if (branch !== undefined) {
    const there = [...new Set(at.get(branch))].sort();
    return failed(`the outline of "${input.curve}" branches at "${pointOf(branch, there)}" (${quoted(there)}), and the tool cannot choose a way through: an outline with dividers has no one loop. Draw the loop in a sketch of its own, or project it there (projectSketch with \`as: "own"\`)`);
  }
  const open = touched.find((vertex) => (at.get(vertex) as Id[]).length === 1);
  if (open !== undefined) {
    // a projected curve or a copy that ends there would close it
    const foreign = [...world.curves.values()].some((curve) => curve.source !== 'own' && !isOriginAxis(curve.id) && (curveEnds(curve.shape) ?? []).some((end) => world.joins(end) === open));
    const hint = foreign ? '; projected curves and copies are not part of an outline here: draw an own outline over them (projectSketch with `as: "own"`)' : '';
    return failed(`the outline of "${input.curve}" is open at "${pointOf(open, sources)}": an offset needs a closed outline${hint}`);
  }
  const spline = sources.find((curve) => sketch.curves[curve].type === 'spline');
  if (spline !== undefined) return failed(`the outline of "${input.curve}" passes the spline "${spline}", which has no offset that is a curve of the sketch`);
  const found = chainOfCurves(world.curves, world.joins, world.geometry, sources, 'outline');
  if (isProblem(found)) return failed(lower(problemText(found)));
  const first = found.chain.findIndex((curve) => curve.key === input.curve);
  const loop = [...found.chain.slice(first), ...found.chain.slice(0, first)];
  const crossing = touchingCurves([loop]);
  if (crossing) return failed(`the outline of "${input.curve}" crosses itself (${quoted([crossing[0].key, crossing[1].key])}): it has no inside to offset`);

  // 3. The joints, by the directions of travel of their two curves at the vertex: tangent, or a
  //    corner. Every arc must be joined tangent to a line at both its ends.
  const n = loop.length;
  const circle = loop[0].type === 'circle';
  const corner: boolean[] = [];
  const unheld: Id[] = [];
  const vertexName: Id[] = []; // the end point that names the vertex where the walk enters loop[i]
  const tangentNamed = (a: Id, b: Id): boolean => Object.values(sketch.constraints).some((c) => c.type === 'tangent' && ((c.a === a && c.b === b) || (c.a === b && c.b === a)));
  if (!circle) {
    for (let i = 0; i < n; i++) {
      const [before, after] = [loop[(i + n - 1) % n] as Open, loop[i] as Open];
      const [u, v] = [tangent(before, true), tangent(after, false)];
      const angle = Math.atan2(Math.abs(cross2(u, v)), dot2(u, v));
      const vertex = pointOf(after.ends[0], [before.key, after.key]);
      vertexName.push(vertex);
      if (angle <= ANGLE_TOLERANCE) {
        if (before.type === 'line' && after.type === 'line') return failed(`"${before.key}" and "${after.key}" lie in one straight line and meet at "${vertex}": the copy of "${vertex}" would have no place of its own; join them into one line first`);
        if (before.type === 'arc' && after.type === 'arc') return failed(`"${before.key}" and "${after.key}" are arcs that meet tangent at "${vertex}": the tool holds an arc by the lines it is joined to. Use the offset of the feature (\`profile/offset\`)`);
        if (!tangentNamed(before.key, after.key)) unheld.push(vertex);
        corner.push(false);
        continue;
      }
      if (before.type === 'arc' || after.type === 'arc') {
        const degrees = shown(Math.round(((angle * 180) / Math.PI) * 10) / 10);
        const how = angle < NEARLY_TANGENT ? `nearly tangent (at ${degrees}°)` : `in a corner (at ${degrees}°)`;
        const crossings = before.type === 'arc' && after.type === 'arc' ? 'the two crossings of its two circles' : 'the two crossings of its line and its circle';
        return failed(`"${before.key}" and "${after.key}" meet ${how} at "${vertex}": the tool holds an arc only where it is joined tangent to a line at both its ends, or is a whole circle. The copy of this corner would have two places, ${crossings}, and no constraint chooses between them. Make the joint tangent (a \`tangent\` constraint), or use the offset of the feature (\`profile/offset\`), which needs no second loop in the sketch`);
      }
      corner.push(true);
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

  // 5. The entities: the vertices of the copy, then the helper points, the centres of the arcs and
  //    the points of a gauge, then the curves of the copy, then the construction lines.
  const commands: Command[] = [];
  const points: Id[] = [];
  const helperPoints: Id[] = [];
  const helperLines: Id[] = [];
  const lineCommands: Command[] = [];
  const curves: Id[] = loop.map(() => newId('c'));
  const flag = construction ? { construction: true } : {};
  const addPoint = (at: Vec2, into: Id[]): Id => {
    const point = newId('p');
    into.push(point);
    commands.push({ type: 'addPoint', sketch: id, id: point, x: at[0], y: at[1] });
    return point;
  };
  const addLine = (a: Id, b: Id): Id => {
    const line = newId('c');
    helperLines.push(line);
    lineCommands.push({ type: 'addCurve', sketch: id, id: line, curve: { type: 'line', a, b, construction: true } });
    return line;
  };
  if (!circle) for (const curve of copy) addPoint((curve as Open).from, points);

  // 6. The constraints, each curve of the copy by its own source.
  const distances: Id[] = [];
  const constraints: Id[] = [];
  const constrain = (constraint: Constraint | Extract<Command, { type: 'addConstraint' }>['constraint'], into: Id[] = constraints): void => {
    const constraintId = newId('k');
    commands.push({ type: 'addConstraint', sketch: id, id: constraintId, constraint } as Command);
    into.push(constraintId);
  };
  const position = (point: Id): Vec2 => [world.geometry.points[point].x, world.geometry.points[point].y];
  const copyAt = (i: number): Vec2 => (copy[i] as Open).from;
  // the angle of ±π/2 from the direction of the line `line` (from a to b) to the direction from p to q
  const square = (line: Extract<Curve, { type: 'line' }>, p: Vec2, q: Vec2): number => (cross2(sub2(position(line.b), position(line.a)), sub2(q, p)) >= 0 ? Math.PI / 2 : -Math.PI / 2);
  const axisOf = (line: Id): 'horizontal' | 'vertical' | undefined => {
    for (const c of Object.values(sketch.constraints)) if ((c.type === 'horizontal' || c.type === 'vertical') && c.line === line) return c.type;
    return undefined;
  };
  const value = input.distance;
  let centreOf: Map<number, Id> | undefined;
  if (circle) {
    // the gauge: P on the source and Q on the copy, each on a ray from the centre at an angle of 0
    // to origin/x, and the distance from the one on the smaller circle to the other
    const [was, now] = [loop[0], copy[0]] as Extract<OutlineCurve, { type: 'circle' }>[];
    const centre = (sketch.curves[was.key] as Extract<Curve, { type: 'circle' }>).center;
    const p = addPoint([was.center[0] + was.radius, was.center[1]], helperPoints);
    const q = addPoint([now.center[0] + now.radius, now.center[1]], helperPoints);
    const rays = [addLine(centre, p), addLine(centre, q)];
    commands.push({ type: 'addCurve', sketch: id, id: curves[0], curve: { ...flag, type: 'circle', center: centre }, radius: now.radius });
    commands.push(...lineCommands);
    const [small, large] = now.radius > was.radius ? [p, q] : [q, p];
    constrain({ type: 'pointOnCurve', point: p, curve: was.key });
    constrain({ type: 'pointOnCurve', point: q, curve: curves[0] });
    for (const ray of rays) constrain({ type: 'angle', a: 'origin/x', b: ray, value: 0, driving: true });
    constrain({ type: 'horizontalDistance', a: small, b: large, value, driving: true }, distances);
  } else {
    // the centres of the arcs of the copy, at the centres of their sources
    centreOf = new Map<number, Id>();
    loop.forEach((curve, i) => {
      if (curve.type === 'arc') centreOf?.set(i, addPoint(curve.center, helperPoints));
    });
    // the plan of the lines first: what holds each, and the construction line at each tangent joint
    // of a line that is not held to an axis (the centre of the arc there is held on it)
    const jointLine = new Map<number, Id>();
    const plans: (() => void)[] = [];
    loop.forEach((curve, i) => {
      if (curve.type !== 'line') return;
      const L = curve.key;
      const shape = sketch.curves[L] as Extract<Curve, { type: 'line' }>;
      const ends = [
        { joint: i, V: curve.forward ? shape.a : shape.b, copy: points[i], at: copyAt(i) },
        { joint: (i + 1) % n, V: curve.forward ? shape.b : shape.a, copy: points[(i + 1) % n], at: copyAt((i + 1) % n) },
      ];
      const tangentEnds = ends.filter((end) => !corner[end.joint]);
      const axis = axisOf(L);
      const lines = new Map<number, Id>(); // the construction lines of this line, by joint
      let helper: { H: Id; foot: Vec2 } | undefined;
      if (!axis) {
        for (const end of tangentEnds) {
          const N = addLine(end.V, end.copy);
          lines.set(end.joint, N);
          jointLine.set(end.joint, N);
        }
        if (tangentEnds.length === 0) {
          // the foot of the perpendicular from `a` of the source on the copy
          const [a, b] = [position(shape.a), position(shape.b)];
          const along = sub2(b, a);
          const length2 = dot2(along, along);
          const on = copyAt(curve.forward ? i : (i + 1) % n);
          const t = dot2(sub2(a, on), along) / length2;
          const foot: Vec2 = [on[0] + t * along[0], on[1] + t * along[1]];
          const H = addPoint(foot, helperPoints);
          helper = { H, foot };
          lines.set(-1, addLine(shape.a, H));
        }
      }
      plans.push(() => {
        if (corner[ends[0].joint] || corner[ends[1].joint]) constrain({ type: 'angle', a: L, b: curves[i], value: 0, driving: true });
        else constrain({ type: 'parallel', a: curves[i], b: L });
        if (axis) {
          // the oriented distance at the first tangent end in the walk, else at the first end
          const end = tangentEnds[0] ?? ends[0];
          const k = axis === 'horizontal' ? 1 : 0;
          const [lower, upper] = position(end.V)[k] <= end.at[k] ? [end.V, end.copy] : [end.copy, end.V];
          constrain({ type: axis === 'horizontal' ? 'verticalDistance' : 'horizontalDistance', a: lower, b: upper, value, driving: true }, distances);
          for (const tangentEnd of tangentEnds) constrain({ type: axis === 'horizontal' ? 'verticalPoints' : 'horizontalPoints', a: tangentEnd.copy, b: tangentEnd.V });
        } else if (helper) {
          const N = lines.get(-1) as Id;
          constrain({ type: 'pointOnCurve', point: helper.H, curve: curves[i] });
          constrain({ type: 'angle', a: L, b: N, value: square(shape, position(shape.a), helper.foot), driving: true });
          constrain({ type: 'distance', a: shape.a, b: helper.H, value, driving: true }, distances);
        } else {
          tangentEnds.forEach((end, k) => {
            const N = lines.get(end.joint) as Id;
            constrain({ type: 'angle', a: L, b: N, value: square(shape, position(end.V), end.at), driving: true });
            if (k === 0) constrain({ type: 'distance', a: end.V, b: end.copy, value, driving: true }, distances);
          });
        }
      });
    });
    // the curves of the copy and the construction lines, then the constraints
    loop.forEach((curve, i) => {
      const shape = sketch.curves[curve.key];
      const [from, to] = [points[i], points[(i + 1) % n]];
      if (shape.type === 'line') commands.push({ type: 'addCurve', sketch: id, id: curves[i], curve: { ...flag, type: 'line', a: curve.forward ? from : to, b: curve.forward ? to : from } });
      else commands.push({ type: 'addCurve', sketch: id, id: curves[i], curve: { ...flag, type: 'arc', center: centreOf?.get(i) as Id, start: curve.forward ? from : to, end: curve.forward ? to : from } });
    });
    commands.push(...lineCommands);
    for (const plan of plans) plan();
    // the centre of an arc on the normal of the line before it at their joint
    loop.forEach((curve, i) => {
      if (curve.type !== 'arc') return;
      const before = loop[(i + n - 1) % n].key;
      const C = centreOf?.get(i) as Id;
      const axis = axisOf(before);
      if (axis) constrain({ type: axis === 'horizontal' ? 'verticalPoints' : 'horizontalPoints', a: C, b: points[i] });
      else constrain({ type: 'pointOnCurve', point: C, curve: jointLine.get(i) as Id });
    });
  }
  const helpers = [...helperLines, ...helperPoints];

  // 7. The check of the profile after the batch, and the features that keep their bodies.
  let afterSketch: SketchFeature;
  try {
    afterSketch = applyCommand(document, { type: 'batch', commands }).features.find((f): f is SketchFeature => f.id === id) as SketchFeature;
  } catch (error) {
    return failed(error instanceof Error ? error.message : String(error));
  }
  const patched: Id[] = [];
  if (!construction) {
    // D80: the faults of the part that holds the outline. Where the outline stands (the profile is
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
    // reads regions (step 1). The copy crosses and touches nothing (the check above), so all of it
    // lies in one region or in none, and any place on it tells which. One place is not enough: a
    // region with a spline in a loop does not decide a place within the margin of that loop, and
    // a circle copied to 0.015 mm of the spline side of its plate had its one place there: the
    // plate got no region of the copy and lost the ring between the circles with no message (the
    // review of 2026-11-30). So the places of every curve of the copy are asked, the holder is the
    // region that holds one of them, and where none is held while a region a feature reads is
    // ruled out by none either, the tool is refused: the feature could not be kept as it is.
    if (readers.length > 0) {
      const before = profileOf([...world.curves.values()], world.joins, world.geometry, chord);
      const margin = 2 * chord;
      const places = copy.flatMap(placesOn);
      const answers = before.regions.map((region) => places.map((p) => regionHas(p, region, margin)));
      const reading = (region: RegionRef): Feature[] => readers.filter((feature) => (profileSourceOf(feature) as { regions: RegionRef[] }).regions.some((read) => sameRegion(read, region)));
      const holder = before.regions.find((_, i) => answers[i].includes(true));
      if (holder) {
        const added: RegionRef = { outerLoop: [...curves].sort() };
        for (const feature of reading(holder.ref)) {
          const read = profileSourceOf(feature) as { regions: RegionRef[] };
          commands.push({ type: 'updateFeature', id: feature.id, patch: { profile: { regions: [...read.regions, added] } } as FeaturePatch });
          patched.push(feature.id);
        }
      } else {
        const open = before.regions.filter((region, i) => !answers[i].includes(false) && reading(region.ref).length > 0);
        if (open.length > 0) {
          const over = [...new Set(open.flatMap((region) => reading(region.ref).map((feature) => feature.id)))];
          const where = open.map((region) => `{ outerLoop: [${quoted(region.ref.outerLoop)}] }`).join(', ');
          return failed(`${move.subject} puts all of the copy within ${shown(margin)} mm of a spline of the region ${where}: whether the copy lies in that region cannot be told, so the features over it (${quoted(over)}) could not be kept as they are. Give another distance.`);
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
