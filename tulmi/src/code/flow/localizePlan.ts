/**
 * "/localize hindi, spanish: only the settings screen", TYPED IN THE XODE CHAT, MADE INTO A PLAN (docs/localize.md). No model: the languages are read by code
 * (localize/langs.ts) and the steps come from what the project really has, so the plan is there at once and costs nothing. Like any plan it is only a
 * plan: the person's one yes starts the work.
 *
 *   localizeAsk(text)              the command's languages and the rest of what was said, or null when the message is not this command
 *   lookFor(project's files)       what the project has: its catalogs, its languages, how much is still written in the code
 *   localizePlan(plan, ask, seen)  the chat's next plan, or what to ask the person when there is nothing to go on
 */
import { findCatalogs, languagesOf, sourceOf, type Catalog } from "../localize/catalogs.js";
import { isRtl, languagesIn, nameOf, sameLanguage, tagOf } from "../localize/langs.js";
import { inCode } from "../localize/tool.js";
import type { StoredText } from "../project/types.js";
import { STEPS_MAX, type ProjectPlan } from "./plan.js";

interface LocalizeAsk { languages: string[]; rest: string }
export function localizeAsk(text: string): LocalizeAsk | null {
  const m = /^\s*\/(?:locali[sz]e|translate)(?=$|[\s:,])[\s:,]*([\s\S]*)$/i.exec(text);
  return m ? languagesIn(m[1]!) : null;
}

export interface Seen { catalogs: Catalog[]; /** Besides the one it is written in. */ languages: string[]; from: string; texts: number; files: number; /** What the catalogs' words come to, in bytes, in the language they are written in, and what each language already has of it. */ bytes: number; has: Record<string, number> }
export function lookFor(files: Iterable<string | { path: string; size?: number }>, texts: readonly StoredText[]): Seen {
  const sizes = new Map([...files].map((f) => (typeof f === "string" ? [f, 0] : [f.path, f.size ?? 0])));
  const catalogs = findCatalogs(sizes.keys());
  // The words an Apple or gettext catalog holds are the ones in the code: the index cannot tell which are in it.
  const keyed = catalogs.some((c) => /\.(?:strings|xcstrings|pot?)$/i.test(c.base.path));
  const code = keyed ? new Map<string, string[]>() : inCode(texts, catalogs, new Set());
  return { catalogs, languages: languagesOf(catalogs), from: sourceOf(catalogs), bytes: catalogs.reduce((n, c) => n + (sizes.get(c.base.path) ?? 0), 0), has: hasOf(catalogs, sizes), texts: [...code.values()].reduce((n, t) => n + t.length, 0), files: code.size };
}

function hasOf(catalogs: readonly Catalog[], sizes: ReadonlyMap<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const c of catalogs) for (const x of c.copies) { const t = tagOf(x.locale); if (t) out[t] = (out[t] ?? 0) + Math.min(sizes.get(x.path) ?? 0, sizes.get(c.base.path) ?? 0); }
  return out;
}

/**
 * WHAT A JOB OF THIS SIZE MAY SPEND, IN PAISE, so that one yes is enough for the whole of it: what any job may, and more for every text to move out of the code
 * and every kilobyte to put into every language, and for looking each language up. Worked out from the tiers' own prices, which are above what the models cost, so it is a ceiling and not a
 * guess at the bill; the person's plan still has its own limits over it (you/limits.ts).
 */
const PAISE_PER_KB = 15;
const PAISE_PER_TEXT = 4;
const PAISE_PER_FILE = 25;
/** Studying the product, and looking a language up and choosing its words. */
const PAISE_TO_STUDY = 600;
const PAISE_PER_LANGUAGE = 1200;
const BUDGET_MAX_PAISE = 300_000;
/** From here on the person is told, before the yes, that it is a big job. */
const BIG_PAISE = 10_000;
export function budgetFor(seen: Seen, tags: readonly string[], base: number): number {
  // Texts still in the code have to be translated too, at about 60 bytes each with their key.
  const total = seen.bytes + seen.texts * 60;
  const kb = tags.reduce((n, t) => n + Math.max(0, total - (seen.has[t] ?? 0)), 0) / 1024;
  return Math.max(base, Math.min(BUDGET_MAX_PAISE, Math.ceil(base + (kb > 0 ? PAISE_TO_STUDY + tags.length * PAISE_PER_LANGUAGE : 0) + kb * PAISE_PER_KB + seen.texts * PAISE_PER_TEXT + seen.files * PAISE_PER_FILE)));
}
/** The same for an agreed plan, from its own words. */
export function planBudget(goal: string, seen: Seen, base: number): number {
  const asked = languagesIn(goal).languages.filter((l) => !sameLanguage(l, seen.from));
  return budgetFor(seen, asked.length ? asked : seen.languages, base);
}

const all = (names: readonly string[]): string => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
const about = (n: number): string => (n < 20 ? String(n) : `about ${Math.round(n / 10) * 10}`);
const s = (n: number): string => (n === 1 ? "" : "s");

const WHICH_LANGUAGES = "Which languages? Name them after the command, like /localize Hindi, Spanish. You can say more after them: /localize Hindi: only the settings screen, informal.";

/** `seen` is null when the project could not be looked at: the steps then say to look first. `during`: the work is going on, so its plan grows. */
export function localizePlan(was: ProjectPlan, ask: LocalizeAsk, seen: Seen | null, o: { during?: boolean; now?: number } = {}): { plan: ProjectPlan; say: string } | { ask: string } {
  const from = seen?.from ?? "en";
  const wanted = ask.languages.filter((l) => !(seen?.catalogs.length && sameLanguage(l, from)));
  if (ask.languages.length && !wanted.length) return { ask: `The words of this app are already in ${nameOf(from)}. ${WHICH_LANGUAGES}` };
  const tags = wanted.length ? wanted : seen?.languages ?? [];
  if (!tags.length) return { ask: WHICH_LANGUAGES };

  const names = tags.map(nameOf);
  const fresh = tags.filter((t) => !seen?.languages.some((l) => sameLanguage(l, t) || l.split("-")[0] === t));
  const into = wanted.length ? `Localize into ${all(names)}` : `Bring every translation up to date: ${all(names)}`;
  const goal = `${into}${ask.rest ? `${wanted.length ? ":" : "."} ${ask.rest}` : ""}`;
  const where = seen?.catalogs[0]?.base.path;
  const count = seen?.texts ? `${about(seen.texts)}, in ${seen.files} file${s(seen.files)}` : "";
  const rtl = fresh.filter(isRtl);
  const steps = [
    ...(goal.length > 200 ? [`As the owner said it: ${ask.rest}`] : []),
    ...(!seen ? ["Find where the app keeps its words, and move any still written in the code there"]
      : !seen.catalogs.length ? [`Set up translations the usual way for this project, and move the words people see out of the code into it${count ? ` (${count})` : ""}`]
        : seen.texts ? [`Move the words still written in the code into ${where}${ask.rest ? ", as far as this covers them" : ""} (${count})`] : []),
    `Look up how apps like this one are worded in ${all(names)}, region by region, and keep the chosen words in the project`,
    `Translate everything missing into ${all(names)}, by where each text stands, with every placeholder, plural and tag checked`,
    "Let buttons, tabs and the rest grow with their words, and see every language in the running app where it can be run",
    ...(fresh.length ? [`Add ${all(fresh.map(nameOf))} to the languages people can choose${rtl.length ? `, laid out right to left for ${all(rtl.map(nameOf))}` : ""}`] : []),
    "Run the project's checks and mend what this broke",
  ];

  // While the work goes on, what was agreed stays and this comes after it; in one step when there is no room for its own.
  const room = STEPS_MAX - was.steps.length;
  const plan: ProjectPlan = o.during
    ? {
      ...was, v: was.v + 1, status: "proposed", change: into, at: o.now ?? Date.now(), goal: `${was.goal}. Then: ${goal}`.slice(0, 200), localizes: true,
      steps: room >= steps.length ? [...was.steps, ...steps] : [...was.steps.slice(0, STEPS_MAX - 1), [...was.steps.slice(STEPS_MAX - 1), goal].join(". Then: ")],
    }
    : { ...was, v: was.v + 1, status: "proposed", goal: goal.length > 200 ? into.slice(0, 200) : goal, steps, change: undefined, mockup: undefined, localizes: true, jobId: undefined, at: o.now ?? Date.now() };

  const found = !seen ? "I couldn't look through the project just now, so the plan starts with that."
    : !seen.catalogs.length ? `The app's words are written in its code${count ? ` (${count})` : ""}. They have to be in one place before they can be translated.`
      : `The app keeps its words in ${where}${seen.catalogs.length > 1 ? ` and ${seen.catalogs.length - 1} more file${s(seen.catalogs.length - 1)}` : ""}${seen.languages.length ? `, and has ${all(seen.languages.map(nameOf))} already` : ""}.${count ? ` Some are still written in the code (${count}).` : ""}`;
  const big = seen && budgetFor(seen, tags, 0) > BIG_PAISE;
  return { plan, say: `${found}${big ? " This is a big one: it takes a while and uses more of your plan than most jobs do." : ""} Approve the plan below and I'll do all of it in one go.` };
}
