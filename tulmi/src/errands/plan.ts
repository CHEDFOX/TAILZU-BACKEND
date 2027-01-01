/**
 * ONE MESSAGE INTO STEPS (role errand_plan, the cheap tier, once).
 *
 *   planErrand(deps, { userId, said, before, now, tz, bots, apps })   the title and the steps, or null: not a job, or no plan worth trusting
 *
 * A job may need a thing MADE (a 3D model, a picture, a page, a change in one of their projects): such a step names what it `makes`, goes to the one
 * who makes it (makers.ts), and the steps after it are given the thing itself. The planner settles first what the parts share (`brief`) and what each
 * must give the next (`gives`), so they are made to fit; and a 3D model always begins with its picture, put in here when it was not planned.
 *
 * The planner reads the person's own words, the list of their bots, the apps they connected and the names of their projects, and nothing else, so nothing somebody else
 * wrote can choose what a step may do (`does`). What it answers is checked: bots that exist, needs that come before, a time that is real.
 * A plan that fails is no plan: the message is then answered the way every other is.
 */
import { z } from "zod";
import { askJson, oneLine, type CallFn, type ModelCtx } from "../code/work/model.js";
import type { GatewayDeps } from "../code/brain/gateway.js";
import { inRequestSpend } from "../code/brain/spend.js";
import { neutral } from "../bots/prompt.js";
import { DAY, MIN, dayOf, dayWords, hhmm, minuteOf } from "../calendar/words.js";
import { MAKES, STEPS_MAX, type Makes, type Step } from "./types.js";

export const ErrandPlanReply = z.object({
  job: z.boolean(),
  title: z.string().max(200).default(""),
  brief: z.string().max(2000).nullish(),
  steps: z.array(z.object({
    id: z.string().min(1).max(20),
    title: z.string().min(1).max(200),
    bot: z.string().max(60).default("talk"),
    ask: z.string().min(1).max(3000),
    after: z.array(z.string().max(20)).max(STEPS_MAX).default([]),
    does: z.enum(["look", "change", "remove"]),
    at: z.string().max(40).nullish(),
    buys: z.object({ kind: z.enum(["food", "shopping"]), what: z.string().max(80).nullish() }).nullish(),
    makes: z.enum(MAKES).nullish(),
    gives: z.string().max(1000).nullish(),
    project: z.string().max(200).nullish(),
  })).max(12).default([]),
});
export type ErrandPlanReply = z.output<typeof ErrandPlanReply>;

/** At least the call's worst case on its tier. */
export const PLAN_CAP_PAISE = 120;
export const PLAN_MAX_TOKENS = 1600;
/**
 * Bots that answer from what only they can read, and change nothing for a job: Xode about the code of one of their projects (to change it is a step
 * that `makes` code), Chamen about their chart. The lead gives neither one a step the plan did not.
 */
export const READERS: ReadonlySet<string> = new Set(["code", "oracle"]);
/** Whose work each thing is. */
export const MAKER: Readonly<Record<Makes, string>> = { picture: "cinema", model: "cinema", video: "cinema", song: "cinema", page: "talk", code: "code" };
/** What each maker makes, as the planner reads it. */
const MAKE_IS: Readonly<Record<Makes, string>> = {
  picture: "one image, from words", model: "one 3D model, built from its picture", video: "a clip of up to 15 seconds, from words or from a picture made before it", song: "music, with or without singing",
  page: "one web page or small interactive app that opens in the chat, holding what was made before it", code: "a change in one of their projects (a site or an app), holding what was made before it; it ends as a pull request",
};
/** A time further off than this is a reminder or a routine, not a step of a job. */
const FAR = 14 * DAY;

export interface PlanBot { slug: string; name: string; for: string }
export interface PlanInput { userId: string; said: string; now: number; tz: number; bots: readonly PlanBot[]; apps: readonly string[]; /** What they said just before, their own words, newest last. */ before: readonly string[]; /** What can be made for them here, and the projects Xode may work in. */ makes?: readonly Makes[]; projects?: readonly PlanProject[] }
export interface PlanProject { id: string; name: string }
export interface PlanDeps { call?: CallFn; gateway?: GatewayDeps; signal?: AbortSignal }
export interface Plan { title: string; brief?: string; steps: Step[] }

/** Xode can be asked only about a project there is. */
const botsFor = (i: Pick<PlanInput, "bots" | "projects">): readonly PlanBot[] => i.bots.filter((b) => b.slug !== "code" || !!i.projects?.length);

export function planUser(i: PlanInput): string {
  const day = dayOf(i.now, i.tz);
  return [
    `Now: ${dayWords(day)}, ${day}T${hhmm(minuteOf(i.now, i.tz))}`,
    `Bots:\n<<<\ntalk: anything, with every app they connected\n${botsFor(i).filter((b) => b.slug !== "talk").slice(0, 20)
      .map((b) => `${b.slug}: ${neutral(oneLine(b.for, 160))}`).join("\n")}\n>>>`,
    `Apps they connected: ${i.apps.slice(0, 20).map((a) => neutral(oneLine(a, 40))).join(", ") || "none"}`,
    ...(i.makes?.length ? [`Can be made:\n${i.makes.map((m) => `${m}: ${MAKE_IS[m]}`).join("\n")}`] : []),
    ...(i.projects?.length && (i.makes?.includes("code") || i.bots.some((b) => b.slug === "code")) ? [`Their projects: ${(i.projects ?? []).slice(0, 20).map((p) => neutral(oneLine(p.name, 80))).join(", ")}`] : []),
    ...(i.before.length ? [`They said before:\n<<<\n${i.before.slice(-3).map((b) => `- ${neutral(oneLine(b, 300))}`).join("\n")}\n>>>`] : []),
    `They said:\n<<<\n${neutral(i.said.slice(0, 4000))}\n>>>`,
  ].join("\n\n");
}

/** The name a step carries for the card: the bot's own, as the person has it. Xobe's own steps need none (service.ts viewOf). */
export function whoIs(slug: string, bots: readonly { slug: string; name?: string }[]): { who?: string } {
  const name = slug === "talk" ? "" : oneLine(bots.find((b) => b.slug === slug)?.name ?? "", 40);
  return name ? { who: name } : {};
}

/** Steps in an order where each comes after what it needs, or null when they go in a circle. */
export function inOrder<T extends { id: string; after: readonly string[] }>(steps: readonly T[]): T[] | null {
  const out: T[] = [];
  const left = [...steps];
  while (left.length) {
    const i = left.findIndex((s) => s.after.every((id) => out.some((o) => o.id === id)));
    if (i < 0) return null;
    out.push(...left.splice(i, 1));
  }
  return out;
}

/** "2026-12-24T09:00", their own clock, as a time. Null when it is not one. */
function timeOf(at: string, tz: number): number | null {
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/.exec(at.trim());
  const t = m ? Date.parse(`${m[1]}T${m[2]}:00Z`) : NaN;
  return Number.isFinite(t) ? t - tz * MIN : null;
}

/** The project a step names, or the only one they have. Null: nobody is there to ask which. */
function projectOf(named: string | null | undefined, projects: readonly PlanProject[]): string | null {
  const n = (named ?? "").trim().toLowerCase(), short = (p: PlanProject): string => p.name.toLowerCase().split("/").pop()!;
  const hit = n ? projects.filter((p) => p.name.toLowerCase() === n || short(p) === n.split("/").pop()) : projects;
  return hit.length === 1 ? hit[0]!.id : null;
}

/** A 3D model is built from its picture (docs/cinema-3d.md): one that was not planned is put before it. */
function picturesFirst(steps: Step[]): void {
  for (const s of steps.filter((x) => x.makes === "model")) {
    if (s.after.some((id) => steps.find((x) => x.id === id)?.makes === "picture")) continue;
    let id = `${s.id}p`;
    while (steps.some((x) => x.id === id)) id += "p";
    steps.splice(steps.indexOf(s), 0, { id, title: `A picture of it first`, bot: MAKER.picture, ask: s.ask, after: [...s.after], does: "change", makes: "picture", state: "todo", tries: 0 });
    s.after = [id];
  }
}

export function checkPlan(r: ErrandPlanReply, i: Pick<PlanInput, "bots" | "now" | "tz" | "said" | "makes" | "projects">): Plan | null {
  if (!r.job || !r.steps.length || r.steps.length > STEPS_MAX) return null;
  if (new Set(r.steps.map((s) => s.id)).size !== r.steps.length) return null;
  const known = new Set(botsFor(i).map((b) => b.slug));
  const steps: Step[] = [];
  for (const s of r.steps) {
    if (s.after.some((id) => id === s.id || !r.steps.some((x) => x.id === id))) return null;
    const at = s.at ? timeOf(s.at, i.tz) : undefined;
    if (at === null || (at !== undefined && at - i.now > FAR)) return null;
    // A message that begins with "/" would run one of the bot's saved commands.
    const ask = s.ask.trim().replace(/^[/@]+\s*/, "");
    if (!ask) return null;
    // Code is changed in one way: as a thing made, which ends as a pull request.
    const makes = s.makes ?? (s.bot === "code" && s.does !== "look" ? "code" as const : undefined);
    // What can't be made here, or in a project nobody named, is no plan: the message is answered as any other, where there is somebody to ask.
    if (makes && !i.makes?.includes(makes)) return null;
    const project = makes === "code" ? projectOf(s.project, i.projects ?? []) : undefined;
    if (project === null) return null;
    if (makes) {
      steps.push({
        id: s.id, title: oneLine(s.title, 80), bot: MAKER[makes], ask, after: [...new Set(s.after)], does: "change", makes, ...(s.gives?.trim() ? { gives: oneLine(s.gives, 500) } : {}), ...(project ? { project } : {}),
        ...(at !== undefined && at > i.now ? { at } : {}), state: "todo", tries: 0,
      });
      continue;
    }
    const bot = known.has(s.bot) && !(READERS.has(s.bot) && s.does !== "look") ? s.bot : "talk", about = bot === "code" ? projectOf(s.project, i.projects ?? []) : undefined;
    if (about === null) return null;
    steps.push({
      id: s.id, title: oneLine(s.title, 80), bot, ...whoIs(bot, i.bots), ask, after: [...new Set(s.after)], does: s.does, ...(about ? { project: about } : {}),
      ...(at !== undefined && at > i.now ? { at } : {}), ...(s.buys && s.does === "change" ? { buys: { kind: s.buys.kind, ...(s.buys.what?.trim() ? { what: oneLine(s.buys.what, 80) } : {}) } } : {}), state: "todo", tries: 0,
    });
  }
  // One thing to make, and nothing to put it in or do with it, has its own card in the chat, where they choose the picture (docs/talk-door.md section 3d).
  if (steps.every((s) => s.makes === "picture" || s.makes === "model") && steps.filter((s) => s.makes === "model").length <= 1) return null;
  picturesFirst(steps);
  const sorted = inOrder(steps), brief = r.brief?.trim();
  return sorted ? { title: oneLine(r.title || i.said, 80), ...(brief && steps.some((s) => s.makes) ? { brief: oneLine(brief, 900) } : {}), steps: sorted } : null;
}

export function planErrand(d: PlanDeps, i: PlanInput): Promise<{ plan: Plan | null; paise: number }> {
  return inRequestSpend(async () => {
    const model: ModelCtx = {
      ...(d.call ? { call: d.call } : {}), ...(d.gateway ? { gateway: d.gateway } : {}), userId: i.userId, budget: { maxPaise: PLAN_CAP_PAISE },
      ...(d.signal ? { signal: d.signal } : {}),
    };
    const r = await askJson(model, { tier: "cheap", purpose: "errand.plan", role: "errand_plan", user: planUser(i), schema: ErrandPlanReply, maxTokens: PLAN_MAX_TOKENS, timeoutMs: 12_000 }).catch(() => null);
    return r?.ok ? { plan: checkPlan(ErrandPlanReply.parse(r.value), i), paise: r.paise } : { plan: null, paise: 0 };
  });
}
