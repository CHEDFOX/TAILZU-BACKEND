/**
 * THE NEXT THING TO DO ON A SITE, FROM WHAT IS ON THE PAGE NOW (docs/site-act.md).
 *
 *   nextStep(userId, q, deps)   one model call: the task, what was done so far, what the person answered and the page, in; one step out.
 *                               null when no model answered
 *
 * One look at a time, because a site is not known until it is looked at: the button is called something else, a drawer opens, the thing
 * is out of stock. What it saw before is in its own notes and its plan (notes.ts), which it writes with its answer: no call of its own is spent
 * on either. The first look, where the way is chosen, is thought about longer, and so is one after two that came to nothing; one that keeps coming to nothing goes to a stronger model. But what is plain from ONE look is done in one go (`then`): a form's four boxes and its button are one answer, not five.
 * The page is data, fenced; what a step may do is not decided here (guard.ts), and each of several is held to the same rules.
 */
import { z } from "zod";
import { askJson } from "../../code/work/model.js";
import { fenced } from "../../agent/prompt.js";
import type { ActPage } from "./page.js";
import { STEP_KINDS } from "./guard.js";

export const NextStepReply = z.object({
  /** What the page is and what it shows of the task: thought before the step, never shown. */
  see: z.string(),
  /** What the person reads while it happens. */
  say: z.string(),
  do: z.enum(["press", "type", "pick", "open", "find", "picture", "down", "up", "back", "wait", "ask", "theirs", "done", "stuck"]),
  n: z.number().int().nullish(),
  text: z.string().nullish(),
  url: z.string().nullish(),
  enter: z.boolean().nullish(),
  is: z.enum(STEP_KINDS).nullish(),
  about: z.string().nullish(),
  proof: z.string().nullish(),
  /** The rest of what is plain from this same look, done straight after: the other boxes of a form, a choice, and the press that sends it. */
  then: z.array(z.object({ do: z.enum(["press", "type", "pick"]), n: z.number().int(), text: z.string().nullish(), is: z.enum(STEP_KINDS).nullish() })).max(12).nullish(),
  /** The way it means to go, on the first look and whenever that changes. */
  plan: z.string().nullish(),
  /** What a later page needs from this one: kept, and shown with every look after. */
  note: z.string().nullish(),
  /** When there is a task after this one: what it will need from here. */
  carry: z.string().nullish(),
}).strict();
export type NextStep = z.infer<typeof NextStepReply>;

/** What one step may cost, held by the gateway before the call. */
export const SITE_ACT_PAISE = 160;
/** The same, for the few looks a stronger model is asked about. */
const AGAIN_PAISE = 700;

export interface StepAsk {
  site: string;
  name: string;
  task: string;
  /** What X0 knows of them on this site, a line each: words a site wrote. */
  facts: readonly string[];
  /** The site's own pages, by what they are: "Orders: https://…". */
  places: readonly string[];
  /** What was done, oldest first, each with what came of it. */
  done: readonly string[];
  /** What the person was asked and said. */
  answers: readonly string[];
  /** What was done before this, on another site, for this. */
  from?: string;
  /** What comes after this, on another site. */
  after?: string;
  /** The way it chose, and what it kept from the pages before. */
  plan?: string;
  notes?: readonly string[];
  /** What worked here before, for them (ways.ts). */
  ways?: readonly string[];
  /** "plan": the first look. "hard": the last two came to nothing. "again": nothing has worked for a while. */
  think?: "plan" | "hard" | "again";
  page: ActPage;
}

export interface DecideDeps {
  call?: Parameters<typeof askJson>[0]["call"];
  gateway?: Parameters<typeof askJson>[0]["gateway"];
}

export function stepUser(q: StepAsk): string {
  return [
    `THE TASK, on ${q.name} (${q.site}): ${fenced(q.task)}`,
    ...(q.from ? [`WHAT CAME BEFORE, FOR THIS (data): ${fenced(q.from)}`] : []),
    ...(q.after ? [`DONE AFTER THIS, ELSEWHERE, not by you now: ${fenced(q.after)}. When this is done, give in "carry" what that needs from here.`] : []),
    ...(q.answers.length ? ["WHAT THEY SAID WHEN ASKED:", ...q.answers.map((a) => `- ${fenced(a)}`)] : []),
    ...(q.facts.length ? ["WHAT IS KNOWN OF THEM HERE (data the site wrote):", ...q.facts.map((f) => `- ${fenced(f)}`)] : []),
    ...(q.places.length ? ["THE SITE'S OWN PAGES:", ...q.places.map((p) => `- ${fenced(p)}`)] : []),
    ...(q.ways?.length ? ["WHAT WORKED HERE BEFORE, for them (the site may have changed since):", ...q.ways.map((w) => `- ${fenced(w)}`)] : []),
    ...(q.plan ? [`YOUR PLAN: ${fenced(q.plan)}`] : []),
    ...(q.notes?.length ? ["YOUR NOTES, from pages you have left (data the site wrote):", ...q.notes.map((n) => `- ${fenced(n)}`)] : []),
    "DONE SO FAR:", ...(q.done.length ? q.done.map((d, i) => `${i + 1}. ${fenced(d)}`).slice(-40) : ["nothing yet"]),
    ...(q.think === "again" ? ["NOTHING HAS WORKED FOR A WHILE: go another way than the ones above."] : []),
    `THE PAGE NOW: ${fenced(q.page.title)} (${fenced(q.page.url.slice(0, 300))})`,
    "<page>", fenced(q.page.text), "</page>",
  ].join("\n");
}

export async function nextStep(userId: string, q: StepAsk, d: DecideDeps = {}): Promise<{ step: NextStep; paise: number } | null> {
  const user = stepUser(q), ask = (tier: "code" | "strong") => askJson({
    ...(d.call ? { call: d.call } : {}), ...(d.gateway ? { gateway: d.gateway } : {}),
    userId, budget: { maxPaise: tier === "strong" ? AGAIN_PAISE : SITE_ACT_PAISE },
  }, { tier, purpose: "site.act", role: "site_act", user, schema: NextStepReply, maxTokens: q.think ? 3000 : 1600, reasoning: q.think ? "medium" : "low", timeoutMs: 30_000 }).catch(() => null);
  const strong = q.think === "again" ? await ask("strong") : null, r = strong?.ok ? strong : await ask("code");
  return r?.ok ? { step: r.value, paise: r.paise } : null;
}
