/**
 * WHAT A PERSON'S ORDERS ON A SITE SAY ABOUT THEM, AND AN ORDER MADE FROM IT (src/sites/history, migration 0114,
 * docs/site-portrait.md). Launch dark with the rest of sites: every route answers 404 while CLOUD_BROWSER is off.
 *
 *   GET    /v1/botsapp/bots/sites/portraits                 -> { portraits, readers }   every site they have orders on, and
 *                                                                                       the orders pages this phone should read
 *   GET    /v1/botsapp/bots/sites/portrait/:site            -> { portrait, reader? }    one site's
 *   POST   /v1/botsapp/bots/sites/history/:site/read { url, title, text, elements }
 *                                                           -> { outcome, added }      the orders page, read on the phone
 *   DELETE /v1/botsapp/bots/sites/history/:site             -> { ok }                  forget everything learned there (its
 *                                                                                      dossier and research too)
 *   POST   /v1/botsapp/bots/sites/did { site, ref, title, line? } -> { ok }             a cart filled on the phone, for "Done for you"
 *   POST   /v1/botsapp/bots/sites/placed { site, ref, title, line?, image?, pay } -> { ok }
 *                                                                                      an order taken through checkout on the phone
 *   POST   /v1/botsapp/bots/sites/order/plan { words, tz }  -> { options, line }       what X0 would order for them now
 *   POST   /v1/botsapp/bots/sites/order/run { o, pay, resume? } -> { run } | { lost }  an order done for them unseen: started,
 *                                                                                      or where it is (history/work.ts); with
 *                                                                                      resume, never started again
 *   POST   /v1/botsapp/bots/sites/order/run/:id/stretch     -> { run }                 what one unseen stretch came back with
 *   POST   /v1/botsapp/bots/sites/order/run/:id/failed      -> { run }                 a stretch that came back with nothing
 *   POST   /v1/botsapp/bots/sites/order/run/:id/without     -> { run }                 order what was found, without the rest
 *   POST   /v1/botsapp/bots/sites/order/run/:id/again       -> { run }                 signed in again: carry on
 *   POST   /v1/botsapp/bots/sites/order/run/:id/stop        -> { run }                 they stopped it
 *   POST   /v1/botsapp/bots/sites/act/run { t }             -> { run }                 a bot's steps on a site, done unseen:
 *                                                                                      started, or where they are (actRun.ts)
 *   POST   /v1/botsapp/bots/sites/act/run/:id/stretch       -> { run }                 what one unseen stretch came back with
 *   POST   /v1/botsapp/bots/sites/act/run/:id/failed        -> { run }                 a stretch that came back with nothing
 *   POST   /v1/botsapp/bots/sites/act/run/:id/again         -> { run }                 signed in again: carry on
 *   POST   /v1/botsapp/bots/sites/act/run/:id/stop          -> { run }                 they stopped it
 *
 * There is no route that places an order. An order is a screen (screens/sites/order.ts) that opens the site on their
 * phone and fills the cart while they watch; they pay on the site, as themselves. `placed` only hears that it happened.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { resolveUser, type AuthedUser } from "../../auth/supabase.js";
import { cloudBrowserOn, mayUseCloudBrowser } from "../../sites/gate.js";
import { readOrderAsk } from "../../sites/history/ask.js";
import { planLine, planOrder } from "../../sites/history/plan.js";
import type { SiteHistories } from "../../sites/history/service.js";
import { SiteError } from "../../sites/service.js";
import { heldFreeUse } from "../../trust/actions.js";
import type { BotsAreaDeps } from "./botsArea.js";
import type { DidView, SitePortrait } from "../../sites/history/types.js";
import { readOrderToken } from "../../sites/history/token.js";
import { afterFailure, afterStretch, cleanWork, givenItems, orderId, OrderRuns, withoutMissing, type OrderRun } from "../../sites/history/work.js";
import { siteAllowed } from "../../sites/gate.js";
import { openSiteAct } from "../../bots/blueprint/siteAct.js";
import { ActRuns, afterActFailure, afterActStretch, cleanActWork, type ActRun } from "../../bots/blueprint/actRun.js";

const AREA = "/v1/botsapp/bots/sites";
/** The server's orders in flight. */
const ORDER_RUNS = new OrderRuns();
/** The server's bots' steps on sites in flight. */
const ACT_RUNS = new ActRuns();
const OFF = { code: "sites_off", message: "That isn't switched on here." };
const NOT_NOW = { code: "not_now", message: "That can't be done right now. Try again later." };

const body = (req: FastifyRequest): Record<string, unknown> =>
  (req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {}) as Record<string, unknown>;
const param = (req: FastifyRequest, k: string): string => String((req.params as Record<string, unknown>)[k] ?? "").trim().toLowerCase();
const str = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");
/** Words for a line on a screen: one line, no control characters, capped. */
const clean = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max).trim() : "");

/** What the order screen says was placed. Strings are held to a little over what is kept, and clipped to it. */
const PlacedBody = z.object({
  site: z.string().max(300),
  ref: z.string().max(200),
  title: z.string().max(1000),
  line: z.string().max(1000).optional(),
  image: z.string().max(2000).optional(),
  pay: z.enum(["cod", "online"]),
});

/** What the watcher saw arrive (src/sites/service.ts list): a delivery is something done for them too. */
export type WatchesOf = (userId: string) => Promise<Array<{ site: string; label: string; state: string; card?: { title: string; line: string }; readAt?: number }>>;

/** A portrait with the deliveries the watcher saw through on that site among what was done, newest first. */
async function withArrivals(p: SitePortrait, userId: string, watches?: WatchesOf): Promise<SitePortrait> {
  if (!watches) return p;
  const arrived: DidView[] = (await watches(userId).catch(() => [])).filter((w) => w.site === p.site && w.state === "done")
    .map((w) => ({ kind: "arrived" as const, title: `Kept an eye on ${w.card?.title || w.label} until it arrived`, ...(w.card?.line ? { line: w.card.line } : {}), at: w.readAt ?? 0 }));
  if (!arrived.length) return p;
  return { ...p, did: [...(p.did ?? []), ...arrived].sort((a, b) => b.at - a.at).slice(0, 8) };
}

export function registerSiteHistoryRoutes(app: FastifyInstance, deps: BotsAreaDeps, o: {
  histories: SiteHistories; watches?: WatchesOf; now?: () => number;
  /** What else was learned of them on a site (its dossier, its research), cleared with its history. */
  forget?: (userId: string, site: string) => Promise<void>;
  /** Orders in flight (history/work.ts): one for the server, or a test's own. */
  runs?: OrderRuns;
  /** A bot's steps on a site in flight (bots/blueprint/actRun.ts): one for the server, or a test's own. */
  acts?: ActRuns;
}): void {
  const RL = { config: deps.rateLimit };
  const now = o.now ?? Date.now;
  const runs = o.runs ?? ORDER_RUNS;
  const acts = o.acts ?? ACT_RUNS;

  const run = (fn: (user: AuthedUser, req: FastifyRequest) => Promise<unknown>) =>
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
        req.log.error({ err: (err as Error)?.name }, "site history: request failed");
        return reply.code(500).send({ code: "failed", message: "Couldn't do that just now." });
      }
    };

  app.get(`${AREA}/portraits`, RL, run(async (user) => {
    const [portraits, readers, reads] = await Promise.all([o.histories.portraits(user.id), o.histories.readers(user.id), o.histories.lastReads(user.id).catch(() => [])]);
    return { portraits: await Promise.all(portraits.map((p) => withArrivals(p, user.id, o.watches))), readers, reads };
  }));

  // Only what this phone should read now (Xobe's thread draws these unseen): no portrait is worked out for it.
  app.get(`${AREA}/readers`, RL, run(async (user) => ({ readers: await o.histories.readers(user.id) })));

  app.get(`${AREA}/portrait/:site`, RL, run(async (user, req) => {
    const site = param(req, "site");
    const q = (req.query ?? {}) as Record<string, unknown>;
    const tz = Number(q.tz);
    const [raw, readers] = await Promise.all([o.histories.portrait(user.id, site, Number.isFinite(tz) && Math.abs(tz) <= 840 ? Math.round(tz) : undefined), o.histories.readers(user.id)]);
    const portrait = await withArrivals(raw, user.id, o.watches);
    const reader = readers.find((r) => r.site === portrait.site);
    return { portrait, ...(reader ? { reader } : {}) };
  }));

  // The orders page, as the phone read it: held to the same sizes the watch's read is (botsSites.ts).
  app.post(`${AREA}/history/:site/read`, RL, run(async (user, req) => {
    const b = body(req);
    const elements = Array.isArray(b.elements) ? (b.elements as unknown[]).slice(0, 400).flatMap((e) => {
      const x = (e ?? {}) as Record<string, unknown>;
      const id = str(x.id, 12), role = str(x.role, 16);
      return id && role ? [{ id, role, ...(str(x.label, 120) ? { label: str(x.label, 120) } : {}) }] : [];
    }) : [];
    return o.histories.phoneRead(user.id, param(req, "site"), {
      finalUrl: str(b.url, 2000), title: str(b.title, 200), text: str(b.text, 20_000), elements,
    });
  }));

  // A cart filled on their phone, as the order screen opened (screens/sites/order.ts). `ref` is the order's own id, so the same
  // order opened twice in a day is one line.
  app.post(`${AREA}/did`, RL, run(async (user, req) => {
    const b = body(req);
    const ref = str(b.ref, 40).replace(/[^a-z0-9-]/gi, ""), title = str(b.title, 120);
    if (!ref || !title) throw new SiteError("bad_request", "That isn't something I did.", 400);
    await o.histories.noteCart(user.id, str(b.site, 120).toLowerCase(), {
      ref, title, ...(str(b.line, 160) ? { line: str(b.line, 160) } : {}), ...(str(b.image, 600) ? { image: str(b.image, 600) } : {}),
    });
    return { ok: true };
  }));

  app.delete(`${AREA}/history/:site`, RL, run(async (user, req) => {
    const site = param(req, "site");
    await o.histories.forget(user.id, site);
    await o.forget?.(user.id, site).catch(() => undefined);
    return { ok: true };
  }));

  // An order taken through checkout on their phone (screens/sites/order.ts onComplete). Noted once per `ref`, and the site's
  // orders page made due, so the next read confirms it from the site's own words.
  app.post(`${AREA}/placed`, RL, run(async (user, req) => {
    const b = PlacedBody.safeParse(body(req));
    if (!b.success) throw new SiteError("bad_request", "That isn't an order I know of.", 400);
    const ref = b.data.ref.trim().slice(0, 40).replace(/[^a-z0-9-]/gi, ""), title = clean(b.data.title, 120);
    if (!ref || !title) throw new SiteError("bad_request", "That isn't an order I know of.", 400);
    const line = clean(b.data.line, 160), image = str(b.data.image, 600);
    await o.histories.notePlaced(user.id, str(b.data.site, 120).toLowerCase(), {
      ref, title, pay: b.data.pay, ...(line ? { line } : {}), ...(image ? { image } : {}),
    });
    return { ok: true };
  }));

  // AN ORDER DONE FOR THEM, UNSEEN (history/work.ts). The order screen starts it (or reads where it is) as it opens, each
  // stretch on the phone reports here, and the screen draws the next from what is kept.
  const known = (user: AuthedUser, req: FastifyRequest): OrderRun => {
    const r = runs.get(user.id, str(param(req, "id"), 16), now());
    if (!r) throw new SiteError("not_found", "That order isn't going any more.", 404);
    return r;
  };
  app.post(`${AREA}/order/run`, RL, run(async (user, req) => {
    const b = body(req);
    const token = typeof b.o === "string" ? b.o : "";
    const opt = readOrderToken(token)[0];
    const pay = b.pay === "cod" || b.pay === "online" ? b.pay : undefined;
    if (!opt || !pay || !siteAllowed(opt.site) || opt.search) throw new SiteError("bad_request", "That isn't an order I can do.", 400);
    const items = givenItems(opt);
    if (!items.length) throw new SiteError("bad_request", "That isn't an order I can do.", 400);
    const id = orderId(token, now());
    // An order already going that this server no longer has (it restarted): never started again, for the cart may already
    // hold what the first run added. The screen says it lost track, and shows them the site.
    if (b.resume === true && !runs.get(user.id, id, now())) return { lost: true };
    return { run: runs.start(user.id, { id, site: opt.site, pay, url: opt.url, items }, now()) };
  }));
  app.post(`${AREA}/order/run/:id/stretch`, RL, run(async (user, req) => {
    const r = known(user, req);
    if (r.state !== "running") return { run: r };
    const w = cleanWork(body(req), r.site);
    return { run: runs.put(user.id, w ? afterStretch(r, w, now()) : afterFailure(r, now())) };
  }));
  app.post(`${AREA}/order/run/:id/failed`, RL, run(async (user, req) => {
    const r = known(user, req);
    return { run: r.state === "running" ? runs.put(user.id, afterFailure(r, now())) : r };
  }));
  app.post(`${AREA}/order/run/:id/without`, RL, run(async (user, req) => {
    const r = known(user, req);
    return { run: r.state === "missing" ? runs.put(user.id, withoutMissing(r, now())) : r };
  }));
  // Signed in again: on from where it was. Only from there: a stretch that failed may have pressed what was never heard of.
  app.post(`${AREA}/order/run/:id/again`, RL, run(async (user, req) => {
    const r = known(user, req);
    // From the order's own start: the page that asked for the sign-in is no place to carry on from.
    return { run: r.state === "signin" ? runs.put(user.id, { ...r, state: "running", url: r.start, at: now() }) : r };
  }));
  app.post(`${AREA}/order/run/:id/stop`, RL, run(async (user, req) => {
    const r = known(user, req);
    return { run: r.state === "running" || r.state === "missing" ? runs.put(user.id, { ...r, state: "stopped", at: now() }) : r };
  }));

  // A BOT'S STEPS ON A SITE, DONE UNSEEN (bots/blueprint/actRun.ts). The chat's card (or the steps screen) starts them as it is
  // drawn, with the seal the bot's answer carried; only its owner, only within its hour, only on a site this server allows.
  const knownAct = (user: AuthedUser, req: FastifyRequest): ActRun => {
    const r = acts.get(user.id, str(param(req, "id"), 64), now());
    if (!r) throw new SiteError("not_found", "Those steps aren't going any more.", 404);
    return r;
  };
  app.post(`${AREA}/act/run`, RL, run(async (user, req) => {
    const a = openSiteAct(body(req).t, user.id, now());
    if (!a || !siteAllowed(a.site)) throw new SiteError("gone", "These steps have run out.", 410);
    return { run: acts.start(user.id, a, now()) };
  }));
  app.post(`${AREA}/act/run/:id/stretch`, RL, run(async (user, req) => {
    const r = knownAct(user, req);
    if (r.state !== "running") return { run: r };
    const w = cleanActWork(body(req), r.site);
    return { run: acts.put(user.id, w ? afterActStretch(r, w, now()) : afterActFailure(r, now())) };
  }));
  app.post(`${AREA}/act/run/:id/failed`, RL, run(async (user, req) => {
    const r = knownAct(user, req);
    return { run: r.state === "running" ? acts.put(user.id, afterActFailure(r, now())) : r };
  }));
  app.post(`${AREA}/act/run/:id/again`, RL, run(async (user, req) => {
    const r = knownAct(user, req);
    // On from the step it was on, at the page it was on before the site asked (actRun.ts keeps it).
    return { run: r.state === "signin" ? acts.put(user.id, { ...r, state: "running", still: 0, at: now() }) : r };
  }));
  app.post(`${AREA}/act/run/:id/stop`, RL, run(async (user, req) => {
    const r = knownAct(user, req);
    return { run: r.state === "running" || r.state === "signin" ? acts.put(user.id, { ...r, state: "stopped", at: now() }) : r };
  }));

  // What X0 would order now. The same planner Talk uses; words that are no ask to order still get their usual.
  app.post(`${AREA}/order/plan`, RL, run(async (user, req) => {
    const b = body(req);
    const words = str(b.words, 400);
    const tz = typeof b.tz === "number" && Number.isFinite(b.tz) ? Math.max(-720, Math.min(840, Math.round(b.tz))) : 330;
    const ask = readOrderAsk(words) ?? { usual: true, last: false, want: [] };
    const options = planOrder(await o.histories.histories(user.id), ask, now(), tz);
    return { options, line: planLine(options) };
  }));
}
