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
import { computerTask } from "../../computer/intent.js";
import { computerTasks } from "../../computer/index.js";
import { TAKEN, type Errands } from "../../errands/index.js";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { resolveUser, type AuthedUser } from "../../auth/supabase.js";
import { isBotError, type Bots } from "../../bots/index.js";
import type { BotChat, ChatTurn, TurnBy, TurnDid, TurnFile } from "../../botsBots/chat.js";
import { CHAT_KEEP, filesOf, TURN_FILES_MAX } from "../../botsBots/chat.js";
import type { PicturePort } from "../../bots/ports.js";
import { outlineOf } from "../../bots/thread.js";
import { GAP_MS } from "../../botsBots/sessions.js";
import { isNewPicture, isPictureAsk } from "../../botsBots/pictureAsk.js";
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
import type { Book } from "../../book/index.js";
import { orderDid, orderToken, readOrderToken } from "../../sites/history/token.js";
import { carriesOn, onto, readOrderAsk } from "../../sites/history/ask.js";
import { anotherCard, cardWords, planOrderWords, type OrderPlan, type OrderPlanner } from "../../sites/history/orderTool.js";
import { goLink } from "../../bots/cards.js";
import { MAIL_SLUG, meetOn } from "../../bots/builtin.js";
import { joinAsk } from "../../meet/ask.js";
import { LAST_ANSWER_CHARS, MESSAGE_MAX } from "../ask/front.js";
import { answered, makeTarget, readMake, readRef } from "../../botsBots/makeAsk.js";
import type { TalkMakes } from "../../cinema/make.js";
import { editView } from "./cinemaEdit.js";
import { PAGE_SCHEME } from "../../botsBots/needs.js";
import type { BotsAreaDeps } from "./botsArea.js";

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
   * THE PICTURE ENGINE, when there is one (the cinema bot's, cinema/service.ts picture: read the ask, pick the model, make
   * it, check it, charge it, keep it). Asked for at each message, because the server builds it after this route. Null, or
   * absent: no pictures here, and an ask for one goes through the door like any other.
   */
  pictures?: () => TalkPictures | null;
  /**
   * ORDERING FOOD, when sites are on (src/sites/history: their orders on a food site, and the planner over them). Asked for
   * at each message, because the server builds it after this route. Null, or absent: an ask to order goes through the door.
   */
  orders?: () => TalkOrders | null;
  /**
   * THE BOOK (src/book, docs/book.md), asked for at each message because the switch (BOOK) is read then. Null, or absent: no quick
   * road for money, and every such message goes through the door, where a built-in bot has the book's tools only when the book is on.
   */
  book?: () => Book | null;
  /**
   * MAKING AND CHANGING THINGS (src/cinema/make.ts, docs/talk-door.md section 3c): videos, songs, a picture brought to life, and any of
   * them changed by saying it. Asked for at each message, like the pictures. Null, or absent: such words go through the door.
   */
  makes?: () => TalkMakes | null;
  /** THE JOBS X0 DOES BY ITSELF (src/errands, docs/errands.md). Null, or absent: a message of several parts goes through the door like any other. */
  errands?: () => Errands | null;
  /** BABBL'S LESSONS AND "HOW DO YOU SAY" (src/lingo/road.ts). Null, or absent (LINGO off): such a message goes through the door like any other. */
  lingo?: () => TalkLingo | null;
}

/** Who goes into a call: Sribbu, whose slug is the mail bot's. */
const MEET_BY: TurnBy = { slug: MAIL_SLUG, name: "Sribbu", color: botLook(MAIL_SLUG).color };
const JOINING = "I'm going in now. If the call has a waiting room, let me in. The notes are written up when it ends.";
const WHICH_MEETING = "Which meeting? Send me its link and I'll go in.";

/** What Talk needs of Babbl: the answer and its card for a message that is wholly one of its two asks, else null. */
export interface TalkLingo { answer(userId: string, words: string): Promise<{ text: string; opens: Array<{ label: string; url: string }> } | null> }

/** Who answers with a lesson or a word: Babbl, as itself. */
const LINGO_BY: TurnBy = { slug: "lingo", name: "Babbl", color: botLook("lingo").color };

/**
 * What Talk needs to answer "order my usual": the orders X0 would place, best first, and the line it says over them. Null
 * when the words are no ask to order, or there is no history to order from; then the door answers, and the bot it picks holds this
 * same planner as a tool (sites/history/orderTool.ts), for every way of asking the rules here do not know.
 */
export type TalkOrders = OrderPlanner;

/** Who answers with an order: Talk itself, which is where the person asked. */
const ORDER_BY: TurnBy = { slug: TALK_SLUG, name: "Talk", color: botLook(TALK_SLUG).color };

/** Who answers from the book: Talk itself, which is where the person said it. */
const BOOK_BY: TurnBy = { slug: TALK_SLUG, name: "Talk", color: botLook(TALK_SLUG).color };

/** The person's offset in minutes, as the device sent it (clamped to the world's), or India's when it did not. */
const tzOf = (b: Record<string, unknown>): number => (typeof b.tz === "number" && Number.isFinite(b.tz) ? Math.max(-720, Math.min(840, Math.round(b.tz))) : 330);

/** What Talk needs of the picture engine: one picture from the words, with the person's attached photos as references. */
export type TalkPictures = PicturePort;

/** Who answers with a picture: the cinema bot, as itself. */
const PICTURE_BY: TurnBy = { slug: "cinema", name: "Kutt", color: botLook("cinema").color };
/** Talk's own answer for a task handed to the computer (src/computer). */
/** Talk itself, for a job it took on (src/errands) and for what goes to the computer. */
const OWN_BY: TurnBy = { slug: TALK_SLUG, name: "Talk", color: botLook(TALK_SLUG).color };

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
  if (t?.did?.order) { const said = cardWords(readOrderToken(t.did.order)); return said ? ` (cards under it: ${said})` : ""; }
  // A run that waits for their area has nothing under it: its words are the question.
  return t?.did?.research && !t.text.includes("?") ? " (a card under it fills in with what the site shows)" : "";
}

/** How many exchanges go to the door and the bot whole; the ones before them go as an outline (bots/thread.ts). */
export const RECENT_EXCHANGES = 3;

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
      const turns = showing ? await s.chat.ofSession(s.user.id, showing, limit) : await s.chat.recent(s.user.id, TALK_SLUG, limit);
      const sessions = list.map((x) => ({ id: x.id, title: x.title, startedAt: x.startedAt, touchedAt: x.touchedAt }));
      // `start`: these go back to the chat's very first turn, so there is nothing earlier to scroll back to.
      const start = turns.length < limit;
      // `in` is always null: Xobe's is the only chat here (kept in the reply for builds that read it).
      const jobs = turns.slice(-TURNS).flatMap((t) => (t.did?.errand ? [t.did.errand] : [])).slice(-8);
      const errands = jobs.length ? await parts.errands?.()?.views(s.user.id, jobs) : undefined;
      const refs = turns.flatMap((t) => (t.did?.make ? [t.did.make] : []));
      const seen = refs.length ? await parts.makes?.()?.views(s.user.id, refs).catch(() => undefined) : undefined;
      const makes = seen ? Object.fromEntries(Object.entries(seen).map(([ref, v]) => [ref, v.kind === "edit" ? { ...v, edit: editView(v.edit) } : v])) : undefined;
      return reply.send({ ...(errands ? { errands } : {}), ...(makes ? { makes } : {}), turns, start, session: showing || null, sessions, people, commands: TALK_COMMANDS, in: null });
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
      const before = sinceGap(all, parts.sessions.clock()).slice(-6);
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

      // ASKED ON THE PHONE, DONE ON THE COMPUTER ("open Spotify on my laptop", "laptop pe report bhej do"): handed to the person's
      // computer (src/computer), read off the words alone, with no model. On now, its card there starts it in a few seconds unless
      // they stop it; off, it waits, and the computer asks first the next time it is on. The phone is told how it went (a push).
      const pcGoal = !files.length && !asker && !read.forName && b.device !== "desktop" ? computerTask(read.message || said, [...before].reverse().find((t) => t.role === "me")?.text) : null;
      if (pcGoal) {
        const made = await computerTasks().create(s.user.id, pcGoal, "phone");
        const text = "full" in made
          ? "Your computer already has twenty things waiting from you. Let it catch up first."
          : made.online
            ? `On it. Your computer's on, so I'm starting “${pcGoal}” there now. You've got a few seconds to stop me on the screen.`
            : `Your computer's off. The moment it's on I'll ask you there, then I'll do “${pcGoal}”. I'll tell you here when it's done.`;
        const turns = await s.chat.keepDoor(s.user.id, TALK_SLUG, { said, text, by: OWN_BY, ...(session ? { session } : {}) });
        return reply.send(answer({ turns, shell: { bot: OWN_BY, text }, ...(turns[0]?.session ? { session: turns[0].session } : {}) }));
      }

      // A CALL TO GO INTO ("join this <link>", "take notes of my meeting"): Sribbu goes in, as from its page (meet/ask.ts, POST /v1/meet/now).
      // Without a link it is the meeting on their calendar now, else the link is asked for, and the next message with it is the answer.
      const call = meetOn() && !files.length && !asker && !read.forName && !read.command && (read.by === "any" || read.bot === MAIL_SLUG)
        ? joinAsk(read.message || said, { asked: [...before].reverse().find((t) => t.role === "bot")?.text === WHICH_MEETING }) : null;
      if (call) {
        const r = await app.inject({ method: "POST", url: "/v1/meet/now", payload: call.url ? { url: call.url } : {}, headers });
        let got: { meeting?: { id?: unknown }; code?: unknown; message?: unknown } = {};
        try { got = JSON.parse(r.body) as typeof got; } catch { /* said as a failure below */ }
        const id = typeof got.meeting?.id === "string" ? got.meeting.id : "";
        // Its refusals are written for a person (a consent, a plan's limit): said as the answer. A failure of ours is one like any other.
        const text = id ? JOINING : got.code === "meet_which" ? WHICH_MEETING : r.statusCode < 500 && typeof got.message === "string" ? got.message : "";
        if (!text) return reply.code(502).send({ code: "ask_failed", message: "Couldn't join that just now. Try again." });
        const turns = await s.chat.keepDoor(s.user.id, TALK_SLUG, {
          said, text, by: MEET_BY, ...(id ? { opens: [goLink("meeting", "Open this meeting", { ref: id, line: "Leave it, or read the notes so far" })] } : {}), ...(session ? { session } : {}),
        });
        return reply.send(answer({ turns, shell: { bot: MEET_BY, text }, ...(turns[0]?.session ? { session: turns[0].session } : {}) }));
      }

      // A JOB OF SEVERAL PARTS ("find a dentist near me, book Friday and add it to my calendar"): planned, done in the background, and
      // told about once (src/errands). Kept before "On it" is said; anything it does not take is answered below as it always was.
      const errands = !files.length && !asker && !read.forName && !read.command && read.by === "any" ? parts.errands?.() ?? null : null;
      const job = errands ? await errands.take(s.user.id, {
        said: read.message || said, tz: tzOf(b), before: before.filter((t) => t.role === "me" && t.text.trim()).map((t) => t.text),
      }) : null;
      if (errands && job) {
        const turns = await s.chat.keepDoor(s.user.id, TALK_SLUG, { said, text: TAKEN, by: OWN_BY, did: { errand: job.id }, ...(session ? { session } : {}) });
        errands.start(job);
        return reply.send(answer({ turns, shell: { bot: OWN_BY, text: TAKEN }, ...(turns[0]?.session ? { session: turns[0].session } : {}) }));
      }

      // SOMETHING TO MAKE OR CHANGE: a video, a song, a picture brought to life, or "make it warmer" about the thing just made or sent.
      // Read off the words alone (botsBots/makeAsk.ts) and started at once, with nothing to fill in; the thread draws it as it goes.
      const makes = parts.makes?.() ?? null;
      const target = makes && !asker && !read.forName && (read.by === "any" || read.by === PICTURE_BY.slug) ? makeTarget(files, before) : null;
      // The one question a video or a song may have asked (its shape, what it is about), answered by a tap, typed or said.
      const last = before.at(-1);
      const asked = makes && !files.length && !asker && !read.forName && last?.role === "bot" ? readRef(last.did?.make) : null;
      const ask = (asked && "ask" in asked ? answered(asked, read.message || said) : null)
        ?? (makes && !asker && !read.forName && (read.by === "any" || read.by === PICTURE_BY.slug) ? readMake(read.message || said, target) : null);
      const several = files.filter((f) => f.mime.startsWith("image/")).length > 1 && !files.some((f) => /^(?:video|audio)\//.test(f.mime));
      // A new picture is the picture engine's, below, and so is one made out of several photos.
      if (makes && ask && makes.can(ask.do === "film" ? "film" : "edit") && !(ask.do === "change" && (several || isNewPicture(read.message || said)))) {
        let text: string, did: TurnDid | undefined;
        try {
          const made = await makes.make(s.user.id, ask, target, files.map((f) => f.id).filter((id) => id !== target?.id));
          text = made.say;
          did = { make: made.ref };
        } catch (err) {
          // Its refusals are written for a person: said as the answer. Anything else is a failure like any other.
          const e = err as { status?: number; message?: string } | null;
          if (!e || typeof e.status !== "number" || e.status >= 500 || !e.message) return fail(req, reply, err);
          text = e.message;
        }
        const turns = await s.chat.keepDoor(s.user.id, TALK_SLUG, { said, text, by: PICTURE_BY, ...(did ? { did } : {}), ...(session ? { session } : {}), ...(files.length ? { files } : {}) });
        return reply.send(answer({ turns, shell: { bot: PICTURE_BY, text }, ...(turns[0]?.session ? { session: turns[0].session } : {}) }));
      }

      // A PICTURE, ASKED FOR: made by the picture engine and kept as the cinema bot's answer, with the picture on its turn.
      // Read off the words alone (botsBots/pictureAsk.ts, no model), and narrowly, because a picture costs money.
      const engine = parts.pictures?.() ?? null;
      // A follow-up about the photo they just sent ("turn it into a cartoon") sends no photo of its own: the thread's last one is meant.
      const sentPhotos = files.filter((f) => f.mime.startsWith("image/")).map((f) => f.id);
      const photoIds = sentPhotos.length ? sentPhotos : threadPhotos(before);
      // Only when nobody else was named (or the cinema bot was): "@mail fix this" is the mail bot's, never a picture.
      const pictureMine = read.by === "any" || read.bot === PICTURE_BY.slug;
      if (engine && !asker && pictureMine && isPictureAsk(read.message || said, { photos: photoIds.length, earlier: !sentPhotos.length })) {
        let text: string, images: Array<{ id: string; type: string }> = [];
        try {
          const made = await engine.make(s.user.id, { words: read.message || said, photoIds });
          images = [{ id: made.id, type: made.type }];
          text = ["Here it is.", made.note, makes?.can("edit") ? "Tell me what to change." : ""].filter(Boolean).join(" ");
        } catch (err) {
          // Its own refusals are written for a person (no AI permission yet, today's pictures used up): said as the answer,
          // so the thread says why there is no picture. Anything else is a failure like any other.
          const e = err as { status?: number; message?: string } | null;
          if (!e || typeof e.status !== "number" || e.status >= 500 || !e.message) return fail(req, reply, err);
          text = e.message;
        }
        const turns = await s.chat.keepDoor(s.user.id, TALK_SLUG, {
          said, text, by: PICTURE_BY, images,
          ...(read.forName ? { forName: read.forName } : {}),
          ...(session ? { session } : {}),
          ...(files.length ? { files } : {}),
        });
        return reply.send(answer({ turns, shell: { bot: PICTURE_BY, text }, ...(turns[0]?.session ? { session: turns[0].session } : {}) }));
      }

      // MONEY BETWEEN THEM AND SOMEONE, said plainly ("Rahul owes me 500", "how much does Rahul owe me"): kept or answered by the book's
      // rules (book/quick.ts), read off the words alone. No model, nothing spent. Anything the rules are not sure of is not taken
      // here: it goes through the door below, where the bot has the book's own tools.
      const book = parts.book?.() ?? null;
      // Not with "@": words meant for someone else are the bot's to read, not a line for the book.
      if (book && !files.length && !asker && !read.forName) {
        const q = await book.quick(s.user.id, read.message || said, { now: Date.now(), tz: tzOf(b) }).catch(() => null);
        if (q) {
          const turns = await s.chat.keepDoor(s.user.id, TALK_SLUG, {
            said, text: q.text, by: BOOK_BY,
            ...(session ? { session } : {}),
          });
          return reply.send({ turns, shell: { bot: BOOK_BY, text: q.text }, ...(turns[0]?.session ? { session: turns[0].session } : {}) });
        }
      }

      // A LESSON, OR HOW SOMETHING IS SAID ("teach me Spanish", "my next lesson", "how do you say thank you in Tamil"): Babbl's own flow,
      // as its card (lingo/road.ts). Only when that is the whole of the message; a talk about a language goes to Babbl through the door.
      const lingo = !files.length && !asker && !read.forName && !read.command && (read.by === "any" || read.bot === LINGO_BY.slug) ? parts.lingo?.() ?? null : null;
      const taught = lingo ? await lingo.answer(s.user.id, read.message || said).catch(() => null) : null;
      if (taught) {
        const turns = await s.chat.keepDoor(s.user.id, TALK_SLUG, { said, text: taught.text, by: LINGO_BY, opens: taught.opens, ...(session ? { session } : {}) });
        return reply.send(answer({ turns, shell: { bot: LINGO_BY, text: taught.text }, ...(turns[0]?.session ? { session: turns[0].session } : {}) }));
      }

      // AN ORDER, ASKED FOR: what they usually have, from their own orders on a food site, as a card to tap (src/sites/history).
      // Read off the words alone (no model) and answered with no model either; nothing is spent, and the card only opens the
      // site with the cart filled — they still check it and pay there. With no history to go on, the door answers as before.
      const orders = parts.orders?.() ?? null;
      // What the newest answer's look at a site came to is on their screen, and not in the thread: read back, so it can be spoken of.
      const lastRun = before.at(-1)?.role === "bot" ? before.at(-1)!.did?.research : undefined;
      const found = lastRun && orders?.shown ? await orders.shown(s.user.id, lastRun).catch(() => null) : null;
      const recent = exchanges(found?.options.length ? [...before.slice(0, -1), { ...before.at(-1)!, did: { ...before.at(-1)!.did, order: orderToken(found.options) } }] : before);
      const earlier = earlierLines(all, recent.length);
      // A tapped choice is the answer to a bot's question and goes back to it, unless the label tapped is itself an order
      // ("Order ghee podi idli"): then it is read as an order like typed words, and only that (no short follow-up for a tap).
      const tappedOrder = !!asker && asker === TALK_SLUG && readOrderAsk(read.message || said) != null;
      if (orders && !files.length && (!asker || tappedOrder)) {
        const tz = tzOf(b);
        // Only a phone can read the site's own search for a thing they name: the same reading of the client the door gets.
        const phone = b.device !== "desktop";
        const around = { tz, phone, now: parts.sessions.clock(), sites: deps.bots?.ports?.sites?.() ?? null };
        const typed = await planOrderWords(orders, s.user.id, read.message || said, around).catch(() => null);
        // `ask` is kept only when the words planned are not the person's own message: those are in the thread already.
        let plan: (OrderPlan & { ask?: string }) | null = typed ? { ...typed, ask: undefined } : null;
        // A SHORT ANSWER TO AN ORDER ("you choose", "veg", "something light", or the area a research run asked for): read
        // with the order it answers, so the thread carries on instead of starting over. Only right after a turn that drew an order,
        // whichever way it was opened. "Something else" on its own is another card without what was on it (anotherCard); said with more
        // ("something else, not so heavy") it goes to the bot, which is told what was on the card.
        if (!plan && !asker && read.by === "any" && ANOTHER.test(said)) {
          const at = before.map((t) => t.role).lastIndexOf("bot"), lastBot = before[at];
          const asked = before.slice(0, Math.max(at, 0)).reverse().find((t) => t.role === "me");
          const base = lastBot?.did?.orderAsk ?? asked?.text.slice(0, 300) ?? "";
          const shown = lastBot?.did?.order ? readOrderToken(lastBot.did.order) : at === before.length - 1 ? found?.options ?? [] : [];
          if (shown.length && base) plan = await anotherCard(orders, s.user.id, said, base, shown, { ...around, ...(found ? { looked: found.want } : {}) }).catch(() => null);
        }
        if (!plan && !asker && read.by === "any" && said.split(/\s+/).length <= 6 && orderReply(said) && !ANOTHER.test(said)) {
          const lastBot = [...before].reverse().find((t) => t.role === "bot");
          const lastMe = [...before].reverse().find((t) => t.role === "me");
          const researched = lastBot?.did?.research;
          if (researched && orders.answer) {
            const got = await orders.answer(s.user.id, researched, said).catch(() => null);
            if (got) plan = { options: [], line: got.line, research: got.research };
          }
          // Only a reply the rules are sure is about that order: "cancel", "ok" and "near me" are the bot's to read (ask.ts carriesOn).
          const base = lastBot?.did?.orderAsk ?? lastMe?.text.slice(0, 300) ?? "";
          if (!plan && lastBot && (lastBot.did?.order || lastBot.did?.orderWait || researched) && base && carriesOn(base, said, !!researched)) {
            plan = await planOrderWords(orders, s.user.id, onto(base, said), around).catch(() => null);
          }
        }
        if (plan) {
          const did: TurnDid = orderDid({ options: plan.options, ...(plan.wait ? { wait: plan.wait } : {}), ...(plan.research ? { research: plan.research } : {}), ...(plan.ask ? { ask: plan.ask } : {}) });
          const turns = await s.chat.keepDoor(s.user.id, TALK_SLUG, {
            said, text: plan.line, by: ORDER_BY, did,
            ...(read.forName ? { forName: read.forName } : {}),
            ...(session ? { session } : {}),
          });
          return reply.send(answer({ turns, shell: { bot: ORDER_BY, text: plan.line }, ...(turns[0]?.session ? { session: turns[0].session } : {}) }));
        }
      }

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
      const turns = await s.chat.keepDoor(s.user.id, TALK_SLUG, {
        // The person's own words as they typed them — never the line "@" added, which is for the bot and not for the thread.
        said, ...theirs,
        ...(read.forName ? { forName: read.forName } : {}),
        ...(session ? { session } : {}),
        ...(files.length ? { files } : {}),
      });
      return reply.send(answer({ turns, shell: j.shell ?? {}, ...(turns[0]?.session ? { session: turns[0].session } : {}) }, theirs.text));
    } catch (err) { return fail(req, reply, err); }
  });
}

/** What the shell's door answers, as much of it as Talk reads (routes/bots/botsShell.ts). */
interface DoorReply {
  result?: { text?: string; artifacts?: unknown } | undefined;
  decision?: { connect?: unknown; intent?: unknown } | undefined;
  answer?: { show?: unknown; opens?: Array<{ label?: unknown; url?: unknown }>; approvals?: unknown[]; images?: unknown; artifacts?: unknown; order?: unknown; make?: unknown } | undefined;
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

/**
 * Whether a short message right after Talk's order turn answers it ("veg", "you choose", "something cheaper", "Indiranagar")
 * rather than starting something else ("remind me at 6", "what's the weather", "thanks"). Something else goes to Xobe like any
 * other message: glued onto the order it would have come back as a second order card.
 */
const OTHER_ASK = /^(?:tell|send|write|remind|call|play|set|open|text|message|mail|email|book|plan|create|draft|translate|schedule|summari[sz]e|explain|thanks?|thank you|ty|ok(?:ay)?\s+thanks|hi|hello|hey|bye|good\s+(?:morning|night|evening))\b|\b(?:weather|news|score|meeting|calendar|inbox|reminder)\b/i;
/** A reply that wants something not on the card: only a bot that is told what was on it can give that. */
const ANOTHER = /\b(?:else|others?|another|different|instead|more\s+(?:options?|places?|choices?|ideas?))\b|\b(?:aur|dusr[aei]|doosr[aei])\b/i;
const QUESTION_START = /^(?:what|who|why|how|when|where|is|are|can|could|should|will|do|does)\b/i;
const ORDER_CUE = /\b(?:cheap|cheaper|price|cost|deliver|delivery|veg|non-?veg|spicy|light|option|options|else|other|order|eat|food|dish|meal|portion|rating|near|nearby|fast|quick)\w*\b/i;
export function orderReply(said: string): boolean {
  const w = said.trim();
  if (!w || OTHER_ASK.test(w)) return false;
  return !QUESTION_START.test(w) || ORDER_CUE.test(w);
}
