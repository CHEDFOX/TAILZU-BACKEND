/**
 * WHAT A MODEL IS TOLD ABOUT `stage3d`, the 3D kit an artifact may import (viewer/stage3d/, viewer/docs/stage3d.md).
 *
 * Written from raw three.js, a page's 3D comes out as it does everywhere: grey plastic under one lamp, no shadow, blurred on a phone, hot in the hand. The kit does
 * all of that by itself, so what is worth telling a model is short: that it is there, what is already done (so it is not done again, worse), and the names.
 * Whether a page wants 3D at all, and what it should look like, is the model's to say.
 *
 * It goes where a page is written (service.ts generate, edit.ts editWhole, the artifact_create tool), and with a change to part of a page only when that page
 * already stands on the kit. Every name in it is one the kit has: tests/artifacts-stage3d.test.ts reads them out and looks them up in the kit's source.
 */
import type { ArtifactType } from "./protocol.js";

export const STAGE3D_GUIDE = `For 3D use stage3d, a kit on three (anything made with THREE goes on it):
import { createStage, materials, shapes, copies, noise, THREE } from "stage3d";
const stage = createStage(element or selector, options); stage.add(new THREE.Mesh(shapes.box(1, 1, 1, .08), materials.metal({ color: "gold" })));
Already done: lights, soft shadows, reflections, tone mapping, floor shadow, framing, dragging, resize, pausing, slow devices, Reduce Motion, no WebGL. The element needs a height; its children lie over the picture. React: create in useEffect, return () => stage.dispose().
options: camera [x,y,z], target, fov, light studio|soft|daylight|sunset|night, background (CSS, [centre, edge] or "scene" for its sky; none: the page shows through), ground true|false|material, groundY, controls, autoRotate (turns a minute), bloom 0..1, fog [near, far], label.
stage: add, remove, onFrame((seconds, dt) => ), focus(object, blur 0..1) a lens, view({ camera, target } or object, seconds), animate(seconds, k => ), pick(event), scroll({ track, frames: [{ at: 0..1, camera, target, blur, anyNumber }], onProgress(p, values) }) pinned while track scrolls past, scene, camera, key (the main light), bloom, exposure.
materials take color, roughness, size and need no textures: metal (gold, silver, copper, brass, steel, chrome; brushed, hammered 0..1), carPaint, plastic, rubber, ceramic (speckle), glass (thickness), wood (dark, grain x|y|z, boards), marble (veins), granite, terrazzo (chips), concrete, brick (mortar), tiles (tile [w,h], grout), fabric, velvet, leather, rust (amount), wax (glow), skin, earth (rock, snow, snowline), water (deep, waves), glow (power).
shapes: box(w, h, d, round), cylinder(top, bottom, h, round), lathe([[radius, y]]), extrude([[x, y]] or THREE.Shape, depth, round), tube([[x, y, z]], radius), terrain(size, detail, (x, z) => height).
copies(geometry, material, count, (copy, i) => { copy.position, rotation, scale, color }) draws thousands as one.`;

/** The kit's guide for a page that is being written; the other types cannot run it. */
export const guideFor = (type: ArtifactType): string => (type === "html" || type === "react" ? STAGE3D_GUIDE : "");

/** The kit's guide for a change to part of a page: only when the page is made with it. */
export const guideIfUsed = (type: ArtifactType, content: string): string => (/["']stage3d["']/.test(content) ? guideFor(type) : "");
