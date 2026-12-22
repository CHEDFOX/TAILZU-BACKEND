/**
 * A MEETING IN THE ROOM (src/room, routes/bots/room.ts, routes/writing/transcribe.ts, screens/bots/roomPage.ts): started with what it is
 * about, recorded part after part through the app's own recorder, read once it ends (who said what, each voice's sound, what X0 makes of
 * it), the sound deleted once read; and the screens that do it with the app as it is.
 */
import { describe, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
});
vi.mock("../src/auth/supabase.js", async (orig) => {
  const real = await orig<typeof import("../src/auth/supabase.js")>();
  return { ...real, resolveUser: async (h: string | undefined) => { const id = h?.replace(/^Bearer\s+/i, "").trim(); return id ? { id } : null; } };
});

const { Room, roomPartOf, setRoom, PARTS_MAX } = await import("../src/room/service.js");
const { MemoryTable } = await import("../src/botsBots/rows.js");
const { MemoryBlobStore } = await import("../src/media/blob.js");
const { joinParts, readUser, transcriptText, voices, READ_TRANSCRIPT_MAX } = await import("../src/room/read.js");
const { wav, voice } = await import("./audio-fixtures.js");
const { buildBotsScreen } = await import("../src/experience/bots/index.js");
const { fakeDeps, IST } = await import("../src/experience/bots/fixtures.js");
const { lintTree, walk } = await import("../src/experience/bots/lint.js");
const { SCREENS } = await import("../src/experience/bots/ids.js");
type RoomRow = import("../src/room/service.js").RoomRow;

const A = "aaaaaaaa-0000-4000-8000-000000000001";
const B = "bbbbbbbb-0000-4000-8000-000000000002";
const hasFfmpeg = (() => { try { execFileSync("ffmpeg", ["-version"], { stdio: "ignore" }); return true; } catch { return false; } })();

function rig(o: { read?: (r: RoomRow) => Promise<Pick<RoomRow, "seconds" | "speakers" | "turns" | "reading">> } = {}) {
  const rows = new MemoryTable<RoomRow>();
  const blobs = new MemoryBlobStore();
  const pushes: Array<{ user: string; kind: string; data: Record<string, string> }> = [];
  const told: string[][] = [];
  let now = Date.UTC(2026, 11, 16, 10);
  const room = new Room({
    rows, blobs, now: () => (now += 1000),
    read: o.read ?? (async () => ({ seconds: 600, speakers: [{ id: "p1", label: "Person 1", gender: "female", seconds: 300 }], turns: [{ at: 1, speaker: "p1", text: "Hello all." }], reading: null })),
    notify: async (user, m) => { pushes.push({ user, kind: m.kind, data: m.data }); },
    publish: (_u, topics) => { told.push(topics); },
  });
  return { room, rows, blobs, pushes, told };
}

describe("the meeting, from start to read", () => {
  it("keeps each part until it is read, reads it once it ends, deletes the sound, and tells the person", async () => {
    const r = rig();
    const m = await r.room.start(A, "  Pitching the menu   to the café ");
    expect(m).toMatchObject({ state: "recording", situation: "Pitching the menu to the café", parts: 0 });
    expect(await r.room.keepPart(A, m.id, Buffer.from("part one"), "m4a")).toBe(true);
    expect(await r.room.keepPart(A, m.id, Buffer.from("part two"), "m4a")).toBe(true);
    expect(r.blobs.objects.size).toBe(2);
    // Not theirs: nothing kept.
    expect(await r.room.keepPart(B, m.id, Buffer.from("x"), "m4a")).toBe(false);
    const ended = await r.room.end(A, m.id);
    expect(ended).toMatchObject({ state: "reading", parts: 2 });
    await vi.waitFor(async () => expect((await r.room.get(A, m.id))!.state).toBe("read"));
    expect(r.blobs.objects.size).toBe(0);
    expect(r.pushes).toEqual([{ user: A, kind: "inperson_ready", data: { m: m.id } }]);
    expect(r.told.flat()).toContain("bot:room");
    // Over: no more parts.
    expect(await r.room.keepPart(A, m.id, Buffer.from("late"), "m4a")).toBe(false);
    expect((await r.room.list(A)).map((x) => x.id)).toEqual([m.id]);
    expect(await r.room.list(B)).toEqual([]);
  });

  it("nothing recorded fails at once; a read that fails says why, and the sound still goes", async () => {
    const empty = rig();
    const m0 = await empty.room.start(A, "x");
    expect(await empty.room.end(A, m0.id)).toMatchObject({ state: "failed", reason: "Nothing was recorded." });
    const r = rig({ read: async () => { throw new Error("room_nothing_heard"); } });
    const m = await r.room.start(A, "x");
    await r.room.keepPart(A, m.id, Buffer.from("p"), "m4a");
    await r.room.end(A, m.id);
    await vi.waitFor(async () => expect((await r.room.get(A, m.id))!.state).toBe("failed"));
    expect((await r.room.get(A, m.id))!.reason).toBe("I couldn't hear anyone speaking.");
    expect(r.pushes[0]!.kind).toBe("inperson_failed");
    expect(r.blobs.objects.size).toBe(0);
  });

  it("takes at most PARTS_MAX parts; deleting takes the meeting and any sound with it", async () => {
    const r = rig();
    const m = await r.room.start(A, "long one");
    for (let i = 0; i < PARTS_MAX; i++) expect(await r.room.keepPart(A, m.id, Buffer.from(`p${i}`), "m4a")).toBe(true);
    expect(await r.room.keepPart(A, m.id, Buffer.from("one too many"), "m4a")).toBe(false);
    expect(await r.room.remove(A, m.id)).toBe(true);
    expect(r.blobs.objects.size).toBe(0);
    expect(await r.room.get(A, m.id)).toBeNull();
  });

  it("knows a part by the recorder's language field, and only that", () => {
    expect(roomPartOf("room:11111111-2222-4333-8444-555555555555")).toBe("11111111-2222-4333-8444-555555555555");
    expect(roomPartOf("hi")).toBeNull();
    expect(roomPartOf("room:../../x")).toBeNull();
  });
});

describe("the parts arrive through the app's own recorder", () => {
  it("POST /v1/transcribe-clean with language room:<id> keeps the part and answers at once; a closed or unknown one is refused", async () => {
    const { default: Fastify } = await import("fastify");
    const { default: multipart } = await import("@fastify/multipart");
    const { registerTranscribeRoutes } = await import("../src/routes/writing/transcribe.js");
    const r = rig();
    setRoom(r.room);
    const app = Fastify();
    await app.register(multipart, { limits: { fileSize: 50 * 1024 * 1024, files: 1, fields: 20 } });
    registerTranscribeRoutes(app, { rateLimit: { rateLimit: { max: 100, timeWindow: 60_000 } }, tooLong: () => null, personalityProblem: () => null });
    await app.ready();
    const m = await r.room.start(A, "x");
    const send = (lang: string) => {
      const b = "----room";
      const body = Buffer.concat([
        Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="language"\r\n\r\n${lang}\r\n`),
        Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="audio"; filename="part.m4a"\r\nContent-Type: audio/m4a\r\n\r\n`),
        Buffer.from("not really audio, kept as it came"),
        Buffer.from(`\r\n--${b}--\r\n`),
      ]);
      return app.inject({ method: "POST", url: "/v1/transcribe-clean", headers: { authorization: `Bearer ${A}`, "content-type": `multipart/form-data; boundary=${b}` }, payload: body });
    };
    const ok = await send(`room:${m.id}`);
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({ cleanedText: "·" });
    expect((await r.room.get(A, m.id))!.parts).toBe(1);
    expect((await send("room:11111111-2222-4333-8444-555555555555")).statusCode).toBe(409);
    await app.close();
    setRoom(null);
  });
});

describe("reading it", () => {
  const speakers = [
    { id: "p1", label: "Person 1", gender: "female" as const, seconds: 70 },
    { id: "p2", label: "Person 2", gender: "unclear" as const, seconds: 50 },
  ];
  it("shows the reader what they said it was about, who spoke and how their voice sounds (as a guess), and the transcript", () => {
    const u = readUser({ situation: "Pitch to the café owner", speakers, turns: [{ at: 65, speaker: "p2", text: "Whose numbers?" }], seconds: 120 });
    expect(u).toContain("Pitch to the café owner");
    expect(u).toContain("- Person 1: voice sounds female, spoke 1:10");
    expect(u).toContain("- Person 2: voice unclear");
    expect(u).toContain("[1:05] Person 2: Whose numbers?");
    expect(u).toContain("only a guess");
  });
  it("a very long meeting keeps its start and its end, and shortens the middle", () => {
    const turns = Array.from({ length: 4000 }, (_, i) => ({ at: i * 3, speaker: "p1", text: `line ${i} ${"x".repeat(30)}` }));
    const t = transcriptText(turns, speakers);
    expect(t.length).toBeLessThanOrEqual(READ_TRANSCRIPT_MAX + 80);
    expect(t).toContain("line 0 ");
    expect(t).toContain("line 3999 ");
    expect(t).toContain("the middle of the meeting, shortened");
  });
  it.skipIf(!hasFfmpeg)("joins the parts into one small file, and hears each voice for its guess", async () => {
    const part = (f0: number) => wav(voice(new Float32Array(16_000 * 3), f0, -18, 0, 3));
    const { audio, seconds } = await joinParts([{ bytes: part(120), ext: "wav" }, { bytes: part(220), ext: "wav" }]);
    expect(audio.length).toBeGreaterThan(1000);
    expect(seconds).toBeGreaterThanOrEqual(5);
    const heard: number[] = [];
    const out = await voices(audio, [{ speaker: 1, start: 0, end: 3, text: "a" }, { speaker: 2, start: 3, end: 6, text: "b" }], {
      guess: async (clip) => { heard.push(clip.length); return heard.length === 1 ? "male" : "female"; },
    });
    expect(out.map((s) => [s.label, s.gender])).toEqual([["Person 1", "male"], ["Person 2", "female"]]);
    expect(heard.every((n) => n > 500)).toBe(true);
  });
});

describe("the screens", () => {
  const ID = "11111111-2222-4333-8444-555555555555";
  const build = (screenId: string, api: Record<string, unknown>, params: Record<string, string> = {}) => buildBotsScreen({
    screenId, client: "phone", params, tzOffsetMinutes: IST, user: { id: A, name: "Aanya" },
    can: { has: () => true } as unknown as Set<string>, desk: { pages: false, notes: true },
  }, fakeDeps({ api }));
  const view = (state: string, extra: Record<string, unknown> = {}) => ({ id: ID, situation: "Pitch", state, parts: 0, seconds: 0, at: 1, speakers: [], turns: [], reading: null, reason: "", ...extra });

  it("asks what it is about, then starts it; lists the ones before", async () => {
    const s = await build(SCREENS.room, { "GET /v1/room": { meetings: [view("read", { reading: { headline: "Went well", take: "", people: [], moments: [], dynamics: "", agreed: [], open: [], risks: [], next: [] } })] } });
    const json = JSON.stringify(s);
    expect(json).toContain("What's this meeting?");
    expect(json).toContain('"path":"/v1/room/start"');
    expect(json).toContain("Let everyone in the room know you're recording.");
    expect(json).toContain("Went well");
    expect(lintTree(s.root!)).toEqual([]);
  });

  it("says what is true and reads plainly: not Recording before Start, a day and a length in words, Blip's stage as wide as he is", async () => {
    const at = Date.parse("2026-12-22T10:00:00+05:30");
    const list = JSON.stringify(await build(SCREENS.room, { "GET /v1/room": { meetings: [view("read", { at, seconds: 865, reading: { headline: "Went well", take: "", people: [], moments: [], dynamics: "", agreed: [], open: [], risks: [], next: [] } })] } }));
    expect(list).toContain("22 Dec · 14 min");
    expect(list).not.toContain("2026-12-22");
    const s = await build(SCREENS.roomMeeting, { [`GET /v1/room/${ID}`]: { meeting: view("recording") } }, { m: ID });
    const json = JSON.stringify(s);
    // the title follows the recorder: nothing is recorded until Start is tapped
    expect(json).toContain("Ready when you are");
    expect(json.indexOf("Ready when you are")).toBeLessThan(json.indexOf('"Recording"'));
    // a stage much wider than Blip put him left of the centred words
    expect(json).toContain('"width":200');
    expect(json).not.toContain('"width":300');
    expect(lintTree(s.root!)).toEqual([]);
  });

  it("records part after part through the app's own recorder, marked for this meeting; Stop sends the last and ends it", async () => {
    const s = await build(SCREENS.roomMeeting, { [`GET /v1/room/${ID}`]: { meeting: view("recording") } }, { m: ID });
    const a = s.actions as Record<string, Record<string, unknown>>;
    expect(a.rRec).toMatchObject({ kind: "recordVoice", language: `room:${ID}`, maxSeconds: 600, onDone: "rNext", onError: "rErr" });
    expect(JSON.stringify(a.rNext)).toContain('"rEnd"');
    expect(JSON.stringify(a.rEnd)).toContain(`/v1/room/${ID}/end`);
    expect(JSON.stringify(s)).toContain("Stop and read it");
    // The phone does not lock while it records (a build that can keep it awake).
    expect((s as { keepAwake?: boolean }).keepAwake).toBe(true);
    expect(lintTree(s.root!)).toEqual([]);
  });

  it("read: what X0 thinks first, then each person with how their voice sounds, and the rest", async () => {
    const reading = { headline: "Lost them on price", take: "You did well.\nLead with the number next time.", people: [{ speaker: "p1", seems: "You", stance: "Wanted a yes." }],
      moments: [{ at: "0:21", what: "Margin question", why: "Money first" }], dynamics: "She led.", agreed: ["A trial"], open: ["Who pays"], risks: ["No costing"], next: ["Send it"] };
    const s = await build(SCREENS.roomMeeting, { [`GET /v1/room/${ID}`]: { meeting: view("read", { reading, seconds: 1680, speakers: [{ id: "p1", label: "Person 1", gender: "female", seconds: 600 }], turns: [{ at: 2, speaker: "p1", text: "Hello." }] }) } }, { m: ID });
    const texts = walk(s.root!).filter((n) => n.type === "Text").map((n) => String(n.props?.content));
    expect(texts).toEqual(expect.arrayContaining(["Lost them on price", "You did well.", "Lead with the number next time.", "Person 1", "female voice · spoke 10:00", "Wanted a yes.", "A trial", "Send it", "Hello."]));
    expect(lintTree(s.root!)).toEqual([]);
  });
});
