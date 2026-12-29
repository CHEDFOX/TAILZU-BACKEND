/**
 * A WALL BOT'S LOOK: A FEW STEPS, A HANDFUL OF CHOICES EACH, SWIPED THROUGH AND SET.
 *
 *   LOOK_STEPS          the steps in the order the maker goes through them, each with its few choices and their words
 *   cleanLook(raw)      a look as it is kept: every step one of its choices, anything else that step's first
 *   changeLook(l, c)    one or more steps changed, the rest as they were
 *   rolledLook(rand)    one from the dice ("Surprise me", and a bot whose owner has not made one yet)
 *   avatarOf(look)      the look as the apps draw it: a spec over Blip, in the looks catalog's own words (shared/bots/looks.json)
 *   wornOf(look)        what it wears, in order, and anything there was no room for
 *   nearestAvatar(look) for a build that cannot draw a spec of its own: the catalog's character closest to it
 *   moveDressesHead(look)   its move puts something on its head, so the maker does not play it while it is being dressed
 *   poseOf(look) / moveOf(look)   how it holds itself (from its move), and its signature move as a moment in the catalog
 *
 * CURATED, NOT A CONTROL PANEL (eight to fourteen choices a step, CHOICES_MAX at most). Each step is a few looks that were put together to work, not every knob the engine has: a
 * face is a head, one eye (every Wall bot has one), a mouth, ears and antennae that suit each other; a body is a build and a finish; a top comes in the
 * colour it looks best in. The owner swipes through them on the bot itself and sets one, and nothing is left looking wrong.
 *
 * Everything worn is a part in the catalog (tops, hats, glasses, the extras, shoes). A bot wears at most six parts (the apps'
 * limit), so what goes on is decided in order: the top, the hat, the glasses, the shoes (a pair), the extra; and only then the
 * pieces that make one of those richer (a hoodie's hood, a backpack's straps), while there is room.
 */
/**
 * ITS COLOURS: the bots' natural palette (bots/types.ts PALETTE, the same values as experience/bots/palette.ts PALETTE_HEX) and
 * eight more that belong to the Wall only, so a Wall bot can be brighter than a working bot without changing what anyone's
 * working bots may wear.
 */
export const COLOURS: Record<string, string> = {
  moss: "#4F7A3A", clay: "#A9573A", ochre: "#8F6A1F", sea: "#3E6E8E", pine: "#2F5D50", plum: "#6E4A6B", sand: "#7A6440", stone: "#5F6B6E",
  coral: "#D0644B", rose: "#B5577A", teal: "#2E8B88", navy: "#33467A", lilac: "#8C7BB8", mint: "#4F9C7E", olive: "#6E7A3A", night: "#2B2B33",
};
/** A look's colour as #rrggbb. */
export const colourHex = (raw: unknown): string => COLOURS[cleanLook(raw).colour] ?? COLOURS.stone!;
/** The same colours as the photographed bot has them, which are brighter: bot.py's own COLOURS. What stands behind a photographed bot goes by these. */
export const TOY_COLOURS: Record<string, string> = {
  moss: "#5fa03c", clay: "#d9562a", ochre: "#e09a12", sea: "#2f86c6", pine: "#1f8568", plum: "#a0489a", sand: "#c39243", stone: "#7b929b",
  coral: "#f2543c", rose: "#e34d85", teal: "#12a8a4", navy: "#3355b4", lilac: "#9a7bf0", mint: "#3cc48c", olive: "#93a82a", night: "#44445a",
};
export const toyHex = (raw: unknown): string => TOY_COLOURS[cleanLook(raw).colour] ?? TOY_COLOURS.stone!;
import type { Rand } from "./mind.js";

export const LOOK_STEPS = {
  colour: { label: "Colour", options: Object.fromEntries(Object.keys(COLOURS).map((c) => [c, c[0]!.toUpperCase() + c.slice(1)])) },
  body: { label: "Body", options: { classic: "Classic", smooth: "Smooth", slim: "Slim", chunky: "Chunky", round: "Round", grid: "Grid", speckled: "Speckled", spotted: "Spotted" } },
  face: {
    label: "Face",
    options: {
      classic: "Classic", happy: "Happy", cutie: "Cutie", chill: "Chill", speedy: "Speedy", cyclops: "Wide-eyed",
      owl: "Owl", robo: "Robo", grin: "Grin", shy: "Shy", star: "Star", boxy: "Boxy",
    },
  },
  top: {
    label: "Top",
    options: {
      none: "Nothing", tee: "Tee", blacktee: "Black tee", stripes: "Striped tee", hoodie: "Hoodie", pinkhoodie: "Pink hoodie", jacket: "Denim jacket",
      puffer: "Puffer", sweater: "Sweater", greensweater: "Green sweater", kurta: "Kurta", saffron: "Saffron kurta", overalls: "Dungarees",
    },
  },
  hat: {
    label: "Hat",
    options: {
      none: "Nothing", cap: "Cap", redcap: "Red cap", beanie: "Beanie", bucket: "Bucket hat", beret: "Beret", cowboy: "Cowboy hat", tophat: "Top hat",
      partyhat: "Party hat", headphones: "Headphones", crown: "Crown", halo: "Halo", flower: "Flower",
    },
  },
  specs: {
    label: "Glasses",
    options: { none: "Nothing", glasses: "Glasses", round: "Round glasses", shades: "Shades", aviators: "Aviators", hearts: "Hearts", stars: "Stars", monocle: "Monocle", goggles: "Goggles", threed: "3D glasses" },
  },
  extra: {
    label: "Extra",
    options: { none: "Nothing", scarf: "Scarf", chain: "Chain", tie: "Tie", bowtie: "Bow tie", lei: "Garland", camera: "Camera", backpack: "Backpack", satchel: "Satchel", guitar: "Guitar" },
  },
  shoes: {
    label: "Shoes",
    options: { none: "Barefoot", sneakers: "Sneakers", blacksneakers: "Black sneakers", hightops: "High-tops", bluetops: "Blue high-tops", boots: "Boots", rainboots: "Rain boots", sandals: "Sandals" },
  },
  move: {
    label: "Signature move",
    options: {
      hum: "Hums", dance: "Dances", celebrate: "Celebrates", juggle: "Juggles", laugh: "Laughs", cheer: "Cheers", highfive: "High five", shrug: "Shrugs",
      facepalm: "Facepalm", dizzy: "Dizzy", sneeze: "Sneezes", hiccup: "Hiccups", mutter: "Mutters", nap: "Naps",
    },
  },
} as const satisfies Record<string, { label: string; options: Record<string, string> }>;

export type LookStep = keyof typeof LOOK_STEPS;
/** The most choices a step has: enough to make a bot your own, few enough to swipe through. */
export const CHOICES_MAX = 16;
export const LOOK_KEYS = Object.keys(LOOK_STEPS) as LookStep[];
export type Look = { [K in LookStep]: string };

export const optionsOf = (k: LookStep): string[] => Object.keys(LOOK_STEPS[k].options);

export function cleanLook(raw: unknown): Look {
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return Object.fromEntries(LOOK_KEYS.map((k) => [k, typeof r[k] === "string" && optionsOf(k).includes(r[k] as string) ? r[k] : optionsOf(k)[0]])) as Look;
}

/** The look with these steps changed; a step or a choice there is none of changes nothing. */
export function changeLook(look: Look, change: unknown): Look {
  const c = change && typeof change === "object" ? (change as Record<string, unknown>) : {};
  const out = { ...cleanLook(look) };
  for (const k of LOOK_KEYS) if (typeof c[k] === "string" && optionsOf(k).includes(c[k] as string)) out[k] = c[k] as string;
  return out;
}

export function rolledLook(rand: Rand): Look {
  const pick = (k: LookStep): string => { const o = optionsOf(k); return o[Math.min(o.length - 1, Math.floor(rand() * o.length))]!; };
  const look = Object.fromEntries(LOOK_KEYS.map((k) => [k, pick(k)])) as Look;
  // Dressed, but not in everything at once: most wear a top, about half a hat, fewer glasses and an extra.
  if (look.top === "none") look.top = pick("top");
  if (rand() < 0.45) look.hat = "none";
  if (rand() < 0.6) look.specs = "none";
  if (rand() < 0.5) look.extra = "none";
  return look;
}

// ===================================================================== how it moves

/** Its signature move, as a moment in the looks catalog (only ones that are no built-in bot's own). */
const MOVES: Record<string, string> = {
  hum: "l.hum", dance: "dance", celebrate: "celebrate", juggle: "juggle", laugh: "react.laugh", cheer: "react.cheer", highfive: "highfive", shrug: "shrug",
  facepalm: "facepalm", dizzy: "dizzy", sneeze: "sneeze", hiccup: "hiccup", mutter: "l.mutter", nap: "sleep",
};
/** How it holds itself on its own page: one of the acts the bots have, to suit its move. */
const POSES: Record<string, string> = {
  hum: "stand", dance: "wave", celebrate: "wave", juggle: "stand", laugh: "stand", cheer: "wave", highfive: "wave", shrug: "think",
  facepalm: "think", dizzy: "stand", sneeze: "stand", hiccup: "stand", mutter: "read", nap: "settle",
};
export const moveOf = (raw: unknown): string => MOVES[cleanLook(raw).move] ?? "l.hum";
/** Its move puts something on its head while it plays (Celebrates: a party hat), over whatever it wears there. */
export const moveDressesHead = (raw: unknown): boolean => cleanLook(raw).move === "celebrate";
export const poseOf = (raw: unknown): string => POSES[cleanLook(raw).move] ?? "stand";

// ===================================================================== as the apps draw it

type Spec = Record<string, unknown>;
const LIGHT = { at: 0.42, up: 0.9, lean: 0.32, len: 0.12, tipLen: 0.09, bend: 0.95, tip: "light", tipSize: 0.048 };
const BALL = { at: -0.4, up: 0.9, lean: -0.14, len: 0.12, tipLen: 0.09, bend: 0, tip: "ball", tipSize: 0.04 };

/** A face: a head, a mouth, ears and antennae that go together, round the one eye every Wall bot has. */
const FACES: Record<string, Spec> = {
  classic: { head: { shape: "round", size: 0.2 }, eyes: { style: "one", size: 0.46, pupil: 0.5, y: 0.02 }, mouth: { style: "none" }, ears: { style: "none" }, antennae: [BALL, LIGHT] },
  happy: { head: { shape: "round", size: 0.2 }, eyes: { style: "one", size: 0.44, pupil: 0.52, y: 0.03 }, mouth: { style: "smile", size: 0.3 }, ears: { style: "none" }, antennae: [BALL, LIGHT] },
  cutie: {
    head: { shape: "square", size: 0.2, w: 1.08, h: 0.92, round: 0.45 }, eyes: { style: "one", size: 0.48, pupil: 0.56, y: 0.02 }, mouth: { style: "smile", size: 0.26 },
    ears: { style: "round", size: 0.26 }, antennae: [{ at: 0, up: 0.92, lean: 0, len: 0.15, tipLen: 0.06, bend: 0, tip: "star", tipSize: 0.05 }],
  },
  chill: { head: { shape: "round", size: 0.2 }, eyes: { style: "one", size: 0.42, pupil: 0.42, y: 0.02 }, mouth: { style: "smile", size: 0.3 }, ears: { style: "none" }, antennae: [] },
  speedy: {
    head: { shape: "oval", size: 0.19, w: 0.88, h: 1.15 }, eyes: { style: "one", size: 0.42, pupil: 0.45, y: 0.04 }, mouth: { style: "line", size: 0.32, y: -0.66 }, ears: { style: "bolt", size: 0.32 },
    antennae: [{ at: -0.35, up: 1.05, lean: -0.2, len: 0.1, tipLen: 0.07, bend: 0, tip: "ball", tipSize: 0.035 }, { at: 0.35, up: 1.05, lean: 0.2, len: 0.1, tipLen: 0.07, bend: 0, tip: "light", tipSize: 0.04 }],
  },
  cyclops: { head: { shape: "round", size: 0.2 }, eyes: { style: "one", size: 0.52, pupil: 0.45, y: 0.04 }, mouth: { style: "o", size: 0.18 }, ears: { style: "point", size: 0.3 }, antennae: [LIGHT] },
  owl: { head: { shape: "round", size: 0.2 }, eyes: { style: "one", size: 0.56, pupil: 0.6, y: 0.02 }, mouth: { style: "o", size: 0.14 }, ears: { style: "point", size: 0.34 }, antennae: [] },
  robo: {
    head: { shape: "square", size: 0.2, w: 1.1, h: 0.95, round: 0.18 }, eyes: { style: "one", size: 0.44, pupil: 0.4, y: 0.02 }, mouth: { style: "line", size: 0.36 }, ears: { style: "bolt", size: 0.3 },
    antennae: [{ at: 0, up: 1, lean: 0, len: 0.13, tipLen: 0.05, bend: 0, tip: "ball", tipSize: 0.045 }],
  },
  grin: { head: { shape: "round", size: 0.2 }, eyes: { style: "one", size: 0.4, pupil: 0.52, y: 0.08 }, mouth: { style: "open", size: 0.36 }, ears: { style: "round", size: 0.24 }, antennae: [BALL, LIGHT] },
  shy: { head: { shape: "oval", size: 0.19, w: 0.92, h: 1.1 }, eyes: { style: "one", size: 0.36, pupil: 0.6, y: 0 }, mouth: { style: "smile", size: 0.2 }, ears: { style: "none" }, antennae: [LIGHT] },
  star: {
    head: { shape: "round", size: 0.2 }, eyes: { style: "one", size: 0.44, pupil: 0.55, y: 0.04 }, mouth: { style: "smile", size: 0.26 }, ears: { style: "none" },
    antennae: [{ at: -0.3, up: 0.95, lean: -0.25, len: 0.13, tipLen: 0.07, bend: 0.3, tip: "star", tipSize: 0.05 }, { at: 0.3, up: 0.95, lean: 0.25, len: 0.13, tipLen: 0.07, bend: -0.3, tip: "star", tipSize: 0.05 }],
  },
  boxy: { head: { shape: "square", size: 0.2, w: 1.05, h: 1, round: 0.25 }, eyes: { style: "one", size: 0.42, pupil: 0.46, y: 0.04 }, mouth: { style: "line", size: 0.3 }, ears: { style: "none" }, antennae: [BALL, LIGHT] },
};

/** A body: its build and its finish. `fit` is how much bigger or smaller its clothes are than the classic build's. */
const BODIES: Record<string, { spec: Spec; fit: number }> = {
  classic: { spec: {}, fit: 1 },
  smooth: { spec: { body: { round: 0.08 }, dots: { pattern: "none" } }, fit: 1 },
  slim: { spec: { body: { top: 0.115, bottom: 0.14, round: 0.045 }, limbs: { arm: 0.058, leg: 0.065 }, dots: { pattern: "grid", spacing: 0.06 } }, fit: 0.87 },
  chunky: { spec: { body: { top: 0.155, bottom: 0.195, round: 0.09 }, limbs: { arm: 0.075, leg: 0.085 }, dots: { pattern: "hex", spacing: 0.082, size: 0.018 } }, fit: 1.17 },
  round: { spec: { body: { top: 0.14, bottom: 0.2, round: 0.12 }, limbs: { arm: 0.07, leg: 0.08 }, dots: { pattern: "hex", spacing: 0.07 } }, fit: 1.14 },
  grid: { spec: { dots: { pattern: "grid", spacing: 0.066, size: 0.02 } }, fit: 1 },
  speckled: { spec: { dots: { pattern: "hex", spacing: 0.09, size: 0.012, alpha: 0.75 } }, fit: 1 },
  spotted: { spec: { body: { round: 0.07 }, dots: { pattern: "hex", spacing: 0.095, size: 0.024, alpha: 0.3 }, paint: { dots: "ink" } }, fit: 1 },
};

type Worn = Spec & { part: string };
/** One step's things: what it must have (core) and what makes it richer while there is room (more). */
interface Group { core: Worn[]; more?: Worn[] }

const TOPS: Record<string, (fit: number) => Group> = {
  none: () => ({ core: [] }),
  tee: (fit) => ({ core: [{ part: "x_tee", on: "body", scale: fit, paint: "#F1EBDD" }] }),
  blacktee: (fit) => ({ core: [{ part: "x_tee", on: "body", scale: fit, paint: "#232326" }] }),
  stripes: (fit) => ({ core: [{ part: "x_stripetee", on: "body", scale: fit, paint: "#F4F0E6" }] }),
  pinkhoodie: (fit) => ({ core: [{ part: "x_hoodie", on: "body", scale: fit, paint: "#E39AB2" }], more: [{ part: "x_hood", on: "neck", back: true, scale: fit, paint: "#E39AB2" }] }),
  puffer: (fit) => ({ core: [{ part: "x_puffer", on: "body", scale: fit, paint: "#E2742F" }] }),
  greensweater: (fit) => ({ core: [{ part: "x_sweater", on: "body", scale: fit, paint: "#3F6B4A" }] }),
  saffron: (fit) => ({ core: [{ part: "x_kurta", on: "body", scale: fit, paint: "#E3A23A" }] }),
  overalls: (fit) => ({ core: [{ part: "x_overalls", on: "body", scale: fit, paint: "#4A6FA5" }] }),
  hoodie: (fit) => ({ core: [{ part: "x_hoodie", on: "body", scale: fit, paint: "#2B2B2E" }], more: [{ part: "x_hood", on: "neck", back: true, scale: fit, paint: "#2B2B2E" }] }),
  jacket: (fit) => ({ core: [{ part: "x_jacket", on: "body", scale: fit, paint: "#3D5A80" }] }),
  sweater: (fit) => ({ core: [{ part: "x_sweater", on: "body", scale: fit, paint: "#C98F2E" }] }),
  kurta: (fit) => ({ core: [{ part: "x_kurta", on: "body", scale: fit, paint: "#F3EEE3" }] }),
};
const HATS: Record<string, Group> = {
  none: { core: [] },
  cap: { core: [{ part: "cap", on: "crown", y: 0.05, paint: "ink" }] },
  redcap: { core: [{ part: "cap", on: "crown", y: 0.05, paint: "#C23B32" }] },
  cowboy: { core: [{ part: "x_cowboy", on: "crown", y: 0.04, paint: "#B07A45" }] },
  tophat: { core: [{ part: "tophat", on: "crown", x: -0.03, y: 0.04, rot: -0.12, paint: "ink" }] },
  partyhat: { core: [{ part: "partyhat", on: "crown", y: 0.03, scale: 1.3, rot: -0.15, paint: "#3B7BD9" }] },
  halo: { core: [{ part: "x_halo", on: "crown", y: -0.06, paint: "#E7C94A" }] },
  flower: { core: [{ part: "x_flower", on: "crown", x: 0.1, y: 0.03, paint: "#E58FB0" }] },
  beanie: { core: [{ part: "beanie", on: "crown", y: 0.05, paint: "#C9513A" }] },
  bucket: { core: [{ part: "x_bucket", on: "crown", y: 0.045, paint: "#E3D5B5" }] },
  beret: { core: [{ part: "x_beret", on: "crown", y: 0.035, rot: -0.15, paint: "#2B2B2E" }] },
  headphones: { core: [{ part: "headphones", on: "head", paint: "ink" }] },
  crown: { core: [{ part: "crown", on: "crown", y: 0.03, paint: "#D4A93C" }] },
};
/** Glasses, all with the one lens: a Wall bot has one eye. */
const SPECS: Record<string, Group> = {
  none: { core: [] },
  glasses: { core: [{ part: "glasses", on: "face", paint: "ink" }] },
  round: { core: [{ part: "glasses", on: "face", paint: "#8A5A2B" }] },
  shades: { core: [{ part: "x_shade1", on: "face", paint: "ink" }] },
  aviators: { core: [{ part: "x_aviator1", on: "face", paint: "ink" }] },
  stars: { core: [{ part: "x_star1", on: "face", paint: "ink" }] },
  monocle: { core: [{ part: "x_monocle", on: "face", scale: 1.5, paint: "ink" }] },
  goggles: { core: [{ part: "x_goggle1", on: "face", paint: "ink" }] },
  threed: { core: [{ part: "x_3d1", on: "face", paint: "ink" }] },
  hearts: { core: [{ part: "x_heart1", on: "face", paint: "ink" }] },
};
const EXTRAS: Record<string, (fit: number) => Group> = {
  none: () => ({ core: [] }),
  scarf: (fit) => ({ core: [{ part: "x_scarf", on: "neck", scale: fit, paint: "#B23A3A" }] }),
  chain: (fit) => ({ core: [{ part: "x_chain", on: "neck", scale: fit, paint: "#D4A93C" }] }),
  tie: (fit) => ({ core: [{ part: "x_tie", on: "neck", scale: fit, paint: "#B23A3A" }] }),
  lei: (fit) => ({ core: [{ part: "x_lei", on: "neck", scale: fit, paint: "#E2586E" }] }),
  camera: (fit) => ({ core: [{ part: "x_camera", on: "body", scale: fit, paint: "ink" }] }),
  satchel: (fit) => ({ core: [{ part: "satchel", on: "body", back: true, scale: fit, paint: "#7A6440" }], more: [{ part: "strap", on: "body", scale: fit, paint: "#7A6440" }] }),
  backpack: (fit) => ({ core: [{ part: "x_pack", on: "body", back: true, scale: fit, paint: "#D9A23B" }], more: [{ part: "x_straps", on: "body", scale: fit, paint: "#D9A23B" }] }),
  guitar: (fit) => ({ core: [{ part: "x_guitar", on: "body", back: true, scale: fit, paint: "#C77B3A" }], more: [{ part: "strap", on: "body", scale: fit * 0.85, paint: "#5A3B26" }] }),
  bowtie: (fit) => ({ core: [{ part: "bowtie", on: "neck", y: -0.01, scale: fit, paint: "ink" }] }),
};
/** A shoe sits over the foot the bot draws, a little bigger than it, so none of the foot shows. */
const SHOE_Y = -0.03, SHOE_SCALE = 1.3;
const SHOES: Record<string, Group> = {
  none: { core: [] },
  sneakers: { core: [{ part: "x_sneaker", on: "foot_l", y: SHOE_Y, scale: SHOE_SCALE, paint: "#F4F1EA" }, { part: "x_sneaker", on: "foot_r", y: SHOE_Y, scale: SHOE_SCALE, paint: "#F4F1EA" }] },
  blacksneakers: { core: [{ part: "x_sneaker", on: "foot_l", y: SHOE_Y, scale: SHOE_SCALE, paint: "#232326" }, { part: "x_sneaker", on: "foot_r", y: SHOE_Y, scale: SHOE_SCALE, paint: "#232326" }] },
  bluetops: { core: [{ part: "x_hightop", on: "foot_l", y: SHOE_Y, scale: SHOE_SCALE, paint: "#3B6FB6" }, { part: "x_hightop", on: "foot_r", y: SHOE_Y, scale: SHOE_SCALE, paint: "#3B6FB6" }] },
  rainboots: { core: [{ part: "x_boot", on: "foot_l", y: SHOE_Y, scale: SHOE_SCALE, paint: "#E8B92E" }, { part: "x_boot", on: "foot_r", y: SHOE_Y, scale: SHOE_SCALE, paint: "#E8B92E" }] },
  sandals: { core: [{ part: "x_sandal", on: "foot_l", y: SHOE_Y, scale: SHOE_SCALE, paint: "#C9513A" }, { part: "x_sandal", on: "foot_r", y: SHOE_Y, scale: SHOE_SCALE, paint: "#C9513A" }] },
  hightops: { core: [{ part: "x_hightop", on: "foot_l", y: SHOE_Y, scale: SHOE_SCALE, paint: "#B5523B" }, { part: "x_hightop", on: "foot_r", y: SHOE_Y, scale: SHOE_SCALE, paint: "#B5523B" }] },
  boots: { core: [{ part: "x_boot", on: "foot_l", y: SHOE_Y, scale: SHOE_SCALE, paint: "#6B4A30" }, { part: "x_boot", on: "foot_r", y: SHOE_Y, scale: SHOE_SCALE, paint: "#6B4A30" }] },
};

/** The most parts a bot may wear: the apps refuse a look with more (botTiles/core.ts compileAvatar). */
export const WEAR_MAX = 6;

/** What it wears, in order: every step's core first, while there is room, then what makes them richer. And what did not fit. */
export function wornOf(raw: unknown): { wear: Worn[]; left: LookStep[] } {
  const l = cleanLook(raw);
  const fit = BODIES[l.body]!.fit;
  const groups: Array<[LookStep, Group]> = [
    ["top", TOPS[l.top]!(fit)], ["hat", HATS[l.hat]!], ["specs", SPECS[l.specs]!], ["shoes", SHOES[l.shoes]!], ["extra", EXTRAS[l.extra]!(fit)],
  ];
  const wear: Worn[] = [];
  const left: LookStep[] = [];
  for (const [step, g] of groups) {
    if (wear.length + g.core.length > WEAR_MAX) { if (g.core.length) left.push(step); continue; }
    wear.push(...g.core);
  }
  for (const [step, g] of groups) {
    if (left.includes(step)) continue;
    for (const m of g.more ?? []) if (wear.length < WEAR_MAX) wear.push(m);
  }
  return { wear, left };
}

/** The look as a spec over Blip (shared/types/sdui.ts BotAvatarRef). */
export function avatarOf(raw: unknown): Record<string, unknown> {
  const l = cleanLook(raw);
  const face = { ...FACES[l.face]! };
  // Headphones sit where antennae and ears would: with them on, the head is left clear (as Dot's is).
  if (l.hat === "headphones") { face.antennae = []; face.ears = { style: "none" }; }
  return { extends: "blip", ...BODIES[l.body]!.spec, ...face, wear: wornOf(l).wear };
}

/**
 * The catalog's character nearest this look, for a build that draws only those: one with one eye, as every Wall bot has. Worn things
 * say most about a bot, so they decide.
 */
export function nearestAvatar(raw: unknown): string {
  const l = cleanLook(raw);
  if (l.hat === "crown" || l.hat === "halo" || ["shades", "hearts", "stars", "aviators", "threed"].includes(l.specs)) return "nova";
  if (l.hat === "beanie" || l.specs === "glasses" || l.specs === "round") return "sage";
  if (l.hat === "cap" || l.hat === "redcap" || l.extra === "backpack" || l.extra === "satchel" || l.extra === "camera") return "scout";
  return "blip";
}
