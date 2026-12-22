/**
 * "ASK ANY BOT": THE FRONT DOOR PICKS THE BEST OF A PERSON'S BOTS FOR A MESSAGE, BY PURPOSE AND SKILLS. RULES FIRST, THE TINY TIER WHEN UNSURE.
 *
 *   pickBot(deps, userId, message, bots, ctx) -> { bot | null, by, confidence, reasons }
 *
 * `bot: null` is "none of them": the message goes down the front door's own roads as it always has (docs/front-door.md), which is also where the
 * Xode's flows are. So picking Xode and picking nobody are the same road; the difference is only that the person is shown "Xode".
 *
 *   1. @name           the message opens with a bot's slug: that bot, for nothing, and the @name is taken off the words
 *   2. the rules       each bot is scored from what is known for free, the same words always giving the same answer:
 *                        - its purpose and name against the message (words stemmed, Hinglish and Hindi read through a small table of what people say)
 *                        - what a built-in is for (Keylessbord writes and rewrites, Plan plans, Travel travels, Chamen reads a sky) in English, Hinglish and Hindi
 *                        - the front door's own reading of the message (a question about code in a project is Xode's)
 *                        - the apps the message names or the job it describes, against the connected apps a bot was given (connectors/intent.ts)
 *                        - what the bot can do: an attached file wants Files, a chart wants Artifacts, "the latest" wants Web or Research
 *                      Sure when the best bot has 6 points and leads the next by 3; nothing scored two points: no bot, no model asked
 *   3. the small model in between: role bot_pick on the tiny tier, at most PICK_CAP_PAISE (worst case), shown each bot's slug, purpose and skills. A model that is
 *                      down or over budget costs nothing but the rules' own answer
 *
 * IN TALK (`understand`, Xobe: the one door) the model reads every message, whatever the rules say; the rules answer only when it
 * cannot be asked, and then only when they are sure. It reasons before it assigns (`think`, on the cheap tier) and says when the
 * answer itself needs careful thought (`deep`): Xobe then answers on the strong tier (front/decide.ts). The desktop's one key asks
 * the same router (POST /v1/shell/route).
 *
 * IN TALK'S CHAT THAT CALL IS XOBE'S MIND (`understand.mind`, bots/mind.ts, role talk_mind): the same read on the same tier, and
 * it also talks. What is only talk it answers itself (`Picked.mind.say`, with no work: nobody else is asked); every separate
 * thing the message wants is a piece of work with its bot (`Picked.mind.work`), the first of them the pick above. When it cannot
 * be asked the rules answer as for the picker, and the same model is not asked a second time.
 *
 * Nothing about the message is kept: `reasons` are short ids.
 */
import { JOB_APPS, readIntent } from "../connectors/intent.js";
import { askJson, forModel, oneLine, type CallFn, type ModelCtx } from "../code/work/model.js";
import type { GatewayDeps } from "../code/brain/gateway.js";
import { inRequestSpend } from "../code/brain/spend.js";
import { readByRules } from "../front/rules.js";
import type { FrontCtx } from "../front/types.js";
import { z } from "zod";
import { CODE_SLUG } from "./builtin.js";
import { dubOn, subsOn } from "../cinema/switches.js";
import { MIND_MAX_TOKENS, TalkMindReply, mindUser, readMind, type Mind, type MindWork } from "./mind.js";
import { charsOf } from "../code/brain/money.js";
import { affords, planCapPaise, planEffort, plansDeep, planTier, PLAN_MAX_TOKENS, QUICK_TIER } from "../code/brain/thinking.js";
import { compose } from "../principles/index.js";
import { neutral } from "./prompt.js";
import { SKILL_NAMES, type BotDef } from "./types.js";

/** What the picker role answers with (the contract of bot_pick names these fields). */
export const BotPickReply = z.object({
  /** Its reasoning, written before it picks (Xobe thinks, then assigns): never shown, never kept. */
  think: z.string().max(800).optional(),
  bot: z.string().max(60).nullable(),
  confidence: z.number().min(0).max(1),
  /** Answering it well needs careful thought (maths, a plan, a hard why, a choice with trade-offs): Xobe answers it on the strong tier. */
  deep: z.boolean().optional(),
}).strict();
export type BotPickReply = z.infer<typeof BotPickReply>;

export const SURE_POINTS = 6;
const SURE_LEAD = 3;
/**
 * What one pick may cost AT MOST, as the gateway reckons it before the call: all of the prompt, and all of maxTokens written,
 * at the dearest rung's price. That reckoning is several times the real cost (a pick is a few paise), and at 30 it refused the
 * call outright for a long message from someone with a few bots of their own: the model was never asked, and the rules or the
 * normal answer took a message a bot should have had. 80 holds PICK_MOST bots, an 800-character message and PICK_MAX_TOKENS.
 */
export const PICK_CAP_PAISE = 80;
/**
 * The same for Xobe's mind (bots/mind.ts), which reads the talk so far beside the bots and writes its own words beside the pick:
 * the biggest it is shown and MIND_MAX_TOKENS written, at the cheap tier's worst case (tests/talk-mind.test.ts holds it).
 */
export const MIND_CAP_PAISE = 140;
/** How long a read on the tier that thinks is waited on before the quick tier reads instead: a chat is not held for two minutes. */
export const DEEP_READ_MS = 45_000;

/**
 * SMALL TALK, BY THE FREE RULES: a short message the front door's own rules are sure is chat (a greeting, a thank-you, a laugh),
 * with nothing attached. It is read on the quick tier, because there is nothing to plan and nobody saying hello should wait for
 * a model to think (code/brain/thinking.ts). Anything the rules are not sure of is not small talk.
 */
export function plainTalk(message: string, ctx: Pick<FrontCtx, "projectId" | "attachments" | "recent" | "mode">): boolean {
  const text = message.trim();
  if (!text || ctx.attachments.length || text.split(/\s+/).length > 12) return false;
  try { const r = readByRules(text, ctx); return r.intent === "chat" && r.confidence >= 0.7; } catch { return false; }
}
const STOP = new Set([
  "the", "and", "for", "with", "that", "this", "from", "into", "your", "you", "are", "was", "can", "will", "all", "any", "not", "but", "its", "has", "have", "who", "what", "when", "where", "how", "why",
  "bot", "bots", "tailzu", "please", "help", "make", "get", "give", "tell", "show", "want", "need", "like", "just", "about", "some", "more", "my", "me", "mera", "meri", "mere", "ka", "ki", "ke", "ko", "se", "me",
  "hai", "hain", "kya", "karo", "kar", "do", "de", "aur", "ya", "mujhe", "ek", "yeh", "woh", "bhi", "toh", "to", "ho", "hi",
  // The verbs and nouns every bot's purpose is written with: they say nothing about which bot it is.
  "answer", "answers", "question", "questions", "ask", "read", "reads", "reading", "change", "changes", "turn", "turns", "goal", "short", "own", "them", "put", "puts", "list", "ideas", "idea",
  "suggest", "suggests", "thing", "things", "way", "what", "batao", "banao", "dekho", "nikalo", "karna", "chahiye", "kal", "aaj",
]);

/** What people say, mapped onto the words a bot's purpose uses: so "kal ka gym plan" finds the bot that plans workouts. */
const SAYS: Readonly<Record<string, readonly string[]>> = {
  gym: ["workout", "exercise", "fitness"], kasrat: ["workout", "exercise"], vyayam: ["workout", "exercise"], exercise: ["workout", "fitness"], fitness: ["workout", "exercise"], run: ["workout"], yoga: ["workout", "fitness"],
  diet: ["food", "meal", "nutrition"], khana: ["food", "meal", "recipe"], recipe: ["food", "meal", "cook"], ruchi: ["food"], cook: ["food", "recipe"], meal: ["food", "recipe"],
  paisa: ["money", "budget", "expense"], paise: ["money", "budget", "expense"], kharcha: ["expense", "money", "budget"], hisaab: ["expense", "money", "account"], budget: ["money", "expense"], expense: ["money", "budget"], invoice: ["bill", "payment", "money"], bill: ["invoice", "payment"],
  padhai: ["study", "learn", "exam"], pariksha: ["exam", "study"], exam: ["study", "learn"], homework: ["study", "school"], study: ["learn", "exam"], learn: ["study"],
  naukri: ["job", "career", "work"], job: ["career", "work", "interview"], interview: ["job", "career"], resume: ["job", "career"],
  meeting: ["calendar", "schedule", "event"], appointment: ["calendar", "schedule"], calendar: ["schedule", "event", "meeting"], schedule: ["calendar", "plan"], reminder: ["task", "todo"], todo: ["task", "reminder"], task: ["todo", "reminder"],
  mail: ["email"], email: ["mail", "message"], message: ["email", "reply"], sandesh: ["message"],
  yatra: ["travel", "trip"], safar: ["travel", "trip"], ghoomna: ["travel", "trip"], ghumna: ["travel", "trip"], trip: ["travel"], travel: ["trip"], flight: ["travel", "trip"], hotel: ["travel", "stay"], tour: ["travel", "trip"],
  ghar: ["home", "house"], home: ["house"], bachcha: ["kid", "child", "parent"], kids: ["child", "parent"], baby: ["child", "parent"],
  dukaan: ["shop", "store", "business"], shop: ["store", "business"], business: ["shop", "store", "sales"], sales: ["business", "customer"], customer: ["sales", "support"],
  dinner: ["meal", "food"], lunch: ["meal", "food"], breakfast: ["meal", "food"], snack: ["meal", "food"], news: ["latest", "current"], khabar: ["news", "latest"], stock: ["market", "money"], share: ["market", "stock"],
};

const stem = (w: string): string => (w.length > 4 && w.endsWith("ing") ? w.slice(0, -3) : w.length > 3 && w.endsWith("es") ? w.slice(0, -2) : w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w);

/**
 * The words of a text, lower-case, no stop words, STEMMED, and nothing added: `wordsOf` without its "what people say"
 * expansion (docs: perms §4.2).
 *
 * The health row needs the plain words, not the neighbourhood of meanings the front door wants: "money" must not pull in
 * "budget" when the question is only whether this is a fitness bot.
 */
export function stemsOf(text: string): Set<string> {
  const out = new Set<string>();
  for (const raw of text.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) {
    if (raw.length < 3 || STOP.has(raw)) continue;
    out.add(stem(raw));
  }
  return out;
}

/**
 * THE WORDS THAT MAKE A BOT A FITNESS BOT (docs: perms §4.2). Both sides go through the same stemmer, so a word and its stem
 * always meet: "runs" and "run", "walking" and "walk".
 *
 * This is a WORD test, not a substring one. The old `/gym|fit|workout|run/` in palette.ts matches "profit", "outfit",
 * "benefit" and "brunch", and the health row is the one place where a wrong match means a health permission offered to someone
 * who never asked for it. "Run my week" still matches, which is harmless: the row is opt-in and says exactly what it does.
 */
const FITNESS: ReadonlySet<string> = new Set([
  "gym", "workout", "workouts", "exercise", "exercises", "fitness", "run", "runs", "running", "jog", "jogging",
  "yoga", "walk", "walks", "walking", "steps", "cardio", "kasrat", "vyayam",
].map(stem));

/** Does this bot's name or purpose say it is about fitness? */
export function isFitnessBot(name: string, purpose: string): boolean {
  for (const w of stemsOf(`${name} ${purpose}`)) if (FITNESS.has(w)) return true;
  return false;
}

/** The words of a text, lower-case, no stop words, stemmed, and what people say for them added. */
export function wordsOf(text: string): Set<string> {
  const out = new Set<string>();
  for (const raw of text.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) {
    if (raw.length < 3 || STOP.has(raw)) continue;
    const w = stem(raw);
    out.add(w);
    for (const x of SAYS[raw] ?? SAYS[w] ?? []) out.add(stem(x));
  }
  return out;
}

// ------------------------------------------------------------------ what a built-in is for

const hindi = (words: string[]): RegExp => new RegExp(`(?<![\\p{L}\\p{M}])(?:${words.join("|")})`, "u");

const KEYBOT = /\b(?:rewrite|re-?word|rephrase|paraphrase|proof-?read|polish|translate|reply\s+(?:to|with)|draft\s+(?:a|an|the|my)\s+(?:reply|message|email|text|post|caption|dm|note)|write\s+(?:a|an|the|my)\s+(?:reply|message|email|text|caption|post|bio|dm|note|apology|thank\s*you)|make\s+(?:it|this)\s+(?:shorter|longer|polite|formal|casual|friendly)|more\s+(?:polite|formal|casual|friendly)|in\s+my\s+(?:own\s+)?(?:voice|words|style))\b|\b(?:likh\s+do|likho|reply\s+karo|jawab\s+likh|message\s+likh|email\s+likh|sundar\s+bana|theek\s+kar\s+do|shuddh\s+kar)\b/i;
const KEYBOT_HI = hindi(["(?:लिख\\s*दो|जवाब\\s*लिख|संदेश\\s*लिख|ईमेल\\s*लिख|ठीक\\s*कर\\s*दो)"]);
const PLAN = /\b(?:plan|schedule|timeline|roadmap|checklist|agenda|deadline|milestones?|to-?do\s+list|step[-\s]by[-\s]step|organi[sz]e\s+my|time[-\s]?table)\b|\b(?:plan\s+(?:banao|bana\s+do|karo)|steps\s+batao|routine\s+banao|schedule\s+banao|timetable\s+banao)\b/i;
const PLAN_HI = hindi(["(?:योजना|प्लान|कार्यक्रम|शेड्यूल)\\s*(?:बनाओ|बना\\s*दो)"]);
const TRAVEL = /\b(?:trip|travel(?:l?ing)?|flights?|trains?|buses|hotels?|stays?|visa|itinerary|tour|vacation|holiday|airport|passport|sightseeing|backpacking|road\s*trip|how\s+to\s+reach|route\s+to|things\s+to\s+do\s+in)\b|\b(?:yatra|safar|ghoomne|ghumne|ghoomna|ticket\s+book|hotel\s+book|kaise\s+pahunch|kahan\s+ghoom)\b/i;
const TRAVEL_HI = hindi(["(?:यात्रा|सफर|सफ़र|घूमने|छुट्टी|होटल|टिकट)"]);
/** Live lookups Nomaz has tools for (src/everyday): the weather somewhere, and money in another currency. */
const LIVE = /\b(?:weather|forecast|temperature|will\s+it\s+rain|rain(?:ing)?\s+(?:in|at|tomorrow|today)|exchange\s+rate|convert\s+[\d.,]+|currency|in\s+(?:rupees|dollars|euros|pounds|dirhams)|(?:usd|eur|gbp|aed|inr)\s+(?:to|in)\s+(?:usd|eur|gbp|aed|inr)|mausam|barish|kitne\s+rupa(?:ye|ya|y))\b/i;

/** A reading asked for in so many words (Chamen, where its service is set up): never a bare word that is also a name or an amount
 *  ("Rashi", "Dasha", राशि as a sum) or a plain "future", "luck" or "Saturday" (शनिवार). */
const ORACLE = /\b(?:astrolog\w*|horoscopes?|zodiac|(?:star|sun|moon|rising)\s+signs?|ascendant|(?:birth|natal)\s+chart|tarot|numerolog\w*|i\s+ching|retrograde|saturn\s+return|what\s+(?:do|does)\s+(?:the|my)\s+stars?\s+(?:say|hold)|lucky\s+(?:number|colou?r|day|stone|gem)|(?:when|will)\s+(?:will\s+)?i\s+(?:ever\s+)?(?:get\s+married|marry|find\s+love|meet\s+my\s+(?:soulmate|partner))|kunda?li|rashifal|(?:meri|mera|my|apni)\s+rashi|jyotish\w*|nakshatras?|(?:maha|antar)dasha|(?:my|meri|current|running|which)\s+dasha|manglik|mangal\s+dosh|sade\s*sati|muhurat|muhurta|mahurat|guna?\s+milan|shaadi\s+kab|kab\s+hogi\s+(?:meri\s+)?shaadi|bhavishyavani|(?:meri|mera|apni)\s+kismat|kismat\s+(?:kaisi|mein|me))\b/i;
const ORACLE_HI = hindi(["कु(?:ं|ण्)?डली", "राशिफल", "मेरी\\s*राशि", "ज्योतिष", "भविष्यवाणी", "नक्षत्र", "टैरो", "शादी\\s*कब", "कब\\s*होगी\\s*(?:मेरी\\s*)?शादी", "मांगलिक", "साढ़े\\s*साती", "महादशा", "मुहूर्त"]);

/** The business's own mail, asked about in so many words (the mail bot, where its service is set up): never "write an email", which is
 *  Keylessbord's, nor a bare "mail" or "inbox". */
const MAIL = /\b(?:(?:my|our)\s+business(?:'s)?\s+(?:e-?mails?|mails?|inbox)|business\s+(?:e-?mail|mail)\s+(?:inbox|bot)|customer\s+(?:e-?mails?|mails?)\s+(?:waiting|pending|today|this\s+week)|(?:e-?mails?|mails?)\s+(?:waiting\s+for\s+me|that\s+need\s+me|needing\s+me)|mail\s+bot)\b/i;

/** The meeting bot's: joining a call, or what came out of one, in so many words. Never "schedule a meeting with Rahul" or "write a meeting
 *  invite", which are Nudj's and Keylessbord's. */
const MEET = /\b(?:(?:join|attend|sit\s+in\s+on|record)\s+(?:my|our|this|the)\s+(?:\w+\s+)?(?:meeting|call|standup|sync)s?|meeting\s+bot|(?:notes?|summary|summari[sz]e|recap|minutes|decisions?|action\s+items?|to-?dos?)\s+(?:from|of|for)\s+(?:my|our|the|today'?s|yesterday'?s|this\s+morning'?s|last)\s+(?:\w+\s+)?(?:meeting|call|standup|sync)s?|what\s+(?:did|have)\s+(?:we|they)\s+(?:decide|agree)\w*\s+(?:in|at|on)\s+(?:the|my|our|today'?s|yesterday'?s|that|this|last)\s+(?:\w+\s+)?(?:meeting|call|standup|sync))\b/i;

/** The cinema bot's: making a film, a video, an ad, a reel or an animation, or a picture (a poster, a logo, a product shot), in so many words.
 *  Never "send me the video" or "edit my photo caption", which are no ask to make one. */
const CINEMA = /\b(?:(?:make|create|generate|shoot|produce|direct|animate|render)\s+(?:me\s+|us\s+)?(?:a|an|my|our|the|some|\d+)?\s*(?:\w+\s+){0,3}?(?:film|movie|video|video\s+clip|clip|short\s+film|reel|trailer|teaser|ad\s+film|video\s+ad|commercial|music\s+video|animation|cartoon|storyboard|poster|logo|thumbnail|product\s+shot|portrait|illustration|image|picture)s?|(?:video|clip|film|movie|reel|ad|poster|logo|photo|image|picture|tasveer|animation)\s+(?:bana(?:o|do|a\s+do|na\s+hai)|banake\s+do)|(?:text|image|photo)[-\s]to[-\s]video|cinema\s+bot)\b/i;
const CINEMA_HI = hindi(["वीडियो\\s*बना", "(?:फ़|फ)िल्म\\s*बना", "पोस्टर\\s*बना", "तस्वीर\\s*बना", "(?:फ़|फ)ोटो\\s*बना", "विज्ञापन\\s*बना"]);

/** Babbl's: learning a language, or how something is said in one, in so many words. "Translate this" stays Keylessbord's. */
const LANGS = String.raw`(?:spanish|french|german|italian|portuguese|japanese|korean|chinese|mandarin|arabic|russian|hindi|tamil|telugu|kannada|malayalam|marathi|bengali|gujarati|punjabi|urdu|dutch|turkish|greek|thai|vietnamese|indonesian)`;
const LINGO = new RegExp(String.raw`\b(?:(?:teach|learn|practi[cs]e|study|improve)\s+(?:me\s+)?(?:my\s+|some\s+|basic\s+)?${LANGS}|how\s+(?:do\s+(?:i|you)|to)\s+say\b.{0,60}\bin\s+${LANGS}|what\s+(?:does|is)\b.{0,40}\b(?:mean|in)\s+(?:in\s+)?${LANGS}|${LANGS}\s+(?:lesson|class|practice|words?|vocab(?:ulary)?)|language\s+(?:bot|lesson|practice)|${LANGS}\s+(?:sikh(?:na|ao|ni)|seekh(?:na|ao)))\b`, "i");

/** Kutt's dubbing (cinema/dub): a video or a recording of theirs in another language, or its lips re-synced, in so many words.
 *  Never "dubstep" or "translate this text", which stays Keylessbord's. */
const CINEMA_DUB = /\b(?:dub(?:bing|bed)?\s+(?:it|this|that|my|our|the|a|an)\b|dub(?:bing|bed)?\s+(?:\w+\s+){0,3}?(?:in|into|to)\s+[a-z]+|(?:video|reel|clip|film|movie|podcast|recording|audio)\s+(?:\w+\s+){0,2}?(?:in|into)\s+(?:another|other|a\s+different)\s+language|lip[-\s]?sync(?:ed|ing)?|(?:video|audio|reel)\s+(?:ko\s+)?(?:\w+\s+)?(?:me\s+)?dub\s+(?:karo|kar\s+do|kardo))/i;

/** Kutt's subtitles (cinema/subs): subtitles for a video or a recording of theirs, in so many words. "Captions" only when they are put ON
 *  a video ("add captions to my reel"): "write a caption for my post" is a post's text, and stays with whoever writes it. */
const CINEMA_SUBS = /\b(?:(?:add|make|create|generate|get|write|put|burn|need|want)\s+(?:\w+\s+){0,2}?(?:subtitles?|srt)\b|(?:add|put|burn)\s+(?:\w+\s+){0,2}?captions?\s+(?:to|on|in|into)\b|closed\s+captions?|subtitle\s+(?:my|this|the|our|a|an|it)\b|(?:subtitles?|srt(?:\s+file)?)\s+(?:for|to|on)\s+(?:my|this|the|our|a|an|it)\b|(?:subtitles?|captions?)\s+(?:lagao|laga\s+do|daalo|dalo|bana\s+do|banao))/i;

/** Kutt's 3D, while films are off (cinema/films.ts): a thing built in 3D, in so many words. */
const CINEMA_3D = /\b(?:3d\s+(?:model|object|scene|version|render|print|asset)s?|(?:make|turn|build|convert)\s+(?:it|this|that|a|an|the|my)?\s*(?:\w+\s+){0,3}?(?:in|into)\s+3d|in\s+3d\b)/i;

/** Chamen's questions about how a thing will go and when, not named as a reading: the model still decides, so these score low. */
const ORACLE_ASK = /\b(?:will\s+i\s+(?:ever\s+)?(?:get|find|pass|become|be\s+(?:rich|happy|successful)|clear|crack|win)|is\s+(?:this|it|now|today|next\s+\w+)\s+(?:a\s+)?(?:good|right|auspicious|lucky)\s+(?:time|month|day|week|year|moment)\s+to|(?:good|auspicious|lucky)\s+(?:time|day|month)\s+(?:to|for)\s+(?:marry|get\s+married|start|launch|propose|buy\s+a\s+(?:house|home|car)|change\s+(?:jobs?|careers?))|what\s+does\s+my\s+future\s+hold)\b/i;

/** Sribbu's: their own inbox, asked about. "Write an email" and "reply to this mail" stay Keylessbord's. */
const INBOX = /\b(?:check|read|open|show|summari[sz]e|go\s+through|clear)\s+(?:my|our|the)\s+(?:e-?mails?|mails?|inbox)|(?:any|new|unread|important)\s+(?:e-?mails?|mails?)\b|what'?s\s+in\s+my\s+inbox|(?:e-?mails?|mails?)\s+from\s+\w+|(?:koi\s+)?mail\s+aaya/i;

/** Built-ins whose purpose is in everyday words (Chamen's: life, love, work, timing, a chart; the mail bot's: email, replies, voice): those
 *  words are no sign of what it does, and would pull a love letter, a chart of expenses or "write an email to my boss" its way. Each is found by
 *  its name, by its lines in HINTS, or by the model when unsure. */
const NAME_ONLY: ReadonlySet<string> = new Set(["oracle", "mail", "meet"]);
/** Built-ins whose very name is an everyday word (the mail bot's placeholder, "Mail": "reply to this mail" is Keylessbord's; the meeting bot's, "Meetings": "schedule a meeting" is Nudj's). Neither their
 *  name nor their purpose scores: only their lines in HINTS, an @name, or the model when unsure. A real name given, it moves to NAME_ONLY. */
const WORD_NAME: ReadonlySet<string> = new Set(["meet"]);

const HINTS: Readonly<Record<string, ReadonlyArray<{ re: RegExp; points: number; id: string }>>> = {
  keybot: [{ re: KEYBOT, points: 8, id: "keybot:write" }, { re: KEYBOT_HI, points: 8, id: "keybot:write_hi" },
    { re: /\b(?:write|draft)\s+(?:me\s+)?(?:a|an|my|the)\s+(?:cover\s+letter|letter|essay|speech|toast|poem|story|bio|resignation(?:\s+letter)?|leave\s+application|application)\b/i, points: 8, id: "keybot:write_long" }],
  plan: [{ re: PLAN, points: 7, id: "plan:plan" }, { re: PLAN_HI, points: 7, id: "plan:plan_hi" }],
  travel: [{ re: TRAVEL, points: 9, id: "travel:trip" }, { re: TRAVEL_HI, points: 9, id: "travel:trip_hi" }, { re: LIVE, points: 8, id: "travel:live" }],
  oracle: [{ re: ORACLE, points: 9, id: "oracle:reading" }, { re: ORACLE_HI, points: 9, id: "oracle:reading_hi" }, { re: ORACLE_ASK, points: 5, id: "oracle:ask" }],
  // Sribbu is the mail bot and the meeting bot as one: an ask about a meeting is its too. MEET is narrow (notes, decisions or
  // to-dos FROM a meeting, joining one), so it outweighs the calendar words those asks share with Nudj's purpose.
  mail: [{ re: MAIL, points: 8, id: "mail:business_mail" }, { re: MEET, points: 13, id: "mail:meetings" }, { re: INBOX, points: 8, id: "mail:inbox" }],
  lingo: [{ re: LINGO, points: 9, id: "lingo:learn" }],
  meet: [{ re: MEET, points: 8, id: "meet:meetings" }],
  cinema: [{ re: CINEMA, points: 8, id: "cinema:make" }, { re: CINEMA_HI, points: 8, id: "cinema:make_hi" }, { re: CINEMA_3D, points: 9, id: "cinema:3d" },
    { re: CINEMA_DUB, points: 9, id: "cinema:dub" }, { re: CINEMA_SUBS, points: 9, id: "cinema:subs" }],
};

// ------------------------------------------------------------------ the rules

export interface Scored { bot: BotDef; points: number; reasons: string[] }

const NEEDS_FILE = /\b(?:pdf|doc(?:ument)?|spreadsheet|sheet|csv|invoice|resume|report|attached|attachment|screenshot)\b/i;
const NEEDS_VISUAL = /\b(?:chart|graph|diagram|dashboard|infographic|table\s+of|visuali[sz]e|mock-?up|landing\s+page)\b/i;
const NEEDS_FRESH = /\b(?:latest|news|today'?s|current|price\s+of|prices?|compare|versus|vs\.?|review|trending|score|weather|khabar|aaj\s+ka|abhi\s+ka)\b/i;

/** Every bot scored for a message, best first. Free, and the same words always give the same scores. */
/** Tailzu's own calendar and to-dos, as the job ids connectors/intent.ts JOB_APPS names for them; and back (a bot made before still names Google's). */
const OWN_DOES: Readonly<Record<string, string>> = { calendar: "google-calendar", tasks: "google-tasks" };
const OWN_OF: Readonly<Record<string, string>> = { "google-calendar": "calendar", "google-tasks": "tasks" };

export function scoreBots(
  message: string, bots: readonly BotDef[], ctx: Pick<FrontCtx, "projectId" | "attachments" | "recent" | "mode">,
  /** The apps this person has connected. An app that is not connected makes no bot a better fit; absent: all are taken as connected. */
  connected?: ReadonlySet<string>,
): Scored[] {
  const text = message.trim();
  const said = wordsOf(text);
  const front = readByRules(text, ctx);
  let intent: ReturnType<typeof readIntent> | null = null;
  try { intent = readIntent(text); } catch { intent = null; }
  const jobApps = new Set<string>();
  const namedApps = new Set<string>();
  const collect = (i: NonNullable<typeof intent>): void => {
    if (i.job && !i.guarded) for (const id of JOB_APPS[i.job]) jobApps.add(id);
    for (const n of i.named) for (const id of n.ids) namedApps.add(id);
    for (const m of i.more ?? []) collect(m);
  };
  if (intent) collect(intent);

  // How many of the bots each word is in the purpose or name of: a word only one bot has says more than one every bot has.
  const vocabs = bots.map((b) => wordsOf(b.ownerId === null && WORD_NAME.has(b.slug) ? "" : NAME_ONLY.has(b.slug) && b.ownerId === null ? b.name : `${b.name} ${b.purpose}`));
  const df = new Map<string, number>();
  for (const v of vocabs) for (const w of v) df.set(w, (df.get(w) ?? 0) + 1);

  return bots.map((bot, at): Scored => {
    const reasons: string[] = [];
    let points = 0;
    const add = (n: number, id: string): void => { points += n; reasons.push(id); };

    // Xode is the front door's: code words in a project, and the questions and designs the front door sends down Xode's roads.
    if (bot.slug === CODE_SLUG) {
      if (ctx.projectId && ["code_question", "code_task", "design"].includes(front.intent)) add(Math.round(6 + front.confidence * 6), `code:${front.intent}`);
      else if (!ctx.projectId && ["code_question", "code_task"].includes(front.intent) && front.confidence >= 0.7) add(4, "code:no_project");
      if (ctx.projectId && points === 0) add(1, "code:project");
    }

    let hinted = false;
    for (const h of HINTS[bot.slug] ?? []) {
      // A part switched off sends nobody to its bot (cinema/switches.ts).
      if ((h.id === "cinema:dub" && !dubOn()) || (h.id === "cinema:subs" && !subsOn())) continue;
      if (h.re.test(text)) { add(h.points, h.id); hinted = true; }
    }

    // Its purpose and its name against the message. A built-in that its own words already named is not counted twice.
    const vocab = vocabs[at]!;
    const named = wordsOf(bot.name);
    let overlap = 0;
    if (!hinted) {
      for (const w of said) {
        if (!vocab.has(w)) continue;
        const base = named.has(w) ? 4 : 3;
        const n = df.get(w) ?? 1;
        overlap += n === 1 ? base * 1.5 : n === 2 ? base : base * 0.5;
      }
    }
    if (overlap) add(Math.min(12, Math.round(overlap)), "purpose");

    // The apps it was given. Tailzu's own calendar and to-dos ("calendar", "tasks": src/calendar) do the jobs the Google ids name.
    const given = bot.skills.connectors.filter((id) => !connected || connected.has(id) || (!!OWN_OF[id] && connected.has(OWN_OF[id]!)));
    const mine = new Set([...given, ...given.map((id) => OWN_DOES[id]).filter((x): x is string => !!x)]);
    const byName = [...namedApps].filter((id) => mine.has(id));
    const byJob = [...jobApps].filter((id) => mine.has(id));
    if (byName.length) add(8, "app:named");
    else if (byJob.length) add(6, "app:job");

    // What it can do, for what the message needs.
    if (ctx.attachments.length && bot.skills.files) add(3, "skill:files");
    else if (NEEDS_FILE.test(text) && bot.skills.files) add(2, "skill:files_words");
    if (NEEDS_VISUAL.test(text) && bot.skills.artifacts) add(3, "skill:artifacts");
    if (NEEDS_FRESH.test(text) && (bot.skills.research || bot.skills.web) && points > 0) add(2, "skill:fresh");

    // A rule of the owner's own that names it: their own words for what the bot is for.
    if (bot.ownerId !== null) {
      let ruled = 0;
      for (const r of bot.principles) for (const w of wordsOf(r)) if (said.has(w) && !vocab.has(w)) ruled += 1;
      if (ruled) add(Math.min(3, ruled), "rules");
    }
    return { bot, points, reasons };
  }).sort((a, b) => b.points - a.points);
}

export interface Picked {
  bot: BotDef | null;
  by: "name" | "rules" | "model" | "none";
  confidence: number;
  reasons: string[];
  /** The message with an @name taken off its front. */
  message: string;
  paise: number;
  /** Talk: the router judged it needs careful thought to answer well (BotPickReply.deep). */
  deep?: boolean;
  /**
   * TALK, WHERE XOBE'S MIND READ IT (bots/mind.ts): its own words, and every piece of work the message holds. `bot`, `message`
   * and `deep` above are the FIRST piece's (nobody's and the message itself when there is none), so a caller that reads only
   * those routes as it always did. `say` with no work is the whole answer: Xobe answered it itself, and nobody else is asked.
   */
  mind?: { say: string; work: MindWork[] };
}

export interface DoorDeps {
  /** The apps the person has connected, by id (see scoreBots). */
  connected?: ReadonlySet<string>;
  call?: CallFn;
  gateway?: GatewayDeps;
  signal?: AbortSignal;
  /** Instead of SURE_POINTS and SURE_LEAD. */
  sure?: { points: number; lead: number };
  /**
   * TALK: understand, never match. The model reads what every bot does (BRIEF, and a made bot's own brief) and picks for every
   * message; when it cannot be asked, nobody is guessed at and the normal answer takes the message. `reach` is what Talk's own
   * bot can get at (their apps, their sites).
   */
  understand?: {
    reach?: string; make?: boolean;
    /**
     * XOBE'S MIND (bots/mind.ts): the one call talks as well as routes. It is shown the talk so far and the person, answers
     * what is only talk itself, and names each piece of work with its bot. Absent: the picker alone, as the desktop's one key
     * asks it (POST /v1/shell/route), where nothing is answered.
     */
    mind?: {
      earlier?: readonly string[]; about?: readonly string[]; now?: number; tz?: number;
      /** What is left of the person's front-door day, in paise: a read on the tier that thinks is only asked when it fits. */
      leftPaise?: number;
    };
  };
}

/**
 * WHAT EACH BUILT-IN IS FOR, EXACTLY: what it does, what to send it, and what looks like it but is not its. The picker reads
 * these whole, beside each bot's own purpose, so it decides from what the bots are rather than from words in common.
 */
export const BRIEF: Readonly<Record<string, { for: string; not?: string }>> = {
  talk: { for: "their own things in apps they connected or sites they are signed in to: their orders, parcels, bills, ordering food, what is in those accounts", not: "news, sport, facts or small talk (no bot: the normal answer looks those up), or a job another bot here does" },
  code: { for: "code in their own projects: questions about it, bugs, features, changes and pull requests", not: "a general programming question with no project of theirs in it" },
  keybot: { for: "words they will send or post: messages, replies, emails, captions, letters, essays, speeches, bios, rewording, tone, and translating a text", not: "reading their inbox, facts, or learning a language" },
  plan: { for: "their days and goals: plans, schedules, reminders, to-dos, calendar events, what is on today or tomorrow, routines, workout or study plans, following up", not: "trips and travel" },
  travel: { for: "going places: trips, routes, flights, trains, stays, itineraries, places to visit or eat near them, the weather and money in another currency", not: "a day plan with no travel in it" },
  oracle: { for: "astrology and divination, and their own future: love, marriage, career, whether a time is good for something, what the stars or their chart say", not: "a factual, medical, legal or money question" },
  mail: { for: "questions about their own business mailbox and meetings: what came, what is waiting for a reply, what was said, decided or agreed in a meeting", not: "writing, sending or sorting a message, joining a call, or anything to be done in their inbox (those are done on its page; a message they will send is keybot's)" },
  meet: { for: "questions about their video calls: the notes, decisions and to-dos from one", not: "scheduling a meeting, or joining a call now (that is done on its page)" },
  lingo: { for: "learning a language: lessons, practice, how to say something in another language, what a word means in it, their course", not: "translating a text they will send" },
  cinema: { for: "making something to look at: pictures, posters, product shots, portraits, logos, films and videos when films are on, building a thing in 3D", not: "finding a picture or a video that exists" },
};

const MENTION = /^\s*@([a-z0-9]+(?:-[a-z0-9]+)*)\b[\s,:.-]*/i;

/** A built-in's brief, with what the cinema bot does with a video of theirs as switched on (cinema/switches.ts). */
function builtinBrief(slug: string): { for: string; not?: string } | undefined {
  const b = BRIEF[slug];
  if (!b || slug !== "cinema") return b;
  const more = [dubOn() ? "dubbing their video or recording into another language with the lips re-synced" : "", subsOn() ? "subtitling their video or recording in any language" : ""].filter(Boolean);
  return more.length ? { ...b, for: `${b.for}, ${more.join(", ")}` } : b;
}

/** The bots as the picker reads them, then what Talk can reach and the maker's line: the part of its message that changes least. */
export function botsBlock(bots: readonly BotDef[], o: { reach?: string; make?: boolean } = {}): string[] {
  const list = bots.map((b) => {
    const on = SKILL_NAMES.filter((s) => b.skills[s]);
    // A built-in's from code; a made bot's as written when it was made (bots/brief.ts), when it has one.
    const brief = b.ownerId === null ? builtinBrief(b.slug) : b.brief;
    // A bot of their own: its purpose and the first of its owner's rules, which are their words for what it is for.
    const own = b.ownerId !== null && b.principles.length ? ` Its rules: ${neutral(oneLine(b.principles.slice(0, 2).join("; "), 160))}.` : "";
    // Its name beside its slug, so "ask Chamen" finds the oracle. Talk's own is described by its brief alone: its purpose is
    // written for its page and reads like it does everything, which pulled asks another bot is for.
    const name = b.name.trim() && b.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") !== b.slug ? ` (${neutral(oneLine(b.name, 40))})` : "";
    const about = b.ownerId === null && b.slug === "talk" && brief ? `For: ${brief.for}.${brief.not ? ` Not for: ${brief.not}.` : ""}`
      : `${neutral(oneLine(b.purpose, 200))}${brief ? ` For: ${brief.for}.${brief.not ? ` Not for: ${brief.not}.` : ""}` : ""}`;
    return `- ${b.slug}${name}: ${about}${own} Skills: ${[...on, ...(b.skills.connectors.length ? ["connected apps"] : [])].join(", ") || "none"}.`;
  }).join("\n");
  return [
    `Bots:\n<<<\n${list}\n>>>`,
    ...(o.reach ? [`What talk can reach for them:\n<<<\n${neutral(oneLine(o.reach, 600))}\n>>>`] : []),
    ...(o.make ? ["Also: make — making them a NEW bot of their own, only when they ask for a bot to be made or set up (\"make me a bot that…\", \"I want a bot to track…\")."] : []),
  ];
}

export function pickerUser(message: string, bots: readonly BotDef[], o: { recent?: ReadonlyArray<{ said: string; by?: string; answer?: string }>; reach?: string; make?: boolean } = {}): string {
  // Who answered each, and how its answer began (Talk's thread): "a follow-up goes where the last ask went" needs to know where that was.
  const said = (o.recent ?? []).slice(-2).map((t) => `- ${neutral(oneLine(t.said, 200))}${t.by || t.answer ? ` -> ${t.by ?? "no bot"}${t.answer ? `: ${neutral(oneLine(forModel(t.answer), 160))}` : ""}` : ""}`).join("\n");
  return [
    ...botsBlock(bots, o),
    ...(said ? [`What they said just before, and who answered:\n<<<\n${said}\n>>>`] : []),
    `Message:\n<<<\n${neutral(forModel(oneLine(message, 800)))}\n>>>`,
  ].join("\n");
}

/**
 * HOW MANY BOTS THE PICKER IS SHOWN AT ONCE. Every built-in, always; past that the person's own, the one that answered last first
 * (a follow-up goes where the last ask went), then by how well the rules say they fit. It used to be the first sixteen in
 * order: built-ins first, so a person with many bots of their own could never be sent to the newest of them.
 */
export const PICK_MOST = 24;
/**
 * The picker's answer: its reasoning (up to 800 characters) and then the pick. 320 tokens cut a long `think` short — in Hindi
 * or another script a character is more than a quarter of a token — and a cut answer does not parse, so the model's pick was
 * lost and the rules guessed instead.
 */
export const PICK_MAX_TOKENS = 560;

/** The bots the picker is shown for this message (PICK_MOST). */
export function shortlist(
  message: string, bots: readonly BotDef[], ctx: Pick<FrontCtx, "projectId" | "attachments" | "recent" | "mode">, connected?: ReadonlySet<string>,
): BotDef[] {
  if (bots.length <= PICK_MOST) return [...bots];
  const out: BotDef[] = bots.filter((b) => b.ownerId === null);
  const has = (b: BotDef) => out.some((x) => x.id === b.id);
  const last = [...(ctx.recent ?? [])].reverse().find((t) => t.by)?.by;
  const lastBot = last ? bots.find((b) => b.slug === last) : undefined;
  if (lastBot && !has(lastBot)) out.push(lastBot);
  for (const s of scoreBots(message, bots.filter((b) => b.ownerId !== null && !has(b)), ctx, connected)) {
    if (out.length >= PICK_MOST) break;
    out.push(s.bot);
  }
  return out;
}

/**
 * The bot the picker named. Its slug as given; else the same slug written otherwise ("@Plan", "plan."), or the bot's name
 * ("Chamen" for oracle). Nothing it names that is not on the list: an invented slug is nobody's.
 */
export function namedBot(said: string | null | undefined, bots: readonly BotDef[]): BotDef | undefined {
  if (typeof said !== "string") return undefined;
  const exact = bots.find((b) => b.slug === said);
  if (exact) return exact;
  const k = said.normalize("NFKC").trim().replace(/^@+/, "").replace(/[.,;:!?"'`]+$/g, "").trim().toLowerCase();
  if (!k || k === "null" || k === "none") return undefined;
  return bots.find((b) => b.slug.toLowerCase() === k) ?? bots.find((b) => b.name.trim().toLowerCase() === k);
}

export function pickBot(
  d: DoorDeps, userId: string, message: string, bots: readonly BotDef[], ctx: Pick<FrontCtx, "projectId" | "attachments" | "recent" | "mode">,
): Promise<Picked> {
  return inRequestSpend(() => pickBotRequest(d, userId, message, bots, ctx));
}

async function pickBotRequest(
  d: DoorDeps, userId: string, message: string, bots: readonly BotDef[], ctx: Pick<FrontCtx, "projectId" | "attachments" | "recent" | "mode">,
): Promise<Picked> {
  const none = (reasons: string[], text = message): Picked => ({ bot: null, by: "none", confidence: 0, reasons, message: text, paise: 0 });
  if (!bots.length) return none(["no_bots"]);

  const mention = MENTION.exec(message);
  if (mention) {
    // "@oracle" or "@Chamen": its slug or its own one-word name.
    const k = mention[1]!.toLowerCase();
    const bot = bots.find((b) => b.slug === k) ?? bots.find((b) => b.name.trim().toLowerCase() === k);
    if (bot) return { bot, by: "name", confidence: 1, reasons: ["mention"], message: message.slice(mention[0].length).trim() || message, paise: 0 };
  }

  // TALK UNDERSTANDS: the model reads what every bot does and picks, for every message. The rules below answer only when it
  // cannot be asked (down, over budget), so a bot is never chosen because a word matched when it could have been understood.
  if (d.understand) {
    const all = shortlist(message, bots, ctx, d.connected);
    // XOBE'S MIND (bots/mind.ts): the same one call, and it talks as well. What is only talk it answers itself, and nobody else
    // is asked; each piece of work it names with its bot. When it cannot be asked, the rules below decide, as for the picker.
    let down: "" | "budget" | "down" | "aborted" = "";
    if (d.understand.mind) {
      const m = d.understand.mind;
      const lastBy = [...(ctx.recent ?? [])].reverse().find((t) => t.by)?.by;
      const user = mindUser({
        bots: botsBlock(all, { ...(d.understand.reach ? { reach: d.understand.reach } : {}), ...(d.understand.make ? { make: true } : {}) }),
        recent: ctx.recent ?? [], ...(m.earlier?.length ? { earlier: m.earlier } : {}), ...(m.about?.length ? { about: m.about } : {}),
        ...(m.now !== undefined ? { now: m.now } : {}), ...(m.tz !== undefined ? { tz: m.tz } : {}),
        ...(ctx.attachments.length ? { files: ctx.attachments.length } : {}),
        message,
      });
      // WHO READS IT (code/brain/thinking.ts). Work is understood and planned by the tier that thinks; small talk the free rules
      // are sure of is read on the quick tier, and so is anything when the plan tier cannot be asked (down, or the person's day
      // cannot hold it). A quick read of "small talk" that turns out to hold work is read again by the tier that thinks, so no
      // work goes on without a plan; if that read fails, the quick one stands.
      const deepCap = planCapPaise({ chars: charsOf(compose("talk_mind", [{ role: "user" as const, content: user }])), maxTokens: PLAN_MAX_TOKENS, floor: MIND_CAP_PAISE });
      const canDeep = plansDeep() && affords(m.leftPaise, deepCap);
      const plain = plainTalk(message, ctx);
      const reads: Array<"deep" | "quick"> = !canDeep ? ["quick"] : plain ? ["quick", "deep"] : ["deep", "quick"];
      let got: { mind: Mind; by: "deep" | "quick" } | null = null;
      let paise = 0;
      for (const kind of reads) {
        const deep = kind === "deep";
        const r = await askJson({ ...(d.call ? { call: d.call } : {}), ...(d.gateway ? { gateway: d.gateway } : {}), userId, budget: { maxPaise: deep ? deepCap : MIND_CAP_PAISE }, ...(d.signal ? { signal: d.signal } : {}) }, {
          tier: deep ? planTier() : QUICK_TIER, purpose: "bot.pick", role: "talk_mind", user, schema: TalkMindReply,
          maxTokens: deep ? PLAN_MAX_TOKENS : MIND_MAX_TOKENS,
          // A read that thinks says how hard, by what the words ask for, and is not waited on for the tier's whole two minutes.
          ...(deep ? { reasoning: planEffort(message), timeoutMs: DEEP_READ_MS } : {}),
        });
        if (!r.ok) { down = r.reason; if (r.reason === "aborted") break; continue; }
        paise += r.paise;
        const mind = readMind(r.value, message, { named: (said) => namedBot(said, all), ...(lastBy ? { lastBy } : {}), ...(d.understand.make ? { make: true } : {}), ...(ctx.attachments.length ? { files: true } : {}) });
        const first = !got;
        got = { mind, by: kind };
        // Only talk, or already read by the tier that thinks, or nobody left to ask: this is the reading.
        if (deep || !mind.work.length || !(first && reads.includes("deep"))) break;
      }
      if (got) {
        const { mind } = got;
        const first = mind.work[0];
        const deep = first?.deep ? { deep: true } : {};
        const why = [...(first?.deep ? ["model:deep"] : []), ...(mind.work.length > 1 ? [`mind:work:${mind.work.length}`] : []), ...(mind.say ? ["mind:said"] : []), `mind:read:${got.by}`];
        const base = { message: first?.ask ?? message, paise, mind: { say: mind.say, work: mind.work } };
        if (first?.make) return { ...none(["model:make"]), ...base };
        if (first?.bot) return { bot: first.bot, by: "model", confidence: mind.confidence, reasons: ["model:understood", ...why], ...base, ...deep };
        // Nobody's: the front door's normal answer, or, with no work at all, Xobe's own words and nothing else.
        return { ...none([first ? "model:none" : "mind:talk", ...why]), confidence: first ? 0 : mind.confidence, ...base, ...deep };
      }
    }
    const model: ModelCtx = { ...(d.call ? { call: d.call } : {}), ...(d.gateway ? { gateway: d.gateway } : {}), userId, budget: { maxPaise: PICK_CAP_PAISE }, ...(d.signal ? { signal: d.signal } : {}) };
    // Xobe's own reasoning: the cheap tier (as fast as the tiny one, and a better reader), which writes why before it picks.
    // Not asked when the mind just could not be: the same model, down or over budget, is not asked twice for one message.
    const r: Awaited<ReturnType<typeof askJson<BotPickReply>>> = down ? { ok: false, reason: down } : await askJson(model, {
      tier: "cheap", purpose: "bot.pick", role: "bot_pick",
      user: pickerUser(message, all, { recent: ctx.recent, ...(d.understand.reach ? { reach: d.understand.reach } : {}), ...(d.understand.make ? { make: true } : {}) }),
      schema: BotPickReply, maxTokens: PICK_MAX_TOKENS,
    });
    if (r.ok) {
      const deep = r.value.deep === true ? { deep: true } : {};
      const why = r.value.deep === true ? ["model:deep"] : [];
      // A new bot to be made (Talk): nobody answers it; the door makes it (routes/ask/front.ts).
      if (d.understand.make && r.value.bot === "make" && r.value.confidence >= 0.5) return { ...none(["model:make"]), paise: r.paise };
      const chosen = namedBot(r.value.bot, all);
      // A follow-up to the bot that answered last needs less certainty (0.3): staying in the conversation is the safe guess,
      // and dropping it to nobody lost what "and for tomorrow?" was about. Any other bot still needs 0.5.
      const lastBy = [...(ctx.recent ?? [])].reverse().find((t) => t.by)?.by;
      const enough = chosen && chosen.slug === lastBy ? 0.3 : 0.5;
      if (chosen && r.value.confidence >= enough) return { bot: chosen, by: "model", confidence: Math.round(r.value.confidence * 100) / 100, reasons: ["model:understood", ...why], message, paise: r.paise, ...deep };
      return { ...none(["model:none", ...why]), paise: r.paise, ...deep };
    }
    // The model could not be asked (down, over budget): the rules decide, but only when they are SURE (SURE_POINTS and a clear
    // lead), so Xobe still routes a plain "find flights to delhi" to the bot whose job it is. Anything less sure is nobody's,
    // and the normal answer takes it, as it takes anything no bot is for. The rules cost nothing.
    const [best, second] = scoreBots(message, all, ctx, d.connected);
    const sure = d.sure ?? { points: SURE_POINTS, lead: SURE_LEAD };
    const lead = best ? best.points - (second?.points ?? 0) : 0;
    if (best && best.points >= sure.points && lead >= sure.lead) {
      return { bot: best.bot, by: "rules", confidence: 0.6, reasons: [...best.reasons, `model:down:${r.reason}`], message, paise: 0 };
    }
    return none([`model:down:${r.reason}`]);
  }

  const scored = scoreBots(message, bots, ctx, d.connected);
  const [best, second] = scored;
  const sure = d.sure ?? { points: SURE_POINTS, lead: SURE_LEAD };
  if (!best || best.points < 2) return none(["rules:nothing"]);
  const lead = best.points - (second?.points ?? 0);
  if (best.points >= sure.points && lead >= sure.lead) {
    return { bot: best.bot, by: "rules", confidence: Math.round((0.8 + Math.min(0.15, lead / 40)) * 100) / 100, reasons: best.reasons, message, paise: 0 };
  }

  // Not sure: the small model, once, between the bots that scored.
  const contenders = scored.filter((s) => s.points >= 1).slice(0, 6).map((s) => s.bot);
  const model: ModelCtx = { ...(d.call ? { call: d.call } : {}), ...(d.gateway ? { gateway: d.gateway } : {}), userId, budget: { maxPaise: PICK_CAP_PAISE }, ...(d.signal ? { signal: d.signal } : {}) };
  const r = await askJson(model, { tier: "tiny", purpose: "bot.pick", role: "bot_pick", user: pickerUser(message, contenders), schema: BotPickReply, maxTokens: PICK_MAX_TOKENS });
  if (r.ok) {
    const chosen = namedBot(r.value.bot, contenders) ?? namedBot(r.value.bot, bots);
    if (chosen && r.value.confidence >= 0.5) return { bot: chosen, by: "model", confidence: Math.round(r.value.confidence * 100) / 100, reasons: [...best.reasons, "model:tiny"], message, paise: r.paise };
    return { ...none(["model:none"]), paise: r.paise };
  }
  // The model could not be asked: the rules' own best, when it clearly led; else nobody.
  if (best.points >= sure.points - 2 && lead >= 2) return { bot: best.bot, by: "rules", confidence: 0.6, reasons: [...best.reasons, `model:skipped:${r.reason}`], message, paise: 0 };
  return none([`model:skipped:${r.reason}`]);
}
