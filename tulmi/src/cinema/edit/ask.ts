/**
 * WHAT THE PERSON SAID, READ INTO EDITS (role cinema_edit_plan). The reader is shown the file itself (a picture, or a video's frames on
 * one sheet with their times), what it is, what was done to it already, and which edits there are; it answers with a list of them.
 * Everything it answers goes through `readOp`, exactly as a button's does, so a reader can only ever ask for what a button could.
 *
 * It asks a question back only when it cannot know what is meant; "make it better" is a judgement it is there to make.
 */
import { dataUrl } from "../openrouter.js";
import type { Think } from "../plan.js";
import { clockOf, needsStudio, opsFor, readArea, readOp, specOf, tellOp, type EditOp } from "./ops.js";
import { onThePick } from "./stack.js";
import type { EditKind, EditVersion, Found, Pick as Marked } from "./types.js";

export const PLAN_CAP_PAISE = 170;
export const MAX_OPS = 12;

export interface PlanAsk {
  words: string;
  kind: EditKind;
  name: string;
  seconds: number;
  width: number;
  height: number;
  /** What is attached, in order: each one's kind and name. */
  files: { kind: EditKind; name: string; seconds: number }[];
  studio: boolean;
  song?: boolean;
  /** A song's sections and lyrics, where the model that made it wrote them down. */
  plan?: string;
  /** The versions so far, oldest first, and which is shown. */
  versions: readonly EditVersion[];
  head: number;
  /** What they marked by hand first; a marked part of a picture is outlined in pink in what is seen. */
  pick?: Marked | null;
  /** The picture, or the video's frames on one sheet, and the time of each frame. */
  look: { bytes: Buffer; type: string; times: number[]; /** Where one shot ends and the next begins. */ cuts?: number[] } | null;
}

export interface Plan { ops: EditOp[]; say: string; ask: string; left: string[] }

const fence = (s: string): string => s.replace(/<\/?data>/gi, "").trim();

/** The edits this file can have, a line each: what the reader chooses from. */
export function menu(kind: EditKind, studio: boolean, song = false): string {
  return opsFor(kind).filter((k) => (studio || !needsStudio({ do: k }, kind)) && (song || k !== "song")).map((k) => `- ${k}: ${specOf(k).tell}`).join("\n");
}

/** The most shots told one by one; past it the frames' times have to do. */
const SHOTS_MOST = 24;
/** Each shot's start and end with the frames it is seen in: a part named by what is in it is that whole shot, to the second. */
function shotLines(times: readonly number[], cuts: readonly number[], seconds: number): string {
  const at = [0, ...cuts.filter((t) => t < seconds - 0.1), seconds];
  if (at.length < 3 || at.length > SHOTS_MOST + 1) return "";
  return `Its shots:\n${at.slice(0, -1).map((from, i) => {
    const to = at[i + 1]!;
    const seen = times.flatMap((t, n) => (t >= from - 0.02 && t < to - 0.02 ? [n + 1] : []));
    return `- ${from.toFixed(1)}s to ${to.toFixed(1)}s${seen.length ? `: frame${seen.length > 1 ? "s" : ""} ${seen.join(", ")}` : ""}`;
  }).join("\n")}\nThe part with something in it is the whole shot or shots it is in, from the start of the first to the end of the last.`;
}

export function planInput(a: PlanAsk): string {
  const what = a.kind === "image" ? `a picture, ${a.width}x${a.height}` : a.kind === "video" ? `a video, ${a.seconds.toFixed(1)} seconds (${clockOf(a.seconds)}), ${a.width}x${a.height}` : `a sound, ${a.seconds.toFixed(1)} seconds (${clockOf(a.seconds)})`;
  const past = a.versions.filter((v) => v.n > 0 && v.n <= a.head).slice(-6).map((v) => `- ${v.words || v.what}`).join("\n");
  return [
    `The file: ${what}.`,
    a.look?.times.length ? `The sheet shows its frames left to right, top to bottom, each with its number and time written in its corner (only here, not in the video): ${a.look.times.map((t, i) => `frame ${i + 1} at ${t.toFixed(1)}s`).join(", ")}.` : "",
    a.look?.times.length ? shotLines(a.look.times, a.look.cuts ?? [], a.seconds) : "",
    a.files.length ? `Attached: ${a.files.map((f, i) => `file ${i + 1}, a ${f.kind === "image" ? "picture" : f.kind}${f.seconds ? ` of ${f.seconds.toFixed(0)} seconds` : ""}`).join("; ")}.` : "Nothing is attached.",
    `Edits there are:\n${menu(a.kind, a.studio, a.song)}`,
    a.kind === "sound" && !a.studio ? "Making a part of a song again, a new version of it, more of it or added instruments are not available here: say so plainly if that is what they want." : "",
    a.plan ? `How the song goes:\n<data>\n${fence(a.plan).slice(0, 3000)}\n</data>` : "",
    a.pick ? marks(a.pick, a.kind) : "",
    // Offered to everyone, it was what "a little dark and moody" got, and it takes all the colour away.
    a.kind !== "sound" && /\bnoir\b/i.test(a.words) ? "There is one more look: noir, black and white and hard." : "",
    LOUD_HINDI.test(a.words) ? "\"Awaaz\" with tez, zyada or badhao asks for louder, with kam or dheemi for quieter: that is volume, not speed." : "",
    past ? `Done to it before:\n${fence(past)}` : "",
    `<data>\nIts name: ${fence(a.name)}\nThey say: ${fence(a.words)}\n</data>`,
  ].filter(Boolean).join("\n\n");
}

/** What they marked, told to the reader: their words are about it, and every edit is kept to it in code (onThePick). */
function marks(p: Marked, kind: EditKind): string {
  const said: string[] = [];
  if (p.area) said.push(kind === "image" ? "They marked one part of the picture with a finger, outlined in pink (the outline is not in the picture)" : `They marked one part of the frame: x ${p.area.x} to ${(p.area.x + p.area.w).toFixed(2)}, y ${p.area.y} to ${(p.area.y + p.area.h).toFixed(2)}, from its top left`);
  if (p.from !== undefined) said.push(`${said.length ? "and" : "They marked"} the stretch from ${p.from.toFixed(1)}s to ${p.to!.toFixed(1)}s`);
  return `${said.join(" ")}. What they say is about what they marked, so name the thing that is there in the instruction. Where the edit goes is worked out for you: leave out area, from and to.${kind === "sound" ? "" : ` Lighter, darker, warmer or blurred there is "adjust" and nothing else.`} In "say", name the thing, never the marking.`;
}

/** "Tez" is fast, but said of a voice it is loud. Told only to who says it: words of another language in every ask turn the answers to it. */
const LOUD_HINDI = /\bawaa?z\b[^.?!]{0,20}\b(?:tez|zyada|badha\w*|kam|dheem\w*)\b/i;
const bare = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** The edits that are done to a part of a clip, which a person names by what is seen in it. */
const ON_A_PART = new Set<EditOp["do"]>(["trim", "remove", "change", "erase", "look", "adjust", "flip", "speed", "reverse", "volume", "repeat"]);
const SAID_WHEN = /\d|\b(?:seconds?|secs?|minutes?|mins?|half|start|end|beginning|first|last|middle)\b/i;
const NEAR_A_CUT = 1.2;
/** "The part with the whale" is its whole shot: times a little off its edges are brought to them, unless they said any time themselves. */
function toShots(op: EditOp, a: Partial<Pick<PlanAsk, "look" | "words">> & { seconds: number }): EditOp {
  const cuts = a.look?.cuts ?? [];
  if (!cuts.length || !ON_A_PART.has(op.do) || (op.from === undefined && op.to === undefined) || SAID_WHEN.test(a.words ?? "")) return op;
  const edges = [0, ...cuts, a.seconds];
  const near = (t: number): number => { const e = edges.reduce((x, y) => (Math.abs(y - t) < Math.abs(x - t) ? y : x)); return Math.abs(e - t) <= NEAR_A_CUT ? e : t; };
  const from = near(op.from ?? 0), to = near(op.to ?? a.seconds);
  return to - from < 0.3 ? op : { ...op, from, to };
}

/** An edit with its times moved to where those moments are after the edits before it; null when all of its stretch is gone by then. */
export function movedOn(op: EditOp, before: readonly EditOp[], seconds: number): EditOp | null {
  if (op.from === undefined && op.to === undefined) return op;
  let from = op.from ?? 0, to = op.to ?? seconds, long = seconds;
  for (const b of before) {
    const x = b.from ?? 0, y = Math.min(b.to ?? long, long);
    let at = (t: number): number => t;
    if (b.do === "trim") { at = (t) => Math.min(Math.max(t, x), y) - x; long = y - x; }
    else if (b.do === "remove") { at = (t) => (t <= x ? t : t < y ? x : t - (y - x)); long -= y - x; }
    else if (b.do === "speed") { const k = b.amount ?? 1; at = (t) => (t <= x ? t : t < y ? x + (t - x) / k : t - (y - x) + (y - x) / k); long += (y - x) / k - (y - x); }
    else if (b.do === "reverse") { if (from >= x && to <= y) [from, to] = [x + y - to, x + y - from]; continue; }
    else if (b.do === "repeat") { at = (t) => (t < y ? t : t + (y - x)); long += y - x; }
    else if (b.do === "move") {
      const w = y - x, T = b.amount ?? 0, was = from;
      from = was >= x && was < y ? (T <= x ? T : T - w) + (was - x) : T <= x && was >= T && was < x ? was + w : T >= y && was >= y && was < T ? was - w : was;
      to += from - was;
      continue;
    }
    // How long a joined file is, is not known here; put first it moves everything, so that is left to be looked at again.
    else if (b.do === "extend") { long += b.amount ?? 0; continue; }
    else continue;
    [from, to] = [at(from), at(to)];
  }
  if (to - from < 0.1) return null;
  const r3 = (n: number): number => Math.round(n * 1000) / 1000;
  return { ...op, ...(op.from !== undefined || from > 0 ? { from: r3(from) } : {}), ...(op.to !== undefined ? { to: r3(to) } : {}) };
}

/** The reader was told to leave the times to us: a part they marked is where the edit is. */
const withTimes = (raw: unknown, p: Marked | null | undefined): unknown => (p?.from !== undefined && raw && typeof raw === "object" ? { from: p.from, to: p.to, ...raw } : raw);

/** The reader's answer, held to shape. An edit that cannot be is left out and said. */
export function readPlan(json: unknown, a: Pick<PlanAsk, "kind" | "seconds" | "files" | "studio" | "song" | "plan"> & Partial<Pick<PlanAsk, "look" | "words" | "pick">>): Plan {
  const j = (json && typeof json === "object" ? json : {}) as { ops?: unknown; say?: unknown; ask?: unknown };
  const line = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
  const ops: EditOp[] = [];
  const left: string[] = [];
  const old = new Set((a.plan ?? "").split("\n").map(bare).filter(Boolean));
  for (const raw of Array.isArray(j.ops) ? j.ops.slice(0, MAX_OPS) : []) {
    // Every time is one in the file as they see it; it is moved to where that moment is once the edits before it are done. Past the end
    // is only for what an edit before it adds there.
    const grows = ops.some((o) => o.do === "extend" || o.do === "join");
    const r = readOp(withTimes(raw, a.pick), { kind: a.kind, seconds: grows ? 36_000 : a.seconds, files: a.files.length, studio: a.studio, song: a.song === true });
    if ("why" in r) { if (!left.includes(r.why)) left.push(r.why); continue; }
    // A new version told to sing the lines it already sings would not be in the language they asked for.
    if (r.op.do === "cover" && r.op.lyrics && r.op.lyrics.split("\n").map(bare).filter(Boolean).every((l) => old.has(l))) delete r.op.lyrics;
    // Nobody can point at a part of a moving frame but the person: a box the reader guessed there would cut the thing in half.
    if (a.kind === "video" && !a.pick?.area && (r.op.do === "change" || r.op.do === "erase")) delete r.op.area;
    const timed = a.pick?.from !== undefined && specOf(r.op.do).time === true;
    const op = movedOn(timed ? onThePick(r.op, a.pick, true) : toShots(onThePick(r.op, a.pick, false), a), ops, a.seconds);
    if (op) ops.push(op);
  }
  return { ops, say: line(j.say, 280), ask: line(j.ask, 280), left };
}
export const changesTime = (op: EditOp): boolean => ["trim", "remove", "speed", "join", "extend", "repeat"].includes(op.do);
/** Whether what is heard at a time is no longer what was there before. Cutting only the end moves nothing. */
export const movesTime = (op: EditOp): boolean => op.do === "reverse" || op.do === "move" || (changesTime(op) && !(op.do === "trim" && !op.from));

export async function planEdit(think: Think, a: PlanAsk): Promise<Plan & { usd: number }> {
  const text = planInput(a);
  const r = await think({
    purpose: "cinema.edit.plan",
    tier: a.look ? "vision" : "strong",
    role: "cinema_edit_plan",
    user: a.look ? [{ type: "text", text }, { type: "image_url", image_url: { url: dataUrl(a.look.bytes, a.look.type) } }] : text,
    maxTokens: 3000,
    capPaise: PLAN_CAP_PAISE,
  });
  return { ...readPlan(r.json, a), usd: r.usd ?? 0 };
}

export const FIND_CAP_PAISE = 135;
export const MOST_WORDS = 30;
/** Every piece of writing in a picture and where it is (role cinema_edit_words), so that it can be touched and typed over. */
export async function findWords(think: Think, look: { bytes: Buffer; type: string; width: number; height: number }): Promise<{ found: Found[]; usd: number }> {
  const r = await think({
    purpose: "cinema.edit.words", tier: "vision", role: "cinema_edit_words", maxTokens: 2500, capPaise: FIND_CAP_PAISE,
    user: [{ type: "text", text: `The picture is ${look.width} pixels wide and ${look.height} high.` }, { type: "image_url", image_url: { url: dataUrl(look.bytes, look.type) } }],
  });
  return { found: readFound(r.json, look.width, look.height), usd: r.usd ?? 0 };
}
export function readFound(json: unknown, width: number, height: number): Found[] {
  const list = (json as { words?: unknown } | null)?.words;
  return (Array.isArray(list) ? list : []).flatMap((w: { text?: unknown; box?: unknown } | null) => {
    // In pixels of the picture it saw: asked for shares of it, the reader answers in pixels all the same.
    const b = Array.isArray(w?.box) && w.box.length === 4 && w.box.every((n, i) => typeof n === "number" && n >= 0 && n <= (i % 2 ? height : width) + 4) ? (w.box as number[]).map((n, i) => Math.min(1, n / (i % 2 ? height : width))) : null;
    const area = b && b[2]! > b[0]! && b[3]! > b[1]! ? readArea({ x: b[0], y: b[1], w: b[2]! - b[0]!, h: b[3]! - b[1]! }) : null;
    const text = typeof w?.text === "string" ? w.text.replace(/\s+/g, " ").trim().slice(0, 200) : "";
    return area && text ? [{ text, area }] : [];
  }).slice(0, MOST_WORDS);
}

/** What was done, for the versions list, when the reader did not say. */
export const tellOps = (ops: readonly EditOp[]): string => ops.map(tellOp).join(", ").slice(0, 200);

export const REWORD_CAP_PAISE = 30;

/** Their words for a song with any artist, singer, band, film or known song in them turned into what it sounds like (role cinema_song_words). */
export async function rewordSong(think: Think, style: string): Promise<{ style: string | null; usd: number }> {
  const r = await think({ purpose: "cinema.song.words", tier: "cheap", role: "cinema_song_words", user: `<data>\n${fence(style)}\n</data>`, maxTokens: 500, capPaise: REWORD_CAP_PAISE });
  return { style: readReword(r.json, style), usd: r.usd ?? 0 };
}
export function readReword(json: unknown, was: string): string | null {
  const v = (json as { style?: unknown } | null)?.style;
  const s = typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, 600) : "";
  return s && s.toLowerCase() !== was.trim().toLowerCase() ? s : null;
}
