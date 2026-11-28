// What the scene of the app is drawn with: its colours, and points of a plane as lines in the world.
// The lines in the world that a picture uses too (`toWorld`, `pushPolyline`, `loopSegments`,
// `keptSegments`, the helix of a thread) and the colours of an edge and of a thread are shared with the picture of the server and live in
// `@trymesh/mcp/picture`; the app reads them here.
import type { Vec2 } from '@trymesh/engine';
import { EDGE_COLOR, THREAD_COLOR } from '@trymesh/mcp/picture';

export { THREAD_POINTS, keptSegments, loopSegments, pushPolyline, threadLines, threadPieces, toWorld } from '@trymesh/mcp/picture';

export const COLOR = { edge: EDGE_COLOR, select: 0xf97316, hover: 0x0ea5e9, sketch: 0x1d4ed8, determined: 0x1c2430, implied: 0x7c3aed, idle: 0x5b7aa8, construction: 0xb45309, external: 0xa21caf, rubber: 0x64748b, plane: 0x8b9bb4, region: 0x2563eb, clash: 0xdc2626, cut: 0x7a8794, thread: THREAD_COLOR };

// The stretch of a line without ends through the origin of a plane, along `direction`, that lies
// in the part of the plane a view shows: `corners`, the corners of the view on the plane in order
// around it (a convex quadrilateral). Undefined when the line misses it.
export function stretchInView(corners: readonly Vec2[], direction: Vec2): [Vec2, Vec2] | undefined {
  const length = Math.hypot(direction[0], direction[1]);
  if (!(length > 0)) return undefined;
  const d: Vec2 = [direction[0] / length, direction[1] / length];
  const side = (p: Vec2): number => d[0] * p[1] - d[1] * p[0]; // the signed distance from the line
  let [from, to] = [Infinity, -Infinity];
  corners.forEach((p, i) => {
    const q = corners[(i + 1) % corners.length];
    const [sp, sq] = [side(p), side(q)];
    if ((sp > 0 && sq > 0) || (sp < 0 && sq < 0) || (sp === 0 && sq === 0)) return;
    const s = sp / (sp - sq);
    const along = d[0] * (p[0] + s * (q[0] - p[0])) + d[1] * (p[1] + s * (q[1] - p[1]));
    [from, to] = [Math.min(from, along), Math.max(to, along)];
  });
  return from < to ? [[from * d[0] + 0, from * d[1] + 0], [to * d[0] + 0, to * d[1] + 0]] : undefined; // + 0: no negative zero
}

// The square a plane is drawn as, in the coordinates of the plane.
export const planeSquare = (size: number): number[] => [-size / 2, -size / 2, size / 2, -size / 2, size / 2, size / 2, -size / 2, size / 2];

// Is a point of a plane inside a fill: inside its first loop and outside the others (its holes)?
// The loops are pairs of coordinates in the plane.
export function insideFill(at: Vec2, loops: ArrayLike<number>[]): boolean {
  const inside = (loop: ArrayLike<number>): boolean => {
    let odd = false;
    for (let i = 0, j = loop.length - 2; i < loop.length; j = i, i += 2) {
      const [ax, ay, bx, by] = [loop[i], loop[i + 1], loop[j], loop[j + 1]];
      if (ay > at[1] !== by > at[1] && at[0] < ax + ((at[1] - ay) / (by - ay)) * (bx - ax)) odd = !odd;
    }
    return odd;
  };
  return loops.length > 0 && inside(loops[0]) && !loops.slice(1).some(inside);
}
