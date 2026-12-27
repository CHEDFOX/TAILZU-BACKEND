/**
 * WHAT TO MAKE, OR WHAT TO CHANGE, READ OFF THE WORDS (routes/bots/botsTalk.ts, docs/talk-door.md section 3c). No model, so it costs
 * nothing and says the same every time; what it does not catch, the bot itself can still ask for (bots/tools.ts make_media).
 *
 *   song     "make a birthday song for Riya, acoustic"        the first line is the song, the lines under it are its lyrics
 *   film     "make a 10 second video of a chai stall in the rain"
 *   move     "animate it", "bring this photo to life"          a picture to go on from
 *   change   "make it warmer", "cut the first 3 seconds"       something in the talk to change
 *   undo     "undo", "go back to the original"
 *
 * WHAT IS MISSING IS ASKED, ONCE (missing): what a video or a song is about when they gave nothing at all, and a video's shape when neither
 * the words nor where it is going say it. One question, drawn as one card of taps in the talk, and answered as easily by typing or saying
 * it (answered). Anything smaller is chosen for them.
 *
 * Making needs a verb of making and the thing, close together. Changing needs something to change: a file sent with the words, or the
 * last thing made or sent in this sitting. The further back that is, the plainer the words must be. A new picture is pictureAsk.ts's.
 */
import type { ChatTurn, TurnFile } from "./chat.js";

export type MediaKind = "image" | "video" | "sound";

/** The thing the words are about. `near`: sent with these words, or the newest thing in the talk. */
export interface MakeTarget { from: "picture" | "film" | "upload" | "edit"; id: string; kind: MediaKind; sent: boolean; near: boolean }

export type MakeAsk =
  | { do: "song"; words: string; lyrics?: string; instrumental: boolean; seconds?: number }
  | { do: "film"; words: string; seconds?: number; aspect?: string }
  | { do: "move"; words: string; seconds?: number }
  | { do: "change"; words: string }
  | { do: "undo"; to: "last" | "first" };

const MAKE = String.raw`(?:make|create|generate|produce|design)`;
const SONG_THING = String.raw`(?:song|jingle|lullaby|anthem|rap|tune|melody|instrumental|soundtrack|beat|music\s+track|theme\s+(?:song|music|tune)|music)`;
const FILM_THING = String.raw`(?:video|film|movie|reel|clip|short\s+film|trailer|teaser|commercial|video\s+ad|animation)`;
const BANAO = String.raw`(?:bana(?:o|do|de|na|ke|iye|dijiye)?|banwa(?:o|do)?)`;
/** Up to a few words between the verb and the thing: "a 10 second vertical". */
const FEW = String.raw`(?:\s+[^\s.?!]+){0,5}?\s+`;

const SONG = [
  new RegExp(String.raw`\b(?:${MAKE}|compose|sing)\b${FEW}${SONG_THING}\b`, "i"),
  new RegExp(String.raw`\b(?:${SONG_THING}|gaana|gana)\b(?:\s+\S+){0,2}?\s+${BANAO}\b`, "i"),
];
const FILM = [
  new RegExp(String.raw`\b(?:${MAKE}|film|shoot|animate)\b${FEW}${FILM_THING}s?\b`, "i"),
  new RegExp(String.raw`\b${FILM_THING}\b(?:\s+\S+){0,2}?\s+${BANAO}\b`, "i"),
];
/** The same words about something that is not a thing to make. */
const NOT_SONG = /\bplaylist\b|\bsongs\b|\bmusic\s+(?:app|player|video)\b|\bon\s+(?:spotify|youtube|gaana|saavn)\b/i;
const NOT_FILM = /\b(?:video|film|movie)\s+(?:call|meeting|conference|chat|night|list|tickets?|plan|script|ideas?)\b|\b(?:watch|find|download|book|send|share|upload|post|see)\b[^.?!]{0,20}\b(?:video|film|movie|reel|clip)s?\b/i;
/** A question or a how-to, not an ask to make. "Can you…" is an ask. */
const QUESTION = /^\s*(?:how|what|what's|why|when|where|which|who|is|are|does|do|did|was|should|tell\s+me|explain)\b|\bhow\s+(?:do|to|can|should|would)\s+(?:i|we|you|one)\b|\b(?:in|with|using)\s+(?:canva|photoshop|figma|capcut|premiere|imovie|after\s+effects|garageband|suno|veo|sora)\b/i;

const MOVE = /\banimate\b|\bbring\b[^.?!]{0,30}\bto\s+life\b|\b(?:turn|make)\b[^.?!]{0,30}\binto\s+(?:a\s+)?(?:short\s+)?(?:video|clip|reel|animation|movie|film)\b|\bmake\s+(?:it|this|that|him|her|them|the\s+\w+)\s+(?:move|dance|walk|run|fly|talk|smile|wave|spin|jump|blink|dive|swim)\b|\b(?:video|animate)\b(?:\s+\S+){0,2}?\s+(?:bana(?:o|do|de)?|karo)\b/i;
const UNDO = /^\s*(?:please\s+)?(?:undo|revert|go\s+back|put\s+it\s+back|change\s+it\s+back|bring\s+back|back\s+to)\b/i;
const FIRST = /\b(?:original|first|start|beginning)\b/i;

/** Words that can only be about a picture, a video or a sound. */
const PLAIN_CHANGE = /\b(?:crop|trim|rotate|flip|mirror|straighten|upscale|sharpen|sharper|blur|blurry|brighten|brighter|darken|darker|lighten|saturate|saturated|vibrant|recolou?r|colou?ri[sz]e|retouch|warmer|cooler|vertical|horizontal|landscape|portrait|square|louder|quieter|mute|unmute|slow(?:er|\s*-?mo(?:tion)?)|slow\s+(?:it|this)\s+down|speed\s+(?:it|this)?\s*up|faster|reverse|fade|vocals?|karaoke|echo|reverb|pitch|bass|treble|black\s+and\s+white|vintage|cinematic|noir)\b|\b(?:remove|erase|replace|change|swap|clean\s+up)\b[^.?!]{0,40}\b(?:background|sky|face|hair|lighting|noise|music|voice|colou?rs?|text|logo|watermark)\b|\bcut\b[^.?!]{0,30}\b(?:seconds?|secs?|minutes?|start|end|beginning|intro|\d+:\d\d)\b|\b(?:cartoon|anime|ghibli|pixar|sketch|watercolou?r|oil\s+painting|pencil\s+drawing)\s+(?:style|version)\b|\b\d+:\d\d\b/i;
/** Words that change the thing right here, and could mean something else further away from it. */
const NEAR_CHANGE = /\b(?:make|turn|change|edit|fix|remove|erase|delete|replace|swap|add|put|write|cut|shorten|shorter|longer|extend|lengthen|loop|join|enlarge|bigger|smaller|zoom|resize|move|keep|start\s+(?:at|from)|end\s+(?:at|with)|less|more|without|instead|again|try|redo|give\s+(?:it|him|her|them|me))\b|\b(?:hata|nikaal|nikal|kaat|badal|laga|daal|dal|jod)\s*(?:o|do|de|dijiye|iye)?\b|\b(?:karo|kar\s*do|kar\s*de|rakho|rakh\s*(?:do|de|na)|lagao|hatao)\b/i;
/** How an ask starts: "please", "can you", "now", "and". */
const LEAD = String.raw`^\s*(?:(?:ok(?:ay)?|now|and|also|then|please|pls|just|can\s+you|could\s+you)[\s,]+)*`;
/** Ways of asking for a change that name none of the words above; read only where the thing is right here. */
const SAID_CHANGE: Record<MediaKind | "any", RegExp> = {
  any: new RegExp([
    String.raw`${LEAD}(?:take\s+(?:out|off|away)|get\s+rid\s+of|lose|drop|hide)\s+(?:the|that|this|those|these|his|her|their|all)\b`,
    String.raw`${LEAD}take\s+(?:the|that|this|those|these|his|her|their)\s+(?:\S+\s+){1,3}(?:out|off|away)\b`,
    String.raw`${LEAD}tone\s+(?:it|this|that|the\s+\S+)\s+down\b`,
    String.raw`\bshould\s+(?:be|look|sound)\b`,
  ].join("|"), "i"),
  image: new RegExp([
    String.raw`${LEAD}(?:paint|colou?r|dress|tilt|cent(?:er|re)|polish|whiten|smooth|soften)\s+(?:it|this|him|her|them|the|his|their)\b`,
    String.raw`${LEAD}(?:open|close)\s+(?:the|his|her|their)\s+(?:eyes?|mouth)\b|${LEAD}fill\s+(?:in\s+|up\s+)?the\s+(?:sky|background|gaps?|corners?|empty\s+\S+|space|sides?)\b`,
    String.raw`\bb\s*&\s*w\b|\bsepia\b|\b(?:wider|taller|narrower)\b|${LEAD}(?:9:16|16:9|1:1|4:5|3:4|4:3|21:9)\b|\b(?:a|an)\s+(?:\S+\s+){1,3}background\b`,
  ].join("|"), "i"),
  video: new RegExp([
    String.raw`\bbackwards\b|\bulta\s+(?:chala|kar)\w*|\b(?:double|half|twice|triple|\d(?:\.\d+)?\s*x)\s+(?:the\s+|as\s+)?(?:speed|fast|slow)\b|\bb\s*&\s*w\b|\bsepia\b`,
    String.raw`${LEAD}(?:split|freeze|loop|paint|colou?r|tilt)\s+(?:it|this|in|the)\b|${LEAD}(?:only|just)\s+the\s+(?:first|last|part|bit|middle|end|start)\b`,
    String.raw`${LEAD}no\s+(?:sound|audio|music|noise|voices?)\s*[.!]?$|\bno\s+(?:sound|audio|music)\s*[.!]?$`,
    String.raw`\b(?:piano|guitar|music|beat|sounds?|rain|voice)\b[^.?!]{0,30}\b(?:under\s+it|underneath|in\s+the\s+background)\b|\bsay(?:s|ing)\b[^.?!]{1,60}\bat\s+the\s+(?:start|end|beginning)\b`,
  ].join("|"), "i"),
  sound: new RegExp([
    String.raw`\bbackwards\b|\bulta\s+(?:chala|kar)\w*|\b(?:double|half|twice|triple|\d(?:\.\d+)?\s*x)\s+(?:the\s+|as\s+)?(?:speed|fast|slow)\b`,
    String.raw`${LEAD}(?:only|just|isolate|solo)\s+the\s+(?:voice|vocals?|singing|singer|music|beat|drums?|bass|guitar|piano|first|last|part|bit|middle|end|start|chorus)\b`,
    String.raw`${LEAD}no\s+(?:noise|music|drums?|bass|guitars?|piano|vocals?|voice|singing|echo)\s*[.!]?$`,
    String.raw`\b(?:deeper|higher|lower|clearer|softer)\s+(?:voice|sound|pitch)\b|\blike\s+(?:an?\s+)?(?:old\s+)?(?:telephone|phone|radio|cave|hall|church|megaphone)\b|\b(?:music|sounds?|rain)\b[^.?!]{0,30}\b(?:under\s+it|underneath|in\s+the\s+background)\b`,
  ].join("|"), "i"),
};
/** Said about these things and not a change to them: hearing it again, music to listen to, the day's own things. */
const NOT_CHANGE = /^\s*(?:please\s+)?play\s+(?:it|this|that|them)(?:\s+(?:again|once\s+more|back))?\s*[.!?]*$|\b(?:trash|garbage|rubbish|bins?|laundry|dog\s+out|kids?\s+out)\b|\b(?:at|by)\s+\d{1,2}(?::\d\d)?\s*(?:am|pm)\b/i;
const HEAR_MUSIC = /^\s*(?:please\s+)?put\s+on\s+(?:some|a|my|the)\b[^.?!]*\b(?:music|songs?|tunes?|playlist|jazz|lo-?fi)\b/i;
/** The song right here, not a new one: "make the song longer", "a jazz version of this song". */
const THIS_SONG = new RegExp(String.raw`\b(?:make|turn|sing)\s+the\s+(?:song|tune|melody|beat|music|track)\s+\S|\b(?:make|turn|change|redo|remix|rework|version|cover)\b[^.?!]{0,30}\b(?:this|that|same)\s+(?:song|tune|melody|beat|music|track|gaana|gana)\b`, "i");
/** The same in Hindi, where "is" is "this" and not the start of a question. */
const IS_GAANE = new RegExp(String.raw`\b(?:is|iss|us)\s+(?:gaane|gane|song)\b[^.?!]{0,40}\b(?:karo|kar\s*d[oe]|${BANAO}|badl\w*|dal\w*|jod\w*|hata\w*)\b`, "i");
const IN_SONG = String.raw`(?:chorus|verse|bridge|intro|outro|hook|lyrics|words|singer|singing|vocals?|voice|melody|tune|beat|tempo|drums?|percussion|guitars?|piano|keys|synths?|bass|flute|violins?|strings|cello|trumpet|brass|sax(?:ophone)?|tabla|dhol|sitar|harmonium|choir|instruments?)`;
/** What is said about a song and changes it, when a song is right here. */
const SONG_CHANGE = new RegExp(String.raw`\b(?:use|take\s+(?:out|away|off)|drop|bring\s+(?:in|up|down|out)|give\s+(?:it|the)|translate|rewrite|rephrase|lose|bump|raise|lower)\b[^.?!]{0,50}\b${IN_SONG}\b|\bsing\s+(?:it|this|that)\b|\b(?:a|an|the)\s+(?:[^\s.?!]+\s+){1,3}version\b|^\s*(?:a\s+(?:bit|little)\s+)?(?:happier|sadder|softer|slower|calmer|livelier|sweeter|heavier|more\s+\S+|less\s+\S+)\b`, "i");
/** Something else entirely, however near a picture it is said. */
const ELSEWHERE = /\b(?:calendar|reminder|remind|alarm|meeting|mail|email|inbox|message|whatsapp|call|to-?do|notes?|invoice|payment|pay|order|book|ticket|flight|hotel|weather|news|repo|branch|bug|code|spreadsheet|contact|routine|every\s+(?:day|week|morning|monday|tuesday|wednesday|thursday|friday|saturday|sunday))\b|\b(?:send|share|forward|post|upload|save|download|print)\b|\b(?:transcribe|transcript|summari[sz]e|summary|subtitles?|captions?|translate|dub|describe|caption|review|feedback|recipe)\b/i;

/** A video's or a song's length, where they said one. */
export function secondsIn(words: string): number | undefined {
  const m = /\b(\d{1,3})\s*-?\s*(s|secs?|seconds?|min|mins|minutes?)\b/i.exec(words);
  if (m) return Math.round(Number(m[1]) * (/^m/i.test(m[2]!) ? 60 : 1)) || undefined;
  if (/\bhalf\s+a\s+minute\b/i.test(words)) return 30;
  return /\b(?:a|one)\s*-?\s*minute\b/i.test(words) ? 60 : undefined;
}

/** A video's shape, where they said one or said where it goes. */
export function shapeIn(words: string): string | undefined {
  const said = /\b(9:16|16:9|1:1|4:5|3:4|4:3|21:9)\b/.exec(words)?.[1];
  if (said) return said;
  if (/\b(?:vertical|reels?|story|stories|shorts|tiktok|status|portrait)\b/i.test(words)) return "9:16";
  if (/\bsquare\b/i.test(words)) return "1:1";
  return /\b(?:wide|widescreen|landscape|horizontal|youtube|cinema(?:tic)?|tv)\b/i.test(words) ? "16:9" : undefined;
}

export function readMake(words: string, target: MakeTarget | null): MakeAsk | null {
  const all = String(words ?? "").trim();
  const w = all.replace(/\s+/g, " ");
  if (w.length < 3 || all.length > 2000) return null;
  const song = target?.kind === "sound" && target.near && w.length <= 600;
  if (song && IS_GAANE.test(w)) return { do: "change", words: all };
  if (QUESTION.test(w)) return null;
  if (target && w.length <= 80 && UNDO.test(w)) return { do: "undo", to: FIRST.test(w) ? "first" : "last" };
  const seconds = secondsIn(w);
  const long = seconds ? { seconds } : {};
  if (target?.kind === "image" && (target.near || target.sent) && MOVE.test(w)) return { do: "move", words: w, ...long };
  // A photo sent with "make a video of this" is what the video starts from.
  if (target?.sent && target.kind === "image" && FILM.some((r) => r.test(w)) && !NOT_FILM.test(w)) return { do: "move", words: w, ...long };
  if (song && THIS_SONG.test(w) && !NOT_SONG.test(w) && !FILM.some((r) => r.test(w))) return { do: "change", words: all };
  if (!target?.sent && SONG.some((r) => r.test(w)) && !NOT_SONG.test(w) && !FILM.some((r) => r.test(w))) {
    // Written under the ask, on lines of their own: the words to sing.
    const [first = "", ...rest] = all.split("\n");
    const lyrics = rest.join("\n").trim();
    return { do: "song", words: first.trim(), ...(lyrics ? { lyrics } : {}), instrumental: /\b(?:instrumental|no\s+(?:vocals?|singing|words|lyrics)|without\s+(?:vocals?|singing|words|lyrics)|beat)\b/i.test(first), ...long };
  }
  if (!target?.sent && FILM.some((r) => r.test(w)) && !NOT_FILM.test(w)) {
    const aspect = shapeIn(w);
    return { do: "film", words: all, ...long, ...(aspect ? { aspect } : {}) };
  }
  if (song && SONG_CHANGE.test(w)) return { do: "change", words: all };
  if (!target || w.length > 600 || ELSEWHERE.test(w)) return null;
  if (!target.sent && (NOT_CHANGE.test(w) || (target.kind !== "video" && HEAR_MUSIC.test(w)))) return null;
  // A video or a recording sent with words that ask nothing about it: the words are what to do to it.
  const yes = PLAIN_CHANGE.test(w) || ((target.near || target.sent) && (NEAR_CHANGE.test(w) || SAID_CHANGE.any.test(w) || SAID_CHANGE[target.kind].test(w))) || (target.sent && target.kind !== "image");
  return yes ? { do: "change", words: all } : null;
}

// ------------------------------------------------------------------------------------------------------------------ what is missing

export type Missing = "about" | "shape";
/** The shapes a video is asked about, as they are tapped, typed or said. */
export const SHAPE_CHOICES: ReadonlyArray<{ label: string; hint: string; aspect: string }> = [
  { label: "Vertical", hint: "Reels, status", aspect: "9:16" }, { label: "Wide", hint: "YouTube, TV", aspect: "16:9" }, { label: "Square", hint: "Feed", aspect: "1:1" },
];
const ANY_SHAPE = /\b(?:any|anything|whatever|either|you\s+(?:choose|pick|decide)|up\s+to\s+you|don'?t\s+(?:care|mind)|koi\s+bhi)\b/i;
const DROP_IT = /^\s*(?:no|nope|nah|cancel|stop|never\s*mind|forget\s+it|leave\s+it|nahi|rehne\s+do)\b/i;
/** Everything in an ask that is not what it is about. */
const EMPTY_WORDS = new RegExp(String.raw`\b(?:${MAKE}|${SONG_THING}|${FILM_THING}s?|${BANAO}|film|shoot|compose|sing|gaana|gana|can|could|would|will|you|please|pls|hey|hi|xobe?|i|me|us|my|a|an|the|some|one|ek|new|nice|good|cool|short|quick|long|small|little|for|of|in|with|it|to|just|now|vertical|wide|widescreen|square|landscape|portrait|instrumental|seconds?|secs?|s|minutes?|mins?|half|do|de|karo)\b|[\d:.,!?'"-]+`, "gi");

/** The one thing worth asking before this is made, or null when it can be made as it is. */
export function missing(ask: MakeAsk): Missing | null {
  if (ask.do !== "film" && ask.do !== "song") return null;
  if (!(ask.do === "song" && ask.lyrics) && ask.words.replace(EMPTY_WORDS, "").replace(/\s+/g, "").length < 2) return "about";
  return ask.do === "film" && !ask.aspect ? "shape" : null;
}

/** Their answer to that question put with what they asked first, or null when these words are something else. */
export function answered(q: { ask: Missing; words: string }, said: string): MakeAsk | null {
  const w = said.replace(/\s+/g, " ").trim();
  if (!w || DROP_IT.test(w) || QUESTION.test(w)) return null;
  if (q.ask === "shape") {
    const aspect = w.length <= 60 ? shapeIn(w) ?? (ANY_SHAPE.test(w) ? "9:16" : undefined) : undefined;
    const first = aspect ? readMake(q.words, null) : null;
    // Asked for by the bot rather than read off the words, it is a video all the same.
    return aspect ? { ...(first?.do === "film" ? first : { do: "film" as const, words: q.words, ...(secondsIn(q.words) ? { seconds: secondsIn(q.words)! } : {}) }), aspect } : null;
  }
  if (w.length > 1500 || ELSEWHERE.test(w)) return null;
  return readMake(`${q.words.replace(/[\s.?!]+$/, "")} about ${said.trim()}`, null);
}

// ------------------------------------------------------------------------------------------------------------------ what is in the talk

const kindOf = (mime: string): MediaKind | null => (/^image\/(?!svg)/.test(mime) ? "image" : mime.startsWith("video/") ? "video" : mime.startsWith("audio/") ? "sound" : null);

/**
 * A turn's mark for something made or changed: "edit:<kind>:<id>:<version>", "film:<id>", or "ask:<what is missing>:<what they asked>"
 * (chat.ts TurnDid.make).
 */
export const MAKE_REF = /^(?:edit:(image|video|sound):([A-Za-z0-9-]{1,64}):(\d{1,4})|film:([A-Za-z0-9_-]{1,64})|ask:(about|shape):([\s\S]{2,2000}))$/;
export type MakeRef = { edit: string; kind: MediaKind; n: number } | { film: string } | { ask: Missing; words: string };
export function readRef(v: unknown): MakeRef | null {
  const m = typeof v === "string" ? MAKE_REF.exec(v) : null;
  return !m ? null : m[5] ? { ask: m[5] as Missing, words: m[6]! } : m[4] ? { film: m[4] } : { edit: m[2]!, kind: m[1] as MediaKind, n: Number(m[3]) };
}

/** What the words are about: a file sent with them, else the newest thing made or sent in the turns given (oldest first). */
export function makeTarget(files: readonly TurnFile[], before: readonly ChatTurn[]): MakeTarget | null {
  const media = files.flatMap((f) => { const kind = kindOf(f.mime); return kind ? [{ id: f.id, kind }] : []; });
  // A video or a recording is what is worked on; the pictures sent with it are for it.
  const own = media.find((f) => f.kind !== "image") ?? media[0];
  if (own) return { from: "upload", ...own, sent: true, near: true };
  const newest = [...before].reverse();
  for (const [i, t] of newest.entries()) {
    // The last answer, or the message it answered.
    const near = i < 2;
    if (t.role === "bot") {
      const r = readRef(t.did?.make);
      if (r && "ask" in r) continue;
      if (r) return "film" in r ? { from: "film", id: r.film, kind: "video", sent: false, near } : { from: "edit", id: r.edit, kind: r.kind, sent: false, near };
      if (t.images?.length) return { from: "picture", id: t.images[0]!.id, kind: "image", sent: false, near };
    } else {
      const f = (t.files ?? []).flatMap((x) => { const kind = kindOf(x.mime); return kind ? [{ id: x.id, kind }] : []; })[0];
      if (f) return { from: "upload", ...f, sent: false, near };
    }
  }
  return null;
}
