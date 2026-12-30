/**
 * A MADE BOT'S JOBS AND WHERE IT WORKS, IN WORDS: for its screens, for what it says of itself, and for its own instructions.
 *
 *   triggerWords(job)      "every day at 8 pm", "checking mysite.com every 2 hours, 9 am to 6 pm", "when you ask"
 *   tellWords(tell)        when its owner is told, as a sentence
 *   blueprintWords(b)      all of it, as the bot is told it (run.ts)
 */
import { scheduleWords, type Schedule } from "../../routines/words.js";
import { flowForBot, flowOf } from "./flow.js";
import { wholeSite } from "./pages.js";
import { sourceWords, tellOf, type Blueprint, type Job, type Tell } from "./types.js";

/** The schedule a job runs on, or null for one that only runs when asked. */
export function scheduleOf(j: Job): Schedule | null {
  return j.trigger.kind === "ask" ? null : j.trigger.schedule;
}

/** Said in the middle of a sentence: its first letter small, the days' names as they are. */
const inside = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1);

export function triggerWords(j: Job): string {
  if (j.trigger.kind === "ask") return "when you ask";
  const at = inside(scheduleWords(j.trigger.schedule));
  if (j.trigger.kind === "schedule") return at;
  const names = j.trigger.sources.map(sourceWords);
  return `checking ${names.length > 3 ? `${names.slice(0, 2).join(", ")} and ${names.length - 2} more` : names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0]} ${at}`;
}

export function tellWords(t: Tell): string {
  return t === "each" ? "You are told each time." : t === "new" ? "You are told when there is something new." : "It keeps what it finds for its next update.";
}

/** The pages found on a site, as its row says them: "its front page, /prices, /blog and 2 more". */
export function pagesWords(site: string, urls: readonly string[]): string {
  const home = new URL(site).hostname.replace(/^www\./, "");
  const names = ["its front page", ...urls.map((x) => { const u = new URL(x), h = u.hostname.replace(/^www\./, ""); return h === home ? u.pathname.replace(/\/$/, "") || "/" : `${h}${u.pathname.replace(/\/$/, "")}`; })];
  const some = names.length > 4 ? [...names.slice(0, 3), `${names.length - 3} more`] : names;
  return some.length > 1 ? `${some.slice(0, -1).join(", ")} and ${some.at(-1)}` : some[0]!;
}

/** The blueprint in the bot's own instructions: its tables and fields, its jobs and what they say, where it works. `doing`: the job it does now, with how it is done (flow.ts). */
export function blueprintWords(b: Blueprint, doing?: string): string {
  const lines: string[] = [];
  if (b.study?.understood) lines.push(`What your owner wants from you: ${b.study.understood}${b.study.assumed.length ? ` Taken for granted: ${b.study.assumed.join(" ")}` : ""}`);
  for (const t of b.tables) lines.push(`Table ${t.key} ("${t.name}"): ${t.fields.map((f) => `${f.key} (${f.type}${f.options?.length ? `: ${f.options.join("/")}` : ""}${f.required ? ", needed" : ""})`).join(", ")}. Rows are called by ${t.title}.`);
  for (const c of b.connections) {
    lines.push(c.kind === "app" ? `App ${c.id}: you may ${c.may === "change" ? "read and change things (each change asks the owner first)" : "read"}.`
      : c.kind === "page" ? (wholeSite(c.url) ? `Site ${c.url}: a public site. Your checks find its pages by themselves, so never ask which; in this chat, read them with read_page.` : `Page ${c.url}: a public page you look at, with read_page.`)
      : `Site ${c.site}, which your owner is signed in to: you may read it as them with site_open${c.may === "act" ? ", and do things there with site_act" : ""}.`);
  }
  for (const j of b.jobs) lines.push(`Job ${j.key} ("${j.name}", ${j.on ? triggerWords(j) : "paused"}${j.trigger.kind === "ask" ? "" : `, tells: ${tellOf(b, j)}`}): ${j.task}`);
  // The job it does now; in its chat, the ones done only when they are asked for there.
  for (const j of b.jobs.filter((x) => (doing ? x.key === doing : x.trigger.kind === "ask"))) { const f = flowOf(b, j); if (f) lines.push(`How to do job ${j.key}:\n${flowForBot(b, f)}`); }
  return lines.length ? `What you are built from (your blueprint):\n${lines.join("\n")}` : "";
}
