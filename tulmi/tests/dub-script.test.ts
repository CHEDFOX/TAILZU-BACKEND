/**
 * DUBBING'S SCRIPT (src/cinema/dub/script.ts): the transcript read whichever way a recogniser sends it, the lines, the budgets, the sync
 * editor's fit, the casting sample, the carve, the shots, the subtitles; and the pure readers in sound.ts and types.ts.
 */
import { describe, expect, it } from "vitest";
import {
  readTranscript, toLines, speakersOf, roomOf, budgetOf, fit, samplesFor, shotsFrom, referenceFor, directionOf, speechSpans, targetOf, REF_MIN, REF_MAX, assignShots, syncSpan, srtOf, heardFor,
  estimateUsd, DEFAULT_PRICES, MAX_TEMPO_ON, MAX_TEMPO_OFF, LINE_MAX,
} from "../src/cinema/dub/script.js";
import { readCuts, readSsim, isAudioExt } from "../src/cinema/dub/sound.js";
import { languageOf, languageCode, type Line, type Word } from "../src/cinema/dub/types.js";

const w = (text: string, start: number, end: number, speaker = "0"): Word => ({ text, start, end, speaker });
const line = (o: Partial<Line> & { start: number; end: number }): Line => ({ n: 1, speaker: "0", text: "x", on: false, ...o });

describe("readTranscript", () => {
  it("reads words with their own speakers, and drops sound tags", () => {
    const t = readTranscript({ language: "en", words: [
      { word: "Hello", start: 0, end: 0.4, speaker: "speaker_0" }, { word: "(laughs)", start: 0.4, end: 0.8 },
      { word: "there", start: 0.5, end: 0.9, speaker_id: 1 },
    ] });
    expect(t.words.map((x) => [x.text, x.speaker])).toEqual([["Hello", "0"], ["there", "1"]]);
    expect(t.language).toBe("en");
  });

  it("takes a word's speaker from the segment around it when the word has none", () => {
    const t = readTranscript({ segments: [{ start: 0, end: 1, speaker: "A" }, { start: 1, end: 2, speaker: "B" }],
      words: [{ word: "one", start: 0.1, end: 0.5 }, { word: "two", start: 1.2, end: 1.6 }] });
    expect(t.words.map((x) => x.speaker)).toEqual(["A", "B"]);
  });

  it("splits a segment at inline speaker tags, timed by each part's share of the letters", () => {
    const t = readTranscript({ text: "<|speaker:0|>Hi there <|speaker:1|>Hello", segments: [{ start: 0, end: 3, text: "<|speaker:0|>Hi there <|speaker:1|>Hello" }] });
    expect(t.words.map((x) => [x.text, x.speaker])).toEqual([["Hi there", "0"], ["Hello", "1"]]);
    expect(t.words[0]!.end).toBeCloseTo(3 * 8 / 13, 2);
    expect(t.words[1]!.end).toBe(3);
    expect(t.text).toBe("Hi there Hello");
  });

  it("carries the last tagged speaker into the next segment", () => {
    const t = readTranscript({ segments: [{ start: 0, end: 1, text: "<|speaker:1|>A" }, { start: 1, end: 2, text: "B" }] });
    expect(t.words.map((x) => x.speaker)).toEqual(["1", "1"]);
  });

  it("falls back to segments when there are no words, and is safe on junk", () => {
    expect(readTranscript({ segments: [{ start: "0", end: "2", text: "Whole line" }] }).words).toEqual([w("Whole line", 0, 2)]);
    expect(readTranscript(null).words).toEqual([]);
    expect(readTranscript({ words: "nope" }).words).toEqual([]);
  });
});

describe("toLines and speakers", () => {
  it("breaks on a change of speaker and on a pause", () => {
    const lines = toLines([w("a", 0, 0.5), w("b", 0.6, 1), w("c", 1.1, 1.5, "1"), w("d", 3, 3.5, "1")]);
    expect(lines.map((l) => [l.text, l.speaker])).toEqual([["a b", "0"], ["c", "1"], ["d", "1"]]);
    expect(lines.map((l) => l.n)).toEqual([1, 2, 3]);
  });

  it("breaks at a sentence's end once the line has run a while, and never runs past LINE_MAX", () => {
    const ws: Word[] = [];
    for (let i = 0; i < 40; i++) ws.push(w(i === 9 ? "end." : "word", i * 0.5, i * 0.5 + 0.45));
    const lines = toLines(ws);
    expect(lines[0]!.text.endsWith("end.")).toBe(true);
    for (const l of lines) expect(l.end - l.start).toBeLessThanOrEqual(LINE_MAX + 0.5);
  });

  it("joins a lone short scrap to the line before it", () => {
    const lines = toLines([w("Okay", 0, 0.5), w("so", 1.3, 1.5)]);
    expect(lines.map((l) => l.text)).toEqual(["Okay so"]);
  });

  it("joins CJK words without spaces and punctuation without a space before it", () => {
    expect(toLines([w("你好", 0, 0.3), w("世界", 0.35, 0.6)])[0]!.text).toBe("你好世界");
    expect(toLines([w("Hi", 0, 0.3), w(",", 0.3, 0.31), w("you", 0.35, 0.6)])[0]!.text).toBe("Hi, you");
  });

  it("labels speakers in the order they first speak, with their seconds", () => {
    const s = speakersOf([line({ speaker: "7", start: 0, end: 2 }), line({ speaker: "3", start: 2, end: 3 }), line({ speaker: "7", start: 3, end: 4 })]);
    expect(s).toEqual([{ id: "7", label: "Voice 1", seconds: 3 }, { id: "3", label: "Voice 2", seconds: 1 }]);
  });
});

describe("time", () => {
  it("gives a line the room before the next, less a breath, and never less than its own length", () => {
    const ls = [line({ start: 0, end: 2 }), line({ start: 3, end: 4 })];
    expect(roomOf(ls, 0, 10)).toBeCloseTo(2.92, 2);
    expect(roomOf(ls, 1, 10)).toBeCloseTo(6.92, 2);
    expect(roomOf([line({ start: 0, end: 2 }), line({ start: 1, end: 3 })], 0, 5)).toBe(2);
  });

  it("budgets by the target language's pace; an ON line gets only its slot", () => {
    const l = line({ start: 0, end: 2 });
    expect(budgetOf(l, 4, "en").chars).toBe(28);
    expect(budgetOf(l, 4, "ja").chars).toBe(16);
    expect(budgetOf({ ...l, on: true }, 4, "en").seconds).toBe(2);
    expect(budgetOf(l, 4, "en").seconds).toBe(2.7);
    expect(budgetOf(l, 4, "en").max).toBeGreaterThan(budgetOf(l, 4, "en").chars);
  });

  it("fits a take: as it is, sped up within the limit, slowed a touch for a short ON take, or back to the adapter", () => {
    expect(fit(1.8, { slot: 2, room: 3, on: false })).toEqual({ tempo: 1, fits: true });
    expect(fit(3.3, { slot: 2, room: 3, on: false })).toEqual({ tempo: 1.1, fits: true });
    const long = fit(5, { slot: 2, room: 3, on: false });
    expect(long.fits).toBe(false);
    expect(long.tempo).toBe(MAX_TEMPO_OFF);
    if (!long.fits) expect(long.over).toBeCloseTo(5 / MAX_TEMPO_OFF - 3, 2);
    const on = fit(2.5, { slot: 2, room: 4, on: true });
    expect(on.fits).toBe(true);
    expect(on.tempo).toBeLessThanOrEqual(MAX_TEMPO_ON);
    expect(fit(3, { slot: 2, room: 4, on: true }).fits).toBe(false);
    const short = fit(1, { slot: 2, room: 4, on: true });
    expect(short.tempo).toBeLessThan(1);
    expect(short.tempo).toBeGreaterThanOrEqual(0.9);
  });
});

describe("casting", () => {
  it("samples a speaker's longest solo lines, in order, under the cap", () => {
    const ls = [
      line({ n: 1, speaker: "A", start: 0, end: 5, text: "one" }),
      line({ n: 2, speaker: "B", start: 4, end: 6, text: "over" }),
      line({ n: 3, speaker: "A", start: 7, end: 10, text: "two" }),
      line({ n: 4, speaker: "A", start: 11, end: 11.5, text: "tiny" }),
      line({ n: 5, speaker: "A", start: 12, end: 20, text: "three" }),
    ];
    const s = samplesFor("A", ls);
    expect(s.text).toBe("two three");
    expect(s.spans[0]!.from).toBeCloseTo(6.95, 2);
    expect(s.seconds).toBe(11);
  });

  it("uses overlapped lines when a speaker has no solo ones", () => {
    const ls = [line({ speaker: "A", start: 0, end: 3, text: "a" }), line({ speaker: "B", start: 1, end: 2, text: "b" })];
    expect(samplesFor("A", ls).text).toBe("a");
  });
});

describe("the performance", () => {
  it("keeps a recogniser's sound tags as events with their times, not as words", () => {
    const t = readTranscript({ words: [{ word: "Ha", start: 0, end: 0.3 }, { word: "(laughs)", start: 0.3, end: 1.1 }, { word: "no", start: 1.2, end: 1.4 }] });
    expect(t.words.map((x) => x.text)).toEqual(["Ha", "no"]);
    expect(t.events).toEqual([{ text: "laughs", start: 0.3, end: 1.1 }]);
  });

  it("clones a line from that very line first, then the same person's nearest clear lines, within bounds", () => {
    const ls = [
      line({ n: 1, speaker: "A", start: 0, end: 3, text: "far" }),
      line({ n: 2, speaker: "A", start: 20, end: 22, text: "this" }),
      line({ n: 3, speaker: "B", start: 22.5, end: 24, text: "other" }),
      line({ n: 4, speaker: "A", start: 25, end: 28, text: "next" }),
      line({ n: 5, speaker: "A", start: 29, end: 31, text: "overlapped" }),
      line({ n: 6, speaker: "B", start: 30, end: 30.5, text: "over" }),
      line({ n: 7, speaker: "A", start: 60, end: 70, text: "too far" }),
    ];
    const r = referenceFor(ls[1]!, ls);
    expect(r.text).toBe("far this next");
    expect(r.seconds).toBeGreaterThanOrEqual(REF_MIN);
    expect(r.seconds).toBeLessThanOrEqual(REF_MAX);
    expect(r.spans[1]).toEqual({ from: 19.95, to: 22.1 });
  });

  it("directs from how the line was heard, else from the adapter's note", () => {
    expect(directionOf({ feel: { emotion: "angry", intensity: 5, delivery: "loud and clipped", sound: "" } })).toBe("very angry, loud and clipped");
    expect(directionOf({ feel: { emotion: "amused", intensity: 3, delivery: "", sound: "laughs" } })).toBe("amused, laughs");
    expect(directionOf({ direction: "warm" })).toBe("warm");
    expect(directionOf({ feel: { emotion: "sad [x]", intensity: 1, delivery: "", sound: "" } })).toBe("slightly sad x");
  });

  it("replaces the original voice only on the lines and on long unwritten speech, never on a laugh or a breath", () => {
    const ls = [line({ start: 1, end: 2 }), line({ start: 2.05, end: 3 }), line({ start: 8, end: 9 })];
    const active = [{ from: 0.9, to: 3.1 }, { from: 4, to: 4.3 }, { from: 5, to: 6.5 }, { from: 10, to: 11.5 }];
    const out = speechSpans(ls, active, [{ start: 10, end: 11.5 }]);
    expect(out).toEqual([{ from: 0.96, to: 3.04 }, { from: 5, to: 6.5 }, { from: 7.96, to: 9.04 }]);
  });

  it("gives an ON line only a little past its slot and an OFF line its room", () => {
    expect(targetOf({ slot: 2, room: 5, on: true })).toBeCloseTo(2.24, 5);
    expect(targetOf({ slot: 2, room: 5, on: false })).toBe(5);
  });
});

describe("shots", () => {
  it("drops flashes and cuts at the very edges", () => {
    const s = shotsFrom([0.2, 3, 3.3, 6, 9.8], 10);
    expect(s.map((x) => [x.start, x.end])).toEqual([[0, 3], [3, 6], [6, 10]]);
  });

  it("puts each line in the shot it overlaps most, ON where a speaking shot holds it", () => {
    const shots = shotsFrom([5], 10);
    shots[1]!.on = true;
    const ls = [line({ start: 1, end: 4 }), line({ start: 4.5, end: 8 }), line({ start: 4, end: 5.2 })];
    assignShots(ls, shots);
    expect(ls.map((l) => [l.shot, l.on])).toEqual([[1, false], [2, true], [1, false]]);
  });

  it("sends a short shot whole, a long one only around its ON takes, nothing without them", () => {
    const short = { n: 1, start: 0, end: 8, on: true };
    const take = (at: number, seconds: number) => ({ key: "k", seconds, tempo: 1, at, tries: 1 });
    const ls = [line({ start: 2, end: 4, on: true, take: take(2, 2) })];
    expect(syncSpan(short, ls)).toEqual({ from: 0, to: 8 });
    expect(syncSpan(short, [line({ start: 2, end: 4, on: true })])).toBeNull();
    const long = { n: 1, start: 0, end: 60, on: true };
    const lls = [line({ start: 30, end: 33, on: true, take: take(30, 3) })];
    expect(syncSpan(long, lls)).toEqual({ from: 29.7, to: 33.3 });
  });
});

describe("subtitles, hearing back, money", () => {
  it("writes an SRT cue for each recorded line", () => {
    const ls = [line({ start: 0, end: 2, dub: "Hola", take: { key: "k", seconds: 1.5, tempo: 1, at: 0.25, tries: 1 } }), line({ start: 3, end: 4, dub: "Nada" })];
    expect(srtOf(ls)).toBe("1\n00:00:00,250 --> 00:00:01,750\nHola\n");
  });

  it("hears a take from the words whose middle falls inside it", () => {
    const words = [w("uno", 0.9, 1.2), w("dos", 1.3, 1.6), w("tres", 3, 3.3)];
    expect(heardFor({ at: 1, seconds: 0.8 }, words)).toBe("uno dos");
  });

  it("estimates more for lip-sync than for sound alone", () => {
    const a = estimateUsd({ seconds: 60, video: true, lipSync: false, prices: DEFAULT_PRICES });
    const b = estimateUsd({ seconds: 60, video: true, lipSync: true, prices: DEFAULT_PRICES });
    expect(b - a).toBeCloseTo(60 * 0.8 * DEFAULT_PRICES.syncPerSecond, 3);
    expect(estimateUsd({ seconds: 60, video: false, lipSync: true, prices: DEFAULT_PRICES })).toBe(a);
  });
});

describe("readers", () => {
  it("reads cut times from showinfo and SSIM from its log", () => {
    expect(readCuts("[Parsed_showinfo_2] n:0 pts:123 pts_time:2.5 duration\n... pts_time:7.125")).toEqual([2.5, 7.125]);
    expect(readSsim("[Parsed_ssim_8] SSIM Y:0.91 All:0.873421 (8.9)")).toBeCloseTo(0.873, 3);
    expect(readSsim("nothing")).toBeNull();
    expect(isAudioExt("MP3")).toBe(true);
    expect(isAudioExt("mp4")).toBe(false);
  });

  it("reads a language from a name, a code or an alias, and a recogniser's codes", () => {
    expect(languageOf("Tamil")).toBe("ta");
    expect(languageOf("hi")).toBe("hi");
    expect(languageOf("mandarin")).toBe("zh");
    expect(languageOf("klingon")).toBeNull();
    expect(languageCode("hin")).toBe("hi");
    expect(languageCode("en-US")).toBe("en");
    expect(languageCode("xx")).toBe("");
  });
});
