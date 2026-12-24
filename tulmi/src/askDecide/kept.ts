/**
 * WHAT WAS JUST DECIDED, HANDED TO ASK. The one key asks the brain what was meant (POST /v1/ask/decide) and a moment later the same
 * computer sends the words to Ask (POST /v1/agent), which used to work the meaning out again from nothing and could read it differently.
 *
 *   keepDecision(userId, d, now?)     the route, once the brain has decided
 *   takeDecision(userId, said, now?)  Ask, at a run's first words -> { do, screen } or null
 *
 * An installed app sends no id with it, so it is found by the words: Ask is handed either what was said or the goal made whole, so both
 * are kept, as digests (nothing said is held here). For KEPT_MS, once, for that person, in this process's memory: on another server, or
 * after a restart, there is none, and Ask reads the words itself as before. The caller never keeps one for a private window.
 */
import { createHash } from "node:crypto";
import type { AskDo } from "./index.js";

export const KEPT_MS = 30_000;
/** A person's last few: a second ask can come before the first has reached Ask. */
const PER_PERSON = 4;
const PEOPLE_MAX = 2_000;

interface One { at: number; keys: string[]; do: AskDo; screen: boolean }
const people = new Map<string, One[]>();
export function resetKeptDecisionsForTests(): void { people.clear(); }
export const keptPeopleForTests = (): number => people.size;

/** The words with nothing a hop can change: case, punctuation, spaces. Marks of every alphabet stay (Hindi's vowels are marks). */
const plain = (s: string): string => s.normalize("NFKC").toLowerCase().replace(/['’‘`]/g, "").replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
const keyOf = (s: string): string => { const p = plain(s); return p ? createHash("sha256").update(p).digest("base64url") : ""; };

export function keepDecision(userId: string, d: { words: string; goal?: string; do: AskDo; screen: boolean }, now: number = Date.now()): void {
  const keys = [...new Set([keyOf(d.words), keyOf(d.goal ?? "")])].filter(Boolean);
  if (!userId || !keys.length) return;
  // The same words said again: the newer decision is the one that counts.
  const list = (people.get(userId) ?? []).filter((o) => now - o.at < KEPT_MS && !o.keys.some((k) => keys.includes(k)));
  list.push({ at: now, keys, do: d.do, screen: d.screen });
  // Put back at the end, so the first in the map is always the one untouched longest.
  people.delete(userId);
  people.set(userId, list.slice(-PER_PERSON));
  for (const [id, l] of people) {
    if (people.size <= PEOPLE_MAX && now - l[l.length - 1]!.at < KEPT_MS) break;
    people.delete(id);
  }
}

export function takeDecision(userId: string, said: string, now: number = Date.now()): { do: AskDo; screen: boolean } | null {
  const list = people.get(userId);
  const key = keyOf(said);
  if (!list || !key) return null;
  const fresh = list.filter((o) => now - o.at < KEPT_MS);
  const hit = fresh.find((o) => o.keys.includes(key));
  const rest = fresh.filter((o) => o !== hit);
  if (rest.length) people.set(userId, rest); else people.delete(userId);
  return hit ? { do: hit.do, screen: hit.screen } : null;
}
