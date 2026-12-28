/**
 * INSIDE A BOT, A MESSAGE IS ONLY EVER TAKEN FOR WHAT THE BOT CAN DO.
 *
 *   scopeMessage(bot, message, ctx) -> { intent, tier, length, notes }
 *
 * The front door reads a message for nothing (front/rules.ts: English, Hinglish, Hindi) and says what it is. Inside a bot, that reading is clamped to
 * the bot's skills: a bot with no research skill that is asked for the latest news answers from what it knows and says so; a bot with no Code skill
 * is not a code bot because the words sound like code; no bot but Xode changes code (that flow is Xode's own and is left exactly as
 * it is: docs/code-agent.md), so "fix the crash" asked of any other bot is an answer, and the note says where to ask. The intent chooses the model's tier
 * and how long the answer may be; it grants nothing: what a bot may DO is its tools (tools.ts), which are its skills.
 *
 * Pure. Free: the same words give the same answer.
 */
import type { ModelTier } from "../code/brain/tiers.js";
import { REPLY_TOKENS } from "../front/path.js";
import { lengthOf } from "../front/decide.js";
import { readByRules } from "../front/rules.js";
import type { FrontCtx, Intent, Length } from "../front/types.js";
import type { BotDef, SkillName } from "./types.js";

export interface Scope {
  intent: Intent;
  /** What the words alone said, before the bot's skills clamped it. */
  read: Intent;
  /** The skill the intent needs, if any. */
  needs: SkillName | null;
  tier: ModelTier;
  length: Length;
  /** The length is plain from what is asked of it (small talk, a report, read aloud, "in detail"). Otherwise the bot that answers judges it. */
  told: boolean;
  maxTokens: number;
  /** In words: anything the bot's skills kept it from doing. */
  notes: string[];
  reasons: string[];
}

const NEEDS: Readonly<Partial<Record<Intent, SkillName>>> = { research: "research", code_question: "code", code_task: "code", design: "artifacts", file_question: "files" };

const SAYS: Readonly<Record<SkillName, string>> = {
  web: "look things up on the web", research: "research from several sources", files: "read files", artifacts: "make pages, charts or diagrams", code: "look at your code",
};

/** Words the rules make nothing of are small talk up to here, and something asked beyond it. */
const CHAT_WORDS = 5;

export function scopeMessage(bot: Pick<BotDef, "skills">, message: string, ctx: Pick<FrontCtx, "projectId" | "attachments" | "recent" | "mode"> = { attachments: [], recent: [], mode: "text" }, o: { filesRead?: boolean } = {}): Scope {
  const rules = readByRules(message, ctx);
  const reasons = [...rules.signals];
  const notes: string[] = [];
  let intent = rules.intent;
  const read = intent;
  // Nothing the rules know, in more than a few words, is something asked, not small talk: "my AC is leaking and the man says replace it"
  // was read as a chat, and its answer was held to a few lines.
  if (intent === "chat" && rules.signals.includes("no_rule") && message.trim().split(/\s+/).length > CHAT_WORDS) { intent = "answer"; reasons.push("no_rule:asked"); }
  // Something attached: the message is about it (the front door's own rule, front/decide.ts).
  if (ctx.attachments.length) { intent = "file_question"; reasons.push("attachment"); }
  // No project, nothing to ask Xode about.
  if ((intent === "code_question" || intent === "code_task") && !ctx.projectId) { intent = "answer"; reasons.push("no_project"); }
  // Changing code is Xode's own flow, never another bot's.
  if (intent === "code_task") {
    intent = bot.skills.code ? "code_question" : "answer";
    notes.push("Changes to code are Xode's: ask it, and it opens a pull request.");
    reasons.push("code_task:code_bot");
  }
  let needs = NEEDS[intent] ?? null;
  if (needs === "research" && !bot.skills.research && bot.skills.web) needs = "web";
  // The attached files' text was already read for this message (the caller's `filesRead`): a bot without the Files skill is not told it can't read them.
  if (needs && !bot.skills[needs] && !(needs === "files" && o.filesRead)) {
    notes.push(`This bot can't ${SAYS[needs]}, so it answered from what it knows.`);
    reasons.push(`skill:${needs}:off`);
    intent = "answer";
    needs = null;
  }
  // A question's length is the answering model's to judge: "is", "what" and "when" open short questions and long ones alike.
  const told = intent !== "answer" || ctx.mode === "voice" || lengthOf(message, intent, ctx.mode) === "long";
  const length = told ? lengthOf(message, intent, ctx.mode) : "medium";
  const tier: ModelTier = intent === "design" ? "code" : intent === "research" ? "code" : intent === "chat" ? "tiny" : "cheap";
  const maxTokens = intent === "design" ? 4_000 : REPLY_TOKENS[length];
  return { intent, read, needs, tier, length, told, maxTokens, notes, reasons: [...new Set(reasons)] };
}
