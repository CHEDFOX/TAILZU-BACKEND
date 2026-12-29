/**
 * NOTES IN SLACK (notes/slack.ts, docs/notes.md "Slack").
 *
 *   GET    /v1/notes/slack            { on, oneTap, link: { channel, team, byItself } | null }
 *   PUT    /v1/notes/slack            { address } connect with a pasted address, or { byItself } -> { link }
 *   DELETE /v1/notes/slack            disconnect
 *   POST   /v1/notes/slack/connect    "Add to Slack" -> { authorizeUrl }
 *   GET    /v1/notes/slack/callback   Slack sends the browser back here; no session, the signed state says who
 *   POST   /v1/notes/:id/slack        send this note -> { link }
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { resolveUser, type AuthedUser } from "../auth/supabase.js";
import {
  beginSlack, completeSlack, linkSlack, sendToSlack, setSlackByItself, SlackError, slackLink, slackOn, slackOneTap, slackStateOf, unlinkSlack,
} from "../notes/slack.js";
import { page, PAGE_CSP } from "./connectors/connectors.js";
import { whoseFirst } from "./connectors/whose.js";

const OPEN = "tulmi://screen/bots.note.slack?entry=link";

export function registerNotesSlackRoutes(app: FastifyInstance, deps: { rateLimit: { rateLimit: { max: number; timeWindow: number } } }): void {
  const RL = { config: deps.rateLimit };

  /** The caller, or answered: 401. A refusal of ours goes out as it says itself. */
  const as = <R extends FastifyRequest>(work: (user: AuthedUser, req: R) => Promise<unknown>) => async (req: R, reply: FastifyReply) => {
    const user = await resolveUser(req.headers["authorization"]);
    if (!user) return reply.code(401).send({ code: "unauthorized", message: "Missing or invalid token" });
    try { return reply.send(await work(user, req)); } catch (err) {
      if (err instanceof SlackError) return reply.code(err.status).send({ code: err.code, message: err.message });
      throw err;
    }
  };

  app.get("/v1/notes/slack", RL, as(async (user) => ({ on: slackOn(), oneTap: slackOneTap(), link: await slackLink(user.id) })));

  app.put("/v1/notes/slack", RL, as(async (user, req) => {
    const b = (req.body ?? {}) as { address?: unknown; byItself?: unknown };
    if (typeof b.byItself === "boolean") return { link: await setSlackByItself(user.id, b.byItself) };
    if (typeof b.address !== "string" || b.address.length > 300) throw new SlackError(400, "bad_request", "Paste the address Slack gave you.");
    return { link: await linkSlack(user.id, b.address) };
  }));

  app.delete("/v1/notes/slack", RL, as(async (user) => { await unlinkSlack(user.id); return { ok: true }; }));
  app.post("/v1/notes/slack/connect", RL, as(async (user) => ({ authorizeUrl: await beginSlack(user.id) })));
  app.post<{ Params: { id: string } }>("/v1/notes/:id/slack", RL, as(async (user, req) => ({ link: await sendToSlack(user, (req.params as { id: string }).id) })));

  app.get<{ Querystring: { code?: unknown; state?: unknown; error?: unknown; ok?: unknown } }>("/v1/notes/slack/callback", RL, async (req, reply) => {
    reply.header("cache-control", "no-store").header("referrer-policy", "no-referrer")
      .header("content-security-policy", PAGE_CSP).header("content-type", "text/html; charset=utf-8");
    const { code, state, error, ok } = req.query ?? {};
    if (error) return reply.code(400).send(page("Nothing was connected", "You can go back to X0 Bot and try again any time.", true, OPEN));
    if (typeof code !== "string" || typeof state !== "string" || !code || code.length > 2048 || state.length > 4096) {
      return reply.code(400).send(page("That link didn't work", "Go back to X0 Bot and start again.", true, OPEN));
    }
    try {
      const first = await whoseFirst({ url: req.url, code, state, ok, userId: await slackStateOf(state), what: "Slack" });
      if (first) return reply.send(first);
      const link = await completeSlack(code, state);
      return reply.send(page("Slack is connected", `Your notes can go to ${link.channel || "your channel"}. You can go back to X0 Bot.`, true, OPEN));
    } catch (err) {
      req.log.warn({ code: (err as { code?: string })?.code }, "slack callback failed");
      return reply.code(400).send(page("That didn't work", "Go back to X0 Bot and try again.", true, OPEN));
    }
  });
}
