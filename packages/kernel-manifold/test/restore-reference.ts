// The restore of the shifted faces as it was before the spatial search (B11): every query a pass
// over all shifted vertices, all shifted edges, all edges and all triangles of the body. Kept here
// unchanged, as the oracle of restore-differential.test.ts: the search by place must give the same
// result bit for bit.
import type { Solid } from '@trymesh/engine';
import { clean } from '../src/clean';
import type { Shift } from '../src/coplanar';
import { type Tolerances, type V3, add, corners, cross, dot, len, mul, sub, triWidth, triangleCount, unit, vertex } from '../src/geometry';

interface Plane {
  v: [V3, V3, V3];
  n: V3;
  d: number;
}

// After the boolean, returns everything left in the result from the shift of the faces of the tool,
// and cleans the mesh. The positions are not estimated from the neighbourhood but computed exactly
// from the original, unshifted geometry. Every vertex of the result is either a vertex of one of the
// bodies or an intersection of an edge of one body with a face of the other:
//  - a shifted vertex of the tool → the original vertex of the tool,
//  - an intersection of an edge of the tool whose end was shifted (diagonals of the triangulation
//    included) with a face of the body → the intersection of the original edge with the plane of
//    that face,
//  - an intersection of an edge of the body with a shifted face of the tool, or another vertex in
//    the band between the original and the shifted plane → the intersection of that edge of the
//    body with the original plane.
// An intersection that would lie outside the ends of the original edge does not exist in the exact
// geometry; it is pulled to the nearer end and the cleaning of the mesh then welds it.
// `original` is the tool before the shift, `shifted` after it, `body` the body, `out` the result of the boolean.
export function restoreShiftedReference(out: Solid, shifts: Map<number, Shift>, original: Solid, shifted: Solid, body: Solid, t: Tolerances): Solid {
  const toolIds = new Set(original.faceIds);
  const param = (p: V3, a: V3, b: V3): number => {
    const ab = sub(b, a);
    const l2 = dot(ab, ab);
    return l2 === 0 ? 0 : dot(sub(p, a), ab) / l2;
  };
  const clamp = (s: number) => Math.min(1, Math.max(0, s));
  const pointAt = (a: V3, b: V3, s: number): V3 => add(a, mul(sub(b, a), s));
  const eachEdge = (mesh: Solid, each: (i: number, j: number) => void) => {
    const seen = new Set<number>();
    for (let k = 0; k < triangleCount(mesh); k++) {
      for (let q = 0; q < 3; q++) {
        const i = mesh.triangles[3 * k + q];
        const j = mesh.triangles[3 * k + ((q + 1) % 3)];
        const key = i < j ? i * 4294967296 + j : j * 4294967296 + i;
        if (seen.has(key)) continue;
        seen.add(key);
        each(i, j);
      }
    }
  };
  // A point right next to an end of the edge is taken as that end: for an edge that crosses the plane
  // at a small angle, the position along the edge has an error much larger than the precision of the
  // coordinates, and beside the real vertex a second one would appear, too far to be welded and too
  // close for the mesh to stay unfolded.
  const snapToEnd = (p: V3, a: V3, b: V3): V3 => (len(sub(p, a)) <= t.onPlane ? a : len(sub(p, b)) <= t.onPlane ? b : p);
  // intersection of the segment a–b with the plane n·x = d; outside the segment the nearer end is taken
  const hit = (a: V3, b: V3, n: V3, d: number): V3 | null => {
    const dir = sub(b, a);
    const den = dot(n, dir);
    if (Math.abs(den) < 1e-4 * len(dir)) return null; // the edge lies in the plane (or nearly): the intersection is not determined
    return snapToEnd(pointAt(a, b, clamp((d - dot(n, a)) / den)), a, b);
  };

  const movedVertices: { now: V3; was: V3 }[] = [];
  for (let i = 0; i < original.positions.length / 3; i++) {
    const was = vertex(original, i);
    const now = vertex(shifted, i);
    if (len(sub(now, was)) > 0) movedVertices.push({ now, was });
  }
  const movedEdges: { a0: V3; b0: V3; a1: V3; b1: V3 }[] = [];
  eachEdge(original, (i, j) => {
    const a0 = vertex(original, i);
    const b0 = vertex(original, j);
    const a1 = vertex(shifted, i);
    const b1 = vertex(shifted, j);
    if (len(sub(a1, a0)) > 0 || len(sub(b1, b0)) > 0) movedEdges.push({ a0, b0, a1, b1 });
  });

  let bodyEdges: [V3, V3][] | null = null;
  let bodyPlanes: Map<number, Plane[]> | null = null;
  // triangles of the body (with a face from ids) in which the point p lies
  const bodyPlanesAt = (p: V3, ids: number[]): Plane[] => {
    if (!bodyPlanes) {
      bodyPlanes = new Map();
      for (let k = 0; k < triangleCount(body); k++) {
        const v = corners(body, k);
        const normal = cross(sub(v[1], v[0]), sub(v[2], v[0]));
        if (triWidth(v, normal) < t.weld) continue;
        const n = unit(normal);
        const id = body.faceIds[k];
        const list = bodyPlanes.get(id);
        if (list) list.push({ v, n, d: dot(n, v[0]) });
        else bodyPlanes.set(id, [{ v, n, d: dot(n, v[0]) }]);
      }
    }
    const found: Plane[] = [];
    for (const id of ids) {
      for (const tri of bodyPlanes.get(id) ?? []) {
        if (Math.abs(dot(tri.n, p) - tri.d) > t.onPlane) continue;
        let inside = true; // inside the triangle (with a margin)?
        for (let q = 0; q < 3 && inside; q++) {
          const e = sub(tri.v[(q + 1) % 3], tri.v[q]);
          if (dot(cross(e, sub(p, tri.v[q])), tri.n) < -t.onPlane * len(e)) inside = false;
        }
        if (inside) found.push(tri);
      }
    }
    return found;
  };

  const incident = new Map<number, Set<number>>(); // vertex → numbers of the faces it touches
  for (let k = 0; k < triangleCount(out); k++) {
    for (let q = 0; q < 3; q++) {
      const i = out.triangles[3 * k + q];
      const set = incident.get(i);
      if (set) set.add(out.faceIds[k]);
      else incident.set(i, new Set([out.faceIds[k]]));
    }
  }
  const positions = Float32Array.from(out.positions);
  for (const [i, ids] of incident) {
    if (![...ids].some((id) => toolIds.has(id))) continue;
    const p = vertex(out, i);
    let target: V3 | null = null;
    const moved = movedVertices.find((v) => len(sub(p, v.now)) <= t.onPlane);
    if (moved) target = moved.was;
    else {
      // The edge of the tool the vertex lies on. It counts only where the edge really moved: next to
      // its unshifted end lie vertices of other edges too, which are not returned.
      let edge: (typeof movedEdges)[number] | null = null;
      let nearest = Infinity;
      for (const e of movedEdges) {
        const s = clamp(param(p, e.a1, e.b1));
        const off = len(sub(p, pointAt(e.a1, e.b1, s)));
        if (off > t.onPlane || off >= nearest) continue;
        if (len(sub(pointAt(e.a1, e.b1, s), pointAt(e.a0, e.b0, s))) > t.onPlane) {
          edge = e;
          nearest = off;
        }
      }
      if (edge) {
        // The plane of the face of the body that the edge crosses. The vertex can lie on several faces
        // of the body, and the edge can lie wholly in one of them (a vertical edge of a cylinder in the
        // plane of a side); the most transverse one is taken.
        const dir = unit(sub(edge.b0, edge.a0));
        let plane: Plane | null = null;
        for (const c of bodyPlanesAt(p, [...ids].filter((id) => !toolIds.has(id)))) {
          if (!plane || Math.abs(dot(c.n, dir)) > Math.abs(dot(plane.n, dir))) plane = c;
        }
        // When the edge crosses no face of the body transversely: the nearest point of the original edge.
        target =
          (plane && hit(edge.a0, edge.b0, plane.n, plane.d)) ??
          snapToEnd(pointAt(edge.a0, edge.b0, clamp(param(p, edge.a0, edge.b0))), edge.a0, edge.b0);
      } else {
        const bands = [...shifts.values()].filter((shift) => {
          const along = (dot(shift.n, p) - shift.d) * Math.sign(shift.r);
          return along > t.onPlane && along <= Math.abs(shift.r) + t.onPlane;
        });
        if (bands.length === 0) continue;
        if (!bodyEdges) {
          const edges: [V3, V3][] = [];
          eachEdge(body, (a, b) => edges.push([vertex(body, a), vertex(body, b)]));
          bodyEdges = edges;
        }
        let bodyEdge: [V3, V3] | null = null;
        let bodyEdgeOff = Infinity;
        for (const e of bodyEdges) {
          const off = len(sub(p, pointAt(e[0], e[1], clamp(param(p, e[0], e[1])))));
          if (off <= t.onPlane && off < bodyEdgeOff) {
            bodyEdge = e;
            bodyEdgeOff = off;
          }
        }
        target = bodyEdge ? hit(bodyEdge[0], bodyEdge[1], bands[0].n, bands[0].d) : null;
        if (!target) {
          // perpendicularly into the original planes
          target = p;
          for (const shift of bands) target = sub(target, mul(shift.n, dot(shift.n, target) - shift.d));
        }
      }
    }
    for (let k = 0; k < 3; k++) positions[3 * i + k] = target[k];
  }
  return clean({ ...out, positions }, t.weld);
}
