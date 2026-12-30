/**
 * The computer tasks, wired: the process's one service, and the tasks surface's side here (desktop src/surfaces/tasks/).
 *
 * Each is for the computer it comes from: the sign-in its token names (agent/relay.ts computerOf).
 *
 *   POST /v1/surface/tasks/hello     { computer: { name, os, machine } } the card is running on this computer (computers.ts), and what is waiting for it
 *   POST /v1/surface/tasks/pending   the same, after a nudge
 *   POST /v1/surface/tasks/start     { id, quiet } it starts: the next Ask run on this computer is this task's, kept off its screen when `quiet`
 *   POST /v1/surface/tasks/failed    { id, why, text } Ask would not start it here: it waits for the next try
 *   POST /v1/surface/tasks/needs     { id } a card is up here that wants an answer
 *   POST /v1/surface/tasks/ended     { id, how, text } the run is over here
 *   POST /v1/surface/tasks/cancel    { id }
 *
 * What comes of a task is written in the person's Talk (useComputerSay, from server.ts, which has the chat).
 */
import { computerOf, relay } from "../agent/relay.js";
import { linkedName } from "../auth/deviceLink.js";
import type { DevicePlatform } from "../auth/deviceTokens.js";
import { signInOf } from "../auth/signIn.js";
import { pushEngine } from "../push/index.js";
import { registerSurface, unregisterSurface } from "../routes/surfaces.js";
import { TOPIC } from "../live/topics.js";
import { livePublish } from "../live/writes.js";
import { computerStore, makeComputers, type Computers, type ComputerSays } from "./computers.js";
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

let known: Computers | null = null;
export function computers(): Computers { return known ?? (known = makeComputers({ store: computerStore(), relay: relay(), linked: linkedName, moved: (userId, from, to) => computerTasks().moved(userId, from, to) })); }
/** They signed out on one of them (routes/account/devices.ts): it is not theirs any more, and the others say that they still are. */
export async function computerLeft(userId: string, os: DevicePlatform): Promise<void> {
  await computers().left(userId, os);
  relay().send(userId, "surface:tasks", { nudge: true });
}
export function resetComputersForTests(c?: Computers): void { known = c ?? null; }

let shared: ComputerTasks | null = null;
export function computerTasks(): ComputerTasks {
  return shared ?? (shared = makeComputerTasks({
    store: liveComputerTasks(computerTaskStore()),
    relay: relay(), computers: { list: (userId) => computers().list(userId) },
    notify: async (userId, msg) => pushEngine()?.notify(userId, msg),
    say: async (userId, text) => sayIn?.(userId, text),
  }));
}
export type { ComputersAbout } from "./service.js";
export function resetComputerTasksForTests(t?: ComputerTasks): void { shared = t ?? null; }

const idOf = (body: unknown) => String((body as { id?: unknown } | null)?.id ?? "").slice(0, 64);

export function registerComputerTaskSurface(get: () => ComputerTasks = computerTasks): () => void {
  unregisterSurface("tasks");
  registerSurface("tasks", async ({ user, path, body }) => {
    const u = String((user as { id: string }).id), pc = computerOf(user);
    const tasks = get();
    if (path === "hello" || path === "pending") {
      relay().present(u, "tasks", pc);
      const at = signInOf(typeof user.token === "string" ? user.token : undefined), says = (body as { computer?: unknown } | null)?.computer;
      // Not known by name is no reason to miss what waits for it.
      if (at) await computers().seen(u, at, says && typeof says === "object" ? says as ComputerSays : {}).catch(() => undefined);
      return { tasks: await tasks.pending(u, pc) };
    }
    if (path === "start") return { ok: await tasks.start(u, idOf(body), (body as { quiet?: unknown } | null)?.quiet === true, pc) };
    if (path === "failed") {
      const b = body as { why?: unknown; text?: unknown } | null;
      await tasks.startFailed(u, idOf(body), String(b?.why ?? ""), typeof b?.text === "string" ? b.text.slice(0, 400) : "", pc);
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
