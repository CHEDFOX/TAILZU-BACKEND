/**
 * A BROWSER THAT BELONGS TO THE PERSON (src/sites, migration 0098, docs/sites.md). Launch dark: every route here answers 404
 * while CLOUD_BROWSER is off, which is the default.
 *
 *   GET    /v1/botsapp/bots/sites                      -> SitesView   what they are signed in to, what is being watched
 *   GET    /v1/botsapp/bots/sites/search?q=&web=1&cc=  -> { q, web, results }  any site (src/sites/find.ts): the directory's by
 *                                                                      name, slip, what it sells or its kind, the country `cc`'s
 *                                                                      first; what was typed as an address; and, with web=1
 *                                                                      (Find), a name looked up on the web, and each site looked
 *                                                                      at: its sign-in, or `signIn: ""` and a note that there is
 *                                                                      none (sites/noWayIn.ts). Every row carries its host
 *   GET    /v1/botsapp/bots/sites/suggested?cc=        -> { cc, results }  the directory's high-demand sites for that country and
 *                                                                      everybody's, before anything is typed (catalog.ts
 *                                                                      suggestedSites), each with its logo
 *   POST   /v1/botsapp/bots/sites/connected { site, who?, went?, account? } -> { view }   signed in on the phone: a host name, never a
 *                                                                      session. `went`: what the app's site view said at the end, of
 *                                                                      which two things are kept (phone.ts signInNote): where the
 *                                                                      site's sign-in was, and the name it greets them by.
 *                                                                      `account: "new"`: another account beside the one they have
 *   POST   /v1/botsapp/bots/sites/account/use { site, id }   -> { view }    use another of their accounts on a site
 *   DELETE /v1/botsapp/bots/sites/account/:id                -> { view }    forget one that is not in use
 *   GET    /v1/site-icon/<site>.png?v=&sig=            -> the picture   a site's own logo (sites/icon.ts), for a link this
 *                                                                      server made; no sign-in, since an Image sends none
 *   POST   /v1/botsapp/bots/sites/watch/:id/read { url, title, text, elements } -> { outcome, view }
 *                                                     what a watched page said, read on the phone; no sooner than it is due
 *   POST   /v1/botsapp/bots/sites/watch { url, label } -> { view }    start watching a thing on a site they are signed in to
 *   DELETE /v1/botsapp/bots/sites/watch/:id            -> { view }    stop watching it
 *   POST   /v1/botsapp/bots/sites/check/:id            -> { view }    look now, if the floor allows (the pull-to-refresh)
 *   DELETE /v1/botsapp/bots/sites/:site                -> { view }    forget the slip: sign out of that site, everywhere, and
 *                                                                      forget what was learned of them there (dossier, research)
 *   GET    /v1/botsapp/bots/sites/session/:site        -> { cookies, storage } | 404   the account's session for one site, to the
 *                                                                      person's own app (no-store); 404 = signed out everywhere.
 *                                                                      ?account=<id>: that one of theirs, in use from here on;
 *                                                                      ?account=new: 404, for a sign-in that starts clean
 *   PUT    /v1/botsapp/bots/sites/session/:site { cookies, storage? } -> { ok }   the app's site view sends the session back, after a
 *                                                                      sign-in and after a read (512 KB at most); ?account= as above,
 *                                                                      where "new" puts the one in use away and keeps this as another
 *
 * THE PANEL, where a sign-in actually happens (src/sites/panel.ts):
 *
 *   POST   /v1/botsapp/bots/sites/panel { url }        -> PanelView   open their browser at a site's sign-in
 *   GET    /v1/botsapp/bots/sites/panel/:id            -> PanelView   the newest frame, and whether it is over
 *   POST   /v1/botsapp/bots/sites/panel/:id/touch      -> PanelView   { tap:{x,y} } | { type } | { key } | { scroll }
 *   POST   /v1/botsapp/bots/sites/panel/:id/size       -> PanelView   { width, height }: the browser made the shape of the box
 *                                                                     the panel is really drawn in, so the page is not shrunk
 *   POST   /v1/botsapp/bots/sites/panel/:id/done       -> PanelView   "I'm signed in": checked, kept, closed
 *   DELETE /v1/botsapp/bots/sites/panel/:id            -> PanelView   they gave up
 *
 * AND THE SAME FOUR, REACHED BY THE PAGE ITSELF (src/sites/panelHost.ts, under /panel/t/:ticket). The panel is drawn
 * by a page the server writes, shown in the app's LiveView — a WebView that cannot see the app's token, because that
 * is in SecureStore behind the Keystore, in a process the page is not in. So the page is given a secret of its own:
 * one panel, nothing else, dead when the panel is. It is never stored, never logged, and never sent to the app.
 *
 * Those four answer with `Access-Control-Allow-Origin: *` and take no cookie. That is safe here precisely BECAUSE
 * the ticket is the whole of the authority: there is no ambient credential for another origin to ride on, and a
 * page that does not have the ticket gets nothing by asking from anywhere. Android's WebView gives a page loaded
 * from HTML-with-a-base-URL an origin that is sometimes opaque, so without this the panel would work on one phone
 * and not the other.
 *
 * THE SESSION IS THE ACCOUNT'S (docs/sites.md "The sign-in is the account's"). The one route that takes a cookie jar is the PUT
 * above: it is the person's own signed-in app sending what its own site view holds, only for a site they can use, judged by
 * sites/session.ts (a cookie for another site is dropped, sizes are held) and kept encrypted. It carries a session, never a
 * password or a code, and it is never logged or cached.
 *
 * Everything else these keep: the site is on CLOUD_BROWSER_SITES or it does not exist; a held account (docs/trust.md §actions)
 * is refused and told nothing about why; and `check` is still held to the floor, so leaning on refresh cannot turn one person
 * into a scraper.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { SitesView } from "../../../../shared/types/api.js";
import { resolveUser, type AuthedUser } from "../../auth/supabase.js";
import { allowedSites, cloudBrowserOn, hostOf, mayUseCloudBrowser, siteOf, watchLimits } from "../../sites/gate.js";
import { needMet } from "../../botsBots/needs.js";
import { answered, fromCatalog, takeWebFind, typedSites, webSites, type FoundSite } from "../../sites/find.js";
import { lookedAt } from "../../sites/noWayIn.js";
import { signInNote } from "../../sites/phone.js";
import { standingOf } from "../../sites/standing.js";
import { yoursFirst } from "../../sites/yours.js";
import { suggestedSites } from "../../sites/catalog.js";
import { countryParam } from "../../sites/region.js";
import { SITE_ICON_PATH, readSiteIcon, siteIconUrl, warmSiteIcons } from "../../sites/icon.js";
import type { SearchOptions, SearchOutcome } from "../../web/search/engine.js";
import type { Panels } from "../../sites/panel.js";
import { SiteError, type Sites } from "../../sites/service.js";
import type { SiteHistories } from "../../sites/history/service.js";
import { heldFreeUse } from "../../trust/actions.js";
import type { BotsAreaDeps } from "./botsArea.js";

const AREA = "/v1/botsapp/bots";
const OFF = { code: "sites_off", message: "That isn't switched on here." };
const NOT_NOW = { code: "not_now", message: "That can't be done right now. Try again later." };
const LABEL_MAX = 80;
const URL_MAX = 2000;
/** A session is at most 400_000 characters (sites/session.ts); this leaves room for the JSON around it. */
const SESSION_BODY_LIMIT = 512 * 1024;
const ACCOUNT_ID = /^[0-9a-f]{8}-[0-9a-f-]{27}$/;

/** The body as an object, whatever arrived. Module level, because both ways in read a touch out of it. */
const body = (req: FastifyRequest): Record<string, unknown> =>
  (req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {}) as Record<string, unknown>;
const param = (req: FastifyRequest, k: string): string => String((req.params as Record<string, unknown>)[k] ?? "").trim();

export function registerSitesRoutes(app: FastifyInstance, deps: BotsAreaDeps, o: {
  sites: Sites; panels?: Panels; now?: () => number;
  /** Our web search, for a site's name we do not know (Find). Without it, Find answers what typing does. */
  webSearch?: (q: string, opts: SearchOptions) => Promise<SearchOutcome>;
  /** The orders learned on a site, cleared when they sign out of it. */
  histories?: Pick<SiteHistories, "forget">;
  /** What else was learned of them there (its dossier, its research), cleared with them. */
  forget?: (userId: string, site: string) => Promise<void>;
  /** Whether anything public is at an address (standing.ts answers). Without it an address is offered as it was typed. */
  there?: (host: string) => Promise<boolean | undefined>;
  /** Where a site's own sign-in was, off a sign-in that went through (dossier/service.ts learnSignIn). */
  learnSignIn?: (site: string, url: string) => Promise<void>;
}): void {
  const RL = { config: deps.rateLimit };
  const now = o.now ?? Date.now;

  const run = (fn: (user: AuthedUser, req: FastifyRequest, reply: FastifyReply) => Promise<unknown>) =>
    async (req: FastifyRequest, reply: FastifyReply) => {
      if (!cloudBrowserOn()) return reply.code(404).send(OFF);
      const user = await resolveUser(req.headers["authorization"]);
      if (!user) return reply.code(401).send({ code: "unauthorized", message: "Missing or invalid token" });
      if (!mayUseCloudBrowser(user.id)) return reply.code(404).send(OFF);
      if (heldFreeUse(user.id)) return reply.code(403).send(NOT_NOW);
      try {
        const out = await fn(user, req, reply);
        return reply.sent ? reply : reply.send(out ?? { ok: true });
      } catch (err) {
        if (err instanceof SiteError) return reply.code(err.status).send({ code: err.code, message: err.message });
        req.log.error({ err: (err as Error)?.name }, "sites: request failed");
        return reply.code(500).send({ code: "failed", message: "Couldn't do that just now." });
      }
    };

  const str = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");

  /** Everything the screens draw, from one read. */
  const view = async (userId: string): Promise<SitesView> => {
    const [logins, watches] = await Promise.all([o.sites.logins(userId), o.sites.list(userId)]);
    return { logins, watches, canAdd: allowedSites(), most: watchLimits().most };
  };

  app.get(`${AREA}/sites`, RL, run(async (user) => view(user.id)));

  /**
   * ANY SITE A PERSON WANTS (src/sites/find.ts). As it is typed: the catalog's sites by name, each with its OWN sign-in
   * page, and what was typed as an address. On Find (web=1), a name we do not know, looked up on the web. Every row
   * shows its address, and its logo (`icon`) when one is held (sites/icon.ts).
   */
  app.get(`${AREA}/sites/search`, RL, run(async (user, req) => {
    const query = (req.query as Record<string, unknown> | undefined) ?? {};
    const q = str(query.q, 300);
    const web = query.web === "1" || query.web === "true";
    const cc = countryParam(query.cc);
    const asked = q.replace(/\s+/g, " ").length >= 2;
    let results: FoundSite[] = asked ? typedSites(q, cc) : [];
    // The web, only when they pressed Find on a name nothing above IS (a row that is only near it is no answer, and goes under what the web
    // knows), and only so often a day.
    if (web && asked && !answered(q, results, cc) && o.webSearch && takeWebFind(user.id, now())) {
      const found = await webSites(q, o.webSearch, cc ? { country: cc } : {}).catch((err: unknown) => {
        req.log.warn({ err: (err as Error)?.name }, "sites: the web lookup failed");
        return [] as FoundSite[];
      });
      results = [...found, ...results.filter((r) => !found.some((f) => f.host === r.host))];
    }
    const logins = await o.sites.logins(user.id), signedIn = new Set(logins.map((l) => l.site));
    // Theirs first, then each address off the directory looked at (yours.ts, standing.ts).
    if (asked) results = await standingOf(yoursFirst(q, results, { sites: logins, ...(user.emailConfirmed && user.email ? { email: user.email } : {}) }).slice(0, 8), fromCatalog, o.there ? { there: o.there } : {});
    // LOGOS. Every directory site's is a file in this image (icons/, icons/sites/), shown at once and never looked for. Any
    // other site's is looked for: a half-typed address never, and shows its drawn mark; on Find, every row's, and the
    // answer waits a moment for them. Every row carries a face either way: its logo, or its mark (sites/mark.ts).
    // And where each one's sign-in is, so that Add opens on it, or that there is none, so that there is no Add (sites/noWayIn.ts).
    const first = results.slice(0, 8), looked = lookedAt(first, { look: web, waitMs: 2_500 });
    if (web) await Promise.all([warmSiteIcons(first.map((e) => e.host), { waitMs: 1_500 }), looked]);
    const shown = await looked;
    if (!web) void warmSiteIcons(shown.filter((e) => e.checked).map((e) => e.host));
    // `q` comes back so the screen can tell a search that found nothing from one nobody has run yet. Under two letters
    // nothing is searched, so it comes back empty: typing the first letter is not "Nothing by that name". `web` says
    // whether the web was asked too, so the screen offers Find only where it has not been.
    return {
      q: asked ? q : "", web: web && asked,
      results: shown.map((e) => {
        const icon = siteIconUrl(e.host);
        return { ...e, connected: signedIn.has(e.host), ...(icon ? { icon: { url: icon } } : {}) };
      }),
    };
  }));

  /**
   * THE LIST BEFORE ANYTHING IS TYPED (catalog.ts suggestedSites): the high-demand sites of the country `cc` names and the ones
   * everybody uses, each with its logo and whether it is connected. The screen draws the same list itself on its first load;
   * this is for a client that wants it again (another country, a refresh). Its logos are waited for a moment.
   */
  app.get(`${AREA}/sites/suggested`, RL, run(async (user, req) => {
    const query = (req.query as Record<string, unknown> | undefined) ?? {};
    const cc = countryParam(query.cc);
    const rows = suggestedSites(cc, 16).map(fromCatalog);
    await warmSiteIcons(rows.map((e) => e.host), { waitMs: 1_500 });
    const signedIn = new Set((await o.sites.logins(user.id)).map((l) => l.site));
    return {
      cc: cc ?? "",
      results: rows.map((e) => {
        const icon = siteIconUrl(e.host);
        return { ...e, connected: signedIn.has(e.host), ...(icon ? { icon: { url: icon } } : {}) };
      }),
    };
  }));

  // SIGNED IN ON THE PHONE (service.ts connectedOnPhone). A host name and, if the page showed one, a name to call
  // the account by. Nothing else is read from the body: there is no session in it to read.
  app.post(`${AREA}/sites/connected`, RL, run(async (user, req) => {
    const b = body(req);
    const site = hostOf(`https://${str(b.site, 120)}/`), went = signInNote((b.went as { url?: unknown } | null)?.url, siteOf(site)), another = b.account === "new";
    await o.sites.connectedOnPhone(user.id, site, str(b.who, 60) || went.who, { newAccount: another });
    if (went.signIn) void o.learnSignIn?.(siteOf(site), went.signIn).catch(() => undefined);
    // Its logo, for Connected apps, looked for now so it is there when they get back to it.
    void warmSiteIcons([site]);
    // An ask in Talk, or a job, that waited for it goes on by itself (botsBots/needs.ts).
    needMet(user.id, { kind: "site", ref: siteOf(site) });
    return { view: await view(user.id) };
  }));

  app.post(`${AREA}/sites/account/use`, RL, run(async (user, req) => {
    const b = body(req), site = siteOf(hostOf(`https://${str(b.site, 120)}/`));
    await o.sites.useAccount(user.id, site, str(b.id, 40));
    return { view: await view(user.id) };
  }));

  app.delete(`${AREA}/sites/account/:id`, RL, run(async (user, req) => {
    const id = param(req, "id");
    if (!ACCOUNT_ID.test(id)) throw new SiteError("not_found", "That account isn't here any more.", 404);
    await o.sites.forgetAccount(user.id, id);
    return { view: await view(user.id) };
  }));

  // A SITE'S LOGO (sites/icon.ts). No sign-in: an app's Image sends none. What makes it safe is the link: signed by this
  // server for that one site, so nobody can ask which sites anybody connected, and it only ever answers from what is
  // already held — it never makes the server fetch anything.
  app.get(`${SITE_ICON_PATH}:file`, RL, async (req, reply) => {
    if (!cloudBrowserOn()) return reply.code(404).send(OFF);
    const file = param(req, "file");
    const host = file.endsWith(".png") ? file.slice(0, -4).toLowerCase() : "";
    const sig = String(((req.query as Record<string, unknown> | undefined) ?? {}).sig ?? "");
    const pic = host ? readSiteIcon(host, sig) : null;
    if (!pic) return reply.code(404).send({ code: "not_found", message: "No such picture." });
    return reply
      .header("content-type", pic.type)
      .header("cache-control", "public, max-age=604800, immutable")
      .header("x-content-type-options", "nosniff")
      .header("content-security-policy", "default-src 'none'")
      .send(pic.bytes);
  });

  // WHAT A PAGE SAID, read on the phone (service.ts phoneRead): its address, its title, its words and its elements,
  // each held to the size the server's own reader keeps.
  app.post(`${AREA}/sites/watch/:id/read`, RL, run(async (user, req) => {
    const b = body(req);
    const elements = Array.isArray(b.elements) ? (b.elements as unknown[]).slice(0, 400).flatMap((e) => {
      const x = (e ?? {}) as Record<string, unknown>;
      const id = str(x.id, 12), role = str(x.role, 16);
      if (!id || !role) return [];
      return [{ id, role, ...(str(x.label, 120) ? { label: str(x.label, 120) } : {}) }];
    }) : [];
    const read = await o.sites.phoneRead(user.id, param(req, "id"), {
      finalUrl: str(b.url, URL_MAX), title: str(b.title, 200), text: str(b.text, 20_000), elements,
    });
    return { outcome: read.outcome, view: await view(user.id) };
  }));

  app.post(`${AREA}/sites/watch`, RL, run(async (user, req) => {
    const b = body(req);
    await o.sites.watch(user.id, str(b.url, URL_MAX), str(b.label, LABEL_MAX));
    return { view: await view(user.id) };
  }));

  app.delete(`${AREA}/sites/watch/:id`, RL, run(async (user, req) => {
    await o.sites.stop(user.id, param(req, "id"));
    return { view: await view(user.id) };
  }));

  /**
   * Look now. Still held to the floor: `checkOne` reads `nextAt` from the row, so a person leaning on refresh gets the card
   * they already have rather than a site getting a visit a second. The screen says when it was last read, which is the
   * honest answer to "is this current".
   */
  app.post(`${AREA}/sites/check/:id`, RL, run(async (user, req) => {
    const id = param(req, "id");
    const all = await o.sites.list(user.id);
    const mine = all.find((w) => w.id === id);
    if (!mine) throw new SiteError("not_found", "That is not something I am watching.", 404);
    const row = (await o.sites.dueNow(50)).find((w) => w.id === id && w.ownerId === user.id);
    if (row) await o.sites.checkOne(row);
    return { view: await view(user.id) };
  }));

  // THE ACCOUNT'S SESSION FOR ONE SITE. `:site` is normalised as /connected does it. Never cached, never logged (the
  // server's request log carries no body and no response body; nothing here writes a value anywhere but the store).
  const siteParam = (req: FastifyRequest): string => {
    const site = hostOf(`https://${param(req, "site")}/`);
    if (!site) throw new SiteError("bad_site", "That is not a web address I can open.", 400);
    return site;
  };

  /** Which of their accounts there: none named is the one in use. */
  const accountParam = (req: FastifyRequest): string | undefined => {
    const v = String(((req.query as Record<string, unknown> | undefined) ?? {}).account ?? "");
    if (!v) return undefined;
    if (v !== "new" && !ACCOUNT_ID.test(v)) throw new SiteError("not_found", "That account isn't here any more.", 404);
    return v;
  };

  app.get(`${AREA}/sites/session/:site`, RL, run(async (user, req, reply) => {
    reply.header("cache-control", "no-store");
    const got = await o.sites.sessionOf(user.id, siteParam(req), accountParam(req));
    if (!got) return reply.code(404).send({ code: "not_found", message: "Not signed in to that one." });
    return got;
  }));

  app.put(`${AREA}/sites/session/:site`, { ...RL, bodyLimit: SESSION_BODY_LIMIT }, run(async (user, req, reply) => {
    reply.header("cache-control", "no-store");
    await o.sites.keepSession(user.id, siteParam(req), body(req), accountParam(req));
    return { ok: true };
  }));

  app.delete(`${AREA}/sites/:site`, RL, run(async (user, req) => {
    const site = param(req, "site").toLowerCase();
    await o.sites.signOut(user.id, site);
    // Signed out is signed out: what was kept of them there goes too, and a failure there never undoes the sign-out.
    await Promise.allSettled([o.histories?.forget(user.id, site), o.forget?.(user.id, site)]);
    return { view: await view(user.id) };
  }));

  // ------------------------------------------------------------ the panel

  // Absent when this server has no browser of its own: the sites screens still draw, and the sign-in simply is not
  // offered, which is honest. A route that existed and always failed would read as a bug.
  const panels = o.panels;
  const needPanels = (): Panels => {
    if (!panels) throw new SiteError("no_browser", "Signing in isn't available on this server.", 503);
    return panels;
  };

  // The ONE answer that carries the ticket, to the person who just opened the panel. The screen writes it straight
  // into the page's HTML and keeps it nowhere: no state path, no cache, no log. Every other answer leaves it out.
  app.post(`${AREA}/sites/panel`, RL, run(async (user, req) => {
    const panels = needPanels();
    const view = await panels.open(user.id, str(body(req).url, URL_MAX));
    const ticket = panels.ticketOf(view.id);
    return ticket ? { ...view, ticket } : view;
  }));

  app.get(`${AREA}/sites/panel/:id`, RL, run(async (user, req) => needPanels().poll(param(req, "id"), user.id)));

  app.post(`${AREA}/sites/panel/:id/touch`, RL, run(async (user, req) => needPanels().touch(param(req, "id"), user.id, oneTouch(req))));

  app.post(`${AREA}/sites/panel/:id/size`, RL, run(async (user, req) => { const z = oneSize(req); return needPanels().size(param(req, "id"), user.id, z.width, z.height); }));

  app.post(`${AREA}/sites/panel/:id/done`, RL, run(async (user, req) => needPanels().done(param(req, "id"), user.id)));

  app.delete(`${AREA}/sites/panel/:id`, RL, run(async (user, req) => needPanels().cancel(param(req, "id"), user.id)));

  // ------------------------------------------------------- the panel, as its own page asks

  /**
   * A call from the panel's own page. The ticket names the panel and the panel names the person, so everything the
   * bearer routes check is checked here too — the switch, the allowlist, a held account — just reached differently.
   * Nothing is taken from the caller but the ticket and the touch.
   */
  const byTicket = (fn: (panels: Panels, id: string, userId: string, req: FastifyRequest) => Promise<unknown>) =>
    async (req: FastifyRequest, reply: FastifyReply) => {
      // Asked from a page whose origin can be opaque; see the note at the top of this file for why that is safe.
      reply.header("access-control-allow-origin", "*");
      reply.header("cache-control", "no-store");
      if (!cloudBrowserOn()) return reply.code(404).send(OFF);
      const panels = o.panels;
      if (!panels) return reply.code(404).send(OFF);
      const id = panels.idForTicket(param(req, "ticket"));
      const userId = id ? panels.ownerOf(id) : null;
      // One answer for a ticket that is wrong, spent, or for a panel that has closed: there is nothing to tell apart.
      if (!id || !userId) return reply.code(404).send({ code: "not_found", message: "That panel isn't open." });
      if (!mayUseCloudBrowser(userId)) return reply.code(404).send(OFF);
      if (heldFreeUse(userId)) return reply.code(403).send(NOT_NOW);
      try {
        return reply.send(await fn(panels, id, userId, req));
      } catch (err) {
        if (err instanceof SiteError) return reply.code(err.status).send({ code: err.code, message: err.message });
        req.log.error({ err: (err as Error)?.name }, "sites: panel page request failed");
        return reply.code(500).send({ code: "failed", message: "Couldn't do that just now." });
      }
    };

  const TICKET = `${AREA}/sites/panel/t/:ticket`;
  app.get(TICKET, RL, byTicket(async (panels, id, userId) => panels.poll(id, userId)));
  app.post(`${TICKET}/touch`, RL, byTicket(async (panels, id, userId, req) => panels.touch(id, userId, oneTouch(req))));
  app.post(`${TICKET}/size`, RL, byTicket(async (panels, id, userId, req) => { const z = oneSize(req); return panels.size(id, userId, z.width, z.height); }));
  app.post(`${TICKET}/done`, RL, byTicket(async (panels, id, userId) => panels.done(id, userId)));
  app.delete(TICKET, RL, byTicket(async (panels, id, userId) => panels.cancel(id, userId)));

  void now;
}

/**
 * One touch a call, and only a shape we recognise: a panel takes a tap, some text, a named key or a scroll, and
 * nothing else is passed through to a real browser. Shared by both ways in, so neither can drift into taking more.
 */
/** The size the panel is actually drawn at, in CSS pixels, as its own page measured it. */
function oneSize(req: FastifyRequest): { width: number; height: number } {
  const b = body(req);
  const n = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? Math.round(v) : 0);
  const width = n(b.width), height = n(b.height);
  if (width < 200 || height < 200) throw new SiteError("bad_size", "That isn't a size.", 400);
  return { width, height };
}

function oneTouch(req: FastifyRequest): { tap?: { x: number; y: number }; type?: string; key?: "Enter" | "Backspace" | "Tab"; scroll?: number } {
  const b = body(req);
  const tap = (b.tap ?? null) as { x?: unknown; y?: unknown } | null;
  const n = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? Math.round(v) : -1);
  if (tap && n(tap.x) >= 0 && n(tap.y) >= 0) return { tap: { x: n(tap.x), y: n(tap.y) } };
  if (typeof b.type === "string" && b.type) return { type: b.type.slice(0, 200) };
  if (b.key === "Enter" || b.key === "Backspace" || b.key === "Tab") return { key: b.key };
  if (typeof b.scroll === "number" && Number.isFinite(b.scroll)) return { scroll: Math.max(-2000, Math.min(2000, Math.round(b.scroll))) };
  throw new SiteError("bad_touch", "That isn't something I can do on the page.", 400);
}
