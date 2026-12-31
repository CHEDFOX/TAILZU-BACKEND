/**
 * YOUR PORTRAIT (src/portrait, docs/portrait.md): what X0 understands of how a person works, theirs to read, change and take out. Signed in;
 * only ever your own. While PERSON_PORTRAIT is off every one of these is 404 portrait_off.
 *
 *   GET    /v1/bots/you/portrait              -> { on, held, making, total, countedAt, parts: [{ part, lines }] }
 *   PUT    /v1/bots/you/portrait/use          { on } -> the same    their own yes, or no: made and used, or neither
 *   POST   /v1/bots/you/portrait/lines        { part, text } -> { line }   a line of their own
 *   PUT    /v1/bots/you/portrait/lines/:id    { text } -> { line }         one put right: it is theirs from then on
 *   DELETE /v1/bots/you/portrait/lines/:id    -> { ok }                    one taken out, and not made again from the same things
 *   DELETE /v1/bots/you/portrait              -> { ok }                    all of it, and the switch off
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { resolveUser } from "../../auth/supabase.js";
import { LINE_ID, PortraitError, portraits, type Portraits } from "../../portrait/index.js";
import type { BotsAreaDeps } from "./botsArea.js";

export const PORTRAIT_PATH = "/v1/bots/you/portrait";

const bodyOf = (b: unknown): Record<string, unknown> => (b && typeof b === "object" && !Array.isArray(b) ? (b as Record<string, unknown>) : {});

export function registerYouPortraitRoutes(app: FastifyInstance, deps: Pick<BotsAreaDeps, "rateLimit">, o: { portraits?: () => Portraits | null } = {}): void {
  const RL = { config: deps.rateLimit };
  const service = o.portraits ?? portraits;

  const run = (fn: (p: Portraits, userId: string, req: FastifyRequest) => Promise<unknown>) => async (req: FastifyRequest, reply: FastifyReply) => {
    const user = await resolveUser(req.headers["authorization"]);
    if (!user) return reply.code(401).send({ code: "unauthorized", message: "Missing or invalid token" });
    const p = service();
    if (!p) return reply.code(404).send({ code: "portrait_off", message: "The portrait isn't switched on here." });
    try {
      return await reply.header("cache-control", "no-store").send(await fn(p, user.id, req));
    } catch (err) {
      if (err instanceof PortraitError) return reply.code(err.status).send({ code: err.code, message: err.message });
      req.log.error({ err: (err as Error)?.name }, "your portrait: request failed");
      return reply.code(500).send({ code: "failed", message: "Couldn't do that just now." });
    }
  };
  const idOf = (req: FastifyRequest): string => {
    const id = String((req.params as Record<string, unknown>).id ?? "");
    if (!LINE_ID.test(id)) throw new PortraitError(404, "not_found", "That line isn't there any more.");
    return id;
  };

  app.get(PORTRAIT_PATH, RL, run((p, userId) => { p.touch(userId); return p.view(userId); }));
  app.put(`${PORTRAIT_PATH}/use`, RL, run((p, userId, req) => p.use(userId, bodyOf(req.body).on)));
  app.post(`${PORTRAIT_PATH}/lines`, RL, run(async (p, userId, req) => {
    const b = bodyOf(req.body);
    const { at: _at, ...line } = await p.add(userId, b.part, b.text);
    void _at;
    return { line };
  }));
  app.put(`${PORTRAIT_PATH}/lines/:id`, RL, run(async (p, userId, req) => {
    const { at: _at, ...line } = await p.edit(userId, idOf(req), bodyOf(req.body).text);
    void _at;
    return { line };
  }));
  app.delete(`${PORTRAIT_PATH}/lines/:id`, RL, run(async (p, userId, req) => { await p.forget(userId, idOf(req)); return { ok: true }; }));
  app.delete(PORTRAIT_PATH, RL, run(async (p, userId) => { await p.erase(userId); return { ok: true }; }));
}
