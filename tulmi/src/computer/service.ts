/**
 * ASKED ON THE PHONE, DONE ON THE COMPUTER.
 *
 * "Open Spotify on my laptop", said to Xobe on the phone (intent.ts), is a task here (tasks.ts). The computer takes it through
 * its TASKS SURFACE (desktop src/surfaces/tasks/, a page of the server's UI bundle: no release):
 *
 *   the computer is on when it is asked   it starts at once, with no countdown and nothing of Ask's on that screen (quiet.ts, and
 *                                         our pages there): only a small card with a Stop, when it takes more than a moment
 *   they asked for Blip there             ("show me on my laptop", `blip`) he comes out for it, card and voice, as when he is called there
 *   the computer is off                   the task waits; the next time the computer comes on, the card asks first: Go, Later,
 *                                         or Cancel. Nothing starts on a computer that was off without a yes on it.
 *
 * Its start makes it "starting"; the next Ask run on that computer (step 0, within START_MS) is bound to it (onStep). THE ANSWER IS
 * WRITTEN IN TALK, where it was asked, like the answer to anything else asked there (deps.say), and a push says so too: what came of it,
 * a question it needs answered first, a yes it wants on the computer, or that it could not be done. The task's own state is the truth
 * throughout, so two computers, or a press on each, start it once and it is told once (store.move).
 *
 * An end only the computer knows of (stopped there, a card nobody agreed to, its time up) is told by its card a moment later (ended).
 *
 * A task that waited a week, or a run whose end was never told, is over (tasks.ts overOf): it is ended here before anything is counted or shown.
 */
import { randomUUID } from "node:crypto";
import type { Relay } from "../agent/relay.js";
import { QuietRuns } from "./quiet.js";
import { OPEN_STATES, settleTasks, START_MS, type ComputerTask, type ComputerTaskState, type ComputerTaskStore } from "./tasks.js";

/** Asked while the computer was on: it starts by itself. Older than this: the card asks first. */
export const FRESH_MS = 2 * 60_000;
export { START_MS };
/** At most this many tasks waiting at once, a person. */
const OPEN_MAX = 20;

export type ComputerPushKind = "computer_task_done" | "computer_task_failed" | "computer_task_needs";
export type ComputerNotify = (userId: string, msg: { kind: ComputerPushKind; key: string; vars: Record<string, string>; data: Record<string, string> }) => Promise<unknown>;

export interface ComputerTaskView { id: string; goal: string; state: ComputerTask["state"]; fresh: boolean; blip?: true; createdAt: number }

export interface ComputerTasksDeps {
  store: ComputerTaskStore; relay: Relay; notify?: ComputerNotify;
  /** A line of X0's in the person's Talk. Its bell is the push's (notify). */
  say?: (userId: string, text: string) => Promise<unknown>;
  now?: () => number;
}

export function makeComputerTasks(deps: ComputerTasksDeps) {
  const now = deps.now ?? Date.now;
  const quietRuns = new QuietRuns(now);
  const say = async (userId: string, text: string): Promise<void> => { try { await deps.say?.(userId, text); } catch { /* the push and Activities still have it */ } };
  const called = (t: ComputerTask) => `“${t.goal.length > 120 ? `${t.goal.slice(0, 119).trimEnd()}…` : t.goal}”`;
  const view = (t: ComputerTask): ComputerTaskView => ({ id: t.id, goal: t.goal, state: t.state, fresh: now() - t.createdAt < FRESH_MS, ...(t.blip ? { blip: true as const } : {}), createdAt: t.createdAt });
  const tell = (userId: string, kind: ComputerPushKind, t: ComputerTask, line: string, key: string = kind) =>
    deps.notify?.(userId, { kind, key: `${t.id}:${key}`, vars: { task: t.goal.slice(0, 80), line: line.slice(0, 160) }, data: { taskId: t.id } })
      .catch(() => undefined);
  /** The ones that are really in these states, oldest first: what has stood still too long is ended on the way. */
  const still = async (userId: string, states: readonly ComputerTaskState[]): Promise<ComputerTask[]> =>
    (await settleTasks(deps.store, await deps.store.list(userId, OPEN_STATES), now())).filter((t) => states.includes(t.state));

  /** It has ended, told once: its state, its words in Talk as they are, and the push. */
  const over = async (userId: string, id: string, how: "done" | "ask" | "needs" | "failed", words: string, why: string): Promise<void> => {
    const state = how === "ask" ? "done" : how;
    const t = await deps.store.move(userId, id, ["starting", "running"], { state, result: words, why, endedAt: now() }, now());
    if (!t) return;
    const line = words || (how === "done" ? `Done: ${called(t)}.` : how === "needs" ? `${called(t)} is waiting for you on your computer.` : why === "ended there" ? `${called(t)} wasn't finished on your computer.` : `I couldn't do ${called(t)} on your computer.`);
    await say(userId, line);
    const kind = how === "done" ? "computer_task_done" : how === "failed" ? "computer_task_failed" : "computer_task_needs";
    await tell(userId, kind, t, words.replace(/\s+/g, " ") || (how === "done" ? "Done." : how === "needs" ? "It's waiting for you on the computer." : "It couldn't be done."));
  };

  return {
    /** A task from the phone. `online`: the computer's tasks surface is running right now, so it starts there at once. `blip`: they want Blip there for it. */
    async create(userId: string, goal: string, source: ComputerTask["source"] = "phone", blip = false): Promise<{ task: ComputerTask; online: boolean } | { full: true }> {
      const open = await still(userId, OPEN_STATES);
      if (open.length >= OPEN_MAX) return { full: true };
      const t: ComputerTask = {
        id: randomUUID(), userId, goal: goal.slice(0, 500), source, ...(blip ? { blip: true } : {}), state: "waiting", runId: null, result: "", why: "",
        createdAt: now(), startedAt: null, endedAt: null, updatedAt: now(),
      };
      await deps.store.add(t);
      const online = deps.relay.has(userId, "tasks") && deps.relay.has(userId, "relay");
      if (online) deps.relay.send(userId, "surface:tasks", { nudge: true });
      return { task: t, online };
    },

    /** What the computer's card has to show: every task still waiting, oldest first. */
    async pending(userId: string): Promise<ComputerTaskView[]> {
      return (await still(userId, ["waiting"])).map(view);
    },

    /**
     * It starts on a computer: the next Ask run there is this task's. False when it was taken already (another computer). `quiet`: that
     * computer's page keeps it off the screen, unless Blip was asked for.
     */
    async start(userId: string, id: string, quiet = false): Promise<boolean> {
      const t = await deps.store.move(userId, id, ["waiting"], { state: "starting", startedAt: now() }, now());
      if (t && quiet && !t.blip) quietRuns.starts(userId); else if (t) quietRuns.didNot(userId);
      return !!t;
    },
    /** Whether this step of Ask's is of a task done quietly there (quiet.ts). */
    quiet: (userId: string, runId: string, step: number): boolean => quietRuns.is(userId, runId, step),
    /**
     * It could not be started there (a locked screen, a private window in front, Ask in use): it waits for the next try. They were told it
     * is starting, so the first time it isn't is said too; in use, it starts by itself in a moment, and nothing is said. `text`: what Ask
     * said there of why, for a refusal of its own.
     */
    async startFailed(userId: string, id: string, why: string, text = ""): Promise<void> {
      quietRuns.didNot(userId);
      const before = await deps.store.get(userId, id);
      if (!before) return;
      const soon = why === "busy" || why === "dictating";
      const t = await deps.store.move(userId, id, ["waiting", "starting"], { state: "waiting", startedAt: null, why: soon ? before.why : why.slice(0, 300) }, now());
      if (t && !soon && !before.why && now() - t.createdAt < 2 * FRESH_MS) await say(userId, (NOT_STARTED[why] ?? NOT_STARTED.refused!)(called(t), text.trim()));
    },
    /** Ask is showing a card there that it needs answered (a yes, a sign-in): nobody may be looking at that screen. */
    async needsYes(userId: string, id: string): Promise<void> {
      const t = await deps.store.get(userId, id);
      if (t?.state !== "running") return;
      await say(userId, `Your computer needs you for ${called(t)}. The question is on its screen.`);
      // (A run can want more than one: each rings.)
      await tell(userId, "computer_task_needs", t, "The question is on its screen.", `yes:${now()}`);
    },
    /**
     * The run is over there, as the computer saw it: "done" | "ask" | "left" | "error" | "stopped", with the last words of it, or "closed"
     * (Blip was out for it, and has gone before it was finished). Nothing when
     * the server ended it already (onStep), which is nearly always: this is for the ends it never hears of.
     */
    async ended(userId: string, id: string, how: string, text: string): Promise<void> {
      const words = text.trim();
      if (how === "stopped" || how === "left") {
        const t = await deps.store.move(userId, id, ["starting", "running"], { state: "cancelled", result: words, why: how, endedAt: now() }, now());
        if (t) await say(userId, how === "stopped" ? `${called(t)} was stopped on your computer.` : words || `Not done: nobody said yes to ${called(t)} on your computer.`);
        return;
      }
      if (how === "closed") { await over(userId, id, "failed", "", "ended there"); return; }
      await over(userId, id, how === "done" || how === "ask" ? how : "failed", words, how === "done" || how === "ask" ? "" : "ended there");
    },
    /** Called off, on the computer or the phone. */
    async cancel(userId: string, id: string): Promise<boolean> {
      return !!(await deps.store.move(userId, id, ["waiting", "starting"], { state: "cancelled", endedAt: now() }, now()));
    },

    /**
     * EACH STEP OF ASK ON A COMPUTER (the agent route, after the step): the first step of a run binds it to a task started there;
     * the step that ends the run ends the task, and the phone is told. `ending` is the step's (EventSink.ending): "done",
     * "error:<code>", or, while it is still going, "action:…", "device:…", "look", "ask", "approve" or "handover". "asked" ends it: a
     * quiet run's question is put in the chat, and what they answer there is the next thing they ask.
     */
    async onStep(userId: string, runId: string, step: number, ending: string | undefined, says: string): Promise<void> {
      if (step === 0) {
        const starting = (await deps.store.list(userId, ["starting"])).find((t) => t.startedAt !== null && now() - t.startedAt <= START_MS);
        if (starting) await deps.store.move(userId, starting.id, ["starting"], { state: "running", runId }, now());
      }
      // It looked, asked there, wanted a yes or handed something over: that ends a STEP (agent/protocol.ts), and the same run goes on when it is answered there. One
      // that nobody answers is told by the computer (ended), or stays "running" until nothing could be (tasks.ts RUN_MS).
      if (!ending || /^(?:action|device|look|ask|approve|handover)\b/.test(ending)) return;
      const t = (await deps.store.list(userId, ["running"])).find((x) => x.runId === runId);
      if (!t) return;
      const words = says.trim();
      if (ending === "done" || ending === "asked") { await over(userId, t.id, ending === "done" ? "done" : "ask", words, ""); return; }
      // Stopped to wait for them (a yes on the computer that nobody gave), or not done at all.
      await over(userId, t.id, /^error:(?:deadline|confirm|needs|timeout)/.test(ending) ? "needs" : "failed", words, ending.slice(6, 120));
    },
  };
}
/** Asked a moment ago and not started, by why (desktop main.js "act"): locked, turned off, or refused by Ask with words of its own. */
const NOT_STARTED: Record<string, (goal: string, said: string) => string> = {
  locked: (g) => `Your computer is locked. I'll ask you there about ${g} once you unlock it.`,
  ask_off: (g) => `Blip is turned off on your computer, so ${g} hasn't started. Turn it on in the app there, then press Go on its card.`,
  refused: (g, said) => (said ? `I haven't started ${g} on your computer. ${said} Press Go on its card there when you're ready.` : `I couldn't start ${g} on your computer. Press Go on its card there to try again.`),
};
export type ComputerTasks = ReturnType<typeof makeComputerTasks>;
