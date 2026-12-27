/**
 * WHAT IS GOING ON RIGHT NOW: the person's bots, which are working, what needs them, the week, the usage meter.
 *
 * Every Bots app screen gets this (ctx.live): the tab bar and the sidebar draw it, and Home is mostly it. It is read
 * through BotsDeps, which the server builds per request from the real services (deps.ts) and a test or the render
 * check builds from fakes (fixtures.ts). `liveFrom` turns what the deps returned into the model, with no I/O, so
 * it is tested directly.
 *
 * What feeds what (all real records):
 *   bots        GET /v1/bots's list (BOTS on), else the four built-ins
 *   working     a Xode job that is queued / running / waiting for a computer; a connected-app task that is running
 *   needs you   a Xode job waiting for the person's answer (its question and options) or yes; a task waiting for approval
 *   the week    jobs and tasks that ended done since Monday, and the minutes writing by voice saved (history stats)
 *   spend       ours, never drawn: what the month's jobs spent, against DEFAULT_MONTH_BUDGET_PAISE; with the You tab's source set
 *               (setSpendSource, src/you), the month over every bot's records
 *   usage       the usage meter (src/you/usage.ts): this stretch and this month as fractions used, near or out, when the stretch resets. The
 *               You tab's ring draws the stretch. Unknown without the You tab's source (tests, the render check): the jobs' month as a fraction
 */
import type { ActionSpec } from "../../../../shared/types/sdui.js";
import type { GatewayDeps } from "../../code/brain/gateway.js";
import type { CallFn } from "../../code/work/model.js";
import type { TabLive } from "./glyphs.js";
import { SERVERS_DEF } from "../../connectors/catalog.js";
import { SCREENS } from "./ids.js";
import { BUILTIN_SLUGS, botLook, type BotLook } from "./palette.js";
import { WIDGET_LIMITS, clauseOf, cutAtWord, type NeedsWords } from "../../widgets/botWords.js";
import { loadShare, planAskNeeds, type PlanShareAsk } from "./planShare.js";

// ------------------------------------------------------------------ what the deps return

/** A bot, as the list gives it. `colour` is a palette name (moss, clay…). */
export interface BotLite {
  slug: string;
  name: string;
  colour: string;
  purpose: string;
  builtin: boolean;
  /** A made bot's Blip (bots/blueprint look): its character and what its card plays. */
  look?: { avatar: string; moment: string; work: string };
}

/** A Xode job: its state, and the question its agent is waiting on (if any). */
export interface JobLite {
  id: string;
  task: string;
  state: "queued" | "running" | "waiting_for_compute" | "waiting_for_you" | "paused" | "done" | "failed" | "cancelled";
  waitingOn: "paid" | "commit" | "answer" | "approval" | "budget" | null;
  /** `widget`: the question's own short words for the X0 widget (ask_user short / short_options), checked (widgets/botWords.ts). */
  question?: { text: string; options?: string[]; widget?: NeedsWords };
  /** The agent's phase (code/agent/types.ts PHASES), when it has one: the stage the widget and the Live Activity show. */
  phase?: string;
  /** When the agent was handed the job (epoch ms). */
  startedAt?: number;
  /** The pull request it opened. */
  pr?: { number: number; url: string };
  /** What it finished, in its own short words (done{short}), for the widget. */
  result?: string;
  /** In plain words, why it is waiting or why it ended badly. */
  reason?: string;
  /** A helper of a team's lead (code/team): its lead is the job a person follows. */
  helper?: boolean;
  /** The approval waiting on a yes (a plan, a commit): what it is about, in a line. */
  approval?: { summary: string };
  spentPaise: number;
  createdAt: number;
  updatedAt: number;
}

/** A connected-app task (connectors/tasks.ts TaskView, narrowed). */
export interface TaskLite {
  id: string;
  state: "running" | "waiting" | "done" | "failed" | "cancelled";
  title: string;
  /** Waiting for the person's yes: which app, which approval, what it would do. */
  approval?: { id: string; connector: string; preview: string; risk?: string };
  createdAt: number;
  updatedAt: number;
}

/**
 * The reads a Bots app screen may make, for ONE signed-in person. Built per request (deps.ts) or from fakes
 * (fixtures.ts). Every read may fail; liveFrom draws what it has.
 */
export interface BotsDeps {
  bots(): Promise<BotLite[]>;
  jobs(): Promise<JobLite[]>;
  tasks(): Promise<TaskLite[]>;
  /** Minutes writing by voice saved in the last seven days (history stats). 0 when unknown. */
  minutesSaved(): Promise<number>;
  /** Ours, in paise: the yardstick for the jobs' month when the usage meter is not known. Never shown. */
  budgetPaise(): Promise<number>;
  now(): number;
  /**
   * Any of the app's own routes, as the signed-in person ("GET", "/v1/bots/plan/memory"). A screen's `load` reads
   * what it needs through this, so a new screen needs no new plumbing. Throws on a non-2xx answer (`status` on the error).
   */
  api<T = unknown>(method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: unknown): Promise<T>;
  /**
   * The model door for A SCREEN NOBODY BUILT (src/drawn/draw.ts, docs/screen-draw.md), and what it may spend. The route
   * supplies it; absent — every test, the render check, every caller that has not been given one — an id with no builder is the
   * "coming soon" it has always been. A built screen never reaches it.
   */
  drawn?: { call?: CallFn; gateway?: GatewayDeps; leftPaise: number; signal?: AbortSignal };
}

/** 50,000 paise a month: ours, the yardstick for the jobs' month when the usage meter is not known. Never shown. */
export const DEFAULT_MONTH_BUDGET_PAISE = 50_000;

/** The usage meter, as every screen gets it: fractions used (0.64 is 64%), near or out, and when this stretch resets. Never an amount. */
export interface UsageLive { used: number; month: number; state: "ok" | "near" | "out"; resetsAt: number | null; windows: boolean }

/**
 * The month over every bot (Xode's jobs and the other bots' answers) and the usage meter, from the You tab's records (src/you;
 * routes/bots/botsYou.ts sets it when the server starts). Read through the person's own `api`. Unset (tests, the render check) or failing: the
 * jobs' month against deps.budgetPaise(), as before.
 */
export type SpendSource = (deps: BotsDeps, tzOffsetMinutes: number) => Promise<{ limitPaise: number; monthPaise: number; usage?: UsageLive } | null>;
let spendSource: SpendSource | null = null;
export function setSpendSource(s: SpendSource | null): void { spendSource = s; }

// ------------------------------------------------------------------ the model

export type BotState = "needs" | "working" | "idle";

export interface LiveBot extends BotLook {
  slug: string;
  name: string;
  builtin: boolean;
  /** needs if anything of its needs the person, else working if it is busy, else idle. */
  state: BotState;
  /** Busy right now (a bot can be busy AND waiting on the person: Home's Xode is both). */
  working: boolean;
  /** How many of its things wait on the person. */
  needs: number;
  /** What it is doing ("fixing cart"), when working. */
  doing?: string;
  purpose: string;
  /** A made bot's Blip (bots/blueprint look). */
  look?: { avatar: string; moment: string; work: string };
}

export interface Choice {
  label: string;
  /** primary (one per card), secondary (outline), quiet (text only). */
  kind: "primary" | "secondary" | "quiet";
  action: ActionSpec;
}

/** One thing that needs the person: a question with its choices, or a yes. */
export interface NeedsItem {
  id: string;
  /** The bot it is from (its slug, or "tailzu"). */
  bot: string;
  botName: string;
  color: string;
  question: string;
  /** A line under the question (what a yes would do). */
  detail?: string;
  choices: Choice[];
  at: number;
}

export interface WorkingItem {
  id: string;
  bot: string;
  title: string;
  at: number;
}

export interface BotsLive {
  /** Needs-you first, then working, then the built-ins in their order, then the person's own. */
  bots: LiveBot[];
  needs: NeedsItem[];
  working: WorkingItem[];
  week: { done: number; minutesSaved: number };
  /** Ours: never drawn (the screens show `usage`). */
  spend: { monthPaise: number; budgetPaise: number };
  usage: UsageLive;
  /** What the living tab icons and the sidebar show (glyphs.ts). */
  tab: TabLive;
  /** "Good morning" / "Good afternoon" / "Good evening", in the person's own day. */
  greeting: string;
  now: number;
}

// ------------------------------------------------------------------ reading

/** Reads everything at once; a read that fails counts as empty. `userId` only stages sharing a plan (PLAN_SHARE_USERS). */
export async function loadLive(deps: BotsDeps, tzOffsetMinutes = 0, userId?: string | null): Promise<BotsLive> {
  const safe = <T>(p: Promise<T>, empty: T): Promise<T> => p.catch(() => empty);
  const [bots, jobs, tasks, saved, budget, stored, share] = await Promise.all([
    safe(deps.bots(), [] as BotLite[]), safe(deps.jobs(), [] as JobLite[]), safe(deps.tasks(), [] as TaskLite[]),
    safe(deps.minutesSaved(), 0), safe(deps.budgetPaise(), DEFAULT_MONTH_BUDGET_PAISE),
    spendSource ? safe(spendSource(deps, tzOffsetMinutes), null) : Promise.resolve(null),
    // Sharing a plan (planShare.ts): nothing is read at all while PLAN_SHARE is off, so every screen costs what it cost before.
    safe(loadShare(deps, userId), undefined),
  ]);
  return liveFrom({
    bots, jobs, tasks, minutesSaved: saved, budgetPaise: budget, now: deps.now(), tzOffsetMinutes, ...(stored ? { stored } : {}),
    ...(share ? { planShare: { canShare: share.canShare, asks: share.asks } } : {}),
  });
}

const ACTIVE_JOB = new Set<JobLite["state"]>(["queued", "running", "waiting_for_compute"]);

/** Which bot a connected app's task belongs to: the built-in whose skills name the app, else Tailzu itself. */
export const CONNECTOR_BOT: Record<string, string> = {
  "google-calendar": "plan", "google-tasks": "plan", maps: "travel", booking: "travel",
};

/**
 * A job's task, as a short "doing" line: the first clause, lower-cased, at most 28 characters, cut at a word ("…" only when cut; the widget
 * contract, widgets/botWords.ts). A first clause that is one word longer than that reads whole words or nothing: "" (the caller's fill-in).
 */
export function doingLine(task: string): string {
  return cutAtWord(clauseOf(task), WIDGET_LIMITS.doing);
}

/** Monday 00:00 of the person's week, and the 1st of their month, as epoch ms. */
export function weekAndMonthStart(now: number, tzOffsetMinutes: number): { week: number; month: number } {
  const local = new Date(now + tzOffsetMinutes * 60_000);
  const midnight = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  const sinceMonday = (local.getUTCDay() + 6) % 7;
  const week = midnight - sinceMonday * 86_400_000 - tzOffsetMinutes * 60_000;
  const month = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - tzOffsetMinutes * 60_000;
  return { week, month };
}

function greetingAt(now: number, tzOffsetMinutes: number): string {
  const h = new Date(now + tzOffsetMinutes * 60_000).getUTCHours();
  return h < 5 ? "Good evening" : h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

/** The choices for a job's question: its options (two at most, the first primary), then "You decide". */
function jobChoices(job: JobLite): Choice[] {
  const answer = (text: string): ActionSpec => ({
    kind: "callEndpoint", method: "POST", path: `/v1/code/jobs/${job.id}/answer`, body: { answer: text },
    onSuccess: { kind: "sequence", actions: [{ kind: "toast", message: "Sent to Xode" }, { kind: "refresh" }] },
    // The server's reason when it gave one (the app keeps it at lastError: the AI permission, a blocked post), else the plain line.
    onError: { kind: "condition", if: { truthy: "lastError.message" }, then: { kind: "toast", message: "$state.lastError.message", tone: "error" }, else: { kind: "toast", message: "Couldn't send that. Try again.", tone: "error" } },
  });
  const opts = (job.question?.options ?? []).filter((o) => o.trim()).slice(0, 2);
  if (!opts.length) {
    return [{ label: "Answer", kind: "primary", action: { kind: "navigate", screenId: SCREENS.codeJob, params: { id: job.id } } }];
  }
  return [
    ...opts.map((o, i): Choice => ({ label: o, kind: i === 0 ? "primary" : "secondary", action: answer(o) })),
    { label: "You decide", kind: "quiet", action: answer("You decide. Pick what fits the code best and say which you chose.") },
  ];
}

/** What to say once a yes was carried out (POST /v1/tasks/:id/approve, its answer kept at `said`). */
export const approvedToast = (ok: string): ActionSpec => ({
  kind: "condition", if: { falsy: "said.ok" }, then: { kind: "toast", message: "The app didn't take it, so nothing was done.", tone: "error" }, else: { kind: "toast", message: ok },
});

/** What a card in a list shows whole on the narrowest phone (kit.ts needsCard: two lines). */
const ON_TWO_LINES = 80;

function taskChoices(task: TaskLite): Choice[] {
  const call = (verb: "approve" | "deny", ok: string): ActionSpec => ({
    kind: "callEndpoint", method: "POST", path: `/v1/tasks/${task.id}/${verb}`,
    ...(verb === "approve" ? { body: { approvalId: task.approval!.id } } : {}),
    // A yes that the app then refused answers 200 with ok false: it is never called done.
    ...(verb === "approve" ? { assignTo: "said" } : {}),
    onSuccess: { kind: "sequence", actions: [verb === "approve" ? approvedToast(ok) : { kind: "toast", message: ok }, { kind: "refresh" }] },
    onError: { kind: "toast", message: "Couldn't do that. Try again.", tone: "error" },
  });
  // A yes for a server is given under the whole command. The lists and answers these buttons are in cut long words short, so from there a
  // long one is read first, on the page that shows all of it.
  if (task.approval!.connector === SERVERS_DEF.id && task.approval!.preview.length > ON_TWO_LINES) {
    return [
      { label: "Read it first", kind: "primary", action: { kind: "navigate", screenId: SCREENS.approve, params: { task: task.id } } },
      { label: "No", kind: "secondary", action: call("deny", "Left it") },
    ];
  }
  return [
    { label: "Yes, do it", kind: "primary", action: call("approve", "Done") },
    { label: "No", kind: "secondary", action: call("deny", "Left it") },
  ];
}

export interface LiveInput {
  bots: BotLite[];
  jobs: JobLite[];
  tasks: TaskLite[];
  minutesSaved: number;
  budgetPaise: number;
  now: number;
  tzOffsetMinutes?: number;
  /** The month over every bot and the usage meter (SpendSource), when known: they win over budgetPaise and the jobs' sum. */
  stored?: { limitPaise: number; monthPaise: number; usage?: UsageLive };
  /**
   * Sharing a plan (planShare.ts), when PLAN_SHARE is on: the asks waiting on this person, and whether they have a plan of
   * their own to say yes with. Absent — which is every request while the switch is off — adds nothing anywhere.
   */
  planShare?: { canShare: boolean; asks: readonly PlanShareAsk[] };
}

/** The model from what the deps returned. Pure. */
export function liveFrom(i: LiveInput): BotsLive {
  const tz = i.tzOffsetMinutes ?? 0;
  const { week, month } = weekAndMonthStart(i.now, tz);
  // The four built-ins are always there, even with the bots platform off or its read failed.
  const listed = new Map(i.bots.map((b) => [b.slug, b]));
  const bots: BotLite[] = [
    ...BUILTIN_SLUGS.map((s) => listed.get(s) ?? builtinLite(s)),
    ...i.bots.filter((b) => !BUILTIN_SLUGS.includes(b.slug as (typeof BUILTIN_SLUGS)[number])),
  ];
  const look = (slug: string, colour?: string) => botLook(slug, colour);
  const nameOf = (slug: string) => bots.find((b) => b.slug === slug)?.name ?? (slug === "tailzu" ? "X0" : slug);

  // The month and the meter are worked out first, because a plan ask says how much of this month is left (planShare.ts).
  const monthPaise = i.stored && Number.isFinite(i.stored.monthPaise) ? Math.max(0, Math.round(i.stored.monthPaise))
    : i.jobs.filter((j) => j.updatedAt >= month).reduce((n, j) => n + Math.max(0, j.spentPaise || 0), 0);
  const budgetPaise = i.stored && i.stored.limitPaise > 0 ? i.stored.limitPaise : i.budgetPaise > 0 ? i.budgetPaise : DEFAULT_MONTH_BUDGET_PAISE;
  const usage: UsageLive = i.stored?.usage && Number.isFinite(i.stored.usage.used) ? i.stored.usage
    : { used: monthPaise / budgetPaise, month: monthPaise / budgetPaise, state: monthPaise >= budgetPaise ? "out" : monthPaise >= budgetPaise * 0.8 ? "near" : "ok", resetsAt: null, windows: false };

  const needs: NeedsItem[] = [];
  const working: WorkingItem[] = [];
  for (const j of i.jobs) {
    if (j.state === "waiting_for_you" && (j.waitingOn === "answer" || j.waitingOn === "approval") && (j.question || j.approval)) {
      needs.push({
        id: `job:${j.id}`, bot: "code", botName: nameOf("code"), color: look("code").color,
        question: j.question?.text ?? j.approval!.summary,
        ...(j.question ? {} : { detail: doingLine(j.task) }),
        choices: j.question ? jobChoices(j) : [{ label: "Look and decide", kind: "primary", action: { kind: "navigate", screenId: SCREENS.codeJob, params: { id: j.id } } }],
        at: j.updatedAt,
      });
    } else if (ACTIVE_JOB.has(j.state)) {
      working.push({ id: `job:${j.id}`, bot: "code", title: j.task, at: j.updatedAt });
    }
  }
  for (const t of i.tasks) {
    const bot = t.approval ? (CONNECTOR_BOT[t.approval.connector] ?? "tailzu") : "tailzu";
    if (t.state === "waiting" && t.approval) {
      needs.push({
        id: `task:${t.id}`, bot, botName: nameOf(bot), color: look(bot).color,
        question: t.title, detail: t.approval.preview, choices: taskChoices(t), at: t.updatedAt,
      });
    } else if (t.state === "running") {
      working.push({ id: `task:${t.id}`, bot, title: t.title, at: t.updatedAt });
    }
  }
  // The third source: someone asking to be put on this person's plan (planShare.ts). It is a NeedsItem like any other, so
  // the Activity tab, Home's first card and the window all draw it with nothing added to any of them.
  if (i.planShare?.asks.length) {
    needs.push(...planAskNeeds({
      asks: i.planShare.asks, canShare: i.planShare.canShare,
      monthLeftPct: (1 - Math.max(0, Math.min(1, usage.month))) * 100,
      botName: nameOf("tailzu"), color: look("tailzu").color,
    }));
  }
  needs.sort((a, b) => b.at - a.at);
  working.sort((a, b) => b.at - a.at);

  const stateOf = (slug: string): BotState =>
    needs.some((n) => n.bot === slug) ? "needs" : working.some((w) => w.bot === slug) ? "working" : "idle";
  const live: LiveBot[] = bots.map((b) => {
    const state = stateOf(b.slug);
    const w = working.find((x) => x.bot === b.slug);
    return {
      ...look(b.slug, b.colour), slug: b.slug, name: b.name, builtin: b.builtin, state, purpose: b.purpose, ...(b.look ? { look: b.look } : {}),
      working: !!w, needs: needs.filter((n) => n.bot === b.slug).length,
      ...(w && doingLine(w.title) ? { doing: doingLine(w.title) } : {}),
    };
  });
  const rank = (b: LiveBot) => (b.state === "needs" ? 0 : b.state === "working" ? 1 : 2);
  live.sort((a, b) => rank(a) - rank(b) || bots.findIndex((x) => x.slug === a.slug) - bots.findIndex((x) => x.slug === b.slug));

  const done = i.jobs.filter((j) => j.state === "done" && j.updatedAt >= week).length
    + i.tasks.filter((t) => t.state === "done" && t.updatedAt >= week).length;
  // The tab icons' four dots are the first four bots in their own order, so a dot never moves when a bot gets busy.
  const tab: TabLive = {
    dots: bots.slice(0, 4).map((b) => ({ color: look(b.slug, b.colour).color, working: working.some((w) => w.bot === b.slug) })),
    needs: needs.length,
    ...(live.find((b) => b.working) ? { workingColor: live.find((b) => b.working)!.color } : {}),
    used: usage.used,
  };

  return {
    bots: live, needs, working, tab,
    week: { done, minutesSaved: Math.max(0, Math.round(i.minutesSaved)) },
    spend: { monthPaise, budgetPaise },
    usage,
    greeting: greetingAt(i.now, tz),
    now: i.now,
  };
}

/** The built-ins' own words, for when the bots platform is off (src/bots/builtin.ts is the source when it is on). */
const BUILTIN_LITE: Record<(typeof BUILTIN_SLUGS)[number], { name: string; purpose: string }> = {
  talk: { name: "Xobe", purpose: "Just talk to it: questions, ideas, writing, working something out, and it looks things up when the answer has to be current." },
  code: { name: "Xode", purpose: "Reads your projects, answers questions about the code, and changes it through pull requests." },
  keybot: { name: "Keylessbord", purpose: "Writes, rewrites and replies in your own voice, in any language you mix." },
  plan: { name: "Nudj", purpose: "Turns a goal into short ordered steps with timings, and puts them on your calendar and task list." },
  travel: { name: "Nomaz", purpose: "Plans trips: routes, stays and timings, with sources." },
};

function builtinLite(slug: (typeof BUILTIN_SLUGS)[number]): BotLite {
  return { slug, ...BUILTIN_LITE[slug], colour: "", builtin: true };
}
