/**
 * X0 DOING A THING ON A SITE, FROM THE PHONE (src/sites/act, docs/site-act.md). Launch dark with the rest of sites: every route
 * answers 404 while CLOUD_BROWSER is off.
 *
 *   POST   /v1/botsapp/bots/sites/act/step   { t, page }                  -> { view, wait, run?, over?, complete? }
 *                                                                           what the phone sees now, and the one next step
 *   POST   /v1/botsapp/bots/sites/act/answer { t, yes?, words?, go?, stop?, again? } -> { view }   what the person said
 *
 * `t` is the task, sealed by this server for this person (sites/act/token.ts): nobody else's opens, and one that has run out is
 * not found.
 */
import type { FastifyInstance } from "fastify";
import type { SiteActs } from "../../sites/act/service.js";
import type { BotsAreaDeps } from "./botsArea.js";
import { sitesRun } from "./botsSiteDossier.js";

const AREA = "/v1/botsapp/bots/sites";
const body = (b: unknown): Record<string, unknown> => (b && typeof b === "object" && !Array.isArray(b) ? b : {}) as Record<string, unknown>;

export function registerSiteActRoutes(app: FastifyInstance, deps: BotsAreaDeps, o: { acts: SiteActs }): void {
  const run = sitesRun("site act");
  // A look every second or two while a task runs is this route working as meant: it has a room of its own beside the area's.
  const RL = { config: { rateLimit: { max: 150, timeWindow: 60_000 } }, bodyLimit: 600_000 };

  app.post(`${AREA}/act/step`, RL, run(async (user, req) => {
    const b = body(req.body);
    return o.acts.step(user.id, b.t, b.page);
  }));

  app.post(`${AREA}/act/answer`, { config: deps.rateLimit }, run(async (user, req) => {
    const b = body(req.body);
    return o.acts.answer(user.id, b.t, {
      ...(typeof b.yes === "boolean" ? { yes: b.yes } : {}), ...(typeof b.words === "string" ? { words: b.words } : {}),
      go: b.go === true, again: b.again === true, stop: b.stop === true,
    });
  }));
}
