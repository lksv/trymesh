// Contract of D85: what the picture of the model still needs after D82. A view of a detail (in
// both drawers: the view of the app and the rasteriser of the server), and a shade that shows
// a round face and a hollow (in the rasteriser).
// A draft, only type-checked (`npx tsc -p docs/decisions/D85-picture-detail/tsconfig.json`). The
// design is design.md; calls.ts uses these types.
//
// What exists is imported from the packages; what the decision adds or changes is declared here
// under the name it gets, with the module it goes to in the comment above it.

import type { ArgSpecs, Id, RigidTransform, RunArgsOf, Solid, Vec3 } from '../../../packages/engine/src/index';
import type { FittedCamera, PictureModel } from '../../../packages/mcp/src/picture/index';
import type { ImageRequest, RenderedImage, ViewCamera } from '../../../packages/mcp/src/view-image';
import { VIEW_IMAGE_ARGS } from '../../../packages/mcp/src/view-image';

// ================================================================ part 1: a view of a detail

// ---------------------------------------------------------------- packages/mcp/src/view-image.ts

// `detail`: the picture shows `span` millimetres of the model across its width, with the point
// `at` of the model in its middle, from the direction of `view`. Without it a named view is
// fitted to the bodies drawn, as today. Not with `view: current` (the camera of the user has its
// own target and scale).
export const DETAIL_ARG = {
  detail: {
    kind: 'fields',
    title: 'Detail',
    summary: 'A close view: the point `at` of the model (mm) in the middle of the picture and `span` mm of the model across its width, from the direction of `view`. Without it the view is fitted to the bodies drawn. For what is small on a large part: a thread, a chamfer, a gap. Not with `view: current`.',
    optional: true,
    fields: {
      at: { kind: 'vector', title: 'At', summary: 'the point of the model in the middle of the picture, in mm' },
      span: { kind: 'number', title: 'Span', spec: { title: 'Millimetres of the model across the picture', unit: 'mm', min: { value: 0, open: true } } },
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

// What the answer says beside the picture (`about`), with the member D85 adds: with `detail`,
// the point and the span the picture shows. `scale` is then `span / width`.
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

// ---------------------------------------------------------------- packages/mcp/src/picture/camera.ts

// The camera of a view of a request: fitted to the bodies (`fittedCamera`, as today), or the same
// three vectors with the point of the detail in the middle and its span over the width as the
// scale. One function for both drawers: the rasteriser draws with its answer, and the view of the
// app turns its own camera by it (`viewport.ts`, where it calls `fittedCamera` today).
export declare function cameraOf(camera: ViewCameraAfter, bodies: readonly { solid: Solid; transform?: RigidTransform }[], width: number, height: number): FittedCamera;

// ---------------------------------------------------------------- packages/mcp/src/picture/raster.ts

// The rasteriser takes the camera of the request (it calls `cameraOf` where it calls
// `fittedCamera` today). Its two tolerances, how far behind the faces about it a line may lie and
// how much nearer a face must be to be drawn over another, are parts of the size of the model
// today. With `detail` they are parts of the size of what the picture shows: the smaller of the
// diagonal of the model and the diagonal of the picture in millimetres. Without `detail` they
// stay as they are, so no picture of today changes.
export declare function rasterPicture(model: PictureModel, camera: ViewCameraAfter, width: number, height: number): { rgb: Uint8Array; scale: number };

// ================================================================ part 2: the shade

// ---------------------------------------------------------------- packages/mcp/src/picture/raster.ts

// The darkest a face is drawn at all, as a factor of its colour. Measured in the spike: at 0.5
// a round face and the inside of a hollow read as what they are.
export declare const LOWEST_SHADE: 0.5;
// The floor of the shade of one colour: the lowest factor, not under `LOWEST_SHADE`, from which
// the colour keeps, at every factor up to 1 in steps of 0.01, a name (`colorName`) that is none
// of `others`. The criterion of D82 for its one floor (no colour may take the name of another
// entry of the palette at any shade a face is drawn in), asked of each colour by itself.
// - `others`: the names the colour must not take: those of the other entries of the palette and
//   of the other bodies drawn. Its own name is never among them.
// - A face is its colour times `floor + (1 − floor) · max(0, n · l)`, as in D82.
export declare function shadeFloor(color: number, others: readonly string[]): number;
// `SHADE_FLOOR` of D82 (0.88) goes: it was the floor of the palette's pink for every colour.

// ---------------------------------------------------------------- packages/mcp/src/picture/model.ts

// A body of the model of a picture carries the floor of its shade, set by `pictureModel` from
// its colour and the names of the others. The rasteriser reads it; the view of the app, which
// shades by its own material, does not.
export type PictureModelAfter = Omit<PictureModel, 'bodies'> & { bodies: (PictureModel['bodies'][number] & { shadeFloor: number })[] };
