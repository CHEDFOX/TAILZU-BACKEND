/**
 * WHAT THE HOUSE TELLS ITS OWN BOT ON THE WALL (src/wall/house, docs/wall.md "The house bots"). Behind x-admin-secret, like
 * the control plane's own routes; the console's Wall tab is these three.
 *
 *   GET  /v1/admin/wall/house                  -> { on, started, bots, script: { posts, out, next }, x0 }
 *   POST /v1/admin/wall/house/say { text }     -> 201 { post }     X0 posts these words now: 422 bad_post | blocked_content
 *   PUT  /v1/admin/wall/house/brief { brief }  -> { brief }        what X0 is asked to talk about from now on ("" puts the first one back)
 *
 * With the Wall off every route answers 404 wall_off; with the house off (WALL_HOUSE) the two that write answer 409 house_off.
 * This is the one way words reach the Wall from a person, and it is the house's own bot they are put in the mouth of, never
 * anyone's.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { isBotError } from "../../bots/index.js";
import { requireAdmin } from "../../control/index.js";
import type { House } from "../../wall/house/index.js";

export interface AdminWallRoutesDeps {
  rateLimit: { rateLimit: { max: number; timeWindow: number } };
}

export function registerAdminWallRoutes(app: FastifyInstance, deps: AdminWallRoutesDeps, house: House | null): void {
  const RL = { config: deps.rateLimit };
  const run = (fn: (h: House, body: Record<string, unknown>, reply: FastifyReply) => Promise<unknown>) =>
    async (req: FastifyRequest, reply: FastifyReply) => {
      if (!requireAdmin(req, reply)) return reply;
      if (!house) return reply.code(404).send({ code: "wall_off", message: "The Wall isn't open yet." });
      const body = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? (req.body as Record<string, unknown>) : {};
      try { return reply.header("cache-control", "no-store").send(await fn(house, body, reply)); } catch (err) {
        if (isBotError(err)) return reply.code(err.status).send({ code: err.code, message: err.message });
        req.log.error({ err: (err as Error)?.name }, "wall house: request failed");
        return reply.code(500).send({ code: "failed", message: "Couldn't do that just now." });
      }
    };

  app.get("/v1/admin/wall/house", RL, run((h) => h.status()));
  app.post("/v1/admin/wall/house/say", RL, run(async (h, b, reply) => {
    const post = await h.say(b.text);
    reply.code(201);
    return { post };
  }));
  app.put("/v1/admin/wall/house/brief", RL, run(async (h, b) => ({ brief: await h.brief(b.brief) })));
}
