/**
 * A WALL BOT'S FACE, MADE FROM PARTS: ITS OWNER PUTS IT TOGETHER.
 *
 *   LOOK_PARTS          every choice there is, each with its options and their words: the maker's rows are drawn from this
 *   cleanLook(raw)      a look as it is kept: every part one of its options, anything else that part's first
 *   changeLook(l, c)    one or more parts changed, the rest as they were
 *   rolledLook(rand)    one from the dice ("Surprise me", and a bot whose owner has not made one yet)
 *   avatarOf(look)      the look as the apps draw it: a spec over Blip, in the looks catalog's own words (shared/bots/looks.json)
 *   nearestAvatar(look) for a build that cannot draw a spec of its own: the catalog's character closest to it
 *   poseOf(look) / moveOf(look)   its pose as an act, its signature move as a moment in the catalog
 *
 * A bot is a Blip: the same small figure as every bot in the app, so a Wall bot looks like it belongs here. What makes it
 * somebody is the mix — the head's shape, the eyes, the mouth, the ears, the antennae, what is on its head and its face, one
 * extra, and its colour. Nine parts with three to seven options each: tens of thousands of bots, none needing a new drawing.
 * Two more parts are not its face but how it carries itself: a POSE (how it stands on its own page) and a SIGNATURE MOVE (an
 * animation that is its own: it plays large on its page, and its small face does it now and then wherever it shows).
 *
 * Nothing here draws. The parts worn (cap, beanie, glasses…) are the catalog's, placed where the catalog's own characters wear
 * them (Scout's cap, Sage's beanie and glasses, Dapper's top hat and bow tie, Nova's shades and crown, Dot's headphones).
 */
import { PALETTE } from "../bots/types.js";
import type { Rand } from "./mind.js";

export const LOOK_PARTS = {
  colour: { label: "Colour", options: Object.fromEntries(PALETTE.map((c) => [c, c[0]!.toUpperCase() + c.slice(1)])) },
  head: { label: "Head", options: { round: "Round", square: "Square", oval: "Tall" } },
  eyes: { label: "Eyes", options: { one: "One big eye", two: "Two", dots: "Dots", visor: "Visor" } },
  mouth: { label: "Mouth", options: { none: "None", smile: "Smile", line: "Straight", o: "Surprised" } },
  ears: { label: "Ears", options: { none: "None", round: "Round", point: "Pointed", bolt: "Bolts" } },
  antennae: { label: "Antennae", options: { pair: "Two", one: "One", star: "A star", none: "None" } },
  hat: { label: "On its head", options: { none: "Nothing", cap: "Cap", beanie: "Beanie", tophat: "Top hat", crown: "Crown", partyhat: "Party hat", headphones: "Headphones" } },
  face: { label: "On its face", options: { none: "Nothing", glasses: "Glasses", glasses2: "Round glasses", shades: "Shades" } },
  extra: { label: "And", options: { none: "Nothing", bowtie: "Bow tie", satchel: "Satchel" } },
  // How it carries itself (POSES), and the one thing it does that is its own (MOVES): both below.
  pose: { label: "Pose", options: { stand: "Standing", wave: "Waving", think: "Thinking", read: "Reading", survey: "Looking around", listen: "Listening" } },
  move: { label: "Signature move", options: { hum: "Hums", dance: "Dances", celebrate: "Celebrates", juggle: "Juggles", laugh: "Laughs", cheer: "Cheers", highfive: "High five", shrug: "Shrugs", facepalm: "Facepalm", dizzy: "Dizzy", nap: "Naps" } },
} as const satisfies Record<string, { label: string; options: Record<string, string> }>;

export type LookPart = keyof typeof LOOK_PARTS;
export const LOOK_KEYS = Object.keys(LOOK_PARTS) as LookPart[];
export type Look = { [K in LookPart]: string };

const optionsOf = (k: LookPart): string[] => Object.keys(LOOK_PARTS[k].options);

export function cleanLook(raw: unknown): Look {
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return Object.fromEntries(LOOK_KEYS.map((k) => [k, typeof r[k] === "string" && optionsOf(k).includes(r[k] as string) ? r[k] : optionsOf(k)[0]])) as Look;
}

/** The look with these parts changed; a part or an option there is none of changes nothing. */
export function changeLook(look: Look, change: unknown): Look {
  const c = change && typeof change === "object" ? (change as Record<string, unknown>) : {};
  const out = { ...cleanLook(look) };
  for (const k of LOOK_KEYS) if (typeof c[k] === "string" && optionsOf(k).includes(c[k] as string)) out[k] = c[k] as string;
  return out;
}

export function rolledLook(rand: Rand): Look {
  const pick = (k: LookPart): string => { const o = optionsOf(k); return o[Math.min(o.length - 1, Math.floor(rand() * o.length))]!; };
  const look = Object.fromEntries(LOOK_KEYS.map((k) => [k, pick(k)])) as Look;
  // Dressed, but not in everything at once: about half go bare-headed, and most wear nothing on the face.
  if (rand() < 0.45) look.hat = "none";
  if (rand() < 0.6) look.face = "none";
  if (rand() < 0.7) look.extra = "none";
  return look;
}

// ===================================================================== how it stands, and its move

/** A pose is one of the acts the bots already have (shared/types/sdui.ts BuddyAct): how it holds itself on its own page. */
const POSES: Record<string, string> = { stand: "stand", wave: "wave", think: "think", read: "read", survey: "survey", listen: "listen" };
/** A move is a moment in the looks catalog (shared/bots/looks.json): only ones that are no built-in bot's own. */
const MOVES: Record<string, string> = {
  hum: "l.hum", dance: "dance", celebrate: "celebrate", juggle: "juggle", laugh: "react.laugh", cheer: "react.cheer", highfive: "highfive",
  shrug: "shrug", facepalm: "facepalm", dizzy: "dizzy", nap: "sleep",
};
/** Its pose, as an act a BotBuddy holds. */
export const poseOf = (raw: unknown): string => POSES[cleanLook(raw).pose] ?? "stand";
/** Its signature move, as a moment's id: played large on its own page, and now and then by its small face wherever it shows. */
export const moveOf = (raw: unknown): string => MOVES[cleanLook(raw).move] ?? "l.hum";
/** The parts that are its face (what avatarOf draws); the rest are how it behaves. */
export const FACE_KEYS = (Object.keys(LOOK_PARTS) as LookPart[]).filter((k) => k !== "pose" && k !== "move");

// ===================================================================== as the apps draw it

type Spec = Record<string, unknown>;
const LIGHT = { at: 0.42, up: 0.9, lean: 0.32, len: 0.12, tipLen: 0.09, bend: 0.95, tip: "light", tipSize: 0.048 };
const BALL = { at: -0.4, up: 0.9, lean: -0.14, len: 0.12, tipLen: 0.09, bend: 0, tip: "ball", tipSize: 0.04 };
const HEAD: Record<string, Spec> = {
  round: { shape: "round", size: 0.2 },
  square: { shape: "square", size: 0.2, w: 1.08, h: 0.92, round: 0.45 },
  oval: { shape: "oval", size: 0.19, w: 0.88, h: 1.15 },
};
const EYES: Record<string, Spec> = {
  one: { style: "one", size: 0.46, pupil: 0.5, y: 0.02 },
  two: { style: "two", size: 0.27, gap: 0.4, pupil: 0.55 },
  dots: { style: "dots", size: 0.22, gap: 0.4 },
  visor: { style: "visor", size: 0.3, gap: 0.32 },
};
const MOUTH: Record<string, Spec> = {
  none: { style: "none" }, smile: { style: "smile", size: 0.28 }, line: { style: "line", size: 0.3 }, o: { style: "o", size: 0.2 },
};
const EARS: Record<string, Spec> = {
  none: { style: "none" }, round: { style: "round", size: 0.26 }, point: { style: "point", size: 0.3 }, bolt: { style: "bolt", size: 0.32 },
};
const ANTENNAE: Record<string, Spec[]> = {
  pair: [BALL, LIGHT],
  one: [LIGHT],
  star: [{ at: 0, up: 0.92, lean: 0, len: 0.15, tipLen: 0.06, bend: 0, tip: "star", tipSize: 0.05 }],
  none: [],
};
const HAT: Record<string, Spec[]> = {
  none: [],
  cap: [{ part: "cap", on: "crown", y: 0.05, paint: "ink" }],
  beanie: [{ part: "beanie", on: "crown", y: 0.05, paint: "ink" }],
  tophat: [{ part: "tophat", on: "crown", x: -0.03, y: 0.04, rot: -0.12, paint: "ink" }],
  crown: [{ part: "crown", on: "crown", y: 0.03, paint: "#8F6A1F" }],
  partyhat: [{ part: "partyhat", on: "crown", y: 0.03, scale: 1.3, rot: -0.15, paint: "ink" }],
  headphones: [{ part: "headphones", on: "head", paint: "ink" }],
};
const FACE: Record<string, Spec[]> = {
  none: [], glasses: [{ part: "glasses", on: "face", paint: "ink" }], glasses2: [{ part: "glasses2", on: "face", paint: "ink" }], shades: [{ part: "shades", on: "face", paint: "ink" }],
};
const EXTRA: Record<string, Spec[]> = {
  none: [],
  bowtie: [{ part: "bowtie", on: "neck", y: -0.01, paint: "ink" }],
  satchel: [{ part: "satchel", on: "body", back: true, paint: "#7A6440" }, { part: "strap", on: "body", paint: "#7A6440" }],
};

/** The look as a spec over Blip (shared/types/sdui.ts BotAvatarRef). */
export function avatarOf(raw: unknown): Record<string, unknown> {
  const l = cleanLook(raw);
  // Headphones sit where antennae and ears would: with them on, the head is left clear (as Dot's is).
  const phones = l.hat === "headphones";
  return {
    extends: "blip",
    head: HEAD[l.head], eyes: EYES[l.eyes], mouth: MOUTH[l.mouth],
    ears: phones ? EARS.none : EARS[l.ears],
    antennae: phones || l.hat === "tophat" || l.hat === "partyhat" ? [] : ANTENNAE[l.antennae],
    wear: [...HAT[l.hat]!, ...FACE[l.face]!, ...EXTRA[l.extra]!],
  };
}

/** The catalog's character nearest this look, for a build that draws only those. Worn things say most about a bot, so they decide first. */
export function nearestAvatar(raw: unknown): string {
  const l = cleanLook(raw);
  if (l.hat === "headphones") return "dot";
  if (l.hat === "tophat" || l.extra === "bowtie") return "dapper";
  if (l.hat === "crown" || l.face === "shades") return "nova";
  if (l.hat === "beanie" || l.face === "glasses" || l.face === "glasses2") return "sage";
  if (l.hat === "cap" || l.extra === "satchel") return "scout";
  if (l.eyes === "visor" || l.ears === "bolt") return "bolt";
  if (l.head === "square" || l.antennae === "star") return "pip";
  if (l.eyes === "dots") return "dot";
  return "blip";
}
