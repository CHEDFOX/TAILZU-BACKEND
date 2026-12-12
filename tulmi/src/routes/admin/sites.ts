/**
 * WHICH SITES CHANGED THEIR PAGES (src/sites/changes.ts, docs/sites.md "When a site changes"). Behind x-admin-secret, like
 * the control plane's own routes.
 *
 *   GET /v1/admin/sites/changes   -> { pages: [{ site, page, state, since, reads }] }   every site page not steady, latest first
 *
 * "changed": the page no longer looks as it did, or its kept address lands elsewhere; the reads that follow either keep up
 * with the new layout (and it is steady again) or find it reads nothing. "broken": it reads nothing, and rests until one read
 * probes it. A broken page is the one to look at: a site whose catalog entry (sites/directory) needs a new address, or
 * whose page the reader cannot make sense of. Nothing here is about a person.
 */
import type { FastifyInstance } from "fastify";
import { requireAdmin } from "../../control/index.js";
import type { ChangeWatch } from "../../sites/changes.js";

export function registerAdminSitesRoutes(app: FastifyInstance, deps: { rateLimit: { rateLimit: { max: number; timeWindow: number } } }, changes: ChangeWatch): void {
  app.get("/v1/admin/sites/changes", { config: deps.rateLimit }, async (req, reply) => {
    if (!requireAdmin(req, reply)) return reply;
    const pages = changes.watches().map((w) => ({ site: w.site, page: w.page, state: w.state, ...(w.since ? { since: w.since } : {}), reads: w.reads.length }));
    return reply.header("cache-control", "no-store").send({ pages });
  });
}
