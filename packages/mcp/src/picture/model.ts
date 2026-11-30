// The model of a picture (D43): what a picture of the model shows, as plain data, before anything
// draws it. The view of the app draws it through three.js (`Viewport.image`), the server through
// its own rasteriser (`raster.ts`); both take it from `pictureModel`, so the legend, the colours,
// the edges and the cut of a request are the same whoever draws them.
//
// This module has no dependency on Node or on a browser: the server and the app share it.
import type { Frame, Id, RigidTransform, Solid, ThreadResult, Vec2, Vec3 } from '@trymesh/engine';
import type { ImageRequest, RenderedImage, ViewCamera } from '../view-image';
import { keptSide, reachedBy } from './camera';
import { type Pose, placePoint, placedCorners, placedSegments, poseOf } from './pose';

// ---------------------------------------------------------------- the types of a picture

export interface LineSet {
  segments: ArrayLike<number>; // lines in world coordinates, 6 numbers per line
  color: number;
  width: number; // in pixels
  dashed?: boolean;
  onTop?: boolean; // draw over the bodies
  overFills?: boolean; // drawn after the fills, so that a fill in the plane of the line does not cover it
}
// A half-space that is cut away: what lies on the side the normal points to.
export interface HalfSpace {
  origin: Vec3;
  normal: Vec3;
}
// A region filled in a plane: the first loop is the outline, the others holes (pairs of
// coordinates in the x and y of the frame).
export interface Fill {
  frame: Frame;
  loops: ArrayLike<number>[];
  color: number;
  opacity: number;
  onTop?: boolean;
}
// The model of a picture (D43): bodies each in its colour, lines and fills, and the half-space
// that is cut away. Nothing of a user's view is in it: no labels, points or highlighted faces.
export interface PictureModel {
  bodies: { solid: Solid; color: number; transform?: RigidTransform }[]; // `transform`: the pose of the body (D49)
  lines: LineSet[];
  fills: Fill[];
  clip?: HalfSpace;
}
// The camera of a picture: a direction it looks from and what is up, fitted to the bodies of
// the picture or held at a point with a span (`detail`, D85); or the camera of the user as it
// stands. The camera of a request (`ViewCamera`), as a view is asked to draw with it.
export type PictureCamera = ViewCamera | 'current';
export interface Picture {
  base64: string; // PNG
  scale: number; // mm per pixel
}

// The background of a picture and of the view of the app.
export const BACKGROUND = 0xf2f4f7;
// The colour of an edge of a body (`COLOR.edge` of the app reads it).
export const EDGE_COLOR = 0x26303c;
// The colour of the helix of a cosmetic thread (`COLOR.thread` of the app reads it).
export const THREAD_COLOR = 0x0f766e;

// ---------------------------------------------------------------- lines in the world

export const toWorld = (frame: Frame, u: number, v: number): Vec3 => [
  frame.origin[0] + u * frame.x[0] + v * frame.y[0],
  frame.origin[1] + u * frame.x[1] + v * frame.y[1],
  frame.origin[2] + u * frame.x[2] + v * frame.y[2],
];

export function pushPolyline(out: number[], frame: Frame, points: Vec2[]): void {
  for (let i = 0; i + 1 < points.length; i++) out.push(...toWorld(frame, points[i][0], points[i][1]), ...toWorld(frame, points[i + 1][0], points[i + 1][1]));
}

// A closed loop (pairs of coordinates in the plane) as lines in the world.
export function loopSegments(frame: Frame, loop: number[]): number[] {
  const points: Vec2[] = [];
  for (let i = 0; i < loop.length; i += 2) points.push([loop[i], loop[i + 1]]);
  points.push(points[0]);
  const out: number[] = [];
  pushPolyline(out, frame, points);
  return out;
}

// The parts of segments (six numbers each) that a cut leaves: a segment in the half-space that is
// cut away goes, one that crosses its plane ends there. Without a cut the segments as given.
export function keptSegments(segments: ArrayLike<number>, clip: HalfSpace | undefined): ArrayLike<number> {
  if (!clip) return segments;
  const { origin, normal } = clip;
  const height = (i: number): number => (segments[i] - origin[0]) * normal[0] + (segments[i + 1] - origin[1]) * normal[1] + (segments[i + 2] - origin[2]) * normal[2];
  const out: number[] = [];
  for (let i = 0; i < segments.length; i += 6) {
    const [a, b] = [height(i), height(i + 3)];
    if (a >= 0 && b >= 0 && (a > 0 || b > 0)) continue; // cut away; one end may touch the plane
    const end = (k: number): number[] => [segments[k], segments[k + 1], segments[k + 2]];
    if (a <= 0 && b <= 0) {
      out.push(...end(i), ...end(i + 3));
      continue;
    }
    const t = a / (a - b); // where the segment meets the plane
    const meet = [0, 1, 2].map((k) => segments[i + k] + t * (segments[i + 3 + k] - segments[i + k]));
    out.push(...(a <= 0 ? [...end(i), ...meet] : [...meet, ...end(i + 3)]));
  }
  return out;
}

// The most points of the lines of one thread: fewer per turn when there are many turns.
export const THREAD_POINTS = 4000;
const THREAD_POINTS_PER_TURN = 48;
// The helix of a thread (D76) as segments (six numbers each): one line per start, on the wall and
// lifted a hair to the air side (into a bore, off a pin), from `from` to `to` along its axis. It
// follows the datum of the record: the middle of the crest passes `origin + s · axis` at the angle
// θ from `zero` (right-hand about `axis`) with `s = turn · lead · θ / 2π + k · pitch`.
export function threadLines(thread: Pick<ThreadResult, 'origin' | 'axis' | 'zero' | 'radius' | 'internal' | 'pitch' | 'starts' | 'hand' | 'from' | 'to'>): number[] {
  const { origin, axis, zero, pitch, starts } = thread;
  const turn = thread.hand === 'left' ? -1 : 1;
  const lead = pitch * starts;
  const radius = thread.radius * (thread.internal ? 0.99 : 1.01);
  const side: Vec3 = [axis[1] * zero[2] - axis[2] * zero[1], axis[2] * zero[0] - axis[0] * zero[2], axis[0] * zero[1] - axis[1] * zero[0]];
  const length = Math.max(0, thread.to - thread.from);
  const turns = length / lead;
  const perTurn = Math.max(8, Math.min(THREAD_POINTS_PER_TURN, Math.floor(THREAD_POINTS / Math.max(1, starts * turns))));
  const steps = Math.max(1, Math.ceil(turns * perTurn));
  const out: number[] = [];
  for (let k = 0; k < starts; k++) {
    let last: Vec3 | undefined;
    for (let i = 0; i <= steps; i++) {
      const s = thread.from + (length * i) / steps;
      const theta = (2 * Math.PI * (s - k * pitch)) / (turn * lead);
      const [c, n] = [Math.cos(theta), Math.sin(theta)];
      const point: Vec3 = [0, 1, 2].map((j) => origin[j] + s * axis[j] + radius * (c * zero[j] + n * side[j])) as Vec3;
      if (last) out.push(...last, ...point);
      last = point;
    }
  }
  return out;
}

// The lines of a thread per body it lies on: on each, the span of the thread cut to the stretch
// that body has of the wall (`walls`), so that the parts of a thread on two bodies (the halves of
// a split, two links of a mechanism) are drawn each where its body stands.
export function threadPieces(thread: Pick<ThreadResult, 'origin' | 'axis' | 'zero' | 'radius' | 'internal' | 'pitch' | 'starts' | 'hand' | 'from' | 'to' | 'bodies' | 'walls'>): { body: string; segments: number[] }[] {
  return thread.bodies.flatMap((body, i) => {
    const wall = thread.walls[i];
    const [from, to] = [Math.max(thread.from, wall.from), Math.min(thread.to, wall.to)];
    return to > from ? [{ body, segments: threadLines({ ...thread, from, to }) }] : [];
  });
}

// ---------------------------------------------------------------- the model of a request

// The colours of bodies, in the order of the bodies of the state; after the last the first
// again. None is dark, so that the dark edges show on all of them, and each has a name, so that
// an answer can say which body is which to a reader who sees "the orange part".
export const PALETTE: readonly { color: number; name: string }[] = [
  { color: 0x4e79a7, name: 'blue' },
  { color: 0xf28e2b, name: 'orange' },
  { color: 0xe15759, name: 'red' },
  { color: 0x76b7b2, name: 'teal' },
  { color: 0x59a14f, name: 'green' },
  { color: 0xedc948, name: 'yellow' },
  { color: 0xb07aa1, name: 'purple' },
  { color: 0xff9da7, name: 'pink' },
  { color: 0x9c755f, name: 'brown' },
  { color: 0xbab0ac, name: 'grey' },
];
// The cut of a body is its colour this much darker (D85; 0.7 in D82): under the darkest a face
// is drawn (`LOWEST_SHADE`) by 0.15, as D82's 0.7 was under its one floor of 0.88 by 0.18, so
// that no face of a body of the palette has the colour of its cut (a test holds every entry to
// it). A very dark colour of a model can still have a face near its cut, as under D82: black is
// its own cut. The app's picture fills a cut with it too.
export const CUT_SHADE = 0.6;
const shaded = (color: number): number => (Math.round(((color >> 16) & 255) * CUT_SHADE) << 16) | (Math.round(((color >> 8) & 255) * CUT_SHADE) << 8) | Math.round((color & 255) * CUT_SHADE);
const hex = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;
// The name of a colour of the model (D73): by its hue, saturation and lightness, so that colours
// a reader tells apart get names that differ. The nearest colour of the palette by RGB, as before,
// named teal (#1abc9c) and slate (#34495e) both "blue". Every colour of the palette gets its own
// name (a test guards it), so the palette and the colours of the model share one vocabulary:
// - black, dark grey, grey, light grey and white for colours with next to no hue (saturation
//   under 0.15, or the spread of the channels under 0.08 of the range), by lightness 0.2, 0.35,
//   0.75 and 0.9 (review: a dark grey housing and a light grey cover were one "grey");
// - the hue bands red, orange, yellow, green, teal, blue and purple; brown is orange that is dull
//   (saturation under 0.45) or dark (lightness under 0.35), and pink red that is light;
// - "dark " before a hue below lightness 0.3, "light " above 0.75.
const HUES: readonly [below: number, name: string][] = [[15, 'red'], [45, 'orange'], [70, 'yellow'], [160, 'green'], [190, 'teal'], [255, 'blue'], [330, 'purple'], [360, 'red']];
export function colorName(color: number): string {
  const [r, g, b] = [(color >> 16) & 255, (color >> 8) & 255, color & 255].map((value) => value / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const spread = max - min;
  const lightness = (max + min) / 2;
  const saturation = spread === 0 ? 0 : spread / (1 - Math.abs(2 * lightness - 1));
  if (saturation < 0.15 || spread < 0.08) return lightness < 0.2 ? 'black' : lightness < 0.35 ? 'dark grey' : lightness > 0.9 ? 'white' : lightness > 0.75 ? 'light grey' : 'grey';
  const hue = (max === r ? ((g - b) / spread + 6) % 6 : max === g ? (b - r) / spread + 2 : (r - g) / spread + 4) * 60;
  const name = (HUES.find(([below]) => hue < below) ?? HUES[0])[1];
  if (name === 'orange' && (saturation < 0.45 || lightness < 0.35)) return 'brown';
  if (name === 'red' && lightness > 0.7) return 'pink';
  return lightness < 0.3 ? `dark ${name}` : lightness > 0.75 ? `light ${name}` : name;
}

// ---------------------------------------------------------------- the shade of a face (D85)

// A face of a body in the server's picture is its colour times
// `floor + (1 − floor) · max(0, n · light)`, each byte rounded, with the floor of the colour of
// its body (`shadeFloor`). The view of the app shades by its own material and does not read it.
// The darkest a face is drawn at all, as a factor of its colour: low enough that the pocket of a
// bowl reads darker than the wall under it (D82's one floor of 0.88 drew a bowl as a disc).
export const LOWEST_SHADE = 0.75;
// The floor no colour goes above: D82's one floor, so that no picture is flatter than D82 drew it.
// `raster.ts` exports it on as `SHADE_FLOOR`.
export const HIGHEST_FLOOR = 0.88;
// How near the colour of a line (an edge, the outline of a cut, the helix of a cosmetic thread)
// a face may come: the largest difference of a byte, of 255. Nearer, the lines on a dark body sink
// into its faces turned from the light.
export const LINE_APART = 16;

const channels = (color: number): [number, number, number] => [(color >> 16) & 255, (color >> 8) & 255, color & 255];
const timesOf = (color: number, factor: number): number => {
  const [r, g, b] = channels(color);
  return (Math.round(r * factor) << 16) | (Math.round(g * factor) << 8) | Math.round(b * factor);
};
const apart = (a: number, b: number): number => {
  const [x, y] = [channels(a), channels(b)];
  return Math.max(Math.abs(x[0] - y[0]), Math.abs(x[1] - y[1]), Math.abs(x[2] - y[2]));
};

// The floor of the shade of a colour: the lowest hundredth, not under `LOWEST_SHADE` and not above
// `HIGHEST_FLOOR`, from which, at every factor up to 1, the colour keeps its own name
// (`colorName`) and stays `LINE_APART` or more from `EDGE_COLOR` and from `THREAD_COLOR`.
// - It reads the colour alone, so a body has one shade in every picture, whatever else is drawn.
// - "Every factor" is every colour the factors give: a byte c changes at the factors (k + 0.5) / c,
//   and between two such factors the colour is one. So the stretches between them are walked
//   from 1 down, not a scan by steps, which passes colours named otherwise in a stretch a few
//   ten-thousandths wide (#00b6d9, teal, is blue about 0.7168). The colour at each such factor and
//   at the double just below it is asked too, as the rasteriser rounds it: where two bytes change
//   at one factor, one can round up and the other down there, a colour of neither stretch
//   (#4b18e1, purple, is blue at exactly 0.82; #21e6a5 is green at 0.9848484848484848).
// - The hundredth found is then asked as the rasteriser computes it (`Math.round(c · floor)`): it
//   is the factor of every face turned from the light, and a hundredth on a change of a byte is
//   rounded in a double (75 · 0.82 is 61.49999999999999). Where it fails, the next one is taken
//   (#4b24bd, purple, is drawn from 0.83: at 0.82 it is blue).
// - A colour that loses its name or comes near a line above 0.88 (a light grey, a pink, a navy)
//   is drawn from 0.88, as D82 draws it.
export function shadeFloor(color: number): number {
  const own = colorName(color);
  const fits = (shade: number): boolean => colorName(shade) === own && apart(shade, EDGE_COLOR) >= LINE_APART && apart(shade, THREAD_COLOR) >= LINE_APART;
  const changes = new Set<number>();
  for (const byte of channels(color)) {
    for (let k = 0; k < byte; k++) {
      const at = (k + 0.5) / byte;
      if (at > LOWEST_SHADE && at < 1) changes.add(at);
    }
  }
  const ends = [1, ...[...changes].sort((a, b) => b - a), LOWEST_SHADE];
  // From 1 down: each change of a byte and the double below it, then the stretch under it. At the
  // first colour that does not fit, the floor has to lie above that factor, or for a stretch at
  // its upper end, whose own colour was asked before it.
  const highest = Math.round(HIGHEST_FLOOR * 100);
  let hundredths = Math.round(LOWEST_SHADE * 100);
  const above = (factor: number, strictly: boolean): number => {
    let n = Math.ceil(factor * 100 - 1e-9);
    while (strictly ? n / 100 <= factor : n / 100 < factor) n++;
    return n;
  };
  walk: for (let i = 0; i + 1 < ends.length; i++) {
    if (i > 0) {
      for (const factor of [ends[i], below(ends[i])]) {
        if (!fits(timesOf(color, factor))) {
          hundredths = Math.max(hundredths, above(factor, true));
          break walk;
        }
      }
    }
    if (!fits(timesOf(color, (ends[i] + ends[i + 1]) / 2))) {
      hundredths = Math.max(hundredths, above(ends[i], false));
      break;
    }
  }
  while (hundredths < highest && !fits(timesOf(color, hundredths / 100))) hundredths++;
  return Math.min(hundredths, highest) / 100;
}
// The largest double under a positive number.
const bits = new Float64Array(1);
const word = new BigInt64Array(bits.buffer);
function below(value: number): number {
  bits[0] = value;
  word[0] -= 1n;
  return bits[0];
}

// What a request draws: the bodies asked for (all without `bodies`) in the order of the state,
// their edges, and the cut: the bodies and their edges clipped, the regions filled and outlined.
// - A body keeps its colour whatever else is drawn: the colour goes by its place in the state.
// - A body the cut leaves nothing of (no vertex of its mesh on the side kept, C12; the box decides
//   alone where it lies whole on one side) is not drawn and is listed in `cutAway`, so that an
//   answer does not name a colour nobody can see.
// - A body is drawn where `pose` puts it (D49), with its edges and its box: by default the pose of
//   the mechanism of the state, as the view draws it in the model mode. The cut of a section is in
//   the pose already (the query answers there).
// - With a detail (D85) the model is that of the whole request: nothing is left out for the
//   frame, so the size of the model, by which the rasteriser's tolerances go, and the bodies the
//   camera is placed by stay those of the fitted view. Only what the answer lists goes by the
//   frame: `bodies` and `cutAway` name the bodies of the request whose box it reaches
//   (`reachedBy`), and `sharedWith` only bodies listed. A body is reached by its box or by the
//   helix of a cosmetic thread drawn on it, which lies outside the box of a pin's mesh.
export function pictureModel(request: ImageRequest, pose: Pose = poseOf(request.state.evaluation.mechanism)): { model: PictureModel; bodies: RenderedImage['bodies']; cutAway: Id[] } {
  const all = Object.keys(request.state.evaluation.bodies);
  const wanted = request.bodies ? new Set(request.bodies) : undefined;
  const asked = wanted ? all.filter((id) => wanted.has(id)) : all;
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
  // the colour of each body once, by its place in the state (X29: a search of the list at every
  // comparison of the legend made it grow with the cube of the count of bodies)
  const place = new Map(all.map((id, i) => [id, i]));
  const colors = new Map<Id, { color: number; name: string }>();
  const colorOf = (id: Id): { color: number; name: string } => {
    let entry = colors.get(id);
    if (!entry) {
      const stated = own(id);
      const color = stated === undefined ? undefined : Number.parseInt(stated.slice(1), 16);
      entry = color === undefined ? palette[(place.get(id) ?? 0) % palette.length] : { color, name: colorName(color) };
      colors.set(id, entry);
    }
    return entry;
  };
  const clip = request.cut ? { origin: request.cut.frame.origin, normal: request.cut.frame.normal } : undefined;
  const kept = clip ? keptSide(clip) : undefined;
  // Whether the cut leaves nothing of a body (C12). The box answers where it is certain: every
  // corner on the side cut away (heights along the normal, the corners of the box as modelled
  // moved to the pose), or none. Where the plane passes through the box, the vertices of the
  // mesh in the pose decide, by the side the rasteriser reads (`keptSide`): a body with no vertex
  // strictly on the kept side is gone. So a body that only touches the plane from the side cut
  // away is gone, as by its box: the section, taken just below the plane, has no region of it.
  const gone = (id: Id): boolean => {
    if (!clip || !kept) return false;
    const body = request.state.evaluation.bodies[id];
    const { transform } = pose(id);
    const heights = placedCorners(body.bounds, transform).map((corner) => [0, 1, 2].reduce((sum, axis) => sum + clip.normal[axis] * (corner[axis] - clip.origin[axis]), 0));
    if (Math.min(...heights) >= 0) return true;
    if (Math.max(...heights) < 0) return false;
    const { positions } = body.solid;
    // a mesh without vertices says nothing of where the body is: its box decides, as before C12
    if (positions.length === 0) return false;
    const [a, b, c] = kept.normal;
    for (let i = 0; i < positions.length; i += 3) {
      const [x, y, z] = transform ? placePoint(transform, positions[i], positions[i + 1], positions[i + 2]) : [positions[i], positions[i + 1], positions[i + 2]];
      if (a * x + b * y + c * z + kept.constant > 0) return false;
    }
    return true;
  };
  const cutAway = asked.filter(gone);
  const removed = new Set(cutAway);
  const drawn = asked.filter((id) => !removed.has(id));
  const shown = new Set(drawn);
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
      if (!shown.has(piece.body)) continue;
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
  // are both red to whoever reads the legend. The bodies listed are grouped by that name once, in
  // their order (X29: walking them all for each body did not scale)
  const byName = new Map<string, Id[]>();
  for (const id of listed) {
    const { name } = colorOf(id);
    const group = byName.get(name);
    if (group) group.push(id);
    else byName.set(name, [id]);
  }
  return {
    model,
    bodies: listed.map((id) => {
      const { color, name } = colorOf(id);
      const sharing = (byName.get(name) ?? []).filter((other) => other !== id);
      return {
        body: id,
        color: hex(color),
        colorName: name,
        ...(cut.has(id) ? { cutColor: hex(shaded(color)) } : {}),
        ...(request.colors === 'model' ? { colorFrom: own(id) === undefined ? ('palette' as const) : ('model' as const) } : {}),
        ...(sharing.length ? { sharedWith: sharing } : {}),
      };
    }),
    cutAway: cutAway.filter(inFrame),
  };
}
