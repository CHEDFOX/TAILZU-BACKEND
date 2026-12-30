/**
 * WHAT A SCENE IS: A FEW PARTS THAT COMPOSE, NOT A FILE. The story is in docs/cinema-3d.md.
 *
 * A scene is DATA, never a .blend and never Python a model wrote. The model proposes this shape, check.ts reads every field and
 * drops or clamps what it cannot have, and script.ts turns what survives into a Blender script. Nothing a model writes is ever
 * executed: it chooses from shapes, materials, lights and moves, and we write the code.
 *
 *   look      the engine, how many samples, how big, and what the world is (a colour, or one of the skies we ship)
 *   camera    where it stands, what it looks at, its lens, and whether the background falls out of focus
 *   lights    key, fill, rim, sun, point, area — where each is, how strong, what colour
 *   objects   a shape (cube, sphere, cylinder, cone, torus, plane, text, or an asset we hold), where it is, how big it is,
 *             which material it wears, what is modified about it (bevel, smooth, array, mirror, solidify, subdivide), and
 *             the parts it is made of (an object may hold objects: a group that moves as one)
 *   materials a colour, how metal it is, how rough, whether it glows, whether it is glass
 *   motion    a still, or a turntable: the camera round the scene, or the scene round itself
 *
 * Everything is a number, an enum or a name from a list. The only free text is an object's `text` (which the script escapes) and
 * the names of materials and assets, both of which the checker holds to a charset. That is what makes a scene safe to run, the
 * same scene twice the same picture, and a change of mind three lines rather than a new file.
 *
 * Nothing here reads the environment, a store or a model.
 */

import type { Along, Body, CamKey, Key, LightKey, Physics, Shake, Weather } from "./motion.js";

/** Cycles is the renderer that gets it right; Eevee is the one that gets it fast (and needs a real GPU to run at all). */
export const ENGINES = ["cycles", "eevee"] as const;
export type Engine = (typeof ENGINES)[number];

/** The shapes a scene can be built from, before anything is imported. */
export const SHAPES = ["cube", "sphere", "cylinder", "cone", "torus", "plane", "text", "asset", "prop", "lathe", "extrude", "pipe", "blob", "skin", "mesh", "terrain"] as const;
export type ShapeKind = (typeof SHAPES)[number];

/** What can be done to a shape without modelling it by hand. */
export const MODS = ["bevel", "smooth", "array", "mirror", "solidify", "subdivide", "wireframe", "cut", "displace", "twist", "bend", "taper", "decimate", "remesh"] as const;
export type ModKind = (typeof MODS)[number];

/** What a light is for. key, fill and rim are placed as a photographer would; the rest are what Blender has. */
export const LIGHTS = ["key", "fill", "rim", "sun", "point", "area", "spot"] as const;
export type LightKind = (typeof LIGHTS)[number];

/** The skies we ship, by name. A scene never names a file: the runner knows where these are. */
export const SKIES = ["studio", "city", "sunset", "overcast", "night", "none"] as const;
export type Sky = (typeof SKIES)[number];

/** A mood is one word that lights the whole frame: sky or backdrop, a rig placed from the camera, exposure, grade, haze (lookbook.ts). */
export const MOODS = ["studio", "high-key", "low-key", "golden-hour", "noon", "overcast", "blue-hour", "night", "noir", "neon", "dramatic", "candle"] as const;
export type Mood = (typeof MOODS)[number];

/** What stands behind a subject that has no ground of its own: a curved studio cyclorama, a wide floor, or nothing. */
export const BACKDROPS = ["sweep", "floor", "none"] as const;
export type Backdrop = (typeof BACKDROPS)[number];

export const CONTRASTS = ["soft", "medium", "punchy"] as const;
export type Contrast = (typeof CONTRASTS)[number];

export const TINTS = ["neutral", "warm", "cool", "teal-orange", "mono"] as const;
export type Tint = (typeof TINTS)[number];

/** The shapes of frame a scene can ask for by name; the longer side is the scene's own, the other follows (lookbook.ts FRAMES). */
export const FRAMES = ["16:9", "2.39:1", "1.85:1", "4:3", "1:1", "9:16", "4:5"] as const;
export type Frame = (typeof FRAMES)[number];

/** How the picture moves, if it moves at all. */
export const MOVES = ["still", "turntable", "orbit", "push", "rise", "truck", "hold", "dolly-zoom"] as const;
export type MoveKind = (typeof MOVES)[number];

/** The surfaces that are not flat: patterns Blender draws itself, from its own nodes, so no image and no UVs are ever needed. */
export const PATTERNS = ["noise", "wood", "planks", "marble", "brick", "tiles", "checker", "weave", "carbon", "brushed", "scratched", "leather", "skin", "terrazzo", "ground", "water", "rock", "concrete", "rust"] as const;
export type PatternKind = (typeof PATTERNS)[number];

/** How a library image sits on a surface (Material.image). */
export const IMAGE_FITS = ["box", "flat", "wrap"] as const;
export type ImageFit = (typeof IMAGE_FITS)[number];

/** x, y, z in metres. Blender's z is up. */
export type Vec3 = [number, number, number];

export interface Material {
  /** #rrggbb. */
  colour: string;
  /** 0 is a dielectric, 1 is metal. */
  metallic: number;
  /** 0 is a mirror, 1 is chalk. */
  roughness: number;
  /** It gives off light of its own. */
  emission?: { colour: string; strength: number };
  /** It is see-through: glass, water, acrylic. */
  glass?: { ior: number };
  /** How much light passes through a thin thing (paper, a leaf). */
  translucency?: number;
  /** A clear lacquer over everything else, 0 to 1: car paint, varnish, glaze. */
  coat?: number;
  /** Metal flakes in the paint under the lacquer, 0 to 1: a car, a bass drum, nail polish. */
  flakes?: number;
  /** The fuzz of cloth, felt and velvet, 0 to 1. */
  sheen?: number;
  /** Light goes in and comes out elsewhere: skin, wax, milk, jade. How far it travels in metres, and the colour it comes out. */
  soft?: { depth: number; colour: string };
  /** A surface that is not flat: wood, brick, brushed steel. Drawn by Blender's own nodes on the object's own space. */
  pattern?: {
    kind: PatternKind;
    /** How many repeats across a metre. */
    scale: number;
    /** The second colour (#rrggbb). Omitted: a darker shade of `colour`, worked out when the scene is checked. */
    colour2?: string;
    /** How much relief it has, 0 to 1. Omitted: what suits the kind. */
    bump?: number;
  };
  /**
   * One of the person's own images (library.ts) as the surface. `box` projects it from three sides in the object's own space (no UVs
   * needed; `scale` repeats a metre, like patterns), `flat` puts it once across the object's largest face, `wrap` goes round a cylinder
   * or a sphere. `relief` takes its brightness as bump. `decal` keeps the material's own colour where the image is transparent.
   */
  image?: {
    name: string;
    fit?: ImageFit;
    scale?: number;
    relief?: number;
    decal?: boolean;
  };
}

export interface Mod {
  kind: ModKind;
  /** bevel: how wide (m) and in how many steps. */
  width?: number;
  segments?: number;
  /** array: how many, and how far apart each is from the last (m). */
  count?: number;
  offset?: Vec3;
  /** mirror: which way. */
  axis?: "x" | "y" | "z";
  /** solidify and wireframe: how thick (m). */
  thickness?: number;
  /** subdivide: how many times (each one is four times the faces). */
  levels?: number;
  /** cut: the id of the other object, and how: take it away, add it, or keep only where both are. It may be made earlier or later. */
  with?: string;
  how?: "difference" | "union" | "intersect";
  /** displace: how far it pushes (in the object's own units), how big the lumps are, and which lumps. */
  strength?: number;
  scale?: number;
  seed?: number;
  /** twist and bend: degrees about `axis`. taper: how much it narrows along `axis` (1 narrows to a point, negative widens). */
  angle?: number;
  factor?: number;
  /** decimate: the share of faces kept, 0.01 to 1. */
  ratio?: number;
  /** remesh: the voxel size, in the object's own units. */
  size?: number;
}

/** A number, or a formula over i (0-based copy), n (how many) and t (i/(n-1)): "2*cos(i*0.3)". See formula.ts. */
export type Formula = number | string;

/** Many from one. Copy i is placed at the formulas' values; the object itself is copy 0. */
export interface Repeat {
  count: number;
  at?: [Formula, Formula, Formula];
  /** Degrees. */
  turn?: [Formula, Formula, Formula];
  size?: Formula | [Formula, Formula, Formula];
}

/** Copies strewn over another object's surface, chosen by area. The object itself is the first of them. */
export interface Scatter {
  on: string;
  count: number;
  seed: number;
  /** A random multiple of the object's own size, between these two. */
  size?: [number, number];
  /** Turn each about its own up at random (default true). */
  spin?: boolean;
  /** Lean each over by up to this many degrees. */
  tilt?: number;
  /** Stand them along z instead of along the surface's normal. */
  upright?: boolean;
  /** Only where: height range (m, world z), and the steepest slope (degrees from flat). */
  keep?: { above?: number; below?: number; slope?: number };
}

export interface Obj {
  /** Unique in the scene: lower-case letters, digits and single hyphens. It is how a later round says what to change. */
  id: string;
  shape: ShapeKind;
  /** For `text`: the words. For `asset`: which asset (the runner maps the name to a file; a scene never holds a path). */
  text?: string;
  asset?: string;
  /**
   * For `prop`: which prop, by name. A prop is a thing built on its own (scene/props.ts) and placed here; `withProps` turns this
   * object into the prop's own parts before a script is written, so script.ts never sees one.
   */
  prop?: string;
  /** Where its middle is. */
  at: Vec3;
  /** Degrees about each axis. */
  turn?: Vec3;
  /** One number for all three, or one for each. A sphere's is its radius, a cube's its half-width, as Blender has them. */
  size: number | Vec3;
  /** A name from `materials`. None: a plain grey. */
  material?: string;
  mods?: Mod[];
  /** The parts it is made of: they are placed relative to it, and it moves them. */
  parts?: Obj[];
  /** It is there, but light goes through it as if it were not (a floor that only catches shadow). */
  shadowOnly?: boolean;
  // ---- things that move, fall and drape (scene/motion.ts, scene/bodies.ts)
  /** Where it is, how it is turned, how big and whether it shows, at moments in time. */
  keys?: Key[];
  /** It travels a path between two moments. */
  along?: Along;
  /** It falls, is landed on, or drapes. */
  body?: Body;
  // ---- modelled shapes (scene/shapes.ts). Every point is in the object's own space, in metres, before `size` and `turn`.
  /** lathe: [radius, height] points revolved about z; how many sides, and how many degrees round. */
  profile?: [number, number][];
  segments?: number;
  arc?: number;
  /** extrude: the outline and its holes, as [x, y]; how deep (from z 0 up); smooth through the points. pipe: smooth along the path. */
  outline?: [number, number][];
  holes?: [number, number][][];
  depth?: number;
  curved?: boolean;
  /** pipe: the path, the radius (and one per point, for a taper), whether it joins up, and the shape of its section. */
  path?: Vec3[];
  radius?: number;
  radii?: number[];
  closed?: boolean;
  section?: "round" | "square" | "flat";
  /** blob: balls fused together. */
  balls?: { at: Vec3; r: number }[];
  /** skin: joints with a radius each, and the bones between them (indices into joints). */
  joints?: { at: Vec3; r: number }[];
  bones?: [number, number][];
  /** mesh: vertex by vertex. */
  verts?: Vec3[];
  faces?: number[][];
  smooth?: boolean;
  /** terrain: how high it gets (m), the size of its features (m), how many cells a side, which ground, and what kind. */
  height?: number;
  rough?: number;
  detail?: number;
  seed?: number;
  kind?: "hills" | "dunes" | "mountains" | "plateau";
  /** terrain: the share of its height (0 to 0.95) below which it lies down into a plain, a valley floor or a lake bed. */
  flat?: number;
  /** The id of a surface to stand on: dropped straight down at its x, y until its lowest point (parts and modifiers counted) touches it. */
  on?: string;
  /** text: its face and its thickness (m). */
  font?: "sans" | "serif" | "mono";
  bold?: boolean;
  // ---- many from one, and standing on the ground (scene/many.ts)
  repeat?: Repeat;
  scatter?: Scatter;
  /** After it is built (modifiers and parts counted) it is moved straight up or down so its lowest point is at at[2]. */
  sit?: boolean;
}

export interface Light {
  kind: LightKind;
  at?: Vec3;
  /** What it points at. Omitted: the middle of the scene. */
  to?: Vec3;
  /** Watts for a point or an area, and the sun's own strength for a sun. */
  power: number;
  colour?: string;
  /** How big the lamp is (m): a big one is soft, a small one is hard. */
  size?: number;
  /** Colour as a temperature, 1500 (a candle) to 15000 (open shade). Ignored when `colour` is given. */
  kelvin?: number;
  /** spot: how wide the cone is (degrees), and how soft its edge (0 hard, 1 melting). */
  cone?: number;
  soft?: number;
  /** Its strength and colour at moments in time. */
  keys?: LightKey[];
}

export interface Camera {
  at: Vec3;
  to: Vec3;
  /** Millimetres. 35 is a room, 50 is an eye, 85 is a portrait, 135 is a product. */
  lens: number;
  /** The background falls away: the smaller the f-stop, the shallower it is. */
  blur?: { fStop: number };
  /** The id of an object to focus on, instead of the point it looks at. */
  focus?: string;
  /** Degrees about the view axis: a dutch angle. */
  roll?: number;
  /** "ortho" is a flat, parallel view (isometric pictures); `scale` is how many metres wide it sees. The sensor is always 36 mm. */
  kind?: "persp" | "ortho";
  scale?: number;
  /**
   * What to frame: an object id, a list of them, or "all". The camera is moved along its own view line until those things (parts and
   * copies counted) fill `fill` of the frame, before the focus, the light and the exposure are worked out. Skipped when it has keys.
   */
  fit?: string | string[];
  /** How much of the frame `fit` fills, 0.3 to 0.95 (0.7 when absent). */
  fill?: number;
  /** Where it stands, what it looks at, its lens and its f-stop, at moments in time. */
  keys?: CamKey[];
  /** The id of an object it keeps in frame as it moves. */
  follow?: string;
  /** A hand-held camera. */
  shake?: Shake;
}

export interface Look {
  engine: Engine;
  /** How many samples a frame gets. A preview wants a few, the real thing wants many. */
  samples: number;
  width: number;
  height: number;
  sky: Sky;
  /** How strong the sky is. */
  skyStrength?: number;
  /** The background colour when there is no sky (#rrggbb). */
  background?: string;
  /** No background at all: the picture comes back with a hole where the world was. */
  transparent?: boolean;
  /** One word that sets the sky or backdrop, a light rig placed from the camera and the subject, exposure, grade, haze, bloom and vignette. */
  mood?: Mood;
  backdrop?: Backdrop;
  backdropColour?: string;
  /** Where the sun is: degrees above the horizon, and degrees turned from straight behind the camera towards its right (180 is backlit). */
  sun?: { height: number; turn: number };
  /** A number: exposure in stops, by hand. Absent: the script measures the picture and sets it. */
  exposure?: number;
  /** 0 to 1: a volume the light can be seen in, sized to the scene. */
  haze?: number;
  contrast?: Contrast;
  bloom?: number;
  vignette?: number;
  grain?: number;
  tint?: Tint;
  /** The shape of the frame; width and height are already worked out from it. */
  frame?: Frame;
  /** How open the shutter is, 0 to 1: what moves is smeared. Off when absent. */
  motionBlur?: number;
}

export interface Move {
  kind: MoveKind;
  /** How long it runs. */
  seconds: number;
  /** How many frames a second. */
  fps: number;
  /**
   * turntable and orbit: how far round it goes, in degrees. push: how far the camera moves in, in metres. rise: how far straight
   * up it goes, in metres (a crane). truck: how far it slides to its own right, in metres (negative: to its left). In both the
   * camera keeps looking at what it looks at.
   */
  amount?: number;
  /** How the camera eases in and out of a push, rise, truck or dolly-zoom (and a turntable or orbit, which are steady unless told). */
  ease?: "smooth" | "linear";
}

export interface Scene {
  look: Look;
  camera: Camera;
  lights: Light[];
  objects: Obj[];
  materials: Record<string, Material>;
  move?: Move;
  /** How long a still is left to settle, and how heavy gravity is. */
  physics?: Physics;
  /** Rain, snow, dust, embers or leaves, falling through the picture. */
  weather?: Weather;
  /** The same seed, the same grain in the picture. */
  seed?: number;
}

/**
 * WHAT A SCENE MAY NOT GO PAST. Every one of these is a number the checker clamps rather than a reason to refuse: a scene asking
 * for 4,000 objects comes back with the first 80 and a note, because half a scene a person can look at beats an error they
 * cannot. They are here, in one place, because they are the whole of what stops a render costing an hour.
 */
export const CAPS = {
  objects: 80,
  /** What a scene may hold once its props are in it (props.ts withProps): what a model may WRITE in one answer stays `objects`. */
  built: 600,
  /** The materials of a built scene: each prop brings its own, prefixed by its name. */
  builtMaterials: 96,
  /** The parts under one object, and how deep that can go. */
  parts: 24,
  depth: 4,
  lights: 8,
  materials: 24,
  mods: 6,
  arrayCount: 64,
  subdivide: 3,
  /** Pixels, each way. */
  size: 2560,
  samples: 512,
  /** Seconds of film, and frames a second. */
  seconds: 20,
  fps: 30,
  /** Metres: anything further out than this is somewhere nobody is looking. */
  reach: 400,
  /** Characters in an object's text. */
  text: 120,
  /** Characters in a name. */
  name: 40,
  // ---- modelled shapes and many from one (scene/shapes.ts, scene/many.ts)
  profile: 64,
  segments: 128,
  outline: 256,
  holes: 8,
  path: 256,
  balls: 64,
  joints: 96,
  bones: 128,
  verts: 4096,
  faces: 8192,
  /** Copies one repeat may make, one scatter may make, and every copy in a scene (parts of a copy counted). */
  repeat: 1000,
  scatter: 3000,
  copies: 6000,
  // ---- motion (scene/motion.ts)
  /** Keys on one object, and on all of a scene's objects. */
  keys: 16,
  sceneKeys: 400,
  /** Points on a path an object travels. */
  alongPath: 64,
  /** Rigid bodies (copies counted), cloths, a cloth's grid a side, and seconds a still may settle. */
  rigid: 300,
  cloths: 2,
  clothGrid: 48,
  settle: 10,
  /** Particles in a sky of weather. */
  weatherParticles: 5000,
} as const;

/** A scene as it came back from the checker: what survived, and what did not. */
export interface Checked {
  scene: Scene;
  /** One line for each thing dropped or clamped, in the order it happened. The next round reads them. */
  notes: string[];
}
