/**
 * SURFACES: three's physical material, with its colour, roughness and small relief worked out in the object's own volume.
 *
 * Every material of the kit is one of these: a MeshPhysicalMaterial (so all of three's settings still work on it) plus a recipe, a few lines of GLSL that
 * say what the surface is at a point. The point is the object's own, measured in the scene's units, so the pattern keeps its size when an object is
 * stretched, carries on round a corner, needs no texture coordinates, and every copy in a copies() gets a different piece of it.
 *
 * A recipe reads `p` (the point), `n` (the surface's direction there) and the settings `a`, `b`, `colorB`, `colorC`, and changes:
 *
 *   color   starts as the material's colour (times the copy's)      relief   the slope of the surface's height, which tilts the light
 *   rough, metal, coat                                              cavity   1 open, less in a crack, where less light gets in
 *
 * `far` is how much of the pattern still fits in a pixel (0 close, 1 too small to see): a recipe fades its finest detail by it, which is what keeps a
 * floor from shimmering in the distance.
 */
import { Color, Data3DTexture, LinearFilter, LinearMipmapLinearFilter, MeshPhysicalMaterial, RGBAFormat, RepeatWrapping, UnsignedByteType, Vector4 } from "three";
import type { MeshPhysicalMaterialParameters, WebGLProgramParametersWithUniforms } from "three";
import { BLOCK, BLOCK_CELLS, SLOPE, noiseBlock, piecesBlock } from "./noise.js";

function volume(data: Uint8Array<ArrayBuffer>): Data3DTexture {
  const t = new Data3DTexture(data, BLOCK, BLOCK, BLOCK);
  t.format = RGBAFormat;
  t.type = UnsignedByteType;
  t.wrapS = t.wrapT = t.wrapR = RepeatWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.unpackAlignment = 4;
  t.needsUpdate = true;
  return t;
}

// Worked out once a page, when the first surface that needs it is made.
let noiseTexture: Data3DTexture | undefined;
let piecesTexture: Data3DTexture | undefined;

export interface Recipe {
  name: string;
  /** GLSL statements. */
  body: string;
  /** It reads the block of pieces. */
  pieces?: boolean;
  /** GLSL added after the lights, with `L` (direction of the main light), `lit` (its colour) and `n` in view space: light that goes into the surface. */
  scatter?: boolean;
}

export interface Settings {
  a?: readonly [number, number?, number?, number?];
  b?: readonly [number, number?, number?, number?];
  colorB?: Color;
  colorC?: Color;
  /** How large the pattern is: 1 as made, for objects about one or two units across. */
  size?: number;
}

const HEAD = /* glsl */ `
uniform sampler3D tzNoise;
#ifdef TZ_PIECES
uniform sampler3D tzPieces;
#endif
uniform vec4 tzA, tzB;
uniform vec3 tzColorB, tzColorC;
uniform float tzSize;
varying vec3 vTzPoint;
varying vec3 vTzNormal;
flat varying mat3 vTzTurn;

struct TzSurface { vec3 color; float rough; float metal; float coat; float cavity; vec3 relief; };

// The block repeats, so it is never read along its own axes: a face of the object cuts it at a slant and does not meet the same place again.
const mat3 TZ_TURN = mat3(0.36, 0.48, -0.8, -0.8, 0.6, 0.0, 0.48, 0.64, 0.6);
// xyz the slope, w the value
vec4 tzN(vec3 p) {
  vec4 t = texture(tzNoise, TZ_TURN * p / ${BLOCK_CELLS}.0) * 2.0 - 1.0;
  return vec4((t.xyz * TZ_TURN) * ${SLOPE.toFixed(1)}, t.w);
}
vec4 tzCloud(vec3 p, int octaves, float gain) {
  vec4 s = vec4(0.0);
  float a = 0.6, f = 1.0;
  for (int i = 0; i < octaves; i++) {
    vec4 n = tzN(p * f + float(i) * vec3(1.7, 3.1, 5.3));
    s += vec4(n.xyz * f, n.w) * a;
    a *= gain;
    f *= 2.13;
  }
  return s;
}
#ifdef TZ_PIECES
vec4 tzP(vec3 p) { return texture(tzPieces, TZ_TURN * p / ${BLOCK_CELLS}.0); }
#endif
float tzHash(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}
// The flat side of a point on a box: 2D coordinates for bricks, boards and threads, and the way back for their slopes.
void tzSide(vec3 p, vec3 n, out vec2 uv, out vec3 du, out vec3 dv, out float side) {
  vec3 w = abs(n);
  if (w.y > w.x && w.y > w.z) { uv = p.xz; du = vec3(1, 0, 0); dv = vec3(0, 0, 1); side = 1.0; }
  else if (w.x > w.z) { uv = p.zy; du = vec3(0, 0, 1); dv = vec3(0, 1, 0); side = 2.0; }
  else { uv = p.xy; du = vec3(1, 0, 0); dv = vec3(0, 1, 0); side = 3.0; }
}
`;

/** A one-colour surface still gets the shared head: its recipe is empty. */
export class SurfaceMaterial extends MeshPhysicalMaterial {
  recipe: Recipe;
  settings: Settings;
  private readonly own: Record<string, { value: unknown }>;

  constructor(recipe: Recipe = { name: "plain", body: "" }, settings: Settings = {}, parameters: MeshPhysicalMaterialParameters = {}) {
    super(parameters);
    this.recipe = recipe;
    this.settings = settings;
    this.own = {
      tzNoise: { value: null },
      tzPieces: { value: null },
      tzA: { value: new Vector4() },
      tzB: { value: new Vector4() },
      tzColorB: { value: new Color() },
      tzColorC: { value: new Color() },
      tzSize: { value: 1 },
    };
  }

  /** The settings can change while the page runs (`material.settings.size = 2`): they are read before each draw. */
  override onBeforeRender(): void {
    const s = this.settings;
    const u = this.own;
    (u.tzA!.value as Vector4).set(s.a?.[0] ?? 0, s.a?.[1] ?? 0, s.a?.[2] ?? 0, s.a?.[3] ?? 0);
    (u.tzB!.value as Vector4).set(s.b?.[0] ?? 0, s.b?.[1] ?? 0, s.b?.[2] ?? 0, s.b?.[3] ?? 0);
    if (s.colorB) (u.tzColorB!.value as Color).copy(s.colorB);
    if (s.colorC) (u.tzColorC!.value as Color).copy(s.colorC);
    u.tzSize!.value = s.size && s.size > 0 ? s.size : 1;
  }

  override customProgramCacheKey(): string {
    return `tz-${this.recipe.name}`;
  }

  override onBeforeCompile(shader: WebGLProgramParametersWithUniforms): void {
    if (!this.recipe.body && !this.recipe.scatter) return;
    this.own.tzNoise!.value = noiseTexture ??= volume(noiseBlock());
    if (this.recipe.pieces) this.own.tzPieces!.value = piecesTexture ??= volume(piecesBlock());
    Object.assign(shader.uniforms, this.own);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vTzPoint;\nvarying vec3 vTzNormal;\nflat varying mat3 vTzTurn;")
      .replace(
        "#include <begin_vertex>",
        /* glsl */ `#include <begin_vertex>
        {
          mat4 tzModel = modelMatrix;
          vec3 tzPlace = vec3(0.0);
          #ifdef USE_INSTANCING
            tzModel = modelMatrix * instanceMatrix;
            tzPlace = fract(instanceMatrix[3].xyz * vec3(0.731, 0.417, 0.593)) * 7.0;
          #endif
          vec3 tzScale = vec3(length(tzModel[0].xyz), length(tzModel[1].xyz), length(tzModel[2].xyz));
          vTzPoint = position * tzScale + tzPlace;
          vTzNormal = normal / max(tzScale, vec3(1e-6));
          mat3 tzTurn = mat3(viewMatrix * tzModel);
          vTzTurn = mat3(tzTurn[0] / tzScale.x, tzTurn[1] / tzScale.y, tzTurn[2] / tzScale.z);
        }`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${this.recipe.pieces ? "#define TZ_PIECES\n" : ""}${HEAD}`)
      .replace(
        "#include <color_fragment>",
        /* glsl */ `#include <color_fragment>
        TzSurface tz = TzSurface(diffuseColor.rgb, roughness, metalness, 1.0, 1.0, vec3(0.0));
        {
          vec3 p = vTzPoint / tzSize;
          vec3 n = normalize(vTzNormal);
          vec3 tzD = fwidth(p);
          float far = max(tzD.x, max(tzD.y, tzD.z));
          vec4 a = tzA, b = tzB;
          vec3 colorB = tzColorB, colorC = tzColorC;
          #define color tz.color
          #define rough tz.rough
          #define metal tz.metal
          #define coat tz.coat
          #define cavity tz.cavity
          #define relief tz.relief
          ${this.recipe.body}
          #undef color
          #undef rough
          #undef metal
          #undef coat
          #undef cavity
          #undef relief
          diffuseColor.rgb = max(tz.color, vec3(0.0)) * tz.cavity;
        }`,
      )
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = clamp(tz.rough, 0.0, 1.0);")
      .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\nmetalnessFactor = clamp(tz.metal, 0.0, 1.0);")
      .replace(
        "#include <normal_fragment_maps>",
        /* glsl */ `#include <normal_fragment_maps>
        {
          vec3 g = vTzTurn * tz.relief;
          normal = normalize(normal - (g - dot(g, normal) * normal));
        }`,
      )
      .replace(
        "#include <lights_physical_fragment>",
        /* glsl */ `#include <lights_physical_fragment>
        material.specularF90 *= tz.cavity;
        #ifdef USE_CLEARCOAT
          material.clearcoat *= tz.coat;
        #endif`,
      )
      .replace(
        "#include <lights_fragment_end>",
        this.recipe.scatter
          ? /* glsl */ `#include <lights_fragment_end>
        // Light that goes in and comes out again: it wraps past the edge of the shadow and shows through where the shape is thin against the light.
        #if NUM_DIR_LIGHTS > 0
        {
          vec3 L = directionalLights[0].direction;
          float d = dot(normal, L);
          float wrapped = max(0.0, (d + tzA.x) / (1.0 + tzA.x)) - max(0.0, d);
          float through = pow(saturate(dot(geometryViewDir, -normalize(L + normal * 0.35))), 3.0) * tzA.y;
          reflectedLight.directDiffuse += directionalLights[0].color * (wrapped * 0.8 + through) * tzColorB * RECIPROCAL_PI;
          float rim = pow(1.0 - saturate(dot(normal, geometryViewDir)), 3.0);
          reflectedLight.indirectDiffuse += reflectedLight.indirectDiffuse * tzColorB * rim * 0.6;
        }
        #endif`
          : "#include <lights_fragment_end>",
      );
  }

  override copy(source: this): this {
    super.copy(source);
    this.recipe = source.recipe;
    this.settings = { ...source.settings };
    return this;
  }
}
