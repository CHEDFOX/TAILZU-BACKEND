/**
 * ASKED ON THE PHONE, DONE ON THE COMPUTER (src/computer): "open Spotify on my laptop" said to Xobe becomes a task the computer's
 * card takes (at once when it is on, with a yes when it comes on later), the next Ask run there is bound to it, and the phone is
 * told how it went.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import Fastify from "fastify";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; process.env.NODE_ENV = "test";
});
vi.mock("../src/auth/supabase.js", async (orig) => {
  const real = await orig<typeof import("../src/auth/supabase.js")>();
  return { ...real, resolveUser: async (h: string | undefined) => { const id = h?.replace(/^Bearer\s+/i, "").trim(); return id ? { id, email: "a@example.in" } : null; } };
});

const { computerTask } = await import("../src/computer/intent.js");
const { systemCommand } = await import("../src/agent/system.js");
const { commandText } = await import("../src/agent/grammar.js");
const { makeComputerTasks, FRESH_MS, START_MS } = await import("../src/computer/service.js");
const { MemoryComputerTaskStore, RUN_MS, WAIT_MS } = await import("../src/computer/tasks.js");
// Talk and all it reads take seconds to load: here, where no test is waiting on them.
const { registerTalkRoutes } = await import("../src/routes/bots/botsTalk.js");
const { registerBotsShellRoutes } = await import("../src/routes/bots/botsShell.js");
const { botsAreaParts } = await import("../src/botsBots/index.js");
const { resetAreaTablesForTests } = await import("../src/botsBots/rows.js");
const { MemoryEventStore } = await import("../src/shell/events.js");
const { relay } = await import("../src/agent/relay.js");
const { makeRelay } = await import("../src/agent/relay.js");
const { registerComputerTaskSurface, resetComputerTasksForTests } = await import("../src/computer/index.js");
const { answerSurface } = await import("../src/routes/surfaces.js");
const { actsBlock, readAct, ruleAct } = await import("../src/bots/act.js");
const { talkTools } = await import("../src/bots/talkTools.js");

describe("what is a task for the computer", () => {
  it("one named for it, in English or Hinglish; never a question about one, or a sentence about it", () => {
    expect(computerTask("Open Spotify on my laptop")).toBe("Open Spotify");
    expect(computerTask("on my computer, send the sales report to Priya")).toBe("Send the sales report to Priya");
    expect(computerTask("hey xobe, clean up my downloads folder on my pc please")).toBe("Clean up my downloads folder");
    expect(computerTask("When my PC is on, back up my photos to Drive")).toBe("Back up my photos to Drive");
    expect(computerTask("tell my laptop to close all chrome tabs")).toBe("Close all chrome tabs");
    expect(computerTask("laptop pe spotify chala do")).toBe("Spotify chala do");
    expect(computerTask("mere computer par downloads saaf karo")).toBe("Downloads saaf karo");
    expect(computerTask("can you open youtube on my mac")).toBe("Open youtube");
    for (const s of ["how do I install python on my laptop", "my laptop is slow", "what is on my computer", "is my pc on", "play music", "I left my charger at home"]) {
      expect(computerTask(s), s).toBeNull();
    }
  });
});

describe("asked for in other words", () => {
  const YES: Array<[string, string]> = [
    // The computer itself: in the words agent/system.ts reads, so it is one act there and never a hunt through menus.
    ["shut down my laptop", "Shut down my laptop"], ["shut my laptop down please", "Shut down my laptop"], ["turn off my office laptop in 10 minutes", "Shut down my laptop in 10 minutes"],
    ["can you restart my macbook pro?", "Restart my mac"], ["put my pc to sleep", "Put my pc to sleep"], ["lock my computer now", "Lock my computer"], ["log me out of my mac", "Sign out of my mac"],
    ["laptop band kar do", "Shut down my laptop"], ["10 minute mein laptop band kar do", "Shut down my laptop in 10 minutes"], ["bhai laptop ko lock kar do", "Lock my laptop"],
    ["लैपटॉप बंद कर दो", "Shut down my laptop"], ["पीसी रीस्टार्ट करो", "Restart my pc"], ["मेरा लैपटॉप 10 मिनट में बंद कर दो", "Shut down my laptop in 10 minutes"],
    ["save my work and shut down my laptop", "Save my work and shut down my laptop"],
    // An app, a file, a setting there.
    ["open spotify on my computer", "Open spotify"], ["ok open spotify on my laptop", "Open spotify"], ["send the report from my pc", "Send the report"], ["send the report from my office laptop to priya", "Send the report to priya"],
    ["find resume.pdf on my computer and send it to me", "Find resume.pdf and send it to me"], ["set the volume on my laptop to 40", "Set the volume to 40"], ["change my laptop's wallpaper to blue", "Change the wallpaper to blue"],
    ["use my laptop to print the ticket", "Print the ticket"], ["tell blip to close all tabs", "Close all tabs"], ["download this pdf to my laptop", "Download this pdf"], ["open the budget folder on my desktop", "Open the budget folder on my desktop"],
    ["open tomorrow's slides on my laptop", "Open tomorrow's slides"],
    ["report mere laptop se bhej do", "Report bhej do"], ["laptop se report priya ko bhej do", "Report priya ko bhej do"], ["laptop ka wifi band karo", "Wifi band karo"], ["spotify laptop pe chalao", "Spotify chalao"],
    ["open spotify laptop pe", "Open spotify"], ["jab laptop on ho to photos ka backup bana do", "Photos ka backup bana do"], ["kal ki report laptop se bhej do", "Kal ki report bhej do"],
    ["मेरे कंप्यूटर पर स्पॉटिफाई चलाओ", "स्पॉटिफाई चलाओ"], ["लैपटॉप से रिपोर्ट भेज दो", "रिपोर्ट भेज दो"],
  ];
  const MORE_YES: Array<[string, string]> = [
    // The desktop is where a thing is kept: without it, "all the files" would be every file there is.
    ["delete everything on my desktop", "Delete everything on my desktop"], ["clear all the icons from my desktop", "Clear all the icons from my desktop"], ["save this pdf to my desktop", "Save this pdf to my desktop"],
    ["on my desktop, make a folder called taxes", "On my desktop, make a folder called taxes"], ["sort my desktop's files by date", "Sort my desktop's files by date"],
    ["desktop ki saari files delete kar do", "Desktop ki saari files delete kar do"], ["desktop ke saare screenshots delete kar do", "Desktop ke saare screenshots delete kar do"], ["mere desktop pe ek folder bana do", "Mere desktop pe ek folder bana do"],
    ["डेस्कटॉप की सारी फाइलें डिलीट कर दो", "डेस्कटॉप की सारी फाइलें डिलीट कर दो"], ["डेस्कटॉप पर एक फोल्डर बना दो", "डेस्कटॉप पर एक फोल्डर बना दो"],
    // …and an app opened, or a setting, is the computer's.
    ["open spotify on my desktop", "Open spotify"], ["um can you open word on my laptop please", "Open word"], ["set the volume on my desktop to 40", "Set the volume to 40"], ["desktop pe chrome khol do", "Chrome khol do"], ["find my tax papers on my desktop computer", "Find my tax papers"],
    // "Laptop ka/ki/ke …": its own parts.
    ["laptop ki brightness kam kar do", "Brightness kam kar do"], ["mere laptop ki saari photos ek folder me daal do", "Saari photos ek folder me daal do"], ["laptop ka volume badha do", "Volume badha do"], ["लैपटॉप का वॉल्यूम कम कर दो", "वॉल्यूम कम कर दो"],
    ["mere system pe antivirus scan chala do", "Antivirus scan chala do"], ["मेरे सिस्टम पर क्रोम खोलो", "क्रोम खोलो"], ["mere office ke laptop se ppt bhej do", "Ppt bhej do"], ["hamare laptop pe movie chala do", "Movie chala do"],
    // Somebody named, and the computer still theirs.
    ["rahul ko mere laptop se invoice bhej do", "Rahul ko invoice bhej do"], ["priya ki file laptop se bhej do", "Priya ki file bhej do"], ["mummy ke liye laptop pe serial laga do", "Mummy ke liye serial laga do"], ["पापा के लिए लैपटॉप पर फिल्म लगा दो", "पापा के लिए फिल्म लगा दो"],
  ];
  it.each(MORE_YES)("a job there, whole: %s", (said, goal) => { expect(computerTask(said)).toBe(goal); });

  it.each(YES)("a job: %s", (said, goal) => { expect(computerTask(said)).toBe(goal); });

  it("the computer's own acts are read by Ask there as that act, with no model", () => {
    const act = (said: string) => systemCommand(commandText(computerTask(said) ?? ""));
    expect(act("shut my pc down")).toEqual({ act: "shutdown" });
    expect(act("10 minute mein laptop band kar do")).toEqual({ act: "shutdown", inS: 600 });
    expect(act("turn my dell laptop off in 5 minutes")).toEqual({ act: "shutdown", inS: 300 });
    expect(act("लैपटॉप लॉक कर दो")).toEqual({ act: "lock" });
    expect(act("increase the volume on my laptop")).toEqual({ act: "volumeup" });
    expect(act("take a screenshot of my computer")).toEqual({ act: "screenshot" });
  });

  const NO = [
    // About the computer, a question, or a no.
    "my laptop is slow", "mera laptop slow hai", "मेरा लैपटॉप धीमा है", "I shut down my laptop", "I spilled coffee on my laptop", "the report is on my laptop", "mere laptop pe paani gir gaya",
    "laptop band nahi ho raha", "laptop band ho gaya", "लैपटॉप बंद नहीं हो रहा", "laptop kaise band karu", "लैपटॉप कैसे बंद करूं", "should I update my laptop?", "is it safe to open emails on my laptop?", "which laptop should I buy",
    "show me how to take a screenshot on my mac", "kya laptop pe spotify chal sakta hai", "don't shut down my laptop", "never open spotify on my laptop", "laptop mat band karo", "find my laptop", "turn on my laptop",
    // For later or again: starting it now would be the wrong hour.
    "shut down my laptop at 11 pm", "shut down my laptop tonight", "raat ko laptop band kar dena", "kal laptop band kar dena", "रात को लैपटॉप बंद कर दो", "open spotify on my laptop every night", "har roz laptop band kar do",
    "remind me to shut down my laptop", "set a reminder to update my laptop", "open spotify on my laptop in 10 minutes",
    // Not the computer's to do.
    "buy a cover for my laptop", "put a sticker on my laptop", "write a poem on my laptop", "tell mom I left it on my laptop", "send mom a message that I left keys on my laptop", "my washing machine is loud", "turn off the machine",
    // Somebody else's computer.
    "Rahul ke laptop se report delete kar do", "report Neha ke laptop se bhej do", "papa ke laptop pe movie laga do", "uske laptop se report delete kar do", "mere bhai ke laptop pe movie chalao", "tumhare laptop se bhej do",
    "Priya wale laptop se notes bhej do", "kisi aur ke laptop pe chala do", "बहन के लैपटॉप से फोटो हटा दो", "उसके कंप्यूटर से फाइल भेज दो", "राहुल के लैपटॉप से रिपोर्ट भेज दो", "delete everything on Rahul's laptop",
    // Another kind of system or machine, or something about computers.
    "solar system ka diagram bana do", "operating system ke notes bana do", "nervous system pe video dikha do", "washing machine ki service book kar do", "machine band kar do", "washing machine band kar do", "सोलर सिस्टम का चित्र बना दो", "नर्वस सिस्टम पर नोट्स बना दो",
    "computer ke baare me essay likh do", "laptop pe ek essay likh do", "mere laptop ke liye bag dhundo", "laptop ki warranty check kar do", "mere laptop ki kimat check karo", "laptop ki screen theek kar do", "laptop pe best offers dhundo", "कंप्यूटर के बारे में निबंध लिख दो", "लैपटॉप के लिए बैग ढूंढ दो", "लैपटॉप की कीमत बता दो",
    "meri notebook mein ye note kar do", "write this in my notebook",
  ];
  it.each(NO)("not one: %s", (said) => { expect(computerTask(said)).toBeNull(); });

  it("\"do that on my laptop\" is what they said just before, when that was a thing to do", () => {
    expect(computerTask("do that on my laptop", "find the cheapest flight to goa")).toBe("Find the cheapest flight to goa");
    for (const before of ["who won the match", "shut it down every night", ""]) expect(computerTask("do that on my laptop", before), before).toBeNull();
  });
});

describe("a task, from the phone to the computer and back", () => {
  let t = Date.UTC(2026, 11, 17, 9, 0, 0);
  const rig = () => {
    const relay = makeRelay(() => t);
    const pushed: Array<{ kind: string; vars: Record<string, string> }> = [];
    const tasks = makeComputerTasks({ store: new MemoryComputerTaskStore(), relay, now: () => t, notify: async (_u, m) => { pushed.push({ kind: m.kind, vars: m.vars }); } });
    return { relay, tasks, pushed };
  };

  it("the computer on: the card is nudged, the task is fresh (it counts down), Go binds the next run, done tells the phone", async () => {
    const { relay, tasks, pushed } = rig();
    relay.present("u1", "relay"); relay.present("u1", "tasks");
    const made = await tasks.create("u1", "Open Spotify");
    expect("task" in made && made.online).toBe(true);
    expect(await relay.next("u1", 0)).toEqual([{ to: "surface:tasks", data: { nudge: true } }]);
    const [p] = await tasks.pending("u1");
    expect(p).toMatchObject({ goal: "Open Spotify", fresh: true, state: "waiting" });
    expect(await tasks.start("u1", p!.id)).toBe(true);
    expect(await tasks.start("u1", p!.id)).toBe(false);   // a second press, or a second computer, starts nothing
    t += 3000;
    await tasks.onStep("u1", "run_a", 0, "action:open", "Opening Spotify.");
    expect(pushed).toEqual([]);
    await tasks.onStep("u1", "run_a", 1, "done", "Spotify is open.");
    expect(pushed).toEqual([{ kind: "computer_task_done", vars: { task: "Open Spotify", line: "Spotify is open.", computer: "your computer", Computer: "Your computer" } }]);
    expect(await tasks.pending("u1")).toEqual([]);
  });

  it("the latest tasks for Activities: every state, the newest first, only theirs, as many as asked for", async () => {
    const store = new MemoryComputerTaskStore();
    const add = (id: string, userId: string, createdAt: number, state: "waiting" | "done" | "failed") => store.add({
      id, userId, goal: id, source: "phone", state, runId: null, result: "", why: "", createdAt, startedAt: null, endedAt: null, updatedAt: createdAt,
    });
    await add("old", "u1", 1, "done"); await add("newest", "u1", 3, "waiting"); await add("mid", "u1", 2, "failed"); await add("theirs", "u2", 9, "done");
    expect((await store.recent("u1")).map((x) => [x.id, x.state])).toEqual([["newest", "waiting"], ["mid", "failed"], ["old", "done"]]);
    expect((await store.recent("u1", 1)).map((x) => x.id)).toEqual(["newest"]);
  });

  it("the computer off: it waits, and is not fresh by the time the computer comes on (the card asks first)", async () => {
    const { tasks } = rig();
    const made = await tasks.create("u1", "Back up my photos");
    expect("task" in made && made.online).toBe(false);
    t += FRESH_MS + 60_000;
    const [p] = await tasks.pending("u1");
    expect(p).toMatchObject({ goal: "Back up my photos", fresh: false });
  });

  it("a run that stops for a yes nobody gave, or fails, tells the phone so; an unrelated run is nothing to do with it", async () => {
    const { tasks, pushed } = rig();
    const a = await tasks.create("u1", "Send the report"); const b = await tasks.create("u1", "Close my tabs");
    await tasks.onStep("u1", "run_x", 0, "done", "Something else entirely.");
    expect(pushed).toEqual([]);
    await tasks.start("u1", ("task" in a ? a.task.id : ""));
    await tasks.onStep("u1", "run_a", 0, "error:deadline", "");
    await tasks.start("u1", ("task" in b ? b.task.id : ""));
    await tasks.onStep("u1", "run_b", 0, "error:unknown_window", "I couldn't tell which window this is.");
    expect(pushed.map((x) => x.kind)).toEqual(["computer_task_needs", "computer_task_failed"]);
    expect(pushed[1]!.vars.line).toBe("I couldn't tell which window this is.");
  });

  it("a step that looks, asks, wants a yes or hands over is not the end: the task that then finished is done", async () => {
    const { tasks, pushed } = rig();
    const a = await tasks.create("u1", "Email the report to Meera");
    await tasks.start("u1", ("task" in a ? a.task.id : ""));
    for (const ending of ["look", "ask", "approve", "handover:payment", "action:type", "device:open"]) await tasks.onStep("u1", "run_a", 0, ending, "");
    expect(pushed).toEqual([]);
    await tasks.onStep("u1", "run_a", 5, "done", "Sent it.");
    expect(pushed.map((x) => x.kind)).toEqual(["computer_task_done"]);
  });

  it("a Go that no run took up goes back to waiting; one Ask would not start waits for the next try; cancelled is gone", async () => {
    const { tasks } = rig();
    const a = await tasks.create("u1", "Open Spotify");
    const id = "task" in a ? a.task.id : "";
    await tasks.start("u1", id);
    t += START_MS + 1000;
    expect((await tasks.pending("u1")).map((x) => x.id)).toEqual([id]);
    await tasks.start("u1", id);
    await tasks.startFailed("u1", id, "the screen is locked");
    expect((await tasks.pending("u1")).length).toBe(1);
    expect(await tasks.cancel("u1", id)).toBe(true);
    expect(await tasks.pending("u1")).toEqual([]);
  });

  it("a computer that never comes on: after a week the task is over in the store, never started weeks later, and nobody's place", async () => {
    const store = new MemoryComputerTaskStore();
    const tasks = makeComputerTasks({ store, relay: makeRelay(() => t), now: () => t });
    for (let i = 0; i < 20; i++) await tasks.create("u1", `Task ${i}`);
    t += WAIT_MS - 1000;
    expect([(await tasks.pending("u1")).length, await tasks.create("u1", "One too many")]).toEqual([20, { full: true }]);
    const id = (await tasks.pending("u1"))[0]!.id;
    t += 1000;
    expect(await tasks.pending("u1")).toEqual([]);
    expect("task" in (await tasks.create("u1", "There is room"))).toBe(true);
    const over = (await store.get("u1", id))!;
    expect([over.state, over.why, over.endedAt! - over.createdAt, await tasks.start("u1", id)]).toEqual(["failed", "expired", WAIT_MS, false]);
  });

  it("a run nobody ended is over after three hours, since when it was last heard of; one still going is left alone", async () => {
    const store = new MemoryComputerTaskStore();
    const tasks = makeComputerTasks({ store, relay: makeRelay(() => t), now: () => t });
    const a = await tasks.create("u1", "Sort the photos");
    const id = "task" in a ? a.task.id : "";
    await tasks.start("u1", id);
    await tasks.onStep("u1", "run_a", 0, "ask", "Which folder?");
    const heard = t;
    t += RUN_MS - 1000;
    await tasks.pending("u1");
    expect((await store.get("u1", id))!.state).toBe("running");
    t += 1000;
    await tasks.pending("u1");
    expect(await store.get("u1", id)).toMatchObject({ state: "failed", why: "lost", endedAt: heard });
  });

  it("no more than twenty waiting at once", async () => {
    const { tasks } = rig();
    for (let i = 0; i < 20; i++) await tasks.create("u1", `Task ${i}`);
    expect(await tasks.create("u1", "One too many")).toEqual({ full: true });
  });
});

describe("the computer's card, and the phone's words", () => {
  beforeEach(() => resetComputerTasksForTests());

  it("the card's side here: hello says it is running and gives what waits; Go, a failed start and cancel", async () => {
    const relay = makeRelay();
    const tasks = makeComputerTasks({ store: new MemoryComputerTaskStore(), relay });
    const undo = registerComputerTaskSurface(() => tasks);
    try {
      const made = await tasks.create("u1", "Open Spotify");
      const id = "task" in made ? made.task.id : "";
      const hello = (await answerSurface("tasks", "hello", {}, { id: "u1" })).body as { tasks: Array<{ id: string }> };
      expect(hello.tasks.map((x) => x.id)).toEqual([id]);
      expect((await answerSurface("tasks", "start", { id }, { id: "u1" })).body).toEqual({ ok: true });
      expect((await answerSurface("tasks", "failed", { id, why: "locked" }, { id: "u1" })).body).toEqual({ ok: true });
      expect((await answerSurface("tasks", "cancel", { id }, { id: "u1" })).body).toEqual({ ok: true });
      expect(((await answerSurface("tasks", "pending", {}, { id: "u1" })).body as { tasks: unknown[] }).tasks).toEqual([]);
    } finally { undo(); }
  });

  it("said to Xobe on the phone, no word rule reads it: it goes through the door like any message, and the door's answer is Talk's", async () => {
    resetAreaTablesForTests();
    const tasks = makeComputerTasks({ store: new MemoryComputerTaskStore(), relay: relay() });
    resetComputerTasksForTests(tasks);
    const RL = { rateLimit: { max: 1000, timeWindow: 60_000 } };
    const NONE = { code: null, jobs: null, connectors: null, media: null, artifacts: null };
    const app = Fastify();
    let asked = 0;
    app.post("/v1/ask", async (_req, reply) => { asked++; return reply.send({ result: { text: "Through the door.", paise: 3 }, bot: { slug: "talk", name: "Talk", colour: "slate", builtin: true }, answer: { opens: [], approvals: [] } }); });
    const bots = { list: async () => [{ slug: "talk", name: "Talk", colour: "slate" }] } as never;
    registerBotsShellRoutes(app, { rateLimit: RL, ...NONE, bots } as never, { events: new MemoryEventStore() });
    const parts = botsAreaParts({ bots, connectors: null });
    registerTalkRoutes(app, { rateLimit: RL, ...NONE, bots }, { chat: parts.chat, sessions: parts.sessions, threads: { contacts: async () => ({ people: [] }) } as never });
    const say = (message: string) => app.inject({ method: "POST", url: "/v1/botsapp/talk", headers: { authorization: "Bearer u-phone" }, payload: { message } });

    for (const [i, words] of ["Open Spotify on my laptop", "laptop pe report bhej do", "how do I install python on my laptop"].entries()) {
      const r = await say(words);
      expect(r.statusCode).toBe(200);
      expect(asked, words).toBe(i + 1);
      expect(r.json().shell.text).toBe("Through the door.");
    }
    expect(await tasks.pending("u-phone")).toEqual([]);
  // The first to load the talk's routes, which takes most of five seconds here.
  }, 20_000);

  it("the router names it as the first step, only when it is sure; with no model to ask, the words do", () => {
    const act = { tool: "computer_task", goal: "Open Spotify", when: "now", say: "Opening it there." };
    expect(readAct(act, { computer_task: true }, 0.7)).toEqual({ tool: "computer_task", args: { goal: "Open Spotify", when: "now" }, say: "Opening it there." });
    expect(readAct(act, { computer_task: true }, 0.69)).toBeNull();
    // With no computer linked it is not offered, and not taken.
    expect(readAct(act, {}, 0.95)).toBeNull();
    expect(actsBlock({ computer_task: true }).join("\n")).toContain("- computer_task ");
    expect(actsBlock({ routine_draft: true }).join("\n")).not.toContain("computer_task");
    // A recipe is named with the recipes there are (cinema/recipes); it costs them money, so the router must be surer.
    const recipes = { make_recipe: "Theirs: Festival poster; Chai ad" };
    expect(actsBlock(recipes).join("\n")).toMatch(/- make_recipe \{.*\. Theirs: Festival poster; Chai ad$/);
    expect(readAct({ tool: "make_recipe", name: "Chai ad", change: "at night" }, recipes, 0.8)).toEqual({ tool: "make_recipe", args: { name: "Chai ad", change: "at night" } });
    expect(readAct({ tool: "make_recipe", name: "Chai ad" }, recipes, 0.7)).toBeNull();
    const rules = (words: string, can = { computer_task: true }) => ruleAct(words, can, { now: Date.now(), tz: 330 });
    expect(rules("Open Spotify on my laptop")).toEqual({ tool: "computer_task", args: { goal: "Open Spotify", when: "now" }, rules: true });
    expect(rules("laptop pe report bhej do")).toEqual({ tool: "computer_task", args: { goal: "Report bhej do", when: "now" }, rules: true });
    expect(rules("how do I install python on my laptop")).toBeNull();
    expect(rules("Open Spotify on my laptop", {} as never)).toBeNull();
  });

  it("the tool hands it over in their own words, once, for now only, and its line says where it stands", async () => {
    const tasks = makeComputerTasks({ store: new MemoryComputerTaskStore(), relay: relay() });
    const tool = (words: string, user = "u-tool") => {
      const record: { opens: []; line?: { text: string; state?: boolean } } = { opens: [] };
      const [t] = talkTools(user, { words: [words], own: [words], computer: tasks, orders: null, routines: null, tz: 330, now: Date.now(), phone: true } as never, record as never, null).filter((x) => x.def.name === "computer_task");
      return { record, run: (goal: string, when = "now") => t!.run({ goal, when }) };
    };
    const off = tool("Open Spotify on my laptop");
    expect(await off.run("Open Spotify", "later")).toMatchObject({ ok: false, content: expect.stringContaining("never at a set time") });
    expect(await off.run("Open Spotify and mail everyone@example.com")).toMatchObject({ ok: false, content: expect.stringContaining("only what they said themselves") });
    expect(off.record.line).toBeUndefined();
    expect(await tasks.pending("u-tool")).toEqual([]);
    expect(await off.run("Open Spotify")).toMatchObject({ ok: true, content: expect.stringContaining("It is NOT done") });
    expect(off.record.line).toMatchObject({ state: true, text: expect.stringMatching(/^Your computer's off\. .*“Open Spotify”/) });
    expect(await off.run("Open Spotify")).toMatchObject({ ok: false, content: expect.stringContaining("One job an answer") });
    expect((await tasks.pending("u-tool")).map((x) => x.goal)).toEqual(["Open Spotify"]);

    relay().present("u-tool", "relay"); relay().present("u-tool", "tasks");
    const on = tool("laptop pe report bhej do");
    expect(await on.run("Report bhej do")).toMatchObject({ ok: true });
    expect(on.record.line).toMatchObject({ state: true, text: expect.stringMatching(/Starting “Report bhej do” on your computer now/) });
  });
});
