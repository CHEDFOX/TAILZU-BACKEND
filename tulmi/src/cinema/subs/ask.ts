/**
 * THE TWO PEOPLE IN THE SUBTITLE CREW WHO ARE MODELS (principles/roles.ts). Neither touches a time: every time comes from the recogniser
 * and the sound (cues.ts). They only touch words, and what they give back is held to shape here.
 *
 *   proofread  the proofreader (sub_proof, strong tier): the transcript read as a whole, so a word the recogniser misheard is put right
 *              from what is being talked about (a name from the list the person gave, "their" for "there", a number written as a
 *              number), punctuation and capitals made right. It sends back only the cues it changed. A change is used only if it is a
 *              correction and not a rewrite: close to what was heard, about as many words (`readProofed`).
 *   translate  the subtitle translator (sub_translate, strong tier): each cue into the language asked, with the cues around it, to the
 *              length it can be read in during its time on screen (the "max" each cue carries): condensed the way a professional
 *              subtitler condenses, the meaning kept. A sentence that runs over several cues stays spread over the same cues, in the
 *              target language's own order. A cue it drops is asked for once more, then keeps its original words (`readTranslated`).
 */
import type { Think } from "../plan.js";
import { LANGUAGES } from "../dub/types.js";
import type { SubCue } from "./types.js";

const BATCH = 60;
const CONTEXT = 4;
const RETRY_RUNS = 8;
const PROOF_CAP_PAISE = 120;
const TRANSLATE_CAP_PAISE = 200;

const fence = (s: string): string => s.replace(/<\/?data>/gi, "").replace(/\s+/g, " ").trim();
const flat = (s: string): string => s.replace(/\n/g, " ").replace(/\s+/g, " ").trim();
const nameOf = (code: string): string => LANGUAGES[code]?.name ?? (code || "the language spoken");

/** How far apart two texts are, 0 (the same) to 1 (nothing alike), by the letters it takes to turn one into the other. */
export function distance(a: string, b: string): number {
  const x = [...a.toLowerCase()];
  const y = [...b.toLowerCase()];
  if (x.length === 0 && y.length === 0) return 0;
  let prev = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const cur = [i];
    for (let j = 1; j <= y.length; j++) cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (x[i - 1] === y[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[y.length]! / Math.max(x.length, y.length);
}

const words = (s: string): number => s.split(/\s+/).filter(Boolean).length;

/** A correction, not a rewrite: close in letters, close in words. Anything else keeps what the recogniser heard. */
export function isCorrection(heard: string, fixed: string): boolean {
  if (!fixed || fixed === heard) return false;
  const d = distance(heard, fixed);
  const w = Math.abs(words(heard) - words(fixed));
  return d <= 0.4 && w <= Math.max(2, Math.ceil(words(heard) * 0.3));
}

/** One batch of cues as data: the ones asked for, and a few before them, done, for context. */
function rows(cues: readonly SubCue[], from: number, to: number, f: (c: SubCue, done: boolean) => Record<string, unknown>): string {
  const before = cues.slice(Math.max(0, from - CONTEXT), from).map((c) => ({ n: c.n, done: true, ...f(c, true) }));
  const asked = cues.slice(from, to).map((c) => ({ n: c.n, ...f(c, false) }));
  return JSON.stringify({ cues: [...before, ...asked] });
}

/** The proofreader's answer held to shape: the cues it changed, where the change is a correction. */
export function readProofed(json: unknown, asked: readonly SubCue[]): Map<number, string> {
  const list = (json as { cues?: unknown } | null)?.cues;
  const out = new Map<number, string>();
  if (!Array.isArray(list)) return out;
  const by = new Map(asked.map((c) => [c.n, c]));
  for (const x of list as { n?: unknown; text?: unknown }[]) {
    const n = typeof x.n === "number" ? x.n : Number(x.n);
    const c = by.get(n);
    const text = typeof x.text === "string" ? flat(x.text).slice(0, 400) : "";
    if (c && isCorrection(flat(c.text), text)) out.set(n, text);
  }
  return out;
}

export async function proofread(think: Think, o: { cues: readonly SubCue[]; language: string; terms: readonly string[] }): Promise<{ fixed: Map<number, string>; usd: number }> {
  const fixed = new Map<number, string>();
  let usd = 0;
  for (let i = 0; i < o.cues.length; i += BATCH) {
    const asked = o.cues.slice(i, i + BATCH);
    const user = [
      `The transcript is in ${nameOf(o.language)}.`,
      o.terms.length ? `Names and words the person says are in it (spell them so): ${o.terms.map(fence).join(", ").slice(0, 600)}.` : "",
      "Correct the cues marked without done; the done ones are context. Give back only cues you changed (fenced data):",
      `<data>\n${rows(o.cues, i, i + asked.length, (c) => ({ text: fence(flat(c.text)) }))}\n</data>`,
    ].filter(Boolean).join("\n");
    const chars = asked.reduce((n, c) => n + c.text.length, 0);
    const r = await think({ purpose: "cinema.subs.proof", tier: "strong", role: "sub_proof", user, maxTokens: 400 + Math.ceil(chars * 1.6), capPaise: PROOF_CAP_PAISE }).catch(() => null);
    if (!r) continue;
    usd += r.usd ?? 0;
    for (const [n, t] of readProofed(r.json, asked)) fixed.set(n, t);
  }
  return { fixed, usd };
}

/** The translator's answer held to shape: one text per cue asked, or nothing for a cue it left out. */
export function readTranslated(json: unknown, asked: readonly SubCue[]): Map<number, string> {
  const list = (json as { cues?: unknown } | null)?.cues;
  const out = new Map<number, string>();
  if (!Array.isArray(list)) return out;
  const want = new Set(asked.map((c) => c.n));
  for (const x of list as { n?: unknown; text?: unknown }[]) {
    const n = typeof x.n === "number" ? x.n : Number(x.n);
    const text = typeof x.text === "string" ? flat(x.text).slice(0, 400) : "";
    if (want.has(n) && text) out.set(n, text);
  }
  return out;
}

/**
 * Each cue into the language asked, to the length it can be read in. `max(c)` is that length for a cue, in characters.
 * Cues it does not give back are asked for once more on their own (with their neighbours as context); still missing, they are absent.
 */
export async function translate(think: Think, o: { cues: readonly SubCue[]; from: string; to: string; max: (c: SubCue) => number; terms: readonly string[] }): Promise<{ text: Map<number, string>; usd: number }> {
  const text = new Map<number, string>();
  let usd = 0;
  const ask = async (cues: readonly SubCue[], i: number, j: number, purpose: string): Promise<void> => {
    const asked = cues.slice(i, j);
    const user = [
      `Subtitles from ${nameOf(o.from)} into ${nameOf(o.to)}.`,
      o.terms.length ? `Names and words to keep as they are: ${o.terms.map(fence).join(", ").slice(0, 600)}.` : "",
      'Translate the cues marked without done; the done ones are context. "max" is the most characters the cue can have and still be read in its time on screen (fenced data):',
      `<data>\n${rows(cues, i, j, (c, done) => (done ? { text: fence(flat(c.text)), ...(text.get(c.n) ? { translated: fence(text.get(c.n)!) } : {}) } : { text: fence(flat(c.text)), seconds: Number((c.end - c.start).toFixed(2)), max: o.max(c) }))}\n</data>`,
    ].filter(Boolean).join("\n");
    const chars = asked.reduce((n, c) => n + c.text.length, 0);
    const r = await think({ purpose, tier: "strong", role: "sub_translate", user, maxTokens: 500 + Math.ceil(chars * 3), capPaise: TRANSLATE_CAP_PAISE }).catch(() => null);
    if (!r) return;
    usd += r.usd ?? 0;
    for (const [n, t] of readTranslated(r.json, asked)) text.set(n, t);
  };
  for (let i = 0; i < o.cues.length; i += BATCH) await ask(o.cues, i, Math.min(o.cues.length, i + BATCH), "cinema.subs.translate");
  // Any it left out, once more: each run of missing cues in one call, with the cues before it as context (at most RETRY_RUNS calls).
  const runs: [number, number][] = [];
  o.cues.forEach((c, k) => {
    if (text.has(c.n)) return;
    const last = runs[runs.length - 1];
    if (last && last[1] === k && k - last[0] < BATCH) last[1] = k + 1; else runs.push([k, k + 1]);
  });
  for (const [i, j] of runs.slice(0, RETRY_RUNS)) await ask(o.cues, i, j, "cinema.subs.translate_again");
  return { text, usd };
}
