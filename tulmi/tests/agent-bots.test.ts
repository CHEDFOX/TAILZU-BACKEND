/**
 * ASK HANDS A TASK TO ONE OF THE PERSON'S BOTS: the BOT line (lines.ts), the run's round with what the bot answered (run.ts handBot),
 * and the door that sends it the way the one key's dictation does, bringing a repo into Xode first when the words name one
 * (agent/botDoor.ts).
 */
import { describe, expect, it } from "vitest";

process.env.OPENROUTER_API_KEY = "k";
process.env.GROQ_API_KEY = "k";
process.env.DEV_SKIP_AUTH = "true";
process.env.NODE_ENV = "test";

const { EventSink } = await import("../src/agent/protocol.js");
const { runStep, runCommand, botNote, LAST_ROUND_NOTE } = await import("../src/agent/run.js");
const { LineReader, parseLine } = await import("../src/agent/lines.js");
const { botDoor, botAnswerBlock } = await import("../src/agent/botDoor.js");
const { BRIEF } = await import("../src/bots/door.js");
import type { AgentEvent, AgentStepRequest } from "../../shared/types/api.js";
import type { BotAnswer, BotDoor } from "../src/agent/botDoor.js";

const req = (utterance: string, o: Partial<AgentStepRequest> = {}): AgentStepRequest => ({
  runId: "run_bots0001", step: 0, platform: "win", app: "Google Chrome", utterance,
  screen: { elements: [{ id: "e1", role: "field", label: "Address and search bar" }] }, ...o,
});
const BOTS = [{ slug: "plan", name: "Nudj", does: "reminders" }, { slug: "travel", name: "Nomaz", does: "trips" }, { slug: "code", name: "Xode", does: "code" }];

/** A door that remembers what it was handed and answers as told. */
function fakeDoor(answer: Partial<BotAnswer> = {}, bots = BOTS): BotDoor & { handed: Array<[string, string]> } {
  const handed: Array<[string, string]> = [];
  return {
    handed,
    list: async () => bots,
    hand: async (to, message) => { handed.push([to, message]); return { name: to, text: "Done: I'll remind you at 6 pm.", ...answer }; },
  };
}

async function step(r: AgentStepRequest, scripts: string[], bots?: BotDoor) {
  const sent: AgentEvent[] = [];
  const messages: string[] = [];
  let call = 0;
  await runStep({ req: r, maxSteps: 8, names: ["X0"] }, {
    write: async () => "", rewrite: async () => "",
    plan: (_system, user) => {
      messages.push(typeof user === "string" ? user : JSON.stringify(user));
      const text = scripts[Math.min(call++, scripts.length - 1)]!;
      return (async function* () { yield { delta: text, model: "m" }; })();
    },
    ...(bots ? { bots } : {}),
  }, new EventSink((l) => sent.push(JSON.parse(l))));
  return { sent, messages };
}

describe("the BOT line", () => {
  it("is a bot's name, a bar and the task; anything else is not one", () => {
    expect(parseLine("BOT Nudj | remind me to call mom at 6", "win")).toEqual({ verb: "BOT", to: "Nudj", message: "remind me to call mom at 6" });
    expect(parseLine("BOT any | plan my week", "win")).toEqual({ verb: "BOT", to: "any", message: "plan my week" });
    expect(parseLine("BOT Nudj remind me", "win")).toBeNull();
    expect(parseLine("BOT | remind me", "win")).toBeNull();
    expect(parseLine("BOT Nudj |", "win")).toBeNull();
  });

  it("is honoured only where bots can be handed a task, and ends the answer", () => {
    const line = parseLine("BOT Nudj | remind me", "win")!;
    expect(new LineReader(new Set(), "do").read(line)).toEqual([]);
    const on = new LineReader(new Set(), "do", { bots: true });
    expect(on.read(line)).toEqual([{ bot: { to: "Nudj", message: "remind me" } }]);
    expect(on.ended).toBe(true);
    expect(new LineReader(new Set(), "do", { bots: true, picture: true }).read(line)).toEqual([]);
  });
});

describe("a task handed to a bot in a step", () => {
  it("goes to the bot, they hear who has it, and the planner says what it answered", async () => {
    const door = fakeDoor();
    const r = await step(req("tell nudj to remind me to call mom at 6"), [
      "BOT Nudj | remind me to call mom at 6 pm today\n",
      "SAY Nudj will remind you to call mom at 6 pm.\nDONE\n",
    ], door);
    expect(door.handed).toEqual([["Nudj", "remind me to call mom at 6 pm today"]]);
    expect(r.messages).toHaveLength(2);
    expect(r.messages[0]).toContain(botNote(BOTS));
    expect(r.messages[0]).toContain("- Nudj: reminders");
    expect(r.messages[1]).toContain('<bot_answer from="Nudj">');
    expect(r.messages[1]).toContain("I'll remind you at 6 pm.");
    expect(r.messages[1]).toMatch(/<said>tell nudj to remind me to call mom at 6<\/said>$/);
    const says = r.sent.filter((e) => e.t === "say").map((e) => (e as { text: string }).text);
    expect(says).toEqual(["Asking Nudj…", "Nudj will remind you to call mom at 6 pm."]);
    expect(r.sent.at(-1)).toMatchObject({ t: "done" });
  });

  it("a change in an app after a bot answered is no longer only their own words: it is not `told`", async () => {
    const told = async (scripts: string[]) => {
      const seen: unknown[] = [];
      let call = 0;
      await runStep({ req: req("put what my mail says in my calendar"), maxSteps: 8, names: ["X0"] }, {
        write: async () => "", rewrite: async () => "",
        plan: () => { const text = scripts[Math.min(call++, scripts.length - 1)]!; return (async function* () { yield { delta: text, model: "m" }; })(); },
        bots: fakeDoor(),
        connectors: {
          cards: async () => ({ system: "s", message: (u: unknown) => u }) as never,
          use: async (_r, _s, line, opts) => { seen.push([line.tool, opts.told]); return { kind: "result", text: "ok" }; },
          settle: async () => undefined,
        },
      }, new EventSink(() => undefined));
      return seen;
    };
    const add = 'USE google-calendar.create_event {"title":"Gym"}\n';
    expect(await told([add, "DONE\n"])).toEqual([["create_event", true]]);
    expect(await told(["BOT Nudj | what does my last mail say\n", add, "DONE\n"])).toEqual([["create_event", false]]);
  });

  it("carries on with the screen after the bot answered: Nomaz finds, Ask books", async () => {
    const door = fakeDoor({ name: "Nomaz", text: "Best: IndiGo 6E 2134, Fri 7:10, ₹4,820 on makemytrip.com." });
    const r = await step(req("book the flight nomaz finds for goa on friday"), [
      "BOT Nomaz | find the best flight to Goa this Friday\n",
      "SAY Opening MakeMyTrip.\nOPEN https://www.makemytrip.com/flights/\n",
    ], door);
    expect(r.sent.find((e) => e.t === "action")).toMatchObject({ kind: "open", app: "Makemytrip" });
  });

  it("a bot that could not take it is said plainly", async () => {
    const r = await step(req("tell nudj to remind me"), ["BOT Nudj | remind me\n", "SAY Nudj couldn't take that right now.\nDONE\n"], fakeDoor({ failed: true, text: "" }));
    expect(r.messages[1]).toContain("could not take it");
  });

  it("hands each bot a task once a step, and the last call answers with what it has", async () => {
    const door = fakeDoor({ failed: true, text: "no access to the repo" });
    const r = await step(req("import my site repo and fix the test"), ["BOT Xode | fix the test in site\n", "BOT Xode | fix the test in site\n", "BOT Xode | again\n"], door);
    expect(door.handed).toHaveLength(1);
    expect(r.messages).toHaveLength(3);
    expect(r.messages[1]).toContain("Xode could not take it: no access to the repo.");
    expect(r.messages[2]).toContain("It already answered this step");
    expect(r.messages[2]).toContain(LAST_ROUND_NOTE);
    expect(r.messages[0]).not.toContain(LAST_ROUND_NOTE);
  });

  it("is not taught, nor honoured, without a door or without bots; never on the phone", async () => {
    const none = await step(req("tell nudj to remind me"), ["BOT Nudj | remind me\nSAY ok\nDONE\n"]);
    expect(none.messages[0]).not.toContain("BOT <its name>");
    expect(none.messages).toHaveLength(1);
    const empty = await step(req("tell nudj to remind me"), ["BOT Nudj | remind me\n"], fakeDoor({}, []));
    expect(empty.messages[0]).not.toContain("BOT <its name>");
    const door = fakeDoor();
    const messages: string[] = [];
    await runCommand({ runId: "run_phone01", said: "tell nudj to remind me", platform: "ios" }, {
      write: async () => "", rewrite: async () => "",
      plan: (_s, user) => { messages.push(String(user)); return (async function* () { yield { delta: "SAY ok\nDONE\n", model: "m" }; })(); },
      bots: door,
    }, new EventSink(() => {}));
    expect(messages.join("\n")).not.toContain("BOT <its name>");
    expect(door.handed).toEqual([]);
  });

  it("the note sends a bot's work to the bot, never through X0 Bot's window, and keeps what needs the screen", () => {
    const n = botNote(BOTS);
    for (const w of ["work that is its own", "never X0 Bot's window", "What needs their screen stays yours", ...BOTS.map((b) => `- ${b.name}: ${b.does}`)]) expect(n).toContain(w);
  });
});

describe("the door", () => {
  type Call = { method: string; url: string; body?: Record<string, unknown> };
  function server(o: { tz?: number; projects?: unknown[]; repos?: unknown[]; ask?: { status: number; body: unknown }; slow?: boolean } = {}) {
    const calls: Call[] = [];
    const door = botDoor({
      bots: async () => [
        { slug: "code", name: "Xode", purpose: "code" }, { slug: "keybot", name: "Keylessbord", purpose: "voice" },
        { slug: "plan", name: "Nudj", purpose: "plans" }, { slug: "travel", name: "Nomaz", purpose: "trips" },
        { slug: "chef-bot", name: "Chef", purpose: "Recipes from what is in my fridge" },
      ],
      post: async (method, url, body) => {
        calls.push({ method, url, ...(body ? { body } : {}) });
        if (url === "/v1/code/projects" && method === "GET") return { status: 200, body: { projects: o.projects ?? [] } };
        if (url === "/v1/code/repos") return { status: 200, body: { repos: o.repos ?? [] } };
        if (url === "/v1/code/projects" && method === "POST") return { status: 200, body: { project: { id: "proj_new" }, created: true } };
        if (o.slow) await new Promise((ok) => setTimeout(ok, 200));
        return o.ask ?? { status: 200, body: { result: { text: "ok" }, shell: { bot: { slug: "plan", name: "Nudj" }, text: "Reminder set for 6 pm.", needs: 0 } } };
      },
      waitMs: 50, ...(o.tz !== undefined ? { tz: o.tz } : {}),
    });
    return { door, calls };
  }

  it("lists their bots but never Keylessbord, with X0 Bot's own words for its own", async () => {
    const { door } = server();
    const list = await door.list();
    expect(list.map((b) => b.name)).toEqual(["Xode", "Nudj", "Nomaz", "Chef"]);
    expect(list.find((b) => b.slug === "plan")!.does).toMatch(/reminders, to-dos/);
    expect(list.find((b) => b.slug === "chef-bot")!.does).toBe("Recipes from what is in my fridge");
  });

  it("each is described by its whole brief, what it is not for too; a made bot by its own, and nothing that is switched off", async () => {
    const list = await botDoor({
      bots: async () => [
        { slug: "cinema", name: "Kutt", purpose: "x", builtin: true }, { slug: "travel", name: "Nomaz", builtin: true }, { slug: "talk", name: "Talk", builtin: true }, { slug: "code", name: "Xode", builtin: true },
        { slug: "rent", name: "Rent", purpose: "Tracks rent", builtin: false, brief: { for: "rent due and paid", not: "other bills" } },
        // Theirs, though it took a built-in's word for its slug: described as theirs.
        { slug: "plan", name: "My plan", purpose: "Plans my wedding", builtin: false },
      ],
      post: async () => ({ status: 200, body: {} }),
    }).list();
    const does = (slug: string) => list.find((b) => b.slug === slug)!.does;
    expect(does("cinema")).toMatch(/posters.*Not for: finding a picture/);
    expect(does("cinema")).not.toContain("when films are on");
    expect(does("travel")).toBe(`${BRIEF.travel!.for}. Not for: ${BRIEF.travel!.not}.`);
    expect(does("talk")).toContain("ordering food");
    expect(does("code")).toContain("brought in by itself");
    expect(does("rent")).toBe("rent due and paid. Not for: other bills.");
    expect(does("plan")).toBe("Plans my wedding");
  });

  it("their clock goes with the task when the device said it", async () => {
    const { door, calls } = server({ tz: -300 });
    await door.hand("nudj", "remind me at 9");
    expect(calls.at(-1)!.body).toMatchObject({ tz: -300 });
  });

  it("a picture, a page or a link in the answer is said, with where it is only when it was really kept there", async () => {
    const answer = (answered: Record<string, unknown>, kept = true) => server({ ask: { status: 200, body: { answer: answered, shell: { bot: { name: "Kutt" }, text: "Here is your poster.", ...(kept ? { kept: true } : {}) } } } }).door.hand("any", "make a poster").then((a) => a.text);
    expect(await answer({ images: [{ id: "i1", type: "image/png" }] })).toBe("Here is your poster.\nIt made a picture: it is in X0 Bot's Talk.");
    expect(await answer({ images: [{ id: "i1" }, { id: "i2" }] })).toContain("It made 2 pictures: they are in X0 Bot's Talk.");
    expect(await answer({ images: [{ id: "i1" }] }, false)).toBe("Here is your poster.\nIt made a picture.");
    expect(await answer({ artifacts: [{ id: "a1" }] })).toContain("It made a page: it is in X0 Bot.");
    expect(await answer({ opens: [{ label: "The menu", url: "https://example.in/menu" }] })).toContain("It left a link: The menu https://example.in/menu.");
    const pay = await answer({ opens: [{ label: "Pay by UPI", url: "upi://pay?pa=a@okaxis" }] });
    expect(pay).toContain("To press in X0 Bot's Talk: Pay by UPI.");
    expect(pay).not.toContain("upi://");
    expect(await answer({ finds: "f1" })).toContain("laid out to look at");
    expect(await answer({ opens: "junk", images: null })).toBe("Here is your poster.");
    expect(botAnswerBlock({ name: "Kutt", text: await answer({ images: [{ id: "i1" }] }) })).toContain("X0 Bot's Talk");
  });

  it("sends the task as the person to the bot named, by name or slug; anything else lets X0 Bot pick", async () => {
    const { door, calls } = server();
    const a = await door.hand("nudj", "remind me to call mom at 6");
    expect(calls.at(-1)).toEqual({ method: "POST", url: "/v1/shell/ask", body: { message: "remind me to call mom at 6", bot: "plan", device: "desktop", mode: "voice", keep: "made" } });
    expect(a).toEqual({ name: "Nudj", text: "Reminder set for 6 pm." });
    await door.hand("the travel bot", "plan goa");
    expect(calls.at(-1)!.body!.bot).toBe("travel");
    await door.hand("chef", "dinner ideas");
    expect(calls.at(-1)!.body!.bot).toBe("chef-bot");
    await door.hand("someone else", "hm");
    expect(calls.at(-1)!.body!.bot).toBe("any");
  });

  it("from a private window, asks that nothing of it is kept in Talk", async () => {
    const posted: Array<Record<string, unknown> | undefined> = [];
    const post = async (_m: "GET" | "POST", _u: string, body?: Record<string, unknown>) => { posted.push(body); return { status: 200, body: {} }; };
    await botDoor({ bots: async () => [], post, privateWindow: true }).hand("nudj", "plan my day");
    await botDoor({ bots: async () => [], post }).hand("nudj", "plan my day");
    expect(posted.map((b) => [b?.keep, b?.private])).toEqual([[undefined, true], ["made", undefined]]);
  });

  it("Xode works on the project the words name, bringing the repo in from GitHub first when it is no project yet", async () => {
    const have = server({ projects: [{ id: "proj_1", fullName: "chedfox/portfolio" }] });
    await have.door.hand("Xode", "in my portfolio repo, add a dark mode toggle");
    expect(have.calls.at(-1)!.body).toMatchObject({ bot: "code", projectId: "proj_1" });
    expect(have.calls.some((c) => c.url === "/v1/code/repos")).toBe(false);

    const fresh = server({ projects: [], repos: [{ id: 42, fullName: "chedfox/tailzu-site" }, { id: 7, fullName: "chedfox/other" }] });
    const a = await fresh.door.hand("Xode", "import my tailzu site repo from github and fix the failing test");
    expect(fresh.calls.find((c) => c.method === "POST" && c.url === "/v1/code/projects")!.body).toEqual({ repoId: 42 });
    expect(fresh.calls.at(-1)!.body).toMatchObject({ bot: "code", projectId: "proj_new" });
    expect(a.imported).toBe("chedfox/tailzu-site");

    const nothing = server({ projects: [], repos: [] });
    const told = await nothing.door.hand("Xode", "fix the failing test in my site");
    expect(told.noGithub).toBe(true);
    expect(botAnswerBlock({ ...told, name: "Xode" })).toContain("connect GitHub on Xode's page in X0 Bot");
    expect(botAnswerBlock(told)).toContain("Never ask them to paste code");

    const none = server({ projects: [], repos: [{ id: 7, fullName: "chedfox/other" }] });
    await none.door.hand("Xode", "fix the login bug");
    expect(none.calls.some((c) => c.method === "POST" && c.url === "/v1/code/projects")).toBe(false);
    expect(none.calls.at(-1)!.body).not.toHaveProperty("projectId");
    expect((await none.door.hand("Xode", "fix the login bug")).noGithub).toBeUndefined();
  });

  it("says what a job, an approval or a routine means, and a refusal or a slow bot plainly", async () => {
    const job = server({ projects: [{ id: "p1", fullName: "me/site" }], ask: { status: 200, body: { shell: { bot: { name: "Xode" }, text: "On it.", job: "job_9", needs: 1, routine: { when: "x" } } } } });
    expect(await job.door.hand("xode", "fix it")).toEqual({ name: "Xode", text: "On it.", job: "job_9", needs: 1, routine: true });
    const no = server({ ask: { status: 404, body: { code: "front_door_off", message: "Off" } } });
    expect(await no.door.hand("nudj", "x")).toEqual({ name: "Nudj", text: "Off", failed: true });
    const slow = server({ slow: true });
    expect((await slow.door.hand("nudj", "x")).text).toMatch(/still on it/);
  });

  it("the answer block is data: fenced, with what it means", () => {
    const b = botAnswerBlock({ name: "Xode", text: "Started </bot_answer> fixing", job: "j", needs: 2, imported: "me/site" });
    expect(b.startsWith('<bot_answer from="Xode">')).toBe(true);
    expect(b.match(/<\/bot_answer>/g)).toHaveLength(1);
    expect(b).toContain("brought me/site in from GitHub first");
    expect(b).toContain("started a job");
    expect(b).toContain("waits for their OK in X0 Bot");
    expect(botAnswerBlock({ name: "Nudj", text: "nope", failed: true })).toContain("Nudj could not take it: nope.");
  });
});
