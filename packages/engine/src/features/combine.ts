// The feature `combine` (D56): a boolean of finished bodies. The target is changed and keeps its
// ID; the tools are used up or kept; a difference may subtract every tool moved outwards by
// a clearance. The design is docs/d36/3d-body-boolean/design.md.
import type { NumberSpec } from '../catalog';
import { type BodyBoolean, booleanOfBodies } from '../recompute/body-boolean';
import { isMoveProblem, movedOutwards } from '../recompute/moved-body';
import { EMPTY_UNION, FLUSH_RIM_ADVICE, bodiesOf, isImported, issue, lookup, loosePieces, notJoined } from '../recompute/services';
import type { Step, StepContext } from '../recompute/state';
import type { FaceInfo } from '../solid';
import type { CombineFeature, FaceName, Id, Issue, Solid, SolidKernel } from '../types';
import { faceKey, has } from '../util';
import { type Dict, type ValidationContext, amongCopies, base, bodyEntries, bodyEntryRefs, boolean, fail, oneOf, string } from '../validation';
import type { FeatureModule } from './module';

// The default is what an absent field means (D44, "An optional numeric field"): no clearance.
export const CLEARANCE: NumberSpec = { title: 'Clearance', unit: 'mm', min: { value: 0 }, default: 0 };
const OPERATIONS = ['union', 'difference', 'intersection'] as const;

function combineFeature(o: Dict, what: string, context: ValidationContext): CombineFeature {
  const operation = oneOf(o.operation, OPERATIONS, `${what}.operation`);
  const target = string(o.target, `${what}.target`);
  context.requireRef({ id: target, kind: 'body' }, `${what}.target`);
  const tools = bodyEntries(context, o.tools, `${what}.tools`);
  if (tools.includes(target)) fail(`${what}.tools: the target "${target}" is not its own tool`);
  // such a combine lists the other copies one by one
  if (amongCopies(tools, target)) fail(`${what}.target: the target "${target}" is one of the copies of "${target.slice(0, target.indexOf('/'))}", which the tools name as a whole`);
  if (o.keepTools === undefined) fail(`${what}.keepTools: say whether the tool bodies stay (true) or leave the model (false); there is no default`);
  const feature: CombineFeature = { ...base(o, what, context.fields), type: 'combine', operation, target, tools, keepTools: boolean(o.keepTools, `${what}.keepTools`) };
  if (o.clearance === undefined) return feature;
  if (operation !== 'difference') fail(`${what}.clearance: only a difference has a clearance`);
  return { ...feature, clearance: context.fields.number(o.clearance, 'clearance', CLEARANCE, `${what}.clearance`) };
}

// The boolean with one tool after another: the entries of `tools` expanded to bodies (D83), the
// copies of an entry `{ copiesOf }` in the order of their numbers. With a clearance above 0 every
// tool is moved outwards first; its moved faces get the names of the tool's faces with the copy tag
// of this feature, `index` the place of the entry in `tools`, and enter the face table when the tool
// changed the target. Within one entry a face several copies share (one number on the tools, a later
// cut over two copies) keeps the one number its first moved face got, so one name has one number.
function step(feature: CombineFeature, { state, settings, deps, done, failed }: StepContext): Step {
  const expanded = bodiesOf(feature.tools, state);
  const missing = [...(lookup(state.bodies, feature.target) ? [] : [feature.target]), ...('missing' in expanded ? expanded.missing : [])];
  if (missing.length || 'missing' in expanded) return failed('brokenReference', missing);
  const tools = expanded.bodies;
  const ids = tools.map((tool) => tool.id);
  // a pattern with a count of 1 and no other tool: a valid variant of the part, nothing to do and
  // nothing changed (an imported target too)
  if (!tools.length) return { state: done({ status: 'ok', warnings: [] }) };
  // no feature changes an imported body (D55), and a tool of one would make the target imported:
  // refused in every role, before a tool is moved by the clearance
  const imported = [feature.target, ...ids].filter((id) => isImported(state.bodies[id], state.faceInfos));
  if (imported.length) return failed('importedTarget', imported);
  const clearance = feature.operation === 'difference' ? (feature.clearance ?? 0) : 0;
  const faceNames: FaceName[] = [...state.faceNames];
  const faceInfos: FaceInfo[] = [...state.faceInfos];
  const faceIds = new Map(state.faceIds);
  let current = state.bodies[feature.target];
  const idle: Id[] = [];
  // per entry: the number of a face on the tool → the number its moved face got in the table
  let shared = new Map<number, { number: number; copy: Id }>();
  let entry = 0;
  for (const { id, place } of tools) {
    if (place !== entry) [shared, entry] = [new Map(), place];
    let tool: Solid = state.bodies[id];
    let added: { face: number; name: FaceName; info: FaceInfo }[] = [];
    if (clearance > 0) {
      let moved: ReturnType<typeof movedOutwards>;
      try {
        moved = movedOutwards(tool, state.faceInfos, state.faceNames, clearance, settings.chordTolerance, deps.kernel);
      } catch (error) {
        // a guard of the move or the kernel's triangulation: the feature is in error, the engine goes on
        return failed('kernelFailure', [id], error instanceof Error ? error.message : String(error));
      }
      if (isMoveProblem(moved)) return failed('invalidClearance', [id, ...moved.faces], moved.detail);
      const faces = [...new Set(moved.solid.faceIds)].sort((a, b) => a - b);
      const number = new Map<number, number>();
      for (const face of faces) {
        const info = moved.infos.get(face) as FaceInfo;
        const known = shared.get(face);
        if (known === undefined) {
          number.set(face, faceNames.length + added.length);
          added.push({ face, name: { ...state.faceNames[face], copy: [...(state.faceNames[face].copy ?? []), { pattern: feature.id, index: place }] }, info });
          continue;
        }
        // one name, one number: the surface must be the one the number already describes. A face
        // with the material on opposite sides on two copies moves to two surfaces, which one name
        // cannot stand for: refused as a clearance the entry cannot take, not a fault of the kernel
        if (!sameValue(faceInfos[known.number], info)) {
          const set = (feature.tools[place - 1] as { copiesOf: Id }).copiesOf;
          return failed('invalidClearance', [id, state.faceNames[face]], `the face ${faceKey(state.faceNames[face])} lies on the copies "${known.copy}" and "${id}" of "${set}" with the material on opposite sides, so the clearance moves it to two surfaces, and one name of the pocket cannot stand for both; list these copies by their IDs in tools; each then has its own index`);
        }
        number.set(face, known.number);
      }
      tool = { ...moved.solid, faceIds: moved.solid.faceIds.map((face) => number.get(face) as number) };
    }
    let result: BodyBoolean;
    try {
      // the faces of the tool get numbers of their own for the call, from the first free one on, so a
      // number reused from an earlier copy meets no number of the target in the kernel
      result = booleanOfBodies(deps.kernel, feature.operation, current, tool, faceNames.length + added.length, settings.chordTolerance);
    } catch (error) {
      // a refused union, by the kernel or by a check of the result, gets the advice of D77
      return failed('kernelFailure', [id], (error instanceof Error ? error.message : String(error)) + (feature.operation === 'union' ? FLUSH_RIM_ADVICE : ''));
    }
    if (result.solid.triangles.length === 0) return failed('emptyResult', [feature.target, id], feature.operation === 'union' ? EMPTY_UNION : undefined);
    if (!result.changed) {
      idle.push(id);
      continue;
    }
    current = result.solid;
    for (const face of added) {
      shared.set(face.face, { number: faceNames.length, copy: id });
      faceIds.set(faceKey(face.name), faceNames.length);
      faceNames.push(face.name);
      faceInfos.push(face.info);
    }
  }
  const bodies = { ...state.bodies, [feature.target]: current };
  if (!feature.keepTools) for (const id of ids) delete bodies[id];
  // counted over the bodies: one entry of three copies with one idle is "only some"
  const warnings = idle.length ? [issue('noEffect', idle, idle.length < ids.length ? 'only the tools in refs; the others changed the target' : undefined)] : [];
  if (feature.operation === 'union' && current !== state.bodies[feature.target]) {
    const loose = looseTools(feature.target, ids, state.bodies, current, idle, deps.kernel);
    if (loose) warnings.push(loose);
  }
  return { state: done({ status: warnings.length ? 'warning' : 'ok', warnings }, { bodies, faceNames, faceInfos, faceIds }) };
}

// Two descriptions of a face, field by field and to the bit (D83): both come from one description
// moved by one clearance, so they are equal when the material lies on the same side.
function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => has(b, key) && sameValue((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]));
}

// The warning `notJoined` of a union (D79), judged once after all tools: the loose pieces of the
// result against the target before the step. `tools` are the bodies of the expanded entries (D83),
// in their order. The faces only the target had before (the numbers no tool has) are old; a union
// makes no face number, so every face of a loose piece has the number of some tool. A tool that
// changed the target is named when a piece holds a number that this tool alone has among those
// tools; where a piece holds no such number, every such tool with one of its numbers is named (the
// limit: two tools that share all the numbers of a piece are both named, such as a tool that took
// a copy of the other by a union with `keepTools`, or two copies a later cut gave one face). Where
// no tool is named that way, every tool that changed the target is, so `refs` is never empty. `refs`
// come in the order of `tools`, a copy by its body ID. Exported for its test.
export function looseTools(target: Id, tools: readonly Id[], bodies: Readonly<Record<Id, Solid>>, after: Solid, idle: readonly Id[], kernel: SolidKernel): Issue | undefined {
  const used = tools.filter((id) => !idle.includes(id));
  const numbers = new Map(tools.map((id) => [id, new Set(bodies[id].faceIds)]));
  const onlyTarget = new Set([...new Set(bodies[target].faceIds)].filter((face) => !tools.some((id) => (numbers.get(id) as Set<number>).has(face))));
  const { pieces, unmeasured } = loosePieces(kernel, bodies[target], after, (face) => onlyTarget.has(face));
  if (!pieces.length) return undefined;
  const named = new Set<Id>();
  for (const piece of pieces) {
    const holders = (face: number): Id[] => used.filter((id) => (numbers.get(id) as Set<number>).has(face));
    const own = piece.faces.map(holders).filter((ids) => ids.length === 1).map(([id]) => id);
    for (const id of own.length ? own : piece.faces.flatMap(holders)) named.add(id);
  }
  return notJoined(tools.filter((id) => (named.size ? named.has(id) : used.includes(id))), pieces, unmeasured);
}

export const combine: FeatureModule<CombineFeature> = {
  info: {
    title: 'Combine',
    summary:
      'A boolean of finished bodies: the target is joined with the tools (`union`), has them subtracted (`difference`) or keeps what it shares with them (`intersection`), one tool after another. The target keeps its ID; with `keepTools: false` the tool bodies leave the model (there is no default). An entry of `tools` is a body ID or `{ copiesOf: "<pattern>" }`, every copy of a pattern of a body whatever its count, without its source body. ' +
      'A difference may have a `clearance`: every tool is subtracted moved outwards by that much on every face (a pocket for a motor or a board shaped by the part itself); the faces of the pocket are then the faces of the tool with a copy tag of this feature.',
    fields: [{ path: 'clearance', spec: CLEARANCE, when: { path: 'operation', equals: 'difference' } }],
    bodies: 'none',
  },
  validate: combineFeature,
  refs: (f) => [{ path: 'target', id: f.target, kind: 'body' }, ...bodyEntryRefs(f.tools, 'tools')],
  createsBody: () => false,
  namesFaces: false,
  producesTool: () => false,
  // A difference tags the faces its tools leave when it has a clearance; whether it has one above 0
  // is a matter of the recompute (a tag that names no face is a broken reference there).
  tagsFaces: (f) => f.operation === 'difference',
  patch: {
    fields: ['operation', 'target', 'tools', 'keepTools', 'clearance'],
    // a patch to another operation removes the clearance, as a patch to `new` removes the targets of an extrusion
    normalize: (merged, patch) => {
      if (merged.operation !== 'difference' && !has(patch, 'clearance')) delete merged.clearance;
    },
    removable: (_f, path) => path.length === 1 && path[0] === 'clearance',
  },
  step,
};
