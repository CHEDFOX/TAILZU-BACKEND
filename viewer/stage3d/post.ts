/**
 * FROM LIGHT TO PICTURE: what happens to a drawn frame before it is shown.
 *
 * The scene is drawn into a buffer that keeps real light (a lamp is brighter than white) with smooth edges, and then, in this order:
 *
 *   corners     a little shade where surfaces meet, read from the depth of the picture (screen-space ambient occlusion)
 *   focus       a lens: sharp at one distance, and discs of blur before and behind it, without the sharp things bleeding into them
 *   bloom       light spilling from what is brighter than white
 *   the end     fog or the edge of the floor fading out, exposure, the film curve, a grain too fine to see that keeps soft gradients from banding
 *
 * Written here, small, instead of using three's EffectComposer passes, for one reason: the canvas has no background of its own (the page's shows through,
 * exactly as the page wrote its colour), and those passes do not keep the see-through part right.
 */
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Camera, DepthTexture, HalfFloatType, LinearFilter, Matrix4, Mesh, NearestFilter, NoBlending, RawShaderMaterial, GLSL3,
  RGBAFormat, UnsignedByteType, UnsignedIntType, Vector2, Vector3, WebGLRenderTarget,
} from "three";
import type { IUniform, PerspectiveCamera, Scene, Texture, WebGLRenderer } from "three";
import type { Level } from "./quality.js";

/** true: colours as the page wrote them (after Khronos's neutral curve). filmic: more contrast, warmer brights. soft: bright colours go pale, as on negative film. */
export type Film = "true" | "filmic" | "soft";
const FILMS: readonly Film[] = ["true", "filmic", "soft"];

const vertexShader = /* glsl */ `precision highp float; in vec3 position; out vec2 uv; void main() { uv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const DEPTH = /* glsl */ `
uniform highp sampler2D tDepth;
uniform vec2 lens; // near, far
float distanceAt(vec2 at) { float z = texture(tDepth, at).r; return lens.x * lens.y / (lens.y - z * (lens.y - lens.x)); }
float grain(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
// Sixteen turns over four by four pixels, which an average over four by four spans exactly.
const float order[16] = float[16](0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);
float turnAt(vec2 p) { ivec2 four = ivec2(p) & 3; return order[four.y * 4 + four.x] / 16.0 * 6.2831853; }
`;

const pass = (fragment: string, uniforms: Record<string, IUniform>, more: object = {}): RawShaderMaterial =>
  new RawShaderMaterial({
    glslVersion: GLSL3, vertexShader, uniforms, blending: NoBlending, depthTest: false, depthWrite: false, toneMapped: false,
    fragmentShader: `precision highp float; precision highp int; in vec2 uv;\n${fragment}`, ...more,
  });

const CORNERS = /* glsl */ `
${DEPTH}
uniform vec2 view; // tan of half the angle, across and up
uniform vec2 texel;
uniform float reach;
layout(location = 0) out vec4 shade;
// Always from the middle of a pixel of the depth picture: this one is half its size, and between two pixels it would read now one, now the other.
vec3 place(vec2 at) { at = (floor(at / texel) + 0.5) * texel; float d = distanceAt(at); return vec3((at * 2.0 - 1.0) * view * d, -d); }
void main() {
  // This pixel covers two by two of the depth picture, so its middle is on their border: take one of them.
  vec2 here = (floor(uv / texel - 0.25) + 0.5) * texel;
  if (texture(tDepth, here).r >= 1.0) { shade = vec4(1.0); return; }
  vec3 p = place(here);
  // The surface's direction, from the nearer neighbour on each side so an edge does not bend it.
  vec3 r = place(here + vec2(texel.x, 0.0)) - p, l = p - place(here - vec2(texel.x, 0.0));
  vec3 u = place(here + vec2(0.0, texel.y)) - p, d = p - place(here - vec2(0.0, texel.y));
  vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
  float turn = turnAt(gl_FragCoord.xy);
  vec2 size = min(vec2(0.22), reach / (view * -p.z) * 0.5);
  float dark = 0.0;
  for (int i = 0; i < 14; i++) {
    float s = (float(i) + 0.5) / 14.0, t = float(i) * 2.39996323 + turn;
    vec2 at = uv + vec2(cos(t), sin(t)) * s * size;
    vec3 v = place(at) - p;
    float dd = dot(v, v), vn = dot(v, n);
    dark += max(0.0, vn - 0.012 * -p.z * 0.35 - reach * 0.02) / (dd + reach * reach * 0.012) * max(0.0, 1.0 - dd / (reach * reach)) * reach;
  }
  // Far away it is smaller than a pixel and would only be noise.
  float gone = smoothstep(0.004, 0.02, size.y);
  shade = vec4(vec3(1.0 - clamp(dark / 14.0 * 1.9, 0.0, 0.85) * gone), 1.0);
}`;

const LENS = /* glsl */ `
uniform vec4 focus; // distance, how strong, the largest disc in pixels, how coarse
uniform float deep; // half the depth of what is looked at: all of that is sharp, not only its middle
float discAt(float d) { float off = d - focus.x; return clamp(sign(off) * max(0.0, abs(off) - deep) / d * focus.y, -1.0, 1.0) * focus.z; }
`;

const FOCUS = /* glsl */ `
${DEPTH}
${LENS}
uniform sampler2D tColor;
uniform vec2 texel;
layout(location = 0) out vec4 color;
layout(location = 1) out vec4 near;
void main() {
  float here = distanceAt(uv);
  float disc = discAt(here);
  float own = abs(disc);
  vec4 sum = min(texture(tColor, uv), vec4(24.0));
  // Its neighbours start at other angles; the end averages four by four of them, so together they take sixteen times the samples.
  float n = 1.0, over = 0.0, radius = focus.w, t = turnAt(gl_FragCoord.xy);
  // Out along a spiral, taking in every sample whose own disc reaches this far. (After Dennis Gustafsson's single pass.)
  for (int i = 0; i < 220; i++) {
    if (radius > focus.z) break;
    vec2 at = uv + vec2(cos(t), sin(t)) * radius * texel;
    float d = distanceAt(at);
    float s = discAt(d);
    float size = abs(s);
    if (d > here) size = min(size, own * 2.0);
    float m = smoothstep(radius - 0.75, radius + 0.75, size);
    sum += mix(sum / n, min(texture(tColor, at), vec4(24.0)), m);
    over += m * step(s, -1.0);
    n += 1.0;
    t += 2.39996323;
    radius += focus.w / radius;
  }
  color = sum / n;
  near = vec4(clamp(over / n * 2.5, 0.0, 1.0));
}`;

/** What is far off, or on the floor's edge, has gone into the background: 0 there, 1 near. */
const FAR = /* glsl */ `
uniform vec4 fog; // from, to, and how much; w: the floor's edge is on
uniform vec4 edge; // the middle of the floor (x, z), and where it starts and ends to fade
uniform mat4 toWorld;
uniform vec3 eye;
uniform vec2 view;
vec3 rayAt(vec2 at) { return (toWorld * vec4((at * 2.0 - 1.0) * view, -1.0, 0.0)).xyz; }
float keepAt(vec3 ray, float d) {
  float keep = 1.0 - smoothstep(fog.x, fog.y, d) * fog.z;
  if (fog.w > 0.5) keep *= 1.0 - smoothstep(edge.z, edge.w, distance(eye.xz + ray.xz * d, edge.xy));
  return keep;
}
`;

const DOWN = /* glsl */ `
${DEPTH}
${FAR}
uniform sampler2D tColor; uniform vec2 texel; uniform float first;
layout(location = 0) out vec4 color;
vec3 g(vec2 o) {
  vec4 c = texture(tColor, uv + o * texel);
  if (first > 0.5) {
    // Only what is brighter than a lit surface spills, and one stray bright pixel does not make a star.
    float b = max(c.r, max(c.g, c.b));
    float knee = clamp(b - 0.75, 0.0, 1.0);
    c.rgb *= max(b - 1.25, knee * knee * 0.5) / max(b, 1e-4);
    c.rgb /= 1.0 + max(c.r, max(c.g, c.b)) * 0.12;
  }
  return c.rgb;
}
void main() {
  vec3 s = g(vec2(0)) * 0.125;
  s += (g(vec2(-1, -1)) + g(vec2(1, -1)) + g(vec2(-1, 1)) + g(vec2(1, 1))) * 0.125;
  s += (g(vec2(-2, 0)) + g(vec2(2, 0)) + g(vec2(0, -2)) + g(vec2(0, 2))) * 0.0625;
  s += (g(vec2(-2, -2)) + g(vec2(2, -2)) + g(vec2(-2, 2)) + g(vec2(2, 2))) * 0.03125;
  // A bright spot on ground that has faded away does not shine through where it was.
  if (first > 0.5) s *= keepAt(rayAt(uv), distanceAt(uv));
  color = vec4(s, 1.0);
}`;

const UP = /* glsl */ `
uniform sampler2D tColor; uniform vec2 texel; uniform float share;
layout(location = 0) out vec4 color;
void main() {
  vec2 o = texel;
  vec3 s = texture(tColor, uv).rgb * 4.0;
  s += (texture(tColor, uv + vec2(o.x, 0)).rgb + texture(tColor, uv - vec2(o.x, 0)).rgb + texture(tColor, uv + vec2(0, o.y)).rgb + texture(tColor, uv - vec2(0, o.y)).rgb) * 2.0;
  s += texture(tColor, uv + o).rgb + texture(tColor, uv - o).rgb + texture(tColor, uv + vec2(o.x, -o.y)).rgb + texture(tColor, uv + vec2(-o.x, o.y)).rgb;
  color = vec4(s / 16.0 * share, 1.0);
}`;

const END = /* glsl */ `
${DEPTH}
${FAR}
${LENS}
#define saturate(a) clamp(a, 0.0, 1.0)
#include <tonemapping_pars_fragment>
uniform sampler2D tColor, tCorners, tBlur, tNear, tBloom;
uniform vec4 on; // corners, focus, bloom, which film
uniform vec4 behind; // what far things fade into: nothing (the page), or the horizon
uniform vec2 small, blurred; // the size of a pixel of the corners' picture and of the blur's
layout(location = 0) out vec4 color;
// The curve Khronos made for showing goods in the colour they are, with half of its cut at the dark end: whole, it is made for shiny things and turns a matt green lurid.
vec3 trueColors(vec3 c) {
  c *= toneMappingExposure;
  float x = min(c.r, min(c.g, c.b));
  c -= 0.5 * (x < 0.08 ? x - 6.25 * x * x : 0.04);
  float peak = max(c.r, max(c.g, c.b));
  if (peak < 0.76) return c;
  float now = 1.0 - 0.0576 / (peak + 0.24 - 0.76);
  c *= now / peak;
  return mix(c, vec3(now), 1.0 - 1.0 / (0.15 * (peak - now) + 1.0));
}
vec3 film(vec3 c) {
  if (on.w < 0.5) return trueColors(c);
  if (on.w < 1.5) return ACESFilmicToneMapping(c);
  return AgXToneMapping(c * 1.32);
}
vec3 encode(vec3 c) { return mix(pow(c, vec3(0.41666)) * 1.055 - 0.055, c * 12.92, vec3(lessThanEqual(c, vec3(0.0031308)))); }
void main() {
  vec4 c = texture(tColor, uv);
  float d = distanceAt(uv);
  bool empty = texture(tDepth, uv).r >= 1.0;
  if (on.x > 0.0) {
    // The shade was worked out with few samples: average it over its pattern, staying on the same surface.
    float s = 0.0, w = 0.0;
    for (int y = -2; y < 2; y++) for (int x = -2; x < 2; x++) {
      vec2 at = uv + (vec2(x, y) + 0.5) * small;
      float k = max(0.001, 1.0 - abs(distanceAt(at) - d) / (0.03 * d));
      s += texture(tCorners, at).r * k; w += k;
    }
    float ao = mix(1.0, s / w, on.x);
    c.rgb *= ao;
    c.a = 1.0 - (1.0 - c.a) * ao;
  }
  if (on.y > 0.0) {
    float disc = empty ? focus.z : abs(discAt(d));
    float before = texture(tNear, uv).r;
    // Four reads between pixels are the average of four by four. Where the blur is smaller than that, so is the average.
    vec2 o = blurred * clamp(max(disc / 2.0, before), 0.0, 1.0);
    vec4 soft = (texture(tBlur, uv + o) + texture(tBlur, uv - o) + texture(tBlur, uv + vec2(o.x, -o.y)) + texture(tBlur, uv + vec2(-o.x, o.y))) * 0.25;
    before = (texture(tNear, uv + o).r + texture(tNear, uv - o).r + texture(tNear, uv + vec2(o.x, -o.y)).r + texture(tNear, uv + vec2(-o.x, o.y)).r) * 0.25;
    c = mix(c, soft, max(smoothstep(0.4, 1.6, disc), before));
  }
  vec3 ray = rayAt(uv);
  if (empty) {
    // With the surrounding shown there is ground to the horizon, wherever the floor itself stops: far away it is all haze.
    if (behind.a > 0.5) c = mix(behind, c, smoothstep(-0.01, 0.05, ray.y / length(ray)));
  } else {
    c = mix(behind, c, keepAt(ray, d));
  }
  vec3 spill = on.z > 0.0 ? texture(tBloom, uv).rgb * on.z : vec3(0.0);
  // The curve is for light, not for light times see-through: take the see-through out, put it back after.
  vec3 solid = c.a > 0.0 ? c.rgb / c.a : vec3(0.0);
  vec3 shown = encode(saturate(film(max(solid + spill, 0.0)))) * c.a;
  if (on.z > 0.0 && c.a < 1.0) shown += max(encode(saturate(film(spill))) - 0.004, 0.0) * (1.0 - c.a);
  float dither = (grain(gl_FragCoord.xy + 0.5) - 0.5) / 255.0;
  color = vec4(shown + dither * c.a, c.a);
}`;

export interface Look {
  /** 0..1. */
  bloom: number;
  corners: number;
  /** How far the shade in a corner reaches, in the scene's units. */
  reach: number;
  focus: { distance: number; deep: number; blur: number } | null;
  fog: readonly [number, number] | null;
  floor: { x: number; z: number; from: number; to: number } | null;
  /** The horizon's light, when the surrounding is shown behind the scene. */
  behind: readonly [number, number, number] | null;
  film: Film;
  exposure: number;
}

/**
 * The light that the film shows as this much of white: the curve, backwards. Glass is drawn with what is behind it, and behind it is the page's own colour, so that
 * colour has to be put into the scene as light that comes out as itself.
 */
export function lightFor(shown: number, film: Film, exposure: number): number {
  const curve = (v: number): number => {
    const x = v * exposure;
    if (film === "true") {
      const y = x - 0.5 * (x < 0.08 ? x - 6.25 * x * x : 0.04);
      return y < 0.76 ? y : 1 - 0.24 ** 2 / (y + 0.24 - 0.76);
    }
    if (film === "filmic") {
      const y = x / 0.6;
      return (y * (y + 0.0245786) - 0.000090537) / (y * (0.983729 * y + 0.432951) + 0.238081);
    }
    const t = Math.min(1, Math.max(0, (Math.log2(Math.max(x * 1.32, 1e-10)) + 12.47393) / 16.5));
    const p = 15.5 * t ** 6 - 40.14 * t ** 5 + 31.96 * t ** 4 - 6.868 * t ** 3 + 0.4298 * t * t + 0.1191 * t - 0.00232;
    return Math.max(0, p) ** 2.2;
  };
  let low = 0, high = 16;
  for (let i = 0; i < 40; i++) {
    const mid = (low + high) / 2;
    if (curve(mid) < shown) low = mid;
    else high = mid;
  }
  return high;
}

export interface Picture {
  setSize(width: number, height: number, level: Level): void;
  draw(scene: Scene, camera: PerspectiveCamera, look: Look): void;
  /** The scene's own buffer, for getting the shaders ready before the first frame. */
  readonly target: WebGLRenderTarget;
  dispose(): void;
}

const BLOOM_STEPS = 6;

export function createPicture(renderer: WebGLRenderer): Picture {
  const gl = renderer.getContext();
  const light = gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float");
  const type = light ? HalfFloatType : UnsignedByteType;
  const triangle = new BufferGeometry();
  triangle.setAttribute("position", new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const quad = new Mesh(triangle);
  quad.frustumCulled = false;
  const flat = new Camera();
  const plain = (w: number, h: number, count = 1): WebGLRenderTarget =>
    new WebGLRenderTarget(w, h, { type, format: RGBAFormat, depthBuffer: false, count, minFilter: LinearFilter, magFilter: LinearFilter, generateMipmaps: false });

  let level: Level | null = null;
  let size = new Vector2(0, 0);
  let main = new WebGLRenderTarget(1, 1, { type });
  let corners: WebGLRenderTarget | null = null;
  let blur: WebGLRenderTarget | null = null;
  let steps: WebGLRenderTarget[] = [];

  const depthUniforms = { tDepth: { value: null as Texture | null }, lens: { value: new Vector2(0.1, 100) } };
  const view = { value: new Vector2(1, 1) };
  const focus = { value: [1, 0, 0, 1] };
  const deep = { value: 0 };
  const cornersPass = pass(CORNERS, { ...depthUniforms, view, texel: { value: new Vector2() }, reach: { value: 0.3 } });
  const focusPass = pass(FOCUS, { ...depthUniforms, focus, deep, tColor: { value: null }, texel: { value: new Vector2() } });
  const far = { fog: { value: [0, 1, 0, 0] }, edge: { value: [0, 0, 1, 2] }, toWorld: { value: new Matrix4() }, eye: { value: new Vector3() } };
  const downPass = pass(DOWN, { ...depthUniforms, ...far, view, tColor: { value: null }, texel: { value: new Vector2() }, first: { value: 0 } });
  const upPass = pass(UP, { tColor: { value: null }, texel: { value: new Vector2() }, share: { value: 1 } }, { blending: AdditiveBlending, transparent: true, premultipliedAlpha: true });
  const endPass = pass(END, {
    ...depthUniforms, ...far, focus, deep, view, small: { value: new Vector2() }, blurred: { value: new Vector2() },
    tColor: { value: null }, tCorners: { value: null }, tBlur: { value: null }, tNear: { value: null }, tBloom: { value: null },
    on: { value: [0, 0, 0, 0] }, behind: { value: [0, 0, 0, 0] },
    toneMappingExposure: { value: 1 },
  });

  const run = (material: RawShaderMaterial, target: WebGLRenderTarget | null, clear = true): void => {
    quad.material = material;
    renderer.setRenderTarget(target);
    renderer.autoClear = clear;
    renderer.render(quad, flat);
  };
  const free = (): void => {
    main.depthTexture?.dispose();
    main.dispose();
    corners?.dispose();
    blur?.dispose();
    for (const s of steps) s.dispose();
    corners = blur = null;
    steps = [];
  };

  return {
    get target() {
      return main;
    },
    setSize(width, height, next) {
      const w = Math.max(1, Math.round(width)), h = Math.max(1, Math.round(height));
      if (size.x === w && size.y === h && level === next) return;
      free();
      size = new Vector2(w, h);
      level = next;
      main = new WebGLRenderTarget(w, h, { type, format: RGBAFormat, samples: next.samples, minFilter: LinearFilter, magFilter: LinearFilter, generateMipmaps: false });
      const depth = new DepthTexture(w, h, UnsignedIntType);
      depth.minFilter = depth.magFilter = NearestFilter;
      main.depthTexture = depth;
    },
    draw(scene, camera, look) {
      const { x: w, y: h } = size;
      const auto = renderer.autoClear;
      renderer.setRenderTarget(main);
      renderer.autoClear = true;
      renderer.render(scene, camera);

      depthUniforms.tDepth.value = main.depthTexture;
      depthUniforms.lens.value.set(camera.near, camera.far);
      const up = Math.tan((camera.fov * Math.PI) / 360) / camera.zoom;
      view.value.set(up * camera.aspect, up);
      const u = endPass.uniforms;
      const on = u.on!.value as number[];

      const fog = far.fog.value;
      [fog[0], fog[1], fog[2]] = look.fog ? [look.fog[0], Math.max(look.fog[1], look.fog[0] + 1e-3), 1] : [0, 1, 0];
      fog[3] = look.floor ? 1 : 0;
      if (look.floor) far.edge.value = [look.floor.x, look.floor.z, look.floor.from, look.floor.to];
      far.toWorld.value = camera.matrixWorld;
      far.eye.value.setFromMatrixPosition(camera.matrixWorld);

      on[0] = level!.corners ? look.corners : 0;
      if (on[0] > 0) {
        const cw = Math.max(1, w >> 1), ch = Math.max(1, h >> 1);
        corners ??= new WebGLRenderTarget(cw, ch, { type: UnsignedByteType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter });
        cornersPass.uniforms.texel!.value.set(1 / w, 1 / h);
        cornersPass.uniforms.reach!.value = look.reach;
        run(cornersPass, corners);
        u.tCorners!.value = corners.texture;
        u.small!.value.set(1 / cw, 1 / ch);
      }

      on[1] = look.focus && look.focus.blur > 0.001 ? 1 : 0;
      if (on[1]) {
        const bw = Math.max(1, w >> 1), bh = Math.max(1, h >> 1);
        blur ??= plain(bw, bh, 2);
        const disc = Math.min(22, Math.max(3, bh * 0.028));
        focus.value = [look.focus!.distance, look.focus!.blur * 4, disc, level!.blurStep];
        deep.value = look.focus!.deep;
        focusPass.uniforms.tColor!.value = main.texture;
        focusPass.uniforms.texel!.value.set(1 / bw, 1 / bh);
        run(focusPass, blur);
        u.tBlur!.value = blur.textures[0];
        u.tNear!.value = blur.textures[1];
        u.blurred!.value.set(1 / bw, 1 / bh);
      }

      on[2] = look.bloom > 0 && light ? look.bloom * 0.55 : 0;
      if (on[2] > 0) {
        if (!steps.length) for (let i = 1; i <= BLOOM_STEPS && Math.min(w, h) >> i > 3; i++) steps.push(plain(w >> i, h >> i));
        let from: { texture: Texture; width: number; height: number } = main;
        steps.forEach((s, i) => {
          downPass.uniforms.tColor!.value = from.texture;
          downPass.uniforms.texel!.value.set(1 / from.width, 1 / from.height);
          downPass.uniforms.first!.value = i === 0 ? 1 : 0;
          run(downPass, s);
          from = s;
        });
        for (let i = steps.length - 1; i > 0; i--) {
          const s = steps[i]!;
          upPass.uniforms.tColor!.value = s.texture;
          upPass.uniforms.texel!.value.set(1 / s.width, 1 / s.height);
          upPass.uniforms.share!.value = 0.9;
          run(upPass, steps[i - 1]!, false);
        }
        if (steps[0]) u.tBloom!.value = steps[0].texture;
        else on[2] = 0;
      }

      on[3] = Math.max(0, FILMS.indexOf(look.film));
      u.behind!.value = look.behind ? [...look.behind, 1] : [0, 0, 0, 0];
      u.tColor!.value = main.texture;
      u.toneMappingExposure!.value = look.exposure;
      run(endPass, null);
      renderer.autoClear = auto;
    },
    dispose() {
      free();
      triangle.dispose();
      for (const m of [cornersPass, focusPass, downPass, upPass, endPass]) m.dispose();
    },
  };
}
