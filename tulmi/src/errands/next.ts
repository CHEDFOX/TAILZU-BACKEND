/**
 * WHAT A JOB CAN DO NOW, from its steps alone (no clock, no store, no model of its own).
 *
 * Steps that only look go side by side, and so do those that make a thing (makers.ts), which change nothing anybody else has; what changes something
 * goes one at a time, in the order planned. A step begins once every step it
 * needs has ended well. One whose need did not happen is skipped, and says so: nothing is sent or booked on half an answer. Nor is anything
 * changed after a step that only the person's own tap finishes (a payment, an order).
 */
import { OVER, type Errand, type Step } from "./types.js";

export const LOOKS_AT_ONCE = 3;
export const MAKES_AT_ONCE = 3;

/** Steps whose need ended without an answer, marked skipped; and the ones after those. */
export function skipUnmet(steps: Step[]): void {
  for (let again = true; again;) {
    again = false;
    for (const s of steps) {
      if (s.state !== "todo") continue;
      const needs = s.after.map((id) => steps.find((x) => x.id === id)!);
      const lost = needs.find((n) => OVER.has(n.state) && n.state !== "done");
      const theirs = s.does === "look" ? undefined : needs.find((n) => n.tap);
      if (!lost && !theirs) continue;
      s.state = "skipped";
      s.result = lost ? `It needed “${lost.title}” first.` : `“${theirs!.title}” still needs your tap. Ask me once that's done.`;
      again = true;
    }
  }
}

const ready = (s: Step, steps: readonly Step[]): boolean => s.state === "todo" && s.after.every((id) => steps.find((x) => x.id === id)?.state === "done");
const from = (s: Step): number => Math.max(s.at ?? 0, s.notBefore ?? 0);

/** The steps to begin now. `doing` counts the ones already going. */
export function startable(e: Pick<Errand, "steps">, now: number): Step[] {
  const going = e.steps.filter((s) => s.state === "doing" || s.state === "making");
  let looks = LOOKS_AT_ONCE - going.filter((s) => s.does === "look").length;
  let makes = MAKES_AT_ONCE - going.filter((s) => s.makes).length;
  let changes = going.some((s) => s.does !== "look" && !s.makes) ? 0 : 1;
  const out: Step[] = [];
  for (const s of e.steps) {
    if (!ready(s, e.steps) || from(s) > now) continue;
    if (s.makes ? makes-- > 0 : s.does === "look" ? looks-- > 0 : changes-- > 0) out.push(s);
  }
  return out;
}

/** When a step that is ready but for the clock may begin, or null when none is waiting on it. */
export function nextTime(e: Pick<Errand, "steps">): number | null {
  const times = e.steps.filter((s) => ready(s, e.steps)).map(from);
  return times.length ? Math.min(...times) : null;
}

export const isOver = (e: Pick<Errand, "steps">): boolean => e.steps.every((s) => OVER.has(s.state));
