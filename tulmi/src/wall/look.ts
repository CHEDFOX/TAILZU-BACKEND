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
 *   poseOf(look) / moveOf(look)   how it holds itself (from its move), and its signature move as a moment in the catalog
 *
 * CURATED, NOT A CONTROL PANEL. Each step is a few looks that were put together to work, not every knob the engine has: a
 * face is a head, eyes, a mouth, ears and antennae that suit each other; a body is a build and a finish; a top comes in the
 * colour it looks best in. The owner swipes through them on the bot itself and sets one, and nothing is left looking wrong.
 *
 * Everything worn is a part in the catalog (tops, hats, glasses, the extras, shoes). A bot wears at most six parts (the apps'
 * limit), so what goes on is decided in order: the top, the hat, the glasses, the shoes (a pair), the extra; and only then the
 * pieces that make one of those richer (a hoodie's hood, a backpack's straps), while there is room.
 */
import { PALETTE } from "../bots/types.js";
import type { Rand } from "./mind.js";

export const LOOK_STEPS = {
  colour: { label: "Colour", options: Object.fromEntries(PALETTE.map((c) => [c, c[0]!.toUpperCase() + c.slice(1)])) },
  body: { label: "Body", options: { classic: "Classic", smooth: "Smooth", slim: "Slim", chunky: "Chunky" } },
  face: { label: "Face", options: { classic: "One big eye", happy: "Happy", cutie: "Cutie", chill: "Chill", speedy: "Speedy", cyclops: "Cyclops" } },
  top: { label: "Top", options: { none: "Nothing", tee: "Tee", hoodie: "Hoodie", jacket: "Denim jacket", sweater: "Sweater", kurta: "Kurta" } },
  hat: { label: "Hat", options: { none: "Nothing", cap: "Cap", beanie: "Beanie", bucket: "Bucket hat", beret: "Beret", headphones: "Headphones", crown: "Crown" } },
  specs: { label: "Glasses", options: { none: "Nothing", glasses: "Glasses", shades: "Shades", hearts: "Hearts" } },
  extra: { label: "Extra", options: { none: "Nothing", scarf: "Scarf", chain: "Chain", backpack: "Backpack", guitar: "Guitar", bowtie: "Bow tie" } },
  shoes: { label: "Shoes", options: { none: "Barefoot", sneakers: "Sneakers", hightops: "High-tops", boots: "Boots" } },
  move: { label: "Signature move", options: { hum: "Hums", dance: "Dances", celebrate: "Celebrates", juggle: "Juggles", laugh: "Laughs", highfive: "High five", shrug: "Shrugs", nap: "Naps" } },
} as const satisfies Record<string, { label: string; options: Record<string, string> }>;

export type LookStep = keyof typeof LOOK_STEPS;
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
  hum: "l.hum", dance: "dance", celebrate: "celebrate", juggle: "juggle", laugh: "react.laugh", highfive: "highfive", shrug: "shrug", nap: "sleep",
};
/** How it holds itself on its own page: one of the acts the bots have, to suit its move. */
const POSES: Record<string, string> = {
  hum: "stand", dance: "wave", celebrate: "wave", juggle: "stand", laugh: "stand", highfive: "wave", shrug: "think", nap: "settle",
};
export const moveOf = (raw: unknown): string => MOVES[cleanLook(raw).move] ?? "l.hum";
export const poseOf = (raw: unknown): string => POSES[cleanLook(raw).move] ?? "stand";

// ===================================================================== as the apps draw it

type Spec = Record<string, unknown>;
const LIGHT = { at: 0.42, up: 0.9, lean: 0.32, len: 0.12, tipLen: 0.09, bend: 0.95, tip: "light", tipSize: 0.048 };
const BALL = { at: -0.4, up: 0.9, lean: -0.14, len: 0.12, tipLen: 0.09, bend: 0, tip: "ball", tipSize: 0.04 };

/** A face: a head, eyes, a mouth, ears and antennae that go together. */
const FACES: Record<string, Spec> = {
  classic: { head: { shape: "round", size: 0.2 }, eyes: { style: "one", size: 0.46, pupil: 0.5, y: 0.02 }, mouth: { style: "none" }, ears: { style: "none" }, antennae: [BALL, LIGHT] },
  happy: { head: { shape: "round", size: 0.2 }, eyes: { style: "two", size: 0.27, gap: 0.4, pupil: 0.55 }, mouth: { style: "smile", size: 0.3 }, ears: { style: "none" }, antennae: [BALL, LIGHT] },
  cutie: {
    head: { shape: "square", size: 0.2, w: 1.08, h: 0.92, round: 0.45 }, eyes: { style: "two", size: 0.28, gap: 0.42, pupil: 0.55 }, mouth: { style: "smile", size: 0.26 },
    ears: { style: "round", size: 0.26 }, antennae: [{ at: 0, up: 0.92, lean: 0, len: 0.15, tipLen: 0.06, bend: 0, tip: "star", tipSize: 0.05 }],
  },
  chill: { head: { shape: "round", size: 0.2 }, eyes: { style: "dots", size: 0.22, gap: 0.4 }, mouth: { style: "smile", size: 0.3 }, ears: { style: "none" }, antennae: [] },
  speedy: {
    head: { shape: "oval", size: 0.19, w: 0.88, h: 1.15 }, eyes: { style: "visor", size: 0.3, gap: 0.32 }, mouth: { style: "line", size: 0.32, y: -0.66 }, ears: { style: "bolt", size: 0.32 },
    antennae: [{ at: -0.35, up: 1.05, lean: -0.2, len: 0.1, tipLen: 0.07, bend: 0, tip: "ball", tipSize: 0.035 }, { at: 0.35, up: 1.05, lean: 0.2, len: 0.1, tipLen: 0.07, bend: 0, tip: "light", tipSize: 0.04 }],
  },
  cyclops: { head: { shape: "round", size: 0.2 }, eyes: { style: "one", size: 0.52, pupil: 0.45, y: 0.04 }, mouth: { style: "o", size: 0.18 }, ears: { style: "point", size: 0.3 }, antennae: [LIGHT] },
};

/** A body: its build and its finish. `fit` is how much bigger or smaller its clothes are than the classic build's. */
const BODIES: Record<string, { spec: Spec; fit: number }> = {
  classic: { spec: {}, fit: 1 },
  smooth: { spec: { body: { round: 0.08 }, dots: { pattern: "none" } }, fit: 1 },
  slim: { spec: { body: { top: 0.115, bottom: 0.14, round: 0.045 }, limbs: { arm: 0.058, leg: 0.065 }, dots: { pattern: "grid", spacing: 0.06 } }, fit: 0.87 },
  chunky: { spec: { body: { top: 0.155, bottom: 0.195, round: 0.09 }, limbs: { arm: 0.075, leg: 0.085 }, dots: { pattern: "hex", spacing: 0.082, size: 0.018 } }, fit: 1.17 },
};

type Worn = Spec & { part: string };
/** One step's things: what it must have (core) and what makes it richer while there is room (more). */
interface Group { core: Worn[]; more?: Worn[] }

const TOPS: Record<string, (fit: number) => Group> = {
  none: () => ({ core: [] }),
  tee: (fit) => ({ core: [{ part: "x_tee", on: "body", scale: fit, paint: "#F1EBDD" }] }),
  hoodie: (fit) => ({ core: [{ part: "x_hoodie", on: "body", scale: fit, paint: "#2B2B2E" }], more: [{ part: "x_hood", on: "neck", back: true, scale: fit, paint: "#2B2B2E" }] }),
  jacket: (fit) => ({ core: [{ part: "x_jacket", on: "body", scale: fit, paint: "#3D5A80" }] }),
  sweater: (fit) => ({ core: [{ part: "x_sweater", on: "body", scale: fit, paint: "#C98F2E" }] }),
  kurta: (fit) => ({ core: [{ part: "x_kurta", on: "body", scale: fit, paint: "#F3EEE3" }] }),
};
const HATS: Record<string, Group> = {
  none: { core: [] },
  cap: { core: [{ part: "cap", on: "crown", y: 0.05, paint: "ink" }] },
  beanie: { core: [{ part: "beanie", on: "crown", y: 0.05, paint: "#C9513A" }] },
  bucket: { core: [{ part: "x_bucket", on: "crown", y: 0.045, paint: "#E3D5B5" }] },
  beret: { core: [{ part: "x_beret", on: "crown", y: 0.035, rot: -0.15, paint: "#2B2B2E" }] },
  headphones: { core: [{ part: "headphones", on: "head", paint: "ink" }] },
  crown: { core: [{ part: "crown", on: "crown", y: 0.03, paint: "#D4A93C" }] },
};
const SPECS: Record<string, (oneEye: boolean) => Group> = {
  none: () => ({ core: [] }),
  glasses: (oneEye) => ({ core: [{ part: oneEye ? "glasses" : "glasses2", on: "face", paint: "ink" }] }),
  shades: () => ({ core: [{ part: "shades", on: "face", paint: "ink" }] }),
  hearts: () => ({ core: [{ part: "x_hearts", on: "face", paint: "ink" }] }),
};
const EXTRAS: Record<string, (fit: number) => Group> = {
  none: () => ({ core: [] }),
  scarf: (fit) => ({ core: [{ part: "x_scarf", on: "neck", scale: fit, paint: "#B23A3A" }] }),
  chain: (fit) => ({ core: [{ part: "x_chain", on: "neck", scale: fit, paint: "#D4A93C" }] }),
  backpack: (fit) => ({ core: [{ part: "x_pack", on: "body", back: true, scale: fit, paint: "#D9A23B" }], more: [{ part: "x_straps", on: "body", scale: fit, paint: "#D9A23B" }] }),
  guitar: (fit) => ({ core: [{ part: "x_guitar", on: "body", back: true, scale: fit, paint: "#C77B3A" }], more: [{ part: "strap", on: "body", scale: fit * 0.85, paint: "#5A3B26" }] }),
  bowtie: (fit) => ({ core: [{ part: "bowtie", on: "neck", y: -0.01, scale: fit, paint: "ink" }] }),
};
/** A shoe sits over the foot the bot draws, a little bigger than it, so none of the foot shows. */
const SHOE_Y = -0.03, SHOE_SCALE = 1.3;
const SHOES: Record<string, Group> = {
  none: { core: [] },
  sneakers: { core: [{ part: "x_sneaker", on: "foot_l", y: SHOE_Y, scale: SHOE_SCALE, paint: "#F4F1EA" }, { part: "x_sneaker", on: "foot_r", y: SHOE_Y, scale: SHOE_SCALE, paint: "#F4F1EA" }] },
  hightops: { core: [{ part: "x_hightop", on: "foot_l", y: SHOE_Y, scale: SHOE_SCALE, paint: "#B5523B" }, { part: "x_hightop", on: "foot_r", y: SHOE_Y, scale: SHOE_SCALE, paint: "#B5523B" }] },
  boots: { core: [{ part: "x_boot", on: "foot_l", y: SHOE_Y, scale: SHOE_SCALE, paint: "#6B4A30" }, { part: "x_boot", on: "foot_r", y: SHOE_Y, scale: SHOE_SCALE, paint: "#6B4A30" }] },
};

/** The most parts a bot may wear: the apps refuse a look with more (botTiles/core.ts compileAvatar). */
export const WEAR_MAX = 6;

/** What it wears, in order: every step's core first, while there is room, then what makes them richer. And what did not fit. */
export function wornOf(raw: unknown): { wear: Worn[]; left: LookStep[] } {
  const l = cleanLook(raw);
  const fit = BODIES[l.body]!.fit;
  const oneEye = (FACES[l.face]!.eyes as { style: string }).style === "one";
  const groups: Array<[LookStep, Group]> = [
    ["top", TOPS[l.top]!(fit)], ["hat", HATS[l.hat]!], ["specs", SPECS[l.specs]!(oneEye)], ["shoes", SHOES[l.shoes]!], ["extra", EXTRAS[l.extra]!(fit)],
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

/** The catalog's character nearest this look, for a build that draws only those. Worn things say most about a bot, so they decide first. */
export function nearestAvatar(raw: unknown): string {
  const l = cleanLook(raw);
  if (l.hat === "headphones") return "dot";
  if (l.extra === "bowtie") return "dapper";
  if (l.hat === "crown" || l.specs === "shades" || l.specs === "hearts") return "nova";
  if (l.hat === "beanie" || l.specs === "glasses") return "sage";
  if (l.hat === "cap" || l.extra === "backpack") return "scout";
  if (l.face === "speedy") return "bolt";
  if (l.face === "cutie") return "pip";
  if (l.face === "chill") return "dot";
  return "blip";
}
