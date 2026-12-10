/**
 * WHAT EACH DEPARTMENT IS TOLD FROM THE TREATMENT. Three readers, three tellings, all pure and all "" (or null) when there is no treatment,
 * so a call site adds one line and a creation without a treatment is asked for exactly as it was before.
 *
 *   tellMaker   for whoever writes the thing (the director, the art director's brief, the 3D planner and builder): what it is for, what
 *               is fixed, the approach and why, the one craft page that applies, what will go wrong and the plan for it, and what it must
 *               show. Their request still wins where the two differ: a treatment is a reading of it, not a replacement.
 *   tellEye     for whoever judges the result: the purpose and the checks, numbered, so the answer can say which were missed
 *               (EYE_FIELD is the line a checking role's contract adds; `missedOf` reads the answer back into the checks' own words).
 *   tellPerson  for the page: how the request was read, in plain words. Never a craft's page, a model, a prompt or a number.
 */
import { craftOf } from "./craft.js";
import type { Treatment } from "./types.js";

type T = Treatment | null | undefined;

export function tellMaker(t: T, o: { page?: boolean } = {}): string {
  if (!t) return "";
  const craft = craftOf(t.kind, t.craft);
  return [
    "How this request was read before it reached you. Work to it; where it and the request differ, the request wins.",
    `What it is for: ${t.purpose}${t.viewer ? ` Seen by: ${t.viewer}` : ""}`,
    t.must.length ? `Fixed by their words, to be kept exactly: ${t.must.join("; ")}.` : "",
    t.assumed.length ? `Decided for them, since they did not say: ${t.assumed.join("; ")}.` : "",
    `The approach: ${t.idea}${t.why ? ` (${t.why})` : ""}`,
    craft && o.page !== false ? `How ${craft.name.toLowerCase()} is done:\n${craft.decide.map((d) => `- ${d}`).join("\n")}\nRuined by: ${craft.avoid}` : "",
    t.hazards.length ? `Made so that it does not go wrong: ${t.hazards.map((h) => `${h.risk} -> ${h.plan}`).join("; ")}.` : "",
    `It has worked when: ${t.accept.join("; ")}.`,
  ].filter(Boolean).join("\n");
}

/** The line a checking role's contract carries for the field `tellEye` asks for. */
export const EYE_FIELD = '"missed":[the numbers of the listed checks the result does NOT meet; [] when it meets them all or none were listed]';

export function tellEye(t: T): string {
  if (!t || !t.accept.length) return "";
  return [
    `What it is for: ${t.purpose}`,
    "It has worked only if each of these is so. Look for each one in what you are shown, and answer \"missed\" with the numbers of those that are not:",
    ...t.accept.map((a, i) => `${i + 1}. ${a}`),
  ].join("\n");
}

/** The checks an eye said were missed, in their own words. Numbers that are not a check's are dropped. */
export function missedOf(raw: unknown, t: T): string[] {
  if (!t || !Array.isArray(raw)) return [];
  const seen = new Set<number>();
  for (const x of raw) {
    const n = typeof x === "number" ? x : typeof x === "string" ? Number.parseInt(x, 10) : Number.NaN;
    if (Number.isInteger(n) && n >= 1 && n <= t.accept.length) seen.add(n);
  }
  return [...seen].sort((a, b) => a - b).map((n) => t.accept[n - 1] as string);
}

/** What a retry is told about the checks the last attempt missed: the instruction a fix or a retake starts from. */
export function tellRetry(missed: readonly string[]): string {
  return missed.length ? `The last attempt did not show: ${missed.join("; ")}. Make these plainly so this time.` : "";
}

export interface PersonLine { label: string; text: string }

/** How it was read, for the person. Short: the purpose, the idea, what was assumed, what was uncertain. */
export function tellPerson(t: T): { title: string; lines: PersonLine[] } | null {
  if (!t) return null;
  const craft = craftOf(t.kind, t.craft);
  const lines: PersonLine[] = [
    ...(craft ? [{ label: "Made as", text: craft.name }] : []),
    { label: "What it is for", text: t.purpose },
    { label: "The idea", text: t.idea },
    ...(t.assumed.length ? [{ label: "I assumed", text: t.assumed.join(" ") }] : []),
    ...(t.unsure ? [{ label: "I was not sure about", text: t.unsure }] : []),
    ...(t.accept.length ? [{ label: "I will check that", text: t.accept.join("; ") }] : []),
  ];
  return { title: "How I read it", lines };
}
