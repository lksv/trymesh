// A picture of the model (D43) as plain arithmetic, shared by the app and the server
// (`@trymesh/mcp/picture`): what a request draws, the camera fitted to it, and the pose of the
// mechanism; and the view of the server (D82), which draws a picture without the app: the
// rasteriser, the PNG and the capability. No dependency on Node or on a browser.
export { BACKGROUND, CUT_SHADE, EDGE_COLOR, type Fill, type HalfSpace, type LineSet, LINE_APART, LOWEST_SHADE, PALETTE, type Picture, type PictureCamera, type PictureModel, THREAD_COLOR, THREAD_POINTS, colorName, keptSegments, loopSegments, pictureModel, pushPolyline, shadeFloor, threadLines, threadPieces, toWorld } from './model';
export { type FittedCamera, cameraOf, fittedCamera, keptSide, reachedBy } from './camera';
export { AS_MODELLED, type BodyPose, type Pose, holdsPose, isIdentity, placePoint, placedBox, placedCorners, placedSegments, poseOf } from './pose';
export { SHADE_FLOOR, rasterPicture } from './raster';
export { adler32, pngOf, stored, zlibOf } from './png';
export { serverView } from './server-view';
