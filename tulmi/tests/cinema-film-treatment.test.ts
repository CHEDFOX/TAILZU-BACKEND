/**
 * A FILM IS UNDERSTOOD BEFORE THE DIRECTOR WRITES IT, AND THE FINISHED CUT IS SCREENED AGAINST WHAT IT WAS FOR
 * (src/cinema/plan.ts readRequest, screening.ts, flow.ts, service.ts; docs/cinema.md "The treatment, before the director"):
 *
 *   - a draft, and the setting off, are read by nobody, and then the director's, the read-through's and a change's messages are what
 *     they always were, byte for byte
 *   - a clip is read lightly (the cheap tier), a short and a film deeply (the strong tier); the person's cast and places are named
 *   - the reading reaches the director, the read-through and a change; a reading that fails stops nothing; its cost is the film's
 *   - it is kept on the film and reused by a change, another cut and a restart: never asked twice
 *   - the finished cut is screened once, only when there is a reading, for one call and nothing else; the notes are kept and shown in
 *     words, never with a number or a model; a call that fails leaves the film done as it always was
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.NODE_ENV = "test";
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
});

import { usdToPaise } from "../src/code/brain/money.js";
import { blankShot, prints, steps, type FlowCtx } from "../src/cinema/flow.js";
import { askThrough, direct, prep, readDepth, readRequest, revise, type ReadAsk, type Think } from "../src/cinema/plan.js";
import { laneBrief } from "../src/cinema/producer.js";
import { SCREEN_CAP, wantsScreening } from "../src/cinema/screening.js";
import { CinemaService, type CinemaDeps, type MediaPorts } from "../src/cinema/service.js";
import { MemoryCinemaStore } from "../src/cinema/store.js";
import { tellEye, tellMaker, treatmentFrom, type Treatment } from "../src/cinema/treatment/index.js";
import { normalize } from "../src/cinema/treatment/understand.js";
import { holdPaise } from "../src/cinema/treatment/hold.js";
import type { Film } from "../src/cinema/types.js";
import { bible, imageModels, jobModels, shots, videoModels } from "./cinema-rig.js";

const TREATMENT_JSON = {
  craft: "ad", purpose: "that a viewer wants a chai at the stall", viewer: "people on a phone, in a feed", must: ["the stall is called Ravi's"],
  assumed: ["the film ends on the name"], unsure: null, idea: "Ravi pours one chai in the first rain; the last shot holds the name", why: "one promise, one image",
  others: [], hazards: [{ risk: "the name melts", plan: "it is held still on the last shot" }],
  accept: ["the chai is plain within the first shots", "the last shot holds the stall's name"],
};
const GOOD = { scores: { identity: 9, action: 9, camera: 8, quality: 9, continuity: 9 }, issues: [], fix: null };
const treatment = (): Treatment => normalize(TREATMENT_JSON, "film", "deep")!;

const SCRIPT = {
  bible: {
    title: "Chai in the Rain", logline: "A stall becomes a shelter.", genre: "ad", tone: "warm", style: "live", language: "hi",
    look: { palette: "amber and teal", light: "monsoon light", lens: "anamorphic", stock: "35mm" },
    characters: [{ key: "ravi", name: "Ravi", look: "fifties", wardrobe: "blue kurta" }],
    places: [{ key: "stall", name: "the stall", look: "tin roof" }],
    music: "slow tabla",
  },
  shots: [
    { size: "wide", move: "drone", cast: [], place: "stall", action: "Rain sweeps over the stall", frame: "The stall in the rain", end: "rain on the roof", seconds: 4 },
    { size: "medium", cast: ["ravi"], place: "stall", action: "Ravi pours chai", frame: "Ravi at the counter", seconds: 4, sound: "rain on tin" },
  ],
};
const good = { scores: { identity: 9, action: 9, camera: 8, quality: 9, continuity: 9 }, issues: [], fix: null };

/** A model that answers by purpose, and remembers what it was asked. */
interface Seen { purpose: string; tier: string; reasoning?: string; maxTokens: number; user: string; capPaise: number }
function model(o: { treatment?: unknown; screening?: unknown; usd?: number; revised?: unknown } = {}) {
  const seen: Seen[] = [];
  const think: Think = async (q) => {
    const user = typeof q.user === "string" ? q.user : q.user.map((p) => ("text" in p ? p.text : "[image]")).join("\n");
    seen.push({ purpose: q.purpose, tier: q.tier, reasoning: q.reasoning, maxTokens: q.maxTokens, user, capPaise: q.capPaise });
    const usd = o.usd ?? 0.05;
    if (q.purpose.startsWith("cinema.treatment")) {
      if (o.treatment instanceof Error) throw o.treatment;
      return { json: o.treatment === undefined ? TREATMENT_JSON : o.treatment, text: "", usd };
    }
    if (q.purpose === "cinema.screening") {
      if (o.screening instanceof Error) throw o.screening;
      return { json: o.screening === undefined ? { missed: [2], note: "the name is held only in the last frame; show it by the third second" } : o.screening, text: "", usd: 0.01 };
    }
    if (q.purpose === "cinema.revise" && o.revised) return { json: o.revised, text: "", usd };
    if (q.purpose === "cinema.direct" || q.purpose === "cinema.revise") return { json: SCRIPT, text: "", usd };
    return { json: good, text: "", usd: 0.001 };
  };
  return { think, seen, of: (p: string) => seen.filter((s) => s.purpose === p || s.purpose.startsWith(`${p}.`)) };
}

const asked = (over: Partial<ReadAsk> = {}): ReadAsk => ({
  idea: "a 12 second ad for my chai stall in the rain", length: 12, aspect: "9:16", language: "en", lane: "film", tier: "standard", cast: [], places: [], mode: "auto", ...over,
});

describe("how far a film's request is read", () => {
  it("is not read at all for a draft, nor with the setting off", () => {
    expect(readDepth(asked({ tier: "draft" }))).toBe("none");
    expect(readDepth(asked({ tier: "draft", lane: "clip" }))).toBe("none");
    expect(readDepth(asked({ mode: "off" }))).toBe("none");
  });

  it("is read lightly for a clip and deeply for a short and a film", () => {
    expect(readDepth(asked({ lane: "clip" }))).toBe("light");
    expect(readDepth(asked({ lane: "short" }))).toBe("deep");
    expect(readDepth(asked({ lane: "film" }))).toBe("deep");
  });

  it("has a clip thought through briefly by a reasoning model at a small price, a film hard by the strong model, each capped at its own worst case", async () => {
    const m = model();
    const tally = { usd: 0 };
    const clip = await readRequest(askThrough(m.think, tally), asked({ lane: "clip" }));
    const film = await readRequest(askThrough(m.think, tally), asked({ lane: "film" }));
    expect(clip).not.toBeNull();
    expect(film).not.toBeNull();
    const [a, b] = m.of("cinema.treatment");
    expect([a!.tier, b!.tier]).toEqual(["code", "strong"]);
    expect([a!.reasoning, b!.reasoning]).toEqual(["low", "high"]);
    expect(a!.capPaise).toBe(holdPaise({ tier: "code", maxTokens: a!.maxTokens, user: a!.user as string }));
    expect(b!.capPaise).toBe(holdPaise({ tier: "strong", maxTokens: b!.maxTokens, user: b!.user as string }));
    expect(a!.capPaise).toBeLessThan(b!.capPaise);
    expect(tally.usd).toBeCloseTo(0.1, 5);
  });

  it("is told the length, the frame, the language, the lane in a line, and the names of the person's own cast and places", async () => {
    const m = model();
    await readRequest(askThrough(m.think, { usd: 0 }), asked({
      lane: "clip", cast: [{ key: "ravi", name: "Ravi", look: "", wardrobe: "", voice: "", ref: null }], places: [{ key: "stall", name: "the chai stall", look: "", ref: null }],
    }));
    const said = m.of("cinema.treatment")[0]!.user;
    expect(said).toContain("About 12 seconds");
    expect(said).toContain("Frame 9:16");
    expect(said).toContain("one moment, not a story");
    expect(said).toContain("Ravi");
    expect(said).toContain("the chai stall");
  });

  it("stops nothing when the call fails: no treatment, and no error", async () => {
    expect(await readRequest(askThrough(model({ treatment: new Error("down") }).think, { usd: 0 }), asked())).toBeNull();
    expect(await readRequest(askThrough(model({ treatment: "nonsense" }).think, { usd: 0 }), asked())).toBeNull();
    expect(await readRequest(askThrough(model().think, { usd: 0 }), asked({ tier: "draft" }))).toBeNull();
  });
});

describe("the director, the read-through and a change work to it", () => {
  const ask = { idea: "a chai ad", length: 8, aspect: "9:16" as const, language: "hi", lane: "film" as const };

  it("are asked exactly as they always were without one, byte for byte", async () => {
    const m = model();
    await direct(m.think, { ...ask, prep: false });
    expect(m.of("cinema.direct")[0]!.user).toBe([
      "Request: <<<a chai ad>>>",
      "Length: about 8 seconds. Frame: 9:16. Language unless the request says otherwise: hi.",
      laneBrief("film"),
    ].join("\n"));
    const s = structuredClone(SCRIPT) as never;
    await prep(m.think, s, { length: 8, lane: "film" });
    expect(m.of("cinema.prep")[0]!.user).toBe(`${laneBrief("film")}\nThe director's draft: ${JSON.stringify(s)}`);
    const script = { bible: bible(), shots: shots() };
    await revise(m.think, script, "make it warmer", { length: 20 });
    expect(m.of("cinema.revise")[0]!.user).toBe(`Current film: ${JSON.stringify(script)}\n\nNote: <<<make it warmer>>>`);
    await revise(m.think, script, "closer", { length: 20, n: 2 });
    expect(m.of("cinema.revise")[1]!.user).toBe(`Current film: ${JSON.stringify(script)}\n\nNote about shot 2: <<<closer>>>`);
  });

  it("are told how the request was read, in their user message and nowhere else", async () => {
    const m = model();
    const t = treatment();
    await direct(m.think, { ...ask, treatment: t });
    const dir = m.of("cinema.direct")[0]!.user;
    expect(dir).toContain(tellMaker(t));
    expect(dir).toContain("that a viewer wants a chai at the stall");
    expect(dir.startsWith("Request: <<<a chai ad>>>")).toBe(true);
    expect(m.of("cinema.prep")[0]!.user).toContain(tellMaker(t));
    expect(m.of("cinema.prep")[0]!.user).toContain("The director's draft:");
    await revise(m.think, { bible: bible(), shots: shots() }, "warmer", { length: 20, treatment: t });
    const rev = m.of("cinema.revise")[0]!.user;
    expect(rev).toContain(tellMaker(t, { page: false }));
    expect(rev).not.toContain("is done:");
    expect(rev).toContain("Note: <<<warmer>>>");
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------
// The flow: when a cut is watched.

const flowFilm = (over: Partial<Film> = {}): Film => {
  const b = bible({ lookRef: "look" });
  for (const x of [...b.characters, ...b.places]) x.ref = `ref-${x.key}`;
  const script = { bible: b, shots: shots().slice(0, 2).map((c) => ({ ...c, link: "cut" as const, vo: null, lines: [] })) };
  const base: Film = {
    id: "f", ownerId: "u", status: "cutting", hold: null, idea: "x", aspect: "16:9", tier: "standard", length: 10, voice: "nova", budgetPaise: 100_000, spentPaise: 1_000, script,
    shots: script.shots.map((c) => ({ ...blankShot(c.n), still: `s${c.n}`, take: `t${c.n}`, status: "ok" })),
    takes: [], cut: { video: "film.mp4", srt: null, seconds: 10, of: null }, notes: [], error: null, createdAt: 0, updatedAt: 0,
    ...over,
  };
  const p = prints(base);
  base.shots = base.shots.map((s) => ({ ...s, stillOf: p.still.get(s.n) ?? null, takeOf: p.take.get(s.n) ?? null }));
  const q = prints(base);
  base.takes = base.shots.map((s) => ({ id: `t${s.n}`, n: s.n, model: "m", of: q.take.get(s.n)!, job: null, prompt: "", seconds: 5, status: "done", paise: 0, video: "v", lastFrame: null, verdict: { ...GOOD, pass: true }, error: null, startedAt: 0, endedAt: 0, polledAt: null }));
  base.cut = { ...base.cut, of: q.cut };
  return base;
};
const ctx = (over: Partial<FlowCtx> = {}): FlowCtx => ({ now: 0, busy: new Set(), cost: (s) => (s.kind === "screen" ? SCREEN_CAP : 0), ...over });

describe("when the director watches the cut", () => {
  it("is due for a finished cut of a film that was read, and holds the film at cutting until it is done", () => {
    const f = flowFilm({ treatment: treatment() });
    const out = steps(f, ctx());
    expect(out).toEqual([{ kind: "screen" }]);
    expect(out.some((s) => s.kind === "move" && s.status === "done")).toBe(false);
  });

  it("is not due for a film with no reading, nor for a cut already watched, nor one that is being watched", () => {
    expect(steps(flowFilm(), ctx())).toEqual([{ kind: "move", status: "done", hold: null }]);
    const f = flowFilm({ treatment: treatment() });
    const watched = { ...f, screening: { of: f.cut.of!, missed: [], note: null } };
    expect(steps(watched, ctx())).toEqual([{ kind: "move", status: "done", hold: null }]);
    expect(steps(f, ctx({ busy: new Set(["screen"]), left: 0 }))).toEqual([]);
  });

  it("is due again for a cut that has changed, and never for a cut that is not made yet", () => {
    const f = flowFilm({ treatment: treatment() });
    expect(wantsScreening({ ...f, screening: { of: "an older cut", missed: [], note: null } }, f.cut.of!)).toBe(true);
    expect(wantsScreening({ ...f, cut: { ...f.cut, video: null } }, f.cut.of!)).toBe(false);
    expect(wantsScreening(f, "a cut that is not this one")).toBe(false);
  });

  it("is skipped when the film has not the room for its one call, and the film is done", () => {
    const f = flowFilm({ treatment: treatment() });
    expect(steps(f, ctx({ left: SCREEN_CAP - 1 }))).toEqual([{ kind: "move", status: "done", hold: null }]);
  });

  it("is given up after three failures in a row, and the film is done", () => {
    const f = flowFilm({ treatment: treatment(), tries: { screen: 3 } });
    expect(steps(f, ctx())).toEqual([{ kind: "move", status: "done", hold: null }]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------
// The whole engine, with every model faked.

function rig(o: { treatment?: "off" | "auto" | "deep"; model?: ReturnType<typeof model>; store?: MemoryCinemaStore } = {}) {
  const store = o.store ?? new MemoryCinemaStore();
  const blobs = new Map<string, Buffer>();
  const charged: number[] = [];
  const clock = { t: 1_000_000 };
  const m = o.model ?? model();
  let images = 0;
  const media: MediaPorts = {
    image: async () => { images++; return { bytes: Buffer.from(`png${images}`), type: "image/png", usd: 0.04 }; },
    startVideo: async () => "job",
    videoStatus: async (job) => ({ status: "done", url: `https://x/${job}`, usd: 0.05 }),
    fetchVideo: async (url) => Buffer.from(`mp4:${url}`),
    music: async () => ({ bytes: Buffer.from("mp3"), usd: 0.04 }),
    tts: async () => ({ audio: Buffer.from("voice"), usd: 0.002 }),
    frames: async () => ({ frames: [Buffer.from("f1"), Buffer.from("f2")], last: Buffer.from("last"), seconds: 8 }),
    slice: async (_b, starts) => starts.map((_s, i) => ({ video: Buffer.from(`piece${i}`), last: Buffer.from(`last${i}`), seconds: 4 })),
    seconds: async () => 3,
    cut: async (input) => ({ video: Buffer.from(`film of ${input.shots.length}`), srt: null, seconds: 8 }),
  };
  const deps: CinemaDeps = {
    store,
    blobs: { put: async (k, d) => { blobs.set(k, d); }, get: async (k) => blobs.get(k) ?? null, delete: async (k) => { blobs.delete(k); } },
    think: () => m.think,
    models: async () => ({ video: videoModels(), image: imageModels(), jobs: jobModels() }),
    media,
    charge: (_u, usd) => charged.push(usd),
    aiAllowed: async () => true,
    notify: async () => undefined,
    live: () => undefined,
    fx: 88,
    filmMaxPaise: 1_000_000,
    dailyPaise: 1_000_000,
    ...(o.treatment === undefined ? {} : { treatment: o.treatment }),
    now: () => clock.t,
    log: () => undefined,
    id: (() => { let n = 0; return () => `id${++n}`; })(),
  };
  const svc = new CinemaService(deps);
  const until = async (id: string, status: string, max = 60) => {
    for (let i = 0; i < max; i++) {
      await svc.tick();
      await svc.idle();
      clock.t += 30_000;
      const f = (await svc.film("u1", id)).film;
      if (f.status === status) return f;
    }
    return (await svc.film("u1", id)).film;
  };
  return { svc, store, m, charged, until, deps, blobs };
}

/** A film through to its finished cut. */
async function made(r: ReturnType<typeof rig>, lane: "clip" | "film" = "film", tier?: string) {
  const v = await r.svc.create("u1", { lane, idea: "a 8 second ad for my chai stall in the rain", length: 8, aspect: "9:16", ...(tier ? { tier } : {}) });
  await r.svc.idle();
  if (lane === "film") {
    await r.svc.approveScript("u1", v.film.id);
    await r.until(v.film.id, "board");
    await r.svc.approveBoard("u1", v.film.id);
  }
  return { id: v.film.id, done: await r.until(v.film.id, "done") };
}

describe("a film read before it is written", () => {
  it("is asked once, strongly for a film, kept on the film, and told to the director and the read-through", async () => {
    const r = rig({ treatment: "auto" });
    const v = await r.svc.create("u1", { lane: "film", idea: "a chai ad", length: 8, aspect: "9:16" });
    await r.svc.idle();
    expect(r.m.of("cinema.treatment")).toHaveLength(1);
    expect(r.m.of("cinema.treatment")[0]!.tier).toBe("strong");
    expect(r.m.of("cinema.direct")[0]!.user).toContain("that a viewer wants a chai at the stall");
    expect(r.m.of("cinema.prep")[0]!.user).toContain("that a viewer wants a chai at the stall");
    const row = (await r.store.getFilm("u1", v.film.id))!;
    expect(treatmentFrom(row.treatment)?.purpose).toBe(TREATMENT_JSON.purpose);
    expect(row.status).toBe("script");
  });

  it("is asked lightly, by a reasoning model at a small price, for a clip", async () => {
    const r = rig({ treatment: "auto" });
    await r.svc.create("u1", { lane: "clip", idea: "rain on a window", length: 8, aspect: "9:16" });
    await r.svc.idle();
    expect(r.m.of("cinema.treatment")[0]!).toMatchObject({ tier: "code", reasoning: "low" });
  });

  it("is not asked for a draft, nor with the setting off or absent, and the director's message is what it always was", async () => {
    for (const [mode, tier] of [["auto", "draft"], ["off", "standard"], [undefined, "standard"]] as const) {
      const r = rig(mode ? { treatment: mode } : {});
      const v = await r.svc.create("u1", { lane: "film", idea: "a chai ad", length: 8, aspect: "9:16", tier });
      await r.svc.idle();
      expect(r.m.of("cinema.treatment"), `${mode} ${tier}`).toHaveLength(0);
      expect(r.m.of("cinema.direct")[0]!.user).not.toContain("How this request was read");
      expect((await r.store.getFilm("u1", v.film.id))!.treatment).toBeUndefined();
    }
  });

  it("is written exactly as before when the reading fails, and is not screened", async () => {
    const r = rig({ treatment: "auto", model: model({ treatment: new Error("down") }) });
    const { id, done } = await made(r);
    expect(done.status).toBe("done");
    expect(r.m.of("cinema.direct")[0]!.user).not.toContain("How this request was read");
    expect(r.m.of("cinema.screening")).toHaveLength(0);
    expect((await r.store.getFilm("u1", id))!.treatment).toBeUndefined();
  });

  it("counts what the reading cost in the film's spend and on the person's meter", async () => {
    const r = rig({ treatment: "auto", model: model({ usd: 0.07 }) });
    const v = await r.svc.create("u1", { lane: "film", idea: "a chai ad", length: 8, aspect: "9:16" });
    await r.svc.idle();
    const row = (await r.store.getFilm("u1", v.film.id))!;
    expect(row.spentPaise).toBe(usdToPaise(0.07, 88));
    expect(r.charged).toContain(0.07);
    const none = rig({ treatment: "off", model: model({ usd: 0.07 }) });
    const w = await none.svc.create("u1", { lane: "film", idea: "a chai ad", length: 8, aspect: "9:16" });
    await none.svc.idle();
    expect((await none.store.getFilm("u1", w.film.id))!.spentPaise).toBe(0);
  });

  it("keeps the purpose through a change and does not read the request again", async () => {
    const r = rig({ treatment: "auto" });
    const { id } = await made(r);
    await r.svc.revise("u1", id, { note: "make the rain heavier" });
    expect(r.m.of("cinema.treatment")).toHaveLength(1);
    const rev = r.m.of("cinema.revise")[0]!.user;
    expect(rev).toContain("that a viewer wants a chai at the stall");
    expect(rev).not.toContain("is done:");
  });

  it("is read back from the row by a service that has just started", async () => {
    const store = new MemoryCinemaStore();
    const a = rig({ treatment: "auto", store });
    const { id } = await made(a);
    const b = rig({ treatment: "auto", store });
    await b.svc.revise("u1", id, { note: "make the rain heavier" });
    expect(b.m.of("cinema.treatment")).toHaveLength(0);
    expect(b.m.of("cinema.revise")[0]!.user).toContain("that a viewer wants a chai at the stall");
  });
});

describe("the director watches the cut", () => {
  it("looks once, at frames in time order with their seconds, and keeps the notes", async () => {
    const r = rig({ treatment: "auto" });
    const { id, done } = await made(r);
    expect(done.status).toBe("done");
    const looks = r.m.of("cinema.screening");
    expect(looks).toHaveLength(1);
    expect(looks[0]!.tier).toBe("vision");
    expect(looks[0]!.capPaise).toBeLessThanOrEqual(SCREEN_CAP);
    expect(looks[0]!.user).toContain("1. the chai is plain within the first shots");
    expect(looks[0]!.user).toMatch(/Frame 1, at [\d.]+ s:[\s\S]*Frame 2, at [\d.]+ s:/);
    const row = (await r.store.getFilm("u1", id))!;
    expect(row.screening).toEqual({ of: done.cut.of, missed: ["the last shot holds the stall's name"], note: "the name is held only in the last frame; show it by the third second" });
  });

  it("is shown in plain words, and never a number, a model, a prompt or a cost", async () => {
    const r = rig({ treatment: "auto" });
    const { id } = await made(r);
    const v = await r.svc.film("u1", id);
    expect(v.film.screened).toEqual({ missed: ["the last shot holds the stall's name"], note: "the name is held only in the last frame; show it by the third second" });
    expect(v.film.read?.title).toBe("How I read it");
    const json = JSON.stringify(v);
    for (const word of ["hazards", "\"accept\"", "\"treatment\"", "\"screening\"", "\"model\"", "cinema_screening", "spentPaise", "budgetPaise", "paise"]) expect(json, word).not.toContain(word);
  });

  it("costs its one call and nothing else, and changes nothing about the film", async () => {
    const withIt = rig({ treatment: "auto" });
    const a = await made(withIt);
    const without = rig({ treatment: "auto", model: model({ screening: new Error("no")}) });
    const b = await made(without);
    const kept = async (r: typeof withIt, id: string) => (await r.store.getFilm("u1", id))!;
    const ra = await kept(withIt, a.id);
    const rb = await kept(without, b.id);
    expect(ra.spentPaise - rb.spentPaise).toBe(usdToPaise(0.01, 88));
    expect(ra.takes.length).toBe(rb.takes.length);
    expect(ra.script).toEqual(rb.script);
    expect(ra.cut.of).toBe(rb.cut.of);
    expect(ra.status).toBe("done");
  });

  it("is not asked again after a restart or for the same cut, but is for a new cut", async () => {
    const store = new MemoryCinemaStore();
    const heavier = structuredClone(SCRIPT);
    heavier.shots[1]!.action = "Ravi pours chai as the rain turns heavy";
    const r = rig({ treatment: "auto", store, model: model({ revised: heavier }) });
    const { id, done } = await made(r);
    expect(r.m.of("cinema.screening")).toHaveLength(1);
    const again = rig({ treatment: "auto", store });
    await again.svc.tick();
    await again.svc.idle();
    await again.svc.film("u1", id);
    expect(again.m.of("cinema.screening")).toHaveLength(0);
    // A change that alters a take makes a new cut, and the new cut is watched.
    await r.svc.revise("u1", id, { note: "make the rain heavier", n: 2 });
    const next = await r.until(id, "done");
    expect(next.cut.of).not.toBe(done.cut.of);
    expect(r.m.of("cinema.screening")).toHaveLength(2);
    // The notes now shown are the new cut's.
    expect((await r.svc.film("u1", id)).film.screened?.note).toBeTruthy();
  });

  it("is not asked again when a change leaves the cut as it was", async () => {
    const r = rig({ treatment: "auto" });
    const { id, done } = await made(r);
    await r.svc.revise("u1", id, { note: "the same, please" });
    const next = await r.until(id, "done");
    expect(next.cut.of).toBe(done.cut.of);
    expect(r.m.of("cinema.screening")).toHaveLength(1);
  });

  it("is not made for a film with no reading", async () => {
    const r = rig({ treatment: "off" });
    const { id, done } = await made(r);
    expect(done.status).toBe("done");
    expect(r.m.of("cinema.screening")).toHaveLength(0);
    expect((await r.svc.film("u1", id)).film.screened).toBeUndefined();
    expect((await r.svc.film("u1", id)).film.read).toBeUndefined();
  });

  it("leaves the film done as it was when the look fails, and does not ask again", async () => {
    const r = rig({ treatment: "auto", model: model({ screening: new Error("vision is down") }) });
    const { id, done } = await made(r);
    expect(done.status).toBe("done");
    expect(done.cut.video).toBeTruthy();
    expect(r.m.of("cinema.screening")).toHaveLength(1);
    await r.svc.tick();
    await r.svc.idle();
    expect(r.m.of("cinema.screening")).toHaveLength(1);
    expect((await r.svc.film("u1", id)).film.screened).toBeUndefined();
  });

  it("says nothing when the film shows everything it was for and has no note", async () => {
    const r = rig({ treatment: "auto", model: model({ screening: { missed: [], note: null } }) });
    const { id } = await made(r);
    expect((await r.svc.film("u1", id)).film.screened).toBeUndefined();
  });

  it("does not hand the film's checks to the eyes on a shot", async () => {
    const r = rig({ treatment: "auto" });
    await made(r);
    const eyes = [...r.m.of("cinema.check")];
    expect(eyes.length).toBeGreaterThan(0);
    for (const e of eyes) expect(e.user).not.toContain(tellEye(treatment()).split("\n")[0]!);
  });
});
