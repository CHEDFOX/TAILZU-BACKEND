/**
 * WHAT IS MADE IN THE TALK: videos, songs, a picture brought to life, and any of them changed (docs/talk-door.md section 3c). The model that
 * read the message says which (bots/act.ts make_media, or the bot calling that tool); here is what each ask holds, what is missing from it,
 * and what in the talk it is about.
 *
 *   missing(ask)               the one thing worth asking before it is made: a video's shape, or what it is about at all. Anything smaller is
 *                              chosen for them. One question, drawn as one card of taps
 *   shapeTapped(q, said)       that card tapped
 *   makeTarget(files, before)  the thing a change is about: a file sent with the words, else the last thing made or sent in this sitting
 *   readRef(mark)              a turn's mark for something being made
 *   readMake(words)            a new song or video read off the words, for when no model can be asked
 */
import type { ChatTurn, TurnFile } from "./chat.js";

export type MediaKind = "image" | "video" | "sound";

/** The thing the words are about. `near`: sent with these words, or the newest thing in the talk. */
export interface MakeTarget { from: "picture" | "film" | "upload" | "edit"; id: string; kind: MediaKind; sent: boolean; near: boolean }

export type MakeAsk =
  | { do: "song"; words: string; lyrics?: string; instrumental: boolean; seconds?: number }
  | { do: "film"; words: string; seconds?: number; aspect?: string }
  | { do: "move"; words: string; seconds?: number }
  | { do: "change"; words: string }
  | { do: "undo"; to: "last" | "first" };

const MAKE = String.raw`(?:make|create|generate|produce|design)`;
const SONG_THING = String.raw`(?:song|jingle|lullaby|anthem|rap|tune|melody|instrumental|soundtrack|beat|music\s+track|theme\s+(?:song|music|tune)|music)`;
const FILM_THING = String.raw`(?:video|film|movie|reel|clip|short\s+film|trailer|teaser|commercial|video\s+ad|animation)`;
const BANAO = String.raw`(?:bana(?:o|do|de|na|ke|iye|dijiye)?|banwa(?:o|do)?)`;
/** Up to a few words between the verb and the thing: "a 10 second vertical". */
const FEW = String.raw`(?:\s+[^\s.?!]+){0,5}?\s+`;

const SONG = [
  new RegExp(String.raw`\b(?:${MAKE}|compose|sing)\b${FEW}${SONG_THING}\b`, "i"),
  new RegExp(String.raw`\b(?:${SONG_THING}|gaana|gana)\b(?:\s+\S+){0,2}?\s+${BANAO}\b`, "i"),
];
const FILM = [
  new RegExp(String.raw`\b(?:${MAKE}|film|shoot|animate)\b${FEW}${FILM_THING}s?\b`, "i"),
  new RegExp(String.raw`\b${FILM_THING}\b(?:\s+\S+){0,2}?\s+${BANAO}\b`, "i"),
];
/** The same words about something that is not a thing to make. */
const NOT_SONG = /\bplaylist\b|\bsongs\b|\bmusic\s+(?:app|player|video)\b|\bon\s+(?:spotify|youtube|gaana|saavn)\b/i;
const NOT_FILM = /\b(?:video|film|movie)\s+(?:call|meeting|conference|chat|night|list|tickets?|plan|script|ideas?)\b|\b(?:watch|find|download|book|send|share|upload|post|see)\b[^.?!]{0,20}\b(?:video|film|movie|reel|clip)s?\b/i;
/** A question or a how-to, not an ask to make. "Can you…" is an ask. */
const QUESTION = /^\s*(?:how|what|what's|why|when|where|which|who|is|are|does|do|did|was|should|tell\s+me|explain)\b|\bhow\s+(?:do|to|can|should|would)\s+(?:i|we|you|one)\b|\b(?:in|with|using)\s+(?:canva|photoshop|figma|capcut|premiere|imovie|after\s+effects|garageband|suno|veo|sora)\b/i;

/** A video's or a song's length, where they said one. */
export function secondsIn(words: string): number | undefined {
  const m = /\b(\d{1,3})\s*-?\s*(s|secs?|seconds?|min|mins|minutes?)\b/i.exec(words);
  if (m) return Math.round(Number(m[1]) * (/^m/i.test(m[2]!) ? 60 : 1)) || undefined;
  if (/\bhalf\s+a\s+minute\b/i.test(words)) return 30;
  return /\b(?:a|one)\s*-?\s*minute\b/i.test(words) ? 60 : undefined;
}

/** A video's shape, where they said one or said where it goes. */
export function shapeIn(words: string): string | undefined {
  const said = /\b(9:16|16:9|1:1|4:5|3:4|4:3|21:9)\b/.exec(words)?.[1];
  if (said) return said;
  if (/\b(?:vertical|reels?|story|stories|shorts|tiktok|status|portrait)\b/i.test(words)) return "9:16";
  if (/\bsquare\b/i.test(words)) return "1:1";
  return /\b(?:wide|widescreen|landscape|horizontal|youtube|cinema(?:tic)?|tv)\b/i.test(words) ? "16:9" : undefined;
}

/** A new video or song asked for in so many words. Only when no model can be asked (bots/act.ts ruleAct): a change needs one anyway. */
export function readMake(words: string): MakeAsk | null {
  const all = String(words ?? "").trim();
  const w = all.replace(/\s+/g, " ");
  if (w.length < 3 || all.length > 2000 || QUESTION.test(w)) return null;
  const seconds = secondsIn(w), long = seconds ? { seconds } : {};
  if (FILM.some((r) => r.test(w))) {
    const aspect = shapeIn(w);
    return NOT_FILM.test(w) ? null : { do: "film", words: all, ...long, ...(aspect ? { aspect } : {}) };
  }
  if (!SONG.some((r) => r.test(w)) || NOT_SONG.test(w)) return null;
  // Written under the ask, on lines of their own: the words to sing.
  const [first = "", ...rest] = all.split("\n"), lyrics = rest.join("\n").trim();
  return { do: "song", words: first.trim(), ...(lyrics ? { lyrics } : {}), instrumental: /\b(?:instrumental|no\s+(?:vocals?|singing|words|lyrics)|without\s+(?:vocals?|singing|words|lyrics)|beat)\b/i.test(first), ...long };
}

// ------------------------------------------------------------------------------------------------------------------ what is missing

export type Missing = "about" | "shape";
/** The shapes a video is asked about, as they are tapped, typed or said. */
export const SHAPE_CHOICES: ReadonlyArray<{ label: string; hint: string; aspect: string }> = [
  { label: "Vertical", hint: "Reels, status", aspect: "9:16" }, { label: "Wide", hint: "YouTube, TV", aspect: "16:9" }, { label: "Square", hint: "Feed", aspect: "1:1" },
];
/** Everything in an ask that is not what it is about. */
const EMPTY_WORDS = new RegExp(String.raw`\b(?:${MAKE}|${SONG_THING}|${FILM_THING}s?|${BANAO}|film|shoot|compose|sing|gaana|gana|can|could|would|will|you|please|pls|hey|hi|xobe?|i|me|us|my|a|an|the|some|one|ek|new|nice|good|cool|short|quick|long|small|little|for|of|in|with|it|to|just|now|vertical|wide|widescreen|square|landscape|portrait|instrumental|seconds?|secs?|s|minutes?|mins?|half|do|de|karo)\b|[\d:.,!?'"-]+`, "gi");

/** The one thing worth asking before this is made, or null when it can be made as it is. */
export function missing(ask: MakeAsk): Missing | null {
  if (ask.do !== "film" && ask.do !== "song") return null;
  if (!(ask.do === "song" && ask.lyrics) && ask.words.replace(EMPTY_WORDS, "").replace(/\s+/g, "").length < 2) return "about";
  return ask.do === "film" && !ask.aspect ? "shape" : null;
}

/** The shape question answered by its own card: the label tapped, put with what they asked first. Anything typed is the model's to read. */
export function shapeTapped(q: { ask: Missing; words: string }, said: string): MakeAsk | null {
  const w = said.trim().toLowerCase(), aspect = q.ask === "shape" ? SHAPE_CHOICES.find((c) => c.label.toLowerCase() === w)?.aspect : undefined;
  if (!aspect) return null;
  const seconds = secondsIn(q.words);
  return { do: "film", words: q.words, ...(seconds ? { seconds } : {}), aspect };
}

// ------------------------------------------------------------------------------------------------------------------ what is in the talk

const kindOf = (mime: string): MediaKind | null => (/^image\/(?!svg)/.test(mime) ? "image" : mime.startsWith("video/") ? "video" : mime.startsWith("audio/") ? "sound" : null);

/**
 * A turn's mark for something made or changed: "edit:<kind>:<id>:<version>", "film:<id>", "ask:<what is missing>:<what they asked>", or a
 * thing in 3D: "idea:<picture id>" while it is its picture, "scene:<id>" once it is being built (chat.ts TurnDid.make).
 */
export const MAKE_REF = /^(?:edit:(image|video|sound):([A-Za-z0-9-]{1,64}):(\d{1,4})|film:([A-Za-z0-9_-]{1,64})|ask:(about|shape):([\s\S]{2,2000})|(idea|scene):([A-Za-z0-9_-]{1,64}))$/;
export type MakeRef = { edit: string; kind: MediaKind; n: number } | { film: string } | { ask: Missing; words: string } | { idea: string } | { scene: string };
export function readRef(v: unknown): MakeRef | null {
  const m = typeof v === "string" ? MAKE_REF.exec(v) : null;
  return !m ? null : m[7] ? (m[7] === "idea" ? { idea: m[8]! } : { scene: m[8]! }) : m[5] ? { ask: m[5] as Missing, words: m[6]! } : m[4] ? { film: m[4] } : { edit: m[2]!, kind: m[1] as MediaKind, n: Number(m[3]) };
}

/** What the words are about: a file sent with them, else the newest thing made or sent in the turns given (oldest first). */
export function makeTarget(files: readonly TurnFile[], before: readonly ChatTurn[]): MakeTarget | null {
  const media = files.flatMap((f) => { const kind = kindOf(f.mime); return kind ? [{ id: f.id, kind }] : []; });
  // A video or a recording is what is worked on; the pictures sent with it are for it.
  const own = media.find((f) => f.kind !== "image") ?? media[0];
  if (own) return { from: "upload", ...own, sent: true, near: true };
  const newest = [...before].reverse();
  for (const [i, t] of newest.entries()) {
    // The last answer, or the message it answered.
    const near = i < 2;
    if (t.role === "bot") {
      const r = readRef(t.did?.make);
      if (r && "ask" in r) continue;
      // A thing in 3D is changed on its own card (POST /v1/botsapp/talk/make); while it is still its picture, that is a picture like any other.
      if (r && "scene" in r) return null;
      if (r && "idea" in r) return { from: "picture", id: r.idea, kind: "image", sent: false, near };
      if (r) return "film" in r ? { from: "film", id: r.film, kind: "video", sent: false, near } : { from: "edit", id: r.edit, kind: r.kind, sent: false, near };
      if (t.images?.length) return { from: "picture", id: t.images[0]!.id, kind: "image", sent: false, near };
    } else {
      const f = (t.files ?? []).flatMap((x) => { const kind = kindOf(x.mime); return kind ? [{ id: x.id, kind }] : []; })[0];
      if (f) return { from: "upload", ...f, sent: false, near };
    }
  }
  return null;
}
