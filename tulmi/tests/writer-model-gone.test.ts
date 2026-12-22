// A writing model OpenRouter no longer serves (the server's CLEANUP_MODEL was google/gemini-2.5-flash, retired: every dictation
// failed "Couldn't write that"): told apart from any other failure, so the writer goes to its stand-in.
import { describe, expect, it } from "vitest";
process.env.NODE_ENV = "test"; process.env.DEV_SKIP_AUTH = "true"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k";
const { modelGone } = await import("../src/pipeline/writing/model.js");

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
