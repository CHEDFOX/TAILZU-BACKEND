/**
 * A MEETING IN THE ROOM (src/room, docs/room.md), the signed-in person's:
 *
 *   GET    /v1/room                 -> { meetings: RoomView[] }   the last twenty, newest first
 *   POST   /v1/room/start           { situation } -> 201 { meeting: RoomView }   recording; the parts come through POST /v1/transcribe-clean
 *                                   with language "room:<id>" (routes/writing/transcribe.ts)
 *   GET    /v1/room/:id             -> { meeting: RoomView }
 *   POST   /v1/room/:id/end         -> { meeting: RoomView }      read now, in the background; a push and the topic when it is done
 *   DELETE /v1/room/:id             -> { ok: true }               the meeting and anything of its sound still kept
 *
 * Off (ROOM=false): every route answers 404. Reading needs the AI permission, as every model call does.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { resolveUser, type AuthedUser } from "../../auth/supabase.js";
import { getConfig } from "../../config.js";
import { AI_CONSENT_CODE, AI_CONSENT_TEXT, aiAllowedFor } from "../../privacy/aiGate.js";
import { room } from "../../room/service.js";
import type { BotsAreaDeps } from "./botsArea.js";

const OFF = { code: "room_off", message: "Meetings in the room are not switched on." };

export function registerRoomRoutes(app: FastifyInstance, deps: Pick<BotsAreaDeps, "rateLimit">): void {
  const RL = { config: deps.rateLimit };
  const who = async (req: FastifyRequest, reply: FastifyReply): Promise<AuthedUser | null> => {
    const user = await resolveUser(req.headers["authorization"]).catch(() => null);
    if (!user) { void reply.code(401).send({ code: "unauthorized", message: "Missing or invalid token" }); return null; }
    if (!getConfig().ROOM) { void reply.code(404).send(OFF); return null; }
    return user;
  };
  const idOf = (req: FastifyRequest): string => String((req.params as { id?: unknown }).id ?? "");
  const gone = (reply: FastifyReply) => reply.code(404).send({ code: "not_found", message: "No such meeting." });

  app.get("/v1/room", RL, async (req, reply) => {
    const user = await who(req, reply);
    if (!user) return reply;
    return reply.header("cache-control", "no-store").send({ meetings: await room().list(user.id) });
  });

  app.post("/v1/room/start", RL, async (req, reply) => {
    const user = await who(req, reply);
    if (!user) return reply;
    if (!(await aiAllowedFor(user.id))) return reply.code(403).send({ code: AI_CONSENT_CODE, message: AI_CONSENT_TEXT });
    const b = (req.body ?? {}) as { situation?: unknown };
    const situation = typeof b.situation === "string" ? b.situation : "";
    return reply.code(201).send({ meeting: await room().start(user.id, situation) });
  });

  app.get("/v1/room/:id", RL, async (req, reply) => {
    const user = await who(req, reply);
    if (!user) return reply;
    const m = await room().get(user.id, idOf(req));
    return m ? reply.header("cache-control", "no-store").send({ meeting: m }) : gone(reply);
  });

  app.post("/v1/room/:id/end", RL, async (req, reply) => {
    const user = await who(req, reply);
    if (!user) return reply;
    const m = await room().end(user.id, idOf(req));
    return m ? reply.send({ meeting: m }) : gone(reply);
  });

  app.delete("/v1/room/:id", RL, async (req, reply) => {
    const user = await who(req, reply);
    if (!user) return reply;
    return (await room().remove(user.id, idOf(req))) ? reply.send({ ok: true }) : gone(reply);
  });
}
