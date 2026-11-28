// The pattern feature: repeats the tools of earlier features, or a finished body, in the transforms
// of its copies: turned around an axis, shifted along a direction, or mirrored in a plane (D53).
import { GRID_STRIDE, MAX_PATTERN_PLACES, PATTERN_ANGLE, PATTERN_COUNT, PATTERN_LENGTH, PATTERN_SPACING } from '../pattern-numbers';
import { type LoosePiece, applyTool, axis, frame, issue, lookup, loosePieces, notJoined } from '../recompute/services';
import { copyKey, movedThread, threadsOn } from '../recompute/thread';
import type { Model, Placement, State, Step, StepContext } from '../recompute/state';
import { type RigidTransform, compose, reflection, rotation, shift, transformFace, transformSolid } from '../solid';
import type { AxisRef, FaceName, Id, Issue, IssueCode, LinearSpan, PatternFeature, PatternTransform, SolidKernel, Vec3 } from '../types';
import { LENGTH_TOLERANCE, faceKey, len3, sub3 } from '../util';
import { type Dict, type FeatureRef, type ValidationContext, axisRef, axisRefs, base, fail, object, oneOf, onlyFields, planeRef, planeRefs, string } from '../validation';
import type { FeatureModule } from './module';

// The bounds and the specs of the numbers of a pattern live in a leaf, which the mirror and pattern
// in a sketch read too (D68); the engine exports them from here as before.
export { GRID_STRIDE, MAX_PATTERN_COUNT, MAX_PATTERN_PLACES } from '../pattern-numbers';

function patternFeature(o: Dict, what: string, context: ValidationContext): PatternFeature {
  const { fields } = context;
  const given = object(o.source, `${what}.source`);
  let source: PatternFeature['source'];
  const sourceType = oneOf(given.type, ['features', 'body'] as const, `${what}.source.type`);
  onlyFields(given, ['type', sourceType === 'features' ? 'features' : 'body'], `${what}.source`, `a source of the type ${sourceType}`);
  if (sourceType === 'features') {
    if (!Array.isArray(given.features) || given.features.length === 0) return fail(`${what}.source.features: a non-empty list of feature IDs is expected`);
    const features = (given.features as unknown[]).map((id, i) => string(id, `${what}.source.features[${i}]`));
    if (new Set(features).size < features.length) fail(`${what}.source.features: a feature is listed twice`);
    for (const id of features) context.requireRef({ id, kind: 'tool' }, `${what}.source.features`);
    source = { type: 'features', features };
  } else {
    const body = string(given.body, `${what}.source.body`);
    context.requireRef({ id: body, kind: 'body' }, `${what}.source.body`);
    source = { type: 'body', body };
  }
  return { ...base(o, what, context.fields), type: 'pattern', source, transform: patternTransform(object(o.transform, `${what}.transform`), `${what}.transform`, context) };
}

// The transform by its kind; every kind lists its fields, so a field of another kind is refused.
function patternTransform(transform: Dict, what: string, context: ValidationContext): PatternTransform {
  const { fields } = context;
  const type = oneOf(transform.type, ['circular', 'linear', 'mirror'] as const, `${what}.type`);
  const owner = `a transform of the type ${type}`;
  if (type === 'mirror') {
    onlyFields(transform, ['type', 'plane'], what, owner);
    return { type, plane: planeRef(context, transform.plane, `${what}.plane`) };
  }
  if (type === 'linear') {
    onlyFields(transform, ['type', 'direction', 'count', 'span', 'second'], what, owner);
    const first = linearDirection(transform, what, 'transform', context);
    if (transform.second === undefined) return { type, ...first };
    // `null` removes a second direction in a patch; in a feature it is no value: a row leaves the field out
    if (transform.second === null) return fail(`${what}.second: an object { direction, count, span } is expected; leave the field out for a row`);
    const given = object(transform.second, `${what}.second`);
    // a second direction is not a transform of its own: no `type`, and no `second` in it
    onlyFields(given, ['direction', 'count', 'span'], `${what}.second`, 'a second direction');
    return { type, ...first, second: linearDirection(given, `${what}.second`, 'transform/second', context) };
  }
  onlyFields(transform, ['type', 'axis', 'count', 'span'], what, owner);
  const axis = axisRef(context, transform.axis, `${what}.axis`);
  const count = fields.number(transform.count, 'transform/count', PATTERN_COUNT, `${what}.count`);
  const span = object(transform.span, `${what}.span`);
  const full = oneOf(span.type, ['full', 'angle'] as const, `${what}.span.type`) === 'full';
  onlyFields(span, full ? ['type'] : ['type', 'angle'], `${what}.span`, `a span of the type ${full ? 'full' : 'angle'}`);
  return { type, axis, count, span: full ? { type: 'full' } : { type: 'angle', angle: fields.number(span.angle, 'transform/span/angle', PATTERN_ANGLE, `${what}.span.angle`) } };
}

// One direction of a linear pattern: the first one, at `transform/…`, or the second of a grid, at
// `transform/second/…`.
function linearDirection(given: Dict, what: string, path: string, context: ValidationContext): { direction: AxisRef; count: number; span: LinearSpan } {
  const { fields } = context;
  const direction = axisRef(context, given.direction, `${what}.direction`);
  const count = fields.number(given.count, `${path}/count`, PATTERN_COUNT, `${what}.count`);
  const span = object(given.span, `${what}.span`);
  const kind = oneOf(span.type, ['spacing', 'length'] as const, `${what}.span.type`);
  onlyFields(span, ['type', kind], `${what}.span`, `a span of the type ${kind}`);
  return {
    direction,
    count,
    span:
      kind === 'spacing'
        ? { type: kind, spacing: fields.number(span.spacing, `${path}/span/spacing`, PATTERN_SPACING, `${what}.span.spacing`) }
        : { type: kind, length: fields.number(span.length, `${path}/span/length`, PATTERN_LENGTH, `${what}.span.length`) },
  };
}

// A pattern: the transforms of its copies, then either the tools of the source features applied
// in each of them, or the source body copied into each of them. The rest of the step does not
// know what kind of transform it is.
function step(feature: PatternFeature, { state, deps, done, failed }: StepContext): Step {
  const places = placesOf(feature.transform, state);
  if ('code' in places) return failed(places.code, places.refs, places.detail);
  const placements = places.map(({ transform, index }): Placement => ({ transform, copy: { pattern: feature.id, index } }));
  const { source } = feature;
  // the transform of every copy, by its tag: a thread with `copies` carries the helix of a face
  // to its copies by it, and follows only the tags that are here (D76)
  const copyTransforms = new Map(state.copyTransforms);
  for (const { transform, copy } of placements) copyTransforms.set(copyKey(copy), transform);

  if (source.type === 'body') {
    const solid = lookup(state.bodies, source.body);
    if (!solid) return failed('brokenReference', [source.body]);
    // Every face the body has at this moment (faces of several features, of earlier patterns too)
    // gets a new number for each copy, with the copy tag appended to its name and its description
    // moved with the copy.
    const faces = [...new Set(solid.faceIds)].sort((a, b) => a - b);
    const model: Model = { bodies: { ...state.bodies }, faceNames: [...state.faceNames], faceInfos: [...state.faceInfos], faceIds: new Map(state.faceIds) };
    const created: Id[] = [];
    // the threads on the faces of the body go with it (D76); a mirror turns their hand
    const carried = threadsOn(state, solid);
    const threads = [...state.threads];
    const turned = { left: 0, right: 0 };
    for (const { transform, copy } of placements) {
      const renumbered = new Map<number, number>();
      for (const face of faces) {
        const name: FaceName = { ...state.faceNames[face], copy: [...(state.faceNames[face].copy ?? []), copy] };
        renumbered.set(face, model.faceNames.length);
        model.faceIds.set(faceKey(name), model.faceNames.length);
        model.faceNames.push(name);
        model.faceInfos.push(transformFace(transform, state.faceInfos[face]));
      }
      const id = `${feature.id}/${copy.index}`;
      model.bodies[id] = transformSolid(transform, solid, (face) => renumbered.get(face) as number);
      created.push(id);
      for (const record of carried) {
        const moved = movedThread(record, transform, renumbered.get(record.face) as number);
        threads.push(moved);
        if (moved.hand !== moved.stated && record.hand === record.stated) turned[moved.hand]++;
      }
    }
    const warnings = turned.left + turned.right ? [issue('mirroredThread', created, mirroredText(turned))] : [];
    // the copies an entry `{ copiesOf }` of a list of bodies stands for (D83)
    return { state: done({ status: warnings.length ? 'warning' : 'ok', warnings, bodies: created }, { ...model, threads, copyTransforms, copies: { ...state.copies, [feature.id]: created } }) };
  }

  // Features: a source that is missing, suppressed or in error has no recipe. A source that ended
  // with `noEffect` has one, because a turned copy can hit what the original missed.
  const missing = source.features.filter((id) => !lookup(state.tools, id));
  if (missing.length) return failed('brokenReference', missing);
  let model: Model = state;
  const idle: { copy: number; feature: Id; targets: Id[] }[] = [];
  // the applications whose recipe adds, by the target they changed, for the check of loose pieces
  const adding = new Map<Id, Application[]>();
  for (const placement of placements) {
    for (const id of source.features) {
      const recipe = state.tools[id];
      const applied = applyTool(recipe, model, deps.kernel, placement);
      // The pattern is atomic: one failed copy and the model stays as it was before the pattern.
      // The copy is named by the first of `refs`, not in the text: a client names it its own way.
      if (!applied.ok) return failed(applied.code, [{ copy: placement.copy.index, feature: id }, ...(applied.refs ?? [])], applied.detail);
      if (applied.unchanged.length) idle.push({ copy: placement.copy.index, feature: id, targets: applied.unchanged });
      if (recipe.operation === 'add') {
        for (const target of recipe.targets) {
          if (applied.unchanged.includes(target)) continue;
          if (!adding.has(target)) adding.set(target, []);
          (adding.get(target) as Application[]).push({ copy: placement.copy.index, feature: id });
        }
      }
      model = applied.model;
    }
  }
  const warnings = idle.length ? [issue('noEffect', idle, 'some copies changed none or only some of their targets')] : [];
  const loose = looseApplications(feature.id, state, model, adding, placements, source.features, deps.kernel);
  if (loose) warnings.push(loose);
  return { state: done({ status: warnings.length ? 'warning' : 'ok', warnings }, { ...model, copyTransforms }) };
}

// What the warning `mirroredThread` says: how many threads a mirror of a body turned to which hand.
function mirroredText(turned: { left: number; right: number }): string {
  const parts = (['left', 'right'] as const).filter((hand) => turned[hand]).map((hand) => `${turned[hand]} thread${turned[hand] === 1 ? '' : 's'} became ${hand}-hand`);
  return `${parts.join(' and ')} on the mirrored copy; a thread feature placed after the mirror, on the faces of the copy, keeps the stated hand`;
}

// An application of a pattern of features: a source in a copy.
interface Application {
  copy: number;
  feature: Id;
}

// The warning `notJoined` of a pattern of features (D79), judged once after all copies: for every
// target an adding application changed, the loose pieces of the body against the body before the
// pattern (every face a copy made has a number from `state.faceNames.length` on). A piece names the
// applications by its faces (the source in `feature`, the copy in the tag of this pattern), only
// those whose recipe adds and that changed the target: a cut of the same pattern that trimmed the
// piece added nothing. Where its faces name no such application (every face was cut again), the
// adding applications of the copies its faces name are named, and where they name none either, every
// adding application of the target. `refs` come in the order of the copies, then of the sources.
function looseApplications(pattern: Id, state: State, model: Model, adding: ReadonlyMap<Id, Application[]>, placements: readonly Placement[], sources: readonly Id[], kernel: SolidKernel): Issue | undefined {
  const old = (face: number): boolean => face < state.faceNames.length;
  const key = (copy: number, feature: Id): string => `${copy}:${feature}`;
  const named = new Map<string, Id[]>(); // the application → the targets it left a loose piece in
  const pieces: LoosePiece[] = [];
  let unmeasured = 0;
  for (const [target, applications] of adding) {
    const judged = loosePieces(kernel, state.bodies[target], model.bodies[target], old);
    unmeasured += judged.unmeasured;
    const found = judged.pieces;
    if (!found.length) continue;
    pieces.push(...found);
    const adds = new Set(applications.map((a) => key(a.copy, a.feature)));
    for (const piece of found) {
      const tags = piece.faces.map((face) => ({ feature: model.faceNames[face].feature, copy: model.faceNames[face].copy?.find((tag) => tag.pattern === pattern)?.index }));
      let hit = tags.filter((tag) => tag.copy !== undefined && adds.has(key(tag.copy, tag.feature))).map((tag) => key(tag.copy as number, tag.feature));
      if (!hit.length) {
        const copies = new Set(tags.map((tag) => tag.copy));
        hit = applications.filter((a) => copies.has(a.copy)).map((a) => key(a.copy, a.feature));
      }
      if (!hit.length) hit = [...adds];
      for (const application of hit) {
        const targets = named.get(application) ?? [];
        if (!targets.includes(target)) targets.push(target);
        named.set(application, targets);
      }
    }
  }
  if (!pieces.length) return undefined;
  const refs = placements.flatMap(({ copy }) =>
    sources.flatMap((feature) => {
      const targets = named.get(key(copy.index, feature));
      return targets ? [{ copy: copy.index, feature, targets: state.tools[feature].targets.filter((t) => targets.includes(t)) }] : [];
    }),
  );
  return notJoined(refs, pieces, unmeasured);
}

// A copy of a pattern: its transform and its number (`<pattern>/<index>`, the tag of its faces,
// `refs` of the shape `{ copy }`).
interface PatternCopy {
  transform: RigidTransform;
  index: number;
}
type Refused = { code: IssueCode; refs: unknown[]; detail?: string };

// The places of the copies of a pattern (their transforms and numbers) in the order of their
// numbers, the original excluded. A row, a circle and
// a mirror number the transforms of `transformsOf` from 1; a grid numbers its places i + 1000 · j.
export function placesOf(transform: PatternTransform, state: State): PatternCopy[] | Refused {
  if (transform.type === 'linear' && transform.second) return gridOf(transform, transform.second, state);
  const transforms = transformsOf(transform, state);
  return 'code' in transforms ? transforms : transforms.map((t, i) => ({ transform: t, index: i + 1 }));
}

// The step of a direction of a linear pattern: a spacing, or a length divided among the places
// (none for a count of 1).
const stepOf = (count: number, span: LinearSpan): number => (span.type === 'spacing' ? span.spacing : count > 1 ? span.length / (count - 1) : 0);
const spanPath = (prefix: string, span: LinearSpan): string => `${prefix}/span/${span.type}`;

// The copies of a grid (D53), row by row: for j from 0 and i from 0 without (0, 0), the shift by
// i steps along the first direction and j along the second, numbered i + GRID_STRIDE · j. The
// directions are resolved first (their error is the error of the pattern), then the bound of the
// places; then each place, the translation of the transform that is built, is compared with the
// original and with every place before it, and the first pair at most `LENGTH_TOLERANCE` apart is
// the error. The places are compared, not the meshes (a limit stated in architecture/pattern.md).
type Linear = Extract<PatternTransform, { type: 'linear' }>;
function gridOf(transform: Linear, second: NonNullable<Linear['second']>, state: State): PatternCopy[] | Refused {
  const a = axis(transform.direction, state);
  if ('code' in a) return a;
  const b = axis(second.direction, state);
  if ('code' in b) return b;
  const places = transform.count * second.count;
  if (places > MAX_PATTERN_PLACES) {
    return { code: 'invalidPattern', refs: ['transform/count', 'transform/second/count'], detail: `${transform.count} × ${second.count} is ${places} places; a pattern has at most ${MAX_PATTERN_PLACES}, the original included` };
  }
  const u = stepOf(transform.count, transform.span);
  const v = stepOf(second.count, second.span);
  const refs = ['transform/direction', 'transform/count', spanPath('transform', transform.span), 'transform/second/direction', 'transform/second/count', spanPath('transform/second', second.span)];
  const seen: { index: number; at: Vec3 }[] = [{ index: 0, at: [0, 0, 0] }];
  const copies: PatternCopy[] = [];
  for (let j = 0; j < second.count; j++) {
    for (let i = 0; i < transform.count; i++) {
      if (i === 0 && j === 0) continue;
      const t = compose(shift(a.direction, i * u), shift(b.direction, j * v));
      const index = i + GRID_STRIDE * j;
      const at = t.translation;
      const met = seen.find((place) => len3(sub3(place.at, at)) <= LENGTH_TOLERANCE);
      if (met) return { code: 'invalidPattern', refs, detail: met.index === 0 ? `the copy ${index} would stand in the place of the original` : `the copies ${met.index} and ${index} would stand in one place` };
      seen.push({ index, at });
      copies.push({ transform: t, index });
    }
  }
  return copies;
}

// The transforms of the copies of a pattern without a grid, the original excluded: copy 1 first.
function transformsOf(transform: PatternTransform, state: State): RigidTransform[] | Refused {
  if (transform.type === 'mirror') {
    // the plane is resolved as the plane of a sketch is; its error is the error of the pattern
    const plane = frame(transform.plane, state);
    if (typeof plane === 'string') return { code: plane, refs: [transform.plane] };
    return [reflection(plane.origin, plane.normal)];
  }
  if (transform.type === 'linear') {
    const { count, span } = transform;
    const line = axis(transform.direction, state);
    if ('code' in line) return line;
    // only the direction of the axis is used; a length lies between the original and the last copy
    const step = stepOf(count, span);
    return Array.from({ length: count - 1 }, (_, i) => shift(line.direction, step * (i + 1)));
  }
  const { count, span } = transform;
  const line = axis(transform.axis, state);
  if ('code' in line) return line;
  const { point, direction } = line;
  // full circle: the copies divide it evenly; an angle: it lies between the first and the last copy
  const step = span.type === 'full' ? (2 * Math.PI) / count : count > 1 ? span.angle / (count - 1) : 0;
  return Array.from({ length: count - 1 }, (_, i) => rotation(point, direction, step * (i + 1)));
}

export const pattern: FeatureModule<PatternFeature> = {
  info: {
    title: 'Pattern',
    summary:
      'Repeats its source: a list of features that apply a tool: extrusions and revolves with the operation add or cut, holes (each copy of their tools is built again in its place and applied to the targets of the feature it comes from), or a finished body (the copies are new bodies `<pattern>/<number>`, numbered from 1). ' +
      'Three kinds of `transform`: `circular` turns the copies around an axis, over the full circle (`span: { type: "full" }`) or within an angle between the first and the last copy; `linear` shifts them along the direction of an axis by a `spacing` between neighbours or over a `length` between the original and the last copy, and with `second` (a direction, a count and a span of its own) makes a grid whose copy i steps along the first direction and j along the second has the number i + 1000 · j (at most 200 places, no two in one place); `mirror` makes one copy, number 1, the mirror image in a plane. The count includes the original.',
    // the count once per kind that has one: a condition names one value
    fields: [
      { path: 'transform/count', spec: PATTERN_COUNT, when: { path: 'transform/type', equals: 'circular' } },
      { path: 'transform/span/angle', spec: PATTERN_ANGLE, when: { path: 'transform/span/type', equals: 'angle' } },
      { path: 'transform/count', spec: PATTERN_COUNT, when: { path: 'transform/type', equals: 'linear' } },
      { path: 'transform/span/spacing', spec: PATTERN_SPACING, when: { path: 'transform/span/type', equals: 'spacing' } },
      { path: 'transform/span/length', spec: PATTERN_LENGTH, when: { path: 'transform/span/type', equals: 'length' } },
      // the second direction of a grid: its count once per span it can have (a pattern without
      // a second direction has neither, so the condition stands for "there is a second direction")
      { path: 'transform/second/count', spec: PATTERN_COUNT, when: { path: 'transform/second/span/type', equals: 'spacing' } },
      { path: 'transform/second/span/spacing', spec: PATTERN_SPACING, when: { path: 'transform/second/span/type', equals: 'spacing' } },
      { path: 'transform/second/count', spec: PATTERN_COUNT, when: { path: 'transform/second/span/type', equals: 'length' } },
      { path: 'transform/second/span/length', spec: PATTERN_LENGTH, when: { path: 'transform/second/span/type', equals: 'length' } },
    ],
    bodies: 'derived',
  },
  validate: patternFeature,
  refs: (f) => [
    ...(f.source.type === 'features' ? f.source.features.map((id): FeatureRef => ({ path: 'source/features', id, kind: 'tool' })) : [{ path: 'source/body', id: f.source.body, kind: 'body' } as FeatureRef]),
    ...(f.transform.type === 'mirror' ? planeRefs(f.transform.plane, 'transform/plane') : f.transform.type === 'linear' ? axisRefs(f.transform.direction, 'transform/direction') : axisRefs(f.transform.axis, 'transform/axis')),
    ...(f.transform.type === 'linear' && f.transform.second ? axisRefs(f.transform.second.direction, 'transform/second/direction') : []),
  ],
  // Copies are numbered from 1. Whether the copy with that number exists shows in the recompute:
  // the count may be an expression. A mirror has the one copy 1, which the document tells.
  createsBody: (f, local) => f.source.type === 'body' && local !== undefined && (f.transform.type === 'mirror' ? local === '1' : /^[1-9][0-9]*$/.test(local)),
  // `{ copiesOf }` stands for the copies of a pattern of a body (D83)
  copiesBody: (f) => f.source.type === 'body',
  // a copy takes after the body it was copied from (body properties, D48)
  bodySource: (f) => (f.source.type === 'body' ? f.source.body : undefined),
  namesFaces: false,
  producesTool: () => false,
  tagsFaces: () => true,
  // `{ transform: { second: null } }` makes a row again; accepted also on a row (a form sends it
  // either way), not on another kind
  patch: { fields: ['source', 'transform'], removable: (f, path) => f.transform.type === 'linear' && path.length === 2 && path[0] === 'transform' && path[1] === 'second' },
  step,
};
