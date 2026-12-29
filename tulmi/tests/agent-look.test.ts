// HOWEVER THEY WANT ASK TO LOOK (agent/look.ts): what they said, read by a small model into a checked look, and carried out
// by the card page as ui events, with no release.
import { describe, expect, it } from "vitest";
import type { AgentEvent, AgentStepRequest } from "../../shared/types/api.js";

process.env.OPENROUTER_API_KEY = "k";
process.env.GROQ_API_KEY = "k";
process.env.DEV_SKIP_AUTH = "true";
process.env.NODE_ENV = "test";

const { EventSink } = await import("../src/agent/protocol.js");
const { runStep } = await import("../src/agent/run.js");
const { mightBeLook, parseLook } = await import("../src/agent/look.js");
const { stableBlock } = await import("../src/principles/roles.js");

const req = (utterance: string, o: Partial<AgentStepRequest> = {}): AgentStepRequest => ({
  runId: "run_look1", step: 0, platform: "win", app: "Chrome", utterance,
  screen: { elements: [{ id: "e1", role: "button", label: "Export" }] }, ...o,
});
function model(reply: string) {
  const asked: Array<{ system: string; user: string }> = [];
  const plan = (system: string, user: unknown) => {
    asked.push({ system, user: String(user) });
    return (async function* () { yield { delta: reply, model: "m-look" }; })();
  };
  return { plan, asked };
}
async function step(r: AgentStepRequest, reply: string) {
  const sent: AgentEvent[] = [];
  const m = model(reply);
  const result = await runStep({ req: r, maxSteps: 8, names: ["X0"] }, { write: async () => "", rewrite: async () => "", plan: m.plan as never },
    new EventSink((l) => sent.push(JSON.parse(l))));
  return { sent, asked: m.asked, result };
}
const CAPS = { capabilities: ["UiEvents", "UiLook", "CardOnDemand"] };
const ui = (sent: AgentEvent[]) => sent.filter((e) => e.t === "ui").map((e) => ({ act: (e as { act: string }).act, data: (e as { data: unknown }).data }));

describe("what may be about Ask's look", () => {
  it("a part of Ask and how it should be, in English or Hinglish; a plain question is not", () => {
    for (const s of ["make the card wider", "make the bot more large", "make the bot small", "remove the bot just talk", "just show me the text",
      "put the card on the left side", "too bright, go dark", "card thoda chauda karo"]) expect(mightBeLook(s), s).toBe(true);
    for (const s of ["what's on my screen", "open chrome", "reply to Priya's email", "how do I export this"]) expect(mightBeLook(s), s).toBe(false);
  });
});

describe("what the model says, checked", () => {
  it("keeps only the vocabulary: sizes kept in range, unknown words dropped", () => {
    const r = parseLook('{"about":true,"look":{"card":{"width":"wider","textOnly":true,"open":true,"color":"pink"},"blip":{"size":9,"hidden":false},"voice":"off","weird":1},"ack":"Wider, words only.","only":true}');
    expect(r).toEqual({ look: { card: { open: true, width: "wider", textOnly: true }, blip: { size: 2.5, hidden: false }, voice: "off" }, ack: "Wider, words only.", only: true });
    expect(parseLook('{"about":false}')).toBeNull();
    expect(parseLook("not json")).toBeNull();
    expect(parseLook('{"about":true,"look":{"card":{"width":"enormous"}}}')).toBeNull();
  });
});

describe("in Ask's run", () => {
  it("make the card wider: the look first (the page keeps the words their size), then the window's steps; said in a line, no planner", async () => {
    const r = await step(req("make the card wider", CAPS), '{"about":true,"look":{"card":{"width":"wider"}},"ack":"Wider it is.","only":true}');
    expect(r.asked).toHaveLength(1);
    expect(r.asked[0]!.system).toBe(stableBlock("ask_look"));
    expect(ui(r.sent)).toEqual([{ act: "look", data: { card: { width: "wider" } } }, { act: "text", data: { step: 1 } }]);
    expect(r.sent.some((e) => e.t === "say" && (e as { text: string }).text === "Wider it is.")).toBe(true);
    expect(r.result.path).toBe("ui");
  });
  it("remove the bot, just talk: Blip hidden, the voice on", async () => {
    const r = await step(req("remove the bot just talk", CAPS), '{"about":true,"look":{"blip":{"hidden":true},"voice":"on"},"ack":"Just my voice, then.","only":true}');
    expect(ui(r.sent)).toEqual([{ act: "look", data: { blip: { hidden: true } } }, { act: "voice", data: { off: false } }]);
  });
  it("make the bot more large: a size", async () => {
    const r = await step(req("make the bot more large", CAPS), '{"about":true,"look":{"blip":{"size":1.6}},"ack":"Bigger me.","only":true}');
    expect(ui(r.sent)).toEqual([{ act: "look", data: { blip: { size: 1.6 } } }]);
  });
  it("not about the look after all: the question goes on to be answered as ever", async () => {
    const r = await step(req("show me the text of this button", CAPS), '{"about":false}');
    expect(ui(r.sent)).toEqual([]);
    expect(r.result.path).not.toBe("ui");
  });
  it("an app whose card page does not draw a look is never asked (it would say it is done and draw nothing)", async () => {
    const r = await step(req("make the card wider", { capabilities: ["UiEvents", "CardOnDemand"] }), '{"about":true,"look":{"card":{"width":"wider"}},"ack":"x","only":true}');
    expect(r.asked.every((a) => a.system !== stableBlock("ask_look"))).toBe(true);
  });
});
