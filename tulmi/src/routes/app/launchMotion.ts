/**
 * The phone's launch motion (experience/phone/launch.ts): the formulas the app plays at start-up, and pushing new ones
 * without an app update or a deploy.
 *
 *   GET    /v1/launch                 the launch served now (public, cached; every phone's bootstrap also carries it
 *                                    whole, as "app.launch")
 *   PUT    /v1/admin/launch[?dry=1]   push one (ADMIN_SECRET): checked as the app compiles it, v above the one served;
 *                                    400 { errors } / 409; dry: only checked
 *   DELETE /v1/admin/launch           take a pushed one back: the file's is served again
 *
 * Today's launch, the glasses (the visor builds; every phone's bootstrap carries it as "app.splash.look"):
 *   GET    /v1/launch/glasses                 the glasses look served now (public, cached)
 *   PUT    /v1/admin/launch/glasses[?dry=1]   push one (ADMIN_SECRET): checked as the app reads it, v above the one served
 *   DELETE /v1/admin/launch/glasses           take a pushed one back: shared/launch/glasses.json is served again
 *   GET    /v1/launch/art/<name>.png          an art file (public, cached): a pushed one, else shared/launch/art's
 *   PUT    /v1/admin/launch/art/<name>.png    keep one (ADMIN_SECRET, content-type image/png, a PNG, at most 2 MB)
 *   DELETE /v1/admin/launch/art/<name>.png    drop a pushed one
 *
 * The launch that ends on the bot's face (look format 3, phone/launchFace.ts; served as "app.splash.look" only to a build that
 * says LaunchFace, every other build gets the glasses look above):
 *   GET    /v1/launch/face                 the face look served now (public, cached)
 *   PUT    /v1/admin/launch/face[?dry=1]   push one (ADMIN_SECRET): checked as the app reads it, v above the one served
 *   DELETE /v1/admin/launch/face           take a pushed one back: shared/launch/face.json is served again
 */
import type { FastifyInstance } from "fastify";
import { requireAdmin } from "../../control/index.js";
import {
  ART_MAX_BYTES, activeGlasses, activeLaunch, dropArt, dropPushedGlasses, dropPushedLaunch, launchArt, pushArt, pushGlasses, pushLaunch,
} from "../../experience/phone/launch.js";
import { activeFace, dropPushedFace, pushFace } from "../../experience/phone/launchFace.js";

const LAUNCH_ROUTE = "/v1/launch";
const LAUNCH_ADMIN_ROUTE = "/v1/admin/launch";

export function registerLaunchRoutes(app: FastifyInstance, deps: { rateLimit: unknown }): void {
  const rl = { config: deps.rateLimit as never };

  app.get(LAUNCH_ROUTE, rl, async (req, reply) => {
    const c = activeLaunch();
    if (!c) return reply.code(404).send({ code: "not_found", message: "No launch on this server" });
    const etag = `"launch-${c.v}"`;
    reply.header("etag", etag).header("cache-control", "public, max-age=300");
    if (req.headers["if-none-match"] === etag) return reply.code(304).send();
    return reply.send(c);
  });

  app.put(LAUNCH_ADMIN_ROUTE, rl, async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const dry = (req.query as { dry?: string } | undefined)?.dry === "1";
    const r = pushLaunch(req.body, { dry });
    if (!r.ok) return reply.code(r.status).send({ code: r.status === 409 ? "conflict" : "bad_request", errors: r.errors });
    return reply.send({ ok: true, v: r.v, dry });
  });

  app.delete(LAUNCH_ADMIN_ROUTE, rl, async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    dropPushedLaunch();
    return reply.send({ ok: true, v: activeLaunch()?.v ?? null });
  });

  app.get(`${LAUNCH_ROUTE}/glasses`, rl, async (req, reply) => {
    const g = activeGlasses();
    if (!g) return reply.code(404).send({ code: "not_found", message: "No glasses look on this server" });
    const etag = `"glasses-${g.v}"`;
    reply.header("etag", etag).header("cache-control", "public, max-age=300");
    if (req.headers["if-none-match"] === etag) return reply.code(304).send();
    return reply.send(g);
  });

  app.put(`${LAUNCH_ADMIN_ROUTE}/glasses`, rl, async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const dry = (req.query as { dry?: string } | undefined)?.dry === "1";
    const r = pushGlasses(req.body, { dry });
    if (!r.ok) return reply.code(r.status).send({ code: r.status === 409 ? "conflict" : "bad_request", errors: r.errors });
    return reply.send({ ok: true, v: r.v, dry });
  });

  app.delete(`${LAUNCH_ADMIN_ROUTE}/glasses`, rl, async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    dropPushedGlasses();
    return reply.send({ ok: true, v: activeGlasses()?.v ?? null });
  });

  app.get(`${LAUNCH_ROUTE}/face`, rl, async (req, reply) => {
    const f = activeFace();
    if (!f) return reply.code(404).send({ code: "not_found", message: "No face look on this server" });
    const etag = `"face-${f.v}"`;
    reply.header("etag", etag).header("cache-control", "public, max-age=300");
    if (req.headers["if-none-match"] === etag) return reply.code(304).send();
    return reply.send(f);
  });

  app.put(`${LAUNCH_ADMIN_ROUTE}/face`, rl, async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const dry = (req.query as { dry?: string } | undefined)?.dry === "1";
    const r = pushFace(req.body, { dry });
    if (!r.ok) return reply.code(r.status).send({ code: r.status === 409 ? "conflict" : "bad_request", errors: r.errors });
    return reply.send({ ok: true, v: r.v, dry });
  });

  app.delete(`${LAUNCH_ADMIN_ROUTE}/face`, rl, async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    dropPushedFace();
    return reply.send({ ok: true, v: activeFace()?.v ?? null });
  });

  app.get(`${LAUNCH_ROUTE}/art/:name`, rl, async (req, reply) => {
    const bytes = launchArt((req.params as { name: string }).name);
    if (!bytes) return reply.code(404).send({ code: "not_found", message: "No such art" });
    return reply.header("content-type", "image/png").header("cache-control", "public, max-age=300").send(bytes);
  });

  // The art upload takes a PNG body, so it sits in a scope with its own parser: nowhere else accepts image/png.
  void app.register(async (scope) => {
    scope.addContentTypeParser("image/png", { parseAs: "buffer", bodyLimit: ART_MAX_BYTES + 1024 }, (_req, body, done) => done(null, body));
    scope.put(`${LAUNCH_ADMIN_ROUTE}/art/:name`, rl, async (req, reply) => {
      if (!requireAdmin(req, reply)) return;
      const r = pushArt((req.params as { name: string }).name, req.body);
      if (!r.ok) return reply.code(r.status).send({ code: r.status === 413 ? "too_large" : "bad_request", errors: r.errors });
      return reply.send({ ok: true, bytes: r.bytes });
    });
  });

  app.delete(`${LAUNCH_ADMIN_ROUTE}/art/:name`, rl, async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    if (!dropArt((req.params as { name: string }).name)) return reply.code(400).send({ code: "bad_request", errors: ["name: lowercase letters, digits and dashes, ending .png"] });
    return reply.send({ ok: true });
  });
}
