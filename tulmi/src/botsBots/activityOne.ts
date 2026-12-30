/**
 * ACTIVITIES: ONE PIECE OF WORK, WHOLE (its page is experience/bots/screens/bots/activityPage.ts).
 *
 *   readOne(deps, chat, user, id, { now, tz, look })  ->  WorkOne | null
 *   taskOne / runOne / computerOne / didOne / pictureOne / siteOne / codeOne / videoCallOne   the same from one record, for the reader and the tests
 *
 * Most work has a page of its own (a job, a film, a meeting's notes) and its row opens that. These have none anywhere in the app, so what came of them could be
 * seen nowhere: a routine's answer (its own page shows four lines of it), a change made in a connected app, a task done on the computer, what Ask did there, a picture, a page being
 * watched, a video call with X0; and Xode's standing work, which could be stopped nowhere. The row on the list is the same one: it is built by the same rule (activityWork.ts,
 * activityPlan.ts) from the same record.
 *
 * WHAT CAME OF IT, NEVER HOW IT WENT. No list of steps with their times, no words of the chat that asked for it: the answer, the picture, the exact change.
 *
 * Another person's id, or one that is gone, is null: the page says it isn't there.
 */
import type { AuthedUser } from "../auth/supabase.js";
import { signMedia } from "../cinema/media.js";
import { cinemaStore } from "../cinema/store.js";
import { computerTasks } from "../computer/index.js";
import { computerTaskStore, settleTasks, type ComputerTask } from "../computer/tasks.js";
import { secretish } from "../context/keep.js";
import type { Task } from "../connectors/store.js";
import { v, w } from "../experience/say.js";
import { publicOrigin } from "../media/link.js";
import type { RoutineView } from "../routines/service.js";
import type { BotsAreaDeps } from "../routes/bots/botsArea.js";
import { withoutAmounts } from "../shell/parse.js";
import { mayUseCloudBrowser } from "../sites/gate.js";
import { siteStore, type SiteWatch } from "../sites/store.js";
import { planFrom, type PlanCodeSchedule } from "./activityPlan.js";
import { asksOf, type ActivityOptions } from "./activityRead.js";
import type { WorkAsk } from "./activityTalk.js";
import { sumIn } from "./activityWords.js";
import { callKeep, type CallView } from "./callKeep.js";
import { changeWords, named, saidIn, trim, workFrom, type WorkInput, type WorkItem, type WorkVideoCall } from "./activityWork.js";
import type { BotChat } from "./chat.js";
import { readProjects } from "../shell/read.js";

export interface WorkOne {
  /** Its row, as the list has it. */
  item: WorkItem;
  /** What came of it, whole: a routine's answer, the exact change that was agreed to, what was said on the computer. Drawn as it was written. */
  text?: string;
  /** The picture, whole: a full address that opens without a sign-in. */
  picture?: string;
  /** The page on the web it is about, and what has happened there so far, in that page's words. */
  link?: string;
  stages?: Array<{ name: string; when?: string }>;
  /** A routine's schedule in words ("Every Friday at 5 pm"), and whether it (or Xode's standing work) is still on. */
  when?: string;
  on?: boolean;
  /** The job Xode's standing work made last. */
  job?: string;
  /** The app a change was made in, for its own page (what X0 may do there). */
  app?: string;
  /** A video call: its pictures, what was said, the steps shown, and the write-up. */
  call?: CallView;
  /** A job for a computer that waits to hear which: theirs, to press. */
  computers?: Array<{ id: string; name: string }>;
  /** It came to nothing, and can be asked for again: the words to ask with. */
  again?: string;
}

/** The kinds that open here. */
export const ONE_KINDS = ["run", "task", "computer", "did", "picture", "site", "code", "vcall"] as const;
export type OneKind = (typeof ONE_KINDS)[number];
const ONE_ID = new RegExp(`^(${ONE_KINDS.join("|")}):([A-Za-z0-9_-]{1,80})(?::\\d{1,16})?$`);
/** What Ask did on their computer is an "ask:" row like the rest of what was asked for (activityTalk.ts). */
const DID_ID = /^ask:did-([A-Za-z0-9_-]{1,72})$/;
/** "run:<routine>:<when>", "task:<id>", "ask:did-<id>": the kind, and the record's id. */
export function oneId(id: unknown): { kind: OneKind; ref: string } | null {
  if (typeof id !== "string") return null;
  const did = DID_ID.exec(id);
  if (did) return { kind: "did", ref: did[1]! };
  const m = ONE_ID.exec(id);
  return m ? { kind: m[1] as OneKind, ref: m[2]! } : null;
}

/** `over`: what stands behind a route of its own, asked for as this person (activityRead.ts). */
export interface OneContext { now: number; tz: number; look: WorkInput["look"]; over?: ActivityOptions["over"] }

// ===================================================================== each kind, whole

/** Nothing came of it. */
const lost = (item: WorkItem): boolean => item.state === "failed" || item.state === "stopped";

const rowOf = (o: OneContext, rest: Partial<WorkInput>, id: string): WorkItem | null => workFrom({ now: o.now, tz: o.tz, look: o.look, ...rest }).find((x) => x.id === id) ?? null;

/** `words`: the exact change that was asked about, where they were kept. `asked`: what the person said it with, whole, where Talk still has it. */
export function taskOne(t: Task, words: string, app: string | undefined, o: OneContext, asked = ""): WorkOne | null {
  const turns = words ? [{ id: "w", role: "bot" as const, text: "", at: 0, opens: [], paise: 0, approvals: [{ taskId: t.id, connector: "", preview: words }] }] : [];
  const item = rowOf(o, { turns, tasks: [{ id: t.id, state: t.state, title: t.title, steps: t.steps, approval: t.approval, createdAt: t.createdAt, updatedAt: t.updatedAt }] }, `task:${t.id}`);
  if (!item) return null;
  // Whatever its name does not say of what was agreed to: the fields one to a line, as the row that asked had them; or the words as they came, where they
  // could not be told apart or are not its name (they have an amount in them).
  // Of several, only the ones before the last were made: its words are not what was done.
  const half = item.line.some((x) => "w" in x && x.w === "Done in part");
  const change = !half && words.trim() ? changeWords(words.trim()) : null;
  const text = change ? (change.plain && item.title === named(change.name) ? change.rest : words.trim()) : "";
  // Its record keeps the first eighty characters of what was asked (connectors/tasks.ts): cut words are not asked again.
  const again = !lost(item) ? "" : asked.trim() || (/…$/.test(t.title) ? "" : saidIn(t.title));
  return { item, ...(text ? { text } : {}), ...(app ? { app } : {}), ...(again ? { again } : {}) };
}

/** `at` was the run asked about. A newer run has taken its place: the newest answer is what there is, under its own name. */
export function runOne(r: RoutineView, o: OneContext): WorkOne | null {
  if (!r.last) return null;
  // Asked for as a run, whatever the routine has done since (one that stopped by itself is a question on the list, and still an answer here).
  const item = rowOf(o, { routines: [{ id: r.id, bot: r.bot, task: r.task, when: r.when, status: "on", next: r.next, last: { at: r.last.at, status: r.last.status } }] }, `run:${r.id}:${r.last.at}`);
  return item && { item, ...(r.last.text ? { text: r.last.text } : {}), when: r.when.charAt(0).toUpperCase() + r.when.slice(1), on: r.status === "on" };
}

export function computerOne(t: ComputerTask, o: OneContext): WorkOne | null {
  const item = rowOf(o, { computer: [t] }, `computer:${t.id}`);
  // Said so that it is read as a thing for the computer again (computer/intent.ts), which its goal alone is not.
  return item && { item, ...(t.result.trim() ? { text: t.result } : {}), ...(lost(item) ? { again: `On my computer, ${t.goal}` } : {}) };
}

/** What an Ask run on their computer ended with, whole: on the list its line is cut. */
export function didOne(a: WorkAsk, o: OneContext): WorkOne | null {
  const item = rowOf(o, { asks: [a] }, `ask:did-${a.id}`);
  const text = a.result.trim();
  return item && { item, ...(text && !secretish(text) && !sumIn(text) ? { text } : {}) };
}

export function pictureOne(p: { id: string; words: string; kind: string; key: string; createdAt: number }, o: OneContext): WorkOne | null {
  const url = `${publicOrigin()}${signMedia(p.key, { now: o.now })}`;
  const item = rowOf(o, { pictures: [{ id: p.id, words: p.words, kind: p.kind, url, createdAt: p.createdAt }] }, `picture:${p.id}`);
  return item && { item, picture: url };
}

export function siteOne(s: SiteWatch, o: OneContext): WorkOne | null {
  const line = s.card?.line ? withoutAmounts(s.card.line) : "";
  const item = rowOf(o, { sites: [{ id: s.id, site: s.site, label: s.label, state: s.state, ...(line ? { line } : {}), ...(s.readAt ? { readAt: s.readAt } : {}) }] }, `site:${s.id}`);
  if (!item) return null;
  const detail = s.card?.detail ? withoutAmounts(s.card.detail) : "";
  // What has happened, as the page itself wrote it. It says when in its own words, so there is no time of ours beside it.
  const stages = (s.card?.stages ?? []).filter((x) => x.done && !sumIn(x.name)).map((x) => ({ name: trim(x.name, 60), ...(x.when ? { when: trim(x.when, 30) } : {}) }));
  return { item, ...(detail && !sumIn(detail) ? { text: detail } : {}), ...(stages.length ? { stages } : {}), ...(/^https:\/\//.test(s.url) ? { link: s.url } : {}) };
}

/** A video call as the row's rule reads it. */
export function workVideoCall(c: CallView): WorkVideoCall {
  const steps = c.beats.find((b) => "guide" in b);
  return {
    id: c.id, state: c.state, seconds: c.seconds, at: c.at, pics: c.pics.length, ...(c.pics[0] ? { thumb: c.pics[0].url } : {}),
    ...(c.notes?.headline ? { headline: c.notes.headline } : {}), ...(steps && "guide" in steps ? { guide: steps.guide.title } : {}),
  };
}

export function videoCallOne(c: CallView, o: OneContext): WorkOne | null {
  const item = rowOf(o, { videoCalls: [workVideoCall(c)] }, `vcall:${c.id}`);
  return item && { item, call: c };
}

/** Xode's standing work on a project: when it runs, whether it is on (and why not, where it stopped by itself), and the job it made last. */
export function codeOne(s: PlanCodeSchedule, o: OneContext, project = ""): WorkOne | null {
  const [p] = planFrom({ now: o.now, tz: o.tz, look: o.look, codeSchedules: [s], routines: [], todos: [], events: [], meetings: [], mail: [] });
  if (!p) return null;
  const on = p.state === "on";
  // With its hour, which on the list is said at the row's end.
  const line = [...(on ? [] : [w("Paused")]), ...(s.when.trim() ? [w(named(s.when))] : []), ...(project ? [v(project)] : [])];
  return {
    item: { id: p.id, kind: "job", ref: p.ref, group: "code", bot: p.bot, title: p.title, line, at: p.at ?? 0, state: on ? "working" : "held", ...(p.when ? { when: p.when } : {}) },
    // Why it stopped, or why the last run could not start.
    on, ...(!on && s.pausedWhy?.trim() ? { text: s.pausedWhy.trim() } : on && s.lastStatus === "failed" && s.lastText?.trim() ? { text: s.lastText.trim() } : {}), ...(s.lastJobId ? { job: s.lastJobId } : {}),
  };
}

// ===================================================================== reading one

export async function readOne(deps: BotsAreaDeps, chat: BotChat | null, user: AuthedUser, id: unknown, o: OneContext): Promise<WorkOne | null> {
  const at = oneId(id);
  if (!at) return null;
  const me = user.id;
  switch (at.kind) {
    case "task": {
      const t = await deps.connectors?.store.getTask(me, at.ref);
      if (!t) return null;
      // The exact words that were agreed to are kept on the Talk turn that asked (the task forgets them once it is answered), and the app in its log.
      const [turns, log] = await Promise.all([chat?.recent(me, "talk", 200).catch(() => []) ?? [], deps.connectors!.store.listAudit(me, t.id).catch(() => [])]);
      const words = turns.flatMap((x) => x.approvals).filter((a) => a.taskId === t.id).at(-1)?.preview ?? "";
      const asked = turns.slice(0, Math.max(0, turns.findIndex((x) => x.approvals.some((a) => a.taskId === t.id)))).filter((x) => x.role === "me").at(-1)?.text;
      return taskOne(t, words, log.at(-1)?.connectorId ?? t.approval?.connector, o, asked);
    }
    case "run": {
      const r = (await deps.routines?.list(me))?.find((x) => x.id === at.ref);
      return r ? runOne(r, o) : null;
    }
    case "computer": {
      const t = await computerTaskStore().get(me, at.ref);
      if (!t) return null;
      const one = computerOne((await settleTasks(computerTaskStore(), [t], o.now))[0]!, o), card = one?.item.state === "needs" ? (await computerTasks().cards(me, [t.id]))[t.id] : undefined;
      return one && { ...one, ...(card?.choices.length ? { computers: card.choices.map((c) => ({ id: c.id, name: c.name })) } : {}) };
    }
    case "did": { const a = (await asksOf(me, 0)).find((x) => x.id === at.ref); return a ? didOne(a, o) : null; }
    case "picture": { const p = await cinemaStore().getPicture(me, at.ref); return p ? pictureOne(p, o) : null; }
    case "vcall": { const c = await callKeep().get(me, at.ref); return c ? videoCallOne(c, o) : null; }
    case "site": {
      const s = mayUseCloudBrowser(me) ? (await siteStore().watchesOf(me, ["open", "done", "lost", "ended"])).find((x) => x.id === at.ref) : undefined;
      return s ? siteOne(s, o) : null;
    }
    case "code": {
      const r = await o.over?.<{ schedules?: PlanCodeSchedule[] }>("/v1/code/schedules");
      if (r?.failed) throw new Error("schedules");
      const s = r?.body?.schedules?.find((x) => x.id === at.ref);
      if (!s) return null;
      const projects = await readProjects(deps, me).catch(() => []);
      return codeOne(s, o, projects.length > 1 ? projects.find((p) => p.id === s.projectId)?.name : "");
    }
  }
}
