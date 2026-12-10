/**
 * WHAT IS KNOWN OF A PERSON ON EACH SITE THEY ARE SIGNED IN TO (src/sites/dossier, docs/sites.md "Knowing the site").
 * Launch dark with the rest of sites: every route answers 404 while CLOUD_BROWSER is off.
 *
 *   GET    /v1/botsapp/bots/sites/dossiers                 -> { groups, readers }    every signed-in site, grouped by what it
 *                                                                                    is for, and the pages this phone should read
 *   GET    /v1/botsapp/bots/sites/dossier/:site            -> { dossier, readers }   one site's, and its pages due
 *   GET    /v1/botsapp/bots/sites/trace                    -> { readers }            only the pages due (drawn unseen)
 *   POST   /v1/botsapp/bots/sites/dossier/:site/read/:page { url, title, text, elements }
 *                                                          -> { outcome }           one of those pages, read on the phone
 *
 * Nothing here presses, types or spends: a page read on the phone comes back as words, and the dossier keeps only the few
 * facts it can find on that page (dossier/facts.ts). What the phone sends is held to the sizes a read can have, and a body
 * bigger than that is refused rather than clipped: no phone sends one.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { resolveUser, type AuthedUser } from "../../auth/supabase.js";
import { CATEGORY_TITLES } from "../../sites/dossier/category.js";
import type { SiteDossiers } from "../../sites/dossier/service.js";
import { DOSSIER_PAGES, type DossierPage, type DossierView } from "../../sites/dossier/types.js";
import { cloudBrowserOn, mayUseCloudBrowser } from "../../sites/gate.js";
import { SITE_CATEGORIES, type SiteCategory } from "../../sites/known.js";
import { SiteError } from "../../sites/service.js";
import type { VisitedPage } from "../../web/browser/types.js";
import { heldFreeUse } from "../../trust/actions.js";
import type { BotsAreaDeps } from "./botsArea.js";

const AREA = "/v1/botsapp/bots/sites";
const OFF = { code: "sites_off", message: "That isn't switched on here." };
const NOT_NOW = { code: "not_now", message: "That can't be done right now. Try again later." };

/** The most a read on the phone sends: its text is 20,000 characters at most (the SiteView's own cap). */
export const PAGE_TEXT_MAX = 20_000;

/**
 * A page as the phone read it. The text is refused past the SiteView's own cap; the address, title and elements are held to a
 * little over what is kept and then clipped to it, as the orders page's read is (botsSiteHistory.ts).
 */
export const PageBody = z.object({
  url: z.string().max(4000),
  title: z.string().max(2000).optional(),
  text: z.string().max(PAGE_TEXT_MAX),
  elements: z.array(z.unknown()).max(2000).optional(),
});

const body = (req: FastifyRequest): Record<string, unknown> =>
  (req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {}) as Record<string, unknown>;
const str = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** What the phone sent, as a read: refused with 413 past the caps, 400 when it is not the shape of a read at all. */
export function pageOf(req: FastifyRequest): Pick<VisitedPage, "finalUrl" | "title" | "text" | "elements"> {
  const raw = body(req);
  const got = PageBody.safeParse(raw);
  if (!got.success) {
    const big = got.error.issues.some((i) => i.code === "too_big");
    throw big ? new SiteError("too_large", "That page is bigger than a read can be.", 413) : new SiteError("bad_request", "That isn't a page read.", 400);
  }
  const b = got.data;
  const elements = (b.elements ?? []).slice(0, 400).flatMap((e) => {
    const x = (e ?? {}) as Record<string, unknown>;
    const id = str(x.id, 12), role = str(x.role, 16);
    return id && role ? [{ id, role, ...(str(x.label, 120) ? { label: str(x.label, 120) } : {}) }] : [];
  });
  return { finalUrl: str(b.url, 2000), title: str(b.title, 200), text: b.text.trim(), elements };
}

/** The same gate and the same answers as the history routes (botsSiteHistory.ts). */
export function sitesRun(what: string) {
  return (fn: (user: AuthedUser, req: FastifyRequest) => Promise<unknown>) =>
    async (req: FastifyRequest, reply: FastifyReply) => {
      if (!cloudBrowserOn()) return reply.code(404).send(OFF);
      const user = await resolveUser(req.headers["authorization"]);
      if (!user) return reply.code(401).send({ code: "unauthorized", message: "Missing or invalid token" });
      if (!mayUseCloudBrowser(user.id)) return reply.code(404).send(OFF);
      if (heldFreeUse(user.id)) return reply.code(403).send(NOT_NOW);
      try {
        return reply.send((await fn(user, req)) ?? { ok: true });
      } catch (err) {
        if (err instanceof SiteError) return reply.code(err.status).send({ code: err.code, message: err.message });
        req.log.error({ err: (err as Error)?.name }, `${what}: request failed`);
        return reply.code(500).send({ code: "failed", message: "Couldn't do that just now." });
      }
    };
}

const param = (req: FastifyRequest, k: string): string => String((req.params as Record<string, unknown>)[k] ?? "").trim().toLowerCase();
const isPage = (v: string): v is DossierPage => DOSSIER_PAGES.some((p) => p === v);

/** Their sites in the catalog's order of categories, each group with what a screen calls it; the unknown last, as "Other". */
export function groupsOf(views: readonly DossierView[]): Array<{ category: SiteCategory | "unknown"; title: string; sites: DossierView[] }> {
  const order: ReadonlyArray<SiteCategory | "unknown"> = [...SITE_CATEGORIES, "unknown"];
  return order.flatMap((category) => {
    const sites = views.filter((v) => v.category === category);
    return sites.length ? [{ category, title: CATEGORY_TITLES[category], sites }] : [];
  });
}

export function registerSiteDossierRoutes(app: FastifyInstance, deps: BotsAreaDeps, o: { dossiers: SiteDossiers }): void {
  const RL = { config: deps.rateLimit };
  const run = sitesRun("site dossier");

  app.get(`${AREA}/dossiers`, RL, run(async (user) => {
    const [views, readers] = await Promise.all([o.dossiers.dossiers(user.id), o.dossiers.trace(user.id)]);
    return { groups: groupsOf(views), readers };
  }));

  app.get(`${AREA}/dossier/:site`, RL, run(async (user, req) => {
    const [dossier, readers] = await Promise.all([o.dossiers.dossier(user.id, param(req, "site")), o.dossiers.trace(user.id)]);
    return { dossier, readers: readers.filter((r) => r.site === dossier.site) };
  }));

  app.get(`${AREA}/trace`, RL, run(async (user) => ({ readers: await o.dossiers.trace(user.id) })));

  app.post(`${AREA}/dossier/:site/read/:page`, RL, run(async (user, req) => {
    const page = param(req, "page");
    if (!isPage(page)) throw new SiteError("bad_request", "That isn't a page I read.", 400);
    return o.dossiers.pageRead(user.id, param(req, "site"), page, pageOf(req));
  }));
}
