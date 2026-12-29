// A writing model OpenRouter no longer serves (the server's CLEANUP_MODEL was google/gemini-2.5-flash, retired: every dictation
// failed "Couldn't write that"): told apart from any other failure, so the writer goes to its stand-in.
import { describe, expect, it } from "vitest";
process.env.NODE_ENV = "test"; process.env.DEV_SKIP_AUTH = "true"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k";
const { modelGone, modelDown, ladderFor } = await import("../src/pipeline/writing/model.js");

describe("a writing model that is gone", () => {
  it("is OpenRouter's 404 or its words for a model not served", () => {
    expect(modelGone({ status: 404, message: "404 google/gemini-2.5-flash is no longer available on OpenRouter: no provider serves this model anymore." })).toBe(true);
    expect(modelGone(new Error("x-ai/foo is not a valid model ID"))).toBe(true);
    expect(modelGone(new Error("No endpoints found for some/model."))).toBe(true);
  });
  it("is not a refusal, a limit or an outage", () => {
    for (const status of [400, 401, 402, 429, 500, 503]) expect(modelGone({ status, message: "nope" }), String(status)).toBe(false);
    expect(modelGone(new Error("Request timed out."))).toBe(false);
  });
});

describe("the writer's fallbacks", () => {
  it("the model asked for first, then GPT-5.4 mini, Claude Haiku 5.5 and Gemini 3.8 Flash, none twice", () => {
    expect(ladderFor("google/gemini-2.5-flash")).toEqual(["google/gemini-2.5-flash", "openai/gpt-5.4-mini", "anthropic/claude-haiku-5.5", "google/gemini-3.8-flash"]);
    expect(ladderFor("openai/gpt-5.4-mini")).toEqual(["openai/gpt-5.4-mini", "anthropic/claude-haiku-5.5", "google/gemini-3.8-flash"]);
  });
  it("passes on a model that is busy, down or too slow; not a request every model would refuse", () => {
    for (const status of [408, 429, 500, 502, 503]) expect(modelDown({ status }), String(status)).toBe(true);
    expect(modelDown(new Error("Request timed out."))).toBe(true);
    for (const status of [400, 401, 403]) expect(modelDown({ status }), String(status)).toBe(false);
  });
});
