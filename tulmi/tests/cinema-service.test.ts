/**
 * THE CINEMA BOT'S ENGINE ROOM, A WHOLE FILM (src/cinema/service.ts), with every model and provider faked:
 *
 *   - the idea becomes a script; nothing is made before the person says go to it, no video before they say go to the storyboard
 *   - the storyboard: the look frame, the sheets, two stills for a shot with people, the voice-over (which lengthens its shot to fit)
 *   - the takes: each from its still, a take the eye fails is retaken with the fix, the film is cut, the person is told
 *   - every rupee is on the person's meter and the film's spend, and the spend never passes the film's budget; no cost is ever sent to the app
 *   - a film whose retakes need more is extended by itself within the limits, and pauses for today past them
 *   - a film is its owner's alone; the day's cap and the film's cap refuse more; consent is asked first
 *   - a changed line makes one new take and a new cut, nothing else
 *   - a picture: read, made, looked at, kept
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.NODE_ENV = "test";
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
});

import { CinemaService, type CinemaDeps, type MediaPorts } from "../src/cinema/service.js";
import { MemoryCinemaStore, type CinemaStore } from "../src/cinema/store.js";
import type { CatalogModel } from "../src/cinema/models.js";
import { resetConfigForTests } from "../src/config.js";
import type { Think } from "../src/cinema/plan.js";
import { bible, imageModels, jobModels, videoModels } from "./cinema-rig.js";

const SCRIPT = {
  bible: {
    title: "Chai in the Rain", logline: "A stall becomes a shelter.", genre: "ad", tone: "warm", style: "live", language: "hi",
    look: { palette: "amber and teal", light: "monsoon light", lens: "anamorphic", stock: "35mm" },
    characters: [{ key: "ravi", name: "Ravi", look: "fifties", wardrobe: "blue kurta" }, { key: "meera", name: "Meera", look: "student", wardrobe: "yellow raincoat" }],
    places: [{ key: "stall", name: "the stall", look: "tin roof" }],
    music: "slow tabla",
  },
  shots: [
    { size: "wide", move: "drone", cast: [], place: "stall", action: "Rain sweeps over the stall", frame: "The stall in the rain", end: "rain on the roof", seconds: 4, vo: "Har baarish ki ek kahani hoti hai, aur yeh kahani ek chai ke cup se shuru hoti hai." },
    { size: "medium", cast: ["ravi"], place: "stall", action: "Ravi pours chai", frame: "Ravi at the counter", seconds: 4, sound: "rain on tin" },
    { size: "close", cast: ["meera", "ravi"], place: "stall", action: "Meera takes the glass", frame: "Hands meet over the counter", seconds: 4, lines: [{ who: "ravi", text: "Lo, garam chai." }] },
  ],
};

const good = { scores: { identity: 9, action: 9, camera: 8, quality: 9, continuity: 9 }, issues: [], fix: null };
const bad = { scores: { identity: 8, action: 4, camera: 8, quality: 8, continuity: 8 }, issues: [{ kind: "action", major: true, note: "no glass" }], fix: "Meera clearly takes the glass" };

function rig(o: {
  consent?: boolean; dailyPaise?: number; filmMaxPaise?: number; failFirstTakeOf?: number; allowance?: string | null;
  /** A script to direct instead of the default one. */
  script?: unknown;
  /** The eye's verdict for a shot, so a test can fail one thing about one take. */
  verdictFor?: (shot: number, take: number) => unknown;
  /** A model that will not take what we send it, so the fallback can be tested. */
  refuseJob?: (model: string) => boolean;
  /** The first this many pictures fail, as a provider's short outage would. */
  failImages?: number;
  /** The catalog lists no picture models for its first this many reads. */
  noImagesFor?: number;
  /** What the crew's read-through answers (plan.ts prep); absent, an answer it cannot use, and the director's draft stands. */
  prep?: unknown;
  /** Where the takes stand frozen (ffmpeg.ts deadEnds); absent, the takes are not measured. */
  deadEnds?: { head: number; tail: number };
  /** A maker that refuses the face in our frame, as ByteDance does for a still it did not make. */
  refuseFace?: (model: string, first: string) => boolean;
  /** A store to use instead of the memory one (a test of what the record does when its store fails). */
  store?: CinemaStore;
  /** The animators the catalog lists, instead of the fixture's. */
  video?: CatalogModel[];
} = {}) {
  const store = o.store ?? new MemoryCinemaStore();
  const blobs = new Map<string, Buffer>();
  const charged: number[] = [];
  const pushes: string[] = [];
  const calls = { images: 0, videos: [] as { model: string; prompt: string; last: boolean; voice: boolean; source: string | null }[], tts: 0, cuts: 0, music: 0, holds: [] as { seconds: number; w: number; drift: number }[], sfx: [] as { words: string; secs: number }[], mixes: [] as { tone: boolean; spots: number }[], windows: [] as ({ from: number; to: number } | null)[][], stillModels: [] as string[], stillAspects: [] as string[], imageResolutions: [] as (string | undefined)[] };
  const clock = { t: 1_800_000_000_000 };
  let ids = 0;
  let takeChecks = 0;
  let imageFails = 0;
  let modelReads = 0;
  const logs: string[] = [];
  const directed: string[] = [];
  const shotChecks: Record<number, number> = {};
  const think = (): Think => async (q) => {
    if (q.purpose === "cinema.direct" || q.purpose === "cinema.revise") {
      if (q.purpose === "cinema.direct") directed.push(typeof q.user === "string" ? q.user : JSON.stringify(q.user));
      if (q.purpose === "cinema.revise") {
        const s = structuredClone(SCRIPT);
        s.shots[2]!.lines = [{ who: "ravi", text: "Lo beta, garam chai." }];
        return { json: s, text: "", usd: 0.05 };
      }
      return { json: o.script ?? SCRIPT, text: "", usd: 0.05 };
    }
    if (q.purpose === "cinema.prep") return { json: o.prep ?? good, text: "", usd: 0.05 };
    if (q.purpose === "cinema.check.take") {
      takeChecks++;
      // The shot's facts are in the MESSAGE now, not a prompt built per shot: who the model is and how to score are the
      // role `cinema_take` (principles/roles.ts), and qc.ts shotFacts opens the message with this shot's own lines.
      const said = typeof q.user === "string" ? q.user : q.user.map((part) => ("text" in part ? part.text : "")).join("\n");
      if (o.verdictFor) {
        const m = /Shot (\d+):/.exec(said);
        const shot = m ? Number(m[1]) : 0;
        shotChecks[shot] = (shotChecks[shot] ?? 0) + 1;
        return { json: o.verdictFor(shot, shotChecks[shot]!) ?? good, text: "", usd: 0.001 };
      }
      const forShot3 = said.includes("Shot 3:");
      return { json: forShot3 && o.failFirstTakeOf === 3 && takeChecks <= 3 && !calls.videos.some((v) => v.prompt.includes("Important:")) ? bad : good, text: "", usd: 0.001 };
    }
    if (q.purpose === "cinema.picture.read") return { json: { kind: "poster", text: "CHAI", aspect: "2:3", prompt: "A poster of a chai glass in the rain", cast: [] }, text: "", usd: 0.001 };
    if (q.purpose === "cinema.picture.check") return { json: { scores: { match: 9, quality: 9, text: 9, identity: 10 } }, text: "", usd: 0.001 };
    return { json: good, text: "", usd: 0.001 };
  };
  const media: MediaPorts = {
    image: async (a) => {
      calls.stillModels.push(a.model);
      calls.stillAspects.push(a.aspect);
      calls.imageResolutions.push(a.resolution);
      if (o.failImages && imageFails < o.failImages) { imageFails++; throw Object.assign(new Error("provider busy"), { code: "busy" }); }
      calls.images++; return { bytes: Buffer.from(`png${calls.images}`), type: "image/png", usd: 0.04 }; },
    startVideo: async (a) => {
      if (o.refuseJob?.(a.model)) throw Object.assign(new Error("that model does not take a clip"), { code: "bad_request" });
      const source = a.source ? ("job" in a.source ? `job:${a.source.job}` : "bytes") : null;
      calls.videos.push({ model: a.model, prompt: a.prompt, last: !!a.last, voice: !!a.voice, source });
      if (o.refuseFace?.(a.model, a.first)) throw Object.assign(new Error("HTTP 400: The request failed because the input image 'content[1]' may contain real person."), { code: "bad_request" });
      return `job${calls.videos.length}`;
    },
    videoStatus: async (job) => ({ status: "done", url: `https://openrouter.ai/api/v1/videos/${job}/content`, usd: 0.5 }),
    fetchVideo: async (url) => Buffer.from(`mp4:${url}`),
    music: async () => { calls.music++; return { bytes: Buffer.from("mp3"), usd: 0.04 }; },
    tts: async () => { calls.tts++; return { audio: Buffer.from("voice"), usd: 0.002 }; },
    frames: async () => ({ frames: [Buffer.from("f1"), Buffer.from("f2")], last: Buffer.from("last"), seconds: 4 }),
    slice: async (_b, starts) => starts.map((_s, i) => ({ video: Buffer.from(`piece${i}`), last: Buffer.from(`last${i}`), seconds: 4 })),
    seconds: async () => 9.4,
    ...(o.deadEnds ? { deadEnds: async () => o.deadEnds! } : {}),
    hold: async (bytes, h) => { calls.holds.push({ seconds: h.seconds, w: h.width, drift: h.drift ?? 0 }); return Buffer.from(`held:${bytes.toString("utf8")}`); },
    sfx: async (words, secs) => { calls.sfx.push({ words, secs }); return { bytes: Buffer.from(`sfx:${words.slice(0, 20)}`), usd: 0.02 }; },
    cut: async (input) => {
      calls.cuts++;
      calls.windows.push(input.shots.map((x) => x.use ?? null));
      calls.mixes.push({ tone: !!input.tone, spots: input.spots?.length ?? 0 });
      return { video: Buffer.from(`film of ${input.shots.length} at ${input.aspect}`), srt: "1\n00:00:00,000 --> 00:00:01,000\nHi\n", seconds: 14, ...(input.captions ? { captions: true } : {}) };
    },
  };
  const deps: CinemaDeps = {
    store,
    blobs: { put: async (k, d) => { blobs.set(k, d); }, get: async (k) => blobs.get(k) ?? null, delete: async (k) => { blobs.delete(k); } },
    think,
    models: async () => ({ video: o.video ?? videoModels(), image: modelReads++ < (o.noImagesFor ?? 0) ? [] : imageModels(), jobs: jobModels() }),
    media,
    charge: (_u, usd) => charged.push(usd),
    aiAllowed: async () => o.consent ?? true,
    allowance: async () => o.allowance ?? null,
    notify: async (_u, msg) => { pushes.push(msg.kind); },
    live: () => undefined,
    fx: 88,
    filmMaxPaise: o.filmMaxPaise ?? 1_000_000,
    dailyPaise: o.dailyPaise ?? 1_000_000,
    now: () => clock.t,
    log: (line) => logs.push(line),
    id: () => `id${++ids}`,
  };
  const svc = new CinemaService(deps);
  /** Ticks until the film reaches `status` (or gives up). */
  const until = async (userId: string, id: string, status: string, max = 40) => {
    for (let i = 0; i < max; i++) {
      await svc.tick();
      await svc.idle();
      clock.t += 30_000;
      const f = (await svc.film(userId, id)).film;
      if (f.status === status) return f;
    }
    return (await svc.film(userId, id)).film;
  };
  return { svc, store, blobs, charged, pushes, calls, clock, until, logs, directed };
}

describe("the size of a film's pictures", () => {
  const board = async (tier: "standard" | "premium") => {
    const r = rig();
    const made = await r.svc.create("u1", { lane: "film", idea: "a chai ad", length: 12, aspect: "16:9", tier });
    await r.svc.idle();
    await r.svc.approveScript("u1", made.film.id);
    await r.until("u1", made.film.id, "board");
    return r;
  };

  it("asks a premium film's sheets and stills for 2K where the model lists it", async () => {
    const r = await board("premium");
    expect(r.calls.imageResolutions.length).toBeGreaterThan(5);
    expect(r.calls.imageResolutions.every((x) => x === "2K")).toBe(true);
  });

  it("asks a standard film's for no size at all", async () => {
    const r = await board("standard");
    expect(r.calls.imageResolutions.length).toBeGreaterThan(5);
    expect(r.calls.imageResolutions.every((x) => x === undefined)).toBe(true);
  });
});

describe("a whole film", () => {
  it("goes from an idea to a finished cut, asking twice before spending", async () => {
    const r = rig({ failFirstTakeOf: 3 });
    const made = await r.svc.create("u1", { lane: "film", idea: "a 12 second ad for my chai stall in the rain", length: 12, aspect: "9:16" });
    expect(made.film.status).toBe("writing");
    await r.svc.idle();
    let v = await r.svc.film("u1", made.film.id);
    expect(v.film.status).toBe("script");

    await r.svc.tick();
    await r.svc.idle();
    expect(r.calls.images).toBe(0);

    v = await r.svc.approveScript("u1", made.film.id);
    expect(v.film.status).toBe("boarding");
    const boarded = await r.until("u1", made.film.id, "board");
    expect(boarded.status).toBe("board");
    expect(boarded.script!.bible.lookRef).toBeTruthy();
    expect(boarded.script!.bible.characters.map((c) => !!c.ref)).toEqual([true, false]);
    // the look frame, Ravi's sheet (in two shots; Meera is in one), the stall's, then 1 + 2 + 2 stills (two where someone is in frame)
    expect(r.calls.images).toBe(1 + 1 + 1 + 1 + 2 + 2);
    expect(boarded.shots[0]!.voice).toBeTruthy();
    expect(boarded.script!.shots[0]!.seconds).toBe(10);
    expect(boarded.notes.some((n) => n.includes("voice-over fits"))).toBe(true);
    expect(r.calls.videos).toHaveLength(0);
    expect(r.pushes).toContain("cinema_board");

    v = await r.svc.approveBoard("u1", made.film.id);
    expect(v.film.status).toBe("rendering");
    const done = await r.until("u1", made.film.id, "done");
    expect(done.status).toBe("done");
    expect(done.cut.video).toBeTruthy();
    // Two: the animatic at the storyboard, then the film itself.
    expect(r.calls.cuts).toBe(2);
    expect(r.pushes).toContain("cinema_ready");
    const shot3 = r.calls.videos.filter((x) => x.prompt.includes("Lo, garam chai"));
    expect(shot3.length).toBe(2);
    expect(shot3[1]!.prompt).toContain("Important: Meera clearly takes the glass.");
    const kept = (await r.store.getFilm("u1", made.film.id))!;
    expect(kept.spentPaise).toBeGreaterThan(0);
    expect(kept.spentPaise).toBeLessThanOrEqual(kept.budgetPaise);
    expect(r.charged.reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
    expect(done.shots.every((s) => s.status === "ok")).toBe(true);

    const changed = await r.svc.revise("u1", made.film.id, { note: "make Ravi say beta", n: 3 });
    expect(changed.film.status).toBe("rendering");
    expect(changed.film.shots.find((s) => s.n === 3)!.status).toBe("queued");
    expect(changed.film.shots.find((s) => s.n === 1)!.status).toBe("ok");
    const before = r.calls.videos.length;
    const again = await r.until("u1", made.film.id, "done");
    expect(r.pushes).not.toContain("cinema_hold");
    expect(r.calls.videos.length - before).toBe(1);
    expect(r.calls.cuts).toBe(3);
    expect(again.cut.of).not.toBe(done.cut.of);
  });

  it("has a mouth say our own recording where a video model would guess at the words", async () => {
    // One person, close, speaking Hindi: the line is recorded in Ravi's own voice and the mouth is driven by it.
    const script = structuredClone(SCRIPT) as typeof SCRIPT & { shots: Record<string, unknown>[] };
    script.shots[2] = { size: "close", cast: ["ravi"], place: "stall", action: "Ravi holds out the glass", frame: "Ravi at the counter", seconds: 4, move: "static", lines: [{ who: "ravi", text: "Lo, garam chai." }] };
    const r = rig({ script });
    const made = await r.svc.create("u1", { lane: "film", idea: "a chai ad", length: 12, aspect: "9:16" });
    await r.svc.idle();
    await r.svc.approveScript("u1", made.film.id);
    const boarded = await r.until("u1", made.film.id, "board");
    const spoken = boarded.shots.find((s) => s.n === 3)!;
    expect(spoken.said).toBeTruthy();
    expect(spoken.saidSeconds).toBe(9.4);
    expect(boarded.script!.shots[2]!.seconds).toBe(10);

    await r.svc.approveBoard("u1", made.film.id);
    await r.until("u1", made.film.id, "done");
    const lip = r.calls.videos.find((v) => v.model === "heygen/avatar-iv")!;
    expect(lip).toBeTruthy();
    expect(lip.voice).toBe(true);
    // The lip-sync model is told what the face does, never the words: it has the recording for those.
    expect(lip.prompt).not.toContain("Lo, garam chai");
    expect(lip.prompt).toMatch(/Keep the face, hair, clothes, light and background exactly as in the picture/);
    // The wide shot and the shot with no lines are filmed the ordinary way.
    expect(r.calls.videos.filter((v) => v.model === "heygen/avatar-iv")).toHaveLength(1);
  });

  it("films a spoken shot the ordinary way when the lip-sync model will not take it", async () => {
    const script = structuredClone(SCRIPT) as typeof SCRIPT & { shots: Record<string, unknown>[] };
    script.shots[2] = { size: "close", cast: ["ravi"], place: "stall", action: "Ravi holds out the glass", frame: "Ravi at the counter", seconds: 4, move: "static", lines: [{ who: "ravi", text: "Lo, garam chai." }] };
    const r = rig({ script, refuseJob: (m) => m === "heygen/avatar-iv" });
    const made = await r.svc.create("u1", { lane: "film", idea: "a chai ad", length: 12, aspect: "9:16" });
    await r.svc.idle();
    await r.svc.approveScript("u1", made.film.id);
    await r.until("u1", made.film.id, "board");
    await r.svc.approveBoard("u1", made.film.id);
    const done = await r.until("u1", made.film.id, "done");
    expect(done.status).toBe("done");
    expect(r.calls.videos.some((v) => v.model === "heygen/avatar-iv")).toBe(false);
    expect(r.calls.videos.some((v) => v.prompt.includes("Lo, garam chai"))).toBe(true);
  });

  it("mends a take with one local fault instead of filming it again", async () => {
    const r = rig({
      // Shot 2's first take has a warped sign and nothing else wrong: a mend, then it passes.
      verdictFor: (shot, take) => (shot === 2 && take === 1
        ? { scores: { identity: 8, action: 8, camera: 8, quality: 8, continuity: 8 }, issues: [{ kind: "text", major: true, note: "the sign reads CHIA" }], fix: "the sign reads CHAI" }
        : good),
    });
    const made = await r.svc.create("u1", { lane: "film", idea: "a chai ad", length: 12, aspect: "9:16" });
    await r.svc.idle();
    await r.svc.approveScript("u1", made.film.id);
    await r.until("u1", made.film.id, "board");
    await r.svc.approveBoard("u1", made.film.id);
    const done = await r.until("u1", made.film.id, "done");
    expect(done.status).toBe("done");
    const mend = r.calls.videos.find((v) => v.model === "black-forest-labs/flux-video-edit")!;
    expect(mend).toBeTruthy();
    // The clip is named by the job that made it: nothing of the person's is uploaded.
    expect(mend.source).toMatch(/^job:/);
    expect(mend.prompt).toBe("the sign reads CHAI. Change nothing else: the same people, clothes, place, light, framing and camera move.");
    const kept = (await r.store.getFilm("u1", made.film.id))!;
    const mended = kept.takes.find((t) => t.model === "black-forest-labs/flux-video-edit")!;
    expect(mended.from).toBeTruthy();
    expect(kept.shots.find((s) => s.n === 2)!.take).toBe(mended.id);
  });

  it("films a take again when the edit model will not take our clip", async () => {
    const r = rig({
      refuseJob: (m) => m === "black-forest-labs/flux-video-edit",
      verdictFor: (shot, take) => (shot === 2 && take === 1
        ? { scores: { identity: 8, action: 8, camera: 8, quality: 8, continuity: 8 }, issues: [{ kind: "text", major: true, note: "the sign reads CHIA" }], fix: "the sign reads CHAI" }
        : good),
    });
    const made = await r.svc.create("u1", { lane: "film", idea: "a chai ad", length: 12, aspect: "9:16" });
    await r.svc.idle();
    await r.svc.approveScript("u1", made.film.id);
    await r.until("u1", made.film.id, "board");
    await r.svc.approveBoard("u1", made.film.id);
    const done = await r.until("u1", made.film.id, "done");
    expect(done.status).toBe("done");
    expect(r.calls.videos.some((v) => v.model === "black-forest-labs/flux-video-edit")).toBe(false);
    const shot2 = r.calls.videos.filter((v) => v.prompt.includes("Ravi pours chai"));
    expect(shot2.length).toBeGreaterThan(1);
    expect(shot2[1]!.prompt).toContain("Important: The sign reads CHAI.");
  });

  it("cuts the same film to another shape, and to captions, without spending again", async () => {
    const r = rig();
    const made = await r.svc.create("u1", { lane: "film", idea: "a chai ad", length: 12, aspect: "16:9" });
    await r.svc.idle();
    await r.svc.approveScript("u1", made.film.id);
    await r.until("u1", made.film.id, "board");
    await r.svc.approveBoard("u1", made.film.id);
    const done = await r.until("u1", made.film.id, "done");
    const cuts = r.calls.cuts;
    const spent = (await r.store.getFilm("u1", made.film.id))!.spentPaise;

    // Asked for, then made on the next tick, from the takes already filmed.
    let v = await r.svc.edition("u1", made.film.id, { aspect: "9:16", captions: true });
    expect(v.film.editions).toEqual([{ aspect: "9:16", captions: true, video: null, seconds: 0, of: null }]);
    const after = await r.until("u1", made.film.id, "done");
    const e = after.editions![0]!;
    expect(e.video).toBeTruthy();
    expect(r.calls.cuts).toBe(cuts + 1);
    expect(v.links[e.video!] ?? Object.keys((await r.svc.film("u1", made.film.id)).links)).toBeTruthy();
    // Nothing more was filmed, and nothing was charged: the music is the one already made.
    expect(r.calls.videos.length).toBe(done.shots.length);
    expect((await r.store.getFilm("u1", made.film.id))!.spentPaise).toBe(spent);

    // Asking again takes it away.
    v = await r.svc.edition("u1", made.film.id, { aspect: "9:16", captions: true });
    expect(v.film.editions).toEqual([]);
    await expect(r.svc.edition("u1", made.film.id, { aspect: "16:9", captions: false })).rejects.toThrow(/film you already have/);
  });

  it("makes the film bigger, and refuses one too long to be worth it", async () => {
    const r = rig();
    const made = await r.svc.create("u1", { lane: "film", idea: "a chai ad", length: 12, aspect: "16:9" });
    await r.svc.idle();
    await r.svc.approveScript("u1", made.film.id);
    await r.until("u1", made.film.id, "board");
    await r.svc.approveBoard("u1", made.film.id);
    await r.until("u1", made.film.id, "done");

    let v = await r.svc.enlarge("u1", made.film.id);
    expect(v.film.wantBig).toBe(true);
    const after = await r.until("u1", made.film.id, "done");
    expect(after.cut.big).toBeTruthy();
    expect(after.cut.bigOf).toBe(after.cut.of);
    expect(after.cut.bigJob).toBeNull();
    const big = r.calls.videos.at(-1)!;
    expect(big.model).toBe("black-forest-labs/flux-video-upscale");
    expect(big.source).toBe("bytes");
    // Asking again takes it away.
    v = await r.svc.enlarge("u1", made.film.id);
    expect(v.film.wantBig).toBe(false);
    expect(v.film.cut.big).toBeNull();

    // A film whose pixels would cost more than the film may ever spend is told so, not left to pause.
    const small = rig({ filmMaxPaise: 30_000 });
    const tiny = await small.svc.create("u1", { lane: "film", idea: "a chai ad", length: 12 });
    await small.svc.idle();
    await small.svc.approveScript("u1", tiny.film.id);
    await small.until("u1", tiny.film.id, "board");
    await small.svc.approveBoard("u1", tiny.film.id);
    await small.until("u1", tiny.film.id, "done");
    await expect(small.svc.enlarge("u1", tiny.film.id)).rejects.toThrow(/too long to make bigger/);
  }, 20_000);

  it("films shots that carry one moment on as one take, and cuts it apart", async () => {
    const script = structuredClone(SCRIPT) as typeof SCRIPT & { shots: Record<string, unknown>[] };
    script.shots = [
      { size: "wide", cast: ["ravi"], place: "stall", action: "Ravi lifts the kettle", frame: "the stall", seconds: 4, link: "cut", move: "static" },
      { size: "medium", cast: ["ravi"], place: "stall", action: "He pours, the steam rising", frame: "the counter", seconds: 4, link: "continue", move: "static" },
      { size: "close", cast: ["ravi"], place: "stall", action: "He sets the glass down", frame: "the glass", seconds: 4, link: "continue", move: "static" },
    ];
    const r = rig({ script });
    const made = await r.svc.create("u1", { lane: "film", idea: "a chai ad", length: 12, aspect: "16:9" });
    await r.svc.idle();
    await r.svc.approveScript("u1", made.film.id);
    await r.until("u1", made.film.id, "board");
    await r.svc.approveBoard("u1", made.film.id);
    const done = await r.until("u1", made.film.id, "done");
    expect(done.status).toBe("done");
    // One generation for all three shots, not three.
    expect(r.calls.videos).toHaveLength(1);
    expect(r.calls.videos[0]!.prompt).toContain("ONE CONTINUOUS SHOT, 12 seconds");
    expect(r.calls.videos[0]!.last).toBe(true);
    // Three takes all the same, each its own piece, each checked on its own.
    const kept = (await r.store.getFilm("u1", made.film.id))!;
    expect(kept.takes).toHaveLength(3);
    expect(kept.takes.map((t) => t.n)).toEqual([1, 2, 3]);
    expect(kept.takes[0]!.run).toEqual([1, 2, 3]);
    expect(kept.takes[0]!.cuts).toEqual([0, 4, 8]);
    expect(kept.takes.slice(1).every((t) => t.paise === 0)).toBe(true);
    expect(done.shots.every((s) => s.status === "ok")).toBe(true);
    expect(new Set(kept.takes.map((t) => t.video)).size).toBe(3);
  }, 20_000);

  it("does not pay for the music twice when a film is cut again", async () => {
    const r = rig();
    const made = await r.svc.create("u1", { lane: "film", idea: "a chai ad", length: 12 });
    await r.svc.idle();
    await r.svc.approveScript("u1", made.film.id);
    await r.until("u1", made.film.id, "board");
    await r.svc.approveBoard("u1", made.film.id);
    await r.until("u1", made.film.id, "done");
    expect(r.calls.music).toBe(1);
    await r.svc.revise("u1", made.film.id, { note: "make Ravi say beta", n: 3 });
    await r.until("u1", made.film.id, "done");
    expect(r.calls.cuts).toBe(3);
    expect(r.calls.music).toBe(1);
  });

  it("pauses a film for today when it would need more than the plan allows, and says nothing of money", async () => {
    const r = rig({ failFirstTakeOf: 3, allowance: "You've reached this stretch's limit." });
    const made = await r.svc.create("u1", { lane: "film", idea: "a 12 second ad for my chai stall", length: 12 });
    await r.svc.idle();
    await r.svc.approveScript("u1", made.film.id);
    await r.until("u1", made.film.id, "board");
    await r.svc.approveBoard("u1", made.film.id);
    await r.until("u1", made.film.id, "done");
    await r.svc.revise("u1", made.film.id, { note: "make Ravi say beta", n: 3 });
    const before = r.calls.videos.length;
    for (let i = 0; i < 5; i++) { await r.svc.tick(); await r.svc.idle(); r.clock.t += 30_000; }
    const v = await r.svc.film("u1", made.film.id);
    expect(v.film.hold).toBe("budget");
    expect(r.calls.videos.length).toBe(before);
    expect(r.pushes).toContain("cinema_hold");
  });

  it("a film paused for today goes on by itself once there is room again", async () => {
    const o: Parameters<typeof rig>[0] = { failFirstTakeOf: 3, allowance: "You've reached this stretch's limit." };
    const r = rig(o);
    const made = await r.svc.create("u1", { lane: "film", idea: "a 12 second ad for my chai stall", length: 12 });
    await r.svc.idle();
    await r.svc.approveScript("u1", made.film.id);
    await r.until("u1", made.film.id, "board");
    await r.svc.approveBoard("u1", made.film.id);
    await r.until("u1", made.film.id, "done");
    await r.svc.revise("u1", made.film.id, { note: "make Ravi say beta", n: 3 });
    for (let i = 0; i < 5; i++) { await r.svc.tick(); await r.svc.idle(); r.clock.t += 30_000; }
    expect((await r.svc.film("u1", made.film.id)).film.hold).toBe("budget");
    // The next day, with room in the plan.
    o.allowance = null;
    r.clock.t += 24 * 3_600_000;
    await r.until("u1", made.film.id, "done");
    expect((await r.svc.film("u1", made.film.id)).film.hold).toBeNull();
  });

  it("says a script left unwritten by a restart has failed, so it can be started again", async () => {
    const r = rig();
    const now = r.clock.t;
    await r.store.createFilm({ ...(await import("./cinema-rig.js")).film({ id: "old", status: "writing", script: null, shots: [] }), updatedAt: now - 11 * 60_000 });
    const v = await r.svc.film("u1", "old");
    expect(v.film.status).toBe("failed");
    expect(v.film.error).toMatch(/Start the film again/);
  });

  it("redraws a storyboard after a change to it, and shows it again", async () => {
    const r = rig();
    const made = await r.svc.create("u1", { lane: "film", idea: "a chai ad", length: 12 });
    await r.svc.idle();
    await r.svc.approveScript("u1", made.film.id);
    await r.until("u1", made.film.id, "board");
    const images = r.calls.images;
    const changed = await r.svc.revise("u1", made.film.id, { note: "make Ravi say beta", n: 3 });
    expect(changed.film.status).toBe("boarding");
    const again = await r.until("u1", made.film.id, "board");
    expect(again.status).toBe("board");
    expect(r.calls.images).toBe(images);
  });

  it("never sends a model, a prompt, a provider's job or a blamed model to the app", async () => {
    const r = rig({ failFirstTakeOf: 3 });
    const made = await r.svc.create("u1", { lane: "film", idea: "a 12 second ad for my chai stall", length: 12 });
    await r.svc.idle();
    await r.svc.approveScript("u1", made.film.id);
    await r.until("u1", made.film.id, "board");
    await r.svc.approveBoard("u1", made.film.id);
    await r.until("u1", made.film.id, "done");
    const sent = JSON.stringify(await r.svc.film("u1", made.film.id)) + JSON.stringify(await r.svc.overview("u1"));
    expect(sent).not.toMatch(/kwaivgi|bytedance|google\/|alibaba|minimax|runway\/|"prompt"|"job"|"blamed"|"model"|"pin"|"fix"|"scores"|[Pp]aise|"board"|"price"|spentToday|dailyCap|dayLeft|₹/);
    const p = await r.svc.picture("u1", { words: "a poster that says CHAI" });
    expect(JSON.stringify(p)).not.toMatch(/"model"|"key"|"ownerId"|"paise"/);
  });

  it("is its owner's alone", async () => {
    const r = rig();
    const made = await r.svc.create("u1", { lane: "film", idea: "a chai ad" });
    await expect(r.svc.film("u2", made.film.id)).rejects.toMatchObject({ status: 404 });
    await expect(r.svc.approveScript("u2", made.film.id)).rejects.toMatchObject({ status: 404 });
  });

  it("asks for consent first", async () => {
    const r = rig({ consent: false });
    await expect(r.svc.create("u1", { lane: "film", idea: "a chai ad" })).rejects.toMatchObject({ status: 403, code: "ai_consent_needed" });
  });

  it("refuses a film past the film's cap or the day's, in words without a price", async () => {
    const r = rig({ filmMaxPaise: 100 });
    const made = await r.svc.create("u1", { lane: "film", idea: "a chai ad", length: 12 });
    await r.svc.idle();
    await expect(r.svc.approveScript("u1", made.film.id)).rejects.toMatchObject({ code: "cinema_film_cap" });
    await expect(r.svc.approveScript("u1", made.film.id)).rejects.toThrow(/^[^₹]*$/);
    const day = rig({ dailyPaise: 100 });
    const m2 = await day.svc.create("u1", { lane: "film", idea: "a chai ad", length: 12 });
    await day.svc.idle();
    await expect(day.svc.approveScript("u1", m2.film.id)).rejects.toMatchObject({ code: "cinema_day" });
  });

  it("holds the storyboard to time so the film can be watched before a second of it is filmed", async () => {
    const r = rig();
    const made = await r.svc.create("u1", { lane: "film", idea: "a chai ad", length: 12 });
    await r.svc.idle();
    await r.svc.approveScript("u1", made.film.id);
    const board = await r.until("u1", made.film.id, "board");

    // It is there before the person is asked to say go, and it is a film of its own.
    expect(board.cut.animatic).toBeTruthy();
    expect(board.cut.animaticSeconds).toBeGreaterThan(0);
    expect(board.cut.video).toBeNull();
    // One frame held for each shot, each for as long as its shot will run, and the drift turns so it is not a slideshow.
    expect(r.calls.holds.length).toBe(board.shots.length);
    for (const h of r.calls.holds) expect(h.seconds).toBeGreaterThan(0);
    expect(new Set(r.calls.holds.map((h) => h.drift)).size).toBeGreaterThan(1);
    // Nothing was paid for: no model ran, and no music was made for a thing you watch once.
    const spent = r.charged.length;
    expect(r.calls.videos.length).toBe(0);
    expect(r.calls.music).toBe(0);

    // Redraw a frame and the animatic is made again; nothing else is touched.
    const was = board.cut.animatic;
    await r.svc.revise("u1", made.film.id, { note: "make the stall busier", n: 1 });
    const after = await r.until("u1", made.film.id, "board");
    expect(after.cut.animatic).toBeTruthy();
    expect(after.cut.animatic).not.toBe(was);
    expect(r.charged.length).toBeGreaterThanOrEqual(spent);
  });

  it("puts the film in a room and lays the sounds of what is seen where they happen", async () => {
    const r = rig();
    const made = await r.svc.create("u1", { lane: "film", idea: "a chai ad", length: 12 });
    await r.svc.idle();
    await r.svc.approveScript("u1", made.film.id);
    await r.until("u1", made.film.id, "board");
    await r.svc.approveBoard("u1", made.film.id);
    const done = await r.until("u1", made.film.id, "done");

    // One room under the whole film, kept on it so another cut does not pay for it again.
    expect(done.cut.tone).toBeTruthy();
    const room = r.calls.sfx.filter((x) => /ambience/i.test(x.words));
    expect(room.length).toBe(1);
    expect(room[0]!.words).toContain("the stall");
    expect(room[0]!.words).toMatch(/no music/i);

    // The sound of what is seen, only for the shots whose card says what that is.
    const spots = r.calls.sfx.filter((x) => /sound effect/i.test(x.words));
    expect(spots.length).toBe(1);
    expect(spots[0]!.words).toMatch(/rain on tin/i);

    // Both reached the mix, and the animatic before them did not have them.
    const film = r.calls.mixes.at(-1)!;
    expect(film.tone).toBe(true);
    expect(film.spots).toBe(1);
    expect(r.calls.mixes[0]!.tone).toBe(false);

    // Another shape of the same film reuses the room and the sounds rather than making them again.
    const was = r.calls.sfx.length;
    await r.svc.edition("u1", made.film.id, { aspect: "9:16", captions: false });
    await r.svc.idle();
    await r.until("u1", made.film.id, "done");
    expect(r.calls.sfx.length).toBe(was);
  });

  it("keeps the people and places a film drew, so the next film is the same world", async () => {
    const r = rig();
    const first = await r.svc.create("u1", { lane: "film", idea: "a chai ad", length: 12 });
    await r.svc.idle();
    await r.svc.approveScript("u1", first.film.id);
    await r.until("u1", first.film.id, "board");

    // Nobody pressed anything: handing the storyboard over is what remembers them.
    const cast = await r.store.cast("u1");
    const places = await r.store.places("u1");
    // Only what there is a face for: a person seen in one shot never had a reference sheet drawn, so there is nothing to keep.
    expect(cast.map((c) => c.key)).toEqual(["ravi"]);
    expect(places.map((p) => p.key)).toEqual(["stall"]);
    // Their sheets are their own, under the person rather than under the film.
    for (const a of [...cast, ...places]) expect(a.ref).toContain("/cinema/kept/");
    expect(cast.find((c) => c.key === "ravi")!.look).toBe("fifties");

    // The next film is told about them, and keeps their looks and sheets rather than inventing them again.
    await r.svc.create("u1", { lane: "film", idea: "another chai ad", length: 12 });
    await r.svc.idle();
    const asked = r.directed.at(-1) ?? "";
    expect(asked).toContain("Places the person already has");
    expect(asked).toContain("stall");
  });

  it("deletes a film's files with it", async () => {
    const r = rig();
    const made = await r.svc.create("u1", { lane: "film", idea: "a chai ad", length: 12 });
    await r.svc.idle();
    await r.svc.approveScript("u1", made.film.id);
    await r.until("u1", made.film.id, "board");
    expect(r.blobs.size).toBeGreaterThan(0);
    await r.svc.remove("u1", made.film.id);
    // What is left is the asset bible: the people and places the film drew belong to the person, not to the film, and outlive it.
    const left = [...r.blobs.keys()];
    expect(left.every((k) => k.includes("/cinema/kept/"))).toBe(true);
    expect(left.length).toBeGreaterThan(0);
  });

  it("does not give up on a storyboard over a short outage: a failed step rests, and longer each time", async () => {
    const r = rig({ failImages: 3 });
    const made = await r.svc.create("u1", { lane: "film", idea: "a chai ad", length: 12 });
    await r.svc.idle();
    await r.svc.approveScript("u1", made.film.id);
    // A tick every five seconds, as the server runs it: three failures in fifteen seconds used to fail the film for good.
    for (let i = 0; i < 6; i++) {
      await r.svc.tick();
      await r.svc.idle();
      r.clock.t += 5_000;
    }
    const f = (await r.store.getFilm("u1", made.film.id))!;
    expect(f.status).toBe("boarding");
    expect(Math.max(...Object.values(f.tries ?? {}))).toBeLessThan(3);
    // Once the provider is back, the storyboard is drawn.
    expect((await r.until("u1", made.film.id, "board")).status).toBe("board");
  });

  it("does not count an empty catalog against a step: it is asked again, not given up on", async () => {
    const r = rig({ noImagesFor: 8 });
    const made = await r.svc.create("u1", { lane: "film", idea: "a chai ad", length: 12 });
    await r.svc.idle();
    await r.svc.approveScript("u1", made.film.id);
    const done = await r.until("u1", made.film.id, "board");
    expect(done.status).toBe("board");
    expect((await r.store.getFilm("u1", made.film.id))!.tries ?? {}).toEqual({});
  });

  it("tries again what made it give up, once the person changes the shot or asks again", async () => {
    const r = rig();
    const made = await r.svc.create("u1", { lane: "film", idea: "a chai ad", length: 12 });
    await r.svc.idle();
    await r.svc.approveScript("u1", made.film.id);
    // The storyboard gave up on shot 2's still after three refusals, as the tick would have counted them.
    const giveUp = async () => {
      const f = (await r.store.getFilm("u1", made.film.id))!;
      f.tries = { "still:2": 3 };
      f.shots = f.shots.map((st) => (st.n === 2 ? { ...st, still: null } : st));
      await r.store.saveFilm(f);
      const failed = await r.until("u1", made.film.id, "failed");
      expect(failed.status).toBe("failed");
      expect(failed.error).toContain("Change the words for it and try again");
    };
    await giveUp();
    const changed = await r.svc.revise("u1", made.film.id, { note: "make shot 2 simpler", n: 2 });
    expect(changed.film.status).toBe("script");
    expect(changed.film.error).toBeNull();
    await r.svc.approveScript("u1", made.film.id);
    const images = r.calls.images;
    expect((await r.until("u1", made.film.id, "board")).status).toBe("board");
    expect(r.calls.images).toBeGreaterThan(images);
    expect((await r.store.getFilm("u1", made.film.id))!.tries).toEqual({});

    // Asking for the shot again does the same, without a change to the words.
    expect((await r.svc.revise("u1", made.film.id, { note: "a warmer shot 2", n: 2 })).film.status).toBe("boarding");
    await giveUp();
    const again = await r.svc.retry("u1", made.film.id, 2);
    expect(again.film.status).toBe("boarding");
    expect(again.film.error).toBeNull();
    expect((await r.until("u1", made.film.id, "board")).status).toBe("board");

    // A job that has it tried again (errands/makers.ts): the one drawing that is missing is made, and nothing that was there is made twice.
    expect(await r.svc.goOn("u1", made.film.id)).toBe(false);
    expect((await r.svc.revise("u1", made.film.id, { note: "a colder shot 2", n: 2 })).film.status).toBe("boarding");
    await giveUp();
    const kept = (await r.store.getFilm("u1", made.film.id))!.shots.map((x) => [x.n, x.still]).filter(([n]) => n !== 2);
    expect(await r.svc.goOn("u2", made.film.id)).toBe(false);
    expect(await r.svc.goOn("u1", made.film.id)).toBe(true);
    expect((await r.until("u1", made.film.id, "board")).status).toBe("board");
    expect((await r.store.getFilm("u1", made.film.id))!.shots.map((x) => [x.n, x.still]).filter(([n]) => n !== 2)).toEqual(kept);
  });
});

describe("a picture", () => {
  it("is read, made, looked at and kept", async () => {
    const r = rig();
    const p = await r.svc.picture("u1", { words: "a poster that says CHAI" });
    expect(p.kind).toBe("poster");
    expect(p.url).toMatch(/^\/v1\/cinema\/media\/u\/u1\/cinema\/pictures\//);
    expect(r.calls.images).toBe(2);
    expect((await r.svc.overview("u1")).pictures).toHaveLength(1);
    await r.svc.deletePicture("u1", p.id);
    expect(r.blobs.size).toBe(0);
  });

  it("made in a session is listed for that session, and for no other and nobody else", async () => {
    const r = rig();
    const p = await r.svc.picture("u1", { words: "a poster that says CHAI", session: "s1" });
    await r.svc.picture("u1", { words: "a poster that says TEA", session: "s2" });
    await r.svc.picture("u1", { words: "a poster that says MILK" });
    const here = await r.svc.madeIn("u1", "s1");
    expect(here.map((m) => m.kind)).toEqual(["picture"]);
    expect(here[0]).toMatchObject({ id: p.id });
    expect((await r.svc.madeIn("u1", "s2")).map((m) => m.kind)).toEqual(["picture"]);
    // Naming someone else's session finds nothing of theirs, and theirs is not found by naming yours.
    expect(await r.svc.madeIn("u2", "s1")).toEqual([]);
  });

  it("is never lost to its session: a store that will not take the session keeps the picture without it", async () => {
    const r = rig();
    const real = r.store.addPicture.bind(r.store);
    const seen: (string | null | undefined)[] = [];
    r.store.addPicture = async (p) => { seen.push(p.session); if (p.session) throw new Error("no such session"); return real(p); };
    const p = await r.svc.picture("u1", { words: "a poster that says CHAI", session: "gone" });
    expect(seen).toEqual(["gone", undefined]);
    expect(p.url).toMatch(/\/cinema\/pictures\//);
    expect((await r.svc.overview("u1")).pictures).toHaveLength(1);
    expect(await r.svc.madeIn("u1", "gone")).toEqual([]);
  });

  it("never sends a malformed session to the store, and still throws when there was none to drop", async () => {
    const r = rig();
    const real = r.store.addPicture.bind(r.store);
    const seen: (string | null | undefined)[] = [];
    r.store.addPicture = async (p) => { seen.push(p.session); return real(p); };
    await r.svc.picture("u1", { words: "a poster that says CHAI", session: "x'; drop table--" });
    expect(seen).toEqual([undefined]);
    const broken = rig();
    broken.store.addPicture = async () => { throw new Error("db down"); };
    await expect(broken.svc.picture("u1", { words: "a poster that says CHAI" })).rejects.toThrow("db down");
  });

  it("is made in the shape chosen on the card, and in the one read from the words when none was chosen", async () => {
    const r = rig();
    await r.svc.picture("u1", { words: "a poster that says CHAI", aspect: "9:16" });
    await r.svc.picture("u1", { words: "a poster that says CHAI" });
    // 5:4 is a film's shape that a picture is not made in: the reading of the words stands.
    await r.svc.picture("u1", { words: "a poster that says CHAI", aspect: "5:4" });
    // A poster with words is made as two candidates, so each ask draws twice.
    expect(r.calls.stillAspects).toEqual(["9:16", "9:16", "2:3", "2:3", "2:3", "2:3"]);
  });
});

describe("the crew (docs/cinema.md, The crew)", () => {
  it("makes a clip straight through: the producer says go at both gates, and the person hears when it is ready", async () => {
    const r = rig();
    const made = await r.svc.create("u1", { idea: "a 12 second clip of my chai stall in the rain", length: 12, aspect: "9:16" });
    expect(made.film.lane).toBe("clip");
    await r.svc.idle();
    expect(r.directed[0]).toContain("FORMAT: a clip");
    const done = await r.until("u1", made.film.id, "done");
    expect(done.status).toBe("done");
    expect(r.pushes).not.toContain("cinema_board");
    expect(r.pushes).toContain("cinema_ready");
    expect(r.charged.reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
  });

  it("asks a short once, at the storyboard, and never for its script", async () => {
    const r = rig();
    const made = await r.svc.create("u1", { idea: "a 30 second ad for my chai stall in the rain", length: 30, aspect: "9:16" });
    expect(made.film.lane).toBe("short");
    await r.svc.idle();
    expect((await r.svc.film("u1", made.film.id)).film.status).toBe("boarding");
    const board = await r.until("u1", made.film.id, "board");
    expect(board.status).toBe("board");
    await r.svc.tick();
    await r.svc.idle();
    expect((await r.svc.film("u1", made.film.id)).film.status).toBe("board");
    expect(r.pushes).toContain("cinema_board");
  });

  it("asks a film at both gates, and anything the person asks to read first", async () => {
    const r = rig();
    const long = await r.svc.create("u1", { idea: "a 90 second film about the first monsoon at my stall", length: 90 });
    const read = await r.svc.create("u1", { idea: "a 12 second clip of my stall", length: 12, review: true });
    await r.svc.idle();
    expect((await r.svc.film("u1", long.film.id)).film.status).toBe("script");
    expect((await r.svc.film("u1", read.film.id)).film.status).toBe("script");
  });

  it("stops the producer's go at the same caps the person's go meets, and waits with the reason", async () => {
    const r = rig({ filmMaxPaise: 100 });
    const made = await r.svc.create("u1", { idea: "a 12 second clip of my chai stall in the rain", length: 12 });
    await r.svc.idle();
    const f = (await r.svc.film("u1", made.film.id)).film;
    expect(f.status).toBe("script");
    expect(f.notes[0]).toMatch(/^Waiting for you: This film is bigger than one film can be/);
    expect(r.calls.images).toBe(0);
  });

  it("holds the director's draft to the crew's read-through, but never lets it touch the lines, the people or the places", async () => {
    const read = structuredClone(SCRIPT) as typeof SCRIPT & { shots: Record<string, unknown>[] };
    read.shots[1]!.camera = "a slow push-in on his hands at 85mm, focus racking from the kettle to his face";
    read.shots[2]!.lines = [{ who: "ravi", text: "Something else entirely." }];
    const r = rig({ prep: read });
    const made = await r.svc.create("u1", { lane: "film", idea: "a 12 second ad for my chai stall in the rain", length: 12 });
    await r.svc.idle();
    const f = (await r.svc.film("u1", made.film.id)).film;
    expect(f.script!.shots[1]!.camera).toContain("85mm");
    expect(f.script!.shots[2]!.lines[0]!.text).toBe("Lo, garam chai.");

    const moved = structuredClone(SCRIPT);
    moved.shots[1]!.cast = ["meera"];
    const r2 = rig({ prep: moved });
    const m2 = await r2.svc.create("u1", { lane: "film", idea: "a 12 second ad for my chai stall in the rain", length: 12 });
    await r2.svc.idle();
    expect((await r2.svc.film("u1", m2.film.id)).film.script!.shots[1]!.cast).toEqual(["ravi"]);
  });

  it("draws a shot's still with the maker's own picture model when its camera takes a face only from those", async () => {
    const r = rig();
    const made = await r.svc.create("u1", { lane: "film", idea: "a 12 second ad for my chai stall in the rain", length: 12 });
    await r.svc.idle();
    await r.svc.retry("u1", made.film.id, 2, { model: "bytedance/seedance-2.0" });
    await r.svc.approveScript("u1", made.film.id);
    await r.until("u1", made.film.id, "board");
    const f = await r.store.getFilm("u1", made.film.id);
    expect(f!.shots.find((s) => s.n === 2)!.stillBy).toBe("bytedance-seed/seedream-5-5");
    expect(f!.shots.find((s) => s.n === 3)!.stillBy).toBe("google/gemini-nano-banana-2.1");
    await r.svc.approveBoard("u1", made.film.id);
    await r.until("u1", made.film.id, "done");
    expect(r.calls.videos.some((v) => v.model === "bytedance/seedance-2.0")).toBe(true);
  });

  it("never sends a face-checking maker a still it did not make, and blames it at once when it refuses one", async () => {
    const r = rig({ refuseFace: (m) => m.startsWith("bytedance/") });
    const made = await r.svc.create("u1", { lane: "film", idea: "a 12 second ad for my chai stall in the rain", length: 12 });
    await r.svc.idle();
    await r.svc.approveScript("u1", made.film.id);
    await r.until("u1", made.film.id, "board");
    // Pinned after the stills were drawn by another model: the router keeps the shot away from the maker that would refuse it.
    await r.svc.retry("u1", made.film.id, 3, { model: "bytedance/seedance-2.0" });
    await r.svc.approveBoard("u1", made.film.id);
    const done = await r.until("u1", made.film.id, "done");
    expect(done.status).toBe("done");
    expect(r.calls.videos.filter((v) => v.model.startsWith("bytedance/")).length).toBe(0);

    // Drawn by the maker's own model, and refused all the same: one refusal, then the next camera, not the same one twice.
    const r2 = rig({ refuseFace: (m) => m.startsWith("bytedance/") });
    const m2 = await r2.svc.create("u1", { lane: "film", idea: "a 12 second ad for my chai stall in the rain", length: 12 });
    await r2.svc.idle();
    await r2.svc.retry("u1", m2.film.id, 2, { model: "bytedance/seedance-2.0" });
    await r2.svc.approveScript("u1", m2.film.id);
    await r2.until("u1", m2.film.id, "board");
    await r2.svc.approveBoard("u1", m2.film.id);
    await r2.until("u1", m2.film.id, "done");
    expect(r2.calls.videos.filter((v) => v.model.startsWith("bytedance/")).length).toBe(1);
  });

  it("cuts each take from where it comes alive: the frozen head off, a spoken shot only a breath", async () => {
    const r = rig({ deadEnds: { head: 0.8, tail: 0 } });
    const made = await r.svc.create("u1", { lane: "film", idea: "a 12 second ad for my chai stall in the rain", length: 12 });
    await r.svc.idle();
    await r.svc.approveScript("u1", made.film.id);
    await r.until("u1", made.film.id, "board");
    await r.svc.approveBoard("u1", made.film.id);
    await r.until("u1", made.film.id, "done");
    const last = r.calls.windows.at(-1)!;
    // Shot 1's voice-over needs every second the take has; shot 2 starts once it moves; shot 3 speaks, so it loses a breath at most.
    expect(last).toEqual([null, { from: 0.8, to: 4 }, { from: 0.3, to: 4 }]);
  });

  it("does not move a film forward while films are switched off", async () => {
    const r = rig();
    const made = await r.svc.create("u1", { lane: "film", idea: "a 12 second ad for my chai stall in the rain", length: 12 });
    await r.svc.idle();
    await r.svc.approveScript("u1", made.film.id);
    process.env.CINEMA_FILMS = "false";
    resetConfigForTests();
    try {
      await r.svc.tick();
      await r.svc.idle();
      expect(r.calls.images).toBe(0);
    } finally {
      delete process.env.CINEMA_FILMS;
      resetConfigForTests();
    }
  });
});

describe("the record", () => {
  const settle = () => new Promise((r) => setTimeout(r, 5));
  const make = async (r: ReturnType<typeof rig>, o: { aspect?: string } = {}) => {
    const made = await r.svc.create("u1", { lane: "film", idea: "a 12 second ad for my chai stall in the rain", length: 12, aspect: o.aspect ?? "9:16" });
    await r.svc.idle();
    await r.svc.approveScript("u1", made.film.id);
    await r.until("u1", made.film.id, "board");
    await r.svc.approveBoard("u1", made.film.id);
    const done = await r.until("u1", made.film.id, "done");
    await settle();
    return { id: made.film.id, done };
  };
  const sum = (ts: Awaited<ReturnType<CinemaStore["tallies"]>>, work: string) => ts.filter((t) => t.work === work).reduce((a, t) => a + t.checks, 0);

  it("writes one still check per candidate and one take check per checked take", async () => {
    const r = rig();
    const { id } = await make(r);
    const kept = (await r.store.getFilm("u1", id))!;
    const tallies = await r.store.tallies();
    // The stills: one for the first shot, two for each of the others where people are in frame.
    expect(sum(tallies, "still")).toBe(5);
    expect(sum(tallies, "take")).toBe(kept.takes.filter((t) => t.verdict && !t.from && videoModels().some((m) => m.id === t.model)).length);
    expect(sum(tallies, "take")).toBeGreaterThan(0);
    expect(tallies.filter((t) => t.work === "still").every((t) => t.passes === t.checks)).toBe(true);
  });

  it("writes nothing for a mended take", async () => {
    const plain = rig({ verdictFor: () => good });
    await make(plain);
    const plainChecks = sum(await plain.store.tallies(), "take");
    const r = rig({
      verdictFor: (shot, take) => (shot === 2 && take === 1
        ? { scores: { identity: 8, action: 8, camera: 8, quality: 8, continuity: 8 }, issues: [{ kind: "text", major: true, note: "the sign reads CHIA" }], fix: "the sign reads CHAI" }
        : good),
    });
    const { id } = await make(r);
    const kept = (await r.store.getFilm("u1", id))!;
    expect(kept.takes.some((t) => t.from)).toBe(true);
    const tallies = await r.store.tallies();
    // Shot 2's first take was checked and failed (the camera's own work); the mended take was the edit model's and writes nothing.
    expect(sum(tallies, "take")).toBe(plainChecks + 0);
    expect(tallies.some((t) => t.model === "black-forest-labs/flux-video-edit")).toBe(false);
    expect(tallies.filter((t) => t.work === "take").reduce((a, t) => a + t.passes, 0)).toBe(plainChecks - 1);
  });

  it("counts a maker's refusal", async () => {
    const r = rig({ refuseFace: (m) => m.startsWith("bytedance/") });
    const made = await r.svc.create("u1", { lane: "film", idea: "a 12 second ad for my chai stall in the rain", length: 12 });
    await r.svc.idle();
    await r.svc.retry("u1", made.film.id, 2, { model: "bytedance/seedance-2.0" });
    await r.svc.approveScript("u1", made.film.id);
    await r.until("u1", made.film.id, "board");
    await r.svc.approveBoard("u1", made.film.id);
    await r.until("u1", made.film.id, "done");
    await settle();
    const t = (await r.store.tallies()).find((x) => x.model === "bytedance/seedance-2.0" && x.work === "take");
    expect(t?.refused).toBe(1);
  });

  it("can never cost a film: a store whose record fails changes nothing", async () => {
    class Broken extends MemoryCinemaStore {
      async seen(): Promise<void> { throw new Error("down"); }
      async refused(): Promise<void> { throw new Error("down"); }
      async tallies(): Promise<never> { throw new Error("down"); }
    }
    const shape = async (r: ReturnType<typeof rig>) => {
      const { id, done } = await make(r);
      const kept = (await r.store.getFilm("u1", id))!;
      return { status: done.status, takes: kept.takes.map((t) => [t.n, t.model, t.seconds, t.status]), videos: r.calls.videos.map((v) => v.model), cuts: r.calls.cuts, seconds: kept.cut.seconds };
    };
    const normal = await shape(rig({ failFirstTakeOf: 3 }));
    const broken = await shape(rig({ failFirstTakeOf: 3, store: new Broken() }));
    expect(broken).toEqual(normal);
    expect(normal.status).toBe("done");
    // And the picture door too.
    const r = rig({ store: new Broken() });
    await expect(r.svc.picture("u1", { words: "a poster of a chai glass" })).resolves.toBeTruthy();
  });

  it("gives the router the book: an understudy with a strong enough record is filmed first", async () => {
    const all = videoModels();
    const lead = all.find((m) => m.id === "alibaba/wan-3.0")!;
    const under = { ...lead, id: "alibaba/happywan", under: "alibaba/wan-3.0" };
    const video: CatalogModel[] = [under, lead].map((m) => ({ ...m, audio: true, last: true }));
    const firstTake = async (seed: boolean) => {
      const r = rig({ video, script: { ...SCRIPT, shots: SCRIPT.shots.filter((s) => s.lines === undefined && s.cast.length === 1) } });
      if (seed) {
        for (let i = 0; i < 40; i++) {
          await r.store.seen({ model: "alibaba/happywan", work: "take", pass: i < 36, mean: 8, faults: [] });
          await r.store.seen({ model: "alibaba/wan-3.0", work: "take", pass: i < 30, mean: 8, faults: [] });
        }
      }
      await make(r);
      return r.calls.videos.map((v) => v.model);
    };
    const without = await firstTake(false);
    const withBook = await firstTake(true);
    expect(without.length).toBeGreaterThan(0);
    expect(withBook.length).toBeGreaterThan(0);
    expect(without.every((m) => m === "alibaba/wan-3.0")).toBe(true);
    expect(withBook.every((m) => m === "alibaba/happywan")).toBe(true);
  });

  it("writes a picture's checks down", async () => {
    const r = rig();
    await r.svc.picture("u1", { words: "a poster of a chai glass, CHAI" });
    await settle();
    const t = (await r.store.tallies()).filter((x) => x.work === "picture");
    expect(t.reduce((a, x) => a + x.checks, 0)).toBeGreaterThan(0);
  });
});

describe("a film like one before it (cinema/recipes)", () => {
  const LOOK = { ...bible().look, palette: "only blue" };
  const like = () => ({ bible: bible({ style: "anime", look: LOOK, music: "a lone flute", lookRef: "kept/look", characters: [{ ...bible().characters[0]!, ref: "kept/ravi" }], places: [{ ...bible().places[0]!, ref: "kept/gone" }] }), rhythm: ["1. wide, static, 4s: the rain arrives"] });
  const make = async () => {
    const r = rig();
    r.blobs.set("kept/look", Buffer.from("look")); r.blobs.set("kept/ravi", Buffer.from("ravi"));
    const made = await r.svc.create("u1", { lane: "film", idea: "the same, at a tea garden", length: 12, aspect: "16:9", like: like() });
    await r.svc.idle();
    return { ...r, f: (await r.store.getFilm("u1", made.film.id))! };
  };

  it("has its look, its music and its people, on sheets of its own", async () => {
    const { f, blobs, directed } = await make();
    const b = f.script!.bible;
    expect(b).toMatchObject({ style: "anime", look: LOOK, music: "a lone flute" });
    const own = `u/u1/cinema/films/${f.id}/`;
    expect(b.lookRef).toMatch(own);
    expect(blobs.get(b.lookRef!)?.toString()).toBe("look");
    const ravi = b.characters.find((c) => c.name === "Ravi")!;
    expect(ravi.ref).toMatch(own);
    expect(blobs.get(ravi.ref!)?.toString()).toBe("ravi");
    // A sheet that is gone is drawn again, not pointed at.
    expect(JSON.stringify(f.script)).not.toContain("kept/");
    expect(directed[0]).toContain("the rain arrives");
    expect(directed[0]).not.toContain("kept/");
  });

  it("deleted, it takes its own files and nothing that is kept for others", async () => {
    const { svc, store, blobs, f } = await make();
    f.script!.bible.characters[0]!.ref = "u/u1/cinema/kept/ravi.png";
    blobs.set("u/u1/cinema/kept/ravi.png", Buffer.from("cast"));
    await store.saveFilm(f);
    await svc.remove("u1", f.id);
    expect([...blobs.keys()].sort()).toEqual(expect.arrayContaining(["kept/look", "kept/ravi", "u/u1/cinema/kept/ravi.png"]));
    expect(blobs.has(f.script!.bible.lookRef!)).toBe(false);
  });
});

describe("a picture like one before it", () => {
  it("is drawn from its look, which the eye is not shown as something to match", async () => {
    const r = rig();
    r.blobs.set("kept/look", Buffer.from("look"));
    const drawn: string[] = [], eye: string[] = [], LOOK = Buffer.from("look").toString("base64");
    const d = (r.svc as unknown as { d: CinemaDeps }).d, image = d.media.image, think = d.think;
    d.media.image = async (a) => { drawn.push(JSON.stringify(a)); return image(a); };
    d.think = (u) => async (q) => { if (q.purpose === "cinema.picture.check") eye.push(JSON.stringify(q.user)); return think(u)(q); };
    await r.svc.picture("u1", { words: "a Holi poster", like: "kept/look" });
    expect(drawn.length).toBeGreaterThan(0);
    expect(drawn.every((x) => x.includes(LOOK) && x.includes("the look only"))).toBe(true);
    expect(eye.length).toBeGreaterThan(0);
    expect(eye.some((x) => x.includes(LOOK))).toBe(false);
    // Gone since: made from the words alone.
    drawn.length = 0;
    await r.svc.picture("u1", { words: "a Holi poster", like: "kept/none" });
    expect(drawn.some((x) => x.includes(LOOK))).toBe(false);
  });
});
