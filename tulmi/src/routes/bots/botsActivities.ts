/**
 * Bots app · ACTIVITIES (docs/activities.md; the screens are experience/bots/screens/bots/activities.ts, activityAll.ts and activityPage.ts).
 *
 *   GET /v1/botsapp/activities?tz=                -> { needs, doing, coming, earlier, counts, missing, readers }    the tab
 *   GET /v1/botsapp/activities/all?part=&tz=      -> { part, coming | earlier, missing }                   one part, whole ("coming", "earlier")
 *   GET /v1/botsapp/activities/item?id=&tz=       -> WorkOne                                               one piece of work, whole; 404 when it isn't there
 *
 * IT READS, IT DOES NOT DECIDE. What a piece of work is, what it came to, where it stands and in what order are rules on their own, with no clock and no model
 * (botsBots/activityWork.ts, activityPlan.ts, activityBoard.ts); every bot's own records are read in one place (activityRead.ts). Nothing is stored for this.
 *
 * ONLY THE ROWS THE TAB SHOWS are sent to it, with how many there are: the rest is a tap away, on a page that is not loaded until then. `missing` says what
 * could not be read, so a list with a hole in it never looks like a day on which nothing happened.
 *
 * `readers`: watched pages on sites only the phone is signed in to, whose turn it is. The tab reads them unseen (POST sites/watch/:id/read), at most two at a time.
 *
 * Everything is the signed-in person's own, and nothing X0 said in a chat is in any answer here; what they asked for is the name of what came of it. No amount of money a bot, an app or a page gave is either: one a
 * person wrote themselves (their to-do "Pay ₹500 to Ravi") stays as they wrote it, and a change they agreed to has its exact words, on its own page.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { resolveUser, type AuthedUser } from "../../auth/supabase.js";
import { isBotError } from "../../bots/index.js";
import { allComing, tabOf, type Tab } from "../../botsBots/activityBoard.js";
import { readOne } from "../../botsBots/activityOne.js";
import type { PlanItem } from "../../botsBots/activityPlan.js";
import { looksOf, readActivity, type ActivityOptions, type ActivityParts, type Missing } from "../../botsBots/activityRead.js";
import type { WorkItem } from "../../botsBots/activityWork.js";
import type { PhoneRead } from "../../sites/service.js";
import type { BotsAreaDeps } from "./botsArea.js";

/** The tab: the first rows of each part (activityBoard.ts tabOf), and what could not be read. */
export interface ActivitiesAnswer extends Tab { missing: Missing[]; readers?: PhoneRead[] }

export interface ActivitiesAllAnswer {
  part: "coming" | "earlier";
  coming?: PlanItem[];
  earlier?: WorkItem[];
  missing: Missing[];
}

export function registerActivitiesRoutes(app: FastifyInstance, deps: BotsAreaDeps, parts: ActivityParts): void {
  const RL = { config: deps.rateLimit };

  const fail = (req: FastifyRequest, reply: FastifyReply, err: unknown): FastifyReply => {
    if (isBotError(err)) return reply.code(err.status).send({ code: err.code, message: err.message });
    req.log.error({ err: (err as Error)?.name }, "activities: request failed");
    return reply.code(500).send({ code: "failed", message: "Couldn't do that just now." });
  };

  /** The person, or null when the reply already says why not. */
  const who = async (req: FastifyRequest, reply: FastifyReply): Promise<AuthedUser | null> => {
    if (!deps.bots || !parts.chat) { reply.code(404).send({ code: "bots_off", message: "Bots are not switched on." }); return null; }
    const user = await resolveUser(req.headers["authorization"]);
    if (!user) { reply.code(401).send({ code: "unauthorized", message: "Missing or invalid token" }); return null; }
    return user;
  };

  /** The clock and the person's time zone (their offset from UTC, in minutes; no place on earth is past 14 hours). */
  const when = (req: FastifyRequest): { now: number; tz: number } => {
    const tz = Math.trunc(Number((req.query as { tz?: unknown } | undefined)?.tz));
    return { now: Date.now(), tz: Number.isFinite(tz) && Math.abs(tz) <= 14 * 60 ? tz : 0 };
  };

  /**
   * The parts that stand behind a route of their own, asked for as this person. One that is off answers 404 and one that is not for them 403: there is none of it for
   * them, which is not a fault, and "couldn't be checked" would be a riddle.
   */
  const over = (req: FastifyRequest): ActivityOptions["over"] => async <T>(url: string) => {
    const r = await app.inject({ method: "GET", url, headers: { authorization: String(req.headers["authorization"] ?? "") } });
    if (r.statusCode === 404 || r.statusCode === 403) return { body: null, failed: false };
    return r.statusCode >= 200 && r.statusCode < 300 ? { body: JSON.parse(r.body) as T, failed: false } : { body: null, failed: true };
  };

  const read = (req: FastifyRequest, user: AuthedUser, at: { now: number; tz: number }) => readActivity(deps, parts, user, { ...at, over: over(req), log: req.log });

  app.get("/v1/botsapp/activities", RL, async (req, reply) => {
    const user = await who(req, reply);
    if (!user) return reply;
    const at = when(req);
    try {
      const { board, missing, readers } = await read(req, user, at);
      const answer: ActivitiesAnswer = { ...tabOf(board, at), missing, ...(readers.length ? { readers } : {}) };
      return reply.send(answer);
    } catch (err) { return fail(req, reply, err); }
  });

  app.get("/v1/botsapp/activities/all", RL, async (req, reply) => {
    const user = await who(req, reply);
    if (!user) return reply;
    const part = (req.query as { part?: unknown } | undefined)?.part === "coming" ? "coming" as const : "earlier" as const;
    try {
      const { board, missing } = await read(req, user, when(req));
      const answer: ActivitiesAllAnswer = part === "coming" ? { part, coming: allComing(board), missing } : { part, earlier: board.earlier, missing };
      return reply.send(answer);
    } catch (err) { return fail(req, reply, err); }
  });

  app.get("/v1/botsapp/activities/item", RL, async (req, reply) => {
    const user = await who(req, reply);
    if (!user) return reply;
    try {
      const look = looksOf(await deps.bots!.list(user.id).catch(() => []));
      const one = await readOne(deps, parts.chat, user, (req.query as { id?: unknown } | undefined)?.id, { ...when(req), look, over: over(req) });
      return one ? reply.send(one) : reply.code(404).send({ code: "not_found", message: "That isn't here any more." });
    } catch (err) { return fail(req, reply, err); }
  });
}
