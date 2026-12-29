/**
 * THE SUBTITLER'S CRAFT (src/cinema/subs/cues.ts): words into cues by the rules a broadcaster would check, the timing, the lines, the files.
 * Pure: no models, no ffmpeg.
 */
import { describe, expect, it } from "vitest";
import {
  assOf, captionLook, cuesOf, GAP, isCjk, LINE_CHARS, MAX_SECONDS, MIN_SECONDS, readingRate, readSrt, snapToVoice, srtOf, timeCues, vttOf, wrap, type Cue,
} from "../src/cinema/subs/cues.js";
import { partsOf } from "../src/cinema/subs/service.js";
import type { Word } from "../src/cinema/dub/types.js";

/** Words spoken at a natural pace from `at`, a short breath after each sentence. */
function speak(text: string, at = 0, speaker = "0"): Word[] {
  let t = at;
  return text.split(" ").map((w) => {
    const d = 0.18 + w.length * 0.04;
    const out = { text: w, start: t, end: t + d, speaker };
    t += d + (/[.!?]$/.test(w) ? 0.45 : 0.06);
    return out;
  });
}
const len = (s: string) => [...s].length;

describe("cuesOf: words into cues", () => {
  const words = speak("So we went down to the market early. It was packed, honestly, with people everywhere and the smell of fresh bread that morning. Then my brother said, let's just go home. Fine! We left.");
  const cues = cuesOf(words, { line: LINE_CHARS });

  it("keeps every word, once, in order", () => {
    expect(cues.map((c) => c.text.replace(/\n/g, " ")).join(" ")).toBe(words.map((w) => w.text).join(" "));
  });

  it("never makes a cue longer than two lines of 42 or seven seconds", () => {
    for (const c of cues) {
      const lines = c.text.split("\n");
      expect(lines.length).toBeLessThanOrEqual(2);
      for (const l of lines) expect(len(l)).toBeLessThanOrEqual(LINE_CHARS);
      expect(c.end - c.start).toBeLessThanOrEqual(MAX_SECONDS);
    }
  });

  it("breaks at a sentence's end rather than in the middle of a phrase", () => {
    expect(cues[0]!.text.replace(/\n/g, " ")).toBe("So we went down to the market early.");
    expect(cues.every((c) => !/\b(the|a|of|to|and)$/i.test(c.text.replace(/\n/g, " ")))).toBe(true);
  });

  it("starts a new cue for another speaker, and after a long pause", () => {
    const two = cuesOf([...speak("Are you coming?", 0, "0"), ...speak("Yes, give me a minute.", 1.2, "1")], { line: LINE_CHARS });
    expect(two.map((c) => c.speaker)).toEqual(["0", "1"]);
    const apart = cuesOf([...speak("Wait for it", 0), ...speak("there it is", 4)], { line: LINE_CHARS });
    expect(apart).toHaveLength(2);
  });

  it("anchors each cue on when its words are said", () => {
    expect(cues[0]!.start).toBe(words[0]!.start);
    expect(cues[0]!.said).toEqual({ from: cues[0]!.start, to: cues[0]!.end });
    expect(cues.map((c) => c.n)).toEqual(cues.map((_, i) => i + 1));
  });

  it("keeps a single word that is too long for any cue as a cue of its own", () => {
    const long = cuesOf([{ text: "x".repeat(100), start: 0, end: 1, speaker: "0" }], { line: LINE_CHARS });
    expect(long).toHaveLength(1);
  });
});

describe("snapToVoice: edges onto the voice", () => {
  const cue = (n: number, a: number, b: number): Cue => ({ n, start: a, end: b, text: "x", speaker: "0", said: { from: a, to: b } });

  it("moves an edge onto a voice edge close by, and not one far away", () => {
    const [c] = snapToVoice([cue(1, 1.0, 2.0)], [{ from: 0.85, to: 2.2 }]);
    expect(c!.start).toBe(0.85);
    expect(c!.end).toBe(2.2);
    const [far] = snapToVoice([cue(1, 1.0, 2.0)], [{ from: 0.4, to: 2.9 }]);
    expect([far!.start, far!.end]).toEqual([1.0, 2.0]);
  });

  it("never moves an edge past its neighbour's words", () => {
    const out = snapToVoice([cue(1, 0, 1.0), cue(2, 1.1, 2.0)], [{ from: 0, to: 2.0 }, { from: 0.95, to: 3 }]);
    expect(out[1]!.start).toBe(1.1);
  });
});

describe("timeCues: on screen long enough, never over the next", () => {
  const cue = (n: number, a: number, b: number, text = "Hi."): Cue => ({ n, start: a, end: b, text, speaker: "0", said: { from: a, to: b } });

  it("keeps a short cue up for at least 5/6 s, and a long one long enough to read", () => {
    const [c] = timeCues([cue(1, 1, 1.2)], { total: 10 });
    expect(c!.end - c!.start).toBeGreaterThanOrEqual(MIN_SECONDS - 1e-9);
    const text = "This line has quite a lot of words in it to read";
    const [d] = timeCues([cue(1, 0, 1, text)], { total: 10 });
    expect(d!.end - d!.start).toBeGreaterThanOrEqual(len(text) / 17 - 1e-9);
  });

  it("leaves two frames before the next cue, and closes a gap too short to be a pause", () => {
    const out = timeCues([cue(1, 0, 1.0), cue(2, 1.3, 2.5)], { total: 10 });
    expect(out[1]!.start - out[0]!.end).toBeCloseTo(GAP, 3);
    const apart = timeCues([cue(1, 0, 1.0), cue(2, 4, 5)], { total: 10 });
    expect(apart[0]!.end).toBeLessThan(2);
  });

  it("never runs past the end of the recording", () => {
    const [c] = timeCues([cue(1, 9.8, 9.9)], { total: 10 });
    expect(c!.end).toBeLessThanOrEqual(10);
  });

  it("puts every edge on a frame for a video, and never overlaps", () => {
    const out = timeCues([cue(1, 0.013, 1.01), cue(2, 1.2, 2.27), cue(3, 2.3, 3.3)], { total: 10, fps: 25 });
    for (const c of out) {
      expect(Math.abs(c.start * 25 - Math.round(c.start * 25))).toBeLessThan(0.01);
      expect(Math.abs(c.end * 25 - Math.round(c.end * 25))).toBeLessThan(0.01);
    }
    for (let i = 1; i < out.length; i++) expect(out[i]!.start).toBeGreaterThan(out[i - 1]!.end);
  });
});

describe("wrap: balanced lines", () => {
  it("keeps a line that fits on one line", () => {
    expect(wrap("Short and sweet.", 42)).toBe("Short and sweet.");
  });

  it("balances two lines and never ends a line on a little word", () => {
    const w = wrap("It was packed, honestly, with people everywhere and the smell of bread.", 42).split("\n");
    expect(w).toHaveLength(2);
    expect(Math.abs(len(w[0]!) - len(w[1]!))).toBeLessThan(20);
    expect(/\b(the|and|of|with)$/.test(w[0]!)).toBe(false);
  });

  it("breaks Chinese between characters, within its shorter line", () => {
    const w = wrap("我们早上很早就去了市场那里挤满了人到处都是新鲜面包的味道", 16).split("\n");
    expect(w.length).toBe(2);
    for (const l of w) expect(len(l)).toBeLessThanOrEqual(16);
    expect(isCjk(w[0]!)).toBe(true);
  });

  it("wraps Devanagari by words", () => {
    const w = wrap("यह एक बहुत लंबी पंक्ति है जिसे दो हिस्सों में तोड़ना ज़रूरी है ताकि पढ़ा जा सके", 42).split("\n");
    expect(w).toHaveLength(2);
    for (const l of w) expect(len(l)).toBeLessThanOrEqual(42);
  });
});

describe("the files", () => {
  const cues: Cue[] = [
    { n: 1, start: 0.52, end: 3.88, text: "So we went down\nto the market.", speaker: "0", said: { from: 0.52, to: 3.4 } },
    { n: 2, start: 3965.5, end: 3967.25, text: "A {tag} and a \\N and <i>html</i> -->", speaker: "0", said: { from: 3965.5, to: 3967 } },
  ];

  it("writes SubRip that reads back the same", () => {
    const srt = srtOf(cues);
    expect(srt).toContain("1\n00:00:00,520 --> 00:00:03,880\nSo we went down\nto the market.\n");
    expect(srt).toContain("01:06:05,500 --> 01:06:07,250");
    expect(srt).not.toContain("<i>");
    const back = readSrt(srt);
    expect(back.map((c) => [c.start, c.end])).toEqual([[0.52, 3.88], [3965.5, 3967.25]]);
  });

  it("writes WebVTT with its header, dots for milliseconds and no arrow inside a cue", () => {
    const vtt = vttOf(cues, "hi");
    expect(vtt.startsWith("WEBVTT\nLanguage: hi\n")).toBe(true);
    expect(vtt).toContain("00:00:00.520 --> 00:00:03.880");
    expect(vtt.split("\n").filter((l) => l.includes("-->"))).toHaveLength(2);
  });

  it("writes ASS sized for the picture, with nothing in the words able to act as markup", () => {
    const ass = assOf(cues, { width: 1920, height: 1080 });
    expect(ass).toContain("PlayResX: 1920");
    const dialogue = ass.split("\n").filter((l) => l.startsWith("Dialogue:"));
    expect(dialogue).toHaveLength(2);
    expect(dialogue[1]).not.toMatch(/\{|\}/);
    expect(dialogue[1]!.split(",,").pop()).not.toMatch(/\\N and/);
  });

  it("puts a vertical clip's subtitles higher and in shorter lines", () => {
    const wide = captionLook(1920, 1080, false);
    const tall = captionLook(1080, 1920, false);
    expect(tall.marginV / 1920).toBeGreaterThan(wide.marginV / 1080);
    expect(tall.line).toBeLessThan(wide.line);
    expect(captionLook(1920, 1080, true).line).toBeLessThan(wide.line);
  });

  it("measures how fast each cue reads", () => {
    const r = readingRate(cues);
    expect(r[0]!.cps).toBeGreaterThan(r[1]!.cps);
  });
});

describe("partsOf: a long recording heard in parts", () => {
  it("cuts each part at the quietest moment near its end, and covers the whole recording", () => {
    const hz = 50;
    const total = 1300;
    const env = new Float32Array(total * hz).fill(1);
    for (let i = 590 * hz; i < 590.6 * hz; i++) env[i] = 0;
    const parts = partsOf(env, hz, total);
    expect(parts[0]!.from).toBe(0);
    expect(parts[0]!.to).toBeGreaterThan(589.9);
    expect(parts[0]!.to).toBeLessThan(590.7);
    for (let i = 1; i < parts.length; i++) expect(parts[i]!.from).toBe(parts[i - 1]!.to);
    expect(parts[parts.length - 1]!.to).toBe(total);
    for (const p of parts) expect(p.to - p.from).toBeLessThanOrEqual(600);
  });
});
