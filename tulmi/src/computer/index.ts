/**
 * The computer tasks, wired: the process's one service, and the tasks surface's side here (desktop src/surfaces/tasks/).
 *
 *   POST /v1/surface/tasks/hello     the card is running on this computer (presence), and what is waiting for it
 *   POST /v1/surface/tasks/pending   what is waiting, again (after a nudge)
 *   POST /v1/surface/tasks/start     { id, quiet } it starts: the next Ask run on this computer is this task's, kept off its screen when `quiet`
 *   POST /v1/surface/tasks/failed    { id, why, text } Ask would not start it here: it waits for the next try
 *   POST /v1/surface/tasks/needs     { id } a card is up here that wants an answer
 *   POST /v1/surface/tasks/ended     { id, how, text } the run is over here
 *   POST /v1/surface/tasks/cancel    { id }
 *
 * What comes of a task is written in the person's Talk (useComputerSay, from server.ts, which has the chat).
 */
import { relay } from "../agent/relay.js";
import { pushEngine } from "../push/index.js";
import { registerSurface, unregisterSurface } from "../routes/surfaces.js";
import { TOPIC } from "../live/topics.js";
import { livePublish } from "../live/writes.js";
import { makeComputerTasks, type ComputerTasks } from "./service.js";
import { computerTaskStore, type ComputerTaskStore } from "./tasks.js";

/** The store, telling the person's open screens when a task is asked for or moves on: it is a row of Activities, on the phone it was asked from. */
export function liveComputerTasks(store: ComputerTaskStore, publish: (userId: string, topics: string[]) => void = livePublish): ComputerTaskStore {
  return {
    get: (u, id) => store.get(u, id), list: (u, states, limit) => store.list(u, states, limit), recent: (u, limit) => store.recent(u, limit),
    add: async (t) => { await store.add(t); publish(t.userId, [TOPIC.activity]); },
    move: async (u, id, from, patch, now) => { const t = await store.move(u, id, from, patch, now); if (t) publish(u, [TOPIC.activity]); return t; },
  };
}

let sayIn: ((userId: string, text: string) => Promise<unknown>) | null = null;
/** Where the answers go: a turn of X0's in Talk. None while the bots are off: the push is all there is then. */
export function useComputerSay(say: (userId: string, text: string) => Promise<unknown>): void { sayIn = say; }

let shared: ComputerTasks | null = null;
export function computerTasks(): ComputerTasks {
  return shared ?? (shared = makeComputerTasks({
    store: liveComputerTasks(computerTaskStore()),
    relay: relay(),
    notify: async (userId, msg) => pushEngine()?.notify(userId, msg),
    say: async (userId, text) => sayIn?.(userId, text),
  }));
}
export function resetComputerTasksForTests(t?: ComputerTasks): void { shared = t ?? null; }

const idOf = (body: unknown) => String((body as { id?: unknown } | null)?.id ?? "").slice(0, 64);

export function registerComputerTaskSurface(get: () => ComputerTasks = computerTasks): () => void {
  unregisterSurface("tasks");
  registerSurface("tasks", async ({ user, path, body }) => {
    const u = String((user as { id: string }).id);
    const tasks = get();
    if (path === "hello" || path === "pending") {
      relay().present(u, "tasks");
      return { tasks: await tasks.pending(u) };
    }
    if (path === "start") return { ok: await tasks.start(u, idOf(body), (body as { quiet?: unknown } | null)?.quiet === true) };
    if (path === "failed") {
      const b = body as { why?: unknown; text?: unknown } | null;
      await tasks.startFailed(u, idOf(body), String(b?.why ?? ""), typeof b?.text === "string" ? b.text.slice(0, 400) : "");
      return { ok: true };
    }
    if (path === "needs") { await tasks.needsYes(u, idOf(body)); return { ok: true }; }
    if (path === "ended") {
      const b = body as { how?: unknown; text?: unknown } | null;
      await tasks.ended(u, idOf(body), String(b?.how ?? "").slice(0, 20), String(b?.text ?? "").slice(0, 1500));
      return { ok: true };
    }
    if (path === "cancel") return { ok: await tasks.cancel(u, idOf(body)) };
    return { ok: false, code: "not_found" };
  });
  return () => unregisterSurface("tasks");
}
