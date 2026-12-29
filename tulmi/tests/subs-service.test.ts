/**
 * THE SUBTITLE DESK, RUN (src/cinema/subs/service.ts) over fake ports: no ffmpeg, no models.
 *
 *   a recording as spoken, end to end; the proofreader's correction used, its rewrite refused
 *   a translation on the original's timing; a cue the translator dropped asked again, then kept in the original with a note
 *   a video: subtitle tracks (the picture copied) and the captioned video; a burn that fails leaves the files and says so
 *   a long recording heard in parts, the times put back in place; nothing heard; AI off; two at a time; resuming; deleting; the cap
 */
import { describe, expect, it } from "vitest";
import { MemoryTable } from "../src/botsBots/rows.js";
import { MediaError } from "../src/cinema/openrouter.js";
import { SubtitleService, subKeysOf, type SubDeps } from "../src/cinema/subs/service.js";
import { readSrt } from "../src/cinema/subs/cues.js";
import type { SubRow } from "../src/cinema/subs/types.js";

const OWNER = "00000000-0000-4000-8000-000000000001";
const said = (text: string, at: number, speaker = "0") => {
  let t = at;
  return text.split(" ").map((w) => { const d = 0.2 + w.length * 0.04; const o = { word: w, start: t, end: t + d, speaker }; t += d + 0.06; return o; });
};
const HEARD = {
  language: "en",
  words: [...said("We moved to cora mangala last year.", 0.5), ...said("And rear found a job there.", 3.5, "1"), ...said("It was the best decision.", 7)],
};

interface Opts {
  kind?: "audio" | "video";
  seconds?: number;
  translator?: "all" | "drops2" | "none";
  proof?: "fix" | "rewrite" | "none";
  burnFails?: boolean;
  silent?: boolean;
  noCredit?: boolean;
  maxPaise?: number;
  allowed?: boolean;
  tall?: boolean;
}

function rig(o: Opts = {}) {
  const table = new MemoryTable<SubRow>();
  const files = new Map<string, Buffer>();
  const seconds = o.seconds ?? 10;
  const video = (o.kind ?? "audio") === "video";
  const calls = { transcribe: [] as Array<{ audio: string; language?: string; keyterms?: string[] }>, proof: 0, translate: [] as string[], tracks: [] as string[][], burn: [] as string[], notified: 0, charged: 0 };
  const tell = (b: Buffer) => b.toString("utf8");
  const deps: SubDeps = {
    table,
    source: async (owner, media) => (owner === OWNER && media === "m1" ? { data: Buffer.from("upload"), name: "Interview.mp4", ext: video ? "mp4" : "mp3", kind: video ? "video" : "audio" } : null),
    files: {
      put: async (k, d) => { files.set(k, d); },
      get: async (k) => files.get(k) ?? null,
      drop: async (k) => { files.delete(k); },
      key: (owner, job, name, type) => `u/${owner}/cinema/subtitles/${job}/${name}.${type.split("/")[1]}`,
    },
    transcribe: async (_m, a) => {
      if (o.noCredit) throw new MediaError("no_credit", "no credit", 402);
      calls.transcribe.push({ audio: tell(a.audio), ...(a.language ? { language: a.language } : {}), ...(a.keyterms ? { keyterms: a.keyterms } : {}) });
      if (o.silent) return { raw: { language: "en", words: [] }, usd: 0.001 };
      return { raw: HEARD, usd: 0.001 };
    },
    sound: {
      source: async () => ({ format: video ? "mp4" : "mp3", seconds, width: video ? (o.tall ? 1080 : 1920) : 0, height: video ? (o.tall ? 1920 : 1080) : 0, hasAudio: true }),
      soundOf: async () => Buffer.from("mix"),
      forEars: async () => Buffer.from("ears"),
      pcm: async (_b, _e, rate = 16000) => {
        // Loud, with a quiet moment every 590 s (where a long recording is cut).
        const n = Math.round(seconds * 50) * (rate / 50);
        const out = new Float32Array(n).fill(0.2);
        for (let i = 0; i < n; i++) { const t = i / rate; if (t % 590 > 589.5) out[i] = 0; }
        return out;
      },
      pieces: async (_b, list) => list.map((p) => Buffer.from(`ears@${p.from.toFixed(1)}`)),
      picture: async () => ({ width: o.tall ? 1080 : 1920, height: o.tall ? 1920 : 1080, fps: 25 }),
      withTracks: async (_v, _e, tracks) => { calls.tracks.push(tracks.map((t) => t.language)); return { bytes: Buffer.from("with-tracks"), ext: "mp4" }; },
      burnIn: async (_v, _e, ass) => { calls.burn.push(ass); if (o.burnFails) throw new Error("no"); return Buffer.from("burned"); },
    },
    think: () => async (q) => {
      const data = typeof q.user === "string" ? JSON.parse(q.user.slice(q.user.indexOf("<data>") + 6, q.user.indexOf("</data>"))) as { cues: Array<{ n: number; text: string; done?: boolean }> } : { cues: [] };
      const asked = data.cues.filter((c) => !c.done);
      if (q.role === "sub_proof") {
        calls.proof += 1;
        if (o.proof === "none") return { json: { cues: [] }, text: "", usd: 0.002 };
        if (o.proof === "rewrite") return { json: { cues: asked.map((c) => ({ n: c.n, text: "Something else entirely, written by a model that got carried away." })) }, text: "", usd: 0.002 };
        return { json: { cues: asked.flatMap((c) => (c.text.includes("cora mangala") ? [{ n: c.n, text: c.text.replace("cora mangala", "Koramangala") }] : c.text.includes("rear") ? [{ n: c.n, text: c.text.replace("rear", "Riya") }] : [])) }, text: "", usd: 0.002 };
      }
      calls.translate.push(asked.map((c) => c.n).join(","));
      if (o.translator === "none") return { json: { cues: [] }, text: "", usd: 0.002 };
      const out = asked.filter((c) => !(o.translator === "drops2" && c.n === 2)).map((c) => ({ n: c.n, text: `ES:${c.text}` }));
      return { json: { cues: out }, text: "", usd: 0.003 };
    },
    models: () => ["stt-a"],
    charge: async () => { calls.charged += 1; },
    allowed: async () => o.allowed !== false,
    maxPaise: o.maxPaise ?? 30_000,
    fx: 85,
    publish: () => undefined,
    notify: async () => { calls.notified += 1; },
    asPerson: (_o, work) => work(),
    wait: async () => undefined,
  };
  return { svc: new SubtitleService(deps), table, files, calls, deps };
}

async function done(r: ReturnType<typeof rig>, o: Parameters<SubtitleService["start"]>[1] = { media: "m1" }): Promise<SubRow> {
  const row = await r.svc.start(OWNER, o);
  await r.svc.settled();
  return (await r.svc.get(OWNER, row.id))!;
}

describe("a recording, as spoken", () => {
  it("is heard, proofread, timed and written as .srt and .vtt, in the language spoken", async () => {
    const r = rig();
    const d = await done(r, { media: "m1", terms: ["Koramangala", "Riya", " "] });
    expect(d.state).toBe("done");
    const p = d.plan!;
    expect(p.source.language).toBe("en");
    expect(r.calls.transcribe[0]!.keyterms).toEqual(["Koramangala", "Riya"]);
    expect(r.calls.translate).toHaveLength(0);
    const srt = r.files.get(p.out!.srt)!.toString("utf8");
    expect(srt).toContain("Koramangala");
    expect(srt).toContain("Riya");
    expect(srt).not.toContain("cora mangala");
    expect(r.files.get(p.out!.vtt)!.toString("utf8").startsWith("WEBVTT")).toBe(true);
    expect(p.out!.video).toBeUndefined();
    expect(p.check!.corrected).toBe(2);
    expect(p.cues.find((c) => c.heard)?.heard).toContain("cora mangala");
    expect(r.calls.notified).toBe(1);
  });

  it("times each cue from the words: it starts when they are said, three speakers' lines never overlap", async () => {
    const r = rig();
    const d = await done(r);
    const cues = readSrt(r.files.get(d.plan!.out!.srt)!.toString("utf8"));
    expect(cues).toHaveLength(3);
    expect(cues[0]!.start).toBeCloseTo(0.5, 2);
    expect(cues[1]!.start).toBeCloseTo(3.5, 2);
    for (let i = 1; i < cues.length; i++) expect(cues[i]!.start).toBeGreaterThan(cues[i - 1]!.end);
  });

  it("refuses a proofreader's rewrite and keeps what was heard", async () => {
    const r = rig({ proof: "rewrite" });
    const d = await done(r);
    expect(d.plan!.check!.corrected).toBe(0);
    expect(r.files.get(d.plan!.out!.srt)!.toString("utf8")).toContain("cora mangala");
  });

  it("tells the recogniser the language when the person said it (Hinglish heard as Hindi)", async () => {
    const r = rig();
    await done(r, { media: "m1", spoken: "hinglish" });
    expect(r.calls.transcribe[0]!.language).toBe("hi");
  });
});

describe("a translation", () => {
  it("is on the original's timing exactly, with the original kept as its own file", async () => {
    const r = rig();
    const d = await done(r, { media: "m1", language: "es" });
    const p = d.plan!;
    const es = readSrt(r.files.get(p.out!.srt)!.toString("utf8"));
    const en = readSrt(r.files.get(p.out!.original!)!.toString("utf8"));
    expect(es.map((c) => [c.start, c.end])).toEqual(en.map((c) => [c.start, c.end]));
    expect(es.every((c) => c.text.startsWith("ES:"))).toBe(true);
    expect(p.out!.originalVtt).toBeTruthy();
    expect(p.check!.translated).toBe(3);
  });

  it("asks once more for a cue it dropped, then keeps that cue in the original and says so", async () => {
    const r = rig({ translator: "drops2" });
    const d = await done(r, { media: "m1", language: "es" });
    expect(r.calls.translate).toEqual(["1,2,3", "2"]);
    expect(d.plan!.notes.join(" ")).toContain("1 subtitle could not be translated");
    expect(r.files.get(d.plan!.out!.srt)!.toString("utf8")).toContain("And Riya found");
  });

  it("fails with a sentence when nothing could be translated", async () => {
    const r = rig({ translator: "none" });
    const d = await done(r, { media: "m1", language: "es" });
    expect(d.state).toBe("failed");
    expect(d.error).toContain("couldn't translate it into Spanish");
  });

  it("does not translate into the language it is already in", async () => {
    const r = rig();
    const d = await done(r, { media: "m1", language: "en" });
    expect(d.state).toBe("done");
    expect(r.calls.translate).toHaveLength(0);
    expect(d.plan!.out!.original).toBeUndefined();
  });
});

describe("a video", () => {
  it("gets the subtitles as tracks (the asked language first) and drawn into the picture", async () => {
    const r = rig({ kind: "video" });
    const d = await done(r, { media: "m1", language: "es" });
    const p = d.plan!;
    expect(r.calls.tracks).toEqual([["es", "en"]]);
    expect(r.files.get(p.out!.video!)!.toString()).toBe("with-tracks");
    expect(r.files.get(p.out!.burned!)!.toString()).toBe("burned");
    expect(r.calls.burn[0]).toContain("PlayResX: 1920");
    expect(r.calls.burn[0]).toContain("ES:");
  });

  it("draws a vertical clip's subtitles higher, clear of the app's buttons", async () => {
    const r = rig({ kind: "video", tall: true });
    await done(r);
    const style = r.calls.burn[0]!.split("\n").find((l) => l.startsWith("Style: Sub"))!;
    const marginV = Number(style.split(",").at(-2));
    expect(marginV).toBeGreaterThan(1920 * 0.15);
  });

  it("does not draw them in when not asked", async () => {
    const r = rig({ kind: "video" });
    const d = await done(r, { media: "m1", burn: false });
    expect(r.calls.burn).toHaveLength(0);
    expect(d.plan!.out!.burned).toBeUndefined();
    expect(d.plan!.out!.video).toBeTruthy();
  });

  it("still gives the files when drawing them in fails, and says so", async () => {
    const r = rig({ kind: "video", burnFails: true });
    const d = await done(r);
    expect(d.state).toBe("done");
    expect(d.plan!.out!.srt).toBeTruthy();
    expect(d.plan!.notes.join(" ")).toContain("could not be drawn into this video");
  });
});

describe("the edges", () => {
  it("hears a long recording in parts and puts each part's words back at their own time", async () => {
    const r = rig({ seconds: 1300 });
    const d = await done(r);
    const parts = r.calls.transcribe.map((c) => Number(c.audio.slice(5)));
    expect(parts).toHaveLength(3);
    expect(parts[0]).toBe(0);
    expect(parts[1]).toBeGreaterThan(589);
    expect(parts[1]).toBeLessThanOrEqual(600);
    const starts = d.plan!.cues.map((c) => c.start);
    expect(starts.some((t) => t > 589 && t < 600)).toBe(true);
    expect(starts.some((t) => t > 1170)).toBe(true);
  });

  it("fails with a sentence when nobody speaks", async () => {
    const d = await done(rig({ silent: true }));
    expect(d.state).toBe("failed");
    expect(d.error).toContain("couldn't hear anyone speaking");
  });

  it("refuses when AI is off, and lets two run at a time but not three", async () => {
    await expect(rig({ allowed: false }).svc.start(OWNER, { media: "m1" })).rejects.toThrow(/turned AI off/);
    const r = rig();
    await r.svc.start(OWNER, { media: "m1" });
    await r.svc.start(OWNER, { media: "m1" });
    await expect(r.svc.start(OWNER, { media: "m1" })).rejects.toThrow(/Two at a time/);
    await r.svc.settled();
  });

  it("says out of credit in words", async () => {
    const d = await done(rig({ noCredit: true }));
    expect(d.state).toBe("failed");
    expect(d.error).toContain("out of credit");
  });

  it("stops at the spending cap", async () => {
    const d = await done(rig({ maxPaise: 20 }), { media: "m1", language: "es" });
    expect(d.state).toBe("failed");
    expect(d.error).toContain("cost more");
  });

  it("carries on from a saved step after a restart", async () => {
    const r = rig();
    const d = await done(r);
    await r.table.update({ id: d.id } as Partial<SubRow>, { state: "working", step: "timing" } as Partial<SubRow>);
    const before = r.calls.transcribe.length;
    expect(await r.svc.recover()).toBe(1);
    await r.svc.settled();
    expect((await r.svc.get(OWNER, d.id))!.state).toBe("done");
    expect(r.calls.transcribe.length).toBe(before);
  });

  it("deletes every file it kept", async () => {
    const r = rig({ kind: "video" });
    const d = await done(r, { media: "m1", language: "es" });
    const keys = subKeysOf(d.plan);
    expect(keys.length).toBe(7);
    await r.svc.remove(OWNER, d.id);
    expect(keys.every((k) => !r.files.has(k))).toBe(true);
    expect(await r.svc.get(OWNER, d.id)).toBeNull();
  });
});
