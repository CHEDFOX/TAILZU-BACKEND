/**
 * A RECIPE (docs/recipes.md): how something was made, kept so it can be made again with a few things different. A picture, a video, a song,
 * a picture brought to life, or the edits done to a file of theirs.
 *
 *   words      what was asked, with its BLANKS: the few details that change from one time to the next ("Diwali", "30% off"), each kept as the
 *              exact words that stand in the request, so filling one in is a replacement and no model is asked
 *   settings   what was chosen beside the words: shape, length, voice, a song's lyrics, the edits in order
 *   keep       a film's look, people, places and rhythm; `cover` is the picture its look is taken from
 *   makes      what was made with it, newest first
 *
 * Every file a recipe needs is its own copy: what it was saved from can be deleted, and an upload is only kept thirty days.
 */
import type { EditOp } from "../edit/ops.js";
import type { EditKind } from "../edit/types.js";
import type { FilmLike } from "../types.js";

/** `move`: a picture brought to life. `edit`: the edits done to one file of theirs, for another. */
export type RecipeKind = "picture" | "film" | "song" | "move" | "edit";
/** What a recipe is saved from: a picture or a film of the cinema bot's, or a project at the edit desk. */
export type SavedFrom = "picture" | "film" | "edit";

/** One detail that changes: what to ask for it, and the words that stand in the request now. */
export interface Blank { key: string; ask: string; was: string }

/** One time it was made. `ref` is the mark the talk draws it by (botsBots/makeAsk.ts), or "picture:<id>". */
export interface RecipeMake { id: string; at: number; state: "making" | "there" | "failed"; ref: string; /** A picture's file type. */ type?: string; why?: string }

export interface RecipeSettings {
  tier?: string;
  aspect?: string;
  seconds?: number;
  lane?: string;
  voice?: string;
  language?: string;
  lyrics?: string;
  instrumental?: boolean;
  /** A picture that was made out of a photo of theirs: it needs one each time. */
  photo?: boolean;
  /** An edit's: what kind of file it is for, the edits, the files they use (kept:<key>), and what they do in words. */
  thing?: EditKind;
  ops?: EditOp[];
  files?: string[];
  did?: string;
}

export interface RecipeRow {
  [k: string]: unknown;
  id: string;
  owner_id: string;
  kind: RecipeKind;
  name: string;
  /** What it was saved from, "picture:<id>", "film:<id>" or "edit:<id>:<version>": saved again, it is the same recipe. */
  origin: string;
  words: string;
  blanks: Blank[];
  settings: RecipeSettings;
  keep: FilmLike | null;
  /** The picture its look is taken from, and what is shown for it; "" when it has none. */
  cover: string;
  makes: RecipeMake[];
  used: number;
  created_ms: number;
  updated_ms: number;
}
