// The camera of a picture (D43) that needs no renderer: the camera of a named view fitted to what
// is drawn, and the side of a cut that is kept. Plain numbers, shared by the view of the app and
// the picture of the server, so that a test can check them.
import type { RigidTransform, Solid, Vec3 } from '@trymesh/engine';
import type { ViewCamera } from '../view-image';
import { placePoint } from './pose';

const MARGIN = 0.05; // of a picture fitted to its bodies, on every side
const EMPTY = 20; // nothing to draw: a box of 40 mm about the origin

const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec3): Vec3 => {
  const length = Math.hypot(a[0], a[1], a[2]);
  return [a[0] / length, a[1] / length, a[2] / length];
};

// A parallel camera: the three unit vectors of its picture in the model (`right` and `up` in the
// picture, `back` from what it looks at towards the camera; right-handed: right × up = back), the
// point of the model in the middle of the picture, and the scale in millimetres per pixel.
export interface FittedCamera {
  right: Vec3;
  up: Vec3;
  back: Vec3;
  center: Vec3;
  scale: number;
}

// The camera of a view fitted to bodies: it stands in the direction `from` of what it looks at,
// with `up` as far up in the picture as the direction allows, and shows all points of the bodies
// with a margin of a twentieth of the picture on every side. (`up` must not be along `from`.) A body
// with a transform is fitted where the transform puts it (the pose of the mechanism, D49).
export function fittedCamera(from: Vec3, up: Vec3, bodies: readonly { solid: Solid; transform?: RigidTransform }[], width: number, height: number): FittedCamera {
  const back = unit(from);
  const right = unit(cross(up, back));
  const above = cross(back, right);
  const low: Vec3 = [Infinity, Infinity, Infinity];
  const high: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const { solid, transform } of bodies) {
    const { positions } = solid;
    for (let i = 0; i < positions.length; i += 3) {
      const point: Vec3 = transform ? placePoint(transform, positions[i], positions[i + 1], positions[i + 2]) : [positions[i], positions[i + 1], positions[i + 2]];
      [dot(point, right), dot(point, above), dot(point, back)].forEach((along, axis) => {
        low[axis] = Math.min(low[axis], along);
        high[axis] = Math.max(high[axis], along);
      });
    }
  }
  if (!(low[0] <= high[0])) {
    low.fill(-EMPTY);
    high.fill(EMPTY);
  }
  const middle = [0, 1, 2].map((axis) => (low[axis] + high[axis]) / 2);
  const center = [0, 1, 2].map((k) => right[k] * middle[0] + above[k] * middle[1] + back[k] * middle[2]) as Vec3;
  // a body without a size across the view still gets a picture
  const scale = Math.max((high[0] - low[0]) / (width * (1 - 2 * MARGIN)), (high[1] - low[1]) / (height * (1 - 2 * MARGIN)), 1e-6);
  return { right, up: above, back, center, scale };
}

// The camera of a view of a request (D85), for both drawers: the rasteriser of the server draws
// with it, and the view of the app turns its own camera by it, so the two pictures of one request
// show the same millimetres.
// - `bodies`: the bodies of the model of the picture (`model.bodies`), as `fittedCamera` takes them.
// - Without a detail: `fittedCamera`.
// - With one: the three vectors of the fitted camera, `span / width` as the scale, and the middle
//   built in the basis of the camera: across the view where the point is, along it where the
//   fitted camera has its middle. A parallel picture does not depend on where along the view its
//   camera stands, so the depth of the point is not read: two points on one line of sight give
//   the same camera, and the depths of a detail are those of the fitted view of the same bodies
//   (the rounding of the server's depths and the clipping planes of the app's camera with them).
export function cameraOf(camera: ViewCamera, bodies: readonly { solid: Solid; transform?: RigidTransform }[], width: number, height: number): FittedCamera {
  const fitted = fittedCamera(camera.from, camera.up, bodies, width, height);
  if (!camera.detail) return fitted;
  const { right, up, back, center } = fitted;
  const { at, span } = camera.detail;
  const [u, v, w] = [dot(at, right), dot(at, up), dot(center, back)];
  return { right, up, back, center: [0, 1, 2].map((k) => right[k] * u + up[k] * v + back[k] * w) as Vec3, scale: span / width };
}

// Whether the frame of a picture reaches a body, for what the answer of a detail lists (D85): the
// rectangle of its points across the view against the rectangle of the picture grown by one
// pixel on every side (a line colours a sample beyond where it runs). The points are the eight
// corners of its box where the pose puts it (in a view that is not along an axis the extreme two
// are not the least and the greatest), and those of what is drawn outside the box (the helix of
// a cosmetic thread, `pictureModel`). Without a detail every body is reached: the view is fitted.
// It can say yes of a body that shows nothing there; it does not say no of one whose faces or
// lines show.
export function reachedBy(camera: ViewCamera, width: number, height: number, corners: readonly Vec3[]): boolean {
  if (!camera.detail) return true;
  // across the view the bodies do not matter: they only place the camera along it
  const { right, up, center, scale } = cameraOf(camera, [], width, height);
  const across = (axis: Vec3, half: number): boolean => {
    // a loop, not a spread: the helices of many threads are many points
    let [low, high] = [Infinity, -Infinity];
    const middle = dot(center, axis);
    for (const corner of corners) {
      const along = dot(corner, axis) - middle;
      low = Math.min(low, along);
      high = Math.max(high, along);
    }
    return low <= half && high >= -half;
  };
  return across(right, (width / 2 + 1) * scale) && across(up, (height / 2 + 1) * scale);
}

// The plane that keeps what a cut leaves, as `normal · p + constant >= 0`: what lies on the side
// the normal of the half-space points to is cut away, so the plane is the half-space turned round.
export function keptSide(clip: { origin: Vec3; normal: Vec3 }): { normal: Vec3; constant: number } {
  return { normal: [0 - clip.normal[0], 0 - clip.normal[1], 0 - clip.normal[2]], constant: dot(clip.normal, clip.origin) };
}
