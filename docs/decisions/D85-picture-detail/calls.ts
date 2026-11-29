// D85 written out as calls: the proposed scenario 20 through the operation `view_image` on
// a host without an app, from the model to every assertion; the camera of a detail; the floor of
// the shade. Only type-checked (`npx tsc -p docs/decisions/D85-picture-detail/tsconfig.json`).
// A step that cannot be written here is a hole in the contract. Lines marked `@ts-expect-error`
// are calls that must not compile. The numbers in the comments were measured in the spike
// (spike.md, M to R) on pictures drawn by a copy of the rasteriser of D82.

import type { ArgsOf, Command, Engine, Id, Vec3 } from '../../../packages/engine/src/index';
import type { ToolAnswer, ToolOutcome } from '../../../packages/mcp/src/tools';
import { type FittedCamera, type PictureModel, colorName, fittedCamera, placedCorners } from '../../../packages/mcp/src/picture/index';
import { VIEWS } from '../../../packages/mcp/src/view-image';
import { aTurn, chamfer, rod, rodSide, thread, top } from '../../../packages/scenarios/test/thread-kit';
import type { ViewCameraAfter, ViewImageAbout } from './contract';
import { CUT_SHADE, HIGHEST_FLOOR, LINE_APART, LOWEST_SHADE, SMALLEST_SPAN, VIEW_IMAGE_ARGS_AFTER, cameraOf, detailAllowance, reachedBy, shadeFloor } from './contract';

declare function fail(message: string): never;
// `run` of packages/scenarios/test/kit.ts: the commands executed, the last state returned
declare function run(engine: Engine, ...commands: Command[]): ReturnType<Engine['getState']>;
// `callHostOperation` of host.ts on the host of a server without an app: `{ engine, view: serverView({ deflater }) }` (D82)
declare function callOperation(name: 'view_image', args: unknown): Promise<ToolOutcome>;
// The reader of the test: a PNG of the operation read back into its pixels with Node's
// `inflateSync` (rows without a filter, as `pngOf` writes them; `decode` of the spike is one).
declare function decode(base64: string): { width: number; height: number; rgb: Uint8Array };

// ---------------------------------------------------------------- a. scenario 20: a bowl and its lid seen without the app

// The bowl and its screw-on lid of packages/scenarios/test/thread-bowl.test.ts, the lid seated:
// a bowl 80 across and 40 high with its wall threaded 12 down from the rim behind a lead-in
// chamfer, and a cap whose thread has the phase that seats it.
// The scenario is of one size and one mesh: every picture 800 by 600 (the default of the
// operation), the document at its default chord tolerance (0.01 mm). The pixels in its
// assertions are of that size; they were also measured at 400 by 300, 640 by 480 and 1600 by
// 1200 and at chord tolerances of 0.05 and 0.002 (review, round 2), which is what the margins
// below are set by. The test builds two modelled threads and draws ten pictures: it gets the
// 120 s the tests of thread-bowl.test.ts get, and starts with a turn of the event loop as they do.
export const TIMEOUT = 120_000;
const PITCH = 3;
const LEAD = 6;
const DEPTH = (5 * PITCH) / 16; // of the thread 80 x 3 with flanks at 90°
const CLEARANCE = 0.3;
const common = { diameter: 80, pitch: PITCH, flankAngle: 'deg(90)', starts: 2, hand: 'right', direction: 'backward', modelled: true } as const;
export function theModel(engine: Engine): void {
  run(engine, rod('bowl', 0, 0, 40, 0, 40), rod('pocket', 0, 0, 37, 3, 40, 'cut', 'bowl'), rod('lid', 0, 0, 44, 30, 43), rod('socket', 0, 0, 40 - DEPTH + CLEARANCE, 30, 40, 'cut', 'lid'), chamfer('leadIn', 'bowl', [{ a: top('bowl'), b: rodSide('bowl') }], 1));
  const state = run(engine, thread('bowlThread', { body: 'bowl', faces: [rodSide('bowl')], ...common, length: 12 }));
  const bowlStart = (state.evaluation.threads ?? []).filter((entry) => entry.feature === 'bowlThread')[0].origin[2];
  run(engine, thread('lidThread', { body: 'lid', faces: [rodSide('socket')], ...common, clearance: CLEARANCE, phase: (-2 * Math.PI * (40 - bowlStart)) / LEAD }));
}

type Call = ArgsOf<typeof VIEW_IMAGE_ARGS_AFTER> & { at?: string; after?: Command };
const XZ = { kind: 'base', plane: 'XZ' } as const;
const XY = { kind: 'base', plane: 'XY' } as const;
// - the bowl alone: is it hollow, is the thread on its wall?
export const bowlAlone: Call = { bodies: ['bowl'] };
// - cut through the axis, seen from the front: the walls, the pocket, the two threads
export const cut: Call = { view: 'front', section: { plane: XZ } };
// - the threads of the two where they meet, 16 mm across the picture: do they seat?
export const threads: Call = { view: 'front', section: { plane: XZ }, detail: { at: [-40, 0, 35], span: 16 } };
// - the same with the thread of the lid at its default phase, without writing the change: they collide
export const wrongPhase: Call = { ...threads, after: { type: 'updateFeature', id: 'lidThread', patch: { phase: 0 } } };
// - the threaded wall of the bowl against the background, 24 mm across
export const wall: Call = { bodies: ['bowl'], view: 'front', detail: { at: [-40, 0, 30], span: 24 } };
// - the same wall aimed at from behind the bowl: the same line of sight, so the same picture
export const wallFromBehind: Call = { bodies: ['bowl'], view: 'front', detail: { at: [-40, 300, 30], span: 24 } };
// - a point off the model: a picture of the background, and no body listed
export const offTheModel: Call = { detail: { at: [500, 0, 0], span: 10 } };
// - the rim of the bowl with everything above z = 2 cut away: a picture of the background too,
//   but the box of the bowl is in the frame and the lid that was there is cut away whole
export const cutAwayThere: Call = { view: 'front', section: { plane: XY, offset: 2 }, detail: { at: [-40, 0, 38], span: 10 } };
// - closer than the description of the argument allows
export const tooClose: Call = { detail: { at: [-40, 0, 35], span: SMALLEST_SPAN / 2 } };
// - at the smallest span: this model (its largest coordinate is 44 mm, the precision of its
//   coordinates 0.000044 mm) is not under its precision there, at 0.000125 mm a pixel. A body
//   whose largest coordinate is 200 mm is (a box from the origin to 200 mm, not one of 200 mm
//   about the origin); the flag is tested on such a one in view-image.test.ts.
export const closest: Call = { detail: { at: [-40, 0, 35], span: SMALLEST_SPAN } };
// - a detail of the user's own camera is not a thing
export const ofTheUser: Call = { view: 'current', detail: { at: [0, 0, 0], span: 10 } };
// @ts-expect-error a detail is a point and a span
export const half: Call = { detail: { at: [0, 0, 0] } };
// @ts-expect-error the point is three numbers of the model, not a face
export const byFace: Call = { detail: { at: { kind: 'face', body: 'bowl' }, span: 10 } };

interface Seen {
  about: ViewImageAbout;
  width: number;
  height: number;
  rgb: Uint8Array;
}
export async function picture(args: Call): Promise<Seen> {
  const outcome = await callOperation('view_image', args);
  if (!outcome.ok) return fail(outcome.error);
  const answer = outcome.result as unknown as Extract<ToolAnswer, { kind: 'image' }>;
  return { about: answer.about as unknown as ViewImageAbout, ...decode(answer.base64) };
}
const colorAt = (seen: Seen, x: number, y: number): number => (seen.rgb[3 * (y * seen.width + x)] << 16) | (seen.rgb[3 * (y * seen.width + x) + 1] << 8) | seen.rgb[3 * (y * seen.width + x) + 2];
const parse = (hex: string): number => Number.parseInt(hex.slice(1), 16);
const bytes = (color: number): [number, number, number] => [(color >> 16) & 255, (color >> 8) & 255, color & 255];
const times = (color: number, factor: number): number => (Math.round(bytes(color)[0] * factor) << 16) | (Math.round(bytes(color)[1] * factor) << 8) | Math.round(bytes(color)[2] * factor);
const apart = (a: number, b: number): number => Math.max(...bytes(a).map((value, k) => Math.abs(value - bytes(b)[k])));
const cutColorOf = (seen: Seen, body: Id): number => parse(seen.about.bodies.find((entry) => entry.body === body)?.cutColor ?? fail(`${body} is not cut`));
const count = (seen: Seen, color: number): number => {
  let pixels = 0;
  for (let y = 0; y < seen.height; y++) for (let x = 0; x < seen.width; x++) if (colorAt(seen, x, y) === color) pixels++;
  return pixels;
};
const BACKGROUND = 0xf2f4f7;
const EDGE_COLOR = 0x26303c;
const THREAD_COLOR = 0x0f766e; // of the helix of a cosmetic thread (`model.ts`)
// The factor a pixel is a shade of a colour by: its three bytes are those of the colour times
// one factor, as the rasteriser rounds them. Undefined for a pixel that is none: the background,
// a line, a blend at a rim.
const shadeOf = (pixel: number, color: number): number | undefined => {
  // each byte of the pixel allows a stretch of factors; a shade is where the three stretches meet
  const low = Math.max(...bytes(pixel).map((value, k) => (value - 0.5) / bytes(color)[k]));
  const high = Math.min(...bytes(pixel).map((value, k) => (value + 0.5) / bytes(color)[k]));
  return low < high && times(color, (low + high) / 2) === pixel ? (low + high) / 2 : undefined;
};

export async function scenario20(engine: Engine): Promise<void> {
  await aTurn();
  theModel(engine);

  // ---- 1. the cut from the front: the area of each cut by its pixels against the query `section`
  // A pixel has the colour of a cut where all four of its samples are the fill. The outline of
  // the cut is a line three samples (a pixel and a half) wide over its rim, half of it inside the
  // fill, and the pixels it shares with the fill are blends: a strip one pixel wide along the
  // outline is lost, within a half. (Measured: 0.87 to 1.02 pixels on the bowl and the lid at
  // 800 × 600 and at 1600 × 1200, and 0.84 to 1.12 over four sizes and three chord tolerances;
  // the area alone is 4 to 9 % short, which is why the tolerance is the outline's and not
  // a percentage.)
  const whole = await picture(cut);
  if (whole.about.drawnBy !== 'server') fail('no app is connected: the server draws');
  const section = engine.query('section', { plane: XZ, outline: 'polylines' });
  if (!section.ok) return fail(section.error.message);
  for (const body of section.result.bodies) {
    const loops = (body.regions ?? fail('the outline fits the budget')).flatMap((region) => [region.outer, ...region.holes]);
    const outline = loops.reduce((sum, loop) => {
      const points = loop.points ?? fail('polylines were asked for');
      return sum + points.reduce((length, point, i) => length + Math.hypot(points[(i + 1) % points.length][0] - point[0], points[(i + 1) % points.length][1] - point[1]), 0);
    }, 0);
    const seen = count(whole, cutColorOf(whole, body.body)) * whole.about.scale ** 2;
    const strip = (body.area - seen) / (outline * whole.about.scale); // in pixels
    if (!(strip > 0.5 && strip < 1.5)) fail(`${body.body}: the cut is ${seen} mm² in the picture and ${body.area} mm² by the section, ${strip} pixels of its outline apart`);
  }
  // no face is drawn in the colour of a cut: the same picture without its section has no pixel
  // in either colour (measured: none, at 0.6 of the colour and at 0.7)
  const uncut = await picture({ view: 'front' });
  for (const entry of whole.about.bodies) if (entry.cutColor && count(uncut, parse(entry.cutColor)) > 0) fail(`a face of the picture has the colour of the cut of ${entry.body}`);

  // ---- 2. the threads 16 mm across: seated they keep apart, at the default phase they do not
  // Along a row of the picture, the fewest pixels between a pixel of the cut of the bowl and one
  // of the cut of the lid. Seated, the clearance of the lid's thread lies between them: 0.3 mm
  // is 15 pixels (measured: 17, with the two outlines), and the test asks for two thirds of it,
  // 10 (the coarsest mesh measured, a chord tolerance of 0.05, eats a sixth of the clearance).
  // Colliding, one outline at most: 4 pixels or fewer (measured: 2, in 179 rows). The oracle
  // beside the picture is the query `interference`: no pair, and a pair.
  const between = (seen: Seen): { least: number; rows: number } => {
    const [bowl, lid] = [cutColorOf(seen, 'bowl'), cutColorOf(seen, 'lid')];
    let [least, rows] = [Infinity, 0];
    for (let y = 0; y < seen.height; y++) {
      let [lastBowl, lastLid, here] = [-1, -1, Infinity];
      for (let x = 0; x < seen.width; x++) {
        const color = colorAt(seen, x, y);
        if (color === bowl) {
          lastBowl = x;
          if (lastLid >= 0) here = Math.min(here, x - lastLid - 1);
        } else if (color === lid) {
          lastLid = x;
          if (lastBowl >= 0) here = Math.min(here, x - lastBowl - 1);
        }
      }
      least = Math.min(least, here);
      if (here <= 4) rows++;
    }
    return { least, rows };
  };
  const close = await picture(threads);
  // the answer rounds a scale to six digits, and so does the test
  if (close.about.detail?.span !== 16 || close.about.scale !== Number((16 / close.about.width).toPrecision(6))) fail('the scale of a detail is its span over the width, to the six digits of an answer');
  if (close.about.bodies.map((entry) => entry.body).join() !== 'bowl,lid' || close.about.section?.cut.join() !== 'bowl,lid' || close.about.section.cutAway.length) fail('both bodies are in the frame and cut');
  const interference = (after?: Command): number => {
    const previewed = after ? engine.preview(after) : undefined;
    if (previewed && !previewed.ok) return fail(previewed.error.message);
    const answer = engine.query('interference', { bodies: ['bowl', 'lid'] }, previewed ? { state: previewed.state } : {});
    return answer.ok ? answer.result.pairs.length : fail(answer.error.message);
  };
  if (interference() !== 0 || between(close).least < ((2 / 3) * CLEARANCE) / close.about.scale) fail('seated, the two cuts keep the clearance apart');
  const colliding = await picture(wrongPhase);
  if (interference(wrongPhase.after) !== 1 || between(colliding).rows < 50) fail('at the default phase the cut of one runs into the cut of the other');

  // ---- 3. the threaded wall of the bowl against the background, 24 mm across (0.03 mm a pixel)
  // The first pixel of a row that is not background. Over three whole pitches of the thread
  // (z from 29 to 38: a window of whole pitches crosses the middle of the profile outwards once
  // a pitch wherever it starts, where 3.17 pitches would count 3 or 4 by the phase; measured 3,
  // also in three other windows) it goes
  // in and out by the depth of the thread (0.94 mm; measured 32 pixels, 0.96 mm); on the plain
  // wall below (z from 22 to 26) it is one column.
  const side = await picture(wall);
  const first = (seen: Seen, y: number): number => {
    let x = 0;
    while (x < seen.width && colorAt(seen, x, y) === BACKGROUND) x++;
    return x;
  };
  const rowsOf = (seen: Seen, from: number, to: number): number[] => {
    const rows: number[] = [];
    for (let y = 0; y < seen.height; y++) {
      const z = 30 + (seen.height / 2 - y - 0.5) * seen.about.scale;
      if (z >= from && z <= to) rows.push(first(seen, y));
    }
    return rows;
  };
  const [threaded, plain] = [rowsOf(side, 29, 29 + 3 * PITCH), rowsOf(side, 22, 26)];
  const depth = (Math.max(...threaded) - Math.min(...threaded)) * side.about.scale;
  const middle = (Math.max(...threaded) + Math.min(...threaded)) / 2;
  const turns = threaded.filter((x, i) => i > 0 && threaded[i - 1] >= middle && x < middle).length;
  if (Math.abs(depth - DEPTH) > 3 * side.about.scale || turns !== 3 || Math.max(...plain) !== Math.min(...plain)) fail('the silhouette of the thread');
  // A point on the same line of sight gives the same picture, byte for byte: the view is along
  // an axis, where the camera of a detail does not read the depth of the point at all.
  const behind = await picture(wallFromBehind);
  if (side.rgb.some((value, i) => value !== behind.rgb[i])) fail('the point of a detail says nothing along the view');

  // ---- 4. what a detail answers when it shows nothing, and what is refused
  const nothing = await picture(offTheModel);
  if (nothing.about.bodies.length !== 0 || count(nothing, BACKGROUND) !== nothing.width * nothing.height) fail('off the model: only background, and no body listed');
  // only background again, but the answer tells the two apart: the box of the bowl is in the
  // frame (it is cut, and shows nothing there), and the lid that stood there is cut away
  const gone = await picture(cutAwayThere);
  if (count(gone, BACKGROUND) !== gone.width * gone.height || gone.about.bodies.map((entry) => entry.body).join() !== 'bowl' || gone.about.section?.cut.join() !== 'bowl' || gone.about.section.cutAway.join() !== 'lid') fail('cut away there: the bowl listed, the lid in cutAway');
  if ((await picture(closest)).about.detail?.underPrecision) fail('a pixel of 0.000125 mm is not under the precision of a model of 44 mm');
  // an error of the arguments is said before the host is asked for a camera: without an app
  // `view: current` alone is `notAvailable`, with a detail it is `invalidArguments`
  for (const [call, start] of [[ofTheUser, 'invalidArguments: view_image: detail: '], [tooClose, 'invalidArguments: view_image: detail.span: '], [{ view: 'current' } as Call, 'notAvailable: view_image: ']] as const) {
    const refused = await callOperation('view_image', call);
    if (refused.ok || !refused.error.startsWith(start)) fail(`expected ${start}`);
  }

  // ---- 5. the bowl is hollow (part 2; only under answers (a) and (c) of question 60)
  // The bowl alone, from `iso`. Five points on the inner wall of its pocket (radius 37, z = 30),
  // on the side away from the camera, and five on its outer wall under the thread (radius 40,
  // z = 14), on the side of the camera, 25° apart: where they land is asked of the camera of the
  // picture, which the test builds as the server does. A point of the pocket and the point of the
  // wall at the same angle have the same normal, so the same shade; they land on opposite sides
  // of the picture. So where the pocket is darkest the wall under it (17 columns from it at 800
  // pixels) is lightest:
  // the shading of the pocket runs against that of the wall, which is what reads as a hollow.
  // - Every one of the ten pixels is a shade of the colour of the bowl (not the background, not
  //   a line, not a blend): otherwise the test fails rather than measure something else.
  // - A point of the pocket and the point of the wall at the same angle share a normal: their two
  //   shades agree within 0.01 (measured: 0.008 at most, over eight sizes and five chord
  //   tolerances). That holds all ten pixels on the two round walls: a point that lands on
  //   another face is still a shade of the bowl, and fails here (0.2 apart with the points 40°
  //   from each other, where the outermost leave the wall).
  // - The pocket on its dark side is more than 12 % darker than the wall under it. On this bowl
  //   D82 gives 6.0 %; under D82 two faces of a body differ by 12 % at most (1 − 0.88; 12.1 with
  //   the rounding of a byte). Measured, by the factors, the same at 400 × 300, 800 × 600 and
  //   1600 × 1200: 6.0 % at 0.88, 10.8 % at 0.80 (answer (b): the assertion is then dropped, not
  //   loosened), 13.8 % at 0.75, 20.5 % at 0.64; on the other side 6.0, 10.3, 13.0 and 20.2 % the
  //   other way.
  // - The margin is 1.0 to 1.8 points: the mesh moves the pair by one step of a byte (13.8 % at
  //   a chord tolerance of 0.01, 13.0 % at 0.05; the true cylinder gives 13.5 %). It passes from
  //   a lowest shade of 0.77 down and fails at 0.78, and for points 22.5° to 35° from each other
  //   (12.6 % and 12.9 %; 11.5 % at 20°). The 25° of the points are in the middle of that window.
  // (The first revision took fixed pixels and the darkest of them; the second round asked for
  // the median of the pocket. The median of points spread evenly over the pocket is the median
  // of the wall: 1 to 4 % apart at any floor. The pair in one column is the measure.)
  const alone = await picture(bowlAlone);
  const bowl = parse(alone.about.bodies[0].color);
  const camera = fittedCamera(VIEWS.iso.from, VIEWS.iso.up, [{ solid: engine.getState().evaluation.bodies.bowl.solid }], alone.width, alone.height);
  if (alone.about.scale !== Number(camera.scale.toPrecision(6))) fail('the camera of the test is the camera of the picture');
  const pixelOf = (point: Vec3): [number, number] => {
    const across = (axis: Vec3): number => (point[0] - camera.center[0]) * axis[0] + (point[1] - camera.center[1]) * axis[1] + (point[2] - camera.center[2]) * axis[2];
    return [Math.floor(alone.width / 2 + across(camera.right) / camera.scale), Math.floor(alone.height / 2 - across(camera.up) / camera.scale)];
  };
  const towards = Math.atan2(camera.back[1], camera.back[0]); // the side of the camera, about the axis of the bowl
  const angles = [-50, -25, 0, 25, 50].map((degrees) => (degrees * Math.PI) / 180);
  const shades = (radius: number, z: number, turned: number): number[] =>
    angles.map((angle) => shadeOf(colorAt(alone, ...pixelOf([radius * Math.cos(towards + turned + angle), radius * Math.sin(towards + turned + angle), z])), bowl) ?? fail('a sampled pixel is not a shade of the bowl'));
  const [pocket, outer] = [shades(37, 30, Math.PI), shades(40, 14, 0)];
  // pocket[i] and outer[i] share a normal: the same shade, which only the two round walls give
  if (pocket.some((shade, i) => Math.abs(shade - outer[i]) >= 0.01)) fail('the ten points are on the inner and the outer wall');
  // pocket[i] and outer[4 − i] are on the same side of the picture, one above the other
  const darkSide = pocket.indexOf(Math.min(...pocket));
  if (!(1 - pocket[darkSide] / outer[4 - darkSide] > 1 - HIGHEST_FLOOR)) fail('the pocket of the bowl reads as a hollow');
  if (!(pocket[4 - darkSide] > outer[darkSide])) fail('and on its other side the pocket is the lighter of the two');
}

// ---------------------------------------------------------------- b. the camera of a detail (camera.ts)

// The contract is enough to write it: the fitted camera of the direction, another scale, and the
// middle in the basis of the camera: across the view from the point, along it from the fitted
// middle. The depth of the point is not read.
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export function cameraOfWritten(camera: ViewCameraAfter, bodies: Parameters<typeof fittedCamera>[2], width: number, height: number): FittedCamera {
  const fitted = fittedCamera(camera.from, camera.up, bodies, width, height);
  if (!camera.detail) return fitted;
  const { right, up, back, center } = fitted;
  const [u, v, w] = [dot(camera.detail.at, right), dot(camera.detail.at, up), dot(center, back)];
  return { ...fitted, center: [0, 1, 2].map((k) => right[k] * u + up[k] * v + back[k] * w) as Vec3, scale: camera.detail.span / width };
}
// and whether the frame reaches a box, from the same camera: the rectangle of the picture grown
// by a pixel. (Across the view the bodies do not matter: they only place the camera along it.)
export function reachedByWritten(camera: ViewCameraAfter, width: number, height: number, corners: readonly Vec3[]): boolean {
  if (!camera.detail) return true;
  const { right, up, center, scale } = cameraOfWritten(camera, [], width, height);
  const across = (axis: Vec3, half: number): boolean => {
    const along = corners.map((corner) => dot(corner, axis) - dot(center, axis));
    return Math.min(...along) <= half && Math.max(...along) >= -half;
  };
  return across(right, (width / 2 + 1) * scale) && across(up, (height / 2 + 1) * scale);
}
// The view of the app asks the same function where it asks `fittedCamera` today, with the bodies
// of the model of the picture, and sets its eye at `center + DISTANCE · back` with the zoom
// `1 / scale`.
declare const model: PictureModel; // of a request with the detail below: every body of the request
const close: ViewCameraAfter = { ...VIEWS.iso, detail: { at: [-40, 0, 35], span: 16 } };
export const forTheApp: FittedCamera = cameraOf(close, model.bodies, 800, 600);
// The legend of that detail: the box of the lid, its eight corners where the pose puts it. (In
// a view that is not along an axis the two extreme corners of a box are not its least and its
// greatest: all eight are asked.)
export const inTheFrame: boolean = reachedBy(close, 800, 600, placedCorners({ min: [-44, -44, 30], max: [44, 44, 43] }, undefined));
// The allowance of a line in that detail of a model 131.7 mm across: one pixel as a depth,
// 0.02 mm, where D82's thousandth of the model is 0.13 mm (13 samples of this picture).
export const allowance: number = detailAllowance(131.7, 16 / 800);

// ---------------------------------------------------------------- c. the floor of the shade (model.ts)

// Measured in the spike (M): by its own name the palette's pink holds from 0.87, its green from
// 0.64, blue and orange from 0.63, the other six lower, and no entry comes within 24 of the
// colour of a line above 0.75. So at a lowest shade of 0.75 every entry but pink is drawn from 0.75.
export function asMeasured(palette: readonly { color: number; name: string }[]): void {
  for (const entry of palette) {
    const expected = entry.name === 'pink' ? 0.87 : LOWEST_SHADE;
    if (shadeFloor(entry.color) !== expected) fail(`${entry.name}: ${shadeFloor(entry.color)}`);
  }
  // colours of a model: one that loses its name just under its own shade is drawn as D82 draws
  // it, never flatter; one a scan by steps of 0.01 passes wrongly (teal, called blue in three
  // stretches a few ten-thousandths wide, at 0.7168, 0.7444 and 0.7719) stops above them
  if (colorName(0xc0c0c0) !== 'light grey' || shadeFloor(0xc0c0c0) !== HIGHEST_FLOOR) fail('silver is drawn from 0.88');
  if (shadeFloor(0x00b6d9) !== 0.78) fail('#00b6d9 keeps the name teal from 0.78');
  // the floor itself, as the rasteriser multiplies it: 75 · 0.82 rounds down in a double, and
  // a face of this purple at 0.82 would be blue
  if (shadeFloor(0x4b24bd) !== 0.83 || colorName(times(0x4b24bd, shadeFloor(0x4b24bd))) !== colorName(0x4b24bd)) fail('#4b24bd is purple at its floor');
  // a dark body keeps its edges: a slate that the name alone would bring 11 from the colour of
  // an edge stops 16 from it, at 0.81; a navy that D82 draws 10 from it is drawn as by D82
  if (shadeFloor(0x34495e) !== 0.81 || apart(times(0x34495e, 0.81), EDGE_COLOR) < LINE_APART) fail('a dark slate is drawn from 0.81');
  if (shadeFloor(0x2c3e50) !== HIGHEST_FLOOR) fail('a navy is drawn from 0.88, as by D82');
  if (shadeFloor(0x555555) !== LOWEST_SHADE || apart(times(0x555555, LOWEST_SHADE), EDGE_COLOR) < LINE_APART) fail('a mid grey goes to the lowest shade and stays apart from a line');
  // and from the helix of a cosmetic thread: no entry of the palette comes near it either
  for (const entry of palette) if (apart(times(entry.color, shadeFloor(entry.color)), THREAD_COLOR) < LINE_APART) fail(`${entry.name} at its floor is near the colour of a helix`);
  // the cut of a body lies under every shade of its faces
  if (!(CUT_SHADE < LOWEST_SHADE)) fail('the cut is darker than the darkest face');
}
