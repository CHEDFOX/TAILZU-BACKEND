/**
 * RECIPES (docs/recipes.md): something the cinema bot made, kept so it can be made again with a few things different: from its page, by name
 * in the talk, or on a schedule.
 *
 *   types.ts     a recipe, its blanks and what was made with it
 *   from.ts      what is kept of a picture, a film or a project at the edit desk (pure)
 *   ask.ts       its name and its blanks, read once; the blanks filled in; "this time for Holi" worked into the request
 *   service.ts   RecipeService: saved, listed, found by name, made again
 *
 *   createRecipes(media, cinema, edits)   the service, or null when there is no cinema bot here
 *   recipePort(service)                   the same, as a bot's make_recipe tool asks for it (bots/ports.ts RecipePort)
 */
import type { RecipePort } from "../../bots/ports.js";
import { spaceTable } from "../../botsBots/spaceRows.js";
import { botTopic } from "../../live/topics.js";
import { livePublish } from "../../live/writes.js";
import type { MediaService } from "../../media/service.js";
import { aiAllowedFor, asPerson } from "../../privacy/aiGate.js";
import { pushEngine } from "../../push/index.js";
import { chargeUsd } from "../../usage/cost.js";
import type { EditService } from "../edit/index.js";
import { filmsOn } from "../films.js";
import { thinkAs } from "../index.js";
import { recipeKey } from "../media.js";
import type { CinemaService } from "../service.js";
import { cinemaStore } from "../store.js";
import { recipesOn } from "../switches.js";
import { CINEMA_SLUG } from "../types.js";
import { uploads } from "../uploads.js";
import { RecipeError, RecipeService } from "./service.js";
import type { RecipeRow } from "./types.js";

export { needs, RecipeError, RecipeService, type Made } from "./service.js";
export type { RecipeRow, SavedFrom } from "./types.js";

let shared: RecipeService | null = null;
/** The recipes this server keeps, for the account's delete; null when there is no cinema bot. */
export const recipeService = (): RecipeService | null => shared;

export function createRecipes(media: MediaService | null, cinema: CinemaService | null, edits: EditService | null): RecipeService | null {
  if (!cinema) return null;
  shared = new RecipeService({
    table: spaceTable<RecipeRow>("cinema_recipes"),
    cinema, edits,
    film: (ownerId, id) => cinemaStore().getFilm(ownerId, id),
    pictureOf: (ownerId, id) => cinemaStore().getPicture(ownerId, id),
    upload: uploads(media, cinema),
    files: { put: (k, d, t) => cinema.keepFile(k, d, t), get: (k) => cinema.file(k), drop: (k) => cinema.dropFile(k), key: recipeKey },
    think: thinkAs,
    allowed: aiAllowedFor,
    charge: (ownerId, usd) => { chargeUsd(ownerId, usd, CINEMA_SLUG); },
    asPerson: (ownerId, work) => asPerson(ownerId, work),
    filmsOn,
    publish: (ownerId) => livePublish(ownerId, [botTopic(CINEMA_SLUG)]),
    notify: async (ownerId, r) => {
      await pushEngine()?.notify(ownerId, { kind: "cinema_recipe_ready", key: `${r.id}:${r.make}`, vars: { title: r.name }, data: { r: r.id } } as never);
    },
    log: (line) => console.warn(line),
  });
  return shared;
}

export const recipePort = (s: RecipeService): RecipePort => ({
  names: async (ownerId) => (recipesOn() ? s.names(ownerId) : []),
  make: async (ownerId, o) => {
    const r = await s.find(ownerId, o.name);
    if (!r) throw new RecipeError(`There is no recipe called “${o.name}”. Yours: ${(await s.names(ownerId)).join(", ") || "none yet"}.`, 404);
    const { ref, say, image } = await s.make(ownerId, r.id, { say: o.change, files: o.files, target: o.target, wait: true });
    return { ref, say, ...(image ? { image } : {}) };
  },
});
