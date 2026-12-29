/**
 * RECALL'S CLIENT (meet/recall.ts): each way of hearing asks for its own transcript (English live, any language live through Deepgram, any
 * language late), and the whole transcript is read only when every part of it is ready, from its own address, without our key.
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.NODE_ENV = "test"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; });

const { recallClient } = await import("../src/meet/recall.js");

const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json" } });
const input = { meetingUrl: "https://meet.google.com/abc-defg-hij", botName: "X0 Bot", metadata: { meeting: "m1" }, liveUrl: "https://api.test/v1/meet/live/t/", variant: "web_4_core" as const, intro: "Hi" };

function rig(answers: Record<string, () => Response>) {
  const seen: Array<{ url: string; auth: string | null; body: Record<string, any> | null }> = [];
  const fetchImpl = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    seen.push({ url: u, auth: new Headers(init?.headers).get("authorization"), body: init?.body ? JSON.parse(String(init.body)) : null });
    const key = Object.keys(answers).find((k) => u.includes(k));
    return key ? answers[key]!() : json({}, 404);
  }) as NonNullable<Parameters<typeof recallClient>[0]["fetchFn"]>;
  return { seen, client: recallClient({ key: "k1", region: "us-west-2", fetchFn: fetchImpl }) };
}

describe("how it hears", () => {
  it.each([
    [undefined, { recallai_streaming: { mode: "prioritize_low_latency", language_code: "en" } }],
    ["english", { recallai_streaming: { mode: "prioritize_low_latency", language_code: "en" } }],
    ["any", { deepgram_streaming: { model: "nova-3", language: "multi" } }],
    ["late", { recallai_streaming: { mode: "prioritize_accuracy", language_code: "auto" } }],
  ] as const)("%s", async (hears, provider) => {
    const r = rig({ "/bot/": () => json({ id: "b1" }, 201) });
    await r.client.createBot({ ...input, ...(hears ? { hears } : {}) });
    expect(r.seen[0]!.body!.recording_config.transcript.provider).toEqual(provider);
  });
});

describe("the whole transcript", () => {
  const part = (code: string, url: string | null) => ({ media_shortcuts: { transcript: { status: { code }, data: { download_url: url } } } });

  it("is null while there is none, or a part of it isn't ready", async () => {
    for (const recordings of [[], [part("processing", null)], [part("done", "https://files.test/a"), part("processing", null)]]) {
      const r = rig({ "/bot/": () => json({ id: "b1", recordings }) });
      expect(await r.client.transcript("b1")).toBeNull();
      expect(r.seen).toHaveLength(1);
    }
  });

  it("is every part's entries, fetched without our key", async () => {
    const r = rig({
      "/bot/": () => json({ id: "b1", recordings: [part("done", "https://files.test/a"), part("done", "https://files.test/b")] }),
      "files.test/a": () => json([{ words: [{ text: "Haan" }] }]), "files.test/b": () => json([{ words: [{ text: "Theek" }] }]),
    });
    expect(await r.client.transcript("b1")).toEqual([{ words: [{ text: "Haan" }] }, { words: [{ text: "Theek" }] }]);
    expect(r.seen.slice(1).map((s) => s.auth)).toEqual([null, null]);
  });

  it("is never fetched from an address that is not https", async () => {
    const r = rig({ "/bot/": () => json({ id: "b1", recordings: [part("done", "http://files.test/a")] }) });
    await expect(r.client.transcript("b1")).rejects.toThrow();
    expect(r.seen).toHaveLength(1);
  });
});
