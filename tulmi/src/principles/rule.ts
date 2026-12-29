/**
 * THE RULE FOR EVERY PROMPT, in one place, so that the tests, the roles and the prompts outside them hold to the same one.
 *
 * A prompt sets principles and the model follows them. It is never taught by cases: a case covers itself and the next one is always
 * missing, so a prompt made of cases only grows. What is written for a model is therefore one of three things:
 *
 *   who it is       one line
 *   principles      one imperative line each, at most PRINCIPLE_MAX characters: no example, no sample wording, no reason why
 *   the form        what the parser reads: fields, enums, limits, units. Nothing about how to do the work
 *
 * Facts are not in it either: they come with the call, or are looked up. Cases belong in evals/, where they test a principle instead of
 * standing in for one.
 */
import { PRINCIPLE_MAX } from "./library.js";

/** Said where a case is about to be given. */
export const EXAMPLE_MARKERS = /\be\.g\.|\bi\.e\.|for example|for instance|such as|example:|\bexamples?\b|\blike\s+["`'“]/i;
/** Said where a reason is about to be given. */
export const REASON_MARKERS = /\bbecause\b|\bthat is why\b|\bwhich is why\b|\bin other words\b|\bthe reason is\b/i;
/** Someone's words, given as a model to copy: two words or more in quotes. A name of one word in quotes is a field's. */
export const SAMPLE_WORDS = /["“][^"”{}[\]:|]*\s[^"”{}[\]:|]*["”]/;
/** The most of its own principles one prompt may have: past this it is a list of cases again. */
export const RULES_MAX = 18;

/** What is wrong with a line as a principle: empty when nothing is. */
export function faultsOf(line: string): string[] {
  const out: string[] = [];
  if (line.length > PRINCIPLE_MAX) out.push(`${line.length} characters, over ${PRINCIPLE_MAX}`);
  if (line !== line.trim() || line.includes("\n")) out.push("not one line");
  if (!/[.]$/.test(line)) out.push("no full stop");
  if (EXAMPLE_MARKERS.test(line)) out.push("gives an example");
  if (REASON_MARKERS.test(line)) out.push("gives a reason");
  if (SAMPLE_WORDS.test(line)) out.push("gives sample wording");
  return out;
}

/** The layout every prompt has: who it is, its principles, the form of its answer. */
export function layOut(o: { who: string; rules: readonly string[]; form?: string }): string {
  return [o.who, ...(o.rules.length ? [`Principles:\n${o.rules.map((x) => `- ${x}`).join("\n")}`] : []), ...(o.form ? [`Output: ${o.form}`] : [])].join("\n");
}
