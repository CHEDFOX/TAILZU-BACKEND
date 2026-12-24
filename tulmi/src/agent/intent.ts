/**
 * WHAT AN ASK WANTS OF THE RUN: to be shown, to be done, or either.
 *
 *   look    a question about what is in front of them: "where's export?", "what does this error mean", "how do I crop this"
 *   act     a request: "send this to Rahul"
 *   either  a question whose answer is somewhere else: "find the cheapest flight to Goa", "did I get any mail from Rahul today",
 *           "how much storage do I have left". It used to be read as `look` from its first word, and a run that only shows drops every
 *           action: the planner wrote OPEN, and the person heard "I couldn't find that here".
 *
 * The device keeps the first mode it hears for the whole run and refuses every action of a show run, so this cannot be put right later:
 * an `either` run is told to the device as `do`, and the planner is told that answering is enough when it can (EITHER_NOTE). What a run
 * may do without a card is settled as for any request (risk.ts askedRisk): a send, a delete or a payment nobody asked for still asks.
 *
 * Free, and read the same way on every step of a run: from the run's first words, and at the first step also from the screen, where a
 * control of that name makes "find export" a question about the screen again. Once the run has acted it is no `look`, whatever is on
 * the screen by then.
 */
import type { AgentElement } from "../../../shared/types/api.js";
import { commandText, modeOf, wantsWords } from "./grammar.js";
import { resolve, resolverAsk } from "./resolver.js";
import { HOW_TO_DO, wantsSight } from "./flow.js";

export type Intent = "look" | "act" | "either";

/** X0 Bot's own line on the steps of an `either` run. */
export const EITHER_NOTE = "They asked something; they did not order it. If the screen, <context>, <thread> or what you know plainly holds the answer, SAY it, then DONE. "
  + "If getting it takes going somewhere (their mail, calendar, files, settings, an app, a site, a search), go and get it, then SAY what you found. "
  + "Do only what finding the answer needs: send, change, buy or delete nothing.";

/** It points at the screen in front of them, or names a part of an app's window: shown there. ("This week" is a time.) */
const HERE = /\b(?:this|these|here)\b(?!\s+(?:week|weekend|month|year|morning|afternoon|evening|time|quarter|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b)|\bon (?:my|the) (?:screen|page|left|right)\b|\bat the (?:top|bottom)\b|\b(?:button|menu|icon|settings?|options?|tab|link|toggle|switch|checkbox|toolbar|sidebar|panel|shortcut|key|column|row|cell|formula|line|word|paragraph|sentence|heading|section)s?\b/;
/** It opens as a search for a thing. "Show me how…", "tell me why…" ask for an explanation. */
const SEEKS = /^(?:find|look for|search(?: for)?|locate|show me|get me|pull up|bring up|fetch|check|see if|help me find|where(?:'s| is| are|s) my|point me to|i can'?t find my|i cannot find my)\b(?! (?:how|why|what|where|who|when|x|y|z|out how|out why)\b)/;
/** Their own things, which live in an app, a file or the computer. */
const OWN = String.raw`(?:e-?mails?|mails?|gmail|inbox|messages?|whatsapps?|texts?|dms?|slack|chats?|calendar|meetings?|events?|appointments?|schedule|orders?|parcels?|packages?|delivery|bookings?|reservations?|tickets?|flights?|trains?|files?|folders?|documents?|docs?|pdfs?|resume|cv|invoices?|bills?|receipts?|statements?|subscriptions?|notifications?|downloads?|photos?|notes?|reminders?|to-?dos?|tasks?|assignments?|battery|storage|disk|ram|memory|wi-?fi|ip address|windows version|updates?|screen time|repo(?:sitor(?:y|ies))?s?|pull requests?|prs?|issues?|deadline|interview|exam|homework|playlist)`;
const MINE = new RegExp([
  String.raw`\b(?:my|our)\b[^?]*\b${OWN}\b`,
  String.raw`\b(?:do|did|have|has|am|are) (?:i|we)\b[^?]*\b${OWN}\b`,
  String.raw`\b(?:any|how many|how much)(?: \w+){0,2} (?:new |unread |more |free )?${OWN}\b[^?]*(?:\b(?:i|me|my|we|today|yesterday|tomorrow|from|left|unread|this week)\b)`,
  String.raw`\b(?:any|is there an?)(?: new| unread)? ${OWN}\s*$`,
  // "Did Rahul reply", "has Priya sent the file", "what did mom text me".
  String.raw`^(?:did|has|have|what did|when did)\b(?! (?:you|this|it|that)\b).*\b(?:repl(?:y|ied)|respond(?:ed)?|sen[dt]|messaged?|text(?:ed)?|e-?mail(?:ed)?|call(?:ed)?|paid|share[d]?|invited?)\b`,
].join("|"));

/** Opens as a question, and asks for nothing more. */
const ASKED = /^(?:did|has|have|is|are|was|were|any|how (?:many|much)|when)\b(?!.*(?:\b(?:and|then|if)\b|,))/;

export interface IntentOn {
  /** The app in front, and its controls: at the run's first step. */
  app?: string;
  elements?: AgentElement[];
  /** A text box is waiting for words. */
  textWaiting?: boolean;
  /** The run has already done something. */
  acted?: boolean;
  /** What the one key's brain read these words as, a moment ago (askDecide/kept.ts). */
  decided?: { do: string; screen?: boolean } | null;
}

/** The ask's intent, from the run's first words. */
export function intentOf(first: string, names: string[] = [], on: IntentOn = {}): Intent {
  // Words asked for with nowhere to put them (a poem, three names) are the answer itself.
  if (wantsWords(first, names) && !on.textWaiting) return "look";
  const clean = commandText(first, names).toLowerCase().replace(/[’‘]/g, "'").replace(/[?!.\s]+$/, "");
  // ("Has Priya sent the invoice" is asked, though it opens like nothing the mode rules know.)
  if (modeOf(first, names) === "do") return ASKED.test(clean) && MINE.test(clean) ? "either" : "act";
  if (on.acted) return "either";
  if (!clean || HOW_TO_DO.test(clean)) return "look";
  // The brain that heard it read a job, or a message to send.
  if (on.decided && (on.decided.do === "task" || on.decided.do === "send")) return "either";
  if (HERE.test(clean) || wantsSight(first, on.app ?? "", names)) return "look";
  if (!SEEKS.test(clean) && !MINE.test(clean)) return "look";
  // A control of that name is on the screen: shown, for nothing.
  const ask = resolverAsk(clean);
  if (ask && on.elements?.length && resolve(ask, on.elements)) return "look";
  return "either";
}

// ---- an order that needs eyes ------------------------------------------------------------------------------------------

/** Changing how something is, or setting it right. */
const CHANGES = /\b(?:fix|correct|repair|improve|polish|clean up|tidy|sort out|finish|complete|solve|answer|do|fill(?: in| out)?|make|change|move|resize|enlarge|shrink|rotate|flip|crop|align|cent(?:er|re)|straighten|colou?r|recolou?r|brighten|darken|blur|remove|erase|delete|replace|add|put|place|drag|select|pick|choose|click|press|arrange|match|trim|cut|split)\b|\b(?:theek|thik|sahi|bada|chhota|chota|badal|hata|laga|bana|solve|pura|poora)\b.*\b(?:kar|karo|kr|do|de|dena)\b|(?:ठीक|सही|बड़ा|छोटा|बदल|हटा).*(?:कर|दो|करो)/u;
/** Pointed at, and not named: "fix this", "make it look better", "ise theek karo". */
const POINTED_AT = /\b(?:this|these|that one|this one|here|it|ise|isko|isse|yeh?)\b(?!\s+(?:week|month|year|morning|evening|time|e-?mail|mail|message|chat|page|site|website|file|folder|document|doc|pdf|app|window|tab|link|song|video|track|text|sentence|paragraph|word|line|number|person|contact|form|setting|computer|laptop|pc|mac)\b)|(?:इसे|इसको|यह|ये)(?=\s|$)/u;
/** Things with a look and a place, which a list of controls does not have. */
const SEEN = /\b(?:logo|image|picture|photo|drawing|shape|layer|slide|background|foreground|banner|thumbnail|poster|design|layout|clip|timeline|canvas|chart|graph|diagram|icon|arrow|circle|rectangle|square|text ?box|puzzle|captcha|board|piece|colou?rs?|gradient|shadow|border|margin|spacing)\b/;

/** The order is about something only a look at the window can place (run.ts sends a `look` first). `clean`: commandText's words. */
export function orderNeedsEyes(clean: string): boolean {
  const c = clean.toLowerCase().replace(/[’‘]/g, "'");
  return CHANGES.test(c) && (POINTED_AT.test(c) || SEEN.test(c)) && !/^(?:open|launch|play|search|google|send|message|text|call|remind|schedule|create|write|type|download|install)\b/.test(c);
}
