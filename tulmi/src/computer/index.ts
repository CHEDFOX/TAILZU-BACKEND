/**
 * The computer tasks, wired: the process's one service, and the tasks surface's side here (desktop src/surfaces/tasks/).
 *
 *   POST /v1/surface/tasks/hello     the card is running on this computer (presence), and what is waiting for it
 *   POST /v1/surface/tasks/pending   what is waiting, again (after a nudge)
 *   POST /v1/surface/tasks/start     { id } Go: the next Ask run on this computer is this task's
 *   POST /v1/surface/tasks/failed    { id, why } Ask would not start it here: it waits for the next try
 *   POST /v1/surface/tasks/cancel    { id }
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

let shared: ComputerTasks | null = null;
export function computerTasks(): ComputerTasks {
  return shared ?? (shared = makeComputerTasks({
    store: liveComputerTasks(computerTaskStore()),
    relay: relay(),
    notify: async (userId, msg) => pushEngine()?.notify(userId, msg),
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
    if (path === "start") return { ok: await tasks.start(u, idOf(body)) };
    if (path === "failed") { await tasks.startFailed(u, idOf(body), String((body as { why?: unknown } | null)?.why ?? "")); return { ok: true }; }
    if (path === "cancel") return { ok: await tasks.cancel(u, idOf(body)) };
    return { ok: false, code: "not_found" };
  });
  return () => unregisterSurface("tasks");
}
