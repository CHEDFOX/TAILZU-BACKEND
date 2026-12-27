/**
 * TALK'S LIVE CONVERSATION: ITS DOORS (botsBots/talkLive.ts holds the session; it is held on Talk itself,
 * experience/bots/screens/bots/talkVoice.ts; docs/talk-door.md section 6e).
 *
 *   GET  /v1/botsapp/talk/live                        -> { state }          the phone's `viewPath`: how the last live part ended
 *   POST /v1/botsapp/talk/live/:who/:tz { sdp, resume? }  -> { sdp, maxSec } the SDP exchange, as the shipped phone sends it
 *   POST /v1/botsapp/talk/live/:who/:tz/ready         -> { ok }             the phone is connected: a hello of a few words
 *   POST /v1/botsapp/talk/live/:who/:tz/stop          -> { ok }             parked: the app went behind, the screen went, or a pause
 *   GET    /v1/botsapp/talk/calls/pic/<key>?exp=&sig=   a picture kept of a video call (botsBots/callKeep.ts), by its signed link
 *   DELETE /v1/botsapp/talk/calls/:id                   -> { ok }   a video call and its pictures. It is read through Activities (GET …/activities/item)
 *   POST /v1/botsapp/talk/live { sdp, resume?, in?, tz? }, /live/ready, /live/stop   the same, for a caller that can send a body
 *
 * WHY WHO AND THE CLOCK ARE IN THE PATH. The phone's voiceCall (app/src/sdui/voice/callRealtime.ts, shipped in 8.9.3) posts exactly
 * `{sdp, resume?}` to the path it was given and then `${path}/ready` and `${path}/stop`. A body field for the chosen bot would never be
 * sent, and a query string would end up in front of "/ready". So the screen writes `/live/<who>/<tz>`: `who` is "xobe" or one of the
 * person's bots, checked here against their own list as the door checks `in`; `tz` is the clock the screen was drawn for.
 *
 * The SDP exchange's checks run in this order, and the first that fails answers: the switch (and the server's key, and TALK_RT_ALLOW),
 * the AI permission, the plan's month (what it costs is the person's own use), bots on, the bot named being theirs, one already live, the length used up (a resume only), this process's
 * capacity, the offer's size. NOTHING reaches OpenAI before the last one passes,. The phone takes any
 * non-200 as "carry on turn by turn", so a refusal here is never an error the person sees. Bodies and SDP are never logged.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { resolveUser, type AuthedUser } from "../../auth/supabase.js";
import { chargeUsd, fileEngines, sttUsd } from "../../usage/cost.js";
import { enforceQuota, quotaBody, quotaHeaders, usageRefusal } from "../../usage/metering.js";
import { CALL_PIC_PATH, callKeep, TALK_CALLS } from "../../botsBots/callKeep.js";
import type { BotChat } from "../../botsBots/chat.js";
import { isCallPicKey, verifyMedia } from "../../cinema/media.js";
import { onAiConsentOff } from "../../botsBots/planCallSeam.js";
import { talkLive, talkRealtimeFor, type Door } from "../../botsBots/talkLive.js";
import { TALK_ASK_HEADER, TALK_GOODBYE_LEAD_SEC, TALK_LIVE_MAX, wakeOf, whoOfPath } from "../../botsBots/talkLiveWords.js";
import { transcribe } from "../../pipeline/stt.js";
import { asPerson } from "../../privacy/aiGate.js";
import type { AudioFormat } from "../../../../shared/types/api.js";
import { slashBots } from "../../botsBots/talkWords.js";
import { getConfig } from "../../config.js";
import { AI_CONSENT_CODE, AI_CONSENT_TEXT, aiAllowedFor } from "../../privacy/aiGate.js";
import { SDP_MAX } from "../../realtime/openaiCalls.js";
import { COMMON, inFolder, run } from "../../cinema/ffmpeg.js";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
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
  const start = async (req: FastifyRequest, reply: FastifyReply, where: { in: string; tz: number } | null, video = false) => {
    const user = await who(req, reply);
    if (!user) return reply;
    // Whatever it answers is kept a moment (TalkLive noteTry): a call that falls back can then say why, with no app update.
    const sent = reply.send.bind(reply);
    reply.send = ((body?: unknown) => {
      const ok = reply.statusCode < 400;
      const why = !ok && body && typeof body === "object" ? String((body as { message?: unknown }).message ?? "") : "";
      try { live.noteTry(user.id, ok, why || (ok ? undefined : `it was refused (${reply.statusCode})`)); } catch { /* only a note */ }
      return sent(body);
    }) as typeof reply.send;
    try {
      if (!talkRealtimeFor(user.id)) return reply.code(404).send(OFF);
      if (!(await aiAllowedFor(user.id))) return reply.code(403).send({ code: AI_CONSENT_CODE, message: AI_CONSENT_TEXT });
      const quota = await enforceQuota(user);
      if (quota) return reply.code(429).headers(quotaHeaders(quota)).send(quotaBody(quota));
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
      const out = await live.start(user, authOf(req), { sdp, resume, bot: bot ?? null, tz: at.tz, ...(video ? { video: true } : {}) });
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

  // THE VIDEO CALL (docs/talk-door.md "Video call"): the same live conversation with Xobe, with the look and show tools, and the
  // pictures the person shows it. The phone posts its offer to TALK_VIDEO/<tz>, then …/ready and …/stop, as for Talk's own.
  const tzOf = (req: FastifyRequest): number | null => {
    const n = Number((req.params as { tz?: unknown }).tz);
    return Number.isFinite(n) && n >= -720 && n <= 840 ? Math.round(n) : null;
  };
  app.post(`${TALK_VIDEO}/:tz`, tight(6), async (req, reply) => {
    const tz = tzOf(req);
    return tz === null ? notFound(reply) : start(req, reply, { in: "", tz }, true);
  });
  app.post(`${TALK_VIDEO}/:tz/ready`, tight(10), async (req, reply) => (tzOf(req) === null ? notFound(reply) : ready(req, reply)));
  app.post(`${TALK_VIDEO}/:tz/stop`, RL, async (req, reply) => (tzOf(req) === null ? notFound(reply) : stop(req, reply)));
  // "HEY XO" (docs/talk-door.md): a few seconds the phone heard someone speak while Talk was open and listening. Heard, checked for the
  // wake phrase (talkLiveWords.ts wakeOf), and forgotten: nothing of it is kept or logged. Called: what came with it waits for the live
  // conversation the phone starts next, which answers it.
  app.post(TALK_WAKE, tight(40), async (req, reply) => {
    const user = await who(req, reply);
    if (!user) return reply;
    if (!talkRealtimeFor(user.id)) return reply.code(404).send(OFF);
    if (!(await aiAllowedFor(user.id))) return reply.code(403).send({ code: AI_CONSENT_CODE, message: AI_CONSENT_TEXT });
    let audio: Buffer | null = null;
    let format: AudioFormat = "m4a";
    try {
      for await (const part of req.parts({ limits: { fileSize: WAKE_UPLOAD_MAX, files: 1, fields: 4 } })) {
        if (part.type === "file") {
          const ext = String(part.filename ?? "").split(".").pop()?.toLowerCase();
          format = (["wav", "m4a", "webm", "mp3", "ogg"] as const).find((f) => f === ext) ?? "m4a";
          audio = await part.toBuffer();
        }
      }
    } catch {
      return reply.code(413).send({ code: "too_large", message: "That's longer than a call." });
    }
    if (!audio) return reply.code(400).send({ code: "bad_request", message: "Missing the audio." });
    if (await usageRefusal(user.id)) return reply.header("cache-control", "no-store").send({ wake: false });
    const names = deps.bots ? slashBots(await deps.bots.list(user.id).catch(() => [])).map((b) => b.name) : [];
    const heard = await asPerson(user.id, () => transcribe({ audio: audio!, format, vocabulary: ["Xo", "Xobe", "X0", ...names].join(", ") }))
      .then((r) => { chargeUsd(user.id, sttUsd(r.durationSeconds ?? 0, fileEngines()), "tailzu"); return r.text; }).catch(() => "");
    const w = wakeOf(heard, names);
    if (w.wake) live.woken(user.id, w.rest);
    return reply.header("cache-control", "no-store").send({ wake: w.wake, ...(w.wake && w.rest ? { said: w.rest } : {}) });
  });

  // A picture the person showed (uploadFile, pick "camera", field "file"): made small, then into the call.
  app.post(`${TALK_VIDEO}/frame`, tight(20), async (req, reply) => {
    const user = await who(req, reply);
    if (!user) return reply;
    if (!talkRealtimeFor(user.id)) return reply.code(404).send(OFF);
    let bytes: Buffer;
    try {
      const file = await req.file({ limits: { fileSize: FRAME_UPLOAD_MAX, files: 1 } });
      if (!file) return reply.code(400).send({ code: "bad_request", message: "Missing the picture." });
      bytes = await file.toBuffer();
    } catch {
      return reply.code(413).send({ code: "too_large", message: "That picture is too big." });
    }
    const small = await smallJpeg(bytes).catch(() => null);
    if (!small) return reply.code(400).send({ code: "bad_image", message: "That isn't a picture I can read." });
    // `?auto=1`: the camera's own picture, taken by itself every few seconds (kept for when Xobe looks); else one the person showed.
    const auto = (req.query as { auto?: unknown } | undefined)?.auto === "1";
    const out = live.frame(user.id, small, { auto });
    if ("status" in out) return reply.code(out.status).send({ code: out.code, message: out.message });
    return reply.send({ ok: true });
  });
  // WHAT IS KEPT OF A VIDEO CALL. Whether or not live talking is still on: what is theirs can always be seen and deleted.
  app.get(`${CALL_PIC_PATH}*`, RL, async (req, reply) => {
    const key = String((req.params as { "*"?: unknown })["*"] ?? "");
    const q = req.query as { exp?: string; sig?: string };
    if (!isCallPicKey(key) || !verifyMedia(key, q.exp, q.sig)) return reply.code(403).send({ code: "bad_link", message: "This link has expired. Open it again from the app." });
    const bytes = await callKeep().file(key).catch(() => null);
    if (!bytes) return reply.code(404).send({ code: "not_found", message: "That picture is gone." });
    return reply.header("content-type", "image/jpeg").header("cache-control", "private, max-age=3600").header("x-content-type-options", "nosniff").send(bytes);
  });
  app.delete(`${TALK_CALLS}/:id`, RL, async (req, reply) => {
    const user = await who(req, reply);
    if (!user) return reply;
    try {
      return (await callKeep().remove(user.id, String((req.params as { id?: unknown }).id ?? ""))) ? reply.send({ ok: true }) : reply.code(404).send({ code: "not_found", message: "No such call." });
    } catch (err) { return fail(req, reply, err); }
  });
  // Those past their thirty days go: now, and once a day.
  const sweep = (): void => { void callKeep().sweep().catch((err: unknown) => app.log.warn({ err: (err as Error)?.name }, "[talk] old video calls could not be swept")); };
  const first = setTimeout(sweep, 60_000), daily = setInterval(sweep, 86_400_000);
  first.unref?.(); daily.unref?.();
  app.addHook("onClose", async () => { clearTimeout(first); clearInterval(daily); });
  app.post(`${TALK_LIVE}/:who/:tz/stop`, RL, async (req, reply) => (pathWhere(req) ? stop(req, reply) : notFound(reply)));
}

/** Where the phone sends a burst of speech it heard while listening for the wake phrase. */
export const TALK_WAKE = "/v1/botsapp/talk/wake";
/** A burst is a few seconds: past this it is not one. */
export const WAKE_UPLOAD_MAX = 600 * 1024;

/** The video call's own paths (talkVoice.ts videoCall reads them). */
export const TALK_VIDEO = "/v1/botsapp/talk/video";
/** A phone's photo as it is taken (several MB); what goes into the call is made small first. */
export const FRAME_UPLOAD_MAX = 15 * 1024 * 1024;

/** A picture as the call takes it: a JPEG at most 1024 wide (ffmpeg, which reads the phone's JPEG and HEIC). Null when it is not one. */
export async function smallJpeg(bytes: Buffer): Promise<Buffer | null> {
  if (bytes.length < 100) return null;
  return inFolder(async (dir) => {
    const src = join(dir, "in"), out = join(dir, "out.jpg");
    await writeFile(src, bytes);
    const r = await run("ffmpeg", [...COMMON, "-i", src, "-vf", "scale='min(1024,iw)':-2", "-frames:v", "1", "-q:v", "5", "-y", out], 30_000);
    if (r.code !== 0) return null;
    const jpg = await readFile(out);
    return jpg.length > 100 ? jpg : null;
  });
}
