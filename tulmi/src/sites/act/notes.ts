/**
 * WHAT X0 REMEMBERS WHILE IT WORKS A SITE (docs/site-act.md "What it remembers").
 *
 *   noteOf(note, page)    a line to keep from the page it is leaving, or why it is not kept: every figure in it is on that page
 *   keepNote(notes, n)    the notes with it, the oldest going first when there are too many
 *   inNotes(notes, w)     are these words in them? A comparison's answer is often on a page it has left
 *
 * A page is shown to the model once, while it is open. What a later page needs from it (the price of the first of three) is only here.
 */
import type { ActPage } from "./page.js";

const NOTE_MAX = 320, NOTES_MAX = 16;

const figures = (s: string): string[] => (s.replace(/(\d)[,\s](?=\d)/g, "$1").match(/\d+(?:\.\d+)?/g) ?? []).filter((x) => x.length > 1);

export function noteOf(raw: string | null | undefined, page: Pick<ActPage, "text" | "title" | "url">): { note: string } | { no: string } | null {
  const words = (raw ?? "").replace(/\s+/g, " ").trim().slice(0, NOTE_MAX);
  if (words.length < 3) return null;
  const has = new Set(figures(`${page.title} ${page.text}`)), made = figures(words).filter((x) => !has.has(x));
  if (made.length) return { no: `the note was not kept: ${made.slice(0, 3).join(", ")} is not on this page` };
  let path = "";
  try { path = new URL(page.url).pathname.slice(0, 80); } catch { /* no address to name */ }
  return { note: `${path ? `(${path}) ` : ""}${words}` };
}

export function keepNote(notes: readonly string[], note: string): string[] {
  return [...notes.filter((n) => n !== note), note].slice(-NOTES_MAX);
}

const flat = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
export function inNotes(notes: readonly string[], words: string): boolean {
  const w = flat(words);
  return w.length >= 3 && notes.some((n) => ` ${flat(n)} `.includes(` ${w} `));
}
