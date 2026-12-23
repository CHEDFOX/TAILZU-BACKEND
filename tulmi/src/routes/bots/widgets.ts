/**
 * QUICK ACCESS FROM OUTSIDE THE APP: the Home Screen and Lock Screen widgets, a notification's buttons and the reply typed into
 * one (src/widgets; docs/widgets.md). Registered by routes/bots/botsBots.ts, beside Spaces, whose parts it reads.
 *
 *   GET    /v1/widgets/now?tz=&platform=     -> NowDoc   both widgets' rows, already worded, with links and buttons, and the look
 *                                             (session). The app writes it to the App Group / SharedPreferences as it is.
 *   POST   /v1/widgets/token { device }      -> { token, expiresAt, scopes, path } | { token: null }   the widget's own narrow
 *                                             token for this phone, replacing its last (session). Off: { token: null }.
 *   DELETE /v1/widgets/token { device? }     -> { revoked }   this phone's token, or every one (session; sign-out sends it)
 *   POST   /v1/widgets/act { item, action, text?, key? }   -> { ok, state, repeat? }   an answer (src/widgets/act.ts): with the
 *                                             widget's `X-Widget-Token` (needs-you answers and Done only), or the session
 *                                             (a notification's buttons and its reply)
 *   POST   /v1/widgets/focus { on, hold?, source? }   -> { ok, on }   the iPhone's X0 Bot Focus Filter, with the widgets'
 *                                             token and its "focus.set" scope (src/widgets/focus.ts; docs: perms2 §4): a Focus
 *                                             started or ended, so Nudj's calls wait. Never which Focus
 *   POST   /v1/widgets/activity-token { jobId, token, platform?, env? }   -> { ok, push, removed? }   the "Bots at work" Live Activity's
 *                                             APNs push token for one of the person's Xode jobs (session), so the server can move it
 *                                             while the app is shut (src/widgets/activity.ts). `push` false: server pushes are off (APNS_*
 *                                             not set) or not an iPhone, nothing is kept. No token: the activity ended, its token is forgotten
 *
 * Every read and write is the person's own and goes through the services the app's own routes use, with their checks. The rows say
 * nothing the person's app would not (no amounts, a message's words only as the server allows, marked private).
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { resolveUser, type AuthedUser } from "../../auth/supabase.js";
import { jobLite } from "../../experience/bots/deps.js";
import { CONNECTOR_BOT, type JobLite } from "../../experience/bots/live.js";
import { QuickActs, type ActParts, type ActPolicy, type ActVia } from "../../widgets/act.js";
import { widgetsConfig, type WidgetsConfigFor } from "../../widgets/config.js";
import { buildNow, widgetKnobs, type NowInput, type PendingApproval, type PeopleShared, type PeopleTask } from "../../widgets/now.js";
import { DEVICE_RE, WidgetTokens, widgetTokenStore } from "../../widgets/token.js";
import { parseItem } from "../../widgets/items.js";
import { livePublish, setJobChangeHook } from "../../live/writes.js";
import { getConfig } from "../../config.js";
import { ActivityPusher } from "../../widgets/activity.js";
import { BotsNoticePusher } from "../../widgets/notice.js";
import { pushEngine } from "../../push/index.js";
import type { PushEngine } from "../../push/engine.js";
import { ApnsSender, apnsSettingsOf, type ApnsSettings } from "../../widgets/apns.js";
import { isHinglish } from "../../connectors/words.js";
import { x0Words } from "../../widgets/glance.js";
import { ACTIVITY_TOKEN_RE, activityTokenStore, badLookIds, glanceStore, JOB_ID_RE, markSeen, START_TOKEN_JOB, withBadLooks, type ActivityTokenStore, type GlanceStore } from "../../widgets/glanceStore.js";
import { designSince } from "../../experience/native/catalog.js";
import { TOPIC, jobTopic } from "../../live/topics.js";
import { spacesOn } from "../../botsBots/spacesSwitch.js";
import { planShareSwitchOn } from "../../billing/planShare.js";
import { PLAN_SHARE_DOOR } from "../../billing/planShareActs.js";
import { readFocusPost, setFocus } from "../../widgets/focus.js";
import { planPrefs } from "../../botsBots/planPrefs.js";
import { focusEnded } from "../../botsBots/planCallCheck.js";
import { focusLive } from "../../experience/bots/kit.js";
import type { BotsAreaDeps } from "./botsArea.js";
import type { SpaceParts } from "./botsSpaces.js";
import type { PlanEase } from "../../botsBots/planEase.js";

type Body = Record<string, unknown>;
const bodyOf = (b: unknown): Body => (b && typeof b === "object" && !Array.isArray(b) ? (b as Body) : {});
const queryOf = (req: FastifyRequest): Record<string, unknown> => (req.query as Record<string, unknown> | undefined) ?? {};
const header = (req: FastifyRequest, k: string): string => { const v = req.headers[k]; return typeof v === "string" ? v : Array.isArray(v) ? v[0] ?? "" : ""; };
const platformOf = (v: unknown): string | undefined => (v === "ios" || v === "android" ? v : undefined);
const tzOf = (v: unknown): number => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(-720, Math.min(840, n)) : 0; };

export interface WidgetRouteOptions {
  tokens?: WidgetTokens;
  acts?: QuickActs;
  config?: WidgetsConfigFor;
  now?: () => number;
  /** APNs for the Live Activity: null is off; absent reads APNS_* (config.ts). */
  apns?: ApnsSettings | null;
  /** Where Live Activity tokens are kept, and how a push goes (tests hand in fakes). */
  activityTokens?: ActivityTokenStore;
  apnsSender?: ConstructorParameters<typeof ActivityPusher>[0]["sender"];
  /** What the person has seen (an answer marks its thing seen). */
  glance?: GlanceStore;
  /** Nudj, whose buttons answer here too (botsBots/planEase.ts). */
  plan?: PlanEase;
  /** The push engine the Android ongoing notice sends through; null is off, absent reads the server's own (push/index.ts). */
  pushEngine?: Pick<PushEngine, "devicesWith" | "sendData"> | null;
}

/** Said once a process: the Live Activity pushes are off. */
let saidApnsOff = false;

/** The services an answer goes through, from what the server runs (any may be off). */
export function actPartsOf(deps: BotsAreaDeps, parts: Pick<SpaceParts, "tasks" | "threads">, plan: PlanEase | null = null): ActParts {
  const c = deps.connectors;
  const jobs = deps.jobs;
  const agent = deps.agent ?? null;
  return {
    // A space's task and a chat are Spaces': while it is off a button or a reply on one answers that it isn't there (spacesSwitch.ts).
    get spaceTasks() { return spacesOn() ? parts.tasks : null; },
    get threads() { return spacesOn() ? parts.threads : null; },
    // Nudj's own items (pt:, pe:, pm:): a to-do's Done and Later, a Move card's Move it and Keep, the box's Undo.
    plan: plan ? { scope: (item, action) => plan.scope(item, action), act: (userId, item, action) => plan.act(userId, item, action) } : null,
    // An ask to be put on someone's plan (billing/planShareActs.ts): the Share and Not now on its notification, answered by the
    // plan share routes themselves. Nothing while PLAN_SHARE is off, so with the switch off no button of its can answer anything.
    get planShare() { return planShareSwitchOn() ? PLAN_SHARE_DOOR : null; },
    approvals: c ? {
      async risk(userId, taskId) {
        const t = await c.store.getTask(userId, taskId);
        if (!t) return null;
        return { risk: t.approval?.risk ?? "", approvalId: t.approval?.id ?? "", waiting: t.state === "waiting" && !!t.approval };
      },
      approve: (userId, taskId, approvalId) => c.tasks.approve(userId, taskId, approvalId),
      deny: (userId, taskId, approvalId) => c.tasks.deny(userId, taskId, approvalId),
    } : null,
    jobs: jobs && agent ? {
      async question(userId, jobId) {
        const j = jobLite(await jobs.job(userId, jobId));
        if (j.state !== "waiting_for_you" || j.waitingOn !== "answer" || !j.question) return null;
        return { text: j.question.text, options: j.question.options ?? [] };
      },
      answer: (userId, jobId, answer) => agent.answer(userId, jobId, answer),
    } : null,
  };
}

export function registerWidgetRoutes(app: FastifyInstance, deps: BotsAreaDeps, parts: SpaceParts, o: WidgetRouteOptions = {}): void {
  const now = o.now ?? Date.now;
  const config = o.config ?? widgetsConfig;
  const tokens = o.tokens ?? new WidgetTokens(widgetTokenStore(), now);
  const acts = o.acts ?? new QuickActs(actPartsOf(deps, parts, o.plan ?? null), undefined, now);
  // A to-do ticked, un-ticked or taken out some other way (its own page, a meeting's notes, Talk): what the door was told about it before is over.
  o.plan?.calendar.onTick((userId, taskId) => acts.over(userId, `pt:${taskId}`));
  const RL = { config: deps.rateLimit };
  const tight = (max: number) => ({ config: { rateLimit: { max: Math.min(max, deps.rateLimit.rateLimit.max), timeWindow: deps.rateLimit.rateLimit.timeWindow } } });

  // THE "BOTS AT WORK" LIVE ACTIVITY'S PUSHES (src/widgets/activity.ts): every change to a job is heard (live/writes.ts), and a job whose
  // activity registered its token is pushed. Off, and nothing heard, kept or sent, unless APNs is configured.
  const apns = o.apns === undefined ? apnsSettingsOf(getConfig()) : o.apns;
  const activityTokens = o.activityTokens ?? activityTokenStore();
  const jobs = deps.jobs;
  const glance = o.glance ?? glanceStore();
  const pusher = apns && jobs ? new ActivityPusher({
    tokens: activityTokens, sender: o.apnsSender ?? new ApnsSender(apns, undefined, now), now,
    readJob: async (userId, jobId) => jobLite(await jobs.job(userId, jobId)),
    words: (userId, hg) => x0Words(config({ userId, signedIn: true, now: now() }), hg),
    // The same list the glance reads, so a push and a glance never choose from different inputs.
    badLooks: async (userId) => badLookIds((await glance.get(userId).catch(() => null)) ?? {}, designSince),
    log: { info: (m) => app.log.info(m), warn: (m) => app.log.warn(m) },
  }) : null;
  // THE ANDROID ONGOING NOTICE (src/widgets/notice.ts): the same job change, told to the person's Android phones as a data-only
  // push they draw themselves. Off unless ANDROID_BOTS_NOTICE is on, and then only to a binary that said LiveUpdate1.
  const notice = jobs ? new BotsNoticePusher({
    devices: async (userId) => {
      const engine = o.pushEngine === undefined ? pushEngine() : o.pushEngine;
      if (!engine) return [];
      // `phones`, not `tokens`: the widgets' own answer tokens are a different thing entirely and are already named above.
      // The language is the PROFILE's, the same one every other push to that phone is worded in, so nothing is remembered
      // for the notice anywhere. Which design it fills is named on the glance, not here (widgets/notice.ts).
      const phones = await engine.devicesWith(userId, "android", "LiveUpdate1", now());
      return phones.map((p) => ({ token: p.token, hg: isHinglish(p.locale ?? "") }));
    },
    readJob: async (userId, jobId) => jobLite(await jobs.job(userId, jobId)),
    words: (userId, hg) => x0Words(config({ userId, signedIn: true, now: now() }), hg),
    send: async (messages) => {
      const engine = o.pushEngine === undefined ? pushEngine() : o.pushEngine;
      return engine ? engine.sendData(messages) : [];
    },
    now,
    log: { info: (m) => app.log.info(m), warn: (m) => app.log.warn(m) },
  }) : null;
  setJobChangeHook(pusher || notice ? (userId, jobId) => { pusher?.jobChanged(userId, jobId); notice?.jobChanged(userId, jobId); } : null);
  if (!pusher && !saidApnsOff) {
    saidApnsOff = true;
    app.log.info(jobs ? "widgets: Live Activity pushes are off (APNS_KEY_ID, APNS_TEAM_ID, APNS_KEY_P8 and APNS_TOPIC are not all set)" : "widgets: Live Activity pushes are off (no Xode jobs)");
  }

  const who = async (req: FastifyRequest, reply: FastifyReply): Promise<AuthedUser | null> => {
    const user = await resolveUser(req.headers["authorization"]);
    if (!user) { reply.code(401).send({ code: "unauthorized", message: "Missing or invalid token" }); return null; }
    return user;
  };
  const cfgFor = (req: FastifyRequest, userId: string) => config({
    userId, platform: platformOf(queryOf(req).platform) ?? platformOf(bodyOf(req.body).platform),
    locale: header(req, "x-app-language") || undefined, signedIn: true, now: now(),
  });

  /** What the person's records say, for buildNow. Every read may fail: it is then empty, and the widget says what is true. */
  async function gather(user: AuthedUser, tz: number, payload: ReturnType<WidgetsConfigFor>): Promise<NowInput> {
    const k = widgetKnobs(payload);
    const on = k.flag("widgets.enabled", true);
    // From your people is all Spaces': while it is off nothing of it is read, and the widgets have no such section (buildNow).
    const spaces = spacesOn();
    const peopleOn = spaces && on && k.flag("widgets.people.enabled", true);
    const needsOn = on && k.flag("widgets.needs.enabled", true);
    const safe = <T>(p: Promise<T>, empty: T): Promise<T> => p.catch(() => empty);
    const mine = spaces ? await safe(parts.spaces.mine(user.id), []) : [];
    const names = new Map(mine.map((s) => [s.id, s.name]));
    const [messages, shared, given, jobs, waiting] = await Promise.all([
      peopleOn ? safe(parts.threads.recentFrom(user.id, { chats: k.flag("widgets.people.chats", 8), includeMuted: k.flag("widgets.people.includeMuted", false) }), []) : Promise.resolve([]),
      peopleOn ? Promise.all(mine.map((s) => safe(parts.items.list(user.id, s.id), []).then((items) => items.filter((i) => !i.byYou).slice(0, 10)
        .map((i): PeopleShared => ({ itemId: i.id, spaceId: i.spaceId, spaceName: names.get(i.spaceId ?? "") ?? "", by: i.by, title: i.title, at: i.at }))))).then((x) => x.flat())
        : Promise.resolve([] as PeopleShared[]),
      spaces ? safe(parts.tasks.givenTo(user.id), []) : Promise.resolve([]),
      needsOn && deps.jobs ? safe(deps.jobs.listJobs(user.id, 50).then((js) => js.map(jobLite)), [] as JobLite[]) : Promise.resolve([] as JobLite[]),
      needsOn && deps.connectors ? safe(deps.connectors.tasks.list(user.id, 20), []) : Promise.resolve([]),
    ]);
    const theirs: PeopleTask[] = given.filter((t) => !t.byYou && t.mine?.status === "todo").map((t) => ({
      taskId: t.id, spaceId: t.spaceId, spaceName: t.spaceName, by: t.setBy, title: t.title, kind: t.kind, at: t.givenAt ?? t.at ?? now(), due: t.at,
    }));
    const approvals: PendingApproval[] = waiting.filter((t) => t.state === "waiting" && t.approval).map((t) => {
      const bot = CONNECTOR_BOT[t.approval!.connector] ?? "tailzu";
      return {
        taskId: t.id, approvalId: t.approval!.id, title: t.title, preview: t.approval!.preview, risk: t.approval!.risk, at: t.updatedAt,
        who: k.label(`widgets.who.${bot}`, bot === "tailzu" ? "X0" : bot), bot,
      };
    });
    return {
      now: now(), tzOffsetMinutes: tz, inSpaces: mine.length > 0, ...(spaces ? {} : { spacesOff: true }),
      people: { messages, shared, tasks: peopleOn ? theirs : [] },
      needs: { jobs, approvals, tasks: needsOn ? theirs : [], codeBotName: k.label("widgets.who.code", "Xode") },
      tokenReady: k.flag("widgets.token.enabled", true),
    };
  }

  app.get("/v1/widgets/now", RL, async (req, reply) => {
    const user = await who(req, reply);
    if (!user) return reply;
    const payload = cfgFor(req, user.id);
    try {
      const doc = buildNow(await gather(user, tzOf(queryOf(req).tz), payload), payload);
      return reply.header("cache-control", "private, no-store").send(doc);
    } catch (err) {
      req.log.error({ err: (err as Error)?.name }, "widgets: now failed");
      return reply.code(500).send({ code: "failed", message: "Couldn't read that just now." });
    }
  });

  app.post("/v1/widgets/token", tight(20), async (req, reply) => {
    const user = await who(req, reply);
    if (!user) return reply;
    const k = widgetKnobs(cfgFor(req, user.id));
    const device = bodyOf(req.body).device;
    if (typeof device !== "string" || !DEVICE_RE.test(device)) return reply.code(400).send({ code: "bad_request", message: "device is this phone's install id." });
    // Off: no token, and none of the phone's old ones stands either.
    if (!k.flag("widgets.enabled", true) || !k.flag("widgets.token.enabled", true)) {
      await tokens.revoke(user.id, device).catch(() => 0);
      return reply.send({ token: null });
    }
    try {
      const t = await tokens.issue(user.id, device, {
        ttlMs: Math.max(5, k.flag("widgets.token.ttlMin", 1440)) * 60_000,
        maxPerUser: Math.max(1, k.flag("widgets.token.maxPerUser", 5)),
      });
      return reply.header("cache-control", "no-store").send({ ...t, renewAt: k.flag("widgets.token.renewAt", 0.5), path: k.flag("widgets.act.path", "/v1/widgets/act") });
    } catch (err) {
      req.log.error({ err: (err as Error)?.name }, "widgets: token failed");
      return reply.code(503).send({ code: "failed", message: "Couldn't do that just now." });
    }
  });

  app.delete("/v1/widgets/token", tight(20), async (req, reply) => {
    const user = await who(req, reply);
    if (!user) return reply;
    const device = bodyOf(req.body).device ?? queryOf(req).device;
    try {
      return reply.send({ revoked: await tokens.revoke(user.id, typeof device === "string" && DEVICE_RE.test(device) ? device : undefined) });
    } catch {
      return reply.code(503).send({ code: "failed", message: "Couldn't do that just now." });
    }
  });

  app.post("/v1/widgets/act", tight(60), async (req, reply) => {
    // The widget's own token, or the session; never both read as one. A widget token is not a session anywhere else.
    const widgetToken = header(req, "x-widget-token");
    let userId: string;
    let via: ActVia;
    if (widgetToken) {
      const v = await tokens.verify(widgetToken).catch(() => null);
      if (!v) return reply.code(401).send({ code: "widget_token", message: "Open X0 to finish." });
      userId = v.userId;
      via = { kind: "widget", scopes: v.scopes };
    } else {
      const user = await who(req, reply);
      if (!user) return reply;
      userId = user.id;
      via = { kind: "session" };
    }
    const k = widgetKnobs(cfgFor(req, userId));
    if (!k.flag("widgets.enabled", true) && via.kind === "widget") return reply.code(403).send({ code: "open_app", message: "Open X0 to answer." });
    const policy: ActPolicy = {
      inPlaceRisks: k.list("widgets.needs.inPlaceRisks", ["read", "write", "send"]),
      modes: k.obj<Record<string, unknown>>("widgets.needs.modes", {}),
      tokenEnabled: k.flag("widgets.token.enabled", true),
    };
    const b = bodyOf(req.body);
    const out = await acts.run(userId, { item: b.item, action: b.action, text: b.text, key: b.key }, via, policy);
    // The person's open screens follow (a widget's call has no session for the write hook to find, so it is said here). Spaces and
    // chats publish their own.
    const item = parseItem(b.item);
    if (out.status === 200 && item && (item.kind === "task" || item.kind === "job")) {
      livePublish(userId, item.kind === "job" ? [jobTopic(item.jobId), TOPIC.code, TOPIC.home, TOPIC.activity] : [TOPIC.tasks, TOPIC.activity, TOPIC.home]);
      // Answered is seen: what it was about, as of now (a job that finishes later is news again).
      void markSeen(userId, { ids: [item.kind === "job" ? item.jobId : item.taskId] }, now(), o.glance);
    }
    return reply.code(out.status).header("cache-control", "no-store").send(out.body);
  });

  /**
   * THE iPHONE FOCUS FILTER'S OWN DOOR (src/widgets/focus.ts; docs: perms2 §4.2). iOS runs X0 Bot's Focus Filter when a Focus
   * starts and when it ends, outside any screen and with no session to use, so it posts with the WIDGETS' token — and only
   * with the "focus.set" scope, which a token gets at its next issue. All it may say is on or off and which of the two holds
   * the person picked; never which Focus, and never anything else.
   */
  app.post("/v1/widgets/focus", tight(60), async (req, reply) => {
    const widgetToken = header(req, "x-widget-token");
    if (!widgetToken) return reply.code(401).send({ code: "widget_token", message: "Open X0 to finish." });
    const v = await tokens.verify(widgetToken).catch(() => null);
    if (!v) return reply.code(401).send({ code: "widget_token", message: "Open X0 to finish." });
    if (!v.scopes.includes("focus.set")) return reply.code(403).send({ code: "open_app", message: "Open X0 to finish." });
    if (!focusLive()) return reply.code(403).send({ code: "focus_off", message: "That isn't switched on here." });
    const post = readFocusPost(req.body);
    if ("error" in post) return reply.code(400).send({ code: "bad_request", message: post.error });
    try {
      const r = await setFocus(planPrefs(), v.userId, post, now());
      // The Focus has just ended: the one notice about everything that waited goes now (botsBots/planCallCheck.ts).
      if (r.ended) void focusEnded(v.userId, now()).catch(() => undefined);
      return reply.header("cache-control", "no-store").send({ ok: true, on: r.on });
    } catch (err) {
      req.log.error({ err: (err as Error)?.name }, "widgets: focus failed");
      return reply.code(503).send({ code: "failed", message: "Couldn't do that just now." });
    }
  });

  app.post("/v1/widgets/activity-token", tight(30), async (req, reply) => {
    const user = await who(req, reply);
    if (!user) return reply;
    const b = bodyOf(req.body);
    const jobId = typeof b.jobId === "string" ? b.jobId : "";
    if (!JOB_ID_RE.test(jobId)) return reply.code(400).send({ code: "bad_request", message: "jobId is Xode job's id." });
    // The activity ended (no token): its token is forgotten.
    if (b.token === undefined || b.token === null) {
      await activityTokens.drop(user.id, jobId).catch(() => undefined);
      return reply.header("cache-control", "no-store").send({ ok: true, push: !!pusher, removed: true });
    }
    const token = typeof b.token === "string" ? b.token.trim().toLowerCase() : "";
    if (!ACTIVITY_TOKEN_RE.test(token)) return reply.code(400).send({ code: "bad_request", message: "token is the activity's push token, in hex." });
    if (b.env !== undefined && b.env !== "production" && b.env !== "sandbox") return reply.code(400).send({ code: "bad_request", message: "env is production or sandbox." });
    // Live Activities are the iPhone's: any other platform has nothing to push to.
    if (!pusher || !jobs || (b.platform !== undefined && b.platform !== "ios")) return reply.header("cache-control", "no-store").send({ ok: true, push: false });
    // Only the person's own job: the job router refuses anyone else's.
    const job = await jobs.job(user.id, jobId).catch(() => null);
    if (!job) return reply.code(404).send({ code: "not_found", message: "No such job." });
    try {
      const lang = header(req, "x-app-language") || (typeof b.language === "string" ? b.language : "");
      // `nl` is the nlook catalog version this phone HOLDS. A design is named in a push only when its `since` is at or below it,
      // so a push can never name a design the phone has not downloaded. Only a NativeLook1 build sends one.
      await activityTokens.put(user.id, jobId, token, b.env === "sandbox" || b.env === "production" ? b.env : apns!.env, isHinglish(lang), now(), nlOf(b.nl));
    } catch (err) {
      req.log.error({ err: (err as Error)?.name }, "widgets: activity token not kept");
      return reply.code(503).send({ code: "failed", message: "Couldn't do that just now." });
    }
    return reply.header("cache-control", "no-store").send({ ok: true, push: true });
  });

  // PUSH-TO-START (native/SPEC.md section 1.3): the person's own token for starting a "Bots at work" activity while their app is
  // shut. One per person, not per job, because it starts an activity for a job that has none. iOS 17.2 and later only, and off
  // unless ACTIVITY_PUSH_START is on — with the switch off nothing is kept, so turning it on later starts from nothing.
  app.post("/v1/widgets/activity-start-token", tight(20), async (req, reply) => {
    const user = await who(req, reply);
    if (!user) return reply;
    const b = bodyOf(req.body);
    const on = getConfig().ACTIVITY_PUSH_START === true;
    if (b.token === undefined || b.token === null) {
      await activityTokens.drop(user.id, START_TOKEN_JOB).catch(() => undefined);
      return reply.header("cache-control", "no-store").send({ ok: true, push: false, removed: true });
    }
    const token = typeof b.token === "string" ? b.token.trim().toLowerCase() : "";
    if (!ACTIVITY_TOKEN_RE.test(token)) return reply.code(400).send({ code: "bad_request", message: "token is the push-to-start token, in hex." });
    if (b.env !== undefined && b.env !== "production" && b.env !== "sandbox") return reply.code(400).send({ code: "bad_request", message: "env is production or sandbox." });
    if (!on || !pusher || (b.platform !== undefined && b.platform !== "ios")) return reply.header("cache-control", "no-store").send({ ok: true, push: false });
    try {
      const lang = header(req, "x-app-language") || (typeof b.language === "string" ? b.language : "");
      await activityTokens.put(user.id, START_TOKEN_JOB, token, b.env === "sandbox" || b.env === "production" ? b.env : apns!.env, isHinglish(lang), now(), nlOf(b.nl));
    } catch (err) {
      req.log.error({ err: (err as Error)?.name }, "widgets: start token not kept");
      return reply.code(503).send({ code: "failed", message: "Couldn't do that just now." });
    }
    // `push` is the literal `true` only when kept. The phone saves its key on `push === true` alone (pushToStart.ts).
    return reply.header("cache-control", "no-store").send({ ok: true, push: true });
  });

  // A DESIGN THAT KILLED A WIDGET. The widget writes a crash marker before it builds a design's root view and clears it after the
  // snapshot pass; a marker from another launch is a strike, and two strikes mark the design bad (native/SPEC.md 3.7). The app
  // tells us here, and the server stops naming that design for this person at all — their other phone does not get to find out
  // the hard way too. Nothing but ids travels: no crash words, no stack, nothing about what was on the screen.
  app.post("/v1/widgets/looks/bad", tight(10), async (req, reply) => {
    const user = await who(req, reply);
    if (!user) return reply;
    const raw = bodyOf(req.body).ids;
    const ids = (Array.isArray(raw) ? raw : []).filter((x): x is string => typeof x === "string").slice(0, 8);
    if (!ids.length) return reply.code(400).send({ code: "bad_request", message: "ids are the design ids a widget marked bad." });
    try {
      const after = await glance.update(user.id, (st) => withBadLooks(st, ids, now(), designSince));
      req.log.warn({ ids }, "widgets: designs marked bad by a phone");
      return reply.header("cache-control", "no-store").send({ ok: true, bad: Object.keys(after.badLooks ?? {}) });
    } catch {
      return reply.code(503).send({ code: "failed", message: "Couldn't do that just now." });
    }
  });
}

/** The nlook catalog version a phone says it holds: a whole number from 0, and never a silly one. */
function nlOf(v: unknown): number {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n > 0 ? Math.min(n, 1_000_000) : 0;
}
