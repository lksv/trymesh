// A picture of the model (D43): the capability the view of the app gives to its operations
// (`AppHost.view`, behind the tool `view_image` of the AI), and the same capability behind the
// button that saves a picture. A picture is of a model, not of the screen: the bodies with their
// edges, each body in its own colour, optionally cut; no selection, sketches, planes or labels.
// - What a request draws (`pictureModel`), the palette and the names of colours are shared with
//   the picture of the server and live in `@trymesh/mcp/picture`; the app reads them here.
import type { EngineState, Id, SectionResult } from '@trymesh/engine';
import { pictureModel } from '@trymesh/mcp/picture';
import { type ImageRequest, type RenderedImage, type ViewCapability, cutOf } from '@trymesh/mcp/view-image';
import type { Pose } from './pose';
import type { View } from './viewport';

export { PALETTE, colorName, pictureModel } from '@trymesh/mcp/picture';

// A picture drawn by a view. `pose`: where the bodies go, by default the pose of the mechanism of
// the state (the operation `view_image` draws the pose the document holds); the button of the app
// draws them where its view does.
export async function drawPicture(view: View, request: ImageRequest, pose?: Pose): Promise<RenderedImage> {
  const { model, bodies, cutAway } = pictureModel(request, pose);
  const { base64, scale } = await view.image(model, request.camera, request.width, request.height);
  return { base64, width: request.width, height: request.height, scale, bodies, cutAway };
}

export const viewCapability = (view: View): ViewCapability => ({ image: (request) => drawPicture(view, request) });

// The size of a picture saved by the button of the app.
export const SAVED = { width: 1600, height: 1200 };

// The picture behind the button of the app: the model as the user has it, from the camera of
// the view, at a fixed size.
// - `visible`: the bodies the user has not hidden; the others are not in the picture, and neither
//   are the fills of their cuts.
// - `shown`: the answer of the query `section` the query panel shows at the moment, if it shows
//   one (asked with polylines, as the section view asks). The picture is then cut as the view
//   is. An answer that is not complete cannot be drawn as a cut (the view clips it without
//   a fill and says so): nothing is saved then, because an uncut picture of a view that shows
//   a cut would be the wrong picture.
// The answer is what the status bar says.
export async function savePicture(capability: ViewCapability, state: EngineState, visible: Id[], shown: SectionResult | undefined, save: (name: string, base64: string) => void): Promise<{ text: string; error: boolean }> {
  const cut = shown && cutOf(shown, visible);
  if (shown && !cut) return { text: 'The section is too large to draw, so no picture was saved. Close the section or cut fewer bodies.', error: true };
  const image = await capability.image({ state, bodies: visible, camera: 'current', ...SAVED, ...(cut ? { cut } : {}) });
  save('model.png', image.base64);
  return { text: `Picture of the model saved (${image.width} × ${image.height}): the bodies shown, without the selection, sketches, planes and dimensions.`, error: false };
}
