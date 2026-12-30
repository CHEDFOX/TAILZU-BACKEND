/**
 * THE MATERIALS a page asks for by name. Each is a recipe (see surface.ts) and the physical numbers that go with it; nothing is downloaded.
 */
import { Color, DoubleSide, MeshPhysicalMaterial, SRGBColorSpace } from "three";
import type { ColorRepresentation, MeshPhysicalMaterialParameters } from "three";
import { SurfaceMaterial, type Recipe, type Settings } from "./surface.js";

/** What every material takes besides its own settings: the pattern's size, and any of three's own MeshPhysicalMaterial settings. */
export interface Common extends Omit<MeshPhysicalMaterialParameters, "color" | "roughness"> {
  color?: ColorRepresentation;
  roughness?: number;
  /** How large the pattern is; 1 suits an object one or two units across. */
  size?: number;
}

// The colour a real metal reflects, in light, not in paint: "gold" the CSS colour is a yellow no metal has.
const METALS: Readonly<Record<string, readonly [number, number, number]>> = {
  gold: [1.0, 0.71, 0.29],
  silver: [0.97, 0.96, 0.92],
  copper: [0.95, 0.52, 0.37],
  brass: [0.91, 0.72, 0.38],
  bronze: [0.71, 0.45, 0.25],
  steel: [0.56, 0.57, 0.58],
  iron: [0.42, 0.41, 0.4],
  chrome: [0.72, 0.74, 0.76],
  aluminium: [0.91, 0.92, 0.92],
  aluminum: [0.91, 0.92, 0.92],
  titanium: [0.54, 0.5, 0.45],
  rosegold: [0.95, 0.62, 0.51],
};

const of = (c: ColorRepresentation): Color => new Color(c);
const metalColor = (c: ColorRepresentation): Color => {
  const known = typeof c === "string" ? METALS[c.toLowerCase().replace(/[\s-]/g, "")] : undefined;
  return known ? new Color(known[0], known[1], known[2]) : of(c);
};
/** The same colour, lighter or darker: for a pattern's second colour when the page names only one. */
const shade = (c: Color, by: number): Color => {
  const h = { h: 0, s: 0, l: 0 };
  c.getHSL(h, SRGBColorSpace);
  return new Color().setHSL(h.h, Math.min(1, h.s * (by < 0 ? 1.1 : 0.9)), Math.min(1, Math.max(0, h.l * (1 + by))), SRGBColorSpace);
};

function make(recipe: Recipe, settings: Settings, defaults: MeshPhysicalMaterialParameters, o: Common, own: readonly string[] = []): SurfaceMaterial {
  const rest: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) if (v !== undefined && k !== "size" && k !== "color" && !own.includes(k)) rest[k] = v;
  return new SurfaceMaterial(recipe, { size: o.size, ...settings }, { ...defaults, ...(rest as MeshPhysicalMaterialParameters) });
}

// ------------------------------------------------------------------------------------------------ the recipes

const PLASTIC: Recipe = {
  name: "plastic",
  body: /* glsl */ `
    vec4 c = tzCloud(p * 90.0, 2, 0.5);
    float seen = 1.0 - smoothstep(0.002, 0.012, far);
    relief = c.xyz * a.x * seen;
    rough += c.w * 0.05 * seen + tzN(p * 1.7).w * 0.04;`,
};

const METAL: Recipe = {
  name: "metal",
  pieces: true,
  body: /* glsl */ `
    // a.x brushed, a.y hammered. Nothing polished is spotless: a breath of unevenness in the shine is what makes it read as metal.
    vec4 smudge = tzCloud(p * vec3(1.3, 1.9, 1.3), 3, 0.55);
    rough += smudge.w * (0.05 + rough * 0.12);
    if (a.x > 0.0) {
      vec3 s = vec3(1.2, 70.0, 70.0);
      vec4 k = tzN(p * s) + 0.7 * tzN(p * s * 2.3 + 3.0);
      float seen = 1.0 - smoothstep(0.004, 0.03, far);
      relief += k.xyz * vec3(0.0, 0.12, 0.12) * a.x * seen;
      rough += 0.12 * a.x + k.w * 0.07 * a.x * seen;
      color *= 1.0 + k.w * 0.1 * a.x * seen;
    }
    if (a.y > 0.0) {
      const float e = 0.05;
      vec3 q = p * 7.0;
      float h = tzP(q).r;
      vec3 g = vec3(tzP(q + vec3(e, 0, 0)).r, tzP(q + vec3(0, e, 0)).r, tzP(q + vec3(0, 0, e)).r) - h;
      relief += g / e * 0.35 * a.y;
      cavity *= 1.0 - 0.15 * a.y * (1.0 - smoothstep(0.0, 0.2, tzP(q).g));
    }`,
};

const PAINT: Recipe = {
  name: "carpaint",
  body: /* glsl */ `
    // Flakes of metal under the lacquer, each lying its own way; past the size of a pixel they are only a softer shine.
    float seen = 1.0 - smoothstep(0.0025, 0.009, far);
    vec3 cellAt = floor(p * 160.0);
    vec3 r = vec3(tzHash(cellAt), tzHash(cellAt + 17.0), tzHash(cellAt + 43.0)) - 0.5;
    relief = r * a.x * seen;
    rough += (1.0 - seen) * 0.08;
    // Seen from the side the paint is deeper.
    float edge = 1.0 - abs(dot(normalize(vViewPosition), normalize(vNormal)));
    color = mix(color, colorB, smoothstep(0.35, 1.0, edge) * 0.85);
    color *= 1.0 + r.x * 0.35 * a.x * seen;`,
};

const CERAMIC: Recipe = {
  name: "ceramic",
  body: /* glsl */ `
    // Thrown by hand: never quite even, a little thinner in its glaze here and there.
    vec4 w = tzCloud(p * 2.2, 2, 0.5);
    relief = w.xyz * 0.012;
    color *= 1.0 + w.w * 0.06;
    rough += w.w * 0.05;
    if (a.x > 0.0) {
      float s = tzN(p * 23.0).w * 0.7 + tzN(p * 47.0 + 5.0).w * 0.45;
      float dots = smoothstep(0.62 - 0.22 * a.x, 0.72 - 0.2 * a.x, s);
      color = mix(color, colorB, dots * 0.8);
      relief += tzN(p * 23.0).xyz * dots * 0.02;
    }`,
};

const WOOD: Recipe = {
  name: "wood",
  body: /* glsl */ `
    // q runs along the grain in x. a.x which way the grain runs, a.y boards, a.z their width.
    vec3 q = a.x < 0.5 ? p : (a.x < 1.5 ? p.yxz : p.zxy);
    vec3 qn = a.x < 0.5 ? n : (a.x < 1.5 ? n.yxz : n.zxy);
    float gap = 0.0; vec3 gapSlope = vec3(0.0); float own = 0.0;
    if (a.y > 0.0) {
      bool flatSide = abs(qn.y) > abs(qn.z);
      float across = (flatSide ? q.z : q.y) / a.z;
      float row = floor(across);
      float along = q.x / (a.z * 8.5) + tzHash(vec3(row, 3.0, 7.0)) * 5.0;
      float plank = floor(along);
      own = tzHash(vec3(row, plank, 11.0));
      vec2 e = vec2(min(fract(along), 1.0 - fract(along)) * a.z * 8.5, min(fract(across), 1.0 - fract(across)) * a.z);
      float d = min(e.x, e.y);
      float w = max(far * 0.8, 0.0022);
      gap = (1.0 - smoothstep(w * 0.4, w * 1.6, d)) * min(1.0, 0.0035 / w);
      q += vec3(own * 31.0, own * 7.0, tzHash(vec3(plank, row, 5.0)) * 9.0);
    }
    // The rings of the trunk, cut a little off its heart, wandering along the length.
    vec4 bend = tzCloud(q * vec3(0.35, 1.1, 1.1), 2, 0.5);
    vec2 heart = vec2(q.y + 0.55, q.z - 0.18) + bend.w * 0.14;
    float t = length(heart * vec2(1.0, 0.75)) * 11.0 + tzN(q * vec3(0.9, 5.0, 5.0)).w * 0.4;
    // Good years and bad ones: no two rings are as wide or as dark.
    t += tzN(vec3(t * 0.31, own * 9.0, 2.0)).w * 1.5;
    float year = tzHash(vec3(floor(t), own * 97.0, 8.0));
    float s = fract(t);
    float ring = smoothstep(0.15, 0.82, s) * (1.0 - smoothstep(0.88, 1.0, s));
    ring = mix(ring * (0.35 + 0.65 * year), 0.32, smoothstep(0.2, 0.8, fwidth(length(heart * vec2(1.0, 0.75)) * 11.0)));
    vec4 fibre = tzN(q * vec3(2.2, 48.0, 48.0));
    vec4 fine = tzN(q * vec3(5.0, 130.0, 130.0) + 9.0);
    float seen = 1.0 - smoothstep(0.004, 0.022, far);
    float pore = smoothstep(0.25, 0.6, fine.w) * seen;
    color = mix(color, colorB, clamp(ring * 0.6 + fibre.w * 0.28 + tzN(q * vec3(0.5, 2.0, 2.0) + 4.0).w * 0.25, 0.0, 1.0));
    color *= (1.0 - pore * 0.22) * (1.0 + (own - 0.5) * 0.34);
    rough += ring * 0.05 + pore * 0.12 + fibre.w * 0.05;
    vec3 g = (fibre.xyz * vec3(0.0, 1.0, 1.0) * 0.05 + fine.xyz * vec3(0.0, 1.0, 1.0) * 0.05) * seen * a.w;
    relief = a.x < 0.5 ? g : (a.x < 1.5 ? g.yxz : g.yzx);
    cavity *= 1.0 - gap * 0.85;
    coat *= 1.0 - gap;`,
};

const MARBLE: Recipe = {
  name: "marble",
  body: /* glsl */ `
    vec3 q = p * 1.15;
    vec4 w = tzCloud(q, 3, 0.55);
    vec4 w2 = tzCloud(q * 1.7 + 11.0, 2, 0.5);
    vec3 bent = q + vec3(w.w, w2.w, w.w - w2.w) * 0.55;
    // A vein is where slow noise passes through zero, so it is a sheet through the stone and carries on round every corner.
    // Leaning one way, as the rock was pressed.
    bent = bent * mat3(0.74, -0.55, 0.39, 0.62, 0.78, -0.09, -0.25, 0.31, 0.92) * vec3(0.55, 1.35, 1.0);
    float v1 = abs(tzN(bent * 0.95 + 2.0).w + 0.3 * tzN(bent * 2.4 + 6.0).w + 0.12 * tzN(bent * 6.1).w);
    float v2 = abs(tzN(bent * 2.1 + 14.0).w + 0.35 * tzN(bent * 5.3).w);
    float wide = smoothstep(-0.45, 0.55, tzN(q * 0.9 + 21.0).w);
    float vein = (1.0 - smoothstep(0.0, 0.035 + 0.05 * wide, v1)) * (0.45 + 0.55 * wide);
    vein = max(vein, (1.0 - smoothstep(0.0, 0.3, v1)) * 0.38 * wide);
    vein = max(vein, (1.0 - smoothstep(0.0, 0.045, v2)) * 0.42 * wide);
    float haze = smoothstep(-0.25, 0.65, w.w + w2.w * 0.5);
    color = mix(color, mix(color, colorB, 0.3), haze * 0.75 * a.x);
    color = mix(color, colorB, clamp(vein * a.x, 0.0, 1.0));
    color *= 1.0 + tzN(p * 38.0).w * 0.035 * (1.0 - smoothstep(0.004, 0.02, far));
    rough += vein * 0.07 + w2.w * 0.02;`,
};

const GRANITE: Recipe = {
  name: "granite",
  pieces: true,
  body: /* glsl */ `
    // a.x how large the grains are against a unit, a.y polished pieces set in cement (terrazzo) instead of grains grown together.
    vec4 g1 = tzP(p * a.x);
    if (a.y > 0.5) {
      vec4 g2 = tzP(p * a.x * 2.1 + 3.0);
      float edge = max(far * a.x, 0.02);
      float chip1 = smoothstep(0.1, 0.1 + edge, g1.g) * step(0.42, g1.b) * (1.0 - smoothstep(0.52, 0.52 + edge, g1.r * 1.275));
      float chip2 = smoothstep(0.12, 0.12 + edge * 2.0, g2.g) * step(0.5, g2.b) * (1.0 - smoothstep(0.5, 0.5 + edge * 2.0, g2.r * 1.275)) * (1.0 - chip1);
      vec3 c1 = g1.a < 0.34 ? colorB : (g1.a < 0.67 ? colorC : mix(colorB, vec3(1.0), 0.65));
      vec3 c2 = g2.a < 0.5 ? colorC : mix(colorB, vec3(0.9), 0.35);
      color *= 1.0 + tzN(p * 60.0).w * 0.05;
      color = mix(color, c2 * (0.85 + 0.3 * g2.b), chip2);
      color = mix(color, c1 * (0.85 + 0.3 * g1.b), chip1);
      rough += 0.05 * (1.0 - chip1);
    } else {
      vec4 g2 = tzP(p.zxy * a.x * 1.9 + 5.0);
      vec4 g3 = tzP(p.yzx * a.x * 3.7 + 9.0);
      // What a grain is, is only sure inside it: its border is the stone between.
      vec3 inside = smoothstep(vec3(0.04), vec3(0.2), vec3(g1.g, g2.g, g3.g));
      float dark = smoothstep(0.6, 0.72, g2.a) * inside.y;
      color = mix(color, colorB, smoothstep(0.45, 0.6, g1.a) * inside.x * (0.45 + 0.5 * g1.b));
      color = mix(color, vec3(0.94, 0.93, 0.9), smoothstep(0.7, 0.8, g3.b) * inside.z * 0.75);
      color = mix(color, colorC, dark * 0.92);
      color *= 0.88 + 0.24 * g3.a;
      rough += dark * 0.08 + g3.a * 0.05;
    }`,
};

const CONCRETE: Recipe = {
  name: "concrete",
  body: /* glsl */ `
    vec4 stain = tzCloud(p * 1.1, 4, 0.6);
    vec4 sand = tzCloud(p * 34.0, 2, 0.6);
    float seen = 1.0 - smoothstep(0.006, 0.03, far);
    // Air bubbles left by the pour.
    float hole = tzN(p * 7.3 + 3.0).w * 0.6 + tzN(p * 17.0).w * 0.5;
    float pit = smoothstep(0.52, 0.6, hole) * a.x;
    color = mix(color, colorB, smoothstep(-0.5, 0.7, stain.w) * 0.6);
    color *= 1.0 + sand.w * 0.12 * seen;
    rough += stain.w * 0.06;
    relief = sand.xyz * 0.012 * seen + tzN(p * 17.0).xyz * pit * 0.12 + stain.xyz * 0.01;
    cavity *= 1.0 - pit * 0.55;`,
};

const BRICK: Recipe = {
  name: "brick",
  body: /* glsl */ `
    // a: brick length, height, joint, how rough. b.x laid half a brick over (a wall) or in line (tiles), b.y how much each one differs, b.z glazed
    vec2 uv; vec3 du, dv; float side;
    tzSide(p, n, uv, du, dv, side);
    vec4 wob = tzCloud(p * 11.0, 3, 0.55);
    vec2 pitch = a.xy + a.z;
    vec2 g = uv / pitch;
    float row = floor(g.y);
    g.x += mod(row, 2.0) * 0.5 * b.x;
    vec2 id = floor(g);
    vec2 f = (fract(g) - 0.5) * pitch;
    vec2 e = a.xy * 0.5 - abs(f) + wob.w * 0.0035 * a.w;
    float d = min(e.x, e.y);
    float aa = max(far * 0.75, a.z * 0.18);
    float face = smoothstep(-aa, aa, d);
    face = mix(face, a.x * a.y / (pitch.x * pitch.y), smoothstep(a.z, a.z * 5.0, far));
    float r1 = tzHash(vec3(id, side)), r2 = tzHash(vec3(id + 7.0, side));
    vec3 one = mix(color, r1 < 0.5 ? colorB : color * 0.72, r2 * b.y);
    one *= 1.0 + (r1 - 0.5) * 0.35 * b.y + wob.w * 0.22 * a.w;
    color = mix(colorC * (1.0 + tzN(p * 45.0).w * 0.12), one, face);
    rough = mix(0.93, rough, face);
    // The slope at the edge of a brick, and its own tilt: no two are laid quite flat.
    float bevel = a.z * 0.9;
    vec2 edge = vec2(e.x < e.y ? -sign(f.x) : 0.0, e.x < e.y ? 0.0 : -sign(f.y)) * (1.0 - smoothstep(0.0, bevel, abs(d))) * (1.0 - smoothstep(a.z * 0.5, a.z * 2.0, far));
    vec2 lean = (vec2(r1, r2) - 0.5) * 0.05 * b.y * face;
    relief = du * (edge.x * 0.75 + lean.x) + dv * (edge.y * 0.75 + lean.y);
    relief += (wob.xyz * 0.02 + tzN(p * 70.0).xyz * 0.03) * a.w * (1.0 - smoothstep(0.004, 0.02, far));
    cavity *= mix(0.62, 1.0, smoothstep(-a.z * 0.5, a.z * 0.7, d + smoothstep(a.z, a.z * 5.0, far)));
    coat *= face;`,
};

const FABRIC: Recipe = {
  name: "fabric",
  body: /* glsl */ `
    // Threads over and under. a.x threads to a unit, a.y how strongly they stand up, a.z a nap (velvet) instead of a weave.
    vec4 fold = tzCloud(p * 3.0, 3, 0.5);
    if (a.z > 0.5) {
      // The nap lies this way here and that way there, and is light at the edge of the shape.
      vec4 nap = tzCloud(p * vec3(2.0, 3.5, 2.0), 3, 0.6);
      float edge = 1.0 - abs(dot(normalize(vViewPosition), normalize(vNormal)));
      color *= 0.72 + 0.5 * edge * edge + nap.w * 0.28;
      relief = nap.xyz * 0.03 + tzN(p * 120.0).xyz * 0.05 * (1.0 - smoothstep(0.003, 0.01, far));
    } else {
      vec3 w = pow(abs(n), vec3(6.0));
      w /= w.x + w.y + w.z;
      float seen = 1.0 - smoothstep(0.25, 0.75, far * a.x);
      float up = 0.0; float tone = 0.0; vec3 g = vec3(0.0);
      for (int i = 0; i < 3; i++) {
        if (w[i] < 0.04) continue;
        vec2 uv = i == 0 ? p.zy : (i == 1 ? p.xz : p.xy);
        vec3 du = i == 0 ? vec3(0, 0, 1) : vec3(1, 0, 0);
        vec3 dv = i == 1 ? vec3(0, 0, 1) : vec3(0, 1, 0);
        // No thread is straight or even.
        uv += vec2(tzN(vec3(uv.y * 9.0, uv.x * 1.5, 1.0)).w, tzN(vec3(uv.x * 9.0, uv.y * 1.5, 6.0)).w) * 0.22 / a.x;
        vec2 t = uv * a.x;
        vec2 c = floor(t), f = fract(t) - 0.5;
        bool over = mod(c.x + c.y, 2.0) < 0.5;
        vec2 arc = sqrt(max(vec2(0.02), 1.0 - 3.6 * f * f));
        float h = over ? arc.x * (0.6 + 0.4 * cos(f.y * PI)) : arc.y * (0.6 + 0.4 * cos(f.x * PI));
        vec2 s = over ? vec2(-3.6 * f.x / arc.x, -1.2 * sin(f.y * PI)) : vec2(-1.2 * sin(f.x * PI), -3.6 * f.y / arc.y);
        up += h * w[i];
        tone += (tzHash(vec3(over ? c.x : 91.0, over ? 37.0 : c.y, float(i))) - 0.5) * w[i];
        g += (du * s.x + dv * s.y) * w[i];
      }
      relief = g * 0.16 * a.y * seen;
      cavity *= mix(0.86, 0.5 + 0.55 * up, seen);
      color = mix(color, colorB, clamp(0.35 + tone * 0.7, 0.0, 1.0) * 0.55);
    }
    relief += fold.xyz * 0.02;
    color *= 1.0 + fold.w * 0.08;`,
};

const LEATHER: Recipe = {
  name: "leather",
  pieces: true,
  body: /* glsl */ `
    const float e = 0.09;
    vec4 wander = tzCloud(p * 4.0, 2, 0.5);
    vec3 q = p * 26.0 + wander.xyz * 0.25;
    vec4 c = tzP(q);
    float h = smoothstep(0.0, 0.4, c.g);
    vec3 up = vec3(tzP(q + vec3(e, 0, 0)).g, tzP(q + vec3(0, e, 0)).g, tzP(q + vec3(0, 0, e)).g);
    float seen = 1.0 - smoothstep(0.006, 0.025, far);
    relief = -(smoothstep(vec3(0.0), vec3(0.4), up) - h) / e * 0.1 * a.x * seen + wander.xyz * 0.015;
    cavity *= mix(0.9, 0.62 + 0.38 * h, seen);
    color = mix(color, colorB, 0.35 + wander.w * 0.45 + (c.b - 0.5) * 0.25 * seen);
    rough += (1.0 - h) * 0.2 * seen + wander.w * 0.1;`,
};

const RUST: Recipe = {
  name: "rust",
  body: /* glsl */ `
    // a.x how much of it has gone: it starts in patches and runs down.
    vec4 patchy = tzCloud(p * vec3(1.6, 1.0, 1.6), 4, 0.6);
    vec4 grain = tzCloud(p * 24.0, 3, 0.6);
    float m = patchy.w + grain.w * 0.16 + (a.x - 0.5) * 1.5;
    float gone = smoothstep(-0.02, 0.07, m);
    float deep = smoothstep(0.05, 0.6, m + grain.w * 0.3);
    vec3 orange = mix(colorB, colorC, deep) * (1.0 + grain.w * 0.45);
    float seen = 1.0 - smoothstep(0.006, 0.03, far);
    // It is brown before it is dull: the edge of a patch is not bare metal without its shine.
    color = mix(color * (1.0 + patchy.w * 0.15), orange * (0.55 + 0.45 * gone), smoothstep(-0.07, 0.0, m));
    metal = mix(metal, 0.0, gone);
    rough = mix(rough + patchy.w * 0.08, 0.88, gone);
    relief = grain.xyz * 0.03 * gone * seen + patchy.xyz * 0.02 * gone;
    cavity *= 1.0 - gone * 0.2 * smoothstep(0.1, -0.4, grain.w);`,
};

const WAX: Recipe = {
  name: "wax",
  scatter: true,
  body: /* glsl */ `
    vec4 w = tzCloud(p * 2.4, 3, 0.5);
    color = mix(color, color * colorB * 1.25, 0.12 + 0.2 * (w.w + 0.4) * a.z);
    rough += w.w * 0.06;
    if (a.w > 0.0) {
      // Skin: pores, and the finest of creases between them.
      float seen = 1.0 - smoothstep(0.002, 0.012, far);
      vec4 f = tzCloud(p * 60.0, 2, 0.6);
      relief = f.xyz * 0.006 * a.w * seen;
      rough += f.w * 0.12 * a.w * seen;
    } else relief = w.xyz * 0.012;`,
};

const GROUND: Recipe = {
  name: "earth",
  body: /* glsl */ `
    // Land by its lie: the colour on the level, colorB where it is steep, colorC (snow, by default) above a.x.
    vec3 up = normalize(vec3(n.x, n.y, n.z));
    vec4 c = tzCloud(p * 0.9, 4, 0.6);
    vec4 fine = tzCloud(p * 13.0, 3, 0.6);
    float seen = 1.0 - smoothstep(0.015, 0.12, far);
    float steep = smoothstep(0.86, 0.68, up.y + c.w * 0.1);
    float layers = tzN(vec3(p.x * 0.4, p.y * 7.0, p.z * 0.4) + c.w).w;
    vec3 low = color * (1.0 + c.w * 0.45 + fine.w * 0.3 * seen);
    vec3 rock = colorB * (1.0 + layers * 0.35 + fine.w * 0.35 * seen);
    color = mix(low, rock, steep);
    float white = smoothstep(a.x - 0.12, a.x + 0.12, p.y + c.w * 0.3) * smoothstep(0.55, 0.8, up.y + c.w * 0.1);
    color = mix(color, colorC, white);
    rough = mix(rough, 0.6, white);
    relief = (fine.xyz * 0.05 * seen + c.xyz * 0.06) * (1.0 - white * 0.8);`,
};

const WATER: Recipe = {
  name: "water",
  body: /* glsl */ `
    // Small waves on larger ones. Far away they are finer than a pixel, and what is left of them is a longer shine.
    vec3 q = vec3(p.x, p.y * 0.3, p.z);
    vec4 w = tzCloud(q * vec3(1.1, 1.0, 1.7), 2, 0.5) + 0.5 * tzCloud(q * vec3(3.9, 1.0, 5.3) + 4.0, 3, 0.55);
    float seen = 1.0 - smoothstep(0.02, 0.35, far);
    relief = w.xyz * vec3(1.0, 0.0, 1.0) * 0.09 * a.x * seen;
    rough += (1.0 - seen) * 0.18 * min(1.0, a.x);
    float edge = 1.0 - abs(dot(normalize(vViewPosition), normalize(vNormal)));
    color = mix(colorB, color, clamp(edge * 0.8 + w.w * 0.25, 0.0, 1.0));`,
};

// ------------------------------------------------------------------------------------------------ by name

export interface MetalOptions extends Common {
  /** 0..1: fine lines along x. */
  brushed?: number | boolean;
  /** 0..1: beaten by hand. */
  hammered?: number | boolean;
}
const share = (v: number | boolean | undefined): number => (v === true ? 1 : v === false || v === undefined ? 0 : v);

export const materials = {
  /** `color`: gold, silver, copper, brass, bronze, steel, chrome, titanium, … or any CSS colour. */
  metal: (o: MetalOptions = {}): SurfaceMaterial =>
    make(METAL, { a: [share(o.brushed), share(o.hammered)] }, { color: metalColor(o.color ?? "steel"), metalness: 1, roughness: 0.22 }, o, ["brushed", "hammered"]),

  carPaint: (o: Common & { flakes?: number } = {}): SurfaceMaterial => {
    const c = of(o.color ?? "#9c1420");
    return make(PAINT, { a: [0.5 * (o.flakes ?? 1)], colorB: shade(c, -0.55) }, { color: c, metalness: 0.55, roughness: 0.38, clearcoat: 1, clearcoatRoughness: 0.03 }, o, ["flakes"]);
  },

  plastic: (o: Common & { grain?: number } = {}): SurfaceMaterial =>
    make(PLASTIC, { a: [0.02 * (o.grain ?? 1)] }, { color: of(o.color ?? "#e8e6e1"), roughness: 0.38, ior: 1.46 }, o, ["grain"]),

  rubber: (o: Common = {}): SurfaceMaterial => make(PLASTIC, { a: [0.05] }, { color: of(o.color ?? "#1d1e20"), roughness: 0.82 }, o),

  /** `speckle` 0..1: the brown dots of stoneware. */
  ceramic: (o: Common & { speckle?: number; speckleColor?: ColorRepresentation } = {}): SurfaceMaterial =>
    make(CERAMIC, { a: [o.speckle ?? 0], colorB: of(o.speckleColor ?? "#4a3524") }, { color: of(o.color ?? "#efe9dd"), roughness: 0.42, clearcoat: 0.85, clearcoatRoughness: 0.12 }, o, ["speckle", "speckleColor"]),

  /** `roughness` above 0 frosts it; `thickness` is how much of it the light goes through. */
  glass: (o: Common & { thickness?: number } = {}): MeshPhysicalMaterial => {
    const { color, size: _size, thickness = 0.35, ...rest } = o;
    const tint = of(color ?? "#ffffff");
    return new MeshPhysicalMaterial({
      color: "#ffffff",
      roughness: 0.02,
      metalness: 0,
      transmission: 1,
      ior: 1.5,
      thickness,
      attenuationColor: tint,
      attenuationDistance: color === undefined ? Infinity : thickness * 1.2,
      specularIntensity: 1,
      envMapIntensity: 1.15,
      side: DoubleSide,
      ...rest,
    });
  },

  /** `grain`: the axis it runs along. `boards`: a floor or a table top of boards. */
  wood: (o: Common & { dark?: ColorRepresentation; grain?: "x" | "y" | "z"; boards?: boolean | number; varnish?: number } = {}): SurfaceMaterial => {
    const c = of(o.color ?? "#b98352");
    const coat = o.varnish ?? 0.25;
    return make(
      WOOD,
      { a: [o.grain === "y" ? 1 : o.grain === "z" ? 2 : 0, o.boards ? 1 : 0, typeof o.boards === "number" ? o.boards : 0.16, 1], colorB: o.dark ? of(o.dark) : shade(c, -0.45) },
      { color: c, roughness: 0.52, clearcoat: coat, clearcoatRoughness: 0.28 },
      o,
      ["dark", "grain", "boards", "varnish"],
    );
  },

  marble: (o: Common & { veins?: ColorRepresentation; amount?: number } = {}): SurfaceMaterial =>
    make(MARBLE, { a: [o.amount ?? 1], colorB: of(o.veins ?? "#6d7178") }, { color: of(o.color ?? "#f1efeb"), roughness: 0.16, clearcoat: 0.4, clearcoatRoughness: 0.05 }, o, ["veins", "amount"]),

  granite: (o: Common & { second?: ColorRepresentation; dark?: ColorRepresentation } = {}): SurfaceMaterial =>
    make(GRANITE, { a: [22], colorB: of(o.second ?? "#a58d80"), colorC: of(o.dark ?? "#24262a") }, { color: of(o.color ?? "#b9b6b1"), roughness: 0.22, clearcoat: 0.3, clearcoatRoughness: 0.08 }, o, ["second", "dark"]),

  terrazzo: (o: Common & { chips?: ColorRepresentation; chips2?: ColorRepresentation } = {}): SurfaceMaterial =>
    make(GRANITE, { a: [7, 1], colorB: of(o.chips ?? "#b4573c"), colorC: of(o.chips2 ?? "#3f5b57") }, { color: of(o.color ?? "#ebe4d8"), roughness: 0.24, clearcoat: 0.3, clearcoatRoughness: 0.1 }, o, ["chips", "chips2"]),

  concrete: (o: Common & { holes?: number } = {}): SurfaceMaterial => {
    const c = of(o.color ?? "#a9a7a2");
    return make(CONCRETE, { a: [o.holes ?? 1], colorB: shade(c, -0.24) }, { color: c, roughness: 0.86 }, o, ["holes"]);
  },

  brick: (o: Common & { second?: ColorRepresentation; mortar?: ColorRepresentation } = {}): SurfaceMaterial => {
    const c = of(o.color ?? "#9a4b34");
    return make(BRICK, { a: [0.215, 0.065, 0.011, 1], b: [1, 1, 0], colorB: o.second ? of(o.second) : shade(c, 0.22), colorC: of(o.mortar ?? "#b9b0a3") }, { color: c, roughness: 0.84 }, o, ["second", "mortar"]);
  },

  /** `tile`: [width, height] of one. */
  tiles: (o: Common & { grout?: ColorRepresentation; tile?: readonly [number, number]; offset?: boolean } = {}): SurfaceMaterial => {
    const c = of(o.color ?? "#dfe7e4");
    return make(
      BRICK,
      { a: [o.tile?.[0] ?? 0.15, o.tile?.[1] ?? 0.15, 0.006, 0.12], b: [o.offset ? 1 : 0, 0.35, 1], colorB: shade(c, -0.12), colorC: of(o.grout ?? "#c9c5bc") },
      { color: c, roughness: 0.2, clearcoat: 0.8, clearcoatRoughness: 0.06 },
      o,
      ["grout", "tile", "offset"],
    );
  },

  /** `threads` to a unit. */
  fabric: (o: Common & { second?: ColorRepresentation; threads?: number } = {}): SurfaceMaterial => {
    const c = of(o.color ?? "#8a9a92");
    return make(FABRIC, { a: [o.threads ?? 60, 1, 0], colorB: o.second ? of(o.second) : shade(c, -0.2) }, { color: c, roughness: 0.92, sheen: 0.5, sheenRoughness: 0.6, sheenColor: shade(c, 0.3), specularIntensity: 0.8 }, o, ["second", "threads"]);
  },

  velvet: (o: Common = {}): SurfaceMaterial => {
    const c = of(o.color ?? "#5b1f3a");
    return make(FABRIC, { a: [60, 1, 1] }, { color: c, roughness: 0.95, sheen: 1, sheenRoughness: 0.35, sheenColor: shade(c, 0.8), specularIntensity: 0.6 }, o);
  },

  leather: (o: Common = {}): SurfaceMaterial => {
    const c = of(o.color ?? "#6b3d22");
    return make(LEATHER, { a: [1], colorB: shade(c, -0.35) }, { color: c, roughness: 0.5, specularIntensity: 0.8 }, o);
  },

  /** `amount` 0..1: how much of the metal has gone. */
  rust: (o: Common & { amount?: number } = {}): SurfaceMaterial =>
    make(RUST, { a: [o.amount ?? 0.5], colorB: of("#a4511f"), colorC: of("#4a2113") }, { color: metalColor(o.color ?? "steel"), metalness: 1, roughness: 0.38 }, o, ["amount"]),

  /** Light goes into it: wax, soap, jade, candles, sweets. `glow` is the colour that comes out again. */
  wax: (o: Common & { glow?: ColorRepresentation } = {}): SurfaceMaterial => {
    const c = of(o.color ?? "#ecd9b4");
    return make(WAX, { a: [0.55, 0.9, 1, 0], colorB: o.glow ? of(o.glow) : shade(c, 0.1) }, { color: c, roughness: 0.42, clearcoat: 0.15, clearcoatRoughness: 0.4 }, o, ["glow"]);
  },

  skin: (o: Common = {}): SurfaceMaterial => {
    const c = of(o.color ?? "#c58c6d");
    return make(WAX, { a: [0.4, 0.45, 0.5, 1], colorB: of("#c4422a") }, { color: c, roughness: 0.5, sheen: 0.25, sheenRoughness: 0.5, sheenColor: shade(c, 0.4), specularIntensity: 0.7 }, o);
  },

  /** Land: `color` on the level, `rock` where it is steep, `snow` above `snowline` (a height). */
  earth: (o: Common & { rock?: ColorRepresentation; snow?: ColorRepresentation; snowline?: number } = {}): SurfaceMaterial =>
    make(GROUND, { a: [o.snowline ?? 1e6], colorB: of(o.rock ?? "#6e655c"), colorC: of(o.snow ?? "#f3f6fa") }, { color: of(o.color ?? "#5d7040"), roughness: 0.95 }, o, ["rock", "snow", "snowline"]),

  /** The top of a sea or a pool: put it on something flat, or give it to the stage as its ground. `waves` 0 is a pond at dawn. */
  water: (o: Common & { deep?: ColorRepresentation; waves?: number } = {}): SurfaceMaterial => {
    const c = of(o.color ?? "#3d8ea0");
    return make(WATER, { a: [o.waves ?? 1], colorB: o.deep ? of(o.deep) : shade(c, -0.5) }, { color: c, roughness: 0.06, ior: 1.33 }, o, ["deep", "waves"]);
  },

  /** Gives light of its own; with `bloom` on the stage it glows. `power` 1 is a lit sign, 6 hurts the eyes. */
  glow: (o: Common & { power?: number } = {}): MeshPhysicalMaterial => {
    const { color = "#ffd9a0", power = 2.5, size: _size, ...rest } = o;
    return new MeshPhysicalMaterial({ color: "#000000", roughness: 0.6, emissive: of(color), emissiveIntensity: power, ...rest });
  },
};
