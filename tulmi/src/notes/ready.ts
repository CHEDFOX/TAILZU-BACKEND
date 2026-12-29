/**
 * WHEN A MEETING'S NOTES ARE READY (routes/notes.ts, after its to-dos are found): whoever wants to know is told, once a note.
 *
 *   onNoteReady(fn)        Nudj's capture (botsBots/planInWire.ts): the note's to-dos with a real name and a day become one card; and
 *                          Slack, for who has every note sent there (notes/slack.ts). Returns what takes it off again
 *   noteReady(user, note)  the notes route, when organising is done; never throws, never waits for the listener
 *
 * Kept apart so the notes route needs nothing of Nudj, and a note is ready the same way with Nudj off.
 */
import type { Note } from "../../../shared/types/api.js";

type Listener = (userId: string, note: Note) => Promise<unknown>;
const listeners = new Set<Listener>();

export function onNoteReady(fn: Listener): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export function noteReady(userId: string, note: Note): void {
  for (const fn of listeners) {
    try { void fn(userId, note).catch(() => undefined); } catch { /* a listener's failure is never the note's */ }
  }
}
