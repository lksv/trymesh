// The extrusion feature.
import { type EndPlane, exactStart, planeLevel, resolveStart, toolSpan, upToSpan } from '../recompute/extent';
import { profile as resolveProfile } from '../recompute/profile';
import { applyTool, frame as frameOf, toolResult, withFaces } from '../recompute/services';
import { type BuiltTool, type Done, type Step, type StepContext, type ToolRecipe, ToolProblem } from '../recompute/state';
import { taperedSection, tapers } from '../recompute/taper';
import { buildPrism } from '../recompute/tool-prism';
import { type Section, buildStack } from '../recompute/tool-stack';
import type { Region } from '../sketch';
import { transformFrame } from '../solid';
import type { ExtrudeFeature, Facts } from '../types';
import { has } from '../util';
import { type Dict, type FeatureRef, type ValidationContext, base, fail, oneOf, string } from '../validation';
import { EXTENT_FIELD_SPECS, extentOf, extentRefs, removableFromExtent } from './extent';
import type { FeatureModule } from './module';
import { PROFILE_FIELD_SPECS, profileRefs, profileSource, removableFromProfile } from './profile';

function extrudeFeature(o: Dict, what: string, context: ValidationContext): ExtrudeFeature {
  const profile = profileSource(context, o.profile, `${what}.profile`);
  const operation = oneOf(o.operation, ['new', 'add', 'cut'] as const, `${what}.operation`);
  const extent = extentOf(context, o.extent, `${what}.extent`, { throughAll: operation === 'cut', upTo: true, noTaper: profile.type === 'generated' ? 'a generated profile has no curves to move, so it cannot taper' : undefined });
  const feature: ExtrudeFeature = {
    ...base(o, what, context.fields),
    type: 'extrude',
    profile,
    extent,
    operation,
  };
  if (operation === 'new') {
    if (o.targets !== undefined) fail(`${what}.targets: a new body has no target`);
    return feature;
  }
  // Adding to several bodies would merge them; a cut may go through several (a screw hole through
  // two bolted parts).
  if (!Array.isArray(o.targets) || o.targets.length === 0 || (operation === 'add' && o.targets.length !== 1)) {
    return fail(`${what}.targets: operation ${operation} needs ${operation === 'add' ? 'exactly one target body' : 'at least one target body'}`);
  }
  const targets = (o.targets as unknown[]).map((target, i) => string(target, `${what}.targets[${i}]`));
  if (new Set(targets).size < targets.length) fail(`${what}.targets: a target body is listed twice`);
  for (const target of targets) context.requireRef({ id: target, kind: 'body' }, `${what}.targets`);
  return { ...feature, targets };
}

// An extrusion has three parts: the profile (where the shape comes from), the tool (the mesh and
// the new faces) and the use (a new body, or a boolean operation with a target).
function step(feature: ExtrudeFeature, { state, settings, deps, done: finish, failed }: StepContext): Step {
  const profile = resolveProfile(feature.id, feature.profile, state, settings.chordTolerance);
  // a generator, an offset and a wall explain their failure themselves; the general text of the code is about sketch curves
  if ('code' in profile) return profile.message === undefined ? failed(profile.code, profile.refs) : { state: finish({ status: 'error', error: { code: profile.code, message: profile.message, refs: profile.refs }, warnings: [] }) };
  // A start at a plane (D66): the plane is resolved here, in the state before the feature, and its
  // level measured once over the exact outline at the start; every build, the feature's own and
  // each copy's, uses the resolved extent, so a copy carries its start with it.
  const { from } = feature.extent;
  let level = 0;
  if (from) {
    const resolved = frameOf(from, state);
    if (typeof resolved === 'string') return failed(resolved, [from]);
    const measured = planeLevel({ point: resolved.origin, normal: resolved.normal }, profile.frame, exactStart(profile.regions));
    if ('detail' in measured) return failed('invalidExtent', [from], measured.detail);
    level = measured.level;
  }
  const extent = resolveStart(feature.extent, level);
  // An extent up to a plane: the plane is resolved here, in the state before the feature, and kept
  // for every build; the lengths of the feature's own tool are measured here, so a plane it cannot
  // reach is an error of the step. A copy of a pattern measures its own in `build`.
  let endPlane: EndPlane | undefined;
  let lengths: Facts | undefined;
  if (extent.type === 'upTo') {
    const resolved = frameOf(extent.plane, state);
    if (typeof resolved === 'string') return failed(resolved, [extent.plane]);
    endPlane = { point: resolved.origin, normal: resolved.normal };
    const measured = upToSpan(extent, endPlane, profile.frame, profile.regions);
    if ('detail' in measured) return failed('invalidExtent', [extent.plane], measured.detail);
    lengths = { lengthMin: measured.lengthMin, lengthMax: measured.lengthMax, forward: measured.forward };
  }
  // the effective start, only with a plane `from`
  const start: Facts | undefined = from ? { startLevel: extent.type === 'throughAll' ? level : extent.start } : undefined;
  // What the profile generator published and warned about belongs to the result whatever the
  // application of the tool ends with, short of an error; so do the lengths an extent up to
  // a plane gave and the start a plane gave.
  const facts = profile.facts || lengths || start ? { ...profile.facts, ...lengths, ...start } : undefined;
  const done: Done = (result, change) => {
    const warnings = [...(profile.warnings ?? []), ...result.warnings];
    return finish({ ...result, status: result.status === 'ok' && warnings.length ? 'warning' : result.status, warnings, ...(facts ? { facts } : {}) }, change);
  };
  // A taper that moves the far end by more than the length tolerance makes the tool a stack of
  // rings, computed here once: an outline that cannot be moved to the far end is an error of the
  // feature before any tool is built. Without such a taper the tool is the prism.
  let section: Section | undefined;
  if (tapers(extent)) {
    const tapered = taperedSection(profile, extent, settings.chordTolerance, feature.profile.type === 'wall');
    if ('code' in tapered) return tapered.message === undefined ? failed(tapered.code, tapered.refs) : { state: finish({ status: 'error', error: { code: tapered.code, message: tapered.message, refs: tapered.refs }, warnings: [] }) };
    section = tapered;
  }
  // The tool: the length of "through all" is measured against the targets it is built for, and
  // a copy of a pattern is built in its own position. The planar triangulation is shared by all builds.
  const triangulation = new Map<Region, Uint32Array>();
  const build: ToolRecipe['build'] = (targets, firstFaceId, placement) => {
    const frame = placement ? transformFrame(placement.transform, profile.frame) : profile.frame;
    let span: ReturnType<typeof upToSpan> | ReturnType<typeof toolSpan>;
    if (extent.type === 'upTo') {
      span = upToSpan(extent, endPlane as EndPlane, frame, profile.regions);
      if ('detail' in span) throw new ToolProblem('invalidExtent', [extent.plane], span.detail);
    } else span = toolSpan(extent, frame, targets, level);
    const tool = section ? buildStack(feature.id, section, frame, firstFaceId, deps.kernel, triangulation) : buildPrism(feature.id, profile.regions, frame, 'span' in span ? span.span : span, profile.sideOf, firstFaceId, deps.kernel, triangulation);
    return placement ? { ...tool, faces: tool.faces.map((face) => ({ ...face, name: { ...face.name, copy: [placement.copy] } })) } : tool;
  };
  if (feature.operation !== 'new') {
    const recipe: ToolRecipe = { operation: feature.operation, targets: feature.targets ?? [], build };
    return toolResult(feature.id, recipe, applyTool(recipe, state, deps.kernel), state, done, failed, deps.kernel);
  }
  const first = state.faceNames.length;
  let tool: BuiltTool;
  try {
    tool = build([], first);
  } catch (error) {
    // the own span was measured above, so this is a guard, not a path a test reaches
    if (error instanceof ToolProblem) return failed(error.code, error.refs, error.detail);
    return failed('kernelFailure', undefined, error instanceof Error ? error.message : String(error));
  }
  return { state: done({ status: 'ok', warnings: [], bodies: [feature.id] }, { ...withFaces(state, tool, first), bodies: { ...state.bodies, [feature.id]: tool.solid } }) };
}

export const extrude: FeatureModule<ExtrudeFeature> = {
  info: {
    title: 'Extrude',
    summary:
      'Extrudes a profile along the normal of the sketch plane: a new body, an addition to a body, or a removal from a body. A cut may have several target bodies and may go through all of them (extent throughAll). ' +
      'The profile is a set of regions of a sketch (optionally moved by an offset), a wall along curves of a sketch that close no region (a rib, a ring), or comes from a profile generator (see Profile generators). ' +
      'An extent of a distance may taper (extent/taper): the sides tilt by the angle, lines give tilted planes and arcs and circles cones. ' +
      'An extent upTo ends in a plane (a planar face, a plane feature or a base plane), tilted or not, on whichever side of the start it lies; the result tells the lengths in facts. ' +
      'Any extent may start from a plane or a planar face parallel to the sketch (extent.from) instead of the sketch plane; start is then the offset from it, and facts.startLevel tells where the tool starts.',
    fields: [
      ...PROFILE_FIELD_SPECS,
      ...EXTENT_FIELD_SPECS,
    ],
    bodies: 'self',
  },
  validate: extrudeFeature,
  refs: (f) => [...profileRefs(f.profile), ...extentRefs(f.extent), ...(f.targets ?? []).map((id): FeatureRef => ({ path: 'targets', id, kind: 'body' }))],
  createsBody: (f, local) => local === undefined && f.operation === 'new',
  namesFaces: true,
  producesTool: (f) => f.operation !== 'new',
  generator: (f) => (f.profile.type === 'generated' ? f.profile.generator : undefined),
  patch: {
    fields: ['profile', 'extent', 'operation', 'targets'],
    // a change to a new body clears the targets unless the change itself gives them
    normalize: (merged, patch) => {
      if (merged.operation === 'new' && !has(patch, 'targets')) delete merged.targets;
    },
    // `null` for the taper is accepted also where the extent has none, or becomes "through all":
    // the patch asks for an extent without a taper, which it is
    removable: (f, [field, ...rest]) => (field === 'targets' ? rest.length === 0 : field === 'extent' ? removableFromExtent(rest) : field === 'profile' && removableFromProfile(f.profile, rest)),
  },
  step,
};
