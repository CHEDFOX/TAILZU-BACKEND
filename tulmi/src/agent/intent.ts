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
 * may do without a card is settled on what they ORDERED, not on the question's own verb ("did Rahul reply" orders no reply; Scene.ordered
 * in risk.ts): a send, a delete, a share or a restart there still asks.
 *
 * Free. Read once, at the run's first request (from its words, the screen, where a control of that name makes "find export" a question
 * about the screen again, and what the brain decided), and kept for the run (routes/ask/agent.ts): the later steps, and the first one
 * sent again with a picture, have none of the three. With nothing kept (a restart), it is read again from the words: a run that has
 * acted was no `look`, while one that has only asked them something may have been.
 */
import type { AgentElement } from "../../../shared/types/api.js";
import { commandText, modeOf, wantsWords } from "./grammar.js";
import { resolve, resolverAsk } from "./resolver.js";
import { HOW_TO_DO, wantsSight } from "./flow.js";
import { PICK, PICK_HI } from "../askDecide/depth.js";

export type Intent = "look" | "act" | "either";

/**
 * X0 Bot's own line on the steps of an `either` run. The run is one when the rules below and the brain that heard it do not agree, or the rules
 * cannot tell; it used to say "they asked something; they did not order it", which settled it by rule after all, and "I want you to order food
 * for me" was answered instead of done. The planner reads the words themselves. Misread, a send, a buy or a delete still asks (Scene.ordered).
 */
export const EITHER_NOTE = "Settle from <said> and the talk whether they asked you something or told you to do something. Told to: do it. "
  + "Asked: when what you have plainly holds the answer, SAY it, then DONE. When it does not, go where it is, then SAY what you found. "
  + "To answer, do only what finding the answer needs: send, change, buy or delete nothing.";
/** The same once they have said more in the run: what they said then may be an order ("yes, reply to him"), or only an answer. */
export const EITHER_SINCE_NOTE = EITHER_NOTE.replace("send, change, buy or delete nothing.", "send, change, buy or delete nothing they have not since told you to.");

/** It names a part of an app's window, or a place on the screen: shown there. An option is one only as a control: "cheaper options" are looked for. */
const HERE = /\bon (?:my|the) (?:screen|page|left|right)\b|\bat the (?:top|bottom)\b|\b(?:button|menu|icon|settings?|tab|link|toggle|switch|checkbox|toolbar|sidebar|panel|shortcut|key|column|row|cell|formula|line|word|paragraph|sentence|heading|section)s?\b|\b(?:the|an|this|that) option\b|\boptions? (?:menu|button|panel|page|bar|list)\b/;
/** It points at what is in front of them. ("This week" is a time.) A thing pointed at to be looked for elsewhere ("find this cheaper") is no question about the screen. */
const THIS = /\b(?:this|these|here)\b(?!\s+(?:week|weekend|month|year|morning|afternoon|evening|time|quarter|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b)/;
/** It opens as a search for a thing. "Show me how…", "tell me why…" ask for an explanation. */
const SEEKS = /^(?:(?:find|look for|search(?: for)?|locate|show me|get me|pull up|bring up|fetch|check|see if|help me find|where(?:'s| is| are|s) my|point me to|i can'?t find my|i cannot find my)\b(?! (?:how|why|what|where|who|when|x|y|z|out how|out why)\b)|(?:where|how) (?:can|do|could|should) (?:i|we) (?:buy|get|order|find)\b(?! (?:the|this|that) (?:button|menu|setting)))/;
/** Their own things, which live in an app, a file or the computer. */
const OWN = String.raw`(?:e-?mails?|mails?|gmail|inbox|messages?|whatsapps?|texts?|dms?|slack|chats?|calendar|meetings?|events?|appointments?|schedule|orders?|parcels?|packages?|delivery|bookings?|reservations?|tickets?|flights?|trains?|files?|folders?|documents?|docs?|pdfs?|resume|cv|invoices?|bills?|receipts?|statements?|subscriptions?|notifications?|downloads?|photos?|notes?|reminders?|to-?dos?|tasks?|assignments?|battery|storage|disk|ram|memory|wi-?fi|ip address|windows version|updates?|screen time|(?:disk |drive |free )?space|[a-z] drive|balance|payments?|refunds?|class(?:es)?|repo(?:sitor(?:y|ies))?s?|pull requests?|prs?|issues?|deadline|interview|exam|homework|playlist)`;
const MINE = new RegExp([
  String.raw`\b(?:my|our|mer[aie]|hamar[aie]|apn[aie])\b[^?]*\b${OWN}\b`,
  String.raw`\b(?:do|did|have|has|am|are) (?:i|we)\b[^?]*\b${OWN}\b`,
  String.raw`\b(?:any|how many|how much)(?: \w+){0,2} (?:new |unread |more |free )?${OWN}\b[^?]*(?:\b(?:i|me|my|we|today|yesterday|tomorrow|from|left|unread|this week)\b)`,
  String.raw`\b(?:any|is there an?)(?: new| unread)? ${OWN}\s*$`,
  // "Did Rahul reply", "has Priya sent the file", "what did mom text me".
  String.raw`^(?:did|has|have|what did|when did)\b(?! (?:you|this|it|that)\b).*\b(?:repl(?:y|ied)|respond(?:ed)?|sen[dt]|messaged?|text(?:ed)?|e-?mail(?:ed)?|call(?:ed)?|paid|share[d]?|invited?)\b`,
  // "Who emailed me today", "who called".
  String.raw`^who(?:'s| has| all)? (?:e-?mailed|messaged|texted|called|replied|wrote to|pinged|dm(?:e?d)?|invited)\b`,
  // "What did Priya say on Slack", "what's new on whatsapp": the app is named, and is where the answer is.
  String.raw`^(?:what|who|when|did|has|have|any|is|are|how many)\b.*\b(?:on|in) (?:my )?(?:slack|whatsapp|telegram|gmail|outlook|teams|discord|instagram|linkedin|messenger|signal|notion|jira|trello)\b`,
  // "What's the last message from Rahul".
  String.raw`\b(?:last|latest|newest|recent) (?:\w+ )?(?:e-?mails?|mails?|messages?|texts?|chats?|files?|downloads?|payments?|orders?)\b`,
  // This computer's own state: what is on it, what takes the room, what version, whether there is an update.
  String.raw`\bwhich (?:files?|folders?|apps?|programs?)\b.*\b(?:space|storage|memory|ram|battery|cpu)\b`,
  String.raw`\bhow much (?:\w+ )?(?:space|storage|disk|battery|ram|memory)\b.*\b(?:left|free|have|used|using|remaining|available|taking|computer|laptop|pc|mac|drive)\b`,
  String.raw`\b(?:is|are) there (?:an? |any )?(?:new )?updates?\b`,
  String.raw`\b(?:which|what) version of\b.*\b(?:do i have|am i (?:on|using|running)|is (?:installed|this))\b`,
].join("|"));

/** Opens as a question, and asks for nothing more. */
const ASKED = /^(?:did|has|have(?= (?:i|we|they|you|any|the|my|those|these)\b)|is|are|was|were|any|how (?:many|much)|when)\b(?!.*(?:\b(?:and|then|if)\b|,))/;

/** How a thing is done, in Hinglish and Hindi: "mera order kaise cancel karu". ("Kaise hain" asks after them.) */
const HOW_TO_HI = /\bkaise\b(?!\s+(?:hai|hain|ho|h)\b)|कैसे(?!\s+(?:है|हैं|हो))/u;
const WRITTEN = /\b(?:poems?|haiku|stor(?:y|ies)|jokes?|essay|lyrics|kavita|shayari|kahani|chutkul[ae]|nibandh)\b|कविता|शायरी|कहानी|चुटकुल|निबंध/u;

/** An order by its first word: what a question never opens with, whatever the brain made of it. */
const ORDER_FIRST = /^(?:open|launch|play|pause|start|stop|go to|click|press|tap|select|scroll|type|google|call|remind|download|upload|paste|undo|redo|mute|unmute|zoom|fill|book|take)\b/;

/**
 * A THING TO KNOW, SAID IN NO SENTENCE: "best phones under 20000", "iphone 16 price", "cheap flights to goa", "suggest a dentist in Pune". It
 * is how people type, and no rule above knows it for a question: it was taken for an order, answered without the rules an answer is held to, and
 * came back as a list where they wanted one named. Nothing that opens as something to do is one ("sort by price", "track the iPhone 16 price").
 */
const MONEY = String.raw`(?:(?:rs\.? ?|₹ ?|inr ?|\$ ?)\d|\d{4,}\b|\d+ ?k\b|\d{1,3}(?:,\d{2,3})+)`;
const BARE = new RegExp([
  String.raw`^(?:(?:the|some|a|any) )?(?:top(?: \d+)?|good|cheap(?:est)?|affordable|decent|latest|popular|budget|highest|lowest|fastest)\s+(?!(?:morning|night|evening|afternoon|day|luck|job|work|bye|one|quality|right|left|bar|corner|half|margin|border)\b)(?!(?:\w+\s+)?(?:messages?|mails?|e-?mails?|files?|photos?|pictures?|screenshots?|downloads?|notes?|rows?|columns?|cells?|lines?|slides?|paragraphs?|pages?|tabs?|windows?|versions?|students)\b)(?:[\w-]+\s+){1,5}?(?:under|below|within|near|for|in|to|of|from|\d{4})\b(?!\s+(?:here|this|it|that|these|those|my|the (?:doc|sheet|page|file|list|table)|bold|italics?|caps|capitals|red|green|blue)\b)(?!(?<=\bin)\s+an?\b)`,
  String.raw`^(?:suggest|recommend)\s+(?!to\b)(?!.*\b(?:edits?|changes?|corrections?|improvements?)\b)\S`,
  String.raw`\b(?:under|below|less than|within)\s+${MONEY}`,
  String.raw`^(?:the |today'?s |tomorrow'?s )?(?:weather|forecast)\b(?!\s+(?:app|widget|channel|page|tab|icon|site)\b)`,
  String.raw`^[\w .&+'-]+ (?:price|cost|reviews?|ratings?|specs|specifications|age|net worth|meaning|weather|forecast|score|timings?|opening hours|population|release date|exchange rate|rate|distance|vs\.?|versus)(?: (?:in|of|for|today|tomorrow|now|tonight|this week|india|\d{4})\b.*)?$`,
  String.raw`^[\w .&+'-]+ (?:vs\.?|versus) [\w .&+'-]+$`,
  String.raw`^(?:sab ?se )?(?:acch?[aei]|achh?[aei]|sast[aei]|badhiya) (?:[\w-]+ ){1,5}?(?:ke (?:liye|andar|neeche|niche)|me|mein)\b|^sab ?se (?:acch?[aei]|achh?[aei]|sast[aei]|badhiya|tez) [\w ]{3,40}$`,
].join("|"), "i");
/** Around them: answered, or a map opened for it, whichever serves. */
const AROUND = /\b(?:near me|nearby|nearest|mere (?:paas|aas ?paas))\b/i;
/** Said last, as an order often is: "swiggy best biryani near me order", "latest song of arijit chalao", "bluetooth on". */
const DO_LAST = /\b(?<!\b(?:an?|the|good|best|great|nice|new) )(?:install|download|order|book|buy|send|share|set|save|apply|open|play|call|navigate|add|on|off)(?: (?:it|this|that|them|one|now|please|karo|kar ?do|karna|kijiye))*$|\b(?:chal(?:ao|a ?do)|baj(?:ao|a ?do)|mang(?:ao|a ?do|wao|wa ?do|ana)|khol(?:o| ?do)|lag(?:ao|a ?do)|bhej\w*|daal\w*|dal ?do|rakh\w*|hata\w*|bana(?:o| ?do))\b/i;
/** What opens as something to do, beyond VERBS. */
const TO_DO = /^(?:(?:please|now|just|and|then|ok(?:ay)?|can you|could you) )*(?:sort|filter|group|order|track|watch|monitor|alert|notify|set|change|edit|update|fix|increase|decrease|raise|lower|reduce|insert|apply|use|keep|mark|hide|highlight|calculate|convert|git|diff|compare|merge|search|find|show|look|check|get|note|log|enter|write|draft|compose|tell|ask|text|message|mail|email|whatsapp|navigate|maps?|directions?|take|give)\b|\b(?:by|the|this|column|row|cell|field|line) (?:price|cost|reviews?|ratings?|age|score)\b/i;
const wantsAFact = (clean: string): boolean => {
  if (!(BARE.test(clean) || AROUND.test(clean) || PICK.test(clean) || PICK_HI.test(clean)) || TO_DO.test(clean) || ORDER_FIRST.test(clean) || DO_LAST.test(clean)) return false;
  // "The best place to buy a laptop" orders nothing, and "bata do" is only "tell me".
  const rest = clean.replace(/\bto \w+/g, " ").replace(/\bbata(?:o| ?do|na)\b|बता(?:ओ| ?दो)/gu, " ");
  return !ORDERS.test(rest) && !ORDERS_HI.test(rest);
};

export interface IntentOn {
  /** The app in front, and its controls: at the run's first step. */
  app?: string;
  elements?: AgentElement[];
  /** A text box is waiting for words. */
  textWaiting?: boolean;
  /** The run has already done something on their computer, which a run that only shows never does. */
  acted?: boolean;
  /** What the one key's brain read these words as, a moment ago (askDecide/kept.ts). */
  decided?: { do: string; screen?: boolean } | null;
}

/**
 * The ask's intent, from the run's first words. WHERE THE BRAIN HEARD THEM, IT SETTLES IT: a send or a job is done, a question about what is in
 * front of them is shown, and any other question may go and get its answer. The words below only make a run freer than that ("either"), never
 * less: a run that only shows can open nothing, and no list of words knows every way of asking, in every language. Without the brain (typed,
 * down, an older app) the lists read it, and what they do not know is "either": the planner has the words and settles it.
 */
export function intentOf(first: string, names: string[] = [], on: IntentOn = {}): Intent {
  const decided = on.decided?.do;
  // However the message ends ("message Rahul: where are you?").
  if (decided === "send") return "act";
  const clean = commandText(first, names).toLowerCase().replace(/[’‘]/g, "'").replace(/[?!.\s]+$/, "");
  const howTo = HOW_TO_DO.test(clean) || HOW_TO_HI.test(clean), fetched = SEEKS.test(clean) || MINE.test(clean);
  const orders = modeOf(first, names) === "do", ordered = orders && (ORDER_FIRST.test(clean) || ORDERS.test(clean) || ORDERS_HI.test(clean));
  // Read as a job and said as an order, it is one, whatever of theirs it names ("organise my downloads"), as it is without the brain.
  if (decided === "task" && orders && !howTo && !(ASKED.test(clean) && MINE.test(clean)) && !wantsWords(first, names)) return "act";
  // A job that reads like a question or like words asked for ("write me a haiku"): what is said may be all of it.
  if (decided === "task") return howTo || fetched || WRITTEN.test(clean) || !!orderIn(first, names) ? "either" : "act";
  // Words asked for with nowhere to put them (a poem, three names) are the answer itself.
  if (wantsWords(first, names) && !on.textWaiting) return "look";
  // Words that open as an order, or a question with an order after it ("which of these is cheapest, and add it to my cart"), may be done as well.
  if (decided === "answer") return !ordered && !on.acted && on.decided?.screen === true && !orderIn(first, names) ? "look" : "either";

  if (!on.textWaiting && !on.acted && wantsAFact(clean) && !orderIn(first, names)) return MINE.test(clean) || AROUND.test(clean) ? "either" : "look";
  // ("Has Priya sent the invoice" is asked, though it may open like nothing the mode rules know.)
  if (orders) return ASKED.test(clean) && MINE.test(clean) ? "either" : "act";
  if (on.acted || orderIn(first, names)) return "either";
  if (!clean || howTo) return "look";
  // Plainly about what is in front of them, or a control of that name is on the screen: shown.
  if (HERE.test(clean) || (THIS.test(clean) && !SEEKS.test(clean)) || (wantsSight(first, on.app ?? "", names) && !(SEEKS.test(clean) && THIS.test(clean)))) return "look";
  const ask = resolverAsk(clean);
  return ask && on.elements?.length && resolve(ask, on.elements) ? "look" : "either";
}

// ---- what a question's run has since been told to do -----------------------------------------------------------------

const VERBS = "delete|remove|trash|erase|clear|clean|empty|move|copy|rename|organi[sz]e|sort|tidy|put|make|create|add|send|reply|respond|answer|forward|share|invite|post|submit|say|write|cancel|book|buy|order|pay|save|mark|archive|update|change|edit|schedule|set|turn|restart|reboot|shut|lock|close|quit|sign out|log out|install|uninstall|unsubscribe|accept|decline|(?:tell|let|ask) (?!me\\b|us\\b)|(?:message|text|mail|e-?mail|ping|whatsapp) \\w";
const ORDERS = new RegExp(`(?:^|[,.;:!]\\s*|\\b(?:and|then|yes|yeah|yep|sure|ok|okay|please|now|just|so|also|aur|phir|haan|ha|you|to) )(?:${VERBS})`, "i");
const ORDERS_HI = /\b(?:bhej|hata|mita|bana|daal|dal|laga|bata|bol|likh|rakh|kar|band kar|delete kar)\s?(?:do|dena|o)\b|\bkaro\b|(?:भेज|हटा|मिटा|बना|डाल|लगा|लिख|रख|कर|बता|बोल) ?(?:दो|देना|ो|ओ)|करो/u;
/** Not to do it, and what is to be told to them or looked for. */
const NOT_TO = /\b(?:do not|don'?t|dont|never|not|no|without|mat)\s+(?:\w+ing\b|\w+)|\b(?:tell|show|read|give|let) (?:me|us)\b[^,.;]*?(?=$|[,.;]|\band\b|\bthen\b)|\b\w+ mat (?:kar\w*|karo)\b/gi;
const YES = /^(?:yes|yeah|yep|yup|sure|ok(?:ay)?|do it|go ahead|please do|haan?|ji|theek hai|kar do|हाँ|हां|जी|ठीक है|कर दो)(?![\p{L}\p{M}])/iu;

/** The order after the question: a verb said to Ask, about what was just asked of. */
const THEN_ORDER = new RegExp(`(?:[,;]|\\b(?:and|then))\\s+(?:please |then |also |just )*((?:open|play|download|try|${VERBS})\\b[^,;]*\\b(?:it|them|this|that|these|those|one)\\b.*)$`, "i");
/** …which it is not when the question is about doing it ("how do I crop and share this", "what happens if I log out and delete it", "which key do I press to copy and paste it"). */
const ABOUT_DOING = /^(?:how|why|what (?:happens|does|do|if|would happen)|when should|is it|can i|could i|should i (?!buy|get|pick|choose|take|order|go))\b|\b(?:do|can|could|did|would|if) i\b|\bto \w+(?: \w+)? (?:and|then)\b/;

/** A question whose verbs are somebody else's: a bare "and" after it goes on with what they do. */
const OTHERS_DO = /^(?:who|when|where)\b|^(?:which|what|whose)\b.*\b(?:did|does|do|will|would|can|could|lets?|makes?|helps?|allows?|took|has|have|had)\b/;
/** A question that goes on into an order: the order, "" when there is none ("which of these is cheapest, add it to my cart"). */
export function orderIn(first: string, names: string[] = []): string {
  const said = first.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
  const clean = commandText(first, names);
  if (modeOf(first, names) !== "show" || ABOUT_DOING.test(clean)) return "";
  const m = THEN_ORDER.exec(said.replace(/[?!.]+$/, ""));
  const order = m?.[1]?.trim() ?? "";
  // Two things weighed against each other ("which is safer, delete it or turn it off"), and what somebody else did or does ("when did Rahul
  // finish this and send it"), are the question still.
  if (/\bor\b/.test(order) || (order && /^and\b/.test(m![0]) && !/[,;]\s*$/.test(said.slice(0, m!.index)) && OTHERS_DO.test(clean))) return "";
  return order;
}

/**
 * In a run that began as a question: the orders they have given since, "" when none. "The second one", "tell me what he said" and "no,
 * don't reply" are none. A "yes" to what Ask put to them ("Shall I delete these?") orders that.
 */
export function orderedSince(first: string, turns: Array<{ said?: string; did?: string; note?: string }>, names: string[] = []): string {
  const out: string[] = [orderIn(first, names)].filter(Boolean);
  turns.forEach((t, k) => {
    const said = t.said?.trim();
    if (!said || said === first) return;
    const asked = turns[k - 1]?.did === "ASK" ? turns[k - 1]!.note?.trim() : "";
    if (asked && YES.test(said) && !/\b(?:no|not|don'?t)\b/i.test(said)) out.push(asked);
    const left = said.replace(/[’‘]/g, "'").replace(NOT_TO, " ").replace(/\s+/g, " ").trim();
    if (ORDERS.test(left) || ORDERS_HI.test(left)) out.push(left);
  });
  return [...new Set(out)].join("\n");
}

// ---- an order that needs eyes ------------------------------------------------------------------------------------------

/** Changing how something is, or setting it right. */
const CHANGES = /\b(?:fix|correct|repair|improve|polish|clean up|tidy|sort out|finish|complete|solve|answer|do|fill(?: in| out)?|make|change|move|resize|enlarge|shrink|rotate|flip|crop|align|cent(?:er|re)|straighten|colou?r|recolou?r|brighten|darken|blur|remove|erase|delete|replace|add|put|place|drag|select|pick|choose|click|press|arrange|match|trim|cut|split)\b|\b(?:theek|thik|sahi|bada|chhota|chota|badal|hata|laga|bana|solve|pura|poora)\b.*\b(?:kar|karo|kr|do|de|dena)\b|(?:ठीक|सही|बड़ा|छोटा|बदल|हटा).*(?:कर|दो|करो)/u;
/** Pointed at, and not named: "fix this", "make it look better", "ise theek karo". */
const POINTED_AT = /\b(?:this|these|that one|this one|here|it|ise|isko|isse|yeh?)\b(?!\s+(?:week|month|year|morning|evening|time|e-?mail|mail|message|chat|page|site|website|file|folder|document|doc|pdf|app|window|tab|link|song|video|track|text|sentence|paragraph|word|line|number|person|contact|form|setting|computer|laptop|pc|mac)\b)|(?:इसे|इसको|यह|ये)(?=\s|$)/u;
/** Things with a look and a place, which a list of controls does not have. */
const SEEN = /\b(?:logo|image|picture|photo|drawing|shape|layer|slide|background|foreground|banner|thumbnail|poster|design|layout|clip|timeline|canvas|chart|graph|diagram|icon|arrow|circle|rectangle|square|text ?box|puzzle|captcha|board|piece|colou?rs?|gradient|shadow|border|margin|spacing)\b/;

/** A thing kept somewhere: a file, or one to be found, is no thing on the page. */
const KEPT = /\b(?:folders?|files?|downloads?|documents|desktop|drive|gallery|album|photos app|usb|google|wall ?paper)\b/;

/**
 * The order is about something only a look at the window can place (run.ts sends a `look` first). `clean`: commandText's words.
 * `bare`: the window gives almost nothing to read (no text, no page, hardly a control). A bare "fix this" is about what cannot be read
 * only there: anywhere else the planner has the words in front of it, and looks for itself when it must. An installed app that is
 * refused the picture ends the run, so this asks for one only when there is no other way.
 */
export function orderNeedsEyes(clean: string, bare = false): boolean {
  const c = clean.toLowerCase().replace(/[’‘]/g, "'");
  return CHANGES.test(c) && ((SEEN.test(c) && !KEPT.test(c)) || (bare && POINTED_AT.test(c))) && !/^(?:open|launch|play|search|google|send|message|text|call|remind|schedule|create|write|type|download|install)\b/.test(c);
}
