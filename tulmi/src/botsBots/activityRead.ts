/**
 * ACTIVITIES: THE READING (the rules are activityWork.ts, activityPlan.ts and activityBoard.ts; the route is routes/bots/botsActivities.ts).
 *
 *   readActivity(deps, parts, user, { now, tz, over })  ->  { work, board, missing }
 *   mailWritten(userId)                                 ->  their mail changed: what was kept of it is let go
 *
 * EVERY PART'S OWN RECORDS, SIDE BY SIDE, once each: Xode's jobs, the connected apps' tasks, payments, Talk's latest turns, routines, the computer's tasks,
 * watched pages, films, pictures and 3D, the videos worked on, pages, bots made, meetings, notes, rooms, video calls, calls, mail, the calendar, what Nudj asks, and who asks
 * for a share of their plan. Nothing is stored for this tab, so there is no second copy of the truth to fall behind the first.
 *
 * A PART THAT IS OFF IS NONE OF IT. A PART THAT COULD NOT BE READ IS SAID (`missing`): a list with a hole in it that says nothing about the hole
 * reads as "nothing happened". No part is waited for past READ_MS, so the slowest never decides when the page opens.
 *
 * MAIL lives on another server and may take its time. It is waited for a moment, then its last answer stands in, and the late one is kept for the next draw.
 * With no last answer the page is drawn without it, and told to draw again when it comes.
 *
 * NO MONEY is read on the way: a payment's amount, a job's cost and a routine's cost stop here.
 */
import type { FastifyBaseLogger } from "fastify";
import type { AuthedUser } from "../auth/supabase.js";
import { calendar } from "../calendar/service.js";
import { LANGUAGES } from "../cinema/dub/types.js";
import { dubService } from "../cinema/dub/index.js";
import { signMedia } from "../cinema/media.js";
import { sceneService } from "../cinema/scene/service.js";
import { cinemaService, rowOf } from "../cinema/service.js";
import { cinemaStore } from "../cinema/store.js";
import { subtitleService } from "../cinema/subs/index.js";
import { watchCheck } from "../cinema/watch/index.js";
import { stateOf } from "../code/agent/types.js";
import { jobName, jobSays } from "../code/jobs/name.js";
import { isHelperJob, type CodeJob } from "../code/jobs/types.js";
import { computerTaskStore } from "../computer/tasks.js";
import { getConfig } from "../config.js";
import { ALWAYS_ON, CATALOG } from "../connectors/catalog.js";
import { DEVICE_DEF } from "../connectors/device.js";
import { botLook } from "../experience/bots/palette.js";
import { cleanShare, PLAN_SHARE_API, planShareOn } from "../experience/bots/planShare.js";
import { TOPIC } from "../live/topics.js";
import { livePublish } from "../live/writes.js";
import { publicOrigin } from "../media/link.js";
import { meetService } from "../meet/service.js";
import type { MeetingView } from "../meet/types.js";
import { listNotes, NotesNeedAccount } from "../notes/store.js";
import { room } from "../room/service.js";
import { workVideoCall } from "./activityOne.js";
import { callKeep } from "./callKeep.js";
import { mailBusinesses, mailHandlers } from "../mail/access.js";
import { roomsOn } from "../rooms/service.js";
import { type Room, roomStore } from "../rooms/store.js";
import type { BotsAreaDeps } from "../routes/bots/botsArea.js";
import { eventStore } from "../shell/events.js";
import { withoutAmounts } from "../shell/parse.js";
import { feedJob, readProjects } from "../shell/read.js";
import { catalogFor } from "../sites/catalog.js";
import { mayUseCloudBrowser } from "../sites/gate.js";
import { historyStore } from "../sites/history/store.js";
import { ORDERS_LABEL } from "../sites/service.js";
import { siteStore } from "../sites/store.js";
import { youStore } from "../you/store.js";
import { boardOf, EARLIER_DAYS, type Board } from "./activityBoard.js";
import { planFrom, type PlanCodeSchedule, type PlanMail, type PlanTrip } from "./activityPlan.js";
import { DAY, dayKey } from "./activityWhen.js";
import { workFrom, type WorkInput, type WorkItem, type WorkJob, type WorkMail, type WorkShare, type WorkVideo } from "./activityWork.js";
import type { BotChat } from "./chat.js";
import { lookOf, type PersonLook } from "./personLook.js";
import { planCalls } from "./planCall.js";
import { planCapture } from "./planCapture.js";
import { planEase } from "./planEase.js";
import { planFollows } from "./planFollow.js";
import type { FollowPerson } from "./planFollowWords.js";
import { datesOfTrip } from "./tripDates.js";
import type { Trip } from "./trips.js";

/** No part is waited for longer than this. */
const READ_MS = 4_000;
/** Mail is waited for this long; what it said last stands in for this long after. */
const MAIL_WAIT_MS = 1_500, MAIL_KEEP_MS = 10 * 60_000;
/** How far ahead the calendar is read. */
const PLAN_DAYS = 14;
const TALK = "talk";

/** What could not be read, in the kinds the page says it in. */
export type Missing = "plan" | "mail" | "meetings" | "made" | "code" | "apps" | "rest";

export interface ActivityParts {
  chat: BotChat | null;
  trips?: { list(userId: string, limit?: number): Promise<Trip[]> } | null;
}

export interface ActivityOptions {
  now: number;
  tz: number;
  /** The parts behind a route of their own, asked for as this person: the answer, or null (there is none of it for them, or it failed: `failed` says which). */
  over: <T>(url: string) => Promise<{ body: T | null; failed: boolean }>;
  log?: Pick<FastifyBaseLogger, "warn">;
}

export interface ActivityData {
  /** Every piece of work, for a count (activityBoard.ts doneToday). */
  work: WorkItem[];
  board: Board;
  missing: Missing[];
  /** What they took off the list. */
  cleared: ReadonlySet<string>;
}

// ===================================================================== mail, kept a while

export interface MailRun { id: number; companyId?: string; sender?: string | null; subject: string | null; summary: string | null; status: string; sendAt: number | null; createdAt: number }
export interface MailOver { businesses?: Array<{ id: string }>; waiting?: MailRun[]; today?: { answered?: number } }

const kept = new Map<string, { at: number; mail: MailOver }>();
/** How many times each person's mail was written to here: an answer that set out before a write is not kept after it. */
const written = new Map<string, number>();

/** Their mail was changed (a reply sent, stopped, thrown away): the kept answer would show what is gone. */
export function mailWritten(userId: string): void {
  kept.delete(userId);
  written.set(userId, (written.get(userId) ?? 0) + 1);
  if (written.size > 5_000) written.clear();
}

/** Do they have mail with us at all? Somebody who never set any up is not told that it could not be checked. When even this cannot be read, nothing is said. */
const hasMail = async (userId: string): Promise<boolean> => {
  const [own, given] = await Promise.all([
    mailBusinesses().owning([userId]).then((s) => s.size > 0).catch(() => false), mailHandlers().ofMember(userId).then((l) => l.length > 0).catch(() => false),
  ]);
  return own || given;
};

/** The mail now, or as it was a little ago, or null (nothing is known of it yet). */
async function readMail(userId: string, o: ActivityOptions): Promise<{ mail: MailOver | null; missing: boolean }> {
  const turn = written.get(userId) ?? 0;
  const asked = o.over<MailOver>("/v1/mail/overview").then((r) => {
    if (r.body && turn === (written.get(userId) ?? 0)) {
      kept.set(userId, { at: o.now, mail: r.body });
      if (kept.size > 2_000) kept.delete(kept.keys().next().value!);
    }
    return r;
  }).catch(() => ({ body: null, failed: true }));
  let timer: NodeJS.Timeout | undefined;
  const late = Symbol("late");
  const first = await Promise.race([asked, new Promise<typeof late>((ok) => { timer = setTimeout(() => ok(late), MAIL_WAIT_MS); })]);
  clearTimeout(timer);
  if (first !== late && !first.failed) return { mail: first.body, missing: false };
  const old = kept.get(userId);
  if (old && o.now - old.at < MAIL_KEEP_MS) return { mail: old.mail, missing: false };
  // Nothing to stand in: the page is drawn without it, and drawn again once it has come (once: from then on there is a copy).
  if (first === late) void asked.then((r) => { if (r.body) livePublish(userId, [TOPIC.activity]); });
  return { mail: null, missing: await hasMail(userId) };
}

// ===================================================================== each part's record, as the rules read it

/** The person's own words for a job. Its row in the store has only the first 500 characters of what its agent was told; the agent has them all. */
const calledFor = (j: CodeJob): string => {
  const s = stateOf(j.checkpoint);
  // A new project's agent goes on with the first milestone it planned itself: what the person asked is then only in the store.
  // Asked in a project's chat: its words, unless they were a bare "ok, do it".
  const asked = s?.asked && jobSays(s.asked) ? jobName(s.asked) : "";
  return asked || jobName(s?.newProject?.milestoneTask ? j.task : s?.task || j.task);
};
const CLOSED = /^The pull request was (merged|closed)\.$/;

/**
 * A Xode job, and how it ended, from what its agent wrote down. No cost, no reason (its reason can carry an amount). `lead`: the job a helper works for, when it is
 * known: a helper's own task is our instructions to it, so it goes by what the person asked the lead, and by the part of it that is its own.
 */
export function workJob(j: CodeJob, lead?: CodeJob, went?: ReadonlyMap<string, "merged" | "closed">): WorkJob {
  const s = stateOf(j.checkpoint);
  const q = s?.waiting?.kind === "question" ? s.waiting : null;
  const helper = isHelperJob(j);
  return {
    ...feedJob(j), task: helper && lead ? calledFor(lead) : s?.part ? s.part.title : calledFor(j), spentPaise: 0, waitingOn: j.waitingOn, agent: j.agent,
    ...(helper ? { helper: true, ...(lead && s?.part ? { part: s.part.title } : {}) } : {}),
    // What it wrote when its money ran out is not its end: it may go on, or be stopped days later.
    ...(s?.report && s.report.outcome !== "budget" ? { reportAt: s.report.at, outcome: s.report.outcome } : {}),
    ...(s?.care && CLOSED.test(j.reason ?? "") ? { closed: CLOSED.exec(j.reason!)![1] as "merged" | "closed" } : {}), ...(s?.pr ? { pr: { number: s.pr.number, ready: s.pr.ready } } : {}),
    ...(s?.care ? { care: { kind: s.care.kind, pr: s.care.prNumber } } : {}), ...(s?.verify?.ran ? { checks: s.verify.ok && !s.verify.alreadyBroken.length } : {}), commits: s?.commits?.length ?? 0,
    ...(s?.rewinds?.at(-1)?.kind === "reverted" && s.rewinds.at(-1)!.to === 0 ? { back: true } : {}),
    ...(s?.pr && went?.has(`${j.projectId}#${s.pr.number}`) ? { went: went.get(`${j.projectId}#${s.pr.number}`)! } : {}),
    // Told to choose for itself it can, except where the choice is to try again or to stop.
    ...(q ? { question: { text: q.question, ...(q.options?.length ? { options: [...q.options] } : {}), decide: q.from !== "push" && q.from !== "scaffold" } } : {}),
  };
}

/** What became of the pull requests of their projects: merged or closed since, in the app or on GitHub (its webhook writes it on the branch). By "<project>#<number>". */
async function pullsOf(deps: BotsAreaDeps, me: string): Promise<Map<string, "merged" | "closed">> {
  const store = deps.code?.store;
  const out = new Map<string, "merged" | "closed">();
  if (!store) return out;
  const lists = await Promise.all((await store.listProjects(me)).slice(0, 12).map((p) => store.listBranches(p.id)));
  for (const b of lists.flat()) if (b.prNumber !== null && (b.state === "merged" || b.state === "closed")) out.set(`${b.projectId}#${b.prNumber}`, b.state);
  return out;
}

/** Who asks to be put on their plan (routes/bots/botsPlanShare.ts), each with their own tiny bot. */
export function sharesOf(answer: unknown): WorkShare[] {
  const view = cleanShare(answer);
  if (!view) return [];
  const looks = new Map(((answer as { asks?: Array<{ id?: unknown; look?: PersonLook }> }).asks ?? []).map((x) => [x?.id, x?.look]));
  return view.asks.map((x) => ({ id: x.id, name: x.name, look: looks.get(x.id) ?? lookOf(x.askerId), at: x.at, can: view.canShare, ...(x.about ? { about: x.about } : {}) }));
}

const meetingOf = (m: MeetingView): NonNullable<WorkInput["meetings"]>[number] => ({
  id: m.id, title: m.title, status: m.status, startedAt: m.startedAt, endedAt: m.endedAt, at: m.startedAt ?? m.joinAt ?? m.createdAt ?? 0, joinAt: m.joinAt, noteId: m.noteId, ...(m.error ? { error: m.error } : {}),
});

/** The last call of a link, in minutes: it may be used every morning. */
function lastCall(r: Room, now: number): number {
  const s = r.sessions.at(-1);
  return s ? Math.round(Math.max(0, (s.end ?? now) - s.start) / 60_000) : 0;
}

const videoOf = (x: { id: string; name: string; state: string; language?: string; created_ms: number; done_ms: number }): WorkVideo => ({
  id: x.id, name: x.name, state: x.state === "done" || x.state === "failed" ? x.state : "working", createdAt: Number(x.created_ms), doneAt: Number(x.done_ms) || 0,
  ...(x.language && LANGUAGES[x.language] ? { language: LANGUAGES[x.language]!.name } : {}),
});

/** The replies waiting on them, and the day's count. A reply timed to send is not waiting on them: it is coming (activityPlan.ts). */
export function workMail(m: MailOver): WorkMail {
  const waiting = (m.waiting ?? []).filter((r) => !(r.status === "scheduled" && r.sendAt != null)).map((r) => ({
    id: r.id, business: r.companyId ?? "", title: r.subject || r.summary || "", ...(r.sender ? { from: r.sender } : {}), drafted: r.status === "drafted", at: r.createdAt,
  })).filter((r) => r.business); // in the mail service's own order: what needs the person first, the urgent before the rest
  const business = m.businesses?.[0]?.id;
  return { waiting, answered: Math.max(0, Number(m.today?.answered) || 0), ...(business ? { business } : {}) };
}

function tripOf(t: Trip, tz: number): PlanTrip | null {
  const d = datesOfTrip(t, tz);
  return d ? { id: t.id, place: t.place, from: d.from, to: d.to, nights: d.nights, packed: t.packing.filter((x) => x.done).length, of: t.packing.length } : null;
}

/**
 * Reminders ticked long ago and brought in on the first sync all arrive ticked at the same moment, that of the sync. Three or more ticked in the same
 * second and made in it are an import, not things they did today.
 */
export function notImported<T extends { doneAt: number | null; createdAt?: number }>(list: readonly T[]): T[] {
  const together = new Map<number, number>();
  const born = (t: T): boolean => t.doneAt != null && t.createdAt !== undefined && Math.abs(t.doneAt - t.createdAt) < 1_000;
  for (const t of list) if (born(t)) { const k = Math.floor(t.doneAt! / 1_000); together.set(k, (together.get(k) ?? 0) + 1); }
  return list.filter((t) => !born(t) || (together.get(Math.floor(t.doneAt! / 1_000)) ?? 0) < 3);
}

/** A bot's name and colour, from the person's own bots: what a row wears. */
export function looksOf(bots: ReadonlyArray<{ slug: string; name: string; colour?: string }>): WorkInput["look"] {
  const named = new Map(bots.map((b) => [b.slug, b]));
  return (slug) => {
    const b = named.get(slug);
    return { name: b?.name ?? (slug === "tailzu" ? "X0" : slug), color: botLook(slug, b?.colour).color };
  };
}

// ===================================================================== all of it

export async function readActivity(deps: BotsAreaDeps, parts: ActivityParts, user: AuthedUser, o: ActivityOptions): Promise<ActivityData> {
  const { now, tz } = o;
  const me = user.id;
  const since = now - EARLIER_DAYS * DAY;
  const missing = new Set<Missing>();

  /** One part: what it gives; nothing, and its name said, when it fails or takes too long. */
  const from = async <T>(part: Missing, none: T, read: () => Promise<T> | null | undefined): Promise<T> => {
    let timer: NodeJS.Timeout | undefined;
    try {
      const asked = read();
      if (!asked) return none;
      return await Promise.race([asked, new Promise<never>((_ok, no) => { timer = setTimeout(() => no(new Error("took too long")), READ_MS); })]);
    } catch (err) {
      missing.add(part);
      o.log?.warn({ part, err: (err as Error)?.name }, "activities: a part could not be read");
      return none;
    } finally { clearTimeout(timer); }
  };

  const config = getConfig();
  const until = dayKey(now + (PLAN_DAYS - 1) * DAY, tz);
  const cal = calendar();
  const full = (key: string): string => `${publicOrigin()}${signMedia(key, { now })}`;

  const [
    bots, projects, jobs, went, tasks, events, turns, elsewhere, routines, computer, sites, placed, films, pictures, scenes, subs, dubs, watches, pages, meet, notes, rooms, talked, calls, mail,
    open, week, done, captures, added, cards, shares, follows, held, missed, trips, code, settings,
  ] = await Promise.all([
    from("rest", [], () => deps.bots?.list(me)),
    from("code", [], () => readProjects(deps, me)),
    from("code", [], () => deps.jobs?.listJobs(me, 50)),
    from("code", new Map<string, "merged" | "closed">(), () => pullsOf(deps, me)),
    // Every ask that so much as looked into an app leaves a record, and most of them are no row: fifty would be gone through in days.
    from("apps", [], () => deps.connectors?.tasks.list(me, 200).then((l) => l.filter((t) => t.updatedAt >= since))),
    from("rest", [], () => eventStore().list(me, since, 100, "paid")),
    from("rest", [], () => parts.chat?.recent(me, TALK, 200)),
    from("rest", [], () => parts.chat?.elsewhere(me, TALK, 300)),
    from("plan", [], () => deps.routines?.list(me)),
    from("apps", [], () => computerTaskStore().recent(me, 20)),
    from("apps", [], () => (mayUseCloudBrowser(me) ? siteStore().watchesOf(me, ["open", "done", "lost"]).then((l) => l.filter((x) => x.label !== ORDERS_LABEL)) : null)),
    from("apps", [], () => (mayUseCloudBrowser(me) ? historyStore().placedSince(me, since, 20) : null)),
    from("made", [], () => (cinemaService() ? cinemaStore().listFilms(me, 12) : null)),
    from("made", [], () => (cinemaService() ? cinemaStore().listPictures(me, 40) : null)),
    from("made", [], () => sceneService()?.list(me, 12)),
    from("made", [], () => subtitleService()?.list(me)),
    from("made", [], () => dubService()?.list(me)),
    from("made", [], () => watchCheck()?.list(me)),
    from("made", [], () => deps.artifacts?.service.list(me)),
    from("meetings", null, () => meetService()?.overview(me)),
    // Notes need an account: without one there are none, which is not a fault.
    from("meetings", [], () => listNotes(user, 30).catch((err: unknown) => { if (err instanceof NotesNeedAccount) return []; throw err; })),
    from("meetings", [], () => (config.ROOM ? room().list(me, 10) : null)),
    from("meetings", [], () => callKeep().list(me, 20)),
    // By when the link was made, and the one of every morning was made long ago; which ones were used lately is the rule's to say.
    from("meetings", [], () => (roomsOn() ? roomStore().list(me, { limit: 100 }) : null)),
    readMail(me, o),
    from("plan", [], () => cal.openTasks(me)),
    // From yesterday: a party that began at nine last night is still on at one.
    from("plan", [], () => cal.list(me, { from: dayKey(now - DAY, tz), to: until, tz }).then((l) => l.events)),
    from("plan", [], () => cal.doneTasks(me, since, 100)),
    from("plan", [], () => planCapture()?.briefs(me)),
    from("plan", [], () => planCapture()?.addedSince(me, since)),
    from("plan", [], () => planEase().asks(me, tz)),
    // Not even asked for where sharing a plan is off.
    from("rest", [], () => (planShareOn(me) ? o.over<unknown>(PLAN_SHARE_API).then((r) => { if (r.failed) throw new Error("plan share"); return sharesOf(r.body); }) : null)),
    from("plan", [], () => planFollows().activitySince(me, since)),
    from("plan", new Map<string, FollowPerson | null>(), () => planFollows().holders(me)),
    from("plan", [], () => planCalls().missedSince(me, now - 7 * DAY).then((l) => planFollows().missedOf(me, l))),
    from("rest", [], () => parts.trips?.list(me, 10)),
    from("code", [] as PlanCodeSchedule[], () => o.over<{ schedules?: PlanCodeSchedule[] }>("/v1/code/schedules").then((r) => { if (r.failed) throw new Error("schedules"); return r.body?.schedules ?? []; })),
    from("rest", null, () => youStore().getSettings(me)),
  ]);
  if (mail.missing) missing.add("mail");

  const look = looksOf(bots);
  const jobOf = new Map(jobs.map((j) => [j.id, j]));

  // Which project it is on is only said to somebody who has several.
  const standing = projects.length < 2 ? code : code.map((x) => ({ ...x, project: projects.find((p) => p.id === x.projectId)?.name }));
  const work = workFrom({
    now, tz, look,
    projects: Object.fromEntries(projects.map((p) => [p.id, p.name])),
    openers: new Set([...ALWAYS_ON, DEVICE_DEF].map((c) => c.name)),
    appName: (id) => CATALOG.find((c) => c.id === id)?.name ?? catalogFor(id)?.name,
    jobs: jobs.map((j) => workJob(j, jobOf.get(stateOf(j.checkpoint)?.part?.parentId ?? ""), went)),
    tasks,
    events: events.map((e) => ({ ...e, amountPaise: 0, paise: 0 })),
    turns, elsewhere,
    routines: routines.map((r) => ({ id: r.id, bot: r.bot, task: r.task, when: r.when, status: r.status, pausedWhy: r.pausedWhy, next: r.next, last: r.last ? { at: r.last.at, status: r.last.status } : null })),
    computer,
    // Where it has got to, in the site's words, and never what is owed there (`card.owed`), nor an amount it wrote beside it.
    sites: sites.map((s) => ({ id: s.id, site: s.site, label: s.label, state: s.state, ...(s.card?.line ? { line: withoutAmounts(s.card.line) } : {}), ...(s.readAt ? { readAt: s.readAt } : {}) })),
    orders: placed.map((o) => ({ id: `${o.site}:${o.ref}`.replace(/[^A-Za-z0-9_.:-]+/g, "-").slice(0, 72), site: o.site, name: catalogFor(o.site)?.name ?? o.site, title: withoutAmounts(o.title), at: o.at })),
    films: films.map((f) => {
      const r = rowOf(f);
      return {
        id: f.id, title: f.script?.bible.title || f.idea, status: r.status, hold: r.hold, shots: r.shots, done: r.done, seconds: r.seconds,
        ...(r.poster ? { poster: `${publicOrigin()}${r.poster}` } : {}), createdAt: f.createdAt, updatedAt: f.updatedAt,
      };
    }),
    pictures: pictures.filter((p) => p.createdAt >= since).map((p) => ({ id: p.id, words: p.words, kind: p.kind, url: full(p.key), createdAt: p.createdAt })),
    scenes,
    subs: subs.map(videoOf), dubs: dubs.map(videoOf), watches: watches.map(videoOf),
    pages: pages.map((p) => ({ id: p.id, type: p.type, title: p.title, createdAt: p.createdAt })),
    made: bots.flatMap((b) => (!b.builtin && b.createdAt ? [{ slug: b.slug, name: b.name, createdAt: b.createdAt }] : [])),
    meetings: meet ? [...meet.live, ...meet.recent, ...meet.upcoming].map(meetingOf) : [],
    notes: notes.map((n) => ({
      id: n.id, status: n.status, title: n.title, startedAt: Date.parse(n.startedAt), endedAt: n.endedAt ? Date.parse(n.endedAt) : null, seconds: n.durationSeconds, words: n.words, ...(n.updatedAt ? { updatedAt: Date.parse(n.updatedAt) } : {}),
      ...(n.todos !== undefined ? { todos: n.todos } : {}), ...(n.decisions !== undefined ? { decisions: n.decisions } : {}),
    })),
    rooms: rooms.map((r) => ({
      id: r.id, about: r.situation, state: r.state, seconds: r.seconds, at: r.at, updatedAt: r.updatedAt,
      ...(r.reading ? { headline: r.reading.headline, agreed: r.reading.agreed.length, open: r.reading.open.length } : {}),
    })),
    videoCalls: talked.map(workVideoCall),
    calls: calls.map((r) => ({ id: r.id, title: r.title, status: r.status, minutes: lastCall(r, now), lastAt: r.sessions.at(-1)?.end ?? r.endedAt ?? r.updatedAt, business: r.businessId, ...(r.noteId ? { noteId: r.noteId } : {}) })),
    mail: mail.mail ? workMail(mail.mail) : null,
    todos: notImported(done).map((t) => ({ id: t.id, title: t.title, kind: t.kind, doneAt: t.doneAt ?? 0, ...(t.payee ? { payee: t.payee } : {}), ...(t.who ? { who: t.who } : {}) })),
    captures: captures.map((x) => ({ id: x.id, label: x.label, n: x.n, sure: x.sure, until: x.until, at: x.until - 7 * DAY, about: x.summary })),
    added, standing,
    cards, shares, follows, missed,
  });

  const plan = planFrom({
    now, tz, look, routines, codeSchedules: standing, 
    // Whose turn it is now, where Nudj follows it up; else the first it was given to.
    todos: open.map((t) => { const now_ = held.get(`pt:${t.id}`), h = now_ === undefined ? t.people?.[0] : now_; return h && h.id !== me ? { ...t, held: h.name || "Somebody" } : t; }),
    events: week, mail: (mail.mail?.waiting ?? []) as PlanMail[],
    meetings: [...(meet?.upcoming ?? []), ...(meet?.live ?? [])],
    trips: trips.map((t) => tripOf(t, tz)).filter((t): t is PlanTrip => !!t),
  });

  const cleared = new Set(settings?.privacy.cleared ?? []);
  return { work, board: boardOf(work, plan, { now, tz, cleared }), missing: [...missing], cleared };
}
