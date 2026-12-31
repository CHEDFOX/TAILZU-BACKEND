/**
 * Bots app · you area (screens/you.ts): what the You tab and its settings read and write beyond the existing routes. Everything is the signed-in
 * person's own; another person's anything is never named. `tz` (minutes from UTC) is the person's own day, as the screens send it.
 *
 *   GET    /v1/you?tz=                  -> the You page: plan, the usage meter, connected apps, settings, the download link
 *   GET    /v1/you/usage?tz=            -> { usage, near, out, how }  the Usage page: this stretch and this month as fractions used, when each
 *                                          resets, the line near or at the limit, how the stretches work (src/you/usage.ts). Never an amount
 *   GET    /v1/you/live?tz=             -> { limitPaise, monthPaise, usage }  the tab ring's numbers (live.ts SpendSource), from a 30 s cache
 *   GET    /v1/you/spend?tz=            -> { report, settings }  ours: the month's costs by bot and by day, the biggest jobs (src/you/spend.ts).
 *                                          No screen shows it any more
 *   GET    /v1/you/settings             -> { settings }
 *   GET    /v1/you/notify?tz=           -> { settings, today: { done, needs, spentPaise }, line, name, calls, mail, follow, followFrom, phone }  "What
 *                                         pings you", with today's summary as it would read, the name Nudj calls as, whether calls are on
 *                                         here (BOT_CALLS), where the update mail goes (none: it can't), and follow-through's part (PLAN_V2_FOLLOW): who may ring them louder, a real call
 *   PUT    /v1/you/settings { monthLimitPaise? | monthLimitRupees?, stopAtLimit?, notify?: { done?, summary?, summaryAt?, mail?, quiet?, quietFrom?,
 *                                         quietTo?, bot?, on? }, privacy?: { personalise? } }  -> { settings }  only what was sent changes
 *   GET    /v1/you/billing              -> { plan, invoices, usage }  (src/you/billing.ts; the screens show no price and no amount)
 *   GET    /v1/you/apps?all=1           -> { enabled, connected, more, github }  the connected apps with the bots that use each and when last used;
 *                                         `more` is six to connect, or every one with all=1 (the window's Settings)
 *   GET    /v1/you/apps/:id             -> { app, bots, can, cant }  one app, for Connect
 *   GET    /v1/you/account              -> what deleting the account takes: bots, projects, notes, keys, the plan
 *   GET    /v1/you/export               -> the person's data, one JSON file (src/you/data.ts)
 *   GET    /v1/you/export/file?t=       -> the same, for the browser: the signed link from GET /v1/you (no session; 30 minutes)
 *   POST   /v1/you/data/delete          -> { ok, cleared }  chats, notes and files go; the account, plan, bots and projects stay
 *   POST   /v1/you/personal/clear       -> { ok, cleared }  what the person told their bots, shared across them (src/bots/shared.ts), and what
 *                                         X0 keeps for Ask and the one key (src/context), and the voice chat's talks (src/talk), go
 *
 * Plugged in here too, on the services the server already made (src/you/limits.ts, push.ts): the usage limits on Xode's job routes, on
 * the bots platform's answers and on Keylessbord and Ask (metering.setUsageGate), every bot answer's cost written down, and what Keylessbord, Ask and
 * notes really cost (usage/cost.ts setCostSink), the push engine's gate for
 * "What pings you", the daily summary and the update mail (src/you/updateMail, its pages in updateMail.ts), and the tab ring's numbers (live.ts setSpendSource).
 */
import { myDay, myTz } from "../../clock/clock.js";
import { tokenRequest, tokenSummary, tokenTask } from "../../usage/tokens.js";
import type { FastifyInstance, FastifyReply } from "fastify";
import { resolveUser, type AuthedUser } from "../../auth/supabase.js";
import { getEntitlement } from "../../billing/entitlements.js";
import { setSpendSource, type UsageLive as LiveUsage } from "../../experience/bots/live.js";
import { listNotes } from "../../notes/store.js";
import { setPushGate } from "../../push/engine.js";
import { pushEngine } from "../../push/index.js";
import { billingView } from "../../you/billing.js";
import { deleteMyData, exportLink, exportLinkUser, gatherExport } from "../../you/data.js";
import { getConfig } from "../../config.js";
import { bookService } from "../../book/index.js";
import { holdJobsToUsage, Spending, wrapBots } from "../../you/limits.js";
import { setUsageGate } from "../../usage/metering.js";
import { setCostSink } from "../../usage/cost.js";
import { setUsageSpan } from "../../you/span.js";
import { howLine, nearLine, outLine, paidPlanName, type UsageNow } from "../../you/usage.js";
import { getProfile } from "../../profile/store.js";
import { dayOf, pushGate, startSummaries, summaryLine, type DayCount } from "../../you/push.js";
import { setPlanSummary } from "../../botsBots/planEase.js";
import { clearShared, dropSharedCache } from "../../bots/shared.js";
import { forgetAll as forgetContext } from "../../context/index.js";
import { exportPortrait, forgetPortrait, usePortraitSources } from "../../portrait/index.js";
import { talkSessions } from "../../talk/session.js";
import { forgetRecent } from "../../agent/recent.js";
import { forgetDid } from "../../shell/events.js";
import { applyPatch, clock } from "../../you/settings.js";
import { startUpdateMails, updateMailOn } from "../../you/updateMail/send.js";
import { ASSISTANT_NAME, nicknameOf } from "../../experience/assistantName.js";
import { getPersonality } from "../../personality/store.js";
import { focusHolding, planPrefs } from "../../botsBots/planPrefs.js";
import { doneToday } from "../../botsBots/activityBoard.js";
import { readActivity } from "../../botsBots/activityRead.js";
import { callsOn, followOn } from "../../botsBots/planSwitch.js";
import { talkChat } from "../../botsBots/chat.js";
import { planFollows } from "../../botsBots/planFollow.js";
import { followChannels, phoneReady } from "../../botsBots/planFollowChannels.js";
import { youStore } from "../../you/store.js";

import type { BotsAreaDeps } from "./botsArea.js";
import { registerUpdateMailRoutes } from "./updateMail.js";

/** How long the notifications page waits for today's count. */
const TODAY_MS = 1_000;
/** What it gives in that time; null when it fails or takes longer. */
async function inTime<T>(work: Promise<T>, ms: number): Promise<T | null> {
  let timer: NodeJS.Timeout | undefined;
  try { return await Promise.race([work.catch(() => null), new Promise<null>((ok) => { timer = setTimeout(() => ok(null), ms); })]); } finally { clearTimeout(timer); }
}

/** The bots each app is for when the person made no bot of their own that uses it (builtin.ts skills). None today: Nudj runs on
 *  Tailzu's own calendar and to-dos (src/calendar), which are not connected apps. */
const BUILTIN_APPS: Record<string, string[]> = {};

/**
 * Not offered in the Bots app: Tailzu keeps its own calendar and to-dos. Someone who connected one before still sees it (to switch it off);
 * nobody is asked to connect it.
 */
const NOT_OFFERED = new Set(["google-calendar", "google-tasks"]);

/** What one app may do, in the person's words: what it can, and what it can't. Apps not named here say their own line. */
const APP_WORDS: Record<string, { can: string[]; cant: string[] }> = {
  "google-calendar": { can: ["Read your events and free time", "Add or move events, asking you first"], cant: ["Share your calendar", "Change anything you didn't allow"] },
  "google-tasks": { can: ["Read your to-do lists", "Add and tick off tasks, asking you first"], cant: ["Read your other Google data"] },
  "google-docs": { can: ["Make new Docs from your words"], cant: ["Open your other Drive files"] },
  "google-sheets": { can: ["Make sheets and add rows to them"], cant: ["Open sheets X0 Bot didn't make"] },
  "google-forms": { can: ["Make forms and read who answered"], cant: ["Open your other Drive files"] },
  gmail: { can: ["Find and read your email when you ask"], cant: ["Send, delete or change any email", "Open files in it"] },
  "google-classroom": { can: ["Read classes, homework and due dates"], cant: ["Turn in or change anything"] },
  "my-servers": { can: ["Look at health, logs, files and services", "Run commands, change files and restart services, asking you every time"], cant: ["Open files that hold keys or passwords", "Change anything without your yes"] },
  github: { can: ["Read code and issues you can see", "Open pull requests, asking you first"], cant: ["Merge anything by itself"] },
};


/** The You routes, and the meter they keep (server.ts hands the front door's own costs to it). */
export function registerBotsYouRoutes(app: FastifyInstance, deps: BotsAreaDeps): { spending: Spending } {
  const RL = { config: deps.rateLimit };
  const store = youStore();
  const spending = new Spending({ store, jobs: deps.jobs });

  // ------------------------------------------------------------ plugged in

  if (deps.bots) wrapBots(deps.bots, spending);
  if (deps.jobs) holdJobsToUsage(app, spending, deps.jobs);
  // The month's own refusal in its own words, and — since the gate answers a whole body now, not a sentence — the burn brake in
  // its own too (you/limits.ts `quota`). Before this the brake guarded only the bots platform and Xode's jobs; everything that
  // goes through metering.enforceQuota (Keylessbord's dictation and rewrites, the old Ask, notes, the front door) was unbraked,
  // because a busy message sent down a sentence-shaped pipe would have come out wearing `quota_exceeded`.
  setUsageGate((userId) => spending.quota(userId));
  // What Keylessbord, Ask and notes really cost (usage/cost.ts), written down for the meter.
  setCostSink((userId, usd, bot) => spending.recordUsd(userId, bot, usd));
  // Whether a person's month is used in stretches, for a Xode job's pause ("this month" on the free plan).
  setUsageSpan(async (userId) => (await spending.usage(userId)).plan.windows);
  setPushGate(pushGate(spending));
  setSpendSource(async (botsDeps, tz) => botsDeps.api<{ limitPaise: number; monthPaise: number; usage?: LiveUsage }>("GET", `/v1/you/live?tz=${Math.round(tz)}`));
  /** Their Activities (botsBots/activityRead.ts), without the two parts that are asked for as the person (their mail, Xode's schedules): nobody is signed in here. */
  const activityOf = (userId: string, { now, tz, whole }: { now: number; tz: number; whole?: "all" | "recent" }) =>
    readActivity(deps, { chat: talkChat() }, { id: userId }, { now, tz, ...(whole ? { whole } : {}), over: async () => ({ body: null, failed: false }), log: app.log });
  // What the portrait counts (src/portrait/count.ts takes only the kinds on its own list), and the bots' names for it. A part that could not
  // be read stops the count: a hole would read as a quiet month, and stay one. Their mail is not asked for here, nor counted.
  usePortraitSources({
    work: async (userId, at) => {
      const { work, missing } = await activityOf(userId, { ...at, whole: at.whole ? "all" : "recent" });
      if (missing.some((m) => m !== "mail")) throw new Error("activities: a part could not be read");
      return work;
    },
    // Talk is every bot in one thread: "talks to X0 the most" says nothing.
    names: async (userId) => new Map((await deps.bots?.defs(userId) ?? []).filter((b) => b.slug !== "talk").map((b) => [b.slug, b.name])),
  }, app.log);
  /**
   * The day in two numbers, by the rules and from the records of Activities. A to-do that is late is theirs to do whenever they like; a line every evening about it nags.
   */
  const count: DayCount = async (userId, { now, tz }) => {
    const { work, board, missing, cleared } = await activityOf(userId, { now, tz });
    return { done: doneToday(work, now, tz, cleared), needs: board.needs.filter((x) => x.kind !== "late").length, ...(missing.length ? { part: true as const } : {}) };
  };
  const stopSummaries = startSummaries({ spending, count, log: app.log });
  const stopUpdateMails = startUpdateMails({ store, read: activityOf, log: app.log });
  registerUpdateMailRoutes(app, deps, { store, changed: (userId) => spending.forget(userId) });
  // The Daily summary rides in Nudj's evening note (botsBots/planEase.ts): its line, for a person who has it on, and how it goes
  // alone on an evening with no note.
  setPlanSummary({
    line: async (userId, tz, now) => {
      const s = await spending.store.getSettings(userId);
      if (!s.notify.summary) return null;
      const line = summaryLine(await dayOf(userId, { spending, count, now, tz }));
      return line ? { line, time: clock(s.notify.summaryAt) } : null;
    },
    alone: async (userId, s, day) => pushEngine()?.notify(userId, { kind: "bots_summary", key: day, vars: { time: s.time, line: s.line } }),
  });
  app.addHook("onClose", async () => { stopSummaries(); stopUpdateMails(); setUsageGate(null); setCostSink(null); setUsageSpan(null); setPlanSummary(null); });

  // ------------------------------------------------------------ helpers

  const who = async (authorization: unknown, reply: FastifyReply): Promise<AuthedUser | null> => {
    const user = await resolveUser(typeof authorization === "string" ? authorization : undefined);
    if (!user) { void reply.code(401).send({ code: "unauthorized", message: "Sign in first." }); return null; }
    return user;
  };
  const fail = (reply: FastifyReply, err: unknown) => {
    app.log.error({ err: (err as Error)?.message }, "you: route failed");
    return reply.code(500).send({ code: "internal", message: "That didn't work. Try again." });
  };
  /** The meter as the screens get it: fractions used and when each resets, the plan's name. None of our amounts. */
  const meterOf = (u: UsageNow) => ({ plan: u.plan, stretch: u.stretch, month: u.month, state: u.state });
  const liveOf = (u: UsageNow): LiveUsage => ({ used: u.stretch.used, month: u.month.used, state: u.state, resetsAt: u.stretch.resetsAt, windows: u.plan.windows });

  /** Which bots use which app: the person's own bots' skills, and the built-ins'. */
  const usedBy = async (userId: string): Promise<Map<string, string[]>> => {
    const m = new Map<string, string[]>();
    for (const [app, names] of Object.entries(BUILTIN_APPS)) m.set(app, [...names]);
    const defs = deps.bots ? await deps.bots.defs(userId).catch(() => []) : [];
    for (const d of defs) {
      if (d.ownerId === null) continue;
      for (const c of d.skills.connectors) m.set(c, [...(m.get(c) ?? []), d.name]);
    }
    return m;
  };

  const appsView = async (user: AuthedUser, all = false) => {
    const c = deps.connectors;
    if (!c) return { enabled: false, connected: [], more: [], github: null as null | { repos: number }, alone: 0 };
    const [conns, own, uses, projects] = await Promise.all([
      c.store.listConnections(user.id), c.hub.customApps(user.id).catch(() => []), usedBy(user.id),
      deps.code ? deps.code.store.listProjects(user.id).catch(() => []) : Promise.resolve([]),
    ]);
    const byId = new Map(conns.map((x) => [x.connectorId, x]));
    const defs = [...c.hub.catalog.filter((d) => !d.hidden && d.kind !== "device"), ...own];
    const connected = defs.filter((d) => byId.get(d.id)?.tokensEnc).map((d) => {
      const conn = byId.get(d.id)!;
      return {
        id: d.id, name: d.name, category: d.category, oneLine: d.oneLine, auth: d.auth, level: conn.level, lastUsedAt: conn.lastUsedAt, usedBy: uses.get(d.id) ?? [],
        ...(c.hub.needsSignIn(user.id, d.id) ? { needsSignIn: true } : {}),
      };
    }).sort((a, b) => (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0) || a.name.localeCompare(b.name));
    // Connect more: the apps the person's bots name first, then Google's, then the rest; six at most, or all of them.
    const rank = (id: string) => (uses.has(id) ? 0 : id.startsWith("google-") ? 1 : 2);
    const more = defs.filter((d) => !byId.get(d.id)?.tokensEnc && !d.custom && !NOT_OFFERED.has(d.id)).sort((a, b) => rank(a.id) - rank(b.id))
      .slice(0, all ? undefined : 6).map((d) => ({ id: d.id, name: d.name, category: d.category, oneLine: d.oneLine, auth: d.auth, usedBy: uses.get(d.id) ?? [] }));
    // What bots may do alone: the changes the person let an app make without asking (connectors' "auto").
    const alone = conns.filter((x) => x.tokensEnc).reduce((n, x) => n + x.autoOk.length, 0);
    return { enabled: true, connected, more, github: projects.length ? { repos: projects.length } : null, alone };
  };

  // ------------------------------------------------------------ the You page

  app.get("/v1/you", RL, async (req, reply) => {
    const user = await who(req.headers["authorization"], reply);
    if (!user) return reply;
    try {
      const tz = myTz();
      const [{ report, settings }, usage, ent, apps, profile] = await Promise.all([
        spending.report(user.id, tz),
        spending.usage(user.id, { tz, fresh: true }).catch(() => null),
        getEntitlement(user).catch(() => null),
        appsView(user).catch(() => null),
        getProfile(user).catch(() => null),
      ]);
      return reply.header("cache-control", "no-store").send({
        plan: { name: ent?.active ? paidPlanName(ent, getConfig()) : "Free", active: !!ent?.active },
        spend: {
          monthPaise: report.monthPaise, limitPaise: report.limitPaise, leftPaise: report.leftPaise, perDayPaise: report.perDayPaise,
          resetsAt: report.resetsAt, byBot: report.byBot, stopAtLimit: report.stopAtLimit,
        },
        usage: usage ? meterOf(usage) : null,
        apps: apps ? { enabled: apps.enabled, connected: apps.connected.map((a) => ({ id: a.id, name: a.name, usedBy: a.usedBy, lastUsedAt: a.lastUsedAt })), github: apps.github, alone: apps.alone } : null,
        language: profile?.language ?? null,
        settings,
        exportUrl: exportLink(user.id, Date.now())?.url ?? null,
      });
    } catch (err) { return fail(reply, err); }
  });

  app.get("/v1/you/live", RL, async (req, reply) => {
    const user = await who(req.headers["authorization"], reply);
    if (!user) return reply;
    const tz = myTz();
    try {
      const [{ report, settings }, usage] = await Promise.all([spending.month(user.id, tz), spending.usage(user.id, { tz }).catch(() => null)]);
      return reply.send({ limitPaise: settings.monthLimitPaise, monthPaise: report.monthPaise, ...(usage ? { usage: liveOf(usage) } : {}) });
    } catch (err) { return fail(reply, err); }
  });

  // ------------------------------------------------------------ usage

  app.get("/v1/you/usage", RL, async (req, reply) => {
    const user = await who(req.headers["authorization"], reply);
    if (!user) return reply;
    try {
      const tz = myTz();
      const u = await spending.usage(user.id, { tz, fresh: true });
      const now = spending.now();
      return reply.header("cache-control", "no-store").send({
        usage: meterOf(u), near: nearLine(u, now, tz), out: u.state === "out" ? outLine(u, now, tz) : null, how: howLine(u),
      });
    } catch (err) { return fail(reply, err); }
  });

  // ------------------------------------------------------------ tokens (usage/tokens.ts): the person's own, by task and by request

  app.get("/v1/you/tokens", RL, async (req, reply) => {
    const user = await who(req.headers["authorization"], reply);
    if (!user) return reply;
    try {
      return reply.header("cache-control", "no-store").send(await tokenSummary(user.id, myTz()));
    } catch (err) { return fail(reply, err); }
  });

  app.get("/v1/you/tokens/task", RL, async (req, reply) => {
    const user = await who(req.headers["authorization"], reply);
    if (!user) return reply;
    const key = String((req.query as { key?: unknown }).key ?? "");
    if (!/^(job|f):[A-Za-z0-9_-]{1,64}$/.test(key)) return reply.code(400).send({ code: "bad_request", message: "Which task?" });
    try {
      const t = await tokenTask(user.id, key, myTz());
      return t ? reply.header("cache-control", "no-store").send(t) : reply.code(404).send({ code: "not_found", message: "No tokens for that this month." });
    } catch (err) { return fail(reply, err); }
  });

  app.get("/v1/you/tokens/request", RL, async (req, reply) => {
    const user = await who(req.headers["authorization"], reply);
    if (!user) return reply;
    const id = String((req.query as { id?: unknown }).id ?? "");
    if (!/^[A-Za-z0-9:_-]{1,120}$/.test(id)) return reply.code(400).send({ code: "bad_request", message: "Which request?" });
    try {
      const r = await tokenRequest(user.id, id);
      return r ? reply.header("cache-control", "no-store").send(r) : reply.code(404).send({ code: "not_found", message: "That request is not there." });
    } catch (err) { return fail(reply, err); }
  });

  // ------------------------------------------------------------ budget and settings

  app.get("/v1/you/spend", RL, async (req, reply) => {
    const user = await who(req.headers["authorization"], reply);
    if (!user) return reply;
    try {
      return reply.header("cache-control", "no-store").send(await spending.report(user.id, myTz()));
    } catch (err) { return fail(reply, err); }
  });

  app.get("/v1/you/settings", RL, async (req, reply) => {
    const user = await who(req.headers["authorization"], reply);
    if (!user) return reply;
    try { return reply.send({ settings: await store.getSettings(user.id) }); } catch (err) { return fail(reply, err); }
  });

  app.put("/v1/you/settings", RL, async (req, reply) => {
    const user = await who(req.headers["authorization"], reply);
    if (!user) return reply;
    try {
      const next = applyPatch(await store.getSettings(user.id), req.body);
      if (!next.ok) return reply.code(400).send({ code: "bad_request", message: next.message });
      const settings = await store.putSettings(user.id, next.settings, Date.now());
      spending.forget(user.id);
      dropSharedCache(user.id);
      return reply.send({ settings });
    } catch (err) { return fail(reply, err); }
  });

  app.post("/v1/you/personal/clear", RL, async (req, reply) => {
    const user = await who(req.headers["authorization"], reply);
    if (!user) return reply;
    // What X0 keeps about them for Ask and the one key (src/context) goes with it.
    try {
      const cleared = await clearShared(user.id);
      await forgetContext(user.id).catch(() => undefined);
      // Their portrait too: empty again, and nothing they said before now is read for it (src/portrait).
      await forgetPortrait(user.id);
      talkSessions().forget(user.id);
      forgetRecent(user.id);
      await forgetDid(user.id);
      return reply.send({ ok: true, cleared });
    } catch (err) { return fail(reply, err); }
  });

  app.get("/v1/you/notify", RL, async (req, reply) => {
    const user = await who(req.headers["authorization"], reply);
    if (!user) return reply;
    try {
      const tz = myTz();
      const [settings, today, personality] = await Promise.all([
        store.getSettings(user.id),
        // Every bot's records are read for it: a slow one holds the count back, never the page.
        inTime(dayOf(user.id, { spending, count, now: Date.now(), tz }), TODAY_MS).then((d) => (d?.part && !summaryLine(d) ? null : d)),
        getPersonality(user).catch(() => null),
      ]);
      // Follow-through's part (only while it is on): who may ring this person louder, by name (an id no longer in their X0 people reads
      // "Someone" and can still be removed), and whether a real phone call can go here at all, with their own number as they see it.
      const follow = followOn();
      const names = follow && settings.notify.followFrom.length ? await planFollows().contactsOf(user.id).catch(() => new Map<string, string>()) : new Map<string, string>();
      const phone = follow && phoneReady() ? { number: await followChannels().phone?.numberOf?.(user.id).catch(() => null) ?? null } : null;
      // The Calls row says the name it calls as (Keylessbord's "What you call it", else X0), and shows only while calls can come.
      // Whether a Focus with X0 Bot's own filter is on right now (docs: perms2 §4.2), read only while that row is on. Never
      // which Focus: the row cannot say more than "one is on", because that is all iOS ever tells us.
      const focusOn = settings.notify.focusHold === true
        ? focusHolding((await planPrefs().get(user.id).catch(() => null))?.focus, Date.now())
        : false;
      return reply.header("cache-control", "no-store").send({
        settings, today, line: today ? summaryLine(today) : null, name: nicknameOf(personality) ?? ASSISTANT_NAME, calls: callsOn(),
        mail: user.email && updateMailOn() ? user.email : null,
        follow, followFrom: follow ? settings.notify.followFrom.map((id) => ({ id, name: names.get(id) ?? "Someone" })) : [], phone, focusOn,
      });
    } catch (err) { return fail(reply, err); }
  });

  // ------------------------------------------------------------ billing

  app.get("/v1/you/billing", RL, async (req, reply) => {
    const user = await who(req.headers["authorization"], reply);
    if (!user) return reply;
    try {
      const tz = myTz();
      const [view, usage] = await Promise.all([billingView(user), spending.usage(user.id, { tz }).catch(() => null)]);
      return reply.header("cache-control", "no-store").send({ ...view, usage: usage ? meterOf(usage) : null, email: user.email ?? null });
    } catch (err) { return fail(reply, err); }
  });

  // ------------------------------------------------------------ connected apps

  app.get("/v1/you/apps", RL, async (req, reply) => {
    const user = await who(req.headers["authorization"], reply);
    if (!user) return reply;
    const all = (req.query as { all?: unknown } | undefined)?.all === "1";
    try { return reply.header("cache-control", "no-store").send(await appsView(user, all)); } catch (err) { return fail(reply, err); }
  });

  app.get<{ Params: { id: string } }>("/v1/you/apps/:id", RL, async (req, reply) => {
    const user = await who(req.headers["authorization"], reply);
    if (!user) return reply;
    const c = deps.connectors;
    if (!c) return reply.code(404).send({ code: "connectors_off", message: "Connected apps aren't on here." });
    try {
      const def = await c.hub.resolve(user.id, req.params.id).catch(() => undefined);
      if (!def || def.hidden || def.kind === "device") return reply.code(404).send({ code: "not_found", message: "No such app." });
      const conn = await c.store.getConnection(user.id, def.id);
      if (NOT_OFFERED.has(def.id) && !conn?.tokensEnc) return reply.code(404).send({ code: "not_offered", message: "X0 Bot has its own calendar and to-dos: they're on your Plan." });
      const defs = deps.bots ? await deps.bots.defs(user.id).catch(() => []) : [];
      const bots = defs.filter((d) => d.skills.connectors.includes(def.id))
        .map((d) => ({ slug: d.slug, name: d.name, colour: d.colour, purpose: d.purpose, builtin: d.ownerId === null, linked: true }));
      // The person's own bots that could use it, switched off for now.
      for (const d of defs) if (d.ownerId !== null && !d.skills.connectors.includes(def.id) && bots.length < 6) bots.push({ slug: d.slug, name: d.name, colour: d.colour, purpose: d.purpose, builtin: false, linked: false });
      const words = APP_WORDS[def.id] ?? { can: [def.oneLine.replace(/\.$/, "")], cant: ["Change anything without asking you first"] };
      return reply.send({
        app: {
          id: def.id, name: def.name, category: def.category, oneLine: def.oneLine, auth: def.auth === "url" ? "url" : "oauth", provider: def.provider ?? null,
          connected: !!conn?.tokensEnc, level: conn?.level ?? "look", lastUsedAt: conn?.lastUsedAt ?? null,
          // Where the link it asks to be pasted is made (catalog.ts linkHelp): only for an app that asks for one.
          ...(def.auth === "url" && def.linkHelp ? { linkHelp: def.linkHelp } : {}),
        },
        bots, can: words.can, cant: words.cant,
      });
    } catch (err) { return fail(reply, err); }
  });

  // ------------------------------------------------------------ account and data

  app.get("/v1/you/account", RL, async (req, reply) => {
    const user = await who(req.headers["authorization"], reply);
    if (!user) return reply;
    try {
      const [ent, bots, projects, notes, keys] = await Promise.all([
        getEntitlement(user).catch(() => null),
        deps.bots ? deps.bots.list(user.id).catch(() => []) : Promise.resolve([]),
        deps.code ? deps.code.store.listProjects(user.id).catch(() => []) : Promise.resolve([]),
        listNotes(user, 500).catch(() => []),
        deps.bots ? deps.bots.exportAll(user.id).then((e) => e.keys.filter((k) => k.active).length, () => 0) : Promise.resolve(0),
      ]);
      return reply.header("cache-control", "no-store").send({
        bots: bots.map((b) => ({ slug: b.slug, name: b.name, colour: b.colour, builtin: b.builtin })),
        projects: projects.map((p) => p.fullName.split("/").pop() ?? p.fullName),
        notes: notes.length, keys,
        plan: { active: !!ent?.active, store: ent?.store ?? null, renews: !!ent?.active && ent?.renews !== false, until: ent?.expiresAt ? Date.parse(ent.expiresAt) || null : null },
        exportUrl: exportLink(user.id, Date.now())?.url ?? null,
      });
    } catch (err) { return fail(reply, err); }
  });

  const dataDeps = { bots: deps.bots, code: deps.code, jobs: deps.jobs, connectors: deps.connectors, media: deps.media, store, book: getConfig().BOOK ? bookService() : null, portrait: exportPortrait };
  const sendExport = async (user: AuthedUser, reply: FastifyReply) => {
    const body = await gatherExport(user, dataDeps, Date.now());
    const day = myDay();
    return reply.header("cache-control", "no-store").header("content-type", "application/json; charset=utf-8")
      .header("content-disposition", `attachment; filename="tailzu-data-${day}.json"`).send(JSON.stringify(body, null, 2));
  };

  app.get("/v1/you/export", RL, async (req, reply) => {
    const user = await who(req.headers["authorization"], reply);
    if (!user) return reply;
    try { return await sendExport(user, reply); } catch (err) { return fail(reply, err); }
  });

  app.get<{ Querystring: { t?: unknown } }>("/v1/you/export/file", { config: { rateLimit: { max: 10, timeWindow: 60_000 } } }, async (req, reply) => {
    const userId = exportLinkUser(req.query.t, Date.now());
    if (!userId) {
      return reply.code(410).header("content-type", "text/plain; charset=utf-8")
        .send("This download link has run out. Open Privacy in X0 Bot and tap Download my data again.");
    }
    try { return await sendExport({ id: userId }, reply); } catch (err) { return fail(reply, err); }
  });

  app.post("/v1/you/data/delete", RL, async (req, reply) => {
    const user = await who(req.headers["authorization"], reply);
    if (!user) return reply;
    try {
      const r = await deleteMyData(user.id, { media: deps.media }, app.log);
      // What every bot read of them (and their space's marks) is gone with the facts, not half a minute later.
      dropSharedCache(user.id);
      // Nor what X0 keeps of their asks, and the copy of those on Activities: they are what they said, as the chats are.
      if (r.ok) { await forgetContext(user.id).catch(() => undefined); await forgetPortrait(user.id); talkSessions().forget(user.id); forgetRecent(user.id); await forgetDid(user.id).catch(() => undefined); }
      if (!r.ok) return reply.code(503).send({ code: "delete_unavailable", message: "Deleting isn't available right now. Try again shortly." });
      return reply.send({ ok: true, cleared: r.cleared });
    } catch (err) { return fail(reply, err); }
  });

  return { spending };
}
