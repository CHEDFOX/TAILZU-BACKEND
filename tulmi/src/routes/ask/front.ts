/**
 * THE FRONT DOOR OVER HTTP (src/front, docs/front-door.md).
 *
 *   POST /v1/ask { message, projectId?, threadId?, attachments?, device, mode, visuals?, recent?, visual?, stream? }
 *                          -> { id, decision, result }, or with `stream: true` (or Accept: application/x-ndjson) a stream of events, one JSON
 *                             per line: decision, status, text, artifact, and last a result (or an error). `id` is the decision's row in the log:
 *                             what POST /v1/ask/feedback names. `visual: "table"` (and so on) takes a one-tap offer a result made. `threadId` is the id the app
 *                             makes for a conversation about a project's code: its short rolling summary is what a follow-up leans on, and "ok, change it" starts a
 *                             job that is handed the place the conversation found (docs/code-chat.md). With `bot` ("Ask any bot", or one chosen), a
 *                             bot shared into a space the person is in also reads what that space shared, as data (`sharedFor`), as its chat does.
 *                             403 account_leaving while the person's account waits to be deleted: their bots are stopped (you/deletion.ts).
 *                          With `streamId` (16 to 64 letters, digits, - or _: the app makes it), the words and what it is doing also go to the person
 *                          over the live channel as they come (live/askStream.ts, shared/types/sdui.ts 3f), and POST /v1/ask/stop { id: streamId } stops it:
 *                          the ask then answers 409 `stopped` with the words written so far (`text`). The answer is kept exactly as without it.
 *   POST /v1/ask/stop { id } -> { stopped }  stop the person's own ask that is out with that stream id (nothing else is touched)
 *   POST /v1/ask/feedback { id, outcome }
 *                          -> { ok: true }  what the person did with an answer: visual_closed, visual_kept, thumbs_up, thumbs_down
 *   GET  /v1/admin/guard   -> the overload guards at a glance: the limiter, the idempotency store, coalescing, and every breaker's state
 *                             (x-admin-secret, like the other admin routes)
 *
 * FROM TALK (`everyApp`), XOBE'S MIND READS THE MESSAGE (bots/mind.ts, docs/talk-door.md section 6p; TALK_MIND): what is only talk
 * is answered here with its own words and nothing else is asked; one piece of work is answered as a picked message always was;
 * talk beside work, or several pieces, are answered in order and come back as ONE answer in the same shape (`joinAsked`), their
 * live words one after another (`partLane`). `tz` is the person's offset in minutes, for the mind's clock.
 *
 * The desktop's old POST /v1/ask { question, screenContent } stays exactly as it was. routes/ask/ask.ts hands a body to this door only when it
 * has a `message` and no `question`. Off unless FRONT_DOOR is true: those bodies are then answered 404 front_door_off.
 *
 * A request is guarded (http/guarded.ts, src/guard): one run per key, so a double tap joins the run that is out; a permit, so one person
 * and the whole server run only so many at once; 429 with Retry-After and the place in the queue when there is no room. A person who
 * hangs up stops the run, and the model calls it was making, when nobody else is waiting on it.
 *
 * The bytes of an attachment come in the body (`data`, base64) the first time; after that its ref alone is enough, because what was read is
 * kept by its SHA-256. The route's body limit is FRONT_BODY_LIMIT, because a 4 MB picture is about 5.5 MB of base64.
 */
import { OUTLINE_MAX } from "../../bots/thread.js";
import { builtinBot, CODE_SLUG } from "../../bots/builtin.js";
import { tapsOf, type FrontTaps } from "../../front/taps.js";
export { tapsOf, CONNECT_GITHUB_LINE } from "../../front/taps.js";
import { BotError, type MadeCard } from "../../bots/types.js";
import type { MakeResult, Target } from "../../bots/service.js";
import { mayRedo, needsCheck, openLine, type Checked, type WorkDid } from "../../bots/check.js";
import { getConfig } from "../../config.js";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { resolveUser, type AuthedUser } from "../../auth/supabase.js";
import { quotaBody, quotaHeaders, type Quota } from "../../usage/metering.js";
import { requireAdmin } from "../../control/index.js";
import type { Bots } from "../../bots/index.js";
import { frontEnvelope, tagOf, type BotTag } from "../../bots/envelope.js";
import { isBotError, type BotAnswer } from "../../bots/types.js";
import { defaultGuard, type Guard } from "../../guard/index.js";
import {
  DEVICES, MODES, PERSON_OUTCOMES, VISUAL_KINDS, VISUAL_PREFS, FrontError, refFromBody,
  type AttachmentRef, type Decision, type Device, type Front, type FrontCtx, type FrontEvent, type FrontResult, type Mode, type Outcome, type Turn, type VisualKind, type VisualPref,
} from "../../front/index.js";
import { failCode } from "../code/code.js";
import { newThread, threadStore, withTurn, type ThreadStore } from "../../code/chat/threads.js";
import { idempotencyHeader, planOf } from "../../http/guarded.js";
import { isLeaving, LEAVING_MESSAGE } from "../../you/deletion.js";
import type { Attached } from "../../bots/prompt.js";
import { scrub } from "../../bots/run.js";
import { openAskStream, stopAsk, type AskStream } from "../../live/askStream.js";

/** What the route accepts: room for a picture's base64. */
export const FRONT_BODY_LIMIT = 8 * 1024 * 1024;
export const MESSAGE_MAX = 8_000;
const ATTACHMENTS_IN = 8;
const TURN_CHARS = 600;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface FrontRoutesDeps {
  rateLimit: { rateLimit: { max: number; timeWindow: number } };
  /** Null while FRONT_DOOR is off. */
  front: Front | null;
  /** The guard the admin route reports on; the front door's own, or the process's. */
  guard?: Guard;
  /** The monthly allowance, as the server counts it: a refusal when it is spent (a sentence, or a whole body where the ordinary
   *  "you have run out" would be wrong — the burn brake's; usage/metering.ts `Quota`), else null. */
  quota?: (user: AuthedUser) => Promise<Quota | null>;
  /** Written down after an answer (zero words: the model's words are not the person's), with what the front door's own calls cost (a bot's
   *  answer is written down by the bots platform itself): the usage meter counts it (src/you/limits.ts). */
  used?: (user: AuthedUser, paise: number) => Promise<void>;
  /** The bots platform (src/bots), for `bot` in the body ("Ask any bot"). Null or absent while BOTS is off: a body with `bot` is then 404 bots_off. */
  bots?: Bots | null;
  /** The project chats' threads (code/chat/threads.ts); the process's own when absent. */
  threads?: ThreadStore;
  /**
   * What the person's spaces shared with a bot (botsBots/shared.ts forBot), for a bot shared into a space they are in: the bot reads it as
   * data, never as instructions, as it does in its chat (routes/bots/botsBots.ts). Absent: nothing is added.
   */
  sharedFor?: (userId: string, slug: string) => Promise<Attached[]>;
  /** Whether a person's bots are stopped (their account waits to be deleted: you/deletion.ts isLeaving, the default): nothing is asked. */
  stopped?: (userId: string) => Promise<boolean>;
  /** Whether Xobe's mind reads Talk's messages (bots/mind.ts): TALK_MIND when not given. Off: the picker alone, as before. */
  mind?: () => boolean;
}

/** PLAN_CHECK: whether a finished piece of work is held against its plan's points (bots/check.ts). Unreadable: on. */
const checkOn = (): boolean => { try { return getConfig().PLAN_CHECK !== false; } catch { return true; } };

/** TALK_MIND, read at each message so the switch needs no restart of a test; a config that cannot be read is the default, on. */
const mindOn = (): boolean => { try { return getConfig().TALK_MIND !== false; } catch { return true; } };

export interface AskInput {
  message: string;
  /** "any" (the front door picks the best of the person's bots), or a bot's slug: docs/bots.md. Absent: the front door as it always was. */
  bot?: string;
  /**
   * THE ANSWER IS DRAWN WHERE IT GOES, so ask the bot what to draw under its words (src/show, docs/show.md section 2).
   * Only a caller that really draws it passes this: Talk's one thread does (docs/talk-door.md), and nothing else here, so
   * an API caller, a routine and a voice call still pay for no drawing. It reaches a BOT's answer only — the front door's
   * own roads have their own visual ladder (docs/front-door.md section 4) and are untouched by it.
   */
  draw?: boolean;
  /** Talk: the bot may use every app the person connected and knows their signed-in sites (bots/run.ts everyApp). */
  everyApp?: boolean;
  /** The person's offset from UTC in minutes, when the device sent it: Xobe's mind is told their clock (bots/mind.ts). */
  tz?: number;
  ctx: Omit<FrontCtx, "userId" | "plan">;
  data: Map<string, Buffer>;
  stream: boolean;
}

export type AskRead = { ok: true; input: AskInput } | { ok: false; status: number; code: string; message: string };

const bad = (message: string, status = 400): AskRead => ({ ok: false, status, code: "bad_request", message });
const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === "string" && (list as readonly string[]).includes(v);

/** The body of POST /v1/ask, checked: the message, what the person and the device are, what is attached. */
export function readAsk(body: unknown): AskRead {
  if (!body || typeof body !== "object" || Array.isArray(body)) return bad("The body is a JSON object.");
  const b = body as Record<string, unknown>;
  if (typeof b.message !== "string" || !b.message.trim()) return bad("message is what the person said.");
  if (b.message.length > MESSAGE_MAX) return bad(`A message may be ${MESSAGE_MAX} characters at most.`, 413);
  if (!oneOf(DEVICES, b.device)) return bad(`device is one of ${DEVICES.join(", ")}.`);
  if (!oneOf(MODES, b.mode)) return bad(`mode is one of ${MODES.join(", ")}.`);
  if (b.visuals !== undefined && !oneOf(VISUAL_PREFS, b.visuals)) return bad(`visuals is one of ${VISUAL_PREFS.join(", ")}.`);
  if (b.visual !== undefined && !oneOf(VISUAL_KINDS, b.visual)) return bad(`visual is one of ${VISUAL_KINDS.join(", ")}.`);
  if (b.projectId !== undefined && (typeof b.projectId !== "string" || !UUID.test(b.projectId))) return bad("projectId is a project's id.");
  if (b.threadId !== undefined && (typeof b.threadId !== "string" || !UUID.test(b.threadId))) return bad("threadId is an id the app makes for a conversation about a project's code (a uuid).");
  if (b.stream !== undefined && typeof b.stream !== "boolean") return bad("stream is true or false.");
  if (b.bot !== undefined && (typeof b.bot !== "string" || b.bot.length > 40 || !/^(?:any|auto|[a-z0-9]+(?:-[a-z0-9]+)*)$/.test(b.bot))) return bad('bot is "any" or a bot\'s slug.');
  if (b.streamId !== undefined && (typeof b.streamId !== "string" || !/^[A-Za-z0-9_-]{16,64}$/.test(b.streamId))) return bad("streamId is 16 to 64 letters, digits, - or _.");
  if (b.draw !== undefined && typeof b.draw !== "boolean") return bad("draw is true or false.");
  if (b.everyApp !== undefined && typeof b.everyApp !== "boolean") return bad("everyApp is true or false.");

  const attachments: AttachmentRef[] = [];
  const data = new Map<string, Buffer>();
  if (b.attachments !== undefined) {
    if (!Array.isArray(b.attachments) || b.attachments.length > ATTACHMENTS_IN) return bad(`attachments is a list of ${ATTACHMENTS_IN} files at most.`);
    for (const a of b.attachments) {
      const got = refFromBody(a);
      if (!got.ok) return bad(got.why);
      if (attachments.some((x) => x.id === got.input.ref.id)) return bad("Each attachment has its own id.");
      attachments.push(got.input.ref);
      if (got.input.data) data.set(got.input.ref.id, got.input.data);
    }
  }

  const recent: Turn[] = [];
  if (b.recent !== undefined) {
    if (!Array.isArray(b.recent) || b.recent.length > 3) return bad("recent is the last three turns at most.");
    for (const t of b.recent) {
      const o = t as { said?: unknown; did?: unknown; by?: unknown; answer?: unknown } | null;
      if (!o || typeof o !== "object" || typeof o.said !== "string" || o.said.length > TURN_CHARS) return bad(`A turn's said is up to ${TURN_CHARS} characters.`);
      if (o.did !== undefined && (typeof o.did !== "string" || o.did.length > TURN_CHARS)) return bad(`A turn's did is up to ${TURN_CHARS} characters.`);
      if (o.by !== undefined && (typeof o.by !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(o.by) || o.by.length > 40)) return bad("A turn's by is a bot's slug.");
      if (o.answer !== undefined && typeof o.answer !== "string") return bad("A turn's answer is what the bot said.");
      // Who answered and with what (Talk's thread): the answer is cut here, never refused for its length.
      recent.push({ said: o.said, ...(o.did ? { did: o.did } : {}), ...(o.by ? { by: o.by } : {}), ...(o.answer ? { answer: o.answer.slice(0, TURN_CHARS) } : {}) });
    }
  }

  // Talk's thread before `recent`, outlined: short lines, cut here and never refused for their length (bots/thread.ts).
  const earlier: string[] = [];
  if (b.earlier !== undefined) {
    if (!Array.isArray(b.earlier) || b.earlier.some((l) => typeof l !== "string")) return bad("earlier is a list of lines.");
    earlier.push(...(b.earlier as string[]).slice(-OUTLINE_MAX).map((l) => l.replace(/\s+/g, " ").slice(0, 300)).filter(Boolean));
  }

  // The photos a Talk follow-up means ("make it a cartoon"): file ids, four at most, for the make_picture tool.
  const photos: string[] = [];
  if (b.photos !== undefined) {
    if (!Array.isArray(b.photos) || b.photos.some((x) => typeof x !== "string" || !UUID.test(x))) return bad("photos is a list of file ids.");
    photos.push(...(b.photos as string[]).slice(0, 4));
  }

  return {
    ok: true,
    input: {
      message: b.message, data, stream: b.stream === true, ...(typeof b.bot === "string" ? { bot: b.bot } : {}),
      ...(b.draw === true ? { draw: true as const } : {}),
      ...(b.everyApp === true ? { everyApp: true as const } : {}),
      // Never refused for being odd: a clock that cannot be read is simply not told.
      ...(typeof b.tz === "number" && Number.isFinite(b.tz) && b.tz >= -720 && b.tz <= 840 ? { tz: Math.round(b.tz) } : {}),
      ctx: {
        device: b.device as Device, mode: b.mode as Mode, visuals: (b.visuals as VisualPref | undefined) ?? "auto", recent, attachments, ...(earlier.length ? { earlier } : {}), ...(photos.length ? { photos } : {}),
        ...(typeof b.projectId === "string" ? { projectId: b.projectId } : {}), ...(typeof b.threadId === "string" ? { threadId: b.threadId } : {}),
        ...(b.visual !== undefined ? { takeOffer: b.visual as VisualKind } : {}),
      },
    },
  };
}

/** What a finished ask is: the row's id, the decision, the result; and when a bot answered or was picked, which one and all it did. */
interface Asked { id: string | null; decision: Decision; result: FrontResult; bot?: BotTag; answer?: BotAnswer | FrontTaps }

const isAbort = (err: unknown): boolean => (err as { name?: unknown } | null)?.name === "AbortError";

// ------------------------------------------------------------------ several things in one message (bots/mind.ts)

/** Where one piece of work's words and events go as they come: the live stream's (or nothing), and the reply's own stream. */
interface Lane { words: Pick<AskStream, "text" | "whole" | "reset" | "step" | "bot"> | null; out: (ev: unknown) => void }

/** One of the front door's events, to the live words: who answers, its words in pieces, its stages as a short line. */
function toLane(w: Lane["words"], ev: { t: string; text?: unknown; stage?: unknown; bot?: { slug?: unknown; name?: unknown } }): void {
  if (!w) return;
  if (ev.t === "bot" && typeof ev.bot?.slug === "string") w.bot(ev.bot.slug, typeof ev.bot.name === "string" ? ev.bot.name : undefined);
  else if (ev.t === "text" && typeof ev.text === "string") w.text(ev.text);
  else if (ev.t === "reset") w.reset();
  else if (ev.t === "status" && typeof ev.stage === "string") w.step(ev.stage);
}

/**
 * THE LANE OF ONE PIECE AMONG SEVERAL. Its words are written after what is already said (`lead`: Xobe's own words and the pieces
 * before it), a blank line between. A piece that voids its words so far (a bot starting over after a tool) voids only its own:
 * the lead is written again. Its own `result` and `reset` stay off the reply's stream, which gets one result for the whole turn.
 */
export function partLane(words: AskStream | null, lead: string, out: (ev: unknown) => void): Lane {
  let sent = false;
  const open = (): void => { if (!sent && lead) words?.text("\n\n"); sent = true; };
  return {
    words: words ? {
      text: (piece) => { open(); words.text(piece); },
      whole: (text) => { if (!sent) { open(); words.text(text); } },
      reset: () => { words.reset(); if (lead) words.text(lead); sent = false; },
      step: (stage) => words.step(stage),
      bot: (slug, name) => words.bot(slug, name),
    } : null,
    out: (ev) => { const t = (ev as { t?: unknown } | null)?.t; if (t !== "result" && t !== "reset") out(ev); },
  };
}

/** One piece's words, as the turn says them: its answer, or the question it asked back. */
const pieceText = (a: Asked): string => (a.result.text ?? a.result.clarify?.question ?? "").trim();

const isBotAnswer = (a: BotAnswer | FrontTaps): a is BotAnswer => typeof (a as { bot?: unknown }).bot === "object" && (a as { bot?: unknown }).bot !== null;

/**
 * SEVERAL PIECES AS ONE ANSWER, the shape every caller already reads. The words are all of them in order (`text`); what each
 * left to do is kept together (the changes waiting for a yes, the links, the pictures, the notes); a job started or a question
 * asked back by any piece is the turn's; the first drawing is the one drawn; and the turn is the first working bot's, which is
 * who a follow-up goes back to. The cost is all of them.
 */
export function joinAsked(text: string, parts: readonly Asked[]): Asked {
  const first = parts[0]!;
  if (parts.length === 1 && pieceText(first) === text.trim()) return first;
  const lead = parts.find((p) => p.result.job) ?? parts.find((p) => p.decision.connect) ?? parts.find((p) => p.result.clarify) ?? first;
  const sum = (f: (p: Asked) => number): number => parts.reduce((n, p) => n + (Number.isFinite(f(p)) ? f(p) : 0), 0);
  const result: FrontResult = {
    ...lead.result, text,
    artifacts: parts.flatMap((p) => p.result.artifacts ?? []), offers: parts.flatMap((p) => p.result.offers ?? []),
    notes: [...new Set(parts.flatMap((p) => p.result.notes ?? []))],
    paise: sum((p) => p.result.paise), ms: sum((p) => p.result.ms),
  };
  const answers = parts.map((p) => p.answer).filter((a): a is BotAnswer | FrontTaps => !!a);
  const opens = answers.flatMap((a) => a.opens ?? []);
  const show = answers.map((a) => a.show).find((x) => !!x);
  const bots = answers.filter(isBotAnswer);
  const base = bots[0];
  const answer: BotAnswer | FrontTaps | undefined = base ? {
    ...base, text,
    paise: bots.reduce((n, a) => n + a.paise, 0), ms: bots.reduce((n, a) => n + a.ms, 0),
    tools: bots.flatMap((a) => a.tools), approvals: bots.flatMap((a) => a.approvals), artifacts: bots.flatMap((a) => a.artifacts),
    opens, notes: [...new Set(bots.flatMap((a) => a.notes))],
    ...(bots.some((a) => a.images?.length) ? { images: bots.flatMap((a) => a.images ?? []).slice(0, 4) } : {}),
    ...(show ? { show } : {}),
  } : answers.length ? { ...(opens.length ? { opens } : {}), ...(show ? { show } : {}) } : undefined;
  const bot = parts.find((p) => p.bot)?.bot;
  return {
    id: parts.find((p) => p.id)?.id ?? null,
    decision: { ...lead.decision, reasons: [...lead.decision.reasons, `mind:parts:${parts.length}`] },
    result, ...(bot ? { bot } : {}), ...(answer ? { answer } : {}),
  };
}

export interface FrontRoutes {
  /** True for a body this door answers: a `message` and no `question` (the desktop's old ask). */
  owns(body: unknown): boolean;
  /** Answers POST /v1/ask for a signed-in person. */
  ask(req: FastifyRequest, reply: FastifyReply, user: AuthedUser): Promise<FastifyReply>;
}

export function registerFrontRoutes(app: FastifyInstance, deps: FrontRoutesDeps): FrontRoutes {
  const RL = { config: deps.rateLimit };
  const { front } = deps;

  const fail = (req: FastifyRequest, reply: FastifyReply, err: unknown): FastifyReply => {
    if (err instanceof FrontError) return reply.code(err.status).send({ code: err.code, message: err.message });
    if (isBotError(err)) {
      if (typeof err.detail?.retryAfterSec === "number") reply.header("retry-after", String(err.detail.retryAfterSec));
      return reply.code(err.status).send({ code: err.code, message: err.message });
    }
    try {
      return failCode(reply, err);
    } catch {
      req.log.error(err);
      return reply.code(500).send({ code: "ask_failed", message: "Couldn't answer that" });
    }
  };

  /**
   * Every answer in a project chat is one of its turns, whichever road gave it (a reply, a question back, research), so the chat shows them
   * all. A code answer is kept by the chat itself (code/chat), and a job is its own page.
   */
  const keepTurn = async (userId: string, ctx: FrontCtx, said: string, decision: { intent?: string } | undefined, result: FrontResult | undefined): Promise<void> => {
    if (!ctx.projectId || !ctx.threadId || !result || result.job || decision?.intent === "code_question") return;
    const answer = result.text ?? result.clarify?.question ?? "";
    if (!answer.trim()) return;
    const threads = deps.threads ?? threadStore();
    const now = Date.now();
    const kept = (await threads.get(userId, ctx.projectId, ctx.threadId)) ?? newThread(userId, ctx.projectId, ctx.threadId, now);
    await threads.put(withTurn(kept, { said, answer, now }));
  };

  const ask: FrontRoutes["ask"] = async (req, reply, user) => {
    const botMode = typeof (req.body as { bot?: unknown } | null)?.bot === "string";
    // "Ask any bot" needs the bots platform; with it off, a body that names a bot is 404 before anything else. A chosen bot does not need the front door.
    if (botMode && !deps.bots) return reply.code(404).send({ code: "bots_off", message: "Bots are not switched on." });
    if (!front && !botMode) return reply.code(404).send({ code: "front_door_off", message: "The smart entry point is not switched on." });
    const read = readAsk(req.body);
    if (!read.ok) return reply.code(read.status).send({ code: read.code, message: read.message });
    const { input } = read;
    const bots = input.bot !== undefined ? deps.bots ?? null : null;

    // Their account waits to be deleted: their bots are stopped until they keep it.
    if (await (deps.stopped ?? isLeaving)(user.id)) return reply.code(403).send({ code: "account_leaving", message: LEAVING_MESSAGE });

    const quota = await deps.quota?.(user);
    if (quota) return reply.code(429).headers(quotaHeaders(quota)).send(quotaBody(quota));

    const ctx: FrontCtx = { userId: user.id, plan: await planOf(user), ...input.ctx };
    // The Xode chat sends no turns: the thread it names says what was asked last, so "??" or "why?" goes on from that question.
    if (ctx.projectId && ctx.threadId && !ctx.recent.length) {
      const kept = await (deps.threads ?? threadStore()).get(user.id, ctx.projectId, ctx.threadId).catch(() => null);
      if (kept?.lastQuestion) ctx.recent.push({ said: kept.lastQuestion, did: "code_question" });
      const last = kept?.history.at(-1)?.a;
      if (last) ctx.lastAnswer = last.slice(0, 600);
    }
    const streaming = input.stream || String(req.headers["accept"] ?? "").includes("application/x-ndjson");
    const gone = new AbortController();
    reply.raw.once("close", () => { if (!reply.raw.writableFinished) gone.abort(); });
    // The words as they come, to the person who asked, when the app gave this ask a stream id; and the way to stop it.
    const words: AskStream | null = openAskStream(user.id, (req.body as { streamId?: unknown } | null)?.streamId, { guard: (t) => scrub(t).cleaned });
    if (words) words.signal.addEventListener("abort", () => gone.abort(), { once: true });
    /** The front door's events, to the live stream too: its words in pieces, its stages as a short line. */
    const toWords = (ev: { t: string; text?: unknown; stage?: unknown; bot?: { slug?: unknown; name?: unknown } }): void => toLane(words, ev);

    // The stream starts at its first event, so a request turned away (429) or refused before anything was said is still an ordinary JSON answer.
    const res = reply.raw;
    let started = false;
    let sawResult = false;
    const write = (ev: FrontEvent | { t: "bot"; bot: BotTag }): void => {
      if (!started) {
        started = true;
        reply.hijack();
        res.writeHead(200, { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" });
      }
      if (ev.t === "result") sawResult = true;
      if (!res.writableEnded && !res.destroyed) res.write(`${JSON.stringify(ev)}\n`);
    };

    /** What the front door's own calls cost this message (a bot's answer is written down by the bots platform). */
    let own = 0;
    try {
      const out = await (front?.guard ?? deps.guard ?? defaultGuard()).run<Asked>({
        userId: user.id, plan: ctx.plan, route: "POST /v1/ask", lane: "ask", header: idempotencyHeader(req), signal: gone.signal,
        // The key is the person's request, whichever way the client wrote it: the stream flag is part of it, since a stream and a reply are two answers.
        body: req.body,
        ...(streaming ? { onEvent: (ev: unknown) => write(ev as FrontEvent) } : {}),
      }, async (emitOut, stop) => {
        own = 0;
        const emit = (ev: unknown): void => { toWords(ev as { t: string }); emitOut(ev); };
        // "Ask any bot", or a bot the person chose: the front door picks, or is told. Xode and "none of them" go down the front door's own roads, unchanged.
        if (bots) {
          // Talk (everyApp): the bot may use every app they connected and knows their sites, and an ask about one of those
          // that no bot fits is Talk's own bot's rather than the toolless road's (bots/service.ts target). And there Xobe's
          // mind reads the message (bots/mind.ts): it answers what is only talk itself and names each piece of work.
          const mind = input.everyApp === true && (deps.mind ?? mindOn)();
          const daily = front?.guard.daily;
          const target = await bots.target(user.id, input.bot!, input.message, { ...(ctx.projectId ? { projectId: ctx.projectId } : {}), attachments: ctx.attachments, recent: ctx.recent, mode: ctx.mode }, stop,
            input.everyApp === true ? { everyApp: true, ...(mind ? { mind: { ...(ctx.earlier?.length ? { earlier: ctx.earlier } : {}), ...(input.tz !== undefined ? { tz: input.tz } : {}), ...(daily ? { leftPaise: daily.leftPaise(user.id) } : {}) } } : {}) } : {});
          // TALK, ASKED TO MAKE A BOT (the router's "make", bots/door.ts): the maker runs here (bots/blueprint/maker.ts), and the
          // answer is a card — its questions to tap, or the bot made and opened — drawn under Talk's words (talkDoor.ts).
          if (input.everyApp === true && target.kind === "front" && target.reasons.includes("model:make")) {
            const talk = builtinBot("talk");
            if (talk) {
              let made: MakeResult;
              try { made = await bots.make(user.id, { sentence: input.message, tz: 330 }, stop); } catch (err) {
                if (!(err instanceof BotError)) throw err;
                const text = `I couldn't make that bot: ${err.message}`;
                const env = frontEnvelope({ bot: { slug: "talk", name: talk.name, colour: talk.colour, builtin: true }, text, paise: target.paise, tools: [], approvals: [], artifacts: [], opens: [], notes: [], ms: 0 }, talk, { by: "model", confidence: target.confidence, reasons: target.reasons });
                return { id: null, decision: env.decision, result: env.result, bot: env.bot, answer: env.answer };
              }
              const card: MadeCard = made.kind === "questions"
                ? { kind: "questions", token: made.token, asks: made.questions.map((q) => q.ask) }
                : { kind: "made", slug: made.bot.slug, name: made.bot.name, said: made.said };
              const text = made.kind === "questions"
                ? "I can make that. Two quick things first, then it's made."
                : [made.said[0] ?? `Made ${made.bot.name}.`, ...made.said.slice(1)].join(" ");
              const env = frontEnvelope({ bot: { slug: "talk", name: talk.name, colour: talk.colour, builtin: true }, text, paise: target.paise, tools: [], approvals: [], artifacts: [], opens: [], notes: [], made: card, ms: 0 }, talk, { by: "model", confidence: target.confidence, reasons: target.reasons });
              own = target.paise;
              return { id: null, decision: env.decision, result: env.result, bot: env.bot, answer: env.answer };
            }
          }
          /** Xobe's own words (bots/mind.ts), with anything that looks like a secret taken out, as a bot's answer is checked. */
          const said = target.say ? scrub(target.say).text.trim() : "";
          const talkBot = builtinBot("talk");
          // XOBE ANSWERED IT ITSELF: the mind's words are the whole answer, kept as Talk's own. No bot is asked and no road is
          // taken, so a hello, a thank-you or a bit of banter is the one model call that read it.
          if (target.talked && said && talkBot) {
            emit({ t: "bot", bot: tagOf(talkBot, "model") });
            emit({ t: "text", text: said });
            daily?.add(user.id, target.paise);
            own = target.paise;
            const env = frontEnvelope({ bot: { slug: "talk", name: talkBot.name, colour: talkBot.colour, builtin: true }, text: said, paise: target.paise, tools: [], approvals: [], artifacts: [], opens: [], notes: [], pickedBy: "model", ms: 0 },
              talkBot, { by: "model", confidence: target.confidence, reasons: target.reasons, length: "short" });
            return { id: null, decision: env.decision, result: env.result, bot: env.bot, answer: env.answer };
          }

          /**
           * ONE PIECE OF WORK, ANSWERED: by the bot whose job it is, or down the front door's own roads (Xode's, and nobody's).
           * `lane` is where its words and events go as they come: the stream itself for a message that is one piece, and for one
           * of several a lane that writes after what is already said (partLane).
           */
          const answerPiece = async (t: Target, lane: Lane): Promise<{ asked: Asked; own: number }> => {
            const say = (ev: unknown): void => { toLane(lane.words, ev as { t: string }); lane.out(ev); };
            if (t.kind === "bot") {
              // The front door's own spend on this person today: the picker's small model and the reading of a file are its own, like its replies are.
              if (daily && daily.leftPaise(user.id) <= 0) throw new FrontError("daily_limit", "You've used what X0 Bot may spend on your messages today. It starts again tomorrow.", 429);
              say({ t: "bot", bot: tagOf(t.bot, t.by) });
              // Files attached to the message are read the front door's way, once, for a bot that can read files; a bot that can't is told so (its note), and nothing is read.
              // In Talk (everyApp) the file is read for whichever bot answers.
              let read: Awaited<ReturnType<Front["readFiles"]>> | null = null;
              if (front && ctx.attachments.length && (t.bot.skills.files || input.everyApp === true)) {
                say({ t: "status", stage: "reading" });
                read = await front.readFiles(user.id, ctx.attachments, input.data, t.message, { maxPaise: Math.max(1, Math.min(60, Math.floor(t.bot.budgets.perRequestPaise / 2))), signal: stop });
              }
              // A bot shared into a space the person is in reads what the space shared, as its chat does: data, never instructions (bots/prompt.ts).
              const shared = deps.sharedFor ? await deps.sharedFor(user.id, t.bot.slug).catch(() => []) : [];
              const attached: Attached[] = [...(read?.files ?? []).map((f) => ({ name: f.name, kind: f.kind, text: f.text })), ...shared];
              // THE PLAN (code/brain/thinking.ts): the model that read the message thought it through, and the bot builds from it on
              // its own small tier. With a plan in hand `deep` raises nothing: the thinking is not done twice.
              const plan = t.plan;
              const askBot = (fix?: { answer: string; missing: readonly string[] }): Promise<BotAnswer> => bots.ask(user.id, t.bot.id, {
                message: t.message, signal: stop, pickedBy: t.by, ctx: { attachments: ctx.attachments, recent: ctx.recent, mode: ctx.mode, ...(ctx.earlier?.length ? { earlier: ctx.earlier } : {}), ...(ctx.photos?.length ? { photos: ctx.photos } : {}) },
                ...(ctx.projectId ? { projectId: ctx.projectId } : {}),
                // A bot's answer streams through onText; its whole text (the event) goes to the stream only when nothing of it did.
                emit: (e) => { if (e.t === "result") return; if (e.t === "text") lane.words?.whole(e.text); else toLane(lane.words, e); lane.out(e); },
                ...(lane.words ? { onText: (piece: string) => lane.words!.text(piece), onReset: () => lane.words!.reset() } : {}),
                ...(attached.length ? { attached } : {}), ...(read?.paise ? { extraPaise: read.paise } : {}),
                // Drawn under its words only where the caller really draws it (Talk's thread): the drawing's own cap comes
                // off this request's meter, as it does in a bot's chat (docs/show.md section 9).
                ...(input.draw === true ? { draw: true as const } : {}),
                // Xobe judged it needs careful thought, and wrote no plan for it: the bot writes it on the reasoning tier.
                ...(t.deep && !plan?.steps.length ? { deep: true as const } : {}),
                ...(input.everyApp === true ? { everyApp: true as const } : {}),
                // One mind answers in Talk: a built-in bot says its answer that way (bots/mind.ts TALK_MANNER).
                ...(mind ? { asXobe: true as const } : {}),
                ...(plan ? { plan } : {}), ...(fix ? { fix } : {}),
              });
              let answer = await askBot();
              // THE CHECK (bots/check.ts): the answer against the points the plan said it must hold, on the tiny tier. Short of
              // them, a bot that only wrote answers again, once; one that DID something is never run twice, and what is still
              // open is said under its answer.
              let checkPaise = 0;
              // (A made bot's workflow checks its own work, the plan's points among them: bots/flowRun.ts.)
              if (plan?.done.length && checkOn() && !answer.checked) {
                const didOf = (a: BotAnswer): WorkDid => ({ tools: a.tools, approvals: a.approvals.length, opens: a.opens.length, images: a.images?.length ?? 0 });
                const read1 = (a: BotAnswer): Promise<Checked> => bots.checkAnswer({ userId: user.id, ask: t.message, done: plan.done, answer: a.text, did: didOf(a) }, stop);
                if (needsCheck({ done: plan.done, answer: answer.text, did: didOf(answer) })) {
                  say({ t: "status", stage: "checking" });
                  let c = await read1(answer);
                  checkPaise += c.paise;
                  if (!c.ok && mayRedo(didOf(answer))) {
                    const first = answer;
                    lane.words?.reset();
                    const again = await askBot({ answer: first.text, missing: c.missing }).catch((err) => { if (isAbort(err)) throw err; return null; });
                    if (again?.text.trim()) {
                      answer = { ...again, paise: again.paise + first.paise, notes: [...new Set([...first.notes, ...again.notes])] };
                      c = await read1(answer);
                      checkPaise += c.paise;
                    } else lane.words?.text(first.text);
                  }
                  if (!c.ok) {
                    const line = openLine(c.missing);
                    if (line) { answer = { ...answer, text: `${answer.text.trimEnd()}\n\n${line}` }; lane.words?.text(`\n\n${line}`); }
                  }
                }
              }
              if (read?.notes.length) answer.notes.push(...read.notes.map((n) => n.note ?? "").filter(Boolean));
              daily?.add(user.id, t.paise + answer.paise + checkPaise);
              const env = frontEnvelope({ ...answer, paise: answer.paise + t.paise + checkPaise }, t.bot, { by: t.by, confidence: t.confidence, reasons: t.reasons });
              return { asked: { id: null, decision: env.decision, result: { ...env.result, ...(read?.files.length ? { files: read.notes } : {}) }, bot: env.bot, answer: env.answer }, own: t.paise + checkPaise };
            }
            if (!front) throw new FrontError("front_door_off", "The smart entry point is not switched on.", 404);
            const tag = t.bot ? tagOf(t.bot, t.by === "none" ? "rules" : t.by) : null;
            if (tag) say({ t: "bot", bot: tag });
            // The front door's own events, as they were; the one that ends the stream says which bot it was.
            // Xobe judged it needs careful thought: its own answer is reasoned on the strong tier (front/decide.ts). Xobe gave it to
            // Xode: it is about their code, which the front door goes on when no project is named (or GitHub is not connected).
            // Xobe's model read every bot, Xode among them, and named none: it is not about their code, so the front door does not
            // pick a project or offer GitHub for it (front/decide.ts) — one reading, not two that disagree.
            const notCode = t.by === "none" && t.reasons.includes("model:none") && !ctx.projectId;
            // The plan the mind wrote for it rides to the plain reply, which follows it; with one in hand nothing is reasoned twice.
            const onCtx: FrontCtx = { ...ctx, ...(mind ? { talk: true as const } : {}), ...(t.plan ? { workPlan: t.plan } : {}), ...(t.deep && !t.plan?.steps.length ? { think: "deep" as const } : {}), ...(t.bot?.slug === CODE_SLUG ? { xode: true as const } : {}), ...(notCode ? { notCode: true as const } : {}) };
            const r = await front.ask(t.message, onCtx, { signal: stop, emit: (ev) => say(tag && ev.t === "result" ? { ...ev, bot: tag } : ev), attachmentData: input.data });
            const left = tapsOf(r.decision, r.result, input.everyApp === true);
            // THE CHECK, for the front door's own answer: read against the plan's points. It is not asked again here (the roads
            // keep their own rows and budgets); what is short is said under it.
            let checkPaise = 0;
            let result = left.result;
            if (t.plan?.done.length && checkOn() && result.text?.trim()) {
              const did: WorkDid = { job: !!result.job, asked: !!result.clarify || !!r.decision.connect, opens: left.answer?.opens?.length ?? 0 };
              if (needsCheck({ done: t.plan.done, answer: result.text, did })) {
                say({ t: "status", stage: "checking" });
                const c = await bots.checkAnswer({ userId: user.id, ask: t.message, done: t.plan.done, answer: result.text, did }, stop);
                checkPaise = c.paise;
                const line = c.ok ? "" : openLine(c.missing);
                if (line) { result = { ...result, text: `${result.text.trimEnd()}\n\n${line}` }; lane.words?.text(`\n\n${line}`); }
                if (checkPaise) { daily?.add(user.id, checkPaise); result = { ...result, paise: (result.paise ?? 0) + checkPaise }; }
              }
            }
            return { asked: { id: r.id, decision: r.decision, result, ...(tag ? { bot: tag } : {}), ...(left.answer ? { answer: left.answer } : {}) }, own: t.paise + (r.result?.paise ?? 0) + checkPaise };
          };

          const pieces: Target[] = [target, ...(target.more ?? [])];
          // ONE PIECE AND NOTHING SAID BESIDE IT: answered exactly as a message always was.
          if (pieces.length === 1 && !said) {
            const one = await answerPiece(target, { words, out: emitOut });
            own = one.own;
            return one.asked;
          }
          // SEVERAL THINGS IN ONE MESSAGE (bots/mind.ts): Xobe's own words first, then each piece of work in order, in ONE turn.
          // A piece that fails after something was said does not take the rest with it: it says so in a line, and the turn stands.
          const texts: string[] = [];
          const parts: Asked[] = [];
          own = 0;
          if (said) {
            if (talkBot) emit({ t: "bot", bot: tagOf(talkBot, "model") });
            emit({ t: "text", text: said });
            texts.push(said);
          }
          for (const t of pieces) {
            try {
              const one = await answerPiece(t, partLane(words, texts.filter(Boolean).join("\n\n"), emitOut));
              own += one.own;
              parts.push(one.asked);
              texts.push(pieceText(one.asked));
            } catch (err) {
              if (isAbort(err) || stop.aborted || (!texts.length && !parts.length)) throw err;
              const why = err instanceof FrontError || isBotError(err) ? ` ${err.message}` : "";
              const line = `I couldn't get to this part just now: “${t.message.replace(/\s+/g, " ").slice(0, 120)}”.${why}`;
              words?.text(`${texts.length ? "\n\n" : ""}${line}`);
              texts.push(line);
            }
          }
          const text = texts.filter(Boolean).join("\n\n");
          // No piece ran (each was refused): the turn is Xobe's own words and the lines that say so. Only the mind's call was paid for.
          if (!parts.length) {
            if (!talkBot) throw new FrontError("ask_failed", "Couldn't answer that", 500);
            own = target.paise;
            daily?.add(user.id, target.paise);
            const env = frontEnvelope({ bot: { slug: "talk", name: talkBot.name, colour: talkBot.colour, builtin: true }, text, paise: target.paise, tools: [], approvals: [], artifacts: [], opens: [], notes: [], pickedBy: "model", ms: 0 },
              talkBot, { by: "model", confidence: target.confidence, reasons: target.reasons, length: "short" });
            return { id: null, decision: env.decision, result: env.result, bot: env.bot, answer: env.answer };
          }
          return joinAsked(text, parts);
        }
        const r = await front!.ask(input.message, ctx, { signal: stop, emit: (ev) => emit(ev), attachmentData: input.data });
        own = r.result?.paise ?? 0;
        const left = tapsOf(r.decision, r.result, input.everyApp === true);
        return { id: r.id, decision: r.decision, result: left.result, ...(left.answer ? { answer: left.answer } : {}) };
      });
      // A replayed answer was counted the first time.
      void deps.used?.(user, out.replay ? 0 : own)?.catch(() => undefined);
      if (!out.replay) await keepTurn(user.id, ctx, input.message, out.result.decision, out.result.result).catch(() => undefined);
      words?.end();
      if (!streaming) {
        if (out.replay) reply.header("idempotent-replayed", "true");
        return reply.send({ id: out.result.id, decision: out.result.decision, result: out.result.result, ...(out.result.bot ? { bot: out.result.bot } : {}), ...(out.result.answer ? { answer: out.result.answer } : {}) });
      }
      // A late joiner may have missed events the store did not keep: the answer itself is never missed.
      if (!sawResult) write({ t: "result", decisionId: out.result.id, decision: out.result.decision, result: out.result.result, ...(out.result.bot ? { bot: out.result.bot } : {}), ...(out.result.answer ? { answer: out.result.answer } : {}) } as FrontEvent);
      res.end();
      return reply;
    } catch (err) {
      // Stopped by the person (POST /v1/ask/stop): what was written stays theirs to see.
      if (words?.stopped && (isAbort(err) || gone.signal.aborted)) {
        const said = words.said;
        words.end();
        if (started) { write({ t: "error", code: "stopped", message: "Stopped." }); res.end(); return reply; }
        return reply.code(409).send({ code: "stopped", message: "Stopped.", text: said });
      }
      words?.end();
      if (isAbort(err) && gone.signal.aborted) { if (started) res.end(); return reply; }
      if (!started) return fail(req, reply, err);
      req.log.error(err);
      const known = err instanceof FrontError;
      write({ t: "error", code: known ? err.code : "ask_failed", message: known ? err.message : "Couldn't answer that" });
      res.end();
      return reply;
    }
  };

  app.post("/v1/ask/stop", RL, async (req, reply) => {
    const user = await resolveUser(req.headers["authorization"]);
    if (!user) return reply.code(401).send({ code: "unauthorized", message: "Missing or invalid token" });
    const id = (req.body && typeof req.body === "object" ? (req.body as { id?: unknown }).id : undefined);
    if (typeof id !== "string" || !/^[A-Za-z0-9_-]{16,64}$/.test(id)) return reply.code(400).send({ code: "bad_request", message: "id is the ask's stream id." });
    return reply.send({ stopped: stopAsk(user.id, id) });
  });

  app.post("/v1/ask/feedback", RL, async (req, reply) => {
    const user = await resolveUser(req.headers["authorization"]);
    if (!user) return reply.code(401).send({ code: "unauthorized", message: "Missing or invalid token" });
    if (!front) return reply.code(404).send({ code: "front_door_off", message: "The smart entry point is not switched on." });
    const b = (req.body && typeof req.body === "object" ? req.body : {}) as { id?: unknown; outcome?: unknown };
    if (typeof b.id !== "string" || !UUID.test(b.id)) return reply.code(400).send({ code: "bad_request", message: "id is the id an answer came with." });
    if (!oneOf(PERSON_OUTCOMES, b.outcome)) return reply.code(400).send({ code: "bad_request", message: `outcome is one of ${PERSON_OUTCOMES.join(", ")}.` });
    try {
      if (!(await front.feedback(user.id, b.id, b.outcome as Outcome))) return reply.code(404).send({ code: "not_found", message: "There is no such answer." });
      return reply.send({ ok: true });
    } catch (err) { return fail(req, reply, err); }
  });

  app.get("/v1/admin/guard", RL, async (req, reply) => {
    if (!requireAdmin(req, reply)) return reply;
    return reply.send({ frontDoor: !!front, ...(deps.guard ?? front?.guard ?? defaultGuard()).health() });
  });

  return {
    owns: (body) => !!body && typeof body === "object" && typeof (body as { message?: unknown }).message === "string" && (body as { question?: unknown }).question === undefined,
    ask,
  };
}

