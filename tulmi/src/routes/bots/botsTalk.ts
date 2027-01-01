/**
 * Bots app · TALK: the one screen, and its one thread (docs/talk-door.md; the screen is experience/bots/screens/bots/talkDoor.ts).
 *
 *   GET    /v1/botsapp/talk?limit=     -> { turns, session, sessions, people, commands, in: null } the current chat oldest first, every chat, and what "/" and "@" offer
 *   POST   /v1/botsapp/talk { message, bot?, to?, session?, streamId?, attachments?, tz?, clientId?, typedAt?, mode? }
 *                                      -> { turns, shell }                            one message, done, and kept on the chat
 *                                         mode "voice" (the talking screen) adds { spoken, shown, more } (botsBots/talkSpoken.ts)
 *   DELETE /v1/botsapp/talk            -> { ok, cleared }                             start it over (the person's own to do)
 *
 * XOBE IS THE ONE DOOR. Talk is Xobe's chat, and there is no other here: no bot is picked to talk to, every message comes
 * to Xobe and Xobe routes it to the bot whose workflow it is (bots/door.ts), in this one thread. `in` (the bot a switcher
 * once chose) is no longer read: a screen or link that still sends it is answered by Xobe, as anything else is. It is the
 * CURRENT chat (the session last touched), oldest first, with every chat listed (`sessions`) for the head's balloon card,
 * which carries one on or starts one (routes/bots/botsBots.ts session/:id/here, sessions/talk); "/new" starts one too.
 *
 * WHAT THIS IS, AND WHAT IT IS NOT. It is NOT another brain. Every message goes through the door that already exists
 * (`POST /v1/shell/ask` -> `POST /v1/ask`: the front door's rules, its picking of a bot, its guards, its budgets, its
 * routine drafts and its Activity row, docs/front-door.md). What this file adds is the two things a chat needs that the
 * door never had:
 *
 *   1. ONE THREAD. The door answered and the app then opened a page with the answer on it. Here both turns are kept
 *      (botsBots/chat.ts keepDoor) under one slug, whoever answered, with `by` saying which bot did and `did` what it
 *      left to do. So the thread reads as one conversation and the next message has a subject.
 *   2. THE TWO MARKS. "/" names a bot, "@" names a person (botsBots/talkWords.ts). Both are read for nothing, and
 *      neither is taken on the client's word: a "/slug" has to be one of this person's own bots, and an "@" is an id
 *      that must be someone they still share a space with — the NAME is then read off that list here, never sent in.
 *
 * So nothing about how a message is answered lives here, and turning this off leaves every other way in exactly as it was.
 */
import type { Errands } from "../../errands/index.js";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { resolveUser, type AuthedUser } from "../../auth/supabase.js";
import { isBotError, type Bots } from "../../bots/index.js";
import type { BotChat, ChatTurn, TurnBy, TurnDid, TurnFile } from "../../botsBots/chat.js";
import { CHAT_KEEP, filesOf, TURN_FILES_MAX } from "../../botsBots/chat.js";
import type { PicturePort } from "../../bots/ports.js";
import { outlineOf, RECENT_EXCHANGES } from "../../bots/thread.js";
import { filesMeant } from "../../front/open.js";
import { GAP_MS } from "../../botsBots/sessions.js";
import type { Sessions } from "../../botsBots/sessions.js";
import { needIn, needKey } from "../../botsBots/needs.js";
import { readTalk, slashBots, TALK_COMMANDS } from "../../botsBots/talkWords.js";
import { moreOf, shownOf, spokenOf } from "../../botsBots/talkSpoken.js";
import { talkLive } from "../../botsBots/talkLive.js";
import { talkWindows, WINDOW_MOST } from "../../botsBots/talkWindow.js";
import { livePublish } from "../../live/writes.js";
import { botTopic } from "../../live/topics.js";
import { TALK_ASK_HEADER } from "../../botsBots/talkLiveWords.js";
import { answersChoice } from "../../show/answer.js";
import { upiOf } from "../../shell/parse.js";
import { setSentAskKeeper } from "../../shell/sentAsks.js";
import { spacesOn } from "../../botsBots/spacesSwitch.js";
import type { Threads } from "../../botsBots/threads.js";
import { botLook } from "../../experience/bots/palette.js";
import { orderToken, readOrderToken } from "../../sites/history/token.js";
import { cardTold, type OrderPlanner } from "../../sites/history/orderTool.js";
import { LAST_ANSWER_CHARS, MESSAGE_MAX } from "../ask/front.js";
import { readRef, shapeTapped } from "../../botsBots/makeAsk.js";
import type { TalkMakes } from "../../cinema/make.js";
import { editView } from "./cinemaEdit.js";
import { sceneView } from "../../cinema/scene/view.js";
import { cardOf } from "../../bots/cards.js";
import { talkStages } from "../../botsBots/talkStage.js";
import { opensHere } from "../../experience/bots/inChat.js";
import { PAGE_SCHEME } from "../../botsBots/needs.js";
import type { BotsAreaDeps } from "./botsArea.js";
import { computerTasks } from "../../computer/index.js";

/**
 * THE SLUG TALK'S THREAD IS KEPT UNDER: the built-in generalist's (bots/builtin.ts "talk"). Every turn of Talk goes in
 * here whoever answered, which is the whole point — one conversation, not one per bot. The specialist bots keep their own
 * threads for their own pages, untouched.
 */
export const TALK_SLUG = "talk";

/** The most turns one read of the thread hands back (the chat's own limit; botsBots/chat.ts CHAT_KEEP caps it again). */
const TURNS = 40;
/** The most chats Talk's GET lists for the head's card (shell/modeHead.ts SESSIONS_SHOWN). */
const CHATS_LISTED = 30;

export interface TalkRoutesParts {
  chat: BotChat | null;
  sessions: Sessions;
  /** Who the person shares a space with: the "@" list, and the one check on an "@" that came in (botsBots/threads.ts). */
  threads: Threads;
  /**
   * ORDERING, when sites are on (src/sites/history: their orders on a site, and the planner over them). Handed to the bots, which open the
   * card, and asked what a look at a site has shown so far. The server builds it after this route. Null, or absent: no order cards.
   */
  orders?: () => TalkOrders | null;
  /**
   * WHAT IS BEING MADE IN THE TALK (src/cinema/make.ts, docs/talk-door.md section 3c): videos, songs and changes, drawn on their turns as they
   * go, and the one question a video may have asked, answered by a tap. They are started by the bots' make_media tool.
   */
  makes?: () => TalkMakes | null;
  /** THE JOBS X0 DOES BY ITSELF (src/errands, docs/errands.md): begun once the turn that says so is kept, and drawn on it. */
  errands?: () => Errands | null;
}

/** The orders X0 would place, best first, and the line it says over them: the planner behind the bots' order card (sites/history/orderTool.ts). */
export type TalkOrders = OrderPlanner;

/** What Talk needs of the picture engine: one picture from the words, with the person's attached photos as references. */
export type TalkPictures = PicturePort;

/** Who answers with a picture: the cinema bot, as itself. */
const PICTURE_BY: TurnBy = { slug: "cinema", name: "Kutt", color: botLook("cinema").color };
/** Talk itself, for a job it took on (src/errands) and for what goes to the computer. */
const OWN_BY: TurnBy = { slug: TALK_SLUG, name: "Talk", color: botLook(TALK_SLUG).color };

/** The most an opened screen's own parameters may hold (a lesson's end carries what was learned; a site's job, its sealed task). */
const STAGE_PARAMS_MOST = 12_000;
/** The turns the thread may grow by while something is open in it, before it lets go of its oldest again. */
const OPEN_ROOM = 40;

/** How much of a turn the door is told: enough to know what was asked and answered, never the whole of a long answer. */
const TOLD_CHARS = 500;
/** The newest answer, whole or nearly: "tell me about the seventh one" is about the end of a list that 500 characters cut at six. */
const BOT_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * THE THREAD'S LAST EXCHANGES, AS THE DOOR IS TOLD THEM (docs/talk-door.md section 6c): what they said, WHICH BOT answered
 * and what it said, cut short. The picker's own rule is "a follow-up goes where the last ask went", and it could not
 * keep it: it was told the person's words and never who had answered them. And the bot that answers reads these as
 * the conversation so far, so "and Saturday?" has its subject even when another bot spoke last.
 */
export function exchanges(before: readonly ChatTurn[]): Array<{ said: string; did?: string; by?: string; answer?: string }> {
  return everyExchange(before, { drawn: true }).slice(-RECENT_EXCHANGES);
}

/**
 * What a turn drew, in words, for the bot asked next: the thread shows an order card and the bot is only sent text, so "the second one"
 * and "how much is it" were about nothing it could see. Names a site wrote, as every card's are.
 */
function drew(t: ChatTurn | undefined): string {
  if (t?.did?.order) return cardTold(readOrderToken(t.did.order), t.did.orderAsk);
  if (t?.images?.length) return " (the picture is under it)";
  const made = readRef(t?.did?.make);
  if (made && !("ask" in made)) return ` (the ${"film" in made ? "video" : "idea" in made ? "picture of it" : "scene" in made ? "3D of it" : made.kind} is under it)`;
  // A run that waits for their area has nothing under it: its words are the question.
  return t?.did?.research && !t.text.includes("?") ? " (a card under it fills in with what the site shows)" : "";
}

/** The turns read for those exchanges: each is two, or three when a job said "On it" first and answered later. */
const RECENT_TURNS = RECENT_EXCHANGES * 3;

/**
 * Every exchange of the turns given, oldest first: what they said, who answered, and the answer cut short. The newest answer goes whole, its
 * lines kept: "make it shorter" and "change the second line" are about all of it. `drawn`: with what it drew, in words.
 */
export function everyExchange(before: readonly ChatTurn[], o: { drawn?: boolean } = {}): Array<{ said: string; did?: string; by?: string; answer?: string }> {
  const lastMe = before.reduce((n, t, i) => (t.role === "me" && t.text.trim() ? i : n), -1);
  const out: Array<{ said: string; did?: string; by?: string; answer?: string }> = [];
  before.forEach((me, i) => {
    if (me.role !== "me" || !me.text.trim()) return;
    // The newest thing a bot said before they spoke again: a job they gave first says "On it", and its answer comes later.
    let bot: ChatTurn | undefined;
    for (let k = i + 1; before[k]?.role === "bot"; k += 1) if (before[k]!.text.trim() || !bot) bot = before[k];
    const by = bot?.by?.slug && BOT_SLUG.test(bot.by.slug) && bot.by.slug.length <= 40 ? bot.by.slug : "";
    const under = o.drawn && i === lastMe ? drew(bot).slice(0, 700) : "";
    const words = bot?.text.trim() ?? "";
    const answer = `${i === lastMe ? words.slice(0, LAST_ANSWER_CHARS - under.length) : words.replace(/\s+/g, " ").slice(0, TOLD_CHARS)}${under}`.trim();
    const did = by === "code" ? bot?.did?.intent : undefined;
    out.push({ said: me.text.slice(0, TOLD_CHARS), ...(did ? { did } : {}), ...(by ? { by } : {}), ...(answer ? { answer } : {}) });
  });
  return out;
}

/** The thread before its last few exchanges, one short numbered line each: what the answering bot is shown of a long talk. */
export function earlierLines(all: readonly ChatTurn[], recentCount = RECENT_EXCHANGES): string[] {
  const every = everyExchange(all);
  return outlineOf(every.slice(0, Math.max(0, every.length - recentCount)));
}

/** The turns of this sitting: those after the last silence longer than GAP_MS (none, when the newest is that old). */
export function sinceGap(turns: readonly ChatTurn[], now: number): ChatTurn[] {
  if (!turns.length || now - turns[turns.length - 1]!.at > GAP_MS) return [];
  let i = turns.length - 1;
  while (i > 0 && turns[i]!.at - turns[i - 1]!.at <= GAP_MS) i -= 1;
  return turns.slice(i);
}

/**
 * WHOSE QUESTION THIS MESSAGE ANSWERS, or "" (docs/talk-door.md section 6c). The newest turn is a bot's, it drew a choice
 * or a form, and the message is that drawing answered: its picks, or the label of an option tapped. Then it goes back to
 * the bot that asked — "Friday" on its own belongs to nobody, and the bot that asked "Which day?" is the only one that
 * knows what it is the answer to. Only one of their own bots, or Talk's; never Xode, whose questions are its job's.
 */
export function askedBy(before: readonly ChatTurn[], said: string, picksTurn: string, mine: ReadonlyArray<{ slug: string }>): string {
  const last = before[before.length - 1];
  if (!last || last.role !== "bot" || !last.show) return "";
  const slug = last.by?.slug ?? "";
  if (!slug || !(slug === TALK_SLUG || mine.some((b) => b.slug === slug))) return "";
  return picksTurn === last.id || answersChoice(last.show, said) ? slug : "";
}

/** A person as the "@" list draws it: their own tiny bot, never initials (docs/spaces.md personLook.ts). */
interface TalkPersonOut { id: string; name: string; bot?: unknown }

export function registerTalkRoutes(app: FastifyInstance, deps: BotsAreaDeps, parts: TalkRoutesParts): void {
  const RL = { config: deps.rateLimit };
  const tight = (max: number) => ({ config: { rateLimit: { max: Math.min(max, deps.rateLimit.rateLimit.max), timeWindow: deps.rateLimit.rateLimit.timeWindow } } });

  const fail = (req: FastifyRequest, reply: FastifyReply, err: unknown): FastifyReply => {
    if (isBotError(err)) return reply.code(err.status).send({ code: err.code, message: err.message });
    req.log.error({ err: (err as Error)?.name }, "talk: request failed");
    return reply.code(500).send({ code: "failed", message: "Couldn't do that just now." });
  };

  // The bot that answers in Talk opens the same order card these routes do (bots/talkTools.ts): it is handed the same planner.
  deps.bots?.useOrders?.(() => parts.orders?.() ?? null);

  // An ask typed offline is answered with nobody looking (shell/sentAsks.ts): what was said and its answer go into this thread, as if asked here.
  const { chat } = parts;
  setSentAskKeeper(deps.bots && chat ? async (userId, said, answered) => {
    await chat.keepDoor(userId, TALK_SLUG, { said, ...doorTurn(answered as DoorReply) });
    livePublish(userId, [botTopic(TALK_SLUG)]);
  } : null);

  /** Signed in, and the bots platform on: Talk is the bots' one door, so with BOTS off there is nothing for it to open. */
  const who = async (req: FastifyRequest, reply: FastifyReply): Promise<{ user: AuthedUser; bots: Bots; chat: BotChat } | null> => {
    if (!deps.bots || !parts.chat) { reply.code(404).send({ code: "bots_off", message: "Bots are not switched on." }); return null; }
    const user = await resolveUser(req.headers["authorization"]);
    if (!user) { reply.code(401).send({ code: "unauthorized", message: "Missing or invalid token" }); return null; }
    return { user, bots: deps.bots, chat: parts.chat };
  };

  /**
   * The person's own bots, as the "/" rule reads them: Talk itself and Xode left out (talkWords.ts slashBots). This is the
   * CHECK on a "/slug" and on a picked chip, not the list the screen draws — the screen already holds the person's bots
   * with their looks (experience/bots/live.ts), so nothing here repeats them.
   */
  const slashList = async (bots: Bots, userId: string): Promise<Array<{ slug: string; name: string }>> =>
    slashBots(await bots.list(userId).catch(() => [])).map((b) => ({ slug: b.slug, name: b.name }));

  /**
   * Who "@" offers, and the one place a person's name is decided. With Spaces off nobody is connected to anybody, so the
   * list is empty and "@" offers nothing — exactly as every other screen behaves while it is off (docs/spaces.md).
   */
  const peopleList = async (userId: string): Promise<TalkPersonOut[]> => {
    if (!spacesOn()) return [];
    const c = await parts.threads.contacts(userId).catch(() => ({ people: [] as Array<{ userId: string; name: string; bot: unknown }> }));
    return c.people.map((p) => ({ id: p.userId, name: p.name, ...(p.bot ? { bot: p.bot } : {}) }));
  };

  app.get("/v1/botsapp/talk", RL, async (req, reply) => {
    const s = await who(req, reply);
    if (!s) return reply;
    try {
      const q = req.query as { limit?: unknown; session?: unknown; window?: unknown } | undefined;
      const want = Number(q?.limit ?? TURNS);
      let limit = Number.isFinite(want) ? Math.max(1, Math.min(Math.round(want), TURNS)) : TURNS;
      // THE CURRENT CHAT: the session last touched (sessions.ts current), which is where what is said next goes. The head's
      // balloon lists every chat (`sessions`), and carrying one on or starting one makes it the current one, so this read
      // follows. With no session yet (nothing said, or only before sessions existed), the turns as they were kept.
      //
      // `session` reads one session alone, for a link to it from search; an id that is not this person's simply has no turns
      // (ofSession matches on user_id as well), so nothing of anyone else's can be read by naming it.
      const asked = typeof q?.session === "string" && q.session ? q.session : "";
      const [people, list] = await Promise.all([
        peopleList(s.user.id),
        parts.sessions.list(s.user.id, TALK_SLUG, CHATS_LISTED).catch(() => []),
      ]);
      const showing = asked || list[0]?.id || "";
      // `window=1` (Talk's own screen): as far back as this person has scrolled (botsBots/talkWindow.ts), the newest forty at first.
      if (q?.window === "1" || q?.window === "true") limit = Math.min(WINDOW_MOST, talkWindows().count(s.user.id, showing));
      // With something open in the thread, a few more are read, so the thread can go on starting where it did (talkStage.ts firstTurn).
      const own = q?.window === "1" || q?.window === "true", open = own && !!talkStages().at(s.user.id), ask = open ? Math.min(WINDOW_MOST, limit + OPEN_ROOM) : limit;
      const read = showing ? await s.chat.ofSession(s.user.id, showing, ask) : await s.chat.recent(s.user.id, TALK_SLUG, ask);
      const turns = open ? read.slice(read.length - talkStages().firstTurn(s.user.id, read, limit)) : read;
      const sessions = list.map((x) => ({ id: x.id, title: x.title, startedAt: x.startedAt, touchedAt: x.touchedAt }));
      // `start`: these go back to the chat's very first turn, so there is nothing earlier to scroll back to.
      const start = read.length < ask && turns.length === read.length;
      // `in` is always null: Xobe's is the only chat here (kept in the reply for builds that read it).
      const jobs = turns.slice(-TURNS).flatMap((t) => (t.did?.errand ? [t.did.errand] : [])).slice(-8);
      const errands = jobs.length ? await parts.errands?.()?.views(s.user.id, jobs) : undefined;
      const sent = turns.slice(-TURNS).flatMap((t) => (t.did?.computer ? [t.did.computer] : [])).slice(-4);
      const computers = sent.length ? await computerTasks().cards(s.user.id, sent).catch(() => undefined) : undefined;
      // What is being made for a job is drawn on its card as it comes (errandCard.ts).
      const refs = [...Object.values(errands ?? {}).flatMap((e) => (e.state === "working" ? e.steps.flatMap((x) => x.ref ?? []) : [])), ...turns.flatMap((t) => (t.did?.make ? [t.did.make] : []))];
      const seen = refs.length ? await parts.makes?.()?.views(s.user.id, refs).catch(() => undefined) : undefined;
      const makes = seen ? Object.fromEntries(Object.entries(seen).map(([ref, v]) => [ref, v.kind === "edit" ? { ...v, edit: editView(v.edit) } : v.kind === "scene" ? { ...v, scene: sceneView(v.scene) } : v])) : undefined;
      return reply.send({ ...(errands ? { errands } : {}), ...(computers ? { computers } : {}), ...(makes ? { makes } : {}), turns, start, session: showing || null, sessions, people, commands: TALK_COMMANDS, in: null });
    } catch (err) { return fail(req, reply, err); }
  });

  // SCROLL BACK: the chat's page neared its top. Thirty more of its earlier turns, and the page told to draw again with them (the
  // phone keeps the reader's place). The chat is the one asked for, else the one Talk is showing.
  app.post("/v1/botsapp/talk/earlier", RL, async (req, reply) => {
    const s = await who(req, reply);
    if (!s) return reply;
    try {
      const b = (req.body ?? {}) as Record<string, unknown>;
      const chat = typeof b.session === "string" && b.session ? b.session
        : (await parts.sessions.list(s.user.id, TALK_SLUG, 1).catch(() => []))[0]?.id ?? "";
      const count = talkWindows().earlier(s.user.id, chat);
      try { livePublish(s.user.id, [botTopic(TALK_SLUG)]); } catch { /* the next look draws it */ }
      return reply.send({ count });
    } catch (err) { return fail(req, reply, err); }
  });

  /**
   * A CARD PRESSED IN THE THREAD, MADE RIGHT THERE (docs/talk-door.md section 3d). { turn, do, words? } -> { make }
   *
   *   start    the turn's own card (bots/cards.ts make): a film begins its script; a thing in 3D begins with its picture
   *   another  another picture of the same idea
   *   build    that picture, built in 3D
   *   change   the 3D again with `words` changed; with none, tried again
   *
   * What to make is read from the turn as it was kept, never from the app. It goes through the cinema's own doors, so its guards, its money
   * and its refusals are the ones there are; what comes back is kept on the turn, which draws it from then on (makeCard.ts). A second press
   * while the first is being begun, or after it, begins nothing.
   */
  const beginning = new Set<string>();
  app.post("/v1/botsapp/talk/make", tight(40), async (req, reply) => {
    const s = await who(req, reply);
    if (!s) return reply;
    const b = (req.body ?? {}) as Record<string, unknown>;
    const id = typeof b.turn === "string" ? b.turn : "", key = `${s.user.id}:${id}`;
    const words = typeof b.words === "string" ? b.words.trim().slice(0, 600) : "";
    if (beginning.has(key)) return reply.send({ ok: true });
    beginning.add(key);
    try {
      const turn = await s.chat.botTurn(s.user.id, TALK_SLUG, id);
      const card = (turn?.opens ?? []).map((o) => cardOf(o.url)).find((c) => c?.k === "make");
      const now = readRef(turn?.did?.make);
      if (!turn || card?.k !== "make") return reply.code(404).send({ code: "not_found", message: "That card isn't there any more. Ask again and I'll make it." });
      const gone = (): FastifyReply => reply.code(409).send({ code: "gone", message: "That can't be done from here any more. Ask again." });
      const door = async (path: string, payload?: Record<string, unknown>): Promise<{ status: number; body: Record<string, unknown> }> => {
        const r = await app.inject({
          method: payload ? "POST" : "GET", url: path, ...(payload ? { payload } : {}),
          headers: { authorization: String(req.headers["authorization"] ?? ""), ...(payload ? { "content-type": "application/json" } : {}) },
        });
        let body: unknown;
        try { body = JSON.parse(r.body); } catch { body = null; }
        return { status: r.statusCode, body: (body && typeof body === "object" ? body : {}) as Record<string, unknown> };
      };
      const picture = (): ReturnType<typeof door> => door("/v1/cinema/pictures", { words: card.concept, aspect: card.aspect, for3d: true, later: true });
      let did: Awaited<ReturnType<typeof door>>, ref: (r: Record<string, unknown>) => string;
      const scene = (r: Record<string, unknown>): string => `scene:${String(r.id ?? "")}`, idea = (r: Record<string, unknown>): string => `idea:${String(r.id ?? "")}`;
      if (b.do === "start") {
        if (now) return reply.send({ ok: true, make: turn.did!.make });
        if (card.kind === "film") {
          did = await door("/v1/cinema/films", { idea: card.concept, length: card.seconds, aspect: card.aspect });
          ref = (r) => `film:${String((r.film as { id?: unknown } | undefined)?.id ?? "")}`;
        } else { did = await picture(); ref = idea; }
      } else if (b.do === "another" && now && "idea" in now) { did = await picture(); ref = idea; }
      else if (b.do === "build") {
        if (now && "scene" in now) return reply.send({ ok: true, make: turn.did!.make });
        if (!now || !("idea" in now)) return gone();
        did = await door("/v1/cinema/scenes", { picture: now.idea });
        ref = scene;
      } else if (b.do === "change" && now && "scene" in now) {
        const was = await door(`/v1/cinema/scenes/${now.scene}`);
        if (was.status !== 200) return gone();
        if (was.body.status === "working") return reply.send({ ok: true, make: turn.did!.make });
        const ask = String(was.body.ask ?? "") || card.concept;
        did = await door("/v1/cinema/scenes", { creation: String(was.body.creation ?? ""), ask: words ? `${ask}\n\nChange: ${words}` : ask });
        ref = scene;
      } else return gone();
      if (did.status >= 400) return reply.code(did.status).send({ code: String(did.body.code ?? "not_started"), message: String(did.body.message ?? "That didn't start. Try again.") });
      const make = ref(did.body);
      if (!(await s.chat.setMake(s.user.id, TALK_SLUG, id, make))) return gone();
      return reply.send({ ok: true, make });
    } catch (err) { return fail(req, reply, err); } finally { beginning.delete(key); }
  });

  /**
   * WHAT IS OPEN IN THE THREAD (botsBots/talkStage.ts): { turn, screen, params, instead? } opens a screen under that turn; { back }, { again } and
   * { close } move in it. Only the screens that open in the chat (experience/bots/inChat.ts), and only for the person asking.
   */
  app.post("/v1/botsapp/talk/stage", RL, async (req, reply) => {
    const s = await who(req, reply);
    if (!s) return reply;
    const b = (req.body ?? {}) as Record<string, unknown>, stages = talkStages(), me = s.user.id;
    if (b.close === true) { stages.close(me); return reply.send({ open: false }); }
    if (b.back === true) return reply.send({ open: !!stages.back(me) });
    if (b.again === true) return reply.send({ open: !!stages.again(me) });
    const screen = typeof b.screen === "string" ? b.screen : "", turn = typeof b.turn === "string" ? b.turn : "";
    const params = b.params && typeof b.params === "object" && !Array.isArray(b.params) ? (b.params as Record<string, unknown>) : {};
    if (!/^[A-Za-z0-9-]{1,64}$/.test(turn) || !opensHere(screen, params) || JSON.stringify(params).length > STAGE_PARAMS_MOST) {
      return reply.code(400).send({ code: "bad_request", message: "That can't be opened here. Ask me for it instead." });
    }
    stages.open(me, turn, { screen, params }, { instead: b.instead === true });
    return reply.send({ open: true });
  });

  app.delete("/v1/botsapp/talk", RL, async (req, reply) => {
    const s = await who(req, reply);
    if (!s) return reply;
    try { return reply.send({ ok: true, cleared: await s.chat.clear(s.user.id, TALK_SLUG) }); } catch (err) { return fail(req, reply, err); }
  });

  app.post("/v1/botsapp/talk", tight(60), async (req, reply) => {
    const s = await who(req, reply);
    if (!s) return reply;
    const b = (req.body ?? {}) as Record<string, unknown>;
    const session = typeof b.session === "string" && b.session ? b.session : null;
    const headers = {
      authorization: String(req.headers["authorization"] ?? ""), "content-type": "application/json",
      ...(req.headers["idempotency-key"] ? { "idempotency-key": String(req.headers["idempotency-key"]) } : {}),
    };
    const streamId = typeof b.streamId === "string" && b.streamId ? b.streamId : "";
    /**
     * SENT FROM THE TALKING SCREEN (mode "voice": experience/bots/screens/bots/talkVoice.ts): the answer as the voice says it
     * (`spoken`), as the screen shows it (`shown`), and whether it left something only the chat can draw (`more`). The chat keeps
     * the answer as written; nothing else changes. A typed message gets the answer exactly as before.
     */
    const voice = b.mode === "voice";
    // What the person said, as the door reads it: the words, or (further down) the words their picks became.
    let said = typeof b.message === "string" ? b.message.trim() : "";
    const answer = <T extends { turns: ChatTurn[]; shell: { text?: unknown } }>(body: T, words?: string): T | (T & { spoken: string; shown: string; more: boolean }) => {
      const w = words ?? String(body.shell.text ?? "");
      tellLive(w);
      if (!voice) return body;
      return { ...body, spoken: spokenOf(w), shown: shownOf(w), more: moreOf(body.turns) };
    };
    /**
     * TYPED WHILE TALKING (botsBots/talkLive.ts told): a person in a live voice conversation on this thread who types a message has it
     * and its answer told to the voice, so it knows what was said in the chat. Never a message that came from that conversation's own
     * `ask` (it carries the mark: routes/bots/talkLive.ts), and nothing at all for a person with no conversation on.
     */
    const tellLive = (words: string): void => {
      if (req.headers[TALK_ASK_HEADER] === "ask" || !said) return;
      try { talkLive().told(s.user.id, "", said, spokenOf(words)); } catch { /* the chat's answer is never held up by the voice */ }
    };

    // A DRAWING ANSWERED instead of typed (a choice of several, a form: docs/show.md section 3). The picks become the
    // person's words here and then go through the door like anything typed — so what they picked is routed on its own
    // merits, and not handed back to whichever bot happened to draw the choice.
    const picksTurn = b.picks && typeof b.picks === "object" && typeof (b.picks as { turn?: unknown }).turn === "string" ? (b.picks as { turn: string }).turn : "";
    if (b.picks && typeof b.picks === "object") {
      try { said = await s.chat.wordsOfPicks(s.user.id, TALK_SLUG, b.picks as Parameters<BotChat["wordsOfPicks"]>[2]); } catch (err) { return fail(req, reply, err); }
    }
    // A PHOTO ON ITS OWN IS A MESSAGE. What was sent with the words (the upload's refs); a list the app thinned by taking one
    // off can hold gaps, so only the refs themselves go on.
    const sent = Array.isArray(b.attachments) ? (b.attachments as unknown[]).filter((x) => !!x && typeof x === "object").slice(0, TURN_FILES_MAX) : [];
    const files = filesOf(sent);
    if (!said && !files.length) return reply.code(400).send({ code: "bad_request", message: "message is what the person said." });
    if (said.length > MESSAGE_MAX) return reply.code(413).send({ code: "too_large", message: `A message may be ${MESSAGE_MAX} characters at most.` });

    try {
      // "/" is read against the person's OWN bots, so a slug that is not theirs is left in the words as typed.
      const mine = await slashList(s.bots, s.user.id);
      // "@" is an id, and it has to be someone they still share a space with: the name is read off that list, not the body.
      const to = typeof b.to === "string" && b.to ? b.to : "";
      const person = to ? (await peopleList(s.user.id)).find((p) => p.id === to) : undefined;
      const read = readTalk(said, { bots: mine, bot: b.bot, to: person?.name });
      // What was said just before in this thread: so a follow-up is read as one, by the order path and by the door alike.
      // The whole thread is read once: its last turns as they are, and all of it for the outline a long talk is covered by.
      // The chat it goes into: the one named, else the current one (as keepDoor files it), so the context is that chat's own.
      const into = session ?? (await parts.sessions.list(s.user.id, TALK_SLUG, 1).catch(() => []))[0]?.id ?? null;
      const all = await (into ? s.chat.ofSession(s.user.id, into, CHAT_KEEP) : s.chat.recent(s.user.id, TALK_SLUG, CHAT_KEEP)).catch(() => [] as ChatTurn[]);
      // Only this sitting's turns are "just before": after a silence of hours (GAP_MS, the line the chat draws) a message is
      // read on its own — an old question does not take the answer, an old order does not take a short reply, and the picker
      // is not told an old bot answered last. What came before the silence still goes, as the outline (earlierLines).
      const before = sinceGap(all, parts.sessions.clock()).slice(-RECENT_TURNS);
      // AN ANSWER TO A BOT'S OWN QUESTION GOES BACK TO THAT BOT, unless they named another with "/" or the chip.
      const asker = read.by === "any" && !read.command ? askedBy(before, said, picksTurn, mine) : "";

      // "/new": a new chat, as the card's Start new — and, being Talk's own, it is never asked of a model.
      if (read.command === "new") {
        const fresh = await parts.sessions.open(s.user.id, TALK_SLUG);
        return reply.send({ turns: [], session: fresh.id });
      }
      // With no words of their own (or only "/plan"), the bot is told what came, so the file is the question.
      const message = read.message || (files.length ? filesLine(files) : "");
      if (!message) return reply.code(400).send({ code: "bad_request", message: "message is what the person said." });

      // NOTHING HERE READS WHAT THEY MEANT OFF THE WORDS. An order, a routine, a picture, a song, a job for their computer, a call to go into,
      // money to keep, a lesson: one small model call reads the message, picks the bot and names the first step (bots/door.ts, bots/act.ts),
      // and that bot's own tool does it. The old word rules answer only when no model can.
      //
      // One thing is a tap and not words: a video's one question ("vertical, wide or square?"), answered by the very label on its card.
      const makes = parts.makes?.() ?? null, last = before.at(-1);
      const asked = makes && !files.length && !read.forName && last?.role === "bot" ? readRef(last.did?.make) : null;
      const tapped = asked && "ask" in asked ? shapeTapped(asked, read.message || said) : null;
      if (makes && tapped) {
        let text: string, did: TurnDid | undefined;
        try {
          const made = await makes.make(s.user.id, tapped, null, []);
          text = made.say;
          did = { make: made.ref };
        } catch (err) {
          // Its refusals are written for a person: said as the answer. Anything else is a failure like any other.
          const e = err as { status?: number; message?: string } | null;
          if (!e || typeof e.status !== "number" || e.status >= 500 || !e.message) return fail(req, reply, err);
          text = e.message;
        }
        const turns = await s.chat.keepDoor(s.user.id, TALK_SLUG, { said, text, by: PICTURE_BY, ...(did ? { did } : {}), ...(session ? { session } : {}) });
        return reply.send(answer({ turns, shell: { bot: PICTURE_BY, text }, ...(turns[0]?.session ? { session: turns[0].session } : {}) }));
      }

      // A follow-up about the photo they just sent ("turn it into a cartoon") sends no photo of its own: the thread's last one is meant.
      const sentPhotos = files.filter((f) => f.mime.startsWith("image/")).map((f) => f.id);
      const photoIds = sentPhotos.length ? sentPhotos : threadPhotos(before);
      const look = filesMeant(before, message);
      // What the newest answer's look at a site came to is on their screen, and not in the thread: read back, so it can be spoken of.
      const orders = parts.orders?.() ?? null;
      const lastRun = last?.role === "bot" ? last.did?.research : undefined;
      const found = lastRun && orders?.shown ? await orders.shown(s.user.id, lastRun).catch(() => null) : null;
      const recent = exchanges(found?.options.length ? [...before.slice(0, -1), { ...last!, did: { ...last!.did, order: orderToken(found.options) } }] : before);
      const earlier = earlierLines(all, recent.length);

      // THE DOOR, UNCHANGED: the same route Ask has always used, so the guards, the money, the routine drafts, the outbox's
      // answer-once and the Activity row are all the ones that already exist. `draw` is the one thing Talk asks for that Ask
      // does not: its thread draws the answer, so the bot is asked what to draw under its words (docs/show.md section 2).
      const r = await app.inject({
        method: "POST", url: "/v1/shell/ask",
        payload: {
          message, bot: asker || read.bot, device: b.device === "desktop" ? "desktop" : "phone", mode: b.mode === "voice" ? "voice" : "text", draw: true,
          // Talk's bot, whichever answers, may use every app they connected and knows their signed-in sites.
          everyApp: true,
          ...(recent.length ? { recent } : {}),
          ...(earlier.length ? { earlier } : {}),
          ...(photoIds.length ? { photos: photoIds } : {}),
          // A question about a photo or a file already sent, or made here: the bot opens it again (front/open.ts).
          ...(!files.length && look.length ? { look } : {}),
          // A look at a site that asked which area it should come to: what they say next may be that.
          ...(lastRun && !found?.options.length && last?.text.includes("?") ? { area: lastRun } : {}),
          ...(typeof b.tz === "number" ? { tz: b.tz } : {}),
          ...(sent.length ? { attachments: sent } : {}),
          ...(streamId ? { streamId } : {}),
          ...(typeof b.projectId === "string" && b.projectId ? { projectId: b.projectId } : {}),
          ...(typeof b.clientId === "string" && b.clientId ? { clientId: b.clientId } : {}),
          ...(typeof b.typedAt === "number" ? { typedAt: b.typedAt } : {}),
        },
        headers,
      });
      let j: DoorReply;
      try { j = JSON.parse(r.body) as DoorReply; } catch { return reply.code(r.statusCode >= 400 ? r.statusCode : 502).send({ code: "ask_failed", message: "Couldn't answer that" }); }
      // The door refused (out of allowance, overloaded, stopped): its own answer goes back as it is, and NOTHING is kept —
      // a thread with the person's words and no answer under them reads as an answer that was lost.
      if (r.statusCode < 200 || r.statusCode >= 300) return reply.code(r.statusCode).send(j);

      const theirs = doorTurn(j);
      // A job it took on begins once the turn that says so is kept (src/errands).
      const errand = typeof j.answer?.errand === "string" ? j.answer.errand : "";
      if (errand) theirs.did = { ...theirs.did, errand };
      if (typeof j.answer?.computer === "string") theirs.did = { ...theirs.did, computer: j.answer.computer };
      const turns = await s.chat.keepDoor(s.user.id, TALK_SLUG, {
        // The person's own words as they typed them — never the line "@" added, which is for the bot and not for the thread.
        said, ...theirs,
        ...(read.forName ? { forName: read.forName } : {}),
        ...(session ? { session } : {}),
        ...(files.length ? { files } : {}),
      });
      if (errand) parts.errands?.()?.start({ id: errand, userId: s.user.id });
      return reply.send(answer({ turns, shell: j.shell ?? {}, ...(turns[0]?.session ? { session: turns[0].session } : {}) }, theirs.text));
    } catch (err) { return fail(req, reply, err); }
  });
}

/** What the shell's door answers, as much of it as Talk reads (routes/bots/botsShell.ts). */
interface DoorReply {
  result?: { text?: string; artifacts?: unknown } | undefined;
  decision?: { connect?: unknown; intent?: unknown } | undefined;
  answer?: { show?: unknown; opens?: Array<{ label?: unknown; url?: unknown }>; approvals?: unknown[]; images?: unknown; artifacts?: unknown; order?: unknown; make?: unknown; errand?: unknown; computer?: unknown } | undefined;
  shell?: {
    bot?: { slug?: unknown; name?: unknown; color?: unknown };
    text?: unknown; job?: unknown; upi?: unknown; finds?: unknown; needs?: unknown; routine?: unknown; made?: unknown;
  } | undefined;
}

/** The bot's turn as the thread keeps it, from what the door answered: its words, who said them, what they did, and what is left to press. */
function doorTurn(j: DoorReply): Omit<Parameters<BotChat["keepDoor"]>[2], "said"> {
  const shell = j.shell ?? {};
  const by: TurnBy | null = shell.bot && typeof shell.bot.slug === "string"
    ? { slug: shell.bot.slug, name: String(shell.bot.name ?? shell.bot.slug), color: String(shell.bot.color ?? botLook(shell.bot.slug).color) }
    : null;
  const did: TurnDid = {
    ...(by?.slug === "code" && typeof j.decision?.intent === "string" ? { intent: j.decision.intent } : {}),
    ...(typeof shell.job === "string" && shell.job ? { job: shell.job } : {}),
    ...(typeof shell.upi === "string" && shell.upi ? { upi: shell.upi } : {}),
    ...(typeof shell.finds === "string" && shell.finds ? { finds: shell.finds } : {}),
    ...(typeof shell.needs === "number" && shell.needs > 0 ? { needs: shell.needs } : {}),
    // A routine is a card to save and not an answer: its sealed draft rides on the turn, so the card is still there
    // when the thread is drawn again (src/routines; the door makes it with no model call).
    ...(keptRoutine(shell.routine) ? { routine: keptRoutine(shell.routine) } : {}),
    // A bot made from Talk: its card (questions to tap, or the bot opened), kept on the turn so it is drawn again.
    ...(keptMade(shell.made) ? { made: keptMade(shell.made) } : {}),
    // A video, a song or a change the bot started with its make_media tool: drawn on this turn as it is made.
    ...(readRef(j.answer?.make) ? { make: String(j.answer?.make) } : {}),
    // An order card the bot opened itself (bots/talkTools.ts order_options): the same fields a typed order leaves, checked where they
    // are kept and again where they are drawn (botsBots/chat.ts didOf, sites/history/token.ts).
    ...keptOrder(j.answer?.order),
  };
  // WHAT THE ANSWER LEFT TO DO IN PLACE, as a bot's own chat keeps it: the changes waiting for a yes (their buttons are
  // drawn under the words, not a tab away) and the links to finish in another app. A payment link is the pay card's.
  // A page it made comes first: its words are "here it is", and the thread had nothing to press.
  const opens = [
    ...pagesOf(j),
    ...(Array.isArray(j.answer?.opens) ? j.answer.opens : []).filter((o) => !!o && typeof o.url === "string" && !upiOf(o.url)),
  ];
  // WHAT IT NEEDS FIRST (botsBots/needs.ts): GitHub, birth details, a mail address, an app. Its button is one of the links;
  // the turn is marked, so once it is given the ask is picked up by itself (botsBots/talkResume.ts).
  const need = needIn(opens) ?? (j.decision?.connect === "github" ? { kind: "github" as const } : null);
  if (need) did.need = needKey(need);
  // The pictures the bot made with its make_picture tool (bots/tools.ts): kept on the turn like the quick road's.
  const images = (Array.isArray(j.answer?.images) ? j.answer.images : [])
    .filter((i): i is { id: string; type: string } => !!i && typeof i === "object" && typeof (i as { id?: unknown }).id === "string" && typeof (i as { type?: unknown }).type === "string")
    .slice(0, 4).map((i) => ({ id: i.id, type: i.type }));
  return {
    text: String(shell.text ?? j.result?.text ?? ""), by, did,
    ...(opens.length ? { opens } : {}),
    ...(Array.isArray(j.answer?.approvals) && j.answer.approvals.length ? { approvals: j.answer.approvals } : {}),
    ...(j.answer?.show ? { show: j.answer.show } : {}),
    ...(images.length ? { images } : {}),
  };
}

/** What an order the bot opened leaves on the turn: the known fields, as text. */
function keptOrder(v: unknown): Pick<TurnDid, "order" | "orderWait" | "research" | "orderAsk"> {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  return Object.fromEntries((["order", "orderWait", "research", "orderAsk"] as const).flatMap((k) => (typeof o[k] === "string" && o[k] ? [[k, o[k]]] : [])));
}

/** The pages an answer made (the front door's own, or a bot's artifact tools), each as a button that opens it (screens/bots/parts.ts). */
function pagesOf(j: DoorReply): Array<{ label: string; url: string }> {
  const ids = [j.result?.artifacts, j.answer?.artifacts].flatMap((l) => (Array.isArray(l) ? l : []))
    .map((a) => (a && typeof a === "object" ? (a as { id?: unknown }).id : undefined))
    .filter((id): id is string => typeof id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(id));
  // The newest ones: a page changed three times in an answer is one page.
  return [...new Set(ids)].slice(-3).map((id, i, all) => ({ label: all.length > 1 ? `Open page ${i + 1}` : "Open the page", url: `${PAGE_SCHEME}${id}` }));
}

export { OWN_BY };

/** What the bot is told when a photo or a file came with no words: the file is the question. */
export function filesLine(files: readonly TurnFile[]): string {
  const pics = files.every((f) => f.kind === "image" || f.mime.startsWith("image/"));
  if (files.length === 1) return pics ? "Have a look at this photo." : `Have a look at this file: ${files[0]!.name}`;
  return pics ? `Have a look at these ${files.length} photos.` : `Have a look at these ${files.length} files.`;
}

/** The photos a follow-up means when it sends none: those on the newest of the last few turns of the person's that carried any. */
export function threadPhotos(turns: readonly ChatTurn[]): string[] {
  for (const t of [...turns.slice(-4)].reverse()) {
    if (t.role !== "me") continue;
    const ids = (t.files ?? []).filter((f) => f.mime.startsWith("image/")).map((f) => f.id);
    if (ids.length) return ids.slice(0, 4);
  }
  return [];
}

/**
 * A card kept on a turn is JSON read back when the thread is drawn (talkDoor.ts openRoutine, madeCards), so it is kept
 * whole or not at all: only the fields the card draws, and never cut mid-string (a cut one never parses, and the card was lost).
 */
export function keptRoutine(v: unknown): string {
  const token = v && typeof v === "object" ? (v as { token?: unknown }).token : undefined;
  if (typeof token !== "string" || !token) return "";
  const out = JSON.stringify({ token });
  return out.length <= 4000 ? out : "";
}

export function keptMade(v: unknown): string {
  if (!v || typeof v !== "object") return "";
  const m = v as Record<string, unknown>;
  const words = (x: unknown, n: number): string[] => Array.isArray(x) ? x.filter((w): w is string => typeof w === "string").slice(0, n).map((w) => w.slice(0, 300)) : [];
  const card = m.kind === "questions" && typeof m.token === "string" ? { kind: "questions", token: m.token, asks: words(m.asks, 2) }
    : m.kind === "made" && typeof m.slug === "string" ? { kind: "made", slug: m.slug, name: String(m.name ?? m.slug).slice(0, 80), said: words(m.said, 6) }
    : null;
  if (!card) return "";
  const out = JSON.stringify(card);
  if (out.length <= 6000) return out;
  const bare = JSON.stringify({ ...card, ...(card.kind === "questions" ? { asks: [] } : { said: [] }) });
  return bare.length <= 6000 ? bare : "";
}
