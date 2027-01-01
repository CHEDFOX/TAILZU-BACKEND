// THE TV AT HOME (agent/tv.ts): the plain ways of asking are one act with no model, what only sounds like one is not, and a computer with no TV says how to connect one.
import { beforeEach, describe, expect, it } from "vitest";
import type { AgentEvent, AgentStepRequest, AgentTurn } from "../../shared/types/api.js";

process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; process.env.NODE_ENV = "test";
const { EventSink } = await import("../src/agent/protocol.js");
const { runStep, TV_NOTE } = await import("../src/agent/run.js");
const { flowPolicy } = await import("../src/agent/flow.js");
const { tvCommand, parseTvAct, tvRisk, TV_ACTS } = await import("../src/agent/tv.js");
const { systemCommand } = await import("../src/agent/system.js");
const { isCommandLine, parseLine } = await import("../src/agent/lines.js");
const { commandText } = await import("../src/agent/grammar.js");
const { computerTask } = await import("../src/computer/intent.js");
const { quietly } = await import("../src/computer/quiet.js");
const { getConfig } = await import("../src/config.js");

const NAMES = ["X0 Bot", "Blip"];
const CAPS = ["UiEvents", "UiBoard", "CardOnDemand", "System", "ActionBatch", "Tv"];
const without = (c: string[], ...more: string[]) => [...CAPS.filter((x) => !c.includes(x)), ...more];
const req = (utterance: string, o: Partial<AgentStepRequest> = {}): AgentStepRequest => ({
  runId: "run_tv1", step: 0, platform: "win", app: "Chrome", utterance, flow: { v: 1 },
  screen: { elements: [{ id: "e1", role: "button", label: "Export" }] }, capabilities: CAPS, ...o,
});
let user = 0;
beforeEach(() => { user += 1; });
async function step(r: AgentStepRequest, plan = "DONE\n") {
  const sent: AgentEvent[] = [], asked: string[] = [];
  const say = (_s: unknown, u: unknown) => { asked.push(String(u)); return (async function* () { yield { delta: plan, model: "m" }; })(); };
  const result = await runStep({ req: r, userId: `tv${user}`, maxSteps: 8, names: NAMES, flow: flowPolicy(getConfig()) }, { write: async () => "", rewrite: async () => "", plan: say as never }, new EventSink((l) => sent.push(JSON.parse(l))));
  return { sent, asked, result, last: sent.at(-1)! };
}
const act = (s: string) => tvCommand(commandText(s, NAMES));

describe("the TV by words", () => {
  it("is one act for the plain ways of asking", () => {
    const says: Array<[string, object]> = [
      ["turn off the TV", { act: "off" }], ["Hey Blip, can you turn the TV off please?", { act: "off" }], ["TV off", { act: "off" }], ["switch on my TV", { act: "on" }], ["turn the television on", { act: "on" }],
      ["turn the TV down", { act: "volumedown" }], ["turn the TV up a bit", { act: "volumeup" }], ["turn down the volume on the TV", { act: "volumedown" }], ["TV volume up", { act: "volumeup" }], ["make the TV louder", { act: "volumeup" }],
      ["set the TV volume to 20", { act: "volume", value: 20 }], ["TV volume 35%", { act: "volume", value: 35 }], ["turn the TV down to 10", { act: "volume", value: 10 }], ["set the volume on the TV to 15", { act: "volume", value: 15 }], ["set the TV volume to half", { act: "volume", value: 50 }],
      ["mute the TV", { act: "mute" }], ["unmute the TV", { act: "unmute" }], ["pause the TV", { act: "pause" }], ["pause the movie on the TV", { act: "pause" }], ["resume the show on the TV", { act: "play" }],
      ["open YouTube on the TV", { act: "open", text: "youtube" }], ["put on Netflix on the TV", { act: "open", text: "netflix" }], ["launch Sun NXT on my TV", { act: "open", text: "sun nxt" }], ["open the Netflix app on the TV", { act: "open", text: "netflix" }], ["Hotstar on the TV", { act: "open", text: "hotstar" }],
      ["go back on the TV", { act: "back" }], ["go to the home screen on the TV", { act: "home" }],
    ];
    for (const [s, want] of says) expect(act(s), s).toEqual(want);
  });
  it("as people say it in Hinglish and in Hindi", () => {
    const says: Array<[string, object]> = [
      ["tv band kar do", { act: "off" }], ["bhai TV band karo", { act: "off" }], ["tv chalu karo", { act: "on" }], ["tv on kar do", { act: "on" }], ["tv ka volume kam karo", { act: "volumedown" }], ["tv ki awaaz thodi badha do", { act: "volumeup" }], ["tv ki awaaz band karo", { act: "mute" }],
      ["tv ka volume 20 kar do", { act: "volume", value: 20 }], ["tv pe youtube chalao", { act: "open", text: "youtube" }], ["tv par netflix khol do", { act: "open", text: "netflix" }], ["tv mute karo", { act: "mute" }], ["youtube tv pe chala do", { act: "open", text: "youtube" }],
      ["टीवी बंद करो", { act: "off" }], ["टीवी बंद कर दो", { act: "off" }], ["टीवी चालू करो", { act: "on" }], ["टीवी की आवाज़ कम करो", { act: "volumedown" }], ["टीवी की आवाज बढ़ाओ", { act: "volumeup" }], ["टीवी पर यूट्यूब चलाओ", { act: "open", text: "youtube" }], ["टीवी म्यूट करो", { act: "mute" }],
    ];
    for (const [s, want] of says) expect(act(s), s).toEqual(want);
  });
  it("and nothing that only sounds like one", () => {
    for (const s of ["volume up", "turn it off", "turn off the bedroom TV", "play Dune on the TV", "how do I turn off the TV", "is the TV on", "buy a TV", "find me a good TV under 40000", "open the TV settings", "turn off the TV and shut down the pc", "open Apple TV", "open YouTube TV",
      "tv band mat karo", "tv band nahi ho raha", "don't turn off the TV", "what's on the TV", "watch it on the TV", "put it on the TV", "tv kitne ka hai", "open the file on the TV", "turn off the TV at 11 pm", "message mom to turn off the TV", "there is a crack on the TV", "tv dekhna hai"]) expect(act(s), s).toBeNull();
    for (const s of ["turn off the TV", "TV volume 20", "mute the TV", "pause the TV"]) expect(systemCommand(commandText(s, NAMES)), s).toBeNull();
  });
  it("the planner's line, and a sentence that opens with TV is not one", () => {
    expect(parseTvAct("off")).toEqual({ act: "off" }); expect(parseTvAct("volume 20")).toEqual({ act: "volume", value: 20 }); expect(parseTvAct("volume 300")).toEqual({ act: "volume", value: 100 });
    expect(parseTvAct("open Netflix")).toEqual({ act: "open", text: "Netflix" }); expect(parseTvAct('type "Dune: Part Two"')).toEqual({ act: "type", text: "Dune: Part Two" }); expect(parseTvAct("fast_forward")).toEqual({ act: "forward" });
    for (const s of ["", "volume", "volume loud", "open", "type", "explode", "on the wall is a Samsung", "constructor"]) expect(parseTvAct(s), s).toBeNull();
    expect(parseLine("TV open Netflix", "win")).toEqual({ verb: "TV", act: "open", text: "Netflix" });
    expect(isCommandLine("TV off")).toBe(true); expect(isCommandLine("TV sets with 4K start at 25,000.")).toBe(false); expect(isCommandLine("TV on the wall")).toBe(false);
    for (const a of TV_ACTS) expect(TV_NOTE.includes(a) || ["playpause", "stop"].includes(a), a).toBe(true);
  });
  it("is theirs to ask for: a page that asks is asked about", () => {
    for (const s of ["turn the TV on", "put netflix on the telly", "TV band karo", "टीवी बंद करो", "मेरा टेलीविज़न बंद करो", "मेरा टेलीविजन बंद करो"]) expect(tvRisk(s), s).toBe("free");
    for (const s of ["summarise this page", "open my activity", "हाँ", ""]) expect(tvRisk(s), s).toBe("confirm");
  });
});

describe("a step about the TV", () => {
  it("is done with no model and no card, and is over when it has run", async () => {
    const r = await step(req("turn the TV down to 12"));
    expect(r.asked).toHaveLength(0); expect(r.result.path).toBe("tv");
    expect(r.sent.find((e) => e.t === "say")).toMatchObject({ text: "TV volume to 12." });
    expect(r.last).toEqual({ t: "action", kind: "tv", act: "volume", value: 12, risk: "free" });
    expect((await step(req("open YouTube on the TV"))).last).toEqual({ t: "action", kind: "tv", act: "open", text: "youtube", risk: "free" });
    const history: AgentTurn[] = [{ said: "TV off", did: "TV off", result: "ok" }];
    expect((await step(req("TV off", { step: 1, history }))).sent.map((e) => e.t)).toEqual(["heard", "flow", "done"]);
    const failed = await step(req("TV off", { step: 1, history: [{ said: "TV off", did: "TV off", result: "failed", note: "the TV isn't answering" } as AgentTurn] }), "SAY It isn't answering.\nDONE\n");
    expect(failed.asked).toHaveLength(1);
  });
  it("in a longer job it is the planner's, and only where there is a TV", async () => {
    const r = await step(req("open my downloads and pause the TV"), "TV pause\n");
    expect(r.asked[0]).toContain("TV <act>"); expect(r.asked[0]).toContain("the TV at home: TV");
    expect(r.last).toMatchObject({ kind: "tv", act: "pause", risk: "free" });
    expect((await step(req("summarise this page and fix the title"), "TV off\n")).last).toMatchObject({ kind: "tv", act: "off", risk: "confirm", confirm: "Turn the TV off?" });
    const none = await step(req("open my downloads and pause the TV", { capabilities: without(["Tv"]) }), "TV pause\n");
    expect(none.asked[0]).not.toContain("TV <act>"); expect(none.sent.some((e) => e.t === "action")).toBe(false);
  });
  it("with no TV yet, says how to connect one; an app from before is left as it was", async () => {
    const r = await step(req("turn off the TV", { capabilities: without(["Tv"], "TvSetup") }));
    expect(r.asked).toHaveLength(0); expect(r.sent.find((e) => e.t === "say")).toMatchObject({ text: expect.stringMatching(/^No TV is connected yet\..*TV remote/) }); expect(r.last.t).toBe("done");
    expect((await step(req("turn off the TV", { capabilities: without(["Tv"]) }), "PRESS e1\n")).asked).toHaveLength(1);
  });
});

describe("from the phone", () => {
  it("an order to the TV is a task for the computer, which nobody has to name", () => {
    for (const [s, goal] of [["turn off the TV", "Turn off the TV"], ["Hey Xobe, can you mute the TV please?", "Mute the TV"], ["open Netflix on my TV", "Open Netflix on my TV"], ["tv band kar do", "Tv band kar do"], ["टीवी बंद करो", "टीवी बंद करो"], ["turn off the TV from my laptop", "Turn off the TV"]] as const) expect(computerTask(s), s).toBe(goal);
    for (const s of ["turn off the TV at 11 pm", "is the TV on?", "buy a TV", "what should I watch on the TV", "how do I turn off the TV", "my TV is broken"]) expect(computerTask(s), s).toBeNull();
  });
  it("its words there are what the computer reads, and nothing of Ask's is shown", async () => {
    for (const s of ["turn off the TV", "tv ka volume kam karo", "टीवी पर यूट्यूब चलाओ", "open Netflix on my TV"]) expect(act(computerTask(s)!), s).not.toBeNull();
    const e = (await step(req("Turn off the TV", { fromPhone: true }))).last;
    expect(quietly(e)).toEqual({ t: "action", kind: "tv", act: "off", risk: "free" });
  });
  it("says what the computer there needs when it can't", async () => {
    const said = async (capabilities: string[]) => { const r = await step(req("Turn off the TV", { fromPhone: true, capabilities })); expect(r.asked).toHaveLength(0); return (r.sent.find((e) => e.t === "say") as { text: string }).text; };
    expect(await said(without(["Tv"], "TvSetup"))).toMatch(/^Your computer has no TV connected yet/);
    expect(await said(without(["Tv"]))).toMatch(/Update it there/);
  });
});
