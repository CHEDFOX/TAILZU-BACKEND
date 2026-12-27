/**
 * Bots app · shell area: what Home, Activity, Ask, Search, Tasks, Approve, Today and Meeting notes need beyond the existing routes,
 * and the glance the phone's widgets and live activity read (docs/bots-app.md).
 *
 *   POST /v1/shell/activity/clear { id }      takes one row off this person's Activity (the row's ✕); the thing itself stays
 *   GET  /v1/shell/activity?tz=&bot=&type=   one feed across Xode jobs, answers bots gave, payments, Keylessbord's words and connected-app
 *                                            tasks (src/shell/feed.ts), newest first, money per row; and the week (done, spent, saved)
 *   GET  /v1/shell/search?q=&tz=             projects, chats, notes, files and bots that match (src/shell/search.ts)
 *   POST /v1/shell/route { message, bot?, recent? }   who will answer, WITHOUT answering: Xobe's own pick, as in Talk (the model reads every bot's
 *                                            job, the rules only when it is down; counted on the person's front-door day); `bot` the person
 *                                            chose: echoed back
 *   POST /v1/shell/ask { message, bot?, device?, mode?, attachments?, projectId?, clientId?, typedAt?, keep?, tz? }
 *                                            POST /v1/ask as the person (same guard, same money), and the answer written down for Activity.
 *                                            Words that ask for something done on a schedule ("every Friday at 5, ...") are not answered:
 *                                            `shell.routine` is the routine's card to save (src/routines, POST /v1/routines), nothing kept yet.
 *                                            With a clientId (an ask from the apps' outbox, typed offline at typedAt) it is answered ONCE:
 *                                            a retry gets the first answer (idempotent-replayed), one still out is 409 ask_in_flight. Nobody is
 *                                            looking by then, so what was said and its answer go into their chat with X0; `keep` asks for the
 *                                            same without an id (the Offline page of a build with no outbox); `keep: "made"` only when the
 *                                            answer holds more than words (a picture, a page, a link), and `shell.kept` says it was
 *   POST /v1/shell/receipts { upi, bot?, title? }   the person says they pressed pay in their UPI app: a receipt for Activity. Nothing is paid
 *   GET  /v1/shell/receipts/:id              one receipt
 *   GET  /v1/shell/tasks?tz=                 today's work by bots and what needs the person, and their own open to-dos for the week (src/calendar)
 *   GET  /v1/shell/today?tz=                 today's calendar (their own, src/calendar), Keylessbord's words by hour and app, the day's work
 *   GET  /v1/shell/started                   whether the person has done anything yet (Home shows the empty home until they have)
 *   GET  /v1/shell/glance?tz=                for the natives (iOS widgets, the live activity): bots and their live state, what needs the
 *                                            person, Keylessbord's words today, the current Xode job's stage. Small, no words to translate.
 *                                            The shape older builds read (v: 1), unchanged
 *   GET  /v1/shell/glance?v=2&tz=&lang=[&steps=1]  the X0 widget's whole document (src/widgets/glance.ts; docs/widget-glance-v2.md): what it leads
 *                                            with, the greeting, a summary line, the week, the bots, what needs the person (answered through
 *                                            POST /v1/widgets/act), the job at work, the last thing done, the Lock Screen's lines, the words
 *
 * Every route is the signed-in person's own (401 without a session). A part that is off reads as empty.
 */
import { MESSAGE_MAX } from "../ask/front.js";
import { greetingName } from "./botsFirstRun.js";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { resolveUser, type AuthedUser } from "../../auth/supabase.js";
import { jobLite } from "../../experience/bots/deps.js";
import { liveFrom, weekAndMonthStart, type BotLite } from "../../experience/bots/live.js";
import { listHistory } from "../../history/store.js";
import { statsForUser } from "../../history/stats.js";
import { eventStore, type EventStore } from "../../shell/events.js";
import {
  appName, dayStartOf, feedOf, filterFeed, stageOf, weekOf, wordsDay, type FeedRow,
} from "../../shell/feed.js";
import { upiOf } from "../../shell/parse.js";
import {
  feedJob, previewOf, readJobs, readProjects, readSearchSources, readTasks, readVoiceRows, routeOf, wordsByDay,
} from "../../shell/read.js";
import { searchAll } from "../../shell/search.js";
import { CLIENT_ID, sentAskKeeper, sentAskStore, type Claim, type SentAskStore } from "../../shell/sentAsks.js";
import type { BotsAreaDeps } from "./botsArea.js";
import { calendar, todayForShell, upcomingForShell } from "../../calendar/index.js";
import { getConfig } from "../../config.js";
import { tzOf as calendarTz } from "../../calendar/words.js";
import { isHinglish } from "../../connectors/words.js";
import { getProfile } from "../../profile/store.js";
import { withCleared } from "../../you/settings.js";
import { youStore } from "../../you/store.js";
import type { CallFn } from "../../code/work/model.js";
import { digestFor } from "../../widgets/digest.js";
import { widgetsConfig, type WidgetsConfigFor } from "../../widgets/config.js";
import { planEase } from "../../botsBots/planEase.js";
import { planCalls } from "../../botsBots/planCall.js";
import { billPaid } from "../../botsBots/billPaid.js";
import { planFollows } from "../../botsBots/planFollow.js";
import { followOn, planOn } from "../../botsBots/planSwitch.js";
import { lockSafe } from "../../botsBots/planSafe.js";
import { boardNameOf, glanceChanges, glanceSteps, glanceV2Of, x0Words, type GlanceInput } from "../../widgets/glance.js";
import { glanceLook } from "../../experience/native/target.js";
import { designSince } from "../../experience/native/catalog.js";
import { widgetVars } from "../../experience/native/bind.js";
import { NLOOK_CAPS } from "../../../../shared/types/nlook.js";
import { badLookIds, emptyGlanceState, glanceStore, withGlance, type GlanceStore } from "../../widgets/glanceStore.js";
import { widgetKnobs } from "../../widgets/now.js";

/** Words a minute a person types: the product's standing figure (experience/desk/context.ts, history/stats.ts). */
const TYPING_WPM = 40;
const SLUG = /^(?:any|tailzu|[a-z0-9]+(?:-[a-z0-9]+)*)$/;

export interface ShellRoutesOptions {
  events?: EventStore;
  now?: () => number;
  /** Minutes writing by voice saved this week (history stats); tests hand in their own. */
  minutesSaved?: (user: AuthedUser, tz: number) => Promise<number>;
  /** Keylessbord's spoken words since a time (history); tests hand in their own. */
  voiceRows?: (user: AuthedUser, since: number) => Promise<Array<{ at: number; words: number; app?: string }>>;
  /** The client ids of asks sent from the apps' outbox (src/shell/sentAsks.ts); tests hand in their own. */
  sentAsks?: SentAskStore;
  /** Glance v2: what the person has seen and when they last looked (src/widgets/glanceStore.ts). */
  glance?: GlanceStore;
  /** Glance v2: the person's name and language (profile/store.ts). */
  profile?: (user: AuthedUser) => Promise<{ fullName?: string; language?: string } | null>;
  /** Glance v2: the widgets surface's knobs for this person (src/widgets/config.ts). */
  widgetsConfig?: WidgetsConfigFor;
  /** Glance v2's AI digest: on (WIDGET_DIGEST unless said), and the model door (tests hand in a fake). */
  digest?: { on?: boolean; call?: CallFn };
}

/** When an outbox ask was typed (ms), if it is a time that can be true: the last 30 days, and not later than now. */
const typedAtOf = (v: unknown, t: number): number | undefined =>
  typeof v === "number" && Number.isFinite(v) && v <= t + 5 * 60_000 && v >= t - 30 * 86_400_000 ? Math.round(v) : undefined;

const tzOf = (q: unknown): number => {
  const n = Number((q as { tz?: unknown } | null)?.tz);
  return Number.isFinite(n) && Math.abs(n) <= 14 * 60 ? Math.round(n) : 0;
};

export function registerBotsShellRoutes(app: FastifyInstance, deps: BotsAreaDeps, o: ShellRoutesOptions = {}): void {
  const RL = { config: deps.rateLimit };
  const now = o.now ?? Date.now;
  const events = (): EventStore => o.events ?? eventStore();
  const sent = (): SentAskStore => o.sentAsks ?? sentAskStore();
  const saved = o.minutesSaved ?? ((u: AuthedUser, tz: number) => statsForUser(u, "week", tz).then((s) => s.minutesSaved));
  const voice = o.voiceRows ?? readVoiceRows;
  const wroteAny = (u: AuthedUser): Promise<boolean> =>
    o.voiceRows ? voice(u, 0).then((v) => v.length > 0) : listHistory(u, { limit: 1 }).then((r) => r.entries.length > 0);
  const started = new Set<string>();

  const who = async (req: FastifyRequest, reply: FastifyReply): Promise<AuthedUser | null> => {
    const user = await resolveUser(req.headers["authorization"]).catch(() => null);
    if (!user) { void reply.code(401).send({ code: "unauthorized", message: "Missing or invalid token" }); return null; }
    return user;
  };
  const fail = (req: FastifyRequest, reply: FastifyReply, err: unknown): FastifyReply => {
    req.log.error(err);
    return reply.code(500).send({ code: "shell_failed", message: "Couldn't read that. Try again." });
  };

  /** The feed for one person: the last `days` days. */
  const feedFor = async (user: AuthedUser, tz: number, days = 7): Promise<{ rows: FeedRow[]; voiceRows: Array<{ at: number; words: number; app?: string }> }> => {
    const t = now();
    const since = dayStartOf(t, tz) - (days - 1) * 86_400_000;
    const [jobs, tasks, evs, projects, voiceRows, calls, follows] = await Promise.all([
      readJobs(deps, user.id), readTasks(deps, user.id), events().list(user.id, since).catch(() => []), readProjects(deps, user.id),
      voice(user, since).catch(() => []),
      // Nudj's calls nobody answered (botsBots/planCall.ts): "Missed call from X0". A missing table (before 0078) is none.
      planCalls().missedSince(user.id, since).catch(() => []),
      // Followed items (botsBots/planFollow.ts): someone else said done, someone can't, a must-not-miss one nobody did. None before 0081.
      followOn() ? planFollows().activitySince(user.id, since).catch(() => []) : Promise.resolve([]),
    ]);
    const rows = feedOf({
      now: t, tzOffsetMinutes: tz, days, jobs: jobs.map(feedJob), tasks, events: evs, words: wordsByDay(voiceRows, tz, appName), calls, follows,
      projects: Object.fromEntries(projects.map((p) => [p.id, p.name])),
    });
    return { rows, voiceRows };
  };

  app.get("/v1/shell/activity", RL, async (req, reply) => {
    const user = await who(req, reply);
    if (!user) return reply;
    const tz = tzOf(req.query);
    const q = (req.query ?? {}) as { bot?: unknown; type?: unknown };
    try {
      const [{ rows }, minutes, cleared] = await Promise.all([
        feedFor(user, tz), saved(user, tz).catch(() => 0),
        youStore().getSettings(user.id).then((s) => new Set(s.privacy.cleared ?? []), () => new Set<string>()),
      ]);
      const week = weekOf(rows, weekAndMonthStart(now(), tz).week, minutes);
      const shown = filterFeed(rows.filter((r) => !cleared.has(r.id)), { ...(typeof q.bot === "string" ? { bot: q.bot } : {}), ...(typeof q.type === "string" ? { kind: q.type } : {}) });
      return reply.send({ now: now(), week, rows: shown.slice(0, 80) });
    } catch (err) { return fail(req, reply, err); }
  });

  const clearing = new Map<string, Promise<unknown>>();
  // An Activity row off the list (its ✕): only the list forgets it, never the job, the payment or the words themselves.
  app.post("/v1/shell/activity/clear", RL, async (req, reply) => {
    const user = await who(req, reply);
    if (!user) return reply;
    try {
      const store = youStore();
      // One after another for each person: six rows taken off at once are six reads and writes of the same settings, and only the last would stay.
      const before = clearing.get(user.id) ?? Promise.resolve();
      const mine = before.catch(() => undefined).then(async () => {
        const next = withCleared(await store.getSettings(user.id), (req.body as { id?: unknown } | null)?.id);
        if (next) await store.putSettings(user.id, next, now());
        return !!next;
      });
      clearing.set(user.id, mine);
      const kept = await mine.finally(() => { if (clearing.get(user.id) === mine) clearing.delete(user.id); });
      if (!kept) return reply.code(400).send({ code: "bad_request", message: "That isn't a row of Activity." });
      return reply.send({ ok: true });
    } catch (err) { return fail(req, reply, err); }
  });

  app.get("/v1/shell/search", RL, async (req, reply) => {
    const user = await who(req, reply);
    if (!user) return reply;
    const q = String((req.query as { q?: unknown } | null)?.q ?? "").slice(0, 200);
    try {
      if (!q.trim()) return reply.send(searchAll("", {}));
      return reply.send(searchAll(q, await readSearchSources(deps, user, tzOf(req.query))));
    } catch (err) { return fail(req, reply, err); }
  });

  app.post("/v1/shell/route", { config: { rateLimit: { max: Math.min(60, deps.rateLimit.rateLimit.max), timeWindow: deps.rateLimit.rateLimit.timeWindow } } }, async (req, reply) => {
    const user = await who(req, reply);
    if (!user) return reply;
    const b = (req.body ?? {}) as { message?: unknown; bot?: unknown; recent?: unknown };
    const message = typeof b.message === "string" ? b.message.trim() : "";
    if (!message) return reply.code(400).send({ code: "bad_request", message: "message is what the person said." });
    // What was said just before, when the app sends it ({ said, by?, answer? }, the last three): a follow-up is read as one.
    const recent = (Array.isArray(b.recent) ? b.recent : []).slice(-3).flatMap((t) => {
      const o = (t && typeof t === "object" ? t : {}) as Record<string, unknown>;
      if (typeof o.said !== "string" || !o.said.trim()) return [];
      return [{ said: o.said.slice(0, 600), ...(typeof o.by === "string" && SLUG.test(o.by) ? { by: o.by } : {}), ...(typeof o.answer === "string" ? { answer: o.answer.slice(0, 600) } : {}) }];
    });
    if (message.length > MESSAGE_MAX) return reply.code(413).send({ code: "bad_request", message: `A message may be ${MESSAGE_MAX} characters at most.` });
    const bot = typeof b.bot === "string" && SLUG.test(b.bot) ? b.bot : undefined;
    try {
      return reply.send(await routeOf(deps, user.id, message.slice(0, MESSAGE_MAX), bot, undefined, recent));
    } catch {
      // Nobody could be asked: the front door answers it, as it always has.
      return reply.send(previewOf("tailzu", "X0", "none", 0));
    }
  });

  app.post("/v1/shell/ask", RL, async (req, reply) => {
    const user = await who(req, reply);
    if (!user) return reply;
    const b = (req.body ?? {}) as Record<string, unknown>;
    const message = typeof b.message === "string" ? b.message.trim() : "";
    if (!message) return reply.code(400).send({ code: "bad_request", message: "message is what the person said." });
    const bot = typeof b.bot === "string" && SLUG.test(b.bot) ? b.bot : "any";
    // An ask from the apps' outbox (typed offline) carries the id it got when it was typed: it is answered once, however often it is sent
    // (src/shell/sentAsks.ts). A retry of one that was answered gets that answer; one still out is told so (409) and tries again later.
    const clientId = typeof b.clientId === "string" ? b.clientId : undefined;
    if (b.clientId !== undefined && !(clientId && CLIENT_ID.test(clientId))) return reply.code(400).send({ code: "bad_request", message: "clientId is 8 to 64 letters, digits, - or _." });
    const typedAt = typedAtOf(b.typedAt, now());
    if (clientId) {
      let c: Claim;
      try { c = await sent().claim(user.id, clientId, now(), typedAt); } catch (err) {
        req.log.error(err);
        return reply.code(503).send({ code: "try_again", message: "Couldn't send that yet. It goes again soon." });
      }
      if (c.state === "sent") return reply.header("idempotent-replayed", "true").send(c.reply);
      if (c.state === "sending") return reply.code(409).send({ code: "ask_in_flight", message: "That ask is already on its way." });
    }
    const letGo = async (): Promise<void> => { if (clientId) await sent().release(user.id, clientId).catch((err) => req.log.warn({ err }, "shell: ask id not let go")); };
    /** Answered: written down for a retry, and put in their chat when nobody is looking at the answer. Talk (`draw`) keeps its own. */
    const answered = async (out: Pick<AskReply, "answer" | "result"> & { shell?: Record<string, unknown> }): Promise<void> => {
      // Ask hands a task to a bot and says its answer aloud (agent/botDoor.ts), which loses a picture, a page or a link: `keep: "made"` puts
      // such an answer in their chat, and says it is there, so Ask only tells them to look where it really is.
      if (b.keep === "made" && out.shell && leftSomething(out)) {
        const keeper = sentAskKeeper();
        if (keeper && await keeper(user.id, message, out).then(() => true, (err) => { req.log.warn({ err: (err as Error)?.name }, "shell: answer not put in the chat"); return false; })) out.shell.kept = true;
      }
      if (clientId) await sent().done(user.id, clientId, out, now()).catch((err) => req.log.warn({ err }, "shell: sent ask not kept"));
      if ((clientId && b.draw !== true) || b.keep === true) await sentAskKeeper()?.(user.id, message, out).catch((err) => req.log.warn({ err: (err as Error)?.name }, "shell: answer not put in the chat"));
    };
    // "Every Friday at 5, sum up my week": a routine to set up (src/routines), not a question to answer now. Ask shows its card and
    // nothing is kept until the person saves it. Rules only (routines/words.ts), so an ordinary ask costs nothing more.
    if (deps.routines && !(Array.isArray(b.attachments) && b.attachments.length)) {
      const draft = await deps.routines.draft(user.id, message, calendarTz(b.tz), bot).catch((err) => { req.log.warn({ err }, "shell: routine not read"); return null; });
      if (draft) {
        const slug = draft.bot?.slug ?? "tailzu", name = draft.bot?.name ?? "X0";
        const text = `${draft.when}: ${draft.task}. Save it as a routine?`;
        const out = {
          result: { text, notes: [], paise: 0 },
          shell: { bot: { slug, name, color: previewOf(slug, name, "chosen", 1).color }, text, paise: 0, needs: 0, routine: draft },
        };
        await answered(out);
        return reply.send(out);
      }
    }
    const body: Record<string, unknown> = {
      message, device: b.device === "desktop" ? "desktop" : "phone", mode: b.mode === "voice" ? "voice" : "text",
      // A bot only while the bots platform is on; "tailzu" is the front door's own road.
      ...(deps.bots && bot !== "tailzu" ? { bot } : {}),
      ...(Array.isArray(b.attachments) && b.attachments.length ? { attachments: b.attachments.slice(0, 8) } : {}),
      // Xode's own page asks about one project (screens/code.ts codeAsk); POST /v1/ask checks the id.
      ...(typeof b.projectId === "string" && b.projectId ? { projectId: b.projectId } : {}),
      // The app's stream id: the words go to it as they come (POST /v1/ask checks it; live/askStream.ts).
      ...(typeof b.streamId === "string" && b.streamId ? { streamId: b.streamId } : {}),
      // Talk's thread draws the answer, so the bot that answers is asked what to draw under its words (docs/show.md
      // section 2, docs/talk-door.md). Only a caller that passes this gets a drawing; Ask and the outbox pass none.
      ...(b.draw === true ? { draw: true } : {}),
      // Talk: every app the person connected, and their sites (docs/talk-door.md section 6b). Talk passes it; an ask sent to Xobe's own
      // bot ("talk", as the desktop's one key does when Xobe's router named it) gets the same reach.
      ...(b.everyApp === true || bot === "talk" ? { everyApp: true } : {}),
      // What they said just before in the thread (Talk): a follow-up is read with it (POST /v1/ask checks it).
      ...(Array.isArray(b.recent) && b.recent.length ? { recent: b.recent.slice(-3) } : {}),
      // The thread before those, outlined (Talk; bots/thread.ts): the bot that answers is shown it, read in layers when long.
      ...(Array.isArray(b.earlier) && b.earlier.length ? { earlier: b.earlier } : {}),
      // The photo the thread sent just before (Talk): what make_picture changes when this message sends none (POST /v1/ask checks it).
      ...(Array.isArray(b.photos) && b.photos.length ? { photos: b.photos } : {}),
      // Their clock, when the device said it: "tomorrow at 9" is theirs, not India's. An app that sends none gets the default there.
      ...(typeof b.tz === "number" && Number.isFinite(b.tz) ? { tz: calendarTz(b.tz) } : {}),
    };
    const key = req.headers["idempotency-key"] ? String(req.headers["idempotency-key"]) : clientId ? `ask:${clientId}` : "";
    let r: Awaited<ReturnType<typeof app.inject>>;
    try {
      r = await app.inject({
        method: "POST", url: "/v1/ask", payload: body,
        headers: { authorization: String(req.headers["authorization"] ?? ""), "content-type": "application/json", ...(key ? { "idempotency-key": key } : {}) },
      });
    } catch (err) { await letGo(); throw err; }
    let j: AskReply;
    try { j = JSON.parse(r.body) as AskReply; } catch { await letGo(); return reply.code(r.statusCode >= 400 ? r.statusCode : 502).send({ code: "ask_failed", message: "Couldn't answer that" }); }
    if (r.statusCode < 200 || r.statusCode >= 300) { await letGo(); return reply.code(r.statusCode).send(j); }
    const slug = j.bot?.slug ?? (j.result?.job || j.decision?.route === "code" ? "code" : "tailzu");
    const name = j.bot?.name ?? (slug === "code" ? "Xode" : "X0");
    const upi = (j.answer?.opens ?? []).map((x) => upiOf(x.url)).find((x) => !!x);
    // From a private window (agent/botDoor.ts): what was asked there is written down nowhere, the list of what they did included.
    if (b.private !== true) await events().add(user.id, { kind: "ask", bot: slug, title: message, paise: Math.max(0, Math.round(j.result?.paise ?? 0)), amountPaise: 0, payee: "" }, now()).catch((err) => req.log.warn({ err }, "shell: ask not written down"));
    started.add(user.id);
    const out = {
      ...j,
      shell: {
        bot: { slug, name, color: previewOf(slug, name, "chosen", 1).color }, text: j.result?.text ?? "", paise: j.result?.paise ?? 0,
        needs: j.answer?.approvals?.length ?? 0, ...(upi ? { upi: upi.link } : {}),
        // What the everyday tools found (src/everyday): Ask's answer page draws them as cards (GET /v1/everyday/finds/:id).
        ...(typeof j.answer?.finds === "string" && j.answer.finds ? { finds: j.answer.finds } : {}),
        // A bot made from Talk (bots/blueprint/maker.ts): its questions' token, or the bot made, for Talk's card.
        ...(j.answer?.made && typeof j.answer.made === "object" ? { made: j.answer.made } : {}),
        // A routine the bot got ready itself (bots/talkTools.ts): the same card to save as one read off the words above.
        ...(j.answer?.routine && typeof j.answer.routine === "object" ? { routine: j.answer.routine } : {}),
        ...(typeof (j.result?.job as { id?: unknown } | undefined)?.id === "string" ? { job: (j.result!.job as { id: string }).id } : {}),
        ...(clientId ? { clientId, ...(typedAt ? { typedAt } : {}) } : {}),
      },
    };
    await answered(out);
    return reply.send(out);
  });

  app.post("/v1/shell/receipts", RL, async (req, reply) => {
    const user = await who(req, reply);
    if (!user) return reply;
    const b = (req.body ?? {}) as { upi?: unknown; bot?: unknown; title?: unknown };
    const upi = upiOf(b.upi);
    if (!upi) return reply.code(400).send({ code: "bad_request", message: "upi is the payment link the bot filled in." });
    const bot = typeof b.bot === "string" && SLUG.test(b.bot) && b.bot !== "any" ? b.bot : "tailzu";
    const title = (typeof b.title === "string" && b.title.trim()) || upi.note || `Payment to ${upi.name}`;
    try {
      const receipt = await events().add(user.id, { kind: "paid", bot, title, paise: 0, amountPaise: upi.amountPaise, payee: upi.name }, now());
      started.add(user.id);
      // The payment is written down whatever comes of this: a bill that could not be ticked is only asked about again.
      await billPaid(user.id, { title, payee: upi.name }, now()).catch((err: unknown) => { req.log.warn({ err: (err as Error)?.name }, "receipts: the bill could not be ticked"); });
      return reply.code(201).send({ receipt });
    } catch (err) { return fail(req, reply, err); }
  });

  app.get<{ Params: { id: string } }>("/v1/shell/receipts/:id", RL, async (req, reply) => {
    const user = await who(req, reply);
    if (!user) return reply;
    try {
      const e = await events().get(user.id, req.params.id);
      return e && e.kind === "paid" ? reply.send({ receipt: e }) : reply.code(404).send({ code: "not_found", message: "No such receipt" });
    } catch (err) { return fail(req, reply, err); }
  });

  app.get("/v1/shell/tasks", RL, async (req, reply) => {
    const user = await who(req, reply);
    if (!user) return reply;
    const tz = tzOf(req.query);
    try {
      const today = dayStartOf(now(), tz);
      const [{ rows, voiceRows }, upcoming] = await Promise.all([feedFor(user, tz, 1), upcomingForShell(calendar(), user.id, now(), tz)]);
      // A missed call is not one of the day's tasks: it is in Activity, never counted here.
      const mine = rows.filter((r) => r.type !== "words" && r.type !== "call" && (r.at >= today || r.mark === "needs" || r.mark === "working"));
      const words = voiceRows.filter((v) => v.at >= today).reduce((n, v) => n + v.words, 0);
      const dueToday = (upcoming.todos ?? []).filter((t) => t.overdue || /^today\b/i.test(t.due ?? "")).length;
      const took = mine.filter((r) => r.mark === "done" || r.mark === "working").length;
      return reply.send({
        rows: mine, upcoming, took, total: mine.length + dueToday, minutesSaved: Math.round(words / TYPING_WPM),
      });
    } catch (err) { return fail(req, reply, err); }
  });

  app.get("/v1/shell/today", RL, async (req, reply) => {
    const user = await who(req, reply);
    if (!user) return reply;
    const tz = tzOf(req.query);
    try {
      const today = dayStartOf(now(), tz);
      const [{ rows, voiceRows }, days] = await Promise.all([feedFor(user, tz, 1), todayForShell(calendar(), user.id, now(), tz)]);
      const day = wordsDay(voiceRows.filter((v) => v.at >= today), tz);
      return reply.send({
        // The day's work: never the words (the Keylessbord card has them), nor a missed call (Activity's, as on Home's tasks).
        calendar: days, rows: rows.filter((r) => r.type !== "words" && r.type !== "call"),
        keybot: { ...day, minutesSaved: Math.round(day.words / TYPING_WPM) },
      });
    } catch (err) { return fail(req, reply, err); }
  });

  app.get("/v1/shell/started", RL, async (req, reply) => {
    const user = await who(req, reply);
    if (!user) return reply;
    if (started.has(user.id)) return reply.send({ started: true });
    try {
      const yes = await anyOf([
        readJobs(deps, user.id, 1).then((j) => j.length > 0),
        readTasks(deps, user.id, 1).then((t) => t.length > 0),
        events().any(user.id),
        deps.bots ? deps.bots.list(user.id).then((l) => l.some((b) => !b.builtin)) : Promise.resolve(false),
        wroteAny(user),
      ]);
      if (yes) started.add(user.id);
      return reply.send({ started: yes });
    } catch (err) { return fail(req, reply, err); }
  });

  /** Glance v2: the X0 widget's document (src/widgets/glance.ts). The person's records, what they have seen, their name and language. */
  const glanceV2 = async (req: FastifyRequest, reply: FastifyReply, user: AuthedUser, tz: number): Promise<FastifyReply> => {
    const t = now();
    const q = (req.query ?? {}) as Record<string, unknown>;
    const wantSteps = String(q.steps ?? "") === "1" && planOn("app");
    const [jobs, tasks, list, minutes, profile, plan] = await Promise.all([
      readJobs(deps, user.id), readTasks(deps, user.id),
      deps.bots ? deps.bots.list(user.id).catch(() => []) : Promise.resolve([]),
      saved(user, tz).catch(() => 0),
      (o.profile ?? getProfile)(user).catch(() => null),
      // Nudj's line and its one question (botsBots/planEase.ts), when its simpler page is on; the widget never fails for it. A build
      // whose widgets switch their lines on their own (steps=1, the app release) is given the line as it will read later on too.
      planOn("page") ? planEase().line(user.id, tz, { steps: wantSteps }).catch(() => null) : Promise.resolve(null),
    ]);
    const asked = req.headers["x-app-language"];
    const lang = (typeof asked === "string" && asked) || (typeof q.lang === "string" && q.lang.slice(0, 32)) || profile?.language || "";
    const hg = isHinglish(lang);
    const payload = (o.widgetsConfig ?? widgetsConfig)({
      userId: user.id, platform: q.platform === "ios" || q.platform === "android" ? q.platform : undefined, ...(lang ? { locale: lang } : {}), signedIn: true, now: t,
    });
    const k = widgetKnobs(payload);
    const store = o.glance ?? glanceStore();
    const before = await store.get(user.id).catch(() => emptyGlanceState());
    const state = withGlance(before, t, Math.max(0, k.flag("x0.lookGapMin", 10)) * 60_000);
    const input: GlanceInput = {
      now: t, tz, hg, name: greetingName(user, profile?.fullName).split(/\s+/)[0] ?? "",
      bots: list.map((b) => ({ slug: b.slug, name: b.name, colour: b.colour, purpose: b.purpose, builtin: b.builtin })),
      jobs: jobs.map(jobLite),
      tasks: tasks.map((x) => ({ id: x.id, state: x.state, title: x.title, approval: x.approval, createdAt: x.createdAt, updatedAt: x.updatedAt })),
      minutesSaved: minutes, state,
      ...(plan ? {
        plan: {
          line: plan.widget ? { line: plan.widget.line, lock: plan.widget.lock, leads: plan.widget.leads } : null,
          // Outside the app: its words with no amount in them (botsBots/planSafe.ts).
          needs: plan.needs ? { item: plan.needs.item, question: lockSafe(plan.needs.question, 80), buttons: plan.needs.buttons, until: plan.needs.until } : null,
        },
      } : {}),
    };
    // The AI digest, when it is on and enough moved: written once per change, waited for a moment at most (src/widgets/digest.ts).
    let digest: string | null = null;
    if (o.digest?.on ?? getConfig().WIDGET_DIGEST) {
      const changes = glanceChanges(input, payload);
      if (changes.length >= Math.max(1, k.flag("x0.digest.min", 3))) {
        digest = await digestFor(user.id, changes, hg, before.digest, {
          ...(o.digest?.call ? { call: o.digest.call } : {}), waitMs: k.flag("x0.digest.waitMs", 2500), maxPaise: k.flag("x0.digest.maxPaise", 20), now,
          save: (d) => store.update(user.id, (s) => ({ ...s, digest: d })),
        });
      }
    }
    const g = glanceV2Of({ ...input, digest }, payload);
    // The steps: Nudj's line from each moment it changes, and the lock words then (widgets/glance.ts glanceSteps). `base` is the
    // glance with no plan line, for the moments the plan doesn't lead the lock screen.
    if (wantSteps && plan?.steps?.length && input.plan) {
      const base = glanceV2Of({ ...input, digest, plan: { ...input.plan, line: null } }, payload);
      const steps = glanceSteps(g, base, plan.steps);
      if (steps.length) g.steps = steps;
    }
    // THE SERVER-DRAWN LOOK (experience/native/*; docs/native-looks.md). A build that can draw nlook sends the catalog version it
    // HOLDS as `nl`, and the names of what it can draw as `can`; the server then names a design for each SURFACE this phone
    // has — the two widget kinds and "Bots at work" — but only one whose `since` is at or below that number and which this
    // phone has not reported bad. Nothing added when the switch is off, the build says nothing, or no design passes: the
    // widget then draws the view compiled into its own build.
    //
    // This is also the only request that knows THIS phone, so it is where the pushed surfaces are named too: the iPhone's
    // Live Activity reads `look.bots` for its own in-app updates, and the Android notice reads it for every post.
    const nl = Math.max(0, Math.round(Number(q.nl)) || 0);
    const can = new Set(String(q.can ?? "").split(",").map((x) => x.trim()).filter(Boolean).slice(0, 8));
    // Only a NativeLook1 build ever sends `nl`, so the number says the capability as well as the version.
    if (nl > 0) can.add(NLOOK_CAPS.look1);
    if (can.has(NLOOK_CAPS.look1)) {
      const look = glanceLook({
        can, platform: q.platform === "android" ? "android" : "ios", userId: user.id, nl,
        bad: badLookIds(before, designSince),
        // Board names are words, so they come from the same knobs the rest of the glance is worded from.
        boardName: (id) => boardNameOf(id, x0Words(payload, hg)),
        ...(() => {
          const vars = widgetVars({ now: t, sinceAt: before.sinceAt, moved: glanceChanges(input, payload).length });
          return vars ? { vars } : {};
        })(),
      });
      if (look) Object.assign(g, look);
    }
    await store.update(user.id, (s) => ({ ...s, lastAt: state.lastAt, sinceAt: state.sinceAt }))
      .catch((err) => req.log.warn({ err: (err as Error)?.name }, "shell: glance not remembered"));
    return reply.header("cache-control", "private, no-store").send(g);
  };

  app.get("/v1/shell/glance", RL, async (req, reply) => {
    const user = await who(req, reply);
    if (!user) return reply;
    const tz = tzOf(req.query);
    if (String((req.query as { v?: unknown } | null)?.v ?? "") === "2") {
      try { return await glanceV2(req, reply, user, tz); } catch (err) { return fail(req, reply, err); }
    }
    try {
      const t = now();
      const [jobs, tasks, list, words] = await Promise.all([
        readJobs(deps, user.id), readTasks(deps, user.id),
        deps.bots ? deps.bots.list(user.id).catch(() => []) : Promise.resolve([]),
        voice(user, dayStartOf(t, tz)).catch(() => []),
      ]);
      return reply.send(glanceOf({ now: t, tz, jobs, tasks, bots: list, words: words.reduce((n, w) => n + w.words, 0) }));
    } catch (err) { return fail(req, reply, err); }
  });
}

/** The parts of POST /v1/ask's answer the shell reads. */
/** An answer with more to it than words: something made, found or left to press. */
const leftSomething = (o: Pick<AskReply, "answer" | "result">): boolean =>
  [o.answer?.images, o.answer?.artifacts, o.answer?.opens, o.result?.artifacts].some((l) => Array.isArray(l) && l.length > 0) || !!o.answer?.finds || !!o.answer?.show;

interface AskReply {
  decision?: { route?: string };
  result?: { text?: string; paise?: number; job?: unknown; artifacts?: unknown };
  bot?: { slug: string; name: string };
  answer?: { opens?: Array<{ label: string; url: string }>; approvals?: unknown[]; finds?: string; made?: unknown; routine?: unknown; images?: unknown; artifacts?: unknown; show?: unknown };
}

/** True as soon as one of them is (a failed one counts as no). */
async function anyOf(checks: Array<Promise<boolean>>): Promise<boolean> {
  return (await Promise.all(checks.map((c) => c.catch(() => false)))).some(Boolean);
}

export interface Glance {
  v: 1;
  at: number;
  /** The person's bots, in Home's order: needs-you first, then working, then the rest. */
  bots: Array<{ slug: string; name: string; color: string; state: "needs" | "working" | "idle"; doing?: string }>;
  needs: number;
  /** The first thing waiting on them, in a line. */
  ask?: { bot: string; question: string };
  keybot: { wordsToday: number };
  /** Xode job that is working now, and where it is. */
  job: { id: string; task: string; stage: number; of: number; stageName: string; spentPaise: number } | null;
}

/** The glance, from the same live state Home draws (experience/bots/live.ts). Pure. */
export function glanceOf(i: {
  now: number; tz: number; jobs: Parameters<typeof jobLite>[0][]; tasks: Array<{ id: string; state: "running" | "waiting" | "done" | "failed" | "cancelled"; title: string; approval: { id: string; connector: string; preview: string } | null; createdAt: number; updatedAt: number }>;
  bots: Array<{ slug: string; name: string; colour: string; purpose: string; builtin: boolean }>; words: number;
}): Glance {
  const live = liveFrom({
    bots: i.bots as BotLite[], jobs: i.jobs.map(jobLite), now: i.now, tzOffsetMinutes: i.tz, minutesSaved: 0, budgetPaise: 0,
    tasks: i.tasks.map((t) => ({ id: t.id, state: t.state, title: t.title, createdAt: t.createdAt, updatedAt: t.updatedAt, ...(t.approval ? { approval: t.approval } : {}) })),
  });
  const working = i.jobs.filter((j) => j.state === "running" || j.state === "queued" || j.state === "waiting_for_compute").sort((a, b) => b.updatedAt - a.updatedAt)[0];
  const stage = working ? stageOf(feedJob(working).phase) : null;
  const first = live.needs[0];
  return {
    v: 1, at: i.now,
    bots: live.bots.map((b) => ({ slug: b.slug, name: b.name, color: b.color, state: b.state, ...(b.doing ? { doing: b.doing } : {}) })),
    needs: live.needs.length,
    ...(first ? { ask: { bot: first.botName, question: first.question } } : {}),
    keybot: { wordsToday: Math.max(0, Math.round(i.words)) },
    job: working && stage ? { id: working.id, task: working.task, stage: stage.at + 1, of: stage.of, stageName: stage.name, spentPaise: working.spentPaise } : null,
  };
}
