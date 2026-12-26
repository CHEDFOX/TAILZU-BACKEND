/**
 * THE LAST FEW QUESTIONS AND ANSWERS, FOR A DEVICE THAT DOES NOT SEND THEM.
 *
 *   recentThread(key, now?)        what was asked and answered here just now, oldest first
 *   keepTurnOf(key, turn, now?)    a run that ended with an answer
 *
 * "Tell me about these pants", then "should I buy them?": a conversation held in the desktop's card sends its turns with each question
 * (req.thread), but each ask of the one key is a run of its own and comes with none, and so does the phone's Ask, so "them" was nothing. Kept
 * here for RECENT_MS after the last, a few turns per person and kind of device (`key`), in this process's memory only and never written down: on another
 * server the next question starts afresh, as it always did. The caller keeps nothing of a private window or an off-limits screen.
 *
 *   goesOn(kind, userId, run?, now?)   the same, for a route: "" people (a token several share), and the switch, are its to check
 *   keepGoing(kind, userId, turn, now?)
 *   forgetRecent(userId)               with whatever else of theirs is cleared
 *
 * Held to what everything kept of a person is: nothing while "Use what you've told your bots" is off (context/keep.ts keepsOn), nothing for a
 * sign-in that is nobody's own. A run (`run`: its id) goes on from the thread it began with until it ends, however long it takes.
 */
import type { AgentThreadTurn } from "../../../shared/types/api.js";
import { keepsOn, secretish } from "../context/keep.js";

export const RECENT_MS = 5 * 60_000;
export const RECENT_TURNS = 4;
const PEOPLE_MAX = 2_000;
const ASKED = 500;
const ANSWERED = 1_500;

const people = new Map<string, { at: number; turns: AgentThreadTurn[] }>();
/** The thread a run began with, by person and run. */
const runs = new Map<string, { at: number; turns: AgentThreadTurn[] }>();
const RUN_MS = 30 * 60_000;
export function resetRecentForTests(): void { people.clear(); runs.clear(); }

const line = (s: string, n: number): string => s.replace(/\s+/g, " ").trim().slice(0, n);

export function recentThread(key: string, now: number = Date.now()): AgentThreadTurn[] {
  const had = people.get(key);
  return had && now - had.at < RECENT_MS ? had.turns : [];
}

export function keepTurnOf(key: string, turn: AgentThreadTurn, now: number = Date.now()): void {
  const asked = line(turn.asked, ASKED), answered = line(turn.answered ?? "", ANSWERED);
  if (!key || !asked || !answered) return;
  const turns = [...recentThread(key, now), { asked, ...(turn.app ? { app: line(turn.app, 60) } : {}), answered }].slice(-RECENT_TURNS);
  people.delete(key);
  people.set(key, { at: now, turns });
  for (const [id, p] of people) {
    if (people.size <= PEOPLE_MAX && now - p.at < RECENT_MS) break;
    people.delete(id);
  }
}

type Kind = "desk" | "phone";
const ofNobody = (userId: string): boolean => !userId || userId.startsWith("static-");
const on = (userId: string): Promise<boolean> => keepsOn(userId).catch(() => false);

export async function goesOn(kind: Kind, userId: string, run?: { id: string; step: number }, now: number = Date.now()): Promise<AgentThreadTurn[]> {
  if (ofNobody(userId)) return [];
  const key = run ? `${userId}:${run.id}` : "";
  if (run && run.step > 0) {
    const had = runs.get(key);
    return had && now - had.at < RUN_MS ? had.turns : [];
  }
  const kept = recentThread(`${kind}:${userId}`, now);
  const turns = kept.length && await on(userId) ? kept : [];
  if (key) {
    runs.delete(key);
    if (turns.length) runs.set(key, { at: now, turns });
    for (const [id, r] of runs) {
      if (runs.size <= PEOPLE_MAX && now - r.at < RUN_MS) break;
      runs.delete(id);
    }
  }
  return turns;
}

export async function keepGoing(kind: Kind, userId: string, turn: AgentThreadTurn, now: number = Date.now()): Promise<void> {
  // "The password on that card is …" is answered, and gone.
  if (!ofNobody(userId) && !secretish(turn.asked) && !secretish(turn.answered ?? "") && await on(userId)) keepTurnOf(`${kind}:${userId}`, turn, now);
}

export function forgetRecent(userId: string): void {
  for (const kind of ["desk", "phone"]) people.delete(`${kind}:${userId}`);
  for (const key of runs.keys()) if (key.startsWith(`${userId}:`)) runs.delete(key);
}
