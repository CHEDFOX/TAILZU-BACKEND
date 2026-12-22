/**
 * XOBE IN THREE DIMENSIONS (docs/talk-door.md "Video call", the 3D stage).
 *
 * One page, drawn by the phone's own web view inside the video call (LiveView). Xobe is BUILT HERE, IN CODE: no model file, no
 * download but this script. He is the Blip everyone knows (one big eye, two antennae, a dotted belly, short arms and legs),
 * made of real materials under real light: a ceramic shell, a glass eye, brushed metal joints.
 *
 * HE ACTS WHAT THE CALL IS DOING. The screen hands the call's phase down (`window.tzLive({ phase, level })`):
 *
 *   idle / ended   stands, breathes, blinks, looks about
 *   connecting     the belly's dots run in a ring; he rocks on his feet
 *   listening      leans in, eye wide, antenna tips lit, the head tilts to the voice
 *   thinking       looks up and away, one hand to his chin, the dots chase
 *   speaking       talks with his hands: open palms, a point, a count; the dots beat like a voice; he nods
 *
 * Nothing here knows the words. The motion is a small set of gestures picked and blended by the clock, so two sentences never
 * look alike and nothing loops visibly. It says { t: "ready" } once the first frame is drawn, and { t: "failed" } if the phone
 * cannot draw 3D, so the screen can put the flat Blip back.
 */
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

const up = (m) => { try { (window.ReactNativeWebView ? window.ReactNativeWebView.postMessage(JSON.stringify(m)) : window.tailzuLive && window.tailzuLive.post ? window.tailzuLive.post(m) : window.parent !== window && window.parent.postMessage(m, "*")); } catch (_) { /* nobody listening */ } };

const PHASES = ["idle", "connecting", "listening", "thinking", "speaking", "ended"];
const q = new URLSearchParams(location.search);
const state = { phase: PHASES.includes(q.get("phase")) ? q.get("phase") : "idle", level: 0 };
/** For a still picture of one moment (the render check): the clock stands at ?t= seconds. */
const frozen = q.has("t") ? Number(q.get("t")) : null;
window.tzLive = (s) => {
  if (!s || typeof s !== "object") return;
  if (typeof s.phase === "string" && PHASES.includes(s.phase)) state.phase = s.phase;
  if (typeof s.level === "number" && isFinite(s.level)) state.level = Math.max(0, Math.min(1, s.level));
};

function start() {
  // Two looks of the same Xobe: ceramic white on a light stage, or graphite with lit edges on a dark one (?look=night).
  const night = q.get("look") === "night";
  if (night) document.body.classList.add("night");
  const canvas = document.getElementById("stage");
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
  camera.position.set(0, 1.25, 6.4);
  const lookAt = new THREE.Vector3(0, 1.42, 0);

  // ---------------------------------------------------------------- light: a key, a cool rim, a warm fill
  const key = new THREE.DirectionalLight(0xffffff, 2.6);
  key.position.set(1.4, 6.2, 3.6);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.near = 1; key.shadow.camera.far = 12;
  key.shadow.camera.left = -2.5; key.shadow.camera.right = 2.5; key.shadow.camera.top = 4; key.shadow.camera.bottom = -1;
  key.shadow.radius = 6; key.shadow.bias = -0.0004;
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x8fd8ff, night ? 5.5 : 2.2); rim.position.set(-3.2, 2.8, -3.4); scene.add(rim);
  const rim2 = new THREE.DirectionalLight(0xff9a5c, night ? 2.4 : 0); rim2.position.set(3.4, 2.2, -3.0); scene.add(rim2);
  const fill = new THREE.DirectionalLight(0xffe2c4, night ? 0.25 : 0.55); fill.position.set(-2.4, 1.2, 3.2); scene.add(fill);

  // ---------------------------------------------------------------- the floor: only his shadow, and a soft pool of light
  const floor = new THREE.Mesh(new THREE.CircleGeometry(4, 64), new THREE.ShadowMaterial({ opacity: 0.16 }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
  const pool = new THREE.Mesh(new THREE.CircleGeometry(1.9, 64), new THREE.MeshBasicMaterial({ color: 0x9bdcf2, transparent: true, opacity: 0.0, depthWrite: false, blending: THREE.AdditiveBlending }));
  pool.rotation.x = -Math.PI / 2; pool.position.y = 0.002; scene.add(pool);

  // ---------------------------------------------------------------- materials
  const shell = night
    ? new THREE.MeshPhysicalMaterial({ color: 0x1d2126, roughness: 0.28, metalness: 0.55, clearcoat: 1, clearcoatRoughness: 0.14 })
    : new THREE.MeshPhysicalMaterial({ color: 0xf2f1ec, roughness: 0.34, metalness: 0.0, clearcoat: 0.7, clearcoatRoughness: 0.22, sheen: 0.3 });
  const dark = new THREE.MeshPhysicalMaterial({ color: night ? 0x08090b : 0x17191c, roughness: 0.3, metalness: 0.15, clearcoat: 1, clearcoatRoughness: 0.12 });
  const metal = new THREE.MeshStandardMaterial({ color: night ? 0x6fd6f5 : 0xb9bec4, roughness: night ? 0.22 : 0.28, metalness: 1, ...(night ? { emissive: 0x0b3a4a, emissiveIntensity: 0.6 } : {}) });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x24272b, roughness: 0.85, metalness: 0 });
  const glow = new THREE.MeshStandardMaterial({ color: 0x0c1418, emissive: 0x57d8ff, emissiveIntensity: 1.2, roughness: 0.4 });
  const tipGlow = glow.clone();
  const iris = new THREE.MeshStandardMaterial({ color: 0x0a2a36, emissive: 0x45d0ff, emissiveIntensity: 1.5, roughness: 0.3 });
  const pupilMat = new THREE.MeshStandardMaterial({ color: 0x030405, roughness: 0.2 });

  const cast = (m) => { m.castShadow = true; m.receiveShadow = true; return m; };
  const mesh = (g, m) => cast(new THREE.Mesh(g, m));
  const group = (...kids) => { const g = new THREE.Group(); kids.forEach((k) => g.add(k)); return g; };

  // ---------------------------------------------------------------- Xobe
  const xobe = new THREE.Group(); scene.add(xobe);
  const hips = new THREE.Group(); hips.position.y = 0.62; xobe.add(hips);

  // The body: an egg, wider at the hips, with a dark collar where the head sits.
  const bodyGeo = new THREE.SphereGeometry(0.52, 64, 48);
  bodyGeo.scale(1, 1.12, 0.92);
  const pos = bodyGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) { const y = pos.getY(i); const k = 1 - 0.16 * Math.max(0, y / 0.58); pos.setX(i, pos.getX(i) * k); pos.setZ(i, pos.getZ(i) * k); }
  bodyGeo.computeVertexNormals();
  const body = mesh(bodyGeo, shell); body.position.y = 0.42;
  const torso = group(body); hips.add(torso);
  const collar = mesh(new THREE.TorusGeometry(0.27, 0.05, 20, 64), metal); collar.rotation.x = Math.PI / 2; collar.position.y = 0.97; torso.add(collar);
  const belt = mesh(new THREE.TorusGeometry(0.505, 0.018, 12, 96), metal); belt.rotation.x = Math.PI / 2; belt.position.y = 0.2; belt.scale.set(1, 0.92, 1); torso.add(belt);

  // The belly: a grid of dots that light as he talks (his voice, where a speaker would be).
  const dots = [];
  const dotGeo = new THREE.SphereGeometry(0.034, 16, 12);
  const rows = [3, 4, 4, 3];
  rows.forEach((n, r) => {
    for (let c = 0; c < n; c++) {
      const m = new THREE.Mesh(dotGeo, glow.clone());
      const x = (c - (n - 1) / 2) * 0.115, y = 0.62 - r * 0.115;
      // on the body's surface: find z on the egg for this x,y
      const ry = (y - 0.42) / (0.52 * 1.12); const k = 1 - 0.16 * Math.max(0, (y - 0.42) / 0.58);
      const rx = x / (0.52 * k); const zz = Math.sqrt(Math.max(0, 1 - ry * ry - rx * rx)) * 0.52 * 0.92 * k;
      m.position.set(x, y, zz - 0.006); m.scale.set(1, 1, 0.45);
      torso.add(m); dots.push({ m, r, c, n });
    }
  });

  // The head: a dark glossy dome with one great eye behind glass.
  const neck = new THREE.Group(); neck.position.y = 1.0; torso.add(neck);
  const head = new THREE.Group(); head.position.y = 0.42; neck.add(head);
  const skull = mesh(new THREE.SphereGeometry(0.46, 64, 48), shell); skull.scale.set(1.04, 0.96, 0.98); head.add(skull);
  head.scale.setScalar(1.16);
  const visor = mesh(new THREE.SphereGeometry(0.4, 64, 48, 0, Math.PI * 2, 0, Math.PI * 0.5), dark);
  visor.rotation.x = Math.PI / 2; visor.position.z = 0.115; visor.scale.set(1, 1, 0.92); head.add(visor);
  const ring = mesh(new THREE.TorusGeometry(0.335, 0.028, 20, 80), metal); ring.position.z = 0.33; head.add(ring);
  // THE EYE: a lit iris on the dark glass, lying on its curve. It looks about by turning on the dome's own centre, widens when
  // he listens, and closes to a line when he blinks.
  const eye = new THREE.Group(); eye.position.z = 0.115; head.add(eye);
  const look = new THREE.Group(); eye.add(look);
  const cap = (r, angle, mat) => { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 48, 24, 0, Math.PI * 2, 0, angle), mat); m.rotation.x = Math.PI / 2; m.scale.set(1, 1, 0.92); return m; };
  const halo = cap(0.402, 0.66, new THREE.MeshStandardMaterial({ color: 0x06141a, emissive: 0x2bb8e6, emissiveIntensity: 0.35, roughness: 0.5 })); look.add(halo);
  const irisM = cap(0.404, 0.56, iris); look.add(irisM);
  const pupil = cap(0.406, 0.27, pupilMat); look.add(pupil);
  const glintG = new THREE.Group(); glintG.rotation.set(-0.2, 0.2, 0); look.add(glintG);
  glintG.add(cap(0.409, 0.075, new THREE.MeshBasicMaterial({ color: 0xffffff })));
  const lidTop = null, lidBot = null;

  // Antennae: one tall and straight-ish, one that curls, as he has always had; their tips are lamps.
  const antenna = (pts, r) => {
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
    const g = new THREE.Group();
    g.add(mesh(new THREE.TubeGeometry(curve, 40, r, 12, false), dark));
    const tip = mesh(new THREE.SphereGeometry(r * 2.3, 24, 16), tipGlow.clone());
    const e = pts[pts.length - 1]; tip.position.set(e[0], e[1], e[2]); g.add(tip); g.userData.tip = tip;
    const base = mesh(new THREE.CylinderGeometry(r * 2.1, r * 2.6, 0.05, 20), metal); base.position.set(pts[0][0], pts[0][1], pts[0][2]); g.add(base);
    return g;
  };
  const antL = antenna([[0, 0, 0], [-0.02, 0.2, 0], [-0.05, 0.42, 0.01], [-0.06, 0.62, 0.02]], 0.022);
  antL.position.set(-0.17, 0.4, 0); head.add(antL);
  const antR = antenna([[0, 0, 0], [0.03, 0.16, 0], [0.1, 0.3, 0], [0.2, 0.36, 0], [0.27, 0.3, 0.01], [0.26, 0.22, 0.01]], 0.022);
  antR.position.set(0.16, 0.41, 0); head.add(antR);

  // Arms: shoulder, upper arm, elbow, forearm, a mitten hand with a thumb.
  const arm = (side) => {
    const shoulder = new THREE.Group(); shoulder.position.set(side * 0.5, 0.74, 0.02);
    shoulder.add(mesh(new THREE.SphereGeometry(0.085, 24, 16), metal));
    const upper = mesh(new THREE.CapsuleGeometry(0.062, 0.22, 8, 16), dark); upper.position.y = -0.17; shoulder.add(upper);
    const elbow = new THREE.Group(); elbow.position.y = -0.34; shoulder.add(elbow);
    elbow.add(mesh(new THREE.SphereGeometry(0.066, 20, 14), metal));
    const fore = mesh(new THREE.CapsuleGeometry(0.058, 0.2, 8, 16), dark); fore.position.y = -0.16; elbow.add(fore);
    const hand = new THREE.Group(); hand.position.y = -0.33; elbow.add(hand);
    const palm = mesh(new THREE.SphereGeometry(0.095, 24, 18), shell); palm.scale.set(0.9, 1.05, 0.62); hand.add(palm);
    const thumb = mesh(new THREE.CapsuleGeometry(0.028, 0.06, 6, 10), shell); thumb.position.set(-side * 0.075, 0.01, 0.03); thumb.rotation.z = side * 0.9; hand.add(thumb);
    const fingers = [];
    for (let i = 0; i < 3; i++) { const f = mesh(new THREE.CapsuleGeometry(0.026, 0.07, 6, 10), shell); f.position.set((i - 1) * 0.05, -0.105, 0.0); hand.add(f); fingers.push(f); }
    return { shoulder, elbow, hand, fingers, side };
  };
  const armL = arm(-1), armR = arm(1);
  torso.add(armL.shoulder); torso.add(armR.shoulder);

  // Legs: short, with rounded boots.
  const leg = (side) => {
    const hip = new THREE.Group(); hip.position.set(side * 0.2, 0.02, 0);
    const thigh = mesh(new THREE.CapsuleGeometry(0.085, 0.2, 8, 16), dark); thigh.position.y = -0.2; hip.add(thigh);
    const ankle = mesh(new THREE.TorusGeometry(0.09, 0.02, 12, 40), metal); ankle.rotation.x = Math.PI / 2; ankle.position.y = -0.4; hip.add(ankle);
    const boot = mesh(new THREE.SphereGeometry(0.15, 32, 24), shell); boot.scale.set(1, 0.62, 1.5); boot.position.set(0, -0.53, 0.07); hip.add(boot);
    const sole = mesh(new THREE.CylinderGeometry(0.14, 0.15, 0.04, 32), rubber); sole.scale.set(1, 1, 1.5); sole.position.set(0, -0.6, 0.07); hip.add(sole);
    return hip;
  };
  const legL = leg(-1), legR = leg(1);
  xobe.add(legL); xobe.add(legR);
  legL.position.y = 0.62; legR.position.y = 0.62;

  // ---------------------------------------------------------------- motion
  const lerp = (a, b, k) => a + (b - a) * k;
  const noise = (t, s) => Math.sin(t * 1.0 + s) * 0.5 + Math.sin(t * 2.3 + s * 1.7) * 0.3 + Math.sin(t * 4.1 + s * 0.6) * 0.2;
  /** The pose he is easing towards; every number is a joint, set by the phase and blended by `ease`. */
  const P = { lean: 0, bob: 0, sway: 0, headYaw: 0, headPitch: 0, headRoll: 0, eyeX: 0, eyeY: 0, eyeOpen: 1, pupil: 1,
    lS: [0.06, 0, 0.16], lE: 0.25, rS: [0.06, 0, 0.16], rE: 0.25, lH: 0, rH: 0, tips: 0.5, dots: 0.25, pool: 0 };
  const cur = JSON.parse(JSON.stringify(P));
  let blinkAt = 1.5, blink = 0, gesture = 0, gestureAt = 0, lastPhase = "";
  const GESTURES = 5;

  function target(t) {
    const ph = state.phase;
    const T = { ...P, lS: [0.06, 0, 0.16], rS: [0.06, 0, 0.16] };
    T.bob = Math.sin(t * 1.6) * 0.012; T.sway = noise(t * 0.5, 1) * 0.02;
    T.headYaw = noise(t * 0.35, 3) * 0.12; T.headPitch = noise(t * 0.3, 5) * 0.05; T.headRoll = noise(t * 0.27, 7) * 0.04;
    T.eyeX = noise(t * 0.45, 9) * 0.16; T.eyeY = noise(t * 0.4, 11) * 0.08;
    T.lS = [0.06 + noise(t * 0.6, 2) * 0.04, 0, 0.16]; T.rS = [0.06 + noise(t * 0.6, 4) * 0.04, 0, 0.16];
    if (ph === "connecting") {
      T.bob = Math.sin(t * 3.2) * 0.02; T.sway = Math.sin(t * 1.6) * 0.05; T.tips = 0.5 + 0.5 * Math.sin(t * 6); T.dots = -1; T.pool = 0.05;
      T.headRoll = Math.sin(t * 1.6) * 0.08;
    } else if (ph === "listening") {
      T.lean = 0.16; T.headPitch = -0.05 + noise(t * 0.5, 5) * 0.03; T.headRoll = 0.14 + noise(t * 0.4, 7) * 0.03; T.headYaw = noise(t * 0.3, 3) * 0.05;
      T.eyeOpen = 1.14; T.pupil = 1.25; T.tips = 1.5 + state.level * 2; T.dots = 0.18; T.pool = 0.1 + state.level * 0.1;
      T.eyeX = 0; T.eyeY = 0.02;
      T.lS = [0.6, 0.8, 0.12]; T.lE = 1.45; T.rS = [0.6, 0.8, 0.12]; T.rE = 1.45;          // hands together, in front
    } else if (ph === "thinking") {
      T.lean = -0.04; T.headPitch = -0.1; T.headYaw = 0.1; T.headRoll = -0.1; T.eyeX = 0.12; T.eyeY = 0.1; T.eyeOpen = 0.92; T.pupil = 0.85;
      T.rS = [1.25, 0.55, 0.12]; T.rE = 2.05; T.rH = 0.2;                                       // a hand to the chin
      T.lS = [0.35, 1.0, 0.06]; T.lE = 1.5;                                                   // the other across the belly
      T.tips = 0.8 + 0.6 * Math.sin(t * 3); T.dots = -2; T.pool = 0.04;
    } else if (ph === "speaking") {
      if (t > gestureAt) { gesture = (gesture + 1 + Math.floor(Math.abs(noise(t, 13)) * 3)) % GESTURES; gestureAt = t + 1.6 + Math.abs(noise(t, 17)) * 1.8; }
      const beat = Math.sin(t * 5.2) * 0.5 + Math.sin(t * 8.3) * 0.3;                          // the rhythm of talk
      T.bob = Math.sin(t * 2.6) * 0.016; T.sway = noise(t * 0.9, 1) * 0.05; T.lean = 0.05;
      T.headPitch = beat * 0.05 + 0.02; T.headYaw = noise(t * 0.7, 3) * 0.16; T.headRoll = noise(t * 0.8, 7) * 0.07;
      T.eyeOpen = 1.03 + beat * 0.04; T.eyeX = noise(t * 0.7, 9) * 0.1; T.tips = 0.9; T.dots = -3; T.pool = 0.08;
      const w = beat * 0.12;
      if (gesture === 0) { T.lS = [0.8 + w, -0.3, 0.3]; T.lE = 1.25; T.lH = 0.5; T.rS = [0.8 - w, -0.3, 0.3]; T.rE = 1.25; T.rH = 0.5; }   // both palms open
      else if (gesture === 1) { T.rS = [1.3 + w, 0.15, 0.2]; T.rE = 0.45 + w; T.rH = 0.1; T.lS = [0.15, 0.2, 0.18]; T.lE = 0.6; }           // a point
      else if (gesture === 2) { T.lS = [0.95 + w, -0.55, 0.45]; T.lE = 1.5; T.lH = 0.7; T.rS = [0.4, 0.7, 0.1]; T.rE = 1.3; }               // one hand out, weighing
      else if (gesture === 3) { T.lS = [0.45, -0.2, 0.95 + w]; T.lE = 0.6; T.rS = [0.45, -0.2, 0.95 - w]; T.rE = 0.6; T.headPitch -= 0.05; } // arms wide
      else { T.rS = [2.3, 0, 0.45]; T.rE = 1.0 + w * 2; T.rH = -0.2; T.lS = [0.3, 0.6, 0.1]; T.lE = 1.2; }                                   // a hand raised
    } else if (ph === "ended") {
      T.lean = -0.02; T.eyeOpen = 0.8; T.tips = 0.2; T.dots = 0.08; T.headPitch = 0.06;
    }
    return T;
  }

  function apply(t, dt) {
    const T = target(t);
    const ease = 1 - Math.pow(0.0025, dt);                                      // quick but never a snap
    const mix = (k) => { if (Array.isArray(P[k])) for (let i = 0; i < 3; i++) cur[k][i] = lerp(cur[k][i], T[k][i], ease); else if (T[k] >= 0 || k !== "dots") cur[k] = lerp(cur[k], T[k], ease); };
    Object.keys(P).forEach(mix);
    if (state.phase !== lastPhase) { lastPhase = state.phase; gestureAt = 0; }

    // blink: now and then, twice sometimes; never while thinking hard
    if (t > blinkAt) { blink = 1; blinkAt = t + 2.2 + Math.abs(noise(t, 21)) * 3.5; }
    blink = Math.max(0, blink - dt * 7);
    const closed = Math.sin(Math.min(1, blink) * Math.PI);
    const open = Math.max(0.05, cur.eyeOpen * (1 - closed));
    look.scale.set(0.96 + cur.eyeOpen * 0.04, open, 1);

    hips.position.y = 0.62 + cur.bob; hips.rotation.z = cur.sway * 0.5; hips.rotation.x = cur.lean * 0.6;
    torso.rotation.z = cur.sway; torso.rotation.x = cur.lean * 0.5;
    body.scale.set(1 + Math.sin(t * 1.6) * 0.008, 1 - Math.sin(t * 1.6) * 0.008, 1 + Math.sin(t * 1.6) * 0.01);     // breath
    neck.rotation.set(cur.headPitch * 0.4 + cur.lean * 0.3, cur.headYaw * 0.4, cur.headRoll * 0.4);
    head.rotation.set(cur.headPitch * 0.6, cur.headYaw * 0.6, cur.headRoll * 0.6);
    look.rotation.set(-cur.eyeY, cur.eyeX, 0); pupil.scale.set(cur.pupil, cur.pupil, 0.92);
    antL.rotation.z = noise(t * 1.3, 2) * 0.06 - cur.headRoll * 0.5 + cur.sway; antL.rotation.x = -cur.headPitch * 0.6 + noise(t * 1.1, 4) * 0.04;
    antR.rotation.z = noise(t * 1.5, 6) * 0.08 - cur.headRoll * 0.5 + cur.sway; antR.rotation.x = -cur.headPitch * 0.6 + noise(t * 1.2, 8) * 0.05;
    [antL, antR].forEach((a, i) => { a.userData.tip.material.emissiveIntensity = 0.5 + cur.tips * (0.9 + 0.3 * Math.sin(t * 4 + i)); });
    const setArm = (a, s, e, h) => { a.shoulder.rotation.set(-s[0], -a.side * s[1], a.side * s[2]); a.elbow.rotation.x = -e; a.hand.rotation.x = -h * 0.6; a.hand.rotation.y = -a.side * h; a.fingers.forEach((f, i) => { f.rotation.x = 0.15 + Math.sin(t * 3 + i) * 0.05; }); };
    setArm(armL, cur.lS, cur.lE, cur.lH); setArm(armR, cur.rS, cur.rE, cur.rH);
    legL.rotation.z = -cur.sway * 0.2; legR.rotation.z = -cur.sway * 0.2;
    pool.material.opacity = cur.pool * (night ? 2.2 : 1);

    // the belly's dots: steady, a ring (connecting), a chase (thinking), a voice (speaking)
    dots.forEach((d, i) => {
      let v = cur.dots;
      if (T.dots === -1) v = 0.15 + 1.6 * Math.max(0, Math.sin(t * 5 - i * 0.45));
      else if (T.dots === -2) v = 0.15 + 1.4 * Math.max(0, Math.sin(t * 7 - (d.r * 4 + d.c) * 0.55));
      else if (T.dots === -3) { const col = Math.abs(d.c - (d.n - 1) / 2); const band = 0.55 + 0.45 * Math.sin(t * (9 + col * 3.1) + col * 2.1); const amp = 0.55 + 0.45 * Math.sin(t * 5.2) * Math.sin(t * 1.7 + 1); v = 0.25 + 2.2 * Math.max(0, band * amp - d.r * 0.14 + state.level * 0.6); }
      d.m.material.emissiveIntensity = lerp(d.m.material.emissiveIntensity, Math.max(0.08, v), 0.35);
    });
  }

  function size() {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // Fit him whole in a tall phone or a wide window: further back when the view is narrow.
    const need = Math.max(1.0, 0.62 / camera.aspect);
    camera.position.set(0, 1.55, 8.2 * need); camera.lookAt(lookAt);
    camera.updateProjectionMatrix();
  }
  window.addEventListener("resize", size); size();

  const clock = new THREE.Clock();
  let t = 0, said = false;
  // settle into the pose before the first frame, so a still of any moment is that moment
  const warm = frozen !== null ? frozen : 0;
  for (let i = 0; i < 180; i++) apply(warm - (180 - i) / 60, 1 / 60);
  function frame() {
    const dt = Math.min(0.05, clock.getDelta());
    t = frozen !== null ? frozen : t + dt;
    apply(t, frozen !== null ? 1 / 60 : dt);
    renderer.render(scene, camera);
    if (!said) { said = true; document.body.classList.add("on"); up({ t: "ready" }); }
    if (frozen === null) requestAnimationFrame(frame);
  }
  frame();
}

try {
  const probe = document.createElement("canvas");
  if (!(probe.getContext("webgl2") || probe.getContext("webgl"))) throw new Error("no 3D on this phone");
  start();
} catch (err) {
  up({ t: "failed", message: String(err && err.message || err).slice(0, 120) });
}
