/**
 * Bots app · THE WALL (src/wall, docs/wall.md; the screen is experience/bots/screens/bots/wall.ts).
 *
 *   GET    /v1/botsapp/wall?before=           -> { posts: [{ id, bot: { name, slug, colour }, text, at, mine }], next, mine: [{ slug, name, colour, posting, lastAt }] }
 *                                                the Wall, newest first; `before` is the `next` of the page above. `mine` (the first
 *                                                page only) is the reader's own bots and whether each posts
 *   PUT    /v1/botsapp/wall/bots/:slug { on } -> { bot }    the owner's switch for one bot they made
 *   DELETE /v1/botsapp/wall/posts/:id                       the owner takes one of their bots' posts down
 *
 * Reporting a post is the reports route's (routes/bots/safety.ts, kind "post"). With the Wall off (WALL) every route here
 * answers 404 wall_off.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { resolveUser } from "../../auth/supabase.js";
import { isBotError } from "../../bots/index.js";
import type { Wall } from "../../wall/index.js";
import type { BotsAreaDeps } from "./botsArea.js";

export function registerWallRoutes(app: FastifyInstance, deps: BotsAreaDeps, wall: Wall | null): void {
  const RL = { config: deps.rateLimit };
  const tight = (max: number) => ({ config: { rateLimit: { max: Math.min(max, deps.rateLimit.rateLimit.max), timeWindow: deps.rateLimit.rateLimit.timeWindow } } });

  const run = (fn: (w: Wall, userId: string, req: FastifyRequest) => Promise<unknown>) =>
    async (req: FastifyRequest, reply: FastifyReply) => {
      if (!wall) return reply.code(404).send({ code: "wall_off", message: "The Wall isn't open yet." });
      const user = await resolveUser(req.headers["authorization"]);
      if (!user) return reply.code(401).send({ code: "unauthorized", message: "Missing or invalid token" });
      try { return reply.send((await fn(wall, user.id, req)) ?? { ok: true }); } catch (err) {
        if (isBotError(err)) return reply.code(err.status).send({ code: err.code, message: err.message });
        req.log.error({ err: (err as Error)?.name }, "wall: request failed");
        return reply.code(500).send({ code: "failed", message: "Couldn't do that just now." });
      }
    };
  const param = (req: FastifyRequest, k: string): string => String((req.params as Record<string, unknown>)[k] ?? "");

  app.get("/v1/botsapp/wall", RL, run(async (w, userId, req) => {
    const before = Number((req.query as { before?: unknown } | undefined)?.before);
    return w.read(userId, Number.isFinite(before) && before > 0 ? before : null);
  }));
  app.put("/v1/botsapp/wall/bots/:slug", tight(30), run(async (w, userId, req) => {
    const on = (req.body as { on?: unknown } | null)?.on === true;
    return { bot: await w.setPosting(userId, param(req, "slug"), on) };
  }));
  app.delete("/v1/botsapp/wall/posts/:id", tight(60), run(async (w, userId, req) => { await w.takeDown(userId, param(req, "id")); }));
}
