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
  likeness?: number;
  maxPaise?: number;
  noCredit?: boolean;
  tightTo?: string;
}

function rig(o: Opts = {}) {
  const table = new MemoryTable<DubRow>();
  const files = new Map<string, Buffer>();
  const calls = { transcribe: 0, heardBack: 0, speak: [] as string[], adapt: 0, tighten: 0, spot: 0, mixDown: [] as Array<{ bed: boolean; original: boolean }>, splice: 0, mux: [] as boolean[], sync: 0, published: 0, notified: 0, charged: 0 };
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
      speak: async (_m, a) => { calls.speak.push(a.text); return { bytes: Buffer.from(a.text), usd: 0.002 }; },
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
        return { format: video ? "mp4" : "mp3", seconds, width: video ? 640 : 0, height: video ? 360 : 0, hasAudio: true };
      },
      soundOf: async () => Buffer.from("mix"),
      forEars: async (b) => Buffer.from(`ears:${tell(b)}`),
      spans: async (b, list) => Buffer.from(`${tell(b)}@${list.map((x) => `${x.from}-${x.to}`).join(",")}`),
      tidy: async (b, tempo = 1) => ({ bytes: Buffer.from(tell(b)), seconds: (o.lengths?.[tell(b)] ?? 1) / tempo }),
      track: async (placed) => Buffer.from(JSON.stringify(placed.map((p) => ({ t: tell(p.bytes), at: p.at })))),
      mixDown: async (a) => { calls.mixDown.push({ bed: !!a.bed?.length, original: !!a.original }); return Buffer.from("mixed"); },
      cuts: async () => [5],
      stills: async (_v, times) => times.map(() => Buffer.from("frame")),
      clipOf: async (_v, from, to) => Buffer.from(`clip:${to - from}`),
      likeness: async () => o.likeness ?? 0.9,
      splice: async () => { calls.splice += 1; return Buffer.from("spliced"); },
      mux: async (_v, _a, m) => { calls.mux.push(m.copy); return Buffer.from("muxed"); },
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
    expect(r.calls.mixDown).toEqual([{ bed: true, original: false }]);
    expect(r.files.get(p.out!.srt!)!.toString()).toContain("hola mi amigo");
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
    expect(r.calls.mixDown).toEqual([{ bed: false, original: true }]);
  });

  it("sends a line too long to fit back to the adapter once, and records the shorter one", async () => {
    const r = rig({ lengths: { "hola mi amigo": 5 } });
    const d = await dub(r);
    expect(d.state).toBe("done");
    expect(r.calls.tighten).toBe(1);
    expect(d.plan!.tightened).toEqual([1]);
    expect(d.plan!.lines[0]!.dub).toBe("hola");
    expect(d.plan!.lines[0]!.take?.tries).toBe(1);
    expect(r.calls.speak.filter((t) => t === "hola mi amigo")).toHaveLength(1);
  });

  it("keeps a line still too long after tightening, sped up as far as it goes", async () => {
    const r = rig({ lengths: { "hola mi amigo": 5, "still long": 5 }, tightTo: "still long" });
    const d = await dub(r);
    expect(d.state).toBe("done");
    expect(d.plan!.lines[0]!.take?.tempo).toBe(1.25);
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
    expect(p.shots[0]!.sync?.likeness).toBe(0.9);
    expect(p.shots[1]!.sync).toBeUndefined();
    expect(r.calls.sync).toBe(1);
    expect(r.calls.splice).toBe(1);
    expect(r.calls.mux).toEqual([false]);
    expect(r.files.get(p.out!.video!)!.toString()).toBe("muxed");
    expect(p.usd.syncing).toBe(0.5);
  });

  it("keeps the original picture when the synced shot is a different picture", async () => {
    const r = rig({ kind: "video", likeness: 0.2 });
    const d = await dub(r);
    expect(d.state).toBe("done");
    expect(d.plan!.shots[0]!.sync?.state).toBe("kept");
    expect(d.plan!.notes.join(" ")).toContain("did not match");
    expect(r.calls.splice).toBe(0);
    expect(r.calls.mux).toEqual([true]);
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
    expect(r.calls.mux).toEqual([true]);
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
