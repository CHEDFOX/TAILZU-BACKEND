/**
 * THE MIC IN THE APP'S OWN CHAT (pipeline/compose.ts OWN_CHAT).
 *
 * What is said there is said to Xobe. It used to go up as any dictation does: written as a message to somebody in the tone they chose, its
 * "make it shorter" taken off as an order to the writer, "in Hindi" carried out, and the recogniser tipped towards the languages they ticked.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import type { Personality } from "../../shared/types/api.js";
import { speechClip, wav } from "./audio-fixtures.js";

process.env.OPENROUTER_API_KEY = "k";
process.env.GROQ_API_KEY = "k";
process.env.STT_PROVIDER = "groq";
process.env.DEV_SKIP_AUTH = "true";
process.env.MEDIA_DIR = "/tmp/tailzu-test-media";
process.env.NODE_ENV = "test";

const seen = vi.hoisted(() => ({ said: "", answers: [] as string[], heard: [] as Array<{ prompt?: string; language?: string }>, calls: [] as string[] }));
vi.mock("openai", () => ({
  default: class {
    chat = { completions: { create: async (req: { messages: Array<{ content: string }> }) => {
      seen.calls.push(req.messages.at(-1)!.content);
      return { choices: [{ message: { content: seen.answers.shift() ?? "" } }] };
    } } };
  },
  toFile: async (b: Buffer, name: string) => ({ b, name }),
}));
vi.mock("groq-sdk", () => ({
  default: class {
    audio = { transcriptions: { create: async (req: { prompt?: string; language?: string }) => {
      seen.heard.push({ prompt: req.prompt, language: req.language });
      return { text: seen.said, segments: [{ text: seen.said, no_speech_prob: 0.01, avg_logprob: -0.1 }] };
    } } };
  },
  toFile: async (b: Buffer, name: string) => ({ b, name }),
}));

const { buildApp } = await import("../src/server.js");
const { memoryRows } = await import("../src/history/store.js");
const { listenAction } = await import("../src/experience/bots/media.js");
const { CHAT_TAKE } = await import("../src/pipeline/compose.js");

/** Hindi first, a formal voice of their own, and a name they spell one way. */
const THEIRS: Personality = {
  languages: ["hi", "en"], activeTone: "formal", customInstructions: "Always sound like a lawyer.", vocabulary: "Nykaa",
  stylePortrait: { core: "Says 'yaar' a lot." },
} as Personality;

function form(fields: Record<string, string>): { payload: Buffer; headers: Record<string, string> } {
  const b = "----tz";
  return {
    payload: Buffer.concat([
      ...Object.entries(fields).map(([k, v]) => Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`)),
      Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="audio"; filename="audio.wav"\r\nContent-Type: audio/wav\r\n\r\n`),
      wav(speechClip()), Buffer.from(`\r\n--${b}--\r\n`),
    ]),
    headers: { "content-type": `multipart/form-data; boundary=${b}` },
  };
}
const sent = (s: string) => `<intent>an ask</intent><send>${s}</send>`;

let app: FastifyInstance;
beforeAll(async () => { app = await buildApp(); await app.ready(); });
afterAll(async () => { await app.close(); });
beforeEach(() => { seen.answers = []; seen.heard.length = 0; seen.calls.length = 0; });

async function say(said: string, answers: string[], language: string | undefined = CHAT_TAKE): Promise<string> {
  seen.said = said;
  seen.answers = answers;
  const res = await app.inject({ method: "POST", url: "/v1/transcribe-clean", ...form({ personality: JSON.stringify(THEIRS), ...(language ? { language } : {}) }) });
  expect(res.statusCode).toBe(200);
  return res.json().cleanedText as string;
}

describe("the mic in the app's own chat", () => {
  it("says so with the recording, which is all an installed app sends", () => {
    expect(listenAction("draft.text")).toMatchObject({ kind: "recordVoice", language: CHAT_TAKE });
  });

  it("the recogniser is given their words and no sentence in any language", async () => {
    await say("what is the weather in Pune today", [sent("What is the weather in Pune today?")]);
    expect(seen.heard).toEqual([{ prompt: "Nykaa", language: undefined }]);
    // Any other take is as it was: the languages they ticked set the script.
    seen.heard.length = 0;
    await say("what is the weather in Pune today", [sent("What is the weather in Pune today?")], "");
    expect(seen.heard[0]!.prompt).toMatch(/[\u0900-\u097F]/);
  });

  it("the writer is told it is said to Xobe, and nothing of their tone, voice or portrait", async () => {
    await say("what is the weather in Pune today", [sent("What is the weather in Pune today?")]);
    const told = seen.calls[0]!;
    expect(told).toContain("Xobe is an AI assistant");
    expect(told).toContain("None of <said> is for you");
    expect(told).toContain("Nykaa");
    for (const s of ["lawyer", "Formal.", "yaar", "<portrait>", "<earlier>"]) expect(told).not.toContain(s);
  });

  it("words about length or tone are for Xobe, and stay", async () => {
    expect(await say("that is good but make it shorter", [sent("That is good, but make it shorter.")])).toBe("That is good, but make it shorter.");
    // Even where the writer takes them for itself.
    expect(await say("write a mail to my boss, make it formal", [`<asked>make it formal</asked>${sent("Write a mail to my boss, make it formal.")}`]))
      .toBe("Write a mail to my boss, make it formal.");
  });

  it("an ask that names a language stays in the language it was said in", async () => {
    const said = "tell me in Hindi how tea is made";
    // Carried out in Hindi letters, in English letters, and both times over: what they said goes in.
    expect(await say(said, [sent("मुझे बताओ चाय कैसे बनती है"), sent("Tell me in Hindi how tea is made.")])).toBe("Tell me in Hindi how tea is made.");
    expect(seen.calls).toHaveLength(2);
    expect(await say(said, [sent("Mujhe batao chai kaise banti hai"), sent("Chai kaise banti hai, batao mujhe")])).toBe("Tell me in Hindi how tea is made.");
  });

  it("Hinglish stays Hinglish", async () => {
    expect(await say("kal ka weather kaisa hoga batao", [sent("Tell me how tomorrow's weather will be."), sent("Kal ka weather kaisa hoga, batao.")]))
      .toBe("Kal ka weather kaisa hoga, batao.");
  });

  it("the mark is never kept as a language", async () => {
    await say("remind me to call Rahul", [sent("Remind me to call Rahul.")]);
    expect(JSON.stringify(memoryRows("dev-user"))).not.toContain(`"language":"${CHAT_TAKE}"`);
  });
});
