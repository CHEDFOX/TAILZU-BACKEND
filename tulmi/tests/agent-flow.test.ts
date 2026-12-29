/**
 * ASK'S FLOW INSTRUCTIONS (agent/flow.ts, the `flow` event): sent only to a request that asks, right after heard; the
 * media a question wants ends the step in `look`; a trusted command's ordinary steps are free on the server's side too,
 * and its floors are not.
 */
import { describe, expect, it } from "vitest";

process.env.OPENROUTER_API_KEY = "k";
process.env.GROQ_API_KEY = "k";
process.env.DEV_SKIP_AUTH = "true";
process.env.NODE_ENV = "test";

const { decideFlow, flowPolicy, isVisualQuestion, wantsClip, wantsSight, PLAYERS } = await import("../src/agent/flow.js");
const { EventSink, readFlowAsk } = await import("../src/agent/protocol.js");
const { runStep } = await import("../src/agent/run.js");
const { riskOf } = await import("../src/agent/risk.js");
import type { AgentEvent, AgentStepRequest } from "../../shared/types/api.js";

const POLICY = flowPolicy({
  AGENT_FLOW_LISTEN_AFTER: "question,command,words,picture", AGENT_FLOW_IDLE_MS: 120000, AGENT_FLOW_TRUST_COMMANDS: true,
  AGENT_FLOW_MEDIA: true, AGENT_FLOW_SIGHT: true, AGENT_FLOW_CLIP_SECONDS: 6, AGENT_FLOW_VIDEO_APPS: "", AGENT_FLOW_ASK_REPLY_MIC: "",
});
const CAN = { v: 1, can: ["picture", "clip"] as Array<"picture" | "clip"> };
const req = (utterance: string, o: Partial<AgentStepRequest> = {}): AgentStepRequest => ({
  runId: "run_flow01", step: 0, platform: "mac", app: "Keynote", utterance,
  screen: { elements: [{ id: "e1", role: "button", label: "Export" }, { id: "e2", role: "button", label: "Send" }] }, ...o,
});

async function step(r: AgentStepRequest, o: { flow?: typeof POLICY | null; plan?: string; image?: boolean } = {}) {
  const sent: AgentEvent[] = [];
  let planned = 0, prompt = "";
  await runStep({
    req: r, maxSteps: 8, names: ["X0"], ...(o.flow === null ? {} : { flow: o.flow ?? POLICY }),
    ...(o.image ? { image: { mime: "image/jpeg" as const, data: Buffer.from([0xff, 0xd8, 0xff]) } } : {}),
  }, {
    write: async () => "", rewrite: async () => "",
    plan: (_s, user) => { planned++; prompt = typeof user === "string" ? user : ""; return (async function* () { yield { delta: o.plan ?? "SAY Here it is.\nDONE\n", model: "m" }; })(); },
  }, new EventSink((l) => sent.push(JSON.parse(l))));
  return { sent, planned, prompt, flow: sent.find((e) => e.t === "flow") as Extract<AgentEvent, { t: "flow" }> | undefined };
}

describe("the flow event", () => {
  it("is sent only to a request that asks for it, right after heard", async () => {
    const off = await step(req("what does the export button do?"));
    expect(off.flow).toBeUndefined();
    const on = await step(req("what does the export button do?", { flow: { v: 1 } }));
    expect(on.sent.map((e) => e.t).slice(0, 2)).toEqual(["heard", "flow"]);
    expect(on.flow).toEqual({ t: "flow", v: 1, afterAnswer: "listen", idleMs: 120000, trusted: false, media: "none" });
    const noPolicy = await step(req("what does the export button do?", { flow: { v: 1 } }), { flow: null });
    expect(noPolicy.flow).toBeUndefined();
    // A question that may have to go and get its answer runs as a command does, and is listened after as a question is.
    const either = await step(req("did rahul reply?", { flow: { v: 1 } }));
    expect(either.sent[0]).toMatchObject({ t: "heard", mode: "do" });
    expect(either.flow).toEqual({ t: "flow", v: 1, afterAnswer: "listen", idleMs: 120000, trusted: true, media: "none" });
  });

  it("a command is their yes for what it asks for; a question never is", () => {
    const f = (said: string) => decideFlow(POLICY, { req: req(said, { flow: { v: 1 } }), said, first: said, mode: said.endsWith("?") ? "show" : "do", all: said, names: [], media: false });
    expect(f("open Chrome").trusted).toBe(true);
    // What still asks in these (the money, a thing deleted for good) asks at its own step: agent-asked-done.test.ts.
    expect(f("delete this file").trusted).toBe(true);
    expect(f("pay rahul 500").trusted).toBe(true);
    expect(f("where is export?").trusted).toBe(false);
  });

  it("thread policy and the ASK microphone come from config", () => {
    const p = flowPolicy({ AGENT_FLOW_LISTEN_AFTER: "question", AGENT_FLOW_IDLE_MS: 30000, AGENT_FLOW_TRUST_COMMANDS: false, AGENT_FLOW_MEDIA: false, AGENT_FLOW_SIGHT: true, AGENT_FLOW_CLIP_SECONDS: 4, AGENT_FLOW_VIDEO_APPS: "", AGENT_FLOW_ASK_REPLY_MIC: "key" });
    const said = "open Chrome";
    const cmd = decideFlow(p, { req: req(said, { flow: CAN }), said, first: said, mode: "do", all: said, names: [], media: false });
    expect(cmd).toEqual({ v: 1, afterAnswer: "close", trusted: false, askReplyMic: "key" });
    const q = "write me a poem about rain";
    const words = decideFlow(POLICY, { req: req(q, { flow: CAN }), said: q, first: q, mode: "show", all: q, names: [], media: false });
    expect(words.afterAnswer).toBe("listen");
  });
});

describe("media: clip, picture or none", () => {
  it("the desktop's rules: something moving in a player, or a video named, is a clip; something drawn is a picture", () => {
    expect(wantsClip("what's happening?", "VLC")).toBe(true);
    expect(wantsClip("what's happening?", "Chrome: YouTube")).toBe(true);
    expect(wantsClip("what's happening?", "Slack")).toBe(false);
    expect(wantsClip("what's happening in this video?", "Chrome")).toBe(true);
    expect(wantsClip("pause the video", "VLC")).toBe(false);
    expect(wantsClip("where's the video settings?", "VLC")).toBe(false);
    expect(wantsClip("what's happening?", "Maxwell's notes", [], PLAYERS)).toBe(false);
    expect(isVisualQuestion("explain this equation")).toBe(true);
    expect(isVisualQuestion("what's this?")).toBe(true);
    expect(isVisualQuestion("where's the chart")).toBe(false);
    expect(isVisualQuestion("how do I insert an image")).toBe(false);
  });

  it("a clip the words want ends the step in look, before any model", async () => {
    const r = await step(req("what's happening in this video?", { app: "VLC", flow: CAN }));
    expect(r.sent.map((e) => e.t)).toEqual(["heard", "flow", "look"]);
    expect(r.flow).toMatchObject({ media: "clip", clipSeconds: 6, trusted: false });
    expect(r.planned).toBe(0);
  });

  it("only a kind the device offered; never a clip of a private window; nothing once offered nothing", async () => {
    const pic = await step(req("what's happening in this video?", { app: "VLC", flow: { v: 1, can: ["picture"] } }));
    expect(pic.flow?.media, "one still, where only that can go").toBe("picture");
    const eq = await step(req("explain this equation", { flow: { v: 1, can: ["picture"] } }));
    expect(eq.flow?.media).toBe("picture");
    expect(eq.sent.at(-1)).toEqual({ t: "look", why: "something drawn" });
    const priv = await step(req("what's happening in this video?", { app: "VLC", privateWindow: true, flow: CAN }));
    expect(priv.flow?.media, "a still, as a private window's picture goes; never a clip").toBe("picture");
    const again = await step(req("explain this equation", { flow: { v: 1 } }));
    expect(again.flow?.media).toBe("none");
    expect(again.planned).toBe(1);
  });

  it("a step with a picture is answered from it, and asks for nothing more", async () => {
    const r = await step(req("explain this equation", { flow: { v: 1 }, picture: { region: "element" } }), { image: true });
    expect(r.flow).toEqual({ t: "flow", v: 1, afterAnswer: "listen", idleMs: 120000, trusted: false });
    expect(r.sent.some((e) => e.t === "look")).toBe(false);
  });

  it("the request's flow is read: a version from 1, only the two kinds, nothing offered beside a picture", () => {
    expect(readFlowAsk({ v: 1, can: ["clip", "picture", "audio", "clip"] })).toEqual({ v: 1, can: ["clip", "picture"] });
    expect(readFlowAsk({ v: 0 })).toBeNull();
    expect(readFlowAsk({ v: "1" })).toBeNull();
    expect(readFlowAsk({ v: 2, can: ["clip"] }, true)).toEqual({ v: 2 });
  });
});

describe("a question only the eyes can answer", () => {
  const see = (said: string, app = "Chrome", before = "") => wantsSight(said, app, ["X0", "Blip"], PLAYERS, before);
  it("asked to look, in any wording: a picture", () => {
    for (const q of ["look at my screen", "Look at my screen and tell me what's wrong", "can you see my screen?", "take a look at this", "take a screenshot and tell me what you see",
      "what do you see on my screen right now?", "what's wrong here?", "screen pe kya dikh raha hai", "screen dekho", "यह क्या है", "इस फोटो में कौन है"]) expect(see(q), q).toBe("picture");
  });
  it("how something looks, who or what it is: a picture", () => {
    for (const q of ["does this look good?", "how does my slide look?", "what color is the header?", "this layout is broken on the right side", "which cells are highlighted?",
      "why is this one red?", "is my slide too crowded?", "who's that woman in the blue saree?", "what kind of plant is this?", "what font is this?", "what's this squiggly line under here?",
      "where's the cat in this photo?", "ye photo kaisi lag rahi hai", "does the blue one look better or the black one?"]) expect(see(q), q).toBe("picture");
  });
  it("what moves: a clip, in any app; in a feed, what goes on in it; in a call, only ever a still", () => {
    for (const q of ["why is this flickering?", "the menu is jumping when I hover", "is this animation too slow?", "watch this and tell me what happens", "record my screen and tell me why it's slow",
      "something is glitching on my screen"]) expect(see(q), q).toBe("clip");
    expect(see("was that a foul?", "Chrome: YouTube")).toBe("clip");
    expect(see("yeh banda kya kar raha hai", "Chrome: YouTube")).toBe("clip");
    expect(see("what is she saying?", "Chrome: Instagram")).toBe("clip");
    expect(see("who is talking right now?", "Zoom")).toBe("picture");
  });
  it("words, orders, and how to do something: no look", () => {
    for (const q of ["summarize this email", "what's the capital of France?", "how do I change the background color?", "make this text red", "fix the layout of this page", "change the font to Arial",
      "this layout is broken, fix it", "look at my screen and click export", "take a screenshot", "where is the send button?", "what does this error mean?", "look for flights to Delhi",
      "what's on my calendar today?", "what is lag in networking?", "what page is this?", "record my screen"]) expect(see(q), q).toBe("");
  });
  it("an order stays an order, in Hinglish and Hindi too; words that only sound like looking are answered from the words", () => {
    for (const q of ["is photo ko delete kar do", "is icon pe click karo", "is line ka color red kar do", "isko dekho aur jawab de do", "yeh dekh ke reply likh do", "screen pe kya likha hai usko copy kar do",
      "इसे देखकर जवाब लिख दो", "इस फोटो को डिलीट कर दो", "this heading should be blue", "these cells should be highlighted in yellow", "the next slide", "can we make the background blue", "do these in black",
      "check the desktop folder for the invoice", "view this window in full screen", "any chance you can delete this photo", "record my screen and tell Sam how it went", "watch this repo", "watch this channel for new messages",
      "is this a smooth process to follow?", "is the meeting transition to Monday confirmed?", "how do I look up my order?", "what's the background of this company?", "should I wear a dress to the interview?",
      "is there a gap in my calendar tomorrow?", "how does the stock market look this week?", "what's the shape of the earth?", "who is the actor in Dune?", "is the red line running today in Boston?"]) expect(see(q), q).toBe("");
  });
  it("a call is never recorded, whoever asks: the rules, the planner, or beside a picture to act on", async () => {
    for (const app of ["Zoom", "Microsoft Teams", "Chrome: Google Meet", "Discord"]) {
      for (const q of ["why is it lagging?", "watch this", "why is my screen flickering?", "what's in this video?"]) {
        const f = (await step(req(q, { app, flow: CAN }))).flow;
        expect(f?.media, `${app}: ${q}`).toBe("picture");
        expect((await step(req(q, { app, flow: { v: 1, can: ["clip"] } }))).flow?.media ?? "none", `${app}: ${q}`).toBe("none");
      }
      const asked = await step(req("should she sign on this?", { app, flow: CAN }), { plan: "LOOK CLIP her nodding\n" });
      expect(asked.prompt).not.toContain("LOOK CLIP");
      expect(asked.sent.filter((e) => e.t === "flow").map((e) => (e as { media?: string }).media)).toEqual(["none", "picture"]);
    }
  });
  it("a question that goes on from a look is looked at too", () => {
    expect(see("and the left one?", "Chrome", "who is this?")).toBe("picture");
    expect(see("what about now?", "Chrome", "does this look good?")).toBe("picture");
    expect(see("and the left one?", "Chrome", "what's the total of this order?")).toBe("");
    const said = "and the left one?", go = (thread: AgentStepRequest["thread"]) => decideFlow(POLICY, { req: req(said, { flow: CAN, app: "Chrome", thread }), said, first: said, mode: "show", all: said, names: [], media: false }).media;
    expect(go([{ asked: "who is this?", app: "Chrome", answered: "A singer." }])).toBe("picture");
    expect(go([{ asked: "who is this?", app: "Slack", answered: "A singer." }])).toBe("none");
  });
  it("turned off, only a named picture or video, as it was", () => {
    const p = { ...POLICY, sight: false }, go = (said: string) => decideFlow(p, { req: req(said, { flow: CAN }), said, first: said, mode: "show", all: said, names: [], media: false }).media;
    expect(go("does this look good?")).toBe("none");
    expect(go("explain this chart")).toBe("picture");
  });
});

describe("the planner may ask to look", () => {
  const Q = "should I sign on this?";
  it("it is told it has seen nothing yet; its LOOK sends the flow again with a picture, its LOOK CLIP with a clip", async () => {
    const pic = await step(req(Q, { flow: CAN }), { plan: "LOOK the signature box\nDONE\n" });
    expect(pic.prompt).toContain("You have not seen their screen yet");
    expect(pic.prompt).toContain("LOOK CLIP");
    expect(pic.sent.map((e) => e.t)).toEqual(["heard", "flow", "flow", "look"]);
    expect(pic.sent[2]).toMatchObject({ t: "flow", v: 1, media: "picture", afterAnswer: "listen" });
    expect(pic.sent[3]).toEqual({ t: "look", why: "the signature box" });
    const clip = await step(req(Q, { flow: CAN }), { plan: "LOOK CLIP the menu opening\n" });
    expect(clip.sent[2]).toMatchObject({ media: "clip", clipSeconds: 6 });
    expect(clip.sent[3]).toEqual({ t: "look", why: "the menu opening" });
  });
  it("only what the device offered, and never a clip of a private window", async () => {
    const one = await step(req(Q, { flow: { v: 1, can: ["picture"] } }), { plan: "LOOK CLIP the menu\n" });
    expect(one.prompt).not.toContain("LOOK CLIP");
    expect(one.sent[2]).toMatchObject({ media: "picture" });
    const priv = await step(req(Q, { flow: CAN, privateWindow: true }), { plan: "LOOK CLIP the menu\n" });
    expect(priv.sent[2]).toMatchObject({ media: "picture" });
  });
  it("with nothing to show it, it is told so; a command and an older desktop are told nothing", async () => {
    expect((await step(req(Q, { flow: { v: 1 } }))).prompt).toContain("You cannot be shown their screen");
    for (const r of [req("press the second one", { flow: CAN }), req(Q)]) expect((await step(r)).prompt).not.toMatch(/not seen their screen|cannot be shown/);
  });
});

describe("trusted on the server's own risk", () => {
  const browser = req("send it", { app: "Google Chrome" });
  it("ordinary steps of a trusted command are free; untrusted they ask as before", () => {
    const t = { req: browser, said: "send it", trusted: true };
    const u = { req: browser, said: "send it" };
    expect(riskOf({ kind: "press", id: "e2" }, t)).toBe("free");
    expect(riskOf({ kind: "press", id: "e2" }, u)).toBe("confirm");
    expect(riskOf({ kind: "open", app: "Slack" }, t)).toBe("free");
    expect(riskOf({ kind: "open", app: "Slack" }, u)).toBe("free");
  });
  it("the floors hold whatever: paying, and what they did not ask for: deleting, signing out, closing", () => {
    const r = req("do it", { screen: { elements: [{ id: "e1", role: "button", label: "Delete account" }, { id: "e2", role: "button", label: "Sign out" }, { id: "e3", role: "button", label: "Pay now" }] } });
    const t = { req: r, said: "do it", trusted: true };
    expect(riskOf({ kind: "press", id: "e1" }, t)).toBe("always");
    expect(riskOf({ kind: "press", id: "e3" }, t)).toBe("always");
    expect(riskOf({ kind: "press", id: "e2" }, t)).toBe("confirm");
    expect(riskOf({ kind: "key", keys: "cmd+q" }, t)).toBe("confirm");
    expect(riskOf({ kind: "key", keys: "cmd+enter" }, t)).toBe("confirm");
    expect(riskOf({ kind: "key", keys: "cmd+enter" }, { ...t, said: "send it" })).toBe("free");
  });
  it("a trusted command's action comes out free from the step itself", async () => {
    const r = await step(req("open Slack", { flow: { v: 1 } }));
    expect(r.flow?.trusted).toBe(true);
    expect(r.sent.at(-1)).toMatchObject({ t: "action", kind: "open", risk: "free" });
    const old = await step(req("press export"));
    expect(old.sent.at(-1)).toMatchObject({ t: "action" });
  });
});
