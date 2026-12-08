/**
 * THE DUBBING SCRIPT, AND EVERY DECISION ABOUT TIME (docs/dubbing.md). Pure, so every rule here is a test (tests/dub-script.test.ts).
 *
 *   readTranscript   whatever the recogniser sent (words with speakers, segments with speakers, or speakers tagged inside the text) into
 *                    one shape: words, each with when and who
 *   toLines          the words into the lines a dubbing studio works in: one person, one breath of speech, broken where they pause, where a
 *                    sentence ends after a few seconds, or at twelve seconds whatever happens
 *   budgetOf         how long the adapted line may be: the seconds it has, at the target language's pace. An ON line (the mouth is seen)
 *                    must land close to the original's length; an OFF line may run into the silence after it
 *   samplesFor       the casting director's clip of each person's own voice, for the actor's voice to be cloned from: their longest lines
 *                    where nobody talks over them, up to SAMPLE_SECONDS
 *   fit              the sync editor's call on a take: as it is, sped up a little, or back to the adapter because it is too long to save
 *   referenceFor     what a line's take is cloned from: the person saying that very line, and their lines around it (the same emotion,
 *                    the same microphone), so the clone carries how they said it, not just what they sound like
 *   directionOf      the voice actor's direction, from how the original line was heard performed
 *   speechSpans      where the original voices are replaced in the mix; everywhere else the clip's own sound plays untouched
 *   shotsFrom        the cuts into shots; assignShots puts each line in its shot and marks it ON when its shot shows a mouth speaking
 *   syncSpan         the stretch of a shot sent to the lip-sync model: the shot, or around its lines when the shot is long
 *   srtOf            the subtitles, timed to where the dubbed lines are placed
 */
import type { Line, Shot, Speaker, Take, Word } from "./types.js";
import { LANGUAGES } from "./types.js";

/** A pause longer than this starts a new line, even mid-sentence. */
export const LINE_GAP = 0.7;
/** A sentence that ends after this long ends the line. */
export const SENTENCE_MIN = 3.5;
/** No line is longer than this: the adapter, the actor and the editor all work better on short lines. */
export const LINE_MAX = 12;
/** The most of one person's voice the actor's voice is cloned from. */
export const SAMPLE_SECONDS = 18;
/** A line shorter than this cannot be a sample on its own: too little of the voice. */
export const SAMPLE_MIN_LINE = 1.2;
/** How much a take may be sped up before it sounds hurried: less when the mouth is seen, where pace shows. */
export const MAX_TEMPO_ON = 1.15;
export const MAX_TEMPO_OFF = 1.25;
/** An ON line may run this much past the original before the mouth is visibly done and the voice is not. */
export const ON_SPILL = 1.12;
/** The gap kept before the next line starts. */
export const BREATH = 0.08;
/** How far the original is pulled down under a dubbed line when its voices could not be lifted out (0.12 is about -18 dB). */
export const CARVE_GAIN = 0.12;

const round = (x: number, d = 3): number => Math.round(x * 10 ** d) / 10 ** d;
const SENTENCE_END = /[.?!।॥。？！…]["'”’)]*$/;
const CJK = /^[぀-ヿ㐀-鿿가-힯豈-﫿]+[.,?!。、？！]*$/;
/** A recogniser's tag for a sound, not a word: "(laughs)", "[music]". */
const EVENT = /^[([].*[)\]]$/;

// --------------------------------------------------------------------------------------------------------------- the transcript

export interface Transcript { words: Word[]; language: string; text: string; events: { text: string; start: number; end: number }[] }

type RawWord = { word?: unknown; text?: unknown; start?: unknown; end?: unknown; speaker?: unknown; speaker_label?: unknown; speaker_id?: unknown };
type RawSegment = { text?: unknown; start?: unknown; end?: unknown; speaker?: unknown; speaker_label?: unknown };

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() && Number.isFinite(Number(v)) ? Number(v) : null);
const who = (o: { speaker?: unknown; speaker_label?: unknown; speaker_id?: unknown }): string | null => {
  for (const v of [o.speaker, o.speaker_label, o.speaker_id]) {
    if (typeof v === "number" && Number.isFinite(v)) return String(v);
    if (typeof v === "string" && v.trim()) return v.trim().replace(/^speaker[_\s-]*/i, "").slice(0, 24) || v.trim().slice(0, 24);
  }
  return null;
};
const TAG = /<\|speaker:([^|>]{1,24})\|>/g;

/** The recogniser's answer into words with times and speakers. A transcript with no speakers is all one speaker ("0"). */
export function readTranscript(raw: unknown): Transcript {
  const r = (raw ?? {}) as { words?: unknown; segments?: unknown; language?: unknown; text?: unknown };
  const words = Array.isArray(r.words) ? (r.words as RawWord[]) : [];
  const segments = Array.isArray(r.segments) ? (r.segments as RawSegment[]) : [];
  const text = typeof r.text === "string" ? r.text : "";
  const language = typeof r.language === "string" ? r.language : "";

  // Speakers tagged inside the text (Fish Audio: "<|speaker:0|> ... <|speaker:1|> ..."): each tagged part becomes one unit, timed by its
  // share of its segment's letters. The words array such a recogniser sends is not split where the text is, so it is not used.
  const tagged = segments.some((s) => typeof s.text === "string" && s.text.includes("<|speaker:"));
  if (tagged) {
    const out: Word[] = [];
    let current = "0";
    for (const s of segments) {
      const t = typeof s.text === "string" ? s.text : "";
      const a = num(s.start) ?? 0;
      const b = Math.max(a, num(s.end) ?? a);
      const parts: { speaker: string; text: string }[] = [];
      let last = 0;
      for (const m of t.matchAll(TAG)) {
        const before = t.slice(last, m.index).trim();
        if (before) parts.push({ speaker: current, text: before });
        current = m[1]!.trim();
        last = (m.index ?? 0) + m[0].length;
      }
      const tail = t.slice(last).trim();
      if (tail) parts.push({ speaker: current, text: tail });
      const letters = parts.reduce((n, p) => n + p.text.length, 0) || 1;
      let at = a;
      for (const p of parts) {
        const d = ((b - a) * p.text.length) / letters;
        out.push({ text: p.text, start: round(at), end: round(at + d), speaker: p.speaker });
        at += d;
      }
    }
    return { words: out.filter((w) => w.text), language, text: text.replace(TAG, " ").replace(/\s+/g, " ").trim(), events: [] };
  }

  const segSpeaker = (t: number): string | null => {
    for (const s of segments) {
      const a = num(s.start);
      const b = num(s.end);
      if (a !== null && b !== null && t >= a - 0.05 && t <= b + 0.05) return who(s);
    }
    return null;
  };
  const out: Word[] = [];
  const events: Transcript["events"] = [];
  for (const w of words) {
    const t = String(w.word ?? w.text ?? "").trim();
    const a = num(w.start);
    const b = num(w.end);
    if (!t || a === null) continue;
    if (EVENT.test(t)) {
      const what = t.slice(1, -1).trim().toLowerCase().slice(0, 40);
      if (what && b !== null && b > a) events.push({ text: what, start: a, end: b });
      continue;
    }
    const end = Math.max(a, b ?? a);
    out.push({ text: t, start: a, end, speaker: who(w) ?? segSpeaker((a + end) / 2) ?? "0" });
  }
  if (out.length === 0) {
    // No words: the segments are the units.
    for (const s of segments) {
      const t = String(s.text ?? "").trim();
      const a = num(s.start);
      const b = num(s.end);
      if (!t || a === null || b === null) continue;
      out.push({ text: t, start: a, end: Math.max(a, b), speaker: who(s) ?? "0" });
    }
  }
  out.sort((x, y) => x.start - y.start);
  return { words: out, language, text: text || out.map((w) => w.text).join(" "), events };
}

// ------------------------------------------------------------------------------------------------------------------- the lines

const joinWords = (ws: readonly Word[]): string => {
  let s = "";
  for (const w of ws) {
    const glue = s === "" || (CJK.test(w.text) && CJK.test(s.slice(-1))) || /^[.,!?;:%)\]}…।]/.test(w.text) ? "" : " ";
    s += glue + w.text;
  }
  return s.replace(/\s+/g, " ").trim();
};

/** The words into lines: one speaker each, broken at a pause, at a sentence's end once a line has run a while, and at LINE_MAX. */
export function toLines(words: readonly Word[]): Line[] {
  const groups: Word[][] = [];
  let cur: Word[] = [];
  for (const w of words) {
    const prev = cur[cur.length - 1];
    const startedAt = cur[0]?.start ?? w.start;
    const breakHere = prev && (
      w.speaker !== prev.speaker ||
      w.start - prev.end > LINE_GAP ||
      (SENTENCE_END.test(prev.text) && prev.end - startedAt >= SENTENCE_MIN) ||
      w.end - startedAt > LINE_MAX
    );
    if (breakHere) { groups.push(cur); cur = []; }
    cur.push(w);
  }
  if (cur.length) groups.push(cur);

  // A scrap (one short word on its own) joins the line before it when that is the same person and close.
  const merged: Word[][] = [];
  for (const g of groups) {
    const prev = merged[merged.length - 1];
    const short = g.length === 1 && g[0]!.end - g[0]!.start < 0.4;
    if (prev && short && prev[0]!.speaker === g[0]!.speaker && g[0]!.start - prev[prev.length - 1]!.end < 1.2 && g[0]!.end - prev[0]!.start <= LINE_MAX) {
      prev.push(...g);
    } else merged.push(g);
  }
  return merged.map((g, i) => ({ n: i + 1, speaker: g[0]!.speaker, start: round(g[0]!.start), end: round(g[g.length - 1]!.end), text: joinWords(g), on: false }));
}

/** The speakers, in the order they first speak, labelled for a person to read. */
export function speakersOf(lines: readonly Line[]): Speaker[] {
  const out = new Map<string, Speaker>();
  for (const l of lines) {
    const s = out.get(l.speaker) ?? { id: l.speaker, label: `Voice ${out.size + 1}`, seconds: 0 };
    s.seconds = round(s.seconds + (l.end - l.start), 2);
    out.set(l.speaker, s);
  }
  return [...out.values()];
}

// ---------------------------------------------------------------------------------------------------------------------- time

/** The time a line has before the next one starts (or the end), less a breath. */
export function roomOf(lines: readonly Line[], i: number, total: number): number {
  const l = lines[i]!;
  const next = lines.slice(i + 1).find((x) => x.start >= l.start + 0.01);
  const until = next ? next.start : Math.max(total, l.end);
  return round(Math.max(l.end - l.start, until - l.start - BREATH));
}

/** How long the adapted line may be, in characters of the target language and in seconds. */
export function budgetOf(line: Line, room: number, language: string): { seconds: number; chars: number; max: number } {
  const cps = LANGUAGES[language]?.cps ?? 14;
  const slot = Math.max(0.4, line.end - line.start);
  const seconds = line.on ? slot : Math.max(slot, Math.min(room, slot * 1.35));
  const chars = Math.max(2, Math.round(slot * cps));
  const max = Math.max(chars, Math.round((line.on ? slot * ON_SPILL : seconds) * cps * (line.on ? MAX_TEMPO_ON : MAX_TEMPO_OFF)));
  return { seconds: round(seconds, 2), chars, max };
}

export type Fit = { tempo: number; fits: true } | { tempo: number; fits: false; over: number };

/**
 * The sync editor's call on a take of `seconds` for a line with `slot` seconds and `room` before the next line. An ON line has to finish
 * close to where the mouth does; an OFF line may use the silence after it. Too long to speed up unnoticed: back to the adapter, with how
 * many seconds too long it is. Much shorter than an ON slot: slowed a touch, so the voice does not stop while the mouth goes on.
 */
/** The longest a take may run unhurried: an ON line to just past where the mouth stops, an OFF line into the silence after it. */
export function targetOf(o: { slot: number; room: number; on: boolean }): number {
  return o.on ? Math.min(o.room, o.slot * ON_SPILL) : o.room;
}

export function fit(seconds: number, o: { slot: number; room: number; on: boolean }): Fit {
  const target = targetOf(o);
  const max = o.on ? MAX_TEMPO_ON : MAX_TEMPO_OFF;
  if (seconds <= target) {
    if (o.on && seconds < o.slot * 0.7) return { tempo: round(Math.max(0.9, seconds / (o.slot * 0.85))), fits: true };
    return { tempo: 1, fits: true };
  }
  const tempo = seconds / target;
  if (tempo <= max) return { tempo: round(tempo), fits: true };
  return { tempo: max, fits: false, over: round(seconds / max - target, 2) };
}

/** The casting director's sample of one person: their longest lines with nobody over them, in the order said, up to SAMPLE_SECONDS. */
export function samplesFor(speaker: string, lines: readonly Line[]): { spans: { from: number; to: number }[]; text: string; seconds: number } {
  const clear = (l: Line): boolean => !lines.some((o) => o.speaker !== speaker && o.start < l.end && o.end > l.start);
  const mine = lines.filter((l) => l.speaker === speaker);
  const solo = mine.filter((l) => clear(l) && l.end - l.start >= SAMPLE_MIN_LINE);
  const pool = (solo.length ? solo : mine).slice().sort((a, b) => (b.end - b.start) - (a.end - a.start));
  const picked: Line[] = [];
  let total = 0;
  for (const l of pool) {
    if (total >= SAMPLE_SECONDS || picked.length >= 5) break;
    picked.push(l);
    total += l.end - l.start;
  }
  picked.sort((a, b) => a.start - b.start);
  return {
    spans: picked.map((l) => ({ from: round(Math.max(0, l.start - 0.05)), to: round(l.end + 0.1) })),
    text: picked.map((l) => l.text).join(" "),
    seconds: round(total, 2),
  };
}

// ------------------------------------------------------------------------------------------------------------ the performance

/** The least of a person's own voice a take is cloned from, and the most. */
export const REF_MIN = 6;
export const REF_MAX = 14;
/** How far from the line the same person's lines may be taken from for its reference (the same scene, the same mood). */
export const REF_REACH = 25;

/**
 * The reference a line's take is cloned from: the line itself (how they said THIS line: the emotion, the energy, the microphone), then
 * the same person's nearest other lines, nearest first, until there is REF_MIN seconds of them, never more than REF_MAX. Lines with
 * somebody else over them are passed over: a reference must be one voice. Spans in the order said, with what they say.
 */
export function referenceFor(line: Line, lines: readonly Line[]): { spans: { from: number; to: number }[]; text: string; seconds: number } {
  const clear = (l: Line): boolean => !lines.some((o) => o.speaker !== l.speaker && o.start < l.end && o.end > l.start);
  const near = lines
    .filter((l) => l.speaker === line.speaker && clear(l) && Math.abs(l.start - line.start) <= REF_REACH)
    .sort((a, b) => (a === line ? -1 : b === line ? 1 : Math.abs(a.start - line.start) - Math.abs(b.start - line.start)));
  const picked: Line[] = [];
  let total = 0;
  for (const l of near) {
    if (total >= REF_MIN) break;
    const len = l.end - l.start;
    if (total > 0 && total + len > REF_MAX) continue;
    picked.push(l);
    total += len;
  }
  picked.sort((a, b) => a.start - b.start);
  return {
    spans: picked.map((l) => ({ from: round(Math.max(0, l.start - 0.05)), to: round(l.end + 0.1) })),
    text: picked.map((l) => l.text).join(" "),
    seconds: round(total, 2),
  };
}

/**
 * The voice actor's direction for a take: how the original line was heard said (its emotion at its strength, its delivery, a sound made
 * in it), or the adapter's note when it was not heard. Words only, short: the voice model reads it in square brackets before the line.
 */
export function directionOf(line: Pick<Line, "feel" | "direction">): string {
  const f = line.feel;
  if (!f || !f.emotion) return (line.direction ?? "").slice(0, 60);
  const strength = f.intensity >= 5 ? "very " : f.intensity <= 1 ? "slightly " : "";
  const parts = [`${strength}${f.emotion}`, f.delivery, f.sound ? `${f.sound}` : ""].map((x) => x.trim()).filter(Boolean);
  return parts.join(", ").replace(/[[\]<>]/g, "").slice(0, 80);
}

/** A stretch of voice the recogniser wrote nothing for and no sound tag explains, longer than this, is speech it missed: replaced too. */
export const UNHEARD_MIN = 0.8;

/**
 * Where the original voices are replaced: every line (a little either side, for the ends of words), and every longer stretch of voice
 * that no line and no sound tag covers. Everything else - a breath, a laugh, a gasp between the lines, the music, the room - plays from
 * the original untouched. Merged and in order.
 */
export function speechSpans(lines: readonly Line[], active: readonly { from: number; to: number }[], events: readonly { start: number; end: number }[]): { from: number; to: number }[] {
  const pad = 0.04;
  const covered = (s: { from: number; to: number }, list: readonly { from: number; to: number }[]): boolean => list.some((x) => x.from < s.to && x.to > s.from);
  const lineSpans = lines.map((l) => ({ from: Math.max(0, l.start - pad), to: l.end + pad }));
  const evs = events.map((e) => ({ from: e.start, to: e.end }));
  const missed = active.filter((a) => a.to - a.from >= UNHEARD_MIN && !covered(a, lineSpans) && !covered(a, evs));
  const all = [...lineSpans, ...missed].sort((a, b) => a.from - b.from);
  const out: { from: number; to: number }[] = [];
  for (const s of all) {
    const last = out[out.length - 1];
    if (last && s.from <= last.to + 0.05) last.to = Math.max(last.to, s.to);
    else out.push({ ...s });
  }
  return out.map((s) => ({ from: round(s.from), to: round(s.to) }));
}

// -------------------------------------------------------------------------------------------------------------------- shots

/** The cuts into shots, a cut closer than `min` to the one before it dropped (a flash, not a shot). */
export function shotsFrom(cuts: readonly number[], total: number, min = 0.6): Shot[] {
  const at = [...cuts].filter((c) => c > min && c < total - min).sort((a, b) => a - b);
  const kept: number[] = [];
  for (const c of at) if (c - (kept[kept.length - 1] ?? 0) >= min) kept.push(c);
  const edges = [0, ...kept, total];
  return edges.slice(0, -1).map((a, i) => ({ n: i + 1, start: round(a), end: round(edges[i + 1]!), on: false }));
}

/** Each line in the shot it overlaps most, and ON when that shot (or another it runs into) shows a mouth speaking. */
export function assignShots(lines: Line[], shots: readonly Shot[]): void {
  for (const l of lines) {
    let best: Shot | null = null;
    let most = -1;
    let on = false;
    for (const s of shots) {
      const o = Math.min(l.end, s.end) - Math.max(l.start, s.start);
      if (o > most) { most = o; best = s; }
      if (o > 0.25 && s.on) on = true;
    }
    if (best) l.shot = best.n;
    l.on = on;
  }
}

/** The longest stretch sent to a lip-sync model in one go. */
export const SYNC_MAX = 20;

/** What of a shot is sent to be lip-synced: all of it, or when it is long, from just before its first ON line to just after its last. */
export function syncSpan(shot: Shot, lines: readonly Line[]): { from: number; to: number } | null {
  const mine = lines.filter((l) => l.on && l.take && Math.min(l.end, shot.end) - Math.max(l.start, shot.start) > 0.25);
  if (mine.length === 0) return null;
  if (shot.end - shot.start <= SYNC_MAX) return { from: shot.start, to: shot.end };
  const from = Math.max(shot.start, Math.min(...mine.map((l) => l.take!.at)) - 0.3);
  const to = Math.min(shot.end, from + SYNC_MAX, Math.max(...mine.map((l) => l.take!.at + l.take!.seconds)) + 0.3);
  return to - from >= 1 ? { from: round(from), to: round(to) } : null;
}

// ----------------------------------------------------------------------------------------------------------------- subtitles

const stamp = (t: number): string => {
  const ms = Math.max(0, Math.round(t * 1000));
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(ms % 1000, 3)}`;
};

/** The dub's subtitles, each line on screen while its take plays. */
export function srtOf(lines: readonly Line[]): string {
  const cues = lines.filter((l) => l.dub && l.take).map((l) => ({ a: l.take!.at, b: l.take!.at + Math.max(0.8, l.take!.seconds), t: l.dub! }));
  return cues.map((c, i) => `${i + 1}\n${stamp(c.a)} --> ${stamp(c.b)}\n${c.t}\n`).join("\n");
}

/** Where each take sits: at its line's start. */
export function placeOf(line: Line): number {
  return line.start;
}

/** What the dubbing director heard a placed take say, from a transcript of the whole dubbed voice track. */
export function heardFor(take: Pick<Take, "at" | "seconds">, words: readonly Word[]): string {
  const a = take.at - 0.2;
  const b = take.at + take.seconds + 0.2;
  return joinWords(words.filter((w) => (w.start + w.end) / 2 >= a && (w.start + w.end) / 2 <= b));
}

// ------------------------------------------------------------------------------------------------------------------- money

/** What a dub is expected to cost, in dollars, before it starts: what the caps are checked against. */
export function estimateUsd(o: { seconds: number; video: boolean; lipSync: boolean; prices: DubPrices }): number {
  const speechSeconds = o.seconds * 0.8;
  const chars = speechSeconds * 15 * 1.3; // one rewrite in three
  const usd = o.seconds * o.prices.separatePerSecond +
    o.seconds * o.prices.sttPerSecond * 2 + // the original, and the dub heard back
    chars * o.prices.ttsPerChar +
    0.05 + // the adapter and the spotter
    (o.video && o.lipSync ? speechSeconds * o.prices.syncPerSecond : 0);
  return round(usd, 4);
}

export interface DubPrices { separatePerSecond: number; sttPerSecond: number; ttsPerChar: number; syncPerSecond: number }

/** What we assume until OpenRouter's lists say otherwise (December 2026). */
export const DEFAULT_PRICES: DubPrices = { separatePerSecond: 0.0025, sttPerSecond: 0.0000611, ttsPerChar: 0.000015, syncPerSecond: 0.1 };
