/**
 * DECIDE: UNDERSTAND A MESSAGE, CHOOSE THE SHAPE OF ITS ANSWER, AND SEND IT DOWN THE CHEAPEST ROAD THAT CAN DO IT.
 *
 *   decide(message, ctx) -> Decision { intent, shape: { length, visual }, route, tier, budgetPaise, confidence, clarify? }
 *
 * READ ONCE, BY A MODEL. In Talk the router has read it already and says so (ctx.road, ctx.notCode): nothing is asked again. Any other message
 * the SMALL model reads once (role front_decide, the tiny tier, a few hundred tokens): the intent, the length, the visual and the clarifying
 * question are its. A reaction ("??"), a hand-off ("ok, change it") and a file sent along are known without it. THE RULES (rules.ts) STAND IN when
 * it cannot be reached or is over its budget: a less certain answer, for nothing. decide never throws for that.
 *
 * THE SHAPE of the answer (visual.ts): how long, and which visual explains it fastest, if any, the cheapest rung of the ladder.
 *
 * THE ROAD (path.ts): the route, the tier and the budget in paise that follow from the intent.
 *
 * CLARIFY, only when the front door is under 0.45 sure AND the road is costly (a budget of 200 paise or more: a code task, a design, a
 * long piece of research): one question, two or three options, in the person's language. A cheap answer is never asked about: it is
 * answered. A question the model wrote is used when it is well-formed; otherwise a fixed one in words.ts.
 *
 * Nothing about the message is kept or logged: `reasons` are short ids.
 */
import { z } from "zod";
import { DEFAULT_USD_INR } from "../code/brain/money.js";
import { inRequestSpend } from "../code/brain/spend.js";
import { tierTable, type ModelTier, type TierSettings } from "../code/brain/tiers.js";
import { getConfig } from "../config.js";
import type { SpendMeter } from "../artifacts/limits.js";
import { askJson, forModel, type CallFn, type ModelCtx } from "../code/work/model.js";
import type { GatewayDeps } from "../code/brain/gateway.js";
import type { Learning } from "./learn.js";
import { answerPaise, budgetOf, COSTLY_PAISE, RESEARCH_PAISE, routeOf, tierOf, visualCapOf } from "./path.js";
import { readByRules, type RuleRead } from "./rules.js";
import { chooseVisual } from "./visual.js";
import { clarifyFor, langOf, type ClarifyKind } from "./words.js";
import { deepCodeQuestion } from "../code/chat/question.js";
import { INTENTS, LENGTHS, VISUAL_KINDS, type Clarify, type Decision, type FrontCtx, type Intent, type Length, type RouteName, type Via, type VisualKind } from "./types.js";

/** What is known without a model (a reaction, a hand-off) is trusted at or above this. */
export const RULES_SURE = 0.7;
/** Under this, and with a costly road, the front door asks before it goes. */
export const CLARIFY_BELOW = 0.45;
/** The most one small-model read of a message may cost, in paise. */
const DECIDE_CAP_PAISE = 100;
const MESSAGE_MAX = 8_000;
const MODEL_HEAD = 1_000;
const MODEL_TAIL = 400;

export interface DecideDeps {
  /** callModel, or a stand-in. */
  call?: CallFn;
  gateway?: GatewayDeps;
  learning?: Pick<Learning, "habit" | "trust">;
  tiers?: Record<ModelTier, TierSettings>;
  fx?: number;
  /** CODE_JOB_DEFAULT_BUDGET_PAISE, instead of the config's. */
  jobBudgetPaise?: number;
  /** Instead of RULES_SURE. */
  threshold?: number;
  /** The person's day: the small model is not asked once it is spent, and what it cost is added. */
  daily?: Pick<SpendMeter, "leftPaise" | "add">;
  signal?: AbortSignal;
  /** A project's chat is one loop (CODE_CHAT_AGENT when not given): no model reads the message here, the loop's own tool calls decide. */
  agentChat?: boolean;
}

/** The roads a project chat's one loop takes the place of. */
const LOOP_ROUTES: ReadonlySet<RouteName> = new Set<RouteName>(["reply", "code_answer", "plan"]);
// (A change, code_job, goes to the loop too, marked "agent_change": see step 6.)

/** What one message of a project's chat may spend when it is one loop: its worst case at the tier's prices for a few steps of looking (spends far less). */
const AGENT_CHAT_PAISE = 500;
/** The same for a deep question, which the strong tier takes from the start (its worst case is several times the cheap one's). */
const AGENT_STRONG_PAISE = 1_500;

/** How many of their projects the router is shown, and the most it may name for one goal. */
const PROJECTS_SHOWN = 40;
const PROJECTS_PICKED = 4;
/** How many projects "which project?" offers to tap. Any other is said by name. */
const PICK_OFFERED = 4;

/** What the small model is held to. Strict: a field it was not asked for is a bad answer, and gets one repair. */
export const DecideReply = z.object({
  intent: z.enum(INTENTS),
  length: z.enum(LENGTHS),
  visual: z.enum(["none", ...VISUAL_KINDS]),
  confidence: z.number().min(0).max(1),
  clarify: z.object({ question: z.string().min(3).max(240), options: z.array(z.string().min(1).max(80)).min(2).max(3) }).strict().nullable(),
  /**
   * The projects this is about, by the names it was shown, the main one first. Left out for every message that
   * is about none of them — and OPTIONAL, because it is only asked for when there are projects to pick from: a
   * required field would make every reply to every other message a bad one, and buy a repair call for nothing.
   */
  projects: z.array(z.string().max(200)).max(PROJECTS_PICKED).optional(),
}).strict();
export type DecideReply = z.infer<typeof DecideReply>;

// ------------------------------------------------------------------ how long

const LONG = /\b(?:in\s+detail|detailed|elaborate|step[-\s]by[-\s]step|in\s+depth|thoroughly|full\s+(?:explanation|guide)|essay|comprehensive|vistar\s+se|poori\s+jaankari)\b|विस्तार/i;
const SHORT_OPENER = /^\s*(?:what(?:'s|\s+is|\s+are|\s+was)|who|when|where|which|how\s+(?:many|much|old|far|long|tall|big)|capital|convert|translate|define|meaning\s+of|kitna|kitne|kab|kaun|kahan|क्या\s+है|कौन|कब|कहाँ)\b/i;
const NOT_SHORT = /\b(?:explain|why|how\s+(?:does|do|to|can|should)|compare|difference|steps?|process|pros|cons)\b/i;

export function lengthOf(text: string, intent: Intent, mode: FrontCtx["mode"]): Length {
  const asked = LONG.test(text);
  let length: Length;
  switch (intent) {
    case "chat": case "unclear": case "design": case "code_task": length = "short"; break;
    case "research": length = "long"; break;
    case "plan": case "code_question": case "file_question": length = "medium"; break;
    case "answer": {
      const n = text.trim().split(/\s+/).filter(Boolean).length;
      length = (n <= 10 && SHORT_OPENER.test(text) && !NOT_SHORT.test(text)) || /\d+\s*(?:%|\+|\*|\/)\s*\d+|\b\d+\s*%\s*of\b/.test(text) ? "short" : "medium";
      break;
    }
  }
  if (asked) return "long";
  return mode === "voice" ? spoken(length, false) : length;
}

/** Spoken, a reply is brief: it is read out, and a visual is offered for the rest. Unless they asked for detail. */
function spoken(length: Length, detail: boolean): Length {
  if (detail) return length;
  return length === "long" ? "medium" : length === "medium" ? "short" : length;
}

// ------------------------------------------------------------------ the small model

const cut = (s: string, head: number, tail: number): string => (s.length > head + tail ? `${s.slice(0, head)}\n[…]\n${s.slice(-tail)}` : s);
const oneLine = (s: string, n: number): string => s.replace(/\s+/g, " ").trim().slice(0, n);

/** What the small model is sent: the message fenced as data, and what the rules saw. */
export function decideMessage(text: string, ctx: FrontCtx, rules: Pick<RuleRead, "intent" | "confidence"> | null): string {
  const kinds = [...new Set(ctx.attachments.map((a) => a.kind))];
  const body = forModel(cut(text, MODEL_HEAD, MODEL_TAIL)).replace(/>>>/g, "> > >");
  return [
    `Message:\n<<<\n${body}\n>>>`,
    // In a project's chat, "this repo", "the app" and "it" are the project: said, so a question about it is not read as one about the world.
    `Project: ${ctx.projectId ? `yes, this is the chat of their code project${ctx.projectName ? ` ${oneLine(forModel(ctx.projectName), 80)}` : ""} ("this repo", "the app", "it" and its name mean the project; a question about the project itself, what it is, who it is for, what changed in it, where it is heading, is a code_question about it)` : "no"}.`,
    ...(ctx.projectId && ctx.projectAbout ? [`What the project is: ${oneLine(forModel(ctx.projectAbout), 220)}`] : []),
    // IN NO PROJECT, BUT THEY HAVE SOME. Name them, so a message that is plainly about one is read as being about
    // it: "the cart total is wrong" is a code_task in the shop, not a question about shopping. `projects` is how
    // it says which, and saying nothing is a real answer — a question about none of them in particular, or one
    // where two would fit equally, is better answered across all of them or asked back about.
    ...(!ctx.projectId && ctx.projects?.length
      ? [[
          "Their code projects, to pick from if this message is about one:",
          ...ctx.projects.slice(0, PROJECTS_SHOWN).map((p) => `- ${oneLine(forModel(p.name), 80)}${p.about ? `: ${oneLine(forModel(p.about), 160)}` : ""}`),
          "`projects`: the names it is about, the main one first; several only when the one goal truly spans them; [] when it is about none of them, or you cannot tell.",
        ].join("\n")]
      : []),
    // What the chat said last: "do that", "the same for logout", "and why?" point at it.
    ...(ctx.lastAnswer ? [`The chat's last answer began:\n<<<\n${oneLine(forModel(ctx.lastAnswer), 400).replace(/>>>/g, "> > >")}\n>>>`] : []),
    `Device: ${ctx.device}. Mode: ${ctx.mode}.`,
    ...(kinds.length ? [`Attachments: ${kinds.join(", ")}.`] : []),
    ...(ctx.recent.length ? [`Recent:\n${ctx.recent.slice(-3).map((t) => `- "${oneLine(forModel(t.said), 120)}"${t.did ? ` -> ${oneLine(t.did, 40)}` : ""}`).join("\n")}`] : []),
    ...(rules ? [`The rules read it as: ${rules.intent} (${rules.confidence}).`] : []),
  ].join("\n");
}

async function askModel(text: string, ctx: FrontCtx, rules: RuleRead | null, confidence: number, d: DecideDeps): Promise<{ read: DecideReply } | { skipped: string }> {
  const left = d.daily ? d.daily.leftPaise(ctx.userId) : Infinity;
  if (left <= 0) return { skipped: "daily" };
  const model: ModelCtx = {
    ...(d.call ? { call: d.call } : {}), ...(d.gateway ? { gateway: d.gateway } : {}), userId: ctx.userId,
    budget: { maxPaise: Math.min(DECIDE_CAP_PAISE, left) }, ...(d.signal ? { signal: d.signal } : {}),
  };
  const r = await askJson(model, {
    tier: "tiny", purpose: "front.decide", role: "front_decide", user: decideMessage(text, ctx, rules ? { intent: rules.intent, confidence } : null), schema: DecideReply, maxTokens: 400, // a question back with three options, in Hindi, runs past 260
  });
  if (!r.ok) return { skipped: r.reason };
  d.daily?.add(ctx.userId, r.paise);
  // The gateway checks the shape, and so does this: a stand-in, or a gateway that changes, must not be able to put a stranger's words in a Decision.
  const checked = DecideReply.safeParse(r.value);
  return checked.success ? { read: checked.data } : { skipped: "invalid" };
}

/** A clarifying question the model wrote, if it is fit to show: one line, two or three short options. */
export function usableClarify(c: DecideReply["clarify"] | undefined): Clarify | null {
  if (!c) return null;
  const q = c.question.replace(/\s+/g, " ").trim();
  const options = c.options.map((o) => o.replace(/\s+/g, " ").trim()).filter(Boolean);
  if (q.length < 3 || q.length > 240 || options.length < 2 || options.length > 3 || new Set(options.map((o) => o.toLowerCase())).size !== options.length) return null;
  return { question: q, options };
}

const clarifyKind = (intent: Intent): ClarifyKind => (intent === "code_task" ? "code" : intent === "design" ? "design" : intent === "research" ? "research" : "general");

/** A project's name as people say it: the repo's own name ("storefront" for acme/storefront). */
export const shortName = (name: string): string => (name.split("/").pop() ?? name).trim();

/**
 * Whether the words name one of their projects: the repo's own name ("storefront" for acme/storefront), whole-word and case-blind,
 * three letters at least so "ui" or "x" names nothing. Free, so Xobe can tell "fix the cart in storefront" is about code without asking.
 */
export function namesProject(text: string, projects: ReadonlyArray<{ name: string }>): boolean {
  const t = text.toLowerCase();
  return projects.some((p) => {
    const short = shortName(p.name).toLowerCase();
    if (short.length < 3) return false;
    const words = [short, short.replace(/[-_.]+/g, " ")];
    return words.some((w) => new RegExp(`(^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^a-z0-9])`).test(t));
  });
}

/** An answer to "which project?" is a name, not a new ask: anything longer is read as one. */
export const PICK_ANSWER_MAX = 80;

/** What may stand beside a project's name when the whole message is that name, given as an answer: "the tulmi one", "tulmi wale mein", "tulmi में करो". */
const BESIDE_NAME = new Set([
  "the", "my", "one", "project", "repo", "repository", "app", "in", "on", "for", "with", "it", "it's", "its", "is", "this", "that", "that's", "use", "go", "do", "i", "mean", "meant", "please", "yes", "yeah", "ok", "okay",
  "wala", "wali", "wale", "vala", "vali", "vale", "mein", "me", "mai", "main", "ka", "ki", "ke", "ko", "liye", "haan", "han", "ji", "ye", "yeh", "wo", "woh", "hai", "hi", "karo", "kar", "kardo", "karna", "isko", "ise",
  "में", "मे", "का", "की", "के", "को", "लिए", "वाला", "वाली", "वाले", "हाँ", "हां", "जी", "ये", "यह", "वो", "वह", "है", "ही", "करो", "कर", "दो", "करना", "इसे", "इसको", "प्रोजेक्ट", "रेपो", "ऐप",
]);

/**
 * Whether the message is a project's name and nothing more, as an answer to "which project?" is. One that says anything else
 * ("remind me to call the tulmi people", "not tulmi", "tulmi nahi"), or asks, is not: who it is for is read as any message is.
 */
export function onlyProjectNamed(text: string, name: string): boolean {
  const t = text.trim().toLowerCase().replace(/’/g, "'").replace(/[.!,।]+(?=\s|$)/g, "");
  if (t.length > PICK_ANSWER_MAX || /[?？]/.test(t)) return false;
  const full = name.trim().toLowerCase(), short = shortName(full);
  if (t === full || t === short) return true;
  if (short.length < 3) return false;
  for (const w of [full, short, short.replace(/[-_.]+/g, " ")]) {
    const i = ` ${t} `.indexOf(` ${w} `);
    if (i >= 0) return `${t.slice(0, i)} ${t.slice(i + w.length)}`.split(/\s+/).filter(Boolean).every((x) => BESIDE_NAME.has(x));
  }
  return false;
}

// ------------------------------------------------------------------ decide

/** One request: its model calls (the small read of the message) are rounded up to the paise once, together, and with the dispatch's when `ask` joins them (brain/spend.ts). */
export function decide(message: string, ctx: FrontCtx, deps: DecideDeps = {}): Promise<Decision> {
  return inRequestSpend(() => decideRequest(message, ctx, deps));
}

async function decideRequest(message: string, ctx: FrontCtx, deps: DecideDeps): Promise<Decision> {
  const text = message.trim().slice(0, MESSAGE_MAX);
  const tiers = deps.tiers ?? tierTable();
  let fx = deps.fx;
  let jobBudget = deps.jobBudgetPaise;
  if (fx === undefined || jobBudget === undefined) {
    try { const c = getConfig(); fx ??= c.CODE_USD_INR ?? DEFAULT_USD_INR; jobBudget ??= c.CODE_JOB_DEFAULT_BUDGET_PAISE; } catch { fx ??= DEFAULT_USD_INR; jobBudget ??= 3000; }
  }
  const hasProject = !!ctx.projectId;
  const hasImage = ctx.attachments.some((a) => a.kind === "image");

  // 1. The rules, and how far this person's history lets them be trusted.
  const rules = readByRules(text, ctx);

  const reasons = [...rules.signals];
  let confidence = rules.confidence;
  const trust = await deps.learning?.trust(ctx.userId, rules.intent).catch(() => undefined);
  if (trust && trust.factor < 1) {
    confidence = Math.round(confidence * trust.factor * 100) / 100;
    reasons.push(`trust:${trust.why}`);
  }

  // 2. The small model, unless it was read already.
  let via: Via = "rules";
  let intent = rules.intent;
  let length: Length | undefined;
  let hint: VisualKind | "none" | undefined;
  let modelClarify: Clarify | null = null;
  /** The project names the router answered with, before they are matched to ids (step 3b). */
  let modelProjects: string[] = [];
  // In a project's chat, words alone can't tell a question from a change ("what do you understand of the project", "this isn't a bug, just
  // explain"): the small model always reads the message there, and is not shown what the rules guessed. A reaction ("??", "why?") and a
  // hand-off ("ok, change it") are already known from the turn before, and keep the rules' answer; with no model to ask, the rules stand in.
  // From Xobe (no project in hand, theirs listed) the model reads it too, whatever the rules say: "how does checkout work?" may be about
  // one of their projects, which only a reading with the list in front of it can tell. It picks WHICH project, so the person is never
  // asked to open one first. The least asked of them; the router's own reading does the work.
  // Xobe already read it and named nobody, Xode included (ctx.notCode): no project is picked for it, and no model is asked to.
  const pickable = !ctx.projectId && !!ctx.projects?.length && !ctx.notCode;
  const codeAsk = pickable && (rules.signals.includes("answer:code_no_project") || !!ctx.xode || namesProject(text, ctx.projects ?? []));
  // And whatever nobody has read yet: the rules stand in for a model that cannot be asked, and never instead of one that can.
  const always = (!!ctx.projectId || pickable || (!ctx.notCode && !ctx.attachments.length)) && !rules.reaction && !rules.handoff;
  if (ctx.road) {
    // The router's own model read it and named the road: one reading, not two that disagree.
    intent = ctx.road === "page" ? "design" : ctx.road === "research" ? "research" : "chat"; confidence = Math.max(confidence, RULES_SURE); via = "model"; reasons.push(`xobe:${ctx.road}`);
  } else if ((always || confidence < (deps.threshold ?? RULES_SURE)) && text) {
    const got = await askModel(text, ctx, always ? null : rules, confidence, deps);
    if ("read" in got) {
      via = "model";
      intent = got.read.intent;
      confidence = Math.round(got.read.confidence * 100) / 100;
      length = got.read.length;
      hint = got.read.visual;
      modelClarify = usableClarify(got.read.clarify);
      modelProjects = got.read.projects ?? [];
      reasons.push("model:tiny");
    } else {
      reasons.push(`model:skipped:${got.skipped}`);
    }
  }

  // The router read it and named no page and no code: a word here ("screen", "menu") does not make it one.
  if (ctx.notCode && via === "rules" && (intent === "design" || intent === "code_task" || intent === "code_question")) { intent = "answer"; reasons.push("xobe:not_page"); }

  // 3b. WHICH OF THEIR PROJECTS, when the message came from none. The router answered with names it was shown;
  // they are matched back to ids here, exactly and case-blind, so a name it invented picks nothing rather than
  // something near it. Only for the roads that are ABOUT a project — a chat about the weather names none.
  const picked: string[] = [];
  if (pickable && ctx.projects && modelProjects.length) {
    // Matched on the name as it was shown (the prompt shows each through forModel and cut to one line of 80) as well as
    // the full name, so a name the prompt changed still matches; a shown form two projects share picks neither.
    const byName = new Map<string, string | null>(ctx.projects.map((p) => [p.name.toLowerCase(), p.id]));
    const shown = new Map<string, string | null>();
    for (const p of ctx.projects) {
      const k = oneLine(forModel(p.name), 80).toLowerCase();
      shown.set(k, shown.has(k) && shown.get(k) !== p.id ? null : p.id);
    }
    for (const [k, id] of shown) if (!byName.has(k)) byName.set(k, id);
    for (const name of modelProjects) {
      const id = byName.get(name.trim().toLowerCase());
      if (id && !picked.includes(id)) picked.push(id);
    }
  }

  // One project only, and a change to code asked from Xobe: it can only be that one. Nobody is asked which.
  if (!picked.length && codeAsk && ctx.projects!.length === 1 && (intent === "code_task" || intent === "code_question" || rules.signals.includes("answer:code_no_project"))) {
    picked.push(ctx.projects![0]!.id);
    reasons.push("project:only_one");
  }
  // A project picked from the words is in hand from here: the road is the code's, as if they had sent it from inside it.
  const inHand = hasProject || picked.length > 0;
  // The rules could only call a code change with no project "a question about how"; with one picked, it is the change it was.
  if (!hasProject && picked.length && intent === "answer" && rules.signals.includes("answer:code_no_project") && via === "rules") intent = "code_task";

  // What it was read as before "no project" takes it: what the two below go on.
  const wanted = intent;
  // 3. What cannot be: no project, nothing to change or ask about; nothing attached, nothing to ask about it; something attached, it is about that.
  if (!inHand && (intent === "code_question" || intent === "code_task")) { intent = "answer"; reasons.push("no_project"); }
  // Their code, and GitHub not connected: the answer is still given, with the card to connect it under it (routes/ask/front.ts).
  const aboutCode = !ctx.notCode && (wanted === "code_task" || wanted === "code_question" || rules.signals.includes("answer:code_no_project") || !!ctx.xode);
  const connect = !inHand && ctx.github === "none" && aboutCode && !ctx.attachments.length;
  if (connect) reasons.push("github:connect");
  // A CHANGE TO CODE FROM XOBE, SEVERAL PROJECTS IT COULD BE, AND THE WORDS NAMED NONE: asked once, with them to tap, rather than
  // answered as a chat about code or started in a guess. Their added projects come first in the list, then their repos.
  const change = wanted === "code_task" || (rules.signals.includes("answer:code_no_project") && wanted === "answer") || (!!ctx.xode && wanted === "code_question");
  const pickFrom = !inHand && pickable && ctx.projects!.length > 1 && change && !ctx.attachments.length
    ? ctx.projects!.slice(0, PICK_OFFERED).map((p) => ({ id: p.id, name: p.name })) : [];
  if (pickFrom.length) reasons.push("project:which");
  if (ctx.attachments.length) intent = "file_question";
  else if (intent === "file_question") intent = "answer";

  // 4. The road, the shape and the money.
  const depth = intent === "research" ? rules.depth ?? "standard" : undefined;
  const route = routeOf(intent);
  // A deep why (a slow page, a leak, a race) or what a change reaches is where a cheap model is most often confidently wrong: the strong tier, and the reason is written down.
  const deep = intent === "code_question" && (ctx.think === "deep" || deepCodeQuestion(text));
  if (deep) reasons.push("code:deep");
  // Xobe's router judged it needs careful thought (bots/door.ts deep): a reply or a plan is reasoned on the strong tier, not written cheap.
  const thinks = ctx.think === "deep" && (intent === "answer" || intent === "plan") && !hasImage;
  if (thinks) reasons.push("xobe:deep");
  const tier = thinks ? "strong" : tierOf(intent, { hasImage, hasProject: inHand, ...(depth ? { depth } : {}), ...(deep ? { deep } : {}), cls: rules.cls });
  // How long the answer is when written; spoken, it is brief (below), but a visual is judged on the written length: a spoken comparison still has a table to offer.
  const written = length ?? lengthOf(text, intent, "text");
  length = ctx.mode === "voice" ? spoken(written, LONG.test(text)) : written;
  const habit = await deps.learning?.habit(ctx.userId).catch(() => undefined);
  const chosen = chooseVisual({
    message: text, intent, length: written, ctx, ...(hint ? { hint } : {}), answerPaise: answerPaise(route, tier, length, depth, tiers, fx), ...(habit ? { propensity: habit } : {}), tiers, fx,
  });
  reasons.push(...chosen.reasons);
  let visual = chosen.plan;
  // A table is part of a reply the reply role writes. A research answer, a code answer and a plan are written by their own roles, with their own shape.
  if (visual && visual.via === "inline" && route !== "reply" && route !== "file") { reasons.push(`visual:skip:no_table_on_${route}`); visual = null; }
  const budgetPaise = budgetOf({
    intent, route, tier, length, ...(depth ? { depth } : {}), visual, hasProject: inHand, images: ctx.attachments.filter((a) => a.kind === "image").length,
    difficulty: rules.cls.difficulty, jobBudgetPaise: jobBudget, tiers, fx,
  });

  // 5. Unsure and costly: ask, once, instead of guessing.
  let clarify: Clarify | undefined;
  // A change asked for with nothing that says what or where ("fix it", "make it work", "theek karo"), and no conversation before it to point back to: however sure the
  // read of the intent (a model reads "fix it" as a code task at 0.95), a job started on it can only guess. Ask what, once (the first reality run's "fix it").
  const bare = !!rules.vague && (intent === "code_task" || intent === "unclear") && !rules.followUp && !rules.handoff && !ctx.recent.length && !ctx.attachments.length;
  if ((confidence < CLARIFY_BELOW && budgetPaise >= COSTLY_PAISE) || bare) {
    clarify = modelClarify ?? clarifyFor(clarifyKind(intent), langOf(rules.cls.language));
    reasons.push("clarify");
    if (bare) reasons.push("clarify:bare");
  }
  // Which project: the one question asked, with the projects as its options (a short name each, as they would say it).
  if (pickFrom.length) {
    clarify = { question: "Which project is this for?", options: pickFrom.map((p) => shortName(p.name)) };
    reasons.push("clarify");
  }

  // 6. A project's chat as one loop (code/chat/converse.ts): what was read here decides only what is done. A change is a job, a UI to make is a
  // design, fresh facts from the web are research, a file attached is the file's road; a change asked with nothing that says what is a question
  // back (a vague question is not: the loop answers it from the project). Everything else, the talk, the questions and the plans, is the loop,
  // with the project in front of it and the code a tool call away: no road of its own for each.
  let agentChat = deps.agentChat;
  if (agentChat === undefined) { try { agentChat = getConfig().CODE_CHAT_AGENT; } catch { agentChat = false; } }
  // A bare "fix it" is a question back. A change goes to the loop marked as one: with the project in front of it, the loop starts the job with
  // what it found (or, when it was not a change at all, "give me the database code to copy", does what was asked).
  const bareChange = !!clarify && bare && intent === "code_task";
  // "Make that change" after the loop laid out a change: a job at once, with the chat's plan (handlers.ts codeJobDefault).
  const handOff = route === "code_job" && !!rules.handoff;
  // Research in a project's chat is the loop's too: the question is looked into with the project in front of it (what it uses now, its settings),
  // which a search alone does not know.
  const loopTakes = LOOP_ROUTES.has(route) || (route === "code_job" && !handOff) || route === "research";
  if (agentChat && inHand && !ctx.attachments.length && loopTakes && !bareChange) {
    const pictured = visual?.via === "inline" ? null : visual;
    // Talk said in passing ("you're fast lol") is answered as talk: the loop is told, and given a line's room.
    const kind = route === "code_job" ? "agent_change" : route === "research" ? "agent_research" : intent === "chat" && !rules.reaction ? "agent_talk" : null;
    return {
      // A picture made beside the answer stays (a diagram of a flow); a table is part of the words, and the loop writes its own.
      intent: "code_question", shape: { length, visual: pictured }, route: "code_answer",
      // A deep why (a slow page, a leak, what a change reaches) is the strong tier's from the start; the rest starts cheap and climbs when stuck.
      tier: tier === "strong" ? "strong" : "cheap",
      budgetPaise: (tier === "strong" ? AGENT_STRONG_PAISE : AGENT_CHAT_PAISE) + (route === "research" ? RESEARCH_PAISE[depth ?? "standard"] : 0) + visualCapOf("code_question", pictured),
      confidence, via, language: rules.reaction?.language ?? rules.cls.language, reasons: [...new Set([...reasons, "agent_chat", ...(kind ? [kind] : [])])],
      ...(route === "research" ? { depth: depth ?? "standard" } : {}),
      // "??", "why?": what the words ask of the last answer, as the rules read them; the loop is told it beside the person's own words.
      ...(rules.reaction ? { reask: rules.reaction.ask } : {}),
      ...(picked.length ? { projects: picked } : {}),
    };
  }

  return {
    intent, shape: { length, visual }, route, tier, budgetPaise, confidence, ...(clarify ? { clarify } : {}), via, ...(depth ? { depth } : {}),
    ...(picked.length ? { projects: picked } : {}),
    ...(connect ? { connect: "github" as const } : {}), ...(pickFrom.length ? { pickFrom } : {}),
    language: rules.reaction?.language ?? rules.cls.language, ...(rules.followUp ? { followUp: rules.followUp.base } : {}),
    ...(rules.reaction ? { reask: rules.reaction.ask } : {}),
    ...(rules.handoff && intent === "code_task" ? { handoff: true } : {}), ...(rules.openEnded && intent === "code_task" ? { mode: "freeform" as const } : {}),
    ...(rules.team && intent === "code_task" ? { team: rules.team } : {}),
    reasons: [...new Set(reasons)],
  };
}
