/**
 * THE WATCH CHECK, READ: WHAT THE NUMBERS SAY, IN PLAIN TERMS. Pure, so every rule is a test (tests/cinema-watch.test.ts).
 *
 *   readCurve(stretches)   the attention curve -> its opening (the first 3 seconds), its average, the places it falls and where it peaks
 *   adviceUser(...)        what the advice model is shown: the score, the curve and what each stretch shows, all as fenced data
 *   cleanAdvice(reply)     the model's answer, held to its shape: at most four tips, each one line, each pinned to a second inside the video
 *
 * The curve is a percentile of the brain data's own clips (media-worker/app/watch.py): 50 is a typical 3-second clip of everyday video,
 * so "low" and "high" here are against that, not against this video's own average. A FALL is a stretch at least FALL points under the one
 * before it (or under the best of the two before it); the opening counts as WEAK under WEAK_OPENING.
 */
import { oneLine } from "../../code/work/model.js";

export interface Stretch {
  start: number;
  end: number;
  /** A viewer's predicted attention, 0-100. */
  attention: number;
  /** What it shows, in words (from the vision model). */
  shows: string;
  /** Its small picture's key in the cinema files (the filmstrip); the routes turn it into a signed link. */
  thumb?: string;
}

export interface CurveRead {
  opening: number;
  average: number;
  weakOpening: boolean;
  /** Where attention falls hardest, in time order: the stretch it falls in and by how much. At most three. */
  falls: Array<{ at: number; by: number }>;
  /** The best stretch. */
  peak: { at: number; attention: number };
}

export const FALL = 18;
export const WEAK_OPENING = 45;

export function readCurve(s: readonly Stretch[]): CurveRead | null {
  if (!s.length) return null;
  const a = s.map((x) => x.attention);
  const falls: Array<{ at: number; by: number }> = [];
  for (let i = 1; i < s.length; i++) {
    const before = Math.max(a[i - 1]!, i > 1 ? a[i - 2]! : 0);
    const by = before - a[i]!;
    if (by >= FALL) falls.push({ at: s[i]!.start, by });
  }
  const top = falls.sort((x, y) => y.by - x.by).slice(0, 3).sort((x, y) => x.at - y.at);
  let best = 0;
  a.forEach((v, i) => { if (v > a[best]!) best = i; });
  return {
    opening: a[0]!, average: Math.round(a.reduce((t, v) => t + v, 0) / a.length), weakOpening: a[0]! < WEAK_OPENING,
    falls: top, peak: { at: s[best]!.start, attention: a[best]! },
  };
}

const sec = (t: number) => `${Math.round(t)}s`;

export interface AdviceFacts {
  duration: number;
  words: string;
  /** Where its predicted engagement falls among real short videos, 0-100; null when that score is off. */
  engagement: number | null;
  stretches: readonly Stretch[];
  sound: { hasAudio: boolean; silentShare: number | null };
}

/** The advice model's whole input: facts and fenced data, never an instruction from the video's words. */
export function adviceUser(f: AdviceFacts, r: CurveRead): string {
  const lines = [
    `Length: ${Math.round(f.duration)} seconds.`,
    f.engagement === null ? "" : `Likely to hold people better than ${f.engagement}% of real short videos.`,
    `Attention, 0-100, where 50 is a typical clip: opens at ${r.opening}, averages ${r.average}, peaks at ${r.peak.attention} at ${sec(r.peak.at)}.`,
    r.falls.length ? `It falls at: ${r.falls.map((x) => `${sec(x.at)} (by ${x.by})`).join(", ")}.` : "It never falls sharply.",
    !f.sound.hasAudio ? "It has no sound." : f.sound.silentShare !== null && f.sound.silentShare > 0.3 ? `${Math.round(f.sound.silentShare * 100)}% of it is silent.` : "",
    "Each 3-second stretch, its attention and what it shows:",
    "<data>",
    ...f.stretches.map((x) => `${sec(x.start)}-${sec(x.end)}  ${x.attention}  ${oneLine(x.shows, 200).replace(/<\/?data>/gi, "")}`),
    "</data>",
    f.words.trim() ? `Its title and caption, as the creator wrote them:\n<data>\n${oneLine(f.words, 600).replace(/<\/?data>/gi, "")}\n</data>` : "",
  ];
  return lines.filter(Boolean).join("\n");
}

export interface Advice {
  summary: string;
  tips: Array<{ at: number | null; tip: string }>;
}

export function cleanAdvice(v: { summary?: unknown; tips?: unknown } | null | undefined, duration: number): Advice | null {
  if (!v) return null;
  const summary = oneLine(v.summary, 320);
  const tips = (Array.isArray(v.tips) ? v.tips : []).flatMap((t: { at?: unknown; tip?: unknown }) => {
    const tip = oneLine(t?.tip, 180);
    if (!tip) return [];
    const at = typeof t.at === "number" && Number.isFinite(t.at) && t.at >= 0 && t.at <= duration ? Math.round(t.at) : null;
    return [{ at, tip }];
  }).slice(0, 4);
  return summary || tips.length ? { summary, tips } : null;
}

/** The plain line under the score, when no model could be asked. */
export function fallbackSummary(r: CurveRead): string {
  if (r.weakOpening) return `The first 3 seconds are where people decide, and this opening is weaker than most clips. Lead with your strongest moment (${sec(r.peak.at)}).`;
  if (r.falls.length) return `It opens well. Attention falls at ${r.falls.map((x) => sec(x.at)).join(", ")}: tighten or cut there.`;
  return "It opens well and holds attention through. Keep it tight.";
}

/** The check in a few words, the first thing its page says: a slow start beats everything, then where it loses people, else strong. */
export function verdictOf(r: CurveRead): { word: string; line: string } {
  if (r.weakOpening) return { word: "Slow start", line: "The first 3 seconds are where people decide, and this opening is weaker than most." };
  if (r.falls.length) return { word: `Loses them at ${sec(r.falls[0]!.at)}`, line: "It opens well, then attention drops." };
  return { word: "Strong", line: "It opens well and holds attention through." };
}
