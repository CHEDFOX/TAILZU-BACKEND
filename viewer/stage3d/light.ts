/**
 * LIGHT: what the things in a stage stand in. Each named light is a whole surrounding, worked out on the device (no picture is downloaded), and one main
 * light that throws the shadows.
 *
 * The surrounding does most of the work: metal, glass and lacquer show nothing but what is around them, so "studio" is a room with large soft lamps in it,
 * placed the way a photographer places them, and "daylight" is a sky. It is drawn once into a small cube and filtered for every roughness (three's PMREM).
 *
 * Shadows get softer with distance from what throws them, as real ones do: sharp under the foot of a chair, wide at the end of its shadow. Three's own
 * shadow has one softness everywhere; the reading of the shadow map is replaced here, for the kind of map (BasicShadowMap) this kit uses and three's
 * default does not, so another renderer on the page is not touched.
 */
import { BackSide, Color, DirectionalLight, Mesh, PMREMGenerator, Scene, ShaderChunk, ShaderMaterial, SphereGeometry, Vector3, Vector4 } from "three";
import type { Box3, WebGLRenderer, WebGLRenderTarget } from "three";

export type LightName = "studio" | "soft" | "daylight" | "sunset" | "night";

interface Lamp {
  /** Where it hangs, seen from the thing it lights. */
  at: readonly [number, number, number];
  /** Half its width and height, as seen from there. */
  size: readonly [number, number];
  color: string;
  power: number;
  /** 0 a hard edge, 1 all fade. */
  soft: number;
}

export interface Lighting {
  top: string;
  horizon: string;
  ground: string;
  /** How bright the surrounding itself is. */
  ambient: number;
  lamps: readonly Lamp[];
  key: { at: readonly [number, number, number]; color: string; power: number; softness: number };
  /** How dark the shadow under things is, and the one the main light throws. */
  contact: number;
  shade: number;
  exposure: number;
}

export const LIGHTS: Readonly<Record<LightName, Lighting>> = {
  studio: {
    top: "#8f949c", horizon: "#c3c4c6", ground: "#a3a19e", ambient: 0.66,
    lamps: [
      { at: [0.15, 1, 0.25], size: [0.62, 0.5], color: "#fffdf9", power: 5.6, soft: 0.35 },
      { at: [-1, 0.42, 0.5], size: [0.3, 0.75], color: "#f3f7ff", power: 4.2, soft: 0.25 },
      { at: [1, 0.3, 0.15], size: [0.13, 0.85], color: "#fff6ea", power: 7, soft: 0.2 },
      { at: [0.35, 0.35, -1], size: [0.55, 0.16], color: "#ffffff", power: 4.5, soft: 0.4 },
    ],
    key: { at: [2.4, 4.2, 2.6], color: "#fffaf3", power: 2.6, softness: 1 },
    contact: 0.6, shade: 0.36, exposure: 0.68,
  },
  soft: {
    top: "#f4f6fa", horizon: "#efedea", ground: "#cfc8bf", ambient: 1,
    lamps: [
      { at: [0, 1, 0.1], size: [1.3, 1.3], color: "#ffffff", power: 1.6, soft: 0.8 },
      { at: [-1, 0.5, 0.6], size: [0.6, 0.7], color: "#ffffff", power: 1.1, soft: 0.7 },
    ],
    key: { at: [1.6, 4.5, 2.2], color: "#ffffff", power: 1.3, softness: 2.4 },
    contact: 0.45, shade: 0.2, exposure: 0.66,
  },
  daylight: {
    top: "#3f7fd0", horizon: "#cfe2f2", ground: "#8a8474", ambient: 1.05,
    lamps: [{ at: [2.6, 3.2, 1.8], size: [0.5, 0.5], color: "#fff3d8", power: 2.4, soft: 1 }],
    key: { at: [2.6, 3.2, 1.8], color: "#fff1d6", power: 3.6, softness: 0.45 },
    contact: 0.5, shade: 0.46, exposure: 0.62,
  },
  sunset: {
    top: "#46568c", horizon: "#f2b88c", ground: "#6a5850", ambient: 0.95,
    lamps: [
      { at: [-2.6, 0.75, -0.9], size: [0.55, 0.22], color: "#ffa45c", power: 6, soft: 0.9 },
      { at: [1, 0.7, 0.8], size: [0.8, 0.5], color: "#9db3ea", power: 1, soft: 0.9 },
    ],
    key: { at: [-3.4, 1.75, 1.2], color: "#ffc796", power: 4, softness: 0.8 },
    contact: 0.6, shade: 0.42, exposure: 0.72,
  },
  night: {
    top: "#0a0f1f", horizon: "#1a2338", ground: "#08090d", ambient: 0.75,
    lamps: [
      { at: [-1, 0.6, -0.5], size: [0.16, 0.8], color: "#7fa8ff", power: 7, soft: 0.3 },
      { at: [1, 0.35, -0.6], size: [0.12, 0.7], color: "#ff9d6e", power: 5, soft: 0.3 },
      { at: [0.1, 1, 0.3], size: [0.5, 0.3], color: "#a9bbe6", power: 1.6, soft: 0.5 },
    ],
    key: { at: [-2.2, 4, 2.4], color: "#a9c0ff", power: 1.3, softness: 1.4 },
    contact: 0.7, shade: 0.5, exposure: 1,
  },
};

const MAX_LAMPS = 4;

const surroundingShader = {
  vertexShader: /* glsl */ `varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    varying vec3 vDir;
    uniform vec3 top, horizon, ground;
    uniform vec4 lampAt[${MAX_LAMPS}]; uniform vec4 lampSize[${MAX_LAMPS}]; uniform vec3 lampColor[${MAX_LAMPS}];
    void main() {
      vec3 d = normalize(vDir);
      vec3 c = mix(mix(horizon, ground, pow(max(-d.y, 0.0), 0.35)), mix(horizon, top, pow(max(d.y, 0.0), 0.55)), smoothstep(-0.06, 0.06, d.y));
      for (int i = 0; i < ${MAX_LAMPS}; i++) {
        if (lampAt[i].w <= 0.0) continue;
        vec3 z = lampAt[i].xyz;
        float f = dot(d, z);
        if (f <= 0.0) continue;
        vec3 x = normalize(cross(abs(z.y) > 0.95 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0), z));
        vec2 q = abs(vec2(dot(d, x), dot(d, cross(z, x)))) / f;
        vec2 e = 1.0 - smoothstep(lampSize[i].xy * (1.0 - lampSize[i].z), lampSize[i].xy * (1.0 + lampSize[i].z * 0.5), q);
        c += lampColor[i] * lampAt[i].w * e.x * e.y;
      }
      gl_FragColor = vec4(c, 1.0);
    }`,
};

/**
 * The surrounding of a light, filtered and ready for `scene.environment`. `floor` is the colour the things stand on, the page's or the floor's own: it is most of
 * what the lower half of anything shiny shows, and is what makes the thing belong to the page.
 */
export function makeSurrounding(renderer: WebGLRenderer, l: Lighting, floor: Color): WebGLRenderTarget {
  const lamps = Array.from({ length: MAX_LAMPS }, (_, i) => l.lamps[i]);
  const scene = new Scene();
  const material = new ShaderMaterial({
    ...surroundingShader,
    side: BackSide,
    depthWrite: false,
    uniforms: {
      top: { value: new Color(l.top).multiplyScalar(l.ambient) },
      horizon: { value: new Color(l.horizon).multiplyScalar(l.ambient) },
      ground: { value: new Color(l.ground).lerp(floor, 0.6).multiplyScalar(l.ambient) },
      lampAt: { value: lamps.map((p) => (p ? new Vector4(...new Vector3(...p.at).normalize().toArray(), p.power) : new Vector4())) },
      lampSize: { value: lamps.map((p) => (p ? new Vector4(p.size[0], p.size[1], p.soft, 0) : new Vector4(1, 1, 1, 0))) },
      lampColor: { value: lamps.map((p) => new Color(p?.color ?? "#000")) },
    },
  });
  const ball = new Mesh(new SphereGeometry(5, 32, 24), material);
  scene.add(ball);
  const pmrem = new PMREMGenerator(renderer);
  const target = pmrem.fromScene(scene, 0, 0.1, 20, { size: 256 });
  pmrem.dispose();
  ball.geometry.dispose();
  material.dispose();
  return target;
}

// ------------------------------------------------------------------------------------------------ the main light and its shadow

/** How deep the shadow map sees, measured in its own widths. Fixed, so the shader can turn a depth into a distance: enough for a low sun's long shadow. */
const DEPTH_RANGE = 4;

/** `shadow.radius` says how large the lamp is; below zero, the same with few samples (a slow device). */
const SOFT_SHADOW = /* glsl */ `
float tzShadowNoise(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
vec2 tzDisc(int i, float n, float turn) { float r = sqrt((float(i) + 0.5) / n), t = float(i) * 2.39996323 + turn; return vec2(cos(t), sin(t)) * r; }
float tzLitAt(sampler2D map, vec2 size, vec2 uv, float z) {
  // Four neighbours, weighed by how near they are: without it every texel of the map is a square on the floor.
  vec2 at = uv * size - 0.5, f = fract(at);
  vec2 base = (floor(at) + 0.5) / size, one = 1.0 / size;
  vec4 d = vec4(texture2D(map, base).r, texture2D(map, base + vec2(one.x, 0.0)).r, texture2D(map, base + vec2(0.0, one.y)).r, texture2D(map, base + one).r);
  vec4 s = step(vec4(z), d);
  return mix(mix(s.x, s.y, f.x), mix(s.z, s.w, f.x), f.y);
}
float getShadow(sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord) {
  shadowCoord.xyz /= shadowCoord.w;
  shadowCoord.z += shadowBias;
  if (shadowCoord.x < 0.0 || shadowCoord.x > 1.0 || shadowCoord.y < 0.0 || shadowCoord.y > 1.0 || shadowCoord.z > 1.0) return 1.0;
  bool fine = shadowRadius > 0.0;
  float lamp = abs(shadowRadius);
  // On a slow device every shadow is as soft as the next, and small: with few samples a wide one would be dots.
  float most = 0.045 * lamp * (fine ? 1.0 : 0.2);
  float turn = tzShadowNoise(gl_FragCoord.xy) * 6.2831853;
  int looks = fine ? 12 : 6, n = fine ? 18 : 10;
  float found = 0.0, depth = 0.0;
  for (int i = 0; i < looks; i++) {
    float d = texture2D(shadowMap, shadowCoord.xy + tzDisc(i, float(looks), fine ? turn : 0.0) * most * (fine ? 1.0 : 1.25)).r;
    if (d < shadowCoord.z) { found += 1.0; depth += d; }
  }
  // Out in the light, or deep in the shade: only its edge needs the careful look.
  if (found < 0.5) return 1.0;
  if (found > float(looks) - 0.5) return 1.0 - shadowIntensity;
  float wide = !fine ? most : clamp((shadowCoord.z - depth / found) * ${DEPTH_RANGE.toFixed(1)} * 0.12 * lamp, 1.2 / shadowMapSize.x, most);
  float lit = 0.0;
  for (int i = 0; i < n; i++) lit += tzLitAt(shadowMap, shadowMapSize, shadowCoord.xy + tzDisc(i, float(n), turn) * wide, shadowCoord.z);
  return mix(1.0, lit / float(n), shadowIntensity);
}
`;

let patched = false;
export function softShadows(): void {
  if (patched) return;
  patched = true;
  const chunk = ShaderChunk.shadowmap_pars_fragment;
  // The last getShadow of the chunk is the BasicShadowMap one.
  const head = chunk.lastIndexOf("float getShadow(");
  const end = chunk.indexOf("#endif", chunk.indexOf("return mix( 1.0, shadow, shadowIntensity );", head));
  if (head < 0 || end < 0) return; // three changed: its own shadow is used, which is plainer but right
  ShaderChunk.shadowmap_pars_fragment = chunk.slice(0, head) + SOFT_SHADOW + chunk.slice(end);
}

export interface Extent {
  box: Box3;
  center: Vector3;
  radius: number;
}

export function makeKey(l: Lighting): DirectionalLight {
  const key = new DirectionalLight(l.key.color, l.key.power * Math.PI * 0.5);
  key.castShadow = true;
  key.shadow.autoUpdate = false;
  key.name = "key";
  return key;
}

/** Point the light at what there is, and give the shadow map no more room than that needs. */
export function aimKey(key: DirectionalLight, at: Vector3, e: Extent, mapSize: number, softness: number, fine: boolean): void {
  const r = Math.max(e.radius, 1e-3) * 1.04;
  key.target.position.copy(e.center);
  key.position.copy(at).normalize().multiplyScalar(r * 3).add(e.center);
  key.updateMatrixWorld();
  key.target.updateMatrixWorld();
  const cam = key.shadow.camera;
  cam.left = cam.bottom = -r;
  cam.right = cam.top = r;
  cam.near = r * 1.5;
  cam.far = cam.near + DEPTH_RANGE * 2 * r;
  cam.updateProjectionMatrix();
  key.shadow.radius = softness * (fine ? 1 : -1);
  key.shadow.bias = -0.0003;
  key.shadow.normalBias = (r * 2) / mapSize * 1.6;
  if (key.shadow.mapSize.x !== mapSize) key.shadow.mapSize.set(mapSize, mapSize);
  key.shadow.needsUpdate = true;
}
