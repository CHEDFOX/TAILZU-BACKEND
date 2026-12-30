/**
 * LOOKING AROUND: drag to turn, pinch (or ctrl and the wheel) to come closer, arrow keys for whoever has no pointer, and everything glides to a stop.
 *
 * Our own rather than three's OrbitControls because of where a stage lives, which is in the middle of a page: a finger that moves up or down scrolls the
 * page as it always does, the wheel belongs to the page too, and a button laid over the stage stays a button. The names are the ones OrbitControls uses.
 */
import { Spherical, Vector3 } from "three";
import type { PerspectiveCamera } from "three";
import { follow } from "./motion.js";

export interface Orbit {
  enabled: boolean;
  readonly target: Vector3;
  /** Turns a minute; 0 stands still. */
  autoRotate: number;
  /** The wheel comes closer without ctrl. Then the page does not scroll over the stage. */
  enableZoom: boolean;
  minDistance: number;
  maxDistance: number;
  minPolarAngle: number;
  maxPolarAngle: number;
}

export interface OrbitInside extends Orbit {
  /** Move the camera for this frame. True while it is still moving. */
  step(dt: number, still: boolean): boolean;
  /** The camera was put somewhere: carry on from there. */
  adopt(): void;
  readonly held: boolean;
  dispose(): void;
}

const HANDS_OFF = "a, button, input, select, textarea, label, summary, [role=button], [contenteditable], [data-no-orbit]";

export function createOrbit(host: HTMLElement, camera: PerspectiveCamera, wake: () => void): OrbitInside {
  const target = new Vector3();
  const now = new Spherical(1, Math.PI / 2, 0);
  const goal = new Spherical(1, Math.PI / 2, 0);
  const wrote = new Vector3(Infinity);
  const offset = new Vector3();
  const pointers = new Map<number, { x: number; y: number }>();
  let pinch = 0;
  let flingX = 0;
  let last = 0;

  const o: OrbitInside = {
    enabled: true,
    target,
    autoRotate: 0,
    enableZoom: false,
    minDistance: 0,
    maxDistance: Infinity,
    minPolarAngle: 0.05,
    maxPolarAngle: Math.PI - 0.05,
    get held() {
      return pointers.size > 0;
    },
    adopt() {
      now.setFromVector3(offset.copy(camera.position).sub(target));
      goal.copy(now);
      wrote.copy(camera.position);
    },
    step(dt, still) {
      if (!o.enabled) return false;
      if (camera.position.distanceToSquared(wrote) > 1e-10) o.adopt();
      if (!pointers.size) {
        goal.theta += flingX * dt;
        flingX *= 1 - follow(4.5, dt);
        if (Math.abs(flingX) < 0.002) flingX = 0;
        if (!still && o.autoRotate) goal.theta += (o.autoRotate * Math.PI * 2 * dt) / 60;
      }
      // The limits are for the hand. A page that put the camera beyond them meant it: from there it can only come back.
      goal.phi = Math.min(Math.max(o.maxPolarAngle, now.phi), Math.max(Math.min(o.minPolarAngle, now.phi), goal.phi));
      goal.radius = Math.min(Math.max(o.maxDistance, now.radius), Math.max(Math.min(o.minDistance, now.radius), goal.radius));
      const k = still ? 1 : follow(14, dt);
      now.theta += (goal.theta - now.theta) * k;
      now.phi += (goal.phi - now.phi) * k;
      now.radius += (goal.radius - now.radius) * k;
      const moving = Math.abs(goal.theta - now.theta) + Math.abs(goal.phi - now.phi) + Math.abs(goal.radius / now.radius - 1) > 1e-4;
      if (!moving) now.copy(goal);
      camera.position.setFromSpherical(now).add(target);
      camera.lookAt(target);
      wrote.copy(camera.position);
      return moving || flingX !== 0 || (!still && o.autoRotate !== 0);
    },
    dispose() {
      off.abort();
    },
  };

  const spread = (): number => {
    const [a, b] = [...pointers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };
  const turn = (dx: number, dy: number): void => {
    const per = (Math.PI * 1.6) / Math.max(200, Math.min(host.clientWidth, host.clientHeight));
    goal.theta -= dx * per;
    goal.phi -= dy * per;
    wake();
  };

  const off = new AbortController();
  const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void, more: AddEventListenerOptions = {}): void =>
    host.addEventListener(type, fn, { signal: off.signal, ...more });

  on("pointerdown", (e) => {
    if (!o.enabled || (e.pointerType === "mouse" && e.button !== 0) || (e.target as Element).closest?.(HANDS_OFF)) return;
    if (camera.position.distanceToSquared(wrote) > 1e-10) o.adopt();
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    flingX = 0;
    pinch = spread();
    last = e.timeStamp;
    host.style.cursor = "grabbing";
    wake();
  });
  // On the window: a drag that leaves the stage is still a drag, and nothing is captured, so what lies over the stage keeps its clicks.
  const move = (e: PointerEvent): void => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (pointers.size > 1) {
      const d = spread();
      if (pinch > 0 && d > 0) goal.radius *= pinch / d;
      pinch = d;
      turn(dx / 2, dy / 2);
      return;
    }
    turn(dx, e.pointerType === "touch" && host.style.touchAction === "pan-y" ? 0 : dy);
    const dt = Math.max(1, e.timeStamp - last) / 1000;
    last = e.timeStamp;
    const per = (Math.PI * 1.6) / Math.max(200, Math.min(host.clientWidth, host.clientHeight));
    flingX = flingX * 0.6 + Math.max(-6, Math.min(6, (-dx * per) / dt)) * 0.4;
  };
  const up = (e: PointerEvent): void => {
    if (!pointers.delete(e.pointerId)) return;
    pinch = spread();
    // Held still before letting go: it stays where it was put.
    if (e.timeStamp - last > 80 || e.type === "pointercancel") flingX = 0;
    if (!pointers.size) host.style.cursor = "grab";
    wake();
  };
  window.addEventListener("pointermove", move, { signal: off.signal });
  window.addEventListener("pointerup", up, { signal: off.signal });
  window.addEventListener("pointercancel", up, { signal: off.signal });
  on(
    "wheel",
    (e) => {
      // A pinch on a trackpad arrives as a wheel with ctrl held.
      if (!o.enabled || (!o.enableZoom && !e.ctrlKey)) return;
      e.preventDefault();
      goal.radius *= Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * (e.ctrlKey ? 0.012 : 0.0022));
      wake();
    },
    { passive: false },
  );
  on("keydown", (e) => {
    if (!o.enabled || e.target !== host) return;
    const by = { ArrowLeft: [40, 0], ArrowRight: [-40, 0], ArrowUp: [0, 25], ArrowDown: [0, -25] }[e.key];
    if (by) turn(by[0]!, by[1]!);
    else if (e.key === "+" || e.key === "=") goal.radius *= 0.88;
    else if (e.key === "-") goal.radius /= 0.88;
    else return;
    e.preventDefault();
    wake();
  });
  return o;
}
