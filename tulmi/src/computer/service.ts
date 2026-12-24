/**
 * ASKED ON THE PHONE, DONE ON THE COMPUTER.
 *
 * "Open Spotify on my laptop", said to Xobe on the phone (intent.ts), is a task here (tasks.ts). The computer takes it through
 * its TASKS SURFACE (desktop src/surfaces/tasks/, a page of the server's UI bundle: no release):
 *
 *   the computer is on when it is asked   the card says "From your phone: Open Spotify. Starting in 10s" with Stop and Go now,
 *                                         and Ask does it unless they stop it
 *   the computer is off                   the task waits; the next time the computer comes on, the card asks first: Go, Later,
 *                                         or Cancel. Nothing starts on a computer that was off without a yes on it.
 *
 * Go makes it "starting"; the next Ask run on that computer (step 0, within START_MS) is bound to it (onStep), and when that run
 * ends the phone is told how it went: done, waiting for a yes on the computer, or not done and why. The task's own state is the
 * truth throughout, so two computers, or a press on each, start it once (store.move).
 */
import { randomUUID } from "node:crypto";
import type { Relay } from "../agent/relay.js";
import { OPEN_STATES, type ComputerTask, type ComputerTaskStore } from "./tasks.js";

/** Asked while the computer was on: the card counts down and starts it unless stopped. Older than this: it asks first. */
export const FRESH_MS = 2 * 60_000;
/** A Go is bound to the next Ask run within this long; after it, the task goes back to waiting. */
export const START_MS = 2 * 60_000;
/** At most this many tasks waiting at once, a person. */
const OPEN_MAX = 20;

export type ComputerPushKind = "computer_task_done" | "computer_task_failed" | "computer_task_needs";
export type ComputerNotify = (userId: string, msg: { kind: ComputerPushKind; key: string; vars: Record<string, string>; data: Record<string, string> }) => Promise<unknown>;

export interface ComputerTaskView { id: string; goal: string; state: ComputerTask["state"]; fresh: boolean; createdAt: number }

export function makeComputerTasks(deps: { store: ComputerTaskStore; relay: Relay; notify?: ComputerNotify; now?: () => number }) {
  const now = deps.now ?? Date.now;
  const view = (t: ComputerTask): ComputerTaskView => ({ id: t.id, goal: t.goal, state: t.state, fresh: now() - t.createdAt < FRESH_MS, createdAt: t.createdAt });
  const tell = (userId: string, kind: ComputerPushKind, t: ComputerTask, line: string) =>
    deps.notify?.(userId, { kind, key: `${t.id}:${kind}`, vars: { task: t.goal.slice(0, 80), line: line.slice(0, 160) }, data: { taskId: t.id } })
      .catch(() => undefined);

  return {
    /** A task from the phone. `online`: the computer's tasks surface is running right now, so it is shown there at once. */
    async create(userId: string, goal: string, source: ComputerTask["source"] = "phone"): Promise<{ task: ComputerTask; online: boolean } | { full: true }> {
      const open = await deps.store.list(userId, OPEN_STATES, OPEN_MAX + 1);
      if (open.length >= OPEN_MAX) return { full: true };
      const t: ComputerTask = {
        id: randomUUID(), userId, goal: goal.slice(0, 500), source, state: "waiting", runId: null, result: "", why: "",
        createdAt: now(), startedAt: null, endedAt: null, updatedAt: now(),
      };
      await deps.store.add(t);
      const online = deps.relay.has(userId, "tasks") && deps.relay.has(userId, "relay");
      if (online) deps.relay.send(userId, "surface:tasks", { nudge: true });
      return { task: t, online };
    },

    /** What the computer's card has to show: every task still waiting, oldest first. */
    async pending(userId: string): Promise<ComputerTaskView[]> {
      const now0 = now();
      // A Go that no Ask run took up in time (the window was private, the machine locked) is waiting again.
      for (const t of await deps.store.list(userId, ["starting"])) {
        if (t.startedAt !== null && now0 - t.startedAt > START_MS) await deps.store.move(userId, t.id, ["starting"], { state: "waiting", startedAt: null, why: "it did not start" }, now0);
      }
      return (await deps.store.list(userId, ["waiting"])).map(view);
    },

    /** Go, on the computer: the next Ask run there is this task's. False when it was taken already (another computer). */
    async start(userId: string, id: string): Promise<boolean> {
      return !!(await deps.store.move(userId, id, ["waiting"], { state: "starting", startedAt: now(), why: "" }, now()));
    },
    /** It could not be started there (Ask said no: a locked screen, a private window): it waits for the next try. */
    async startFailed(userId: string, id: string, why: string): Promise<void> {
      await deps.store.move(userId, id, ["starting"], { state: "waiting", startedAt: null, why: why.slice(0, 300) }, now());
    },
    /** Called off, on the computer or the phone. */
    async cancel(userId: string, id: string): Promise<boolean> {
      return !!(await deps.store.move(userId, id, ["waiting", "starting"], { state: "cancelled", endedAt: now() }, now()));
    },

    /**
     * EACH STEP OF ASK ON A COMPUTER (the agent route, after the step): the first step of a run binds it to a task started there;
     * the step that ends the run ends the task, and the phone is told. `ending` is the step's (EventSink.ending): "done",
     * "error:<code>", or, while it is still going, "action:…", "device:…", "look", "ask", "approve" or "handover".
     */
    async onStep(userId: string, runId: string, step: number, ending: string | undefined, says: string): Promise<void> {
      if (step === 0) {
        const starting = (await deps.store.list(userId, ["starting"])).find((t) => t.startedAt !== null && now() - t.startedAt <= START_MS);
        if (starting) await deps.store.move(userId, starting.id, ["starting"], { state: "running", runId }, now());
      }
      // It looked, asked, wanted a yes or handed something over: that ends a STEP (agent/protocol.ts), and the same run goes on when it is answered there. One
      // that nobody answers stays "running", which a list stops believing after three hours (botsBots/activityWork.ts).
      if (!ending || /^(?:action|device|look|ask|approve|handover)\b/.test(ending)) return;
      const t = (await deps.store.list(userId, ["running"])).find((x) => x.runId === runId);
      if (!t) return;
      const said = says.replace(/\s+/g, " ").trim();
      if (ending === "done") {
        const done = await deps.store.move(userId, t.id, ["running"], { state: "done", result: said, endedAt: now() }, now());
        if (done) await tell(userId, "computer_task_done", done, said || "Done.");
        return;
      }
      // Stopped to wait for them (a yes on the computer that nobody gave), or not done at all.
      const needs = /^error:(?:deadline|confirm|needs|timeout)/.test(ending);
      const moved = await deps.store.move(userId, t.id, ["running"], { state: needs ? "needs" : "failed", result: said, why: ending.slice(6, 120), endedAt: now() }, now());
      if (moved) await tell(userId, needs ? "computer_task_needs" : "computer_task_failed", moved, said || (needs ? "It's waiting for you on the computer." : "It couldn't be done."));
    },
  };
}
export type ComputerTasks = ReturnType<typeof makeComputerTasks>;
