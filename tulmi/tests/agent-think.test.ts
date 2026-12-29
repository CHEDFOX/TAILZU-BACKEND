/**
 * ASK THINKS ON A TASK ON A COMPUTER (run.ts thinkFor): each step works out the way through the app (what is needed is often not
 * on the screen yet) instead of guessing at what is nearest, and a step after one that failed or changed nothing thinks harder.
 * AGENT_THINK_STEPS "first" keeps it to the first move. The do-step's message says where things off the screen live (FIND_NOTE),
 * and after a wrong way, not to take it again (STUCK_NOTE). The model call asks for that thinking and gives it the time (llm.ts).
 */
import { describe, expect, it } from "vitest";

process.env.OPENROUTER_API_KEY = "k";
process.env.GROQ_API_KEY = "k";
process.env.DEV_SKIP_AUTH = "true";
process.env.NODE_ENV = "test";

const { EventSink } = await import("../src/agent/protocol.js");
const { runStep, thinkFor } = await import("../src/agent/run.js");
const { FIND_NOTE, STUCK_NOTE, agentUserMessage, agentHandsMessage, firstTry, stuckOn } = await import("../src/agent/prompt.js");
const { plannerRequest, reasoningFor } = await import("../src/agent/llm.js");
import type { AgentEvent, AgentStepRequest, AgentTurn } from "../../shared/types/api.js";

const req = (utterance: string, o: Partial<AgentStepRequest> = {}): AgentStepRequest => ({
  runId: "run_think01", step: 0, platform: "win", app: "DaVinci Resolve", utterance,
  screen: { elements: [{ id: "e1", role: "menu", label: "File" }, { id: "e2", role: "button", label: "Deliver" }] }, ...o,
});
const CFG = { AGENT_THINK_EFFORT: "low", AGENT_STUCK_EFFORT: "medium", AGENT_HARD_EFFORT: "high", AGENT_THINK_STEPS: "all" } as const;
const FIRST = { ...CFG, AGENT_THINK_STEPS: "first" } as const;
const did = (result: AgentTurn["result"], line = "PRESS e2"): AgentTurn => ({ did: line, result });

/** One step with a scripted planner; what each call was asked to think is kept. */
async function step(r: AgentStepRequest, script: string, image?: { mime: "image/jpeg"; data: Buffer }) {
  const sent: AgentEvent[] = [];
  const thinks: (string | undefined)[] = [];
  const messages: string[] = [];
  await runStep({ req: r, maxSteps: 8, names: ["X0"], ...(image ? { image } : {}) }, {
    write: async () => "", rewrite: async () => "",
    plan: (_system, user, _signal, _picture, think) => {
      thinks.push(think);
      const u = typeof user === "function" ? (user as (m: string) => unknown)("m") : user;
      messages.push(typeof u === "string" ? u : JSON.stringify(u));
      return (async function* () { yield { delta: script, model: "m" }; })();
    },
  }, new EventSink((l) => sent.push(JSON.parse(l))));
  return { sent, thinks, messages };
}

describe("when Ask thinks", () => {
  it("every step of a task on a computer thinks: a wrong turn that worked (a menu opened) is no failure the device sees", () => {
    expect(thinkFor(req("export this timeline as mp4"), "do", CFG)).toBe("low");
    expect(thinkFor(req("", { step: 1, history: [did("ok")] }), "do", CFG)).toBe("low");
    // The first move of a task of several parts is where it is planned: harder.
    expect(thinkFor(req("find the invoice, rename it and mail it to priya"), "do", CFG)).toBe("high");
  });

  it("set to \"first\", only a task's first move thinks, and the steps after a failure", () => {
    expect(thinkFor(req("export this timeline as mp4"), "do", FIRST)).toBe("low");
    expect(thinkFor(req("export it", { step: 1, history: [{ said: "export it" }] }), "do", FIRST)).toBe("low");
    expect(thinkFor(req("", { step: 1, history: [did("ok")] }), "do", FIRST)).toBeUndefined();
    expect(thinkFor(req("", { step: 1, history: [did("nochange")] }), "do", FIRST)).toBe("medium");
  });

  it("after a step that failed or changed nothing it thinks harder; after their no, it does not", () => {
    expect(thinkFor(req("", { step: 2, history: [did("ok"), did("nochange")] }), "do", CFG)).toBe("medium");
    expect(thinkFor(req("", { step: 2, history: [did("ok"), did("failed")] }), "do", CFG)).toBe("medium");
    expect(thinkFor(req("", { step: 2, history: [did("nochange"), did("ok")] }), "do", CFG)).toBe("low");
    expect(thinkFor(req("", { step: 1, history: [did("declined")] }), "do", CFG)).toBe("low");
    // Their answer to a question after the wrong way is still after the wrong way.
    expect(thinkFor(req("the other one", { step: 2, history: [did("nochange"), { said: "which one?" }] }), "do", CFG)).toBe("medium");
  });

  it("never on a question about the screen, never on a phone, never when switched off", () => {
    expect(thinkFor(req("where is export?"), "show", CFG)).toBeUndefined();
    expect(thinkFor(req("book a cab", { platform: "ios", app: "X0 Bot" }), "do", CFG)).toBeUndefined();
    expect(thinkFor(req("export this timeline"), "do", { ...CFG, AGENT_THINK_EFFORT: "none" })).toBeUndefined();
    expect(thinkFor(req("", { step: 1, history: [did("failed")] }), "do", { ...CFG, AGENT_STUCK_EFFORT: "none" })).toBeUndefined();
  });

  it("firstTry and stuckOn read only what was done", () => {
    expect(firstTry({})).toBe(true);
    expect(firstTry({ history: [{ said: "hi" }] })).toBe(true);
    expect(firstTry({ history: [did("ok")] })).toBe(false);
    expect(stuckOn({ history: [did("nochange"), { said: "hm" }] })).toBe(true);
    expect(stuckOn({ history: [] })).toBe(false);
  });

  it("the step runner asks the model to think on each step of a task, harder after a wrong way; never on a question", async () => {
    const first = await step(req("export this timeline as mp4"), "SAY Opening Deliver.\nPRESS e2\n");
    expect(first.thinks).toEqual(["low"]);
    expect(first.sent.find((e) => e.t === "action")).toMatchObject({ kind: "press", id: "e2" });
    const next = await step(req("", { step: 1, history: [{ said: "export this timeline as mp4", did: "PRESS e2", result: "ok" }] }), "DONE\n");
    expect(next.thinks).toEqual(["low"]);
    const stuck = await step(req("", { step: 1, history: [{ said: "export this timeline as mp4", did: "PRESS e2", result: "nochange" }] }), "PRESS e1\n");
    expect(stuck.thinks).toEqual(["medium"]);
    expect(stuck.messages[0]).toContain(STUCK_NOTE);
    const question = await step(req("what does this page do?"), "SAY It writes the video out.\nDONE\n");
    expect(question.sent[0]).toMatchObject({ t: "heard", mode: "show" });
    expect(question.thinks).toEqual([undefined]);
    // A question no rule knows to be about the screen may go and get its answer, so its steps think as a task's do.
    const either = await step(req("where is the deliver page?"), "POINT e2\nSAY Here.\nDONE\n");
    expect(either.sent[0]).toMatchObject({ t: "heard", mode: "do" });
    expect(either.thinks).toEqual(["low"]);
  });

  it("the hands that see think the same way", async () => {
    const image = { mime: "image/jpeg" as const, data: Buffer.from([0xff, 0xd8, 0xff]) };
    const hands = (o: Partial<AgentStepRequest>) => req("make this photo brighter", { app: "Adobe Lightroom Classic", picture: { region: "window", act: true }, capabilities: ["PictureHands"], ...o });
    expect((await step(hands({}), "CLICK (500, 500) | Develop\n", image)).thinks).toEqual(["low"]);
    expect((await step(hands({ step: 1, history: [{ said: "make this photo brighter", did: "CLICK Develop", result: "nochange" }] }), "DONE\n", image)).thinks).toEqual(["medium"]);
  });
});

describe("what Ask is told about things not on the screen", () => {
  it("a do-step on a computer says where an app keeps what is out of sight; a question or a phone does not", () => {
    const doing = agentUserMessage(req("export this timeline"), "export this timeline", "do", 8);
    expect(doing).toContain(FIND_NOTE);
    expect(doing).not.toContain(STUCK_NOTE);
    expect(agentUserMessage(req("where is export?"), "where is export?", "show", 8)).not.toContain(FIND_NOTE);
    expect(agentUserMessage(req("book a cab", { platform: "ios", app: "X0 Bot" }), "book a cab", "do", 8)).not.toContain(FIND_NOTE);
  });

  it("after a wrong way, says not to take it again; the hands' message says both too", () => {
    const after = req("", { step: 1, history: [did("nochange")] });
    expect(agentUserMessage(after, "", "do", 8)).toContain(STUCK_NOTE);
    expect(agentUserMessage(after, "", "show", 8)).not.toContain(STUCK_NOTE);
    const hands = agentHandsMessage(after, "", 8);
    expect(hands).toContain(FIND_NOTE);
    expect(hands).toContain(STUCK_NOTE);
    expect(agentHandsMessage(req("brighter"), "brighter", 8)).not.toContain(STUCK_NOTE);
  });

  it("FIND_NOTE says how to find it, not where every app keeps things", () => {
    for (const w of ["out of sight", "what you know of it", "its own search", "never the same way twice", "look it up"]) expect(FIND_NOTE).toContain(w);
  });
});

describe("the model call that thinks", () => {
  const sys = "system";
  it("asks for the effort and gives it room; drops a set temperature; without think, nothing changes", () => {
    const plain = plannerRequest("openai/gpt-6-luna", sys, "u", 250);
    expect(plain.reasoning).toEqual({ effort: "none" });
    expect(plain.temperature).toBe(0);
    const thinking = plannerRequest("openai/gpt-6-luna", sys, "u", 250, { think: "low" });
    expect(thinking.reasoning).toEqual({ effort: "low" });
    expect(thinking.temperature).toBeUndefined();
    expect(thinking.max_tokens as number).toBeGreaterThan(plain.max_tokens as number);
  });

  it("an Anthropic model is not told to stay off; a model that must think is never sent below its lowest", () => {
    expect(reasoningFor("anthropic/claude-haiku-5.5")).toEqual({ effort: "none", enabled: false });
    expect(reasoningFor("anthropic/claude-haiku-5.5", "medium")).toEqual({ effort: "medium" });
    expect(reasoningFor("anthropic/claude-sonnet-5.5", "minimal")).toEqual({ effort: "low" });
    expect(reasoningFor("anthropic/claude-sonnet-5.5", "high")).toEqual({ effort: "high" });
  });
});
