/**
 * ASK'S NOTES ARE PRINCIPLES (docs/principles.md): the lines X0 Bot adds to a step's message say what holds, never cases of it. The
 * same rule tests/principles.test.ts keeps for the library, and a size, so a note does not grow one more example at a time.
 */
import { describe, expect, it } from "vitest";

process.env.OPENROUTER_API_KEY = "k";
process.env.GROQ_API_KEY = "k";
process.env.DEV_SKIP_AUTH = "true";
process.env.NODE_ENV = "test";

const p = await import("../src/agent/prompt.js");
const r = await import("../src/agent/run.js");
const { VOICE_NOTE, VOICE_TAGS } = await import("../src/agent/voiceTags.js");
const { X0_NOTE } = await import("../src/agent/x0Guide.js");
const { EITHER_NOTE } = await import("../src/agent/intent.js");

const EXAMPLE_MARKERS = /\be\.g\.|\bi\.e\.|for example|for instance|such as|example:|\bexamples?\b|\blike\s+["`']/i;
const ALL_WAYS = { system: true, sketch: true, files: true, apps: true, search: true, bots: true, look: true };

/** Each note and the most characters it may be: what it measures, and about a tenth. */
const NOTES: Record<string, [string, number]> = {
  JOB: [p.JOB_NOTE, 330], TALK: [p.TALK_NOTE, 330], ASK_PERSONALITY: [p.ASK_PERSONALITY, 440], PRIVATE: [p.PRIVATE_NOTE, 310],
  DO: [p.DO_NOTE, 710], FIND: [p.FIND_NOTE, 560], STUCK: [p.STUCK_NOTE, 160], LOOK_TO_ACT: [p.LOOK_TO_ACT_NOTE, 160],
  WRITTEN: [p.WRITTEN_NOTE, 130], ABILITIES: [p.ABILITIES_NOTE, 240], CONTEXT: [p.CONTEXT_NOTE, 350], PAGE: [p.PAGE_NOTE, 170], THREAD: [p.THREAD_NOTE, 190], SIGN_IN: [p.SIGN_IN_NOTE, 680],
  ways: [p.waysNote(ALL_WAYS), 830], sight: [p.sightNote(["picture", "clip"]), 440], batch: [p.batchNote(5), 350],
  SEARCH: [r.SEARCH_NOTE, 280], CARD: [r.CARD_NOTE, 180], GUIDE: [r.GUIDE_NOTE, 160], SKETCH: [r.SKETCH_NOTE, 220], bot: [r.botNote([]), 380],
  VOICE: [VOICE_NOTE, 960], X0: [X0_NOTE, 260], EITHER: [EITHER_NOTE, 270],
};

describe("Ask's notes", () => {
  it.each(Object.entries(NOTES))("%s is principles: no example, and no longer than it needs", (_name, [text, max]) => {
    expect(text).not.toMatch(EXAMPLE_MARKERS);
    expect(text.length).toBeLessThanOrEqual(max);
  });

  it("the feelings it names are ones the voice makes", () => {
    for (const [, name] of VOICE_NOTE.matchAll(/\[([a-z ]+)\]/g)) expect(VOICE_TAGS).toContain(name);
  });
});
