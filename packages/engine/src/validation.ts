// What the validators of commands and documents share: the error, the basic checks, the reader of
// numeric fields, names of faces and edges, and references between features. Nothing here reads the
// registry of feature types; what needs it reaches a validator through its context (`RefContext`).
import { MAX_NUMBER, type NumberSpec, checkNumber } from './catalog';
import { type Environment, analyzeExpression, evaluateCheck, evaluateNumber } from './expression';
import { FACE_ROLES, type RoleCatalog } from './face-roles';
import type { AxisRef, BodyEntry, CommandResult, CopyTag, Document, EdgeName, Expr, ExpressionError, FaceName, FieldPath, FrameRef, Id, PlaneRef } from './types';
import { ORIGIN, canonicalEdge, faceKey, has } from './util';

// An invalid command or document. `commandIndex` says which command of the batch it was.
export type ExpressionProblem = NonNullable<Extract<CommandResult, { ok: false }>['error']['expression']>;
export class CommandError extends Error {
  commandIndex?: number;
  expression?: ExpressionProblem; // when the command rejected an expression: where and why
}
export const fail = (message: string, expression?: ExpressionProblem): never => {
  const error = new CommandError(message);
  if (expression) error.expression = expression;
  throw error;
};

// ---------------------------------------------------------------- basic checks

export type Dict = Record<string, unknown>;
export const isObject = (v: unknown): v is Dict => typeof v === 'object' && v !== null && !Array.isArray(v);
export const object = (v: unknown, what: string): Dict => (isObject(v) ? v : fail(`${what}: an object is expected`));
export const string = (v: unknown, what: string): string => (typeof v === 'string' ? v : fail(`${what}: a string is expected`));
// The numbers of a document: finite and in a reasonable range (the coordinates of a body are
// float32). Negative zero is stored as zero, so that a saved and reloaded document does not differ.
export const finite = (v: unknown, what: string): number => {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fail(`${what}: a finite number is expected`);
  if (Math.abs(v) > MAX_NUMBER) return fail(`${what}: the number is outside the range ±${MAX_NUMBER}`);
  return v + 0;
};
export const boolean = (v: unknown, what: string): boolean => (typeof v === 'boolean' ? v : fail(`${what}: true or false is expected`));
export const oneOf = <T extends string>(v: unknown, options: readonly T[], what: string): T =>
  options.includes(v as T) ? (v as T) : fail(`${what}: one of the values ${options.join(', ')} is expected`);

// The caller generates IDs. An ID must not contain `/` (derived IDs of projected geometry), must
// not be `origin` nor the name of a property every object has (`constructor`, `toString`…): IDs are
// keys of records. It must be whole text: half of a character (a lone UTF-16 surrogate, which JSON
// can carry as `\ud800`) becomes U+FFFD in UTF-8, so two IDs would give one file name (X20).
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
export function newId(v: unknown, what: string): Id {
  const id = string(v, what);
  if (id === '' || id.includes('/') || id === ORIGIN || id in Object.prototype) fail(`${what}: the ID "${id}" is not allowed`);
  if (LONE_SURROGATE.test(id)) fail(`${what}: the ID ${JSON.stringify(id)} is not allowed: it holds half of a character (a lone UTF-16 surrogate); an ID is whole text`);
  return id;
}

// A field of another variant is a mistake, not something to drop silently: a pattern of a body
// given a list of features too would otherwise be stored as something else than what was sent.
export function onlyFields(o: Dict, fields: readonly string[], what: string, owner: string): void {
  // a key without a value is not a field (in-process callers build objects that way; JSON has none)
  // the names there are go with the refusal, so that a caller can correct a name without reading
  // the description (D73)
  for (const key of Object.keys(o)) if (o[key] !== undefined && !fields.includes(key)) fail(`${what}.${key}: ${owner} has no such field; its fields are ${fields.join(', ')}`);
}

// The address of the condition of the suppression in `expressions` (D84): the one key there that
// is no numeric field.
export const SUPPRESSED = 'suppressed';

// The fields every feature has. `suppressed` is read through the reader of the feature (`Fields.flag`),
// which knows its condition.
export function base(o: Dict, what: string, fields: Fields): { id: Id; name: string; suppressed: boolean } {
  return { id: newId(o.id, `${what}.id`), name: string(o.name, `${what}.name`), suppressed: fields.flag(o.suppressed, SUPPRESSED, `${what}.suppressed`) };
}

// ---------------------------------------------------------------- numeric fields and expressions

// A numeric field of a particular feature: address, catalog description, value and expression, if any.
export interface FieldInfo {
  path: FieldPath;
  spec: NumberSpec;
  value: number;
  expr?: Expr;
}

// How validation treats expressions:
// - load: a document. The field holds a number (the last valid value), the expression is in
//   `expressions` and only its syntax is checked; the recompute evaluates it.
// - add: a command creates a feature. The expression may be in the field as a string or in
//   `expressions`; it is evaluated right away and what cannot be evaluated is an invalid command.
// - update: a command changes a feature. A string in a field is evaluated right away; expressions
//   of fields the change does not touch stay unevaluated (fixing one field must not trip over an
//   error in another) and expressions of fields that ceased to exist are dropped.
export type FieldMode = 'load' | 'add' | 'update';

// Reads the numeric fields of a feature during validation. The fields validation went through are
// the fields the feature has; `fieldsOf` and the check that `expressions` holds no address of
// a non-existent field both follow from that.
export class Fields {
  readonly found: FieldInfo[] = [];
  private readonly used = new Set<FieldPath>();
  // the conditions of flags read (`flag`), by address: no numeric fields, so not in `found`
  private readonly conditions: [FieldPath, Expr][] = [];

  constructor(
    private readonly mode: FieldMode,
    private readonly given: Record<FieldPath, Expr>,
    private readonly environment: () => Environment,
  ) {}

  number(value: unknown, path: FieldPath, spec: NumberSpec, what: string): number {
    const given = has(this.given, path) ? this.given[path] : undefined;
    if (typeof value === 'string') {
      if (this.mode === 'load') fail(`${what}: a number is expected; an expression belongs in expressions`);
      if (given !== undefined) fail(`${what}: the expression is given both in the field and in expressions`);
      return this.add(path, spec, this.evaluate(value, path, spec, what), value);
    }
    const number = finite(value, what);
    if (given === undefined) return this.add(path, spec, plain(number, spec, what));
    this.used.add(path);
    if (this.mode === 'add') return this.add(path, spec, this.evaluate(given, path, spec, what), given);
    const syntax = analyzeExpression(given);
    if (!syntax.ok) fail(`${what}: expression "${given}": ${syntax.error.message}`, { path, error: syntax.error });
    return this.add(path, spec, plain(number, spec, what), given);
  }

  // A boolean that may have a condition (D84, the only one: `suppressed`), with the modes of `number`:
  // - load: a boolean; the condition in `expressions` is checked for syntax and kind;
  // - add: a condition in the field, or one in `expressions` beside a boolean, is evaluated and
  //   gives the value; one that cannot be evaluated is an invalid command;
  // - update: the condition in `expressions` is checked for syntax and the boolean kept.
  // The condition counts as read, so `expressions()` keeps it in every mode.
  flag(value: unknown, path: FieldPath, what: string): boolean {
    const given = has(this.given, path) ? this.given[path] : undefined;
    for (const text of [value, given]) if (typeof text === 'string' && (text.trim() === 'true' || text.trim() === 'false')) fail(`${what}: send the boolean ${text.trim()}, not a string`);
    if (typeof value === 'string') {
      if (this.mode === 'load') fail(`${what}: true or false is expected; a condition belongs in expressions`);
      if (given !== undefined) fail(`${what}: the condition is given both in the field and in expressions`);
      return this.condition(path, this.check(value, path, what), value);
    }
    if (typeof value !== 'boolean') return fail(`${what}: true or false is expected${this.mode === 'load' ? '' : ', or a condition as a string (for a parameter n as a switch write "n != 0")'}`);
    if (given === undefined) return value;
    this.used.add(path);
    if (this.mode === 'add') return this.condition(path, this.check(given, path, what), given);
    const syntax = analyzeExpression(given, { kind: 'check' });
    if (!syntax.ok) fail(`${what}: condition "${given}": ${conditionError(syntax.error).message}`, { path, error: conditionError(syntax.error) });
    return this.condition(path, value, given);
  }

  private condition(path: FieldPath, value: boolean, expr: Expr): boolean {
    this.conditions.push([path, expr.trim()]);
    return value;
  }

  private check(expr: Expr, path: FieldPath, what: string): boolean {
    const result = evaluateCheck(expr, this.environment());
    if (result.status === 'error') {
      const error = conditionError(result.error as ExpressionError);
      return fail(`${what}: condition "${expr}": ${error.message}`, { path, error });
    }
    return result.status === 'ok';
  }

  private add(path: FieldPath, spec: NumberSpec, value: number, expr?: Expr): number {
    this.found.push({ path, spec, value, ...(expr === undefined ? {} : { expr: expr.trim() }) });
    return value;
  }

  private evaluate(expr: Expr, path: FieldPath, spec: NumberSpec, what: string): number {
    const result = evaluateNumber(expr, this.environment());
    if (!result.ok) return fail(`${what}: expression "${expr}": ${result.error.message}`, { path, error: result.error });
    const checked = checkNumber(result.value, spec);
    if (!checked.ok) return fail(`${what}: expression "${expr}" gives ${result.value}: ${checked.message}`, { path, error: { code: checked.code, message: checked.message } });
    return checked.value;
  }

  // Expressions of the fields the feature has and the condition of its flag, sorted by address. An
  // expression for an address validation did not go through is an error; when a feature is being
  // changed it is dropped (the field ceased to exist with the change).
  expressions(what: string): Record<FieldPath, Expr> | undefined {
    if (this.mode !== 'update') for (const path of Object.keys(this.given)) if (!this.used.has(path)) fail(`${what}.expressions: "${path}" is not a numeric field of this feature`);
    const entries = [...this.found.filter((field) => field.expr !== undefined).map((field): [FieldPath, Expr] => [field.path, field.expr as Expr]), ...this.conditions];
    return entries.length ? Object.fromEntries(entries.sort(([a], [b]) => (a < b ? -1 : 1))) : undefined;
  }
}

// The error of a condition: a number in its place gets the hint of `if`. Only the error of the
// kind of the whole expression (it has no position); a type error inside it keeps its own message
// (`(on > 0) + 1 == 2`: "left side of +: a number is expected").
const conditionError = (error: ExpressionError): ExpressionError =>
  error.code === 'type' && error.position === undefined ? { ...error, message: 'a comparison is expected, the expression is a number; for a parameter n as a switch write n != 0' } : error;

// The number of a field without an expression.
export function plain(value: number, spec: NumberSpec, what: string): number {
  const checked = checkNumber(value, spec);
  return checked.ok ? checked.value : fail(`${what}: ${checked.message}`);
}

// ---------------------------------------------------------------- names and references between features

// A face name in its canonical form. An empty `copy` is the same as none, so that one face has one
// spelling.
export function faceName(v: unknown, what: string, roles: RoleCatalog = FACE_ROLES): FaceName {
  const o = object(v, what);
  const feature = string(o.feature, `${what}.feature`);
  const role = oneOf(o.role, Object.keys(roles), `${what}.role`);
  // the fields that tell apart the faces of the role, as its entry of the catalog describes them
  const parts: Record<string, string | number> = {};
  for (const [part, spec] of Object.entries(roles[role].parts)) {
    if (spec.kind === 'text') parts[part] = string(o[part], `${what}.${part}`);
    else {
      parts[part] = finite(o[part], `${what}.${part}`);
      if (!Number.isInteger(parts[part])) fail(`${what}.${part}: a whole number is expected`);
    }
  }
  // a key the role does not have is a mistake (`copies` for `copy` named the face that was copied,
  // not its copy), as a field of another variant is
  onlyFields(o, ['feature', 'role', ...Object.keys(parts), 'copy'], what, `a face of the role ${role}`);
  const name = { feature, role, ...parts } as FaceName;
  if (o.copy === undefined) return name;
  if (!Array.isArray(o.copy)) return fail(`${what}.copy: a list of { pattern, index } is expected`);
  const copy = (o.copy as unknown[]).map((item, i): CopyTag => {
    const tag = object(item, `${what}.copy[${i}]`);
    onlyFields(tag, ['pattern', 'index'], `${what}.copy[${i}]`, 'a copy tag');
    const index = finite(tag.index, `${what}.copy[${i}].index`);
    if (!Number.isInteger(index) || index < 1) fail(`${what}.copy[${i}].index: the number of a copy is an integer from 1`);
    return { pattern: string(tag.pattern, `${what}.copy[${i}].pattern`), index };
  });
  const problem = prefixProblem(feature, copy.map((tag) => tag.pattern));
  if (problem) fail(`${what}: ${problem}`);
  return copy.length ? { ...name, copy } : name;
}

// The rule of form of the prefixed IDs of a face name (D62), at every level: a tag whose pattern
// has a slash needs a feature with a slash; when the feature has a slash, the tags whose pattern has
// a slash come first, all with the owner of the feature (the part before the first slash), the tags
// after them have none, and the name with that owner stripped from the feature and from those tags
// obeys the same rule. Every name the recompute makes obeys it, so its key is unambiguous.
function prefixProblem(feature: string, patterns: readonly string[]): string | undefined {
  const slash = feature.indexOf('/');
  if (slash < 0) return patterns.some((pattern) => pattern.includes('/')) ? `the copy tag "${patterns.find((pattern) => pattern.includes('/'))}" is of an inserted document, the feature "${feature}" is not` : undefined;
  const owner = feature.slice(0, slash);
  let inner = 0;
  while (inner < patterns.length && patterns[inner].includes('/')) inner++;
  const stray = patterns.slice(inner).find((pattern) => pattern.includes('/'));
  if (stray !== undefined) return `the copy tag "${stray}" of an inserted document comes after a tag of this one; the tags of the inserted document come first`;
  const other = patterns.slice(0, inner).find((pattern) => pattern.slice(0, pattern.indexOf('/')) !== owner);
  if (other !== undefined) return `the copy tag "${other}" is of another insertion than the feature "${feature}"`;
  return prefixProblem(
    feature.slice(slash + 1),
    patterns.slice(0, inner).map((pattern) => pattern.slice(slash + 1)),
  );
}

// The references a face name makes: the feature that named it (a feature that names faces) and every
// pattern of its tags; a prefixed ID (D62) refers to its owner, which must be an insertion.
const ownerOf = (id: Id): Id | undefined => (id.includes('/') ? id.slice(0, id.indexOf('/')) : undefined);
export const faceRefs = (face: FaceName, path: string): FeatureRef[] => [
  { path, id: ownerOf(face.feature) ?? face.feature, kind: ownerOf(face.feature) === undefined ? 'faceSource' : 'insertion' },
  ...(face.copy ?? []).map((tag): FeatureRef => ({ path, id: ownerOf(tag.pattern) ?? tag.pattern, kind: ownerOf(tag.pattern) === undefined ? 'pattern' : 'insertion' })),
];

// A list of bodies whose entries are a body by its ID or every copy of a pattern of a body,
// `{ copiesOf: "<pattern>" }` (D83): non-empty, no body and no pattern twice, and no body that is
// a copy of a pattern the list names as a whole. The copies of a pattern are its bodies
// `<pattern>/<number>`; the owner of an ID is the part before its first slash, as `bodyOwner` says.
export function bodyEntries(context: RefContext, v: unknown, what: string): BodyEntry[] {
  if (!Array.isArray(v) || v.length === 0) return fail(`${what}: a non-empty list of body IDs and { copiesOf: "<pattern>" } is expected`);
  const entries = (v as unknown[]).map((entry, i): BodyEntry => {
    if (typeof entry === 'string') return entry;
    if (!isObject(entry)) return fail(`${what}[${i}]: a body ID or { copiesOf: "<pattern>" } is expected`);
    onlyFields(entry, ['copiesOf'], `${what}[${i}]`, 'an entry of every copy of a pattern');
    return { copiesOf: string(entry.copiesOf, `${what}[${i}].copiesOf`) };
  });
  const bodies = entries.filter((entry): entry is Id => typeof entry === 'string');
  const sets = entries.flatMap((entry) => (typeof entry === 'string' ? [] : [entry.copiesOf]));
  if (new Set(bodies).size < bodies.length) fail(`${what}: a body is listed twice`);
  if (new Set(sets).size < sets.length) fail(`${what}: the copies of a pattern are listed twice`);
  const copy = bodies.find((body) => sets.includes(ownerOf(body) as Id));
  if (copy !== undefined) fail(`${what}: "${copy}" is among the copies of "${ownerOf(copy)}", which the list names as a whole`);
  entries.forEach((entry, i) => (typeof entry === 'string' ? context.requireRef({ id: entry, kind: 'body' }, `${what}[${i}]`) : context.requireRef({ id: entry.copiesOf, kind: 'copies' }, `${what}[${i}].copiesOf`)));
  return entries;
}
// The references of such a list: a body, or the pattern of an entry `{ copiesOf }`.
export const bodyEntryRefs = (entries: readonly BodyEntry[], path: string): FeatureRef[] =>
  entries.map((entry): FeatureRef => (typeof entry === 'string' ? { path, id: entry, kind: 'body' } : { path, id: entry.copiesOf, kind: 'copies' }));
// Is the body a copy that the entries name through `{ copiesOf }` of its pattern?
export const amongCopies = (entries: readonly BodyEntry[], body: Id): boolean => entries.some((entry) => typeof entry !== 'string' && ownerOf(body) === entry.copiesOf);

export function edgeName(v: unknown, what: string): EdgeName {
  const o = object(v, what);
  onlyFields(o, ['a', 'b'], what, 'an edge');
  const edge = { a: faceName(o.a, `${what}.a`), b: faceName(o.b, `${what}.b`) };
  if (faceKey(edge.a) === faceKey(edge.b)) fail(`${what}: an edge is the boundary between two different faces`);
  return canonicalEdge(edge);
}

// A reference of one feature to another. `path` is the place of the reference inside the feature
// (a path separated by slashes).
// - `entity` is a reference to an entity of a sketch (an operand of a profile generator, a curve of
//   a wall): `id` is the entity, `sketch` its sketch and `accepts` the entity kinds allowed. With
//   `notProjected` the entity must not be projected geometry: an own curve; for a point, an own
//   point or the origin.
// - `generated` is a reference to an extrusion whose profile comes from one of the generators in
//   `accepts` (a gear in mesh with another gear).
// - `tool` is a reference to a feature that applies a tool to bodies and can be repeated by
//   a pattern: an extrusion with the operation add or cut, a hole.
// - `pattern` is a reference to a pattern (the one that made the copy a face name speaks of).
// - `mesh` is a reference to a stored mesh of the section `meshes` (D55), not to a feature: it
//   takes no part in the order on the timeline.
// - `document` is a reference to a stored document of the section `documents` (D62), not to
//   a feature, as `mesh`.
// - `insertion` is a reference to a feature of the type `insert` before the referring one: the
//   owner of a prefixed ID in a face name (D62).
// - `parameter` is a reference to a parameter (`id` its name) of the stored document `document`
//   (D62): a value an insertion sets. It names no feature.
// - `copies` is a reference to a feature that makes numbered copies of a body (`copiesBody` of the
//   registry: a pattern of a body), by an entry `{ copiesOf }` of a list of bodies (D83).
export type RefKind = 'plane' | 'sketch' | 'body' | 'faceSource' | 'entity' | 'generated' | 'tool' | 'pattern' | 'mesh' | 'document' | 'insertion' | 'parameter' | 'documentBody' | 'copies';
export interface FeatureRef {
  path: string;
  id: Id; // for `body` the ID of the body, for `entity` the ID of an entity of a sketch, otherwise the ID of a feature
  kind: RefKind;
  sketch?: Id;
  document?: Id; // of a reference of the kind `parameter`: the stored document
  accepts?: readonly string[];
  notProjected?: boolean;
}
export const REF_LABEL: Record<Exclude<RefKind, 'entity' | 'generated' | 'tool'>, string> = { plane: 'a plane', sketch: 'a sketch', body: 'a body', faceSource: 'a feature that names faces', pattern: 'a feature that tags copied faces (a pattern, or a combine as a difference)', mesh: 'stored mesh', document: 'stored document', insertion: 'an inserted document (a feature of the type insert)', parameter: 'parameter of the stored document', documentBody: 'body of the stored document', copies: 'a pattern of a body' };

// What a helper that checks a reference needs. Whether the target of a reference exists, is of the
// right kind and lies before the referring feature is a question for the registry of feature types
// (`requireRef`, next to the registry). It reaches a validator through this context, so that no
// validator and no feature module imports the registry.
export interface RefContext {
  doc: Document;
  before: number | undefined; // the index of the referring feature; absent when a document is loaded, see requireRef
  requireRef(ref: Omit<FeatureRef, 'path'>, what: string): void;
}
// What the validator of a feature gets.
export interface ValidationContext extends RefContext {
  fields: Fields; // the reader of numeric fields
}

// A face exists only after the feature that named it and after every pattern that copied it.
// A face of an insertion (a prefixed ID, D62) exists only after the insertion; nothing inside the
// inserted document is checked by a command.
export function requireFace(context: RefContext, face: FaceName, what: string): void {
  for (const ref of faceRefs(face, '')) context.requireRef({ id: ref.id, kind: ref.kind }, what);
}

export function planeRef(context: RefContext, v: unknown, what: string): PlaneRef {
  const o = object(v, what);
  const kind = oneOf(o.kind, ['base', 'plane', 'face'] as const, `${what}.kind`);
  // a key of another kind is a mistake: `offset` on a base plane left the sketch on the base plane
  onlyFields(o, kind === 'base' ? ['kind', 'plane'] : kind === 'plane' ? ['kind', 'feature'] : ['kind', 'body', 'face'], what, `a plane of the kind ${kind}`);
  if (kind === 'base') return { kind, plane: oneOf(o.plane, ['XY', 'XZ', 'YZ'] as const, `${what}.plane`) };
  if (kind === 'plane') {
    const feature = string(o.feature, `${what}.feature`);
    context.requireRef({ id: feature, kind: 'plane' }, what);
    return { kind, feature };
  }
  const body = string(o.body, `${what}.body`);
  context.requireRef({ id: body, kind: 'body' }, what);
  const face = faceName(o.face, `${what}.face`);
  requireFace(context, face, `${what}.face`);
  return { kind, body, face };
}

export const planeRefs = (ref: PlaneRef, path: string): FeatureRef[] =>
  ref.kind === 'plane' ? [{ path, id: ref.feature, kind: 'plane' }] : ref.kind === 'face' ? [{ path, id: ref.body, kind: 'body' }, ...faceRefs(ref.face, path)] : [];

export function axisRef(context: RefContext, v: unknown, what: string): AxisRef {
  const o = object(v, what);
  const kind = oneOf(o.kind, ['base', 'sketchPoint', 'sketchLine', 'face'] as const, `${what}.kind`);
  onlyFields(o, kind === 'base' ? ['kind', 'axis'] : kind === 'sketchPoint' ? ['kind', 'sketch', 'point'] : kind === 'sketchLine' ? ['kind', 'sketch', 'line'] : ['kind', 'body', 'face'], what, `an axis of the kind ${kind}`);
  if (kind === 'base') return { kind, axis: oneOf(o.axis, ['X', 'Y', 'Z'] as const, `${what}.axis`) };
  if (kind === 'face') {
    // the axis of a round face (D60): the body and the face as a sketch on a face names them
    const body = string(o.body, `${what}.body`);
    context.requireRef({ id: body, kind: 'body' }, `${what}.body`);
    const face = faceName(o.face, `${what}.face`);
    requireFace(context, face, `${what}.face`);
    return { kind, body, face };
  }
  const sketch = string(o.sketch, `${what}.sketch`);
  context.requireRef({ id: sketch, kind: 'sketch' }, `${what}.sketch`);
  if (kind === 'sketchLine') {
    // an own line, construction or not, a projected one, or an axis of the origin (origin/x, origin/y)
    const line = string(o.line, `${what}.line`);
    context.requireRef({ id: line, kind: 'entity', sketch, accepts: ['line'] }, `${what}.line`);
    return { kind, sketch, line };
  }
  const point = string(o.point, `${what}.point`);
  context.requireRef({ id: point, kind: 'entity', sketch, accepts: ['point'] }, `${what}.point`);
  return { kind, sketch, point };
}
// A directed frame (D55): a plane reference, or a point of a sketch (the frame of the sketch moved to
// the point; an own point, `origin` or a point of projected geometry).
export function frameRef(context: RefContext, v: unknown, what: string): FrameRef {
  const o = object(v, what);
  if (o.kind !== 'sketchPoint') return planeRef(context, o, what);
  onlyFields(o, ['kind', 'sketch', 'point'], what, 'a frame of the kind sketchPoint');
  const sketch = string(o.sketch, `${what}.sketch`);
  context.requireRef({ id: sketch, kind: 'sketch' }, `${what}.sketch`);
  const point = string(o.point, `${what}.point`);
  context.requireRef({ id: point, kind: 'entity', sketch, accepts: ['point'] }, `${what}.point`);
  return { kind: 'sketchPoint', sketch, point };
}
export const frameRefs = (frame: FrameRef, path: string): FeatureRef[] =>
  frame.kind === 'sketchPoint'
    ? [
        { path, id: frame.sketch, kind: 'sketch' },
        { path, id: frame.point, kind: 'entity', sketch: frame.sketch, accepts: ['point'] },
      ]
    : planeRefs(frame, path);

export const axisRefs = (axis: AxisRef, path: string): FeatureRef[] =>
  axis.kind === 'base'
    ? []
    : axis.kind === 'face'
      ? [{ path, id: axis.body, kind: 'body' }, ...faceRefs(axis.face, path)]
      : [
          { path, id: axis.sketch, kind: 'sketch' },
          axis.kind === 'sketchLine' ? { path, id: axis.line, kind: 'entity', sketch: axis.sketch, accepts: ['line'] } : { path, id: axis.point, kind: 'entity', sketch: axis.sketch, accepts: ['point'] },
        ];
