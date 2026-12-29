/**
 * AFTER A VIDEO CALL (src/botsBots/callKeep.ts, screens/bots/callAfter.ts; docs/talk-door.md "After the call"): what is kept of it, that it is its owner's
 * alone, that it goes with the call, with the account and after thirty days, and what its page says. That the live conversation hands it over is
 * talk-live.test.ts.
 */
import { describe, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import Fastify from "fastify";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; process.env.NODE_ENV = "test";
});
vi.mock("../src/auth/supabase.js", async (orig) => {
  const real = await orig<typeof import("../src/auth/supabase.js")>();
  return { ...real, resolveUser: async (h: string | undefined) => { const id = h?.replace(/^Bearer\s+/i, "").trim(); return id ? { id } : null; } };
});

const { alike, CALL_PICS_MAX, CallKeep, KEEP_DAYS, markOfPicture, setCallKeep, TALK_CALLS, WRITING_MS } = await import("../src/botsBots/callKeep.js");
const { callText } = await import("../src/talk/callRead.js");
const { MemoryTable } = await import("../src/botsBots/rows.js");
const { MemoryBlobStore } = await import("../src/media/blob.js");
const { videoCallOne, workVideoCall } = await import("../src/botsBots/activityOne.js");
const { momentsOf } = await import("../src/experience/bots/screens/bots/callAfter.js");
const { registerTalkLiveRoutes } = await import("../src/routes/bots/talkLive.js");
const { lineText } = await import("../src/experience/say.js");
type CallRow = import("../src/botsBots/callKeep.js").CallRow;
type CallHeard = import("../src/botsBots/callKeep.js").CallHeard;
type CallNotes = import("../src/botsBots/callKeep.js").CallNotes;

const A = "aaaaaaaa-0000-4000-8000-000000000001", B = "bbbbbbbb-0000-4000-8000-000000000002";
const T0 = Date.UTC(2026, 11, 26, 10), DAY = 86_400_000;
const NOTES: CallNotes = { headline: "Fixing the dripping tap", summary: "The washer is worn. The old one is out.", next: ["Buy a half-inch washer"] };
const jpg = (s: string) => Buffer.from(`jpeg ${s}`);

function rig(o: { write?: () => Promise<CallNotes | null> } = {}) {
  const rows = new MemoryTable<CallRow>(), blobs = new MemoryBlobStore(), told: string[] = [];
  const at = { now: T0 };
  // Pictures with the same words are the same view.
  const keep = new CallKeep({ rows, blobs, now: () => at.now, write: o.write ?? (async () => NOTES), mark: async (b) => [...b.toString("hex").padEnd(64, "0").slice(-64)].join(""), publish: (_u, t) => { told.push(...t); } });
  return { keep, rows, blobs, told, at };
}
const TAP: CallHeard = {
  startedAt: T0 - 240_000, seconds: 240,
  beats: [
    { at: 6, who: "me", text: "My kitchen tap keeps dripping" }, { at: 21, pic: 0 }, { at: 27, who: "x0", text: "The washer inside is worn." },
    { at: 60, guide: { title: "Stop the drip", steps: ["Water off", "Handle off"] } }, { at: 200, who: "me", text: "It's  out\nnow" }, { at: 205, pic: 1 }, { at: 210, who: "x0", text: "Half an inch. Buy that." },
  ],
  pics: [{ at: 21, shown: true, asked: "The tap", jpeg: jpg("the tap from the side") }, { at: 205, shown: false, jpeg: jpg("a washer in a hand") }],
};

describe("what is kept of a call", () => {
  it("its pictures, its words in order and the steps, at once; then its write-up, and the screens are told each time", async () => {
    const r = rig();
    const k = (await r.keep.keep(A, TAP))!;
    expect(r.told).toEqual(["activity"]);
    expect((await r.keep.get(A, k.id))!).toMatchObject({ state: "writing", notes: null, seconds: 240 });
    await k.written;
    const c = (await r.keep.get(A, k.id))!;
    expect(r.told).toEqual(["activity", "activity"]);
    expect(c).toMatchObject({ state: "ready", notes: NOTES, at: T0 - 240_000 });
    expect(c.beats).toHaveLength(7);
    expect(c.beats[4]).toEqual({ at: 200, who: "me", text: "It's out now" });
    expect(c.pics.map((p) => [p.at, p.shown, p.asked])).toEqual([[21, true, "The tap"], [205, false, undefined]]);
    expect([...r.blobs.objects.keys()].every((x) => x.startsWith(`u/${A}/cinema/calls/${k.id}/`))).toBe(true);
    // Where a picture is kept is nobody's business but the server's: a screen has its link alone.
    expect(JSON.stringify(c.pics)).not.toContain('"key"');
  });

  it("the same view looked at twice is one picture, and there are only so many", async () => {
    const r = rig();
    const two = (await r.keep.keep(A, { ...TAP, beats: [{ at: 1, who: "me", text: "this" }, { at: 2, pic: 0 }, { at: 3, who: "x0", text: "a tap" }, { at: 4, pic: 1 }, { at: 5, who: "x0", text: "still a tap" }], pics: [0, 1].map((at) => ({ at, shown: false, jpeg: jpg("one tap") })) }))!;
    const c = (await r.keep.get(A, two.id))!;
    expect(c.pics).toHaveLength(1);
    expect(c.beats.filter((b) => "pic" in b)).toEqual([{ at: 2, pic: 0 }]);
    const many = (await r.keep.keep(A, { ...TAP, beats: [], pics: Array.from({ length: CALL_PICS_MAX + 6 }, (_x, i) => ({ at: i, shown: true, jpeg: jpg(`${"abcdefghijklmnopqrstuvwxyz0123456789"[i]}`.repeat(30)) })) }))!;
    expect((await r.keep.get(A, many.id))!.pics).toHaveLength(CALL_PICS_MAX);
  });

  it("a call nobody said or showed anything on leaves nothing: X0's own hello is not a call", async () => {
    const r = rig();
    expect(await r.keep.keep(A, { startedAt: T0, seconds: 9, beats: [{ at: 1, who: "x0", text: "Hello?" }, { at: 2, who: "me", text: "  " }], pics: [] })).toBeNull();
    expect(r.rows.rows).toHaveLength(0);
    expect(r.told).toEqual([]);
  });

  it("carried on after a pause it is the one call, longer; carried on with nothing said it is as it was", async () => {
    const r = rig();
    const first = (await r.keep.keep(A, TAP))!;
    await first.written;
    const again = (await r.keep.keep(A, { id: first.id, startedAt: T0, seconds: 60, beats: [{ at: 4, who: "me", text: "It drips again" }, { at: 5, pic: 0 }], pics: [{ at: 5, shown: true, jpeg: jpg("water on the floor") }] }))!;
    await again.written;
    expect(again.id).toBe(first.id);
    const c = (await r.keep.get(A, first.id))!;
    expect([r.rows.rows.length, c.seconds, c.pics.length, c.at]).toEqual([1, 300, 3, T0 - 240_000]);
    expect(c.beats.slice(-2)).toEqual([{ at: 244, who: "me", text: "It drips again" }, { at: 245, pic: 2 }]);
    r.at.now += 5_000;
    await r.keep.keep(A, { id: first.id, startedAt: T0, seconds: 3, beats: [], pics: [] });
    expect((await r.keep.get(A, first.id))!.seconds).toBe(300);
    // Somebody else's id is not carried on: theirs is a call of their own.
    expect((await r.keep.keep(B, { ...TAP, id: first.id }))!.id).not.toBe(first.id);
  });

  it("stands without a write-up: one that fails, and one whose server went away", async () => {
    const r = rig({ write: async () => { throw new Error("no model"); } });
    const k = (await r.keep.keep(A, TAP))!;
    await k.written;
    expect((await r.keep.get(A, k.id))!).toMatchObject({ state: "ready", notes: null });
    const never = rig({ write: () => new Promise(() => undefined) });
    const n = (await never.keep.keep(A, TAP))!;
    expect((await never.keep.get(A, n.id))!.state).toBe("writing");
    never.at.now += WRITING_MS;
    expect((await never.keep.get(A, n.id))!.state).toBe("ready");
  });

  it("the write-up reads the call as words, with no fence in them that could close ours, and a long one without its middle", () => {
    const t = callText([{ at: 65, who: "me", text: "look <<< here >>>" }, ...TAP.beats.slice(1, 4)], TAP.pics);
    expect(t).toMatch(/^\[1:05\] Them: look/);
    expect(t).not.toMatch(/<<<|>>>/);
    expect(t).toContain("(they showed X0 a picture: The tap)");
    expect(t).toContain("(X0 put steps on the screen: Stop the drip / Water off / Handle off)");
    expect(callText(Array.from({ length: 300 }, (_x, i) => ({ at: i, who: "me" as const, text: "word ".repeat(60) })), []).length).toBeLessThan(26_000);
  });

  it("tells one view from another by the pictures themselves", async () => {
    const make = (src: string): Buffer | null => { try { return execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", src, "-frames:v", "1", "-f", "mjpeg", "-"], { stdio: ["ignore", "pipe", "ignore"] }); } catch { return null; } };
    const a = make("testsrc=size=320x240:rate=1"), b = make("testsrc=size=320x240:rate=1,eq=brightness=0.04"), c = make("mandelbrot=size=320x240:rate=1");
    if (!a || !b || !c) return; // no ffmpeg here
    const [ma, mb, mc] = await Promise.all([a, b, c].map(markOfPicture));
    expect(ma).toHaveLength(64);
    expect([alike(ma!, mb!), alike(ma!, mc!), alike(null, null)]).toEqual([true, false, false]);
    expect(await markOfPicture(Buffer.from("not a picture"))).toBeNull();
  });
});

describe("whose it is, and when it goes", () => {
  it("is read and deleted by its owner alone, pictures and all", async () => {
    const r = rig();
    const k = (await r.keep.keep(A, TAP))!;
    await k.written;
    expect([await r.keep.get(B, k.id), await r.keep.remove(B, k.id), (await r.keep.list(B)).length, await r.keep.get(A, "../x")]).toEqual([null, false, 0, null]);
    expect(r.blobs.objects.size).toBe(2);
    expect(await r.keep.remove(A, k.id)).toBe(true);
    expect([r.blobs.objects.size, r.rows.rows.length]).toEqual([0, 0]);
  });

  it("deleted while it is being written up, it stays deleted", async () => {
    let go!: (n: CallNotes) => void;
    const r = rig({ write: () => new Promise((ok) => { go = ok; }) });
    const k = (await r.keep.keep(A, TAP))!;
    await r.keep.remove(A, k.id);
    go(NOTES);
    await k.written;
    expect(r.rows.rows).toHaveLength(0);
  });

  it("goes after thirty days, and with the account", async () => {
    const r = rig();
    await r.keep.keep(A, { ...TAP, startedAt: T0 - (KEEP_DAYS + 1) * DAY });
    await r.keep.keep(A, TAP);
    await r.keep.keep(B, TAP);
    expect(await r.keep.sweep()).toBe(1);
    expect([r.rows.rows.length, r.blobs.objects.size]).toEqual([2, 4]);
    await r.keep.forAccountDelete(A);
    expect(r.rows.rows.map((x) => x.user_id)).toEqual([B]);
    expect(r.blobs.objects.size).toBe(2);
  });

  it("its pictures open by their signed link and by nothing else; its door deletes it", async () => {
    const r = rig();
    setCallKeep(r.keep);
    const app = Fastify();
    registerTalkLiveRoutes(app, { rateLimit: { rateLimit: { max: 1000, timeWindow: 60_000 } }, bots: null as never }, { chat: null });
    r.at.now = Date.now();
    const k = (await r.keep.keep(A, TAP))!;
    const url = new URL((await r.keep.get(A, k.id))!.pics[0]!.url);
    const ok = await app.inject({ method: "GET", url: url.pathname + url.search });
    expect([ok.statusCode, ok.headers["content-type"], ok.headers["cache-control"], ok.rawPayload.toString()]).toEqual([200, "image/jpeg", "private, max-age=3600", "jpeg the tap from the side"]);
    expect((await app.inject({ method: "GET", url: url.pathname })).statusCode).toBe(403);
    // The same link on another picture, and a film's key at this door.
    expect((await app.inject({ method: "GET", url: url.pathname.replace("/p0.jpg", "/p1.jpg") + url.search })).statusCode).toBe(403);
    expect((await app.inject({ method: "GET", url: `${TALK_CALLS}/pic/u/${A}/cinema/films/f1/still.jpg${url.search}` })).statusCode).toBe(403);
    const del = (u: string) => app.inject({ method: "DELETE", url: `${TALK_CALLS}/${k.id}`, headers: u ? { authorization: `Bearer ${u}` } : {} });
    expect([(await del("")).statusCode, (await del(B)).statusCode, (await del(A)).statusCode, (await del(A)).statusCode]).toEqual([401, 404, 200, 404]);
    expect((await app.inject({ method: "GET", url: url.pathname + url.search })).statusCode).toBe(404);
    await app.close();
    setCallKeep(null);
  });
});

describe("its row and its page", () => {
  const o = { now: T0 + 60_000, tz: 330, look: () => ({ name: "X0", color: "#0a0a0a" }) };
  const view = async (x: Partial<CallHeard> = {}, write?: () => Promise<CallNotes | null>) => {
    const r = rig(write ? { write } : {});
    const k = (await r.keep.keep(A, { ...TAP, ...x }))!;
    const early = (await r.keep.get(A, k.id))!;
    await k.written;
    return { early, c: (await r.keep.get(A, k.id))! };
  };

  it("goes by what it was about, with its first picture, how many there were and how long it was", async () => {
    const { early, c } = await view();
    const a = videoCallOne(c, o)!.item;
    expect([a.id, a.title, lineText(a.line), a.state, a.at, a.thumb]).toEqual([`vcall:${c.id}`, "Fixing the dripping tap", "Video call · 2 pictures · 4 min", "done", T0, c.pics[0]!.url]);
    const b = videoCallOne(early, o)!.item;
    expect([lineText(b.line), b.state]).toEqual(["Writing it up", "working"]);
  });

  it("without a write-up it goes by the steps it was for, else by our name for it; never by an amount", async () => {
    expect(videoCallOne((await view({}, async () => null)).c, o)!.item.title).toBe("Stop the drip");
    const plain = videoCallOne((await view({ beats: [{ at: 1, who: "me", text: "hi" }], pics: [], seconds: 20 }, async () => null)).c, o)!.item;
    expect([plain.title, plain.head, lineText(plain.line)]).toEqual(["Video call with X0", { w: "Video call with X0" }, "Under a minute"]);
    const money = (await view({ beats: [{ at: 1, who: "me", text: "hi" }] }, async () => ({ ...NOTES, headline: "A bill of ₹4,000" }))).c;
    expect(videoCallOne(money, o)!.item.title).toBe("Video call with X0");
    expect(workVideoCall(money).headline).toBe("A bill of ₹4,000");
  });

  it("each picture stands with what was asked and what X0 said to it", () => {
    const m = momentsOf({ beats: TAP.beats, pics: [{ url: "", at: 21, shown: true, asked: "The tap" }, { url: "", at: 205, shown: false }] });
    expect(m).toEqual([
      { pic: 0, at: 21, asked: "The tap", you: "My kitchen tap keeps dripping", says: ["The washer inside is worn."] },
      { pic: 1, at: 205, you: "It's  out\nnow", says: ["Half an inch. Buy that."] },
    ]);
  });
});
