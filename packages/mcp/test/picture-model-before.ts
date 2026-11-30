// `pictureModel` as it was before the reviews of 2026-11-30 (commit 1d0423d), kept word for word
// but for its name and imports, for the differential test of X29 in `review.test.ts`: the legend
// computed once a body must give the answers this one gave, member for member and in order. Its
// `gone` decides by the box alone (before C12), so the test draws only bodies whose box the mesh
// fills to its corners. Not a module of the package: nothing but that test reads it.
import type { Id } from '@trymesh/engine';
import { CUT_SHADE, EDGE_COLOR, PALETTE, type PictureModel, THREAD_COLOR, colorName, keptSegments, loopSegments, reachedBy, threadPieces } from '../src/picture';
import { type Pose, placedCorners, placedSegments, poseOf } from '../src/picture/pose';
import type { ImageRequest, RenderedImage } from '../src/view-image';

const shaded = (color: number): number => (Math.round(((color >> 16) & 255) * CUT_SHADE) << 16) | (Math.round(((color >> 8) & 255) * CUT_SHADE) << 8) | Math.round((color & 255) * CUT_SHADE);
const hex = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;

export function pictureModelBefore(request: ImageRequest, pose: Pose = poseOf(request.state.evaluation.mechanism)): { model: PictureModel; bodies: RenderedImage['bodies']; cutAway: Id[] } {
  const all = Object.keys(request.state.evaluation.bodies);
  const asked = request.bodies ? all.filter((id) => request.bodies?.includes(id)) : all;
  // the palette by the place in the state; with the colours of the model the colour of the body
  // properties first (D73), and for a body without one the palette without the colours a body of
  // the state has of its own by name, so that a palette body does not look like a coloured one
  const own = (id: Id): string | undefined => (request.colors === 'model' ? request.state.evaluation.bodyProperties?.[id]?.color : undefined);
  const owned = new Set(all.flatMap((id) => {
    const stated = own(id);
    return stated === undefined ? [] : [colorName(Number.parseInt(stated.slice(1), 16))];
  }));
  const free = PALETTE.filter((entry) => !owned.has(entry.name));
  const palette = free.length ? free : PALETTE;
  const colorOf = (id: Id): { color: number; name: string } => {
    const stated = own(id);
    if (stated === undefined) return palette[Math.max(0, all.indexOf(id)) % palette.length];
    const color = Number.parseInt(stated.slice(1), 16);
    return { color, name: colorName(color) };
  };
  const clip = request.cut ? { origin: request.cut.frame.origin, normal: request.cut.frame.normal } : undefined;
  // the lowest corner of the box of a body above the plane of the cut, along its normal (the
  // corners of the box as modelled, moved to the pose)
  const gone = (id: Id): boolean => {
    if (!clip) return false;
    const corners = placedCorners(request.state.evaluation.bodies[id].bounds, pose(id).transform);
    const lowest = Math.min(...corners.map((corner) => [0, 1, 2].reduce((sum, axis) => sum + clip.normal[axis] * (corner[axis] - clip.origin[axis]), 0)));
    return lowest >= 0;
  };
  const cutAway = asked.filter(gone);
  const drawn = asked.filter((id) => !cutAway.includes(id));
  const edges: number[] = [];
  for (const id of drawn) {
    for (const edge of request.state.evaluation.bodies[id].edges) {
      if (edge.kind === 'coplanar') continue;
      const segments = placedSegments(edge.segments, pose(id).transform);
      for (let i = 0; i < segments.length; i++) edges.push(segments[i]);
    }
  }
  // the helix of every cosmetic thread on each body drawn (D76), in its pose and over the stretch
  // it has, so that a picture shows which holes are threaded
  const helices: number[] = [];
  const helixOf = new Map<Id, number[]>(); // per body, for what the frame of a detail reaches
  for (const thread of request.state.evaluation.threads ?? []) {
    if (thread.modelled) continue;
    for (const piece of threadPieces(thread)) {
      if (!drawn.includes(piece.body)) continue;
      const segments = placedSegments(piece.segments, pose(piece.body).transform);
      const own = helixOf.get(piece.body) ?? [];
      for (let i = 0; i < segments.length; i++) {
        helices.push(segments[i]);
        own.push(segments[i]);
      }
      helixOf.set(piece.body, own);
    }
  }
  const regions = request.cut?.regions ?? [];
  const frame = request.cut?.frame;
  const model: PictureModel = {
    bodies: drawn.map((id) => {
      const { transform } = pose(id);
      return { solid: request.state.evaluation.bodies[id].solid, color: colorOf(id).color, ...(transform ? { transform } : {}) };
    }),
    lines: [
      { segments: keptSegments(edges, clip), color: EDGE_COLOR, width: 1.5 },
      ...(helices.length ? [{ segments: keptSegments(helices, clip), color: THREAD_COLOR, width: 1 }] : []),
      ...(frame ? [{ segments: regions.flatMap((region) => region.loops.flatMap((loop) => loopSegments(frame, loop))), color: EDGE_COLOR, width: 1.5, overFills: true }] : []),
    ],
    fills: frame ? regions.map((region) => ({ frame, loops: region.loops, color: shaded(colorOf(region.body).color), opacity: 1 })) : [],
    ...(clip ? { clip } : {}),
  };
  const cut = new Set(regions.map((region) => region.body));
  // What the frame of a detail reaches; every body without one. A body is tested by the corners
  // of its box and the points of the helices drawn on it, as the picture holds them (in the pose,
  // what the cut leaves): a helix is drawn a hundredth of the radius off the nominal wall, and the
  // mesh can fall short of that wall by the chord tolerance where its polygon has no vertex, so no
  // growth of the box covers it.
  const camera = request.camera;
  const inFrame = (id: Id): boolean => {
    if (camera === 'current' || !camera.detail) return true;
    const points = placedCorners(request.state.evaluation.bodies[id].bounds, pose(id).transform);
    const helix = keptSegments(helixOf.get(id) ?? [], clip);
    for (let i = 0; i + 2 < helix.length; i += 3) points.push([helix[i], helix[i + 1], helix[i + 2]]);
    return reachedBy(camera, request.width, request.height, points);
  };
  const listed = drawn.filter(inFrame);
  // bodies drawn in one colour cannot be told apart in the picture: the legend says so (D73,
  // review). One colour by name, as the palette leaves out colours by name: #ff0000 and #fe0101
  // are both red to whoever reads the legend
  const sharing = (id: Id): Id[] => listed.filter((other) => other !== id && colorOf(other).name === colorOf(id).name);
  return {
    model,
    bodies: listed.map((id) => ({
      body: id,
      color: hex(colorOf(id).color),
      colorName: colorOf(id).name,
      ...(cut.has(id) ? { cutColor: hex(shaded(colorOf(id).color)) } : {}),
      ...(request.colors === 'model' ? { colorFrom: own(id) === undefined ? ('palette' as const) : ('model' as const) } : {}),
      ...(sharing(id).length ? { sharedWith: sharing(id) } : {}),
    })),
    cutAway: cutAway.filter(inFrame),
  };
}
