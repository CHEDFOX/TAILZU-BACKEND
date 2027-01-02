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

/**
 * WHAT IS DONE AGAIN WHEN THEY SAY "TRY AGAIN": the steps that failed, and those given up because of them. What was done stays done, with what it came to.
 * Never one that may have gone through in part (it could happen twice), nor one they said no to.
 */
export function undone(steps: readonly Step[]): Step[] {
  const out = new Set(steps.filter((s) => s.state === "failed" && !s.partly && !s.unclear));
  for (let size = -1; size !== out.size;) {
    size = out.size;
    for (const s of steps) if (s.state === "skipped" && s.after.some((id) => [...out].some((x) => x.id === id))) out.add(s);
  }
  return steps.filter((s) => out.has(s));
}

const ASKED = ["id", "title", "bot", "who", "ask", "after", "does", "buys", "makes", "gives", "project", "at", "hint", "last"] as const;

/** The step as it was asked, with nothing of how it went but where its maker got to. `time`: which going again this is, so no run of it has an id of before. */
export const asNew = (s: Step, time: number): Step => ({ ...Object.fromEntries(ASKED.filter((k) => s[k] !== undefined).map((k) => [k, s[k]])), state: "todo", tries: 0, asked: time }) as Step;
/** How many times the job has gone again. */
export const timesAgain = (steps: readonly Step[]): number => Math.max(0, ...steps.map((s) => s.asked ?? 0));
