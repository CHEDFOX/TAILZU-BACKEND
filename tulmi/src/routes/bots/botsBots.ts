/**
 * Bots app · bots area: the endpoints its screens need beyond the existing routes (src/botsBots, screens in experience/bots/screens/bots.ts).
 *
 *   GET    /v1/botsapp/bots/chat/:slug                 -> { turns }                      the chat with a bot, oldest first
 *   POST   /v1/botsapp/bots/chat/:slug { message | picks } -> { text, turns, opens, approvals, paise }   asks it (Bots.ask) and keeps both turns;
 *                                                      the answer is written down for Activity, as Ask's are (shell/events.ts)
 *   DELETE /v1/botsapp/bots/chat/:slug                 -> { ok }                          start the chat over
 *   /v1/botsapp/talk...                                 TALK, the one screen's one thread, where every bot answers: routes/bots/botsTalk.ts
 *   GET    /v1/botsapp/activities?tz=                  -> { needs, doing, coming, earlier, ... }   the work, and where it stands: routes/bots/botsActivities.ts
 *   GET    /v1/botsapp/bots/sessions/:slug             -> { sessions }                    the bot's thread, newest first
 *   POST   /v1/botsapp/bots/sessions/:slug             -> { session }                     the + : a new session, whatever is open
 *   GET    /v1/botsapp/bots/session/:id                -> { session, turns, proposal?, made? }  one session, oldest first; with the
 *                                                      cinema bot, what it thinks they want so far (src/cinema/propose.ts), which the
 *                                                      screen draws as a card, and what the session has made
 *   GET    /v1/botsapp/bots/draft                      -> { draft }                       Make a bot: the draft in progress, or null
 *   POST   /v1/botsapp/bots/draft { sentence }         -> { draft }                       Bots.draft, kept while it is shaped (nothing is a bot yet)
 *   PUT    /v1/botsapp/bots/draft { name?, colour?, addRule?, dropRule?, files?, web?, connector? }   -> { draft }
 *   POST   /v1/botsapp/bots/draft/try { message }      -> { said, answered }              Bots.test on the draft
 *   POST   /v1/botsapp/bots/draft/approve              -> 201 { bot }                     Bots.approve: the bot is made
 *   DELETE /v1/botsapp/bots/draft                      -> { ok }
 *   POST   /v1/botsapp/bots/rules/:slug { rule }       -> { bot }                         a rule added to your bot;  DELETE .../rules/:slug/:index
 *   GET    /v1/botsapp/bots/store?q=                   -> { readyMade, people }           Find a bot
 *   GET    /v1/botsapp/bots/store/:id                  -> { entry }
 *   POST   /v1/botsapp/bots/store/:id/add              -> 201 { bot }                     a copy of it, yours
 *   GET|PUT|DELETE /v1/botsapp/bots/listing/:slug      -> { listed }                      your bot in the store (and its public card), or not
 *   GET    /v1/botsapp/bots/keys/:slug/usage           -> { usage, ratePerMin, dayCapPaise, endpoint }   what its keys used this month
 *   /v1/botsapp/bots/spaces..., /shares, /items..., /threads..., /invite/:code   spaces, sharing, payment requests and messaging: routes/bots/botsSpaces.ts
 *   /v1/botsapp/bots/work/:bot...                       Work in space on the four bots' pages: routes/bots/work.ts
 *   GET    /v1/botsapp/bots/plan?tz=&week=             -> { connected, today, tomorrow, days, open, suggestion }   from the person's own
 *                                                      calendar and to-dos (src/calendar; their own routes: /v1/botsapp/calendar..., routes/bots/botsCalendar.ts)
 *   POST   /v1/botsapp/bots/plan/move { eventId, start, said }  -> { done, message } (409 when it could not)
 *   POST   /v1/botsapp/bots/plan/skip { key }          -> { ok }
 *   GET    /v1/botsapp/bots/plan/today?tz=             -> PlanPage   Nudj, the simpler one (botsBots/planEase.ts, planDay.ts): the one next thing,
 *                                                      the one Needs-you card, Today and Tomorrow, the days after. 404 plan_v2_off while PLAN_V2_PAGE is off
 *   GET    /v1/botsapp/bots/plan/week?tz=              -> { today, days: [{ key, date, rows }] }   "See the week": seven days from today
 *   GET    /v1/botsapp/bots/plan/day?tz=&day=&week=&made=&n=   -> PlanDayData   the threaded home (botsBots/planThread.ts): one day as a
 *                                                      thread, the strip, one Needs-you card, "Added: …" after Done. 404 plan_v2_off too
 *   /v1/botsapp/bots/plan/make...                      "Plan something": the card, Check, Done, Undo (routes/bots/planMake.ts)
 *   POST   /v1/botsapp/bots/plan/box { words, tz, seen? } -> BoxReply   what the one box understood, done (planBox.ts); kind "chat": the screen sends
 *                                                      the words to the Nudj chat (its own route, its consent gate, its budget)
 *   GET    /v1/botsapp/bots/plan/line?tz=              -> { next, widget, needs }   the one thing for Home, the widget's line, the card it asks
 *   GET    /v1/botsapp/bots/plan/details?kind=&id=&tz= -> { before, moves, leave?, note? }   what an item's details add (design A3)
 *   /v1/botsapp/bots/plan/calls/...                    "X0 is calling": the call screen's doors (routes/bots/planCalls.ts)
 *   (Nudj's buttons answer at POST /v1/widgets/act: pt:, pm:, pe: items, routes/bots/widgets.ts)
 *   GET    /v1/botsapp/bots/trip                       -> { trip, facts, bookings };  POST { place, when, who };  PUT/DELETE .../trip/:id
 *   POST   /v1/botsapp/bots/trip/:id/packing { text };  POST .../packing/starter;  PUT .../packing/:i (toggle);  DELETE .../packing/:i
 *   POST   /v1/botsapp/bots/share/suggest { name?, text?, url? }   -> { pick, by, ask, line }   the front door's pick of a bot (Bots.target)
 *   POST   /v1/botsapp/bots/share/compose { what, name?, text?, url? }  -> { message }
 *
 * And it counts what each bot API key used (an onSend hook on POST /v1/bots/:slug/ask with a key), for the keys page.
 * With BOTS off the routes that need it answer 404 bots_off. Everything is the signed-in person's own. Bodies are never logged.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { myTz, theirTz, tzOr } from "../../clock/clock.js";
import { resolveUser, type AuthedUser } from "../../auth/supabase.js";
import { BotError, isBotError, type Bots } from "../../bots/index.js";
import { bearerKey, looksLikeKey, maskKey, prefixOf } from "../../bots/keys.js";
import { getConfig } from "../../config.js";
import { refFromBody } from "../../front/attachments.js";
import type { AttachmentRef } from "../../front/types.js";
import type { Front } from "../../front/index.js";
import { openFor, filesMeant, type Opened } from "../../front/open.js";
import { askCap } from "../../bots/service.js";
import { defaultGuard } from "../../guard/index.js";
import { botsAreaParts, shareAsk, shareLine, shareMessage, type BotsAreaParts } from "../../botsBots/index.js";
import { THREAD_KEEP } from "../../botsBots/sessions.js";
import { cinemaService } from "../../cinema/service.js";
import { CINEMA_SLUG } from "../../cinema/types.js";
import { eventStore, type EventStore } from "../../shell/events.js";
import type { BotsAreaDeps } from "./botsArea.js";
import { guarded } from "../../http/guarded.js";
import { openAskStream } from "../../live/askStream.js";
import { scrub } from "../../bots/run.js";
import type { BotEvent } from "../../bots/types.js";
import { registerSpacesRoutes } from "./botsSpaces.js";
import { spacesOn } from "../../botsBots/spacesSwitch.js";
import type { Picks } from "../../botsBots/chat.js";
import { registerWorkRoutes } from "./work.js";
import { registerBotsTripRoutes } from "./botsTrips.js";
import { registerCalendarRoutes } from "./botsCalendar.js";
import { registerYouSpaceRoutes, userSpace } from "./botsYouSpace.js";
import { registerYouPortraitRoutes } from "./botsYouPortrait.js";
import { registerYouBookRoutes } from "./botsYouBook.js";
import { registerWidgetRoutes } from "./widgets.js";
import { registerPlanInRoutes } from "./planIn.js";
import type { Book } from "../../book/index.js";
import { registerTalkRoutes, sinceGap, type TalkRoutesParts } from "./botsTalk.js";
import { registerTalkLiveRoutes } from "./talkLive.js";
import { registerRoomRoutes } from "./room.js";
import { registerActivitiesRoutes } from "./botsActivities.js";
import { registerWallRoutes } from "./botsWall.js";
import { registerDraftRoutes } from "./botsDrafts.js";
import { createWall, startWall, WALL_TOPIC } from "../../wall/index.js";
import { openPortraits } from "../../wall/studio.js";
import { createHouse } from "../../wall/house/index.js";
import { registerAdminWallRoutes } from "../admin/wall.js";
import { live } from "../../live/bus.js";
import { registerPlanPeopleRoutes } from "./botsPlanPeople.js";
import { registerPlanCallRoutes } from "./planCalls.js";
import { registerPlanCallJudge } from "./planCallJudge.js";
import { registerPlanFollowRoutes } from "./planFollows.js";
import { registerFollowChannelRoutes } from "./followChannels.js";
import { registerPlanMakeRoutes } from "./planMake.js";
import { registerPlanBusyRoutes } from "./planBusy.js";
import { registerPlanRemindersRoutes } from "./planReminders.js";
import { registerPlanFocusRoutes } from "./planFocus.js";
import { registerPlanCallCheckRoutes } from "./planCallCheck.js";
import { askCheck, setWaitedSummary, startHoldSweeper, waitedWords } from "../../botsBots/planCallCheck.js";
import { checkWantFor } from "../../botsBots/planCall.js";
import { busyOverlap, planBusy } from "../../botsBots/planBusy.js";
import { focusHolding } from "../../botsBots/planPrefs.js";
import { planOn } from "../../botsBots/planSwitch.js";
import { pushEngine } from "../../push/index.js";
import { setPushOpenHook } from "../../push/engine.js";
import { setSummaryRide } from "../../you/push.js";
import { isHinglish } from "../../connectors/words.js";

export const AREA = "/v1/botsapp/bots";

type Body = Record<string, unknown>;
const bodyOf = (b: unknown): Body => (b && typeof b === "object" && !Array.isArray(b) ? (b as Body) : {});
const param = (req: FastifyRequest, k: string): string => String((req.params as Record<string, unknown>)[k] ?? "");
const query = (req: FastifyRequest, k: string): string | undefined => {
  const v = (req.query as Record<string, unknown> | undefined)?.[k];
  return typeof v === "string" ? v : undefined;
};

/** How a person is shown to others: "aanya.sharma@…" is "Aanya S.". */
export function shownName(user: Pick<AuthedUser, "email" | "phone">): string {
  const local = user.email?.split("@")[0] ?? "";
  const parts = local.split(/[._\-+0-9]+/).filter(Boolean);
  if (!parts.length) return user.phone ? `…${user.phone.slice(-4)}` : "Someone";
  const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1).toLowerCase();
  return parts.length > 1 ? `${cap(parts[0]!)} ${parts[1]![0]!.toUpperCase()}.` : cap(parts[0]!);
}

/** The API's own address, for the keys page and invite links. */
export function apiOrigin(): string {
  try { return new URL(getConfig().CONNECTOR_REDIRECT_URL).origin; } catch { return "https://api.x0bot.com"; }
}

/**
 * Returns `sharedFor`: what the person's spaces shared with a bot (shared.ts forBot), for "Ask any bot" on POST /v1/ask (routes/ask/front.ts),
 * so a bot shared into a space reads it there as it does in its chat; and `chatShared`, exactly what the chat itself gives the bot, for
 * a reply typed into a notification (routes/bots/botsNotifyReply.ts).
 */
/**
 * The files on a chat message, read the front door's way. At most four, as `POST /v1/ask` allows; the bytes come with
 * the message the first time and the ref alone is enough after (the reader keeps what it read by SHA-256). A ref that
 * is not the right shape is skipped rather than failing the message — a bad attachment should not lose the words.
 */
async function readChatFiles(
  front: Pick<Front, "readFiles" | "pictures" | "keptFiles">, userId: string, askPaise: number, body: unknown, question: string, earlier: readonly string[], signal?: AbortSignal,
): Promise<Pick<Opened, "files" | "pictures">> {
  const raw = (body as { attachments?: unknown } | null)?.attachments;
  const refs: AttachmentRef[] = [];
  const data = new Map<string, Buffer>();
  for (const a of Array.isArray(raw) ? raw.slice(0, CHAT_FILES) : []) {
    const got = refFromBody(a);
    if (!got.ok || refs.some((x) => x.id === got.input.ref.id)) continue;
    refs.push(got.input.ref);
    if (got.input.data) data.set(got.input.ref.id, got.input.data);
  }
  const none = { files: [], pictures: [] };
  if (!refs.length && !earlier.length) return none;
  return openFor(front, userId, { refs, data, question, maxPaise: CHAT_FILES_PAISE, askPaise, ...(refs.length ? {} : { earlier }), ...(signal ? { signal } : {}) })
    .catch(() => none);
}

/** At most four files on one message, and what reading them may cost — the front door's own numbers. */
const CHAT_FILES = 4;
const CHAT_FILES_PAISE = 60;

export function registerBotsBotsRoutes(app: FastifyInstance, deps: BotsAreaDeps, o: {
  parts?: BotsAreaParts; events?: EventStore;
  /**
   * READS FILES ATTACHED TO A CHAT MESSAGE, the front door's way (front/open.ts: a picture for the bot to look at, any
   * other file once, by SHA-256, only the part that answers the question, never a file the secret scan flags). It is the
   * SAME reader, not a second one. Absent (FRONT_DOOR off): a message's files are ignored and its words are asked as
   * they always were.
   */
  files?: Pick<Front, "readFiles" | "pictures" | "keptFiles">;
  /** Videos, songs and changes in Talk (cinema/make.ts). */
  makes?: TalkRoutesParts["makes"];
  /** Talk's orders (src/sites/history), asked for at each message because they are built after this (botsTalk.ts). */
  orders?: TalkRoutesParts["orders"];
  /** The person's book (src/book), for its page (botsYouBook.ts). */
  book?: () => Book | null;
  /** The jobs X0 does by itself (src/errands), asked for at each message (botsTalk.ts). */
  errands?: TalkRoutesParts["errands"];
} = {}): {
  sharedFor: (userId: string, slug: string) => Promise<Array<{ name: string; kind: string; text: string }>>;
  chatShared: (userId: string, slug: string) => Promise<Array<{ name: string; kind: string; text: string }>>;
} {
  const parts = o.parts ?? botsAreaParts({ bots: deps.bots, connectors: deps.connectors });
  const RL = { config: deps.rateLimit };
  const tight = (max: number) => ({ config: { rateLimit: { max: Math.min(max, deps.rateLimit.rateLimit.max), timeWindow: deps.rateLimit.rateLimit.timeWindow } } });
  const guard = () => deps.bots?.guard ?? defaultGuard();
  // Spaces: members, invites, sharing, payment requests, messaging. A bot shared into a space reads its shared things when a member asks it.
  const spacesArea = registerSpacesRoutes(app, deps, { spaces: parts.spaces, trips: parts.trips });
  // Work in space on each bot's page: what people in your spaces let you see and work on (routes/bots/work.ts).
  registerWorkRoutes(app, deps, spacesArea);
  // The widgets, a notification's buttons and its reply (routes/bots/widgets.ts): they read and answer through Spaces' parts.
  registerWidgetRoutes(app, deps, spacesArea, { plan: parts.ease });
  registerPlanInRoutes(app, deps, { ease: parts.ease, spaces: spacesArea }); // Nudj: the work calendar's link, captures, bills (routes/bots/planIn.ts)
  // TALK: the one screen's one thread (routes/bots/botsTalk.ts, docs/talk-door.md). It answers nothing itself: every message
  // goes through POST /v1/shell/ask, and this keeps the pair of turns so the thread reads as one conversation.
  registerTalkRoutes(app, deps, { chat: parts.chat, sessions: parts.sessions, threads: spacesArea.threads, ...(o.makes ? { makes: o.makes } : {}), ...(o.orders ? { orders: o.orders } : {}), ...(o.errands ? { errands: o.errands } : {}) });
  // Talk's voice mode as one live conversation (routes/bots/talkLive.ts, botsBots/talkLive.ts): the phone talks straight to the voice
  // service, and every question the voice cannot answer itself goes through the route above, as the person.
  registerTalkLiveRoutes(app, deps, { chat: parts.chat });
  // A meeting in the room (routes/bots/room.ts, src/room): what it is about, the recording in parts, and what X0 makes of it.
  registerRoomRoutes(app, deps);
  // ACTIVITIES: every piece of work and where it stands, read from each bot's own records on every draw
  // (routes/bots/botsActivities.ts over botsBots/activityRead.ts). Nothing stored, nothing decided here.
  registerActivitiesRoutes(app, deps, { chat: parts.chat, trips: parts.trips });
  // THE WALL (src/wall, docs/wall.md): each person's own bot, among everyone else's. Null while WALL is off. What a bot
  // writes can be reported and taken out like anything else (Safety), a block keeps two people's bots apart, and the
  // owner is told what their bot did (the push wall_did, never a sound).
  const wall = createWall({
    hidden: (viewer) => spacesArea.safety.blocks.hiddenFor(viewer),
    publish: (ids, topic) => live.publish(ids, topic), log: app.log,
    notify: async (ownerId, m) => { await pushEngine()?.notify(ownerId, { kind: "wall_did", key: m.key, vars: { bot: m.bot, line: m.line } }); },
  });
  spacesArea.safety.useWall(wall);
  registerWallRoutes(app, deps, wall);
  // THE TYPE BOX REMEMBERS (src/drafts, docs/drafts.md): what is typed and not sent, kept on the account.
  registerDraftRoutes(app, deps);
  // The house's own bots there (wall/house): X0, and the cast whose script keeps a new Wall from being empty. Null with the
  // Wall off; with WALL_HOUSE off it only rests X0. What the house tells X0 to say is the console's Wall tab (routes/admin/wall.ts).
  const house = wall ? createHouse({ log: app.log }) : null;
  registerAdminWallRoutes(app, deps, house);
  if (wall) {
    const stopWall = startWall(wall, app.log, house);
    // Each bot photographed as a living creature, from its look (docs/wall3d.md): what is there is shown, what is missing is made here, quietly.
    const stopPortraits = openPortraits({ publish: (ids, topic) => live.publish(ids, topic), topic: WALL_TOPIC, log: app.log });
    app.addHook("onClose", async () => { stopWall(); stopPortraits(); });
  }
  registerBotsTripRoutes(app, deps, parts); // a trip's weather, places and stays; Nudj's home (routes/bots/botsTrips.ts)
  registerCalendarRoutes(app, deps); // the person's own calendar and to-dos, and their reminders (routes/bots/botsCalendar.ts)
  // Your space: what your bots know about you, in sections, beside your own things (routes/bots/botsYouSpace.ts).
  registerYouSpaceRoutes(app, deps, { space: userSpace({ spaces: parts.spaces, trips: parts.trips }), groups: spacesArea.memory });
  // Your portrait: how they work, theirs to read, change and take out (routes/bots/botsYouPortrait.ts). 404 portrait_off while it is off.
  registerYouPortraitRoutes(app, deps);
  // Your book: money owed, things lent, dates, promises, kept exact (routes/bots/botsYouBook.ts, docs/book.md). 404 book_off while BOOK is off.
  registerYouBookRoutes(app, deps, { book: o.book ?? (() => null) });

  const fail = (req: FastifyRequest, reply: FastifyReply, err: unknown): FastifyReply => {
    if (isBotError(err)) {
      const { retryAfterSec: _r, ...detail } = err.detail ?? {};
      void _r;
      return reply.code(err.status).send({ code: err.code, message: err.message, ...detail });
    }
    req.log.error({ err: (err as Error)?.name }, "bots area: request failed");
    return reply.code(500).send({ code: "failed", message: "Couldn't do that just now." });
  };

  const who = async (req: FastifyRequest, reply: FastifyReply): Promise<AuthedUser | null> => {
    const user = await resolveUser(req.headers["authorization"]);
    if (!user) { reply.code(401).send({ code: "unauthorized", message: "Missing or invalid token" }); return null; }
    return user;
  };
  const withBots = async (req: FastifyRequest, reply: FastifyReply): Promise<{ user: AuthedUser; bots: Bots } | null> => {
    if (!deps.bots) { reply.code(404).send({ code: "bots_off", message: "Bots are not switched on." }); return null; }
    const user = await who(req, reply);
    return user ? { user, bots: deps.bots } : null;
  };
  /** A route that runs `fn` for the signed-in person, answering what it returns (or its BotError). */
  const run = (needsBots: boolean, fn: (user: AuthedUser, req: FastifyRequest, reply: FastifyReply) => Promise<unknown>) =>
    async (req: FastifyRequest, reply: FastifyReply) => {
      const user = needsBots ? (await withBots(req, reply))?.user : await who(req, reply);
      if (!user) return reply;
      try {
        const out = await fn(user, req, reply);
        return reply.sent ? reply : reply.send(out ?? { ok: true });
      } catch (err) { return fail(req, reply, err); }
    };

  // ------------------------------------------------------------------ chat

  app.get(`${AREA}/chat/:slug`, RL, run(true, async (user, req) => {
    const limit = Number(query(req, "limit") ?? 30);
    return { turns: await parts.chat!.recent(user.id, param(req, "slug").toLowerCase(), Number.isFinite(limit) ? limit : 30) };
  }));

  app.post(`${AREA}/chat/:slug`, tight(60), async (req, reply) => {
    const s = await withBots(req, reply);
    if (!s) return reply;
    // An app that listens gets the words as they are written and what the bot is doing, and can stop it (live/askStream.ts).
    const words = openAskStream(s.user.id, bodyOf(req.body).streamId, { guard: (t) => scrub(t).cleaned });
    const live = words ? {
      onText: (piece: string) => words.text(piece), onReset: () => words.reset(),
      emit: (e: BotEvent) => { if (e.t === "status") words.step(e.stage); else if (e.t === "text") words.whole(e.text); },
    } : {};
    try {
      const out = await guarded(guard(), req, reply, s.user, "ask", async (stop) => {
        const slug = param(req, "slug").toLowerCase(), body = bodyOf(req.body);
        const found = deps.bots ? await deps.bots.resolve(s.user.id, slug).catch(() => null) : null;
        // An answer to a drawing (a choice of several, a form: experience/bots/show.ts) comes as picks; the chat turns them into words.
        const picks = body.picks && typeof body.picks === "object" ? body.picks as Picks : undefined;
        // With Spaces off a bot reads nothing a space shared (botsBots/spacesSwitch.ts).
        const shared = spacesOn() ? await spacesArea.items.forBot(s.user.id, slug).catch(() => []) : [];
        // A message can name the session it belongs to; with none, it joins the one last touched (sessions.ts current).
        const session = String(body.session ?? "") || null;
        // FILES ON THE MESSAGE (the insert key beside the box: experience/bots/screens/bots/parts.ts chatBar). Read the
        // front door's way and handed to the bot as `attached`, beside what the person's spaces shared — a bot without
        // the `files` skill is given none, and nothing is read for it.
        // With none sent, the photo or file of a moment ago is opened again when the message is about it (front/open.ts filesMeant).
        const canRead = o.files && found?.def.skills.files ? o.files : null;
        const before = canRead && !(Array.isArray(body.attachments) && body.attachments.length) ? sinceGap(await parts.chat!.recent(s.user.id, slug, 8).catch(() => []), Date.now()) : [];
        const opened = canRead ? await readChatFiles(canRead, s.user.id, askCap(found!.def, { files: true }), req.body, String(body.message ?? ""), filesMeant(before, String(body.message ?? "")), stop) : { files: [], pictures: [] };
        // SENT FROM TALK WITH THIS BOT CHOSEN (routes/bots/botsTalk.ts `in`): the words as typed, who they were for, and the
        // files' refs, so the person's turn reads as they sent it. Their own turn on their own thread, and nothing more.
        const kept = {
          ...(typeof body.shown === "string" ? { shown: body.shown } : {}),
          ...(typeof body.forName === "string" ? { forName: body.forName } : {}),
          ...(Array.isArray(body.attachments) ? { files: body.attachments } : {}),
        };
        const r = await parts.chat!.send(s.user.id, slug, body.message, stop, [...shared, ...opened.files], live, { ...(opened.pictures.length ? { pictures: opened.pictures } : {}), ...(picks ? { picks } : {}), ...(session ? { session } : {}), ...kept });
        const said = r.turns.find((t) => t.role === "me")?.text ?? String(body.message);
        // Activity: written down as an answer through Ask is (shell/events.ts), once per answer: a repeat is replayed, not run again.
        await (o.events ?? eventStore()).add(s.user.id, { kind: "ask", bot: slug, title: said, paise: r.answer.paise, amountPaise: 0, payee: "" }, Date.now())
          .catch((err) => req.log.warn({ error: (err as Error)?.message }, "bots area: answer not written down"));
        return { status: 200, body: { text: r.answer.text, turns: r.turns, opens: r.answer.opens, approvals: r.answer.approvals, paise: r.answer.paise } };
      }, { replayUnkeyed: false, ...(words ? { signal: words.signal } : {}) });
      if (words?.stopped && !reply.sent) { const said = words.said; words.end(); return reply.code(409).send({ code: "stopped", message: "Stopped.", text: said }); }
      words?.end();
      return out;
    } catch (err) {
      if (words?.stopped && !reply.sent) { const said = words.said; words.end(); return reply.code(409).send({ code: "stopped", message: "Stopped.", text: said }); }
      words?.end();
      return fail(req, reply, err);
    }
  });

  app.delete(`${AREA}/chat/:slug`, RL, run(true, async (user, req) => ({ ok: true, cleared: await parts.chat!.clear(user.id, param(req, "slug")) })));

  // ------------------------------------------------------------------ sessions (botsBots/sessions.ts)

  /** A bot's thread: its sessions, newest first. Everything older than the thread holds is kept, and found by searching. */
  app.get(`${AREA}/sessions/:slug`, RL, run(true, async (user, req) => {
    const limit = Number(query(req, "limit") ?? THREAD_KEEP);
    return { sessions: await parts.sessions.list(user.id, param(req, "slug").toLowerCase(), Number.isFinite(limit) ? Math.min(limit, THREAD_KEEP) : THREAD_KEEP) };
  }));

  /** The + on a bot's page: a new session, whatever is open. The next words said with no session named join it. */
  app.post(`${AREA}/sessions/:slug`, RL, run(true, async (user, req) => ({
    session: await parts.sessions.open(user.id, param(req, "slug").toLowerCase(), String(bodyOf(req.body).title ?? "")),
  })));

  /**
   * CARRYING ONE ON. It becomes the one last touched, which is the one Talk opens on and the one that words said with
   * no session named join (sessions.ts current). Nothing is made, nothing is closed, and nothing else moves.
   *
   * This is how the threads screen goes back into a conversation WITHOUT the tab root taking a param: Talk is a tab
   * root (ids.ts) and a tab root is reached by switching to it, which carries nothing, so the way to say "this one"
   * is to make it the current one here and let Talk read what is current.
   */
  app.post(`${AREA}/session/:id/here`, RL, run(true, async (user, req) => {
    const id = param(req, "id");
    // get() matches on user_id, so naming someone else's session finds nothing and touches nothing.
    const session = await parts.sessions.get(user.id, id);
    if (!session) throw new BotError("not_found", "There is no such session.", 404);
    await parts.sessions.touch(user.id, id);
    return { ok: true, session: id };
  }));

  /** One session: what was said in it, oldest first. The screen draws a dotted line wherever the gap is longer than GAP_MS. */
  app.get(`${AREA}/session/:id`, RL, run(true, async (user, req) => {
    const id = param(req, "id");
    const session = await parts.sessions.get(user.id, id);
    if (!session) throw new BotError("not_found", "There is no such session.", 404);
    const turns = await parts.chat!.ofSession(user.id, id);
    // The cinema bot's session also carries what it thinks they want (the card is drawn from it, null until enough is said) and what the
    // session has made so far, which the screen draws in the talk where each happened.
    const cinema = session.bot === CINEMA_SLUG ? cinemaService() : null;
    const [proposal, made] = await Promise.all([
      cinema?.proposal(user.id, turns).catch(() => null) ?? null,
      cinema?.madeIn(user.id, id).catch(() => []) ?? [],
    ]);
    return { session, turns, ...(proposal ? { proposal } : {}), ...(made.length ? { made } : {}) };
  }));

  // ------------------------------------------------------------------ make a bot

  app.get(`${AREA}/draft`, RL, run(true, async (user) => ({ draft: await parts.maker!.get(user.id) })));

  app.post(`${AREA}/draft`, tight(20), async (req, reply) => {
    const s = await withBots(req, reply);
    if (!s) return reply;
    try {
      return await guarded(guard(), req, reply, s.user, "ask", async (stop) => ({ status: 200, body: { draft: await parts.maker!.make(s.user.id, bodyOf(req.body).sentence, stop) } }));
    } catch (err) { return fail(req, reply, err); }
  });

  app.put(`${AREA}/draft`, RL, run(true, async (user, req) => ({ draft: await parts.maker!.change(user.id, bodyOf(req.body)) })));

  app.post(`${AREA}/draft/try`, tight(30), async (req, reply) => {
    const s = await withBots(req, reply);
    if (!s) return reply;
    try {
      return await guarded(guard(), req, reply, s.user, "ask", async (stop) => ({ status: 200, body: await parts.maker!.tryIt(s.user.id, bodyOf(req.body).message, stop) }), { replayUnkeyed: false });
    } catch (err) { return fail(req, reply, err); }
  });

  app.post(`${AREA}/draft/approve`, RL, run(true, async (user, _req, reply) => { reply.code(201); return parts.maker!.approve(user.id); }));
  app.delete(`${AREA}/draft`, RL, run(true, async (user) => { await parts.maker!.discard(user.id); return { ok: true }; }));

  // ------------------------------------------------------------------ a bot's rules

  app.post(`${AREA}/rules/:slug`, RL, run(true, async (user, req) => {
    const bot = await deps.bots!.get(user.id, param(req, "slug").toLowerCase());
    const rule = bodyOf(req.body).rule;
    if (typeof rule !== "string" || !rule.trim()) throw new BotError("bad_request", "Write the rule first.");
    const text = rule.replace(/\s+/g, " ").trim();
    if (bot.principles.includes(text)) return { bot };
    return deps.bots!.update(user.id, bot.slug, { principles: [...bot.principles, text] });
  }));

  app.delete(`${AREA}/rules/:slug/:index`, RL, run(true, async (user, req) => {
    const bot = await deps.bots!.get(user.id, param(req, "slug").toLowerCase());
    const i = Number(param(req, "index"));
    if (!Number.isInteger(i) || i < 0 || i >= bot.principles.length) throw new BotError("not_found", "That rule isn't there any more.", 404);
    return deps.bots!.update(user.id, bot.slug, { principles: bot.principles.filter((_, j) => j !== i) });
  }));

  // ------------------------------------------------------------------ find a bot

  app.get(`${AREA}/store`, RL, run(true, async (user, req) => parts.shop!.browse(user.id, query(req, "q")?.slice(0, 60))));

  app.get(`${AREA}/store/:id`, RL, run(true, async (user, req) => {
    const entry = await parts.shop!.entry(user.id, param(req, "id"));
    if (!entry) throw new BotError("not_found", "That bot isn't in the store any more.", 404);
    return { entry };
  }));

  app.post(`${AREA}/store/:id/add`, tight(20), run(true, async (user, req, reply) => { const r = await parts.shop!.add(user.id, param(req, "id")); reply.code(201); return r; }));

  app.get(`${AREA}/listing/:slug`, RL, run(true, async (user, req) => ({ listed: await parts.shop!.listed(user.id, param(req, "slug").toLowerCase()) })));
  app.put(`${AREA}/listing/:slug`, RL, run(true, async (user, req) => parts.shop!.list(user.id, param(req, "slug").toLowerCase(), shownName(user))));
  app.delete(`${AREA}/listing/:slug`, RL, run(true, async (user, req) => parts.shop!.unlist(user.id, param(req, "slug").toLowerCase())));

  // ------------------------------------------------------------------ keys: what they used

  app.get(`${AREA}/keys/:slug/usage`, RL, run(true, async (user, req) => {
    const slug = param(req, "slug").toLowerCase();
    await deps.bots!.listKeys(user.id, slug); // yours, or a 404 / 403
    return {
      usage: await parts.usage.month(user.id, slug, myTz()),
      ratePerMin: deps.bots!.limits.keyRatePerMin, dayCapPaise: deps.bots!.limits.keyDailyPaise, endpoint: `${apiOrigin()}/v1/bots/${slug}/ask`,
    };
  }));

  // A key's answered request is counted after it went out. Streams (hijacked) are not seen here.
  // A callback hook on purpose: an async onSend on every route delays reply.sent, and handlers that call reply.send()
  // without returning it would then be sent twice (ERR_HTTP_HEADERS_SENT).
  app.addHook("onSend", (req, reply, payload, done) => {
    try {
      if (req.method !== "POST" || reply.statusCode !== 200 || req.routeOptions?.url !== "/v1/bots/:slug/ask" || !deps.bots) return done(null, payload);
      const auth = req.headers["authorization"];
      if (!looksLikeKey(auth)) return done(null, payload);
      const key = bearerKey(auth);
      if (!key) return done(null, payload);
      const slug = String((req.params as { slug?: unknown }).slug ?? "").toLowerCase();
      const paise = typeof payload === "string" ? Number((JSON.parse(payload) as { paise?: unknown }).paise) || 0 : 0;
      const b = deps.bots;
      void (async () => {
        const bot = await b.store.getBySlug(slug).catch(() => null);
        if (bot?.ownerId) await parts.usage.record(bot.ownerId, slug, maskKey(prefixOf(key)), paise, await theirTz(bot.ownerId));
      })().catch(() => undefined);
    } catch { /* counting never breaks an answer */ }
    done(null, payload);
  });

  // ------------------------------------------------------------------ spaces: family and friends (routes/bots/botsSpaces.ts)

  // ------------------------------------------------------------------ the plan bot's days

  app.get(`${AREA}/plan`, RL, run(false, async (user, req) => {
    const week = Number(query(req, "week") ?? 0);
    return parts.plan.read(user.id, { tz: myTz(), week: Number.isFinite(week) ? week : 0 });
  }));

  app.post(`${AREA}/plan/move`, tight(20), run(false, async (user, req, reply) => {
    const b = bodyOf(req.body);
    const r = await parts.plan.move(user.id, b.eventId, b.start, b.said);
    if (!r.done) reply.code(409);
    return r.done ? r : { code: "not_moved", message: r.message };
  }));

  app.post(`${AREA}/plan/skip`, RL, run(false, async (user, req) => { await parts.plan.skip(user.id, bodyOf(req.body).key); return { ok: true }; }));

  // ------------------------------------------------------------------ Nudj, the simpler one (botsBots/planEase.ts)

  // Its day notes and leave-by reminders go through the push engine, in the app's language; an opened note counts (the quiet rule).
  parts.ease.wire({
    send: async (userId, msg) => pushEngine()?.notify(userId, msg as Parameters<NonNullable<ReturnType<typeof pushEngine>>["notify"]>[1]),
    hinglish: async (userId) => isHinglish((await pushEngine()?.candidate(userId, Date.now()))?.locale ?? ""),
  });
  setPushOpenHook((userId, kind) => { void parts.ease.opened(userId, kind).catch(() => undefined); });
  setSummaryRide((userId, day) => parts.ease.rides(userId, day));
  const stopPlan = parts.ease.start(app.log);
  app.addHook("onClose", async () => { stopPlan(); setPushOpenHook(null); setSummaryRide(null); });

  /** Nudj's page and box: 404 plan_v2_off while PLAN_V2_PAGE is off (the app keeps the week page). */
  const v2 = (fn: (user: AuthedUser, req: FastifyRequest, reply: FastifyReply) => Promise<unknown>) =>
    run(false, async (user, req, reply) => {
      if (!planOn("page")) { reply.code(404); return { code: "plan_v2_off", message: "That isn't switched on here." }; }
      return fn(user, req, reply);
    });

  app.get(`${AREA}/plan/today`, RL, v2(async (user) => parts.ease.read(user.id, myTz())));
  // The threaded home (PLAN_V2_HOME; planThread.ts): one day as a thread. The query holds only tz, day, week, made (a uuid) and n.
  app.get(`${AREA}/plan/day`, RL, v2(async (user, req, reply) => {
    void reply.header("cache-control", "no-store");
    // `weeks`: how many weeks of days the strip carries. One unless the screen asked for more, which it does for a
    // phone that can scroll the strip sideways (experience/bots/kit.ts canScrollX).
    const weeks = Math.max(1, Math.min(8, Math.round(Number(query(req, "weeks")) || 1)));
    return parts.ease.day(user.id, myTz(), query(req, "day"), { week: query(req, "week"), made: query(req, "made"), n: query(req, "n"), weeks });
  }));
  app.get(`${AREA}/plan/week`, RL, v2(async (user) => parts.ease.week(user.id, myTz())));
  app.get(`${AREA}/plan/line`, RL, v2(async (user) => parts.ease.line(user.id, myTz())));
  // An item's details beyond the item (design A3): its before steps, the leave-by, a note on it, Move's 3 times (planEase.ts details).
  app.get(`${AREA}/plan/details`, RL, v2(async (user, req) => parts.ease.details(user.id, query(req, "kind"), query(req, "id"), myTz())));
  // A desktop's "add this" adds `seen` (what was on its screen, up to 12k characters), only from a build the bootstrap told it may.
  app.post(`${AREA}/plan/box`, tight(30), v2(async (user, req) => { const b = bodyOf(req.body); return parts.ease.box(user.id, b.words, tzOr(b.tz), b.seen); }));
  // Waiting on someone and family asks (steps 4 and 5): their jobs, pushes and the wait's hand-off (routes/bots/botsPlanPeople.ts).
  registerPlanPeopleRoutes(app, deps, { spaces: spacesArea, ease: parts.ease });
  // "X0 is calling" (botsBots/planCall.ts): a leave-by or a bill due today rings a phone that takes calls; the call's doors and sweep.
  registerPlanCallRoutes(app, deps, { chat: parts.chat ?? null, guard: guard() });
  // Follow-through (botsBots/planFollow.ts): must-not-miss items and items with people on them, followed until someone says done. Then
  // its real phone call (botsBots/followPhone.ts, off by default): the person's own number, and Plivo's callbacks.
  registerPlanFollowRoutes(app, deps, { spaces: spacesArea, ease: parts.ease });
  // The call judge (botsBots/planCallJudge.ts, PLAN_CALL_JUDGE): an AI picks which things on the Plan get a call, and when. No route.
  registerPlanCallJudge(app, { ease: parts.ease });
  registerFollowChannelRoutes(app, deps);
  // "Plan something" (botsBots/planMakeService.ts): the card, Check, Done and Undo; after follow-through, whose setItem Done uses.
  registerPlanMakeRoutes(app, deps, { ease: parts.ease });
  // THE PHONE'S OWN THINGS (build 8.9.1, docs: perms2). Each is off until its own PERM_* switch is on, and each route reads that
  // same switch, so a row the server would not draw is a route it refuses:
  //   /v1/botsapp/plan/busy            the busy times read from the phone's calendars (times only, never an event's name)
  //   /v1/botsapp/plan/reminders/*     the one X0 Bot list in Reminders, merged with the to-dos
  //   /v1/botsapp/plan/focus           whether a Focus or Do Not Disturb is on, so Nudj's calls wait
  //   /v1/botsapp/plan/calls/:id/check the phone's two words before a call rings: driving, and a Focus
  registerPlanBusyRoutes(app, deps, { prefs: parts.ease.prefs });
  registerPlanRemindersRoutes(app, deps, { calendar: parts.ease.calendar, prefs: parts.ease.prefs });
  registerPlanFocusRoutes(app, deps, { prefs: parts.ease.prefs });
  registerPlanCallCheckRoutes(app, deps);
  // What a held call turns into when its wait is over: the ONE notice listing what waited while a Focus was on (perms2 §4.1).
  setWaitedSummary(async (userId, lines) => {
    const words = waitedWords(lines);
    return pushEngine()?.notify(userId, { kind: "plan_many", key: `waited:${Date.now()}`, vars: { title: words.title, body: words.body } });
  });
  /**
   * IS IT STILL HOLDING? (docs: perms2 §4.1, §5.3) Asked every 10 minutes of each held call, so a hold is let go when the
   * reason goes and not before.
   *
   *   a Focus    what the filter last told us (plan_prefs.focus, 12 hours at most) or a busy calendar block right now. The
   *              phone is NOT woken for this: the filter posts the end of a Focus itself, and `focusEnded` lets those go
   *              early, so a hold still sitting here is one we have heard nothing about
   *   driving    the phone itself, the same silent push as the pre-ring check, so a hold is let go when the car stops
   */
  const stillHolding = async (h: { userId: string; why: "driving" | "focus" }): Promise<{ driving?: boolean; focus?: boolean }> => {
    const now = Date.now();
    const engine = pushEngine();
    if (h.why === "focus") {
      const row = await parts.ease.prefs.get(h.userId).catch(() => null);
      // ANDROID'S DO NOT DISTURB IS NOT POSTED WHEN IT ENDS (only on Nudj page appear), so a `dnd` row says nothing
      // about now: the phone is asked, exactly as the pre-ring check asks it (botsBots/planCall.ts beforeRing).
      if (focusHolding(row?.focus, now)) {
        if (row?.focus?.source !== "dnd") return { focus: true };
        if (engine) return askCheck({ userId: h.userId, want: ["focus"], push: engine, now });
      }
      const blocks = await planBusy().inRange(h.userId, now, now + 1).catch(() => []);
      return { focus: busyOverlap(blocks, now, now + 1, now) };
    }
    if (!engine) return {};
    // The same per-platform rule as the pre-ring check: an Android phone is not asked about driving behind an off switch.
    return askCheck({ userId: h.userId, want: ["driving"], push: engine, now, wantFor: checkWantFor(["driving"]) });
  };
  const stopHolds = startHoldSweeper({
    recheck: stillHolding,
    log: { info: (o, m) => app.log.info(o, m), warn: (o, m) => app.log.warn(o, m) },
  });
  app.addHook("onClose", async () => { stopHolds(); setWaitedSummary(null); });

  // ------------------------------------------------------------------ the travel bot's trip

  app.get(`${AREA}/trip`, RL, run(false, async (user) => {
    const [trip, facts, bookings] = await Promise.all([
      parts.trips.current(user.id),
      deps.bots ? deps.bots.memory(user.id, "travel").then((m) => m.facts.map((f) => ({ id: f.id, text: f.text }))).catch(() => []) : Promise.resolve([]),
      parts.chat ? parts.chat.opens(user.id, "travel").catch(() => []) : Promise.resolve([]),
    ]);
    return { trip, facts, bookings };
  }));
  app.post(`${AREA}/trip`, RL, run(false, async (user, req, reply) => { const trip = await parts.trips.create(user.id, bodyOf(req.body)); reply.code(201); return { trip }; }));
  app.put(`${AREA}/trip/:id`, RL, run(false, async (user, req) => ({ trip: await parts.trips.change(user.id, param(req, "id"), bodyOf(req.body)) })));
  app.delete(`${AREA}/trip/:id`, RL, run(false, async (user, req) => { await parts.trips.remove(user.id, param(req, "id")); return { ok: true }; }));
  app.post(`${AREA}/trip/:id/packing`, RL, run(false, async (user, req) => ({ trip: await parts.trips.pack(user.id, param(req, "id"), bodyOf(req.body).text) })));
  app.post(`${AREA}/trip/:id/packing/starter`, RL, run(false, async (user, req) => ({ trip: await parts.trips.starter(user.id, param(req, "id")) })));
  app.put(`${AREA}/trip/:id/packing/:i`, RL, run(false, async (user, req) => ({ trip: await parts.trips.toggle(user.id, param(req, "id"), Number(param(req, "i"))) })));
  app.delete(`${AREA}/trip/:id/packing/:i`, RL, run(false, async (user, req) => ({ trip: await parts.trips.unpack(user.id, param(req, "id"), Number(param(req, "i"))) })));

  // ------------------------------------------------------------------ share in

  app.post(`${AREA}/share/suggest`, tight(30), async (req, reply) => {
    const s = await withBots(req, reply);
    if (!s) return reply;
    const b = bodyOf(req.body);
    const str = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");
    const shared = { name: str(b.name, 200), text: str(b.text, 2000), url: str(b.url, 2000) };
    const kind: "file" | "link" | "text" = shared.url ? "link" : shared.text ? "text" : "file";
    const said = shareMessage("", shared);
    try {
      return await guarded(guard(), req, reply, s.user, "ask", async (stop) => {
        const t = await s.bots.target(s.user.id, "any", said, { attachments: [], recent: [], mode: "text" }, stop);
        const pick = t.bot ?? null;
        return {
          status: 200,
          body: {
            pick: pick?.slug ?? null, by: t.by, reasons: t.reasons.slice(0, 3),
            ask: shareAsk(pick?.slug ?? "", kind), line: pick ? shareLine(pick.slug, pick.name) : "Your bots read it and the best one answers.",
          },
        };
      });
    } catch (err) { return fail(req, reply, err); }
  });

  app.post(`${AREA}/share/compose`, RL, run(false, async (_user, req) => {
    const b = bodyOf(req.body);
    const str = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");
    return { message: shareMessage(str(b.what, 600), { name: str(b.name, 200), text: str(b.text, 6000), url: str(b.url, 2000) }) };
  }));

  // What the groups shared with the bot, and what each group told its bots (botsBots/spaceMemory.ts). Nothing while Spaces is off.
  return {
    sharedFor: async (userId, slug) => {
      if (!spacesOn()) return [];
      const [shared, told] = await Promise.all([spacesArea.items.forBot(userId, slug.toLowerCase()), spacesArea.memory.forBot(userId, slug.toLowerCase()).catch(() => [])]);
      return [...shared, ...told];
    },
    // Exactly what POST /chat/:slug above gives the bot, for a reply typed into a notification (routes/bots/botsNotifyReply.ts).
    chatShared: async (userId, slug) => (spacesOn() ? spacesArea.items.forBot(userId, slug.toLowerCase()) : []),
  };
}
