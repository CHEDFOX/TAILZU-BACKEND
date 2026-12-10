/**
 * TALK'S LIVE CONVERSATION: ITS DOORS (botsBots/talkLive.ts holds the session; it is held on Talk itself,
 * experience/bots/screens/bots/talkVoice.ts; docs/talk-door.md section 6e).
 *
 *   GET  /v1/botsapp/talk/live                        -> { state }          the phone's `viewPath`: how the last live part ended
 *   POST /v1/botsapp/talk/live/:who/:tz { sdp, resume? }  -> { sdp, maxSec } the SDP exchange, as the shipped phone sends it
 *   POST /v1/botsapp/talk/live/:who/:tz/ready         -> { ok }             the phone is connected: a hello of a few words
 *   POST /v1/botsapp/talk/live/:who/:tz/stop          -> { ok }             parked: the app went behind, the screen went, or a pause
 *   POST /v1/botsapp/talk/live { sdp, resume?, in?, tz? }, /live/ready, /live/stop   the same, for a caller that can send a body
 *
 * WHY WHO AND THE CLOCK ARE IN THE PATH. The phone's voiceCall (app/src/sdui/voice/callRealtime.ts, shipped in 8.9.3) posts exactly
 * `{sdp, resume?}` to the path it was given and then `${path}/ready` and `${path}/stop`. A body field for the chosen bot would never be
 * sent, and a query string would end up in front of "/ready". So the screen writes `/live/<who>/<tz>`: `who` is "xobe" or one of the
 * person's bots, checked here against their own list as the door checks `in`; `tz` is the clock the screen was drawn for.
 *
 * The SDP exchange's checks run in this order, and the first that fails answers: the switch (and the server's key, and TALK_RT_ALLOW),
 * the AI permission, bots on, the bot named being theirs, one already live, the length used up (a resume only), this process's
 * capacity, the offer's size. NOTHING reaches OpenAI before the last one passes, and none of them looks at money. The phone takes any
 * non-200 as "carry on turn by turn", so a refusal here is never an error the person sees. Bodies and SDP are never logged.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { resolveUser, type AuthedUser } from "../../auth/supabase.js";
import type { BotChat } from "../../botsBots/chat.js";
import { onAiConsentOff } from "../../botsBots/planCallSeam.js";
import { talkLive, talkRealtimeFor, type Door } from "../../botsBots/talkLive.js";
import { TALK_ASK_HEADER, TALK_GOODBYE_LEAD_SEC, TALK_LIVE_MAX, whoOfPath } from "../../botsBots/talkLiveWords.js";
import { slashBots } from "../../botsBots/talkWords.js";
import { getConfig } from "../../config.js";
import { AI_CONSENT_CODE, AI_CONSENT_TEXT, aiAllowedFor } from "../../privacy/aiGate.js";
import { SDP_MAX } from "../../realtime/openaiCalls.js";
import type { BotsAreaDeps } from "./botsArea.js";

export const TALK_LIVE = "/v1/botsapp/talk/live";
/** The door Talk sends to (routes/bots/botsTalk.ts): the live conversation's one tool goes through it, as the person. */
const TALK_DOOR = "/v1/botsapp/talk";

type Body = Record<string, unknown>;
const bodyOf = (b: unknown): Body => (b && typeof b === "object" && !Array.isArray(b) ? (b as Body) : {});
const OFF = { code: "rt_off", message: "Live talking isn't switched on here." };

export function registerTalkLiveRoutes(app: FastifyInstance, deps: Pick<BotsAreaDeps, "rateLimit" | "bots">, o: { chat: BotChat | null }): void {
  const RL = { config: deps.rateLimit };
  const tight = (max: number) => ({ config: { rateLimit: { max: Math.min(max, deps.rateLimit.rateLimit.max), timeWindow: deps.rateLimit.rateLimit.timeWindow } } });
  const live = talkLive();

  /**
   * THE ONE TOOL'S WAY IN: Talk's own route, called in-process as the person, with mode "voice" (and `in` for a chosen bot). Its
   * handler is the only seam there is (it is a closure over the request, and itself goes through /v1/shell/ask the same way), so
   * calling it is what guarantees every rule of Talk applies, the pair of turns is kept by it, and nothing is answered twice. Its
   * write publishes Talk's live topic like any message's (live/writes.ts), so the thread on the phone keeps up. The mark says it came
   * from this conversation, so the door does not tell the conversation its own ask back (botsTalk.ts).
   */
  const door: Door = async (a) => {
    const r = await app.inject({
      method: "POST", url: TALK_DOOR,
      headers: { authorization: a.auth, "content-type": "application/json", [TALK_ASK_HEADER]: "ask" },
      payload: { message: a.message, mode: "voice", device: "phone", tz: a.tz, ...(a.in ? { in: a.in } : {}) },
    });
    let body: Body = {};
    try { body = bodyOf(r.body ? JSON.parse(r.body) : {}); } catch { body = {}; }
    return { status: r.statusCode, body };
  };
  live.wire({ chat: () => o.chat, door, log: app.log });
  // The person took their AI permission back: their live conversation ends at once.
  const offConsent = onAiConsentOff((userId) => live.stopFor(userId));
  app.addHook("onClose", async () => { offConsent(); await live.closeAll(); });

  const authOf = (req: FastifyRequest): string => String(req.headers["authorization"] ?? "");
  const who = async (req: FastifyRequest, reply: FastifyReply): Promise<AuthedUser | null> => {
    const user = await resolveUser(req.headers["authorization"]).catch(() => null);
    if (!user) { void reply.code(401).send({ code: "unauthorized", message: "Missing or invalid token" }); return null; }
    return user;
  };
  const fail = (req: FastifyRequest, reply: FastifyReply, err: unknown): FastifyReply => {
    req.log.error({ err: (err as Error)?.name }, "talk live: request failed");
    return reply.code(500).send({ code: "failed", message: "Couldn't do that just now." });
  };

  /** One of the person's own bots, as "/" offers them (talkWords.ts slashBots); "" is Xobe. Null: not one of theirs. */
  const botOf = async (userId: string, slug: string): Promise<{ slug: string; name: string } | null | undefined> => {
    if (!slug) return undefined;
    if (!deps.bots) return null;
    const mine = slashBots(await deps.bots.list(userId).catch(() => []));
    const b = mine.find((x) => x.slug === slug);
    return b ? { slug: b.slug, name: b.name } : null;
  };

  /** The SDP exchange, with its ordered checks. */
  const start = async (req: FastifyRequest, reply: FastifyReply, where: { in: string; tz: number } | null) => {
    const user = await who(req, reply);
    if (!user) return reply;
    try {
      if (!talkRealtimeFor(user.id)) return reply.code(404).send(OFF);
      if (!(await aiAllowedFor(user.id))) return reply.code(403).send({ code: AI_CONSENT_CODE, message: AI_CONSENT_TEXT });
      if (!deps.bots || !o.chat) return reply.code(404).send({ code: "bots_off", message: "Bots are not switched on." });
      const body = bodyOf(req.body);
      const fromBody = typeof body.in === "string" ? body.in.trim().toLowerCase() : "";
      const tzBody = typeof body.tz === "number" && Number.isFinite(body.tz) ? Math.max(-720, Math.min(840, Math.round(body.tz))) : 330;
      const at = where ?? { in: fromBody === "talk" || fromBody === "tailzu" || fromBody === "xobe" ? "" : fromBody, tz: tzBody };
      const bot = await botOf(user.id, at.in);
      if (bot === null) return reply.code(404).send({ code: "not_found", message: "That bot isn't one of yours." });
      // Live here, or half-way through starting: `start` claims its slot again before its first await.
      if (live.busy(user.id)) return reply.code(409).send({ code: "rt_live", message: "A live conversation is already on." });
      const resume = body.resume === true;
      // The conversation's live time is used up: it carries on turn by turn. Technical safety, not a money cap.
      if (resume && live.usedFor(user.id) >= getConfig().TALK_RT_MAX_SEC - TALK_GOODBYE_LEAD_SEC) {
        return reply.code(409).send({ code: "rt_max_len", message: "This conversation carries on as it is." });
      }
      // This process's capacity. The Guard's limiter is not used: a permit held for a whole conversation would starve the shared slots.
      if (live.count() >= TALK_LIVE_MAX) return reply.code(503).send({ code: "rt_busy", message: "Try again in a moment." });
      const sdp = typeof body.sdp === "string" ? body.sdp : "";
      if (!sdp.trim() || sdp.length > SDP_MAX) return reply.code(400).send({ code: "bad_request", message: "That offer isn't one." });
      const out = await live.start(user, authOf(req), { sdp, resume, bot: bot ?? null, tz: at.tz });
      if ("status" in out) return reply.code(out.status).send({ code: out.code, message: out.message });
      return reply.header("cache-control", "no-store").send(out);
    } catch (err) { return fail(req, reply, err); }
  };

  /** ready and stop, in either form. `stop` always parks, the switch on or off: a hang-up must always work. */
  const ready = async (req: FastifyRequest, reply: FastifyReply) => {
    const user = await who(req, reply);
    if (!user) return reply;
    if (!talkRealtimeFor(user.id)) return reply.code(404).send(OFF);
    try { return reply.send(await live.ready(user, authOf(req))); } catch (err) { return fail(req, reply, err); }
  };
  const stop = async (req: FastifyRequest, reply: FastifyReply) => {
    const user = await who(req, reply);
    if (!user) return reply;
    try { await live.park(user.id, authOf(req)); return reply.send({ ok: true }); } catch (err) { return fail(req, reply, err); }
  };
  const pathWhere = (req: FastifyRequest): { in: string; tz: number } | null => {
    const p = req.params as { who?: unknown; tz?: unknown };
    return whoOfPath(p.who, p.tz);
  };
  const notFound = (reply: FastifyReply) => reply.code(404).send({ code: "not_found", message: "Not found." });

  app.get(TALK_LIVE, RL, async (req, reply) => {
    const user = await who(req, reply);
    if (!user) return reply;
    if (!talkRealtimeFor(user.id)) return reply.code(404).send(OFF);
    return reply.header("cache-control", "no-store").send(live.view(user.id, authOf(req)));
  });

  app.post(TALK_LIVE, tight(6), (req, reply) => start(req, reply, null));
  app.post(`${TALK_LIVE}/ready`, tight(10), ready);
  app.post(`${TALK_LIVE}/stop`, RL, stop);

  app.post(`${TALK_LIVE}/:who/:tz`, tight(6), async (req, reply) => {
    const where = pathWhere(req);
    if (!where) return notFound(reply);
    return start(req, reply, where);
  });
  app.post(`${TALK_LIVE}/:who/:tz/ready`, tight(10), async (req, reply) => (pathWhere(req) ? ready(req, reply) : notFound(reply)));
  app.post(`${TALK_LIVE}/:who/:tz/stop`, RL, async (req, reply) => (pathWhere(req) ? stop(req, reply) : notFound(reply)));
}
