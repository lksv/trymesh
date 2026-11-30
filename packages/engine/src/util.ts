// Shared helpers: vectors, tolerances, canonical form and fingerprint.
import { faceKey, faceText, sameFaceName } from './face-roles';
import type { EdgeName, FaceName, Vec2, Vec3 } from './types';

// The tolerances of the engine (docs/architecture/document.md, "Conventions"). The tolerances of booleans
// are a matter of the kernel.
export const LENGTH_TOLERANCE = 1e-6; // mm
export const ANGLE_TOLERANCE = 1e-4; // rad

export const ORIGIN = 'origin';

// The axes of the origin (D71): lines of every sketch from `origin` towards +X and +Y of the
// sketch, the only entities under `origin/`. Their far points `origin/x/b` and `origin/y/b` are no
// entities (docs/architecture/sketch.md).
export const ORIGIN_AXES = ['origin/x', 'origin/y'] as const;
export type OriginAxis = (typeof ORIGIN_AXES)[number];
export const isOriginAxis = (id: string): id is OriginAxis => id === 'origin/x' || id === 'origin/y';
// Whether an ID is under `origin/`: an axis or one of the two far points.
export const underOrigin = (id: string): boolean => id.startsWith('origin/');
// How far along an axis a reader that clamps a line to its ends sees it (`lineExtent` of
// sketch.ts): 1 km to each side of the origin.
export const AXIS_REACH = 1e6;

// The end of a switch over the kinds of a union (the kinds of a sketch curve, D64): a kind added to
// the union does not compile until the switch has a case for it. At run time it throws, which
// a validated document never reaches.
export function unreachable(value: never, what: string): never {
  throw new Error(`${what}: unexpected ${JSON.stringify(value)}`);
}

// ---------------------------------------------------------------- vectors

export const add3 = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub3 = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul3 = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot3 = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross3 = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len3 = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
export const unit3 = (a: Vec3): Vec3 => mul3(a, 1 / len3(a));

// The eigenvalues of a symmetric 3 × 3 matrix, ascending: cyclic Jacobi rotations, a fixed number
// of sweeps (it converges quadratically; ten sweeps leave the elements off the diagonal at the
// noise of the arithmetic). Accurate in absolute terms, to a few 1e−15 of the largest eigenvalue in
// size (5.5e−15 was the worst measured); a small eigenvalue of a matrix with a large one is known
// only to that.
export function symmetricEigenvalues(matrix: readonly (readonly number[])[]): [number, number, number] {
  const a = [0, 1, 2].map((i) => [matrix[i][0], matrix[i][1], matrix[i][2]]);
  for (let sweep = 0; sweep < 10; sweep++) {
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
      if (a[p][q] === 0) continue;
      const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
      // the smaller root of t² + 2θt − 1 = 0; a huge θ gives t = 0 (no rotation), not an overflow
      const t = (theta >= 0 ? 1 : -1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
      const c = 1 / Math.sqrt(t * t + 1);
      const s = t * c;
      for (let k = 0; k < 3; k++) [a[k][p], a[k][q]] = [c * a[k][p] - s * a[k][q], s * a[k][p] + c * a[k][q]];
      for (let k = 0; k < 3; k++) [a[p][k], a[q][k]] = [c * a[p][k] - s * a[q][k], s * a[p][k] + c * a[q][k]];
    }
  }
  const values = [a[0][0], a[1][1], a[2][2]].sort((x, y) => x - y);
  return [values[0], values[1], values[2]];
}

export const sub2 = (a: Vec2, b: Vec2): Vec2 => [a[0] - b[0], a[1] - b[1]];
export const dot2 = (a: Vec2, b: Vec2): number => a[0] * b[0] + a[1] * b[1];
export const cross2 = (a: Vec2, b: Vec2): number => a[0] * b[1] - a[1] * b[0];
export const len2 = (a: Vec2): number => Math.hypot(a[0], a[1]);
export const dist2 = (a: Vec2, b: Vec2): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

// ---------------------------------------------------------------- names

// The key of a face name for comparing and sorting: feature/role/curve. A face of a copy has the
// tags of its copies appended (`@pattern:index`), so it differs from the face of the original and
// sorts right after it. Neither `@` nor `:` needs escaping: the key is only compared with other keys
// built here, and an ID cannot contain `/`, which separates the parts before the tags.
export { faceKey, faceText, sameFaceName };

// The number of a face by its name in a face table: looked up by its key and taken only when the
// name at that number is the name asked for, field by field (D62): a name no feature makes may key
// like a real one.
export function faceNumber(table: { faceIds: ReadonlyMap<string, number>; faceNames: readonly FaceName[] }, name: FaceName): number | undefined {
  const id = table.faceIds.get(faceKey(name));
  return id !== undefined && sameFaceName(table.faceNames[id], name) ? id : undefined;
}
// Are two edge names one edge? Both faces compared field by field, in the canonical order.
export function sameEdgeName(a: EdgeName, b: EdgeName): boolean {
  const [x, y] = [canonicalEdge(a), canonicalEdge(b)];
  return sameFaceName(x.a, y.a) && sameFaceName(x.b, y.b);
}

// The name of an edge in the canonical order of its faces.
export function canonicalEdge(edge: EdgeName): EdgeName {
  return faceKey(edge.a) <= faceKey(edge.b) ? edge : { a: edge.b, b: edge.a };
}
export const edgeKey = (edge: EdgeName): string => {
  const c = canonicalEdge(edge);
  return `${faceKey(c.a)}|${faceKey(c.b)}`;
};

// ---------------------------------------------------------------- canonical form and fingerprint

// JSON with keys sorted lexicographically; the same data always give the same string.
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`).join(',')}}`;
}

// The fingerprint of a string (FNV-1a twice with different bases, 64 bits in hexadecimal). It is
// not cryptographic.
export function fingerprint(text: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x85ebca6b) + 0x9e3779b9;
  }
  const hex = (h: number) => (h >>> 0).toString(16).padStart(8, '0');
  return hex(h1) + hex(h2);
}

export const has = (record: object, key: string): boolean => Object.prototype.hasOwnProperty.call(record, key);

// `value` with every plain object and array in it frozen, the value itself returned. For what the
// engine hands out: the answer of a query for its caller, which shares objects of the evaluation
// (the threads of a body, the names of faces, the surface of a face), what a query keeps for the
// next one (`Memo`), a table every engine shares. A write to any of them throws instead of
// changing the evaluation and every later answer (X50, X51); freezing an answer therefore
// freezes the objects of the evaluation it holds, which is the point.
// - A typed array cannot be frozen, and a map, a set or an instance of a class is not walked into.
// - An object that is frozen already is not walked into: it was frozen here, with all it holds,
//   so a second answer over the same evaluation costs only its own new objects.
export function deepFreeze<T>(value: T): T {
  const walk = (item: unknown): void => {
    if (item === null || typeof item !== 'object' || Object.isFrozen(item)) return;
    const prototype = Object.getPrototypeOf(item);
    if (!Array.isArray(item) && prototype !== Object.prototype && prototype !== null) return;
    // frozen before its members are walked, so a cycle ends here
    Object.freeze(item);
    for (const key of Object.keys(item)) walk((item as Record<string, unknown>)[key]);
  };
  walk(value);
  return value;
}
