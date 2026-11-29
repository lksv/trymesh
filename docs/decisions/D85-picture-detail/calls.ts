// D85 written out as calls: the proposed scenario 20 through the operation `view_image` on
// a host without an app, from the model to every assertion; the camera of a detail; the floor of
// the shade. Only type-checked (`npx tsc -p docs/decisions/D85-picture-detail/tsconfig.json`).
// A step that cannot be written here is a hole in the contract. Lines marked `@ts-expect-error`
// are calls that must not compile. The numbers in the comments were measured in the spike
// (spike.md, M to R) on pictures drawn by a copy of the rasteriser of D82.

import type { ArgsOf, Command, Engine, Id, Vec3 } from '../../../packages/engine/src/index';
import type { ToolAnswer, ToolOutcome } from '../../../packages/mcp/src/tools';
import { type FittedCamera, colorName, fittedCamera } from '../../../packages/mcp/src/picture/index';
import { VIEWS } from '../../../packages/mcp/src/view-image';
import { chamfer, rod, rodSide, thread, top } from '../../../packages/scenarios/test/thread-kit';
import type { ViewCameraAfter, ViewImageAbout } from './contract';
import { CUT_SHADE, HIGHEST_FLOOR, LOWEST_SHADE, SMALLEST_SPAN, VIEW_IMAGE_ARGS_AFTER, cameraOf, detailAllowance, reachedBy, shadeFloor } from './contract';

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
const LEAD = 6;
const DEPTH = (5 * 3) / 16; // of the thread 80 x 3 with flanks at 90°
const CLEARANCE = 0.3;
const common = { diameter: 80, pitch: 3, flankAngle: 'deg(90)', starts: 2, hand: 'right', direction: 'backward', modelled: true } as const;
export function theModel(engine: Engine): void {
  run(engine, rod('bowl', 0, 0, 40, 0, 40), rod('pocket', 0, 0, 37, 3, 40, 'cut', 'bowl'), rod('lid', 0, 0, 44, 30, 43), rod('socket', 0, 0, 40 - DEPTH + CLEARANCE, 30, 40, 'cut', 'lid'), chamfer('leadIn', 'bowl', [{ a: top('bowl'), b: rodSide('bowl') }], 1));
  const state = run(engine, thread('bowlThread', { body: 'bowl', faces: [rodSide('bowl')], ...common, length: 12 }));
  const bowlStart = (state.evaluation.threads ?? []).filter((entry) => entry.feature === 'bowlThread')[0].origin[2];
  run(engine, thread('lidThread', { body: 'lid', faces: [rodSide('socket')], ...common, clearance: CLEARANCE, phase: (-2 * Math.PI * (40 - bowlStart)) / LEAD }));
}

type Call = ArgsOf<typeof VIEW_IMAGE_ARGS_AFTER> & { at?: string; after?: Command };
const XZ = { kind: 'base', plane: 'XZ' } as const;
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
// - closer than a model holds anything
export const tooClose: Call = { detail: { at: [-40, 0, 35], span: SMALLEST_SPAN / 2 } };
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
const cutColorOf = (seen: Seen, body: Id): number => parse(seen.about.bodies.find((entry) => entry.body === body)?.cutColor ?? fail(`${body} is not cut`));
const count = (seen: Seen, color: number): number => {
  let pixels = 0;
  for (let y = 0; y < seen.height; y++) for (let x = 0; x < seen.width; x++) if (colorAt(seen, x, y) === color) pixels++;
  return pixels;
};
const BACKGROUND = 0xf2f4f7;

export async function scenario20(engine: Engine): Promise<void> {
  theModel(engine);

  // ---- 1. the cut from the front: the area of each cut by its pixels against the query `section`
  // A pixel has the colour of a cut where all four of its samples are the fill. The outline of
  // the cut is a line three samples (a pixel and a half) wide over its rim, half of it inside the
  // fill, and the pixels it shares with the fill are blends: a strip one pixel wide along the
  // outline is lost, within a half. (Measured: 0.87 to 1.02 pixels on the bowl and the lid at
  // 800 × 600 and at 1600 × 1200; the area alone is 4 to 9 % short, which is why the tolerance is
  // the outline's and not a percentage.)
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
  // no face is drawn in the colour of a cut (part 2: the cut lies under the lowest shade): the
  // same picture without its section has no pixel in either colour
  const uncut = await picture({ view: 'front' });
  for (const entry of whole.about.bodies) if (entry.cutColor && count(uncut, parse(entry.cutColor)) > 0) fail(`a face of the picture has the colour of the cut of ${entry.body}`);

  // ---- 2. the threads 16 mm across: seated they keep apart, at the default phase they do not
  // Along a row of the picture, the fewest pixels between a pixel of the cut of the bowl and one
  // of the cut of the lid. Seated, the clearance of the lid's thread lies between them: 0.3 mm
  // is 15 pixels (measured: 17, with the two outlines). Colliding, one outline at most: 4 pixels
  // or fewer (measured: 2, in 179 rows). The oracle beside the picture is the query
  // `interference`: no pair, and a pair.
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
  if (close.about.detail?.span !== 16 || Math.abs(close.about.scale - 16 / close.about.width) > 1e-6 * close.about.scale) fail('the scale of a detail is its span over the width, to the six digits of an answer');
  if (close.about.bodies.map((entry) => entry.body).join() !== 'bowl,lid' || close.about.section?.cut.join() !== 'bowl,lid') fail('both bodies are in the frame and cut');
  const interference = (after?: Command): number => {
    const previewed = after ? engine.preview(after) : undefined;
    if (previewed && !previewed.ok) return fail(previewed.error.message);
    const answer = engine.query('interference', { bodies: ['bowl', 'lid'] }, previewed ? { state: previewed.state } : {});
    return answer.ok ? answer.result.pairs.length : fail(answer.error.message);
  };
  if (interference() !== 0 || between(close).least < CLEARANCE / close.about.scale - 5) fail('seated, the two cuts keep the clearance apart');
  const colliding = await picture(wrongPhase);
  if (interference(wrongPhase.after) !== 1 || between(colliding).rows < 50) fail('at the default phase the cut of one runs into the cut of the other');

  // ---- 3. the threaded wall of the bowl against the background, 24 mm across (0.03 mm a pixel)
  // The first pixel of a row that is not background: on the thread (z from 29 to 38.5) it goes in
  // and out by the depth of the thread (0.94 mm; measured 32 pixels, 0.96 mm) once a pitch (three
  // times over 9.5 mm); on the plain wall below (z from 22 to 26) it is one column.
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
  const [threaded, plain] = [rowsOf(side, 29, 38.5), rowsOf(side, 22, 26)];
  const depth = (Math.max(...threaded) - Math.min(...threaded)) * side.about.scale;
  const middle = (Math.max(...threaded) + Math.min(...threaded)) / 2;
  const turns = threaded.filter((x, i) => i > 0 && threaded[i - 1] >= middle && x < middle).length;
  if (Math.abs(depth - DEPTH) > 3 * side.about.scale || turns !== 3 || Math.max(...plain) !== Math.min(...plain)) fail('the silhouette of the thread');
  // a point on the same line of sight gives the same picture, byte for byte
  const behind = await picture(wallFromBehind);
  if (side.rgb.some((value, i) => value !== behind.rgb[i])) fail('the point of a detail says nothing along the view');

  // ---- 4. what a detail answers when it shows nothing, and what is refused
  const nothing = await picture(offTheModel);
  if (nothing.about.bodies.length !== 0 || count(nothing, BACKGROUND) !== nothing.width * nothing.height) fail('off the model: only background, and no body listed');
  // an error of the arguments is said before the host is asked for a camera: without an app
  // `view: current` alone is `notAvailable`, with a detail it is `invalidArguments`
  for (const [call, start] of [[ofTheUser, 'invalidArguments: view_image: detail: '], [tooClose, 'invalidArguments: view_image: detail.span: '], [{ view: 'current' } as Call, 'notAvailable: view_image: ']] as const) {
    const refused = await callOperation('view_image', call);
    if (refused.ok || !refused.error.startsWith(start)) fail(`expected ${start}`);
  }

  // ---- 5. the bowl is hollow (part 2): its pocket is darker on the side turned from the light
  // The bowl alone, iso, 800 × 600: the row through the pocket, its darkest against the lightest
  // of the row through the outer wall. (Measured: 15 % apart at a lowest shade of 0.75, 7 % at
  // D82's 0.88.)
  const alone = await picture(bowlAlone);
  const light = (seen: Seen, x: number, y: number): number => ((colorAt(seen, x, y) >> 16) + ((colorAt(seen, x, y) >> 8) & 255) + (colorAt(seen, x, y) & 255)) / 3;
  const columns = [150, 250, 400, 550, 650];
  const [pocket, outer] = [Math.min(...columns.map((x) => light(alone, x, 200))), Math.max(...columns.map((x) => light(alone, x, 480)))];
  if (!(1 - pocket / outer > 0.12)) fail('the pocket of the bowl reads as a hollow');
}

// ---------------------------------------------------------------- b. the camera of a detail (camera.ts)

// The contract is enough to write it: the fitted camera of the direction, its middle on the line
// of sight of the point, another scale.
export function cameraOfWritten(camera: ViewCameraAfter, bodies: Parameters<typeof fittedCamera>[2], width: number, height: number): FittedCamera {
  const fitted = fittedCamera(camera.from, camera.up, bodies, width, height);
  if (!camera.detail) return fitted;
  const { at, span } = camera.detail;
  const { back, center } = fitted;
  const along = (center[0] - at[0]) * back[0] + (center[1] - at[1]) * back[1] + (center[2] - at[2]) * back[2];
  return { ...fitted, center: [at[0] + along * back[0], at[1] + along * back[1], at[2] + along * back[2]], scale: span / width };
}
// and whether the frame reaches a box, from the same camera
export function reachedByWritten(camera: ViewCameraAfter, width: number, height: number, corners: readonly Vec3[]): boolean {
  if (!camera.detail) return true;
  const { right, up, center, scale } = cameraOfWritten(camera, [], width, height);
  const across = (axis: Vec3, half: number): boolean => {
    const along = corners.map((corner) => (corner[0] - center[0]) * axis[0] + (corner[1] - center[1]) * axis[1] + (corner[2] - center[2]) * axis[2]);
    return Math.min(...along) <= half && Math.max(...along) >= -half;
  };
  return across(right, (width * scale) / 2) && across(up, (height * scale) / 2);
}
// The view of the app asks the same function where it asks `fittedCamera` today, and sets its
// eye at `center + DISTANCE · back` with the zoom `1 / scale`.
export const forTheApp: FittedCamera = cameraOf({ ...VIEWS.front, detail: { at: [-40, 0, 35], span: 16 } }, [], 800, 600);
export const inTheFrame: boolean = reachedBy({ ...VIEWS.front, detail: { at: [-40, 0, 35], span: 16 } }, 800, 600, [[-44, -44, 30], [44, 44, 43]]);
// The allowance of a line in that detail of a model 131.7 mm across: one pixel as a depth,
// 0.02 mm, where D82's thousandth of the model is 0.13 mm (13 samples of this picture).
export const allowance: number = detailAllowance(131.7, 16 / 800);

// ---------------------------------------------------------------- c. the floor of the shade (model.ts)

// Measured in the spike (M): by its own name the palette's pink holds from 0.87, its green from
// 0.64, blue and orange from 0.63, the other six lower. So at a lowest shade of 0.75 every entry
// but pink is drawn from 0.75.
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
  // the cut of a body lies under every shade of its faces
  if (!(CUT_SHADE < LOWEST_SHADE)) fail('the cut is darker than the darkest face');
}
