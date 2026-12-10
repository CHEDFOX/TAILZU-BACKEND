/**
 * Bots app · THE TYPE BOX REMEMBERS (src/drafts/store.ts, docs/drafts.md).
 *
 *   GET /v1/botsapp/drafts/:box              -> { value, at }   what is kept in that box: a string, an object of strings or null; at its time
 *                                                               (ms, the server's clock). Nothing kept, no table yet, a read error: { value: null, at: 0 }
 *   PUT /v1/botsapp/drafts/:box { value, from? } -> { at }      keeps it, then tells that person's other devices (live topic "draft:<box>", { from, at },
 *                                                               never the words). 503 not_kept when it could not be kept, and nothing is published
 *
 * Both need a signed-in person (401) and answer `cache-control: no-store`. 400 for a box name or a value that is not one we take.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { resolveUser } from "../../auth/supabase.js";
import { live } from "../../live/bus.js";
import { draftTopic } from "../../live/topics.js";
import { BOX_PATTERN, cleanValue, drafts as sharedDrafts, type Drafts } from "../../drafts/store.js";
import type { BotsAreaDeps } from "./botsArea.js";

const AREA = "/v1/botsapp/drafts";
const FROM_MAX = 64;

export function registerDraftRoutes(app: FastifyInstance, deps: BotsAreaDeps, o: { drafts?: Drafts } = {}): void {
  const RL = { config: deps.rateLimit };
  const store = (): Drafts => o.drafts ?? sharedDrafts();

  const gate = async (req: FastifyRequest, reply: FastifyReply): Promise<{ id: string; box: string } | null> => {
    reply.header("cache-control", "no-store");
    const user = await resolveUser(req.headers["authorization"]);
    if (!user) { reply.code(401).send({ code: "unauthorized", message: "Missing or invalid token" }); return null; }
    const box = String((req.params as Record<string, unknown>)["box"] ?? "");
    if (!BOX_PATTERN.test(box)) { reply.code(400).send({ code: "bad_box", message: "That is not a box name." }); return null; }
    return { id: user.id, box };
  };

  app.get(`${AREA}/:box`, RL, async (req, reply) => {
    const who = await gate(req, reply);
    if (!who) return reply;
    return reply.send(await store().read(who.id, who.box));
  });

  app.put(`${AREA}/:box`, RL, async (req, reply) => {
    const who = await gate(req, reply);
    if (!who) return reply;
    const b = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? (req.body as Record<string, unknown>) : {};
    const value = cleanValue(b["value"]);
    if (value === undefined) return reply.code(400).send({ code: "bad_value", message: "That is not something a box can keep." });
    const from = typeof b["from"] === "string" && b["from"].length <= FROM_MAX ? b["from"] : "";
    let at: number;
    try { at = await store().write(who.id, who.box, value); } catch (err) {
      req.log.error({ err: (err as Error)?.name }, "drafts: not kept");
      return reply.code(503).send({ error: "not_kept" });
    }
    live.publish([who.id], draftTopic(who.box), { from, at });
    return reply.send({ at });
  });
}
