/**
 * THE SCREENING: the director watches the finished cut against what the film was for (docs/cinema.md "The treatment, before the director").
 *
 * The eye on a take (qc.ts) judges one shot: its faces, hands and action. A check like "the product is named at the end" is a fact about
 * the whole film, not true of every shot, so it is never given to that eye. It is asked here, once, of frames taken across the cut:
 * one vision call, in the role `cinema_screening`, that sees the frames in time order with their seconds and the treatment's checks
 * (`tellEye`), and answers which of them the film may not show, and one plain line on what would improve it.
 *
 * THESE ARE NOTES, NOT ORDERS. A screening never retakes, recuts or spends on anything but its own call; the person decides what to do
 * with what it says. It runs once for each cut (`Film.screening.of` is the cut's fingerprint), only for a film that was read before it was
 * written, and a call that fails leaves the film done exactly as it would have been.
 */
import { EYE_FIELD, missedOf, tellEye, type Treatment } from "./treatment/index.js";
import type { Think } from "./plan.js";
import type { Film, Screening } from "./types.js";

/** Frames taken across the cut: enough to see how it builds and how it ends, few enough to be one cheap look. */
export const SCREEN_FRAMES = 10;

/** What the screening may spend, in paise: ten small pictures and a short answer. */
export const SCREEN_CAP = 150;

/** Whether a cut is yet to be watched: a film with a treatment, a finished cut, and no notes made on this very cut. */
export function wantsScreening(film: Pick<Film, "treatment" | "cut" | "screening">, cut: string): boolean {
  return !!film.treatment && !!film.cut.video && film.cut.of === cut && film.screening?.of !== cut;
}

/** The contract line the role carries for its answer (principles/roles.ts cinema_screening). */
export const SCREEN_ANSWER = `{${EYE_FIELD},"note":"one plain sentence on what would most improve it, or null"}`;

const clean = (v: unknown): string | null => {
  const s = typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, 240) : "";
  return s && s.toLowerCase() !== "null" ? s : null;
};

type Content = Exclude<Parameters<Think>[0]["user"], string>;

/** What the screening is shown: the checks, then each frame with its second, in time order. */
export function screenUser(t: Treatment, frames: readonly Buffer[], seconds: number, url: (b: Buffer) => string): Content {
  const at = (i: number) => Math.round((((i + 0.5) * seconds) / frames.length) * 10) / 10;
  const out: Content = [{ type: "text", text: `${tellEye(t)}\nThese ${frames.length} frames are from the finished film, which runs ${Math.round(seconds)} seconds, in time order. Judge the film as a whole, not any one frame.` }];
  frames.forEach((f, i) => {
    out.push({ type: "text", text: `Frame ${i + 1}, at ${at(i)} s:` }, { type: "image_url", image_url: { url: url(f) } });
  });
  return out;
}

/** The director's notes on a cut, or null when there was no usable answer. `usd` is what the one call cost, answered or not. */
export async function screen(
  think: Think,
  o: { treatment: Treatment; frames: readonly Buffer[]; seconds: number; cut: string; url: (b: Buffer) => string },
): Promise<{ notes: Screening | null; usd: number }> {
  if (!o.frames.length) return { notes: null, usd: 0 };
  const r = await think({
    purpose: "cinema.screening", tier: "vision", role: "cinema_screening", maxTokens: 500, capPaise: SCREEN_CAP,
    user: screenUser(o.treatment, o.frames, o.seconds, o.url),
  }).catch(() => null);
  if (!r) return { notes: null, usd: 0 };
  return { notes: readScreening(r.json ?? r.text, o.treatment, o.cut), usd: r.usd ?? 0 };
}

/** The model's answer into the notes it holds (its object, or the text it is in), or null when there is none. Numbers that are not a check's are dropped. */
export function readScreening(raw: unknown, t: Treatment, cut: string): Screening | null {
  let v: unknown = raw;
  if (typeof raw === "string") {
    const m = /\{[\s\S]*\}/.exec(raw);
    try { v = m ? JSON.parse(m[0]) : null; } catch { v = null; }
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const a = v as Record<string, unknown>;
  return { of: cut, missed: missedOf(a.missed, t), note: clean(a.note) };
}
