// D85 written out as calls: the pictures of the proposed scenario 20 through the operation
// `view_image` on a host without an app, the camera of a detail, and the floors of the shade.
// Only type-checked (`npx tsc -p docs/decisions/D85-picture-detail/tsconfig.json`). A step that
// cannot be written here is a hole in the contract. Lines marked `@ts-expect-error` are calls
// that must not compile.

import type { ArgsOf, Engine } from '../../../packages/engine/src/index';
import type { ToolAnswer, ToolOutcome } from '../../../packages/mcp/src/tools';
import { type FittedCamera, PALETTE, colorName, fittedCamera } from '../../../packages/mcp/src/picture/index';
import { VIEWS } from '../../../packages/mcp/src/view-image';
import type { ViewCameraAfter, ViewImageAbout } from './contract';
import { LOWEST_SHADE, VIEW_IMAGE_ARGS_AFTER, cameraOf, shadeFloor } from './contract';

declare const engine: Engine; // with the bowl and its lid of packages/scenarios/test/thread-bowl.test.ts
declare function fail(message: string): never;
// `callHostOperation` of host.ts on the host of a server without an app: `{ engine, view: serverView({ deflater }) }` (D82)
declare function callOperation(name: 'view_image', args: unknown): Promise<ToolOutcome>;

// ---------------------------------------------------------------- a. scenario 20: a bowl and its lid seen without the app

type Call = ArgsOf<typeof VIEW_IMAGE_ARGS_AFTER> & { at?: string; after?: object };
const XZ = { kind: 'base', plane: 'XZ' } as const;
// - the bowl alone: is it hollow, is the thread on its wall?
export const bowlAlone: Call = { bodies: ['bowl'] };
// - cut through the axis, seen from the front: the walls, the pocket, the two threads
export const cut: Call = { view: 'front', section: { plane: XZ } };
// - the threads of the two where they meet, 16 mm across the picture: do they seat?
export const threads: Call = { view: 'front', section: { plane: XZ }, detail: { at: [-40, 0, 35], span: 16 } };
// - the same with the lid lifted by a quarter of its lead and turned with it, without writing the change
declare const liftTheLid: object; // a batch of `updateFeature` of the two rods of the lid and of the phase of its thread
export const unscrewed: Call = { view: 'front', section: { plane: XZ }, detail: { at: [-40, 0, 36], span: 16 }, after: liftTheLid };
// - a detail of the user's own camera is not a thing
export const ofTheUser: Call = { view: 'current', detail: { at: [0, 0, 0], span: 10 } };
// @ts-expect-error a detail is a point and a span
export const half: Call = { detail: { at: [0, 0, 0] } };
// @ts-expect-error the point is three numbers of the model, not a face
export const byFace: Call = { detail: { at: { kind: 'face', body: 'bowl' }, span: 10 } };

export async function picture(args: Call): Promise<{ png: string; about: ViewImageAbout }> {
  const outcome = await callOperation('view_image', args);
  if (!outcome.ok) return fail(outcome.error);
  const answer = outcome.result as unknown as Extract<ToolAnswer, { kind: 'image' }>;
  return { png: answer.base64, about: answer.about as unknown as ViewImageAbout };
}
export async function scenario20(): Promise<void> {
  const close = await picture(threads);
  if (close.about.drawnBy !== 'server') fail('no app is connected');
  if (close.about.detail?.span !== 16 || close.about.scale !== 16 / close.about.width) fail('the scale of a detail is its span over the width');
  const refused = await callOperation('view_image', ofTheUser);
  if (refused.ok || !refused.error.startsWith('invalidArguments: view_image: detail: ')) fail('a detail of the camera of the user is refused by name');
  void engine;
}

// ---------------------------------------------------------------- b. the camera of a detail (camera.ts)

// The contract is enough to write it: the fitted camera of the direction, with another middle and
// another scale.
export function cameraOfWritten(camera: ViewCameraAfter, bodies: Parameters<typeof fittedCamera>[2], width: number, height: number): FittedCamera {
  const fitted = fittedCamera(camera.from, camera.up, bodies, width, height);
  return camera.detail ? { ...fitted, center: camera.detail.at, scale: camera.detail.span / width } : fitted;
}
// The view of the app asks the same function where it asks `fittedCamera` today, and sets its
// eye at `center + DISTANCE · back` with the zoom `1 / scale`.
export const forTheApp: FittedCamera = cameraOf({ ...VIEWS.front, detail: { at: [-40, 0, 35], span: 16 } }, [], 800, 600);

// ---------------------------------------------------------------- c. the floors of the shade (model.ts, raster.ts)

// What `pictureModel` gives a body: the floor of its colour against the names of the other entries
// of the palette and of the other bodies drawn.
export function floorsOfThePalette(): { name: string; floor: number }[] {
  return PALETTE.map((entry) => ({ name: entry.name, floor: shadeFloor(entry.color, PALETTE.map((other) => other.name).filter((name) => name !== entry.name)) }));
}
// Measured in the spike (9): pink 0.87, orange 0.63, the other eight the lowest shade.
export function asMeasured(): void {
  for (const { name, floor } of floorsOfThePalette()) {
    const expected = name === 'pink' ? 0.87 : name === 'orange' ? 0.63 : LOWEST_SHADE;
    if (floor !== expected) fail(`${name}: ${floor}`);
  }
  // a colour of the model beside a body whose colour it would take the name of when darker
  const lightRed = 0xf08a8a;
  if (shadeFloor(lightRed, [colorName(0xc0392b)]) <= LOWEST_SHADE) fail('a pink body beside a red one keeps its floor');
}
