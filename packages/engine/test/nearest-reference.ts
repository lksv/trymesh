// The nearest triangle of a surface and the area without sheets as they were before the search by
// place (B11, R-P2.3): every point a pass over all triangles, every triangle of `areaOf` compared
// with every other. Kept here unchanged, as the oracle of the differential tests in
// test/review.test.ts and packages/scenarios/test/review.test.ts: the functions of solid.ts must
// give the same numbers and faces bit for bit.
import type { Reach } from '../src/solid';
import type { Solid, Vec3 } from '../src/types';
import { closestOnTriangle } from '../src/mesh-distance';
import { add3, cross3, dot3, len3, mul3, sub3 } from '../src/util';

// The area of the surface of a solid. With `eps` the sheets are left out: triangles that lie back
// to back on another triangle of the solid within `eps` and enclose nothing. The kernel leaves
// such sheets in an intersection where faces of the two bodies coincide.
export function areaOfReference(s: Solid, eps?: number): number {
  const p = s.positions;
  const count = s.triangles.length / 3;
  const corner = (t: number, k: number): Vec3 => [p[3 * s.triangles[3 * t + k]], p[3 * s.triangles[3 * t + k] + 1], p[3 * s.triangles[3 * t + k] + 2]];
  const normals: Vec3[] = [];
  const areas = new Float64Array(count);
  for (let t = 0; t < count; t++) {
    const [a, b, c] = [corner(t, 0), corner(t, 1), corner(t, 2)];
    const normal = cross3(sub3(b, a), sub3(c, a));
    areas[t] = len3(normal) / 2;
    normals.push(areas[t] > 0 ? mul3(normal, 1 / (2 * areas[t])) : [0, 0, 0]);
  }
  let area = 0;
  for (let t = 0; t < count; t++) {
    if (areas[t] === 0) continue;
    let sheet = false;
    if (eps !== undefined) {
      const [a, b, c] = [corner(t, 0), corner(t, 1), corner(t, 2)];
      const centroid: Vec3 = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];
      for (let other = 0; other < count && !sheet; other++) {
        if (other === t || areas[other] === 0 || dot3(normals[t], normals[other]) > -0.999) continue;
        const [d, e, f] = [corner(other, 0), corner(other, 1), corner(other, 2)];
        let outside = false;
        for (let axis = 0; axis < 3 && !outside; axis++) outside = centroid[axis] < Math.min(d[axis], e[axis], f[axis]) - eps || centroid[axis] > Math.max(d[axis], e[axis], f[axis]) + eps;
        if (!outside) sheet = len3(sub3(centroid, closestOnTriangle(centroid, d, e, f))) <= eps;
      }
    }
    if (!sheet) area += areas[t];
  }
  return area;
}

// The nearest triangle of the surface of a solid to a point, as a function prepared once for many
// points: the distance and the face the triangle belongs to (-1 and Infinity without triangles).
// With `region` only the triangles whose box touches it are used: the answer is then right for
// points whose nearest triangle is one of them. With `only` the surface is just the faces it
// accepts. `all` says that no triangle was left out for the region.
export interface Nearest {
  distance: number;
  face: number;
}
export function nearestOnSurfaceReference(solid: Solid, region?: { min: Vec3; max: Vec3 }, only?: (face: number) => boolean): { all: boolean; nearest: (point: Vec3) => Nearest } {
  const p = solid.positions;
  const corners: number[] = []; // 9 numbers a triangle
  const boxes: number[] = []; // 6 numbers a triangle
  const faces: number[] = [];
  let all = true;
  for (let t = 0; t < solid.triangles.length; t += 3) {
    if (only && !only(solid.faceIds[t / 3])) continue;
    const [a, b, c] = [3 * solid.triangles[t], 3 * solid.triangles[t + 1], 3 * solid.triangles[t + 2]];
    const box = [0, 0, 0, 0, 0, 0];
    let outside = false;
    for (let axis = 0; axis < 3; axis++) {
      box[axis] = Math.min(p[a + axis], p[b + axis], p[c + axis]);
      box[3 + axis] = Math.max(p[a + axis], p[b + axis], p[c + axis]);
      if (region && (box[axis] > region.max[axis] || box[3 + axis] < region.min[axis])) outside = true;
    }
    if (outside) {
      all = false;
      continue;
    }
    boxes.push(...box);
    corners.push(p[a], p[a + 1], p[a + 2], p[b], p[b + 1], p[b + 2], p[c], p[c + 1], p[c + 2]);
    faces.push(solid.faceIds[t / 3]);
  }
  const count = faces.length;
  const nearest = (point: Vec3): Nearest => {
    let best = Infinity; // squared
    let face = -1;
    for (let t = 0; t < count && best > 0; t++) {
      let far = 0;
      for (let axis = 0; axis < 3; axis++) {
        const gap = Math.max(boxes[6 * t + axis] - point[axis], point[axis] - boxes[6 * t + 3 + axis], 0);
        far += gap * gap;
      }
      if (far >= best) continue;
      const k = 9 * t;
      const away = sub3(point, closestOnTriangle(point, [corners[k], corners[k + 1], corners[k + 2]], [corners[k + 3], corners[k + 4], corners[k + 5]], [corners[k + 6], corners[k + 7], corners[k + 8]]));
      const squared = dot3(away, away);
      // a degenerate triangle may give NaN: it is skipped
      if (squared < best) [best, face] = [squared, faces[t]];
    }
    return { distance: Math.sqrt(best), face };
  };
  return { all, nearest };
}

// `penetration` of solid.ts as it was, over the pass above.
export function penetrationReference(common: Solid, a: Solid, b: Solid, isPlanar: (face: number) => boolean, excuse: number): Reach {
  const q = common.positions;
  const reach: Reach = { depth: 0, planar: 0 };
  if (common.triangles.length === 0) return reach;
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (let t = 0; t < common.triangles.length; t++) {
    for (let axis = 0; axis < 3; axis++) {
      const value = q[3 * common.triangles[t] + axis];
      min[axis] = Math.min(min[axis], value);
      max[axis] = Math.max(max[axis], value);
    }
  }
  // Triangles near what is shared answer for nearly every point. A point whose nearest triangle
  // may lie further (a body wholly inside the other has none of the other surface nearby) is
  // asked again over the whole surface.
  const size = len3(sub3(max, min));
  const region = { min: min.map((value) => value - size) as Vec3, max: max.map((value) => value + size) as Vec3 };
  const measure = (solid: Solid, only?: (face: number) => boolean): ((point: Vec3) => Nearest) => {
    let near: ReturnType<typeof nearestOnSurfaceReference> | undefined;
    let whole: ((point: Vec3) => Nearest) | undefined;
    return (point) => {
      near ??= nearestOnSurfaceReference(solid, region, only);
      const found = near.nearest(point);
      if (found.distance <= size || near.all) return found;
      whole ??= nearestOnSurfaceReference(solid, undefined, only).nearest;
      return whole(point);
    };
  };
  const isRound = (face: number): boolean => !isPlanar(face);
  const bodies = [a, b].map((solid) => ({ to: measure(solid), toRound: measure(solid, isRound) }));
  // the deeper of the two distances of a point and the body it is in, remembered by vertex and by
  // edge (a pair of vertices)
  const known = new Map<number, Nearest & { body: number }>();
  const vertices = q.length / 3;
  const look = (key: number | undefined, at: Vec3, face: number): void => {
    let deep = key === undefined ? undefined : known.get(key);
    if (!deep) {
      const [inA, inB] = [bodies[0].to(at), bodies[1].to(at)];
      deep = inA.distance >= inB.distance ? { ...inA, body: 0 } : { ...inB, body: 1 };
      if (key !== undefined) known.set(key, deep);
    }
    if (!Number.isFinite(deep.distance)) return;
    reach.depth = Math.max(reach.depth, deep.distance);
    // the distance to the round faces is asked only where it can change the answer
    if (deep.distance > reach.planar && isPlanar(face) && isPlanar(deep.face) && !(bodies[deep.body].toRound(at).distance <= excuse)) reach.planar = deep.distance;
  };
  for (let t = 0; t < common.triangles.length; t += 3) {
    const face = common.faceIds[t / 3];
    const index = [common.triangles[t], common.triangles[t + 1], common.triangles[t + 2]];
    const corners = index.map((vertex): Vec3 => [q[3 * vertex], q[3 * vertex + 1], q[3 * vertex + 2]]);
    for (let k = 0; k < 3; k++) {
      const next = (k + 1) % 3;
      look(index[k], corners[k], face);
      look(vertices * (Math.min(index[k], index[next]) + 1) + Math.max(index[k], index[next]), mul3(add3(corners[k], corners[next]), 0.5), face);
    }
    look(undefined, mul3(add3(add3(corners[0], corners[1]), corners[2]), 1 / 3), face);
  }
  return reach;
}
