// Commands about Ask itself ("don't speak, just show the text, make it bigger"), sent to the device as ui events that Ask's
// pages carry out (grammar.ts uiCommands, run.ts).
import { describe, expect, it } from "vitest";
import type { AgentEvent, AgentStepRequest } from "../../shared/types/api.js";

process.env.OPENROUTER_API_KEY = "k";
process.env.GROQ_API_KEY = "k";
process.env.DEV_SKIP_AUTH = "true";
process.env.NODE_ENV = "test";

const { EventSink } = await import("../src/agent/protocol.js");
const { runStep, uiAck } = await import("../src/agent/run.js");
const { uiCommands, onlyUiCommands } = await import("../src/agent/grammar.js");

const req = (utterance: string, o: Partial<AgentStepRequest> = {}): AgentStepRequest => ({
  runId: "run_ui01", step: 0, platform: "win", app: "Chrome", utterance,
  screen: { elements: [{ id: "e1", role: "button", label: "Export" }] }, ...o,
});
async function step(r: AgentStepRequest, script = "SAY It's under File.\nDONE\n") {
  const sent: AgentEvent[] = [];
  let planned = 0;
  await runStep({ req: r, maxSteps: 8, names: ["X0"] }, {
    write: async () => "", rewrite: async () => "",
    plan: () => { planned++; return (async function* () { yield { delta: script, model: "m" }; })(); },
  }, new EventSink((l) => sent.push(JSON.parse(l))));
  return { sent, planned };
}
const ON = { capabilities: ["UiEvents", "CardOnDemand"] };

describe("commands about Ask itself", () => {
  it("reads the commands in what was said, in order; a voice turned off opens the card", () => {
    expect(uiCommands("don't speak, just show the responses in text, make it bigger", ["X0"]))
      .toEqual([{ act: "voice", off: true }, { act: "card" }, { act: "text", step: 1 }]);
    expect(uiCommands("stop talking", ["X0"])).toEqual([{ act: "voice", off: true }, { act: "card" }]);
    expect(uiCommands("talk to me again", ["X0"])).toEqual([{ act: "voice", off: false }]);
    // A size is Ask's when its own part is named, or it has just answered; bare, it is the app's (agent-shortcuts.test.ts).
    expect(uiCommands("make your text smaller", ["X0"])).toEqual([{ act: "text", step: -1 }]);
    expect(uiCommands("smaller please", ["X0"], { answered: true })).toEqual([{ act: "text", step: -1 }]);
    expect(uiCommands("reset your text size", ["X0"])).toEqual([{ act: "text", step: 0 }]);
    for (const s of ["explain the pythagorean theorem", "how do I export this to pdf", "speak to me about rome", "make the logo bigger in this design"]) {
      expect(uiCommands(s, ["X0"]), s).toEqual([]);
    }
  });

  it("knows a command said alone from one said with a question", () => {
    for (const s of ["don't speak, just show the responses in text, make it bigger", "stop talking", "make the card smaller please", "hey X0, voice off", "talk to me again"]) {
      expect(onlyUiCommands(s, ["X0"]), s).toBe(true);
    }
    expect(onlyUiCommands("don't speak and tell me what's on my screen", ["X0"])).toBe(false);
    expect(onlyUiCommands("where is export", ["X0"])).toBe(false);
  });

  it("alone, it is done with no model: the events, a line in Ask's voice, and done", async () => {
    const r = await step(req("don't speak, just show the responses in text, make it bigger", ON));
    expect(r.planned).toBe(0);
    expect(r.sent.map((e) => e.t)).toEqual(["heard", "ui", "card", "ui", "say", "done"]);
    expect(r.sent.filter((e) => e.t === "ui")).toEqual([{ t: "ui", v: 1, act: "voice", data: { off: true } }, { t: "ui", v: 1, act: "text", data: { step: 1 } }]);
  });

  it("with a question, the question is answered by the planner as ever, the voice already off", async () => {
    const r = await step(req("don't speak and tell me where export is", ON));
    expect(r.planned).toBe(1);
    const kinds = r.sent.map((e) => e.t);
    expect(kinds.indexOf("ui")).toBeLessThan(kinds.indexOf("say"));
  });

  it("an app that never said UiEvents is sent none, and the planner answers it as before", async () => {
    const r = await step(req("make your text bigger"));
    expect(r.sent.some((e) => e.t === "ui")).toBe(false);
    expect(r.planned).toBe(1);
  });

  it("answers in its own voice, one line a command, the card a voice-off opens going without saying", () => {
    expect(uiAck([{ act: "voice", off: true }, { act: "card" }, { act: "text", step: 1 }], () => 0)).toBe("Going quiet. It's all on the card, boss. Bigger. Squint less.");
    expect(uiAck([{ act: "card" }], () => 0)).toBe("Card's open.");
  });
});
