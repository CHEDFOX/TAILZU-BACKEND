/**
 * THE BRAIN BEHIND THE ONE KEY: WHAT THE PERSON MEANT, IN ANY LANGUAGE, ANY WORDING.
 *
 *   decideAsk(input, deps) -> AskDecision { do, goal, to?, via?, bot?, notes?, screen, web, sure, risk, needs, missing, by }
 *
 * The person holds one key and talks. Whatever they said is an ask, and this says which kind, so the computer does it
 * without asking them which:
 *
 *   write    words for the text box in front: dictation, or "reply saying I'm late" (the writer already shapes those)
 *   send     a message to someone through an app: "tell Riya the mockups are ready", "WhatsApp mom I'm late"
 *   answer   a question to answer: about the screen (screen) or the world (web), or plain advice
 *   task     something to do on the computer or the web, one step or many: "go to Gmail and unsubscribe from the promos"
 *   routine  something to do again and again on a schedule: "every morning tell me the top tech news"
 *   notes    start or stop meeting notes
 *   bot      clearly for one of the person's own bots, named or not; with no bot named, the computer asks which bot
 *            (/v1/shell/route). A reminder, a to-do or an event for their own day is this: their bots keep X0 Bot's own
 *            calendar and to-dos ("remind me to call mom at 6", "add buy milk to my tasks", "yaad dila dena")
 *
 * Two reads go beside it, for the voice chat (src/talk) and anything else that answers: `chat` (casual talk, a joke, a small question
 * about nothing on the screen; `do` is answer, so this route's contract is unchanged) and `depth`, quick or think (depth.ts: maths, a deep
 * why or how, a comparison, a plan, code). The depth is read by rules for nothing; the model may raise it, never lower it.
 *
 * HOW IT DECIDES, Xode's way (code/brain/classify.ts, code/brain/route.ts):
 *   1. SAFETY FIRST, FOR NOTHING. A password field, or Tailzu's own window: typed, no model asked, the words never leave.
 *   2. ONE CALL (role ask_decide, the cheap tier, a few hundred tokens) reads the words with the app, the field, the person's
 *      context (src/context: who they are, who they message, their last asks; else the last turns the computer sent) and their bots,
 *      and answers in strict JSON. It also makes a short follow-up whole ("send it to Dev too" after a
 *      message to Riya), so nothing downstream sees half a request.
 *   3. NO SECOND CALL. The cheap tier decides as well as the tiny one did, three times sooner (0.6 s against 1.5–2 s), so an unsure
 *      decision is kept as it is, and its `sure` says so: typed when a text box is in front (4), one reply tier up in talk.
 *   4. NEVER THROWS, NEVER STUCK. A model that stalls gives way to the next one, and with `byMs` (the one key, whose app stops waiting
 *      by itself) the whole decision ends in time: what comes later is thrown away there. Down (after the gateway's own ladder of models): the safest thing that can be undone: typed when a text box is in front, else Ask,
 *      which can still ask one question itself. Still under 0.45 sure with a text box in front: typed (the pill takes it back).
 *   5. WORDS THAT ACT ARE ACTS (acts.ts): a send said in so many words in any language is a send when the model called it chat, and one
 *      it called an answer only when it is the plain order to tell somebody ("tell me what this email says" is a question). Money or a
 *      delete called chat is a task. A ROUTINE IS ONLY WHAT REPEATS: one the routines' own reader (routines/words.ts readRoutine) finds no "every …" in is not one,
 *      since saving it would be refused ("Say how often"); it goes to their bots, which make a one-off reminder or to-do of it.
 *   6. RULES ONLY RAISE THE RISK (risk.ts, about twenty languages), never choose the meaning: money and deleting are seen in the words here, whatever the model
 *      said, so a payment or a delete is always confirmed before it happens. A model can never lower a risk the rules saw.
 *   7. THE SAME WORDS IN THE SAME PLACE within ten minutes: the answer from before, nothing asked. A private (incognito) window's
 *      answer is not kept for that (privateWindow): it is decided like any other, and remembered never.
 *
 * PERMISSIONS. The person answers the setup card once (read the screen's text, see the screen, send pictures). `grants` is that
 * card's state; `needs` is what this ask will use, and `missing` what the card has not allowed, so the computer asks for that one
 * permission at the turn that needs it, and never for one already given.
 *
 * Nothing said is kept or logged: `reasons` are short ids.
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import { inRequestSpend } from "../code/brain/spend.js";
import { askJson, forModel, oneLine, type Asked, type CallFn, type ModelCtx } from "../code/work/model.js";
import type { GatewayDeps } from "../code/brain/gateway.js";
import type { ModelTier } from "../code/brain/tiers.js";
import { neutral } from "../bots/prompt.js";
import { langOf } from "../pipeline/lang.js";
import { detectScript, romanHindiHits } from "../pipeline/script.js";
import { readRoutine } from "../routines/words.js";
import { asked, messageTo, sendSaid } from "./acts.js";
import { canText } from "./can.js";
import { deleteSaid, moneySaid, riskOf } from "./risk.js";
export { riskOf, moneySaid, deleteSaid } from "./risk.js";
import { DEPTHS, deeper, depthOf, type Depth } from "./depth.js";

export { DEPTHS, depthOf, deeper, type Depth } from "./depth.js";

export const ASK_DOS = ["write", "send", "answer", "task", "routine", "notes", "bot"] as const;
export type AskDo = (typeof ASK_DOS)[number];
/** What the model may answer: the kinds above, and chat (answered as `do: answer`, `chat: true`). */
export const ASK_KINDS = [...ASK_DOS, "chat"] as const;
export const GRANTS = ["read", "see", "pictures"] as const;
export type Grant = (typeof GRANTS)[number];
/** The setup card's own words for a row: on, off, na (this computer has no such permission), never (the server's), restart. */
export type GrantState = "on" | "off" | "na" | "never" | "restart";
export type AskRisk = "none" | "send" | "money" | "delete";

export interface AskTurn { said: string; did: AskDo; to?: string }
export interface AskBotLite { slug: string; name: string; purpose?: string }

export interface DecideInput {
  /** What was said, as heard (any language, any script). */
  words: string;
  /** What a second recogniser heard of the same recording, where the two disagreed (pipeline/stt/otherReading.ts). */
  other?: string;
  /** The app in front, and its window's title (a chat's name, a page's). */
  app?: string;
  title?: string;
  /** The text box in front: null none; undefined not known (Linux); private: a password field. */
  field?: { selection?: string; private?: boolean } | null;
  /** `field: null` says only that none was seen: some apps' boxes cannot be read, and a slow read answers the same (the one key). */
  boxUnsure?: boolean;
  /** Tailzu's own window is in front. */
  ours?: boolean;
  /** Said in a private (incognito) window: decided like any other, and nothing of it is kept (context/keep.ts, the cache here). */
  privateWindow?: boolean;
  /** Up to 3 of the person's last asks, newest last, as the computer remembers them: used when the server has kept none (`context`). */
  last?: AskTurn[];
  /** What the server keeps about the person (src/context): their facts, people, asks, open work. Its text is data. */
  context?: { text: string; turns: number };
  /** The voice chat's turns so far (src/talk), a few lines, oldest first. Data. */
  talk?: string;
  /** The computer's offset, minutes east of UTC. */
  tz?: number;
  bots?: AskBotLite[];
  grants?: Partial<Record<Grant, GrantState>>;
  notesOn?: boolean;
}

export interface AskDecision {
  do: AskDo;
  /** The request made whole, in the person's language: what Ask, the bot or the routine is given. */
  goal: string;
  /** send: who to, and through which app. */
  to?: string;
  via?: string;
  bot?: { slug: string; name: string };
  notes?: "start" | "stop";
  /** answer: it is about what is on the screen; it needs the web. */
  screen: boolean;
  web: boolean;
  /** Casual talk, a joke, a small question about nothing on the screen: `do` is answer. */
  chat: boolean;
  /** quick, or think (depth.ts), the model's raise included. */
  depth: Depth;
  sure: number;
  risk: AskRisk;
  needs: Grant[];
  missing: Grant[];
  by: "rules" | "model" | "cache" | "fallback";
  reasons: string[];
  paise: number;
}

/** What the model answers. */
export const AskDecideReply = z.object({
  do: z.enum(ASK_KINDS),
  goal: z.string().max(600).nullish(),
  to: z.string().max(80).nullish(),
  via: z.string().max(40).nullish(),
  bot: z.string().max(60).nullish(),
  notes: z.enum(["start", "stop"]).nullish(),
  screen: z.boolean().nullish(),
  web: z.boolean().nullish(),
  depth: z.enum(DEPTHS).nullish(),
  sure: z.number().min(0).max(1),
});
export type AskDecideReply = z.infer<typeof AskDecideReply>;

/** The tier that decides: fast enough for a spoken turn and for the computer's brainMs. */
export const TIER: ModelTier = "cheap";
/** A decision takes 0.3–2 s; one that stalls past this moves on to the next model of the tier (the gateway's ladder) instead of
 *  holding the turn for the tier's 45 s. */
export const TIMEOUT_MS = 3_000;
/** The same when the caller is waiting to a deadline (`byMs`): short enough that the next model still has a turn before it. */
export const FIRST_TRY_MS = 1_200;
export const UNSURE = 0.45;
const CAP_PAISE = 30;
const WORDS_MAX = 1200;
const TALK_MAX = 800;
const CACHE_MS = 10 * 60_000;
const CACHE_MAX = 500;

/** What the ask will use of the setup card's permissions. */
export function needsOf(d: Pick<AskDecision, "do" | "screen">): Grant[] {
  if (d.do === "task" || d.do === "send") return ["read", "see"];
  if (d.do === "answer" && d.screen) return ["see"];
  return [];
}

export function missingOf(needs: readonly Grant[], grants: DecideInput["grants"]): Grant[] {
  if (!grants) return [];
  return needs.filter((g) => { const v = grants[g]; return v !== undefined && v !== "on" && v !== "na"; });
}

// ---- the prompt ------------------------------------------------------------------------------------------------

const fenced = (label: string, s: string): string => `${label}:\n<<<\n${s}\n>>>`;

export function decideUser(i: DecideInput): string {
  const f = i.field;
  const field = f === undefined ? "not known" : f === null ? (i.boxUnsure ? "none seen, though some apps hide theirs: plain sentences with no ask in them are still write" : "none") : f.selection?.trim() ? `a text box, with text selected: "${neutral(oneLine(f.selection, 200))}"` : "a text box";
  const parts = [
    canText(),
    fenced("Screen", [
      `App: ${neutral(oneLine(i.app ?? "", 60)) || "unknown"}`,
      ...(i.title ? [`Window: ${neutral(oneLine(i.title, 120))}`] : []),
      `Text box in front: ${field}`,
      `Meeting notes: ${i.notesOn ? "running" : "off"}`,
    ].join("\n")),
  ];
  const kept = i.context?.text.trim();
  if (kept) parts.push(fenced("What X0 keeps about them", neutral(kept)));
  const last = i.context?.turns ? [] : (i.last ?? []).slice(-3);
  if (last.length) parts.push(fenced("Last asks, oldest first", last.map((t) => `- ${t.did}${t.to ? ` to ${neutral(oneLine(t.to, 60))}` : ""}: ${neutral(oneLine(t.said, 200))}`).join("\n")));
  const bots = (i.bots ?? []).slice(0, 12);
  if (bots.length) parts.push(fenced("Their bots", bots.map((b) => `- ${b.slug}: ${neutral(oneLine(b.name, 40))}${b.slug === TALK_SLUG ? ", also called Xobe" : ""}${b.purpose ? `. ${neutral(oneLine(b.purpose, 120))}` : ""}`).join("\n")));
  const talk = i.talk?.trim();
  if (talk) parts.push(fenced("This talk so far, oldest first", neutral(talk.slice(0, TALK_MAX))));
  parts.push(fenced("Said", neutral(forModel(oneLine(i.words, WORDS_MAX)))));
  if (i.other?.trim()) parts.push(fenced("The same recording, as a second recogniser heard it: where they differ, go by the one that fits the screen and what came before, in goal too", neutral(forModel(oneLine(i.other, WORDS_MAX)))));
  return parts.join("\n");
}

// ---- the cache -------------------------------------------------------------------------------------------------

const kept = new Map<string, { at: number; d: AskDecision }>();
export function resetAskDecideCacheForTests(): void { kept.clear(); }

function keyOf(userId: string, i: DecideInput): string {
  const f = i.field === undefined ? "?" : i.field === null ? (i.boxUnsure ? "-?" : "-") : i.field.selection?.trim() ? `s:${i.field.selection.length}:${i.field.selection.slice(0, 80)}` : "f";
  return createHash("sha256").update(JSON.stringify([
    userId, i.words.trim().toLowerCase(), i.app ?? "", i.title ?? "", f, !!i.notesOn, (i.last ?? []).slice(-3), (i.bots ?? []).map((b) => b.slug), i.context?.text ?? "", i.talk ?? "", i.other ?? "",
  ])).digest("base64url");
}

// ---- deciding --------------------------------------------------------------------------------------------------

export interface DecideDeps {
  call?: CallFn;
  gateway?: GatewayDeps;
  signal?: AbortSignal;
  now?: () => number;
  /** The person's daily allowance for the front door, in paise: no model when nothing is left. */
  leftPaise?: number;
  /** Answer within this long, whatever the models do: the caller stops waiting then. */
  byMs?: number;
}

const round = (n: number): number => Math.round(n * 100) / 100;

/** The risk, the permissions and the depth, from the words: the rules' part of every answer. `raised`: the model's own depth. */
function finish(i: DecideInput, base: Omit<AskDecision, "risk" | "needs" | "missing" | "chat" | "depth"> & { chat?: boolean }, raised?: Depth | null): AskDecision {
  const risk = riskOf(i.words, base.do);
  const needs = needsOf(base);
  return { ...base, chat: base.chat === true, depth: deeper(depthOf(i.words).depth, raised), risk, needs, missing: missingOf(needs, i.grants) };
}

/** Typed, as dictation always was: the one thing that can always be taken back with the app's own undo. */
const typed = (i: DecideInput, by: AskDecision["by"], reasons: string[], sure = 1, paise = 0): AskDecision =>
  finish(i, { do: "write", goal: i.words.trim(), screen: false, web: false, sure, by, reasons, paise });

export function decideAsk(i: DecideInput, userId: string, d: DecideDeps = {}): Promise<AskDecision> {
  return inRequestSpend(() => decideOnce(i, userId, d));
}

/** The one call, and with a deadline the end of it: the model still working then is stopped, and the answer is "late". */
async function askJsonBy(ctx: ModelCtx, user: string, byMs?: number): Promise<Asked<AskDecideReply> | { ok: false; reason: "late" }> {
  const ask = (c: ModelCtx, timeoutMs: number) => askJson(c, { tier: TIER, purpose: "ask.decide", role: "ask_decide", user, schema: AskDecideReply, maxTokens: 160, timeoutMs });
  if (byMs === undefined) return ask(ctx, TIMEOUT_MS);
  const stop = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<{ ok: false; reason: "late" }>((resolve) => { timer = setTimeout(() => { resolve({ ok: false, reason: "late" }); stop.abort(); }, Math.max(1, byMs)); });
  try {
    return await Promise.race([ask({ ...ctx, signal: ctx.signal ? AbortSignal.any([ctx.signal, stop.signal]) : stop.signal }, FIRST_TRY_MS), late]);
  } finally {
    clearTimeout(timer);
  }
}

async function decideOnce(i: DecideInput, userId: string, d: DecideDeps): Promise<AskDecision> {
  const words = String(i.words ?? "").trim();
  if (!words) return typed(i, "rules", ["empty"]);
  // 1. Safety: these words never leave this server for a model.
  if (i.ours) return typed(i, "rules", ["ours"]);
  if (i.field && i.field.private) return typed(i, "rules", ["private_field"]);

  // 7. The same words in the same place, just now.
  const now = (d.now ?? Date.now)();
  const key = keyOf(userId, i);
  const hit = kept.get(key);
  if (hit && now - hit.at < CACHE_MS) return { ...hit.d, by: "cache", paise: 0, reasons: [...hit.d.reasons, "cache"] };

  const fallback = (why: string, paise = 0): AskDecision =>
    i.field !== null
      ? typed(i, "fallback", [why, "text_box"], 0.4, paise)
      : finish(i, { do: "answer", goal: words, screen: false, web: false, sure: 0.4, by: "fallback", reasons: [why, "no_text_box"], paise });

  if (d.leftPaise !== undefined && d.leftPaise <= 0) return fallback("no_allowance");

  // 2. One call, on the cheap tier: it decides as well as the tiny tier did, three times sooner (docs/ask-decide.md).
  const user = decideUser({ ...i, words });
  const ctx: ModelCtx = { ...(d.call ? { call: d.call } : {}), ...(d.gateway ? { gateway: d.gateway } : {}), userId, budget: { maxPaise: CAP_PAISE }, ...(d.signal ? { signal: d.signal } : {}) };
  const told = await askJsonBy(ctx, user, d.byMs);
  const paise = told.ok ? told.paise : 0;
  const best: AskDecideReply | null = told.ok ? told.value : null;
  const by: AskDecision["by"] = "model";
  const reasons: string[] = [told.ok ? `model:${TIER}` : `${TIER}:${told.reason}`];
  // 4. Never stuck.
  if (!best) return fallback(reasons.join(","), paise);
  const sure = round(best.sure);
  if (sure < UNSURE && i.field) return typed(i, by, [...reasons, "unsure", "text_box"], sure, paise);

  const out = shape(i, words, best, by, reasons, sure, paise, now);
  // A private window's decision is not kept, even for the cache's moment.
  if (!i.privateWindow) {
    kept.set(key, { at: now, d: out });
    if (kept.size > CACHE_MAX) kept.delete(kept.keys().next().value as string);
  }
  return out;
}

/**
 * THEIR OWN DAY, IN SO MANY WORDS (English, Hinglish, Hindi): something is kept in it, changed in it or read from it. Only then is a
 * `task` of the model's taken for their bots; a day word alone is as often another program's, or no day at all ("hide the task bar",
 * "print my schedule", "mark the task done in jira", "find the schedule for IPL"), and stays with Ask.
 */
const GOOGLE = /\bgoogle\b|गूगल/i;
/** The reminder itself is theirs whatever it is about: "remind me to email the bank". */
const REMIND = /\bremind (?:me|us)\b|yaad (?:dila|dilana|rakh)|याद (?:दिला|दिलाना)/i;
/** A name is over here, and not the start of another ("task bar", "calendar app", "reminder email"). */
const OVER = String.raw`(?=\s*(?:$|[,.!?;])|\s+(?:for|on|at|by|to|about|that|and|then|of|from|today|tomorrow|tonight|this|next|please|now|too|also|as|with|saying|in|every|daily|mon|tue|wed|thu|fri|sat|sun)(?:day|sday|nesday|rsday|urday)?\b|\s+\d)`;
const DAY = String.raw`(?:(?:list of )?to-?dos?(?: list)?|to do(?: list)?|tasks?(?: list)?|calendar|schedule|diary|reminders?(?: list)?)`;
/** Kept somewhere else, which only Ask reaches: "set a reminder on my iPhone", "add lunch to my calendar in Outlook". */
const KEEPER = String.raw`(?:in|on|using|via|with|into)\s+(?:my\s+|the\s+)?(?:todoist|notion|trello|asana|ticktick|teams|outlook|slack|jira|excel|word|sheets?|iphone|ipad|android|phone|apple)\b`;
const OWN_DAY = new RegExp([
  // "Set a reminder to pay my phone bill", said to be nobody else's right there or at the very end.
  String.raw`\b(?:set|add|create|make|put|schedule|save|new|cancel|delete|remove|stop)\s+(?:up\s+)?(?:me\s+)?(?:(?:an?|another|one|the|all|my|[\w]+'s)\s+){0,2}(?:(?:new|quick|daily|weekly|monthly)\s+)?reminders?\b(?!\s+(?:e-?mails?|mails?|apps?|sounds?|bar|settings?|notifications?|letters?|text|slides?|banner|column|field|pop-?up|button|feature|component|template|function)\b)(?!\s+${KEEPER})(?!.*\s${KEEPER}\s*[.!]?\s*$)`,
  // "Add buy phone charger to my to-do list", "put a call with the website team on my calendar", "take milk off my to-do list".
  String.raw`\b(?:add|put|note|save|write|jot|block|schedule|book|plan|hold|keep|enter|insert|log|move|shift|push|reschedule|cancel|delete|remove|clear|take|mark|tick|check|cross|make|create|set)\b.*\s(?:to|on|onto|in|into|from|off|down in)\s+(?:my\s+|the\s+(?=calendar|to-?do|to do|reminder))${DAY}${OVER}(?!.*\s${KEEPER})`,
  String.raw`\b(?:add|create|make|new)\s+(?:an?\s+)?(?:new\s+)?to-?do\b(?!\s+(?:list\s+)?(?:apps?|bar|website|site|page|component|program|project|template|tracker|function|widget)\b)(?!.*\s${KEEPER})`,
  String.raw`^add\b.*\sto-?\s?do(?: list)?\s*[.!]?$`,
  String.raw`\b(?:block|find\b.*\sin|free up)\s+(?:off\s+)?my calendar${OVER}(?!.*\s${KEEPER})`,
  // "Clear my tasks", "cancel the dentist reminder", "show my calendar", "what's on my schedule today".
  String.raw`^(?:please |can you |could you )?(?:cancel|delete|remove|clear|snooze|change|update|edit|move|mark|tick|finish|complete|reschedule|show|see|view|check|read|tell|list|give)\s+(?:me\s+)?(?:off\s+|all\s+|all of\s+)?(?:what'?s (?:on|in) )?(?:(?:my|the)\s+(?:[\w'-]+\s+){0,2}?reminders?|the\s+(?:calendar|to-?dos?(?: list)?|to do list)|my\s+(?:[\w'-]+\s+)?${DAY})${OVER}(?!.*\s${KEEPER})(?!.*\b(?:whats ?app|e-?mail|mail)\b)`,
  String.raw`^what(?:'s| is| are) (?:(?:on|in) )?my ${DAY}${OVER}(?!.*\s${KEEPER})`,
  // "Kal 5 baje ka reminder laga do", "calendar me dentist daal do", "mera calendar dikhao".
  String.raw`\breminders?\s+(?:set|add|laga|daal|dal|bana|rakh|save|hata|cancel|delete)\w*(?!\s+(?:e-?mail|mail))(?!.*\s${KEEPER})`,
  String.raw`\b(?:calendar|to-?do(?: list)?|to do(?: list)?|task list|diary)\s+(?:me|mein|main|pe|par|se)\s+.*\b(?:add|daal|dal|laga|likh|rakh|note|save|hata|jod)\w*`,
  String.raw`\b(?:mer[aei]|apn[aei])\s+(?:aaj ka\s+|aaj ke\s+|kal ka\s+|kal ke\s+)?${DAY}\s+(?:dikha|bata|suna|khol|clear|saaf)\w*`,
  String.raw`रिमाइंडर\s+(?:सेट|लगा|डाल|बना|ऐड|जोड़|हटा|कैंसिल|डिलीट)|(?:कैलेंडर|कैलेन्डर|(?:टू-?\s?डू|to-?do)(?: लिस्ट)?|डायरी)\s+(?:में|पर|से)\s+.*(?:जोड़|डाल|लिख|लगा|ऐड|हटा|नोट)|(?:मेर[ाेी]|अपन[ाेी])\s+(?:आज (?:का|के)\s+)?(?:कैलेंडर|कैलेन्डर|शेड्यूल|रिमाइंडर)\s+(?:दिखा|बता)`,
].join("|"), "i");
const ownDay = (words: string): boolean => !GOOGLE.test(words) && (REMIND.test(words) || OWN_DAY.test(words.replace(/[’‘]/g, "'").trim()));

/** Their general chat, by its slug, and the name everyone knows it by (it is listed as Talk). */
const TALK_SLUG = "talk";
const plainName = (s: string): string => s.normalize("NFKC").trim().replace(/^@+/, "").replace(/[\p{P}\s]+$/gu, "").replace(/\s+/g, " ").toLowerCase();
const namesOf = (b: AskBotLite): string[] => [plainName(b.name), ...(b.slug === TALK_SLUG ? ["xobe"] : [])].filter(Boolean);

/** The bot the model named: by its slug, or by the name shown, which is what a person says and a model repeats. */
function botNamed(said: string | null | undefined, bots: readonly AskBotLite[]): AskBotLite | undefined {
  const k = plainName(said ?? "");
  if (!k) return undefined;
  return bots.find((b) => b.slug.toLowerCase() === k) ?? bots.find((b) => namesOf(b).includes(k));
}

/** The bot they spoke to by name, at the front: "ask Xobe …", "Xode, …", "Nudj se kaho …", "Xode को बोलो …". */
function botAddressed(words: string, bots: readonly AskBotLite[]): AskBotLite | undefined {
  const w = words.normalize("NFKC").trim().replace(/^(?:(?:hey|hi|ok|okay|please)[\s,]+)+/iu, "");
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // "Talk" is a word people open with; that bot is spoken to as Xobe.
  return bots.find((b) => namesOf(b).filter((n) => n !== TALK_SLUG).some((n) => new RegExp(
    `^(?:ask|tell)\\s+(?:my\\s+|the\\s+)?${esc(n)}(?![\\p{L}\\p{M}\\p{N}'’])|^${esc(n)}(?:\\s*[,:]|\\s+(?:se|ko|से|को)\\s+(?:puch|pooch|kaho|kah|bol|bata|पूछ|कह|बोल|बता))`, "iu").test(w)));
}

/**
 * Said in one language, are these words of the same? Refused only when it is plain that they are not: another script, English beside words with
 * Hindi in them, or two languages both known. Words too few to tell ("the baggy ones") are no mismatch: a good goal was thrown away for them.
 */
function sameTongue(a: string, b: string): boolean {
  if (detectScript(a) !== detectScript(b)) return false;
  const [x, y] = [langOf(a), langOf(b)];
  if (x === y) return true;
  if ((x === "en" && romanHindiHits(b) > 0) || (y === "en" && romanHindiHits(a) > 0)) return false;
  return x === "und-Latn" || y === "und-Latn";
}

/** The model's answer, held to what can be done here. */
function shape(i: DecideInput, words: string, r: AskDecideReply, by: AskDecision["by"], reasons: string[], sure: number, paise: number, now: number): AskDecision {
  // THEIR OWN WORDS are the goal, except for a follow-up the model had to make whole ("send it to Dev too"): a
  // small model asked for "the request made whole" also translated it (English in, Hindi out), and the goal is
  // what Ask is handed as the request. Even made whole, a goal in another language than what was said is not used (pipeline/lang.ts:
  // Hinglish and English share a script, and a goal turned into Hinglish is not theirs).
  const made = oneLine(r.goal ?? "", 600);
  const before = (i.last ?? []).length > 0 || (i.context?.turns ?? 0) > 0 || !!i.talk;
  const goal = before && made && sameTongue(made, words) ? made : words;
  // chat is answered: this route's `do` keeps its seven kinds, and `chat` says it was small talk.
  const chat = r.do === "chat";
  let kind: AskDo = r.do === "chat" ? "answer" : r.do;
  let bot: AskDecision["bot"];
  // SPOKEN TO BY NAME, IT IS THAT BOT'S. A model may still call "ask Xode why the build fails" an answer, or "tell Nudj I'm free on
  // Friday" a message to somebody. Words for the box in front stay typed, and one with an app to go through is to a person of that name.
  const spoken = botAddressed(words, i.bots ?? []);
  const toSpoken = !!spoken && (r.do === "answer" || r.do === "chat" || r.do === "task" || r.do === "bot" || (r.do === "send" && !r.via && (!r.to || botNamed(r.to, [spoken]) === spoken)));
  if (toSpoken && kind !== "bot") { kind = "bot"; reasons.push("bot_spoken_to"); }
  // Their own day, in so many words, and neither Google nor another program named for it: their bots keep X0 Bot's calendar and to-dos.
  if (kind === "task" && ownDay(words)) { kind = "bot"; reasons.push("own_day"); }
  // A request to act the model read as talk (acts.ts, risk.ts): a send said in so many words is a send; money or a delete is a task,
  // which Ask asks about before it happens. Never a question. What it read as an ANSWER is overruled only by the plain order to tell
  // somebody ("message Riya …"): "tell me what this email says" was a trusted send, and nothing was answered.
  if (kind === "answer" && !asked(words) && (chat ? sendSaid(words) : messageTo(words))) { kind = "send"; reasons.push("send_said"); }
  else if (kind === "answer" && chat && !asked(words) && (moneySaid(words) || deleteSaid(words))) { kind = "task"; reasons.push("act_said"); }
  // A routine the routines' own reader finds no "every …" in would be refused when saved: a one-off reminder, for their bots.
  if (kind === "routine" && !readRoutine(words, now, i.tz ?? 0)) { kind = "bot"; reasons.push("routine_once"); }
  if (kind === "bot") {
    const b = (toSpoken ? spoken : undefined) ?? botNamed(r.bot, i.bots ?? []);
    if (b) bot = { slug: b.slug, name: b.name };
    // A name that is not theirs is a guess: answered. None named: the computer asks which of their bots takes it.
    else if (r.bot && r.do === "bot") { kind = "answer"; reasons.push("bot_unknown"); }
  }
  // Nothing in front to write into, known for sure: a "write" is something to say back.
  if (kind === "write" && i.field === null && !i.boxUnsure) { kind = "answer"; reasons.push("write_no_box"); }
  const notes = kind === "notes" ? (r.notes ?? (i.notesOn ? "stop" : "start")) : undefined;
  return finish(i, {
    do: kind, goal,
    ...(kind === "send" && r.to ? { to: oneLine(r.to, 80) } : {}),
    ...(kind === "send" && r.via ? { via: oneLine(r.via, 40) } : {}),
    ...(bot ? { bot } : {}),
    ...(notes ? { notes } : {}),
    screen: kind === "answer" || kind === "task" ? !!r.screen && !chat : false,
    web: kind === "answer" || kind === "task" || kind === "routine" ? !!r.web : false,
    chat: chat && kind === "answer",
    sure, by, reasons, paise,
  }, kind === "answer" ? r.depth : null);
}
