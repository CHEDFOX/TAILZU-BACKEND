/** The song model (cinema/edit/songs.ts): what it is told, how both ways to it are asked and read, and that a key goes to nobody else. */
import { describe, expect, it, vi } from "vitest";
process.env.NODE_ENV = "test";
process.env.DEV_SKIP_AUTH ??= "true";
process.env.GROQ_API_KEY ??= "k";
process.env.OPENROUTER_API_KEY ??= "or-key";
const { googleSongs, openrouterSongs, readGoogle, readSong, SongRefused } = await import("../src/cinema/edit/songs.js");
const { changeWords, makeWords } = await import("../src/cinema/edit/songWords.js");
const { readReword } = await import("../src/cinema/edit/ask.js");

const b64 = (s: string): string => Buffer.from(s).toString("base64");
const part = { inlineData: { mimeType: "audio/mpeg", data: b64("SONG") }, thoughtSignature: "sig-1" };
const sse = (...evs: unknown[]): string => evs.map((e) => `data: ${JSON.stringify(e)}\n\n`).join("") + "data: [DONE]\n";
const delta = (d: unknown, more: object = {}): unknown => ({ choices: [{ delta: d, ...more }] });

/** A stand-in for the provider: keeps what it was sent, answers what it is told. */
function provider(answer: () => { status?: number; body: string }) {
  const seen: { url: string; head: Record<string, string>; body: any }[] = [];
  const f = (async (url: string, init: RequestInit) => {
    seen.push({ url, head: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) });
    const a = answer();
    return new Response(a.body, { status: a.status ?? 200 });
  }) as unknown as typeof fetch;
  return { seen, f };
}

describe("what the song model is told", () => {
  it("the length said out loud and within what it makes, and their lyrics under a header", () => {
    expect(makeWords({ style: "a birthday song for Riya", seconds: 150 })).toMatch(/^a birthday song for Riya\.\n.*singer.*About 2 minutes 30 seconds long/s);
    expect(makeWords({ style: "lofi", instrumental: true, seconds: 10 })).toMatch(/no singing.*About 45 seconds long/s);
    expect(makeWords({ style: "folk", seconds: 900 })).toContain("About 5 minutes long");
    expect(makeWords({ style: "folk", lyrics: "[Verse 1]\nHello", seconds: 60 })).toMatch(/exactly the lyrics below[^]*\n\nLyrics:\n\[Verse 1\]\nHello$/);
  });
  it("one change, and what must stay as it is", () => {
    expect(changeWords({ do: "section", from: 32, to: 48, text: "a soaring guitar solo." }, 120)).toBe("Between 0:32 and 0:48, make this change: a soaring guitar solo, while keeping everything before 0:32 and after 0:48 completely unchanged.");
    expect(changeWords({ do: "section", from: 0, to: 10, lyrics: "Good morning" }, 120)).toMatch(/^Between 0:00 and 0:10, replace the words that are sung, while keeping everything after 0:10 completely unchanged\..*\n\nLyrics:\nGood morning$/s);
    expect(changeWords({ do: "extend", amount: 45, text: "a quiet piano outro" }, 60)).toBe("Extend the end of this song by 45 seconds: a quiet piano outro. Keep the existing song intact before it.");
    expect(changeWords({ do: "layer", pick: "backing_vocals" }, 60)).toBe("Add backing vocals along with the song. Keep everything else in the song exactly as it is.");
    expect(changeWords({ do: "song", text: "Take out the lead guitar" }, 60)).toBe("Take out the lead guitar. Keep everything else in the song exactly as it is.");
    expect(changeWords({ do: "cover", text: "jazz", amount: 0.2 }, 60)).toContain("Keep only its mood");
    expect(changeWords({ do: "cover", text: "jazz" }, 60)).toContain("same melody and structure, and the same lyrics");
  });
  it("words said again count only when they are new", () => {
    expect(readReword({ style: "a soft  Hindi ballad" }, "like someone")).toBe("a soft Hindi ballad");
    for (const bad of [null, {}, { style: "" }, { style: "Like Someone" }, { style: 4 }]) expect(readReword(bad, "like someone")).toBeNull();
  });
});

describe("Google's own address", () => {
  it("makes a song and changes it with the whole signed part, and the key goes there only", async () => {
    const p = provider(() => ({ body: JSON.stringify({ candidates: [{ content: { parts: [{ text: "[Chorus] 0:20" }, part] }, finishReason: "STOP" }] }) }));
    const s = googleSongs({ key: "g-key", model: "google/lyria-4", fetch: p.f });
    const one = await s.make({ style: "folk", seconds: 60 });
    expect(one).toMatchObject({ type: "audio/mpeg", plan: "[Chorus] 0:20", usd: 0.1 });
    expect(one.bytes.toString()).toBe("SONG");
    await s.change({ memory: one.memory!, ask: "Add a cello" });
    expect(p.seen.map((x) => x.url)).toEqual(Array(2).fill("https://generativelanguage.googleapis.com/v1beta/models/lyria-4:generateContent"));
    expect(p.seen[1]!.head["x-goog-api-key"]).toBe("g-key");
    expect(p.seen[1]!.body).toEqual({ contents: [{ parts: [part, { text: "Add a cello" }] }] });
    await s.change({ sound: { bytes: Buffer.from("UP"), type: "audio/mpeg" }, ask: "Add drums" });
    expect(p.seen[2]!.body.contents[0].parts[0]).toEqual({ inlineData: { mimeType: "audio/mpeg", data: b64("UP") } });
  });
  it("tells a refusal from nothing coming back", () => {
    const why = (body: unknown, sent: "voice" | "words"): unknown => { try { return readGoogle(body, sent); } catch (e) { return e instanceof SongRefused ? e.why : (e as { code?: string }).code; } };
    expect(why({ promptFeedback: { blockReason: "PROHIBITED_CONTENT" } }, "voice")).toBe("voice");
    expect(why({ promptFeedback: { blockReason: "SAFETY" } }, "words")).toBe("words");
    expect(why({ candidates: [{ finishReason: "RECITATION" }] }, "voice")).toBe("words");
    for (const b of [null, {}, { candidates: [{ finishReason: "STOP", content: { parts: [{ text: "x" }] } }] }]) expect(why(b, "words")).toBe("failed");
  });
  it("a busy provider is one to try again", async () => {
    const s = googleSongs({ key: "k", model: "lyria-4", fetch: provider(() => ({ status: 429, body: "{}" })).f });
    await expect(s.make({ style: "x", seconds: 60 })).rejects.toMatchObject({ code: "busy" });
  });
});

describe("OpenRouter", () => {
  const sealed = [
    delta({ content: "[Verse]", audio: { id: "a1", data: b64("SO") } }),
    delta({ audio: { data: b64("NG") }, reasoning_details: [{ type: "reasoning.encrypted", data: "ab", id: "r1", format: "google", index: 0 }] }),
    delta({ reasoning_details: [{ type: "reasoning.encrypted", data: "cd", index: 0 }] }, { finish_reason: "stop" }),
    { usage: { cost: 0.1 } },
  ];
  it("puts the pieces of the sound, the words and the sealed memory back together", () => {
    const r = readSong(sse(...sealed));
    expect(r.bytes.toString()).toBe("SONG");
    expect(r).toMatchObject({ usd: 0.1, words: "[Verse]", id: "a1", details: [{ type: "reasoning.encrypted", data: "abcd", id: "r1", format: "google", index: 0 }] });
    expect(readSong(sse(delta({ reasoning_details: [{ type: "reasoning.encrypted", data: "[REDACTED]", index: 0 }] }))).details).toEqual([]);
    expect(() => readSong(sse({ error: { code: 429, message: "slow down" } }))).toThrow(/busy/);
    expect(readSong("nonsense\ndata: {").bytes.length).toBe(0);
  });
  it("sends the song back as its own turn, memory untouched, then the change", async () => {
    const p = provider(() => ({ body: sse(...sealed) }));
    const s = openrouterSongs({ model: "google/lyria-4", changes: true, fetch: p.f });
    const one = await s.make({ style: "folk", seconds: 60 });
    await s.change({ memory: one.memory!, ask: "Add a cello" });
    const m = p.seen[1]!.body.messages;
    expect(m.map((x: { role: string }) => x.role)).toEqual(["user", "assistant", "user"]);
    expect(m[0].content).toBe(p.seen[0]!.body.messages[0].content);
    expect(m[1]).toMatchObject({ audio: { id: "a1", data: b64("SONG") }, reasoning_details: [{ data: "abcd", id: "r1" }] });
    expect(m[2].content).toBe("Add a cello");
    expect(p.seen[1]!.body).toMatchObject({ model: "google/lyria-4", stream: true, modalities: ["text", "audio"] });
  });
  it("keeps no memory where songs can't be changed, or when none came", async () => {
    const off = openrouterSongs({ model: "m", changes: false, fetch: provider(() => ({ body: sse(...sealed) })).f });
    expect((await off.make({ style: "x", seconds: 60 })).memory).toBeNull();
    const none = openrouterSongs({ model: "m", changes: true, fetch: provider(() => ({ body: sse(sealed[0]) })).f });
    expect((await none.make({ style: "x", seconds: 60 })).memory).toBeNull();
  });
});

it("a Google key moves songs to Google; the check's setting turns changes on at OpenRouter", async () => {
  const at = async (env: Record<string, string>): Promise<boolean> => {
    vi.resetModules();
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
    const r = (await import("../src/cinema/edit/songs.js")).songsFromConfig().changes;
    vi.unstubAllEnvs();
    return r;
  };
  expect(await at({})).toBe(false);
  expect(await at({ SONG_EDIT_OPENROUTER: "true" })).toBe(true);
  expect(await at({ GEMINI_API_KEY: "g" })).toBe(true);
});
