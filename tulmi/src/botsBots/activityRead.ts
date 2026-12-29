/**
 * ACTIVITIES: THE READING (the rules are activityWork.ts, activityPlan.ts and activityBoard.ts; the route is routes/bots/botsActivities.ts).
 *
 *   readActivity(deps, parts, user, { now, tz, over })  ->  { work, board, missing, readers }
 *   mailWritten(userId)                                 ->  their mail changed: what was kept of it is let go
 *
 * EVERY PART'S OWN RECORDS, SIDE BY SIDE, once each: Xode's jobs, the connected apps' tasks, payments, Talk's latest turns, routines, the computer's tasks,
 * watched pages, films, pictures and 3D, the videos worked on, pages, bots made, meetings, notes, rooms, video calls, calls, mail, the calendar, what Nudj asks, and who asks
 * for a share of their plan; and what X0 did when it was simply asked: Talk's turns with what they found or picked, the carts it filled, the jobs it took on, and
 * what Ask did on their computer (activityTalk.ts). Nothing is stored for this tab, so there is no second copy of the truth to fall behind the first.
 *
 * A PART THAT IS OFF IS NONE OF IT. A PART THAT COULD NOT BE READ IS SAID (`missing`): a list with a hole in it that says nothing about the hole
 * reads as "nothing happened". No part is waited for past READ_MS, so the slowest never decides when the page opens.
 *
 * MAIL lives on another server and may take its time. It is waited for a moment, then its last answer stands in, and the late one is kept for the next draw.
 * With no last answer the page is drawn without it, and told to draw again when it comes.
 *
 * WHAT ONLY THEIR PHONE CAN READ (`readers`): a watched page on a site whose sign-in the app itself holds. No server ever opens those, so the tab, when it is opened,
 * reads the ones whose turn it is, unseen; without that a watch would stand as being checked by nobody.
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
import { computerTaskStore, settleTasks } from "../computer/tasks.js";
import { getConfig } from "../config.js";
import { contextStore } from "../context/store.js";
import { ALWAYS_ON, CATALOG } from "../connectors/catalog.js";
import { DEVICE_DEF } from "../connectors/device.js";
import { errandStore } from "../errands/store.js";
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
import { researchStore } from "../sites/research/store.js";
import type { Research } from "../sites/research/types.js";
import { ORDERS_LABEL, phoneReads, type PhoneRead } from "../sites/service.js";
import { siteStore } from "../sites/store.js";
import { youStore } from "../you/store.js";
import { boardOf, EARLIER_DAYS, type Board } from "./activityBoard.js";
import { planFrom, type PlanCodeSchedule, type PlanMail, type PlanTrip } from "./activityPlan.js";
import type { WorkAsk, WorkCart, WorkErrand, WorkResearch } from "./activityTalk.js";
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
/** With `whole`: this many of each kind, fewer jobs (each comes with all it has worked out), and this long for a part. */
const WHOLE_MAX = 1_000, WHOLE_JOBS = 300, WHOLE_READ_MS = 20_000;
/** Mail is waited for this long; what it said last stands in for this long after. */
const MAIL_WAIT_MS = 1_500, MAIL_KEEP_MS = 10 * 60_000;
/** How far ahead the calendar is read. */
const PLAN_DAYS = 14;
const TALK = "talk";
/** Talk is read back this far (chat.ts CHAT_KEEP hands back no more). */
const TURNS_MAX = 200;
/** The sites whose carts are read, the ones used last; and the looks on a site read back. */
const CART_SITES = 12, RESEARCH_MAX = 40;
const ASKS_MAX = 300;
/** What was kept of an ask, and what was written down when its run ended, are the same run this close together (context/keep.ts). */
const SAME_ASK_MS = 30 * 60_000;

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
  /**
   * For the portrait's count (src/portrait), which nobody waits for: each list as long as it is, not cut to what the tab shows. "all" goes back to
   * the beginning, "recent" over the tab's own days (EARLIER_DAYS).
   */
  whole?: "all" | "recent";
  log?: Pick<FastifyBaseLogger, "warn">;
}

export interface ActivityData {
  /** Every piece of work, for a count (activityBoard.ts doneToday). */
  work: WorkItem[];
  board: Board;
  missing: Missing[];
  /** What they took off the list. */
  cleared: ReadonlySet<string>;
  /** Watched pages for their phone to read now, unseen. */
  readers: PhoneRead[];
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

// ===================================================================== what X0 did when it was asked

/** What came of a look on a site, as a row needs it: no price, no budget. */
const researchOf = (r: Research): WorkResearch => ({ want: r.brief.want || r.words, site: catalogFor(r.site)?.name ?? r.site, host: r.site, state: r.state, at: r.doneAt ?? r.at, ...(r.options?.[0]?.place ? { pick: r.options[0].place } : {}) });

/** The looks these turns began, by their id. One that is gone, or could not be read, is not in it, and its turn is a plain answer. */
async function looksIn(ids: readonly string[], me: string): Promise<Map<string, WorkResearch>> {
  const got = await Promise.all([...new Set(ids)].slice(-RESEARCH_MAX).map((id) => researchStore().get(id)));
  return new Map(got.flatMap((r) => (r && r.ownerId === me ? [[r.id, researchOf(r)] as const] : [])));
}

/** The carts X0 filled for them, on the sites they are signed in to. */
async function cartsOf(me: string, since: number): Promise<WorkCart[]> {
  const sites = [...new Set((await siteStore().loginsOf(me)).map((l) => l.site))].slice(0, CART_SITES);
  const all = await Promise.all(sites.map(async (site) => (await historyStore().didOf(me, site, 20)).filter((d) => d.kind === "cart" && d.at >= since).map((d) => ({
    id: `${site}-${d.ref}`.replace(/[^A-Za-z0-9_.-]+/g, "-").slice(0, 70), site, name: catalogFor(site)?.name ?? site, title: withoutAmounts(d.title), at: d.at,
  }))));
  return all.flat();
}

/**
 * ASK ON THEIR COMPUTER. Every run that ended and may be kept is written down as it ends (shell/events.ts noteDid). Before that was there, and for a run it missed, the few
 * latest asks kept for Ask's own memory stand in: only what was to be done and came to something, because the rest of a day is not all there and a number of it would
 * be a wrong one.
 */
export async function asksOf(me: string, since: number, most = ASKS_MAX): Promise<WorkAsk[]> {
  const [noted, kept] = await Promise.all([eventStore().list(me, since, most, "did"), contextStore().get(me)]);
  const out: WorkAsk[] = noted.map((e) => ({ id: e.id, said: e.title, result: e.result ?? "", acted: !!e.acted, at: e.at }));
  const said = (s: string): string => s.replace(/\s+/g, " ").trim().toLowerCase();
  for (const t of kept?.turns ?? []) {
    if (t.at < since || !t.result || (t.did !== "task" && t.did !== "send")) continue;
    if (!noted.some((e) => Math.abs(e.at - t.at) <= SAME_ASK_MS && [t.said, t.goal ?? ""].some((s) => said(s) === said(e.title)))) out.push({ id: t.id, said: t.said, result: t.result, acted: true, at: t.at });
  }
  return out;
}

const errandsOf = async (me: string, since: number, most: number): Promise<WorkErrand[]> => (await errandStore().list(me, most)).filter((e) => e.updatedAt >= since).map((e) => ({
  id: e.id, title: e.title || e.said, state: e.state, createdAt: e.createdAt, updatedAt: e.updatedAt, nextAt: e.nextAt,
  steps: e.steps.map((s) => ({ state: s.state, ...(s.needsAt ? { needsAt: s.needsAt } : {}) })),
}));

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
  const since = o.whole === "all" ? 0 : now - EARLIER_DAYS * DAY;
  const most = (n: number, whole = WHOLE_MAX): number => (o.whole ? whole : n), turnsMost = most(TURNS_MAX);
  const missing = new Set<Missing>();

  /** One part: what it gives; nothing, and its name said, when it fails or takes too long. */
  const from = async <T>(part: Missing, none: T, read: () => Promise<T> | null | undefined): Promise<T> => {
    let timer: NodeJS.Timeout | undefined;
    try {
      const asked = read();
      if (!asked) return none;
      return await Promise.race([asked, new Promise<never>((_ok, no) => { timer = setTimeout(() => no(new Error("took too long")), o.whole ? WHOLE_READ_MS : READ_MS); })]);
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
    open, week, done, captures, added, cards, shares, follows, held, missed, trips, code, settings, carts, asks, errands, readers,
  ] = await Promise.all([
    from("rest", [], () => deps.bots?.list(me)),
    from("code", [], () => readProjects(deps, me)),
    from("code", [], () => deps.jobs?.listJobs(me, most(50, WHOLE_JOBS))),
    from("code", new Map<string, "merged" | "closed">(), () => pullsOf(deps, me)),
    // Every ask that so much as looked into an app leaves a record, and most of them are no row: fifty would be gone through in days.
    from("apps", [], () => deps.connectors?.tasks.list(me, 200).then((l) => l.filter((t) => t.updatedAt >= since))),
    from("rest", [], () => eventStore().list(me, since, 100, "paid")),
    from("rest", [], () => parts.chat?.recent(me, TALK, turnsMost, turnsMost)),
    from("rest", [], () => parts.chat?.elsewhere(me, TALK, 300)),
    from("plan", [], () => deps.routines?.list(me)),
    from("apps", [], () => computerTaskStore().recent(me, most(20)).then((l) => settleTasks(computerTaskStore(), l, now))),
    from("apps", [], () => (mayUseCloudBrowser(me) ? siteStore().watchesOf(me, ["open", "done", "lost", "ended"]).then((l) => l.filter((x) => x.label !== ORDERS_LABEL)) : null)),
    from("apps", [], () => (mayUseCloudBrowser(me) ? historyStore().placedSince(me, since, 20) : null)),
    from("made", [], () => (cinemaService() ? cinemaStore().listFilms(me, most(12)) : null)),
    from("made", [], () => (cinemaService() ? cinemaStore().listPictures(me, most(40)) : null)),
    from("made", [], () => sceneService()?.list(me, most(12))),
    from("made", [], () => subtitleService()?.list(me)),
    from("made", [], () => dubService()?.list(me)),
    from("made", [], () => watchCheck()?.list(me)),
    from("made", [], () => deps.artifacts?.service.list(me, o.whole ? { limit: WHOLE_MAX } : {})),
    from("meetings", null, () => meetService()?.overview(me)),
    // Notes need an account: without one there are none, which is not a fault.
    from("meetings", [], () => listNotes(user, most(30, 500)).catch((err: unknown) => { if (err instanceof NotesNeedAccount) return []; throw err; })),
    from("meetings", [], () => (config.ROOM ? room().list(me, most(10)) : null)),
    from("meetings", [], () => callKeep().list(me, 20)),
    // By when the link was made, and the one of every morning was made long ago; which ones were used lately is the rule's to say.
    from("meetings", [], () => (roomsOn() ? roomStore().list(me, { limit: 100 }) : null)),
    readMail(me, o),
    from("plan", [], () => cal.openTasks(me)),
    // From yesterday: a party that began at nine last night is still on at one.
    from("plan", [], () => cal.list(me, { from: dayKey(now - DAY, tz), to: until, tz }).then((l) => l.events)),
    from("plan", [], () => cal.doneTasks(me, since, most(100))),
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
    from("apps", [], () => (mayUseCloudBrowser(me) ? cartsOf(me, since) : null)),
    from("rest", [], () => asksOf(me, since, most(ASKS_MAX))),
    from("rest", [], () => (config.ERRANDS ? errandsOf(me, since, most(20)) : null)),
    // What the phone cannot be given to read now, it is given the next time: nothing is missing from the page for it.
    mayUseCloudBrowser(me) ? phoneReads(siteStore(), me, now).catch(() => []) : [],
  ]);
  const research = await from("rest", new Map<string, WorkResearch>(), () => looksIn(turns.flatMap((t) => (t.at >= since && t.did?.research ? [t.did.research] : [])), me));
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
    turns: turns.filter((t) => t.at >= since), turnsCut: turns.length >= turnsMost && turns[0]!.at >= since, elsewhere, research, carts, asks, errands,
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
  return { work, board: boardOf(work, plan, { now, tz, cleared }), missing: [...missing], cleared, readers };
}
