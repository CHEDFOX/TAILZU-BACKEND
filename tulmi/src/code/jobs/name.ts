/**
 * WHAT A JOB IS CALLED: the person's own words for it, out of everything its agent was told.
 *
 *   jobName(task)   ->  "Send invoices by WhatsApp"      its request, in one line; "" when there are no words in it
 *
 * A job's `task` is written for the agent. Often it is just what the person said; as often it holds more: the talk the change came out of, the plan they approved, the
 * top of a design, the part of a team's goal that is this job's, why the last try did not finish. On a list all of that is noise, and some of it is the conversation
 * itself. So what lists a person's work (Activities) names a job by this and never by its `task`.
 *
 * Each maker's own opening words are read back here. tests/job-name.test.ts makes a task with every one of the makers, so words that change there are caught.
 *
 * Pure.
 */

/** Said to a change that was just talked about: it names nothing by itself, and what was asked before it does. */
const ASSENT = new Set((
  "ok okay k yes yeah yep yup sure alright right fine good great perfect cool nice thanks thank you please pls go ahead for do does make made change changes fix build add start apply it that this them those these "
  + "the a an all now then and so just let lets s us me i want like can could would will be to with in there here again "
  + "haan han ha ji theek thik hai accha acha kar karo kardo kar do de dena karna bana banao banado isko ise usko ye yeh wo woh ab abhi to phir bhi na"
).split(" "));

/** Does it say what to do, beyond "ok, go ahead"? */
export const jobSays = (s: string): boolean => (s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).some((x) => !ASSENT.has(x));

/** What is between two markers, or null when the first is not there. Without the second: to the end. */
function between(s: string, from: string, to: readonly string[]): string | null {
  const at = s.indexOf(from);
  if (at < 0) return null;
  const rest = s.slice(at + from.length);
  const ends = to.map((x) => rest.indexOf(x)).filter((n) => n >= 0);
  return (ends.length ? rest.slice(0, Math.min(...ends)) : rest).trim();
}

/**
 * What is written under a request, by who writes it: why the last try stopped (experience/bots/screens/codeWork/failed.ts), the job a change is to and what to do
 * differently in the plan (routes/bots/botsCode.ts), and what a lead is told on top of the goal (team/lead.ts, at its start and when its helpers are done).
 */
const ADDED = [
  "The last try did not finish: ", "(A change to \"", "Change to the plan: ", "YOU ARE THE LEAD OF A TEAM.", "The parts of this goal were built by helpers",
] as const;

/** The request inside a task, as its maker put it there. */
function requestIn(task: string): string {
  // What a maker put under the request, taken off before it is read.
  const t = ADDED.reduce((s, x) => s.split(`\n\n${x}`)[0]!, task);

  // A change asked for in a talk about the code (chat/handoff.ts taskFor; chat/index.ts planned): what they say now, or what they asked first.
  if (t.startsWith("The person asked about the code and now wants a change.")) {
    const now = between(t, "What they say now: ", ["\n\nWhat they asked about before: ", "\n\nThe conversation found the place already: "]) ?? "";
    const first = between(t, "\n\nWhat they asked about before: ", ["\n\nThe conversation found the place already: "]) ?? "";
    return jobSays(now) || !first ? now : first;
  }
  if (t.startsWith("The person asked: ")) {
    const first = between(t, "The person asked: ", ["\n\nThe chat looked into the code and laid out this change"]) ?? "";
    // "ok, change it" with nothing said before it that is kept: the change itself, as the chat laid it out.
    const change = between(t, "(its files and lines are where to start):\n", ["\n\nWhat they say now: "]) ?? "";
    const last = t.lastIndexOf("\n\nWhat they say now: ");
    const now = last < 0 ? "" : t.slice(last).replace("\n\nWhat they say now: ", "").trim();
    return jobSays(now) ? now : jobSays(first) ? first : change || first || now;
  }
  // A design they approved (artifacts/build.ts buildTask): its own title.
  const design = /^Build the design "([\s\S]{1,90}?)" \(the person approved version /.exec(t);
  if (design) return design[1]!;
  // A part of a bigger goal (team/spawn.ts partTask, repoTask): the part's title. Whoever has the lead's job names it better.
  const part = /^Part \d+, ([^\n]{1,200}?): you are a helper in a team\./.exec(t) ?? /^[^\n]{1,200}?'s share of a goal that spans several projects: ([^\n]{1,200}?)\.(?:\n|$)/.exec(t);
  if (part) return part[1]!;
  // A plan they approved (flow/plan.ts planTask): its goal stands over it.
  return t.split("\n\nThe plan the owner approved (")[0]!;
}

/** Shorter than this, a first line is a greeting or a heading: the next one goes with it. */
const LINE_MIN = 12;

export function jobName(task: string | null | undefined): string {
  const lines = requestIn(String(task ?? "")).split("\n").map((x) => x.replace(/\s+/g, " ").trim()).filter((x) => /[\p{L}\p{N}]/u.test(x));
  let name = "";
  for (const line of lines) {
    name = name ? `${name} ${line}` : line;
    if (name.length >= LINE_MIN) break;
  }
  return name;
}
