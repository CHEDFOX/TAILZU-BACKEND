/** WHAT A JOB SAYS: taken on, asking, and ended. Built here from what each step came to: no model writes that something was done. */
import { cutAt } from "./cut.js";
import type { Errand, Step } from "./types.js";

export const TAKEN = "On it. I'll tell you when it's done.";
const ALL_MAX = 6000;

/** What it asks: a yes to `n` changes, a tap for what is done on a site on their phone, and a site or an app to connect for the steps that wait on one. */
export function askingWords(e: Errand, n: number, short: readonly Step[] = [], taps: readonly Step[] = []): string {
  const yes = n ? `${n === 1 ? "One thing needs" : `${n} things need`} your yes to finish “${e.title}”.` : "";
  const connect = short.length ? `${n ? "It also needs" : `“${e.title}” needs`} something connected first: ${short.map((s) => s.title).join(", ")}. ${short.some((s) => (s.needs?.length ?? 0) > 1) ? "Pick one below" : "Connect it below"} and I'll carry on by myself.` : "";
  const tap = taps.length ? `${taps.map((s) => `“${s.title}”`).join(" and ")} ${n ? "also " : ""}${taps.length > 1 ? "are" : "is"} done on your phone. Tap below and I'll do it there, then carry on by myself.` : "";
  return [yes, tap, connect || (tap ? "" : (e.steps.some((s) => s.state === "done") ? "The rest that could be done is done." : "I'll carry on from there."))].filter(Boolean).join(" ");
}

/** A maker that waits for them, and where they answer it. */
export const waitWords = (s: Step): string => {
  const why = (s.work?.waits ?? "").trim().replace(/[.]+$/, "");
  return `“${s.title}” needs you before it can go on: ${why}${/[?!]$/.test(why) ? "" : "."} Answer below and I'll carry on by myself.`;
};

/**
 * How a step's answer says it ended: "NOT DONE: ..." and "ALREADY: ..." are what askWords asks it to begin with. Its words without them.
 * Without either word, what went through decides (service.ts).
 */
export function endOf(text: string): { how: "cant" | "already" | null; text: string } {
  const m = /^[\s*_#>"“]*(NOT DONE|ALREADY)[\s*_]*[:：][\s*_]*/i.exec(text);
  if (!m) return { how: null, text };
  return { how: m[1]!.toUpperCase() === "ALREADY" ? "already" : "cant", text: text.slice(m[0].length).trim() };
}

export const wentThrough = (s: Step): boolean => s.state === "done" && !s.unchanged;

function lead(e: Errand): string {
  const done = e.steps.filter(wentThrough).length;
  const taps = e.steps.some((s) => s.opens?.length || s.order), pull = e.steps.some((s) => s.makes === "code" && wentThrough(s));
  if (done === e.steps.length) return taps ? `“${e.title}” is ready. The last tap is yours, below.` : pull ? `“${e.title}” is ready. Nothing in your project changes until you merge it.` : `Done: ${e.title}.`;
  return done ? `I did part of “${e.title}”, not all of it.` : `I couldn't do “${e.title}”.`;
}

function ended(s: Step): string {
  const why = s.result ? ` ${s.result}` : "";
  switch (s.state) {
    case "failed": return `${s.partly ? "only partly done" : "not done"}.${why}`;
    case "declined": return s.phone ? (s.result ? `left there.${why}` : "not done. It waited a day for your tap.") : s.needs ? "not done. It waited a day for something to be connected." : s.cards?.some((c) => c.end === "denied") ? "left alone, as you said no." : "not done. It waited a day for your yes.";
    case "skipped": return `not done.${why}`;
    case "unsure": return s.phone ? `not sure.${why}` : `not sure. I was cut off while doing it, so check before asking again.${why}`;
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

/** What a step is told: its ask, what the lead said of a try before, and that there is nobody to ask. */
export function askWords(s: Step): string {
  const how = s.does === "look" ? "Only look things up: change nothing." : "Do exactly this and nothing more.";
  const another = s.hint ? `\n\n(This was tried before and not done. Do it this way, as far as it fits what is asked above: ${s.hint})` : "";
  return `${s.ask}${another}\n\n(${s.after.length ? "What the steps before this found is attached. " : ""}${how} Nobody is here to answer a question: take the sensible choice and say in a few words what you chose. ${s.does === "look" ? "" : "If it is already so and nothing needs changing, begin your answer with “ALREADY:”. "}If it can't be done, or you have no tool for it, begin your answer with “NOT DONE:” and say what was missing. Those two words stay in English.)`;
}
