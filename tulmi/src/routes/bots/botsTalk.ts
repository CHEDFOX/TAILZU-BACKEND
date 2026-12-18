/**
 * Bots app · TALK: the one screen, and its one thread (docs/talk-door.md; the screen is experience/bots/screens/bots/talkDoor.ts).
 *
 *   GET    /v1/botsapp/talk?limit=&in= -> { turns, session, people, commands, in }    the chat oldest first, and what "/" and "@" offer
 *   POST   /v1/botsapp/talk { message, in?, bot?, to?, session?, streamId?, attachments?, tz?, clientId?, typedAt?, mode? }
 *                                      -> { turns, shell }                            one message, done, and kept on the chat
 *                                         mode "voice" (the talking screen) adds { spoken, shown, more } (botsBots/talkSpoken.ts)
 *   DELETE /v1/botsapp/talk            -> { ok, cleared }                             start it over (the person's own to do)
 *
 * ONE CHAT EACH, THROUGHOUT. Talk is Xobe's chat, and with `in` it is one bot's own chat instead (the switcher at the top
 * of the screen: experience/bots/screens/shell/modeHead.ts). Either way it is the WHOLE chat, every session of it, oldest
 * first: nobody starts a new one. A session still begins and ends (botsBots/sessions.ts), and the screen draws a line where
 * one does — that is all a session is to the person now. With `in`, a message is that bot's own (POST .../bots/chat/:slug:
 * its history, its tools, its own "/" commands) unless "/" names another bot, which then answers in this bot's chat.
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
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { resolveUser, type AuthedUser } from "../../auth/supabase.js";
import { isBotError, type Bots } from "../../bots/index.js";
import type { BotChat, ChatTurn, TurnBy, TurnDid, TurnFile } from "../../botsBots/chat.js";
import { CHAT_KEEP, filesOf, TURN_FILES_MAX } from "../../botsBots/chat.js";
import type { PicturePort } from "../../bots/ports.js";
import { outlineOf } from "../../bots/thread.js";
import { isPictureAsk } from "../../botsBots/pictureAsk.js";
import type { Sessions } from "../../botsBots/sessions.js";
import { readTalk, slashBots, talkName, TALK_COMMANDS } from "../../botsBots/talkWords.js";
import { moreOf, shownOf, spokenOf } from "../../botsBots/talkSpoken.js";
import { talkLive } from "../../botsBots/talkLive.js";
import { TALK_ASK_HEADER } from "../../botsBots/talkLiveWords.js";
import { answersChoice } from "../../show/answer.js";
import { upiOf } from "../../shell/parse.js";
import { spacesOn } from "../../botsBots/spacesSwitch.js";
import type { Threads } from "../../botsBots/threads.js";
import { botLook } from "../../experience/bots/palette.js";
import type { Book } from "../../book/index.js";
import type { OrderOption } from "../../sites/history/types.js";
import { orderToken } from "../../sites/history/token.js";
import { changeOf, followUpWords, readOrderAsk } from "../../sites/history/ask.js";
import type { BotsAreaDeps } from "./botsArea.js";

/**
 * THE SLUG TALK'S THREAD IS KEPT UNDER: the built-in generalist's (bots/builtin.ts "talk"). Every turn of Talk goes in
 * here whoever answered, which is the whole point — one conversation, not one per bot. The specialist bots keep their own
 * threads for their own pages, untouched.
 */
export const TALK_SLUG = "talk";

/** The most turns one read of the thread hands back (the chat's own limit; botsBots/chat.ts CHAT_KEEP caps it again). */
const TURNS = 40;
const MESSAGE_MAX = 2000;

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
}

/**
 * What Talk needs to answer "order my usual": the orders X0 would place, best first, and the line it says over them. Null
 * when the words are no ask to order, or there is no history to order from; then the door answers, as before.
 */
export interface TalkOrders {
  /**
   * `wait`: no orders read on that site yet; the thread reads them on the phone and draws the picks then. `research`: a thing
   * they named is being looked into on the site (src/sites/research); the thread draws that run under the words. `phone`:
   * the message came from a phone, the only client that can read a site's search for it.
   */
  plan(userId: string, words: string, tz: number, o?: { phone?: boolean }): Promise<{ options: OrderOption[]; line: string; wait?: { site: string; words: string }; research?: string } | null>;
  /** The reply to a research run's own question ("which area?"), or null when these words do not answer it. */
  answer?(userId: string, researchId: string, said: string): Promise<{ line: string; research: string } | null>;
}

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

/** How much of a turn the door is told: enough to know what was asked and answered, never the whole of a long answer. */
const TOLD_CHARS = 500;
const BOT_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * THE THREAD'S LAST EXCHANGES, AS THE DOOR IS TOLD THEM (docs/talk-door.md section 6c): what they said, WHICH BOT answered
 * and what it said, cut short. The picker's own rule is "a follow-up goes where the last ask went", and it could not
 * keep it: it was told the person's words and never who had answered them. And the bot that answers reads these as
 * the conversation so far, so "and Saturday?" has its subject even when another bot spoke last.
 */
export function exchanges(before: readonly ChatTurn[]): Array<{ said: string; by?: string; answer?: string }> {
  return everyExchange(before).slice(-RECENT_EXCHANGES);
}

/** How many exchanges go to the door and the bot whole; the ones before them go as an outline (bots/thread.ts). */
export const RECENT_EXCHANGES = 3;

/** Every exchange of the turns given, oldest first: what they said, who answered, and the answer cut short. */
export function everyExchange(before: readonly ChatTurn[]): Array<{ said: string; by?: string; answer?: string }> {
  const out: Array<{ said: string; by?: string; answer?: string }> = [];
  before.forEach((me, i) => {
    if (me.role !== "me" || !me.text.trim()) return;
    const next = before[i + 1];
    const bot = next?.role === "bot" ? next : undefined;
    const by = bot?.by?.slug && BOT_SLUG.test(bot.by.slug) && bot.by.slug.length <= 40 ? bot.by.slug : "";
    const answer = bot?.text.replace(/\s+/g, " ").trim().slice(0, TOLD_CHARS) ?? "";
    out.push({ said: me.text.slice(0, TOLD_CHARS), ...(by ? { by } : {}), ...(answer ? { answer } : {}) });
  });
  return out;
}

/** The thread before its last few exchanges, one short numbered line each: what the answering bot is shown of a long talk. */
export function earlierLines(all: readonly ChatTurn[]): string[] {
  return outlineOf(everyExchange(all).slice(0, -RECENT_EXCHANGES));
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
   * THE BOT TALK IS ON (`in`, the switcher's choice): one of the person's own, as "/" offers them. Anything else — nothing,
   * Talk itself, Xode, a slug that is not theirs — is no bot, and Talk is Xobe's.
   */
  const inOf = async (bots: Bots, userId: string, raw: unknown): Promise<{ slug: string; name: string } | null> => {
    const slug = typeof raw === "string" ? raw.trim().toLowerCase() : "";
    if (!slug || slug === TALK_SLUG) return null;
    return (await slashList(bots, userId)).find((b) => b.slug === slug) ?? null;
  };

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
      const q = req.query as { limit?: unknown; session?: unknown; in?: unknown } | undefined;
      const want = Number(q?.limit ?? TURNS);
      const limit = Number.isFinite(want) ? Math.max(1, Math.min(Math.round(want), TURNS)) : TURNS;
      // THE WHOLE CHAT, every session of it (chat.recent): one chat each, throughout. The screen draws a line where a session
      // begins (experience/bots/screens/bots/parts.ts threadBreak), which is all a session is to the person now.
      //
      // `session` reads one session alone, for a link to it from search; an id that is not this person's simply has no turns
      // (ofSession matches on user_id as well), so nothing of anyone else's can be read by naming it.
      const asked = typeof q?.session === "string" && q.session ? q.session : "";
      const [chosen, people] = await Promise.all([inOf(s.bots, s.user.id, q?.in), peopleList(s.user.id)]);
      const turns = asked ? await s.chat.ofSession(s.user.id, asked, limit) : await s.chat.recent(s.user.id, chosen?.slug ?? TALK_SLUG, limit);
      return reply.send({ turns, session: asked || null, people, commands: TALK_COMMANDS, in: chosen });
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
      try { talkLive().told(s.user.id, chosen?.slug ?? "", said, spokenOf(words)); } catch { /* the chat's answer is never held up by the voice */ }
    };

    // THE BOT TALK IS ON (`in`, the switcher's choice), checked against the person's own bots. One that is not theirs (any
    // more) is refused, rather than the message landing in Xobe's chat when they were talking to a bot.
    const inSlug = typeof b.in === "string" ? b.in.trim().toLowerCase() : "";
    const chosen = inSlug && inSlug !== TALK_SLUG ? await inOf(s.bots, s.user.id, inSlug).catch(() => null) : null;
    if (inSlug && inSlug !== TALK_SLUG && !chosen) return reply.code(404).send({ code: "not_found", message: "That bot isn't one of yours." });
    // Where the turns are kept: the chosen bot's own chat, else Xobe's.
    const thread = chosen?.slug ?? TALK_SLUG;

    /**
     * INTO THE CHOSEN BOT'S OWN CHAT: the route its own page sends to (routes/bots/botsBots.ts POST .../chat/:slug), so the
     * answer is exactly the one that page would give — its history, its tools, its budget, its own "/" commands, its words
     * as they are written. Its refusal goes back as it is, and its answer back in Talk's shape.
     */
    const own = async (bot: { slug: string; name: string }, payload: Record<string, unknown>): Promise<FastifyReply> => {
      const r = await app.inject({
        method: "POST", url: `/v1/botsapp/bots/chat/${encodeURIComponent(bot.slug)}`,
        payload: { ...payload, ...(session ? { session } : {}), ...(streamId ? { streamId } : {}) }, headers,
      });
      let j: { text?: unknown; turns?: unknown };
      try { j = JSON.parse(r.body) as typeof j; } catch { return reply.code(r.statusCode >= 400 ? r.statusCode : 502).send({ code: "ask_failed", message: "Couldn't answer that" }); }
      if (r.statusCode < 200 || r.statusCode >= 300) return reply.code(r.statusCode).send(j);
      const turns = Array.isArray(j.turns) ? (j.turns as ChatTurn[]) : [];
      const by = { slug: bot.slug, name: bot.name, color: botLook(bot.slug).color };
      // `mode` is not passed on: the bot's own chat route takes none (its answer is shaped for a chat). For the talking screen the
      // words the voice says are made plain here all the same (`answer`).
      return reply.send(answer({ turns, shell: { bot: by, text: String(j.text ?? "") }, ...(turns[0]?.session ? { session: turns[0].session } : {}) }));
    };

    // A drawing answered on a chosen bot's turn is that bot's to read: its own chat turns the picks into words.
    if (chosen && b.picks && typeof b.picks === "object") {
      try { return await own(chosen, { picks: b.picks }); } catch (err) { return fail(req, reply, err); }
    }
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
      const all = await (session ? s.chat.ofSession(s.user.id, session, CHAT_KEEP) : s.chat.recent(s.user.id, thread, CHAT_KEEP)).catch(() => [] as ChatTurn[]);
      const before = all.slice(-6);
      // AN ANSWER TO A BOT'S OWN QUESTION GOES BACK TO THAT BOT, unless they named another with "/" or the chip.
      const asker = read.by === "any" && !read.command ? askedBy(before, said, picksTurn, mine) : "";

      // "/new", from habit: every chat is one now, so it starts nothing — and, being Talk's own, it is never asked of a model.
      if (read.command === "new") return reply.send({ turns: [], session: null });
      // With no words of their own (or only "/plan"), the bot is told what came, so the file is the question.
      const message = read.message || (files.length ? filesLine(files) : "");
      if (!message) return reply.code(400).send({ code: "bad_request", message: "message is what the person said." });

      // A BOT CHOSEN, AND NO OTHER NAMED: its own chat answers. "@" rides along as it does in Xobe (the bot is told who it is
      // for, and the person's turn says so); "/" naming ANOTHER bot goes through the door below and answers in this chat.
      if (chosen && (read.bot === "any" || read.bot === chosen.slug)) {
        return await own(chosen, {
          message, shown: said, ...(read.forName ? { forName: read.forName } : {}), ...(sent.length ? { attachments: sent } : {}),
        });
      }

      // A PICTURE, ASKED FOR: made by the picture engine and kept as the cinema bot's answer, with the picture on its turn.
      // Read off the words alone (botsBots/pictureAsk.ts, no model), and narrowly, because a picture costs money.
      const engine = parts.pictures?.() ?? null;
      // A follow-up about the photo they just sent ("turn it into a cartoon") sends no photo of its own: the thread's last one is meant.
      const sentPhotos = files.filter((f) => f.mime.startsWith("image/")).map((f) => f.id);
      const photoIds = sentPhotos.length ? sentPhotos : threadPhotos(before);
      // Xobe's own: with a bot chosen, that bot (or the one "/" named) answers as it would on its own page.
      if (!chosen && engine && !asker && isPictureAsk(read.message || said, { photos: photoIds.length })) {
        let text: string, images: Array<{ id: string; type: string }> = [];
        try {
          const made = await engine.make(s.user.id, { words: read.message || said, photoIds });
          images = [{ id: made.id, type: made.type }];
          text = made.note ? `Here it is. ${made.note}` : "Here it is.";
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
      if (!chosen && book && !files.length && !asker && !read.forName) {
        const q = await book.quick(s.user.id, read.message || said, { now: Date.now(), tz: tzOf(b) }).catch(() => null);
        if (q) {
          const turns = await s.chat.keepDoor(s.user.id, TALK_SLUG, {
            said, text: q.text, by: BOOK_BY,
            ...(session ? { session } : {}),
          });
          return reply.send({ turns, shell: { bot: BOOK_BY, text: q.text }, ...(turns[0]?.session ? { session: turns[0].session } : {}) });
        }
      }

      // AN ORDER, ASKED FOR: what they usually have, from their own orders on a food site, as a card to tap (src/sites/history).
      // Read off the words alone (no model) and answered with no model either; nothing is spent, and the card only opens the
      // site with the cart filled — they still check it and pay there. With no history to go on, the door answers as before.
      const recent = exchanges(before);
      const earlier = earlierLines(all);
      const orders = parts.orders?.() ?? null;
      // A tapped choice is the answer to a bot's question and goes back to it, unless the label tapped is itself an order
      // ("Order ghee podi idli"): then it is read as an order like typed words, and only that (no short follow-up for a tap).
      const tappedOrder = !!asker && asker === TALK_SLUG && readOrderAsk(read.message || said) != null;
      if (!chosen && orders && !files.length && (!asker || tappedOrder)) {
        const tz = tzOf(b);
        // Only a phone can read the site's own search for a thing they name: the same reading of the client the door gets.
        const phone = b.device !== "desktop";
        let plan: Awaited<ReturnType<TalkOrders["plan"]>> = null;
        // RIGHT AFTER TALK'S OWN ORDER TURN, what is said is read with that order (ask.ts followUpWords): the area a research
        // run asked for; a change of mind ("but I want paneer tikka", "no, pizza instead") as a new ask on the same site and
        // for the same meal; a narrowing ("veg", "under 300", "you choose") with the order it narrows. A change of mind that
        // names nothing ("but I want this") is no order: the bot answers it, with the thread in front of it.
        const lastBot = [...before].reverse().find((t) => t.role === "bot");
        const lastMe = [...before].reverse().find((t) => t.role === "me");
        const researched = lastBot?.did?.research;
        const afterOrder = !asker && !!lastBot && !!(lastBot.did?.order || lastBot.did?.orderWait || researched) && !!lastMe?.text;
        let notAnOrder = false;
        if (afterOrder) {
          if (researched && orders.answer && said.split(/\s+/).length <= 6) {
            const got = await orders.answer(s.user.id, researched, said).catch(() => null);
            if (got) plan = { options: [], line: got.line, research: got.research };
          }
          if (!plan) {
            const words = followUpWords(lastMe!.text, said);
            if (words) plan = await orders.plan(s.user.id, words, tz, { phone }).catch(() => null);
            else notAnOrder = !!changeOf(said);
          }
        }
        if (!plan && !notAnOrder) plan = await orders.plan(s.user.id, read.message || said, tz, { phone }).catch(() => null);
        if (plan) {
          const did: TurnDid = plan.research ? { research: plan.research }
            : plan.wait ? { orderWait: `${plan.wait.site}|${plan.wait.words.replace(/[|\n]+/g, " ").slice(0, 300)}` } : { order: orderToken(plan.options) };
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

      const shell = j.shell ?? {};
      const by: TurnBy | null = shell.bot && typeof shell.bot.slug === "string"
        ? { slug: shell.bot.slug, name: String(shell.bot.name ?? shell.bot.slug), color: String(shell.bot.color ?? botLook(shell.bot.slug).color) }
        : null;
      const did: TurnDid = {
        ...(typeof shell.job === "string" && shell.job ? { job: shell.job } : {}),
        ...(typeof shell.upi === "string" && shell.upi ? { upi: shell.upi } : {}),
        ...(typeof shell.finds === "string" && shell.finds ? { finds: shell.finds } : {}),
        ...(typeof shell.needs === "number" && shell.needs > 0 ? { needs: shell.needs } : {}),
        // A routine is a card to save and not an answer: its sealed draft rides on the turn, so the card is still there
        // when the thread is drawn again (src/routines; the door makes it with no model call).
        ...(shell.routine ? { routine: JSON.stringify(shell.routine).slice(0, 4000) } : {}),
        // A bot made from Talk: its card (questions to tap, or the bot opened), kept on the turn so it is drawn again.
        ...(shell.made && typeof shell.made === "object" ? { made: JSON.stringify(shell.made).slice(0, 6000) } : {}),
      };
      // WHAT THE ANSWER LEFT TO DO IN PLACE, as a bot's own chat keeps it: the changes waiting for a yes (their buttons are
      // drawn under the words, not a tab away) and the links to finish in another app. A payment link is the pay card's.
      const opens = (Array.isArray(j.answer?.opens) ? j.answer.opens : []).filter((o) => !!o && typeof o.url === "string" && !upiOf(o.url));
      // The pictures the bot made with its make_picture tool (bots/tools.ts): kept on the turn like the quick road's.
      const images = (Array.isArray(j.answer?.images) ? j.answer.images : [])
        .filter((i): i is { id: string; type: string } => !!i && typeof i === "object" && typeof (i as { id?: unknown }).id === "string" && typeof (i as { type?: unknown }).type === "string")
        .slice(0, 4).map((i) => ({ id: i.id, type: i.type }));
      const text = String(shell.text ?? j.result?.text ?? "");
      const turns = await s.chat.keepDoor(s.user.id, thread, {
        // The person's own words as they typed them — never the line "@" added, which is for the bot and not for the thread.
        said, text, by, did,
        ...(opens.length ? { opens } : {}),
        ...(Array.isArray(j.answer?.approvals) && j.answer.approvals.length ? { approvals: j.answer.approvals } : {}),
        ...(j.answer?.show ? { show: j.answer.show } : {}),
        ...(images.length ? { images } : {}),
        ...(read.forName ? { forName: read.forName } : {}),
        ...(session ? { session } : {}),
        ...(files.length ? { files } : {}),
      });
      return reply.send(answer({ turns, shell, ...(turns[0]?.session ? { session: turns[0].session } : {}) }, text));
    } catch (err) { return fail(req, reply, err); }
  });
}

/** What the shell's door answers, as much of it as Talk reads (routes/bots/botsShell.ts). */
interface DoorReply {
  result?: { text?: string } | undefined;
  answer?: { show?: unknown; opens?: Array<{ label?: unknown; url?: unknown }>; approvals?: unknown[]; images?: unknown } | undefined;
  shell?: {
    bot?: { slug?: unknown; name?: unknown; color?: unknown };
    text?: unknown; job?: unknown; upi?: unknown; finds?: unknown; needs?: unknown; routine?: unknown; made?: unknown;
  } | undefined;
}

export { talkName };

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
