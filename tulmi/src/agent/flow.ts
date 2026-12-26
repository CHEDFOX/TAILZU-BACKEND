/**
 * ASK'S FLOW, DECIDED HERE (AgentFlow, the `flow` event; docs in shared/types/api.ts).
 *
 * The desktop used to decide how a run goes on its own: whether the card listens again after an answer, how long it
 * waits, whether a command's ordinary steps need a yes, whether to look at a clip or a picture first, whether an ASK's
 * answer opens the microphone. Those are product decisions, so they are made here, from the question's words, the app
 * and config (AGENT_FLOW_*), and sent to a desktop that asked for them. Safety floors stay on the device.
 *
 * Media is decided by readable word rules, ported from the desktop (resolver.js isVisualQuestion, run/video.js
 * wantsClip): a question about something MOVING in a player, or naming a video, is a clip; one about something DRAWN
 * (this equation, the chart, "what's this?") is a picture. A video or a chart is one only when it is pointed at: "best films of 2025" is about none here. wantsSight is wider than those two: "look at my screen", how a
 * thing looks, a thing that flickers, "and the other one?" after a picture. Anything else, and every order, goes to the
 * planner with the words, which is told it has seen nothing yet and may still ask to look (prompt.ts sightNote).
 * The window's title never comes here, so a player is known by the app's label ("VLC", "Chrome: YouTube").
 */
import type { AgentFlow, AgentStepRequest } from "../../../shared/types/api.js";
import { commandText, modeOf, wantsWords } from "./grammar.js";

/** The policies, from config (flowPolicy) or a test. */
export interface FlowPolicy {
  /** Kinds of answer after which a conversation listens again: question, command, words, picture. */
  listenAfter: ReadonlySet<string>;
  idleMs: number;
  /** A command is their yes for what it asks for: only money, what cannot be undone and what they did not ask for still ask (risk.ts). */
  trustCommands: boolean;
  /** Ask the device for a clip or a picture when the words want one. */
  media: boolean;
  /** Look whenever the question is about how the screen looks (wantsSight), not only at a named picture or video. */
  sight: boolean;
  clipSeconds: number;
  players: readonly string[];
  /** "" leaves it to the device. */
  askReplyMic: "" | "open" | "key";
}

export const PLAYERS: readonly string[] = [
  "VLC", "QuickTime Player", "IINA", "mpv", "Infuse", "Elmedia", "Movist", "Media Player", "Movies & TV", "Films & TV",
  "Windows Media Player", "PotPlayer", "MPC-HC", "MPC-BE", "KMPlayer", "GOM Player", "SMPlayer", "Kodi", "Plex",
  "YouTube", "Netflix", "Prime Video", "Disney+", "Hulu", "Max", "Twitch", "Vimeo", "TikTok", "Dailymotion",
];

const list = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);

export function flowPolicy(cfg: {
  AGENT_FLOW_LISTEN_AFTER: string; AGENT_FLOW_IDLE_MS: number; AGENT_FLOW_TRUST_COMMANDS: boolean;
  AGENT_FLOW_MEDIA: boolean; AGENT_FLOW_SIGHT: boolean; AGENT_FLOW_CLIP_SECONDS: number; AGENT_FLOW_VIDEO_APPS: string; AGENT_FLOW_ASK_REPLY_MIC: string;
}): FlowPolicy {
  const mic = cfg.AGENT_FLOW_ASK_REPLY_MIC;
  return {
    listenAfter: new Set(list(cfg.AGENT_FLOW_LISTEN_AFTER).map((k) => k.toLowerCase())),
    idleMs: cfg.AGENT_FLOW_IDLE_MS,
    trustCommands: cfg.AGENT_FLOW_TRUST_COMMANDS,
    media: cfg.AGENT_FLOW_MEDIA,
    sight: cfg.AGENT_FLOW_SIGHT,
    clipSeconds: cfg.AGENT_FLOW_CLIP_SECONDS,
    players: cfg.AGENT_FLOW_VIDEO_APPS.trim() ? list(cfg.AGENT_FLOW_VIDEO_APPS) : PLAYERS,
    askReplyMic: mic === "open" || mic === "key" ? mic : "",
  };
}

// ---- a question about a picture (desktop resolver.js isVisualQuestion) ---------------------------------------------

const VISUAL_NOUNS = [
  "equations?", "formula[es]?", "integrals?", "derivatives?", "matri(?:x|ces)", "graphs?",
  "(?:bar |pie |line )?charts?", "plots?", "diagrams?", "figures?(?! out\\b)", "pictures?", "pics?", "images?",
  "photos?", "photographs?", "screenshots?", "drawings?", "sketch(?:es)?", "illustrations?",
  "infographics?", "flow ?charts?", "schematics?", "maps?", "memes?", "logos?", "icons?", "handwriting",
  "paintings?", "artworks?", "visuali[sz]ations?", "curves?", "histograms?", "geometry", "triangles?",
  "symbols?", "(?:maths?|geometry|physics|chemistry) (?:problem|question|sum)s?",
];
/** …unless the noun only names a control: "the image button", "chart settings". */
const UI_AFTER = "(?:button|tab|menu|link|options?|settings?|field|box|toggle|switch|panel|tools?|toolbar|view|mode|type|format|editor|icon|bar|picker|size|file|folder|layer|style|filter)";
/**
 * …and a noun is no picture until it is pointed at: "what is the graph of y = x squared", "best action movies", "how do maps work" are asked
 * of the world, and a look at their screen answers nothing. `noun` is a list of nouns, as a pattern. Pointed at is: this, that, these before it
 * (a word or three between); "the" or "my" before it where the question ends on it or goes on to what it shows or does; it is on the screen or here.
 */
const pointedAt = (noun: string, goesOn = ""): RegExp => new RegExp([
  `\\b(?:this|that|these|those|ye|yeh)(?: [\\w'-]+){0,3}? (?:${noun})\\b(?!\\s+${UI_AFTER}\\b)`,
  `\\b(?:is|iss|us|uss|in|inn) (?:${noun}) (?:ko|ka|ki|ke|me|mein|main|pe|par|se)\\b`,
  `\\b(?:the|my|our|his|her)(?! (?:new|newest|latest|upcoming|best|top|greatest|most)\\b)(?: [\\w'-]+){0,3}? (?:${noun})\\b(?!\\s+${UI_AFTER}\\b)(?=$| (?:show|shows|showing|say|says|saying|mean|means|meaning|look|looks|about|do|does|doing|is|are|has|have|here|above|below|behind|on (?:my|the|this) (?:screen|page|left|right|slide)|in front|again|now|please|kya|ka|ki|ko|me|mein${goesOn})\\b)`,
  `\\b(?:${noun})\\b(?!\\s+${UI_AFTER}\\b).*\\b(?:here|on (?:my|the|this) (?:screen|page|slide)|in front of me|(?:is|are) (?:this|that|these|those|it))\\b`,
  `^(?:what|which|whose) (?:[\\w'-]+ ){0,2}?(?:${noun}) (?:is|are) (?:this|that|these|those|it)\\b`,
  `^(?:describe|read|interpret|analy[sz]e|transcribe|identify|caption|explain|translate|summari[sz]e) (?:the |my )?(?:[\\w'-]+ ){0,2}?(?:${noun})(?=$| (?:for|to|in) )`,
].join("|"));
/** What a picture in front of them is asked about besides ("is the photo real", "why is the graph going down"): not "of", which is of the world. */
const SEEN_SO = "|\\w+ing|real|fake|edited|photoshopped|any|good|bad|ok|okay|nice|right|wrong|correct|clear|blurry|too|so|not|supposed|made|from|in|and|or|actually|really|work|works";
const VISUAL_POINTED = new RegExp(`${pointedAt(VISUAL_NOUNS.join("|"), SEEN_SO).source}|^(?:${VISUAL_NOUNS.join("|")}) (?:me|mein|main|ko|ka|ki|samjhao|samjha do|dekho)\\b`);
/** Two numbers, a power, a variable squared: the sum itself, in words. */
const HAS_NUMBERS = /\d.*\d|\b(?:x|y|z) ?(?:\^|squared|cubed)|\b(?:square|cube) root of \d/;
const ABOUT_A_PICTURE = /^(?:describe|read|interpret|analy[sz]e|summari[sz]e|break down|walk me through|go through|transcribe|identify|translate|caption)\b|\b(?:samjhao|samjhaiye|samjha do|batao|bataiye)\b/;
const SOLVE = /\b(?:solve|integrate|differentiate|factori[sz]e|evaluate|calculate|compute|work (?:this|that|it) out|what(?:'s| is) the (?:answer|solution|value of|derivative|integral)|find (?:x|y|z|the (?:value|derivative|integral|area|slope|roots?|answer|solution)))\b/;
const JUST_THIS = /^(?:(?:what(?:'s| is| are)|whats) (?:this|that|these|those|it|here|on (?:my|the) screen|in (?:this|the) (?:picture|image|photo))|what am i (?:looking at|seeing)|(?:what(?:'s| is)|whats) (?:going on|happening) (?:here|on (?:my|the) screen)|who(?:'s| is| are) (?:this|that|these|those)|what do you see|describe (?:this|that|it|what you see|the screen)|look at (?:this|that)|can you see (?:this|that)|yeh? (?:kya|kaun) (?:hai|he|h))$/;
/** Finding, pressing or changing something: the tree answers it, however pictorial its name. */
export const FIND_OR_ACT = /^(?:where|wheres|find|locate|look for|point|click|press|tap|hit|select|choose|open|close|go to|scroll|show me (?!what|how|why)|help me find|i can'?t find|i cannot find|i don'?t see|turn|switch|enable|disable|delete|remove|send|share|save|download|upload|copy|paste|insert|add|crop|resize|rotate|move|drag)\b/;
const FIND_THE_ANSWER = /^find (?:x|y|z|the (?:value|derivative|integral|area|slope|roots?|answer|solution))\b/;
const PUT_IT = /(?:^|\b(?:and|then) )(?:then )?(?:type|write(?! out\b)|put|paste|fill(?: in)?|enter|send|reply|insert|post|submit)\b/;
/** How to do something TO a picture in this app: about controls, not what it shows. */
export const HOW_TO_DO = /^(?:how (?:do|can|could|would|should|did) (?:i|you|we|one)|how to|can i|could i|should i|is (?:there|it possible) (?:a way )?to|what happens (?:if|when) i)\s+(?:\w+\s+)?(?:insert|add|make(?! sense)|create|draw|change|edit|crop|resize|rotate|flip|delete|remove|save|export|import|upload|download|attach|replace|copy|paste|move|hide|print|share|send|format|align|embed|rename|duplicate|update|put|turn|set)\b/;

export function isVisualQuestion(said: string, names: string[] = []): boolean {
  const clean = commandText(said, names);
  if (!clean) return false;
  if (FIND_OR_ACT.test(clean) && !FIND_THE_ANSWER.test(clean)) return false;
  if (PUT_IT.test(clean) && modeOf(said, names) === "do") return false;
  // A sum said out loud ("what's the answer to 12 times 9") has its numbers in it already.
  if (JUST_THIS.test(clean) || (SOLVE.test(clean) && !HAS_NUMBERS.test(clean))) return true;
  if (HOW_TO_DO.test(clean)) return false;
  if (!VISUAL_POINTED.test(clean)) return false;
  return modeOf(said, names) === "show" || ABOUT_A_PICTURE.test(clean);
}

// ---- a question about something moving (desktop run/video.js wantsClip) --------------------------------------------

const VIDEO_NOUN = "videos?|clips?|movies?|films?|footage|trailers?|reels?|livestreams?|live ?streams?|gifs?|animations?|cartoons?|episodes?|vlogs?";
const VIDEO_NAMED = new RegExp(`\\b(?:${VIDEO_NOUN})\\b`);
const VIDEO_POINTED = pointedAt(VIDEO_NOUN);
/** What goes on over time; only in a player (in a chat, "what's happening?" is about words). */
const MOTION = /\b(?:what(?:'s| is| was|s) (?:happening|going on|playing)|what (?:just )?happened|what(?:'s| is) (?:he|she|it|they) doing|what are (?:they|these|those|people) doing|watch (?:this|that|it)|who(?:'s| is| are) (?:speaking|talking|singing|playing)|what (?:are|is|did) (?:they|he|she) (?:saying|say|singing)|what (?:song|music|language) is (?:this|that|playing))\b/;
/** Films and videos in general, asked for in front of a player too: "best movies of 2025", "recommend a film". */
const OF_THE_WORLD = /\b(?:best|top|good|great|similar|recommend|suggest|popular|latest|new|upcoming|other|more|any|some|which|list|names?)\b/;
const ABOUT = /^(?:describe|explain|summari[sz]e|analy[sz]e|interpret|break down|walk me through|go through|transcribe|translate|identify|tell me about)\b/;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The app's label names a player: a whole word or phrase of it, so "Max" is the player and "Maxwell's notes" is not. */
export function isPlayer(app: string, players: readonly string[] = PLAYERS): boolean {
  const names = players.map((p) => p.trim()).filter(Boolean);
  if (!names.length) return false;
  return new RegExp(`(?:^|[^\\p{L}\\p{N}])(?:${names.map(escapeRe).join("|")})(?=$|[^\\p{L}\\p{N}])`, "iu").test(app);
}

/** Never for an order, nor for finding a control or how to do something. */
export function wantsClip(said: string, app: string, names: string[] = [], players: readonly string[] = PLAYERS): boolean {
  const clean = commandText(said, names);
  if (!clean) return false;
  if (modeOf(said, names) !== "show" && !ABOUT.test(clean)) return false;
  if (FIND_OR_ACT.test(clean) || HOW_TO_DO.test(clean)) return false;
  // The one playing, not films in general: "what's a good movie for tonight" started a recording of their screen.
  if (VIDEO_POINTED.test(clean)) return true;
  if (!isPlayer(app, players)) return false;
  if (VIDEO_NAMED.test(clean) && !OF_THE_WORLD.test(clean)) return true;
  return MOTION.test(clean) || isVisualQuestion(said, names);
}

// ---- a question only the eyes can answer ----------------------------------------------------------------------------

/** "Look at my screen", "take a screenshot and tell me…", "what do you see on my screen", in any wording: always a look. */
const SCREEN = "(?:my |the |this |our )?(?:whole |current )?(?:screen|display|monitor|desktop|window)";
const LOOK_AT_IT = new RegExp([
  `^(?:(?:take|have) a (?:quick |good |close |closer |proper )?look|look|see|check|describe|analy[sz]e)(?: at| on| closely at)? ${SCREEN}(?=$|[,;.]| (?:and|then|please|now|right now|again|for me|to (?:see|tell|find|check)|closely|carefully)\\b)`,
  "^(?:(?:take|have) a (?:quick |good |close |closer |proper )?look|look|see)(?: at)?(?: (?:this|that|here|it|these|those))?(?: (?:and|then) (?:tell|say|explain|help|describe)\\b.*)?$",
  "^(?:what's|whats|what is) (?:wrong|off|different|weird|missing) (?:here|with (?:this|that|it))$",
  "\\b(?:take|grab|get|use|capture) (?:a |an |the )?(?:screen ?shot|screen ?grab|(?:picture|photo|image) of (?:my|the) screen)\\b.*\\b(?:tell (?:me|us)|explain|describe|see (?:what|why|if|how)|say (?:what|why)|help (?:me|us)|check (?:what|why|if|how|whether)|read|analy[sz]e)\\b",
  `\\b(?:what|whats|what's|anything|something)\\b.*\\b(?:on|in|with) ${SCREEN}(?: (?:now|right now|here))?$`,
  "\\bscreen (?:pe|par|pr|mein|me|main)\\b.*\\b(?:kya|kaun|kaisa|kaisi|dikh\\w*)\\b", "\\bscreen (?:ko )?dekh", "\\b(?:ye|yeh|isko|ise|isse|idhar) dekh(?:o|iye|na|ke|kar)?\\b", "\\b(?:isme|is me|is mein|ismein) kya (?:galat|gadbad|dikh)",
  "(?:स्क्रीन|फोटो|फ़ोटो|तस्वीर|चित्र).*(?:क्या|कौन|कैस|देख|दिख)", "(?:यह|ये|इसमें|इस में) (?:क्या|कौन)", "(?:इसे|यह|ये|इधर) देख",
].join("|"), "u");
/** The same, over some seconds. */
const WATCH_IT = new RegExp(`^watch (?:(?:this|that|it|${SCREEN})(?: closely)?(?=$|[,;]| (?:and|then|for me|with me)\\b)|closely|what|how)|\\b(?:record|recording|film) (?:of )?${SCREEN}\\b.*\\b(?:tell (?:me|us)|explain|describe|see (?:what|why|if|how)|say (?:what|why)|help (?:me|us)|find out)\\b`);

/** How something looks. Beside a word that points at the screen (POINTS_AT), so a question about colours in general is not one. */
const APPEARANCE = new RegExp(`\\b(?:${[
  "colou?rs?", "colou?red", "shades?", "highlighted", "layouts?", "align(?:ed|ment)", "mis-?aligned", "spacing", "overlap(?:s|ping)?", "cut off",
  "fonts?", "typeface", "slides?", "blurr?y", "pixelated", "crowded", "cluttered", "messy", "visible", "readable", "legible",
  "squiggl(?:e|y)", "wavy", "wearing",
  "looks? (?:good|bad|ok|okay|right|wrong|nice|better|best|worse|weird|odd|off|strange|fine|like|clean|real|fake|broken|professional|too)", "looking (?:good|bad|at)",
  "(?:kaisa|kaisi|kaise) (?:lag|dikh)\\w*",
].join("|")})\\b(?!\\s+${UI_AFTER}\\b)`);
/** Words with a meaning of their own that has nothing to see in it: only right after a word that points at one. */
const POINTED = new RegExp(`\\b(?:this|that|these|those|ye|yeh)(?: \\w+){0,2} (?:gaps?|designs?|outfit|dress|shirt|background|shapes?|patterns?|traffic|rang)\\b(?!\\s+${UI_AFTER}\\b)|\\b(?:gap|pattern|shape) here\\b|\\bis there traffic (?:on|in) (?:this|that)\\b|\\bwhich way\\b.*\\b(?:this|here)\\b`);
const HOW_IT_LOOKS = /\b(?:how|does|do|did|which)\b.{0,60}\blooks?\b(?! (?:up|for|into|after|forward|back|ahead)\b)/;
/** …and what is asked of a week, a market or the weather is not a look of theirs. */
const NOT_SEEN = /\b(?:weeks?|months?|year|today|tomorrow|tonight|yesterday|morning|evening|schedule|calendar|diary|slot|market|stocks?|weather|forecast|future|budget|economy|\d{1,2} ?(?:am|pm))\b/;
const COLOURED = /\b(?:this|that|these|those|it|here)\b.*\b(?:red|green|blue|yellow|orange|purple|pink|gr[ae]y|black|white|brown)\b/;
const POINTS_AT = /\b(?:this|that|these|those|the|my|here|it|i|he|she|they|his|her|their|ye|yeh|is|iska|iski)\b/;
/** "Who's the guy on the left", "what kind of plant is this", "what's this blue line". Not a thing the window says in words. */
const IN_WORDS = "(?:app|application|site|website|page|file|folder|document|doc|error|code|function|language|word|message|email|setting|button|day|time|version)";
const WHO_OR_WHAT = new RegExp([
  "^(?:who|whos|who's)(?: is| are)? (?:this|that|these|those|he|she|they|the (?:guy|man|woman|lady|girl|boy|kid|person|people|actor|actress|player|character|one)(?=$| (?:on|at|behind|next|wearing|holding|standing|sitting|here|there|in (?:the|this|that|a|an|my|front)|with (?:the|a|an|his|her))\\b))",
  `^(?:what|which) (?!${IN_WORDS}\\b)(?:\\w+ ){1,5}(?:is|are) (?:this|that|these|those|it)$`,
  "^(?:what's|whats|what is|what are) (?:this|that|these|those) (?:\\w+ ){0,3}(?:thing|line|mark|shape|dot|light|sign|circle|arrow|symbol|spot)s?\\b",
  "^(?:which|what) (?:line|row|cell|column|slide|piece|card|tile)s? (?:am i|is highlighted|are highlighted|should i|do i|is selected|are selected)\\b",
].join("|"));
/** Something in a picture on the screen, which no list of controls can place. */
const IN_A_PICTURE = /\bin (?:this|that|the|my) (?:picture|pic|image|photo|photograph|drawing|painting|map|diagram|chart|graph|scene)\b/;

/** What only shows over time, in any app. */
const MOVES = /\b(?:flicker\w*|glitch\w*|stutter\w*|jitter\w*|lag(?:s|gy|ging)|janky?|jumps|jumping|jumpy|flash(?:es|ing)|blink(?:s|ing)|shak(?:es|ing|y)|spinning|bouncing|keeps? (?:moving|scrolling|freezing|loading|reloading|changing)|(?:is|are|isn't|was|run(?:s|ning)?|play(?:s|ing)?|scroll(?:s|ing)?)\b.{0,24}\bsmooth(?:ly)?$|(?:this|that) (?:\w+ )?transition|loading\b.{0,24}\bstuck|is (?:it|this) (?:stuck|frozen|loading))\b/;
/** …and what goes on in what plays (a player, a feed): besides MOTION. */
const PLAYS = /\b(?:how (?:did|does|do|is) (?:he|she|they|it)|what(?:'s| is| did| does| are) (?:he|she|they|this guy|the guy) (?:just )?\w+|was (?:that|it) (?:an? |out|in|real)|who(?:'s| is) winning|who (?:won|scored)|follow what|what (?:just )?happened|(?:kya|kaun) .*\b(?:raha|rahi|rahe)\b)/;
/** Feeds, where a film plays among words: only what goes on in it is a clip. */
export const FEEDS: readonly string[] = ["Instagram", "Facebook", "Snapchat", "Hotstar", "JioCinema", "JioHotstar", "SonyLIV", "ZEE5", "Reddit"];
/** Calls: a still, never a clip. Other people's voices are in it, and they were not asked. */
export const CALLS: readonly string[] = ["Zoom", "Microsoft Teams", "Teams", "Google Meet", "Meet", "Webex", "FaceTime", "Skype", "Discord"];

/** A sentence that asks, though it does not open as one ("is my slide…", "was that a foul"), or says what is wrong ("this layout is broken"). */
const ASKS = /^(?:is(?! (?:\S+ ){1,3}(?:ko|ka|ki|ke|pe|par|me|mein|se)\b)|are|isn't|was|were|am|has|have|does|do (?:they|these|those|we|you)(?! (?:in|to|with|as|again)\b)|did|any(?! (?:chance|way)\b)|why|what|whats|who|whos|how|which|(?:can|will)(?! (?:you|we|i)\b)|should|do i|follow)\b|\b(?:kya|kaun|kaunsa|kaisa|kaisi|kaise|kyun|kyu|kahan)\b|क्या|कैस|कौन|क्यों/u;
const TELLS = /^(?!.*\b(?:should|needs? to|must|has to|have to|ought)\b)(?:it's|there(?:'s| is| are)|(?:this|that|these|those|the|my|it|its|something|everything)\b.*?\b(?:is|are|isn't|aren't|was|were|has|have|keeps?|looks?|seems?|got|went|hai|h|what|why|who|which)|\S+ (?:kya|kyun|kyu|kaun|kaisa|kaisi))\b/;
/** …and then asks for something to be done: a task, which has eyes of its own. */
const THEN_DO = /(?:\b(?:and|then|so)|[,;.])\s+(?:please\s+|can you\s+|then\s+)*(?:fix|change|make|click|press|tap|open|close|move|delete|remove|send|type|write|put|paste|fill|reply|post|add|edit|update|save|set|turn|go to|select|choose|replace|rename|resize|do it)\b|\b(?:fix|change|move|delete|remove|send|undo|replace) (?:it|this|that|them)$/;
/** The same in Hinglish and Hindi, where the order comes last: "is photo ko delete kar do". (Not "batao", "samjhao": those ask.) */
const KAR_DO = /\b(?:(?:kar|bhej|likh|de|bhar|daal|laga|hata|bana|badal|khol|chala|rakh|bol) ?(?:do|dena|dijiye|dijiyega)|karo|kijiye|bhejo|likho|bharo|daalo|dalo|lagao|hatao|banao|badlo|kholo|chalao|dabao|dikhao)\b|(?:कर|भेज|लिख|दे|भर|डाल|लगा|हटा|बना|बदल|खोल|दिखा) ?(?:दो|देना|दीजिए|दीजिये)|करो|कीजिए|भेजो|लिखो|भरो|हटाओ|बनाओ|बदलो|खोलो|दबाओ|दिखाओ/u;
/** Goes on from the turn before: "and the left one?", "what about now". */
const GOES_ON = /^(?:and|but|so|also|what about|how about|what else|aur)\b|\b(?:other|left|right|top|bottom|first|second|third|next|last|same) one\b|\b(?:now|again)$/;

/**
 * What to look at for this question: a clip, a picture, or "" when the words may do (the planner can still ask: prompt.ts sightNote).
 * `before`: the question before it in this conversation, asked in the same app: one that goes on from a look is looked at too.
 */
export function wantsSight(said: string, app: string, names: string[] = [], players: readonly string[] = PLAYERS, before = ""): "clip" | "picture" | "" {
  const clean = commandText(said, names).toLowerCase().replace(/[’‘]/g, "'").replace(/[?!.\s]+$/, "");
  if (!clean) return "";
  if (wantsClip(said, app, names, players)) return "clip";
  if (isVisualQuestion(said, names)) return "picture";
  if (THEN_DO.test(clean) || KAR_DO.test(clean)) return "";
  if (WATCH_IT.test(clean)) return "clip";
  if (LOOK_AT_IT.test(clean)) return MOVES.test(clean) ? "clip" : "picture";
  if (IN_A_PICTURE.test(clean) && !HOW_TO_DO.test(clean) && /^(?:where|wheres|where's|find|locate|point|show me|is|are|how many|can|do|does|spot|what|who|which)\b/.test(clean)) return "picture";
  if (FIND_OR_ACT.test(clean) || HOW_TO_DO.test(clean) || (PUT_IT.test(clean) && modeOf(said, names) === "do")) return "";
  const asks = modeOf(said, names) === "show" || ASKS.test(clean);
  if (asks && (isPlayer(app, players) || isPlayer(app, FEEDS)) && (MOTION.test(clean) || PLAYS.test(clean))) return "clip";
  if (asks && isPlayer(app, CALLS) && (MOTION.test(clean) || PLAYS.test(clean))) return "picture";
  if ((asks || TELLS.test(clean)) && POINTS_AT.test(clean)) {
    if (MOVES.test(clean)) return "clip";
    if (!NOT_SEEN.test(clean) && (APPEARANCE.test(clean) || HOW_IT_LOOKS.test(clean) || COLOURED.test(clean) || POINTED.test(clean))) return "picture";
  }
  if (WHO_OR_WHAT.test(clean)) return "picture";
  // (A noun a Hinglish question names: "ye photo kaisi hai"; or one not named first: "this icon what is it".)
  if ((asks || (TELLS.test(clean) && /\b(?:what|why|who|which)\b/.test(clean))) && VISUAL_POINTED.test(clean)) return "picture";
  if (before && clean.split(/\s+/).length <= 9 && GOES_ON.test(clean) && wantsSight(before, app, names, players)) return "picture";
  return "";
}

// ---- the decisions ---------------------------------------------------------------------------------------------------

export interface FlowInput {
  req: AgentStepRequest;
  said: string;
  /** The run's first words, which its mode is read from. */
  first: string;
  mode: "show" | "do";
  /** Everything said in the run. */
  all: string;
  names: string[];
  /** The step carried a picture or a clip. */
  media: boolean;
  /** A question that may need going somewhere (intent.ts): run as a request, and still a question in the conversation. */
  either?: boolean;
}

/** What may be asked of the device: what it offered, but never a clip of a private window, nor of a call (CALLS), whoever asks for it. */
export function canShow(req: AgentStepRequest): ("picture" | "clip")[] {
  return (req.flow?.can ?? []).filter((c) => c !== "clip" || (!req.privateWindow && !isPlayer(req.app, CALLS)));
}

/** The step's flow event, for a request that asked for version 1 or later. */
export function decideFlow(p: FlowPolicy, s: FlowInput): AgentFlow {
  const { req } = s;
  const kind = s.media ? "picture" : s.either ? "question" : s.mode === "do" ? "command" : wantsWords(s.first, s.names) ? "words" : "question";
  const listen = p.listenAfter.has(kind);
  const flow: AgentFlow = { v: 1, afterAnswer: listen ? "listen" : "close" };
  if (listen) flow.idleMs = p.idleMs;
  // What they asked for is their yes. Money, what cannot be taken back and what they did not ask for still ask, step by step (risk.ts).
  flow.trusted = p.trustCommands && s.mode === "do";
  // Only at a fresh question: once the run has acted, the screen is not the one the device pictured.
  const can = canShow(req);
  if (p.media && !s.media && !(req.history ?? []).some((t) => t.did)) {
    const last = req.thread?.at(-1);
    const see = p.sight ? wantsSight(s.said, req.app, s.names, p.players, last && (!last.app || last.app === req.app) ? last.asked : "")
      : wantsClip(s.said, req.app, s.names, p.players) ? "clip" : isVisualQuestion(s.said, s.names) ? "picture" : "";
    if (see === "clip" && can.includes("clip")) {
      flow.media = "clip";
      flow.clipSeconds = p.clipSeconds;
    } else if (can.includes("picture") && (see === "picture" || (see === "clip" && p.sight))) flow.media = "picture";   // (one still, where a clip cannot go)
    else flow.media = "none";
  } else if (p.media && p.sight && s.mode === "show" && can.includes("clip") && !(req.history ?? []).some((t) => t.did)
    && wantsSight(s.said, req.app, s.names, p.players) === "clip") {
    // An editor or a game, sent with a still to act on, and asked about what moves in it.
    flow.media = "clip";
    flow.clipSeconds = p.clipSeconds;
  }
  if (p.askReplyMic) flow.askReplyMic = p.askReplyMic;
  return flow;
}
