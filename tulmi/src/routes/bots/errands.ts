/**
 * THE JOBS X0 IS DOING, FROM ITS CARD IN TALK (src/errands, docs/errands.md). Each answers 404 errands_off while ERRANDS is off.
 *
 *   POST /v1/errands/:id/stop            stop it, and put away what it asked
 *   POST /v1/errands/:id/again           what failed is done again, from where it failed; what was done stays done
 *   POST /v1/errands/:id/yes {tasks}     one yes to the changes that were shown together
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { resolveUser } from "../../auth/supabase.js";
import type { Errands } from "../../errands/index.js";

const ID = /^[0-9a-f-]{36}$/;

export function registerErrandRoutes(app: FastifyInstance, deps: { rateLimit: { rateLimit: { max: number; timeWindow: number } }; errands: Errands | null }): void {
  const RL = { config: deps.rateLimit };
  const who = async (req: FastifyRequest, reply: FastifyReply): Promise<{ userId: string; id: string; e: Errands } | null> => {
    if (!deps.errands) { void reply.code(404).send({ code: "errands_off", message: "That isn't switched on." }); return null; }
    const user = await resolveUser(req.headers["authorization"]).catch(() => null);
    if (!user) { void reply.code(401).send({ code: "unauthorized", message: "Missing or invalid token" }); return null; }
    const id = (req.params as { id?: string }).id ?? "";
    if (!ID.test(id)) { void reply.code(404).send({ code: "not_found", message: "That isn't there any more." }); return null; }
    return { userId: user.id, id, e: deps.errands };
  };
  const failed = (req: FastifyRequest, reply: FastifyReply, err: unknown): FastifyReply => {
    req.log.error({ err: (err as Error)?.message }, "errands: request failed");
    return reply.code(500).send({ code: "failed", message: "Couldn't do that just now." });
  };

  app.post("/v1/errands/:id/stop", RL, async (req, reply) => {
    const w = await who(req, reply);
    if (!w) return reply;
    try {
      return (await w.e.stop(w.userId, w.id)) ? reply.send({ ok: true }) : reply.code(409).send({ code: "over", message: "That had already ended." });
    } catch (err) { return failed(req, reply, err); }
  });

  app.post("/v1/errands/:id/again", RL, async (req, reply) => {
    const w = await who(req, reply);
    if (!w) return reply;
    try {
      return (await w.e.again(w.userId, w.id)) ? reply.send({ ok: true }) : reply.code(409).send({ code: "nothing_to_do", message: "There is nothing left of it to try again." });
    } catch (err) {
      // A plan's or a day's limit says so in words of its own.
      const e = err as { status?: number; code?: unknown; message?: string };
      if (typeof e.status === "number" && e.status >= 400 && e.status < 500) return reply.code(e.status).send({ code: typeof e.code === "string" ? e.code : "not_now", message: e.message ?? "Not just now." });
      return failed(req, reply, err);
    }
  });

  app.post("/v1/errands/:id/yes", RL, async (req, reply) => {
    const w = await who(req, reply);
    if (!w) return reply;
    const tasks = (req.body as { tasks?: unknown } | null)?.tasks;
    const ids = Array.isArray(tasks) ? tasks.filter((t): t is string => typeof t === "string").slice(0, 20) : [];
    try {
      return (await w.e.yes(w.userId, w.id, ids)) ? reply.send({ ok: true }) : reply.code(409).send({ code: "not_waiting", message: "Those were already answered." });
    } catch (err) { return failed(req, reply, err); }
  });
}
