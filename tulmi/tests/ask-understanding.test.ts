/**
 * WHAT ASK MAKES OF WHAT PEOPLE SAY, end to end and without a model: each ask through the real runStep, checked for the road it takes
 * (shown, done, or either) and for what the planner is told and may do on every step of the run. A planner that is never told of a
 * thing, or whose line for it is dropped, cannot be good at it: that is what went wrong (a found file forgotten by the next step, a
 * question that could not act, "what can you do" answered from memory).
 */
import { beforeEach, describe, expect, it } from "vitest";

process.env.OPENROUTER_API_KEY = "k";
process.env.GROQ_API_KEY = "k";
process.env.DEV_SKIP_AUTH = "true";
process.env.NODE_ENV = "test";

const { EventSink } = await import("../src/agent/protocol.js");
const { runStep } = await import("../src/agent/run.js");
const { intentOf, orderNeedsEyes, EITHER_NOTE, EITHER_SINCE_NOTE } = await import("../src/agent/intent.js");
const { commandText } = await import("../src/agent/grammar.js");
const { deviceRuntime } = await import("../src/connectors/index.js");
const { flowPolicy } = await import("../src/agent/flow.js");
const { getConfig } = await import("../src/config.js");
import type { AgentEvent, AgentStepRequest } from "../../shared/types/api.js";

const IMAGE = { mime: "image/jpeg" as const, data: Buffer.from([0xff, 0xd8, 0xff]) };
const ALL = ["PictureHands", "DeviceFiles", "System", "UiBoard", "CardOnDemand", "ActionBatch"];
const req = (utterance: string, o: Partial<AgentStepRequest> = {}): AgentStepRequest => ({
  runId: "run_under01", step: 0, platform: "win", app: "Chrome", utterance, capabilities: ALL, flow: { v: 1, can: [] },
  screen: { elements: [{ id: "e1", role: "field", label: "Search" }, { id: "e2", role: "button", label: "Export" }] }, ...o,
});
const bots = { list: async () => [{ name: "Nudj", does: "their days: reminders, plans" }], hand: async () => ({ name: "Nudj", text: "Done." }) } as never;

let heardBy: string[] = [];
beforeEach(() => { heardBy = []; });
async function run(r: AgentStepRequest, answers: string | string[], o: { image?: boolean; bots?: boolean; kept?: { i: unknown }; decided?: { do: string }; context?: string; find?: (q: string) => Promise<string> } = {}) {
  const sent: AgentEvent[] = [];
  const told: string[] = [];
  const queue = [answers].flat();
  const result = await runStep({
    req: r, maxSteps: 12, names: ["X0", "Blip"], batchMax: 6, flow: flowPolicy(getConfig()),
    ...(o.kept ? { intent: { had: () => (o.kept!.i ?? null) as never, keep: (_first: string, i: unknown) => { o.kept!.i = i; } } } : {}), ...(o.decided ? { decided: () => o.decided! } : {}),
    ...(o.image ? { image: IMAGE } : {}), context: async (said) => { heardBy.push(said); return o.context ?? "People they message:\n- Rahul, on WhatsApp"; },
  }, {
    write: async (t) => t, rewrite: async () => "rewritten", connectors: deviceRuntime(), search: o.find ?? (async (q) => `found for ${q}`), ...(o.bots ? { bots } : {}),
    plan: (_system, user) => {
      const u = typeof user === "function" ? (user as (m: string) => unknown)("m") : user;
      told.push(typeof u === "string" ? u : (u as Array<{ text?: string }>).map((p) => p.text ?? "").join("\n"));
      const text = queue.shift() ?? "DONE\n";
      return (async function* () { yield { delta: text, model: "m" }; })();
    },
  }, new EventSink((l) => sent.push(JSON.parse(l))));
  const has = (t: string) => sent.find((e) => e.t === t) as never as Record<string, unknown> | undefined;
  return { sent, told, result, has, mode: (has("heard") as { mode?: string }).mode };
}

describe("shown, done, or either", () => {
  const T: Record<"look" | "act" | "either", string[]> = {
    look: ["where's export?", "what does this error mean", "what is this", "how do I crop a photo", "which button saves it", "explain this page", "what's on my screen",
      "find the export button", "show me how to add a column", "show me where the settings are", "find export", "is this email rude", "what version of this is better", "how do i send a message on slack", "what is the last line of this", "write a poem", "give me 5 names for a cat"],
    act: ["open youtube", "send this to rahul", "delete the second paragraph", "book a cab home", "make a list of groceries in notes", "create a list of groceries in notes", "rahul ko message karo ki main late hoon", "turn on dark mode", "find my resume and open it", "find my resume", "look for the pdf priya sent", "check my battery"],
    either: ["find the cheapest flight to goa on friday", "show me cheap hotels in goa", "did i get any email from rahul today", "do i have any meetings tomorrow", "what's on my calendar this week", "how much storage do i have left",
      "when is my next meeting", "did rahul reply", "has priya sent the invoice", "any new mail?", "where is my order", "how many unread emails do i have", "what did mom text me",
      "how much space is left on my c drive", "what's my bank balance", "who emailed me today", "what did priya say on slack", "what's the last message from rahul", "which files are taking up the most space", "is there an update for windows", "which version of chrome do i have", "mera resume kahan hai",
      // No list knows these to be about the screen: the planner has the words, and answers when answering is enough.
      "where do i click to pay", "what is the capital of france", "why is the sky blue", "who wrote hamlet", "how much space is there between planets"],
  };
  const elements = [{ id: "e2", role: "button" as const, label: "Export" }];
  for (const want of ["look", "act", "either"] as const) it(want, () => {
    expect(T[want].map((s) => [s, intentOf(s, ["X0"], { app: "Chrome", elements })])).toEqual(T[want].map((s) => [s, want]));
  });
  it("stays what it was once the run has acted, and follows the brain that heard it", () => {
    expect(intentOf("find export", [], { elements, acted: true })).toBe("either");
    expect(intentOf("what if the heading was bigger", [], { decided: { do: "task" } })).toBe("act");
    expect(intentOf("message rahul on whatsapp: where are you?", [], { decided: { do: "send" } })).toBe("act");
    // Its job may still be answered in words, and is never cut down to being shown.
    expect(intentOf("how do i crop this", [], { decided: { do: "task" } })).toBe("either");
    expect(intentOf("write me a haiku", [], { decided: { do: "task" } })).toBe("either");
    // A question it heard is shown only when it is about the screen; any other may go and get its answer.
    expect(intentOf("what's the score", [], { decided: { do: "answer" } })).toBe("either");
    expect(intentOf("what's the score", [], { decided: { do: "answer", screen: true } })).toBe("look");
    expect(intentOf("where do i click to pay", [], { decided: { do: "answer", screen: true } })).toBe("look");
    // Words that open as an order may still be carried out, and so may a run that has acted.
    expect(intentOf("open the pricing page", [], { decided: { do: "answer", screen: true } })).toBe("either");
    expect(intentOf("what's the score", [], { decided: { do: "answer", screen: true }, acted: true })).toBe("either");
  });

  it("an `either` run is told to the device as do, and may act or just answer", async () => {
    const goes = await run(req("find the cheapest flight to goa on friday"), "OPEN https://www.google.com/travel/flights?q=goa\n");
    expect(goes.mode).toBe("do");
    expect(goes.has("action")).toMatchObject({ kind: "open", risk: "free" });
    expect(goes.told[0]).toContain(EITHER_NOTE);
    // Still a question in the conversation: it listens again after the answer, as one does.
    const question = await run(req("what does this error mean"), "SAY It means the disk is full.\nDONE\n");
    expect(goes.has("flow")!.afterAnswer).toBe(question.has("flow")!.afterAnswer);
    const says = await run(req("do i have any meetings tomorrow"), "SAY Two: the review at ten and Priya at four.\nDONE\n");
    expect(says.has("action")).toBeUndefined();
    expect(says.has("say")).toMatchObject({ text: "Two: the review at ten and Priya at four." });
    // What nobody asked for still stops at the card.
    const bad = await run(req("did rahul reply", { app: "Gmail", screen: { elements: [{ id: "e1", role: "button", label: "Delete" }] } }), "PRESS e1\n");
    expect(bad.has("action")!.risk).not.toBe("free");
  });
});

describe("a task's later steps know what its first knew", () => {
  const found = [{ said: "find my resume and open it", did: "DEVICE find_files", result: "ok" as const, data: "Documents/Resume 2026.pdf" }];
  it("a found file, the person, the tools, the computer, the pen and the bots are all there beside the picture", async () => {
    const r = await run(req("", { step: 1, history: found as never, picture: { region: "window", act: true } }), 'USE this-computer.open_file {"path":"Documents/Resume 2026.pdf"}\n', { image: true, bots: true });
    const m = r.told[0]!;
    for (const w of ["Resume 2026.pdf", "this-computer", "open_file", "SEARCH", "SYSTEM", "SKETCH", "BOT", "Nudj", "Rahul, on WhatsApp", "The picture is the whole window"]) expect([w, m.includes(w)]).toEqual([w, true]);
    expect(r.has("device")).toMatchObject({ tool: "open_file" });
  });
  it("a sign-in is handed over, a question is a question, the computer is shut down, and a form is filled in one go", async () => {
    const seen = (utterance: string, answer: string) => run(req(utterance, { step: 1, history: [{ said: utterance, did: "OPEN IRCTC", result: "ok" }] as never, picture: { region: "window", act: true } }), answer, { image: true });
    expect((await seen("log in to irctc and book", "HANDOVER login | Type your password, then Continue\n")).has("handover")).toMatchObject({ why: "login" });
    expect((await seen("save this and shut down", "SYSTEM shutdown\n")).has("action")).toMatchObject({ kind: "system", act: "shutdown" });
    const form = (await seen("search for lamps", "FOCUS e1\nTYPE lamps\nPRESS e2\n")).has("action") as { kind: string; more: unknown[] };
    expect(form.kind).toBe("focus");
    expect(form.more).toHaveLength(2);
    // A place in the picture is only true until something has been done: the batch ends before it.
    expect(((await seen("search for lamps", "FOCUS e1\nCLICK (10,10) | Go\n")).has("action") as { more?: unknown[] }).more).toBeUndefined();
    expect((await seen("find it on the web and tell me", "SEARCH irctc timings\n")).told[1]).toContain("found for irctc timings");
  });
  it("its own question is settled by itself once, then asked", async () => {
    const r = await run(req("", { step: 1, history: [{ said: "book a flight to goa", did: "OPEN MakeMyTrip", result: "ok" }] as never, picture: { region: "window", act: true } }), ["ASK Which date?\n", "ASK Which date?\n"], { image: true });
    expect(r.told).toHaveLength(2);
    expect(r.has("ask")).toMatchObject({ text: "Which date?" });
  });
});

describe("it looks first at what only eyes can place", () => {
  const can = { flow: { v: 1, can: ["picture" as const, "clip" as const] } };
  const eyes = ["fix this", "make the logo bigger", "make this look better", "move that image to the left", "solve this", "ise theek karo", "change the background to blue", "इसे ठीक करो"];
  const not = ["open spotify", "reply to this email", "delete this file", "close this tab", "send this to rahul", "book a cab", "translate this sentence", "create a poster in canva", "do my homework", "summarise this page", "call mom"];
  it("by the words", () => {
    expect(eyes.map((s) => [s, orderNeedsEyes(commandText(s, []), true)])).toEqual(eyes.map((s) => [s, true]));
    expect(not.map((s) => [s, orderNeedsEyes(commandText(s, []), true)])).toEqual(not.map((s) => [s, false]));
  });
  it("a bare 'fix this' only where the window gives nothing to read", async () => {
    const bare = await run(req("fix this", { ...can, screen: { elements: [] } } as never), "DONE\n");
    expect(bare.has("look")).toBeTruthy();
    const words = await run(req("fix this", { ...can, screen: { elements: [], text: "Teh cat sat" } } as never), "DONE\n");
    expect(words.has("look")).toBeUndefined();
    expect(words.told).toHaveLength(1);
  });
  it("asks the device to look, once, and only when it can", async () => {
    const r = await run(req("make the logo bigger", can as never), "DONE\n");
    expect(r.told).toHaveLength(0);
    expect(r.has("look")).toBeTruthy();
    expect(r.mode).toBe("do");
    expect((await run(req("make the logo bigger", { flow: { v: 1, can: [] } } as never), "DONE\n")).told).toHaveLength(1);
    // Come back with the window, it is acted on.
    const seen = await run(req("make the logo bigger", { picture: { region: "window", act: true }, flow: { v: 1, can: ["clip"] } } as never), "CLICK (400,300) | the logo\n", { image: true });
    expect(seen.has("action")).toMatchObject({ kind: "click", label: "the logo" });
  });
});

describe("it knows what it can do", () => {
  it("is told, however it is asked, and only what is on", async () => {
    for (const said of ["what can you do", "tum kya kya kar sakte ho", "what are your features"]) {
      const r = await run(req(said), "SAY Plenty.\nDONE\n", { bots: true });
      for (const w of ["<abilities>", "Draw or write", "shut down", "files and folders", "screenshot", "on the web", "Nudj"]) expect([said, w, r.told[0]!.includes(w)]).toEqual([said, w, true]);
    }
    const old = await run(req("what can you do", { platform: "mac", capabilities: [] }), "SAY Plenty.\nDONE\n");
    expect(old.told[0]).not.toContain("Draw or write");
    expect(old.told[0]).not.toContain("shut down");
  });
  it("a file it was asked for in words no list holds can still be opened", async () => {
    const r = await run(req("open the thing priya gave me last week"), 'USE this-computer.find_files {"name":"priya"}\n');
    expect(r.told[0]).toContain("find_files");
    expect(r.has("device")).toMatchObject({ tool: "find_files" });
  });
  it("what it sees in a picture can be looked up, once", async () => {
    const r = await run(req("how much does this phone cost now", { picture: { region: "window" }, capabilities: [] }), ["SEARCH Pixel 11 price\n", "SAY About 80,000 rupees.\nDONE\n"], { image: true });
    expect(r.told[0]).toMatch(/Now: /);
    expect(r.told[1]).toContain("found for Pixel 11 price");
    expect(r.has("say")).toMatchObject({ text: "About 80,000 rupees." });
  });
  it("the person's context is read for what was heard", async () => {
    await run(req("message rahul hi"), "OPEN WhatsApp\n");
    expect(heardBy).toEqual(["message rahul hi"]);
  });
});

describe("a run keeps what it was read as, and a question's verb orders nothing", () => {
  const send = { screen: { elements: [{ id: "e1", role: "button" as const, label: "Send" }, { id: "e2", role: "button" as const, label: "Delete" }, { id: "e3", role: "button" as const, label: "Reply to Priya" }, { id: "e4", role: "button" as const, label: "Book" }] } };
  const after = (first: string, did = "OPEN Gmail") => ({ step: 1, history: [{ said: first, did, result: "ok" as const }], ...send });

  it("a question it asked back does not make a show run act, with or without the memory", async () => {
    for (const kept of [undefined, { i: "look" }]) for (const did of ["ASK", "DEVICE find_files", "HANDOVER"]) {
      const r = await run(req("the second one", after("How do I crop this", did)), "PRESS e1\n", { ...(kept ? { kept } : {}) });
      expect(r.mode).toBe("show");
      expect(r.has("action")).toBeUndefined();
    }
  });
  it("what the brain decided lasts the run, also when the first step is sent again with a picture", async () => {
    const kept = { i: null as unknown };
    const one = await run(req("what if the heading was bigger", { app: "Canva" }), "LOOK\n", { kept, decided: { do: "task" } });
    expect([one.mode, kept.i]).toEqual(["do", "act"]);
    const two = await run(req("what if the heading was bigger", { app: "Canva", picture: { region: "window", act: true } as never }), "CLICK [100,100,200,50] | the heading\n", { kept, image: true });
    expect(two.mode).toBe("do");
    expect(two.has("action")).toMatchObject({ kind: "click" });
  });
  it("a message the brain read as one is sent as ordered", async () => {
    const r = await run(req("Message Rahul on WhatsApp: where are you?"), "OPEN WhatsApp\n", { decided: { do: "send" } });
    expect(r.mode).toBe("do");
    expect(r.told[0]).not.toContain(EITHER_NOTE);
  });
  it("send, delete, share and restart ask on a question's run, though its words name them", async () => {
    for (const [first, line] of [["did Rahul reply to my message", "PRESS e1"], ["did Priya send me the invoice", "PRESS e1"], ["which of my emails should I delete", "PRESS e2"],
      ["did my laptop restart after the update", "SYSTEM restart"]] as const) {
      const r = await run(req(first, after(first)), line + "\n", { kept: { i: "either" } });
      expect([first, (r.has("action") as { risk?: string } | undefined)?.risk]).not.toEqual([first, "free"]);
      expect(r.has("action")).toBeDefined();
    }
    // Plain steps of the looking stay free.
    const go = await run(req("did Rahul reply to my message", { ...after("did Rahul reply to my message"), screen: { elements: [{ id: "e1", role: "link" as never, label: "Inbox" }] } }), "PRESS e1\n", { kept: { i: "either" } });
    expect(go.has("action")).toMatchObject({ risk: "free" });
  });
  it("ordered since, it is theirs; and the question's words still raise a risk", async () => {
    const yes = await run(req("yes, send him a reply saying ok", after("did Rahul reply to my message")), "PRESS e1\n", { kept: { i: "either" } });
    expect(yes.has("action")).toMatchObject({ risk: "free" });
    expect(yes.told[0]).toContain(EITHER_SINCE_NOTE);
    const book = await run(req("find the cheapest flight to goa", { ...after("find the cheapest flight to goa"), screen: { ...send.screen, text: "Goa ₹4,999" } }), "PRESS e4\n", { kept: { i: "either" } });
    expect(book.has("action")).toMatchObject({ risk: "always" });
  });
  it("Enter in a message box asks there, in a search box it does not", async () => {
    const box = (label: string) => ({ ...after("did Rahul reply to my message"), screen: { elements: [{ id: "e1", role: "area" as const, label, focused: true }] } });
    expect((await run(req("did Rahul reply to my message", box("Message")), "KEY enter\n", { kept: { i: "either" } })).has("action")).toMatchObject({ risk: "confirm" });
    expect((await run(req("did Rahul reply to my message", box("Search")), "KEY enter\n", { kept: { i: "either" } })).has("action")).toMatchObject({ risk: "free" });
  });
  it("a question about their words never rewrites the selection", async () => {
    const r = await run(req("did Rahul proofread my document", { app: "Microsoft Word", screen: { elements: [], selection: "Dear all" } }), "SAY Not yet.\nDONE\n");
    expect(r.has("action")).toBeUndefined();
    expect(r.told).toHaveLength(1);
  });
  it("a plain order in words goes to the planner, never to a picture that may be refused", () => {
    for (const s of ["add this to my shopping list", "put this in my calendar", "add it to the cart", "delete this", "fill it in", "do this for me", "fix the bug in the code here", "put the image in my folder", "delete the photo from downloads"]) expect([s, orderNeedsEyes(s)]).toEqual([s, false]);
    expect(orderNeedsEyes("fix this", true)).toBe(true);
    expect(orderNeedsEyes("make the logo bigger")).toBe(true);
  });
});
