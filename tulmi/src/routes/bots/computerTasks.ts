/**
 * A JOB FOR ONE OF THEIR COMPUTERS, FROM ITS CARD ON THE PHONE (src/computer; the computer's own side is /v1/surface/tasks).
 *
 *   POST /v1/computer/tasks/:id/on { computer }    the computer they picked for it: it starts there now, or once that one is on. { online, where }
 */
import type { FastifyInstance } from "fastify";
import { resolveUser } from "../../auth/supabase.js";
import { computerTasks } from "../../computer/index.js";
import { unauthorized } from "../../http/helpers.js";

const ID = /^[0-9a-f-]{36}$/i;

export function registerComputerTaskRoutes(app: FastifyInstance, deps: { rateLimit: { rateLimit: { max: number; timeWindow: number } } }): void {
  app.post("/v1/computer/tasks/:id/on", { config: deps.rateLimit }, async (req, reply) => {
    const user = await resolveUser(req.headers["authorization"]);
    if (!user) return unauthorized(reply);
    const id = (req.params as { id?: string }).id ?? "", computer = String((req.body as { computer?: unknown } | null)?.computer ?? "").toLowerCase();
    if (!ID.test(id) || !ID.test(computer)) return reply.code(400).send({ code: "bad_request", message: "Which computer?" });
    const r = await computerTasks().choose(user.id, id, computer);
    return r ? reply.send(r) : reply.code(409).send({ code: "not_waiting", message: "That isn't waiting for a computer any more." });
  });
}
