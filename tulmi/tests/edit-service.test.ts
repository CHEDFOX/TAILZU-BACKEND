/** The edit desk run whole (cinema/edit/service.ts): real files and a real ffmpeg, with the models, the music studio and the store made up. */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.NODE_ENV = "test"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; });
// Real ffmpeg, many times a test: seconds of work, more when the machine is busy.
vi.setConfig({ testTimeout: 60_000 });

const { EditService, editKeysOf, MAX_PROJECTS } = await import("../src/cinema/edit/service.js");
const { MediaError } = await import("../src/cinema/openrouter.js");
const { SongRefused } = await import("../src/cinema/edit/songs.js");
const { MemoryTable } = await import("../src/botsBots/rows.js");
import type { Makers } from "../src/cinema/edit/made.js";
import type { EditDeps, Origin } from "../src/cinema/edit/service.js";
import type { SongMaker, SongOut } from "../src/cinema/edit/songs.js";
import type { Studio } from "../src/cinema/edit/studio.js";
import type { EditRow } from "../src/cinema/edit/types.js";

const have = spawnSync("ffmpeg", ["-version"]).status === 0;
let dir = "";
let pic: Buffer, blue: Buffer, clip: Buffer, green: Buffer, tone: Buffer, long: Buffer;
beforeAll(() => {
  if (!have) return;
  dir = mkdtempSync(join(tmpdir(), "edit-svc-"));
  const gen = (name: string, args: string[]): Buffer => { const p = join(dir, name); execFileSync("ffmpeg", ["-loglevel", "error", "-y", ...args, p]); return readFileSync(p); };
  const film = (c: string, d: number) => ["-f", "lavfi", "-i", `color=${c}:s=160x120:r=24:d=${d}`, "-f", "lavfi", "-i", `sine=440:d=${d}`, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac"];
  pic = gen("p.png", ["-f", "lavfi", "-i", "color=red:s=200x120", "-frames:v", "1"]);
  blue = gen("b.png", ["-f", "lavfi", "-i", "color=blue:s=200x120", "-frames:v", "1"]);
  clip = gen("c.mp4", film("red", 4));
  green = gen("g.mp4", film("green", 2));
  tone = gen("t.mp3", ["-f", "lavfi", "-i", "sine=440:d=6"]);
  long = gen("l.mp3", ["-f", "lavfi", "-i", "sine=440:d=24"]);
}, 60_000);
afterAll(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

const ME = "u1";
/** A song model: hands back `sound` with a memory when it can change songs, and keeps what it was asked. */
function maker(o: { sound?: () => Buffer; changes?: boolean; refuse?: (n: number) => "voice" | "words" | null; seen?: unknown[] } = {}): SongMaker {
  let n = 0;
  const out = async (what: unknown): Promise<SongOut> => {
    o.seen?.push(what);
    const no = o.refuse?.(++n);
    if (no) throw new SongRefused(no);
    return { bytes: (o.sound ?? (() => tone))(), type: "audio/mpeg", usd: 0.1, plan: "[Chorus] 0:02 to 0:04", memory: o.changes ? Buffer.from(`memory ${o.seen?.length ?? 0}`) : null };
  };
  return { changes: o.changes === true, make: (x) => out(x), change: (x) => out({ ask: x.ask, ...(x.memory ? { memory: x.memory.toString() } : {}), ...(x.sound ? { sound: x.sound.type } : {}) }) };
}
function desk(o: { plan?: unknown; makers?: Partial<Makers>; ai?: boolean; maxPaise?: number; table?: InstanceType<typeof MemoryTable<EditRow>>; store?: Map<string, Buffer> } = {}) {
  const table = o.table ?? new MemoryTable<EditRow>();
  const store = o.store ?? new Map<string, Buffer>();
  const said: string[] = [], charged: number[] = [], told: string[] = [];
  const none = async (): Promise<never> => { throw new Error("not asked for in this test"); };
  const makers = {
    picture: none, cutout: none, editors: async () => [], animators: async () => [], enlarger: async () => null, startClip: none, clip: none, fetchClip: none,
    music: async () => null, effect: async () => null, voice: none, separate: none, songs: maker(), studio: null, ...o.makers,
  } as Makers;
  const things: Record<string, () => Origin> = {
    "picture:p1": () => ({ key: "k/p1", bytes: pic, type: "image/png", kind: "image", name: "A red card", ours: true }),
    "film:f1": () => ({ key: "k/f1", bytes: clip, type: "video/mp4", kind: "video", name: "A film", ours: true }),
    "upload:s1": () => ({ key: "k/s1", bytes: tone, type: "audio/mpeg", kind: "sound", name: "tone.mp3", ours: false }),
    "upload:i1": () => ({ key: "k/i1", bytes: blue, type: "image/png", kind: "image", name: "logo.png", ours: false }),
    "upload:bad": () => ({ key: "k/bad", bytes: Buffer.from("not a sound"), type: "audio/mpeg", kind: "sound", name: "bad.mp3", ours: false }),
  };
  const deps: EditDeps = {
    table, makers,
    origin: async (owner, from, id) => (owner === ME ? things[`${from}:${id}`]?.() ?? null : null),
    files: {
      put: async (k, d) => { store.set(k, d); }, get: async (k) => store.get(k) ?? null, drop: async (k) => { store.delete(k); },
      key: (u, e, n) => `${u}/${e}/${n}`, link: (k) => `https://x.test/${k}?sig=1`,
    },
    think: () => (async (a: { user: unknown }) => { said.push(JSON.stringify(a.user)); return { json: o.plan ?? {}, usd: 0.001 }; }) as never,
    charge: async (_u, usd) => { charged.push(usd); },
    allowed: async () => o.ai !== false, maxPaise: o.maxPaise ?? 30_000, fx: 85,
    publish: () => undefined, notify: async (_u, m) => { told.push(m.body); },
    asPerson: (_u, w) => w(), wait: async () => undefined,
  };
  return { s: new EditService(deps), table, store, said, charged, told };
}
const editor = { model: "m", usd: () => 0.5, maxPrompt: 500, task: true };

describe.skipIf(!have)("the edit desk", () => {
  it("opens the same project each time, only what is the person's own, and lets go of every file with it", async () => {
    const d = desk();
    const a = await d.s.open(ME, "picture", "p1");
    expect(a).toMatchObject({ kind: "image", state: "ready", head: 1 });
    expect((await d.s.open(ME, "picture", "p1")).id).toBe(a.id);
    await expect(d.s.open("u2", "picture", "p1")).rejects.toThrow(/yours/);
    await expect(d.s.change("u2", a.id, { ops: [{ do: "crop", pick: "1:1" }] })).rejects.toThrow(/no such edit/);
    await d.s.forAccountDelete(ME);
    expect(d.store.size).toBe(0);
    expect(d.table.rows).toEqual([]);
  });

  it("taps make versions; undo and a change from an older one lose nothing; no AI is needed", async () => {
    const d = desk({ ai: false });
    const { id } = await d.s.open(ME, "picture", "p1");
    expect((await d.s.change(ME, id, { ops: [{ do: "crop", pick: "1:1" }] })).state).toBe("working");
    await d.s.settled();
    let r = (await d.s.get(ME, id))!;
    expect(r).toMatchObject({ state: "ready", head: 2, error: "" });
    expect(r.versions[1]).toMatchObject({ width: 120, height: 120, parent: 1, what: "Cropped to 1:1" });
    await d.s.use(ME, id, 1);
    await d.s.change(ME, id, { ops: [{ do: "flip", pick: "across" }] });
    await d.s.settled();
    r = (await d.s.get(ME, id))!;
    expect(r.versions.map((v) => [v.n, v.parent])).toEqual([[1, 0], [2, 1], [3, 1]]);
    await expect(d.s.change(ME, id, { words: "make it snow" })).rejects.toThrow(/AI off/);
    await expect(d.s.change(ME, id, { ops: [{ do: "erase", text: "the dot" }] })).rejects.toThrow(/AI off/);
    expect(d.charged).toEqual([]);
  });

  it("words become edits in order, on the file as it is by then, and are charged for", async () => {
    const d = desk({ plan: { ops: [{ do: "trim", from: 1, to: 5 }, { do: "fade", pick: "out", amount: 1 }], say: "Trimmed, and it fades out." } });
    const { id, state } = await d.s.open(ME, "upload", "s1");
    expect(state).toBe("working"); // a file of theirs is made ready first
    await d.s.settled();
    await d.s.change(ME, id, { words: "cut the first second and fade out" });
    await d.s.settled();
    const r = (await d.s.get(ME, id))!;
    expect(r).toMatchObject({ head: 2, reply: "Trimmed, and it fades out." });
    expect(r.versions[1]!.seconds).toBeCloseTo(4, 0);
    expect(r.versions[1]!.words).toBe("cut the first second and fade out");
    expect(d.said[0]).toContain("cut the first second");
    expect(d.charged).toEqual([0.001]);
    expect(d.told).toEqual(["tone.mp3"]);
    expect([...d.store.keys()].filter((k) => k.includes("work"))).toEqual([]);
  });

  it("asks back when it isn't clear, and says why when it can't; what is shown stays", async () => {
    const d = desk({ plan: { ops: [], ask: "Which side should I keep?" } });
    const { id } = await d.s.open(ME, "picture", "p1");
    await d.s.change(ME, id, { words: "crop it" });
    await d.s.settled();
    expect(await d.s.get(ME, id)).toMatchObject({ head: 1, reply: "Which side should I keep?", state: "ready" });
    const f = desk({ makers: { picture: async () => { throw new MediaError("failed", "secret provider words"); } } });
    const p = await f.s.open(ME, "picture", "p1");
    await f.s.change(ME, p.id, { ops: [{ do: "change", text: "make it blue" }] });
    await f.s.settled();
    const r = (await f.s.get(ME, p.id))!;
    expect(r).toMatchObject({ head: 1, state: "ready" });
    expect(r.error).toMatch(/Nothing has changed/);
    expect(r.error).not.toContain("secret");
  });

  it("a change to one part of a picture leaves the rest exactly as it was", async () => {
    const d = desk({ makers: { picture: async () => ({ bytes: blue, type: "image/png", usd: 0.04 }) } });
    const { id } = await d.s.open(ME, "picture", "p1");
    await d.s.change(ME, id, { ops: [{ do: "change", text: "blue", area: "left" }] });
    await d.s.settled();
    const r = (await d.s.get(ME, id))!;
    expect(r.error).toBe("");
    const p = join(dir, "out.png");
    (await import("node:fs")).writeFileSync(p, d.store.get(r.versions[1]!.key)!);
    const at = (x: number) => [...execFileSync("ffmpeg", ["-loglevel", "error", "-i", p, "-vf", `format=rgb24,crop=1:1:${x}:60`, "-f", "rawvideo", "-"])];
    expect(at(40)[2]).toBeGreaterThan(200);
    expect(at(180)).toEqual([254, 0, 0].map((n, i) => (Math.abs(at(180)[i]! - n) <= 1 ? at(180)[i] : n)));
    expect(d.charged).toEqual([0.04]);
  });

  it("a video's stretch is changed in place: sent inside the request, then by a short-lived address that is taken back", async () => {
    const urls: string[] = [];
    let lent = 0;
    const d = desk({ makers: {
      editors: async () => [editor],
      startClip: async (o) => { urls.push(o.url!.slice(0, 12)); if (o.url!.startsWith("data:")) throw new MediaError("bad_request", "no"); lent = [...d.store.keys()].filter((k) => k.endsWith("/lent")).length; return "j1"; },
      clip: async () => ({ status: "done", url: "u", usd: 0.4 }), fetchClip: async () => green,
    } });
    const { id } = await d.s.open(ME, "film", "f1");
    await d.s.change(ME, id, { ops: [{ do: "change", text: "make it green", from: 1, to: 3 }] });
    await d.s.settled();
    const r = (await d.s.get(ME, id))!;
    expect(r).toMatchObject({ error: "", head: 2 });
    expect(r.versions[1]!.seconds).toBeCloseTo(4, 0);
    expect(urls).toEqual(["data:video/m", "https://x.te"]);
    expect(lent).toBe(1);
    expect([...d.store.keys()].some((k) => k.endsWith("/lent"))).toBe(false);
    expect(d.charged).toEqual([0.4]);
  });

  it("a server that stopped waits for the clip already paid for, and starts no other", async () => {
    let started = 0;
    const makers: Partial<Makers> = { editors: async () => [editor], startClip: async () => { started++; return "j9"; }, clip: async (j) => (j === "j1" ? { status: "done", url: "u", usd: 0.4 } : { status: "failed", error: "" }), fetchClip: async () => green };
    const d = desk({ makers });
    const { id } = await d.s.open(ME, "film", "f1");
    const row = d.table.rows[0]!;
    row.state = "working";
    row.job = { words: "", ops: [{ do: "change", text: "green", from: 0, to: 2 }], files: [], at: 0, say: "", notes: [], pending: { on: "video", id: "j1", model: "m", usd: 0.5 } };
    const after = desk({ makers, table: d.table, store: d.store });
    expect(await after.s.recover()).toBe(1);
    await after.s.settled();
    expect(await after.s.get(ME, id)).toMatchObject({ head: 2, state: "ready", error: "" });
    expect(started).toBe(0);
    expect(after.charged).toEqual([0.4]);
  });

  it("one go never spends more than it may", async () => {
    let started = 0;
    const d = desk({ maxPaise: 1000, makers: { editors: async () => [editor, { ...editor, model: "n" }], startClip: async () => { started++; return "j"; } } });
    const { id } = await d.s.open(ME, "film", "f1");
    await d.s.change(ME, id, { ops: [{ do: "change", text: "green", from: 0, to: 2 }] });
    await d.s.settled();
    expect((await d.s.get(ME, id))!.error).toMatch(/cost more/);
    expect(started).toBe(0);
  });

  it("makes a song, and with a music studio changes it from the inside there", async () => {
    const plain = desk();
    const a = await plain.s.song(ME, { words: "a birthday song" });
    expect(a.state).toBe("working");
    await plain.s.settled();
    expect(await plain.s.get(ME, a.id)).toMatchObject({ kind: "sound", head: 1, state: "ready", name: "a birthday song" });
    expect(plain.s.studio).toBe(false);
    await expect(plain.s.change(ME, a.id, { ops: [{ do: "section", from: 1, to: 5, text: "brass" }] })).rejects.toThrow(/inside/);

    const tasks: string[] = [];
    const studio: Studio = { start: async (x) => { tasks.push(x.task); return "t1"; }, state: async () => ({ status: "done", path: "p" }), fetch: async () => ({ bytes: tone, type: "audio/mpeg" }) };
    const d = desk({ makers: { studio } });
    const b = await d.s.song(ME, { words: "", lyrics: "[Verse]\nHello there" });
    expect(b.name).toBe("Hello there");
    await d.s.settled();
    await d.s.change(ME, b.id, { ops: [{ do: "section", from: 1, to: 5, text: "brass" }] });
    await d.s.settled();
    const r = (await d.s.get(ME, b.id))!;
    expect(r).toMatchObject({ head: 2, error: "" });
    expect(r.versions[1]!.seconds).toBeCloseTo(6, 0);
    expect(tasks).toEqual(["section"]);

    // Where the song model won't, the studio makes the song too.
    const e = desk({ makers: { studio, songs: maker({ refuse: () => "words" }) } });
    const c = await e.s.song(ME, { words: "a hymn" });
    await e.s.settled();
    expect(await e.s.get(ME, c.id)).toMatchObject({ head: 1, error: "" });
    expect(tasks).toEqual(["section", "song"]);
  });

  const inside = async (o: { refuse?: (n: number) => "voice" | "words" | null; plan?: unknown } = {}) => {
    const seen: unknown[] = [];
    const d = desk({ makers: { songs: maker({ changes: true, seen, ...(o.refuse ? { refuse: o.refuse } : {}) }) }, ...(o.plan ? { plan: o.plan } : {}) });
    const { id } = await d.s.song(ME, { words: "a birthday song" });
    await d.s.settled();
    const go = async (...ops: unknown[]): Promise<EditRow> => { await d.s.change(ME, id, { ops }); await d.s.settled(); return (await d.s.get(ME, id))!; };
    return { ...d, id, seen, go };
  };
  const files = (d: { store: Map<string, Buffer> }, r: EditRow): void => expect([...d.store.keys()].sort()).toEqual(editKeysOf(r).sort());

  it("a song is changed from how it was made, and what the tools did since is done again", async () => {
    const d = await inside();
    let r = await d.go({ do: "fade", pick: "out", amount: 1 }, { do: "volume", amount: 0.5 });
    expect(r.versions[1]!.song).toMatchObject({ key: r.versions[0]!.song!.key, since: [{ do: "fade" }, { do: "volume" }] });
    expect(d.seen).toHaveLength(1);
    r = await d.go({ do: "song", text: "add a flute" });
    expect(r).toMatchObject({ head: 3, error: "" });
    expect(d.seen[1]).toEqual({ ask: "add a flute. Keep everything else in the song exactly as it is.", memory: "memory 1" });
    expect(r.versions[2]!.song!.since).toHaveLength(2);
    expect(r.versions[2]!.song!.key).not.toBe(r.versions[0]!.song!.key);
    // From an older version, its own memory.
    await d.s.use(ME, d.id, 1);
    r = await d.go({ do: "layer", pick: "drums" });
    expect(d.seen[2]).toMatchObject({ memory: "memory 1" });
    expect(d.charged).toEqual([0.1, 0.1, 0.1]);
    files(d, r);
    await d.s.forAccountDelete(ME);
    expect(d.store.size).toBe(0);
  });

  it("a part can't be found by its time once the song was cut, but the end can go on", async () => {
    const d = await inside();
    let r = await d.go({ do: "remove", from: 0, to: 2 }, { do: "section", from: 1, to: 3, text: "brass" });
    expect(r).toMatchObject({ head: 1, error: expect.stringMatching(/Undo/) });
    files(d, r);
    expect(d.seen).toHaveLength(1);
    r = await d.go({ do: "remove", from: 0, to: 2 }, { do: "song", text: "no drums" });
    expect(r.versions[1]!.seconds).toBeCloseTo(4, 0);
    await d.s.use(ME, d.id, 1);
    // Cut at the end only: the model still has the rest, so less is asked for, and the old end is not cut again.
    r = await d.go({ do: "trim", from: 0, to: 4 }, { do: "extend", amount: 20 });
    expect(d.seen.at(-1)).toMatchObject({ ask: expect.stringMatching(/by 18 seconds/) });
    expect(r.versions.at(-1)!.song!.since).toEqual([]);
    expect(r.versions.at(-1)!.seconds).toBeCloseTo(6, 0);
  });

  it("their own recording goes as it is, and one with singing in it is refused in words and not paid for", async () => {
    const seen: unknown[] = [];
    let no: "voice" | null = null;
    const d = desk({ makers: { songs: maker({ changes: true, seen, refuse: () => no }) } });
    const { id } = await d.s.open(ME, "upload", "s1");
    await d.s.settled();
    await d.s.change(ME, id, { ops: [{ do: "band", text: "rock" }] });
    await d.s.settled();
    expect(seen).toEqual([{ ask: expect.stringMatching(/full arrangement/), sound: "audio/mpeg" }]);
    expect((await d.s.get(ME, id))!.versions[1]!.song).toBeDefined();
    await d.s.use(ME, id, 1);
    no = "voice";
    await d.s.change(ME, id, { ops: [{ do: "band", text: "rock" }] });
    await d.s.settled();
    expect(await d.s.get(ME, id)).toMatchObject({ head: 1, error: expect.stringMatching(/singing in it/) });
    expect(d.charged).toEqual([0.1]);
  });

  it("an artist's name is said another way once; the reader is told how the song goes", async () => {
    const d = await inside({ refuse: (n) => (n === 1 ? "words" : null), plan: { style: "a soft Hindi ballad" } });
    expect(d.seen[1]).toMatchObject({ style: "a soft Hindi ballad" });
    expect(await d.s.get(ME, d.id)).toMatchObject({ head: 1, error: "" });
    await d.s.change(ME, d.id, { words: "make the chorus louder" });
    await d.s.settled();
    expect(d.said.at(-1)).toContain("[Chorus] 0:02 to 0:04");
    const no = await inside({ refuse: () => "words", plan: { style: "still no" } });
    expect(await no.s.get(ME, no.id)).toMatchObject({ head: 0, error: expect.stringMatching(/instead of naming an artist/) });
    expect(no.seen).toHaveLength(2);
  });

  it("a short song is cut to the length asked for, and still changes whole", async () => {
    const d = desk({ makers: { songs: maker({ changes: true, sound: () => long }) } });
    const { id } = await d.s.song(ME, { words: "a jingle", seconds: 15 });
    await d.s.settled();
    const r = (await d.s.get(ME, id))!;
    expect(r.versions[0]!.seconds).toBeCloseTo(15, 0);
    expect(r.versions[0]!.song).toMatchObject({ seconds: expect.closeTo(24, 0), since: [{ do: "trim" }, { do: "fade" }] });
  });

  it("a file that can't be read says so and can be tried again; an attached file goes in", async () => {
    const d = desk();
    const { id } = await d.s.open(ME, "upload", "bad");
    await d.s.settled();
    const r = (await d.s.get(ME, id))!;
    expect(r).toMatchObject({ state: "ready", versions: [] });
    expect(r.error).not.toBe("");
    expect((await d.s.open(ME, "upload", "bad")).id).not.toBe(id);
    await d.s.settled();
    const p = await d.s.open(ME, "picture", "p1");
    await d.s.change(ME, p.id, { ops: [{ do: "place", file: 1, at: "bottom-right" }], files: ["i1"] });
    await d.s.settled();
    expect((await d.s.get(ME, p.id))!).toMatchObject({ head: 2, error: "" });
    await expect(d.s.change(ME, p.id, { ops: [{ do: "place", file: 1 }], files: ["someone-elses"] })).rejects.toThrow(/isn't/);
  });

  it("when full, a picture only looked at makes way; an edit never does", async () => {
    const d = desk();
    const base = await d.s.open(ME, "film", "f1");
    const row = d.table.rows[0]!;
    for (let i = 1; i < MAX_PROJECTS; i++) d.table.rows.push({ ...row, id: `x${i}`, origin_kind: "upload", origin_id: `x${i}`, updated_ms: row.updated_ms + i });
    await d.s.open(ME, "picture", "p1");
    expect(await d.s.get(ME, base.id)).toBeNull();
    d.table.rows.forEach((r) => { r.origin_kind = "upload"; });
    await expect(d.s.open(ME, "film", "f1")).rejects.toThrow(/as many edits/);
  });

  it("opens and changes in one go, and does not open the thing twice", async () => {
    const d = desk({ plan: { say: "Squared.", ops: [{ do: "crop", pick: "1:1" }] } });
    const r = await d.s.start(ME, "picture", "p1", { words: "make it square" });
    await d.s.settled();
    let now = (await d.s.get(ME, r.id))!;
    expect(now).toMatchObject({ state: "ready", error: "", head: 2 });
    expect(now.versions[1]).toMatchObject({ width: 120, height: 120 });
    const again = await d.s.start(ME, "picture", "p1", { words: "square again" });
    expect(again.id).toBe(r.id);
    await d.s.settled();
    now = (await d.s.get(ME, r.id))!;
    expect(now.versions.length).toBeGreaterThan(1);
    await expect(d.s.start(ME, "picture", "p1", { words: " " })).rejects.toThrow(/what to change/);
  });

  it("brings only a picture to life, as a video of its own, and says so in words when no model can", async () => {
    const d = desk();
    const v = await d.s.open(ME, "film", "f1");
    await d.s.settled();
    await expect(d.s.animate(ME, { edit: v.id }, { words: "animate it" })).rejects.toThrow(/Only a picture/);
    await expect(d.s.animate("u2", { from: "picture", id: "p1" }, { words: "animate it" })).rejects.toThrow(/yours/);
    const r = await d.s.animate(ME, { from: "picture", id: "p1" }, { words: "animate it" });
    expect(r).toMatchObject({ kind: "video", state: "working", origin_kind: "motion" });
    await d.s.settled();
    const now = (await d.s.get(ME, r.id))!;
    expect(now.state).toBe("ready");
    expect(now.error).not.toBe("");
    expect(now.versions).toEqual([]);
  });

  /** One pixel of a version, as r, g, b. */
  const px = (d: { store: Map<string, Buffer> }, r: EditRow, x: number, y: number): number[] => {
    const p = join(dir, "px.png");
    writeFileSync(p, d.store.get(r.versions.find((v) => v.n === r.head)!.key)!);
    return [...execFileSync("ffmpeg", ["-loglevel", "error", "-i", p, "-frames:v", "1", "-vf", `format=rgba,crop=1:1:${x}:${y}`, "-f", "rawvideo", "-"]).subarray(0, 3)];
  };
  const greenPic = async (): Promise<{ bytes: Buffer; type: string; usd: number }> => ({ bytes: execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "color=0x00ff00:s=200x120", "-frames:v", "1", "-f", "image2pipe", "-c:v", "png", "-"]), type: "image/png", usd: 0.04 });

  it("an edit is switched off and on again; what a model made after it stays and is not paid for twice", async () => {
    const d = desk({ makers: { picture: greenPic } });
    const { id } = await d.s.open(ME, "picture", "p1");
    const go = async (o: unknown): Promise<EditRow> => { await d.s.change(ME, id, o as never); await d.s.settled(); return (await d.s.get(ME, id))!; };
    const on = async (list: number[]): Promise<EditRow> => { await d.s.layers(ME, id, list); await d.s.settled(); return (await d.s.get(ME, id))!; };
    await go({ ops: [{ do: "look", pick: "black-white" }] });
    let r = await go({ ops: [{ do: "change", text: "a green door", shape: [[0, 0], [0.4, 0], [0.4, 1], [0, 1]] }] });
    expect(r).toMatchObject({ head: 3, error: "" });
    expect(r.versions[2]!.stack).toEqual({ base: 1, on: [2, 3] });
    expect(px(d, r, 20, 60)[1]).toBeGreaterThan(240);
    const grey = px(d, r, 180, 60);
    expect(Math.abs(grey[0]! - grey[1]!)).toBeLessThan(6);
    const paid = d.charged.length;

    r = await on([-2, 3]);
    expect(r).toMatchObject({ head: 4, error: "" });
    expect(r.versions[3]!.stack).toEqual({ base: 1, on: [-2, 3] });
    expect(px(d, r, 20, 60)[1]).toBeGreaterThan(240);
    expect(px(d, r, 180, 60)[0]).toBeGreaterThan(200);
    expect(px(d, r, 180, 60)[1]).toBeLessThan(40);
    expect(d.charged).toHaveLength(paid);

    // On again: the version there was, not a new one. All off: the original.
    expect((await on([2, 3])).head).toBe(3);
    r = await on([-2, -3]);
    expect(r).toMatchObject({ head: 1 });
    expect(r.versions).toHaveLength(4);
    await expect(d.s.layers(ME, id, [9])).rejects.toThrow(/aren't its edits/);

    // Made for the cropped picture: said so, and nothing is changed.
    await d.s.use(ME, id, 1);
    r = await go({ ops: [{ do: "crop", pick: "1:1" }] });
    const crop = r.head;
    r = await go({ ops: [{ do: "change", text: "a green door", area: { x: 0, y: 0, w: 0.5, h: 1 } }] });
    await expect(d.s.layers(ME, id, r.versions.at(-1)!.stack!.on.map((n) => (n === crop ? -n : n)))).rejects.toThrow(/in that shape/);
    await d.s.forAccountDelete(ME);
    expect(d.store.size).toBe(0);
  });

  it("a cut in a video is taken back and what came after it is still where it was", async () => {
    const d = desk({ ai: false });
    const { id } = await d.s.open(ME, "film", "f1");
    for (const op of [{ do: "remove", from: 0, to: 1 }, { do: "speed", amount: 2, from: 2, to: 3 }]) { await d.s.change(ME, id, { ops: [op] }); await d.s.settled(); }
    let r = (await d.s.get(ME, id))!;
    expect(r.versions.at(-1)!.seconds).toBeCloseTo(2.5, 0);
    await d.s.layers(ME, id, [-2, 3]);
    await d.s.settled();
    r = (await d.s.get(ME, id))!;
    expect(r).toMatchObject({ error: "", head: 4 });
    expect(Math.abs(r.versions.at(-1)!.seconds - 3.5)).toBeLessThan(0.2);
  });

  it("a song's part is made twice to choose from; one is enough when the other fails", async () => {
    const seen: unknown[] = [];
    let no = 0;
    const d = desk({ makers: { songs: maker({ changes: true, seen, refuse: () => (no && seen.length >= no ? "words" : null) }) } });
    const { id } = await d.s.song(ME, { words: "a birthday song" });
    await d.s.settled();
    await d.s.change(ME, id, { ops: [{ do: "section", from: 1, to: 4, text: "brass" }], takes: 2 });
    await d.s.settled();
    let r = (await d.s.get(ME, id))!;
    expect(seen).toHaveLength(3);
    expect(r).toMatchObject({ head: 2, error: "", state: "ready" });
    expect(r.versions.slice(1).map((v) => [v.n, v.parent, v.take])).toEqual([[2, 1, 2], [3, 1, 2]]);
    files(d, r);
    // A tool makes one, however many are asked for.
    await d.s.change(ME, id, { ops: [{ do: "fade", pick: "out" }], takes: 2 });
    await d.s.settled();
    r = (await d.s.get(ME, id))!;
    expect(r.versions).toHaveLength(4);
    await d.s.use(ME, id, 1);
    no = seen.length + 2;
    await d.s.change(ME, id, { ops: [{ do: "section", from: 1, to: 4, text: "flute" }], takes: 2 });
    await d.s.settled();
    r = (await d.s.get(ME, id))!;
    expect(r).toMatchObject({ error: "", state: "ready", head: 5 });
    expect(r.versions).toHaveLength(5);
    expect(r.versions[4]!.take).toBeUndefined();
  });

  it("what was marked goes with the words, and typed words are drawn where they were marked", async () => {
    const d = desk({ plan: { ops: [{ do: "look", pick: "black-white" }], say: "Done." } });
    const { id } = await d.s.open(ME, "picture", "p1");
    await d.s.change(ME, id, { words: "take the colour out of this", pick: { area: { x: 0, y: 0, w: 0.4, h: 1 } } });
    await d.s.settled();
    let r = (await d.s.get(ME, id))!;
    expect(d.said[0]).toContain("outlined in pink");
    expect(r.versions[1]!.ops![0]).toMatchObject({ do: "look", area: { x: 0, w: 0.4 } });
    expect(px(d, r, 180, 60)[0]).toBeGreaterThan(200);
    const read = d.said.length;
    await d.s.change(ME, id, { words: "SALE", pick: { as: "words", area: { x: 0.4, y: 0.4, w: 0.2, h: 0.2 } } });
    await d.s.settled();
    r = (await d.s.get(ME, id))!;
    expect(d.said).toHaveLength(read);
    expect(r.versions[2]!.ops![0]).toMatchObject({ do: "text", text: "SALE", spot: { x: 0.5, y: 0.5 } });
  });

  it("what the editor shows is worked out once, kept, and goes with the project; words are read once", async () => {
    const d = desk({ plan: { words: [{ text: "OPEN", box: [20, 12, 100, 60] }] } });
    const { id } = await d.s.open(ME, "film", "f1");
    const row = (await d.s.get(ME, id))!;
    expect(await d.s.study(row)).toBeNull();
    await d.s.settled();
    const see = await d.s.study(row);
    expect(see!.study).toMatchObject({ strip: { n: 12 }, cuts: [] });
    expect(d.store.has(see!.strip)).toBe(true);
    const later = desk({ table: d.table, store: d.store });
    expect(await later.s.study(row)).toEqual(see);
    await d.s.remove(ME, id);
    const p = await d.s.open(ME, "picture", "p1");
    expect(await d.s.found(ME, p.id)).toEqual([{ text: "OPEN", area: { x: 0.1, y: 0.1, w: 0.4, h: 0.4 } }]);
    await d.s.found(ME, p.id);
    expect(d.said).toHaveLength(1);
    await d.s.remove(ME, p.id);
    expect(d.store.size).toBe(0);
  });
});
