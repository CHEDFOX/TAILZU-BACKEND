/**
 * <x0-model src="asset:lamp.glb" alt="A brass desk lamp" poster="asset:lamp.png" spin zoom>: A 3D MODEL ON A PAGE, IN ONE TAG.
 *
 * A page that had to write its own scene (a renderer, lights, a camera that fits, a loop, a phone that can still scroll) got it wrong more often
 * than not: a black box, a model as small as a dot, a page stuck under a finger. So that is written once, here, and a page only says where.
 *
 *   src      the model, as `asset:<name>`
 *   alt      what it is, for a person who cannot see it
 *   poster   a picture shown until the model is drawn, and instead of it where there is no 3D
 *   spin     it turns slowly by itself (never for a person who asked for less motion)
 *   zoom     the wheel and two fingers zoom; left out, they scroll the page as everywhere
 *
 * It fills the box the page gives it (width and height in CSS; 4:3 when none is given), on no background. A drag turns it. The lights and cameras
 * inside the file are left out: they were set for a film's frame, and here they would burn it white. It draws only while it is on the screen.
 */
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

/* eslint-disable @typescript-eslint/no-explicit-any */
export interface Opened { scene: any; animations: any[] }

/**
 * A model's bytes, opened. Its surfaces' pictures go through an <img>: three would fetch them from a blob: address, and this page fetches nothing.
 */
export function openModel(bytes: ArrayBuffer): Promise<Opened> {
  const loader = new GLTFLoader();
  loader.register((parser: any) => {
    parser.textureLoader = new THREE.TextureLoader(parser.options.manager);
    return { name: "X0_surfaces" };
  });
  return loader.parseAsync(bytes, "").then((g: any) => ({ scene: g.scene, animations: g.animations ?? [] }));
}

const FOV = 32;
const STYLE = `:host{display:block;position:relative;width:100%;aspect-ratio:4/3;max-width:100%}
:host([hidden]){display:none}
canvas,img{position:absolute;inset:0;width:100%;height:100%;display:block}
img{object-fit:contain;transition:opacity .35s}
canvas{cursor:grab;opacity:0;transition:opacity .35s}canvas:active{cursor:grabbing}
:host([data-state=drawn]) canvas{opacity:1}:host([data-state=drawn]) img{opacity:0;pointer-events:none}
p{position:absolute;inset:0;margin:0;display:none;align-items:center;justify-content:center;text-align:center;padding:16px;font:14px system-ui,sans-serif;opacity:.7}
:host([data-state=failed]) canvas{display:none}:host([data-state=failed]:not([poster])) p{display:flex}
@media (prefers-reduced-motion:reduce){canvas,img{transition:none}}`;

let read: (src: string) => ArrayBuffer = () => { throw new Error("no files"); };
const settled = new WeakMap<Element, Promise<void>>();

class X0Model extends HTMLElement {
  static observedAttributes = ["src", "alt", "poster", "spin", "zoom"];
  private readonly canvas = document.createElement("canvas");
  private readonly image = document.createElement("img");
  private readonly words = document.createElement("p");
  private renderer: any = null;
  private controls: any = null;
  private stop: (() => void) | null = null;
  private showing = 0;
  private done: () => void = () => undefined;

  constructor() {
    super();
    const style = document.createElement("style");
    style.textContent = STYLE;
    this.attachShadow({ mode: "open" }).append(style, this.image, this.canvas, this.words);
    settled.set(this, new Promise((r) => { this.done = r; }));
  }

  connectedCallback(): void {
    this.setAttribute("role", "img");
    this.dress();
    void this.show();
  }

  disconnectedCallback(): void { this.clear(); }

  attributeChangedCallback(name: string, was: string | null, now: string | null): void {
    if (!this.isConnected || was === now) return;
    if (name === "src") void this.show();
    else this.dress();
  }

  /** What can change without opening the model again. */
  private dress(): void {
    const alt = this.getAttribute("alt") ?? "";
    this.setAttribute("aria-label", alt || "3D model");
    this.words.textContent = alt;
    this.image.alt = "";
    const poster = this.getAttribute("poster");
    if (poster && /^(?:data:image\/|blob:|https:)/i.test(poster)) this.image.src = poster;
    this.image.style.display = poster ? "" : "none";
    if (this.controls) {
      this.controls.autoRotate = this.hasAttribute("spin") && !matchMedia("(prefers-reduced-motion: reduce)").matches;
      this.controls.enableZoom = this.hasAttribute("zoom");
    }
  }

  private clear(): void {
    this.stop?.();
    this.stop = null;
    this.controls?.dispose();
    this.controls = null;
    this.renderer?.dispose();
    // The browser keeps few 3D screens at once: one that left the page gives its own back.
    this.renderer?.forceContextLoss?.();
    this.renderer = null;
  }

  private async show(): Promise<void> {
    const mine = ++this.showing;
    const src = this.getAttribute("src");
    if (!src) return;
    try {
      const model = await openModel(read(src));
      if (mine !== this.showing || !this.isConnected) return;
      this.stop?.();
      this.draw(model);
      this.dataset.state = "drawn";
    } catch (err) {
      if (mine !== this.showing) return;
      this.dataset.state = "failed";
      this.dispatchEvent(new CustomEvent("x0-model-error", { bubbles: true, detail: String((err as Error)?.message ?? err) }));
    } finally { if (mine === this.showing) this.done(); }
  }

  private draw(model: Opened): void {
    const { canvas } = this;
    if (!this.renderer) {
      this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
      this.renderer.toneMapping = THREE.NeutralToneMapping;
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }
    const renderer = this.renderer;
    const scene = new THREE.Scene();
    const soft = new THREE.PMREMGenerator(renderer);
    scene.environment = soft.fromScene(new RoomEnvironment(), 0.04).texture;
    soft.dispose();

    const extra: any[] = [];
    model.scene.traverse((o: any) => {
      if (o.isLight || o.isCamera) extra.push(o);
      else if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
    });
    for (const o of extra) o.removeFromParent();

    // Any size and any place it was made in, brought to one size in the middle.
    const box = new THREE.Box3().setFromObject(model.scene);
    if (box.isEmpty()) throw new Error("There is nothing in this model.");
    const ball = box.getBoundingSphere(new THREE.Sphere());
    const size = ball.radius || 1;
    const held = new THREE.Group();
    held.add(model.scene);
    model.scene.position.sub(ball.center);
    held.scale.setScalar(1 / size);
    scene.add(held);

    const floor = (box.min.y - ball.center.y) / size;
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), new THREE.ShadowMaterial({ opacity: 0.22 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = floor - 0.002;
    ground.receiveShadow = true;
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(1.6, 3.2, 1.8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -2, right: 2, top: 2, bottom: -2, near: 0.1, far: 9 });
    sun.shadow.radius = 6;
    sun.shadow.bias = -0.0008;
    sun.shadow.normalBias = 0.02;
    scene.add(ground, sun);

    const camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 40);
    const from = new THREE.Vector3(0.75, 0.42, 1).normalize();
    const fit = (): void => {
      const w = this.clientWidth || 1, h = this.clientHeight || 1;
      renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      // The whole of it, in the narrower of the two ways.
      const half = Math.atan(Math.tan((FOV * Math.PI) / 360) * Math.min(1, camera.aspect));
      const away = 1.08 / Math.sin(half);
      const now = camera.position.lengthSq() ? camera.position.clone().normalize() : from;
      camera.position.copy(now.multiplyScalar(away));
      camera.updateProjectionMatrix();
    };
    fit();

    this.controls?.dispose();
    const controls = new OrbitControls(camera, canvas);
    controls.enablePan = false;
    controls.enableDamping = true;
    controls.autoRotateSpeed = 1.4;
    controls.minDistance = 1.6;
    controls.maxDistance = 9;
    controls.minPolarAngle = 0.15;
    controls.maxPolarAngle = Math.PI * 0.56;
    // A finger going up or down the page is still scrolling it.
    canvas.style.touchAction = "pan-y";
    this.controls = controls;
    this.dress();

    const mixer = model.animations.length ? new THREE.AnimationMixer(model.scene) : null;
    for (const clip of model.animations) mixer?.clipAction(clip).play();

    let seen = true, on = 0, dirty = true, last = performance.now();
    const frame = (now: number): void => {
      on = seen ? requestAnimationFrame(frame) : 0;
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      mixer?.update(dt);
      if (!controls.update(dt) && !dirty && !mixer) return;
      dirty = false;
      renderer.render(scene, camera);
    };
    const go = (): void => { if (!on && seen) { last = performance.now(); on = requestAnimationFrame(frame); } };
    const size$ = new ResizeObserver(() => { fit(); dirty = true; go(); });
    const view$ = new IntersectionObserver((es) => { seen = es[es.length - 1]!.isIntersecting; go(); });
    size$.observe(this);
    view$.observe(this);
    renderer.render(scene, camera);
    go();
    this.stop = () => { seen = false; cancelAnimationFrame(on); on = 0; size$.disconnect(); view$.disconnect(); scene.environment?.dispose?.(); };
  }
}

/** The tag, known to this page with these files, and every one already on it drawn (or `ms` gone by). */
export async function defineModel(files: (src: string) => ArrayBuffer, ms: number): Promise<void> {
  read = files;
  if (!customElements.get("x0-model")) customElements.define("x0-model", X0Model);
  const all = [...document.querySelectorAll("x0-model[src]")].map((el) => settled.get(el));
  await Promise.race([Promise.all(all), new Promise((r) => setTimeout(r, ms))]);
}
