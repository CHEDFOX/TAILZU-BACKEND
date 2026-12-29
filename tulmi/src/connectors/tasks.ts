/**
 * A TASK FOR EVERY RUN THAT USES AN APP, AND THE ASK-FIRST RULE.
 *
 * `use()` is the one door a tool call goes through. It finds the tool, judges
 * its risk (risk.ts), applies the app's level and the person's "auto" list,
 * and then does one of three things:
 *
 *   run      the tool is called now and its short result goes back to the run
 *   approve  the task goes to "waiting" with an approval card (the exact
 *            words, recipient or target in plain words), the person's devices
 *            are pushed, and nothing is called until POST .../approve
 *   block    the app's level does not allow this at all; the run is told so
 *
 * An app the person added by link has no level: each of its tools has the
 * policy they set (Allow, Ask, Off; risk.ts gateTool). And once another app's
 * answer is in the run, every call to an app added by link needs a yes,
 * reads included: its arguments are written by a planner that has just read
 * the other app's data, and arguments are how data walks out.
 *
 * Every tool that actually runs, and every refusal by the person, writes an
 * audit row: the tool, its risk, how it ended, a few words. Never arguments,
 * message text or results. The pending call's arguments live on the task only
 * until it runs or is refused, and are never sent out in an API response.
 *
 * An approval is good for an hour: a "yes" given to a card that has been
 * sitting since yesterday is not a yes to what it says now.
 *
 * ONE CARD A CHANGE. A task holds one approval, so every change that asks is
 * a task of its own: each yes is for the words on its own card, and none takes
 * another's place.
 * The same change asked again in the run is the card already there.
 *
 * WITH NOBODY WATCHING (background.ts, src/errands): a job's calls are held to
 * more than the person's own, its cards make no push of their own (the job asks
 * once, for all of them) and can be answered for longer. `onAnswered` is how the
 * job hears a yes, a no or a card that ran out, whichever door it came through.
 *
 * Before any of that, the call's arguments are read against the tool's own
 * schema (validate.ts). A call that does not fit is "invalid": nothing is
 * judged, shown, run or audited, no task is made, and the run hands what to
 * fix back to its planner. The arguments that go on are the checked ones,
 * with the coercions every reader already makes ("500" for a number), so the
 * card shows and the tool runs exactly what was checked.
 *
 * Every "stopped" says why in a code as well as in words (not_connected,
 * blocked, show_only, unknown_tool, an app's own Fail code), for the run
 * ledger (src/runs), which counts runs and never reads the words.
 */
import { randomUUID } from "node:crypto";
import type { ApprovalCard, DeviceWords } from "../../../shared/types/api.js";
import type { ConnectorHub, Fail } from "./client.js";
import { GMAIL_DEF, SERVERS_DEF, type ConnectorDef } from "./catalog.js";
import type { HandoffWords } from "./native.js";
import { ConnectorError } from "./oauth.js";
import { policyOf } from "./hygiene.js";
import { gate, gateTool, type Gate, type Level, type Risk } from "./risk.js";
import { TASK_STEPS_MAX, type Approval, type ConnectorStore, type Task } from "./store.js";
import { checkArgs, problemLine } from "./validate.js";
import { en } from "./words.js";
import { gateUnseen, reachesOthers, wentOf, type Background } from "./background.js";
import { needsWords, type NeedsWords } from "../widgets/botWords.js";

export const APPROVAL_TTL_MS = 60 * 60_000;
/** The step a card that waited past APPROVAL_TTL_MS ends on (the You tab's Activity reads it). */
export const EXPIRED_STEP = "That request expired before you answered";
/** How many approved kinds of change one app remembers (the newest kept). */
const REMEMBER_MAX = 100;
const PREVIEW_MAX = 400;
/** How far back a list looks for what still waits. */
const LIST_LOOKS = 200;
/** The most of a change's words the page a yes is given on holds. Longer still, they end in "…" and the page says that is not all of it. */
export const WHOLE_MAX = 2500;

/** Until when a yes to this card is still a yes. */
const goodUntil = (a: Approval): number => a.until ?? a.at + APPROVAL_TTL_MS;

/** What the run is told about a USE line. */
export type UseOutcome =
  | { kind: "result"; text: string }
  | { kind: "approval"; taskId: string; approval: ApprovalView; card?: ApprovalCard }
  /**
   * Nothing ran; `message` is said to the person as it is. `ask` when it is
   * a hand-off asking for what it was not given ("What's their UPI ID?"):
   * their next words answer it. `code` says why, for the run ledger.
   */
  | { kind: "stopped"; message: string; ask?: boolean; code?: string }
  /**
   * The arguments did not fit the tool's schema (validate.ts), and nothing
   * ran: `problems` is what to fix, for the planner (problemLine, names only),
   * and `message` the line said to the person if it is still not right.
   */
  | { kind: "invalid"; problems: string; message: string }
  /** A tool of "This computer" (device.ts): nothing ran here; the run sends it to the person's desktop, which does it on their own files. */
  | { kind: "device"; tool: string; args: Record<string, unknown>; risk: "read" | "write" | "destructive"; words: DeviceWords }
  /** Something for the person's own device to open (a hand-off): the run says `say`, opens it and ends. `words` is the app's own line, worded for the person before the run sees it. */
  | { kind: "open"; url: string; label: string; fallback?: string; say?: string; words?: HandoffWords };

/**
 * An approval as the device sees it: no arguments. "read" only for an app added by link (see the top of this file). `widget`: the asking
 * bot's own short words for the X0 widget, when it gave any. `until`: a job's card is good for longer than the hour the others are.
 */
export interface ApprovalView { id: string; connector: string; tool: string; risk: Risk; preview: string; whole?: string; widget?: NeedsWords; until?: number }

export interface TaskView {
  id: string;
  state: Task["state"];
  title: string;
  steps: Array<{ at: number; text: string }>;
  approval: ApprovalView | null;
  createdAt: number;
  updatedAt: number;
}

const viewOfApproval = (a: Approval): ApprovalView =>
  ({ id: a.id, connector: a.connector, tool: a.tool, risk: a.risk, preview: a.preview, ...(a.whole ? { whole: a.whole } : {}), ...(a.widget ? { widget: a.widget } : {}), ...(a.until ? { until: a.until } : {}) });

const viewOfTask = (t: Task): TaskView => ({
  id: t.id, state: t.state, title: t.title, steps: t.steps, approval: t.approval ? viewOfApproval(t.approval) : null,
  createdAt: t.createdAt, updatedAt: t.updatedAt,
});

/**
 * A request nobody answered in its time, as it is listed from then on: run out, its words kept. The store goes on saying "waiting" (a late yes gets an answer of its
 * own, approve below), so a list that repeated that would ask for ever: the mark on the tab, Home's card and the widget would each want a yes that nothing takes.
 */
const lapsed = (t: Task, now: number): Task => {
  if (t.state !== "waiting" || !t.approval) return t;
  const until = goodUntil(t.approval);
  return now > until ? { ...t, state: "cancelled", steps: [...t.steps, { at: until, text: EXPIRED_STEP }], updatedAt: until } : t;
};

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);
const human = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_\-.]+/g, " ").trim();

/** Keys that say who or what a call is about come first on the card. */
const KEY_FIRST = /^(to|recipient|recipients|email|channel|chat|user|assignee|title|subject|name|text|body|message|content|description|url|id|target|page|issue|repo|date|start|end)/i;

/** How many of a call's arguments the card has room for. */
const FIELDS_SHOWN = 6;

/** Tools that change what is there: a value sent empty takes something off, and that is part of what is agreed to. */
const EDITS = /update|edit|change|set|patch|modify|replace|move/i;

/** "Post message in Slack: channel: #general; text: "Running late"" for the confirm card. What there was no room for is said: a yes is not for part of it. `whole`: every field, uncut. */
export function previewOf(def: Pick<ConnectorDef, "name">, tool: string, args: Record<string, unknown>, whole = false): string {
  const most = (n: number) => (whole ? WHOLE_MAX : n);
  const show = (v: unknown): string =>
    // A quote mark of its own is shown as ”, so words inside a value can never pass for the end of it and the start of another field.
    typeof v === "string" ? `"${clip(v.replace(/\s+/g, " ").replace(/"/g, "”").trim(), most(160))}"`
      : Array.isArray(v) ? v.map(show).join(", ")
        : v !== null && typeof v === "object" ? clip(JSON.stringify(v), most(120)) : String(v);
  const empty = (v: unknown) => v === null || v === "";
  const all = Object.entries(args)
    .filter(([, v]) => v !== undefined && (!empty(v) || EDITS.test(tool)))
    .sort(([a], [b]) => Number(KEY_FIRST.test(b)) - Number(KEY_FIRST.test(a)));
  const pairs = all.slice(0, most(FIELDS_SHOWN)).map(([k, v]) => `${human(k)}: ${empty(v) ? "(removed)" : show(v)}`);
  if (!whole && all.length > FIELDS_SHOWN) pairs.push(`…and ${all.length - FIELDS_SHOWN} more`);
  const head = `${clip(human(tool), 60).replace(/^./, (c) => c.toUpperCase())} in ${def.name}`;
  return clip(pairs.length ? `${head} — ${pairs.join("; ")}` : head, most(PREVIEW_MAX));
}

/** Still open, and nobody was ever asked about it: a yes leaves its approval on the task while the app is at it. */
const unasked = (t: Task): boolean => t.state === "running" && !t.approval;

/** How a card ended: what the app answered, or why nothing was done. */
export type Answered =
  | { outcome: "ok"; text: string }
  | { outcome: "failed"; error?: Fail }
  | { outcome: "denied" }
  | { outcome: "expired" };
export type AnsweredListener = (userId: string, taskId: string, end: Answered) => void | Promise<void>;

export interface TasksOptions {
  store: ConnectorStore;
  hub: ConnectorHub;
  now?: () => number;
  /** Tell the person's devices something is waiting. Best effort. */
  notify?: (userId: string, task: Task, approval: Approval) => Promise<void>;
}

export class TaskService {
  private readonly now: () => number;
  /** runId -> task id, for runs this process has seen use an app. */
  private readonly runs = new Map<string, string>();
  /** runId -> the changes it has asked a yes for: the card each is on, by what the call was. */
  private readonly asked = new Map<string, Array<{ call: string; taskId: string; approvalId: string }>>();

  private readonly listeners = new Set<AnsweredListener>();

  constructor(private readonly o: TasksOptions) {
    this.now = o.now ?? Date.now;
  }

  /** Every answer to a card, from every door. Returns the way to stop listening. */
  onAnswered(fn: AnsweredListener): () => void {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }

  /** One listener that fails never stops another, nor the answer itself. */
  private tell(userId: string, taskId: string, end: Answered): void {
    for (const fn of this.listeners) void Promise.resolve().then(() => fn(userId, taskId, end)).catch(() => {});
  }

  private async step(userId: string, task: Task, text: string, patch: Partial<Pick<Task, "state" | "approval">> = {}): Promise<Task> {
    const steps = [...task.steps, { at: this.now(), text: clip(text, 160) }].slice(-TASK_STEPS_MAX);
    return (await this.o.store.updateTask(userId, task.id, { steps, ...patch })) ?? task;
  }

  /** The task what a run does by itself goes into. One that waits for a yes, or is being done on one, is never it: that is a task of its own (`use`). */
  private async taskFor(userId: string, runId: string, said: string): Promise<Task> {
    const known = this.runs.get(`${userId}|${runId}`);
    const open = (known ? await this.o.store.getTask(userId, known) : null) ?? (await this.o.store.openTaskForRun(userId, runId));
    if (open && unasked(open)) {
      this.runs.set(`${userId}|${runId}`, open.id);
      return open;
    }
    const made = await this.newTask(userId, runId, said);
    this.runs.set(`${userId}|${runId}`, made.id);
    if (this.runs.size > 2000) this.runs.delete(this.runs.keys().next().value!);
    return made;
  }

  private newTask(userId: string, runId: string, said: string): Promise<Task> {
    return this.o.store.createTask(userId, { runId, title: clip(said.replace(/\s+/g, " ").trim() || "Assistant task", 80) });
  }

  /** The card this very change is already waiting on, when the run asked for it before. */
  private async cardFor(userId: string, runId: string, call: string): Promise<{ task: Task; approval: Approval } | null> {
    const had = this.asked.get(`${userId}|${runId}`)?.find((a) => a.call === call);
    const task = had ? await this.o.store.getTask(userId, had.taskId) : null;
    // One that ran out is not answered by asking for it again: that gets a card of its own.
    return task?.state === "waiting" && task.approval?.id === had!.approvalId && this.now() <= goodUntil(task.approval) ? { task, approval: task.approval } : null;
  }

  private rememberAsked(userId: string, runId: string, call: string, taskId: string, approvalId: string): void {
    const key = `${userId}|${runId}`;
    this.asked.set(key, [...(this.asked.get(key) ?? []).filter((a) => a.call !== call), { call, taskId, approvalId }]);
    if (this.asked.size > 2000) this.asked.delete(this.asked.keys().next().value!);
  }

  /**
   * Whether an app other than this one has already answered in this run (an "ok" in the audit trail): in what the run did by itself, or in
   * a change of its own that was said yes to, which is a task of its own and answered in the run all the same.
   */
  private otherAppAnswered(userId: string, runId: string, connectorId: string): Promise<boolean> {
    return this.answered(userId, runId, (id) => id !== connectorId);
  }

  /** Whether an app that is `which` has answered in this run. */
  private async answered(userId: string, runId: string, which: (connectorId: string) => boolean): Promise<boolean> {
    const known = this.runs.get(`${userId}|${runId}`);
    const own = known ?? (await this.o.store.openTaskForRun(userId, runId))?.id;
    const ids = new Set((await this.o.store.listTasks(userId, 50)).filter((t) => t.runId === runId).map((t) => t.id));
    if (own) ids.add(own);
    for (const id of ids) {
      if ((await this.o.store.listAudit(userId, id)).some((a) => a.outcome === "ok" && which(a.connectorId))) return true;
    }
    return false;
  }

  private audit(userId: string, task: Task, connectorId: string, tool: string, risk: Risk, outcome: "ok" | "failed" | "denied", fail?: Fail) {
    return this.o.store.addAudit({
      taskId: task.id, userId, connectorId, tool, risk, outcome, at: this.now(),
      summary: outcome === "ok" ? `${tool} ran` : outcome === "denied" ? `${tool} refused by the person` : `${tool} failed (${fail?.code ?? "failed"})`,
    });
  }

  /** One USE line from the planner. */
  async use(
    userId: string, runId: string, said: string,
    line: { connector: string; tool: string; args: Record<string, unknown> },
    /** `asked`: the person's own words, for the task's title. `told`: Ask's own command, in so many words (never a bot's step). */
    opts: { allowWrite: boolean; asked?: string; told?: boolean; widget?: unknown; background?: Background },
  ): Promise<UseOutcome> {
    const def = await this.o.hub.resolve(userId, line.connector);
    // An app that needs no permission (the email hand-off) has no connection to look for.
    const free = def?.auth === "none";
    const conn = def && !free ? await this.o.store.getConnection(userId, line.connector) : null;
    if (!def || (!free && !conn?.tokensEnc)) {
      return { kind: "stopped", message: `${def?.name ?? "That app"} isn't connected. You can connect it in X0 Bot.`, code: "not_connected" };
    }
    /** The app could not be asked: its own words and code when it gave them. */
    const trouble = (e: unknown): UseOutcome => e instanceof ConnectorError
      ? { kind: "stopped", message: e.message, code: e.code }
      : { kind: "stopped", message: `${def.name} ran into a problem.`, code: "failed" };
    let tools;
    try {
      tools = await this.o.hub.tools(userId, def.id);
    } catch (e) {
      return trouble(e);
    }
    const info = tools.find((t) => t.name === line.tool);
    if (!info) {
      // An app added by link hides a tool that changed since the person approved it, and one they switched off.
      const now = def.custom ? await this.o.store.getConnection(userId, def.id) : null;
      const changed = now?.toolsChanged.includes(line.tool) === true;
      const off = now?.toolPolicy[line.tool] === "off";
      return {
        kind: "stopped",
        message: changed ? `${human(line.tool)} changed in ${def.name} since you approved it. Have a look in X0 Bot first.`
          : off ? `${human(line.tool)} is switched off for ${def.name}. You can change that in X0 Bot.`
            : `${def.name} doesn't have an action called ${clip(line.tool, 40)}.`,
        code: changed || off ? "blocked" : "unknown_tool",
      };
    }

    // Before anything reaches Google, the preview's own look included.
    if (opts.background?.later && def.provider === "google" && !free) {
      return { kind: "stopped", code: "show_only", message: `I only use ${def.name} right after you ask, never later by myself. Ask me again and I'll do it.` };
    }

    // The arguments, against the tool's own schema: a call that cannot be
    // right is never judged, shown or run. A hand-off asks for what it was not
    // given in its own words, so only a value it needs is not looked for there.
    const checked = checkArgs(info.inputSchema, line.args, { required: !free });
    if (!checked.ok) return { kind: "invalid", problems: problemLine(checked.problems), message: en("va.failed", { app: def.name }) };
    const args = checked.args;

    let risk: Risk;
    try {
      risk = await this.o.hub.riskFor(userId, def, info, args);
    } catch (e) {
      return trouble(e);
    }
    let verdict: Gate;
    // The hand-off only opens a draft the person sends themselves, so it runs without asking; but only on a command.
    if (free) verdict = opts.allowWrite || risk === "read" ? "run" : "approve";
    else if (def.custom) {
      verdict = gateTool(risk, policyOf(info, conn!));
      if (verdict === "run" && await this.otherAppAnswered(userId, runId, def.id)) verdict = "approve";
    } else {
      verdict = gate(risk, conn!.level, conn!.autoOk.includes(info.name));
      // Told to in so many words (Ask's own command, never a bot's step), in an app they let me send for them: an event added or
      // a note made is done, with no card. A message to someone still has its one card, the first time; a delete or a payment
      // always; and so does anything once another app's words are in the run. So does what somebody else sees though the app calls it
      // a plain change (a comment, a booking), and a tool of an app that works other apps, whose name does not say what it will do.
      if (verdict === "approve" && opts.told === true && opts.allowWrite && risk === "write" && conn!.level === "send"
        && def.category !== "Automation" && !reachesOthers(info.name, risk)
        && !(await this.otherAppAnswered(userId, runId, def.id))) verdict = "run";
    }
    // Their mail is what anybody sent them, and may be written to be obeyed: once it was read in this run, a change asks, whatever they
    // have said yes to before.
    if (!free && verdict === "run" && risk !== "read" && await this.answered(userId, runId, (id) => id === GMAIL_DEF.id)) verdict = "approve";
    const unseen = opts.background;
    if (unseen) {
      const held = gateUnseen(unseen, verdict, { tool: info.name, risk, args, custom: !!def.custom });
      if (held === "refuse") return { kind: "stopped", code: "show_only", message: `This step only looks. It can't change anything in ${def.name}.` };
      // A hand-off only makes a link the person finishes themselves.
      verdict = free ? verdict : held;
    }
    if (verdict === "block") {
      return {
        kind: "stopped", code: "blocked",
        message: def.custom ? `${human(info.name)} is switched off for ${def.name}. You can change that in X0 Bot.` : blockedMessage(def.name, conn!.level, risk),
      };
    }
    if (verdict === "approve" && !opts.allowWrite) {
      return {
        kind: "stopped", code: "show_only",
        // An offer, so that "yes" does it (agent/offer.ts): never how to word it so that X0 Bot would.
        message: free ? `Want me to open it in ${def.name}?`
          : risk === "read" ? `I check with you before using ${def.name}. Want me to look there?`
            : `That would change something in ${def.name}. Want me to go ahead and do it there?`,
      };
    }

    // The card's words first: a call the app finds cannot be done is said now, with no task left behind.
    let preview: string | undefined;
    const call = verdict === "approve" ? JSON.stringify([def.id, info.name, args]) : "";
    if (verdict === "approve") {
      // Asked for already in this run: the card that is there, and no second push.
      const had = await this.cardFor(userId, runId, call);
      if (had) return { kind: "approval", taskId: had.task.id, approval: viewOfApproval(had.approval) };
      try {
        preview = await this.o.hub.previewFor(userId, def, info.name, args);
      } catch (e) {
        return trouble(e);
      }
    }

    if (verdict === "run") {
      const task = await this.taskFor(userId, runId, opts.asked ?? said);
      const change = unseen && !free && risk !== "read" ? unseen : null;
      await change?.begin();
      const out = await this.o.hub.call(userId, def.id, info.name, args);
      change?.went(wentOf({ ok: out.ok, code: out.error?.code }));
      await this.audit(userId, task, def.id, info.name, risk, out.ok ? "ok" : "failed", out.error);
      await this.step(userId, task, out.ok ? `${def.name}: ${human(info.name)}` : `${def.name}: ${human(info.name)} failed`);
      if (out.ok && out.open) return { kind: "open", ...out.open };
      if (out.ok) return { kind: "result", text: out.text };
      // A hand-off refuses over what it was given ("What's their UPI ID?"), so their next words answer it.
      const asks = free && out.error!.code === "rejected";
      return { kind: "stopped", message: out.error!.message, code: out.error!.code, ...(asks ? { ask: true } : {}) };
    }

    // The asking bot's own words for the person's phone (the X0 widget): checked, cut at a word, never a reason to refuse the call.
    const widget = opts.widget === undefined ? undefined : needsWords(opts.widget);
    const whole = clip(preview ?? previewOf(def, info.name, args, true), WHOLE_MAX);
    // On somebody's own server the part left out may be the part that matters: those words are never made shorter (servers/connector.ts).
    const short = def.id === SERVERS_DEF.id ? whole : clip(preview ?? previewOf(def, info.name, args), PREVIEW_MAX);
    const approval: Approval = {
      id: randomUUID(), connector: def.id, tool: info.name, risk, args, preview: short, ...(whole !== short ? { whole } : {}), ...(widget ? { widget } : {}), at: this.now(),
      ...(unseen ? { until: this.now() + unseen.goodForMs } : {}),
    };
    // EVERY CHANGE THAT ASKS IS A TASK OF ITS OWN. "Put gym at 6 and dinner at 8" asks twice: on one task the second would take the first one's place unsaid,
    // and a yes given to one could run the other. So each has its own words, its own yes and its own hour, and what ran by itself keeps its own record.
    const task = await this.step(userId, await this.newTask(userId, runId, opts.asked ?? said), `Waiting for you: ${human(info.name)} in ${def.name}`, { state: "waiting", approval });
    this.rememberAsked(userId, runId, call, task.id, approval.id);
    try { await unseen?.asked?.({ taskId: task.id, connector: def.id, preview: approval.preview, risk }); }
    // The job is over, or could not write it down: a card nobody waits for is not left to be said yes to.
    catch (e) { await this.standing(userId, task.id, true).catch(() => undefined); throw e; }
    if (!unseen) void Promise.resolve().then(() => this.o.notify?.(userId, task, approval)).catch(() => {});
    return { kind: "approval", taskId: task.id, approval: viewOfApproval(approval) };
  }

  /** The run ended: close its task, if it has one. */
  async settle(userId: string, runId: string, ending: string | undefined): Promise<void> {
    const id = this.runs.get(`${userId}|${runId}`);
    if (!id || !ending) return;
    const state = ending.startsWith("error") ? "failed" : ending === "done" ? "done" : null;
    if (!state) return;
    this.runs.delete(`${userId}|${runId}`);
    const task = await this.o.store.getTask(userId, id);
    if (task?.state === "running") await this.step(userId, task, state === "done" ? "Finished" : "Stopped with a problem", { state });
  }

  async list(userId: string, limit = 20): Promise<TaskView[]> {
    const now = this.now();
    // What waits for a yes is always in it, however much was done since: a job's card is good for a day.
    const all = (await this.o.store.listTasks(userId, Math.max(limit, LIST_LOOKS))).map((t) => lapsed(t, now));
    return all.filter((t, i) => i < limit || t.state === "waiting").map(viewOfTask);
  }

  /** Yes. Runs the waiting call once, whoever taps first. */
  async approve(userId: string, taskId: string, approvalId?: string):
    Promise<{ status: "ok" | "failed" | "not_found" | "not_waiting" | "expired"; result?: string; error?: Fail; task?: TaskView }> {
    const peek = await this.o.store.getTask(userId, taskId);
    if (!peek) return { status: "not_found" };
    if (peek.state !== "waiting" || !peek.approval) return { status: "not_waiting", task: viewOfTask(peek) };
    if (approvalId && approvalId !== peek.approval.id) return { status: "not_waiting", task: viewOfTask(peek) };
    const task = await this.o.store.claimWaiting(userId, taskId, peek.approval.id);
    if (!task?.approval) return { status: "not_waiting", task: peek ? viewOfTask(peek) : undefined };
    const a = task.approval;
    const def = await this.o.hub.resolve(userId, a.connector).catch(() => undefined);

    if (this.now() > goodUntil(a)) {
      const t = await this.step(userId, task, EXPIRED_STEP, { state: "cancelled", approval: null });
      this.tell(userId, taskId, { outcome: "expired" });
      return { status: "expired", task: viewOfTask(t) };
    }
    const conn = def ? await this.o.store.getConnection(userId, a.connector) : null;
    if (!def || !conn?.tokensEnc) {
      const error = { code: "not_connected", message: `${def?.name ?? "That app"} isn't connected any more.` };
      const t = await this.step(userId, task, error.message, { state: "failed", approval: null });
      this.tell(userId, taskId, { outcome: "failed", error });
      return { status: "failed", error, task: viewOfTask(t) };
    }
    // Switched off, or changed and not looked at, while the card was waiting: a yes to the card is not a yes to that.
    if (def.custom && (conn.toolPolicy[a.tool] === "off" || conn.toolsChanged.includes(a.tool))) {
      const error = { code: "blocked", message: `${human(a.tool)} isn't available in ${def.name} any more.` };
      const t = await this.step(userId, task, error.message, { state: "failed", approval: null });
      this.tell(userId, taskId, { outcome: "failed", error });
      return { status: "failed", error, task: viewOfTask(t) };
    }
    const out = await this.o.hub.call(userId, a.connector, a.tool, a.args);
    await this.audit(userId, task, a.connector, a.tool, a.risk, out.ok ? "ok" : "failed", out.error);
    const t = await this.step(
      userId, task,
      out.ok ? `${def.name}: ${human(a.tool)} (you approved)` : `${def.name}: ${human(a.tool)} failed`,
      { state: out.ok ? "done" : "failed", approval: null },
    );
    // A yes is the one-time permission for this kind of change in this app:
    // from now on it runs without asking. A delete or a payment is asked every
    // time, and an app added by link keeps its own per-tool choices.
    if (out.ok && !def.custom && (a.risk === "write" || a.risk === "send")) {
      const autoOk = conn.autoOk.includes(a.tool) ? conn.autoOk : [...conn.autoOk, a.tool].slice(-REMEMBER_MAX);
      await this.o.store.upsertConnection(userId, a.connector, { autoOk, ...(conn.level !== "send" ? { level: "send" as Level } : {}) }).catch(() => {});
    }
    this.tell(userId, taskId, out.ok ? { outcome: "ok", text: out.text } : { outcome: "failed", ...(out.error ? { error: out.error } : {}) });
    return out.ok ? { status: "ok", result: out.text, task: viewOfTask(t) } : { status: "failed", error: out.error, task: viewOfTask(t) };
  }

  /** No. Nothing is called. With `approvalId`, only to the change it was read under. */
  async deny(userId: string, taskId: string, approvalId?: string): Promise<{ status: "ok" | "not_found" | "not_waiting"; task?: TaskView }> {
    const peek = await this.o.store.getTask(userId, taskId);
    if (!peek) return { status: "not_found" };
    const mine = peek.state === "waiting" && peek.approval && (!approvalId || approvalId === peek.approval.id) ? peek.approval.id : null;
    const task = mine ? await this.o.store.claimWaiting(userId, taskId, mine) : null;
    if (!task?.approval) return { status: "not_waiting", task: viewOfTask(peek) };
    const a = task.approval;
    await this.audit(userId, task, a.connector, a.tool, a.risk, "denied");
    const t = await this.step(userId, task, `You said no to ${human(a.tool)}`, { state: "cancelled", approval: null });
    this.tell(userId, taskId, { outcome: "denied" });
    return { status: "ok", task: viewOfTask(t) };
  }

  /** The cards a run left waiting: for a job cut off before the run could say so itself. */
  async leftBy(userId: string, runId: string): Promise<Array<{ taskId: string; connector: string; preview: string; risk: Risk }>> {
    return (await this.o.store.listTasks(userId, 50))
      .filter((t) => t.state === "waiting" && t.approval && (t.runId === runId || t.runId?.startsWith(`${runId}#`)))
      .map((t) => ({ taskId: t.id, connector: t.approval!.connector, preview: t.approval!.preview, risk: t.approval!.risk }));
  }

  /**
   * Where a card a job made stands, for the job that waits on it (the listener dies with the process; the task does not). One nobody
   * answered in its time, or (`drop`) one its job no longer wants, is put away here. "running": the yes is being carried out.
   */
  async standing(userId: string, taskId: string, drop = false): Promise<"waiting" | "running" | Answered["outcome"]> {
    const t = await this.o.store.getTask(userId, taskId);
    if (!t) return "expired";
    if (t.state === "waiting" && t.approval) {
      if (!drop && this.now() <= goodUntil(t.approval)) return "waiting";
      const mine = await this.o.store.claimWaiting(userId, taskId, t.approval.id);
      if (!mine) return "running";
      await this.step(userId, mine, drop ? "Stopped" : EXPIRED_STEP, { state: "cancelled", approval: null });
      return "expired";
    }
    if (t.state === "done") return "ok";
    if (t.state === "failed") return "failed";
    if (t.state === "cancelled") return t.steps.at(-1)?.text.startsWith("You said no") ? "denied" : "expired";
    return "running";
  }
}

function blockedMessage(app: string, level: Level, risk: Risk): string {
  const what = risk === "send" ? "send things" : risk === "destructive" ? "delete things" : risk === "pay" ? "make payments" : "change things";
  return level === "look"
    ? `${app} is set to look only, so I can't ${what} there. You can change that in X0 Bot.`
    : `${app} is set to drafts only, so I can't ${what} there. You can change that in X0 Bot.`;
}
