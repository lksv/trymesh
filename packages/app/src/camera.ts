// The arithmetic of a picture (D43) that needs no renderer: the camera of a named view fitted to
// what is drawn, the scale of a picture from the user's camera, and the rows of pixels read back
// from a render target. `viewport.ts` draws with them; they are plain numbers so that a test can
// check them. The fitted camera, the camera of a request (`cameraOf`: fitted, or held at a point
// with a span, D85) and the kept side of a cut are shared with the picture of the server and live
// in `@trymesh/mcp/picture`; the app reads them here.
export { type FittedCamera, cameraOf, fittedCamera, keptSide } from '@trymesh/mcp/picture';

// The scale of a picture taken from the user's camera: at least all the window shows is in the
// picture, whatever the shapes of the two. `zoom`: pixels of the window per millimetre.
export const currentScale = (zoom: number, windowWidth: number, windowHeight: number, width: number, height: number): number => Math.max(Math.max(1, windowWidth) / width, Math.max(1, windowHeight) / height) / zoom;

// The rows of a render target run from the bottom up, those of an image from the top down.
export function topDown(pixels: Uint8Array, width: number, height: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(pixels.length);
  for (let row = 0; row < height; row++) out.set(pixels.subarray(4 * width * (height - 1 - row), 4 * width * (height - row)), 4 * width * row);
  return out;
}
