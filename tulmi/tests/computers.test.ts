/**
 * SEVERAL COMPUTERS, ONE ACCOUNT (src/computer/computers.ts): a job from the phone runs on the one it is for. Which that is comes from what they
 * said; when that does not say, X0 asks with a button for each, and one press starts it there. Two computers here, each with a sign-in of its own.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Fastify from "fastify";

vi.hoisted(() => { process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; process.env.NODE_ENV = "test"; });
vi.mock("../src/auth/supabase.js", async (orig) => {
  const real = await orig<typeof import("../src/auth/supabase.js")>();
  return { ...real, resolveUser: async (h: string | undefined) => { const id = h?.replace(/^Bearer\s+/i, "").trim(); return id ? { id } : null; } };
});

const { signInOf } = await import("../src/auth/signIn.js");
const { makeRelay, relayDivert, surfaceCaps, computerOf } = await import("../src/agent/relay.js");
const { makeComputers, MemoryComputerStore, KEPT_MS } = await import("../src/computer/computers.js");
const { makeComputerTasks } = await import("../src/computer/service.js");
const { MemoryComputerTaskStore, NOT_CHOSEN, WHICH_MS } = await import("../src/computer/tasks.js");
const { actsBlock, WHICH_COMPUTER } = await import("../src/bots/act.js");
const { talkTools } = await import("../src/bots/talkTools.js");
const { computerCard } = await import("../src/experience/bots/screens/bots/computerCard.js");
const { registerComputerTaskSurface, resetComputersForTests, resetComputerTasksForTests } = await import("../src/computer/index.js");
const { registerComputerTaskRoutes } = await import("../src/routes/bots/computerTasks.js");
const { answerSurface } = await import("../src/routes/surfaces.js");

const U = "u1";
const HOME = "11111111-1111-4111-8111-111111111111", OFFICE = "22222222-2222-4222-8222-222222222222", THIRD = "33333333-3333-4333-8333-333333333333";
let t = Date.UTC(2026, 11, 30, 9, 0, 0);
const MIN = 60_000;
/** A session's token, as Supabase makes them: only its middle is read here. */
const token = (session: string, at = t): string => `h.${Buffer.from(JSON.stringify({ session_id: session, amr: [{ method: "otp", timestamp: at / 1000 }] })).toString("base64url")}.s`;

function rig() {
  const relay = makeRelay(() => t), store = new MemoryComputerStore(), kept = new MemoryComputerTaskStore();
  const computers = makeComputers({ store, relay, now: () => t, moved: (u, from, to) => tasks.moved(u, from, to) });
  const said: string[] = [], pushed: Array<Record<string, string>> = [];
  const tasks = makeComputerTasks({ store: kept, relay, computers, now: () => t, say: async (_u, s) => { said.push(s); }, notify: async (_u, m) => { pushed.push(m.vars); } });
  /** This computer is on, and says what it is. */
  const on = async (id: string, name = "", os = "windows", machine = ""): Promise<void> => {
    relay.present(U, "relay", id); relay.present(U, "tasks", id);
    await computers.seen(U, { id, at: t }, { name, os, machine });
  };
  return { relay, store, kept, computers, tasks, said, pushed, on };
}

describe("which computer a request is from", () => {
  it("is the sign-in its token names, the same for as long as it stays signed in; a token that names none is no computer", () => {
    expect(signInOf(token(HOME, 5000))).toEqual({ id: HOME, at: 5000 });
    expect(computerOf({ id: U, token: token(OFFICE) } as object)).toBe(OFFICE);
    for (const bad of [undefined, "", "xdt_abc", "a.b.c", `h.${Buffer.from('{"session_id":"nope"}').toString("base64url")}.s`]) expect(signInOf(bad), String(bad)).toBeNull();
  });

  it("each has a box of its own: a message for one is never taken by the other, and one for all reaches both", async () => {
    const { relay } = rig();
    relay.present(U, "relay", HOME); relay.present(U, "relay", OFFICE);
    relay.send(U, "guide", { a: 1 }, OFFICE);
    expect(await relay.next(U, 0, HOME)).toEqual([]);
    expect(await relay.next(U, 0, OFFICE)).toEqual([{ to: "guide", data: { a: 1 } }]);
    expect(relay.send(U, "guide", { b: 2 })).toBe(true);
    expect([(await relay.next(U, 0, HOME)).length, (await relay.next(U, 0, OFFICE)).length]).toEqual([1, 1]);
    // Ask, running on one of them, draws and speaks there, and is told only what that one can do.
    relay.present(U, "board", OFFICE);
    expect([surfaceCaps(relay, U, HOME).includes("UiBoard"), surfaceCaps(relay, U, OFFICE).includes("UiBoard")]).toEqual([false, true]);
    relayDivert(relay, U, new Set(), OFFICE)({ t: "ui", act: "board", data: { x: 1 } } as never);
    expect([await relay.next(U, 0, HOME), (await relay.next(U, 0, OFFICE)).length]).toEqual([[], 1]);
    relay.remember(U, "Hi.", "[warm] Hi.", OFFICE);
    expect([relay.spokenFor(U, "Hi.", HOME), relay.spokenFor(U, "Hi.", OFFICE)]).toEqual(["Hi.", "[warm] Hi."]);
  });

  it("a minute without asking for work and it is off, whatever its pages said last", () => {
    const { relay } = rig();
    relay.present(U, "relay", HOME); relay.present(U, "tasks", HOME);
    expect(relay.on(U, HOME)).toBe(true);
    t += MIN;
    expect(relay.on(U, HOME)).toBe(false);
  });
});

describe("the computers that are theirs", () => {
  it("by the names they say, else by what they run, told apart by a number that stays; the ones that are on first", async () => {
    const { computers, on } = rig();
    await on(HOME); t += 1; await on(OFFICE); t += 1; await on(THIRD, "Aanya's MacBook", "mac");
    expect((await computers.list(U)).map((c) => c.name).sort()).toEqual(["Aanya's MacBook", "Windows PC", "Windows PC 2"]);
    t += 5 * MIN; await on(OFFICE);
    expect((await computers.list(U)).map((c) => [c.name, c.on])[0]).toEqual(["Windows PC 2", true]);
    // It says its name once it can, and keeps it while it says nothing.
    await on(HOME, "Home PC"); await computers.seen(U, { id: HOME, at: t }, {});
    expect((await computers.list(U)).map((c) => c.name)).toContain("Home PC");
    expect(await computers.list("u2")).toEqual([]);
  });

  it("one that never said a name has the one its phone sign-in gave; asked once", async () => {
    const { relay, store } = rig();
    const linked = vi.fn(async () => ({ name: "Studio", os: "mac" as const }));
    const computers = makeComputers({ store, relay, linked, now: () => t });
    await computers.seen(U, { id: HOME, at: t - 5000 });
    t += 20 * MIN; await computers.seen(U, { id: HOME, at: t - 5000 });
    expect([(await computers.list(U))[0]!.name, linked.mock.calls.length]).toEqual(["Studio", 1]);
  });

  it("one they signed out of is gone from the list, and one not used for a month, until it is on again", async () => {
    const { computers, store, on } = rig();
    await on(HOME, "Home PC"); await on(OFFICE, "Office PC");
    t += 10 * MIN; store.out.add(OFFICE);
    expect((await computers.list(U)).map((c) => c.name)).toEqual(["Home PC"]);
    t += KEPT_MS;
    expect(await computers.list(U)).toEqual([]);
    await on(HOME);
    expect((await computers.list(U)).map((c) => c.name)).toEqual(["Home PC"]);
  });
});

describe("one computer is never two", () => {
  const MARK = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", OTHER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  it("signed in again, by itself or by them: the same one, by its mark, with its name, its number and what waited for it", async () => {
    const { computers, tasks, on } = rig();
    await on(HOME, "", "windows", MARK); t += 1000; await on(OFFICE, "", "windows", OTHER);
    await tasks.create(U, "Send the report", "phone", false, "Windows PC");
    t += 60 * MIN;
    await on(THIRD, "", "windows", MARK);
    expect((await computers.list(U)).map((c) => [c.id, c.name]).sort()).toEqual([[OFFICE, "Windows PC 2"], [THIRD, "Windows PC"]]);
    expect([await tasks.pending(U, OFFICE), (await tasks.pending(U, THIRD)).map((x) => x.goal)]).toEqual([[], ["Send the report"]]);
  });

  it("its mark lost: the same name on the same system, not used since, is it; two that are both used are two", async () => {
    const { computers, on } = rig();
    await on(HOME, "DESKTOP-4K2AB1", "windows", MARK); t += 60 * MIN;
    await on(THIRD, "DESKTOP-4K2AB1", "windows", OTHER);
    expect((await computers.list(U)).map((c) => [c.id, c.name])).toEqual([[THIRD, "DESKTOP-4K2AB1"]]);
    const two = rig();
    await two.on(HOME, "MacBook Air", "mac", MARK); await two.computers.seen(U, { id: OFFICE, at: t - 60 * MIN }, { name: "MacBook Air", os: "mac", machine: OTHER });
    expect((await two.computers.list(U)).map((c) => c.name).sort()).toEqual(["MacBook Air", "MacBook Air 2"]);
  });

  it("signed out there: gone at once, so nothing is asked; the others that are on say again that they are theirs, and one that is off stays", async () => {
    const { computers, tasks, relay, on } = rig();
    await on(THIRD, "Old laptop", "windows"); t += 5 * MIN;
    await on(HOME, "Home PC", "windows"); await on(OFFICE, "Aanya's Mac", "mac");
    await computers.left(U, "windows");
    expect((await computers.list(U)).map((c) => c.name)).toEqual(["Aanya's Mac", "Old laptop"]);
    await computers.left(U, "");
    expect((await computers.list(U)).map((c) => c.name)).toEqual(["Old laptop"]);
    await on(OFFICE, "Aanya's Mac", "mac");
    expect((await computers.list(U)).map((c) => c.name)).toEqual(["Aanya's Mac", "Old laptop"]);
    expect("which" in (await tasks.create(U, "Open Spotify"))).toBe(true);
    expect(relay.on(U, OFFICE)).toBe(true);
  });
});

describe("a job from the phone, with two computers signed in", () => {
  it("named: it goes there and nowhere else, is done there alone, and its words say where", async () => {
    const { tasks, relay, on, said, pushed } = rig();
    await on(HOME, "Home PC"); await on(OFFICE, "Office PC");
    const made = await tasks.create(U, "Open Spotify", "phone", false, "office pc");
    expect(made).toMatchObject({ online: true, where: "Office PC", task: { state: "waiting", computer: OFFICE } });
    const id = (made as { task: { id: string } }).task.id;
    expect([(await relay.next(U, 0, HOME)).length, (await relay.next(U, 0, OFFICE)).length]).toEqual([0, 1]);
    expect([(await tasks.pending(U, HOME)).length, (await tasks.pending(U, OFFICE)).length]).toEqual([0, 1]);
    expect([await tasks.start(U, id, true, HOME), await tasks.start(U, id, true, OFFICE)]).toEqual([false, true]);
    // Somebody asks Ask something of their own on the other one meanwhile: that run is neither quiet nor this job's.
    expect([tasks.quiet(U, "run_home", 0, HOME), tasks.quiet(U, "run_office", 0, OFFICE)]).toEqual([false, true]);
    await tasks.onStep(U, "run_home", 0, "done", "It is Tuesday.", HOME);
    expect(said).toEqual([]);
    await tasks.onStep(U, "run_office", 0, "done", "", OFFICE);
    expect([said, pushed.map((p) => p.computer)]).toEqual([["Done: “Open Spotify”."], ["Office PC"]]);
  });

  it("not said: nothing starts, it asks; one press starts it there at once, and a second does nothing", async () => {
    const { tasks, relay, on } = rig();
    await on(HOME, "Home PC"); await on(OFFICE, "Office PC");
    const made = await tasks.create(U, "Open Spotify");
    expect("which" in made && made.which.map((c) => c.name).sort()).toEqual(["Home PC", "Office PC"]);
    const id = (made as { task: { id: string } }).task.id;
    expect([await tasks.pending(U, HOME), await tasks.pending(U, OFFICE), await relay.next(U, 0, HOME)]).toEqual([[], [], []]);
    expect((await tasks.cards(U, [id]))[id]).toMatchObject({ state: "which", choices: [{ on: true }, { on: true }] });
    // Thought about for longer than a job stays fresh: it was asked of that computer just now.
    t += 5 * MIN; await on(HOME); await on(OFFICE);
    expect(await tasks.choose(U, id, HOME)).toEqual({ online: true, where: "Home PC" });
    expect(await tasks.pending(U, HOME)).toMatchObject([{ id, fresh: true }]);
    expect([(await relay.next(U, 0, HOME)).length, (await relay.next(U, 0, OFFICE)).length]).toEqual([1, 0]);
    expect(await tasks.choose(U, id, OFFICE)).toBeNull();
    expect((await tasks.cards(U, [id]))[id]).toEqual({ id, state: "waiting", where: "Home PC", choices: [] });
  });

  it("a computer that is not theirs is never picked, nor one asked for by a stranger", async () => {
    const { tasks, on } = rig();
    await on(HOME, "Home PC"); await on(OFFICE, "Office PC");
    const id = ((await tasks.create(U, "Open Spotify")) as { task: { id: string } }).task.id;
    expect([await tasks.choose(U, id, THIRD), await tasks.choose("u2", id, HOME)]).toEqual([null, null]);
    expect("which" in (await tasks.create(U, "Open Spotify", "phone", false, "Somebody's laptop"))).toBe(true);
  });

  it("answered in words, or never: the one that waited is let go, and nothing is said of it", async () => {
    const { tasks, kept, on, said } = rig();
    await on(HOME, "Home PC"); await on(OFFICE, "Office PC");
    const one = ((await tasks.create(U, "Open Spotify")) as { task: { id: string } }).task.id;
    await tasks.create(U, "Open Spotify", "phone", false, "Home PC");
    expect(await kept.get(U, one)).toMatchObject({ state: "cancelled", why: NOT_CHOSEN });
    const two = ((await tasks.create(U, "Open Mail")) as { task: { id: string } }).task.id;
    t += WHICH_MS;
    expect((await tasks.cards(U, [two]))[two]!.state).toBe("cancelled");
    expect(said).toEqual([]);
  });

  it("for one that is off: it is kept for that one, and the one that is on is not shown it", async () => {
    const { tasks, on } = rig();
    await on(OFFICE, "Office PC"); t += 5 * MIN; await on(HOME, "Home PC");
    expect(await tasks.create(U, "Send the report", "phone", false, "Office PC")).toMatchObject({ online: false, where: "Office PC" });
    expect(await tasks.pending(U, HOME)).toEqual([]);
    t += 60 * MIN; await on(OFFICE);
    expect(await tasks.pending(U, OFFICE)).toMatchObject([{ goal: "Send the report", fresh: false }]);
  });

  it("for one they signed out of since: it is not lost, and wherever it turns up it asks first", async () => {
    const { tasks, store, on } = rig();
    await on(OFFICE, "Office PC"); t += 5 * MIN; await on(HOME, "Home PC");
    await tasks.create(U, "Send the report", "phone", false, "Office PC");
    store.out.add(OFFICE); t += 6 * MIN; await on(HOME);
    expect(await tasks.pending(U, HOME)).toMatchObject([{ goal: "Send the report", fresh: false }]);
  });

  it("with one computer nothing is asked, and it is \"your computer\"; before any has said so, whichever comes first", async () => {
    const { tasks, on } = rig();
    expect(await tasks.create(U, "Open Spotify")).toMatchObject({ online: false, where: "your computer" });
    await on(HOME, "DESKTOP-4K2AB1");
    expect(await tasks.create(U, "Open Mail")).toMatchObject({ online: true, where: "your computer", task: { computer: HOME } });
    expect((await tasks.pending(U, HOME)).map((x) => x.goal)).toEqual(["Open Spotify", "Open Mail"]);
    expect(await tasks.about(U)).toBeNull();
  });
});

describe("what the model is told, and what they see", () => {
  it("only their names and where the last job went, and only with several: no more than says which", async () => {
    const { tasks, on } = rig();
    await on(HOME, "Home PC"); t += 1; await on(OFFICE, "Office PC");
    const about = (await tasks.about(U))!;
    expect(about.names.sort()).toEqual(["Home PC", "Office PC"]);
    expect(about.note).toMatch(/^Theirs: [^.]+$/);
    await tasks.create(U, "Open Spotify", "phone", false, "Home PC");
    expect((await tasks.about(U))!.note).toMatch(/\. The last job went to Home PC$/);
    t += 61 * MIN;
    expect((await tasks.about(U))!.note).not.toContain("last job");
    const plain = actsBlock({ computer_task: true }).join("\n"), many = actsBlock({ computer_task: `${WHICH_COMPUTER} ${about.note}` }).join("\n");
    expect(plain).not.toContain('"computer"');
    expect(many.length - plain.length).toBeLessThan(150);
  });

  it("the bot's tool: a field with their names, a question with a card when it is not said, the computer's name when it is", async () => {
    const { tasks, on } = rig();
    await on(HOME, "Home PC"); t += 1; await on(OFFICE, "Office PC");
    const tool = async (words: string) => {
      const record: { opens: []; line?: { text: string }; computer?: string } = { opens: [] };
      const c = { words: [words], own: [words], computer: { create: tasks.create, about: await tasks.about(U) }, orders: null, routines: null, tz: 330, now: t, phone: true };
      const [x] = talkTools(U, c as never, record as never, null).filter((y) => y.def.name === "computer_task");
      return { record, def: x!.def, run: x!.run };
    };
    const a = await tool("open spotify on my pc");
    expect((a.def.parameters as { properties: { computer: { enum: string[] } } }).properties.computer.enum.sort()).toEqual(["Home PC", "Office PC"]);
    expect(await a.run({ goal: "open spotify", when: "now" })).toMatchObject({ ok: true, content: expect.stringContaining("Nothing has started") });
    expect([a.record.line!.text, a.record.computer]).toEqual([expect.stringMatching(/^Which computer should do it: \w+ PC or \w+ PC\?$/), expect.any(String)]);
    const b = await tool("open spotify on my office pc");
    await b.run({ goal: "open spotify", when: "now", computer: "Office PC" });
    expect([b.record.line!.text, b.record.computer]).toEqual(["On it. Starting “open spotify” on Office PC now.", undefined]);
  });

  it("the card: a row to press for each, then where it went; a job let go leaves nothing", () => {
    const base = { id: HOME, where: "Home PC", choices: [] };
    const c = JSON.stringify(computerCard({ ...base, state: "which", choices: [{ id: HOME, name: "Home PC", named: true, os: "windows", on: true, seenAt: t }, { id: OFFICE, name: "Office PC", named: true, os: "windows", on: false, seenAt: t }] }));
    for (const s of ["Home PC", "On now", "Office PC", "Off now", `/v1/computer/tasks/${HOME}/on`, OFFICE]) expect(c).toContain(s);
    expect(JSON.stringify(computerCard({ ...base, state: "running" }))).toContain("Working on Home PC");
    expect(computerCard({ ...base, state: "cancelled" })).toEqual([]);
  });
});

describe("over the wire", () => {
  let undo = (): void => {};
  let r: ReturnType<typeof rig>;
  beforeEach(() => {
    vi.useFakeTimers({ now: t, toFake: ["Date"] });
    r = rig(); resetComputersForTests(r.computers); resetComputerTasksForTests(r.tasks); undo = registerComputerTaskSurface(() => r.tasks);
  });
  afterEach(() => { undo(); resetComputersForTests(); resetComputerTasksForTests(); vi.useRealTimers(); });

  it("two computers say hello, the phone picks one, and only that one is given the job", async () => {
    const hello = async (id: string, name: string) => {
      r.relay.present(U, "relay", id); r.relay.present(U, "tasks", id);
      return (await answerSurface("tasks", "hello", { computer: { name, os: "windows" } }, { id: U, token: token(id) })).body as { tasks: Array<{ id: string }> };
    };
    await hello(HOME, "Home PC"); await hello(OFFICE, "Office PC");
    const id = ((await r.tasks.create(U, "Open Spotify")) as { task: { id: string } }).task.id;
    const app = Fastify();
    registerComputerTaskRoutes(app, { rateLimit: { rateLimit: { max: 100, timeWindow: MIN } } });
    const pick = (computer: unknown, who = U) => app.inject({ method: "POST", url: `/v1/computer/tasks/${id}/on`, headers: { authorization: `Bearer ${who}` }, payload: { computer } });
    expect([(await pick("nope")).statusCode, (await pick(OFFICE, "u2")).statusCode]).toEqual([400, 409]);
    expect((await pick(OFFICE)).json()).toEqual({ online: true, where: "Office PC" });
    expect((await pick(HOME)).statusCode).toBe(409);
    expect([(await hello(HOME, "Home PC")).tasks.length, (await hello(OFFICE, "Office PC")).tasks.map((x) => x.id)]).toEqual([0, [id]]);
    const start = async (pc: string) => (await answerSurface("tasks", "start", { id, quiet: true }, { id: U, token: token(pc) })).body;
    expect([await start(HOME), await start(OFFICE)]).toEqual([{ ok: false }, { ok: true }]);
  });
});
