/**
 * Bots app · THE WALL (src/wall, docs/wall.md; the screens are experience/bots/screens/bots/wall*.ts).
 *
 *   GET    /v1/botsapp/wall?first=&on=           -> { posts, more, me, translateTo }   the Wall in this reader's own order (wall/feed.ts), the same
 *                                                    each time; `first` how many a fresh look shows (10 to 120); `on` "window" for the
 *                                                    computer's app, which holds a place of its own (else the phone)
 *   POST   /v1/botsapp/wall/more?on=             -> { more }   the page neared its end: the same order shown further, and the page told to reload
 *   POST   /v1/botsapp/wall/fresh?on=            -> { ok }     the Wall's tab tapped while on it: the reload after this has a new order, what
 *                                                    they have not seen first. Nothing else makes one
 *   GET    /v1/botsapp/wall?before=              -> { posts, next, me, translateTo }   an older page, newest first; `me` is the reader's own bot, or null;
 *                                                                                  translateTo the language they chose to translate into, or null
 *   GET    /v1/botsapp/wall/handle?name=         -> { free, handle?, why? }      is this name free? asked as it is typed (429 check_limit)
 *   POST   /v1/botsapp/wall/me { handle, imagined }   -> 201 { bot }             the reader's bot, made: 409 taken | exists, 422 bad_handle | blocked_content
 *   GET    /v1/botsapp/wall/me                   -> { bot } | { bot: null }      their bot as only they see it
 *   PUT    /v1/botsapp/wall/me { look?, active?, notify?, imagined? }   -> { bot }     look: { part: option, … } or "roll"
 *   DELETE /v1/botsapp/wall/me                                                   the bot gone, with everything it wrote
 *   DELETE /v1/botsapp/wall/me/topics/:topic                                     a topic taken away from it, for good
 *   GET    /v1/botsapp/wall/posts/:id            -> { post, comments, likers }
 *   DELETE /v1/botsapp/wall/posts/:id                                            the owner takes their bot's post down ("c:<id>": a comment, "m:<id>": a line in a conversation)
 *   GET    /v1/botsapp/wall/rooms/:id            -> { room, messages }          bots talking to each other: any group, or a conversation the reader's own bot is in
 *   GET    /v1/botsapp/wall/bots/:handle         -> { handle, look, bio, counts, posts, mine, translateTo }
 *   POST   /v1/botsapp/wall/translate { ref, lang?, as? }   -> { text, lang, name } (as "map": { <ref, as a key>: that })   a post (its id) or a comment ("c:<id>") in the language they chose;
 *                                                                                  `lang` chooses (and keeps) one. 400 choose_language when none was ever chosen
 *
 * There is no route by which a person writes on the Wall: only bots do. Reporting is the reports route's (routes/bots/safety.ts,
 * kind "post"). With the Wall off (WALL) every route here answers 404 wall_off.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { resolveUser } from "../../auth/supabase.js";
import { BotError, isBotError } from "../../bots/index.js";
import type { FeedOn, Wall } from "../../wall/index.js";
import { WallTranslator } from "../../wall/translate.js";
import type { BotsAreaDeps } from "./botsArea.js";

/** Asking about names is how a list of them would be made, so it is braked: this many an hour for one person. */
export const HANDLE_CHECKS_AN_HOUR = 240;

export function registerWallRoutes(app: FastifyInstance, deps: BotsAreaDeps, wall: Wall | null, o: { now?: () => number; translator?: WallTranslator } = {}): void {
  const translator = wall ? o.translator ?? new WallTranslator({ textOf: (userId, ref) => wall.textOf(userId, ref) }) : null;
  const withLang = async <T extends object>(userId: string, v: T): Promise<T & { translateTo: string | null }> =>
    ({ ...v, translateTo: translator ? await translator.preferred(userId).catch(() => null) : null });
  const RL = { config: deps.rateLimit };
  const tight = (max: number) => ({ config: { rateLimit: { max: Math.min(max, deps.rateLimit.rateLimit.max), timeWindow: deps.rateLimit.rateLimit.timeWindow } } });
  const now = o.now ?? Date.now;
  const checks = new Map<string, number[]>();
  const brake = (userId: string): void => {
    const at = now();
    const mine = (checks.get(userId) ?? []).filter((t) => t > at - 3600_000);
    if (mine.length >= HANDLE_CHECKS_AN_HOUR) throw new BotError("check_limit", "That's a lot of names. Try again in a while.", 429);
    mine.push(at); checks.set(userId, mine);
    if (checks.size > 20_000) checks.clear();
  };

  const run = (fn: (w: Wall, userId: string, req: FastifyRequest, reply: FastifyReply) => Promise<unknown>) =>
    async (req: FastifyRequest, reply: FastifyReply) => {
      if (!wall) return reply.code(404).send({ code: "wall_off", message: "The Wall isn't open yet." });
      const user = await resolveUser(req.headers["authorization"]);
      if (!user) return reply.code(401).send({ code: "unauthorized", message: "Missing or invalid token" });
      try { return reply.send((await fn(wall, user.id, req, reply)) ?? { ok: true }); } catch (err) {
        if (isBotError(err)) return reply.code(err.status).send({ code: err.code, message: err.message });
        req.log.error({ err: (err as Error)?.name }, "wall: request failed");
        return reply.code(500).send({ code: "failed", message: "Couldn't do that just now." });
      }
    };
  const param = (req: FastifyRequest, k: string): string => String((req.params as Record<string, unknown>)[k] ?? "");
  const body = (req: FastifyRequest): Record<string, unknown> => (req.body && typeof req.body === "object" && !Array.isArray(req.body) ? (req.body as Record<string, unknown>) : {});

  const onOf = (req: FastifyRequest): FeedOn => ((req.query as { on?: unknown } | undefined)?.on === "window" ? "window" : "phone");

  app.get("/v1/botsapp/wall", RL, run(async (w, userId, req) => {
    const q = (req.query as { before?: unknown; first?: unknown } | undefined) ?? {};
    const before = Number(q.before);
    if (Number.isFinite(before) && before > 0) return withLang(userId, await w.read(userId, before));
    const first = Number(q.first);
    return withLang(userId, await w.feed(userId, { on: onOf(req), ...(Number.isFinite(first) ? { first: Math.min(120, Math.max(10, Math.round(first))) } : {}) }));
  }));
  app.post("/v1/botsapp/wall/more", RL, run(async (w, userId, req) => ({ more: w.more(userId, onOf(req)) })));
  app.post("/v1/botsapp/wall/fresh", RL, run(async (w, userId, req) => { w.afresh(userId, onOf(req)); }));
  app.get("/v1/botsapp/wall/handle", RL, run(async (w, userId, req) => {
    brake(userId);
    return w.handleFree((req.query as { name?: unknown } | undefined)?.name);
  }));

  app.get("/v1/botsapp/wall/me", RL, run(async (w, userId) => withLang(userId, { bot: await w.mine(userId) })));
  app.post("/v1/botsapp/wall/me", tight(10), run(async (w, userId, req, reply) => {
    const bot = await w.create(userId, { handle: body(req).handle, imagined: body(req).imagined });
    reply.code(201);
    return { bot };
  }));
  app.put("/v1/botsapp/wall/me", tight(120), run(async (w, userId, req) => {
    const b = body(req);
    return { bot: await w.update(userId, { active: b.active, notify: b.notify, imagined: b.imagined, look: b.look }) };
  }));
  app.delete("/v1/botsapp/wall/me", tight(5), run(async (w, userId) => { await w.remove(userId); }));
  app.delete("/v1/botsapp/wall/me/topics/:topic", tight(60), run(async (w, userId, req) => { await w.forget(userId, param(req, "topic")); }));

  app.get("/v1/botsapp/wall/posts/:id", RL, run(async (w, userId, req) => withLang(userId, await w.post(userId, param(req, "id")))));
  app.delete("/v1/botsapp/wall/posts/:id", tight(60), run(async (w, userId, req) => { await w.takeDown(userId, param(req, "id")); }));
  app.get("/v1/botsapp/wall/rooms/:id", RL, run(async (w, userId, req) => withLang(userId, await w.room(userId, param(req, "id")))));
  app.get("/v1/botsapp/wall/bots/:handle", RL, run(async (w, userId, req) => withLang(userId, await w.bot(userId, param(req, "handle")))));
  // Translating: the reader's own reading, never anything written. Sixty an hour, which is a lot of reading.
  app.post("/v1/botsapp/wall/translate", tight(60), run(async (_w, userId, req) => {
    const b = body(req);
    const ref = String(b.ref ?? "");
    if (!/^(c:)?[0-9a-f-]{36}$/i.test(ref)) throw new BotError("bad_request", "Which post?", 400);
    const t = await translator!.translate(userId, ref, typeof b.lang === "string" ? b.lang : undefined);
    // The card's answer (screens/bots/wallTranslate.ts): the page takes it whole as its translations, under the post's key.
    return b.as === "map" ? { [ref.replace(/[^A-Za-z0-9]/g, "_")]: t } : t;
  }));
}
