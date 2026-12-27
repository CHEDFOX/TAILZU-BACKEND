/**
 * WHAT IS TRANSLATED, WHATEVER FILE IT CAME FROM. Every format (formats/) reads a catalog into units and writes units back; everything between
 * (what is missing, the asking, the checking) only knows these.
 */
import type { PluralForm } from "./langs.js";

export type Forms = Partial<Record<PluralForm, string>>;
export type Value = string | Forms;

export interface Unit {
  /** Its place in the catalog, exact (formats join its path in their own way). The same place in every language's copy. */
  id: string;
  /** The same as a person writes it: "settings.title". */
  key: string;
  text: Value;
  /** What the file says about it: a comment, a description. */
  note?: string;
}

/** The copy of a catalog in one language, and the units it holds. */
export interface Format {
  /** What it is, in a few words, for the survey. */
  readonly name: string;
  /**
   * `locale`: the language this copy is in. `source`: this is the language the code is written in (gettext and String Catalogs keep the source text as the key).
   * `counted`: the units the base counts, so a copy in a language with one form ("items_other" alone) is read as counted too.
   */
  read(text: string, o: { path: string; locale: string; source: boolean; counted?: ReadonlySet<string> }): Unit[];
  /** A text as it is meant, where the file has more than one way of writing it down (\' or ', &amp; or &): two that are the same here are the same. */
  means?(text: string): string;
  /** The languages inside, for a file that holds them all. */
  languages?(text: string): string[];
  /**
   * The copy in `locale`, with `values` (by unit id) in it. `target` is the copy as it is, or null when there is none yet: then it is made from `base`.
   * Everything not in `values` stays exactly as it was: the order, the comments, the spacing, the keys only this copy has.
   */
  write(o: { base: string; basePath: string; baseLocale: string; target: string | null; path: string; locale: string; values: ReadonlyMap<string, Value> }): string;
}

/** A catalog a format cannot carry on with, in words for the model. */
export class CannotLocalize extends Error {
  constructor(message: string) { super(message); this.name = "CannotLocalize"; }
}

export const isForms = (v: Value): v is Forms => typeof v !== "string";
/** The text a unit is told apart by: its forms run together. */
export const textOf = (v: Value): string => (isForms(v) ? Object.entries(v).map(([k, t]) => `${k}\u0001${t}`).join("\u0002") : v);
export const SEP = "\u001f";
