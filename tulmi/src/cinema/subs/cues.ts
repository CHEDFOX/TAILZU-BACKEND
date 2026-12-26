/**
 * THE SUBTITLER'S CRAFT, AS CODE (docs/subtitles.md "How a cue is made"). Pure: no models, no ffmpeg, no clock.
 *
 * The recogniser gives every word with the moment it starts and ends. Turning those into subtitles is a craft with rules a broadcaster
 * would check, and every one of them is here rather than asked of a model:
 *
 *   cuesOf(words, o)      the words into cues: one speaker each, never across a long pause, at most two lines of `line` characters and
 *                         7 seconds, broken where a reader would break them (a sentence's end, then a comma or a pause, never after
 *                         "the"): the best set of breaks over each stretch of speech, not the first that fits
 *   snapToVoice(cues, v)  each cue's edges moved onto the voice itself where the sound shows it starts or stops a moment off
 *   timeCues(cues, o)     on screen long enough to read (5/6 s at least, more for a long cue), never over the next one, gaps closed when
 *                         they would only flicker, two frames apart, frame-accurate for a video
 *   wrap(text, line)      a cue into at most two (or `lines`) balanced lines, broken after punctuation and never after a little word
 *   srtOf / vttOf / assOf the files: SubRip and WebVTT for any editor or player, ASS for drawing them into the picture (styled for the
 *                         picture's shape: a vertical clip's captions sit higher, clear of the app's buttons)
 *   readingRate(cues)     how fast they read, for the checks
 *
 * Times are seconds from the start. Lengths count what a reader sees (code points), with CJK counted at its own, shorter, line length.
 */
import type { Word } from "../dub/types.js";

/** One subtitle: on screen from `start` to `end`, saying `text` (lines broken with "\n"). */
export interface Cue {
  n: number;
  start: number;
  end: number;
  text: string;
  speaker: string;
  /** When the words are spoken: where the cue is anchored, kept so a translation keeps the original's timing exactly. */
  said: { from: number; to: number };
}

// --------------------------------------------------------------------------------------------------------------------- the rules

/** The longest line, in characters: the broadcast standard for alphabetic scripts, and for Chinese, Japanese and Korean. */
export const LINE_CHARS = 42;
export const LINE_CHARS_CJK = 16;
/** A vertical video is narrower: shorter lines, so two lines still fit across it. */
export const LINE_CHARS_TALL = 30;
export const LINE_CHARS_TALL_CJK = 12;
/** The most lines in a cue. */
export const MAX_LINES = 2;
/** The shortest a cue stays on screen (20 frames at 24 fps), and the longest. */
export const MIN_SECONDS = 5 / 6;
export const MAX_SECONDS = 7;
/** How fast a cue may ask to be read, characters a second: adult reading speed, and its CJK equivalent. */
export const READ_CPS = 17;
export const READ_CPS_CJK = 9;
/** The gap between two cues (two frames at 24 fps): the eye sees a change, not one cue sliding into the next. */
export const GAP = 2 / 24;
/** A gap shorter than this is closed to GAP: a blink of nothing between two cues is a flicker, not a pause. */
export const CLOSE_GAP = 0.5;
/** A pause this long always ends a cue: words after it are a new thought. */
export const HARD_PAUSE = 1.2;
/** A cue may stay up this long after its last word, when nothing follows: time to finish reading. */
export const LINGER = 0.6;
/** How far a cue's edge may move onto where the sound shows the voice really starts (earlier) or stops (later). */
export const SNAP_IN = 0.25;
export const SNAP_OUT = 0.3;

const SENTENCE_END = /[.?!।॥。？！…]["'”’)\]]*$/;
const CLAUSE_END = /[,;:，、；：–—]["'”’)\]]*$/;
const CJK_CHAR = /[぀-ヿ㐀-鿿가-힯豈-﫿]/;
/** Words a line or a cue should not end on (English, the commonest case): breaking after them strands the phrase they start. */
const LITTLE = new Set(["a", "an", "the", "of", "to", "in", "on", "at", "for", "and", "but", "or", "with", "by", "from", "my", "your", "his", "her", "our", "their", "its", "is", "are", "was", "i", "we", "you", "that", "this", "if", "so", "as"]);

const len = (s: string): number => [...s].length;
const round = (x: number): number => Math.round(x * 1000) / 1000;

/** Whether text is mostly Chinese, Japanese or Korean (no spaces between words; shorter lines). */
export function isCjk(text: string): boolean {
  const chars = [...text.replace(/\s/g, "")];
  if (chars.length === 0) return false;
  return chars.filter((c) => CJK_CHAR.test(c)).length / chars.length > 0.5;
}

/** The longest line for a language's text and the picture's shape. */
export function lineFor(o: { cjk: boolean; tall: boolean }): number {
  return o.cjk ? (o.tall ? LINE_CHARS_TALL_CJK : LINE_CHARS_CJK) : o.tall ? LINE_CHARS_TALL : LINE_CHARS;
}

/** Words joined as they are written: no space inside CJK, none before punctuation. */
export function joinWords(ws: readonly { text: string }[]): string {
  let s = "";
  for (const w of ws) {
    const t = w.text.trim();
    if (!t) continue;
    const glue = s === "" || (CJK_CHAR.test(t[0]!) && CJK_CHAR.test(s.slice(-1))) || /^[.,!?;:%)\]}…।，。、？！；：]/.test(t) ? "" : " ";
    s += glue + t;
  }
  return s.replace(/\s+/g, " ").trim();
}

/** What it costs to end a cue (or a line) after this word, before the next: 0 at a sentence's end, more the worse the place. */
function breakCost(w: Word, next: Word | undefined): number {
  if (!next) return 0;
  const t = w.text.trim();
  const pause = next.start - w.end;
  if (SENTENCE_END.test(t)) return 0;
  let c = CLAUSE_END.test(t) ? 2 : 6;
  if (pause >= 0.25) c = Math.min(c, pause >= 0.5 ? 1 : 3);
  if (LITTLE.has(t.toLowerCase().replace(/[^\p{L}']/gu, ""))) c += 4;
  return c;
}

// --------------------------------------------------------------------------------------------------------------------- the cues

/**
 * The words into cues. First into stretches nobody would join (another speaker, a long pause), then each stretch into the set of cues
 * that reads best: every cue fits (two lines, seven seconds), breaks fall where a reader would put them, cues are not needlessly many or
 * so short they flash, and none asks to be read faster than people read. Found exactly (dynamic programming over the break points).
 */
export function cuesOf(words: readonly Word[], o: { line: number; cps?: number }): Cue[] {
  const ws = words.filter((w) => w.text.trim() && Number.isFinite(w.start) && Number.isFinite(w.end)).map((w) => ({ ...w, end: Math.max(w.start, w.end) }));
  const stretches: Word[][] = [];
  let cur: Word[] = [];
  for (const w of ws) {
    const prev = cur[cur.length - 1];
    if (prev && (w.speaker !== prev.speaker || w.start - prev.end >= HARD_PAUSE)) { stretches.push(cur); cur = []; }
    cur.push(w);
  }
  if (cur.length) stretches.push(cur);

  const maxChars = o.line * MAX_LINES;
  const cps = o.cps ?? READ_CPS;
  const out: Cue[] = [];
  for (const s of stretches) {
    // best[j]: the least cost of cueing words [0, j); from[j]: where the last cue of that best starts.
    const n = s.length;
    const best = new Array<number>(n + 1).fill(Infinity);
    const from = new Array<number>(n + 1).fill(0);
    best[0] = 0;
    for (let j = 1; j <= n; j++) {
      for (let i = j - 1; i >= 0; i--) {
        const part = s.slice(i, j);
        const text = joinWords(part);
        const chars = len(text);
        const seconds = part[part.length - 1]!.end - part[0]!.start;
        const single = j - i === 1;
        if (!single && (chars > maxChars || seconds > MAX_SECONDS)) break;
        let cost = best[i]! + 1 + breakCost(s[j - 1]!, s[j]) * 1.5;
        // A cue a reader cannot keep up with, even given the time to its next word.
        const room = Math.max(seconds, MIN_SECONDS) + (s[j] ? Math.min(LINGER, s[j]!.start - part[part.length - 1]!.end) : LINGER);
        if (chars / room > cps) cost += (chars / room - cps) * 0.6;
        // A cue of a word or two that flashes by, when it could have joined its neighbour.
        if (chars < 12 && seconds < 0.6 && n > 1) cost += 2;
        // A long cue that runs on past a sentence's end inside it reads as two thoughts on one card.
        for (let k = i; k < j - 1; k++) if (SENTENCE_END.test(s[k]!.text.trim()) && s[k + 1]!.start - s[k]!.end > 0.3) cost += 1.5;
        if (cost < best[j]!) { best[j] = cost; from[j] = i; }
      }
    }
    const cuts: [number, number][] = [];
    for (let j = n; j > 0; j = from[j]!) cuts.unshift([from[j]!, j]);
    for (const [i, j] of cuts) {
      const part = s.slice(i, j);
      const a = part[0]!.start;
      const b = part[part.length - 1]!.end;
      out.push({ n: 0, start: round(a), end: round(b), text: wrap(joinWords(part), o.line), speaker: part[0]!.speaker, said: { from: round(a), to: round(b) } });
    }
  }
  out.sort((x, y) => x.start - y.start);
  out.forEach((c, i) => { c.n = i + 1; });
  return out;
}

/**
 * Each cue's edges onto the voice: where the sound (signal.ts activeSpans) shows the voice starts a moment before the recogniser's first
 * word, or stops a moment after its last, the cue starts or stops with it. Only a voice edge close by moves a cue, and never past its
 * neighbours; under music the sound rarely shows an edge, and nothing moves.
 */
export function snapToVoice(cues: readonly Cue[], voice: readonly { from: number; to: number }[]): Cue[] {
  const starts = voice.map((v) => v.from);
  const ends = voice.map((v) => v.to);
  const nearest = (list: readonly number[], t: number, before: number, after: number): number | null => {
    let pick: number | null = null;
    for (const x of list) if (x >= t - before && x <= t + after && (pick === null || Math.abs(x - t) < Math.abs(pick - t))) pick = x;
    return pick;
  };
  return cues.map((c, i) => {
    const prev = cues[i - 1];
    const next = cues[i + 1];
    let a = c.start;
    let b = c.end;
    const s = nearest(starts, c.start, SNAP_IN, 0.1);
    if (s !== null && (!prev || s > prev.said.to + GAP)) a = Math.max(0, s);
    const e = nearest(ends, c.end, 0.1, SNAP_OUT);
    if (e !== null && (!next || e < next.said.from - GAP)) b = e;
    if (b - a < 0.2) { a = c.start; b = c.end; }
    return { ...c, start: round(a), end: round(b), said: { from: round(a), to: round(b) } };
  });
}

/**
 * The cues' times as a viewer gets them: each up at least long enough to read (and 5/6 s), lingering a little after its words when
 * nothing follows, never over the next, a gap too short to be a pause closed to two frames, and, for a video, on frame boundaries.
 */
export function timeCues(cues: readonly Cue[], o: { total: number; fps?: number; cps?: number }): Cue[] {
  const cps = o.cps ?? READ_CPS;
  const out = cues.map((c) => ({ ...c }));
  for (let i = 0; i < out.length; i++) {
    const c = out[i]!;
    const next = out[i + 1];
    const chars = len(c.text.replace(/\n/g, " "));
    const want = Math.max(c.said.to, c.start + Math.max(MIN_SECONDS, chars / cps), Math.min(c.said.to + LINGER, c.start + MAX_SECONDS));
    let end = Math.min(want, c.start + Math.max(MAX_SECONDS, c.said.to - c.start), o.total > 0 ? o.total : Infinity);
    if (next) {
      const limit = next.start - GAP;
      if (end > limit || limit - end < CLOSE_GAP) end = limit;
    }
    c.end = Math.max(c.start + 0.2, end);
  }
  if (o.fps && o.fps > 0) {
    const f = 1 / o.fps;
    for (let i = 0; i < out.length; i++) {
      const c = out[i]!;
      c.start = Math.round(c.start / f) * f;
      c.end = Math.max(c.start + f, Math.round(c.end / f) * f);
      const prev = out[i - 1];
      if (prev && c.start < prev.end + f) prev.end = Math.max(prev.start + f, c.start - Math.max(f, Math.round(GAP / f) * f));
    }
  }
  // Ends round up to the millisecond, so a cue given its minimum time keeps all of it.
  for (const c of out) { c.start = round(c.start); c.end = Math.ceil(c.end * 1000 - 1e-6) / 1000; }
  return out;
}

/**
 * A cue's text into balanced lines of at most `line` characters: one line when it fits; otherwise broken where it reads best (after
 * punctuation, never after a little word), the lines as even as they can be. CJK may break between any two characters.
 */
export function wrap(text: string, line: number, lines = MAX_LINES): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (len(t) <= line || lines <= 1) return t;
  const cjk = isCjk(t);
  const units = cjk ? [...t] : t.split(" ");
  const glue = cjk ? "" : " ";
  const n = units.length;
  if (n < 2) return t;
  // best[k][j]: least cost of the first j units in k lines.
  const cost = (i: number, j: number): number => {
    const s = units.slice(i, j).join(glue);
    const over = Math.max(0, len(s) - line);
    return over * 50 + (line - Math.min(line, len(s))) ** 2 / line;
  };
  const endCost = (j: number): number => {
    if (j >= n) return 0;
    const w = units[j - 1]!;
    if (SENTENCE_END.test(w)) return 0;
    if (CLAUSE_END.test(w)) return 1;
    if (!cjk && LITTLE.has(w.toLowerCase().replace(/[^\p{L}']/gu, ""))) return 12;
    if (cjk && /^[、。，？！」』）]/.test(units[j] ?? "")) return 30;
    return 4;
  };
  const maxLines = Math.min(lines, n);
  const best: number[][] = Array.from({ length: maxLines + 1 }, () => new Array<number>(n + 1).fill(Infinity));
  const from: number[][] = Array.from({ length: maxLines + 1 }, () => new Array<number>(n + 1).fill(0));
  best[0]![0] = 0;
  for (let k = 1; k <= maxLines; k++) {
    for (let j = 1; j <= n; j++) {
      for (let i = k - 1; i < j; i++) {
        if (best[k - 1]![i] === Infinity) continue;
        const c = best[k - 1]![i]! + cost(i, j) + endCost(j);
        if (c < best[k]![j]!) { best[k]![j] = c; from[k]![j] = i; }
      }
    }
  }
  let k = 1;
  for (let x = 2; x <= maxLines; x++) if (best[x]![n]! < best[k]![n]!) k = x;
  const parts: string[] = [];
  for (let j = n, kk = k; kk > 0; kk--) { const i = from[kk]![j]!; parts.unshift(units.slice(i, j).join(glue)); j = i; }
  return parts.join("\n");
}

/** How fast each cue asks to be read, characters a second, the fastest first: what the checks look at. */
export function readingRate(cues: readonly Cue[]): { n: number; cps: number }[] {
  return cues.map((c) => ({ n: c.n, cps: len(c.text.replace(/\n/g, "")) / Math.max(0.2, c.end - c.start) })).sort((a, b) => b.cps - a.cps);
}

// --------------------------------------------------------------------------------------------------------------------- the files

const two = (n: number, w = 2): string => String(n).padStart(w, "0");
const clock = (t: number, sep: "," | "."): string => {
  const ms = Math.max(0, Math.round(t * 1000));
  return `${two(Math.floor(ms / 3_600_000))}:${two(Math.floor((ms % 3_600_000) / 60_000))}:${two(Math.floor((ms % 60_000) / 1000))}${sep}${two(ms % 1000, 3)}`;
};
/** Text as a subtitle file may carry it: no blank line (it would end the cue), no stray markup. */
const clean = (s: string): string => s.replace(/\r/g, "").split("\n").map((l) => l.replace(/<[^>]*>/g, "").trim()).filter(Boolean).join("\n");

/** SubRip (.srt): what every editor, player and platform reads. */
export function srtOf(cues: readonly Cue[]): string {
  return cues.filter((c) => clean(c.text)).map((c, i) => `${i + 1}\n${clock(c.start, ",")} --> ${clock(c.end, ",")}\n${clean(c.text)}\n`).join("\n");
}

/** WebVTT (.vtt): for the web, HTML5 video and most platforms. */
export function vttOf(cues: readonly Cue[], language?: string): string {
  const head = `WEBVTT${language ? `\nLanguage: ${language.replace(/[^a-zA-Z-]/g, "")}` : ""}\n`;
  const body = cues.filter((c) => clean(c.text)).map((c, i) => `${i + 1}\n${clock(c.start, ".")} --> ${clock(c.end, ".")}\n${clean(c.text).replace(/-->/g, "→")}\n`).join("\n");
  return `${head}\n${body}`;
}

export const assClock = (t: number): string => {
  const cs = Math.max(0, Math.round(t * 100));
  return `${Math.floor(cs / 360_000)}:${two(Math.floor((cs % 360_000) / 6000))}:${two(Math.floor((cs % 6000) / 100))}.${two(cs % 100)}`;
};
/** Text as ASS draws it, and nothing else: braces would open an override, a backslash a command. */
export const assText = (s: string): string => clean(s).replace(/\\/g, "∖").replace(/\{/g, "(").replace(/\}/g, ")").replace(/\n/g, "\\N");

/** How captions are drawn into a picture of this size: the type size, the line length that fits, and how high they sit. */
export function captionLook(w: number, h: number, cjk: boolean): { size: number; line: number; marginV: number; marginH: number; outline: number } {
  const tall = h > w * 1.1;
  const size = Math.max(16, Math.round(tall ? w * 0.064 : h * 0.056));
  const marginH = Math.round(w * (tall ? 0.07 : 0.08));
  const usable = w - marginH * 2;
  const line = Math.max(8, Math.floor(usable / (size * (cjk ? 1.0 : 0.52))));
  // A vertical clip's lower fifth is under the app's buttons and caption: the subtitles sit above it.
  const marginV = Math.round(h * (tall ? 0.2 : 0.07));
  return { size, line, marginV, marginH, outline: Math.max(1.5, Math.round(size * 0.07 * 10) / 10) };
}

/**
 * Advanced SubStation (.ass), for drawing the subtitles into the picture: sized for the picture, white with a dark outline and a soft
 * shadow (readable on any footage), bottom-centred, higher on a vertical clip. Lines are re-broken for the width they will have.
 */
export function assOf(cues: readonly Cue[], o: { width: number; height: number; font?: string }): string {
  const cjk = isCjk(cues.map((c) => c.text).join(""));
  const look = captionLook(o.width, o.height, cjk);
  const font = (o.font ?? "Noto Sans").replace(/[,\n]/g, "");
  const events = cues.filter((c) => clean(c.text)).map((c) =>
    `Dialogue: 0,${assClock(c.start)},${assClock(c.end)},Sub,,0,0,0,,${assText(wrap(clean(c.text).replace(/\n/g, " "), look.line, 3))}`);
  return [
    "[Script Info]", "ScriptType: v4.00+", `PlayResX: ${o.width}`, `PlayResY: ${o.height}`, "WrapStyle: 0", "ScaledBorderAndShadow: yes", "YCbCr Matrix: None", "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: Sub,${font},${look.size},&H00FFFFFF,&H00FFFFFF,&H00101010,&H80000000,1,0,0,0,100,100,0,0,1,${look.outline},${Math.max(1, Math.round(look.size * 0.04))},2,${look.marginH},${look.marginH},${look.marginV},1`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ...events,
    "",
  ].join("\n");
}

/** A cue list from SubRip text (the person's own file, or ours read back), for the checks and for re-use. */
export function readSrt(srt: string): Cue[] {
  const out: Cue[] = [];
  const t = (s: string): number => { const m = /(\d+):(\d+):(\d+)[,.](\d+)/.exec(s); return m ? +m[1]! * 3600 + +m[2]! * 60 + +m[3]! + +m[4]!.padEnd(3, "0").slice(0, 3) / 1000 : NaN; };
  for (const block of srt.replace(/\r/g, "").split(/\n{2,}/)) {
    const lines = block.trim().split("\n");
    const at = lines.findIndex((l) => l.includes("-->"));
    if (at < 0) continue;
    const [a, b] = lines[at]!.split("-->").map((x) => t(x.trim()));
    if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
    const text = lines.slice(at + 1).join("\n").trim();
    if (text) out.push({ n: out.length + 1, start: a!, end: b!, text, speaker: "0", said: { from: a!, to: b! } });
  }
  return out;
}
