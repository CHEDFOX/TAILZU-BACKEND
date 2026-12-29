/**
 * THE DIRECTOR: from what the person asked for to a bible and a shot list a crew could shoot. One model call (the strong tier) writes it;
 * the code then makes it safe to spend money on (`normalize`), because a model's script is a draft, not a contract:
 *
 *   - every field in range and of a kind the rest of the engine knows (sizes, angles, moves, links), names and keys made unique
 *   - every shot's people and place are ones the bible has; lines only from people in the shot
 *   - the first shot is a cut; a shot can only carry on from the one before in the same place
 *   - the shots' seconds brought to the length asked for, each between 2 and 15
 *   - a shot whose lines and voice-over cannot be said in its seconds is given the seconds (up to 15), and the person is told
 *
 * `lint` adds what a director would say about the cut (no establishing shot, the same size three times running) as notes, without
 * changing anything. `revise` takes a note in plain words, for the whole film or for one shot; for one shot only that shot may change,
 * whatever the model sends back, so a note about shot 4 never costs a new take of shot 2.
 *
 * The model is reached through a port (`Think`) the service fills with the gateway (code/brain/gateway.ts callModel), so all of this is
 * tested without a model.
 */
import type { RoleId } from "../principles/roles.js";
import { laneBrief } from "./producer.js";
import { depthFor, tellMaker, thinkerFor, understand, type AskFn, type Treatment } from "./treatment/index.js";
import { holdPaise } from "./treatment/hold.js";
import { ANGLES, LINKS, MOVES, SHOT_SIZES, type Angle, type Aspect, type Bible, type FilmLike, type Lane, type Character, type Line, type Link, type Move, type Place, type Script, type ShotCard, type ShotSize } from "./types.js";

/** One model call. The service turns it into callModel with json: true. */
export type Think = (o: {
  purpose: string;
  tier: "strong" | "cheap" | "code" | "vision";
  /** How hard it thinks, instead of the tier's own level. */
  reasoning?: "none" | "low" | "medium" | "high";
  /** Who the model is for this call (principles/roles.ts). The door composes it; no caller writes a system prompt. */
  role: RoleId;
  user: string | ({ type: "text"; text: string } | { type: "image_url"; image_url: { url: string } } | { type: "input_audio"; input_audio: { data: string; format: "mp3" | "wav" } })[];
  maxTokens: number;
  capPaise: number;
}) => Promise<{ json: unknown; text: string; usd?: number }>;

export const MAX_SHOTS = 30;
/** What a change may spend on answering: the whole film again, plus the room a thinking model needs before it writes any of it. */
const REVISE_TOKENS = 20_000;
export const MAX_PEOPLE = 6;
export const MAX_PLACES = 6;
/** How many words a second can carry, said aloud at an easy pace. */
export const WORDS_PER_SECOND = 2.6;

export interface DirectAsk {
  idea: string;
  length: number;
  aspect: Aspect;
  /** The language to write in when the idea does not say (the person's own). */
  language: string;
  /** The person's cast: characters they made before and want to use again. */
  cast?: Character[];
  /** The person's places, kept across films so a world holds together from one to the next. */
  places?: Place[];
  /** What kind of thing this is (producer.ts): a clip, a short, a film. */
  lane?: Lane;
  /** Whether the crew reads the draft through before it is used (`prep`). On unless a caller turns it off. */
  prep?: boolean;
  /** How the request was read before anything was written (`readRequest`). Absent: the director works from the request alone, as it always did. */
  treatment?: Treatment | null;
  /** The film this one belongs with (cinema/recipes). Its look and its music are kept in code too, whatever comes back. */
  like?: FilmLike | null;
}

export class DirectorError extends Error {
  readonly status = 502;
  readonly code = "director_failed";
  constructor(message: string) {
    super(message);
    this.name = "DirectorError";
  }
}

/** Writes the film. One more try when the first answer is not a usable script. */
export async function direct(think: Think, a: DirectAsk): Promise<{ script: Script; notes: string[] }> {
  const user = [
    `Request: <<<${a.idea.slice(0, 4000)}>>>`,
    `Length: about ${a.length} seconds. Frame: ${a.aspect}. Language unless the request says otherwise: ${a.language}.`,
    a.lane ? laneBrief(a.lane) : "",
    a.cast?.length ? `People the person already has and wants kept exactly as they are (use their keys): ${JSON.stringify(a.cast.map((c) => ({ key: c.key, name: c.name, look: c.look, wardrobe: c.wardrobe, voice: c.voice })))}` : "",
    a.places?.length ? `Places the person already has, which must stay the same place (use their keys): ${JSON.stringify(a.places.map((x) => ({ key: x.key, name: x.name, look: x.look })))}` : "",
    a.like ? tellLike(a.like) : "",
    tellMaker(a.treatment),
  ].filter(Boolean).join("\n");
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = await think({ purpose: "cinema.direct", tier: "strong", role: "cinema_direct", user: attempt ? `${user}\n\nYour last answer was not usable JSON in the required shape. Answer again with JSON only.` : user, maxTokens: 8000, capPaise: 3000 });
    try {
      let out = normalize(r.json ?? r.text, { length: a.length, language: a.language });
      keepCast(out.script.bible, a.cast ?? []);
      keepPlaces(out.script.bible, a.places ?? []);
      if (a.prep !== false) {
        const read = await prep(think, out.script, { length: a.length, lane: a.lane ?? "film", treatment: a.treatment }).catch(() => null);
        if (read) {
          keepCast(read.script.bible, a.cast ?? []);
          keepPlaces(read.script.bible, a.places ?? []);
          out = read;
        }
      }
      if (a.like) keepLook(out.script.bible, a.like.bible);
      return { script: out.script, notes: [...out.notes, ...lint(out.script)] };
    } catch {
      /* one more try */
    }
  }
  throw new DirectorError("The director could not write this film. Try saying it another way.");
}

/**
 * THE PREP MEETING. A director's first draft is a draft: the lens does not suit the size, the light comes from the left in one shot of
 * the stall and the right in the next, the wardrobe is "a kurta" in the bible and "a blue shirt" in shot 4, a shot asks for three actions in
 * four seconds. On a real production the heads of department catch that at the read-through, before a day is shot. Here it is one more
 * call (the strong tier, the `cinema_prep` role): the cinematographer, the production designer, the script supervisor, the editor and the
 * sound designer read the draft and rewrite only the fields that would go wrong - and the parts that already cost the person's attention
 * are protected in code, not only asked for:
 *
 *   - the same shots, in the same order, with the same people in the same places, their lines and voice-over word for word
 *   - the same people and places in the bible, under the same keys and names (only how they are described may be sharpened)
 *   - the length the director brought the film to
 *
 * Anything else comes back from the same `normalize` every draft goes through. An answer that breaks the rules above, or no answer at
 * all, leaves the director's draft as it was: the read-through can only improve a film, never stop one.
 */
export async function prep(think: Think, script: Script, o: { length: number; lane: Lane; treatment?: Treatment | null }): Promise<{ script: Script; notes: string[] } | null> {
  const told = tellMaker(o.treatment);
  const user = `${laneBrief(o.lane)}\n${told ? `${told}\n` : ""}The director's draft: ${JSON.stringify(script)}`;
  const r = await think({ purpose: "cinema.prep", tier: "strong", role: "cinema_prep", user, maxTokens: REVISE_TOKENS, capPaise: 3000 });
  let read: { script: Script; notes: string[] };
  try {
    read = normalize(r.json ?? r.text, { length: o.length, language: script.bible.language, keepLength: true });
  } catch {
    return null;
  }
  return merge(script, read);
}

/** The crew's read of the draft, held to what it may change (see `prep`). Null when it changed what it may not. */
export function merge(draft: Script, read: { script: Script; notes: string[] }): { script: Script; notes: string[] } | null {
  const a = draft.shots;
  const b = read.script.shots;
  if (a.length !== b.length) return null;
  for (let i = 0; i < a.length; i++) {
    if (a[i]!.place !== b[i]!.place || a[i]!.cast.join(",") !== b[i]!.cast.join(",")) return null;
  }
  const byKey = <T extends { key: string }>(list: T[], k: string): T | undefined => list.find((x) => x.key === k);
  const bible: Bible = {
    ...read.script.bible,
    title: draft.bible.title,
    language: draft.bible.language,
    style: draft.bible.style,
    lookRef: draft.bible.lookRef,
    characters: draft.bible.characters.map((c) => {
      const n = byKey(read.script.bible.characters, c.key);
      return { ...c, look: n?.look || c.look, wardrobe: n?.wardrobe || c.wardrobe, voice: n?.voice || c.voice };
    }),
    places: draft.bible.places.map((p) => {
      const n = byKey(read.script.bible.places, p.key);
      return { ...p, look: n?.look || p.look };
    }),
  };
  const shots: ShotCard[] = b.map((c, i) => {
    const was = a[i]!;
    return { ...c, n: was.n, cast: was.cast, place: was.place, lines: was.lines, vo: was.vo, pin: was.pin };
  });
  return { script: { bible, shots }, notes: read.notes };
}

/** Revises the film from a note. `n`: only that shot may change. */
export async function revise(think: Think, script: Script, note: string, o: { length: number; n?: number; treatment?: Treatment | null }): Promise<{ script: Script; notes: string[] }> {
  // The film's purpose goes with the change so a note about one thing does not lose what the film is for; the craft page is left out, the film is already written.
  const told = tellMaker(o.treatment, { page: false });
  const user = `${told ? `${told}\n\n` : ""}Current film: ${JSON.stringify(script)}\n\nNote${o.n ? ` about shot ${o.n}` : ""}: <<<${note.slice(0, 2000)}>>>`;
  // A change has to come back as the WHOLE film again, so its answer is as long as the film is - and a thinking model spends from the
  // same budget before it writes a word (a run of this measured 4,137 of 8,000 on reasoning alone, leaving a successful answer with 4%
  // to spare). Too little room and the JSON is cut off mid-shot, which the person sees as "the director could not make that change" on
  // a note that was perfectly clear. So: room to think, and the same second try the first draft has always had.
  let out: { script: Script; notes: string[] } | null = null;
  for (let attempt = 0; attempt < 2 && !out; attempt++) {
    const r = await think({
      purpose: "cinema.revise", tier: "strong", role: "cinema_revise", maxTokens: REVISE_TOKENS, capPaise: 3000,
      user: attempt ? `${user}\n\nYour last answer was not usable JSON in the required shape - most likely it was cut off. Answer again with JSON only, the complete film, and nothing else.` : user,
    });
    try {
      out = normalize(r.json ?? r.text, { length: o.length, language: script.bible.language, keepLength: true });
    } catch {
      out = null;
    }
  }
  if (!out) throw new DirectorError("The director could not make that change. Try saying it another way.");
  keepRefs(out.script.bible, script.bible);
  if (!o.n) return { script: out.script, notes: [...out.notes, ...lint(out.script)] };
  const changed = out.script.shots.find((s) => s.n === o.n);
  if (!changed) return { script, notes: [] };
  const ok = (k: string, list: { key: string }[]) => list.some((x) => x.key === k);
  const shot: ShotCard = {
    ...changed,
    n: o.n,
    pin: script.shots.find((s) => s.n === o.n)?.pin ?? null,
    cast: changed.cast.filter((k) => ok(k, script.bible.characters)),
    place: ok(changed.place, script.bible.places) ? changed.place : script.shots.find((s) => s.n === o.n)?.place ?? changed.place,
  };
  shot.lines = shot.lines.filter((l) => shot.cast.includes(l.who));
  return { script: { bible: script.bible, shots: script.shots.map((s) => (s.n === o.n ? shot : s)) }, notes: out.notes.filter((x) => x.startsWith(`Shot ${o.n}`)) };
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// Making a model's answer safe to spend money on.

const str = (v: unknown, max: number, fallback = ""): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : fallback);
const oneOf = <T extends string>(v: unknown, list: readonly T[], fallback: T): T => (typeof v === "string" && (list as readonly string[]).includes(v.trim().toLowerCase()) ? (v.trim().toLowerCase() as T) : fallback);
const num = (v: unknown, lo: number, hi: number, fallback: number): number => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number.parseFloat(v) : Number.NaN;
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
};
const slug = (v: unknown, fallback: string): string => {
  const s = (typeof v === "string" ? v : "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30);
  return s || fallback;
};

function asObject(raw: unknown): Record<string, unknown> | null {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) return raw as Record<string, unknown>;
  if (typeof raw === "string") {
    const m = /\{[\s\S]*\}/.exec(raw);
    if (!m) return null;
    try {
      return asObject(JSON.parse(m[0]));
    } catch {
      return null;
    }
  }
  return null;
}

function unique(keys: string[], k: string): string {
  let out = k;
  for (let i = 2; keys.includes(out); i++) out = `${k}-${i}`;
  keys.push(out);
  return out;
}

export function normalize(raw: unknown, o: { length: number; language: string; keepLength?: boolean }): { script: Script; notes: string[] } {
  const r = asObject(raw);
  if (!r) throw new Error("not an object");
  const b = asObject(r.bible) ?? {};
  const look = asObject(b.look) ?? {};
  const notes: string[] = [];

  const ckeys: string[] = [];
  const characters: Character[] = (Array.isArray(b.characters) ? b.characters : []).slice(0, MAX_PEOPLE).flatMap((x, i) => {
    const c = asObject(x);
    if (!c) return [];
    const name = str(c.name, 40) || `Person ${i + 1}`;
    return [{ key: unique(ckeys, slug(c.key ?? name, `person-${i + 1}`)), name, look: str(c.look, 600), wardrobe: str(c.wardrobe, 400), voice: str(c.voice, 160), ref: null }];
  });
  const pkeys: string[] = [];
  const places: Place[] = (Array.isArray(b.places) ? b.places : []).slice(0, MAX_PLACES).flatMap((x, i) => {
    const p = asObject(x);
    if (!p) return [];
    const name = str(p.name, 60) || `Place ${i + 1}`;
    return [{ key: unique(pkeys, slug(p.key ?? name, `place-${i + 1}`)), name, look: str(p.look, 600), ref: null }];
  });
  const rawShots = (Array.isArray(r.shots) ? r.shots : []).map(asObject).filter((x): x is Record<string, unknown> => !!x).slice(0, MAX_SHOTS);
  if (!rawShots.length) throw new Error("no shots");
  if (!places.length) places.push({ key: "place", name: "the place", look: str(rawShots[0]!.frame, 600), ref: null });

  const keyOf = (v: unknown, list: { key: string; name: string }[]): string | null => {
    if (typeof v !== "string") return null;
    const k = slug(v, "");
    return list.find((x) => x.key === k)?.key ?? list.find((x) => slug(x.name, "") === k)?.key ?? null;
  };

  const bible: Bible = {
    title: str(b.title, 80) || "Untitled",
    logline: str(b.logline, 240),
    genre: str(b.genre, 40),
    tone: str(b.tone, 80),
    style: oneOf(b.style, ["live", "animated"] as const, "live"),
    language: /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(str(b.language, 20)) ? str(b.language, 20) : o.language,
    look: {
      palette: str(look.palette, 200), light: str(look.light, 240), lens: str(look.lens, 160), stock: str(look.stock, 160) || "digital cinema camera",
      grade: str(look.grade, 200), texture: str(look.texture, 160),
    },
    characters,
    places,
    music: str(b.music, 160) || null,
    lookRef: null,
  };

  let shots: ShotCard[] = rawShots.map((s, i): ShotCard => {
    const cast = [...new Set((Array.isArray(s.cast) ? s.cast : []).map((k) => keyOf(k, characters)).filter((k): k is string => !!k))].slice(0, 4);
    const lines: Line[] = (Array.isArray(s.lines) ? s.lines : []).flatMap((x) => {
      const l = asObject(x);
      const who = l ? keyOf(l.who, characters) : null;
      const text = l ? str(l.text, 240) : "";
      return who && text && cast.includes(who) ? [{ who, text }] : [];
    }).slice(0, 4);
    return {
      n: i + 1,
      beat: str(s.beat, 160),
      intent: str(s.intent, 240),
      size: oneOf<ShotSize>(s.size, SHOT_SIZES, "medium"),
      cover: SHOT_SIZES.includes(String(s.cover) as ShotSize) && String(s.cover) !== String(s.size) ? (String(s.cover) as ShotSize) : null,
      angle: oneOf<Angle>(s.angle, ANGLES, "eye"),
      move: oneOf<Move>(s.move, MOVES, "static"),
      lens: Math.round(num(s.lens, 12, 200, 35)),
      cast,
      place: keyOf(s.place, places) ?? places[0]!.key,
      action: str(s.action, 600) || str(s.beat, 160),
      performance: cast.length ? str(s.performance, 500) : "",
      camera: cameraMove(s.camera),
      frame: str(s.frame, 600) || str(s.action, 600),
      composition: str(s.composition, 400),
      atmosphere: str(s.atmosphere, 300),
      end: str(s.end, 300),
      light: str(s.light, 400),
      seconds: Math.round(num(s.seconds, 2, 15, 5)),
      lines,
      vo: str(s.vo, 400) || null,
      sound: str(s.sound, 300),
      link: oneOf<Link>(s.link, LINKS, "cut"),
      motion: Math.round(num(s.motion, 0, 3, 1)) as 0 | 1 | 2 | 3,
      physics: s.physics === true,
      crowd: s.crowd === true,
      text: str(s.text, 40) || null,
      pin: null,
    };
  });

  shots = shots.map((s, i) => (s.link === "continue" && (i === 0 || shots[i - 1]!.place !== s.place) ? { ...s, link: "cut" } : i === 0 && s.link !== "cut" ? { ...s, link: "cut" } : s));
  if (!o.keepLength) shots = fitLength(shots, o.length);
  shots = shots.map((s) => {
    const words = [...s.lines.map((l) => l.text), s.vo ?? ""].join(" ").split(/\s+/).filter(Boolean).length;
    const need = Math.ceil(words / WORDS_PER_SECOND + 0.5);
    if (need <= s.seconds) return s;
    if (need > 15) notes.push(`Shot ${s.n}: its words are too long to say in 15 seconds; shorten them.`);
    else notes.push(`Shot ${s.n}: given ${need} seconds so its words can be said.`);
    return { ...s, seconds: Math.min(15, need) };
  });
  dropPhantoms(bible, shots);
  return { script: { bible, shots }, notes };
}

/** Brings the shots' seconds to about the length asked for, each kept between 2 and 15. */
export function fitLength(shots: ShotCard[], length: number): ShotCard[] {
  const total = shots.reduce((n, s) => n + s.seconds, 0);
  if (!total || Math.abs(total - length) / length <= 0.15) return shots;
  const k = length / total;
  return shots.map((s) => ({ ...s, seconds: Math.max(2, Math.min(15, Math.round(s.seconds * k))) }));
}

/** A director's notes on the cut. Nothing is changed. */
export function lint(script: Script): string[] {
  const out: string[] = [];
  const s = script.shots;
  if (s.length >= 3 && !s.slice(0, 2).some((x) => x.size === "wide" || x.size === "extreme-wide")) out.push("No establishing shot: the film opens close, before we know where we are.");
  for (let i = 2; i < s.length; i++) {
    if (s[i]!.size === s[i - 1]!.size && s[i]!.size === s[i - 2]!.size) out.push(`Shots ${s[i - 2]!.n} to ${s[i]!.n} are all ${s[i]!.size}: the cut may feel flat.`);
  }
  return out;
}

/**
 * The camera's move, and only that. A director asked for "the ONE move in detail" sometimes writes the frame's shape there instead
 * ("9:16 vertical" on every shot of a film), which is the one field a video model needs most and the one place the move is described.
 * A value that says nothing but the shape is dropped, so the move falls back to the `move` word rather than telling the model the
 * aspect ratio it already knows.
 */
const SHAPE_WORD = /^(\d{1,2}[:x]\d{1,2}|vertical|horizontal|portrait|landscape|widescreen|square|format|frame|aspect|ratio|crop|mode)$/i;
export function cameraMove(v: unknown): string {
  const said = str(v, 400);
  const words = said.toLowerCase().replace(/[(),./|-]+/g, " ").replace(/(\d)\s*[:x]\s*(\d)/g, "$1:$2").split(/\s+/).filter(Boolean);
  return words.length > 0 && words.every((w) => SHAPE_WORD.test(w)) ? "" : said;
}

/** People from the person's cast keep their own looks and sheets, whatever the model wrote. */
function keepCast(bible: Bible, cast: readonly Character[]): void {
  for (const c of bible.characters) {
    const mine = cast.find((x) => x.key === c.key);
    if (mine) Object.assign(c, { name: mine.name, look: mine.look, wardrobe: mine.wardrobe, voice: mine.voice || c.voice, ref: mine.ref });
  }
}

/** Places the person already has keep their own look and sheet, so the stall in this film is the stall in the last one. */
function keepPlaces(bible: Bible, places: readonly Place[]): void {
  for (const p of bible.places) {
    const mine = places.find((x) => x.key === p.key);
    if (mine) Object.assign(p, { name: mine.name, look: mine.look, ref: mine.ref });
  }
}

/** What the director is told of the film this one belongs with. */
function tellLike(l: FilmLike): string {
  const { style, genre, tone, look, music } = l.bible;
  return `It belongs with a film they made before, and is made the same way: ${JSON.stringify({ style, genre, tone, look, music })}${l.rhythm.length ? `\nThat film's shots, for the rhythm: ${l.rhythm.join("; ")}` : ""}`;
}

/** The look of the film this one belongs with, with its look frame. Its music too, unless this one was written with none. */
function keepLook(bible: Bible, like: Bible): void {
  Object.assign(bible, { style: like.style, look: { ...like.look }, lookRef: like.lookRef, music: bible.music ? like.music ?? bible.music : null });
}

/**
 * A character nobody ever sees is not a character. A director writing a film with narration sometimes adds the narrator to the cast with
 * no look and no wardrobe; they would then sit in the person's own cast list for ever as a person with no face. Narration is "vo".
 */
function dropPhantoms(bible: Bible, shots: readonly ShotCard[]): void {
  const seen = new Set(shots.flatMap((s) => s.cast));
  bible.characters = bible.characters.filter((c) => seen.has(c.key) || (c.look.trim().length > 0 && c.wardrobe.trim().length > 0));
}

/** A revised bible keeps the sheets of the people and places whose looks did not change, and the look frame while the look stays. */
function keepRefs(next: Bible, before: Bible): void {
  if (JSON.stringify(next.look) === JSON.stringify(before.look) && next.style === before.style) next.lookRef = before.lookRef;
  for (const c of next.characters) {
    const was = before.characters.find((x) => x.key === c.key);
    if (was && was.look === c.look && was.wardrobe === c.wardrobe) c.ref = was.ref;
  }
  for (const p of next.places) {
    const was = before.places.find((x) => x.key === p.key);
    if (was && was.look === p.look) p.ref = was.ref;
  }
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// Understanding the request before the director writes (treatment/understand.ts).


/** What a film's request is, said to the treatment as short settled lines (a clip is one moment, not a story). */
export interface ReadAsk {
  idea: string;
  length: number;
  aspect: Aspect;
  language: string;
  lane: Lane;
  tier: "draft" | "standard" | "premium";
  /** The person's own cast and places, by name. */
  cast: readonly Character[];
  places: readonly Place[];
  /** CINEMA_TREATMENT. */
  mode: "off" | "auto" | "deep";
}

/** The model call the treatment makes, through this engine's own `Think`, and what it cost. */
export function askThrough(think: Think, tally: { usd: number }, roomPaise?: number): AskFn {
  return async (o) => {
    if (roomPaise !== undefined && roomPaise < holdPaise(o)) return null;   // a day that cannot hold its worst case is not asked
    // The cap is the call's own worst case (treatment/hold.ts): a hand-set cap under it would have the gateway refuse the call.
    const r = await think({ purpose: o.purpose, tier: o.tier, reasoning: o.reasoning, role: o.role, user: o.user, maxTokens: o.maxTokens, capPaise: holdPaise(o) });
    tally.usd += r.usd ?? 0;
    return r.json ?? r.text;
  };
}

/** How deep a film's request is read: none for a draft or with the setting off. */
export function readDepth(a: ReadAsk) {
  return depthFor({ kind: "film", tier: a.tier, lane: a.lane, chars: a.idea.length, refs: a.cast.length, mode: a.mode });
}

/** The treatment for a film, or null: no depth, no answer, a refused call or a call that threw all leave the film to be written as it always was. */
export async function readRequest(ask: AskFn, a: ReadAsk): Promise<Treatment | null> {
  const depth = readDepth(a);
  if (depth === "none") return null;
  return understand(ask, {
    kind: "film",
    depth,
    thinker: thinkerFor({ kind: "film", tier: a.tier, lane: a.lane }),
    request: a.idea,
    given: [`About ${a.length} seconds`, `Frame ${a.aspect}`, `Language unless the request says otherwise: ${a.language}`, laneBrief(a.lane).replace(/^FORMAT: /, "")],
    own: [...a.cast.map((c) => c.name), ...a.places.map((p) => p.name)],
  }).catch(() => null);
}
