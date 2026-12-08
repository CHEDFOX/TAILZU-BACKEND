/**
 * THE DUBBING STUDIO, RUN (src/cinema/dub/service.ts) over fake ports: no ffmpeg, no models. The sound fakes carry what they were made
 * from in their bytes, so each step can be checked by what reached the next.
 *
 *   an audio dub end to end (separated, transcribed, adapted, cast, recorded, heard back, mixed), and the row's life on the way
 *   the carve when the voices cannot be lifted out; a line too long, back to the adapter once; a line heard wrong, retaken once
 *   a video with lip-sync: the speaking shot synced and spliced in; a synced shot that is a different picture, kept; the spend cap
 *   resuming from a saved step; already in that language; out of credit; one dub at a time
 */
import { describe, expect, it } from "vitest";
import { MemoryTable } from "../src/botsBots/rows.js";
import { MediaError } from "../src/cinema/openrouter.js";
import { DubService, DubError, keysOf, type DubDeps } from "../src/cinema/dub/service.js";
import { DEFAULT_PRICES } from "../src/cinema/dub/script.js";
import type { DubRow } from "../src/cinema/dub/types.js";

const OWNER = "00000000-0000-4000-8000-000000000001";
const ORIGINAL = {
  language: "en",
  words: [
    { word: "Hello", start: 0, end: 0.4, speaker: "0" }, { word: "there", start: 0.45, end: 0.9, speaker: "0" }, { word: "my", start: 0.95, end: 1.2, speaker: "0" }, { word: "friend.", start: 1.25, end: 1.8, speaker: "0" },
    { word: "Good", start: 2.5, end: 2.8, speaker: "1" }, { word: "to", start: 2.85, end: 3.0, speaker: "1" }, { word: "see", start: 3.05, end: 3.4, speaker: "1" }, { word: "you.", start: 3.45, end: 4.0, speaker: "1" },
    { word: "Let", start: 5, end: 5.3, speaker: "0" }, { word: "us", start: 5.35, end: 5.6, speaker: "0" }, { word: "go", start: 5.65, end: 6.0, speaker: "0" }, { word: "now.", start: 6.05, end: 6.5, speaker: "0" },
  ],
};
const DUBBED: Record<number, string> = { 1: "hola mi amigo", 2: "que bueno verte", 3: "vamos ahora" };

interface Opts {
  kind?: "audio" | "video";
  separate?: boolean;
  language?: string;
  /** Seconds a take of this text lasts, at tempo 1 (default 1). */
  lengths?: Record<string, number>;
  /** Hearing back: these texts are not heard the first time. */
  mumble?: string[];
  /** The lip-sync model redrew the whole frame instead of only the mouth. */
  reframed?: boolean;
  /** The finished picture's likeness to the original (the last check). */
  verify?: number;
  /** The separated bed is nothing like the original. */
  badBed?: boolean;
  maxPaise?: number;
  noCredit?: boolean;
  tightTo?: string;
}

function rig(o: Opts = {}) {
  const table = new MemoryTable<DubRow>();
  const files = new Map<string, Buffer>();
  const calls = { transcribe: 0, heardBack: 0, speak: [] as string[], adapt: 0, tighten: 0, spot: 0, mixDown: [] as Array<{ bed: boolean; speech: number }>, finish: [] as number[], listen: 0, shaped: [] as number[], speeds: [] as number[], sync: 0, published: 0, notified: 0, charged: 0 };
  const mumbled = new Set<string>();
  const seconds = 10;
  const video = (o.kind ?? "audio") === "video";
  const tell = (b: Buffer): string => b.toString("utf8");

  const deps: DubDeps = {
    table,
    source: async (owner, media) => (owner === OWNER && media === "m1" ? { data: Buffer.from("upload"), name: "Talk", ext: video ? "mp4" : "mp3", kind: video ? "video" : "audio" } : null),
    files: {
      put: async (k, d) => { files.set(k, d); },
      get: async (k) => files.get(k) ?? null,
      drop: async (k) => { files.delete(k); },
      link: (k) => `https://x.test/${k}`,
      key: (owner, dub, name, type) => `u/${owner}/cinema/dubs/${dub}/${name}.${type.split("/")[1]}`,
    },
    speech: {
      transcribe: async (_m, a) => {
        if (o.noCredit) throw new MediaError("no_credit", "no credit", 402);
        const s = tell(a.audio);
        if (!s.startsWith("ears:[")) { calls.transcribe += 1; return { raw: { ...ORIGINAL, language: o.language ?? "en" }, usd: 0.001 }; }
        // Hearing back: each placed take's words, spread over its first second.
        calls.heardBack += 1;
        const placed = JSON.parse(s.slice(5)) as Array<{ t: string; at: number }>;
        const words = placed.flatMap((p) => {
          if (o.mumble?.includes(p.t) && !mumbled.has(p.t)) { mumbled.add(p.t); return []; }
          const ws = p.t.split(" ");
          return ws.map((x, i) => ({ word: x, start: p.at + i * 0.2, end: p.at + i * 0.2 + 0.15 }));
        });
        return { raw: { words }, usd: 0.001 };
      },
      speak: async (_m, a) => {
        calls.speak.push(a.text);
        if (a.speed) calls.speeds.push(a.speed);
        // Asked to speak faster, the voice says it faster: a shorter take.
        return { bytes: Buffer.from(a.speed ? `${a.text}|fast` : a.text), usd: 0.002 };
      },
      separate: async () => {
        if (!o.separate) throw new MediaError("failed", "no", 500);
        return { voice: Buffer.from("voices"), others: [Buffer.from("music"), Buffer.from("effects")], usd: 0.01 };
      },
    },
    sound: {
      source: async (b) => {
        const s = tell(b);
        const m = /^(?:clip|synced):([0-9.]+)$/.exec(s);
        if (m) return { format: "mp4", seconds: Number(m[1]), width: 640, height: 360, hasAudio: false };
        if (s.startsWith("final:")) return { format: "mp4", seconds, width: 640, height: 360, hasAudio: true };
        return { format: video ? "mp4" : "mp3", seconds, width: video ? 640 : 0, height: video ? 360 : 0, hasAudio: true };
      },
      soundOf: async () => Buffer.from("mix"),
      forEars: async (b) => Buffer.from(`ears:${tell(b)}`),
      pcm: async (b, _ext, rate = 16000) => {
        // A sound whose loudness rises and falls (so envelopes can be lined up); the bed's parts add up to the original.
        const s = tell(b);
        const n = Math.round((/^take|^[a-z ]+(\|fast)?$/.test(s) && !["upload", "voices", "music", "effects", "mix"].includes(s) ? 1 : seconds) * rate);
        const out = new Float32Array(n);
        const part = s === "music" || s === "effects" ? 0.5 : 1;
        for (let i = 0; i < n; i++) {
          const t = i / rate;
          // The separated voices are silent between the lines, as a real voice track is.
          const quiet = s === "voices" && !ORIGINAL.words.some((w) => t >= w.start - 0.05 && t <= w.end + 0.05);
          out[i] = quiet ? 0 : o.badBed && part < 1 ? Math.sin(i * 12.9898) * 0.1 : part * 0.1 * (1 + Math.sin(2 * Math.PI * 0.7 * t)) * Math.sin(2 * Math.PI * 220 * t);
        }
        return out;
      },
      pieces: async (_b, list) => list.map(() => Buffer.from("piece")),
      shape: async (b, gain) => { calls.shaped.push(gain); return b; },
      spans: async (b, list) => Buffer.from(`${tell(b)}@${list.map((x) => `${x.from}-${x.to}`).join(",")}`),
      tidy: async (b, tempo = 1) => {
        const [text, fast] = tell(b).split("|");
        const base = o.lengths?.[text!] ?? 1;
        return { bytes: Buffer.from(text!), seconds: (fast ? base * 0.8 : base) / tempo };
      },
      track: async (placed) => Buffer.from(JSON.stringify(placed.map((p) => ({ t: tell(p.bytes), at: p.at })))),
      mixDown: async (a) => { calls.mixDown.push({ bed: !!a.bed?.length, speech: a.speech.length }); return { master: Buffer.from("master"), mp3: Buffer.from("mixed") }; },
      cuts: async () => [5],
      stills: async (_v, times) => times.map(() => Buffer.from("frame")),
      clipOf: async (_v, from, to) => Buffer.from(`clip:${to - from}`),
      analyse: async () => (o.reframed
        ? { offset: 0, box: { x: 0, y: 0, w: 1, h: 1 }, outside: 0, stray: 0, noise: 20 }
        : { offset: 1, box: { x: 0.4, y: 0.55, w: 0.2, h: 0.2 }, outside: 0.8, stray: 0.01, noise: 1 }),
      likeness: async () => o.verify ?? 0.99,
      finish: async (_v, a, m) => { calls.finish.push(m.mouths.length); return Buffer.from(`final:${tell(a)}:${m.mouths.length}`); },
    },
    video: {
      start: async (a) => {
        calls.sync += 1;
        const clip = files.get(String(a.source?.url).replace("https://x.test/", ""));
        return `job:${tell(clip!).split(":")[1]}`;
      },
      status: async (job) => ({ status: "done", url: `synced:${job.split(":")[1]}`, usd: 0.5 }),
      fetch: async (url) => Buffer.from(url),
    },
    think: () => async (q) => {
      if (q.role === "dub_listen") {
        calls.listen += 1;
        const parts = q.user as Array<{ type: string; text?: string }>;
        const ns = parts.filter((p) => p.type === "text" && /^Line \d+:$/.test(p.text ?? "")).map((p) => Number(/\d+/.exec(p.text!)![0]));
        return { json: { lines: ns.map((n) => ({ n, emotion: n === 2 ? "angry" : "warm", intensity: n === 2 ? 5 : 3, delivery: n === 2 ? "loud and fast" : "unhurried", sound: n === 3 ? "laughs" : "" })) }, text: "", usd: 0.001 };
      }
      if (q.role === "dub_spot") {
        calls.spot += 1;
        return { json: { shots: [{ n: 1, speaking: true, mouth: true }, { n: 2, speaking: false }] }, text: "", usd: 0.001 };
      }
      const user = String(q.user);
      const data = JSON.parse(user.slice(user.indexOf("<data>") + 6, user.indexOf("</data>"))) as { lines: Array<{ n: number }> };
      if (user.includes("TIGHTEN")) {
        calls.tighten += 1;
        const only = /rewrite only lines ([0-9, ]+);/.exec(user)![1]!.split(",").map((x) => Number(x.trim()));
        return { json: { lines: only.map((n) => ({ n, text: o.tightTo ?? "hola", direction: "quick" })) }, text: "", usd: 0.001 };
      }
      calls.adapt += 1;
      return { json: { lines: data.lines.map((l) => ({ n: l.n, text: DUBBED[l.n], direction: "warm" })) }, text: "", usd: 0.003 };
    },
    models: () => ({ stt: ["stt-a"], voice: ["voice-a"], separate: ["sep-a"], lipsync: ["sync-a", "sync-b"] }),
    prices: async () => DEFAULT_PRICES,
    charge: async () => { calls.charged += 1; },
    allowed: async () => true,
    maxPaise: o.maxPaise ?? 100_000,
    fx: 85,
    publish: () => { calls.published += 1; },
    notify: async () => { calls.notified += 1; },
    asPerson: (_o, work) => work(),
    wait: async () => undefined,
  };
  return { svc: new DubService(deps), deps, table, files, calls };
}

async function dub(r: ReturnType<typeof rig>, o: { language?: string; lipSync?: boolean } = {}): Promise<DubRow> {
  const row = await r.svc.start(OWNER, { media: "m1", language: o.language ?? "es", lipSync: o.lipSync });
  await r.svc.settled();
  return (await r.svc.get(OWNER, row.id))!;
}

describe("an audio dub", () => {
  it("runs every step and ends with the mix and its subtitles", async () => {
    const r = rig({ separate: true });
    const d = await dub(r);
    expect(d.state).toBe("done");
    expect(d.error).toBe("");
    expect(d.lip_sync).toBe(false);
    const p = d.plan!;
    expect(p.stems?.mode).toBe("stems");
    expect(p.stems?.bed).toHaveLength(2);
    expect(p.source.language).toBe("en");
    expect(p.lines.map((l) => [l.speaker, l.text, l.dub])).toEqual([
      ["0", "Hello there my friend.", "hola mi amigo"], ["1", "Good to see you.", "que bueno verte"], ["0", "Let us go now.", "vamos ahora"],
    ]);
    expect(p.speakers.map((s) => s.label)).toEqual(["Voice 1", "Voice 2"]);
    expect(p.speakers.every((s) => s.sample?.key)).toBe(true);
    expect(p.lines.every((l) => l.take?.ok === true)).toBe(true);
    expect(r.calls.mixDown).toHaveLength(1);
    expect(r.calls.mixDown[0]!.bed).toBe(true);
    // The original voices are replaced only where they are: at least the three lines, never the whole clip.
    expect(p.speech!.length).toBeGreaterThanOrEqual(3);
    expect(p.speech!.every((s) => s.to - s.from < 9)).toBe(true);
    expect(p.stems?.match?.corr).toBeGreaterThan(0.9);
    expect(r.files.get(p.out!.srt!)!.toString()).toContain("hola mi amigo");
    expect(r.files.get(p.out!.master!)!.toString()).toBe("master");
    // Heard: each line performed as it was said, and directed with it.
    expect(r.calls.listen).toBe(1);
    expect(p.lines.map((l) => l.feel?.emotion)).toEqual(["warm", "angry", "warm"]);
    expect(p.lines[2]!.feel?.sound).toBe("laughs");
    // Cloned from how they said the line itself, and put back at its level.
    // (Voice 2 says only 1.5 s in the whole clip: too little for a reference of its own, so their casting sample is used.)
    expect(p.lines.filter((l) => l.speaker === "0").every((l) => l.take?.ref?.length)).toBe(true);
    expect(p.lines[1]!.take?.ref).toBeUndefined();
    expect(p.lines[0]!.take!.ref!.some((x) => x.from <= 0 && x.to >= 1.8)).toBe(true);
    expect(p.lines.every((l) => typeof l.take?.gain === "number")).toBe(true);
    expect(p.speakers.every((s) => Array.isArray(s.eq))).toBe(true);
    expect(p.out!.video).toBeUndefined();
    expect(r.calls.spot).toBe(0);
    expect(d.paise).toBeGreaterThan(0);
    expect(r.calls.notified).toBe(1);
    // Every file it kept is one keysOf knows, so a delete takes them all.
    expect([...r.files.keys()].every((k) => keysOf(p).includes(k))).toBe(true);
    await r.svc.remove(OWNER, d.id);
    expect(r.files.size).toBe(0);
    expect(await r.svc.get(OWNER, d.id)).toBeNull();
  });

  it("dubs over its own original, ducked under each line, when the voices cannot be lifted out", async () => {
    const r = rig({ separate: false });
    const d = await dub(r);
    expect(d.state).toBe("done");
    expect(d.plan!.stems?.mode).toBe("carve");
    expect(d.plan!.notes.join(" ")).toContain("could not be lifted out");
    expect(r.calls.mixDown).toEqual([{ bed: false, speech: 3 }]);
    expect(d.plan!.speakers.every((s) => s.eq === undefined)).toBe(true);
  });

  it("sends a line too long to fit back to the adapter once, and records the shorter one", async () => {
    const r = rig({ lengths: { "hola mi amigo": 5 } });
    const d = await dub(r);
    expect(d.state).toBe("done");
    expect(r.calls.tighten).toBe(1);
    expect(d.plan!.tightened).toEqual([1]);
    expect(d.plan!.lines[0]!.dub).toBe("hola");
    expect(d.plan!.lines[0]!.take?.tries).toBe(1);
    // Asked once to say it faster before it went back to the adapter.
    expect(r.calls.speak.filter((t) => t === "hola mi amigo")).toHaveLength(2);
    expect(r.calls.speeds).toContain(1.3);
  });

  it("keeps a line still too long after tightening, sped up as far as it goes", async () => {
    const r = rig({ lengths: { "hola mi amigo": 5, "still long": 5 }, tightTo: "still long" });
    const d = await dub(r);
    expect(d.state).toBe("done");
    expect(d.plan!.lines[0]!.take?.tempo).toBe(1.25);
  });

  it("ducks the original instead when the separated bed is not the same sound as the original", async () => {
    const r = rig({ separate: true, badBed: true });
    const d = await dub(r);
    expect(d.state).toBe("done");
    expect(d.plan!.stems?.mode).toBe("carve");
    expect(r.calls.mixDown[0]!.bed).toBe(false);
  });

  it("keeps a line that could not be recorded in its original voice rather than silencing it", async () => {
    const r = rig({ separate: true });
    const speak = r.deps.speech.speak;
    r.deps.speech.speak = async (m, a) => { if (a.text === "que bueno verte") throw new Error("refused"); return speak(m, a); };
    const d = await dub(r);
    expect(d.state).toBe("done");
    expect(d.plan!.lines[1]!.take).toBeUndefined();
    expect(d.plan!.speech!.some((s) => s.from < 3.5 && s.to > 3)).toBe(false);
    expect(d.plan!.notes.join(" ")).toContain("could not be recorded");
  });

  it("records a line heard wrong once more", async () => {
    const r = rig({ mumble: ["que bueno verte"] });
    const d = await dub(r);
    expect(d.state).toBe("done");
    expect(d.plan!.retaken).toEqual([2]);
    expect(r.calls.speak.filter((t) => t === "que bueno verte")).toHaveLength(2);
    expect(d.plan!.lines[1]!.take?.tries).toBe(2);
  });
});

describe("a video with lip-sync", () => {
  it("syncs the speaking shot, keeps it when it is still the same picture, and splices it in", async () => {
    const r = rig({ kind: "video", separate: true });
    const d = await dub(r);
    expect(d.state).toBe("done");
    expect(d.lip_sync).toBe(true);
    const p = d.plan!;
    expect(p.shots.map((s) => [s.start, s.end, s.on])).toEqual([[0, 5, true], [5, 10, false]]);
    expect(p.lines.map((l) => l.on)).toEqual([true, true, false]);
    expect(p.shots[0]!.sync?.state).toBe("done");
    expect(p.shots[0]!.sync?.box).toEqual({ x: 0.4, y: 0.55, w: 0.2, h: 0.2 });
    expect(p.shots[0]!.sync?.offset).toBe(1);
    expect(p.shots[0]!.sync?.span).toEqual({ from: 0, to: 5 });
    expect(p.shots[1]!.sync).toBeUndefined();
    expect(r.calls.sync).toBe(1);
    // One finished file, the mouth laid over the original, made from the lossless master.
    expect(r.calls.finish).toEqual([1]);
    expect(r.files.get(p.out!.video!)!.toString()).toBe("final:master:1");
    expect(p.usd.syncing).toBe(0.5);
  });

  it("keeps the original picture when the lip-sync redrew more than the mouth", async () => {
    const r = rig({ kind: "video", reframed: true });
    const d = await dub(r);
    expect(d.state).toBe("done");
    expect(d.plan!.shots[0]!.sync?.state).toBe("kept");
    expect(d.plan!.notes.join(" ")).toContain("changed the whole picture");
    expect(r.calls.finish).toEqual([0]);
  });

  it("leaves the mouths out when the finished picture is not the original's but for them", async () => {
    const r = rig({ kind: "video", verify: 0.6 });
    const d = await dub(r);
    expect(d.state).toBe("done");
    expect(r.calls.finish).toEqual([1, 0]);
    expect(d.plan!.shots[0]!.sync?.state).toBe("kept");
    expect(d.plan!.notes.join(" ")).toContain("lip-sync was left out");
    expect(r.files.get(d.plan!.out!.video!)!.toString()).toBe("final:master:0");
  });

  it("does not sync past the dub's spending limit, and says so", async () => {
    const r = rig({ kind: "video", maxPaise: 2_000 });
    const d = await dub(r);
    expect(d.state).toBe("done");
    expect(r.calls.sync).toBe(0);
    expect(d.plan!.notes.join(" ")).toContain("spending limit");
    expect(d.plan!.out?.video).toBeTruthy();
  });

  it("leaves the picture alone when lip-sync is not asked for", async () => {
    const r = rig({ kind: "video" });
    const d = await dub(r, { lipSync: false });
    expect(d.state).toBe("done");
    expect(r.calls.sync).toBe(0);
    expect(r.calls.spot).toBe(1);
    expect(r.calls.finish).toEqual([0]);
  });
});

describe("the run", () => {
  it("carries on from the step it was saved at", async () => {
    const r = rig();
    const d = await dub(r);
    const before = r.calls.transcribe;
    await r.table.update({ id: d.id } as Partial<DubRow>, { state: "working", step: "mixing", plan: { ...d.plan!, out: undefined } } as Partial<DubRow>);
    const again = new DubService(r.deps);
    expect(await again.recover()).toBe(1);
    await again.settled();
    const after = (await again.get(OWNER, d.id))!;
    expect(after.state).toBe("done");
    expect(after.plan!.out?.audio).toBeTruthy();
    expect(r.calls.transcribe).toBe(before);
  });

  it("fails in words when it is already in that language", async () => {
    const d = await dub(rig({ language: "es" }));
    expect(d.state).toBe("failed");
    expect(d.error).toBe("It's already in Spanish.");
  });

  it("fails in words when the service is out of credit", async () => {
    const d = await dub(rig({ noCredit: true }));
    expect(d.state).toBe("failed");
    expect(d.error).toContain("out of credit");
  });

  it("takes one dub at a time, a language it knows, and an upload of theirs", async () => {
    const r = rig();
    await r.svc.start(OWNER, { media: "m1", language: "es" });
    await expect(r.svc.start(OWNER, { media: "m1", language: "fr" })).rejects.toMatchObject({ status: 429 });
    await r.svc.settled();
    await expect(r.svc.start(OWNER, { media: "m1", language: "xx" })).rejects.toBeInstanceOf(DubError);
    await expect(r.svc.start(OWNER, { media: "nope", language: "fr" })).rejects.toMatchObject({ status: 404 });
  });
});
