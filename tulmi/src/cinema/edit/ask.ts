/**
 * WHAT THE PERSON SAID, READ INTO EDITS (role cinema_edit_plan). The reader is shown the file itself (a picture, or a video's frames on
 * one sheet with their times), what it is, what was done to it already, and which edits there are; it answers with a list of them.
 * Everything it answers goes through `readOp`, exactly as a button's does, so a reader can only ever ask for what a button could.
 *
 * It asks a question back only when it cannot know what is meant; "make it better" is a judgement it is there to make.
 */
import { dataUrl } from "../openrouter.js";
import type { Think } from "../plan.js";
import { clockOf, needsStudio, opsFor, readOp, specOf, tellOp, type EditOp } from "./ops.js";
import type { EditKind, EditVersion } from "./types.js";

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
  /** The picture, or the video's frames on one sheet, and the time of each frame. */
  look: { bytes: Buffer; type: string; times: number[] } | null;
}

export interface Plan { ops: EditOp[]; say: string; ask: string; left: string[] }

const fence = (s: string): string => s.replace(/<\/?data>/gi, "").trim();

/** The edits this file can have, a line each: what the reader chooses from. */
export function menu(kind: EditKind, studio: boolean, song = false): string {
  return opsFor(kind).filter((k) => (studio || !needsStudio({ do: k }, kind)) && (song || k !== "song")).map((k) => `- ${k}: ${specOf(k).tell}`).join("\n");
}

export function planInput(a: PlanAsk): string {
  const what = a.kind === "image" ? `a picture, ${a.width}x${a.height}` : a.kind === "video" ? `a video, ${a.seconds.toFixed(1)} seconds (${clockOf(a.seconds)}), ${a.width}x${a.height}` : `a sound, ${a.seconds.toFixed(1)} seconds (${clockOf(a.seconds)})`;
  const past = a.versions.filter((v) => v.n > 0 && v.n <= a.head).slice(-6).map((v) => `- ${v.words || v.what}`).join("\n");
  return [
    `The file: ${what}.`,
    a.look?.times.length ? `The sheet shows its frames left to right, top to bottom, at ${a.look.times.map((t) => `${t.toFixed(1)}s`).join(", ")}.` : "",
    a.files.length ? `Attached: ${a.files.map((f, i) => `file ${i + 1}, a ${f.kind === "image" ? "picture" : f.kind}${f.seconds ? ` of ${f.seconds.toFixed(0)} seconds` : ""}`).join("; ")}.` : "Nothing is attached.",
    `Edits there are:\n${menu(a.kind, a.studio, a.song)}`,
    a.kind === "sound" && !a.studio ? "Making a part of a song again, a new version of it, more of it or added instruments are not available here: say so plainly if that is what they want." : "",
    a.plan ? `How the song goes:\n<data>\n${fence(a.plan).slice(0, 3000)}\n</data>` : "",
    past ? `Done to it before:\n${fence(past)}` : "",
    `<data>\nIts name: ${fence(a.name)}\nThey say: ${fence(a.words)}\n</data>`,
  ].filter(Boolean).join("\n\n");
}

/** The reader's answer, held to shape. An edit that cannot be is left out and said. */
export function readPlan(json: unknown, a: Pick<PlanAsk, "kind" | "seconds" | "files" | "studio" | "song">): Plan {
  const j = (json && typeof json === "object" ? json : {}) as { ops?: unknown; say?: unknown; ask?: unknown };
  const line = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
  const ops: EditOp[] = [];
  const left: string[] = [];
  for (const raw of Array.isArray(j.ops) ? j.ops.slice(0, MAX_OPS) : []) {
    // Times are checked against the file as it will be then (service.ts): what is cut before changes them.
    const r = readOp(raw, { kind: a.kind, seconds: ops.some(changesTime) ? 36_000 : a.seconds, files: a.files.length, studio: a.studio, song: a.song === true });
    if ("op" in r) ops.push(r.op); else if (!left.includes(r.why)) left.push(r.why);
  }
  return { ops, say: line(j.say, 280), ask: line(j.ask, 280), left };
}
export const changesTime = (op: EditOp): boolean => ["trim", "remove", "speed", "join", "extend"].includes(op.do);
/** Whether what is heard at a time is no longer what was there before. Cutting only the end moves nothing. */
export const movesTime = (op: EditOp): boolean => op.do === "reverse" || (changesTime(op) && !(op.do === "trim" && !op.from));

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
