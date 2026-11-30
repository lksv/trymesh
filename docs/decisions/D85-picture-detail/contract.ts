// Contract of D85: what the picture of the model still needs after D82. A view of a detail (in
// both drawers: the view of the app and the rasteriser of the server), and a shade that shows
// a round face and a hollow (in the rasteriser), with the colour of a cut moved out of its way.
// A draft, only type-checked (`npx tsc -p docs/decisions/D85-picture-detail/tsconfig.json`). The
// design is design.md; calls.ts uses these types. Revised after two rounds of reviews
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
// call (`invalidArguments`), as it refuses a width under 64. It is a floor for time and sense
// that a description of an argument can state without a model in hand, not the limit of a model:
// at 0.1 mm across 1600 pixels a pixel is 0.06 µm, the precision of the coordinates of a model
// whose largest coordinate is about 60 mm. A model that reaches further from the origin is under
// its precision at a wider span (`underPrecision` of the answer says when), one that stays nearer
// is not yet under it at this one. (design.md, "The smallest span".)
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
      'A close view, for what is small on a large part (a thread, a chamfer, a gap): `span` mm of the model across the width of the picture, with the point `at` of the model (mm, in the state asked about, where a pose puts the bodies) in its middle, seen from the direction of `view`. The height of the picture shows span × height / width. Without it the view is fitted to the bodies drawn. `at` only aims the picture: whatever stands between the camera and the point hides it, so cut the model (`section`) or leave bodies out (`bodies`) to see inside. The answer lists the bodies whose box is in the frame: such a body may still be hidden behind another or show nothing there. No body listed: nothing of the bodies drawn is in the frame (the point is off them, or the body there is not among `bodies`, or it is cut away: `section.cutAway`). Once a pixel is smaller than the chord tolerance of the document (a span under about 10 mm) round faces show the flats of their mesh, which are not on the part. Once a pixel is smaller than a millionth of the largest coordinate of the bodies drawn (how far they reach from the origin, not their size) the answer says `underPrecision`: the outline of a cut may then stand off its faces, so widen the span and take sizes from the queries (`measure`, `section`). Not with `view: current`.',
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
// - `detail.underPrecision`: there, and true, when `span / width` is smaller than
//   `coordinatePrecision` of the engine over the bodies the request draws, their boxes where the
//   pose puts them: a millionth of their largest coordinate (how far they reach from the origin,
//   not their size). It is the tolerance the query `section` takes a cut with (its `below`, over
//   the same bodies), so the outline of a cut may then stand off its faces. It is early for a
//   picture without a cut (the precision is 8 to 17 steps of a coordinate held in 32 bits) and it
//   reads every body drawn, not the one in the frame: a known limit. The allowance of a line
//   reaches its lower end about there, not at the same span: that goes by the diagonal of the model.
// - With `detail`, what is listed goes by the frame (`reachedBy`). Of the bodies of the request
//   whose box the frame reaches, `bodies` lists those drawn, `section.cut` those the plane goes
//   through, `section.cutAway` those the section removes whole (a body cut away whole is never
//   in `bodies`). `sharedWith` of an entry names only bodies listed. `pose` and `blocked` are of
//   the bodies of the request, as without a detail: they say what state the picture is of.
// - A body listed may show nothing: it can be hidden behind another, or its shape may not be
//   where its box is. No body listed: nothing of the bodies drawn is in the frame (the point is
//   off them, or the body there is not among `bodies`, or it is cut away: `section.cutAway`).
export interface ViewImageAbout {
  width: number;
  height: number;
  scale: number; // mm per pixel
  drawnBy?: 'server'; // D82
  bodies: RenderedImage['bodies'];
  detail?: { at: Vec3; span: number; underPrecision?: true };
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

// `pictureModel` with a detail: **the model is that of the whole request**, the same bodies,
// lines and fills as without the detail. Nothing is left out of what is drawn for the frame: what
// lies outside it is not in the picture anyway (measured: leaving it out changes no pixel and
// saves no time), and the size of the model, by which the rasteriser's tolerances go, and the
// bodies `cameraOf` reads stay those of the fitted view of the same request. Only what the
// answer lists goes by the frame: the legend, and with it `section.cut` and `section.cutAway`.

// ---------------------------------------------------------------- packages/mcp/src/picture/camera.ts

// The camera of a view of a request, for both drawers: the rasteriser draws with its answer, and
// the view of the app turns its own camera by it (`viewport.ts`, where it calls `fittedCamera`
// today, with its eye at `center + DISTANCE · back` as today).
// - `bodies`: the bodies of the model of the picture (`model.bodies`: those the request draws,
//   less the ones a section removes whole), as `fittedCamera` takes them today.
// - Without a detail: `fittedCamera`, as today.
// - With one: the three vectors of the fitted camera, `span / width` as the scale, and the middle
//   built in the basis of the camera: across the view where the point is, along it where the
//   fitted camera has its middle (the middle of the bodies along the view):
//   `right · (at · right) + up · (at · up) + back · (fitted.center · back)`.
//   The depth of the point is not read. A parallel picture does not depend on where along the
//   view its camera stands, so `at` says nothing there: two points on one line of sight give the
//   same camera, the same numbers in the six views along an axis and the same to the rounding of
//   the last bit in `iso`. So the depths of a detail are those of a fitted view of the same
//   bodies: the rounding of the server's depths and the clipping planes of the app's camera
//   (5000 mm before and behind the middle) are what they are in every picture of today.
export declare function cameraOf(camera: ViewCameraAfter, bodies: readonly { solid: Solid; transform?: RigidTransform }[], width: number, height: number): FittedCamera;
// Whether the frame of a picture reaches a box, for what the answer of a detail lists: the eight
// corners of the box (where a pose puts it) across the view, their rectangle against the
// rectangle of the picture **grown by one pixel on every side** (a line reaches a sample beyond
// where it runs: an edge a third of a pixel outside the frame colours a column of it). Without
// a detail every box is reached (the view is fitted).
// `pictureModel` asks it of the corners of the box of each body of the request and, for a body
// with a cosmetic thread, the points of its helix as drawn (`threadLines`, in the pose, as the cut
// leaves it). (The draft grew the box by a hundredth of the radius of the thread; the review of
// the implementation showed that the mesh falls short of the nominal radius by up to the chord
// tolerance, so the helix can lie beyond such a box: design.md, "What the picture holds".)
// It can list a body that shows nothing; it does not miss one that shows.
export declare function reachedBy(camera: ViewCameraAfter, width: number, height: number, corners: readonly Vec3[]): boolean;

// ---------------------------------------------------------------- packages/mcp/src/picture/raster.ts

// The rasteriser takes the camera of the request (it calls `cameraOf` where it calls
// `fittedCamera` today). What changes in it:
// - "The size of the model" stays the diagonal of the box of the bodies of the model of the
//   picture. With a detail those are the bodies of the fitted view of the same request, so the
//   size, and with it both tolerances below, do not move with the frame.
// - `SAME_DEPTH` (how much nearer a face must be to be drawn over another) stays a millionth of
//   the size of the model in every picture: it stands for the rounding of a depth, which goes by
//   the size of the model, not of the picture.
// - `ALLOWANCE` (how far behind the faces about it a line, or a fill behind a face, may lie and
//   still be drawn) stays a thousandth of the size of the model in a fitted view. In a detail it
//   is `detailAllowance`.
// - Of the walk of a segment of a line, only the steps that can land in the picture or within
//   the reach of a line of it are walked: the walk is that of the whole segment (its ends, its
//   count of steps), entered and left by the index of a step. The samples drawn are the same.
//   (A segment cut to new ends is another walk, and other samples.)
// - A neighbour of a line that lies outside the picture is left out of the nine it is tested
//   against (D82 counts it as the background, which no fitted view has at its border).
// - With question 61 answered so: a triangle that is cut away whole (`side < 0` at each of its
//   three corners, the test D82 makes of a sample) is not walked.
// The last three change no pixel of a fitted view.
export declare function rasterPicture(model: PictureModel, camera: ViewCameraAfter, width: number, height: number): { rgb: Uint8Array; scale: number };
// The allowance of a line in a detail, in millimetres of depth, from the size of the model and
// the scale of the picture (mm per pixel): one pixel (two samples) as a depth, not more than
// D82's thousandth of the size of the model and not less than its millionth.
// - It is one pixel for a span between a millionth and a thousandth of the size of the model
//   times the width. Wider than that (a span near the size of the model, or a narrow picture) it
//   is D82's rule, as in the fitted view: 1.6 samples at 800 pixels with the span the size of the
//   model, 0.13 at 64.
// - Narrower than that the millionth holds it up: at a span of 0.1 mm across 1600 pixels, 3.2
//   samples on a model of 100 mm and 64 on one of 2 m (their diagonals). Nothing finer than the
//   rounding of a depth can be asked of a line. The answer says `underPrecision` about there, not
//   at the same span: the flag goes by the largest coordinate of the bodies, this by their
//   diagonal (1.7 to 3.5 times apart on a box).
export const detailAllowance = (size: number, scale: number): number => Math.min(0.001 * size, Math.max(scale, 1e-6 * size));

// ================================================================ part 2: the shade

// ---------------------------------------------------------------- packages/mcp/src/picture/model.ts

// The darkest a face is drawn at all, as a factor of its colour (question 60: 0.75 is the
// recommendation; D82 has 0.88 for every colour).
export const LOWEST_SHADE = 0.75;
// The floor no colour goes above: D82's one floor. `shadeFloor` needs it in `model.ts`, which
// `raster.ts` imports: the constant moves there, and `raster.ts` exports it on under the name it
// has today (`SHADE_FLOOR`). No picture is flatter than D82 draws it.
export const HIGHEST_FLOOR = 0.88;
// How near the colour of a line the shade of a face may come: the largest difference of a byte,
// of 255. The lines of a picture have two colours, both of `model.ts`: `EDGE_COLOR` (the edges
// and the outline of a cut) and `THREAD_COLOR` (the helix of a cosmetic thread).
// 16 is the recommendation of question 60; 24 and no rule are its other answers.
export const LINE_APART = 16;
// The floor of the shade of a colour: the lowest hundredth, not under `LOWEST_SHADE` and not
// above `HIGHEST_FLOOR`, from which, at every factor up to 1,
// 1. the colour keeps its own name (`colorName`), and
// 2. it stays `LINE_APART` or more from each colour of a line, so that the lines on a dark body
//    do not sink into its faces.
// - "Every factor", of (1) and of (2) alike, is every colour the factors give, not a scan by
//   steps: a byte c of the colour changes at the factors (k + 0.5) / c, and between two such
//   factors the colour is one. (Asked by hundredths alone, 1 457 dark colours have a shade a step
//   nearer a line between two hundredths: review, round 3.) The colour at each such factor and at
//   the double under it is asked too: where two bytes change at one factor, one can round up and
//   the other down there (`#4b18e1`, "purple", is "blue" at exactly 0.82: review of the
//   implementation).
// - **The hundredth itself is asked as the rasteriser computes it** (`Math.round(c * floor)` for
//   each byte): it is the factor of every face turned from the light, and 75 · 0.82 is
//   61.49999999999999 in a double. When (1) or (2) fails there, the next hundredth is taken.
//   (`#4b24bd`, "purple": 0.83, where the stretches give 0.82 and a face of "blue".)
// - It reads the colour alone: no other body, no palette. The same body has the same shade in
//   every picture.
// - A colour that loses its name above 0.88 (a light grey, a pink), or that is within
//   `LINE_APART` of the colour of a line above 0.88 (a navy), is drawn from 0.88, as D82 draws
//   it, with D82's known limit for it.
// - A face is its colour times `floor + (1 − floor) · max(0, n · l)`, as in D82. The rasteriser
//   asks once a body; `PictureModel` is unchanged.
// - It sits beside `colorName` in `model.ts`, which `raster.ts` imports already.
export declare function shadeFloor(color: number): number;
// The cut of a body is its colour this much darker (`CUT_SHADE` of `model.ts`, exported; `SHADE`, 0.7, in D82): under
// the lowest shade of a face by 0.15, as D82's 0.7 is under its 0.88 by 0.18. One constant of
// the model of a picture, so the cut of the app's picture moves with the server's. (The section
// view on the screen of the app has a colour of its own, `COLOR.cut`, and does not change.)
export const CUT_SHADE = 0.6;
