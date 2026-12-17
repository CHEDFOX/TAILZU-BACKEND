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
import { makeComputerTasks, type ComputerTasks } from "./service.js";
import { computerTaskStore } from "./tasks.js";

let shared: ComputerTasks | null = null;
export function computerTasks(): ComputerTasks {
  return shared ?? (shared = makeComputerTasks({
    store: computerTaskStore(),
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
