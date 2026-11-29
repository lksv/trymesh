// Contract of D85: what the picture of the model still needs after D82. A view of a detail (in
// both drawers: the view of the app and the rasteriser of the server), and a shade that shows
// a round face and a hollow (in the rasteriser), with the colour of a cut moved out of its way.
// A draft, only type-checked (`npx tsc -p docs/decisions/D85-picture-detail/tsconfig.json`). The
// design is design.md; calls.ts uses these types. Revised after the first round of reviews
// (design.md, "Reviews").
//
// What exists is imported from the packages; what the decision adds or changes is declared here
// under the name it gets, with the module it goes to in the comment above it.

import type { ArgSpecs, Id, RigidTransform, RunArgsOf, Solid, Vec3 } from '../../../packages/engine/src/index';
import type { FittedCamera, PictureCamera, PictureModel } from '../../../packages/mcp/src/picture/index';
import type { ImageRequest, RenderedImage, ViewCamera } from '../../../packages/mcp/src/view-image';
import { VIEW_IMAGE_ARGS } from '../../../packages/mcp/src/view-image';

// ================================================================ part 1: a view of a detail

// ---------------------------------------------------------------- packages/mcp/src/view-image.ts

// The smallest span of a detail, in millimetres. Under it the check of the arguments refuses the
// call (`invalidArguments`), as it refuses a width under 64. At 0.1 mm across 1600 pixels a pixel
// is 0.06 µm: the precision of the coordinates of a model of 60 mm (a millionth of its largest
// coordinate, `coordinatePrecision` of the engine), and under it for a larger one. Nothing a model
// holds is smaller. (design.md, "The smallest span": which limits there are and which binds.)
export const SMALLEST_SPAN = 0.1;

// `detail`: the picture shows `span` millimetres of the model across its width, with the point
// `at` of the model in its middle, from the direction of `view`. Without it a named view is
// fitted to the bodies drawn, as today.
// - `at` is a point of the picture, not a place in depth: it says which line of sight is in the
//   middle. What stands on that line between the camera and the point hides it.
// - Not with `view: current`: `invalidArguments`, said before anything else of the operation.
export const DETAIL_ARG = {
  detail: {
    kind: 'fields',
    title: 'Detail',
    summary:
      'A close view, for what is small on a large part (a thread, a chamfer, a gap): `span` mm of the model across the width of the picture, with the point `at` of the model (mm, in the state asked about, where a pose puts the bodies) in its middle, seen from the direction of `view`. The height of the picture shows span × height / width. Without it the view is fitted to the bodies drawn. `at` only aims the picture: whatever stands between the camera and the point hides it, so cut the model (`section`) or leave bodies out (`bodies`) to see inside. A body the frame does not reach is not drawn and not listed; a picture of nothing but background, with no body listed, has its point off the model. Once a pixel is smaller than the chord tolerance of the document (a span under about 10 mm) round faces show the flats of their mesh, which are not on the part. Not with `view: current`.',
    optional: true,
    fields: {
      at: { kind: 'vector', title: 'At', summary: 'the point of the model in the middle of the picture, in mm' },
      span: { kind: 'number', title: 'Span', spec: { title: 'Millimetres of the model across the width of the picture', unit: 'mm', min: { value: SMALLEST_SPAN } } },
    },
  },
} as const satisfies ArgSpecs;
export const VIEW_IMAGE_ARGS_AFTER = { ...VIEW_IMAGE_ARGS, ...DETAIL_ARG } as const satisfies ArgSpecs;
export type ViewImageArgsAfter = RunArgsOf<typeof VIEW_IMAGE_ARGS_AFTER>;

// The camera of a request: a direction, fitted to what is drawn or held at a point with a span;
// or the camera of the user. (`ViewCamera` gains the optional member; a request without it is
// a request of today.)
export interface ViewCameraAfter extends ViewCamera {
  detail?: { at: Vec3; span: number };
}
export interface ImageRequestAfter extends Omit<ImageRequest, 'camera'> {
  camera: ViewCameraAfter | 'current';
}

// What the answer says beside the picture (`about`), with the member D85 adds.
// - `detail`: the point and the span as they were given. `scale` is the span over the width,
//   rounded to six digits as every `scale` of the operation is (16 mm over 600 pixels: 0.0266667).
// - With `detail`, `bodies` are the bodies the frame of the picture reaches (the box of a body,
//   where the pose puts it, against the rectangle of the picture: across the view, not in depth),
//   and `section.cut` those of them the plane goes through. No body listed: nothing of the model
//   is in the frame.
export interface ViewImageAbout {
  width: number;
  height: number;
  scale: number; // mm per pixel
  drawnBy?: 'server'; // D82
  bodies: RenderedImage['bodies'];
  detail?: { at: Vec3; span: number };
  section?: { cut: Id[]; cutAway: Id[] };
  pose?: Record<Id, number>;
  blocked?: { joint: Id; bodies: Id[] }[];
}

// ---------------------------------------------------------------- packages/mcp/src/picture/model.ts

// The camera a view is asked to draw with (`View.image` of the app, `StubView.image` of its
// tests): the camera of a request. D82 has it as `{ from; up } | 'current'`; it gains the detail
// with `ViewCamera`, of which it is the copy in this module.
export type PictureCameraAfter = ViewCameraAfter | 'current';
// a camera of today is one of tomorrow, so `View.image` and its callers compile unchanged
export const cameraOfToday = (camera: PictureCamera): PictureCameraAfter => camera;

// ---------------------------------------------------------------- packages/mcp/src/picture/camera.ts

// The camera of a view of a request, for both drawers: the rasteriser draws with its answer, and
// the view of the app turns its own camera by it (`viewport.ts`, where it calls `fittedCamera`
// today, with its eye at `center + DISTANCE · back` as today).
// - Without a detail: `fittedCamera`, as today.
// - With one: the three vectors of the fitted camera, `span / width` as the scale, and as the
//   middle the point `at` moved along the view to where the fitted camera has its middle (the
//   middle of the bodies along the view). A parallel picture does not depend on where along the
//   view its camera stands, so `at` says nothing there: two points on one line of sight give the
//   same camera. So the depths of a detail are those of a fitted view of the same bodies: the
//   rounding of the server's depths and the clipping planes of the app's camera (5000 mm before
//   and behind the middle) are what they are in every picture of today.
export declare function cameraOf(camera: ViewCameraAfter, bodies: readonly { solid: Solid; transform?: RigidTransform }[], width: number, height: number): FittedCamera;
// Whether the frame of a picture reaches a box: the eight corners of the box (where a pose puts
// it) across the view, their rectangle against the rectangle of the picture. Without a detail
// every box is reached (the view is fitted). `pictureModel` leaves a body out by it, as it leaves
// out a body a cut removes whole; so the legend is the same whoever draws.
export declare function reachedBy(camera: ViewCameraAfter, width: number, height: number, corners: readonly Vec3[]): boolean;

// ---------------------------------------------------------------- packages/mcp/src/picture/raster.ts

// The rasteriser takes the camera of the request (it calls `cameraOf` where it calls
// `fittedCamera` today). What changes in it:
// - `SAME_DEPTH` (how much nearer a face must be to be drawn over another) stays a millionth of
//   the size of the model in every picture: it stands for the rounding of a depth, which goes by
//   the size of the model, not of the picture.
// - `ALLOWANCE` (how far behind the faces about it a line, or a fill behind a face, may lie and
//   still be drawn) stays a thousandth of the size of the model in a fitted view. In a detail it
//   is `detailAllowance`.
// - A segment of a line is clipped to the picture (and the reach of a line about it) before it is
//   walked; the samples it draws are the same.
// - A neighbour of a line that lies outside the picture is left out of the nine it is tested
//   against (D82 counts it as the background, which no fitted view has at its border).
// - A triangle whose three corners are cut away is not walked.
// The last three change no pixel of a fitted view.
export declare function rasterPicture(model: PictureModel, camera: ViewCameraAfter, width: number, height: number): { rgb: Uint8Array; scale: number };
// The allowance of a line in a detail, in millimetres of depth, from the size of the model and
// the scale of the picture (mm per pixel): one pixel (two samples) as a depth, not more than
// D82's thousandth of the size of the model and not less than its millionth.
export const detailAllowance = (size: number, scale: number): number => Math.min(0.001 * size, Math.max(scale, 1e-6 * size));

// ================================================================ part 2: the shade

// ---------------------------------------------------------------- packages/mcp/src/picture/model.ts

// The darkest a face is drawn at all, as a factor of its colour (question 60: 0.75 is the
// recommendation; D82 has 0.88 for every colour).
export const LOWEST_SHADE = 0.75;
// The floor no colour goes above: D82's one floor, which stays under its name in `raster.ts`.
// No picture is flatter than D82 draws it.
export const HIGHEST_FLOOR = 0.88;
// The floor of the shade of a colour: the lowest hundredth, not under `LOWEST_SHADE` and not
// above `HIGHEST_FLOOR`, from which the colour keeps its own name (`colorName`) at every factor
// up to 1. "Every factor" is every colour the factors give, not a scan by steps: a byte c of the
// colour changes at the factors (k + 0.5) / c, and between two such factors the colour is one.
// - It reads the colour alone: no other body, no palette. The same body has the same shade in
//   every picture.
// - A colour that loses its name above 0.88 (a light grey, a pink) is drawn from 0.88, as D82
//   draws it, with D82's known limit for it.
// - A face is its colour times `floor + (1 − floor) · max(0, n · l)`, as in D82. The rasteriser
//   asks once a body; `PictureModel` is unchanged.
// - It sits beside `colorName` in `model.ts`, which `raster.ts` imports already.
export declare function shadeFloor(color: number): number;
// The cut of a body is its colour this much darker (`SHADE` of `model.ts`, 0.7 in D82): under
// the lowest shade of a face by 0.15, as D82's 0.7 is under its 0.88 by 0.18. One constant of
// the model of a picture, so the cut of the app's picture moves with the server's.
export const CUT_SHADE = 0.6;
