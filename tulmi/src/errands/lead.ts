/**
 * THE ONE IN CHARGE OF A JOB (role errand_lead; docs/errands.md "The lead").
 *
 *   worthAsking(steps)            the reports the lead has something to decide about; empty most of the time, and then no call is made
 *   askLead(deps, input)          one model call: what was asked, each step with what its bot reported, in; what to do about it, out
 *   applyLead(steps, reply, o)    what it decided, held to the rules below and put into the job. False when nothing came of it
 *
 * The plan is made once, before anything is known. The lead is who reads what came back: a step that could not be done is given again another
 * way, or to another bot, or something is looked up first that was missing. It is asked only when there is that to decide, three times a job at most.
 *
 * IT READS WHAT OTHER PEOPLE WROTE (a page, a mail, in a report), which the planner never does. So it can choose no change: a step it adds only
 * looks, a step it gives again keeps the ask and the kind the person's own words gave it, and then counts as handed outside words
 * (connectors/background.ts). No address goes on in its words. What may have gone through is never given again.
 */
import { z } from "zod";
import { askJson, oneLine, type CallFn, type ModelCtx } from "../code/work/model.js";
import type { GatewayDeps } from "../code/brain/gateway.js";
import { inRequestSpend } from "../code/brain/spend.js";
import { neutral } from "../bots/prompt.js";
import { dayOf, dayWords, hhmm, minuteOf } from "../calendar/words.js";
import { cutAt } from "./cut.js";
import { isOver } from "./next.js";
import { READERS, inOrder, whoIs, type PlanBot } from "./plan.js";
import type { Errand, Step } from "./types.js";

export const LeadReply = z.object({
  see: z.string().max(1000).default(""),
  again: z.array(z.object({ id: z.string().max(20), bot: z.string().max(60).nullish(), how: z.string().max(2000), after: z.array(z.string().max(20)).max(6).nullish() })).max(6).default([]),
  more: z.array(z.object({ id: z.string().min(1).max(20), title: z.string().min(1).max(200), bot: z.string().max(60).nullish(), ask: z.string().min(1).max(3000), after: z.array(z.string().max(20)).max(6).nullish() })).max(6).default([]),
});
export type LeadReply = z.output<typeof LeadReply>;

/** At least the call's worst case on its tier (tests/call-ceilings.test.ts). */
export const LEAD_CAP_PAISE = 160;
export const LEAD_MAX_TOKENS = 1400;
/** Times a job it is asked, times one step is given again, steps it may add at once, and all a job may have with them. */
export const REVIEWS_MAX = 3, AGAIN_MAX = 2, MORE_MAX = 2, ALL_MAX = 9;
const REPORT_MAX = 900;

/** It could not be done, and nothing of it happened: the only kind that may be given again. */
export const mayAgain = (s: Step): boolean =>
  s.state === "failed" && !s.partly && !s.unclear && !s.closed && !s.cards?.length && (s.redone ?? 0) < AGAIN_MAX;

/** An answer the person will read as it is, that nobody has read yet: found by looking, and nothing was built on it. */
const answer = (s: Step, steps: readonly Step[]): boolean => s.state === "done" && s.does === "look" && !s.phone && !steps.some((x) => x.after.includes(s.id));

/** A step that failed is read at once, before what was to follow it is given up; an answer, at the end. */
export function worthAsking(steps: readonly Step[]): Step[] {
  const failed = steps.filter((s) => !s.seen && mayAgain(s));
  return isOver({ steps: [...steps] }) ? [...failed, ...steps.filter((s) => !s.seen && answer(s, steps))] : failed;
}

export interface LeadInput { userId: string; errand: Pick<Errand, "said" | "title" | "brief" | "tz" | "steps">; now: number; bots: readonly PlanBot[]; apps: readonly string[] }
export interface LeadDeps { call?: CallFn; gateway?: GatewayDeps; signal?: AbortSignal }

const HOW: Readonly<Record<Step["state"], string>> = {
  todo: "not begun", doing: "being done", making: "being made", asking: "waits for their yes", needs: "waits for them", done: "done", failed: "NOT DONE", declined: "they said no, or did not answer", unsure: "may have gone through", skipped: "not begun: what it needed did not happen",
};

export function leadUser(i: LeadInput): string {
  const { errand: e } = i, day = dayOf(i.now, e.tz), cut = (s: string, n: number): string => neutral(cutAt(s, n));
  return [
    `Now: ${dayWords(day)}, ${day}T${hhmm(minuteOf(i.now, e.tz))}`,
    `Bots:\n<<<\ntalk: anything, with every app they connected\n${i.bots.filter((b) => b.slug !== "talk" && !READERS.has(b.slug)).slice(0, 20).map((b) => `${b.slug}: ${neutral(oneLine(b.for, 160))}`).join("\n")}\n>>>`,
    `Apps they connected: ${i.apps.slice(0, 20).map((a) => neutral(oneLine(a, 40))).join(", ") || "none"}`,
    `They said:\n<<<\n${cut(e.said, 4000)}\n>>>`,
    ...(e.brief ? [`What all its parts share: ${cut(e.brief, 900)}`] : []),
    "The steps, each with what its bot reported (data):",
    ...e.steps.map((s) => [
      `[${s.id}] ${neutral(oneLine(s.title, 80))} | ${s.makes ? `makes a ${s.makes}` : `bot ${s.bot} | ${s.does}`} | ${HOW[s.state]}${s.after.length ? ` | after ${s.after.join(", ")}` : ""}${mayAgain(s) ? " | may be given again" : ""}`,
      `asked: ${cut(oneLine(s.ask, 600), 600)}${s.hint ? ` Then: ${cut(oneLine(s.hint, 300), 300)}` : ""}`,
      ...(s.result ? [`reported:\n<<<\n${cut(s.result, REPORT_MAX)}\n>>>`] : []),
    ].join("\n")),
  ].join("\n\n");
}

/** An address in the lead's words could have come from anybody's page: it is not passed on. */
const bare = (s: string): string => s.replace(/\b(?:https?:\/\/|www\.)\S+/gi, "").trim().replace(/^[/@]+\s*/, "");

/** Put into `steps` in place, or not at all. */
export function applyLead(steps: Step[], r: LeadReply, o: { bots: ReadonlyArray<{ slug: string; name?: string }> }): boolean {
  const known = new Set(["talk", ...o.bots.map((b) => b.slug).filter((s) => !READERS.has(s))]);
  const names = new Map<string, string>(), fresh: Step[] = [];
  const has = (id: string): boolean => steps.some((s) => s.id === id);
  for (const m of r.more.slice(0, MORE_MAX)) {
    const ask = bare(m.ask);
    if (!ask || steps.length + fresh.length >= ALL_MAX) break;
    let n = 1;
    while (has(`n${n}`) || fresh.some((s) => s.id === `n${n}`)) n++;
    names.set(m.id, `n${n}`);
    const bot = m.bot && known.has(m.bot) ? m.bot : "talk";
    fresh.push({ id: `n${n}`, title: oneLine(m.title, 80), bot, ...whoIs(bot, o.bots), ask, after: m.after ?? [], does: "look", hint: "", state: "todo", tries: 0 });
  }
  const ids = (after: readonly string[], self: string): string[] => [...new Set(after.map((id) => names.get(id) ?? id))].filter((id) => id !== self && (has(id) || fresh.some((s) => s.id === id)));
  for (const s of fresh) s.after = ids(s.after, s.id);
  const again = new Map<string, { bot: string; how: string; after: string[] }>();
  for (const a of r.again) {
    const s = steps.find((x) => x.id === a.id), how = bare(a.how).slice(0, 600), bot = a.bot && known.has(a.bot) && !s?.makes ? a.bot : s?.bot;
    if (s && mayAgain(s) && how && bot) again.set(s.id, { bot, how, after: [...new Set([...s.after, ...ids(a.after ?? [], s.id)])] });
  }
  if (!again.size && !fresh.length) return false;
  const sorted = inOrder([...steps.map((s) => ({ ...s, after: again.get(s.id)?.after ?? s.after })), ...fresh]);
  if (!sorted) return false;
  const back = new Set(again.keys());
  for (const s of steps) {
    const a = again.get(s.id);
    if (!a) continue;
    for (const k of ["began", "result", "needs", "needsAt", "phone", "opens", "order", "images", "unchanged", "tap", "cut", "notBefore", "seen", "work", "made", "queued"] as const) delete s[k];
    if (a.bot !== s.bot) { delete s.who; Object.assign(s, whoIs(a.bot, o.bots)); }
    Object.assign(s, { state: "todo", bot: a.bot, hint: a.how, after: a.after, redone: (s.redone ?? 0) + 1 });
  }
  // What was given up because of it is to be done again after all.
  for (let more = true; more;) {
    more = false;
    for (const s of steps) if (s.state === "skipped" && s.after.some((id) => back.has(id)) && !back.has(s.id)) { s.state = "todo"; delete s.result; back.add(s.id); more = true; }
  }
  const order = sorted.map((s) => s.id), all = [...steps, ...fresh];
  steps.splice(0, steps.length, ...order.map((id) => all.find((s) => s.id === id)!));
  return true;
}

export function askLead(d: LeadDeps, i: LeadInput): Promise<{ reply: LeadReply | null; paise: number }> {
  return inRequestSpend(async () => {
    const model: ModelCtx = {
      ...(d.call ? { call: d.call } : {}), ...(d.gateway ? { gateway: d.gateway } : {}), userId: i.userId, budget: { maxPaise: LEAD_CAP_PAISE },
      ...(d.signal ? { signal: d.signal } : {}),
    };
    const r = await askJson(model, { tier: "code", purpose: "errand.lead", role: "errand_lead", user: leadUser(i), schema: LeadReply, maxTokens: LEAD_MAX_TOKENS, reasoning: "low", timeoutMs: 25_000 }).catch(() => null);
    return r?.ok ? { reply: LeadReply.parse(r.value), paise: r.paise } : { reply: null, paise: 0 };
  });
}
