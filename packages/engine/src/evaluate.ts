// Recompute: replay of the timeline with memoisation. The rules are in
// docs/architecture/recompute.md, section "Recompute".
import { checkNumber } from './catalog';
import { atPath, fieldsOf, refFeature, withPath } from './document';
import { type Environment, evaluateCheck, evaluateNumber, evaluateParameters } from './expression';
import { specOf } from './features/index';
import { issue, lookup } from './recompute/services';
import { threadResults } from './recompute/thread';
import { type KeptResults, type Sections, evaluateSections } from './sections/index';
import type { Deps, Done, DragTarget, Failed, InsertedRecompute, SketchState, State, Step, WriteBack } from './recompute/state';
import { inheritedProperties } from './sections/body-properties';
import { type FaceInfo, analyzeBody, surfaceOf } from './solid';
import type { Document, Evaluation, ExpressionError, Feature, FeatureResult, FieldPath, Id, Issue, Surface } from './types';
import { SUPPRESSED } from './validation';
import { has } from './util';

// The types of the state moved to recompute/state.ts; what this module exported keeps its path.
export type { Deps, DragTarget, Placement, SketchState, ToolRecipe, WriteBack } from './recompute/state';

export interface EvaluateOptions {
  upTo?: Id; // stop at this feature
  drag?: DragTarget; // the drag of a point, see "Solving the sketch"
}

// The state a feature's step started from and led to, for features whose result is written back to
// the document, with the object of the document the step read (`input` of its module, D55).
export type Trace = Map<Id, { before: State; after: State; input?: object }>;
// A remembered step and the object of the document it was computed from.
interface Remembered {
  step: Step;
  input?: object;
}

// A feature with its expression values substituted. The recompute step works with `feature`; a field
// whose expression cannot be evaluated or gave a value out of range keeps the last valid number from
// the document. The object is memoised by the original feature and the expression results, so its
// identity (and with it the step cache) changes only when a value or an error changes.
// `suppressed`: the value of the condition of the suppression (D84), when the feature has one and it
// evaluated; `feature.suppressed` then holds it. Not in `values`, which are numbers and are published.
interface Resolution {
  feature: Feature;
  values?: Record<FieldPath, number>;
  errors?: Record<FieldPath, ExpressionError>;
  suppressed?: boolean;
}
const RESOLUTIONS_KEPT = 8; // per feature; a preview while typing alternates between a few values

// Recompute with a cache. The state after each feature is memoised by the identity of the feature
// object and the identity of the previous state, so an unchanged start of the timeline is not
// computed again.
export class Evaluator {
  private readonly memo = new WeakMap<Resolution, WeakMap<State, Remembered>>();
  private readonly resolutions = new WeakMap<Feature, Map<string, Resolution>>();
  private readonly initial = new WeakMap<Document['settings'], State>();
  private readonly published = new WeakMap<FaceInfo[], Surface[]>();
  private readonly kept: KeptResults = new Map(); // the last few results of every key of a section

  constructor(private readonly deps: Deps) {}

  // `state`: the state of the recompute the evaluation was made from, for what reads more than the
  // evaluation publishes (the queries).
  // `sections`: the sections of the document (body properties) whose numbers the recompute wrote
  // back, for the engine to put into the document with the features.
  evaluate(doc: Document, options: EvaluateOptions = {}): { evaluation: Evaluation; state: State; writeBacks: Map<Id, WriteBack>; trace: Trace; sections?: Partial<Sections> } {
    const { state: final, writeBacks, trace } = this.run(doc, options);
    const bodies = Object.fromEntries(Object.entries(final.bodies).map(([id, solid]) => [id, analyzeBody(solid, final.faceNames, final.faceInfos, final.chordTolerance).result]));
    const parameters = evaluateParameters(doc.parameters);
    const checks = Object.fromEntries(doc.checks.map((check) => [check.name, evaluateCheck(check.expr, parameters)]));
    // after the timeline, as the checks: no step of a feature reads a section, but for the entry of
    // the section `meshes` a mesh feature places, which it reads through `input` (D55)
    const sections = evaluateSections(doc, bodies, parameters, final, this.kept);
    return {
      evaluation: { features: final.features, bodies, faceNames: final.faceNames, faceSurfaces: this.surfaces(final.faceInfos), parameters, checks, ...sections.results, threads: threadResults(final) },
      state: final,
      writeBacks,
      trace,
      ...(sections.written ? { sections: sections.written } : {}),
    };
  }

  // The published surfaces of a face table. The table is replaced, never changed, so the list is kept
  // by its identity: states with the same faces share one list.
  private surfaces(faceInfos: FaceInfo[]): Surface[] {
    let surfaces = this.published.get(faceInfos);
    if (!surfaces) this.published.set(faceInfos, (surfaces = faceInfos.map(surfaceOf)));
    return surfaces;
  }

  // Substitutes the values of the feature's expressions. `environment` holds the values of the names
  // expressions may use; the cache follows the expression values, not the identity of the
  // environment, so changing a parameter the feature does not use does not recompute its step.
  private resolve(feature: Feature, environment: Environment): Resolution {
    let known = this.resolutions.get(feature);
    if (!known) this.resolutions.set(feature, (known = new Map()));
    if (!feature.expressions) {
      let plain = known.get('');
      if (!plain) known.set('', (plain = { feature }));
      return plain;
    }
    const specs = new Map(fieldsOf(feature).map((field) => [field.path, field.spec]));
    const values: Record<FieldPath, number> = {};
    const errors: Record<FieldPath, ExpressionError> = {};
    // the condition of the suppression (D84) first, so that its error leads `fieldErrors`
    let suppressed: boolean | undefined;
    if (has(feature.expressions, SUPPRESSED)) {
      const result = evaluateCheck(feature.expressions[SUPPRESSED], environment);
      if (result.status === 'error') errors[SUPPRESSED] = result.error as ExpressionError;
      else suppressed = result.status === 'ok';
    }
    for (const [path, expr] of Object.entries(feature.expressions)) {
      if (path === SUPPRESSED) continue;
      const spec = specs.get(path);
      if (!spec) continue; // validation does not let an address without a field into the document
      const result = evaluateNumber(expr, environment);
      const checked = result.ok ? checkNumber(result.value, spec) : undefined;
      if (checked?.ok) values[path] = checked.value;
      else errors[path] = result.ok ? { code: (checked as { code: ExpressionError['code'] }).code, message: (checked as { message: string }).message } : result.error;
    }
    // the value of the condition is part of the key: a change of a parameter that leaves it alone
    // recomputes nothing
    const key = JSON.stringify([values, errors, suppressed]);
    let resolution = known.get(key);
    if (resolution) {
      known.delete(key); // most recently used goes last
    } else {
      const changed = Object.entries(values).filter(([path, value]) => atPath(feature, path) !== value);
      const substituted = changed.reduce((f, [path, value]) => withPath(f, path, value), feature);
      // the value of the condition is written back like a number
      const resolved = suppressed === undefined || suppressed === substituted.suppressed ? substituted : { ...substituted, suppressed };
      resolution = { feature: resolved, values, ...(Object.keys(errors).length ? { errors } : {}), ...(suppressed === undefined ? {} : { suppressed }) };
      if (known.size >= RESOLUTIONS_KEPT) known.delete(known.keys().next().value as string);
    }
    known.set(key, resolution);
    return resolution;
  }

  // The evaluated sketch at its place in the timeline; undefined when it did not evaluate
  // (suppressed, a faulty plane). The object is the same for an unchanged document, so it serves as
  // a cache key.
  sketchState(doc: Document, sketch: Id): SketchState | undefined {
    return lookup(this.run(doc, { upTo: sketch }).state.sketches, sketch);
  }

  private run(doc: Document, options: EvaluateOptions): { state: State; writeBacks: Map<Id, WriteBack>; trace: Trace } {
    let state: State = this.initial.get(doc.settings) ?? { features: {}, bodies: {}, faceNames: [], faceInfos: [], faceIds: new Map(), planes: {}, sketches: {}, tools: {}, copies: {}, switched: {}, chordTolerance: doc.settings.chordTolerance, insertions: {}, inserted: {}, threads: [], copyTransforms: new Map() };
    this.initial.set(doc.settings, state);
    const writeBacks = new Map<Id, WriteBack>();
    const trace: Trace = new Map();
    const environment = evaluateParameters(doc.parameters);
    for (const feature of doc.features) {
      const dragged = options.drag && options.drag.sketch === feature.id ? options.drag : undefined;
      const resolution = this.resolve(feature, environment);
      // what the step reads of the document besides the feature (D55): a remembered step counts only
      // when it was computed from the same object
      const input = specOf(feature).input?.(feature, doc);
      const remembered = dragged ? undefined : this.memo.get(resolution)?.get(state);
      let step: Step | undefined = remembered && remembered.input === input ? remembered.step : undefined;
      if (!step) {
        step = this.step(resolution, state, doc.settings, dragged, input);
        if (!dragged) this.remember(resolution, state, step, input);
      }
      if (step.writeBack || resolution.feature !== feature) {
        writeBacks.set(feature.id, { feature: resolution.feature, ...(step.writeBack ? { solved: step.writeBack } : {}) });
        trace.set(feature.id, { before: state, after: step.state, ...(input ? { input } : {}) }); // for re-keying the cache after the result is written
      }
      state = step.state;
      if (feature.id === options.upTo) break;
    }
    return { state, writeBacks, trace };
  }

  // Writing the result back creates a new feature object. The cache entry is re-hung onto it: on
  // a recompute the new object would use the stored variables and expression values and give exactly
  // the same state.
  rehang(doc: Document, replaced: Map<Id, Feature>, trace: Trace): void {
    const environment = evaluateParameters(doc.parameters);
    for (const [id, feature] of replaced) {
      const record = trace.get(id);
      if (record) this.remember(this.resolve(feature, environment), record.before, { state: record.after }, record.input);
    }
  }

  private remember(resolution: Resolution, before: State, step: Step, input: object | undefined): void {
    let map = this.memo.get(resolution);
    if (!map) this.memo.set(resolution, (map = new WeakMap()));
    map.set(before, { step, ...(input ? { input } : {}) });
  }

  private step(resolution: Resolution, state: State, settings: Document['settings'], drag?: DragTarget, input?: object): Step {
    const { feature, errors } = resolution;
    const spec = specOf(feature);
    // Expression values and errors belong to the feature result in every state, suppressed included.
    const fields = { ...(resolution.values && Object.keys(resolution.values).length ? { values: resolution.values } : {}), ...(errors ? { fieldErrors: errors } : {}) };
    // D84: a feature with a condition is marked in the state, in every status; one without refers to
    // such a feature is warned (after the warnings of its module, once) while it has a result.
    const conditional = feature.expressions !== undefined && has(feature.expressions, SUPPRESSED);
    const dependent = conditional ? undefined : unconditionalDependent(feature, state);
    const done: Done = (result, change = {}) => {
      const warned: Omit<FeatureResult, 'bodies'> & { bodies?: Id[] } =
        dependent && (result.status === 'ok' || result.status === 'warning') ? { ...result, status: 'warning', warnings: [...result.warnings, dependent] } : result;
      const switched = conditional ? { switched: { ...(change.switched ?? state.switched), [feature.id]: true as const } } : {};
      return { ...state, ...change, ...switched, features: { ...state.features, [feature.id]: { bodies: [], ...warned, ...fields } } };
    };
    const failed: Failed = (code, refs, detail) => ({ state: done({ status: 'error', error: issue(code, refs, detail), warnings: [] }) });
    // A condition that cannot be evaluated is an error of every type, the sketch included: whether
    // the feature exists at all is not guessed from a last value (D84).
    if (errors && has(errors, SUPPRESSED)) return failed('invalidExpression', Object.keys(errors));
    // A suppressed feature is an empty operation; what depends on it ends in an error.
    if (feature.suppressed) return { state: done({ status: 'suppressed', warnings: [] }) };
    // A bad expression is an error of the feature. A type that keeps the last valid values (the
    // sketch) is the exception: it is computed with them and reports a warning, so that it stays
    // visible, can be fixed and everything built on it does not fail.
    if (errors && !spec.keepsLastValidValues) return failed('invalidExpression', Object.keys(errors));
    // The step of the feature type. The registry is the one guard of completeness: an entry without
    // a step does not compile (features/index.ts).
    return spec.step(feature, { state, settings, deps: this.deps, done, failed, drag, badFields: errors ? Object.keys(errors) : [], ...(input ? { input } : {}), insertion: this.insertion });
  }

  // The recompute of a stored document for an insertion (D62), by this evaluator: its memo, its
  // adapters, and the settings of the host, which `doc` has already (so the state before its first
  // feature is the host's). Nothing is written back: its sketches are solved from the positions it
  // stores, and its sections are not evaluated (nothing reads them); what its bodies pass on to the
  // body properties here is resolved from its section `bodyProperties` with its parameters.
  private readonly insertion = (doc: Document): InsertedRecompute => {
    const { state } = this.run(doc, {});
    const parameters = evaluateParameters(doc.parameters);
    return {
      state,
      checks: Object.fromEntries(doc.checks.map((check) => [check.name, evaluateCheck(check.expr, parameters)])),
      inherited: inheritedProperties(doc, Object.keys(state.bodies), parameters, state.inserted),
    };
  };

}

// The warning `unconditionalDependent` (D84) of a feature without a condition: the features with
// a condition (`state.switched`) its references lead to, each with the paths of the references
// that name it, in the order of the references. Not transitive: a feature without a condition is
// not in `switched`, so what follows it is not warned until it gets its own condition.
function unconditionalDependent(feature: Feature, state: State): Issue | undefined {
  // no condition so far: nothing to read (most models have none)
  if (Object.keys(state.switched).length === 0) return undefined;
  const paths = new Map<Id, string[]>();
  for (const ref of specOf(feature).refs(feature)) {
    const target = refFeature(ref);
    if (target === undefined || !has(state.switched, target)) continue;
    const list = paths.get(target) ?? [];
    if (!list.includes(ref.path)) list.push(ref.path);
    paths.set(target, list);
  }
  if (paths.size === 0) return undefined;
  const detail = [...paths].map(([id, at]) => `"${id}" at ${at.join(', ')}`).join('; ');
  return issue('unconditionalDependent', [...paths.keys()], detail);
}
