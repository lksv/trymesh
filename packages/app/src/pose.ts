// The pose of the mechanism in the view (D49): the module is shared with the server's picture and
// lives in `@trymesh/mcp/picture` (`packages/mcp/src/picture/pose.ts`); the app reads it here.
export { AS_MODELLED, type BodyPose, type Pose, holdsPose, isIdentity, placePoint, placedBox, placedCorners, placedSegments, poseOf } from '@trymesh/mcp/picture';
