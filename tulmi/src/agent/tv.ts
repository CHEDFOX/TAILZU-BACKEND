/**
 * THE TV AT HOME, BY WORDS: "turn the TV off", "TV volume 20", "open YouTube on the TV", "tv band kar do", "टीवी की आवाज़ कम करो".
 *
 * The desktop app is a remote for a Google TV, a Samsung or an LG (desktop src/tv/). Once one has let it in, it says so (capability "Tv") and
 * takes these as one action each, `{ kind: "tv", act, value?, text? }`: no model, no card. An app that could be a remote and has no TV yet says
 * "TvSetup", and is told how to connect one. Any other app is the planner's, as before.
 *
 * On the phone the same words are a task for their computer (computer/intent.ts), which is where the TV was let in from.
 *
 * The TV must be NAMED: "volume up" is the computer's (system.ts). A TV called by its room ("the bedroom TV") is left to the planner, since the
 * app works the one they used last. The planner has the same acts as a line, TV <act> [<value or words>].
 */
import type { AgentStepRequest, AgentTvAct } from "../../../shared/types/api.js";

export interface TvCommand { act: AgentTvAct; value?: number; text?: string }

/** Every act, and what the planner may write. As the desktop's own list (src/tv/tv.js ACTS), without what only its buttons need. */
export const TV_ACTS: readonly AgentTvAct[] = [
  "on", "off", "volume", "volumeup", "volumedown", "mute", "unmute", "playpause", "play", "pause", "stop", "next", "previous", "rewind", "forward",
  "up", "down", "left", "right", "ok", "back", "home", "open", "type",
];

const TV = "(?:the |my |our |this )?(?:smart )?(?:tv|t v|television|telly)";
/** Before its verb, as in Hinglish: "yaar mera tv ko". */
const TV_HI = "(?:(?:bhai|yaar|zara|arre) )*(?:(?:mera|mere|meri|apna|apne|ye|yeh|is) )?(?:tv|t v|television)";
const ON_TV = `(?:on|in) ${TV}`;
const AT_TV = `${TV_HI} (?:pe|par|mein|mai|me)`;
/** Its sound, named as the TV's. */
const VOL = `(?:${TV}(?:'?s)? (?:volume|sound)|(?:the )?(?:volume|sound) (?:on|of) ${TV})`;
const VOL_HI = `${TV_HI} (?:ka|ki|ke) (?:volume|sound|awaa?[zj])`;
const BIT = "(?: (?:a (?:bit|little|lot)|more))?";
const HI = "(?: ?(?:kar ?(?:do|dena|dijiye|de)|karo|kardo|kar))";
const HI_BIT = "(?: (?:thod[aei]|aur|zara))*";
const UP_HI = `${HI_BIT} (?:badha(?:o| ?do| ?dena)|(?:zyada|tez|increase|up)${HI})`;
const DOWN_HI = `${HI_BIT} (?:ghata(?:o| ?do| ?dena)|(?:kam|dheer[ei]|decrease|down)${HI})`;
const SHOW = "(?:the |this |that )?(?:movie|film|show|video|song|music|match|it|this)";

const RULES: ReadonlyArray<readonly [RegExp, AgentTvAct]> = [
  [new RegExp(`^(?:turn|switch|power|shut) off ${TV}$|^(?:turn|switch|power|shut) ${TV} off$|^shut ?down ${TV}$|^shut ${TV} down$|^${TV} off$|^${TV_HI}(?: ko)? (?:band|off|switch off)${HI}$`), "off"],
  [new RegExp(`^(?:turn|switch|power) on ${TV}$|^(?:turn|switch|power) ${TV} on$|^(?:start|wake(?: up)?) ${TV}$|^${TV} on$|^${TV_HI}(?: ko)? (?:chalu|on|start|switch on)${HI}$|^${TV_HI} (?:chala ?(?:o|do|dena)|laga ?(?:o|do|dena))$`), "on"],
  [new RegExp(`^un-?mute (?:${TV}|${VOL})$|^${TV_HI}(?: ko)? unmute${HI}$|^${VOL_HI} (?:chalu|on|wapas)${HI}$`), "unmute"],
  [new RegExp(`^(?:mute|silence) (?:${TV}|${VOL})$|^${TV_HI}(?: ko)? mute${HI}$|^${VOL_HI} (?:band|mute|off)${HI}$`), "mute"],
  [new RegExp(`^turn (?:up (?:${TV}|${VOL})|(?:${TV}|${VOL}) up)${BIT}$|^(?:increase|raise) ${VOL}${BIT}$|^${VOL} up$|^(?:make )?${TV} louder$|^${VOL_HI}${UP_HI}$`), "volumeup"],
  [new RegExp(`^turn (?:down (?:${TV}|${VOL})|(?:${TV}|${VOL}) down)${BIT}$|^(?:decrease|lower|reduce) ${VOL}${BIT}$|^${VOL} down$|^(?:make )?${TV} quieter$|^${VOL_HI}${DOWN_HI}$`), "volumedown"],
  [new RegExp(`^(?:pause|stop) (?:${TV}|${SHOW} ${ON_TV})$|^${TV_HI}(?: ko)? pause${HI}$`), "pause"],
  [new RegExp(`^(?:resume|un-?pause) (?:${TV}|${SHOW} ${ON_TV})$|^press play ${ON_TV}$`), "play"],
  [new RegExp(`^(?:go )?(?:to )?(?:the )?home(?: screen| page)? ${ON_TV}$|^${TV} home(?: screen)?$`), "home"],
  [new RegExp(`^(?:go )?back ${ON_TV}$`), "back"],
];
const LEVEL = new RegExp(`^(?:(?:set|turn|put|change|make|bring|keep|lower|raise|reduce|increase|decrease) )?(?:(?:up|down) )?${VOL}(?: (?:up|down))?(?: (?:to|at|level))* (\\d{1,3})(?: ?percent)?$|^turn ${TV} (?:up|down) to (\\d{1,3})(?: ?percent)?$|^${VOL_HI} (\\d{1,3})(?: ?percent)?(?: (?:pe|par))?${HI}$`);
const WORDS: Record<string, string> = { half: "50", max: "100", maximum: "100", full: "100", zero: "0" };

/** Open what? An app they told to be opened, by any name; one only to be "put on" or "played" must be one that people have on a TV, for "play Dune on the TV" asks for a film. */
const APPS = /^(?:you ?tube(?: (?:music|kids))?|netflix|(?:amazon )?prime(?: video)?|(?:jio ?|disney ?(?:plus|\+)? ?)?hotstar|jio ?cinema|disney ?(?:plus|\+)|sony ?liv|zee ?(?:5|five)|spotify|apple (?:tv|music)|plex|twitch|max|hbo(?: max)?|hulu|mx player|voot|aha|sun nxt)$/;
const OPEN = [
  [new RegExp(`^(?:open|launch|start) (?:up )?(.+?)(?: app)? ${ON_TV}$`), false],
  [new RegExp(`^(?:play|put on|put|show|go to|switch to) (.+?)(?: app)?(?: on)? ${ON_TV}$`), true],
  [new RegExp(`^(.+?) ${ON_TV}$`), true],
  [new RegExp(`^${AT_TV} (.+?)(?: app)? (?:khol(?:o| ?do| ?dena|na)|open${HI})$`), false],
  [new RegExp(`^${AT_TV} (.+?)(?: app)? (?:chala(?:o| ?do| ?dena)|laga(?:o| ?do| ?dena)|start${HI}|chalu${HI})$`), true],
  [new RegExp(`^(.+?) ${AT_TV} (?:khol(?:o| ?do| ?dena|na)|open${HI})$`), false],
  [new RegExp(`^(.+?) ${AT_TV} (?:chala(?:o| ?do| ?dena)|laga(?:o| ?do| ?dena)|start${HI}|chalu${HI})$`), true],
] as const;
/** More than one thing asked, or a page and not an app: the planner's. */
const NOT_AN_APP = /\b(?:and|then|aur|phir|settings?|https?|www|tab|window|file|folder|door|it|this|that)\b|[./]/;

/** Hindi in its own letters, put in the Hinglish the rules read. (JavaScript's \b knows Latin letters alone, so whole words are taken by hand.) */
const DEVA: ReadonlyArray<readonly [string, string]> = [
  ["टी वी|टीवी|टेलीविज़न|टेलीविजन", "tv"], ["बंद|बन्द", "band"], ["चालू|शुरू|ऑन", "chalu"], ["ऑफ़|ऑफ", "off"], ["म्यूट", "mute"], ["अनम्यूट", "unmute"], ["पॉज़|पॉज", "pause"],
  ["आवाज़|आवाज|वॉल्यूम|वॉल्युम", "volume"], ["की|का|के", "ki"], ["को", "ko"], ["पर|पे|में", "pe"], ["मेरा|मेरे|मेरी", "mera"], ["थोड़ा|थोड़ी|थोड़ा|थोड़ी", "thoda"], ["और", "aur"], ["कम|धीमी|धीमा", "kam"], ["ज़्यादा|ज्यादा|तेज़|तेज", "tez"],
  ["बढ़ाओ|बढ़ा दो|बढ़ाओ|बढ़ा दो", "badhao"], ["घटाओ|घटा दो", "ghatao"], ["करो|कर दो|कर देना|कीजिए|कर दीजिए", "kar do"], ["खोलो|खोल दो", "kholo"], ["चलाओ|चला दो", "chalao"], ["लगाओ|लगा दो", "lagao"],
  ["यूट्यूब|यूट्युब", "youtube"], ["नेटफ्लिक्स|नेटफ़्लिक्स", "netflix"], ["हॉटस्टार", "hotstar"], ["प्राइम वीडियो|प्राइम", "prime video"], ["स्पॉटिफाई", "spotify"], ["ज़रा|जरा", "zara"],
];
const latin = (s: string): string => (/\p{Script=Devanagari}/u.test(s)
  ? DEVA.reduce((t, [from, to]) => t.replace(new RegExp(`(?<=^|\\s)(?:${from.normalize("NFC")})(?=\\s|$)`, "gu"), to), s.replace(/।/g, " ").normalize("NFC")).replace(/\s+/g, " ").trim()
  : s);

/** The one thing these words ask of the TV, whole; null when they ask for anything more or else. `clean`: grammar.ts commandText. */
export function tvCommand(clean: string): TvCommand | null {
  const raw = clean.toLowerCase().replace(/[’‘]/g, "'").replace(/\bt\.\s?v\b\.?/g, "tv").replace(/%/g, " percent").replace(/[!,]+|\.(?=\s|$)/g, " ").replace(/\s+/g, " ").trim();
  if (!raw || raw.length > 90) return null;
  const said = latin(raw).replace(new RegExp(`\\b(${Object.keys(WORDS).join("|")})$`), (w) => WORDS[w]!);
  const level = LEVEL.exec(said);
  if (level) return { act: "volume", value: Math.min(100, Number(level[1] ?? level[2] ?? level[3])) };
  for (const [re, act] of RULES) if (re.test(said)) return { act };
  for (const [re, known] of OPEN) {
    const app = re.exec(said)?.[1]?.replace(/^the /, "").trim();
    if (app && app.length <= 40 && !NOT_AN_APP.test(app) && (APPS.test(app) || !known)) return { act: "open", text: app };
  }
  return null;
}

/** What a model may call one of them by. */
const OTHER_NAMES: ReadonlyMap<string, AgentTvAct> = new Map<string, AgentTvAct>([
  ["enter", "ok"], ["select", "ok"], ["launch", "open"], ["louder", "volumeup"], ["quieter", "volumedown"], ["fastforward", "forward"], ["poweroff", "off"], ["poweron", "on"],
]);
/** The planner's line: "off", "volume 20", "open Netflix", "type dune part two". */
export function parseTvAct(arg: string): TvCommand | null {
  const m = /^([a-z][a-z_-]*)(?:\s*[|:]\s*|\s+|$)(.*)$/is.exec(arg.trim());
  if (!m) return null;
  const name = m[1]!.toLowerCase().replace(/[_-]+/g, ""), rest = m[2]!.replace(/\s+/g, " ").trim().replace(/^["“](.*)["”]$/, "$1");
  const act = OTHER_NAMES.get(name) ?? TV_ACTS.find((a) => a === name);
  if (!act) return null;
  if (act === "volume") { const n = /^(\d{1,3})\s*%?\.?$/.exec(rest); return n ? { act, value: Math.min(100, Number(n[1])) } : null; }
  if (act === "open") return rest ? { act, text: rest.replace(/\.$/, "").slice(0, 60) } : null;
  if (act === "type") return rest ? { act, text: rest.slice(0, 300) } : null;
  // "TV on the wall" is a sentence about one, not an order to it.
  return /^\.?$/.test(rest) ? { act } : null;
}

/** They spoke of the TV themselves. Without that, an act on it was somebody else's idea (a page that says "turn the TV on"), and is asked. */
const THE_TV = /\b(?:t\.?\s?v\.?|television|telly|tele)\b|टी\s?वी|टेलीविज़?न/iu;
export const tvRisk = (said: string): "free" | "confirm" => (THE_TV.test(said.normalize("NFC")) ? "free" : "confirm");

const app = (t: string): string => t.replace(/(^|\s)\p{L}/gu, (c) => c.toUpperCase()).replace("Youtube", "YouTube");
/** What Ask says as it asks the TV. Whether the TV did it is told by the next step. */
export function tvSay(c: TvCommand): string {
  switch (c.act) {
    case "on": return "Turning the TV on.";
    case "off": return "Turning the TV off.";
    case "volume": return `TV volume to ${c.value}.`;
    case "volumeup": return "Turning the TV up.";
    case "volumedown": return "Turning the TV down.";
    case "mute": return "Muting the TV.";
    case "unmute": return "Bringing the TV's sound back.";
    case "open": return `Opening ${app(c.text ?? "")} on the TV.`;
    case "pause": return "Pausing the TV.";
    default: return "On the TV now.";
  }
}

/** The app here is a remote with no TV yet; and the one that is too old to be one, asked from the phone. */
export const TV_CONNECT = "No TV is connected yet. On this computer, open X0's menu and choose TV remote. It finds a Google TV, Samsung or LG on your Wi-Fi.";
const TV_CONNECT_AWAY = "Your computer has no TV connected yet. There, open X0's menu and choose TV remote. It finds a Google TV, Samsung or LG on your Wi-Fi.";
const TV_UPDATE = "X0 on your computer can't work a TV yet. Update it there, then choose TV remote in its menu.";
export function tvMissing(req: Pick<AgentStepRequest, "capabilities" | "fromPhone">): string | null {
  if (req.capabilities?.includes("TvSetup")) return req.fromPhone ? TV_CONNECT_AWAY : TV_CONNECT;
  return req.fromPhone ? TV_UPDATE : null;
}
