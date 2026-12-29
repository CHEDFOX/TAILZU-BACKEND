/**
 * ONE CARD A CHANGE (src/connectors/tasks.ts).
 *
 * A task holds one approval. A run that asked for two changes used to put the second in the first's place: the first change was lost, and the
 * first card's words sat over a button that did the second thing. Each change has its own card now, and a yes does what that card says.
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
});

const { ALICE, rig, def, toolCall } = await import("./bots-rig.js");
const { TaskService } = await import("../src/connectors/tasks.js");

const RUN = "run-1";
type Rig = Awaited<ReturnType<typeof rig>>;
type Tasks = Rig["conn"]["tasks"];

const ask = async (tasks: Tasks, title: string, run = RUN) => {
  const o = await tasks.use(ALICE, run, "sort my week", { connector: "fake-cal", tool: "create_event", args: { title } }, { allowWrite: true });
  if (o.kind !== "approval") throw new Error(`expected a card, got ${o.kind}`);
  return o;
};

describe("two changes in one run", () => {
  it("each has its own card, with its own words, and both wait", async () => {
    const { conn } = await rig();
    const a = await ask(conn.tasks, "Dentist"), b = await ask(conn.tasks, "Haircut");
    expect(a.taskId).not.toBe(b.taskId);
    const waiting = (await conn.tasks.list(ALICE)).filter((t) => t.state === "waiting");
    expect(waiting.map((t) => t.approval!.preview).sort()).toEqual([expect.stringContaining("Dentist"), expect.stringContaining("Haircut")]);
    expect(conn.done).toEqual([]);
  });

  it("a yes does what its own card says, in whichever order they are answered", async () => {
    const { conn } = await rig();
    const a = await ask(conn.tasks, "Dentist"), b = await ask(conn.tasks, "Haircut");
    expect((await conn.tasks.approve(ALICE, b.taskId, b.approval.id)).status).toBe("ok");
    expect(conn.done.map((d) => d.args.title)).toEqual(["Haircut"]);
    // The first card, pressed without its approval id, as an older build does.
    expect((await conn.tasks.approve(ALICE, a.taskId)).status).toBe("ok");
    expect(conn.done.map((d) => d.args.title)).toEqual(["Haircut", "Dentist"]);
  });

  it("a no to one leaves the other waiting", async () => {
    const { conn } = await rig();
    const a = await ask(conn.tasks, "Dentist"), b = await ask(conn.tasks, "Haircut");
    expect((await conn.tasks.deny(ALICE, a.taskId)).status).toBe("ok");
    expect((await conn.tasks.approve(ALICE, b.taskId, b.approval.id)).status).toBe("ok");
    expect(conn.done.map((d) => d.args.title)).toEqual(["Haircut"]);
  });

  it("the same change asked again is the card already there, and pushes once", async () => {
    const { conn } = await rig();
    const pushed: string[] = [];
    const tasks = new TaskService({ store: conn.store, hub: conn.hub, notify: async (_u, t) => { pushed.push(t.id); } });
    const a = await ask(tasks, "Dentist"), again = await ask(tasks, "Dentist");
    expect(again).toEqual(a);
    await new Promise((r) => setTimeout(r, 0));
    expect(pushed).toEqual([a.taskId]);
    // Answered, it is a new ask: a card of its own, not the one that was used up.
    await tasks.deny(ALICE, a.taskId);
    expect((await ask(tasks, "Dentist")).approval.id).not.toBe(a.approval.id);
  });

  it("three changes are three cards, and another run's are its own", async () => {
    const { conn } = await rig();
    const ids = [await ask(conn.tasks, "One"), await ask(conn.tasks, "Two"), await ask(conn.tasks, "Three"), await ask(conn.tasks, "One", "run-2")].map((o) => o.taskId);
    expect(new Set(ids).size).toBe(4);
  });

  it("what the run reads is written on a task of its own, never on a card that waits", async () => {
    const { conn } = await rig();
    const a = await ask(conn.tasks, "Dentist");
    await ask(conn.tasks, "Haircut");
    await conn.tasks.use(ALICE, RUN, "sort my week", { connector: "fake-cal", tool: "list_events", args: {} }, { allowWrite: true });
    expect(await conn.store.listAudit(ALICE, a.taskId)).toEqual([]);
    const own = (await conn.store.listTasks(ALICE, 20)).find((t) => t.state === "running")!;
    expect((await conn.store.listAudit(ALICE, own.id)).map((r) => [r.tool, r.outcome])).toEqual([["list_events", "ok"]]);
    // A read does not take the card away.
    expect((await conn.tasks.approve(ALICE, a.taskId, a.approval.id)).status).toBe("ok");
  });

  it("a bot that asks for two in one answer hands back both", async () => {
    const r = await rig((s, n) => (s.purpose !== "bot.run" ? "" : n === 0
      ? { toolCalls: [toolCall("fake-cal__create_event", { title: "Dentist" }, "c1"), toolCall("fake-cal__create_event", { title: "Haircut" }, "c2")] }
      : "Both are waiting for your yes."));
    const { bot } = await r.bots.create(ALICE, def({ skills: { ...def().skills, connectors: ["fake-cal"] } }));
    const answer = await r.bots.ask(ALICE, bot.id, { message: "Add the dentist and the haircut to my calendar" });
    expect(answer.approvals).toHaveLength(2);
    expect(new Set(answer.approvals.map((a) => a.taskId)).size).toBe(2);
    for (const a of answer.approvals) await r.conn.tasks.approve(ALICE, a.taskId);
    expect(r.conn.done.map((d) => d.args.title)).toEqual(["Dentist", "Haircut"]);
  });
});
