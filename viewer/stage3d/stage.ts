/**
 * THE STAGE: one call that gives a page a place to put three-dimensional things, with everything around them done the way a finished product does it.
 *
 *   const stage = createStage("#shoe", { light: "studio" });
 *   stage.add(new THREE.Mesh(shapes.box(1, 1, 1, .1), materials.metal({ color: "gold" })));
 *
 * That alone is lit, casts a soft shadow, stands on a floor, is framed whole on a phone and on a desk, turns under a finger, keeps the page's own background
 * behind it, and draws only when something changed. Everything else (a lens, glow, scroll, copies) is there when the page wants it and costs nothing when not.
 *
 * What it promises about the device it runs on:
 *   - it draws only when it can be seen and only when something moved, by looking at the scene itself, so a page never has to say "draw";
 *   - it steps its own quality down when frames are slow (quality.ts);
 *   - with Reduce Motion on, time stands still: nothing turns or floats by itself, and moves the person asked for arrive at once;
 *   - without WebGL there is a plain sentence where the picture would be, and the rest of the page works;
 *   - a stage taken out of the page lets go of everything by itself, whether or not dispose() was called: browsers allow only a few.
 */
import {
  BasicShadowMap, Box3, CircleGeometry, Color, DoubleSide, FrontSide, InstancedMesh, Mesh, NoToneMapping, PerspectiveCamera, Quaternion, Raycaster, SRGBColorSpace, Scene, ShadowMaterial, Sphere, Spherical, Vector2,
  Vector3, WebGLRenderer,
} from "three";
import type { BufferAttribute, DirectionalLight, Intersection, Material, MeshStandardMaterial, Object3D, WebGLRenderTarget } from "three";
import { createContact, type Contact } from "./contact.js";
import { LIGHTS, aimKey, makeKey, makeSurrounding, softShadows, type Extent, type LightName, type Lighting } from "./light.js";
import { EASES, clamp01, follow, timeline, type Ease, type Frame, type Value } from "./motion.js";
import { createOrbit, type Orbit } from "./orbit.js";
import { createPicture, lightFor, type Film, type Picture } from "./post.js";
import { LEVELS, createGovernor } from "./quality.js";

type P3 = readonly [number, number, number];

export interface StageOptions {
  /** Where the camera stands and what it looks at. Without them the stage frames what is in it. */
  camera?: P3;
  target?: P3;
  /** The angle of view, in degrees, of the shorter side: on a tall phone the same things stay in the picture. */
  fov?: number;
  light?: LightName;
  /** Any CSS background; two colours for a gradient from the middle; "scene" to see the light's own surroundings (a sky). Without it the page shows through. */
  background?: string | readonly [string, string];
  /** true: only a shadow on the page. A material: a real floor that fades out at its edge. false: nothing. */
  ground?: boolean | Material;
  /** The height of the floor; by itself it is under the lowest thing. */
  groundY?: number;
  /** Turned by dragging. "zoom": the wheel comes closer too (and does not scroll the page). */
  controls?: boolean | "zoom";
  /** Turns a minute. */
  autoRotate?: number;
  /** 0..1: how much of what is brighter than white spills over. */
  bloom?: number;
  /** [from, to]: the distances from the camera over which things fade into the background. */
  fog?: readonly [number, number];
  film?: Film;
  /** Brightness; 1 as made. */
  exposure?: number;
  /** What the picture shows, for someone who cannot see it. */
  label?: string;
  /** "auto" (the default) follows the device. A number (0 best .. 5) stays there. */
  quality?: "auto" | number;
}

export interface View {
  camera?: P3 | Vector3;
  target?: P3 | Vector3;
  fov?: number;
}

export interface ScrollOptions {
  /** The element that holds the stage's element and what scrolls over it. Without it, the stage's parent. */
  track?: string | Element;
  frames: readonly Frame[];
  /** progress 0..1 and what every name in the frames is worth there. */
  onProgress?: (progress: number, values: Record<string, Value>) => void;
}

export interface Stage {
  readonly scene: Scene;
  readonly camera: PerspectiveCamera;
  /** The main light: the one that throws the shadows. */
  readonly key: DirectionalLight;
  readonly controls: Orbit;
  /** Null when this device cannot draw. */
  readonly renderer: WebGLRenderer | null;
  /** Reduce Motion is on. */
  readonly still: boolean;
  /** Where the scroll is, 0..1. */
  readonly progress: number;
  /** The quality it draws at now: 0 the best, 5 the lightest. */
  readonly quality: number;
  bloom: number;
  exposure: number;
  add(...objects: Object3D[]): Stage;
  remove(...objects: Object3D[]): Stage;
  /** Called before every frame with the seconds it has been running and since the last frame. Returns a function that stops it. */
  onFrame(fn: (time: number, dt: number) => void): () => void;
  /** The lens: sharp on this, soft before and behind. null: all sharp. */
  focus(on: Object3D | P3 | null, blur?: number): Stage;
  /** Move the camera, or frame an object. */
  view(to: View | Object3D, seconds?: number): Stage;
  /** One movement: k runs from 0 to 1 over the seconds, eased. */
  animate(seconds: number, fn: (k: number) => void, ease?: Ease): Promise<void>;
  /** Pin the stage and play the frames by scrolling. */
  scroll(options: ScrollOptions): Stage;
  /** What is under a pointer event, or null. */
  pick(event: { clientX: number; clientY: number }): Intersection | null;
  dispose(): void;
}

const MOST_PIXELS = 5.2e6;
const vec = (p: P3 | Vector3): Vector3 => (p instanceof Vector3 ? p.clone() : new Vector3(p[0], p[1], p[2]));
const isObject = (v: unknown): v is Object3D => !!v && (v as Object3D).isObject3D === true;
const stages = new WeakMap<Element, Stage>();

/** The viewer holds its "it is drawn" until these have settled, so a picture taken of the page has the scene in it. */
const PENDING = Symbol.for("tz.pending");
function pending(p: Promise<unknown>): void {
  const g = globalThis as { [PENDING]?: Set<Promise<unknown>> };
  const set = (g[PENDING] ??= new Set());
  set.add(p);
  void p.finally(() => set.delete(p));
}

function find(el: string | Element | null | undefined, what: string): HTMLElement {
  const found = typeof el === "string" ? document.querySelector(el) : el;
  if (!(found instanceof HTMLElement)) {
    throw new Error(`${what} needs an element of the page, and got ${typeof el === "string" ? `"${el}", which matches nothing` : String(el)}. Call it after the element exists (in React, in useEffect with a ref).`);
  }
  return found;
}

const backgroundOf = (b: string | readonly [string, string]): string =>
  typeof b === "string" ? b : `radial-gradient(ellipse 75% 70% at 50% 42%, ${b[0]}, ${b[1]})`;

/** The colour the page has behind an element, as it is on the screen. */
function behind(el: Element): Color {
  for (let e: Element | null = el; e; e = e.parentElement) {
    const s = getComputedStyle(e);
    const from = /rgba?\([^)]+\)/g;
    const found = s.backgroundImage !== "none" ? s.backgroundImage.match(from) : null;
    const list = (found ?? [s.backgroundColor]).map((c) => c.match(/[\d.]+/g)!.map(Number)).filter((c) => (c[3] ?? 1) > 0.5);
    if (list.length) {
      const mean = [0, 1, 2].map((i) => list.reduce((n, c) => n + c[i]!, 0) / list.length / 255);
      return new Color().setRGB(mean[0]!, mean[1]!, mean[2]!, SRGBColorSpace);
    }
  }
  return new Color(matchMedia("(prefers-color-scheme: dark)").matches && document.documentElement.dataset.theme !== "light" ? "#121212" : "#ffffff");
}

export function createStage(element: string | Element | null, options: StageOptions = {}): Stage {
  const host = find(element, "createStage");
  // The same element again (React runs an effect twice, a script is run again): the new one takes its place.
  stages.get(host)?.dispose();

  const light: Lighting = LIGHTS[options.light ?? "studio"] ?? LIGHTS.studio;
  const scene = new Scene();
  const camera = new PerspectiveCamera(options.fov ?? 35, 1, 0.1, 100);
  const key = makeKey(light);
  const keyAt = new Vector3(...light.key.at);
  scene.add(key, key.target);
  key.position.copy(keyAt);
  const keyWas = keyAt.clone();

  let fov = options.fov ?? 35;
  let disposed = false;
  let broken = false;
  let lost = false;
  let renderer: WebGLRenderer | null = null;
  let picture: Picture | null = null;
  let contact: Contact | null = null;
  let surrounding: WebGLRenderTarget | null = null;
  const governor = createGovernor(typeof options.quality === "number" ? options.quality : matchMedia("(pointer: coarse)").matches || (navigator.hardwareConcurrency ?? 8) <= 4 ? 1 : 0);
  const auto = typeof options.quality !== "number";
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  let still = calm.matches;

  // ---------------------------------------------------------------------------------------------- the element

  const before = host.getAttribute("style");
  const style = getComputedStyle(host);
  if (style.position === "static") host.style.position = "relative";
  host.style.isolation = "isolate";
  if (options.background && options.background !== "scene") host.style.background = backgroundOf(options.background);
  if (options.background === "scene") host.style.background = light.horizon;
  if (host.clientHeight < 40) {
    // An element with no height of its own would be an empty page. A share of its width, not of the window: the window may be as tall as the page asks for.
    host.style.aspectRatio = "4 / 3";
    host.style.minHeight = "320px";
    host.style.maxHeight = "760px";
  }
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block;z-index:-1;outline:none";
  canvas.setAttribute("aria-hidden", "true");
  host.prepend(canvas);
  if (options.label) {
    host.setAttribute("aria-label", options.label);
    if (!host.hasAttribute("role")) host.setAttribute("role", options.controls === false ? "img" : "application");
  }

  // ---------------------------------------------------------------------------------------------- state of a frame

  let raf = 0;
  let last = 0;
  let time = 0;
  let drewLast = false;
  let wanted = true;
  let seen = true;
  let onPage = false;
  let goneAt = 0;
  let resized = true;
  let framed = !!options.camera;
  let frames = 0;
  let bloom = options.bloom ?? 0;
  let exposure = options.exposure ?? 1;
  const runs = new Set<(t: number, dt: number) => void>();
  const moves = new Set<(dt: number) => void>();
  const extent: Extent = { box: new Box3(), center: new Vector3(), radius: 0 };
  let extentAt = -Infinity;
  let floorY = 0;
  let floor: Mesh | null = null;
  let mark = NaN;
  let focusOn: Object3D | Vector3 | null = null;
  let blur = 0;
  let blurNow = 0;
  let sharpAt = 0;
  let deep = 0;
  let scrolled: ((dt: number) => boolean) | null = null;
  let progress = 0;
  let firstFrame: (() => void) | undefined;
  let waited = 0;
  pending(new Promise<void>((r) => (firstFrame = r)));
  const drawn = (): void => {
    firstFrame?.();
    firstFrame = undefined;
  };

  const wake = (): void => {
    wanted = true;
    if (!raf && !disposed && seen && !document.hidden) raf = requestAnimationFrame(tick);
  };

  const orbit = createOrbit(host, camera, wake);
  orbit.autoRotate = options.autoRotate ?? 0;
  orbit.enableZoom = options.controls === "zoom";
  const turning = options.controls !== false;
  if (options.target) orbit.target.set(...options.target);
  if (options.camera) camera.position.set(...options.camera);
  else camera.position.set(3, 2, 5);
  camera.lookAt(orbit.target);
  orbit.adopt();
  if (turning) {
    host.tabIndex = host.tabIndex >= 0 ? host.tabIndex : 0;
    host.style.cursor = "grab";
  }

  // ---------------------------------------------------------------------------------------------- drawing: made late, so a stage thrown away at once costs nothing

  function build(): void {
    if (renderer || broken || disposed) return;
    try {
      softShadows();
      renderer = new WebGLRenderer({ canvas, alpha: true, antialias: false, powerPreference: "high-performance", stencil: false, depth: false });
    } catch {
      broken = true;
      noPicture();
      drawn();
      return;
    }
    renderer.toneMapping = NoToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = BasicShadowMap;
    renderer.setClearColor(0x000000, 0);
    // Glass is drawn over a picture of what is behind it, which three clears to a pale grey when the canvas is see-through. Behind it is the page: use its colour.
    const setClear = renderer.setClearColor.bind(renderer);
    renderer.setClearColor = (color, alpha) => {
      if (color === 0xffffff && alpha === 0.5) setClear(glassSees(), 1);
      else setClear(color, alpha);
    };
    canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      lost = true;
    });
    canvas.addEventListener("webglcontextrestored", () => {
      lost = false;
      furnish();
      resized = true;
      mark = NaN;
      wake();
    });
    furnish();
  }

  /** What is made on the graphics chip, and has to be made again when it is taken away (a phone does that to a page in the background). */
  function furnish(): void {
    surrounding?.dispose();
    const own = typeof options.ground === "object" ? (options.ground as MeshStandardMaterial).color : undefined;
    surrounding = makeSurrounding(renderer!, light, own ?? (options.background === "scene" ? new Color(light.ground) : behind(host)));
    scene.environment = surrounding.texture;
    if (options.background === "scene") scene.background = surrounding.texture;
    picture?.dispose();
    picture = createPicture(renderer!);
    if (contact) {
      scene.remove(contact.plane);
      contact.dispose();
      contact = null;
    }
    if (options.ground !== false) {
      contact = createContact(renderer!, light.contact);
      scene.add(contact.plane);
    }
    if (extent.radius > 0) layFloor();
  }

  let glass: Color | null = null;
  function glassSees(): Color {
    if (glass) return glass;
    const c = options.background === "scene" ? new Color(light.horizon).multiplyScalar(light.ambient) : behind(host);
    if (options.background !== "scene") for (const k of ["r", "g", "b"] as const) c[k] = lightFor(c[k], film, exposure * light.exposure);
    return (glass = c);
  }
  const film: Film = options.film ?? "true";

  function noPicture(): void {
    canvas.remove();
    const p = document.createElement("p");
    p.textContent = "This device cannot show 3D here (WebGL is turned off or not available).";
    p.style.cssText = "position:absolute;inset:0;z-index:-1;margin:0;display:grid;place-content:center;text-align:center;padding:1.5rem;font:inherit;font-size:.95rem;opacity:.7";
    p.setAttribute("data-stage-message", "");
    host.prepend(p);
  }

  // ---------------------------------------------------------------------------------------------- what is in the scene

  const known = new WeakSet<Object3D>();
  /** Everything throws and takes shadows, except light itself and glass. `mesh.userData.shadow = false` opts out. */
  function shadowsOf(o: Object3D): void {
    known.add(o);
    const m = o as Mesh;
    if (!m.isMesh || o.userData.stage) return;
    const material = (Array.isArray(m.material) ? m.material[0] : m.material) as MeshStandardMaterial & { transmission?: number };
    if (o.userData.shadow === false || !material) return;
    const lamp = material.emissiveIntensity > 0 && material.emissive && material.emissive.r + material.emissive.g + material.emissive.b > 0 && material.color.r + material.color.g + material.color.b === 0;
    const clearThrough = (material.transmission ?? 0) > 0.5 || (material.transparent && material.opacity < 0.5);
    if (!lamp && !clearThrough) m.castShadow = true;
    // The side the light falls on throws the shadow: how far that is from the floor is what says how soft the shadow is.
    for (const one of Array.isArray(m.material) ? m.material : [m.material]) one.shadowSide ??= one.side === DoubleSide ? DoubleSide : FrontSide;
    if (!lamp) m.receiveShadow = true;
  }

  /** One number for how the scene is now. It is worked out before every frame, and a frame is drawn when it differs: no page has to say that it changed something. */
  function look(): number {
    let h = 1;
    const add = (v: number): void => {
      h = (h * 1.0000471 + v * 1.618) % 1e9;
    };
    scene.updateMatrixWorld();
    scene.traverseVisible((o) => {
      if (!known.has(o)) shadowsOf(o);
      if (o.userData.stage) return;
      const e = o.matrixWorld.elements;
      for (let i = 0; i < 15; i++) add(e[i]! * (i + 1.37));
      add(o.id);
      const m = o as Mesh & InstancedMesh & { intensity?: number };
      if (m.geometry) add(m.geometry.id + ((m.geometry.attributes?.position as BufferAttribute | undefined)?.version ?? 0));
      if (m.instanceMatrix) add(m.instanceMatrix.version + (m.instanceColor?.version ?? 0) + m.count);
      if (m.morphTargetInfluences) for (const v of m.morphTargetInfluences) add(v);
      if (m.intensity !== undefined) add(m.intensity);
      if (!m.material) return;
      for (const one of Array.isArray(m.material) ? m.material : [m.material]) {
        const p = one as MeshStandardMaterial & { id: number };
        add(p.id + p.version + p.opacity * 3.1);
        if (p.color) add(p.color.r * 7 + p.color.g * 11 + p.color.b * 13);
        if (p.emissive) add((p.emissive.r * 7 + p.emissive.g * 11 + p.emissive.b * 13) * p.emissiveIntensity);
        if (p.roughness !== undefined) add(p.roughness * 5 + p.metalness * 3);
        if (p.map) add(p.map.version);
      }
    });
    return h;
  }

  const _box = new Box3();
  const _ball = new Sphere();
  function measure(only?: Object3D): Box3 {
    const all = new Box3();
    (only ?? scene).traverseVisible((o) => {
      const m = o as Mesh & InstancedMesh;
      if (!m.geometry || o.userData.stage) return;
      if (m.isInstancedMesh) {
        if (!m.boundingBox) m.computeBoundingBox();
        _box.copy(m.boundingBox!);
      } else {
        if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
        _box.copy(m.geometry.boundingBox!);
      }
      if (!_box.isEmpty()) all.union(_box.applyMatrix4(o.matrixWorld));
    });
    return all;
  }

  /** How much room the things take. It is kept while they move about inside it: a shadow map that is refitted every frame crawls. */
  function fit(now: number): void {
    if (extent.radius > 0 && now - extentAt < 200) return;
    extentAt = now;
    const box = measure();
    if (box.isEmpty()) return;
    box.getBoundingSphere(_ball);
    const r = Math.max(_ball.radius, 1e-3);
    const inside = _ball.center.distanceTo(extent.center) + r <= extent.radius * 1.001 && r > extent.radius * 0.55;
    if (extent.radius > 0 && inside) return;
    // The first time exactly; when they turned out to move, with room to spare.
    const room = extent.radius > 0 ? 1.12 : 1;
    if (extent.radius === 0) floorY = options.groundY ?? (box.min.y >= -r * 0.01 ? 0 : box.min.y);
    extent.box.copy(box);
    extent.center.copy(_ball.center);
    extent.radius = r * room;
    layFloor();
  }

  function layFloor(): void {
    if (options.ground === false || !contact) return;
    const r = extent.radius;
    const own = typeof options.ground === "object" ? options.ground : null;
    if (!floor) {
      const g = new CircleGeometry(1, 96);
      g.rotateX(-Math.PI / 2);
      const caught = own ?? new ShadowMaterial({ opacity: light.shade, depthWrite: true });
      floor = new Mesh(g, caught);
      floor.userData.stage = true;
      floor.receiveShadow = true;
      floor.renderOrder = -2;
      floor.name = "floor";
      scene.add(floor);
    }
    floor.scale.set(r * 9, 1, r * 9);
    floor.position.set(extent.center.x, floorY - r * 0.0005, extent.center.z);
    contact.place(extent, floorY);
    orbit.maxPolarAngle = Math.min(orbit.maxPolarAngle, Math.PI / 2 - 0.02);
  }

  // ---------------------------------------------------------------------------------------------- the camera

  /** The angle is that of the shorter side, so what was framed on a wide screen is still in the picture on a tall one. */
  const upright = (angle: number): number => (camera.aspect >= 1 ? angle : (2 * Math.atan(Math.tan((angle * Math.PI) / 360) / camera.aspect) * 180) / Math.PI);

  function around(box: Box3, from: Vector3): { camera: Vector3; target: Vector3 } {
    const target = box.getCenter(new Vector3());
    const half = (fov * Math.PI) / 360;
    // As near as every corner of the box allows, seen from there.
    const back = from.clone().normalize();
    const side = new Vector3(0, 1, 0).cross(back).normalize();
    const up = back.clone().cross(side);
    let distance = 0;
    for (let i = 0; i < 8; i++) {
      const c = new Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).sub(target);
      distance = Math.max(distance, c.dot(back) + Math.max(Math.abs(c.dot(side)) / Math.max(1, camera.aspect), Math.abs(c.dot(up)) * Math.min(1, camera.aspect)) / Math.tan(half));
    }
    return { camera: target.clone().addScaledVector(back, distance * 1.16), target };
  }

  const _a = new Spherical(), _b = new Spherical(), _v = new Vector3();
  /** Between two views the camera goes round what it looks at, not through it. */
  function between(a: { camera: Vector3; target: Vector3; fov: number }, b: { camera: Vector3; target: Vector3; fov: number }, k: number): void {
    orbit.target.lerpVectors(a.target, b.target, k);
    _a.setFromVector3(_v.copy(a.camera).sub(a.target));
    _b.setFromVector3(_v.copy(b.camera).sub(b.target));
    let turn = _b.theta - _a.theta;
    turn -= Math.round(turn / (Math.PI * 2)) * Math.PI * 2;
    _a.theta += turn * k;
    _a.phi += (_b.phi - _a.phi) * k;
    _a.radius *= (_b.radius / _a.radius) ** k;
    camera.position.setFromSpherical(_a).add(orbit.target);
    camera.lookAt(orbit.target);
    fov = a.fov + (b.fov - a.fov) * k;
    orbit.adopt();
    noteCamera();
  }

  /**
   * A page may move the camera itself (`stage.camera.position.set(…)`, `lookAt`), as it would with three alone. Then that is the view, and it is turned from there:
   * the stage no longer frames by itself, and what the page made it look at is what it turns around.
   */
  const cameraWas = { position: new Vector3(), quaternion: new Quaternion(), target: new Vector3() };
  function noteCamera(): void {
    cameraWas.position.copy(camera.position);
    cameraWas.quaternion.copy(camera.quaternion);
    cameraWas.target.copy(orbit.target);
  }
  function pageMovedCamera(): boolean {
    const placed = !cameraWas.position.equals(camera.position), turned = !cameraWas.quaternion.equals(camera.quaternion), aimed = !cameraWas.target.equals(orbit.target);
    if (!placed && !turned && !aimed) return false;
    framed = true;
    if (turned && !aimed) {
      const away = Math.max(1e-3, camera.position.distanceTo(orbit.target));
      orbit.target.copy(camera.position).addScaledVector(camera.getWorldDirection(_v), away);
    } else if (!options.target && !aimed && extent.radius === 0) {
      // Only the place was given: it looks at what is there.
      scene.updateMatrixWorld();
      const box = measure();
      if (!box.isEmpty()) box.getCenter(orbit.target);
    }
    camera.lookAt(orbit.target);
    orbit.adopt();
    noteCamera();
    return true;
  }
  noteCamera();

  // ---------------------------------------------------------------------------------------------- one frame

  /** A page's own function that throws is stopped, and said once: not sixty times a second. */
  function guard<T extends unknown[]>(set: Set<(...a: T) => void>, fn: (...a: T) => void, ...a: T): void {
    try {
      fn(...a);
    } catch (e) {
      set.delete(fn);
      reportError(e);
    }
  }

  function tick(now: number): void {
    raf = 0;
    if (disposed) return;
    if (!host.isConnected) {
      if (onPage) goneAt ||= now;
      if (goneAt && now - goneAt > 1000) return dispose();
      raf = requestAnimationFrame(tick);
      return;
    }
    onPage = true;
    goneAt = 0;
    const gap = last ? now - last : 0;
    const dt = Math.min(0.1, gap / 1000);
    last = now;
    if (drewLast && gap && auto && governor.frame(gap)) resized = true;

    let moving = wanted;
    wanted = false;
    if (runs.size) {
      if (!still) time += dt;
      for (const fn of runs) guard(runs, fn, time, still ? 0 : dt);
      moving ||= !still;
    }
    if (pageMovedCamera()) moving = true;
    if (moves.size) {
      for (const fn of moves) guard(moves, fn, dt);
      moving = true;
    }
    if (scrolled?.(dt)) moving = true;

    const next = look();
    const changed = next !== mark;
    const empty = extent.radius === 0;
    if (changed) {
      mark = next;
      moving = true;
      fit(now);
    }
    if (extent.radius > 0) {
      if (!framed && (empty || resized)) {
        // Framed by the stage: again when the picture changes shape (a phone is turned), from wherever it was turned to.
        camera.aspect = Math.max(1, host.clientWidth) / Math.max(1, host.clientHeight);
        const v = around(measure(), empty ? new Vector3(0.62, 0.42, 1) : _v.copy(camera.position).sub(orbit.target).clone());
        orbit.target.copy(v.target);
        camera.position.copy(v.camera);
        orbit.adopt();
      }
      if (turning && !scrolled && orbit.step(dt, still)) moving = true;
    }
    if (focusOn || blurNow > 0) {
      const to = focusOn ? distanceTo(focusOn) : sharpAt;
      const k = still || !sharpAt ? 1 : follow(5, dt);
      sharpAt += (to - sharpAt) * k;
      const goal = focusOn ? blur : 0;
      blurNow = Math.abs(goal - blurNow) < 0.002 ? goal : blurNow + (goal - blurNow) * k;
      if (Math.abs(to - sharpAt) > 1e-3 * to || blurNow !== goal) moving = true;
    }

    noteCamera();
    drewLast = false;
    if ((moving || resized) && extent.radius > 0) {
      build();
      if (picture && !lost) {
        draw(changed);
        drewLast = moving;
      }
      drawn();
    } else if (firstFrame && extent.radius === 0 && ++waited > 60) drawn(); // nothing is in it (yet)
    if (seen && !document.hidden) raf = requestAnimationFrame(tick);
  }

  const _to = new Vector3(), _way = new Vector3();
  function distanceTo(what: Object3D | Vector3): number {
    camera.updateMatrixWorld();
    deep = 0;
    if (isObject(what)) {
      const b = measure(what);
      if (b.isEmpty()) what.getWorldPosition(_to);
      else {
        b.getSize(_to);
        camera.getWorldDirection(_way);
        deep = (Math.abs(_way.x) * _to.x + Math.abs(_way.y) * _to.y + Math.abs(_way.z) * _to.z) * 0.36;
        b.getCenter(_to);
      }
    } else _to.copy(what);
    return Math.max(camera.near * 1.01, -_to.applyMatrix4(camera.matrixWorldInverse).z);
  }

  function draw(changed: boolean): void {
    const level = LEVELS[governor.level]!;
    if (resized) {
      resized = false;
      const w = Math.max(1, host.clientWidth), h = Math.max(1, host.clientHeight);
      const ratio = Math.min(level.pixels, window.devicePixelRatio || 1, Math.sqrt(MOST_PIXELS / (w * h)));
      renderer!.setPixelRatio(ratio);
      renderer!.setSize(w, h, false);
      renderer!.transmissionResolutionScale = level.glass;
      picture!.setSize(canvas.width, canvas.height, level);
      camera.aspect = w / h;
      changed = true;
      glass = null;
      host.style.touchAction = turning && !scrolled ? (pageScrolls() ? "pan-y" : "none") : "";
      if (!options.background) melt(w, h);
    }
    camera.fov = upright(fov);
    const d = camera.position.distanceTo(extent.center), r = extent.radius;
    camera.near = Math.max(d - r * 1.6, Math.min(d, r) * 0.02, r * 0.004);
    camera.far = d + r * (options.ground === false ? 3 : 11);
    camera.updateProjectionMatrix();

    frames++;
    if (changed) {
      // The page moved the light: that is where it is from now on.
      if (keyWas.distanceToSquared(key.position) > 1e-9) keyAt.copy(key.position).sub(key.target.position);
      aimKey(key, keyAt, extent, level.shadowMap, light.key.softness, level.softShadows);
      keyWas.copy(key.position);
      if (contact && (frames < 3 || frames % level.contactEvery === 0)) contact.draw(scene, [contact.plane, ...(floor ? [floor] : [])]);
    }
    const own = typeof options.ground === "object";
    picture!.draw(scene, camera, {
      bloom,
      corners: 1,
      reach: r * 0.09,
      focus: blurNow > 0 && sharpAt > 0 ? { distance: sharpAt, deep, blur: blurNow } : null,
      fog: options.fog ?? null,
      floor: own ? { x: extent.center.x, z: extent.center.z, from: r * 2.2, to: r * 6 } : null,
      behind: options.background === "scene" ? horizon : null,
      film,
      exposure: exposure * light.exposure,
    });
  }
  const horizon = new Color(light.horizon).multiplyScalar(light.ambient).toArray() as [number, number, number];

  /** On the page's own background the picture has no frame, so nothing in it may be cut off by one: it fades out towards every side that is not the window's. */
  function melt(w: number, h: number): void {
    const r = host.getBoundingClientRect(), wide = document.documentElement.clientWidth;
    const at = (cut: boolean, size: number): number => (cut ? Math.min(48, size * 0.07) : 0);
    const left = at(r.left > 1, w), right = at(r.right < wide - 1, w), top = at(!scrolled && r.top + scrollY > 1, h), bottom = at(!scrolled && h < innerHeight - 1, h);
    const mask = left + right + top + bottom === 0 ? "" : `linear-gradient(to right, transparent, #000 ${left}px calc(100% - ${right}px), transparent), linear-gradient(to bottom, transparent, #000 ${top}px calc(100% - ${bottom}px), transparent)`;
    canvas.style.maskImage = mask;
    canvas.style.maskComposite = mask ? "intersect" : "";
  }

  // ---------------------------------------------------------------------------------------------- the page around it

  const pageScrolls = (): boolean => {
    const s = document.scrollingElement;
    return !!s && s.scrollHeight > s.clientHeight + 4;
  };
  const off = new AbortController();
  const sizes = new ResizeObserver(() => {
    resized = true;
    wake();
  });
  sizes.observe(host);
  const sight = new IntersectionObserver(
    (list) => {
      seen = list[list.length - 1]!.isIntersecting;
      // Further down the page: it is drawn when it comes into view, and nobody has to wait for that.
      if (!seen) drawn();
      last = 0;
      drewLast = false;
      if (seen) wake();
      else if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
        // Off the screen it still looks, now and then, whether it is on the page at all.
        setTimeout(leave, 1500);
      }
    },
    { rootMargin: "120px" },
  );
  sight.observe(host);
  const leave = (): void => {
    if (disposed || seen) return;
    if (onPage && !host.isConnected) dispose();
  };
  document.addEventListener("visibilitychange", () => {
    last = 0;
    drewLast = false;
    wake();
  }, { signal: off.signal });
  calm.addEventListener("change", () => {
    still = calm.matches;
    wake();
  }, { signal: off.signal });
  // The theme changed: what glass sees behind it did too.
  const themes = new MutationObserver(() => {
    glass = null;
    wake();
  });
  themes.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme", "style"] });

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(raf);
    off.abort();
    sizes.disconnect();
    sight.disconnect();
    themes.disconnect();
    orbit.dispose();
    runs.clear();
    moves.clear();
    drawn();
    const freed = new Set<{ dispose(): void }>();
    scene.traverse((o) => {
      const m = o as Mesh & InstancedMesh;
      if (m.geometry) freed.add(m.geometry);
      for (const one of m.material ? (Array.isArray(m.material) ? m.material : [m.material]) : []) {
        freed.add(one);
        for (const v of Object.values(one)) if (v && typeof v === "object" && (v as { isTexture?: boolean }).isTexture) freed.add(v as { dispose(): void });
      }
      if (m.isInstancedMesh) freed.add(m);
    });
    for (const f of freed) f.dispose();
    key.dispose();
    contact?.dispose();
    picture?.dispose();
    surrounding?.dispose();
    if (renderer) {
      renderer.dispose();
      renderer.forceContextLoss();
    }
    canvas.remove();
    host.querySelector("[data-stage-message]")?.remove();
    if (before === null) host.removeAttribute("style");
    else host.setAttribute("style", before);
    if (stages.get(host) === stage) stages.delete(host);
  }

  // ---------------------------------------------------------------------------------------------- what the page is given

  const stage: Stage = {
    scene,
    camera,
    key,
    controls: orbit,
    get renderer() {
      build();
      return renderer;
    },
    get still() {
      return still;
    },
    get progress() {
      return progress;
    },
    get quality() {
      return governor.level;
    },
    get bloom() {
      return bloom;
    },
    set bloom(v) {
      bloom = v;
      wake();
    },
    get exposure() {
      return exposure;
    },
    set exposure(v) {
      exposure = v;
      glass = null;
      wake();
    },
    add(...objects) {
      scene.add(...objects);
      wake();
      return stage;
    },
    remove(...objects) {
      scene.remove(...objects);
      wake();
      return stage;
    },
    onFrame(fn) {
      runs.add(fn);
      wake();
      return () => void runs.delete(fn);
    },
    focus(on, amount = 0.5) {
      focusOn = on === null ? null : isObject(on) ? on : vec(on);
      if (focusOn) blur = clamp01(amount);
      wake();
      return stage;
    },
    view(to, seconds = 1.2) {
      const from = { camera: camera.position.clone(), target: orbit.target.clone(), fov };
      let goal: { camera: Vector3; target: Vector3; fov: number };
      if (isObject(to)) {
        to.updateWorldMatrix(true, true);
        goal = { ...around(measure(to), camera.position.clone().sub(orbit.target)), fov };
      } else goal = { camera: to.camera ? vec(to.camera) : from.camera, target: to.target ? vec(to.target) : from.target, fov: to.fov ?? fov };
      framed = true;
      if (seconds <= 0 || extent.radius === 0) between(from, goal, 1);
      else void stage.animate(seconds, (k) => between(from, goal, k));
      wake();
      return stage;
    },
    animate(seconds, fn, ease = "inOut") {
      return new Promise((done) => {
        let t = still || seconds <= 0 ? 1 : 0;
        const step = (dt: number): void => {
          t = still ? 1 : Math.min(1, t + dt / Math.max(1e-3, seconds));
          fn(EASES[ease](t));
          if (t >= 1) {
            moves.delete(step);
            done();
          }
        };
        moves.add(step);
        wake();
      });
    },
    scroll({ track: where, frames: list, onProgress }) {
      const track = where === undefined ? host.parentElement ?? host : find(where, "stage.scroll");
      const at = timeline(list);
      pin(host, track, Math.max(2, list.length));
      let shown = -1;
      let told = -1;
      const goal = (): number => {
        const a = track.getBoundingClientRect(), b = host.getBoundingClientRect();
        const room = a.height - b.height;
        return room > 1 ? clamp01((b.top - a.top) / room) : 0;
      };
      scrolled = (dt) => {
        const to = goal();
        shown = still || shown < 0 ? to : Math.abs(to - shown) < 2e-4 ? to : shown + (to - shown) * follow(11, dt);
        if (shown === told) return false;
        told = progress = shown;
        const v = at(shown);
        if (Array.isArray(v.target)) orbit.target.set(...(v.target as unknown as P3));
        if (typeof v.fov === "number") fov = v.fov;
        if (typeof v.blur === "number") blur = blurNow = clamp01(v.blur);
        if (typeof v.bloom === "number") bloom = v.bloom;
        if (typeof v.exposure === "number") exposure = v.exposure;
        if (Array.isArray(v.camera)) {
          cameraAt(list, shown, camera.position);
          framed = true;
        }
        camera.lookAt(orbit.target);
        orbit.adopt();
        if (onProgress) {
          try {
            onProgress(shown, v);
          } catch (e) {
            onProgress = undefined;
            reportError(e);
          }
        }
        return true;
      };
      host.style.touchAction = "";
      host.style.cursor = "";
      document.addEventListener("scroll", wake, { capture: true, passive: true, signal: off.signal });
      wake();
      return stage;
    },
    pick(event) {
      const r = host.getBoundingClientRect();
      if (!r.width || !r.height) return null;
      const ray = new Raycaster();
      ray.setFromCamera(new Vector2(((event.clientX - r.left) / r.width) * 2 - 1, 1 - ((event.clientY - r.top) / r.height) * 2), camera);
      return ray.intersectObjects(scene.children, true).find((h) => !h.object.userData.stage && h.object.visible) ?? null;
    },
    dispose,
  };

  /** Between two moments of a scroll the camera, too, goes round. */
  function cameraAt(list: readonly Frame[], p: number, out: Vector3): void {
    const all = [...list].filter((f) => Array.isArray(f.camera)).sort((a, b) => a.at - b.at);
    let i = all.findIndex((f) => f.at > p);
    if (i < 0) i = all.length;
    const a = all[Math.max(0, i - 1)]!, b = all[Math.min(all.length - 1, i)]!;
    if (a === b) return void out.set(...(a.camera as unknown as P3));
    const k = EASES[b.ease ?? "inOut"](clamp01((p - a.at) / (b.at - a.at)));
    const targets = timeline(list);
    const t = (f: Frame): Vector3 => {
      const v = targets(f.at).target;
      return Array.isArray(v) ? new Vector3(...(v as unknown as P3)) : orbit.target.clone();
    };
    const keep = fov;
    between({ camera: vec(a.camera as unknown as P3), target: t(a), fov }, { camera: vec(b.camera as unknown as P3), target: t(b), fov }, k);
    fov = keep;
  }

  stages.set(host, stage);
  wake();
  return stage;
}

/** Make the stage stay while the page scrolls past it: the track is as long as what is in it, or `lengths` screens when there is nothing else. */
function pin(host: HTMLElement, track: HTMLElement, lengths: number): void {
  // Never taller than the screen itself, even in a frame that was made as tall as its page.
  const tall = `min(100vh, ${Math.max(480, window.screen?.height || 1080)}px)`;
  for (let e: HTMLElement | null = track; e && e !== document.body; e = e.parentElement) {
    const s = getComputedStyle(e);
    // `overflow: hidden` on a wrapper stops anything inside it from staying; `clip` looks the same and does not.
    if (/hidden/.test(s.overflowX + s.overflowY) && e.scrollHeight <= e.clientHeight + 1) e.style.overflow = "clip";
  }
  if (getComputedStyle(track).position === "static") track.style.position = "relative";
  Object.assign(host.style, { position: "sticky", top: "0", height: tall, minHeight: "", maxHeight: "", aspectRatio: "", width: "100%", zIndex: "0" });
  const others = [...track.children].filter((c): c is HTMLElement => c instanceof HTMLElement && c !== host);
  if (others.length) {
    host.style.marginBottom = `calc(-1 * ${tall})`;
    if (track.firstElementChild !== host) track.prepend(host);
    for (const c of others) {
      const s = getComputedStyle(c);
      if (s.position === "static") c.style.position = "relative";
      if (s.zIndex === "auto") c.style.zIndex = "1";
    }
  } else if (track.clientHeight < window.innerHeight * 1.5) track.style.height = `calc(${lengths} * ${tall})`;
}
