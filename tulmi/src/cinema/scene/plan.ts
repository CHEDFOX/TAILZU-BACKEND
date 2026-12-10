/**
 * THE PLAN: ONE CHEAP CALL BEFORE ANYTHING IS BUILT (docs/cinema-3d.md §2).
 *
 *   planOf(ctx, o)   the ask (and the brief of the picture, when there is one) → what kind of thing it is, how big a job, what is
 *                    worth building on its own, how it should look and how the camera should see it
 *   WEIGHTS          the one table of what each weight of job may spend
 *
 * A professional does not start by modelling. They decide what the job is: a mug is one object on a table; a room is thirty things
 * and a set to lay them out on. The weight decides the route (make.ts): `simple` is one scene in the loop as it always was;
 * `detailed` builds a few things properly on their own first; `complex` is a set, many distinct things.
 *
 * `mood` and `shot` are the cinematographer's note. They are handed to every later call, so even the simplest job is told how it
 * should look. A plan that cannot be had is not a failure: the job runs as `simple` with no note, which is what it was before.
 *
 * Nothing here reads the environment or a store. The call is the only thing that asks a model.
 */
import { z } from "zod";
import { askJson, cut, fence, oneLine, type ModelCtx } from "../../code/work/model.js";
import { tellMaker, type Treatment } from "../treatment/index.js";
import { nameOf } from "./check.js";
import { CAPS, MOODS } from "./types.js";

export const KINDS = ["product", "prop", "character", "creature", "vehicle", "interior", "exterior", "landscape", "title", "abstract", "diagram"] as const;
export type Kind = (typeof KINDS)[number];
export const WEIGHT_NAMES = ["simple", "detailed", "complex"] as const;
export type Weight = (typeof WEIGHT_NAMES)[number];
export const MOTIONS = ["none", "camera", "objects", "physics"] as const;
export type Motion = (typeof MOTIONS)[number];

/**
 * WHAT EACH WEIGHT OF JOB MAY SPEND. The one table. `rounds` are the layout's build-and-look rounds; `props` how many things are
 * built on their own and `propRounds` how many build-and-look rounds each gets; `money` multiplies the creation's cap
 * (`capPaise`, CINEMA_CAP_PAISE), which is counted exactly as it always was: the paise of every model call added up, checked before
 * each call and by the gateway on each; `minutes` is how long the building may go on before the real render (the renders queue on
 * one lane, so a job is a number of small renders end to end).
 */
export const WEIGHTS: Readonly<Record<Weight, { rounds: number; props: number; propRounds: number; money: number; minutes: number }>> = {
  simple: { rounds: 3, props: 0, propRounds: 0, money: 1, minutes: 12 },
  detailed: { rounds: 3, props: 4, propRounds: 2, money: 2, minutes: 25 },
  complex: { rounds: 4, props: 8, propRounds: 2, money: 4, minutes: 45 },
};

export interface PropPlan {
  /** In the name charset: how the layout places it. */
  name: string;
  /** What it is, its parts, its real size in metres, its materials. */
  what: string;
}

export interface Plan {
  kind: Kind;
  weight: Weight;
  props: PropPlan[];
  /** A word: what the picture should feel like. Free for now; held to the name charset. */
  mood: string;
  /** What the camera should show: angle, how close, lens feel, the move if any. */
  shot: string;
  motion: Motion;
}

/** The plan a job runs on when none could be had: one scene, no note. */
export const SIMPLE: Plan = { kind: "product", weight: "simple", props: [], mood: "", shot: "", motion: "none" };

export const PlanReply = z.object({
  kind: z.unknown().optional(),
  weight: z.unknown().optional(),
  props: z.unknown().optional(),
  mood: z.unknown().optional(),
  shot: z.unknown().optional(),
  motion: z.unknown().optional(),
});

const oneOf = <T extends string>(v: unknown, all: readonly T[], fallback: T): T =>
  (typeof v === "string" && (all as readonly string[]).includes(v.trim().toLowerCase()) ? (v.trim().toLowerCase() as T) : fallback);

/**
 * The model's answer as a plan we can route by. The weight is what the props make of it: a job said to be detailed with nothing to
 * build separately is simple, and a simple one's props are not built (they are one scene's own parts).
 */
export function normalizePlan(raw: unknown): Plan {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  let weight = oneOf(r.weight, WEIGHT_NAMES, "simple");
  const seen = new Set<string>();
  const props: PropPlan[] = [];
  for (const p of Array.isArray(r.props) ? r.props : []) {
    const q = (p && typeof p === "object" ? p : {}) as Record<string, unknown>;
    const name = nameOf(q.name).slice(0, 24).replace(/-$/, "");
    const what = oneLine(q.what, 240);
    if (!name || !what || seen.has(name)) continue;
    seen.add(name);
    props.push({ name, what });
  }
  const room = WEIGHTS[weight].props;
  const kept = props.slice(0, room);
  if (!kept.length) weight = "simple";
  // One of the moods the scene has (types.ts MOODS), else none: a made-up word is dropped without a word to the person.
  const said = oneLine(r.mood, 40);
  const moods = MOODS as readonly string[];
  const joined = nameOf(said.replace(/\s+/g, "-"));
  const first = nameOf(said.split(/[\s,/]+/)[0] ?? "");
  const mood = moods.includes(joined) ? joined : moods.includes(first) ? first : "";
  return {
    kind: oneOf(r.kind, KINDS, "product"),
    weight,
    props: weight === "simple" ? [] : kept,
    mood,
    shot: oneLine(r.shot, 240),
    motion: oneOf(r.motion, MOTIONS, "none"),
  };
}

/** The cinematographer's note, as the later calls read it. Empty for a plan with nothing to say. */
export function noteOf(plan: Plan | null): string {
  if (!plan || (!plan.mood && !plan.shot)) return "";
  const out: string[] = [];
  if (plan.mood) out.push(`Mood: ${plan.mood}.`);
  if (plan.shot) out.push(`The shot: ${plan.shot}`);
  if (plan.motion !== "none") out.push(`It moves: ${plan.motion}.`);
  return `The cinematographer's note, for everything you make here: ${out.join(" ")}`;
}

/** Cheap enough for a short structured answer: the `cheap` tier's ladder (tiers.ts), not `tiny`, whose answer is held to 600 tokens and 15 s. */
const PLAN_TOKENS = 1_100;

/**
 * Plan the job. Null (and the paise it cost) when the call could not be made or answered: the caller runs it as `simple`.
 * `brief` is the picture of the idea, read already (brief.ts), when there was one.
 */
export async function planOf(ctx: ModelCtx, o: { ask: string; brief?: string | null; library?: string[]; treatment?: Treatment | null }): Promise<{ plan: Plan | null; paise: number; budget: boolean }> {
  // How the request was read (treatment/): the plan carries out that approach. Nothing to tell, nothing added.
  const read = tellMaker(o.treatment);
  const user = [
    "<request>", fence(cut(o.ask, 1_400)), "</request>",
    ...(o.brief ? ["", "They showed a picture of the idea. What is in it:", "<picture>", fence(cut(o.brief, 2_000)), "</picture>"] : []),
    ...(o.library?.length ? ["", `Things of their own that may be named: ${o.library.slice(0, 30).join(", ")}`] : []),
    ...(read ? ["", read] : []),
    "", `At most ${WEIGHTS.complex.props} props.`,
  ].join("\n");
  const asked = await askJson<z.infer<typeof PlanReply>>(ctx, {
    tier: "cheap",
    purpose: "cinema.plan",
    role: "cinema_plan3d",
    user,
    schema: PlanReply,
    maxTokens: PLAN_TOKENS,
  });
  if (!asked.ok) return { plan: null, paise: 0, budget: asked.reason === "budget" };
  return { plan: normalizePlan(asked.value), paise: asked.paise, budget: false };
}

/** Where the loop is, for the page: told as each stage begins (make.ts `onStage`), written on the creation's row by the service. */
export interface Stage { stage: "understand" | "plan" | "prop" | "layout" | "look" | "final"; name?: string; i?: number; of?: number }

/** What is being built, in words a person reads: never a model's name, a cost or a count of tokens. */
export function stageLine(s: Stage): string {
  const nth = s.i && s.of && s.of > 1 ? `, ${s.i} of ${s.of}` : "";
  const thing = (s.name ?? "").replace(/-/g, " ");
  switch (s.stage) {
    case "understand": return "Working out what it is for";
    case "plan": return "Planning the shot";
    case "prop": return thing ? `Building the ${thing}${nth}` : `Building a part${nth}`;
    case "layout": return s.i && s.i > 1 ? `Laying it out, round ${s.i}` : "Laying it out";
    case "look": return "Getting the light and the frame right";
    case "final": return "Rendering the final picture";
  }
}

/** A plan as the creation's row keeps it: small, and nothing a person would not read. */
export function planOnRow(p: Plan): { kind: Kind; weight: Weight; props: string[]; mood: string; shot: string } {
  return { kind: p.kind, weight: p.weight, props: p.props.map((x) => x.name), mood: p.mood, shot: cut(p.shot, CAPS.text) };
}
