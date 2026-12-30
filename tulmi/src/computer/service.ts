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
 * WHICH COMPUTER, when several are theirs (computers.ts). It goes to the one they named or the talk is about, which is the model's to read
 * (`about` is what it is told). Where that does not say, nothing is started: the task is "which", its card in Talk has a button for each
 * (experience/bots/screens/bots/computerCard.ts), and one tap starts it there (choose), with no model asked again. Said in words instead, it
 * is asked for anew with the computer named, and the one that was waiting for an answer is let go. From then on it is that computer's
 * alone: no other is told of it, shows it or can start it. With one computer there is nothing to ask, and it is "your computer" throughout.
 *
 * Its start makes it "starting"; the next Ask run on that computer (step 0, within START_MS) is bound to it (onStep). THE ANSWER IS
 * WRITTEN IN TALK, where it was asked, like the answer to anything else asked there (deps.say), and a push says so too: what came of it,
 * a question it needs answered first, a yes it wants on the computer, or that it could not be done. The task's own state is the truth
 * throughout, so two presses start it once and it is told once (store.move).
 *
 * An end only the computer knows of (stopped there, a card nobody agreed to, its time up) is told by its card a moment later (ended).
 *
 * A task that waited a week, or a run whose end was never told, is over (tasks.ts overOf): it is ended here before anything is counted or shown.
 */
import { randomUUID } from "node:crypto";
import type { Relay } from "../agent/relay.js";
import { spokenOf, type Computers, type ComputerView } from "./computers.js";
import { QuietRuns } from "./quiet.js";
import { NOT_CHOSEN, OPEN_STATES, settleTasks, START_MS, type ComputerTask, type ComputerTaskState, type ComputerTaskStore } from "./tasks.js";

/** Asked while the computer was on: it starts by itself. Older than this: the card asks first. */
export const FRESH_MS = 2 * 60_000;
export { START_MS };
/** At most this many tasks waiting at once, a person. */
const OPEN_MAX = 20;

export type ComputerPushKind = "computer_task_done" | "computer_task_failed" | "computer_task_needs";
export type ComputerNotify = (userId: string, msg: { kind: ComputerPushKind; key: string; vars: Record<string, string>; data: Record<string, string> }) => Promise<unknown>;

export interface ComputerTaskView { id: string; goal: string; state: ComputerTask["state"]; fresh: boolean; blip?: true; createdAt: number }

/** A task as its card in Talk draws it. `choices`: the computers to pick from, while it waits for that. */
export interface ComputerTaskCard { id: string; state: ComputerTask["state"]; where: string; choices: ComputerView[] }
/** What the model that reads the message is told of their computers, when there are several to tell apart: their names, and where the last job went. No more than it needs to say which. */
export interface ComputersAbout { names: string[]; note: string }
/** The most computers there is a button for. */
const CHOICES_MAX = 6;
/** The start of a sentence: "Your computer", "Office PC". */
const first = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
/** For this long the last job says which computer the talk is about. */
const LAST_MS = 60 * 60_000;

export interface ComputerTasksDeps {
  store: ComputerTaskStore; relay: Relay; notify?: ComputerNotify;
  /** Their computers. Without it, or before one of them has said so, a task is whichever computer's takes it. */
  computers?: Pick<Computers, "list">;
  /** A line of X0's in the person's Talk. Its bell is the push's (notify). */
  say?: (userId: string, text: string) => Promise<unknown>;
  now?: () => number;
}

export function makeComputerTasks(deps: ComputerTasksDeps) {
  const now = deps.now ?? Date.now;
  const quietRuns = new QuietRuns(now);
  const say = async (userId: string, text: string): Promise<void> => { try { await deps.say?.(userId, text); } catch { /* the push and Activities still have it */ } };
  const theirs = async (userId: string): Promise<ComputerView[]> => { try { return (await deps.computers?.list(userId)) ?? []; } catch { return []; } };
  const where = (t: Pick<ComputerTask, "computerName">): string => t.computerName || "your computer";
  /** Whether this computer (`pc`) may take it: it is for that one, for any, or this one cannot be told from the others. */
  const mayTake = (t: ComputerTask, pc: string): boolean => !t.computer || !pc || t.computer === pc;
  const called = (t: ComputerTask) => `“${t.goal.length > 120 ? `${t.goal.slice(0, 119).trimEnd()}…` : t.goal}”`;
  const view = (t: ComputerTask): ComputerTaskView => ({ id: t.id, goal: t.goal, state: t.state, fresh: now() - t.createdAt < FRESH_MS, ...(t.blip ? { blip: true as const } : {}), createdAt: t.createdAt });
  const tell = (userId: string, kind: ComputerPushKind, t: ComputerTask, line: string, key: string = kind) =>
    deps.notify?.(userId, { kind, key: `${t.id}:${key}`, vars: { task: t.goal.slice(0, 80), line: line.slice(0, 160), computer: where(t), Computer: first(where(t)) }, data: { taskId: t.id } })
      .catch(() => undefined);
  /** The ones that are really in these states, oldest first: what has stood still too long is ended on the way. */
  const still = async (userId: string, states: readonly ComputerTaskState[]): Promise<ComputerTask[]> =>
    (await settleTasks(deps.store, await deps.store.list(userId, OPEN_STATES), now())).filter((t) => states.includes(t.state));

  /** It has ended, told once: its state, its words in Talk as they are, and the push. */
  const over = async (userId: string, id: string, how: "done" | "ask" | "needs" | "failed", words: string, why: string): Promise<void> => {
    const state = how === "ask" ? "done" : how;
    const t = await deps.store.move(userId, id, ["starting", "running"], { state, result: words, why, endedAt: now() }, now());
    if (!t) return;
    const line = words || (how === "done" ? `Done: ${called(t)}.` : how === "needs" ? `${called(t)} is waiting for you on ${where(t)}.` : why === "ended there" ? `${called(t)} wasn't finished on ${where(t)}.` : `I couldn't do ${called(t)} on ${where(t)}.`);
    await say(userId, line);
    const kind = how === "done" ? "computer_task_done" : how === "failed" ? "computer_task_failed" : "computer_task_needs";
    await tell(userId, kind, t, words.replace(/\s+/g, " ") || (how === "done" ? "Done." : how === "needs" ? "It's waiting for you there." : "It couldn't be done."));
  };

  /** That computer is told there is something for it (any of theirs, with none to name), and whether it was there to be told. */
  const nudge = (userId: string, to: ComputerView | undefined): boolean => {
    const online = to ? deps.relay.on(userId, to.id) : deps.relay.has(userId, "tasks") && deps.relay.has(userId, "relay");
    if (online) deps.relay.send(userId, "surface:tasks", { nudge: true }, to?.id);
    return online;
  };

  return {
    /**
     * A task from the phone. `online`: that computer is on, so it starts there at once. `blip`: they want Blip there for it. `on`: the
     * computer it is for, by the name `about` gave it; "" when nothing said which. `which`: several could be meant, and nothing starts
     * until they pick one of these.
     */
    async create(userId: string, goal: string, source: ComputerTask["source"] = "phone", blip = false, on = ""): Promise<{ task: ComputerTask; online: boolean; where: string } | { task: ComputerTask; which: ComputerView[] } | { full: true }> {
      const [open, list] = await Promise.all([still(userId, OPEN_STATES), theirs(userId)]);
      if (open.length >= OPEN_MAX) return { full: true };
      // Asked anew: the one that still waited to hear which computer is let go.
      await Promise.all(open.filter((t) => t.state === "which").map((t) => deps.store.move(userId, t.id, ["which"], { state: "cancelled", why: NOT_CHOSEN, endedAt: now() }, now())));
      const to = list.length > 1 ? list.find((c) => c.name.toLowerCase() === on.trim().toLowerCase()) : list[0];
      const which = !to && list.length > 1 ? list.slice(0, CHOICES_MAX) : null;
      const t: ComputerTask = {
        id: randomUUID(), userId, goal: goal.slice(0, 500), source, ...(blip ? { blip: true } : {}), ...(to ? { computer: to.id, ...(list.length > 1 ? { computerName: spokenOf(to) } : {}) } : {}),
        state: which ? "which" : "waiting", runId: null, result: "", why: "", createdAt: now(), startedAt: null, endedAt: null, updatedAt: now(),
      };
      await deps.store.add(t);
      if (which) return { task: t, which };
      return { task: t, online: nudge(userId, to), where: where(t) };
    },

    /** They picked the computer: it is asked for there, now. Null when it was answered already, or that computer is not theirs. */
    async choose(userId: string, id: string, computer: string): Promise<{ online: boolean; where: string } | null> {
      const to = (await theirs(userId)).find((c) => c.id === computer);
      if (!to) return null;
      const t = await deps.store.move(userId, id, ["which"], { state: "waiting", computer: to.id, computerName: spokenOf(to), createdAt: now() }, now());
      return t && { online: nudge(userId, to), where: where(t) };
    },

    /** A computer of theirs signed in anew: what waited for it still does. */
    async moved(userId: string, from: string, to: string): Promise<void> {
      for (const t of await deps.store.list(userId, ["waiting", "starting"])) if (t.computer === from) await deps.store.move(userId, t.id, [t.state], { computer: to }, now());
    },

    /** The computers to tell apart, for whoever reads the message; null with one or none, when there is nothing to say. */
    async about(userId: string): Promise<ComputersAbout | null> {
      const list = await theirs(userId);
      if (list.length < 2) return null;
      const last = (await deps.store.recent(userId, 3).catch(() => [])).find((t) => t.computer && now() - t.createdAt < LAST_MS);
      const at = last && list.find((c) => c.id === last.computer);
      const names = list.map((c) => c.name);
      return { names, note: `Theirs: ${names.join("; ")}${at ? `. The last job went to ${at.name}` : ""}` };
    },

    /** These tasks as their cards in Talk. */
    async cards(userId: string, ids: readonly string[]): Promise<Record<string, ComputerTaskCard>> {
      const got = await settleTasks(deps.store, (await Promise.all(ids.map((id) => deps.store.get(userId, id)))).filter((t): t is ComputerTask => !!t), now());
      const list = got.some((t) => t.state === "which") ? (await theirs(userId)).slice(0, CHOICES_MAX) : [];
      return Object.fromEntries(got.map((t) => [t.id, { id: t.id, state: t.state, where: where(t), choices: t.state === "which" ? list : [] }]));
    },

    /**
     * What this computer's card has to show: every task waiting for it, oldest first. One for a computer they have signed out of since is
     * shown wherever they are now, where it asks first.
     */
    async pending(userId: string, pc = ""): Promise<ComputerTaskView[]> {
      const waiting = await still(userId, ["waiting"]);
      const elsewhere = waiting.some((t) => !mayTake(t, pc)) ? new Set((await theirs(userId)).map((c) => c.id)) : null;
      return waiting.flatMap((t) => (mayTake(t, pc) ? [view(t)] : elsewhere?.size && !elsewhere.has(t.computer!) ? [{ ...view(t), fresh: false }] : []));
    },

    /**
     * It starts on a computer: the next Ask run there is this task's. False when it was taken already, or is another computer's. `quiet`: that
     * computer's page keeps it off the screen, unless Blip was asked for.
     */
    async start(userId: string, id: string, quiet = false, pc = ""): Promise<boolean> {
      if (!(await this.pending(userId, pc)).some((t) => t.id === id)) return false;
      const t = await deps.store.move(userId, id, ["waiting"], { state: "starting", startedAt: now(), ...(pc ? { computer: pc } : {}) }, now());
      if (t && quiet && !t.blip) quietRuns.starts(userId, pc); else if (t) quietRuns.didNot(userId, pc);
      return !!t;
    },
    /** Whether this step of Ask's is of a task done quietly there (quiet.ts). */
    quiet: (userId: string, runId: string, step: number, pc = ""): boolean => quietRuns.is(userId, runId, step, pc),
    /**
     * It could not be started there (a locked screen, a private window in front, Ask in use): it waits for the next try. They were told it
     * is starting, so the first time it isn't is said too; in use, it starts by itself in a moment, and nothing is said. `text`: what Ask
     * said there of why, for a refusal of its own.
     */
    async startFailed(userId: string, id: string, why: string, text = "", pc = ""): Promise<void> {
      quietRuns.didNot(userId, pc);
      const before = await deps.store.get(userId, id);
      if (!before) return;
      const soon = why === "busy" || why === "dictating";
      const t = await deps.store.move(userId, id, ["waiting", "starting"], { state: "waiting", startedAt: null, why: soon ? before.why : why.slice(0, 300) }, now());
      if (t && !soon && !before.why && now() - t.createdAt < 2 * FRESH_MS) await say(userId, (NOT_STARTED[why] ?? NOT_STARTED.refused!)(called(t), text.trim(), where(t)));
    },
    /** Ask is showing a card there that it needs answered (a yes, a sign-in): nobody may be looking at that screen. */
    async needsYes(userId: string, id: string): Promise<void> {
      const t = await deps.store.get(userId, id);
      if (t?.state !== "running") return;
      await say(userId, `${first(where(t))} needs you for ${called(t)}. The question is on its screen.`);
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
        if (t) await say(userId, how === "stopped" ? `${called(t)} was stopped on ${where(t)}.` : words || `Not done: nobody said yes to ${called(t)} on ${where(t)}.`);
        return;
      }
      if (how === "closed") { await over(userId, id, "failed", "", "ended there"); return; }
      await over(userId, id, how === "done" || how === "ask" ? how : "failed", words, how === "done" || how === "ask" ? "" : "ended there");
    },
    /** Called off, on the computer or the phone. */
    async cancel(userId: string, id: string): Promise<boolean> {
      return !!(await deps.store.move(userId, id, ["which", "waiting", "starting"], { state: "cancelled", endedAt: now() }, now()));
    },

    /**
     * EACH STEP OF ASK ON A COMPUTER (the agent route, after the step): the first step of a run binds it to a task started there;
     * the step that ends the run ends the task, and the phone is told. `ending` is the step's (EventSink.ending): "done",
     * "error:<code>", or, while it is still going, "action:…", "device:…", "look", "ask", "approve" or "handover". "asked" ends it: a
     * quiet run's question is put in the chat, and what they answer there is the next thing they ask.
     */
    async onStep(userId: string, runId: string, step: number, ending: string | undefined, says: string, pc = ""): Promise<void> {
      if (step === 0) {
        const starting = (await deps.store.list(userId, ["starting"])).find((t) => mayTake(t, pc) && t.startedAt !== null && now() - t.startedAt <= START_MS);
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
const NOT_STARTED: Record<string, (goal: string, said: string, there: string) => string> = {
  locked: (g, _s, on) => `${first(on)} is locked. I'll ask you there about ${g} once you unlock it.`,
  ask_off: (g, _s, on) => `Blip is turned off on ${on}, so ${g} hasn't started. Turn it on in the app there, then press Go on its card.`,
  refused: (g, said, on) => (said ? `I haven't started ${g} on ${on}. ${said} Press Go on its card there when you're ready.` : `I couldn't start ${g} on ${on}. Press Go on its card there to try again.`),
};
export type ComputerTasks = ReturnType<typeof makeComputerTasks>;
