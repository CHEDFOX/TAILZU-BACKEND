/**
 * MAKING A BOT FROM ONE SENTENCE, ANY KIND OF BOT: DESIGNED, ASKED ABOUT ONLY WHAT CAN'T BE WORKED OUT, CHECKED, TRIED, MADE.
 *
 *   design(deps, userId, sentence, answers?)  the role bot_blueprint, on the tier that thinks (strong; the cheap one when that
 *                                             cannot be asked): a definition and a blueprint, ITS WORKFLOWS among it (how it
 *                                             does its real work, stage by stage), and at most two questions with options to tap.
 *                                             With answers, the questions are gone and the design takes them in
 *   settle(design, reach)                     the design held to what is real: apps from the catalog only, sites they are signed
 *                                             in to only, the blueprint's own checks; what is missing said in words
 *   selfTest(...)                             its sample tasks run against the design in a sandbox — rows in memory, no routine,
 *                                             no app called, no site touched — and every tool that failed written down, for one
 *                                             repair pass before anything is made (service.ts make)
 *
 * WHY THE MODEL DESIGNS AND THE CODE DECIDES. The model is good at what a person meant ("a bot that keeps my shop's stock and
 * orders more from the supplier's site" is a table, a site it may act on, a daily check). It is not trusted with what exists:
 * an app id, a site, a field a metric sums. Those are checked here, and a design that does not hold is repaired or refused,
 * never made half-working.
 */
import { z } from "zod";
import { askJson, forModel, oneLine, type CallFn, type ModelCtx } from "../../code/work/model.js";
import type { GatewayDeps } from "../../code/brain/gateway.js";
import { inRequestSpend } from "../../code/brain/spend.js";
import { charsOf } from "../../code/brain/money.js";
import { planCapPaise, planEffort, planTier } from "../../code/brain/thinking.js";
import { compose } from "../../principles/index.js";
import { neutral } from "../prompt.js";
import { PALETTE, type BotSkills, type Colour } from "../types.js";
import { BlueprintSchema, checkBlueprint, MADE_AVATARS, MADE_MOMENTS, readBlueprint, type Blueprint } from "./types.js";

export const QuestionSchema = z.object({
  id: z.string().min(1).max(30).regex(/^[a-z][a-z0-9_]*$/),
  ask: z.string().min(3).max(140),
  options: z.array(z.string().min(1).max(40)).min(2).max(6),
  multi: z.boolean().optional(),
}).strict();
export type Question = z.infer<typeof QuestionSchema>;

/** What the role answers with. Looser than a bot: the code settles it (settle below). */
export const BlueprintReply = z.object({
  name: z.string().min(1).max(60),
  purpose: z.string().min(1).max(240),
  colour: z.enum(PALETTE),
  rules: z.array(z.string().min(1).max(200)).max(10),
  skills: z.object({ web: z.boolean(), files: z.boolean(), artifacts: z.boolean(), research: z.boolean() }).strict(),
  tone: z.string().max(80),
  blueprint: z.unknown(),
  tests: z.array(z.string().min(3).max(200)).max(3),
});
export type BlueprintReply = z.infer<typeof BlueprintReply>;

export interface Design {
  name: string; purpose: string; colour: Colour; rules: string[]; skills: Pick<BotSkills, "web" | "files" | "artifacts" | "research">; tone: string;
  blueprint: Blueprint; questions: Question[]; tests: string[];
}

export interface Reach {
  apps: ReadonlyArray<{ id: string; name: string; oneLine: string; connected: boolean }>;
  sites: readonly string[];
}

export interface MakerDeps { call?: CallFn; gateway?: GatewayDeps; signal?: AbortSignal }

/**
 * What one design call may cost, per tier, in paise. THE GATEWAY REFUSES A CALL WHOSE WORST CASE PASSES ITS CAP, before anything is
 * sent: all of the prompt, and every token it may write (code/brain/gateway.ts guard). At the tiers' own estimates that worst case is
 * 90 to 105 paise on the cheap tier and about 310 on the strong one (MAKE_MAX_TOKENS of answer, the role's long contract, up to 60
 * apps), and the caps were 80 and 200 — so every "Make it" was refused for budget on the first tier, without a model ever being
 * asked, and the screen said to try saying it another way. tests/bots-make-budget.test.ts holds the caps above the worst case.
 */
export const MAKE_CAP_PAISE = { cheap: 170, strong: 520 } as const;
const CAP = MAKE_CAP_PAISE;
/** The most a design may write: a definition, a blueprint of a few tables, jobs and workflows, two questions and three tests. */
export const MAKE_MAX_TOKENS = 2400;
/** Room for the thinking on top of the design, on the tier that thinks (code/brain/thinking.ts). */
export const MAKE_THINK_ROOM = 1800;
const APPS_SHOWN = 60;

export function designUser(sentence: string, reach: Reach, answers?: Record<string, string>, problems?: string[], name?: string): string {
  const apps = reach.apps.slice(0, APPS_SHOWN).map((a) => `- ${a.id}: ${neutral(oneLine(`${a.name}. ${a.oneLine}`, 100))}${a.connected ? " (connected)" : ""}`).join("\n");
  return [
    `Sentence:\n<<<\n${neutral(sentence)}\n>>>`,
    // The name its owner gave it: kept as it is, and the rest is written to suit it.
    ...(name ? [`Its name, chosen by its owner (use it as given):\n<<<\n${neutral(oneLine(name, 60))}\n>>>`] : []),
    `Apps (id: what it is):\n<<<\n${apps || "(none)"}\n>>>`,
    `Sites they are signed in to:\n<<<\n${reach.sites.join(", ") || "(none)"}\n>>>`,
    `Its Blip (look.avatar, one of):\n<<<\n${Object.entries(MADE_AVATARS).map(([k, v]) => `- ${k}: ${v}`).join("\n")}\n>>>`,
    `What it plays (look.moment on its card, look.work while it works, one of):\n<<<\n${Object.entries(MADE_MOMENTS).map(([k, v]) => `- ${k}: ${v}`).join("\n")}\n>>>`,
    ...(answers && Object.keys(answers).length ? [`Their answers:\n<<<\n${Object.entries(answers).map(([k, v]) => `- ${k}: ${neutral(oneLine(v, 200))}`).join("\n")}\n>>>`] : []),
    ...(problems?.length ? [`Fix these in the design:\n<<<\n${problems.map((p) => `- ${neutral(oneLine(p, 200))}`).join("\n")}\n>>>`] : []),
  ].join("\n");
}

export function design(d: MakerDeps, userId: string, sentence: string, reach: Reach, o: { answers?: Record<string, string>; problems?: string[]; name?: string } = {}): Promise<{ design: Design; paise: number } | { error: "budget" | "down" }> {
  return inRequestSpend(() => designRequest(d, userId, sentence, reach, o));
}

async function designRequest(d: MakerDeps, userId: string, sentence: string, reach: Reach, o: { answers?: Record<string, string>; problems?: string[]; name?: string }): Promise<{ design: Design; paise: number } | { error: "budget" | "down" }> {
  const user = designUser(forModel(sentence), reach, o.answers, o.problems, o.name);
  let paise = 0;
  // WHO THINKS (code/brain/thinking.ts): designing a bot is understanding what somebody wants and planning how it will be done,
  // once, for every run the bot will ever make. So it is the strong tier's, thinking, with room for it; the cheap tier designs
  // only when that one cannot (down, or over its cap). PLAN_TIER below strong is the old order: cheap first.
  const order: ReadonlyArray<"cheap" | "strong"> = planTier() === "strong" ? ["strong", "cheap"] : ["cheap", "strong"];
  let refused = false;
  for (const tier of order) {
    const thinks = tier === "strong" && order[0] === "strong";
    const maxTokens = thinks ? MAKE_MAX_TOKENS + MAKE_THINK_ROOM : MAKE_MAX_TOKENS;
    const cap = thinks ? planCapPaise({ chars: charsOf(compose("bot_blueprint", [{ role: "user" as const, content: user }])), maxTokens, tier: "strong", floor: CAP.strong }) : CAP[tier];
    const model: ModelCtx = { ...(d.call ? { call: d.call } : {}), ...(d.gateway ? { gateway: d.gateway } : {}), userId, budget: { maxPaise: cap }, ...(d.signal ? { signal: d.signal } : {}) };
    const r = await askJson(model, { tier, purpose: "bot.blueprint", role: "bot_blueprint", user, schema: BlueprintReply, maxTokens, ...(thinks ? { reasoning: planEffort(sentence) } : {}) });
    if (!r.ok) {
      if (r.reason === "aborted") throw Object.assign(new Error("aborted"), { name: "AbortError" });
      // Over its cap on one tier: the other is still asked. Refused by both is the budget's answer.
      if (r.reason === "budget") { refused = true; continue; }
      continue;
    }
    paise += r.paise;
    const bp = readBlueprint(r.value.blueprint);
    if (!bp) continue;
    const v = r.value;
    return {
      paise,
      design: {
        name: o.name || oneLine(v.name, 60), purpose: oneLine(v.purpose, 240), colour: v.colour, rules: v.rules.map((x) => oneLine(x, 200)).slice(0, 10),
        skills: v.skills, tone: oneLine(v.tone, 80), blueprint: bp,
        // NOTHING IS ASKED BACK. The person says what the bot is and the design decides everything else; what it decided is
        // changed by talking to the bot. (The field stays so a caller written for the two-step make still reads it.)
        questions: [],
        tests: v.tests.slice(0, 3),
      },
    };
  }
  return { error: refused ? "budget" : "down" };
}

/**
 * THE DESIGN HELD TO WHAT IS REAL. Apps: only catalog ids, and the bot's connectors follow its app connections. Sites: only
 * ones they are signed in to. Then the blueprint's own checks. `problems` are for a repair pass; `needs` are for the person
 * (an app to connect).
 */
export function settle(dz: Design, reach: Reach): { design: Design; connectors: string[]; problems: string[]; needs: Array<{ id: string; name: string }> } {
  const problems: string[] = [];
  const known = new Map(reach.apps.map((a) => [a.id, a]));
  const signedIn = new Set(reach.sites.map((s) => s.replace(/^www\./, "")));
  const b: Blueprint = structuredClone(dz.blueprint);
  b.connections = b.connections.filter((c) => {
    if (c.kind === "app") { if (known.has(c.id)) return true; problems.push(`there is no app "${c.id}"; use an id from the list or none`); return false; }
    const host = c.site.replace(/^www\./, "");
    if (signedIn.has(host)) { c.site = host; return true; }
    problems.push(`they are not signed in to ${c.site}; only their signed-in sites can be used`);
    return false;
  });
  // A job watching something no longer connected loses its trigger, so it is reported, not silently dropped.
  problems.push(...checkBlueprint(b));
  const connectors = [...new Set(b.connections.filter((c) => c.kind === "app").map((c) => (c as { id: string }).id))];
  const needs = connectors.filter((id) => !known.get(id)?.connected).map((id) => ({ id, name: known.get(id)?.name ?? id }));
  return { design: { ...dz, blueprint: BlueprintSchema.parse(b) as Blueprint }, connectors, problems, needs };
}

/**
 * WHAT MAKING CARRIES BETWEEN ITS TWO STEPS: the sentence, and the questions asked about it, so the screen that asks them is
 * drawn from the token alone. Not a secret: the sentence is designed again with the answers, and nothing in it is trusted.
 */
export const sealMakeToken = (sentence: string, questions: readonly Question[] = []): string =>
  Buffer.from(JSON.stringify({ s: sentence, q: questions }), "utf8").toString("base64url");

export function openMakeToken(t: unknown): { sentence: string; questions: Question[] } | null {
  if (typeof t !== "string" || t.length > 8000) return null;
  try {
    const o = JSON.parse(Buffer.from(t, "base64url").toString("utf8")) as { s?: unknown; q?: unknown };
    if (typeof o.s !== "string" || !o.s.trim()) return null;
    const qs = Array.isArray(o.q) ? o.q.map((x) => QuestionSchema.safeParse(x)).filter((r) => r.success).map((r) => r.data!).slice(0, 2) : [];
    return { sentence: o.s.slice(0, 600), questions: qs };
  } catch { return null; }
}
