// Ask's own voice: feelings and the sounds people make (agent/voiceTags.ts), split from the words the card shows (protocol.ts),
// said in a voice of the opposite gender (routes/ask/voice.ts), on its own allowance.
import { describe, expect, it } from "vitest";
import Fastify from "fastify";
import type { AgentEvent, AgentStepRequest } from "../../shared/types/api.js";

process.env.OPENROUTER_API_KEY = "k";
process.env.GROQ_API_KEY = "k";
process.env.DEV_SKIP_AUTH = "true";
process.env.NODE_ENV = "test";

const { shownText, spokenText, hasTags, VOICE_NOTE } = await import("../src/agent/voiceTags.js");
const { EventSink } = await import("../src/agent/protocol.js");
const { agentUserMessage: agentMessage } = await import("../src/agent/prompt.js");
const { registerAskVoiceRoutes, askVoiceFor, readsTags, makeAllowance } = await import("../src/routes/ask/voice.js");
const { getConfig } = await import("../src/config.js");

describe("the sounds and feelings in a sentence", () => {
  it("the card gets the words alone; the voice the words with what it knows how to make", () => {
    const s = "[warmly] Oh, that's a good one. [chuckles] Here's the trick… [dramatic music] it's under File.";
    expect(shownText(s)).toBe("Oh, that's a good one. Here's the trick… it's under File.");
    expect(spokenText(s)).toBe("[warmly] Oh, that's a good one. [chuckles] Here's the trick… it's under File.");
    expect(hasTags(s)).toBe(true);
    // Brackets that are not a sound are left alone: a reference, a coordinate.
    expect(hasTags("See [1] and [x, y].")).toBe(false);
    expect(shownText("[Sighs] Fine.")).toBe("Fine.");
    expect(spokenText("[Sighs] Fine.")).toBe("[sighs] Fine.");
  });

  it("goes to the device as two: text for the card, spoken for the voice; a sentence with none is as it was", () => {
    const sent: AgentEvent[] = [];
    const sink = new EventSink((l) => sent.push(JSON.parse(l)));
    sink.emit({ t: "say", text: "[stern] You saved over the original again. [sighs] Fine, let's fix it." });
    sink.emit({ t: "say", text: "It's under File." });
    sink.emit({ t: "say", text: "[laughs]" });
    expect(sent).toEqual([
      { t: "say", text: "You saved over the original again. Fine, let's fix it.", spoken: "[stern] You saved over the original again. [sighs] Fine, let's fix it." },
      { t: "say", text: "It's under File.", append: true },
    ]);
  });

  it("is taught only to a device whose voice makes them", () => {
    const req = (caps?: string[]): AgentStepRequest => ({
      runId: "run_v1", step: 0, platform: "win", app: "Chrome", utterance: "hi", screen: { elements: [] }, ...(caps ? { capabilities: caps } : {}),
    });
    expect(agentMessage(req(["VoiceTags"]), "hi", "show", 8)).toContain(VOICE_NOTE);
    expect(agentMessage(req(), "hi", "show", 8)).not.toContain(VOICE_NOTE);
    expect(VOICE_NOTE).toMatch(/\[stern\]/);
    expect(VOICE_NOTE).toMatch(/never a laugh/);
    // Every answer opened "Hmm… let's see": told so, it did. Now the answer comes first, and no two begin the same way.
    expect(VOICE_NOTE).toMatch(/Start with the answer itself/);
    expect(VOICE_NOTE).toMatch(/never open with a stock sound or phrase/);
    expect(VOICE_NOTE).not.toMatch(/Think out loud a little/);
  });
});

describe("Ask's voice", () => {
  const cfg = getConfig();

  it("is the opposite of theirs, and the soft female voice when it is not known", () => {
    expect(askVoiceFor("male", cfg)).toBe(cfg.ASK_VOICE_FEMALE);
    expect(askVoiceFor("female", cfg)).toBe(cfg.ASK_VOICE_MALE);
    expect(askVoiceFor("other", cfg)).toBe(cfg.ASK_VOICE_FEMALE);
    expect(askVoiceFor(undefined, cfg)).toBe(cfg.ASK_VOICE_FEMALE);
    expect(cfg.ASK_VOICE_MODEL).toBe("elevenlabs/eleven-v4-turbo");
    expect(readsTags("elevenlabs/eleven-v4-turbo") && readsTags("elevenlabs/eleven-v3") && !readsTags("elevenlabs/eleven-multilingual-v2")).toBe(true);
  });

  it("speaks the feelings to the expressive model, in the voice for their gender", async () => {
    const asked: Array<{ text: string; voice?: string; model?: string }> = [];
    const app = Fastify();
    registerAskVoiceRoutes(app, {
      rateLimit: { rateLimit: { max: 1000, timeWindow: 60_000 } }, cfg,
      speak: async (i) => { asked.push({ text: i.text, voice: i.voice, model: i.model }); return { audio: Buffer.from("mp3!"), contentType: "audio/mpeg", usd: 0.001 }; },
      gender: async () => "female",
    });
    const res = await app.inject({ method: "POST", url: "/v1/agent/voice", headers: { authorization: "Bearer x" }, payload: { text: "[happy] Done! [chuckles] That was quick." } });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toBe("audio/mpeg");
    expect(res.body).toBe("mp3!");
    expect(asked).toEqual([{ text: "[happy] Done! [chuckles] That was quick.", voice: cfg.ASK_VOICE_MALE, model: "elevenlabs/eleven-v4-turbo" }]);
    expect((await app.inject({ method: "POST", url: "/v1/agent/voice", payload: { text: "" }, headers: { authorization: "Bearer x" } })).statusCode).toBe(400);
  });

  it("a failed voice is a refusal the app answers in its own voice", async () => {
    const app = Fastify();
    registerAskVoiceRoutes(app, { rateLimit: { rateLimit: { max: 1000, timeWindow: 60_000 } }, cfg, speak: async () => { throw new Error("down"); }, gender: async () => undefined });
    const res = await app.inject({ method: "POST", url: "/v1/agent/voice", headers: { authorization: "Bearer x" }, payload: { text: "Hello." } });
    expect(res.statusCode).toBe(502);
  });

  it("has its own daily allowance a person, and a new day starts it again", () => {
    let t = Date.parse("2026-12-16T10:00:00Z");
    const a = makeAllowance(() => t);
    expect(a.take("u", 900, 1000)).toBe(true);
    expect(a.take("u", 200, 1000)).toBe(false);
    expect(a.take("v", 200, 1000)).toBe(true);
    t += 24 * 3600_000;
    expect(a.take("u", 900, 1000)).toBe(true);
  });
});
