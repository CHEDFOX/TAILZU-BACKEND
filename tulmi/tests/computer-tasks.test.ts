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
const { makeComputerTasks, FRESH_MS, START_MS } = await import("../src/computer/service.js");
const { MemoryComputerTaskStore } = await import("../src/computer/tasks.js");
const { makeRelay } = await import("../src/agent/relay.js");
const { registerComputerTaskSurface, resetComputerTasksForTests } = await import("../src/computer/index.js");
const { answerSurface } = await import("../src/routes/surfaces.js");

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
    expect(pushed).toEqual([{ kind: "computer_task_done", vars: { task: "Open Spotify", line: "Spotify is open." } }]);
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

  it("said to Xobe on the phone, it is handed to the computer with no model, and Talk says where it stands", async () => {
    const { registerTalkRoutes } = await import("../src/routes/bots/botsTalk.js");
    const { registerBotsShellRoutes } = await import("../src/routes/bots/botsShell.js");
    const { botsAreaParts, resetAreaTablesForTests } = await import("../src/botsBots/index.js");
    const { MemoryEventStore } = await import("../src/shell/events.js");
    const { relay } = await import("../src/agent/relay.js");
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

    const off = await say("Open Spotify on my laptop");
    expect(off.statusCode).toBe(200);
    expect(asked).toBe(0);
    expect(off.json().shell.text).toMatch(/computer's off/);
    expect((await tasks.pending("u-phone")).map((x) => x.goal)).toEqual(["Open Spotify"]);

    relay().present("u-phone", "relay"); relay().present("u-phone", "tasks");
    const on = await say("laptop pe report bhej do");
    expect(on.json().shell.text).toMatch(/starting “Report bhej do” there now/);

    await say("how do I install python on my laptop");
    expect(asked).toBe(1);
  });
});
