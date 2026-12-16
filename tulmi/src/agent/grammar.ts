/**
 * THE FREE PATH: commands that need no model at all.
 *
 * "Scroll down", "go back", "undo", "press escape" and "open Slack" have one
 * meaning wherever they are said, so they are answered here, for nothing,
 * before anything is sent anywhere. The rule is that the WHOLE utterance has
 * to be the command once the padding is gone: fillers, a name it was called
 * by, "can you", "please". Anchoring both ends is what keeps "don't scroll
 * down" and "scroll down to the comments and reply" out of it; anything with
 * more in it than the command goes on to the resolver or the model.
 *
 * Also here: whether a run SHOWS or DOES, decided from its first words,
 * whether what they said with text selected is about that text, and whether
 * a question about a picture asks for the long answer.
 */
import type { AgentElement, AgentStepRequest } from "../../../shared/types/api.js";

/** The phone's two only reach the planner from its own Ask, which has no keys
 *  to press: every shortcut here is a computer's. */
export type Platform = AgentStepRequest["platform"];

/** An action the grammar settled, before risk is added. */
export interface GrammarAction {
  kind: "key" | "scroll" | "open";
  keys?: string;
  dir?: "up" | "down" | "left" | "right";
  app?: string;
}

/** Lowercase words, the punctuation commands never need gone. Keeps what a
 *  chord or a channel is spelled with: "+", "#", "@", "'" and ".". */
function plainWords(s: string): string {
  return s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^\p{L}\p{M}\p{N}\s'#@+.-]/gu, " ")
    .replace(/(?<=\S)[.](?=\s|$)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const HEAD_FILLER = /^(?:u+m+|u+h+|uhm+|e+r+m*|h+m+|ok(?:ay)?|so|well|hey|hi|yo|alright|and|now|just|please|pls|kindly|actually)\b[\s,]*/;
const HEAD_ASK = /^(?:can you|could you|would you|will you|can u|could u|i want you to|i'd like you to|i need you to|go ahead and)\b\s*/;
const TAIL = /\s*\b(?:please|pls|thanks|thank you|for me|now|right now|quickly|okay|ok|again)$/;

/**
 * What they said with the padding gone, for matching: "Hey Tailzu, um, can
 * you scroll down please?" is "scroll down". `names` are the names it
 * answers to (its own, and the one they gave it).
 */
export function commandText(said: string, names: string[] = []): string {
  let s = plainWords(said);
  // Longest first, so "x0 bot" goes whole rather than leaving "bot" behind "x0".
  const named = names.map((n) => plainWords(n)).filter(Boolean).sort((a, b) => b.length - a.length).map(escapeRe);
  const NAME = named.length ? new RegExp(`^(?:${named.join("|")})\\b[\\s,]*`) : null;
  for (let i = 0; i < 8; i++) {
    const before = s;
    s = s.replace(HEAD_FILLER, "").replace(HEAD_ASK, "");
    if (NAME) s = s.replace(NAME, "");
    s = s.replace(TAIL, "").trim();
    if (s === before) break;
  }
  return s;
}

/**
 * A question or a request to be shown, by its first words. Questions in
 * English open with the question; in Hinglish the question word comes late,
 * so those are found anywhere. A question mark after a sentence that does not
 * open as a polite request counts too. When in doubt this says "show", which
 * is the safe side: a show run never acts.
 */
const SHOW_OPENING = /^(?:where|how|what|whats|what's|why|which|who|whose|when|is there|are there|is it|is this|is that|does|do i|do you|did|can i|could i|should i|am i|show me|point|find|locate|explain|tell me|help me (?:find|understand)|i can'?t find|i cannot find|i don'?t see|i do not see|look for|wheres|where's|hows|how's)\b/;
const SHOW_ANYWHERE = /\b(?:kahan|kahaan|kaha|kidhar|kaise|kaisa|kyun|kyu|kaun sa|kaunsa)\b|कहाँ|कहां|किधर|कैसे|क्यों|कौन सा/u;
// "Hey X0 Bot, could you…": a name of two words, the second "bot", is still the name.
const POLITE_REQUEST = /^(?:\W*)(?:hey\s+\S+(?:\s+bot)?[\s,]+)?(?:please\s+)?(?:can|could|would|will) (?:you|u)\b/i;

/** The rules above as the desktop's own copy of them takes them (resolver.js, via the bootstrap's
 *  desktop.agent.grammar), so the two are one source and cannot drift. */
export const GRAMMAR_RULES = {
  headFiller: HEAD_FILLER, headAsk: HEAD_ASK, tail: TAIL,
  showOpening: SHOW_OPENING, showAnywhere: SHOW_ANYWHERE, politeRequest: POLITE_REQUEST,
} as const;

/**
 * WORDS ASKED FOR, NOT A TASK: "write me a poem about rain", "give me three names for a cat", "make up a story". These want words back,
 * and on a computer with no text box waiting for them the answer is the words, said in the card — not the planner hunting for a field to
 * type them into (it put a poem into a document's Title field). Things that are SENT — an email, a message, a reply, a post — are not
 * here: writing one is a task. A place named ("here", "in this", "into the doc") keeps it a task too: they said where it goes.
 */
const WORDS_ASKED = /^(?:write|compose|draft|make up|give me|generate|create|come up with|think of|suggest|tell me)\b.*\b(?:poem|poems|story|stories|joke|jokes|essay|summary|haiku|limerick|song|lyrics|paragraph|quote|quotes|names?|ideas?|recipe|speech|riddle|facts?|definition|explanation|slogan|tagline|caption|toast|wish(?:es)?|list)\b/;
const PLACE_NAMED = /\b(?:here|in (?:this|the|it|my)|into|reply|respond|type it|paste)\b/;

/** Words asked for, with no place named for them (WORDS_ASKED above). The caller also checks no text box is waiting. */
export function wantsWords(said: string, names: string[] = []): boolean {
  const clean = commandText(said, names);
  return WORDS_ASKED.test(clean) && !PLACE_NAMED.test(clean);
}

/**
 * THEY ASKED TO SEE ASK'S CARD: "show me the card", "open the card", "put it on the card", "show it on screen", "card dikhao".
 * A device that keeps the card closed (CardOnDemand) is sent the card at once, before any model (run.ts): the planner was
 * found answering "I can't show a card here" when asked exactly this. Another kind of card named (a credit card, a SIM card, a
 * Trello card) is not Ask's.
 */
const CARD_WANTED = [
  /\b(?:show|open|bring up|pull up|put up|display|see)\b(?:\s+[\w']+){0,3}?\s+(?:the|your|ask'?s|that|this|a)\s+card\b/,
  /\b(?:show|open|bring up|pull up|put up|display|see)\b(?:\s+[\w']+){0,2}?\s+(?:text|answer|answers|written|words|ask'?s|chat)\s+card\b/,
  /\b(?:show|put|write|display|keep|give)\b(?:\s+[\w']+){0,4}?\s+on\s+(?:the\s+|your\s+|a\s+|my\s+)?(?:card|screen)\b/,
  /\bcard\s+(?:dikhao|dikha\s*do|kholo|khol\s*do)\b/,
];
const OTHER_CARD = /\b(?:credit|debit|gift|sim|business|visiting|id|sd|memory|graphics|video|sound|report|trello|playing|greeting|birthday|boarding|loyalty|key|bank|atm|aadhaar|pan|ration|metro)\s+card\b/;
export function wantsCard(said: string, names: string[] = []): boolean {
  const clean = commandText(said, names);
  return CARD_WANTED.some((re) => re.test(clean)) && !OTHER_CARD.test(clean);
}

/**
 * HOW ASK ITSELF SHOULD BEHAVE, SAID TO IT: "don't speak, just show me the text", "make it bigger", "talk to me again",
 * "smaller". Sent to the device as generic `ui` events (run.ts), which Ask's pages carry out (TAILZU-DESKTOP
 * src/agent/guide/ui.js): so a new command of this kind is this file and those pages, never an app release.
 *   voice  { off }     no voice (its answers written on the card) / its voice again
 *   text   { step }    the card's words a size bigger (1), smaller (-1), or back to normal (0)
 *   card              the card open
 * A voice turned off also opens the card: written is the only way the answer can be had then.
 */
export type UiCommand = { act: "voice"; off: boolean } | { act: "text"; step: 1 | -1 | 0 } | { act: "card" };
const UI_RULES: Array<[RegExp, UiCommand]> = [
  [/\b(?:don'?t|do not|dont|stop|no more|quit)\s+(?:speak(?:ing)?|talk(?:ing)?|reading (?:it )?(?:out|aloud)|saying (?:it|things|anything) (?:out loud|aloud))(?:\s+(?:out loud|aloud|to me))?\b|\b(?:be quiet|keep quiet|stay quiet|quiet please|shut up|go silent|be silent|silent mode|mute (?:yourself|your voice|the voice)|no voice|without (?:the |your |any )?voice|voice off|turn (?:off|down) (?:the |your )?voice|switch off (?:the |your )?voice|text only|only text|just text|in text only|mat bolo|chup raho|bolna band (?:karo|kar do))\b/, { act: "voice", off: true }],
  [/\b(?:speak again|talk again|start (?:speaking|talking) again|talk to me again|speak to me again|voice on|turn (?:on|up) (?:the |your )?voice|switch on (?:the |your )?voice|unmute(?: yourself)?|use (?:your|the) voice(?: again)?|read (?:your answers|it) (?:out|aloud)(?: again)?|bol ke batao|bolo phir se)\b/, { act: "voice", off: false }],
  [/\b(?:make|turn|set|put)\s+(?:it|that|the text|the card|the words|the font|the answer|the answers|the responses?|text|everything|them)\s+(?:a (?:bit|little) |much )?(?:bigger|larger|huge|large)\b|\b(?:bigger|larger) (?:text|font|words|letters|card)\b|\b(?:increase|enlarge) (?:the )?(?:text|font|card|size)(?: size)?\b|\bzoom in\b|\b(?:text|font) (?:size )?(?:up|bigger)\b|\bbada (?:karo|kar do)\b/, { act: "text", step: 1 }],
  [/\b(?:make|turn|set|put)\s+(?:it|that|the text|the card|the words|the font|the answer|the answers|the responses?|text|everything|them)\s+(?:a (?:bit|little) |much )?(?:smaller|tiny|small)\b|\bsmaller (?:text|font|words|letters|card)\b|\b(?:decrease|reduce|shrink) (?:the )?(?:text|font|card|size)(?: size)?\b|\bzoom out\b|\b(?:text|font) (?:size )?(?:down|smaller)\b|\bchhota (?:karo|kar do)\b/, { act: "text", step: -1 }],
  [/\b(?:normal|regular|default|original) (?:text |font )?size\b|\breset (?:the )?(?:text|font|size|zoom)\b/, { act: "text", step: 0 }],
  // A word alone: "bigger", "smaller please".
  [/^(?:a (?:bit|little) |much )?(?:bigger|larger)$/, { act: "text", step: 1 }],
  [/^(?:a (?:bit|little) |much )?smaller$/, { act: "text", step: -1 }],
  [/\b(?:show|give|write|put)\b(?:\s+[\w']+){0,4}?\s+(?:in|as) (?:text|writing)\b|\b(?:write it|written) (?:down|out)\b/, { act: "card" }],
];
/** The commands about Ask itself in what was said, in the order they were said; none, when there are none. */
/** What they said, lower case and plain, before the tidying that drops "again" and "please" from the end. */
const plainOf = (said: string) => said.toLowerCase().replace(/[’`]/g, "'").replace(/[^\p{L}\p{N}'\s]+/gu, " ").replace(/\s+/g, " ").trim();
export function uiCommands(said: string, names: string[] = []): UiCommand[] {
  const clean = commandText(said, names), plain = plainOf(said);
  const found: Array<[number, UiCommand]> = [];
  for (const [re, c] of UI_RULES) { const m = re.exec(plain) ?? re.exec(clean); if (m) found.push([m.index, c]); }
  const out = found.sort((a, b) => a[0] - b[0]).map(([, c]) => c);
  if (out.some((c) => c.act === "voice" && c.off) && !out.some((c) => c.act === "card")) out.push({ act: "card" });
  return out;
}
/** Nothing was said but commands about Ask itself (and the card): no question left for the planner to answer. */
const UI_FILLER = /^(?:\s|,|\.|!|and|also|then|please|pls|just|ok|okay|now|from now on|for now|the|your|responses?|answers?|replies|it|me|instead|thanks|thank you|i want|show|everything)*$/;
export function onlyUiCommands(said: string, names: string[] = []): boolean {
  if (!uiCommands(said, names).length) return false;
  // What is left of it, the commands taken out and tidied as any command is (the name, "hey", "please", "again" go), is nothing
  // but filler: from what they said as it was, or as tidied (a rule for a word alone matches only the tidied one).
  const left = (text: string) => {
    let rest = text;
    for (const [re] of UI_RULES) rest = rest.replace(new RegExp(re.source, "g"), " ");
    for (const re of CARD_WANTED) rest = rest.replace(new RegExp(re.source, "g"), " ");
    rest = commandText(rest.replace(/\s+/g, " ").trim(), names);
    return UI_FILLER.test(rest) || !rest.replace(/\b(?:again|please|hey|x0|bot)\b/g, "").trim();
  };
  return left(plainOf(said)) || left(commandText(said, names));
}

/**
 * A question that goes on into a request: "find my resume and open it", "where's the invoice, move it to Taxes",
 * "show me my screenshots then delete the old ones". Opening as a question, it asks for something to be done after the
 * finding, so it is a command; the safe side still holds for everything else that opens as one.
 */
const THEN_DO = /(?:\b(?:and|then|and then|after that)\b|,)\s*(?:please\s+)?(?:open|launch|move|copy|rename|delete|remove|trash|send|share|email|mail|forward|attach|upload|download|play|start|put|organi[sz]e|sort|tidy|clean|zip|print|save|close|reply|tell|message|text|add|make|create|fix|change|turn|switch|press|click|tap|select|fill|type|write|post|book|schedule|show it|read it)\b/;
/** The same with the joining word lost (commas are gone by now): "where's the invoice, move it to Taxes". */
const DO_IT = /\b(?:open|move|copy|rename|delete|remove|trash|send|share|email|forward|attach|upload|play|put|zip|print|close|reply to)\s+(?:it|them|that|those|these|this one)\b/;
/** "Find" and "look for" a file, folder or thing on the computer: a request to fetch it, not a question about the screen. */
const FETCH = /^(?:find|look for|search for|search|get|fetch|pull up|bring up|dig up)\b.*\b(?:files?|folders?|pdfs?|docs?|documents?|resume|cv|invoices?|receipts?|photos?|pictures?|screenshots?|videos?|songs?|spreadsheets?|sheets?|presentations?|slides|downloads?|reports?|notes|contract|ticket)\b/;

export function modeOf(said: string, names: string[] = []): "show" | "do" {
  const clean = commandText(said, names);
  if ((SHOW_OPENING.test(clean) || SHOW_ANYWHERE.test(clean)) && (THEN_DO.test(clean) || DO_IT.test(clean) || FETCH.test(clean)) && !/^(?:how|why|what|which|who|when)\b/.test(clean)) return "do";
  if (SHOW_OPENING.test(clean) || SHOW_ANYWHERE.test(clean)) return "show";
  if (/\?\s*$/.test(said) && !POLITE_REQUEST.test(said.trim())) return "show";
  return "do";
}

const KEY_WORDS: Record<string, string> = {
  enter: "enter", return: "enter", escape: "escape", esc: "escape", tab: "tab",
  space: "space", spacebar: "space", backspace: "backspace", delete: "delete", del: "delete",
  up: "up", down: "down", left: "left", right: "right", home: "home", end: "end",
  pageup: "pageup", pagedown: "pagedown",
};

function modifierFor(word: string, platform: Platform): string | null {
  switch (word) {
    case "cmd": case "command": return platform === "mac" ? "cmd" : "ctrl";
    case "ctrl": case "control": return "ctrl";
    case "alt": case "option": case "opt": return "alt";
    case "shift": return "shift";
    case "win": case "windows": case "super": case "meta": return platform === "mac" ? "cmd" : "win";
    default: return null;
  }
}

/** "control shift t" → "ctrl+shift+t"; null when it is not a chord. */
export function spokenChord(words: string, platform: Platform): string | null {
  const tokens = words
    .replace(/\bpage (up|down)\b/g, "page$1")
    .replace(/\b(?:the|key|keys|button|arrow|plus)\b/g, " ")
    .split(/[\s+]+/)
    .filter(Boolean);
  if (!tokens.length || tokens.length > 4) return null;
  const mods: string[] = [];
  for (const t of tokens.slice(0, -1)) {
    const m = modifierFor(t, platform);
    if (!m) return null;
    if (!mods.includes(m)) mods.push(m);
  }
  const last = tokens.at(-1)!;
  const key = KEY_WORDS[last] ?? (/^(?:[a-z0-9]|f(?:[1-9]|1\d|2[0-4]))$/.test(last) ? last : null);
  if (!key) return null;
  return [...mods, key].join("+");
}

/**
 * Apps and sites people open by these names, wherever they are (the desktop maps each to what it is installed as,
 * apps.js), unless the screen itself has something called that (labelsSay). No word an app uses for its own parts
 * ("settings", "files", "mail"): "open settings" in Slack is Slack's, and stays the model's to read.
 */
const KNOWN_OPEN = new Set([
  "system settings", "system preferences", "control panel", "file explorer", "finder",
  "task manager", "activity monitor", "terminal", "command prompt", "calculator", "notepad", "app store", "microsoft store",
  "chrome", "google chrome", "safari", "firefox", "edge", "brave", "vs code", "vscode", "visual studio code", "word", "excel", "powerpoint",
  "outlook", "teams", "zoom", "slack", "discord", "spotify", "whatsapp", "telegram", "notion", "figma", "obs", "vlc", "steam",
  "youtube", "gmail", "netflix", "google drive", "google docs", "google sheets", "google meet", "instagram", "facebook", "twitter",
  "linkedin", "reddit", "github", "chatgpt", "claude", "amazon", "flipkart", "wikipedia", "whatsapp web", "prime video", "hotstar",
]);

/** Words that make "open X" about something on this screen, not an app. */
const ON_SCREEN = /(?:^|\s)(?:the|this|that|these|those|my|a|an|new|menu|tab|tabs|button|panel|settings|preferences|options|file|files|folder|link|page|window|dialog|channel|chat|message|messages|thread|conversation|inbox|email|mail|item|list|sidebar|section|it)(?:\s|$)/;

const titleCase = (s: string) => s.replace(/(^|\s)(\p{L})/gu, (_m, sp: string, c: string) => sp + c.toUpperCase());

function labelsSay(name: string, elements: AgentElement[]): boolean {
  const n = ` ${name} `;
  return elements.some((e) => e.label && ` ${plainWords(e.label)} `.includes(n));
}

/**
 * The grammar's answer for a cleaned utterance, or null. `elements` is the
 * screen, read only to keep "open export" (a menu right there) from becoming
 * an app called Export.
 */
export function grammar(clean: string, platform: Platform, elements: AgentElement[] = []): GrammarAction | null {
  let m = /^(launch|switch to|open|open up|start|go to|take me to|bring up) (.+)$/.exec(clean);
  if (m) {
    let name = m[2]!.replace(/\s+(?:app|application|website|site|on my (?:computer|laptop|pc|mac))$/, "").trim();
    // "open my Spotify", "open the calculator": the app, when the name after it is one people open.
    const bare = name.replace(/^(?:my|the|up)\s+/, "");
    const named = KNOWN_OPEN.has(bare);
    if (named) name = bare;
    if (!name || name.split(" ").length > 4 || /^[#@]/.test(name)) return null;
    // "Launch" and "switch to" only ever name an app. "Open" (and "start", "go to") name a thing on the screen just as
    // often, and that is the resolver's or the model's, unless it is an app or site everyone opens by that name and the
    // screen has nothing called that.
    if (m[1] !== "launch" && m[1] !== "switch to") {
      if (labelsSay(name, elements)) return null;
      if (!named && (m[1] !== "open" || ON_SCREEN.test(name))) return null;
    }
    return { kind: "open", app: titleCase(name) };
  }

  m = /^scroll(?: (?:back|the page|this|this page|the list|it))? (?:to the )?(up|down|left|right|top|bottom)(?: (?:a bit|a little|a little bit|a lot|some|more|of the page))?$/.exec(clean);
  if (m) {
    const d = m[1]!;
    return { kind: "scroll", dir: d === "top" ? "up" : d === "bottom" ? "down" : (d as GrammarAction["dir"]) };
  }

  if (/^(?:go )?back(?: a page| one page)?$/.test(clean)) {
    return { kind: "key", keys: platform === "mac" ? "cmd+[" : "alt+left" };
  }
  if (/^(?:go )?forward(?: a page| one page)?$/.test(clean)) {
    return { kind: "key", keys: platform === "mac" ? "cmd+]" : "alt+right" };
  }
  if (/^undo(?: (?:that|it|this|the last (?:thing|change)))?$/.test(clean)) {
    return { kind: "key", keys: platform === "mac" ? "cmd+z" : "ctrl+z" };
  }
  if (/^redo(?: (?:that|it|this))?$/.test(clean)) {
    return { kind: "key", keys: platform === "mac" ? "cmd+shift+z" : "ctrl+y" };
  }

  m = /^(?:press|hit|push) (.+)$/.exec(clean);
  if (m) {
    const keys = spokenChord(m[1]!, platform);
    if (keys) return { kind: "key", keys };
  }
  return null;
}

/** The grammar action as the line the device will report back as `did`. */
export function grammarLine(a: GrammarAction): string {
  if (a.kind === "key") return `KEY ${a.keys}`;
  if (a.kind === "scroll") return `SCROLL ${a.dir}`;
  return `OPEN ${a.app}`;
}

/**
 * Said with text selected, is this about the text? "Make this shorter",
 * "rewrite it", "bullet points", "translate to Hindi", "fix the grammar". Then
 * the writer rewrites the selection and the model is never asked.
 */
const ABOUT_THE_TEXT = /\b(?:make (?:this|it|that|them)|rewrite|re-write|reword|rephrase|shorter|longer|shorten|lengthen|condense|expand (?:this|it|on)|bullet(?:ed)?(?: points?| list)?|numbered list|translate|fix (?:the |my |this |its |any )?(?:grammar|spelling|typos?|punctuation|wording)|proofread|correct (?:this|it|the grammar|the spelling)|more (?:formal|casual|polite|friendly|professional|concise|direct)|less (?:formal|casual|harsh|wordy)|summari[sz]e|simplify|turn (?:this|it|that) into|in (?:hindi|english|hinglish|spanish|french|german|marathi|tamil|telugu|bengali|gujarati|punjabi|urdu|arabic|japanese|chinese|portuguese))\b/;
export function aboutTheText(clean: string): boolean {
  return ABOUT_THE_TEXT.test(clean);
}

/**
 * Asked about a picture, do they want the long answer? "Step by step", "in
 * detail", "walk me through it", "explain this equation properly", "show
 * your working". Then the picture path's deep ladder answers, with room for
 * a worked answer; otherwise it is the short one, a few sentences.
 *
 * "Explain … properly" may have the thing and a few words between ("explain
 * this graph to me fully"); "explain more" may not, so "explain the more
 * common case" is the short answer it reads as.
 */
const IN_DETAIL = /\b(?:step[- ]by[- ]step|(?:in|with) (?:more |full |great |a lot of |all the )?(?:details?|depth)|(?:more|full) details?|detailed|in depth|(?:walk|talk|take) (?:me |us )?through|break (?:it|this|that) down|explain (?:[\p{L}\p{N}'-]+ ){0,4}?(?:fully|properly|in full|thoroughly|completely)|explain (?:(?:it|this|that|them) )?more\b(?! than)|explain (?:each|every) step|full explanation|show (?:me )?(?:the |your |all the )?(?:working|work|steps))\b/iu;
export function wantsDetail(said: string): boolean {
  return IN_DETAIL.test(plainWords(said));
}
