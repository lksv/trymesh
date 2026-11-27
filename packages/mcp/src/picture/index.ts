// A picture of the model (D43) as plain arithmetic, shared by the app and the server
// (`@trymesh/mcp/picture`): what a request draws, the camera fitted to it, and the pose of the
// mechanism. No dependency on Node or on a browser.
export { BACKGROUND, EDGE_COLOR, type Fill, type HalfSpace, type LineSet, PALETTE, type Picture, type PictureCamera, type PictureModel, colorName, keptSegments, loopSegments, pictureModel, pushPolyline, toWorld } from './model';
export { type FittedCamera, fittedCamera, keptSide } from './camera';
export { AS_MODELLED, type BodyPose, type Pose, holdsPose, isIdentity, placePoint, placedBox, placedCorners, placedSegments, poseOf } from './pose';
