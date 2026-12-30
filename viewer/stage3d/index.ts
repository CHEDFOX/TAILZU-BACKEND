/**
 * stage3d: production-quality 3D for a page, from a few lines. What a page imports; see viewer/docs/stage3d.md for the whole of it.
 *
 * It stands on the one `three` the page loads (nothing here brings a second), so anything made with three goes on a stage as it is.
 */
export * as THREE from "three";
export { createStage } from "./stage.js";
export type { Stage, StageOptions, View, ScrollOptions } from "./stage.js";
export { materials } from "./materials.js";
export { shapes, copies, Copies } from "./shapes.js";
export { noise } from "./noise.js";
export { timeline } from "./motion.js";
