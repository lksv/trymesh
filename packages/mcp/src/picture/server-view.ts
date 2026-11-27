// The view of the server (D81): the capability `ViewCapability` without an app, so that the
// operation `view_image` answers when no app is connected. The same request gives the same
// legend, colours, edges and cut as the app's (`pictureModel`), drawn by `rasterPicture` and
// written as a PNG by `pngOf`. Only the camera of the user (`current`) is not there.
// - `deflater`: what compresses the PNG; the server gives one of its own. Without it the PNG is
//   stored, about sixty times as large.
// A test or a CI job gets a picture from it with no server and no bridge:
// `serverView({ deflater }).image({ state: engine.getState(), camera: VIEWS.iso, width, height })`.
//
// This module has no dependency on Node or on a browser.
import { type Deflater, toBase64 } from '@trymesh/engine';
import type { RenderedImage, ViewCapability } from '../view-image';
import { pictureModel } from './model';
import { pngOf } from './png';
import { rasterPicture } from './raster';

export function serverView(options: { deflater?: Deflater } = {}): ViewCapability {
  return {
    noUserCamera: true,
    async image(request): Promise<RenderedImage> {
      const { camera } = request;
      if (camera === 'current') throw new Error('serverView: the server has no camera of a user; name a view');
      const { model, bodies, cutAway } = pictureModel(request);
      const { rgb, scale } = rasterPicture(model, camera, request.width, request.height);
      const base64 = toBase64(pngOf(rgb, request.width, request.height, options.deflater));
      return { base64, width: request.width, height: request.height, scale, bodies, cutAway, drawnBy: 'server' };
    },
  };
}
