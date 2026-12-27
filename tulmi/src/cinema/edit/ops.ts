/**
 * EVERY EDIT THERE IS, and what each needs (pure). An edit is a small flat object, the same whether a button made it or the reader of the
 * person's words did (ask.ts), and nothing reaches ffmpeg or a model that did not come through `readOp`: names from the lists here,
 * numbers held to their range, times inside the file, files that are really attached.
 *
 *   how  "tool"    arithmetic on the pixels or the sound: free, exact, always there
 *        "model"   made by a model: costs, needs the person's AI consent
 *        "studio"  needs the music studio (studio.ts), a server of the owner's own; refused in plain words when there is none
 */
import type { EditKind } from "./types.js";

export interface Box { x: number; y: number; w: number; h: number }
/** A point of the picture, as fractions of it from its top left. */
export type Point = readonly [x: number, y: number];
export type Place = "top" | "middle" | "bottom" | "left" | "right" | "top-left" | "top-right" | "bottom-left" | "bottom-right";

export interface EditOp {
  do: OpName;
  /** The stretch it is for, in seconds of the file as it is when this edit runs. Absent: the whole of it. */
  from?: number;
  to?: number;
  /** The part of the picture it is for, as fractions of it. Absent: the whole of it. */
  area?: Box;
  /** The same part as a finger drew round it, inside `area`. Absent: all of the box. */
  shape?: Point[];
  /** Where the middle of what is put on the picture goes, when it was put there by hand; else `at`. */
  spot?: { x: number; y: number };
  text?: string;
  lyrics?: string;
  /** How much, in the edit's own unit (see OPS). */
  amount?: number;
  /** One of the edit's own choices (OPS pick). */
  pick?: string;
  at?: Place;
  color?: string;
  /** Which attached file, counted from 1. */
  file?: number;
  brightness?: number;
  contrast?: number;
  saturation?: number;
  warmth?: number;
  sharpness?: number;
  blur?: number;
}

export const LOOKS = ["black-white", "vintage", "warm", "cool", "cinematic", "vivid", "fade", "noir", "dreamy", "grain"] as const;
export const SHAPES = ["1:1", "4:5", "5:4", "3:4", "4:3", "2:3", "3:2", "9:16", "16:9", "21:9"] as const;
/** What a change changes, when that is not simply what is said: it decides what must stay (made.ts KEEPS). */
export const CHANGES = ["angle", "light", "place", "camera"] as const;
export const TONES = ["bass", "treble", "warm", "bright", "phone", "radio", "underwater"] as const;
export const SPACES = ["echo", "room", "hall"] as const;
export const TRACKS = ["vocals", "backing_vocals", "drums", "bass", "guitar", "keyboard", "percussion", "strings", "synth", "fx", "brass", "woodwinds"] as const;
const PLACES: readonly Place[] = ["top", "middle", "bottom", "left", "right", "top-left", "top-right", "bottom-left", "bottom-right"];

interface Spec {
  on: readonly EditKind[];
  how: "tool" | "model" | "studio";
  /** The person's words for it, in the past tense. */
  did: string;
  needs?: readonly (keyof EditOp)[];
  /** One of these is enough. */
  either?: readonly (keyof EditOp)[];
  pick?: readonly string[];
  amount?: readonly [min: number, max: number, usual: number];
  /** Whether a stretch of time makes sense for it. */
  time?: boolean;
  /** Told to the reader of the person's words (ask.ts), after its name. */
  tell: string;
}

const SEEN: readonly EditKind[] = ["image", "video"];
const HEARD: readonly EditKind[] = ["video", "sound"];

export const OPS = {
  // The picture's own pixels.
  adjust: { on: SEEN, how: "tool", did: "Adjusted", time: true, either: ["brightness", "contrast", "saturation", "warmth", "sharpness", "blur"], tell: "brightness, contrast, saturation, warmth, sharpness from -1 to 1 (0 is as it is; 0.15 to 0.3 is a visible, tasteful change), blur 0 to 1; on a video, from/to for only a part of it" },
  look: { on: SEEN, how: "tool", did: "Changed the look", time: true, needs: ["pick"], pick: LOOKS, tell: `pick: ${LOOKS.filter((l) => l !== "noir").join(", ")}; on a video, from/to for only a part of it` },
  crop: { on: SEEN, how: "tool", did: "Cropped", either: ["pick", "area"], pick: SHAPES, tell: `pick: a shape (${SHAPES.join(", ")}), or area: the box to keep; at: the side to keep (${PLACES.join(", ")})` },
  rotate: { on: SEEN, how: "tool", did: "Turned", amount: [-180, 180, 90], tell: "amount: degrees clockwise" },
  flip: { on: SEEN, how: "tool", did: "Flipped", time: true, needs: ["pick"], pick: ["across", "over"], tell: "pick: across (mirror left and right) or over (upside down); on a video, from/to for only a part of it" },
  text: { on: SEEN, how: "tool", did: "Added words", needs: ["text"], time: true, amount: [0.02, 0.3, 0.07], tell: "text drawn on it; at: where; amount: letter height as a share of the picture's shorter side; color: #rrggbb; from/to on a video" },
  place: { on: SEEN, how: "tool", did: "Placed a picture on it", needs: ["file"], time: true, amount: [0.03, 1, 0.25], tell: "file: an attached picture (a logo, a sticker) laid on top; at: where; amount: its width as a share of the picture" },
  // The picture made again.
  change: { on: SEEN, how: "model", did: "Changed", needs: ["text"], pick: CHANGES, time: true, tell: "text: what should be different, one clear instruction that names what stays the same; use it for adding, replacing, recolouring, relighting, retouching, a new background or a new style. area when only one part of a picture changes. On a video give from/to when only a stretch changes. pick, only for these: angle (seen from another side, closer or wider), light (only the light changes), place (everything round the people or the thing changes), camera (on a video, the camera now moves)" },
  erase: { on: SEEN, how: "model", did: "Took something out", either: ["text", "area"], time: true, tell: "text: what to remove; area on a picture when you can see where it is" },
  expand: { on: ["image"], how: "model", did: "Extended the picture", needs: ["pick"], pick: SHAPES, tell: "the scene continued past its edges into a wider or taller shape; pick: the shape, as for crop; text: what should be there, if they said" },
  cutout: { on: ["image"], how: "model", did: "Removed the background", tell: "the background taken away, in whatever language they say it: the subject alone on a transparent background; text: which subject, if there are several" },
  enlarge: { on: SEEN, how: "model", did: "Enlarged", amount: [1.5, 4, 2], tell: "amount: how many times bigger; \"bigger\" and \"2x\" are this, unless they want more of the scene" },
  // Time.
  trim: { on: HEARD, how: "tool", did: "Trimmed", either: ["from", "to"], time: true, tell: "keep only from..to; \"only the part with...\" is this and nothing more" },
  remove: { on: HEARD, how: "tool", did: "Cut a part out", needs: ["from", "to"], time: true, tell: "cut from..to out and close the gap" },
  move: { on: HEARD, how: "tool", did: "Moved a part", needs: ["from", "to", "amount"], amount: [0, 36_000, 0], time: true, tell: "from..to taken out and put back in at another moment; amount: the second of the file as it is now that it goes in front of (0: the start; its length: the end)" },
  repeat: { on: HEARD, how: "tool", did: "Repeated a part", needs: ["from", "to"], time: true, tell: "from..to heard or seen twice, one straight after the other" },
  speed: { on: HEARD, how: "tool", did: "Changed the speed", time: true, needs: ["amount"], amount: [0.25, 4, 1], tell: "amount: 2 is twice as fast; voices keep their pitch; from/to for only a part of it" },
  reverse: { on: HEARD, how: "tool", did: "Reversed", time: true, tell: "backwards; from/to for only a part of it" },
  fade: { on: HEARD, how: "tool", did: "Faded", needs: ["pick"], pick: ["in", "out", "both"], amount: [0.2, 15, 1.5], tell: "pick: in, out, both; amount: seconds" },
  join: { on: HEARD, how: "tool", did: "Joined a file", needs: ["file"], pick: ["after", "before"], tell: "file: an attached file of the same kind put after (or before) this one" },
  extend: { on: HEARD, how: "model", did: "Made it longer", amount: [2, 120, 5], tell: "amount: how many seconds to add at the end; text: what happens or how the music goes on" },
  // The sound.
  volume: { on: HEARD, how: "tool", did: "Changed the volume", needs: ["amount"], amount: [0, 4, 1], time: true, tell: "amount: 0 silent, 0.5 half, 1 as it is, 2 twice; from/to for a stretch; \"louder\" or \"quieter\" is only this, for one part of a song too" },
  loud: { on: HEARD, how: "tool", did: "Evened out the loudness", tell: "even, broadcast-level loudness" },
  clean: { on: HEARD, how: "tool", did: "Cleaned the sound", time: true, tell: "hiss, hum and background noise lowered; from/to for only a part of it" },
  tone: { on: HEARD, how: "tool", did: "Changed the tone", time: true, needs: ["pick"], pick: TONES, tell: `pick: ${TONES.join(", ")}; from/to for only a part of it` },
  space: { on: HEARD, how: "tool", did: "Added space", time: true, needs: ["pick"], pick: SPACES, amount: [0.1, 1, 0.5], tell: "pick: echo, room, hall; amount: how much; from/to for only a part of it" },
  pitch: { on: HEARD, how: "tool", did: "Changed the pitch", time: true, needs: ["amount"], amount: [-12, 12, 0], tell: "amount: semitones up or down, same speed; from/to for only a part of it" },
  music: { on: HEARD, how: "model", did: "Added music", either: ["text", "file"], time: true, amount: [0.05, 1.5, 0.35], tell: "instrumental music laid under it: text describes it, or file is an attached recording; amount: its volume" },
  voice: { on: HEARD, how: "model", did: "Added a voice", needs: ["text"], time: true, amount: [0.2, 2, 1], tell: "text: the exact words spoken over it, from when; pick: woman or man", pick: ["woman", "man"] },
  effect: { on: HEARD, how: "model", did: "Added a sound", needs: ["text"], time: true, amount: [0.05, 2, 0.8], tell: "text: one sound effect or ambience, from when" },
  stems: { on: HEARD, how: "model", did: "Separated the sound", needs: ["pick"], pick: ["voice", "music"], tell: "pick: voice keeps only the singing or speech; music keeps everything but the voice (karaoke)" },
  // A song made again, in part or whole.
  song: { on: ["sound"], how: "studio", did: "Changed the song", either: ["text", "lyrics"], tell: "a change inside a song, the rest of it kept (several changes to it are one of these that says them all): an instrument taken out or swapped, the chorus bigger, another singer, new words in one part, a new intro; text: that one change, naming the section it is in; lyrics: the exact new words, if words change" },
  section: { on: ["sound"], how: "studio", did: "Made a part again", needs: ["from", "to"], either: ["text", "lyrics"], time: true, tell: "a stretch of a song made again in place, the rest untouched: text: how it should sound; lyrics: the words sung there" },
  cover: { on: ["sound"], how: "studio", did: "Made a new version", needs: ["text"], amount: [0.1, 1, 0.6], tell: "the same tune in another style, voice or language: text: the style, and the language it is sung in when that changes; lyrics: only for new words or another language: every line put into that language, in its own script, with people's names kept (never the old lines as they were); amount: 1 stays close to the original, 0.2 takes only its feel" },
  layer: { on: ["sound"], how: "studio", did: "Added a part", needs: ["pick"], pick: TRACKS, tell: `one instrument or voice added that plays along: pick: ${TRACKS.join(", ")}; text: how it should play` },
  band: { on: ["sound"], how: "studio", did: "Added a band", tell: "drums, bass and harmony added around a bare voice or instrument; text: the style" },
} as const satisfies Record<string, Spec>;

export type OpName = keyof typeof OPS;
export const specOf = (name: OpName): Spec => OPS[name];
export const isOp = (v: unknown): v is OpName => typeof v === "string" && Object.hasOwn(OPS, v);
export const opsFor = (kind: EditKind): OpName[] => (Object.keys(OPS) as OpName[]).filter((k) => specOf(k).on.includes(kind));

/** Whether an edit is made by a model on this kind of file with what it was given (music from an attached file is only a mix). */
export function needsAi(op: EditOp, kind: EditKind): boolean {
  if (op.do === "enlarge") return kind === "video";
  if (op.do === "music") return !op.file;
  return specOf(op.do).how !== "tool";
}
/** Whether it changes a song from the inside (songs.ts or the music studio): the song edits, and a longer song (a longer video is a take of its own). */
export const needsStudio = (op: EditOp, kind: EditKind): boolean => specOf(op.do).how === "studio" || (op.do === "extend" && kind === "sound");

const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
/** A moment in the file: seconds, or as people write it ("1:05", "0:07.5"). */
const moment = (v: unknown): number | null => {
  const m = typeof v === "string" ? /^\s*(\d{1,3}):(\d{1,2}(?:\.\d+)?)\s*$/.exec(v) : null;
  return m ? Number(m[1]) * 60 + Number(m[2]) : num(v);
};
/** The edits that can be kept to one part of what is seen. */
export const ON_AN_AREA: ReadonlySet<string> = new Set(["change", "erase", "crop", "adjust", "look"]);
/** The edits that change where things are in the picture, so that nothing made before them lines up with it any more. */
export const MOVES_PICTURE: ReadonlySet<string> = new Set(["crop", "rotate", "flip", "expand", "enlarge"]);
const clamp = (n: number, a: number, b: number): number => Math.min(b, Math.max(a, n));
const r3 = (n: number): number => Math.round(n * 1000) / 1000;
const said = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/\r/g, "").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ").trim().slice(0, max) : "");

/** What an edit says about itself that is never which choice it made. */
const NOT_A_CHOICE = new Set(["do", "pick", "text", "lyrics", "at", "color", "area", "section", "name"]);

/** Where on the picture, however it is written: "bottom right", "right-bottom", "centre", "top center". */
export function readPlace(v: unknown): Place | null {
  if (typeof v !== "string") return null;
  const w = v.toLowerCase().split(/[\s_-]+/);
  const up = w.includes("top") || w.includes("upper") ? "top" : w.includes("bottom") || w.includes("lower") ? "bottom" : "";
  const side = w.includes("left") ? "left" : w.includes("right") ? "right" : "";
  if (up || side) return [up, side].filter(Boolean).join("-") as Place;
  return w.some((x) => x === "middle" || x === "center" || x === "centre") ? "middle" : null;
}

const HALVES: Readonly<Record<string, Box>> = {
  left: { x: 0, y: 0, w: 0.5, h: 1 }, right: { x: 0.5, y: 0, w: 0.5, h: 1 }, top: { x: 0, y: 0, w: 1, h: 0.5 }, bottom: { x: 0, y: 0.5, w: 1, h: 0.5 },
  middle: { x: 0.2, y: 0.2, w: 0.6, h: 0.6 },
  "top-left": { x: 0, y: 0, w: 0.5, h: 0.5 }, "top-right": { x: 0.5, y: 0, w: 0.5, h: 0.5 }, "bottom-left": { x: 0, y: 0.5, w: 0.5, h: 0.5 }, "bottom-right": { x: 0.5, y: 0.5, w: 0.5, h: 0.5 },
};

/** A part of the picture: its name ("left", "top-right") or a box in fractions. Null when it is not one, or is nearly all of it. */
export function readArea(v: unknown): Box | null {
  if (typeof v === "string") { const k = readPlace(v) ?? ""; return Object.hasOwn(HALVES, k) ? HALVES[k]! : null; }
  if (!v || typeof v !== "object") return null;
  const b = v as Record<string, unknown>;
  const x = num(b.x), y = num(b.y), w = num(b.w), h = num(b.h);
  if (x === null || y === null || w === null || h === null || w <= 0 || h <= 0) return null;
  const x0 = clamp(x, 0, 0.98), y0 = clamp(y, 0, 0.98);
  const box = { x: r3(x0), y: r3(y0), w: r3(clamp(w, 0.02, 1 - x0)), h: r3(clamp(h, 0.02, 1 - y0)) };
  return box.w * box.h > 0.95 ? null : box;
}

/** The most points a drawn part is kept in. */
export const MAX_POINTS = 80;
/** A part drawn with a finger, held inside the picture; null when it is not a shape with an inside. */
export function readShape(v: unknown): Point[] | null {
  if (!Array.isArray(v) || v.length < 3) return null;
  const step = Math.max(1, v.length / MAX_POINTS);
  const out: Point[] = [];
  for (let i = 0; i < v.length; i += step) {
    const p = v[Math.floor(i)] as unknown;
    const x = Array.isArray(p) ? num(p[0]) : null, y = Array.isArray(p) ? num(p[1]) : null;
    if (x === null || y === null) return null;
    out.push([r3(clamp(x, 0, 1)), r3(clamp(y, 0, 1))]);
  }
  const twice = out.reduce((s, [x, y], i) => { const [a, b] = out[(i + 1) % out.length]!; return s + x * b - a * y; }, 0);
  return Math.abs(twice) / 2 > 0.0002 ? out : null;
}
/** The box round a shape. */
export function boxOf(shape: readonly Point[]): Box {
  const xs = shape.map((p) => p[0]), ys = shape.map((p) => p[1]);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x: r3(x), y: r3(y), w: r3(Math.max(0.01, Math.max(...xs) - x)), h: r3(Math.max(0.01, Math.max(...ys) - y)) };
}

export const NO_INSIDE = "Changing a song from the inside isn't set up here yet. I can still cut it, fade it, and change its volume, speed and tone.";

export interface OpContext { kind: EditKind; seconds: number; files: number; /** Songs can be changed from the inside here. */ studio: boolean; /** And by saying any change at all, which only the song model takes. */ song?: boolean }

/** Other names an edit is sometimes given, and the edit that is. */
const MEANT: Readonly<Record<string, Record<string, unknown>>> = {
  mute: { do: "volume", amount: 0 }, silence: { do: "volume", amount: 0 }, mirror: { do: "flip", pick: "across" }, cut: { do: "remove" }, resize: { do: "enlarge" },
};

/** One edit, held to shape; or why it cannot be done, in words for the person. */
export function readOp(raw: unknown, c: OpContext): { op: EditOp } | { why: string } {
  const given = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const meant = typeof given.do === "string" && Object.hasOwn(MEANT, given.do) ? MEANT[given.do] : null;
  const r = meant ? { ...given, ...meant } : given;
  if (!isOp(r.do)) return { why: "That isn't an edit I know." };
  const spec = specOf(r.do);
  const what = c.kind === "image" ? "a picture" : c.kind === "video" ? "a video" : "a sound";
  if (!spec.on.includes(c.kind)) return { why: `That edit isn't for ${what}.` };
  const op: EditOp = { do: r.do };
  if (needsStudio(op, c.kind) && !c.studio) return { why: NO_INSIDE };
  if (op.do === "song" && !c.song) return { why: NO_INSIDE };

  if (spec.time && c.kind !== "image") {
    // A moment given as where it goes ("at": 3) is when it starts.
    const from = moment(r.from) ?? (r.to === undefined ? moment(r.at) : null), to = moment(r.to);
    if (from !== null) op.from = r3(clamp(from, 0, c.seconds));
    if (to !== null) op.to = r3(clamp(to, 0, c.seconds));
    if (op.from !== undefined || op.to !== undefined) {
      const a = op.from ?? 0, b = op.to ?? c.seconds;
      if (b - a < 0.1) return { why: `Those times don't fit: it is ${clockOf(c.seconds)} long.` };
      if (op.do === "remove" && b - a > c.seconds - 0.2) return { why: "That would cut all of it out." };
    }
  }
  const shape = op.do !== "crop" && ON_AN_AREA.has(op.do) ? readShape(r.shape) : null;
  const area = shape ? boxOf(shape) : readArea(r.area);
  if (area && ON_AN_AREA.has(op.do)) op.area = area;
  if (shape) op.shape = shape;
  if (op.do === "text" || op.do === "place") {
    const s = (r.spot && typeof r.spot === "object" ? r.spot : {}) as Record<string, unknown>, x = num(s.x), y = num(s.y);
    if (x !== null && y !== null) op.spot = { x: r3(clamp(x, 0, 1)), y: r3(clamp(y, 0, 1)) };
  }
  const text = said(r.text, op.do === "voice" ? 1500 : 600);
  if (text) op.text = text;
  const lyrics = said(r.lyrics, 4000);
  if (lyrics && spec.how === "studio") op.lyrics = lyrics;
  if (spec.pick) {
    // Under its own name, or under the one that suits the edit ("shape", "ratio", "look"): a choice of this edit's is that choice.
    const p = [r.pick, ...Object.entries(r).filter(([k]) => !NOT_A_CHOICE.has(k)).map(([, v]) => v)]
      .map((v) => (typeof v === "string" ? v.trim().toLowerCase().replace(/\s+(?:and|&)\s+/g, " ").replace(/[\s_-]+/g, op.do === "layer" ? "_" : "-") : ""))
      .find((v) => spec.pick!.includes(v));
    if (p) op.pick = p;
  }
  if (spec.amount) {
    const n = num(r.amount);
    if (n !== null) op.amount = r3(clamp(n, spec.amount[0], spec.amount[1]));
    else if (!(spec.needs ?? []).includes("amount")) op.amount = spec.amount[2];
  }
  const place = readPlace(r.at);
  if (place) op.at = place;
  if (typeof r.color === "string" && /^#[0-9a-f]{6}$/i.test(r.color)) op.color = r.color.toLowerCase();
  const file = num(r.file);
  if (file !== null && Number.isInteger(file) && file >= 1 && file <= c.files) op.file = file;
  if (op.do === "adjust") {
    for (const k of ["brightness", "contrast", "saturation", "warmth", "sharpness", "blur"] as const) {
      const n = num(r[k]);
      if (n !== null && n !== 0) op[k] = r3(clamp(n, k === "blur" ? 0 : -1, 1));
    }
  }
  const missing = (spec.needs ?? []).find((k) => op[k] === undefined);
  if (missing) return { why: WANTS[missing] ?? "Something is missing for that edit." };
  if (spec.either && !spec.either.some((k) => op[k] !== undefined)) return { why: WANTS[spec.either[0]!] ?? "Something is missing for that edit." };
  if (op.do === "move" && op.amount! > op.from! - 0.05 && op.amount! < op.to! + 0.05) return { why: "It is there already." };
  if (op.do === "speed" && op.amount === 1) return { why: "That is the speed it already has." };
  if (op.do === "pitch" && op.amount === 0) return { why: "That is the pitch it already has." };
  if (op.do === "rotate" && op.amount === 0) return { why: "Say how far to turn it." };
  return { op };
}

const WANTS: Partial<Record<keyof EditOp, string>> = {
  text: "Say what you'd like in a few words.", file: "Attach the file to use first.", from: "Say from which second to which.", to: "Say from which second to which.",
  pick: "Say which kind you'd like.", amount: "Say how much.", brightness: "Say what to adjust.",
};

/** The stretch an edit is for, when that is not all of a file this long. */
export function partOf(op: EditOp, seconds: number): { from: number; to: number } | null {
  const from = op.from ?? 0, to = Math.min(op.to ?? seconds, seconds);
  return (from > 0.05 || to < seconds - 0.05) && to > from ? { from, to } : null;
}

export const clockOf = (s: number): string => {
  const t = Math.max(0, Math.round(s * 10) / 10);
  const m = Math.floor(t / 60);
  const x = Math.round((t - m * 60) * 10) / 10;
  return `${m}:${x < 10 ? "0" : ""}${x}`;
};

/** What was done, in a few words, for the list of versions. */
export function tellOp(op: EditOp): string {
  const s = specOf(op.do);
  const when = op.from !== undefined || op.to !== undefined ? ` ${clockOf(op.from ?? 0)}${op.to !== undefined ? ` to ${clockOf(op.to)}` : " on"}` : "";
  const word = (x: string | undefined): string => (x ?? "").replace(/_/g, " ").replace(/^black-white$/, "black and white");
  const quote = (x: string | undefined): string => (x ? `: ${x.length > 60 ? `${x.slice(0, 57).trimEnd()}...` : x}` : "");
  const there = op.area && op.do !== "crop" ? " in one part" : "";
  // The first sentence says what; what comes after it is for the model.
  const what = op.text?.split(/(?<=[.!?])\s/)[0]?.replace(/\.$/, "");
  switch (op.do) {
    case "adjust": {
      const k = (["brightness", "contrast", "saturation", "warmth", "sharpness", "blur"] as const).filter((x) => op[x]);
      const up = k.length === 1 && op[k[0]!]! > 0;
      const one = { brightness: up ? "Brighter" : "Darker", contrast: up ? "More contrast" : "Less contrast", saturation: up ? "More colour" : "Less colour", warmth: up ? "Warmer" : "Cooler", sharpness: up ? "Sharper" : "Softer", blur: "Blurred" };
      return `${k.length === 1 ? one[k[0]!] : "Light and colour"}${there}${when}`;
    }
    case "change": return `${op.pick ? { angle: "New angle", light: "New light", place: "New place", camera: "Camera" }[op.pick] ?? s.did : s.did}${there}${when}${quote(what)}`;
    case "crop": return op.pick ? `Cropped to ${op.pick}` : "Cropped";
    case "expand": return `Extended to ${op.pick}`;
    case "look": return `${word(op.pick).replace(/^./, (c) => c.toUpperCase())} look${there}${when}`;
    case "speed": return `${op.amount}x speed${when}`;
    case "pitch": return `Pitch ${op.amount! > 0 ? "+" : ""}${op.amount}${when}`;
    case "enlarge": return `Enlarged ${op.amount}x`;
    case "stems": return op.pick === "voice" ? "Kept only the voice" : "Took the voice out";
    case "layer": return `Added ${word(op.pick)}`;
    case "move": return `Moved ${clockOf(op.from!)} to ${clockOf(op.to!)}${op.amount! <= 0.05 ? " to the start" : ""}`;
    case "volume": return `${op.amount === 0 ? "Silenced" : "Changed the volume"}${when}`;
    case "tone": return `Tone: ${word(op.pick)}${when}`;
    case "space": return `Added ${op.pick === "echo" ? "an echo" : `a ${op.pick}`}${when}`;
    case "extend": return `Made ${op.amount} seconds longer`;
    case "erase": case "text": case "voice": case "effect": case "music": case "cover": case "section": case "band": return `${s.did}${when}${quote(op.text)}`;
    default: return `${s.did}${when}`;
  }
}
