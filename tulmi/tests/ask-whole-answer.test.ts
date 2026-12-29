/**
 * AN ANSWER IS GIVEN TO ITS END (agent/run.ts follow, llm.ts PlanChunk.cut, experience/desktopFlags.ts). The owner: "sometimes the ask
 * response cut in b/w and it stops". A model that drops, stalls or runs out of room half way is asked for the rest; nothing said is said
 * twice, no half line is acted on, and the app gives each sentence the time it takes to say.
 */
import { describe, expect, it } from "vitest";

process.env.OPENROUTER_API_KEY = "k";
process.env.GROQ_API_KEY = "k";
process.env.DEV_SKIP_AUTH = "true";
process.env.NODE_ENV = "test";

const { runStep } = await import("../src/agent/run.js");
const { EventSink } = await import("../src/agent/protocol.js");
const { PlannerUnavailable } = await import("../src/agent/llm.js");
const { DESKTOP_FLAGS } = await import("../src/experience/desktopFlags.js");
type AgentStepRequest = import("../src/agent/protocol.js").AgentStepRequest;

const CUT = Symbol("cut");
const DEAD = Symbol("dead");
/** Asks `utterance` of a planner that gives these answers in turn, each in pieces; CUT ends one part way, DEAD is no model there. */
async function ask(answers: Array<Array<string | typeof CUT | typeof DEAD>>, utterance = "tell me a poem about rain") {
  const sent: Array<Record<string, any>> = [];
  const asked: string[] = [];
  const req = {
    runId: "run_whole1", step: 0, platform: "win", utterance, language: "en",
    app: "Notepad", screen: { elements: [{ id: "e1", role: "button", label: "Save" }] }, history: [], capabilities: [],
  } as unknown as AgentStepRequest;
  await runStep({ req, maxSteps: 8 }, {
    write: async () => "", rewrite: async () => "",
    plan: async function* (_system, user) {
      const u = typeof user === "function" ? user("m") : user;
      asked.push(typeof u === "string" ? u : JSON.stringify(u));
      for (const x of answers[asked.length - 1] ?? []) {
        if (x === DEAD) throw new PlannerUnavailable(new Error("gone"));
        yield typeof x === "string" ? { model: "m", delta: x } : { model: "m", delta: "", cut: true as const };
      }
    },
  }, new EventSink((l) => sent.push(JSON.parse(l))));
  return { sent, asked, says: sent.filter((e) => e.t === "say").map((e) => e.text), end: sent.at(-1)!.t };
}

describe("an answer that was cut off", () => {
  it("is finished: the rest is asked for with what was said, and the half line is written again whole", async () => {
    const r = await ask([["SAY Rain on the roof.\nSAY It taps like a fr", CUT], ["SAY It taps like a friend.\nSAY Then it goes.\nDONE\n"]]);
    expect(r.says).toEqual(["Rain on the roof.", "It taps like a friend.", "Then it goes."]);
    expect(r.end).toBe("done");
    expect(r.asked).toHaveLength(2);
    expect(r.asked[0]).not.toContain("<written>");
    expect(r.asked[1]).toContain("<written>\nSAY Rain on the roof.\n</written>");
    // Their words are still the message's last.
    expect(r.asked[1]!.lastIndexOf("<said>")).toBeGreaterThan(r.asked[1]!.indexOf("</written>"));
  });

  it("that begins again from the top is not said twice", async () => {
    const r = await ask([["SAY One.\nSAY Two.\n", CUT], ["SAY One.\nSAY Two.\nSAY Three.\nDONE\n"]]);
    expect(r.says).toEqual(["One.", "Two.", "Three."]);
  });

  it("may say a line of its own again: only the opening of what follows is looked at", async () => {
    const r = await ask([["SAY Rain, rain.\nSAY Go away.\n", CUT], ["SAY Come again.\nSAY Rain, rain.\nDONE\n"]]);
    expect(r.says).toEqual(["Rain, rain.", "Go away.", "Come again.", "Rain, rain."]);
  });

  it("is asked for twice at most, and ends on a whole sentence", async () => {
    const r = await ask([["SAY One.\nSAY Tw", CUT], ["SAY Two.\nSAY Thr", CUT], ["SAY Three.\nSAY Fou", CUT], ["SAY never asked.\n"]]);
    expect(r.says).toEqual(["One.", "Two.", "Three."]);
    expect(r.asked).toHaveLength(3);
    expect(r.end).toBe("done");
  });

  it("before a whole line is asked for afresh; with no model left, what was said stands", async () => {
    expect((await ask([["SAY The rai", CUT], ["SAY The rain.\nDONE\n"]])).says).toEqual(["The rain."]);
    const r = await ask([["SAY One.\n", CUT], [DEAD]]);
    expect(r.says).toEqual(["One."]);
    expect(r.end).toBe("done");
  });

  it("is not asked to go on once it has something to do, and never does half of it", async () => {
    const r = await ask([["SAY Saving it.\nPRESS e1\nTYPE hel", CUT]], "sort this out for me before the meeting");
    expect(r.asked).toHaveLength(1);
    expect(r.sent.at(-1)).toMatchObject({ t: "action", kind: "press", id: "e1" });
    expect(JSON.stringify(r.sent)).not.toContain("hel\"");
  });
});

describe("a long answer", () => {
  it("is said whole, however many lines it has", async () => {
    const lines = Array.from({ length: 40 }, (_, i) => `Line ${i + 1} of it.`);
    expect((await ask([[`SAY ${lines.join("\n")}\nDONE\n`]])).says).toEqual(lines);
  });
});

describe("the app's clocks", () => {
  it("give a sentence of the longest kind the time to be said, with its sound still to be made", () => {
    // 240 characters (lines.ts SAY_MAX) at eight a second, slower than any voice of ours in any language with spaces, and the wait for its sound.
    const longest = (240 / 8) * 1000 + Number(DESKTOP_FLAGS["desktop.guide.relayPlayMs"]);
    expect(DESKTOP_FLAGS["desktop.agent.voiceWaitMs"]).toBeGreaterThanOrEqual(longest);
    expect(DESKTOP_FLAGS["desktop.talk.voiceWaitMs"]).toBeGreaterThanOrEqual(longest);
  });
  it("give the run longer than its longest call", () => {
    expect(DESKTOP_FLAGS["desktop.agent.deadlineMs"]).toBeGreaterThan(75_000 + 25_000);
  });
});
