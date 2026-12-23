/** WHAT A JOB SAYS: taken on, asking, and ended. Built here from what each step came to: no model writes that something was done. */
import { cutAt } from "./cut.js";
import type { Errand, Step } from "./types.js";

export const TAKEN = "On it. I'll tell you when it's done.";
const ALL_MAX = 6000;

export const askingWords = (e: Errand, n: number): string =>
  `${n === 1 ? "One thing needs" : `${n} things need`} your yes to finish “${e.title}”. ${e.steps.some((s) => s.state === "done") ? "The rest that could be done is done." : "I'll carry on from there."}`;

export const wentThrough = (s: Step): boolean => s.state === "done" && !s.unchanged;

function lead(e: Errand): string {
  const done = e.steps.filter(wentThrough).length;
  const taps = e.steps.some((s) => s.opens?.length);
  if (done === e.steps.length) return taps ? `“${e.title}” is ready. The last tap is yours, below.` : `Done: ${e.title}.`;
  return done ? `I did part of “${e.title}”, not all of it.` : `I couldn't do “${e.title}”.`;
}

function ended(s: Step): string {
  const why = s.result ? ` ${s.result}` : "";
  switch (s.state) {
    case "failed": return `not done.${why}`;
    case "declined": return s.cards?.some((c) => c.end === "denied") ? "left alone, as you said no." : "not done. It waited a day for your yes.";
    case "skipped": return `not done.${why}`;
    case "unsure": return `not sure. I was cut off while doing it, so check before asking again.${why}`;
    // What a change came to is said, never only that it was done; what was only looked up fed the steps after it.
    default: return s.unchanged ? `nothing was changed.${why}` : s.does === "look" ? "done." : cutAt(s.result ?? "done.", 400).replace(/\s*\n+\s*/g, " ");
  }
}

/** The answers worth reading are those nothing else was built on; the rest are one line each. */
export function endWords(e: Errand): string {
  const last = (s: Step): boolean => !e.steps.some((x) => x.after.includes(s.id) && wentThrough(x));
  const full = e.steps.filter((s) => wentThrough(s) && last(s) && s.result);
  const room = Math.floor(ALL_MAX / Math.max(1, full.length));
  const lines = e.steps.filter((s) => !full.includes(s)).map((s) => `- ${s.title}: ${ended(s)}`);
  const answers = full.map((s) => (full.length > 1 || e.steps.length > 1 ? `${s.title}\n${cutAt(s.result!, room)}` : cutAt(s.result!, room)));
  return [lead(e), ...(lines.length ? [lines.join("\n")] : []), ...answers].join("\n\n");
}

/** What a step is told: its ask, and that there is nobody to ask. */
export function askWords(s: Step): string {
  const how = s.does === "look" ? "Only look things up: change nothing." : "Do exactly this and nothing more.";
  return `${s.ask}\n\n(${s.after.length ? "What the steps before this found is attached. " : ""}${how} Nobody is here to answer a question: take the sensible choice and say in a few words what you chose. If it can't be done, say so and why.)`;
}
