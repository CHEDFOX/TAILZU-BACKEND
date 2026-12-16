/**
 * NEW THINGS ON THE DESKTOP'S SCREEN, FROM HERE (TAILZU-DESKTOP src/main/surfaces.js).
 *
 * A surface is a page of the desktop's UI bundle (src/surfaces/<name>/ in the desktop repo, published by its ui.yml on
 * a push to main) that the desktop runs in a window of its own when desktop.surfaces names it. Its data comes from here:
 *
 *   POST /v1/surface/:name/*   a surface page's request (tailzuSurface.request), as the signed-in user; the handler
 *                              registered for that surface answers with plain JSON. 404 for a surface with no handler.
 *
 * So a new thing on the desktop is, from start to end, with no app release:
 *   1. its page in the desktop repo's src/surfaces/<name>/index.html (and what it loads): published as the UI bundle
 *   2. its name in "desktop.surfaces" (experience/desktopFlags.ts, or a console rule for some people first), and its
 *      own settings in "desktop.surface.<name>" if it has any
 *   3. if it needs data or to do something for the person, a handler here: registerSurface("<name>", handler)
 * What a surface's page can do on the computer is fixed by the desktop's bridge (surfaces.js); a new power there is the
 * one thing that is still a release.
 */
import type { FastifyInstance } from "fastify";
import { resolveUser } from "../auth/supabase.js";
import { unauthorized } from "../http/helpers.js";

export interface SurfaceRequest {
  /** The signed-in person. */
  user: { id: string } & Record<string, unknown>;
  /** What came after /v1/surface/<name>/ ("today", "items/3"). */
  path: string;
  /** The page's JSON body (at most 64 KB; {} when it sent none). */
  body: unknown;
}
export type SurfaceHandler = (req: SurfaceRequest) => unknown | Promise<unknown>;

export const SURFACE_NAME_RE = /^[a-z][a-z0-9-]{0,31}$/;
const SURFACE_PATH_RE = /^[A-Za-z0-9._~\-/]{0,160}$/;
const handlers = new Map<string, SurfaceHandler>();

/** The server's side of a surface: what its page's requests are answered with. A name is registered once. */
export function registerSurface(name: string, handler: SurfaceHandler): void {
  if (!SURFACE_NAME_RE.test(name)) throw new Error(`"${name}" is not a surface name`);
  if (handlers.has(name)) throw new Error(`the surface "${name}" is registered twice`);
  handlers.set(name, handler);
}
/** For tests: forget a registered surface. */
export function unregisterSurface(name: string): void { handlers.delete(name); }

/** One request, answered: { status, body }. */
export async function answerSurface(name: string, path: string, body: unknown, user: SurfaceRequest["user"]): Promise<{ status: number; body: unknown }> {
  if (!SURFACE_NAME_RE.test(name) || !SURFACE_PATH_RE.test(path) || path.includes("..")) return { status: 400, body: { code: "bad_request", message: "Not a surface path" } };
  const h = handlers.get(name);
  if (!h) return { status: 404, body: { code: "not_found", message: `No surface "${name}" on this server` } };
  try {
    const out = await h({ user, path, body: body ?? {} });
    return { status: 200, body: out === undefined ? {} : out };
  } catch (e) {
    return { status: 500, body: { code: "surface_failed", message: String((e as Error)?.message ?? e).slice(0, 200) } };
  }
}

export function registerSurfaceRoutes(app: FastifyInstance, deps: { rateLimit: unknown }): void {
  app.post("/v1/surface/:name/*", { config: deps.rateLimit as never, bodyLimit: 64 * 1024 }, async (req, reply) => {
    const user = await resolveUser(req.headers["authorization"]);
    if (!user) return unauthorized(reply);
    const params = req.params as { name?: string; "*"?: string };
    const r = await answerSurface(String(params.name ?? ""), String(params["*"] ?? ""), req.body, user as SurfaceRequest["user"]);
    return reply.code(r.status).send(r.body);
  });
}
