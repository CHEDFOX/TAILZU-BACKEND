/**
 * THE LOOKBOOK: one word that lights the whole frame. The story is in docs/cinema-3d.md, section 4e.
 *
 *   MOOD_SPECS         every mood as data: the sky or backdrop, a rig of lamps, how bright it ends up, the grade
 *   looksOf(scene)     what a scene ends up with once its own numbers have overridden its mood's
 *   cinePy(scene)      the Python that measures the subject, places the rig from the camera and the subject, and builds the
 *                      backdrop and the haze
 *   skyPy(scene)       the world: a sky file if the runner has one, else Blender's own sky, else a gradient
 *
 * WHY THE RIG IS PLACED IN PYTHON. Where a lamp goes depends on how big the thing is, and the thing's size is only known when its
 * objects exist (an array, a bevel, a text: their extents come from Blender). So the script measures what is there, takes the
 * subject to be what stands at `camera.to` (leaving out what is far bigger than the camera's distance: a floor, a wall), and
 * puts each lamp at an angle from the camera, at a distance that is a multiple of the subject's size. Power grows with the
 * square of that distance, so the picture is lit the same for a thimble as for a cathedral.
 *
 * THE UNITS A LAMP IS GIVEN IN. `e` is how bright a plain white surface looks, facing the lamp: 1 is a surface the camera sees at
 * "1.0" before exposure. The script turns it into watts for whichever kind of lamp it is (an area lamp, a point and a sun give
 * different light for the same watts, measured here: at 4 m, 100 W is 0.62 from an area lamp, 0.16 from a point or a spot, and
 * a sun of 1.0 gives 0.32).
 *
 * Nothing here reads the environment, a store or a model.
 */
import { n, py, rad, rgb } from "./script.js";
import { CAPS, type Backdrop, type Contrast, type Frame, type Mood, type Scene, type Sky, type Tint, type Vec3 } from "./types.js";

// ------------------------------------------------------------------ colour and frame

/** A colour temperature as #rrggbb (Tanner Helland's fit of the black-body curve; good to a few percent from 1000 to 40000 K). */
export function kelvinHex(kelvin: number): string {
  const t = Math.min(40000, Math.max(1000, kelvin)) / 100;
  const clamp = (v: number): number => Math.min(255, Math.max(0, Math.round(v)));
  const r = t <= 66 ? 255 : 329.698727446 * (t - 60) ** -0.1332047592;
  const g = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * (t - 60) ** -0.0755148492;
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  return `#${[r, g, b].map((c) => clamp(c).toString(16).padStart(2, "0")).join("")}`;
}

const RATIOS: Record<Frame, [number, number]> = {
  "16:9": [16, 9], "2.39:1": [2.39, 1], "1.85:1": [1.85, 1], "4:3": [4, 3], "1:1": [1, 1], "9:16": [9, 16], "4:5": [4, 5],
};

/** A frame's width and height from the longer side, each even and within the caps. */
export function frameSize(frame: Frame, longSide: number): [number, number] {
  const [a, b] = RATIOS[frame];
  const long = Math.min(CAPS.size, Math.max(64, Math.round(longSide)));
  const short = Math.max(64, Math.round(long * (Math.min(a, b) / Math.max(a, b))));
  const even = (v: number): number => Math.max(64, v - (v % 2));
  return a >= b ? [even(long), even(short)] : [even(short), even(long)];
}

/**
 * The f-stop a mood gives a lens that has none of its own. Blur grows with the square of the focal length, so a longer lens
 * takes a larger number to stay gentle: 50 mm f/3.5, 85 f/4.5, 135 f/6.3, 200 and over f/8. At a product's distance that blurs
 * a plain background by about one per cent of the frame: it falls away without the subject's own far edge going soft. A wide
 * lens gets none, because a room shot wants everything sharp.
 */
export function dofStop(lens: number): number | null {
  if (lens < 50) return null;
  if (lens < 70) return 3.5;
  if (lens < 110) return 4.5;
  if (lens < 170) return 6.3;
  return 8;
}

// ------------------------------------------------------------------ the moods

export interface Lamp {
  kind: "area" | "spot" | "point" | "sun";
  /** Degrees from straight behind the camera, towards its right. */
  az: number;
  /** Degrees above the horizon, seen from the subject. */
  el: number;
  /** Metres away, in subject radii. */
  dist: number;
  /** Across, in subject radii (a sun: its own angle, in degrees). */
  size: number;
  colour: string;
  /** How bright a white surface facing it looks (see the top of the file). */
  e: number;
  /** A spot's cone, degrees. */
  cone?: number;
  /** A hard lamp that haze may show (a spot and a point always do): a small area lamp, say a tube, lights a pool of air round it. */
  air?: boolean;
}

export interface MoodSpec {
  sky: Sky;
  skyStrength: number;
  /** Where the sky's sun is, if the sky has one: degrees up, and turned from behind the camera. */
  sun?: { height: number; turn: number };
  /** A real sun lamp in that direction, so shadows are crisp whatever the sky does. */
  sunLamp?: { e: number; colour: string; angle: number };
  lamps: Lamp[];
  backdrop: Backdrop;
  ground: string;
  groundRough: number;
  /** Where the picture's average brightness should land (scene-linear, centre-weighted, after exposure). */
  target: number;
  contrast: Contrast;
  tint: Tint;
  bloom: number;
  vignette: number;
  grain: number;
  haze: number;
}

const K = kelvinHex;

export const MOOD_SPECS: Record<Mood, MoodSpec> = {
  // A grey seamless, a big soft key, a weak fill opposite, a rim to peel the thing off the wall: the product photograph.
  studio: {
    sky: "studio", skyStrength: 0.35,
    lamps: [
      { kind: "area", az: 38, el: 38, dist: 3.4, size: 1.5, colour: K(5600), e: 1.0 },
      { kind: "area", az: -55, el: 14, dist: 3.8, size: 2.2, colour: K(5200), e: 0.26 },
      { kind: "area", az: 168, el: 32, dist: 3.4, size: 1.0, colour: K(6200), e: 0.8 },
    ],
    backdrop: "sweep", ground: "#999ba1", groundRough: 0.85,
    target: 0.17, contrast: "medium", tint: "neutral", bloom: 0.06, vignette: 0.12, grain: 0, haze: 0,
  },
  // White, soft and even: the light comes from everywhere, so there is nowhere for a shadow to go.
  "high-key": {
    sky: "studio", skyStrength: 1.1,
    lamps: [
      { kind: "area", az: 25, el: 42, dist: 3.2, size: 3.0, colour: K(5500), e: 0.9 },
      { kind: "area", az: -40, el: 22, dist: 3.4, size: 3.4, colour: K(5500), e: 0.75 },
      { kind: "area", az: 165, el: 28, dist: 3.4, size: 2.2, colour: K(6000), e: 0.5 },
    ],
    backdrop: "sweep", ground: "#f6f6f4", groundRough: 0.9,
    target: 0.7, contrast: "soft", tint: "neutral", bloom: 0.3, vignette: 0, grain: 0, haze: 0,
  },
  // Black room, one hard lamp from the side and a cool edge: most of the picture is dark on purpose.
  "low-key": {
    sky: "none", skyStrength: 0,
    lamps: [
      { kind: "area", az: 72, el: 22, dist: 3.4, size: 0.6, colour: K(4300), e: 1.3, air: true },
      { kind: "area", az: -65, el: 10, dist: 4.0, size: 3.0, colour: K(7000), e: 0.035 },
      { kind: "area", az: 148, el: 26, dist: 3.4, size: 0.7, colour: K(7500), e: 1.1 },
    ],
    backdrop: "sweep", ground: "#0e0e10", groundRough: 0.7,
    target: 0.045, contrast: "punchy", tint: "neutral", bloom: 0.18, vignette: 0.45, grain: 0.1, haze: 0,
  },
  // A low warm sun behind and to the side, long shadows, a cool sky filling them, a little air to catch it.
  "golden-hour": {
    sky: "sunset", skyStrength: 0.08, sun: { height: 9, turn: 105 },
    sunLamp: { e: 5.0, colour: K(3300), angle: 0.9 },
    lamps: [{ kind: "area", az: 0, el: 72, dist: 3.8, size: 4.0, colour: K(11000), e: 0.8 }],
    backdrop: "floor", ground: "#4d4a45", groundRough: 0.95,
    target: 0.2, contrast: "punchy", tint: "neutral", bloom: 0.3, vignette: 0.25, grain: 0.06, haze: 0.04,
  },
  // A high sun, hard shadows underneath, a blue sky filling them. Bright, clean, plain.
  noon: {
    sky: "city", skyStrength: 0.45, sun: { height: 62, turn: 28 },
    sunLamp: { e: 2.8, colour: K(5700), angle: 0.6 },
    lamps: [],
    backdrop: "floor", ground: "#85816f", groundRough: 0.95,
    target: 0.28, contrast: "medium", tint: "neutral", bloom: 0.08, vignette: 0.08, grain: 0, haze: 0,
  },
  // No sun at all: a bright grey dome and a big soft lamp straight over it. Shadows only where things touch.
  overcast: {
    sky: "overcast", skyStrength: 1.0,
    lamps: [{ kind: "area", az: 10, el: 78, dist: 3.6, size: 5.0, colour: K(6500), e: 0.7 }],
    backdrop: "floor", ground: "#74777a", groundRough: 0.95,
    target: 0.24, contrast: "soft", tint: "neutral", bloom: 0.05, vignette: 0.18, grain: 0.04, haze: 0,
  },
  // After the sun and before the dark: a deep blue everywhere, one warm window's worth of light against it.
  "blue-hour": {
    sky: "sunset", skyStrength: 0.35, sun: { height: -3, turn: 150 },
    lamps: [
      { kind: "area", az: 50, el: 22, dist: 3.4, size: 2.0, colour: K(9000), e: 0.55 },
      { kind: "area", az: -60, el: 12, dist: 3.4, size: 0.8, colour: K(2800), e: 0.3 },
      { kind: "area", az: 160, el: 26, dist: 3.4, size: 1.0, colour: K(10000), e: 0.55 },
    ],
    backdrop: "floor", ground: "#2b3242", groundRough: 0.9,
    target: 0.075, contrast: "medium", tint: "cool", bloom: 0.32, vignette: 0.3, grain: 0.08, haze: 0.04,
  },
  // Moonlight: one cool hard sun lamp, a deep blue sky, almost nothing in the shadows.
  night: {
    sky: "night", skyStrength: 0.3,
    sunLamp: { e: 0.55, colour: K(9500), angle: 0.8 },
    sun: { height: 38, turn: 138 },
    lamps: [{ kind: "area", az: -60, el: 10, dist: 3.6, size: 3.0, colour: K(8000), e: 0.025 }],
    backdrop: "floor", ground: "#10141d", groundRough: 0.9,
    target: 0.035, contrast: "medium", tint: "cool", bloom: 0.42, vignette: 0.4, grain: 0.1, haze: 0.04,
  },
  // One hard lamp from above and to the side, a beam in the smoke, black and white and grainy.
  noir: {
    sky: "none", skyStrength: 0,
    lamps: [
      { kind: "spot", az: 58, el: 52, dist: 3.6, size: 0.25, colour: K(4600), e: 2.2, cone: 30 },
      { kind: "area", az: -70, el: 8, dist: 4.0, size: 2.5, colour: K(5500), e: 0.012 },
      { kind: "area", az: 160, el: 30, dist: 3.6, size: 0.6, colour: K(6500), e: 0.5 },
    ],
    backdrop: "sweep", ground: "#101011", groundRough: 0.8,
    target: 0.05, contrast: "punchy", tint: "mono", bloom: 0.25, vignette: 0.55, grain: 0.28, haze: 0.1,
  },
  // Two coloured tubes from either side, a wet dark floor, glow on everything bright.
  neon: {
    sky: "none", skyStrength: 0,
    lamps: [
      { kind: "area", az: -78, el: 14, dist: 3.2, size: 0.7, colour: "#ff2d95", e: 1.1, air: true },
      { kind: "area", az: 80, el: 16, dist: 3.2, size: 0.7, colour: "#19d3ff", e: 1.0, air: true },
      { kind: "area", az: 175, el: 26, dist: 3.4, size: 0.8, colour: "#7a4dff", e: 0.6 },
      { kind: "area", az: 0, el: 30, dist: 3.8, size: 3.0, colour: K(6500), e: 0.05 },
    ],
    backdrop: "sweep", ground: "#07070b", groundRough: 0.22,
    target: 0.06, contrast: "punchy", tint: "neutral", bloom: 0.75, vignette: 0.35, grain: 0.06, haze: 0.05,
  },
  // A hard warm key from the side, a cool blade of rim behind, nothing in between: teal against orange.
  dramatic: {
    sky: "none", skyStrength: 0,
    lamps: [
      { kind: "area", az: 66, el: 30, dist: 3.4, size: 0.8, colour: K(3900), e: 1.35, air: true },
      { kind: "area", az: 156, el: 24, dist: 3.4, size: 0.9, colour: K(8500), e: 1.0 },
      { kind: "area", az: -60, el: 10, dist: 4.0, size: 3.0, colour: K(6500), e: 0.05 },
    ],
    backdrop: "sweep", ground: "#1d1e22", groundRough: 0.75,
    target: 0.09, contrast: "punchy", tint: "teal-orange", bloom: 0.22, vignette: 0.42, grain: 0.1, haze: 0.05,
  },
  // A flame close by, very warm, falling off fast: everything it does not reach is gone.
  candle: {
    sky: "none", skyStrength: 0,
    lamps: [
      { kind: "point", az: 32, el: 12, dist: 1.7, size: 0.12, colour: K(2000), e: 1.0 },
      { kind: "area", az: -50, el: 14, dist: 4.0, size: 3.0, colour: K(7200), e: 0.012 },
    ],
    backdrop: "sweep", ground: "#1c130e", groundRough: 0.85,
    target: 0.06, contrast: "medium", tint: "neutral", bloom: 0.5, vignette: 0.5, grain: 0.15, haze: 0,
  },
};

// ------------------------------------------------------------------ the skies

interface SkySpec {
  kind: "nishita" | "gradient" | "none";
  /** Nishita: the sun when the scene gives none. */
  sun?: { height: number; turn: number };
  air?: number;
  dust?: number;
  /** Nishita: what the sky is multiplied by towards the zenith, so a warm horizon goes to a bluer sky overhead. */
  zenith?: [number, number, number];
  /** The gradient (also the fallback where the build cannot draw a physical sky): straight up, at the horizon, straight down. */
  top: string;
  horizon: string;
  bottom: string;
  strength: number;
}

export const SKY_SPECS: Record<Sky, SkySpec> = {
  studio: { kind: "gradient", top: "#c6c9d0", horizon: "#9ea1a8", bottom: "#4a4b50", strength: 1 },
  city: { kind: "nishita", sun: { height: 40, turn: 35 }, air: 1.2, dust: 1.2, top: "#5f87c4", horizon: "#b9c9dc", bottom: "#6b6a64", strength: 1 },
  sunset: { kind: "nishita", sun: { height: 5, turn: 115 }, air: 1.3, dust: 0.5, zenith: [0.9, 1.5, 3.2], top: "#3a5a98", horizon: "#f0905a", bottom: "#3b2a24", strength: 1 },
  overcast: { kind: "gradient", top: "#98a1ad", horizon: "#cfd4d9", bottom: "#6d7074", strength: 1 },
  night: { kind: "gradient", top: "#05091a", horizon: "#111c38", bottom: "#05060a", strength: 0.55 },
  none: { kind: "none", top: "#000000", horizon: "#000000", bottom: "#000000", strength: 0 },
};

// ------------------------------------------------------------------ what a scene ends up with

export interface Looks {
  mood: Mood | null;
  spec: MoodSpec | null;
  bloom: number;
  vignette: number;
  grain: number;
  tint: Tint;
  contrast: Contrast;
  haze: number;
  target: number;
  sun: { height: number; turn: number } | null;
  /** Where a sun lamp goes: the scene's sun, else the mood's, else the sky's. */
  lampSun: { height: number; turn: number };
  skyStrength: number;
}

/** A mood's numbers, each overridden by the scene's own. With no mood: nothing but what the scene asked for. */
export function looksOf(scene: Scene): Looks {
  const l = scene.look;
  const spec = l.mood ? MOOD_SPECS[l.mood] : null;
  const sky = SKY_SPECS[l.sky];
  return {
    mood: l.mood ?? null,
    spec,
    bloom: l.bloom ?? spec?.bloom ?? 0,
    vignette: l.vignette ?? spec?.vignette ?? 0,
    grain: l.grain ?? spec?.grain ?? 0,
    tint: l.tint ?? spec?.tint ?? "neutral",
    contrast: l.contrast ?? spec?.contrast ?? "medium",
    haze: l.haze ?? spec?.haze ?? 0,
    target: spec?.target ?? 0.16,
    sun: l.sun ?? (spec?.sun && l.sky === spec.sky ? spec.sun : null) ?? sky.sun ?? null,
    lampSun: l.sun ?? spec?.sun ?? sky.sun ?? { height: 40, turn: 35 },
    skyStrength: l.skyStrength ?? (spec && l.sky === spec.sky ? spec.skyStrength : 1),
  };
}

/** Whether the script has to measure the subject: a mood to place, a backdrop to size, haze to fit. */
export function needsSubject(scene: Scene): boolean {
  const l = looksOf(scene);
  return l.spec !== null || scene.look.backdrop === "sweep" || scene.look.backdrop === "floor" || l.haze > 0 ||
    (scene.camera.kind === "ortho" && scene.camera.scale === undefined);
}

/** The world's sun as a direction, from the camera's own heading: height above the horizon, turn from behind it towards its right. */
function sunAngles(scene: Scene, sun: { height: number; turn: number }): { rotation: number; dir: Vec3 } {
  const { at, to } = scene.camera;
  // h: from the subject towards the camera, flat. The sky texture measures its rotation clockwise from +Y.
  const hx = at[0] - to[0];
  const hy = at[1] - to[1];
  const heading = Math.hypot(hx, hy) > 1e-6 ? Math.atan2(hx, hy) : Math.PI;
  const rotation = heading - (sun.turn * Math.PI) / 180;
  const el = (sun.height * Math.PI) / 180;
  return { rotation, dir: [Math.cos(el) * Math.sin(rotation), Math.cos(el) * Math.cos(rotation), Math.sin(el)] };
}

// ------------------------------------------------------------------ the sky

/**
 * The world. A sky file if the runner has one under ASSETS; else Blender's own physical sky (Nishita, Cycles only) for a sky
 * that has a sun; else a gradient, which is also what a build or an engine that cannot draw the physical one gets. A mood that
 * has a sun lamp turns the sky's own sun disc off, so the sun is one thing, the lamp, and the shadows are crisp.
 */
export function skyPy(scene: Scene): string {
  const { sky, background = "#111111" } = scene.look;
  const lk = looksOf(scene);
  const spec = SKY_SPECS[sky];
  const lines = ["", "# ---- the world", `W = bpy.data.worlds.new("world")`, `S.world = W`];
  if (sky === "none") {
    lines.push(`W.use_nodes = True`, `_bg = W.node_tree.nodes["Background"]`);
    lines.push(`_bg.inputs["Color"].default_value = (0.0, 0.0, 0.0, 1.0)`, `_bg.inputs["Strength"].default_value = 0.0`);
    return lines.join("\n");
  }
  const sun = lk.sun ?? { height: 40, turn: 35 };
  const lamp = lk.spec?.sunLamp !== undefined;
  const ang = sunAngles(scene, sun);
  lines.push(
    `def cin_world(physical):`,
    `    """The world, rebuilt on demand: the physical sky where this build and engine can draw it, a gradient where not."""`,
    `    W.use_nodes = True`,
    `    nt = W.node_tree`,
    `    nt.nodes.clear()`,
    `    out = nt.nodes.new("ShaderNodeOutputWorld")`,
    `    bg = nt.nodes.new("ShaderNodeBackground")`,
    `    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])`,
    `    bg.inputs["Strength"].default_value = ${n(lk.skyStrength * spec.strength)}`,
    `    path = ASSETS.get("sky-" + ${py(sky)})`,
    `    if path and os.path.exists(path):`,
    `        env = nt.nodes.new("ShaderNodeTexEnvironment")`,
    `        env.image = bpy.data.images.load(path)`,
    `        nt.links.new(env.outputs["Color"], bg.inputs["Color"])`,
    `        return`,
  );
  if (spec.kind === "nishita") {
    lines.push(
      `    if physical:`,
      `        try:`,
      `            t = nt.nodes.new("ShaderNodeTexSky")`,
      `            t.sky_type = "NISHITA"`,
      ...(hasTerrain(scene.objects) ? [
        // A landscape seen from above its horizon shows the sky below it, past the land's edge: that is sky, not Blender's dark ground.
        `            try:`,
        `                _g = nt.nodes.new("ShaderNodeTexCoord")`,
        `                _s = nt.nodes.new("ShaderNodeSeparateXYZ")`,
        `                _a = nt.nodes.new("ShaderNodeMath")`,
        `                _a.operation = "ABSOLUTE"`,
        `                _c = nt.nodes.new("ShaderNodeCombineXYZ")`,
        `                nt.links.new(_g.outputs["Generated"], _s.inputs["Vector"])`,
        `                nt.links.new(_s.outputs["X"], _c.inputs["X"])`,
        `                nt.links.new(_s.outputs["Y"], _c.inputs["Y"])`,
        `                nt.links.new(_s.outputs["Z"], _a.inputs[0])`,
        `                nt.links.new(_a.outputs["Value"], _c.inputs["Z"])`,
        `                nt.links.new(_c.outputs[0], t.inputs[0])`,
        `            except Exception as e:`,
        `                print("cinema: no sky below the horizon (", e, ")")`,
      ] : []),
      `            t.sun_elevation = ${rad(sun.height)}`,
      `            t.sun_rotation = ${n(ang.rotation)}`,
      `            t.sun_disc = ${lamp ? "False" : "True"}`,
      `            t.air_density = ${n(spec.air ?? 1)}`,
      `            t.dust_density = ${n(spec.dust ?? 1)}`,
      ...(spec.zenith ? [
        `            tc = nt.nodes.new("ShaderNodeTexCoord")`,
        `            sep = nt.nodes.new("ShaderNodeSeparateXYZ")`,
        `            nt.links.new(tc.outputs["Generated"], sep.inputs["Vector"])`,
        `            rise = nt.nodes.new("ShaderNodeMapRange")`,
        `            rise.clamp = True`,
        `            rise.inputs["From Min"].default_value = 0.02`,
        `            rise.inputs["From Max"].default_value = 0.5`,
        `            rise.inputs["To Max"].default_value = 0.6`,
        `            nt.links.new(sep.outputs["Z"], rise.inputs["Value"])`,
        `            mx = nt.nodes.new("ShaderNodeMixRGB")`,
        `            mx.blend_type = "MIX"`,
        `            mx.inputs[2].default_value = (${spec.zenith.map(n).join(", ")}, 1.0)`,
        `            nt.links.new(rise.outputs["Result"], mx.inputs["Fac"])`,
        `            nt.links.new(t.outputs["Color"], mx.inputs[1])`,
        `            nt.links.new(mx.outputs["Color"], bg.inputs["Color"])`,
      ] : [`            nt.links.new(t.outputs["Color"], bg.inputs["Color"])`]),
      `            return`,
      `        except Exception as e:`,
      `            print("cinema: no physical sky (", e, ")")`,
    );
  }
  lines.push(
    `    try:`,
    `        tc = nt.nodes.new("ShaderNodeTexCoord")`,
    `        sep = nt.nodes.new("ShaderNodeSeparateXYZ")`,
    `        nt.links.new(tc.outputs["Generated"], sep.inputs["Vector"])`,
    `        ramp = nt.nodes.new("ShaderNodeValToRGB")`,
    `        mapr = nt.nodes.new("ShaderNodeMath")`,
    `        mapr.operation = "MULTIPLY_ADD"`,
    `        mapr.inputs[1].default_value = 0.5`,
    `        mapr.inputs[2].default_value = 0.5`,
    `        nt.links.new(sep.outputs["Z"], mapr.inputs[0])`,
    `        nt.links.new(mapr.outputs["Value"], ramp.inputs["Fac"])`,
    `        cr = ramp.color_ramp`,
    `        cr.elements[0].position = 0.0`,
    `        cr.elements[0].color = ${rgb(spec.bottom)}`,
    `        cr.elements[1].position = 1.0`,
    `        cr.elements[1].color = ${rgb(spec.top)}`,
    `        mid = cr.elements.new(0.5)`,
    `        mid.color = ${rgb(spec.horizon)}`,
    `        nt.links.new(ramp.outputs["Color"], bg.inputs["Color"])`,
    `    except Exception as e:`,
    `        print("cinema: no gradient sky (", e, ")")`,
    `        bg.inputs["Color"].default_value = ${rgb(spec.kind === "none" ? background : spec.horizon)}`,
    ``,
    `cin_world(True)`,
  );
  return lines.join("\n");
}

// ------------------------------------------------------------------ the subject, the rig, the backdrop, the haze

const SUBJECT_PY = `def cin_subject():
    """What the picture is of, measured: the middle is where the camera looks; the size is how far out the objects there reach.
    Anything far bigger than the camera's distance is the room or the ground, not the subject, and is left out. The scene's own
    ground is noticed (a wide flat thing under everything, or something big reaching below the subject), so a backdrop is never
    put under or through it; and how far the farthest thing is, which is what haze is sized by."""
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    aim = Vector(AIM.location)
    cam = Vector(CAM.location)
    cd = max((cam - aim).length, 0.1)
    pts = []
    solid = []
    flat = []
    huge = []
    far = []
    floor = CIN_TERRAIN
    for ob in ALL:
        if ob.type not in {"MESH", "CURVE", "FONT", "SURFACE"}:
            continue
        try:
            e = ob.evaluated_get(dg)
            cs = [e.matrix_world @ Vector(c) for c in e.bound_box]
        except Exception:
            continue
        ex = max(c.x for c in cs) - min(c.x for c in cs)
        ey = max(c.y for c in cs) - min(c.y for c in cs)
        ez = max(c.z for c in cs) - min(c.z for c in cs)
        wide = max(ex, ey)
        if wide > 0.8 * cd and ez < 0.08 * wide:
            floor = True
            continue
        far.extend(cs)
        if max(wide, ez) > 1.5 * cd:
            huge.append(cs)
            continue
        if ez < 0.08 * wide:
            flat.append((cs, wide))
        else:
            solid.extend(cs)
        pts.extend(cs)
    if solid:
        R0 = max((p - aim).length for p in solid)
        zmin = min(p.z for p in solid)
        # A wide flat thing whose top is at the foot of everything else is a ground the scene brought.
        for (cs, wide) in flat:
            if wide > 1.6 * R0 and max(c.z for c in cs) <= zmin + 0.03 * cd + 0.02:
                floor = True
    if pts:
        R = max((p - aim).length for p in pts)
        zmin = min(p.z for p in pts)
    else:
        R = 0.3 * cd
        zmin = aim.z - 0.15 * cd
    # Something big that reaches below the subject's lowest point (a hill, a valley wall) is in the way of any floor put there.
    for cs in huge:
        if min(c.z for c in cs) < zmin - 0.02 * cd:
            floor = True
    R = min(max(R, 0.02), 0.6 * cd)
    reach = max([(p - cam).length for p in far]) if far else cd + 5.0 * R
    reach = max(reach, cd * 1.2)
    return aim, cam, cd, R, zmin, floor, reach

def cin_frame(aim, cam):
    """Flat, from the subject towards the camera; the camera's right; up."""
    f = Vector((cam.x - aim.x, cam.y - aim.y, 0.0))
    h = f.normalized() if f.length > 1e-6 else Vector((0.0, -1.0, 0.0))
    up = Vector((0.0, 0.0, 1.0))
    rr = (-h).cross(up).normalized()
    return h, rr, up

def cin_lamp(i, kind, d, dist, size, colour, e, cone, air=False):
    """One lamp, in direction d from the subject. A wall between it and the subject pulls it in; power follows distance squared."""
    if kind != "SUN":
        try:
            start = CIN_AIM + d * (CIN_R * 1.05)
            hit, loc, nor, idx, ob, mw = S.ray_cast(bpy.context.evaluated_depsgraph_get(), start, d, distance=max(dist - CIN_R * 1.05, 0.01))
            if hit:
                dist = max(CIN_R * 1.3, CIN_R * 1.05 + (loc - start).length * 0.8)
        except Exception as ex:
            print("cinema: lamp not checked for walls (", ex, ")")
    ld = bpy.data.lights.new("rig" + str(i), kind)
    ld.color = colour
    if kind == "AREA":
        ld.energy = 10.12 * e * dist * dist
        ld.size = max(size, 0.02)
    elif kind == "SPOT":
        ld.energy = 39.65 * e * dist * dist
        ld.spot_size = math.radians(cone)
        ld.spot_blend = 0.45
        ld.shadow_soft_size = max(size, 0.01) * 0.5
    elif kind == "POINT":
        ld.energy = 39.65 * e * dist * dist
        ld.shadow_soft_size = max(size, 0.01) * 0.5
    else:
        ld.energy = 3.14159 * e
        ld.angle = math.radians(size)
    lo = bpy.data.objects.new("rig" + str(i), ld)
    if air:
        lo["air"] = 1
    S.collection.objects.link(lo)
    lo.location = CIN_AIM + d * (dist if kind != "SUN" else CIN_CD * 3.0)
    point_at(lo, CIN_AIM)
    return lo
`;

const SWEEP_PY = `def cin_backdrop(kind, colour, rough):
    """A seamless studio sweep (floor, a curve, a wall), or a wide floor, under the subject's lowest point and sized from it."""
    h, rr, up = CIN_H, CIN_RR, Vector((0.0, 0.0, 1.0))
    if kind == "sweep":
        # A wall in the way of the curve (a room, a tree line) and the sweep would cut through it: a plain floor instead.
        try:
            reach = 3.2 * CIN_R + 2.4 * CIN_R + 9.0 * CIN_R
            hit = S.ray_cast(bpy.context.evaluated_depsgraph_get(), CIN_AIM + (-h) * (CIN_R * 1.05), -h, distance=reach)[0]
            if hit:
                print("cinema: something stands behind the subject, so the backdrop is a floor, not a sweep")
                kind = "floor"
        except Exception as ex:
            print("cinema: backdrop not checked for walls (", ex, ")")
    if kind == "sweep":
        front = CIN_CD * 1.8 + 4.0 * CIN_R
        back = 3.2 * CIN_R
        rc = 2.4 * CIN_R
        top = back + rc + 9.0 * CIN_R
        half = max(10.0 * CIN_R, 2.6 * CIN_CD)
        prof = [(-front, 0.0), (back, 0.0)]
        for k in range(1, 13):
            t = math.radians(90.0 * k / 12.0)
            prof.append((back + rc * math.sin(t), rc * (1.0 - math.cos(t))))
        prof.append((back + rc, rc + 9.0 * CIN_R))
    else:
        half = max(4000.0, 400.0 * CIN_R, 80.0 * CIN_CD)
        prof = [(-half, 0.0), (half, 0.0)]
    verts = []
    for (y, z) in prof:
        for x in (-half, half):
            verts.append(CIN_AIM + rr * x + (-h) * y + up * (z + CIN_Z - CIN_AIM.z))
    faces = [(2 * k, 2 * k + 1, 2 * k + 3, 2 * k + 2) for k in range(len(prof) - 1)]
    me = bpy.data.meshes.new("backdrop")
    me.from_pydata([tuple(v) for v in verts], [], faces)
    me.update()
    for p in me.polygons:
        p.use_smooth = True
    ob = bpy.data.objects.new("backdrop", me)
    S.collection.objects.link(ob)
    m = bpy.data.materials.new("backdrop")
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = colour
    b.inputs["Roughness"].default_value = rough
    for key in ("Specular IOR Level", "Specular"):
        if key in b.inputs:
            b.inputs[key].default_value = 0.35 if rough < 0.5 else 0.15
    me.materials.append(m)
    return ob
`;

const HAZE_PY = `def cin_haze(amount, outdoor):
    """Air that only hard light shows, as on a set. A bounded volume round the camera that reaches the farthest thing, its density
    set from that distance so 0.3 reads the same in a room and in a valley. Indoors the air exists only where a hard lamp
    reaches it (inside a spot's cone, in a pool round a point or a small tube); soft lamps and a studio sky are told not to scatter
    into it. So it shows as beams, and everything outside them keeps its blacks. Outdoors, sun and sky light all of it: it is aerial
    perspective, scattered sky light, near things clear and far ones pale and a little blue."""
    half = 1.08 * CIN_FAR
    c = CIN_CAM
    vs = [(c.x + sx * half, c.y + sy * half, c.z + sz * half) for sx in (-1, 1) for sy in (-1, 1) for sz in (-1, 1)]
    fs = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    me = bpy.data.meshes.new("haze")
    me.from_pydata(vs, [], fs)
    me.update()
    ob = bpy.data.objects.new("haze", me)
    S.collection.objects.link(ob)
    m = bpy.data.materials.new("haze")
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    v = nt.nodes.new("ShaderNodeVolumeScatter")
    dens = amount * (0.12 if outdoor else 0.18) / CIN_FAR
    v.inputs["Anisotropy"].default_value = 0.3 if outdoor else 0.65
    if outdoor:
        v.inputs["Color"].default_value = (0.78, 0.88, 1.0, 1.0)
    nt.links.new(v.outputs["Volume"], out.inputs["Volume"])
    masks = []
    if not outdoor:
        bpy.context.view_layer.update()
        for lo in bpy.data.objects:
            if lo.type != "LIGHT":
                continue
            k = lo.data.type
            if k == "SUN":
                masks = None
                break
            hard = k in ("SPOT", "POINT") or lo.get("air")
            if not hard:
                try: lo.visible_volume_scatter = False
                except Exception: pass
                continue
            masks.append((lo, k))
    if masks is None or outdoor:
        # Sun or sky light all of the air, so there is no beam to keep it in; indoors that is held thinner.
        v.inputs["Density"].default_value = dens if outdoor else dens * 0.45
    elif not masks:
        # No hard lamp to catch it: a faint even veil, lit by whatever there is.
        print("cinema: haze with no hard lamp to show it; a faint even veil")
        for lo in bpy.data.objects:
            if lo.type == "LIGHT":
                try: lo.visible_volume_scatter = True
                except Exception: pass
        v.inputs["Density"].default_value = dens * 0.4
    else:
        geo = nt.nodes.new("ShaderNodeNewGeometry")
        acc = None
        for lo, k in masks:
            p = lo.matrix_world.translation
            sub = nt.nodes.new("ShaderNodeVectorMath")
            sub.operation = "SUBTRACT"
            nt.links.new(geo.outputs["Position"], sub.inputs[0])
            sub.inputs[1].default_value = (p.x, p.y, p.z)
            mr = nt.nodes.new("ShaderNodeMapRange")
            mr.clamp = True
            if k == "SPOT":
                ax = lo.matrix_world.to_quaternion() @ Vector((0.0, 0.0, -1.0))
                nm = nt.nodes.new("ShaderNodeVectorMath")
                nm.operation = "NORMALIZE"
                nt.links.new(sub.outputs["Vector"], nm.inputs[0])
                dt = nt.nodes.new("ShaderNodeVectorMath")
                dt.operation = "DOT_PRODUCT"
                nt.links.new(nm.outputs["Vector"], dt.inputs[0])
                dt.inputs[1].default_value = (ax.x, ax.y, ax.z)
                hf = lo.data.spot_size * 0.5
                mr.inputs["From Min"].default_value = math.cos(hf)
                mr.inputs["From Max"].default_value = math.cos(hf * 0.75)
                nt.links.new(dt.outputs["Value"], mr.inputs["Value"])
                mk = mr.outputs["Result"]
            else:
                ds = nt.nodes.new("ShaderNodeVectorMath")
                ds.operation = "LENGTH"
                nt.links.new(sub.outputs["Vector"], ds.inputs[0])
                mr.inputs["From Min"].default_value = 0.4 * CIN_FAR
                mr.inputs["From Max"].default_value = 0.0
                nt.links.new(ds.outputs["Value"], mr.inputs["Value"])
                sq = nt.nodes.new("ShaderNodeMath")
                sq.operation = "MULTIPLY"
                nt.links.new(mr.outputs["Result"], sq.inputs[0])
                nt.links.new(mr.outputs["Result"], sq.inputs[1])
                mk = sq.outputs["Value"]
            if acc is None:
                acc = mk
            else:
                mx = nt.nodes.new("ShaderNodeMath")
                mx.operation = "MAXIMUM"
                nt.links.new(acc, mx.inputs[0])
                nt.links.new(mk, mx.inputs[1])
                acc = mx.outputs["Value"]
        mul = nt.nodes.new("ShaderNodeMath")
        mul.operation = "MULTIPLY"
        mul.inputs[1].default_value = dens
        nt.links.new(acc, mul.inputs[0])
        nt.links.new(mul.outputs["Value"], v.inputs["Density"])
    try:
        m.cycles.homogeneous_volume = False
    except Exception:
        pass
    me.materials.append(m)
    return ob
`;

/** The lamp as a row the script loops over. */
function lampRow(l: Lamp): string {
  const kind = l.kind.toUpperCase();
  return `(${py(kind)}, ${n(l.az)}, ${n(l.el)}, ${n(l.dist)}, ${n(l.size)}, ${rgb(l.colour).replace(/, 1\.0\)$/, ")")}, ${n(l.e)}, ${n(l.cone ?? 40)}, ${l.air ? "True" : "False"})`;
}

/** What a backdrop is when the scene did not say: the mood's, or none. */
export function backdropOf(scene: Scene): { kind: Backdrop | "auto"; colour: string; rough: number } {
  const spec = scene.look.mood ? MOOD_SPECS[scene.look.mood] : null;
  const colour = scene.look.backdropColour ?? spec?.ground ?? "#808080";
  const rough = spec?.groundRough ?? 0.85;
  if (scene.look.backdrop) return { kind: scene.look.backdrop, colour, rough };
  // A picture with a hole where the world was must not have a wall put behind it.
  if (scene.look.transparent) return { kind: "none", colour, rough };
  // "auto": the mood's own, but only where the scene has no floor of its own (the script knows, once it has measured).
  return { kind: spec ? "auto" : "none", colour, rough };
}

/** Whether the scene brings its own ground: a terrain, anywhere in it. */
function hasTerrain(objs: Scene["objects"]): boolean {
  return objs.some((o) => o.shape === "terrain" || hasTerrain(o.parts ?? []));
}

/** The measured subject, the rig, the backdrop and the haze, in that order, for whatever of them the scene uses. */
export function cinePy(scene: Scene): string {
  if (!needsSubject(scene)) return "";
  const lk = looksOf(scene);
  const bd = backdropOf(scene);
  const lines: string[] = ["", "# ---- the subject, measured, and the light placed from the camera and it", SUBJECT_PY];
  if (lk.spec) lines.push(`CIN_LAMPS = [${lk.spec.lamps.map(lampRow).join(", ")}]`);
  lines.push(`CIN_TERRAIN = ${hasTerrain(scene.objects) ? "True" : "False"}`);
  lines.push(`CIN_AIM, CIN_CAM, CIN_CD, CIN_R, CIN_Z, CIN_FLOOR, CIN_FAR = cin_subject()`);
  lines.push(`CIN_H, CIN_RR, CIN_UP = cin_frame(CIN_AIM, CIN_CAM)`);
  lines.push(`print("cinema: subject radius", round(CIN_R, 3), "at", round(CIN_CD, 3), "from the camera")`);
  if (lk.spec) {
    lines.push(SUBJECT_LAMP_NOTE);
    lines.push(`_rig = []`);
    lines.push(`for _i, (_k, _az, _el, _dist, _size, _col, _e, _cone, _air) in enumerate(CIN_LAMPS):`);
    lines.push(`    _rig.append(cin_lamp(_i, _k, cin_dir(_az, _el), _dist * CIN_R, _size * CIN_R if _k != "SUN" else _size, _col, _e, _cone, _air))`);
    const sl = lk.spec.sunLamp;
    if (sl) {
      const ang = sunAngles(scene, lk.lampSun);
      lines.push(`_rig.append(cin_lamp(${lk.spec.lamps.length}, "SUN", Vector(${`(${n(ang.dir[0])}, ${n(ang.dir[1])}, ${n(ang.dir[2])})`}), 0.0, ${n(sl.angle)}, ${rgb(sl.colour).replace(/, 1\.0\)$/, ")")}, ${n(sl.e)}, 0.0))`);
    }
  }
  if (bd.kind !== "none") {
    lines.push(SWEEP_PY);
    const kind = bd.kind === "auto" ? `${py(lk.spec?.backdrop ?? "none")}` : py(bd.kind);
    const guard = bd.kind === "auto" ? ` and not CIN_FLOOR` : "";
    lines.push(`_bd = ${kind}`);
    lines.push(`if _bd != "none"${guard}:`);
    lines.push(`    cin_backdrop(_bd, ${rgb(bd.colour)}, ${n(bd.rough)})`);
  }
  if (scene.camera.kind === "ortho" && scene.camera.scale === undefined && scene.camera.fit === undefined) lines.push(`_cd.ortho_scale = 2.6 * CIN_R`);
  if (lk.haze > 0) {
    lines.push(HAZE_PY);
    lines.push(`try:`);
    const outdoor = scene.look.sky !== "studio" && scene.look.sky !== "none";
    // Only hard light shows the air (cin_haze): the rig's soft lamps are turned off for it there, and a studio sky here.
    if (!outdoor) {
      lines.push(`    try: W.cycles_visibility.scatter = False`);
      lines.push(`    except Exception: pass`);
    }
    lines.push(`    cin_haze(${n(lk.haze)}, ${outdoor ? "True" : "False"})`);
    lines.push(`    for _a, _v in (("volume_step_rate", 1.0), ("volume_max_steps", 64)):`);
    lines.push(`        try: setattr(S.cycles, _a, _v)`);
    lines.push(`        except Exception: pass`);
    lines.push(`except Exception as e:`);
    lines.push(`    print("cinema: no haze (", e, ")")`);
  }
  return lines.join("\n");
}

// The direction of a lamp from its two angles, written beside the lamp function so the two read together.
const SUBJECT_LAMP_NOTE = `def cin_dir(az, el):
    a = math.radians(az)
    e = math.radians(el)
    return (CIN_H * math.cos(a) + CIN_RR * math.sin(a)) * math.cos(e) + CIN_UP * math.sin(e)
`;

// ------------------------------------------------------------------ framing

const FIT_PY = `def cin_fit(ids, fill, lens, aspect, ortho, roll):
    """Move the camera along its own view line until the bounds of these things fill that share of the frame, wide and high.
    Parts and copies are counted. A lens or a frame it was not given changes nothing: the maths is the camera's own."""
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    obs = []
    if ids == "all":
        obs = list(ALL)
    else:
        for i in ids:
            b = BY.get(i)
            if b is None:
                continue
            for o in [b] + list(COPIES.get(i, [])):
                obs.append(o)
                obs.extend(o.children_recursive)
    per = []
    for ob in obs:
        if ob.type not in {"MESH", "CURVE", "FONT", "SURFACE"}:
            continue
        try:
            e = ob.evaluated_get(dg)
            cs = [e.matrix_world @ Vector(c) for c in e.bound_box]
        except Exception:
            continue
        ex = max(c.x for c in cs) - min(c.x for c in cs)
        ey = max(c.y for c in cs) - min(c.y for c in cs)
        ez = max(c.z for c in cs) - min(c.z for c in cs)
        per.append((cs, max(ex, ey), ez))
    if ids == "all":
        solid = max([w for (_c, w, z) in per if z >= 0.02 * w] + [max([w for (_c, w, z) in per] + [0.0])])
        per = [p for p in per if not (p[2] < 0.02 * p[1] and p[1] > 3.0 * solid)]
    pts = [c for (cs, _w, _z) in per for c in cs]
    if not pts:
        print("cinema: nothing to fit the camera to")
        return
    aim = Vector(AIM.location)
    cam = Vector(CAM.location)
    f = aim - cam
    f.normalize()
    r = f.cross(Vector((0.0, 0.0, 1.0)))
    r = r.normalized() if r.length > 1e-6 else Vector((1.0, 0.0, 0.0))
    u = r.cross(f)
    tx = 18.0 / lens
    ty = tx / aspect if aspect >= 1.0 else tx
    if aspect < 1.0:
        tx = ty * aspect
    cr = abs(math.cos(roll))
    sr = abs(math.sin(roll))
    rows = []
    for p in pts:
        q = p - aim
        x = abs(q.dot(r))
        y = abs(q.dot(u))
        rows.append((x * cr + y * sr, y * cr + x * sr, q.dot(f)))
    if ortho:
        wnd = 2.0 * max(a for (a, _b, _z) in rows) / fill
        hnd = 2.0 * max(b for (_a, b, _z) in rows) / fill
        sc = max(wnd, hnd * aspect) if aspect >= 1.0 else max(hnd, wnd / aspect)
        CAM.data.ortho_scale = max(sc, 0.01)
        print("cinema: fitted the view,", round(sc, 3), "m across")
        return
    s = max(max(a / (fill * tx), b / (fill * ty)) - z for (a, b, z) in rows)
    s = max(s, max(-z for (_a, _b, z) in rows) + 0.05, 0.05)
    CAM.location = aim - f * s
    print("cinema: fitted the camera,", round(s, 3), "m from what it looks at")
`;

/** The call that frames what camera.fit names, or nothing. */
export function fitPy(scene: Scene): string {
  const c = scene.camera;
  if (c.fit === undefined) return "";
  const ids = c.fit === "all" || (Array.isArray(c.fit) && c.fit.includes("all")) ? `"all"` : `[${(Array.isArray(c.fit) ? c.fit : [c.fit]).map(py).join(", ")}]`;
  const aspect = scene.look.width / Math.max(1, scene.look.height);
  return [
    FIT_PY,
    `try:`,
    `    cin_fit(${ids}, ${n(c.fill ?? 0.7)}, ${n(c.lens)}, ${n(aspect)}, ${c.kind === "ortho" ? "True" : "False"}, ${rad(c.roll ?? 0)})`,
    `except Exception as e:`,
    `    print("cinema: no fit (", e, ")")`,
  ].join("\n");
}
