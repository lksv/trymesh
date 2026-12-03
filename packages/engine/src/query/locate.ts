// The query `locate` (D92): what of the bodies is at a point. The faces and the edges nearest to
// it, each with its name, and the bodies the point lies in or on. It turns a place into the names
// references use: a caller that knows where a face is (it computed the place of a hole, it sees
// the face in a picture, a file of another tool picks by a point) asks for its name here, without
// reading the whole description of a body.
// - A lookup only. Nothing stores the point: a reference of the document is the name the answer
//   gave, so a reference still never moves to another face by itself.
// - It never chooses between entries that are equally near: a point on an edge lies on two faces,
//   and both are listed, with `tied` saying how many of the first entries are as near as the first.
// - Everything is measured on the mesh, in the pose the context has the bodies in. A round face is
//   a polygon there, so a point of the exact face may lie up to a chord tolerance off it;
//   `accuracy` is that estimate, and it is the distance within which entries count as equally near
//   and a point counts as on a surface.
import { faceKey } from '../face-roles';
import { closestOnTriangle, coordinatePrecision } from '../mesh-distance';
import type { BodyResult, EdgeKind, EdgeName, FaceName, Id, Solid, Surface, Vec3 } from '../types';
import { add3, cross3, dot3, edgeKey, len3, mul3, sub3 } from '../util';
import type { ArgSpecs } from './args';
import type { QuerySpec } from './spec';

// - `bodies`: only the faces and the edges of these, and only these are asked whether the point
//   lies in them; without it every body of the state. A body named twice counts once.
// - `limit`: the most faces and the most edges listed, the nearest first. Entries as near as the
//   nearest are listed beyond it, so a tie is never cut.
// The work is one pass over the triangles and the edge segments of the bodies asked about.
export const LOCATE_ARGS = {
  point: { kind: 'vector', title: 'Point', summary: 'In the coordinates of the model, mm.' },
  bodies: { kind: 'list', of: { kind: 'body' }, min: 1, title: 'Bodies', summary: 'Only the faces and the edges of these; without it all bodies.', optional: true },
  limit: {
    kind: 'number',
    title: 'Most entries',
    summary: 'The most faces and the most edges to list, the nearest first. Entries as near as the nearest are always listed.',
    optional: true,
    spec: { title: 'Most faces and most edges to list', unit: 'count', integer: true, min: { value: 1 }, max: { value: 50 }, default: 3 },
  },
} as const satisfies ArgSpecs;

// A face near the point. `body` with `face` is what a reference to the face takes
// (`{ kind: 'face', body, face }`).
// - `nearest`: the point of the face nearest to the point asked about.
// - `normal`: the unit normal of the mesh at `nearest`, out of the body. Where `nearest` lies on
//   an edge or a corner of the mesh it is the normal of one of the triangles that meet there.
export interface LocatedFace {
  body: Id;
  face: FaceName;
  surface: Surface['kind'];
  distance: number; // mm
  nearest: Vec3;
  normal: Vec3;
}
// An edge near the point; `body` with `edge` is what a reference to the edge takes.
export interface LocatedEdge {
  body: Id;
  edge: EdgeName;
  kind: EdgeKind;
  distance: number; // mm
  nearest: Vec3;
}
// - `inside`: the bodies the point lies in the material of, deeper than `accuracy`. A point in
//   a hole, a pocket or a closed cavity of a body is not inside it.
// - `on`: the bodies whose surface the point lies on, within `accuracy`. A body is in at most one
//   of the two lists; in neither, the point is outside it.
// - `faces`, `edges`: the nearest first, at most `limit` and every entry of a tie; of equally
//   near entries the order is that of their bodies and names, which says nothing about them.
// - `tied`: how many of the first entries of each list are within `accuracy` of the first one
//   (1: the nearest is alone; 0: the list is empty). Above 1 the point does not say which is meant.
// - `accuracy`: one chord tolerance of the document when a body asked about has a face that is
//   not planar, plus the precision of the coordinates. An estimate, not a bound (`meshAccuracy`).
export interface Located {
  point: Vec3;
  inside: Id[];
  on: Id[];
  faces: LocatedFace[];
  edges: LocatedEdge[];
  tied: { faces: number; edges: number };
  accuracy: number; // mm
}

declare module './spec' {
  interface Queries {
    locate: { spec: typeof LOCATE_ARGS; result: Located };
  }
}

interface NearFace {
  squared: number;
  nearest: Vec3;
  normal: Vec3;
}

// The nearest point of every face of a solid, in one pass over its triangles. A triangle without
// an area has no normal and is passed over: what it covers lies on the edges of its neighbours.
// A triangle is measured only when its box is nearer than the best of its face so far.
function nearFaces(solid: Solid, point: Vec3): Map<number, NearFace> {
  const { positions: p, triangles, faceIds } = solid;
  const at = (i: number): Vec3 => [p[3 * i], p[3 * i + 1], p[3 * i + 2]];
  const found = new Map<number, NearFace>();
  for (let t = 0; t < faceIds.length; t++) {
    const [a, b, c] = [at(triangles[3 * t]), at(triangles[3 * t + 1]), at(triangles[3 * t + 2])];
    const n = cross3(sub3(b, a), sub3(c, a));
    const doubled = len3(n);
    if (!(doubled > 0)) continue; // no area, or a coordinate that is not a number
    const best = found.get(faceIds[t]);
    if (best) {
      let far = 0;
      for (let axis = 0; axis < 3; axis++) {
        const gap = Math.max(Math.min(a[axis], b[axis], c[axis]) - point[axis], point[axis] - Math.max(a[axis], b[axis], c[axis]), 0);
        far += gap * gap;
      }
      if (far >= best.squared) continue;
    }
    const nearest = closestOnTriangle(point, a, b, c);
    const away = sub3(point, nearest);
    const squared = dot3(away, away);
    if (!best || squared < best.squared) found.set(faceIds[t], { squared, nearest, normal: mul3(n, 1 / doubled) });
  }
  return found;
}

// The nearest point of an edge given by its segments (6 numbers a segment); undefined for an edge
// without segments.
function nearEdge(segments: Float64Array, point: Vec3): { squared: number; nearest: Vec3 } | undefined {
  let best: { squared: number; nearest: Vec3 } | undefined;
  for (let s = 0; s + 5 < segments.length; s += 6) {
    const a: Vec3 = [segments[s], segments[s + 1], segments[s + 2]];
    const ab = sub3([segments[s + 3], segments[s + 4], segments[s + 5]], a);
    const length = dot3(ab, ab);
    const along = length > 0 ? Math.min(1, Math.max(0, dot3(sub3(point, a), ab) / length)) : 0;
    const nearest = add3(a, mul3(ab, along));
    const away = sub3(point, nearest);
    const squared = dot3(away, away);
    if (!best || squared < best.squared) best = { squared, nearest };
  }
  return best;
}

// How many times the surface of a closed solid winds about a point off it: the solid angles of
// its triangles seen from the point (Van Oosterom and Strackee), over 4π. 1 in the material of
// a body whose triangles look outwards, 0 outside it and in its cavities.
function winding(solid: Solid, point: Vec3): number {
  const { positions: p, triangles } = solid;
  let angle = 0;
  for (let t = 0; t < triangles.length; t += 3) {
    const [i, j, k] = [3 * triangles[t], 3 * triangles[t + 1], 3 * triangles[t + 2]];
    const [ax, ay, az] = [p[i] - point[0], p[i + 1] - point[1], p[i + 2] - point[2]];
    const [bx, by, bz] = [p[j] - point[0], p[j + 1] - point[1], p[j + 2] - point[2]];
    const [cx, cy, cz] = [p[k] - point[0], p[k + 1] - point[1], p[k + 2] - point[2]];
    const [la, lb, lc] = [Math.sqrt(ax * ax + ay * ay + az * az), Math.sqrt(bx * bx + by * by + bz * bz), Math.sqrt(cx * cx + cy * cy + cz * cz)];
    const num = ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
    const den = la * lb * lc + (ax * bx + ay * by + az * bz) * lc + (ax * cx + ay * cy + az * cz) * lb + (bx * cx + by * cy + bz * cz) * la;
    angle += 2 * Math.atan2(num, den);
  }
  return angle / (4 * Math.PI);
}

const inBox = (body: BodyResult, point: Vec3, margin: number): boolean => point.every((value, axis) => value >= body.bounds.min[axis] - margin && value <= body.bounds.max[axis] + margin);

// The first `limit` entries of a list sorted by distance, and every entry of the tie at its head.
function listed<T extends { distance: number }>(sorted: T[], limit: number, accuracy: number): { entries: T[]; tied: number } {
  let tied = 0;
  while (tied < sorted.length && sorted[tied].distance <= sorted[0].distance + accuracy) tied++;
  return { entries: sorted.slice(0, Math.max(limit, tied)), tied };
}
const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export const locate: QuerySpec<typeof LOCATE_ARGS, Located> = {
  title: 'What is at a point',
  summary:
    'The faces and the edges of bodies nearest to a point, with the names references use, and the bodies the point lies in or on. For turning a place into a name: the face a hole should start on, what a picture shows at a place, whether a cut removed the material at a point. It only looks up: a reference stores the name, never the point.',
  returns:
    '`faces`: the nearest first, each `{ body, face, surface, distance, nearest, normal }` (`face` the FaceName, `surface` the kind of its surface, `nearest` the point of the face nearest to the point asked about, `normal` the unit normal of the mesh there, out of the body). `edges`: likewise `{ body, edge, kind, distance, nearest }` (`edge` the EdgeName). ' +
    'Each list has at most `limit` entries, and beyond it every entry that is as near as the first. `tied` (`faces`, `edges`): how many of the first entries are within `accuracy` of the first; above 1 the point does not say which is meant (a point on an edge lies on two faces, a corner on three or more), so choose by `surface`, `normal` or the name, or ask about a point further into the face. ' +
    '`inside`: the bodies the point lies in the material of; `on`: those whose surface it lies on, within `accuracy`; a body in neither does not hold the point (a point in a hole or a cavity is outside). ' +
    '`accuracy` (mm): distances are measured on the mesh, where a round face is a polygon, so they may be off by about the chord tolerance; an estimate, not a bound. The point and the answers are in the coordinates of the model, with the bodies where the pose puts them.',
  args: LOCATE_ARGS,
  units: { distance: 'mm', accuracy: 'mm' },
  run(context, { point, bodies: asked, limit }) {
    const ids = [...new Set(asked ?? Object.keys(context.bodies))];
    const bodies = ids.map((id) => context.bodies[id]);
    const names = context.state.evaluation.faceNames;
    const round = bodies.some((body) => body.faces.some((face) => !face.planar));
    const accuracy = (round ? context.state.document.settings.chordTolerance : 0) + Math.max(coordinatePrecision(...bodies), 1e-6 * Math.max(...point.map(Math.abs)));
    const faces: (LocatedFace & { key: string })[] = [];
    const edges: (LocatedEdge & { key: string })[] = [];
    const [inside, on]: Id[][] = [[], []];
    ids.forEach((id, index) => {
      const body = bodies[index];
      let least = Infinity;
      for (const [number, near] of nearFaces(body.solid, point)) {
        const face = names[number];
        const distance = Math.sqrt(near.squared);
        least = Math.min(least, distance);
        // every face of a body has a surface (`surface` is undefined only for a name the body lacks)
        faces.push({ body: id, face, surface: (context.surface(id, face) as Surface).kind, distance, nearest: near.nearest, normal: near.normal, key: faceKey(face) });
      }
      for (const edge of body.edges) {
        const near = nearEdge(edge.segments, point);
        if (near) edges.push({ body: id, edge: edge.name, kind: edge.kind, distance: Math.sqrt(near.squared), nearest: near.nearest, key: edgeKey(edge.name) });
      }
      if (least <= accuracy) on.push(id);
      else if (inBox(body, point, 0) && Math.round(winding(body.solid, point)) >= 1) inside.push(id);
    });
    const order = (a: { distance: number; body: Id; key: string }, b: { distance: number; body: Id; key: string }): number => a.distance - b.distance || byText(a.body, b.body) || byText(a.key, b.key);
    const nearFacesListed = listed(faces.sort(order), limit, accuracy);
    const nearEdgesListed = listed(edges.sort(order), limit, accuracy);
    return {
      point,
      inside,
      on,
      faces: nearFacesListed.entries.map(({ key: _key, ...face }) => face),
      edges: nearEdgesListed.entries.map(({ key: _key, ...edge }) => edge),
      tied: { faces: nearFacesListed.tied, edges: nearEdgesListed.tied },
      accuracy,
    };
  },
};
