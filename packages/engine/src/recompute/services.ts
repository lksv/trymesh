// What the steps of the feature types share: reading the state (a frame of a plane reference, an
// axis), applying a tool to its targets, the texts of issues. Functions over the state, imported by
// the modules of the feature types; they are not handed over in a context that would grow with them.
import { INTERFERENCE_THRESHOLD, bodyPieces, boxOfTriangles, boxesApart, sharesWith } from '../interference';
import { type FaceInfo, analyzeBody, faceFrame, mirrors, onSurface, toWorld, turnedOver, volumeOf } from '../solid';
import type { AxisRef, BodyEntry, Frame, Id, Issue, IssueCode, PlaneRef, Solid, SolidKernel, Vec3 } from '../types';
import { LENGTH_TOLERANCE, dot3, faceKey, faceNumber, has, mul3, sub3, unit3 } from '../util';
import { type Applied, type BuiltTool, type Done, type Failed, type Model, type Placement, type State, type Step, type ToolRecipe, ToolProblem } from './state';

// A record by an ID that need not be in it. The ID comes from a reference in the document and may
// be named like a property of every object (`constructor`, `toString`); that does not count as a
// record.
export const lookup = <T>(record: Record<Id, T>, id: Id): T | undefined => (has(record, id) ? record[id] : undefined);

// The bodies a list of entries stands for in a state (D83), each with the place of its entry in the
// list from 1: a body entry is the body; `{ copiesOf: p }` is every copy the pattern made
// (`state.copies[p]`), in the order of their numbers, none for a count of 1. Missing: a body that
// is not in the state, a pattern without copies in the state (removed, suppressed, in error, or a
// pattern of features now) by its ID, and a copy that is no body any more (an earlier feature used it
// up) by the ID of the copy. The caller reports them as `brokenReference` before it applies a tool.
export function bodiesOf(entries: readonly BodyEntry[], state: Pick<State, 'bodies' | 'copies'>): { bodies: { id: Id; place: number }[] } | { missing: Id[] } {
  const bodies: { id: Id; place: number }[] = [];
  const missing: Id[] = [];
  entries.forEach((entry, i) => {
    const copies = typeof entry === 'string' ? [entry] : lookup(state.copies, entry.copiesOf);
    if (!copies) return void missing.push((entry as { copiesOf: Id }).copiesOf);
    for (const id of copies) {
      if (lookup(state.bodies, id)) bodies.push({ id, place: i + 1 });
      else missing.push(id);
    }
  });
  return missing.length ? { missing } : { bodies };
}

export const BASE: Record<'XY' | 'XZ' | 'YZ', Frame> = {
  XY: { origin: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], normal: [0, 0, 1] },
  XZ: { origin: [0, 0, 0], x: [1, 0, 0], y: [0, 0, 1], normal: [0, -1, 0] },
  YZ: { origin: [0, 0, 0], x: [0, 1, 0], y: [0, 0, 1], normal: [1, 0, 0] },
};

export const MESSAGE: Record<IssueCode, string> = {
  brokenReference: 'The reference leads to a plane, face, sketch or body that does not exist at this point of the timeline.',
  noProfile: 'The selected region is not in the sketch.',
  invalidProfile: 'Curves of the sketch cross or touch away from joined points, or are closer to each other than the division of arcs into segments can resolve.',
  nonPlanarFace: 'The face is not planar.',
  emptyResult: 'The operation would remove the whole body.',
  kernelFailure: 'The geometric kernel could not perform the operation.',
  sketchConflict: 'The constraints of the sketch contradict each other or the sketch could not be solved.',
  brokenProjection: 'The projected geometry is no longer in its source; it keeps its last valid place.',
  degenerateProjection: 'The geometry has no extent in this sketch: it projects to a point.',
  unsupportedProjection: 'The geometry cannot be projected into this sketch.',
  noEffect: 'The operation did not change the body.',
  gearMesh: 'The gear cannot be put in mesh with the gear it refers to.',
  gearInterference: 'The tip of one gear of the pair runs into the root of the other.',
  invalidExpression: 'The expression of a field cannot be evaluated or gives a value outside the range of the field.',
  invalidExtent: 'The extent cannot use its plane: the tool cannot reach the plane it is to end in, or cannot start in its start plane.',
  invalidHole: 'The dimensions do not make a hole.',
  invalidPattern: 'The counts, the directions and the spans do not make a pattern.',
  importedTarget: 'A target or a tool is an imported mesh, which no feature may change.',
  invalidClearance: 'The tool cannot be moved outwards by the clearance without a change of its shape, or a face its copies share would move to two surfaces under one name.',
  invalidAxis: 'The axis cannot be used: its line has no length or its face has no axis; for a revolve it does not lie in the plane of the profile or the profile lies on both sides of it; for the tilt of a plane it is not parallel to the plane.',
  unsupportedEdge:
    'The edge cannot be chamfered or filleted: only a straight edge between two planes and a circular edge between a plane, a cylinder or a cone about one axis can, ending at a plane, running out into a hole, a pocket or a boss it crosses (a cylinder; for a circular edge also a plane parallel to its axis, such as the side of a keyway), running out through a round wall into the air outside it, meeting another edge of the same feature at a vertex, or running on smoothly into an edge of the same feature. An edge that would have to stop at a round face or bridge a gap is not taken yet.',
  blendDoesNotFit: 'The chamfer or fillet does not fit on the faces next to the edge: a face would vanish, or the tool reaches material it must not touch.',
  jointLimits: 'The lower limit of the joint is above its upper limit.',
  jointOutOfLimits: 'The value of the joint is outside its limits.',
  brokenCopies: 'A mirror or pattern of the sketch cannot make all its copies.',
  insertedIssues: 'The inserted document did not recompute cleanly with the values of this insertion: a feature of it is in error or a check of it fails.',
  notJoined:
    'The added material is not joined to the body: a piece of it touches the body nowhere (or only along an edge or at a point), so the body is in separate pieces after this feature. If a later feature joins them, `pieces` of the query body is 1 at the end; put that feature first to clear this warning.',
  unconditionalDependent:
    'The feature refers to a feature that a condition can suppress and has no condition of its own: while that feature is switched off, this one ends in brokenReference (a sketch only loses the source of a projection, which keeps its last place, and a gear its mesh, and uses its parameter rotation). If it belongs to the switched group, give it the same condition (setSuppressed). If it must exist in every variant, take the reference out: stand on or project from something that is always there, or move what it takes from the switched feature into a feature of its own with the condition.',
  invalidThread: 'The fields and the faces do not make a thread.',
  noCopies: 'The thread takes the copies of its faces, and the body has no copy of a listed face: the thread stands before its pattern, or the pattern is gone.',
  mirroredThread: 'The mirror turned the hand of threads on its copy: the copy is the mirror image of the body.',
};
// Appended to the detail of a kernelFailure of a union (a combine) and of an add (D77). Its usual
// cause: the two bodies meet flush at a round rim that two features divided into different polygons
// (a hole, a tapered cut, an offset outline), and a face of one leaves the rim at a slope; the
// crescents between the polygons are below the resolution of the adapter. Joining first and cutting
// the rim through both afterwards avoids it. The kernel's text stays in front.
export const FLUSH_RIM_ADVICE = '; if the bodies meet flush at a round edge that separate features made, join first and cut that edge through both afterwards';

// The detail of an emptyResult of a union (a combine) and of an add. It follows the lead of the
// code (`issue`: "The operation would remove the whole body. (…)"), which other features share, so
// it says how a union comes to that: joining removes nothing, so an empty union is the weld of the
// adapter, whose tolerances grow with the largest coordinate (docs/architecture/ports.md,
// SolidKernel): bodies far from the origin and smaller than it resolves there vanish.
export const EMPTY_UNION = 'the union came out empty: the bodies are smaller than the kernel resolves this far from the origin (about a millionth of the largest coordinate), so its weld left nothing of them; make them larger, or build them nearer the origin';

export const issue = (code: IssueCode, refs?: unknown[], detail?: string): Issue => ({ code, message: detail ? `${MESSAGE[code]} (${detail})` : MESSAGE[code], ...(refs ? { refs } : {}) });

// The largest coordinate of a solid: the scale its float32 positions are precise to.
export const reach = (s: Solid): number => s.positions.reduce((max, value) => Math.max(max, Math.abs(value)), 0);

// The frame of a plane reference in a state: a base plane, a plane feature, or a planar face of a body.
export function frame(ref: PlaneRef, state: State): Frame | IssueCode {
  if (ref.kind === 'base') return BASE[ref.plane];
  if (ref.kind === 'plane') return lookup(state.planes, ref.feature) ?? 'brokenReference';
  const solid = lookup(state.bodies, ref.body);
  const id = faceNumber(state, ref.face);
  if (!solid || id === undefined) return 'brokenReference';
  return faceFrame(analyzeBody(solid, state.faceNames, state.faceInfos, state.chordTolerance), id, state.faceInfos[id]);
}

// The line of an axis reference in a state: a base axis through the origin, the normal of a sketch
// through one of its solved points, or a line of a sketch through its point `a` from `a` to `b`
// (the direction is then `b − a`, not of unit length). A sketch that did not evaluate, a point or
// a line without a place in it is `brokenReference`; a line whose ends are not more than
// `LENGTH_TOLERANCE` apart is `invalidAxis` with the line in `refs` and `detail` saying so. A projected line whose edge is
// gone keeps its last valid place in the sketch, and so does the axis.
// The axis of a round face (D60): the line of its exact surface through the origin of a cylinder,
// the apex of a cone or the centre of a torus, its unit direction turned to the sense the build
// gave the face (`along`). A body or a face not in the state (the face not on that body) is
// `brokenReference`; a face without an axis is `invalidAxis` with the axis in `refs`.
export function axis(ref: AxisRef, state: State): { point: Vec3; direction: Vec3 } | { code: IssueCode; refs: unknown[]; detail?: string } {
  if (ref.kind === 'base') return { point: [0, 0, 0], direction: [ref.axis === 'X' ? 1 : 0, ref.axis === 'Y' ? 1 : 0, ref.axis === 'Z' ? 1 : 0] };
  if (ref.kind === 'face') {
    const solid = lookup(state.bodies, ref.body);
    if (!solid) return { code: 'brokenReference', refs: [ref.body] };
    const id = faceNumber(state, ref.face);
    if (id === undefined || !analyzeBody(solid, state.faceNames, state.faceInfos, state.chordTolerance).normalSum.has(id)) return { code: 'brokenReference', refs: [ref.face] };
    const info = state.faceInfos[id];
    if (info.planar || (info.surface !== 'cylinder' && info.surface !== 'cone' && info.surface !== 'torus')) {
      return { code: 'invalidAxis', refs: [ref], detail: `the face is ${info.planar ? 'a plane' : `a surface of the kind ${info.surface === 'mesh' ? 'general' : info.surface}`} and has no axis` };
    }
    const unit = unit3(info.axis);
    const direction = dot3(unit, info.along) < 0 ? mul3(unit, -1) : unit;
    return { point: info.surface === 'cone' ? info.apex : info.center, direction: [direction[0] + 0, direction[1] + 0, direction[2] + 0] };
  }
  const sketch = lookup(state.sketches, ref.sketch);
  if (!sketch) return { code: 'brokenReference', refs: [ref.sketch] };
  if (ref.kind === 'sketchLine') {
    const line = sketch.curves.get(ref.line)?.shape;
    const [a, b] = line?.type === 'line' ? [lookup(sketch.geometry.points, line.a), lookup(sketch.geometry.points, line.b)] : [];
    if (!a || !b) return { code: 'brokenReference', refs: [ref.line] };
    if (Math.hypot(b.x - a.x, b.y - a.y) <= LENGTH_TOLERANCE) return { code: 'invalidAxis', refs: [ref.line], detail: 'the line of the axis has no length' };
    const from = toWorld(sketch.frame, a.x, a.y);
    return { point: from, direction: sub3(toWorld(sketch.frame, b.x, b.y), from) };
  }
  const at = lookup(sketch.geometry.points, ref.point);
  if (!at) return { code: 'brokenReference', refs: [ref.point] };
  return { point: toWorld(sketch.frame, at.x, at.y), direction: sketch.frame.normal };
}

// Applies a tool to its targets: a boolean operation with each of them. It works from the recipe
// alone, so any feature that produces a tool (an extrusion today) is applied the same way, and
// a pattern applies it again in another placement.
// - A missing target is a broken reference.
// - A target that has a face of an imported mesh (the body of a mesh feature, or a copy of it) is
//   the error `importedTarget` with those targets in `refs`, before anything is built (D55).
// - A cut that would remove a whole target is an error and changes none of them.
// - Targets the tool did not change are returned in `unchanged`. When it changed none, its faces
//   are in no body and do not enter the face table either.
// - A tool marked `refuseChange` that changed a target is the error of the mark, with the changed
//   targets in `refs`, and changes none of them; also when it would remove a target whole.
// - A tool of a mirrored placement (a copy of the pattern `mirror`) is turned over right after its
//   build. A build places every vertex by the frame it is given and winds its triangles as for
//   a right-handed frame; in the left-handed frame of a mirrored copy every triangle then faces
//   inwards. Here, once for every build; a build must not correct it itself.
export function applyTool(recipe: ToolRecipe, model: Model, kernel: SolidKernel, placement?: Placement): Applied {
  const missing = recipe.targets.filter((target) => !lookup(model.bodies, target));
  if (missing.length || recipe.targets.length === 0) return { ok: false, code: 'brokenReference', refs: missing.length ? missing : [recipe.targets] };
  const imported = recipe.targets.filter((target) => isImported(model.bodies[target], model.faceInfos));
  if (imported.length) return { ok: false, code: 'importedTarget', refs: imported };
  const first = model.faceNames.length;
  const bodies = { ...model.bodies };
  const unchanged: Id[] = [];
  let tool: BuiltTool;
  let joining = false; // the boolean of an add is running: its failure gets the advice of D77
  try {
    tool = recipe.build(recipe.targets.map((target) => model.bodies[target]), first, placement);
    if (placement && mirrors(placement.transform)) tool = { ...tool, solid: turnedOver(tool.solid) };
    for (const target of recipe.targets) {
      const before = model.bodies[target];
      joining = recipe.operation === 'add';
      const result = kernel.boolean(recipe.operation === 'add' ? 'union' : 'difference', before, tool.solid);
      joining = false;
      // a tool that must not change a target and removed one whole is the error of its mark, not emptyResult
      if (result.triangles.length === 0) return tool.refuseChange ? { ok: false, code: tool.refuseChange.code, refs: [target], detail: tool.refuseChange.detail } : { ok: false, code: 'emptyResult', refs: [target], ...(recipe.operation === 'add' ? { detail: EMPTY_UNION } : {}) };
      // No effect: the volume did not change. For a cut, moreover, no face of the tool may be in the
      // result; for an add there may be (a tool inside the body whose face is flush with a face of
      // the body renames it). The change of volume is measured against the smaller of the two
      // bodies: a small boss on a large plate does have an effect.
      // A cut copy of a pattern has no effect also when faces of its tool are in the result but
      // the shape is what it was: a copy that lands on what is cut already (five copies over
      // 360°) would otherwise only take the faces of the original over, silently. The shape is
      // what it was when every face of the tool in the result lies on the surface the target had;
      // the volume alone does not say it, because its tolerance grows with the bodies and a copy
      // that cuts a small corner off a large plate does have an effect.
      const volume = volumeOf(before);
      const scale = Math.min(Math.abs(volume), Math.abs(volumeOf(tool.solid)));
      const sameVolume = Math.abs(volumeOf(result) - volume) <= 1e-6 * Math.max(1, scale);
      const renamedOnly = () => placement !== undefined && onSurface(result, first, before, 1e-5 * Math.max(1, reach(before)));
      if (sameVolume && (recipe.operation === 'add' || !result.faceIds.some((face) => face >= first) || renamedOnly())) unchanged.push(target);
      else bodies[target] = result;
    }
  } catch (error) {
    if (error instanceof ToolProblem) return { ok: false, code: error.code, ...(error.refs ? { refs: error.refs } : {}), ...(error.detail ? { detail: error.detail } : {}) };
    return { ok: false, code: 'kernelFailure', detail: (error instanceof Error ? error.message : String(error)) + (joining ? FLUSH_RIM_ADVICE : '') };
  }
  if (unchanged.length === recipe.targets.length) return { ok: true, model, unchanged };
  if (tool.refuseChange) return { ok: false, code: tool.refuseChange.code, refs: recipe.targets.filter((target) => !unchanged.includes(target)), detail: tool.refuseChange.detail };
  return { ok: true, model: { ...withFaces(model, tool, first), bodies }, unchanged };
}

// Has a body a face of an imported mesh (D55)? No feature changes such a body: the kernel keeps flush
// faces safe only for faces it knows as planar, and a flat region of an imported mesh is not one.
export function isImported(solid: Solid, faceInfos: readonly FaceInfo[]): boolean {
  let last = -1;
  for (const face of solid.faceIds) {
    if (face === last) continue;
    last = face;
    const info = faceInfos[face];
    if (!info.planar && info.surface === 'mesh') return true;
  }
  return false;
}

// The result of a feature that applied its tool to its targets (an extrusion that adds or cuts,
// a hole), from what `applyTool` answered. The recipe is stored even when nothing changed: a copy
// in a pattern can hit what the original missed. An add that changed its target is judged for
// loose pieces (`notJoined`, D79); an add has one target, so it is never both warnings.
export function toolResult(id: Id, recipe: ToolRecipe, applied: Applied, state: State, done: Done, failed: Failed, kernel: SolidKernel): Step {
  if (!applied.ok) return failed(applied.code, applied.refs, applied.detail);
  const tools = { ...state.tools, [id]: recipe };
  const { unchanged } = applied;
  if (unchanged.length === recipe.targets.length) return { state: done({ status: 'warning', warnings: [issue('noEffect', unchanged)] }, { tools }) };
  // Only some targets were missed: the general text would read as if nothing had happened.
  const warnings = unchanged.length ? [issue('noEffect', unchanged, 'only the targets in refs; the others were changed')] : [];
  if (recipe.operation === 'add') {
    const old = (face: number): boolean => face < state.faceNames.length;
    // an add has one target
    const target = recipe.targets[0];
    const found = loosePieces(kernel, state.bodies[target], applied.model.bodies[target], old);
    if (found.pieces.length) warnings.push(notJoined([target], found.pieces, found.unmeasured));
  }
  return { state: done({ status: warnings.length ? 'warning' : 'ok', warnings }, { ...applied.model, tools }) };
}

// A loose piece of a body after a step that added material to it (D79): its volume, the middle of
// its box and its face numbers.
export interface LoosePiece {
  volume: number;
  at: Vec3;
  faces: number[];
}

// The most pieces of one body that `loosePieces` asks the kernel about in one step (D79). A piece
// the boxes do not clear costs one intersection with the body, about 30 ms on a body of 23 000
// triangles; a grid of 99 loose copies in a pocket took 2.9 s at every recompute of its pattern.
// The pieces beyond the bound are not measured and the detail says so; the warning stays.
export const LOOSE_KERNEL_CHECKS = 30;

// The loose pieces of a body after a step that added material to it: the pieces of `after`
// (`bodyPieces`: closed shells above the threshold) that have no face only `before` can have given
// them (`old`, said by the caller) and share nothing with `before` (`sharesWith`, at most the
// threshold). Nothing is measured while `after` is one piece. A piece whose box overlaps the box of
// `before` goes to the kernel; after `LOOSE_KERNEL_CHECKS` of them the others are not measured. A
// piece that was not measured, by the bound or because both calls of the kernel threw, is counted
// in `unmeasured` and not reported, so the loose pieces and `unmeasured` add up to the candidates
// that were not cleared.
export function loosePieces(kernel: SolidKernel, before: Solid, after: Solid, old: (face: number) => boolean): { pieces: LoosePiece[]; unmeasured: number } {
  const pieces = bodyPieces(after);
  if (pieces.length < 2) return { pieces: [], unmeasured: 0 };
  const loose: LoosePiece[] = [];
  const box = boxOfTriangles(before);
  let asked = 0;
  let unmeasured = 0;
  for (const piece of pieces) {
    const faces = [...new Set(piece.solid.faceIds)].sort((a, b) => a - b);
    if (faces.some(old)) continue;
    const { min, max } = boxOfTriangles(piece.solid);
    if (!boxesApart(box, { min, max })) {
      if (asked === LOOSE_KERNEL_CHECKS) {
        unmeasured++;
        continue;
      }
      asked++;
    }
    const shared = sharesWith(kernel, before, piece.solid, box);
    if (shared === undefined) unmeasured++;
    if (shared === undefined || !(shared <= INTERFERENCE_THRESHOLD)) continue;
    loose.push({ volume: piece.volume, at: [0, 1, 2].map((axis) => (min[axis] + max[axis]) / 2) as Vec3, faces });
  }
  return { pieces: loose, unmeasured };
}

// The warning `notJoined` with its refs and the detail of its pieces: how many, their volume and
// where the largest is, to four significant digits; with pieces left unmeasured (the bound, or the
// kernel refused them), how many were not measured.
export function notJoined(refs: unknown[], pieces: readonly LoosePiece[], unmeasured = 0): Issue {
  const four = (value: number): string => String(Number(value.toPrecision(4)) + 0);
  const largest = pieces.reduce((a, b) => (b.volume > a.volume ? b : a));
  const where = `(${largest.at.map(four).join(', ')})`;
  const total = pieces.reduce((sum, piece) => sum + piece.volume, 0);
  const least = unmeasured ? 'at least ' : '';
  const counted = pieces.length === 1 ? `${least}1 piece of ${four(total)} mm³ around ${where}` : `${least}${pieces.length} pieces of ${four(total)} mm³ together, the largest around ${where}`;
  const rest = unmeasured ? `; ${unmeasured} more ${unmeasured === 1 ? 'piece was' : 'pieces were'} not measured (the kernel is asked about at most ${LOOSE_KERNEL_CHECKS} per body, or refused)` : '';
  return issue('notJoined', refs, counted + rest);
}

// The face tables of a model with the faces of a new tool appended.
export function withFaces(state: Model, tool: BuiltTool, first: number): Pick<State, 'faceNames' | 'faceInfos' | 'faceIds'> {
  return {
    faceNames: [...state.faceNames, ...tool.faces.map((f) => f.name)],
    faceInfos: [...state.faceInfos, ...tool.faces.map((f) => f.info)],
    faceIds: new Map([...state.faceIds, ...tool.faces.map((f, i): [string, number] => [faceKey(f.name), first + i])]),
  };
}
