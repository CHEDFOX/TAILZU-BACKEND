/**
 * RESEARCHING A THING THEY ASKED TO ORDER (src/sites/research, docs/sites.md). Launch dark with the rest of sites: every
 * route answers 404 while CLOUD_BROWSER is off.
 *
 *   GET    /v1/botsapp/bots/sites/research/:id              -> { research }   where the run is, and in "reading" the address
 *                                                                            the phone should open, unseen
 *   POST   /v1/botsapp/bots/sites/research/:id/read { url, title, text, elements }
 *                                                           -> { research }   the site's search page, read on the phone
 *   POST   /v1/botsapp/bots/sites/research/:id/review       -> { research }   shortlist, read what buyers wrote, pick the best
 *
 * A run is started by Talk (server.ts talkOrders), never here. Another person's run, and one that does not exist, read the
 * same: not found. Nothing here presses, types or spends.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { SiteResearch } from "../../sites/research/service.js";
import { SiteError } from "../../sites/service.js";
import type { BotsAreaDeps } from "./botsArea.js";
import { pageOf, sitesRun } from "./botsSiteDossier.js";

const AREA = "/v1/botsapp/bots/sites";
const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** The run's id from the path, or not found: an id that cannot be one is answered as one that is not theirs. */
function idOf(req: FastifyRequest): string {
  const id = String((req.params as Record<string, unknown>).id ?? "").trim();
  if (!ID.test(id)) throw new SiteError("not_found", "I can't find that.", 404);
  return id;
}

export function registerSiteResearchRoutes(app: FastifyInstance, deps: BotsAreaDeps, o: { research: SiteResearch }): void {
  const RL = { config: deps.rateLimit };
  const run = sitesRun("site research");

  app.get(`${AREA}/research/:id`, RL, run(async (user, req) => {
    const research = await o.research.get(user.id, idOf(req));
    if (!research) throw new SiteError("not_found", "I can't find that.", 404);
    return { research };
  }));

  app.post(`${AREA}/research/:id/read`, RL, run(async (user, req) => {
    const id = idOf(req);
    return { research: await o.research.pageRead(user.id, id, pageOf(req)) };
  }));

  app.post(`${AREA}/research/:id/review`, RL, run(async (user, req) => ({ research: await o.research.review(user.id, idOf(req)) })));
}
