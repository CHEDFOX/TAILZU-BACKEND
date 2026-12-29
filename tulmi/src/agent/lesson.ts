/**
 * "EXPLAIN THE PYTHAGOREAN THEOREM": TAUGHT ON A BOARD.
 *
 * Asked to explain an idea (not something on their screen), Ask dims the screen, puts up a board, and teaches it the way
 * a good teacher at a whiteboard does: a drawing built up a step at a time, each step said as it is drawn. The device
 * draws it (desktop guide/board.js, through the `ui` event's "board" act); this writes it.
 *
 * A strong model works the lesson out (it is asked to think first: AGENT_LESSON_EFFORT) and writes it as lines, which
 * are read as they stream, so the first step is on the board and being said while the rest is still being written:
 *
 *   TITLE The Pythagorean theorem
 *   DRAW PATH (300,650) (300,350) (700,650) CLOSED          a step's drawing, the planner's own DRAW grammar (lines.ts),
 *   DRAW LABEL (245,500) "a = 3"                             in board units: 0 to 1000 across and down a square
 *   DRAW LABEL BIG (500,170) "a² + b² = c²"                  BIG: the line that matters, written large
 *   SAY In a right triangle, the two short sides are a and b.   then what is said about it
 *   CLEAR                                                     a fresh board for the next idea
 *
 * Each step's drawing is sent with `after`: when, from the board's opening, its sentence should start being said (an
 * estimate of the sentences before it, at a speaking pace), so the pen draws as the voice gets there rather than all at
 * once. Only to a device that said it has a board (capability "UiBoard").
 */
import { withNow } from "../clock/now.js";
import type { AgentDraw, AgentSpot, AgentStepRequest } from "../../../shared/types/api.js";
import type { EventSink } from "./protocol.js";
import { parseDraw, plainMaths } from "./lines.js";
import { PLACE_APPS, namesAnApp } from "./grammar.js";
import { ASK_PERSONALITY } from "./prompt.js";
import { stableBlock } from "../principles/roles.js";
import { VOICE_NOTE } from "./voiceTags.js";

/** Asked for on a board or drawn: a lesson whatever the verb, and of whatever can be taught ("teach me excel on a board"). */
const ON_A_BOARD = /\s*,?\s*\b(?:on (?:a|the|your) (?:board|whiteboard)|with (?:a |an |some )?(?:drawings?|diagrams?|sketch(?:es)?)|by drawing(?: it)?|(?:and )?draw it(?: out)?|(?:board|whiteboard) (?:pe|par|pr))\b/g;
/** Who it is for and how it should be put: no part of the idea. */
const MANNER = /\s+(?:(?:to|for) (?:me|us|(?:a|my|an) (?:[\w-]+ ){0,3}(?:old|kid|child|son|daughter|class|students?|beginners?|mom|mother|dad|father|brother|sister|friend))|like i'?m (?:five|5|a (?:child|kid|beginner))|simply|quickly|briefly|in detail|step by step|in (?:simple|easy|plain) (?:words|terms|language|english)|in (?:hindi|hinglish|english|marathi|tamil|telugu|bengali|gujarati|punjabi|urdu)|please|again)$/;
/** Somebody's, or in front of them: the planner's, which sees the screen. */
const THEIRS = /(?:^|\s)(?:this|that|these|those|my|mine|our|his|her|their|your|yours|i|i'm|i'll|i've|me|he|she|they|him|them|here|mera|meri|mere|apna|apni|uska|uski|iska|iski|is|iss|ye|yeh|isko|ise|usko|use)(?=\s|$)/;
/** Things people have or look at, never ideas: with one of these at the end ("rahul's email", "the second paragraph", "build error"), or
 *  as the place something is in, it is that thing they mean. */
const A_THING = "(?:e-?mails?|mails?|messages?|texts?|replies|reply|comments?|reviews?|posts?|tweets?|bills?|invoices?|receipts?|errors?|bugs?|warnings?|paragraphs?|screens?|screenshots?|pages?|windows?|tabs?|documents?|docs?|files?|pdfs?|attachments?|sheets?|spreadsheets?|slides?|decks?|buttons?|settings?|menus?|icons?|pop-?ups?|notifications?|forms?|letters?|notices?|contracts?|resume|cv|assignment|homework|agenda|meeting|chat|thread|conversation|feedback|proposal|website|site|app|repo|repository|build|logs?|videos?|clips?|photos?|pictures?|movies?)";
const ENDS_IN_A_THING = new RegExp(`(?:^|\\s)${A_THING}$|\\b(?:in|on|from|at|of) (?:the |a |an )?(?:[\\w'-]+ ){0,2}${A_THING}$`
  // "The red line in the chart", "question 5", "what the save button does".
  + `|\\b(?:in|on|from) the (?:[\\w'-]+ )?(?:diagram|image|equation|meme|drawing|map|figure|animation|chart|graph|table)$`
  + `|\\b(?:page|slide|question|problem|exercise|option|figure|table|chart|step|line|section|part|point|paragraph|clause) (?:\\d+|[a-e])$|^the (?:[\\w'-]+ ){0,3}${A_THING} (?:does|do|means?|says?|is for|is|are)$`);
/** The same said with "the": there it is the one in front of them ("the chart", "the numbers", "the refund policy"), while "the
 *  quadratic equation" and "the periodic table" are ideas, so these count only bare or with a word that points. */
const THE_ONE_HERE = /^(?:the )?(?:(?:first|second|third|fourth|last|next|previous|above|below|left|right|top|bottom|whole|entire|highlighted|selected|new|current|latest) )*(?:diagram|image|equation|formula|problem|question|answer|meme|drawing|map|logo|figure|animation|design|layout|code|chart|graph|table|numbers?|totals?|results?|options?|plans?|pricing|prices?|features?|lines?|sections?|columns?|rows?|cells?|terms|clauses?|policy|changes?|steps?|sentences?|words?|points?|parts?|rules|instructions|update|score|order|status|budget)$|^the (?:[\w-]+ )?(?:pricing|results|options|changes|update|status|code|terms and conditions|(?:refund|return|privacy|leave|company|cancellation) policy)$/;
/** Whose it is, when an idea may carry a name: Ohm's law, Pascal's triangle, the earth's atmosphere. Any other 's is somebody's thing. */
const NAMED_IDEA = /'s? (?:[\w-]+ )?(?:laws?|theorems?|formula|equations?|principles?|rules?|triangle|paradox|theor(?:y|ies)|effect|cat|constant|razor|disease|syndrome|hierarchy|methods?|algorithm|inequality|lemma|identity|machine|test|ladder|curve|numbers?|series|hypothesis|conjecture|experiment|postulates?|model|cradle|cube|sequence|relativity|dilemma|matrix|criterion|cipher|code of ethics)\b/;
const NATURES = /\b(?:earth|sun|moon|world|nature|universe|body|heart|brain|cell|plant|atom|india|mars|jupiter|saturn)'s\b/;
/** The same how-to in Hinglish: "password kaise change kare", never "ye kaise kaam karta hai" of an idea. */
const KAISE_KARE = /\bkaise (?:[\w]+ )?(?:kar(?:e|en|na|te|tey|u|un)|bana(?:ye|yen|na|te|u)|nikal(?:e|na|te)|lag(?:aye|ana|ate)|khol(?:e|na|te))\b/;
/** Finding out what went wrong, not learning why something is so. */
const TROUBLE = /\b(?:not working|isn'?t|won'?t|doesn'?t|didn'?t|can'?t|keeps?|failed|failing|crash(?:ed|es|ing)?|broke|broken|stuck|hanging|went wrong|(?:is|so|are) (?:so )?slow)\b/;
/** Doing something, not understanding it: "how to change a password", "setting up a VPN". What is learnt by working it out stays. */
const HOW_TO = /^to (?!(?:solve|add|subtract|multiply|divide|calculate|compute|find (?:the|an?) (?:area|volume|slope|derivative|integral|roots?|mean|median|average|angle|perimeter|circumference|limit|lcm|hcf|gcd)|factor(?:i[sz]e)?|integrate|differentiate|prove|derive|simplify|balance|convert (?:fractions?|decimals?|binary|units)|read (?:music|sheet music|a clock)|count|graph|plot)\b)|^(?:setting|installing|uninstalling|using|changing|connecting|creating|making|booking|filing|filling|adding|removing|sending|opening|turning|moving|exporting|downloading|uploading|signing|logging|getting|going) /;
/** Follow-ups to what was just said, and nothing to teach. */
const NO_IDEA = /^(?:more|again|further|better|properly|clearly|simply|slowly|fully|briefly|everything|all|it|yourself|something|anything|what'?s .*|happened|happens|is happening|is going on|changed|to do|went wrong|why|how|what)\b(?: (?:more|again|please|now|better|to me|in detail))*$|^(?:it|them|what'?s|what i)\b/;
/** The same in Hinglish and Hindi, wherever it is said: how it should be put ("hindi me", "aasan bhasha me") and that it is wanted once more
 *  ("phir se", "ek baar aur"). Nothing but these left is the last answer explained again, which only the planner has the thread for. */
const LANGS = "hindi|hinglish|english|marathi|tamil|telugu|bengali|bangla|gujarati|punjabi|urdu";
const MANNER_HI = `(?:(?:phir|fir) ?se|(?:samajh|samjh|samaj) (?:me |mein )?(?:nahi|nahin|nhi) a+y[ai]|(?:nahi|nahin|nhi) samjh[aei]|itna|batao aur|(?:ek|do) baar(?: (?:aur|phir|fir)(?: ?se)?)?|d[ou]bara(?: se)?|wapas(?: se)?|aur|thod[aei]|zara|jara|bas|ab|(?:a(?:ch|cch|chh)[aei]|thik|theek|sahi|dhang|dhyan|aaram|aasani|asani|dheere|jaldi) se|a(?:ch|cch|chh)i (?:tarah|tarike)(?: se)?`
  + `|detail (?:me|mein|se)|vistar se|short (?:me|mein)|simple (?:me|mein|way me|way mein)|(?:(?:aasaa?n|asaa?n|simple|saral|easy|(?:${LANGS})) )+(?:bhasha|shabdo|shabdon|words|language|tarike|tareeke) (?:me|mein|se)|(?:${LANGS}) (?:me|mein)|(?:example|udaharan) (?:ke saath|deke|dekar|se)|step by step|line by line|(?:aasaa?n|asaa?n|simple|short|easy|sahi|theek) kar ?ke`
  + "|tum|aap|mujhe|mujhko|mereko|humko|hume|hamein|bhai|yaar|please|na|aage(?: ka)?|matlab|sab(?: kuch)?|kuch|poora|pura)";
const MANNER_DEVA = ("(?:फिर से|समझ (?:में )?नहीं आ(?:या|ई)|नहीं समझ[ाेी]|इतना|बताओ और|(?:दोबारा|दुबारा)(?: से)?|एक बार (?:और|फिर)(?: से)?|और|थोड़?[ाीे]|ज़?रा|अब|(?:ठीक|अच्छे|सही|ध्यान|आराम|आसानी|विस्तार|डिटेल) से|अच्छी तरह(?: से)?|डिटेल में|(?:हिंदी|हिन्दी|इंग्लिश|अंग्रेज़?ी|मराठी)(?: में)|(?:(?:आसान|सरल|सिंपल|हिंदी|हिन्दी) )+(?:भाषा|शब्दों|तरीके) (?:में|से)"
  + "|उदाहरण (?:के साथ|देकर|से)|तुम|आप|मुझे|हमें|भाई|यार|प्लीज़?|आगे(?: का)?|मतलब|सब(?: कुछ)?|कुछ|पूरा)").normalize("NFKC");
const AROUND_HI = new RegExp(`^(?:${MANNER_HI}|${MANNER_DEVA})(?= |$) ?|(?:^| )(?:${MANNER_HI}|${MANNER_DEVA})$`, "u");
/** What is pointed at, in the same: "pehla question", "dusra option", "email wala", "jo upar likha hai", "kya hua". An ordinal alone is no
 *  sign of it ("newton ka dusra niyam", "dusra vishwa yuddh"), and neither is a question inside a topic. */
const HERE_HI = new RegExp(("(?:^| )(?:wo|woh|vo|us|usne|isne|unhone|maine|dono|galti|gadbad|dikkat|error(?= (?:kyo?u?n?|kya|kaise|aa))|unk[aei]|ink[aei]|hama?ar[aei]|tumhar[aei]|aapk[aei]|(?:is|us) ?(?:me|mein)|jo|upar|neeche|niche|yahan|wahan|wal[aei]|इसमें|उसमें|जो|ऊपर|नीचे|दोनों|उसने|गलती|गड़बड़|दिक्कत|वाल[ाेी])(?= |$)"
  + `|^(?:(?:pe?hl[aei]|d(?:u|oo)sr[aei]|teesr[aei]|tisr[aei]|chauth[aei]|aa?khri|agl[aei]|pichh?l[aei]|last|next|first|second|third|poor[aei]|\\d+(?:st|nd|rd|th)?) )*(?:sawaa?l|prashn|jawaa?b|answer|question|option|point|line|step|part|section|paragraph|para|slide|page|word|shabd|column|row|chapter|graph|chart|table|diagram|${A_THING})?(?: (?:number |no )?(?:\\d+|[a-e]))?$`
  + "|^(?:(?:पहल[ाेी]|दूसर[ाेी]|तीसर[ाेी]|चौथ[ाेी]|आख़?िरी|अगल[ाेी]|पिछल[ाेी]) )*(?:सवाल|प्रश्न|क्वेश्चन|जवाब|उत्तर|ऑप्शन|विकल्प|पॉइंट|लाइन|स्टेप|भाग|पैराग्राफ|स्लाइड|पेज|शब्द|चार्ट|ग्राफ|टेबल|डायग्राम)?(?: (?:नंबर )?\\d+)?$"
  + "|^(?:kya|kyo?u?n?|kaise|kab|kahan|क्या|क्यों|कैसे)(?: (?:hua|hota|hoti|ho|raha|rahi|hai|tha|thi|kiya|kar(?:na|u|un|oon)|chahiye|problem|dikkat|galat|likha|bola|हुआ|होता|हो|रहा|है|था|करना|करूं|चाहिए|लिखा|गलत))*$|^(?:kahan|कहाँ|कहां) |^problem (?:kya|kahan)").normalize("NFKC"), "u");
/** To be explained TO somebody at home: a message or a talk, not a topic. */
const TO_KIN_HI = /^(?:(?:mer[aei]|apn[aei]) )?(?:mummy|papa|mom|dad|bhai|bhaiya|didi|boss|wife|husband|beta|beti|bacch?[aeo]n?|dost)$/;
/** The last answer again, or put another way, in English. */
const ONCE_MORE = /^(?:once (?:more|again)|one more time|(?:in )?(?:another|a different|a simpler|an easier) way|with (?:an? |some |more )?examples?|(?:a (?:bit|little) )?(?:more )?(?:slower|simpler|slowly|simply|easier|differently))$/;
/** Goes on into something to do with it. */
const AND_DO = /\b(?:and|then)\s+(?:then\s+)?(?:send|email|mail|write|type|put|save|open|reply|post|share|add|paste|make|create|copy|fix|message|tell)\b/;
/** An app as the thing to be taught: "teach me excel", "photoshop basics" are a how-to with the app in front. */
const AN_APP = new RegExp(`^(?:the |how )?${PLACE_APPS}(?: (?:app|basics|shortcuts?|formulas?|functions?|macros|tutorial|pivot tables?|works?|tips|tricks))*$`);
/** What only an idea has drawn: "draw the water cycle", "draw a diagram of a cell". Anything else drawn is the pen's or the planner's. */
const DRAWN_IDEA = /\b(?:explain|how|why|works?|cycle|process|theorem|law of|structure of|anatomy|circuit|photosynthesis|mechanism|system|labell?ed|diagram of|graph of (?:y|x|sin|cos|tan|log|a)|equation|theory|concept|proof)\b/;
/** Hinglish and Hindi, the verb last: "photosynthesis samjhao", "mujhe fractions sikhao", "प्रकाश संश्लेषण समझाओ". */
const SAMJHAO = /^(?:(?:mujhe|mereko|humko|hume|hamein|zara|bhai) )*(.+?)(?: (?:ke baare (?:me|mein)|ko|kya (?:hai|hota hai|hoti hai)))?(?: (?:achhe se|ache se|detail me|detail mein|acchi tarah))? (?:samjha(?:o|iye|na| ?do| ?dijiye)|sikha(?:o|iye|na| ?do| ?dijiye)|explain (?:karo|kar ?do|kijiye))$/;
const SAMJHAO_HI = new RegExp("^(?:मुझे |हमें |ज़?रा )*(.+?)(?: (?:के बारे में|को|क्या (?:है|होता है|होती है)))? (?:समझाओ|समझाइए|समझा दो|सिखाओ|सिखाइए|सिखा दो)$".normalize("NFKC"), "u");
const THEIRS_HI = new RegExp("(?:^| )(?:यह|ये|वह|वो|इस|इसे|इसको|उस|उसे|उसको|मेरा|मेरी|मेरे|अपना|अपनी|इसका|उसका|यहाँ|यहां|(?:ईमेल|मेल|मैसेज|संदेश|बिल|एरर|फ़?ाइल|कोड|स्क्रीन|पेज|फ़?ॉर्म|वीडियो|फ़?ोटो))(?= |$)".normalize("NFKC"), "u");

/**
 * What they asked to have explained, or null when this is not a lesson. A lesson is written from the words alone, so only an IDEA is
 * one ("explain photosynthesis", "teach me fractions"): what is somebody's, on their screen, gone wrong or done in an app is the
 * planner's, which can see it. In doubt it is no lesson: the planner can still explain, while a board cannot look.
 */
export function wantsLesson(said: string): string | null {
  const s = String(said || "").normalize("NFKC").replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
  if (!s || s.length > 220) return null;
  const plain = s.toLowerCase().replace(/[.?!।]+$/, "").trim()
    // A call and pleasantries in front: "hey blip, can you please explain …".
    .replace(/^(?:(?:hey|hi|ok|okay|yo)\s+[\w']+[,!.]?\s+)?/, "")
    .replace(/^(?:(?:so|now|please|pls|can you|could you|would you|will you|i want you to|i'd like you to|help me)\s+(?!understand\b))+/, "");
  const board = new RegExp(ON_A_BOARD.source).test(plain);
  const ask = plain.replace(ON_A_BOARD, " ").replace(/\s+/g, " ").trim();
  const m = /^(explain|teach me(?: about)?|teach|illustrate|visuali[sz]e|(?:help me )?understand|walk me through|break down|draw and explain|draw|show me how)\s+(?:to (?:me|us)\s+)?(?:me\s+)?(?:about\s+)?(?:(?:what|how|why)\s+)?(.+)$/.exec(ask)
    // "What is … on a board", "how does … with a drawing": a lesson only for that.
    ?? (board ? /^(what is|what are|what's|how does|how do|why does|why do|why is|show me|show)\s+(.+)$/.exec(ask) : null);
  const hi = m ? null : /^(?:mujhe |zara )*samjha(?:o| ?do) (?:ki |ke )?(.+?)(?: kya (?:hai|hota hai|hoti hai))?$/.exec(ask) ?? SAMJHAO.exec(ask) ?? SAMJHAO_HI.exec(ask);
  if (!m && !hi) return null;
  const topic = (m ? m[2]! : hi![1]!).replace(/\s+please$/, "").trim();
  let idea = topic;
  // (With a space in front, so a manner alone is one too: "explain in hindi" has no idea in it.)
  for (let i = 0; i < 3; i++) idea = ` ${idea}`.replace(MANNER, "").trim();
  if (hi) for (let i = 0; i < 6; i++) idea = idea.replace(AROUND_HI, "").trim();
  if (topic.length < 3 || topic.length > 140 || !idea) return null;
  if (hi && (HERE_HI.test(idea) || TO_KIN_HI.test(idea))) return null;
  if (NO_IDEA.test(idea) || ONCE_MORE.test(idea) || THEIRS_HI.test(idea) || AND_DO.test(idea)) return null;
  // ("Is" and "use" are Hinglish for "this" and "that" only where the verb comes last: "is email ko samjhao"; "what entropy is" is English.)
  if (THEIRS.test(m ? idea.replace(/\b(?:is|use)\b/g, " ").trim() : idea)) return null;
  if (ENDS_IN_A_THING.test(idea) || THE_ONE_HERE.test(idea) || TROUBLE.test(idea)) return null;
  if (/\S's?(?= )|\S's$/.test(idea) && /'/.test(idea) && !NAMED_IDEA.test(idea) && !NATURES.test(idea) && !/(?:parkinson|alzheimer)'s$/.test(idea)) return null;
  if (m?.[1] === "draw" && !board && !DRAWN_IDEA.test(ask)) return null;
  // How something is done, and an app to learn: the planner shows it on the app itself, unless they asked for a board.
  if (!board && (HOW_TO.test(idea) || KAISE_KARE.test(idea) || AN_APP.test(idea) || namesAnApp(idea) || /^how to /.test(idea))) return null;
  return topic;
}

/** About how long a sentence takes to say, in ms: what the next step's drawing waits for. */
export function sayMs(text: string): number {
  const words = String(text || "").split(/\s+/).filter(Boolean).length;
  return 450 + words * 360;
}

/** A spot of the planner's grammar as a board place: a point, or a frame [x, y, w, h]. Ids are no place on a board. */
function spot(s: AgentSpot | undefined): number[] | null {
  if (!s) return null;
  if ("pt" in s) return [s.pt[0], s.pt[1]];
  if ("box" in s) return [s.box[0], s.box[1], s.box[2], s.box[3]];
  return null;
}

/** One DRAW line as the board item the device draws (board.js boardMark), or null. */
export function boardItem(d: AgentDraw, big = false): Record<string, unknown> | null {
  const text = d.text ? plainMaths(d.text).slice(0, 48) : undefined;
  switch (d.kind) {
    case "path":
      return d.points && d.points.length >= 2 ? { kind: "path", points: d.points, ...(d.closed ? { closed: true } : {}) } : null;
    case "arrow": {
      const from = spot(d.from), to = spot(d.to);
      return from && to ? { kind: "arrow", from, to, ...(text ? { text } : {}) } : null;
    }
    case "label": {
      const at = spot(d.target);
      return at && text ? { kind: "label", at, text, ...(big ? { size: 64 } : {}) } : null;
    }
    case "number": {
      const at = spot(d.target);
      return at && d.n ? { kind: "number", at, n: d.n, ...(text ? { text } : {}) } : null;
    }
    case "box": case "circle": case "underline": case "highlight": {
      const f = spot(d.target);
      return f && f.length === 4 ? { kind: d.kind, frame: f, ...(text ? { text } : {}) } : null;
    }
    default:
      return null;
  }
}

export interface LessonDeps {
  plan: (system: string, user: string, signal?: AbortSignal, picture?: undefined, think?: "low" | "medium" | "high", maxTokens?: number) => AsyncIterable<{ model: string; delta: string }>;
  signal?: AbortSignal;
}

/** Room for a whole lesson: seven steps of drawing and talk, written out. */
export const LESSON_MAX_TOKENS = 3_000;

/** They asked for the board itself, or a drawing: a lesson whatever else is known of the ask. */
export const wantsBoard = (said: string): boolean => new RegExp(ON_A_BOARD.source).test(said.toLowerCase());

/**
 * The lesson, start to finish: the board up, each step drawn and said, done. Returns the model that taught it and how
 * many steps were said, for the log; never any of the words. `pass`: no board was opened and nothing said, because it is not a thing a
 * board can teach (PASS: what is best to buy, what costs what today) or no lesson came: the planner, which can look things up, answers.
 */
export async function teach(req: AgentStepRequest, topic: string, said: string, deps: LessonDeps, sink: EventSink,
  effort: "low" | "medium" | "high" = "medium"): Promise<{ model?: string; steps: number; pass?: true }> {
  const lang = req.language && req.language !== "auto" ? `Their language: ${req.language}.` : "";
  // Ask's manner, in the message as in every step's (prompt.ts): the stable block is the role's (principles/roles.ts ask_lesson).
  const user = [ASK_PERSONALITY, req.capabilities?.includes("VoiceTags") ? VOICE_NOTE : "", lang, `They asked: ${said}`, `Teach: ${topic}`].filter(Boolean).join("\n");
  // Said at once, while the lesson is being worked out: the board is coming.
  let opened = false;
  let atMs = 0;               // when the next step's sentence starts, from the board's opening (an estimate)
  let items: Record<string, unknown>[] = [];
  let clear = false;
  let steps = 0;
  let model: string | undefined;
  const open = (title: string) => {
    if (opened) return;
    opened = true;
    sink.emit({ t: "ui", v: 1, act: "board", data: { open: true, title: plainMaths(title).slice(0, 80) } });
  };
  const flush = () => {
    if (!items.length && !clear) return;
    open(topic);
    sink.emit({ t: "ui", v: 1, act: "board", data: { ...(clear ? { clear: true } : {}), ...(items.length ? { items } : {}), after: atMs } });
    items = []; clear = false;
  };
  const line = (raw: string) => {
    const l = raw.trim().replace(/^[-*•]\s+/, "");
    if (!l) return;
    const head = /^([A-Z]+)\b\s*:?\s*([\s\S]*)$/.exec(l);
    if (!head) return;
    const [, verb, rest] = head as unknown as [string, string, string];
    if (verb === "TITLE") { open(rest || topic); return; }
    if (verb === "CLEAR") { items = []; clear = true; return; }
    if (verb === "DRAW") {
      if (items.length >= 12) return;
      const big = /^LABEL\s+BIG\b/i.test(rest);
      const d = parseDraw(big ? rest.replace(/^LABEL\s+BIG\b/i, "LABEL") : rest);
      const it = d ? boardItem(d, big) : null;
      if (it) items.push(it);
      return;
    }
    if (verb === "SAY") {
      const text = plainMaths(rest).replace(/\s+/g, " ").trim().slice(0, 240);
      if (!text) return;
      flush();
      sink.emit({ t: "say", text, ...(steps ? { append: true } : {}) });
      atMs += sayMs(text);
      steps += 1;
    }
  };
  let buf = "";
  try {
    for await (const chunk of deps.plan(stableBlock("ask_lesson"), withNow(user), deps.signal, undefined, effort, LESSON_MAX_TOKENS)) {
      model = chunk.model || model;
      buf += chunk.delta;
      // The first word says it is no lesson: nothing more is waited for.
      if (!opened && !steps && /^\s*PASS\b/.test(buf)) return { ...(model ? { model } : {}), steps: 0, pass: true };
      let nl: number;
      while ((nl = buf.indexOf("\n")) >= 0) { line(buf.slice(0, nl)); buf = buf.slice(nl + 1); }
    }
  } catch (err) {
    // No model would teach it, and nothing has been drawn: the planner has a ladder of its own.
    if (opened || steps) throw err;
    return { steps: 0, pass: true };
  }
  line(buf);
  if (!opened && !steps && !items.length) return { ...(model ? { model } : {}), steps: 0, pass: true };
  flush();
  return { ...(model ? { model } : {}), steps };
}
