/**
 * WHAT IS KEPT OF SOMETHING MADE, so it can be made again (pure). Each answers the kind, the words and the settings of a recipe, or why
 * there is nothing to keep, in words.
 */
import type { EditOp } from "../edit/ops.js";
import { active, stackOf } from "../edit/stack.js";
import type { EditRow, EditVersion } from "../edit/types.js";
import type { Picture } from "../store.js";
import type { Film, FilmLike } from "../types.js";
import type { RecipeKind, RecipeSettings } from "./types.js";

export interface Kept {
  kind: RecipeKind;
  words: string;
  settings: RecipeSettings;
  /** A film's: still pointing at the film's own files. The service copies them. */
  keep?: FilmLike;
  /** The picture its look comes from, still where it was made. */
  look?: string;
}
export type Why = { why: string };

const WORDS_MAX = 3600;
/** The words of the changes made after it, put behind what was asked first. */
const withChanges = (words: string, changes: readonly string[]): string => {
  const more = changes.map((c) => c.trim().replace(/[.\s]+$/, "")).filter(Boolean);
  return (more.length ? `${words.trim()}\nAlso: ${more.join(". ")}.` : words.trim()).slice(0, WORDS_MAX);
};

export const fromPicture = (p: Picture): Kept => ({ kind: "picture", words: p.words.slice(0, WORDS_MAX), settings: p.kind === "edit" ? { photo: true } : {}, look: p.key });

export function fromFilm(f: Film): Kept | Why {
  if (!f.script) return { why: "That video isn't made yet. Save it once it is." };
  const { bible, shots } = f.script;
  const still = f.shots.find((s) => s.still)?.still ?? bible.lookRef ?? undefined;
  return {
    kind: "film", words: f.idea.slice(0, WORDS_MAX),
    settings: { tier: f.tier, aspect: f.aspect, seconds: f.length, voice: f.voice, language: bible.language, ...(f.lane ? { lane: f.lane } : {}) },
    keep: { bible, rhythm: shots.slice(0, 12).map((s) => `${s.n}. ${s.size}, ${s.move}, ${s.seconds}s: ${s.beat}`.slice(0, 160)) },
    ...(still ? { look: still } : {}),
  };
}

/** The versions the one on show is made of, after the one its line starts at. */
function line(row: EditRow): { base: EditVersion; made: EditVersion[] } | null {
  const v = row.versions.find((x) => x.n === row.head);
  if (!v) return null;
  const s = stackOf(v), base = row.versions.find((x) => x.n === s.base) ?? v;
  return { base, made: active(s).flatMap((n) => { const m = row.versions.find((x) => x.n === n); return m ? [m] : []; }) };
}

/** An edit as it can be done to another file, or null when it was only about the one it was made for. */
function elsewhere(op: EditOp): EditOp | null {
  if (op.do === "crop" || !(op.area || op.shape)) return op;
  // Where a thing was in that picture says nothing about where it is in the next one: what is meant has to be said in words.
  const { area: _area, shape: _shape, ...rest } = op;
  return op.do === "erase" && !op.text ? null : rest;
}

/** The edits in order, the files they use counted across all of them. */
export function stepsOf(row: EditRow): { ops: EditOp[]; files: string[]; did: string } {
  const ops: EditOp[] = [], files: string[] = [], did: string[] = [];
  for (const v of line(row)?.made ?? []) {
    const before = files.length, mine = (v.ops ?? []).flatMap((op) => { const o = elsewhere(op); return o ? [{ ...o, ...(o.file ? { file: o.file + before } : {}) }] : []; });
    if (!mine.length) continue;
    ops.push(...mine);
    files.push(...(v.files ?? []));
    did.push(v.what);
  }
  return { ops: ops.slice(0, 12), files, did: did.join(", ").slice(0, 300) };
}

/** A project at the edit desk. `first` is the picture or the film it was opened from, when that is one of the cinema bot's and still there. */
export function fromEdit(row: EditRow, first: { picture?: Picture | null; film?: Film | null }): Kept | Why {
  const l = line(row);
  if (!l) return { why: "It isn't made yet. Save it once it is." };
  const said = l.made.map((v) => v.words || v.what), head = l.made.at(-1) ?? l.base;
  if (row.origin_kind === "picture" && first.picture) return { ...fromPicture(first.picture), words: withChanges(first.picture.words, said), look: head.key };
  if (row.origin_kind === "film" && first.film) return fromFilm(first.film);
  if (row.origin_kind === "song") {
    const a = l.base.asked;
    return {
      kind: "song", words: withChanges(l.base.words || row.name, said),
      settings: { seconds: Math.round(a?.seconds ?? l.base.seconds) || 120, ...(a?.lyrics ? { lyrics: a.lyrics } : {}), ...(a?.instrumental ? { instrumental: true } : {}) },
    };
  }
  if (row.origin_kind === "motion") return { kind: "move", words: l.base.words, settings: { seconds: Math.round(l.base.asked?.seconds ?? l.base.seconds) || 5 } };
  const s = stepsOf(row);
  if (!s.ops.length) return { why: row.origin_kind === "upload" ? "Nothing has been changed on it yet, so there is nothing to do again." : "What it was made from is gone, so it can't be made again." };
  return { kind: "edit", words: s.did, settings: { thing: row.kind, ops: s.ops, files: s.files, did: s.did }, ...(row.kind === "image" ? { look: head.key } : {}) };
}
