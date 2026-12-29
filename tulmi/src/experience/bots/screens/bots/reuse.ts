/**
 * REUSE: the press that keeps how something was made, so it can be made again (src/cinema/recipes, docs/recipes.md), and the list of what was
 * kept. The page it opens is cinemaRecipe.ts.
 *
 *   reuse(from, id)       the button, beside Edit and Save; nothing while recipes are off
 *   loadRecipes(deps)     their recipes, or undefined when they are off or can't be read
 *   recipeRows(ctx, list) the list, for the cinema bot's page and for all of them on their own
 */
import type { ActionSpec, Node } from "../../../../../../shared/types/sdui.js";
import { recipesOn } from "../../../../cinema/switches.js";
import type { RecipeKind } from "../../../../cinema/recipes/types.js";
import { button, C, icon, box, listCard, listRow, open, picture, quietButton, SCREENS } from "../../kit.js";
import { abs, type EditView, plain } from "./editView.js";
import type { FilmMade } from "../../../../cinema/service.js";

export const RECIPES = "/v1/cinema/recipes";

export type MadeView = { at: number } & (
  | { on: "picture"; state: "making" | "there" | "failed"; id: string; type: string; url: string; why?: string }
  | { on: "film"; film: FilmMade }
  | { on: "edit"; edit: EditView });
/** A recipe as its door gives it (routes/bots/cinemaRecipes.ts). */
export interface RecipeSeen {
  id: string; kind: RecipeKind; name: string; words: string; blanks: { key: string; ask: string; was: string }[]; needs: "image" | "video" | "sound" | null; did: string; lyrics: boolean;
  people: string[]; cover: string; used: number; made?: MadeView[];
}

type Api = { api<T>(method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: unknown): Promise<T> };
export async function loadRecipes(deps: Api): Promise<RecipeSeen[] | undefined> {
  if (!recipesOn()) return undefined;
  const raw = await deps.api<{ recipes?: unknown }>("GET", RECIPES).catch(() => undefined);
  return raw && Array.isArray(raw.recipes) ? (raw.recipes as RecipeSeen[]) : undefined;
}

export const openRecipe = (id: string): ActionSpec => open(SCREENS.cinemaRecipe, { r: id });
/** Keeps it, or opens the recipe it already is. */
export const reuse = (from: "picture" | "film" | "edit", id: string, kind: "quiet" | "secondary" = "quiet"): Node[] => {
  if (!recipesOn()) return [];
  const go = open(SCREENS.cinemaRecipe, { from, of: id });
  return [kind === "quiet" ? quietButton("Reuse", go, { size: "md" }) : button("Reuse", go, { kind, size: "md" })];
};

export const KIND_WORDS: Readonly<Record<RecipeKind, string>> = { picture: "Picture", film: "Video", song: "Song", move: "Picture brought to life", edit: "Edits" };
const KIND_ICON = { picture: "spark", film: "video", song: "mic", move: "video", edit: "spark" } as const;

const SHOWN = 5;
/** `all`: the whole list, on its own page. */
export function recipeRows(list: readonly RecipeSeen[], o: { all?: boolean } = {}): Node[] {
  if (!list.length) return [];
  const rows = (o.all ? list : list.slice(0, SHOWN)).map((r) => listRow({
    label: plain(r.name), sub: [KIND_WORDS[r.kind], r.used ? `made ${r.used === 1 ? "once" : `${r.used} times`}` : ""].filter(Boolean).join(" · "),
    left: r.cover ? picture(abs(r.cover), 44, 44, { radius: 8, fit: "cover", background: C.surface })
      : box([icon(KIND_ICON[r.kind], { size: 18, color: C.meta })], { width: 44, height: 44, borderRadius: 8, backgroundColor: C.surface, alignItems: "center", justifyContent: "center" }),
    onPress: openRecipe(r.id),
  }));
  if (!o.all && list.length > SHOWN) rows.push(listRow({ label: `All ${list.length} recipes`, onPress: open(SCREENS.cinemaRecipe) }));
  return [listCard(rows, o.all ? {} : { title: "Your recipes" })];
}
