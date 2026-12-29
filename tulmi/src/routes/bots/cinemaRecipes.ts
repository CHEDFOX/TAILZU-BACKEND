/**
 * RECIPES' DOORS (src/cinema/recipes, docs/recipes.md). The signed-in person's own:
 *
 *   GET    /v1/cinema/recipes              -> { recipes: [RecipeView] } last used first
 *   POST   /v1/cinema/recipes              { from: "picture" | "film" | "edit", id } keeps how it was made; the same thing again is the same recipe
 *                                          -> 200 RecipeView
 *   GET    /v1/cinema/recipes/:id          -> RecipeView with `made`: what was made with it, as it stands now
 *   POST   /v1/cinema/recipes/:id/make     { values?: { b1: "…" }, say?, files?: [an upload's id, or its attachment] } -> 202 RecipeView
 *   POST   /v1/cinema/recipes/:id/rename   { name } -> RecipeView
 *   DELETE /v1/cinema/recipes/:id          the recipe; what was made with it stays -> { ok: true }
 *
 * With BOTS off, the bot off (CINEMA) or recipes off (CINEMA_RECIPES) every one is 404. Nothing a person typed is logged.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { resolveUser, type AuthedUser } from "../../auth/supabase.js";
import { type Made, needs, type RecipeRow, RecipeError, type RecipeService, type SavedFrom } from "../../cinema/recipes/index.js";
import { ownerOfKey, pictureKey, signMedia } from "../../cinema/media.js";
import { recipesOn } from "../../cinema/switches.js";
import { editView, fileIds } from "./cinemaEdit.js";

export interface RecipeRouteDeps {
  rateLimit: unknown;
  bots: unknown;
  /** Null: the bot is not switched on. */
  recipes: RecipeService | null;
}

/** A recipe as the apps read it: no owner id, no file keys; its picture as a signed link. */
export const recipeView = (r: RecipeRow) => ({
  id: r.id, kind: r.kind, name: r.name, words: r.words, blanks: r.blanks, needs: needs(r), did: r.settings.did ?? "", lyrics: !!r.settings.lyrics, people: r.keep?.bible.characters.map((c) => c.name) ?? [],
  cover: r.cover && ownerOfKey(r.cover) ? signMedia(r.cover) : "", used: r.used, createdMs: r.created_ms, updatedMs: r.updated_ms,
});

/** One thing made with it, with links to look at it by. */
const madeView = (ownerId: string, m: Made) => (m.on === "edit" ? { at: m.at, on: m.on, edit: editView(m.edit) } : m.on === "picture" ? { ...m, url: m.id ? signMedia(pictureKey(ownerId, m.id, m.type)) : "" } : m);
export type RecipeView = ReturnType<typeof recipeView> & { made?: ReturnType<typeof madeView>[] };

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const FROM = new Set<string>(["picture", "film", "edit"]);

export function registerCinemaRecipeRoutes(app: FastifyInstance, deps: RecipeRouteDeps): void {
  const rl = { config: { rateLimit: deps.rateLimit } } as Record<string, unknown>;
  const BASE = "/v1/cinema/recipes";
  const door = (work: (user: AuthedUser, s: RecipeService, req: FastifyRequest, body: Record<string, unknown>) => Promise<unknown>, status = 200) =>
    async (req: FastifyRequest, reply: FastifyReply): Promise<unknown> => {
      const user = await resolveUser(req.headers["authorization"]);
      if (!user) return reply.code(401).send({ code: "unauthorized", message: "Please sign in." });
      if (!deps.bots || !deps.recipes) return reply.code(404).send({ code: "cinema_off", message: "The cinema bot isn't switched on." });
      if (!recipesOn()) return reply.code(404).send({ code: "recipes_off", message: "Recipes are switched off for now." });
      try {
        const body = req.body && typeof req.body === "object" ? (req.body as Record<string, unknown>) : {};
        return reply.header("Cache-Control", "no-store").code(status).send(await work(user, deps.recipes, req, body));
      } catch (err) {
        // The recipe's own refusals and those of what makes it (a day's limit, no yes to AI yet) are written for a person.
        const e = err as { status?: unknown; code?: unknown; message?: unknown } | null;
        if (typeof e?.status === "number" && e.status >= 400 && e.status < 500 && typeof e.message === "string") return reply.code(e.status).send({ code: typeof e.code === "string" ? e.code : "recipe", message: e.message });
        throw err;
      }
    };
  const idOf = (req: FastifyRequest): string => String((req.params as { id?: unknown }).id ?? "").slice(0, 80);
  const whole = async (s: RecipeService, r: RecipeRow): Promise<RecipeView> => ({ ...recipeView(r), made: (await s.shown(r)).map((m) => madeView(r.owner_id, m)) });

  app.get(BASE, rl, door(async (user, s) => ({ recipes: (await s.list(user.id)).map(recipeView) })));
  app.post(BASE, rl, door(async (user, s, _req, b) => {
    if (!FROM.has(str(b.from))) throw new RecipeError("Pick something to make again.");
    return whole(s, await s.save(user.id, b.from as SavedFrom, str(b.id).slice(0, 80)));
  }));
  app.get(`${BASE}/:id`, rl, door(async (user, s, req) => whole(s, await s.get(user.id, idOf(req)))));
  app.post(`${BASE}/:id/make`, rl, door(async (user, s, req, b) => {
    const values = b.values && typeof b.values === "object" && !Array.isArray(b.values) ? (b.values as Record<string, unknown>) : {};
    const { row, say } = await s.make(user.id, idOf(req), { values, say: str(b.say), files: fileIds(b.files) });
    return { ...(await whole(s, row)), say };
  }, 202));
  app.post(`${BASE}/:id/rename`, rl, door(async (user, s, req, b) => recipeView(await s.rename(user.id, idOf(req), str(b.name)))));
  app.delete(`${BASE}/:id`, rl, door(async (user, s, req) => { await s.remove(user.id, idOf(req)); return { ok: true }; }));
}
