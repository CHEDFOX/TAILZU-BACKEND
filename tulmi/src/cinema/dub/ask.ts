/**
 * THE TWO PEOPLE IN THE DUBBING CREW WHO ARE MODELS (principles/roles.ts):
 *
 *   adapt   the dialogue adapter (dub_adapt, strong tier): the whole script at once, so a joke set up in line 3 still lands in line 9 and a
 *           person keeps the same voice throughout, written for each line's time at the new language's pace. ON lines (the mouth is
 *           seen) are written to the original's length and, where the language lets it, to open and close on a similar mouth (a lip
 *           sound where there was one). Each line comes back with a few words of direction for the voice actor. The same call, told
 *           which lines ran long, rewrites just those shorter (`tighten`).
 *   listen  the dubbing director (dub_listen, vision tier: a model that hears): each original line, as it was said, for how it was said -
 *           the emotion and how strong, the delivery, any laugh or sigh in it. That is what the voice actor is directed with, so a line
 *           shouted in the original is shouted in the dub, and a whisper whispered; the adapter is told too, so the words carry it.
 *   spot    the spotter (dub_spot, vision tier): a frame from each shot, and which shots show a person speaking with their mouth clear
 *           enough to read. Those are the shots worth lip-syncing; every line in the others is OFF and is adapted freely.
 *
 * Both answers are held to shape here: a line the adapter dropped keeps its original words rather than going silent, and a shot the
 * spotter did not answer for is OFF (the cheaper mistake: the line is still dubbed, only not re-synced).
 */
import type { Think } from "../plan.js";
import { budgetOf, roomOf } from "./script.js";
import type { Feel, Line, Shot, Speaker } from "./types.js";
import { LANGUAGES } from "./types.js";

const ADAPT_CAP_PAISE = 300;
const SPOT_CAP_PAISE = 60;
const SPOT_BATCH = 12;
const LISTEN_BATCH = 10;
const LISTEN_CAP_PAISE = 40;

const fence = (s: string): string => s.replace(/<\/?data>/gi, "").replace(/\s+/g, " ").trim();

/** What the adapter is shown: the languages, who speaks, and every line with its time, its budget and whether it is seen. */
export function adaptUser(o: { lines: readonly Line[]; speakers: readonly Speaker[]; from: string; to: string; total: number; only?: ReadonlySet<number>; over?: ReadonlyMap<number, number> }): string {
  const name = (c: string): string => LANGUAGES[c]?.name ?? (c || "the original language");
  const rows = o.lines.map((l, i) => {
    const b = budgetOf(l, roomOf(o.lines, i, o.total), o.to);
    const who = o.speakers.find((s) => s.id === l.speaker)?.label ?? l.speaker;
    const wanted = !o.only || o.only.has(l.n);
    const over = o.over?.get(l.n);
    return {
      n: l.n, who, seconds: Number((l.end - l.start).toFixed(2)), on: l.on, chars: b.chars, max: b.max,
      text: fence(l.text),
      ...(l.feel?.emotion ? { feel: fence(`${l.feel.emotion} ${l.feel.intensity}/5${l.feel.delivery ? `, ${l.feel.delivery}` : ""}`).slice(0, 80) } : {}),
      ...(o.only && !wanted ? { done: fence(l.dub ?? "") } : {}),
      ...(over ? { ran_long_by_seconds: over, last_try: fence(l.dub ?? "") } : {}),
    };
  });
  const head = [
    `Dub from ${name(o.from)} into ${name(o.to)}.`,
    o.only ? `TIGHTEN: rewrite only lines ${[...o.only].join(", ")}; each ran long when recorded (ran_long_by_seconds). Keep the meaning, cut words, stay at or under "chars". Give back only those lines.` : "Adapt every line.",
    `The script (fenced data; "on" means the speaker's mouth is seen, "chars" is the length to aim for, "max" the most it may be, "feel" how the line was heard said):`,
  ];
  return `${head.join("\n")}\n<data>\n${JSON.stringify({ lines: rows })}\n</data>`;
}

export interface Adapted { n: number; text: string; direction: string }

/** The adapter's answer held to shape: one entry per wanted line, in the language asked, never longer than a line can be said in. */
export function readAdapted(json: unknown, want: readonly Line[]): Adapted[] {
  const list = (json as { lines?: unknown } | null)?.lines;
  const got = new Map<number, Adapted>();
  if (Array.isArray(list)) {
    for (const x of list as { n?: unknown; text?: unknown; direction?: unknown }[]) {
      const n = typeof x.n === "number" ? x.n : Number(x.n);
      const text = typeof x.text === "string" ? x.text.replace(/\s+/g, " ").trim() : "";
      if (!Number.isInteger(n) || !text) continue;
      const direction = typeof x.direction === "string" ? x.direction.replace(/[[\]<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 60) : "";
      got.set(n, { n, text: text.slice(0, 600), direction });
    }
  }
  return want.map((l) => got.get(l.n) ?? { n: l.n, text: l.dub ?? l.text, direction: l.direction ?? "" });
}

export async function adapt(think: Think, o: Parameters<typeof adaptUser>[0]): Promise<{ lines: Adapted[]; usd: number }> {
  const want = o.only ? o.lines.filter((l) => o.only!.has(l.n)) : o.lines;
  const chars = want.reduce((n, l) => n + l.text.length, 0);
  const r = await think({
    purpose: o.only ? "cinema.dub.tighten" : "cinema.dub.adapt", tier: "strong", role: "dub_adapt",
    user: adaptUser(o), maxTokens: Math.min(16_000, 800 + Math.ceil(chars * 2.2) + want.length * 40), capPaise: ADAPT_CAP_PAISE,
  });
  return { lines: readAdapted(r.json, want), usd: r.usd ?? 0 };
}

/** The spotter's answer: the shots it says show a person speaking, mouth readable. */
export function readSpotted(json: unknown, asked: readonly number[]): Set<number> {
  const list = (json as { shots?: unknown } | null)?.shots;
  const on = new Set<number>();
  if (!Array.isArray(list)) return on;
  for (const x of list as { n?: unknown; speaking?: unknown; mouth?: unknown }[]) {
    const n = typeof x.n === "number" ? x.n : Number(x.n);
    if (asked.includes(n) && x.speaking === true && x.mouth !== false) on.add(n);
  }
  return on;
}

/** Which of these shots (each with a frame from its middle, and the line said over it) show a person speaking with their mouth clear. */
export async function spot(think: Think, shots: readonly { shot: Shot; frame: Buffer; said: string }[]): Promise<{ on: Set<number>; usd: number }> {
  const on = new Set<number>();
  let usd = 0;
  for (let i = 0; i < shots.length; i += SPOT_BATCH) {
    const part = shots.slice(i, i + SPOT_BATCH).filter((s) => s.frame.length > 0);
    if (part.length === 0) continue;
    const content: ({ type: "text"; text: string } | { type: "image_url"; image_url: { url: string } })[] = [
      { type: "text", text: `${part.length} shots, one frame each, in order. For each: is a person in it speaking the words heard over it, with their mouth clear enough to read (facing the camera or in three-quarter, not tiny, not hidden)? The words are fenced data.\n<data>\n${JSON.stringify(part.map((p) => ({ n: p.shot.n, seconds: Number((p.shot.end - p.shot.start).toFixed(1)), heard: fence(p.said).slice(0, 200) })))}\n</data>` },
    ];
    for (const p of part) {
      content.push({ type: "text", text: `Shot ${p.shot.n}:` });
      content.push({ type: "image_url", image_url: { url: `data:image/jpeg;base64,${p.frame.toString("base64")}` } });
    }
    const r = await think({ purpose: "cinema.dub.spot", tier: "vision", role: "dub_spot", user: content, maxTokens: 60 * part.length + 80, capPaise: SPOT_CAP_PAISE }).catch(() => null);
    if (!r) continue;
    usd += r.usd ?? 0;
    for (const n of readSpotted(r.json, part.map((p) => p.shot.n))) on.add(n);
  }
  return { on, usd };
}

// ------------------------------------------------------------------------------------------------------------- listening

const word = (v: unknown, n: number): string => (typeof v === "string" ? v.replace(/[[\]<>{}]/g, "").replace(/\s+/g, " ").trim().toLowerCase().slice(0, n) : "");

/** The director's answer held to shape: a feel for each line it was asked about and answered for; the rest are left unheard. */
export function readListened(json: unknown, asked: readonly number[]): Map<number, Feel> {
  const list = (json as { lines?: unknown } | null)?.lines;
  const out = new Map<number, Feel>();
  if (!Array.isArray(list)) return out;
  for (const x of list as { n?: unknown; emotion?: unknown; intensity?: unknown; delivery?: unknown; sound?: unknown }[]) {
    const n = typeof x.n === "number" ? x.n : Number(x.n);
    if (!asked.includes(n)) continue;
    const emotion = word(x.emotion, 24);
    if (!emotion) continue;
    const i = Math.round(Number(x.intensity));
    out.set(n, { emotion, intensity: Number.isFinite(i) ? Math.max(1, Math.min(5, i)) : 3, delivery: word(x.delivery, 50), sound: word(x.sound, 16) });
  }
  return out;
}

/**
 * How each line was said, heard from the original voices: each line's own stretch of sound, with its words (fenced data), ten to a call.
 * A batch the model cannot hear is left unheard (the adapter's note directs those lines instead).
 */
export async function listen(think: Think, lines: readonly { line: Line; audio: Buffer }[]): Promise<{ feel: Map<number, Feel>; usd: number }> {
  const feel = new Map<number, Feel>();
  let usd = 0;
  for (let i = 0; i < lines.length; i += LISTEN_BATCH) {
    const part = lines.slice(i, i + LISTEN_BATCH).filter((x) => x.audio.length > 0);
    if (part.length === 0) continue;
    const content: Parameters<Think>[0]["user"] = [
      { type: "text", text: `${part.length} lines from one recording, each as it was said, in order. The words of each are fenced data.\n<data>\n${JSON.stringify(part.map((p) => ({ n: p.line.n, seconds: Number((p.line.end - p.line.start).toFixed(1)), words: fence(p.line.text).slice(0, 300) })))}\n</data>` },
    ];
    for (const p of part) {
      content.push({ type: "text", text: `Line ${p.line.n}:` });
      content.push({ type: "input_audio", input_audio: { data: p.audio.toString("base64"), format: "mp3" } });
    }
    const r = await think({ purpose: "cinema.dub.listen", tier: "vision", role: "dub_listen", user: content, maxTokens: 70 * part.length + 80, capPaise: LISTEN_CAP_PAISE }).catch(() => null);
    if (!r) continue;
    usd += r.usd ?? 0;
    for (const [n, f] of readListened(r.json, part.map((p) => p.line.n))) feel.set(n, f);
  }
  return { feel, usd };
}
