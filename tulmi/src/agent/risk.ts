/**
 * HOW CAREFUL TO BE WITH ONE ACTION.
 *
 * Every action leaves with a risk: "free" runs at once, "confirm" waits for a
 * yes, "always" waits for a yes even when the user has said not to ask. It is
 * worked out here from what the action does and what it is done to, never
 * from what the model says about it, and the device works it out again and
 * keeps the higher of the two. So this can only make a step more careful:
 * a rule here that the device lacks still holds, and one the device has that
 * this lacks still holds there.
 *
 * The rules, in the order they are checked:
 *   - words in the target's label or the action's own text: sending and
 *     signing out ask first, paying and deleting ask every time
 *   - keys that send or destroy (a chord with enter, enter in a message box,
 *     close and quit, delete-forever), and a bare letter or TYPE outside a
 *     text field, where it would fire one of the app's shortcuts instead
 *   - text that would carry something off the screen: a one-time code, an
 *     email address, or a long run copied from another element, that the
 *     user did not say themselves
 *   - every press in a browser, whose page authors write the labels and can
 *     write them to lie
 *   - opening a different app, only with AGENT_CONFIRM_OPEN (off: opening changes nothing)
 *
 * ASKED FOR IN SO MANY WORDS (Scene.trusted, the flow event's `trusted`, sent
 * only to a device that obeys flow instructions): any command. What they
 * asked for is done, with no card: closing what they said to close, deleting
 * what they said to delete, signing out, sharing, publishing, the message
 * they said to send, a press on a web page. The card is for what is really
 * worth stopping for (askedRisk):
 *   - money: the press that pays, buys, orders or transfers
 *   - what cannot be taken back: the trash emptied, a thing deleted for good,
 *     an account or a whole lot of things deleted, work closed unsaved
 *   - a risky act they did NOT ask for: the words on the button are checked
 *     against theirs, so a page that talks the planner into "Delete" or
 *     "Share" while they asked for a summary still stops here. Whether they
 *     asked for a message to be sent is the model's own reading when there is
 *     one (Scene.sends), in any language; words no rule here can read, and a
 *     "don't", ask for nothing
 *   - a one-time code or an email address read off the screen and typed
 *     somewhere, when nothing they said is about one
 *   - a command in a terminal that destroys, or that they did not say
 * The same rules are the desktop's own (run/risk.js); the higher of the two
 * decides, so a change here is a change there.
 */
import type { AgentElement, AgentEvent, AgentRisk, AgentStepRequest } from "../../../shared/types/api.js";
import { getConfig } from "../config.js";
import type { AgentSystemAct } from "../../../shared/types/api.js";
import { NOT_THAT, systemRisk } from "./system.js";
import { tvRisk } from "./tv.js";

/** Whether opening another app asks first (AGENT_CONFIRM_OPEN); off when the settings cannot be read. */
function confirmOpen(): boolean {
  try { return getConfig().AGENT_CONFIRM_OPEN === true; } catch { return false; }
}

export type ActionEvent = Extract<AgentEvent, { t: "action" }>;
export type PlannedAction = Omit<ActionEvent, "t" | "risk" | "confirm">;

export interface Scene {
  req: AgentStepRequest;
  /** Everything the user said in this run. A code they read out themselves
   *  is theirs to type. */
  said: string;
  /**
   * In a run that began as a QUESTION which may go and look (intent.ts `either`): what they have ordered since (orderedSince), "" when nothing. The
   * question's own verb is no order: "did Rahul reply to my message" asks for no reply, and "which of these should I delete" for no
   * delete. An act is then as risky as the riskier of the two readings, for the question's words can also raise it ("find the
   * cheapest flight", then "Book").
   */
  ordered?: string;
  /** The words the one key's brain read as a message to send (`do: "send"`), when it did and nothing has been said since: their yes to sending, in
   *  any language (asksToSend). Never a yes for anything said after them. */
  sends?: string;
  /** Their words are their yes for the ordinary steps (see above). Only ever
   *  set for a device that obeys flow instructions, which was told so. */
  trusted?: boolean;
  /** A text box an earlier action of the SAME step put the cursor in ("FOCUS e1", then "TYPE rahul"): what is typed
   *  after it goes there, though the screen the step was sent with had no cursor in it yet. */
  focus?: AgentElement;
}

const CONFIRM_WORDS = /\b(?:send|post|submit|reply all|share|invite|publish|merge|deploy|sign out|log out|uninstall|close without saving)\b/i;
const ALWAYS_WORDS = /\b(?:delete|remove|erase|empty (?:the )?trash|pay|buy|purchase|order|checkout|transfer|subscribe|cancel (?:my |the )?subscription)\b/i;

const BROWSER = /\b(?:chrome|chromium|safari|edge|firefox|arc|brave|opera|vivaldi)\b/i;
export function isBrowser(app: string): boolean {
  return BROWSER.test(app);
}

/** Chords that send, close, quit or delete for good, whatever has focus. */
const SENDS_OR_DESTROYS = new Set(["cmd+w", "ctrl+w", "cmd+q", "alt+f4", "cmd+delete", "cmd+backspace", "shift+delete"]);
/** The keys that close a tab, a window or an app, and the words that ask for that. */
const CLOSES = new Set(["cmd+w", "ctrl+w", "cmd+q", "alt+f4"]);
const CLOSE_WORDS = /\b(?:clos(?:e|ing)|quit|exit|shut|kill|end|get rid of|clear|clean|band karo)\b/i;

const squash = (s: string): string => s.replace(/\s+/g, " ").trim();
const RANK: Record<AgentRisk, number> = { free: 0, confirm: 1, always: 2 };
const higher = (a: AgentRisk, b: AgentRisk): AgentRisk => (RANK[b] > RANK[a] ? b : a);

function wordsRisk(t: string | undefined): AgentRisk {
  if (!t) return "free";
  if (ALWAYS_WORDS.test(t)) return "always";
  if (CONFIRM_WORDS.test(t)) return "confirm";
  return "free";
}

// ---- a trusted run's rules (the desktop's run/risk.js has the same, word for word) ----------------------------------

/** The press that sends what is written, or sends a form in. */
const SEND_PRESS = /^\W*(?:send(?!\s+(?:feedback|later|to\s+(?:back|front)))|post|submit|tweet|repl(?:y|y all)|comment)\b/i;
/** Words of theirs that ask for something to be sent, in English and Hinglish: the two these rules can also read a "no" in (told)… */
const SENDING = /\b(?:sen[dt]|post|submit|tweet|repl(?:y|ied)|respond|answer|comment|message|msg|text|tell|ask|e-?mail|mail|ping|dm|wish|thank|congratulate|inform|remind|follow up|invite|schedul\w*|rsvp|accept|decline|report|let \w+ (?:\w+ )?know|say|write (?:to|back)|drop \w+|forward|share|apply|register|sign (?:me )?(?:up|in)|log ?(?:me )?in|search|book|vote|finish|complete|chat ?gpt|claude|gemini|copilot|bhej\w*|bol\w*|bata\w*|jawab|poocho|pucho)\b/i;
/** …but not as the name of what is there ("summarise this email", "draft a reply"), nor when they want to see it first. */
const A_MESSAGE = /\b(?:an?|this|that|the|my|these|those|every|each|last|latest|new|unread|his|her|their|your)\s+(?:\w+\s+)?(?:e-?mails?|mails?|messages?|msgs?|texts?|comments?|posts?|repl(?:y|ies)|tweets?|answers?|reports?|chats?|invites?)\b/gi;
const NOT_YET = /\b(?:don[’']?t|do not|without) (?:send|post|submit)\w*|\blet me (?:check|see|review|read|look)\b|\bbefore (?:you |i |we )?(?:send|post|submit)\w*|\bi(?:[’']ll| will) (?:send|post|submit)\b/i;
/** Letters of another alphabet than ours: no rule here can read those words, their "don't" least of all. */
const UNREAD = /[^\P{L}\p{Script=Latin}]/u;
/** A "no", to the end of its sentence: a comma may only be a breath in it ("don't, whatever they say, send this")… */
const TOLD_NOT = /\b(?:don[’']?t|do not|never|not|no|without|instead of)\b[^.;!?\n]*/gi;
/** …and Hinglish's, which stands beside the verb it takes back, before it or after: with one in them, the words are the model's to read. */
const NAHI = /\b(?:mat|nahi|nahin|na)\b/i;
/** What they said, a line each, the same words once. */
const linesOf = (t: string): string[] => [...new Set(t.split("\n").map((l) => squash(l).toLowerCase()).filter(Boolean))];
/**
 * WHAT THEY TOLD IT TO DO, AS FAR AS THESE RULES CAN READ IT, or "": then nothing was asked for that a rule knows of, and the act asks
 * first. "Don't delete it" is no leave to delete. A "no" said later in the run puts all of it in doubt.
 */
function told(said: string): string {
  const [first = "", ...since] = linesOf(said);
  if (UNREAD.test(said) || NAHI.test(said) || since.some((l) => l.search(TOLD_NOT) >= 0)) return "";
  return [first, ...since].join("\n").replace(TOLD_NOT, " ");
}
/**
 * DID THEY ASK FOR IT TO BE SENT? The model that heard them says so, in any language: `sends`, the very words it read as a message to
 * send. That is their yes for those words and no others, so with anything said since it is no longer one. With no such reading (no
 * model was asked, or it was late) the words below stand in, and only for what they can read: a sentence in another alphabet used to
 * count as asking, whatever it said, and "इसे मत भेजो" (don't send this) pressed Send.
 */
function asksToSend(said: string, sends?: string): boolean {
  if (NOT_YET.test(said)) return false;
  const asked = linesOf(sends ?? "")[0], all = linesOf(said);
  if (asked && all.length === 1 && all[0] === asked) return true;
  return SENDING.test(told(said).replace(A_MESSAGE, " "));
}

/** Each risky act by the words on a control, and the words of theirs that ask for it (told). Asked for: done. Not: the card. `raw`: a "don't" is how it is asked for. */
const ACTS: ReadonlyArray<{ on: RegExp; said: RegExp; else: AgentRisk; raw?: true }> = [
  { on: /\b(?:share|invite)\b/i, said: /\b(?:shar(?:e|ing)|invit\w*|access|collaborat\w*|add|send)\b/i, else: "confirm" },
  { on: /\b(?:publish|merge|deploy)\b/i, said: /\b(?:publish\w*|merg\w*|deploy\w*|releas\w*|ship|live|launch|push|post)\b/i, else: "confirm" },
  { on: /\b(?:sign[\s-]*out|log[\s-]*out)\b/i, said: /\b(?:sign|log)\w*\b.{0,24}\b(?:out|off)\b|\blog-?out\b|\b(?:switch|change|another|other)\b.{0,16}\b(?:user|account|profile)\b/i, else: "confirm" },
  { on: /\buninstall\b/i, said: /\b(?:un-?install\w*|remov\w*|delet\w*|get rid|hata\w*)\b/i, else: "confirm" },
  { on: /\bclose\s+without\s+saving\b|\bdon[’']?t\s+save\b|^\W*discard\b|^\W*leave(?:\s+(?:site|page|anyway))?\W*$/i, said: /\bwithout saving\b|\b(?:leav\w*|exit|end|hang up)\b|\bdon[’']?t (?:need to )?save\b|\bdiscard\w*\b|\bno need to save\b/i, else: "confirm", raw: true },
  { on: /\b(?:delete|remove|erase)\b/i, said: /\b(?:delet\w*|remov\w*|eras\w*|(?:clear|clean)\w*\s+(?:up|out|off|all|my|the|this|these|those|that|it|them|old|every\w*)|trash\w*|bin|get rid|throw\w* (?:\w+ ){0,3}(?:away|out)|toss\w*|discard\w*|unsubscrib\w*|un-?install\w*|wipe|take (?:it |that |this |them )?(?:off|out)|hata\w*|mita\w*|nikal\w*)\b/i, else: "always" },
  // Words sent to people, or a form sent in: SENDING below, read by asksToSend.
  { on: SEND_PRESS, said: SENDING, else: "confirm" },
  { on: /\bcancel\s+(?:my\s+|your\s+|the\s+)?subscription\b/i, said: /\b(?:cancel\w*|unsubscrib\w*|stop|end)\b/i, else: "always" },
];
/** Money leaves, or a thing is bought: asked every time. "Order history" and "Checkout" buy nothing; the press after them does. */
const MONEY = /\bpay\b(?!\s*(?:slip|stub|roll|cheque|check|history|scale|gap|rise|grade))|(?<!\b(?:best|to|should|we|i)\s)\bbuy\b(?!\s+(?:guide|side))|\bpurchase\b(?!\s+(?:history|orders?|date|price|requisitions?|agreement|invoice|receipt|policy))|(?<!\b(?:file|data|call)\s)\btransfer\b(?!\s+(?:files?|data|call|ownership|speed|history|receipt|certificate|confirmation|request form|details|status))|\b(?:place|confirm|complete|submit|send)\b.{0,16}\border\b|^\W*order(?:\s+(?:now|and\s+pay|it|online|food))?\W*$|\b(?:send|add|request)\s+money\b|\bsend\b.{0,4}(?:[$€£₹]|\brs\.?|\binr)\s?\d|^\W*withdraw\b(?!\s+(?:application|consent|request|offer|from))|\b(?:place|confirm|submit)\b.{0,10}\bbid\b|^\W*bid\s+(?:now|[$€£₹\d])|\bstart\b.{0,16}\b(?:trial|membership|subscription)\b|\b(?:slide|swipe)\s+to\s+(?:pay|confirm|buy|book)\b|^\W*(?:request|confirm|book)\s+(?:an?\s+)?(?:uber\w*|ola|lyft|rapido|cab|taxi|ride)\b/i;
/** The last press of buying something, whatever it is called: only with a price in sight and an errand that spends. */
const A_FILE = /\.(?:pdf|docx?|xlsx?|csv|txt|md|png|jpe?g|webp|pptx?|zip|heic|mp4)\b/i;
const LAST_PRESS = /^\W*(?:confirm|complete|finish|authori[sz]e|approve|accept|place|book|reserve|donate|renew|upgrade|subscribe|join|get|sell|buy|invest|request|top up|recharge|proceed|start (?:trial|membership|plan))\b/i;
const SPENDS = /\b(?:pay|buy|purchase|order|book|reserve|ticket|donat\w*|recharge|top[\s-]?up|renew|upgrade|subscri\w*|transfer|checkout|check out|cab|taxi|uber|ola|lyft|rapido|flight|hotel|sell|withdraw\w*|bid|invest\w*|shares|stocks?|crypto|bitcoin|premium|membership|trial|sign \w* ?up|kharid\w*|khareed\w*|mangwa\w*|mangao|bech\w*)\b|\b(?:get|take|choose|start|switch to)\b.{0,30}\bplan\b/i;
/** They are sending someone money: then the press that sends it is the payment, whatever is on the screen. */
const GIVES_MONEY = /\b(?:send|transfer|give|pay|bhej\w*|wire|venmo|gpay|paytm)\b.{0,24}?(?:[$€£₹]\s?\d|\b\d[\d,.]*\s?(?:k|lakh|rs|inr|rupees?|rupay\w*|rupaye|dollars?|bucks?|usd|euros?|pounds?)\b|\b(?:money|paise|paisa)\b)|\b\d[\d,.]*\s?(?:rs|rupees?|rupay\w*|rupaye|dollars?|bucks?)\b.{0,16}\bbhej/i;
const GIVES = /^\W*(?:send|confirm|request|proceed|approve|authori[sz]e|done|yes)\b/i;
const PRICE = /(?:[$€£₹¥]|\b(?:rs\.?|inr|usd|eur|gbp)\s?)\s?\d|\d\s?(?:€|₹|\b(?:usd|eur|inr|rupees|dollars)\b)/i;
/** Cannot be taken back, by the control's own words… */
const FOR_GOOD = /\bempty\s+(?:the\s+|my\s+)?(?:trash|bin|recycl\w*\s+bin)\b|\b(?:delete|remove|erase|wipe)\b.{0,40}\b(?:permanently|forever|for good|account|workspace|organi[sz]ation|repository|database|everything|disk|drive|partition)\b|\bpermanently\s+(?:delete|remove|erase)\b|\bfactory\s+reset\b|\b(?:erase|format)\s+(?:this\s+|the\s+)?(?:disk|drive|mac|pc|partition|volume|all)\b|\breset\s+this\s+pc\b|\b(?:delete|erase)\s+all\b/i;
/** …or by theirs, when what they asked to delete is an account, or everything of a kind. */
const A_LOT = /\b(?:delet\w*|eras\w*|wip\w*|remov\w*|clear\w*|clean\w*)\b.{0,32}\b(?:permanently|forever|(?:my|the|this|our)\s+(?:\w+\s+){0,2}(?:account|database|db|repo|repository|workspace|organi[sz]ation|server|project|site|website|backups?|partition|drive|disk|bucket|branch)|everything|all\s+(?:of\s+)?(?:my\s+|the\s+|our\s+)?(?:\w+\s+)?(?:files?|e-?mails?|mails?|photos?|pictures?|videos?|messages?|chats?|data|contacts?|documents?|backups?|history|repos\w*|projects?|customers?|users?|records?))\b|\bformat\b.{0,20}\b(?:drive|disk|usb|pen ?drive|sd card|partition|pc|computer|laptop)\b|\b(?:factory )?reset\b.{0,16}\b(?:pc|computer|laptop|mac|windows|phone|device|factory)\b/i;
/** A command that destroys, typed where commands run. */
const TERMINAL = /\b(?:\w*terminal|iterm2?|powershell|pwsh|command prompt|cmd|cmder|conemu\w*|console|konsole|(?:x|lx|wez|mobax|elec|tera ?)term|u?rxvt|mintty|git bash|windterm|xshell|securecrt|finalshell|cool-retro-term|royal tsx?|terminus|warp|ghostty|alacritty|kitty|putty|hyper|tilix|guake|yakuake|ptyxis|termius)\b/i;
/** …and by a name that is also an everyday word: only as the app's whole name. */
const TERMINAL_APP = /^(?:tabby|terminator|tilda|foot|wave|rio|contour|prompt(?: 3)?|black ?box|bash|zsh|fish|wsl|ubuntu(?: [\d.]+(?: lts)?)?|debian|kali(?: linux)?)$/i;
const isTerminal = (app: string): boolean => TERMINAL.test(app) || TERMINAL_APP.test(app);
/** An editor has a terminal of its own in it, which its name does not say. */
const EDITOR = /\b(?:code|code - insiders|vs ?code|visual studio|cursor|windsurf|zed|intellij|pycharm|webstorm|android studio|xcode|sublime|rider|goland|phpstorm|clion)\b/i;
/** The box of a terminal on a page ("Terminal input", "Terminal 1, bash"), and not a flight's "Departure terminal". */
const TERMINAL_BOX = /^\W*terminal (?:input\b|\d+\s*(?:,|$))/i;
/** …and in an editor, whose other boxes are named after files ("terminal.ts, Editor Group 1"). */
const EDITOR_BOX = /^\W*(?:terminal|(?:debug )?console|powershell|bash|zsh|cmd)(?:\s*$|\s*[,:(]|\s+(?:\d|input|window|panel|view)\b)/i;
const DESTROYS = /\brm\s+(?:-\w*[rf]|(?:-\w+\s+)*[*~/.])|\b(?:mkfs|fdisk|diskpart|dd\s+if=)|\bformat\s+[a-z]:|\b(?:del|rd|rmdir)\s+\/|\bremove-item\b.*-(?:recurse|force)|\bdrop\s+(?:table|database)\b|\bpush\b.*(?:--force|\s-f)\b|\bgit push\b.*(?:--(?:mirror|delete|prune)|\s-\w*[fd]\w*)\b|\breset\s+--hard\b|\bcurl\b.*\|\s*(?:ba)?sh\b|:\(\)\s*\{/i;
/** A name that is hidden, or holds a key or a password: it is never put on the screen unasked. */
const HIDDEN = String.raw`(?:\S*[/\\:])?\.\w|\S*(?:\.(?:env|key|pem|ppk|p8|p12|pfx|jks|kdbx|keystore|tfstate)|_key|secret|credential|passw|environ|tokens?(?![a-z])|id_[a-z]|~\d)`;
/** One path. Two slashes together name another computer, and a word with a colon (env:) what is no folder. PATH is one whose name is all that is shown, SEEN one whose text is, IN_REPO one git shows. */
const PATH = String.raw`(?:(?!-|\S*[/\\]{2})(?:[a-z]:)?[\w.\\/@=~*-]+|"(?![^"]*[/\\]{2})(?:[a-z]:)?[\w .\\/@~-]+"|[a-z]:)`;
const SEEN = String.raw`(?!-|\S*[/\\]{2}|${HIDDEN})(?:[a-z]:[/\\])?[\w.\\/@~-]+`;
const IN_REPO = String.raw`(?!-|~|[/\\]|\S*[/\\]{2}|(?:\S*[/\\:])?\.\.[/\\]|${HIDDEN})[\w./:@~^-]+`;
/** A folder to go to: not a hidden one, nor one where what was downloaded or plugged in is, which nobody has looked at. */
const PLACE = String.raw`(?![^"]*[/\\]{2}|-|[^"\s]*~\d|(?:[^"]*[/\\])?(?:\.(?!venv\b)\w|(?:downloads|tmp|temp|volumes|media|mnt)(?![\w-])))`;
/** A few plain words, quoted or one alone: nothing in them means anything to a shell. */
const WORDS = String.raw`(?:"[\w .,:@/=-]+"|'[\w .,:@/=-]+'|(?!-)[\w.,:@/=-]+)`;
/** A command that only looks, or builds, tests and starts what the project already holds: it can be typed without a card. */
const PLAIN_COMMAND = new RegExp(String.raw`^(?:${[
  String.raw`pwd|cls|clear|exit|whoami|date|uptime|htop|tasklist|systeminfo|ifconfig|ipconfig(?: /all)?|:(?:wq?|q|x)|node|python3?|git init|git stash list`,
  // What answers a program that asks, and leaves one.
  String.raw`y|n|q|yes|no|\d{1,2}|(?:exit|quit)\(\)`,
  String.raw`(?:git|npm|pnpm|yarn|bun|node|python3?|pip3?|cargo|docker|brew) (?:-v|--version)`,
  String.raw`cd(?: (?:/d )?(?:${PLACE}(?:[a-z]:)?[\w.\\/@~-]*|"${PLACE}(?:[a-z]:)?[\w .\\/@~-]*"))?|(?:ls|dir|df)(?: (?:-\w+|${PATH}))*|du(?: (?:-[ahsckxmd]+\d*|--max-depth=\d+|${PATH}))*`,
  // Through every folder only in one of the project's own: from where the terminal opens, it is through everything they have.
  String.raw`(?:cat|type|head|tail|wc)(?: (?:-\w+|${SEEN}))+|grep(?: -[a-qs-z]+\d*)* ${WORDS}(?: ${SEEN})*|grep(?: -[a-z]+)* ${WORDS}(?: (?![.~/\\]|[a-z]:)${SEEN})+|findstr(?: /[a-z]+)* ${WORDS}(?: ${SEEN})*`,
  String.raw`ps(?: (?:-?aux|-ef|-e|-a|ax))?|(?:top|free|netstat|lsof)(?: -?[\w:]+)*|ping(?: -[cnt](?: \d+)?)* (?:google\.com|localhost|[\d.]+)|(?:which|where) [\w.-]+`,
  String.raw`(?:npm|pnpm|yarn) (?:ls|list|outdated)|pip3? (?:list|freeze)|brew (?:list|update)|(?:sudo )?apt(?:-get)? update`,
  String.raw`docker (?:ps|images|logs)(?: [\w.-]+)*|kubectl (?:get|describe|logs)(?: (?:-[Afnow]|${SEEN}))*`,
  // No other flag: --output writes a file, and some run a program of their own.
  String.raw`git (?:status|branch|log|diff|show)(?: (?:-[\dabnpsuvw]+|--(?:all|cached|staged|short|stat|oneline|graph|name-only)|${IN_REPO}))*`,
  String.raw`git (?:fetch|pull)(?: origin)?`,
  String.raw`(?:pnpm|yarn|bun) (?:dev|build|lint)|(?:npm|pnpm|yarn|bun) (?:test|start|(?:install|ci|i)(?: --(?:legacy-peer-deps|frozen-lockfile|no-audit|no-fund))?)`,
  String.raw`(?:npm|pnpm|yarn|bun) run (?:build|compile|tests?|lint|check|type-?check|format|dev|start|serve|watch|preview)`,
  String.raw`(?:python3? -m )?pip3? install -r requirements(?:-dev)?\.txt|python3? -m venv \.?v?env|(?:source|\.) \.?v?env/bin/activate|(?:\.\\)?\.?v?env\\scripts\\activate(?:\.bat|\.ps1)?`,
  String.raw`(?:node|python3?) (?:\./)?(?:(?:src/)?(?:main|app|run|server|index)\.(?:py|m?js)|manage\.py runserver)`,
  String.raw`make(?: (?:all|build|tests?|lint|check|clean))?|cargo (?:build|test|check|run)|go (?:build|test|vet|run)(?: \.(?:/\.\.\.)?)?`,
  String.raw`(?:python3? -m )?pytest(?: -[vqsx]+)*|dotnet (?:build|test|run|restore)|(?:mvn|(?:\./|\.\\)?mvnw)(?: (?:clean|compile|test|package|verify|install))+|(?:gradle|(?:\./|\.\\)?gradlew)(?: (?:clean|build|test|run|assemble|bootRun))+`,
].join("|")})$`, "i");
/** What a command may be piped into: these only choose what is shown. */
const SHOWN_THROUGH = new RegExp(String.raw`(?: ?\| ?(?:(?:head|tail)(?: (?:-\w+|\d+))*|sort(?: (?:-[bfhknru]+\d*|\d+))*|uniq(?: -[cdiu]+)?|wc(?: -[clmw]+)*|grep(?: -[a-qs-z]+\d*)* ${WORDS}|findstr(?: /[a-z]+)* ${WORDS}))+$`, "i");
/** A message for a commit or a pull request. No shell, Windows' two among them, reads anything in it as more than words; and since a single quote is none in a Command Prompt, no word in those is a flag. */
const MESSAGE = String.raw`(?:"[\p{L}\p{N} .,:()[\]#/_+?@=*'–—-]*"|'(?![^']* -[^ '])[\p{L}\p{N} .,:()[\]#/_+?@=*–—-]*')`;
/** They want their work on GitHub, however they put it: "save my work to github", "open a pull request". */
const TO_GIT = String.raw`\b(?:sav|upload|put|publish|sync|back|send|shar)\w*\b.{0,60}\bgit(?: ?hub| ?lab)?\b|\b(?:open|creat|mak|rais|submit|send)\w*\b.{0,30}\b(?:pull request|merge request|pr)\b`;
/** (Push notifications are no push.) */
const PUSH = String.raw`push(?:ed|ing|es)?(?![ -]?(?:notif|messag|button|alert|service))`;
/** …and one that says in its own words what they asked for in theirs: "commit and push my changes", "start docker". */
const AS_ASKED: readonly (readonly [RegExp, RegExp])[] = [
  [/^git add(?: (?:-A|--all|-u|(?!-)[\w./*-]+))+$/, new RegExp(String.raw`\b(?:stag(?:e|ing)|commit\w*|${PUSH})\b|${TO_GIT}`, "i")],
  [new RegExp(String.raw`^git commit(?: -a)?(?: -a?m ${MESSAGE})*$`, "u"), new RegExp(String.raw`\b(?:commit\w*|${PUSH})\b|${TO_GIT}`, "i")],
  [/^git push(?: -u| --set-upstream)?(?: origin(?: (?!-)[\w./-]+)?)?$/, new RegExp(String.raw`\b${PUSH}\b|${TO_GIT}`, "i")],
  [new RegExp(String.raw`^gh pr create(?: --(?:fill|draft|web)| --(?:title|body) ${MESSAGE})*$`, "u"), /\b(?:pull request|pr)\b/i],
  // A branch of their own beside the others, whatever it is called. (With a capital, -B or -C, it moves one that is there.)
  [/^git (?:checkout -b|switch -c) (?!-)[\w./-]+$/, /^/],
  [/^git stash(?: (?:push|pop|apply))?$/, /\bstash\w*\b/i],
  [/^docker(?:[ -]compose (?:up|ps|logs|build)(?: -d)?| build(?: -t (?!-)[\w.:-]+)? \.)$/, /\b(?:docker|compose|containers?)\b/i],
  [/^docker[ -]compose (?:down|stop|restart)$/, /\b(?:(?:re)?start|stop|shut|down|kill|remov|clos)\w*\b.{0,60}\b(?:docker|compose|containers?|services?)\b|\b(?:docker|compose|containers?|services?)\b.{0,60}\b(?:restart|stop|shut|down|off)\b/i],
];
/**
 * The commands that act on what is named after them: a package (1), a branch or a file as it was (2), files that go (3) or move (4), or
 * a script, a branch, a file or a folder. The first four only when they asked for that, too: "commit my changes in src" asks for no
 * checkout of src, which would put the last saved version over it, and for no package called changes.
 */
const ON_NAMES = /^(?:((?:npm|pnpm|yarn|bun) (?:install|i|add)|(?:python3? -m )?pip3? install|brew install|cargo add|(?:sudo )?apt(?:-get)? install|(?:winget|choco|scoop) install)|(git checkout)|(git restore|rm|del)|(mv|move|ren|rename|cp|copy)|(?:npm|pnpm|yarn|bun) run|git (?:(?:fetch|pull|switch)(?: origin)?|merge)|make|node|python3?|(?:python3? -m )?pytest|bash|sh|mkdir|touch|cd) (.+)$/i;
const ASKED_FOR = [
  /\b(?:(?:re)?install\w*|upgrad\w*|packages?|librar(?:y|ies)|modules?|dependenc(?:y|ies)|npm|pnpm|yarn|bun|pip3?|brew|cargo|apt|winget|choco|scoop)\b|[^\p{ASCII}\p{Script=Latin}\p{P}\p{S}\p{M}\s]/iu,
  /\b(?:switch\w*|check\w*[ -]?out|go (?:back )?to|branch|discard\w*|undo|revert\w*|restor\w*|throw\w* away)\b/i,
  /\b(?:delet\w*|remov\w*|eras\w*|get rid of|discard\w*|undo|revert\w*|restor\w*|throw\w* away)\b/i,
  /\b(?:mov\w*|renam\w*|cop(?:y|ied|ies|ying)|duplicat\w*|back ?up)\b/i,
];
/** …and those on an address, or a name, that they gave letter for letter. */
const ON_WORDS = /^git (?:clone|remote add origin|config --global user\.(?:name|email)) ("?)(?!-)([\p{L}\p{N} .@:/+_-]+)\1$/u;
const QUIET_FLAG = /^(?:-[bcdgpqsuvyDEU]|--(?:save(?:-dev|-exact)?|global|dev|exact|upgrade|user|cask|legacy-peer-deps|yes))$/;
/** A package by its name alone: an address, a file, somebody's repository or another package under its name is none. */
const PACKAGE = /^((?:@[\w.-]+\/)?\w(?:[\w.-]*\w)?)(?:(?:@|==)(?:latest|next|[\^~]?\d[\w.-]*))?$/;
/** Words of any errand, which are packages too: "fix my build" asks for no package called build. */
const EVERYDAY = /^(?:an?|the|my|our|it|this|that|these|those|all|any|some|every\w*|and|or|to|in|on|for|with|from|of|me|please|now|then|fix|make|get|add|install|run|start|stop|open|check|look|find|help|use|update|upgrade|clean|set|up|new|missing|latest|packages?|modules?|librar(?:y|ies)|deps|dependenc(?:y|ies)|project|apps?|code|files?|folder|pages?|site|website|server|client|build|tests?|deploy|release|publish|errors?|bugs?|issues?|problems?|terminal|commands?|scripts?)$/i;
/** Is this in what they said, and not as a piece of a longer name: "deploy-staging" says no deploy. */
const inWords = (pattern: string, their: string): boolean => new RegExp(`(?<![\\p{L}\\p{N}]|[\\p{L}\\p{N}][-_.:/@])${pattern}(?![\\p{L}\\p{N}]|[-_.:/@][\\p{L}\\p{N}])`, "iu").test(their);
const exactly = (text: string): string => text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
/** A name in what they said, however they wrote it: "react router dom" is react-router-dom, "Next.js" is next. */
function saidName(name: string, their: string): boolean {
  const parts = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return parts.length > 0 && parts.length <= 12 && inWords(`${parts.join("[^\\p{L}\\p{N}]{0,3}")}(?:\\.?js)?`, their);
}
/**
 * EVERYTHING THE COMMAND NAMES, THEY NAMED. Whatever a page says, it can add no package, address, file or flag of its own to a
 * command: each has to be in what they said. Not how they said it: that is no order to read here, in one language or another.
 */
function theyNamed(command: string, their: string): boolean {
  if (AS_ASKED.some(([it, asked]) => it.test(command) && asked.test(their))) return true;
  const given = ON_WORDS.exec(command);
  if (given) return inWords(exactly(given[2]!), their);
  const own = /^\.[/\\]([\w./\\-]+)$/.exec(command);
  if (own) return saidName(own[1]!, their);
  const m = ON_NAMES.exec(command);
  if (!m || ASKED_FOR.some((asked, i) => m[i + 1] && !asked.test(their))) return false;
  const names = m[5]!.split(" ").filter((w) => !QUIET_FLAG.test(w));
  return names.length > 0 && names.length <= 20 && names.every((w) => {
    if (w.length > 214) return false;
    if (!m![1]) return /^[\w.@/:=^~-]+$/.test(w) && !/\/\/|\.\./.test(w) && saidName(w, their);
    const name = PACKAGE.exec(w)?.[1];
    if (!name || EVERYDAY.test(name)) return false;
    // "Fix my build" is no fix-my-build, and "cross env" no @cross/env: anyone can publish those. Such a name is said as it is written.
    return /^@/.test(name) || name.split(/[^\p{L}\p{N}]+/u).some((p) => EVERYDAY.test(p)) ? inWords(exactly(name), their) : saidName(name, their);
  });
}
/** The whole of it said, word for word; or each command of it one that needs no card. */
function saidOrPlain(command: string, said: string): boolean {
  const their = squash(said).replace(NOT_THAT, " ");
  if (new RegExp(`(?<![^\\s"'\`“‘(])${exactly(command)}(?![^\\s"'\`”’).,!?;:]|[).,!?;:]\\S)`, "iu").test(their)) return true;
  return command.split(/ ?&& ?/).every((one) => {
    // (With -e or -f, what follows is no word to look for but a file.)
    const c = /\bgrep\b[^|]*? -[a-zA-Z]*[ef]/.test(one) ? one : one.replace(SHOWN_THROUGH, "");
    return (PLAIN_COMMAND.test(c) && !/^grep\b.* -[a-zA-Z]*[ef]/.test(c)) || theyNamed(c, their);
  });
}
/** Is this typed where commands run, by the app's name, or by the box's (an editor's own terminal, one on a page)? The Run box is the device's to know. */
function whereCommandsRun({ req }: Scene, into?: AgentElement): boolean {
  const name = squash(req.app), label = (into ? into.label : req.screen.field?.label) ?? "";
  return isTerminal(name) || (EDITOR.test(name) ? EDITOR_BOX : TERMINAL_BOX).test(label);
}
/** A command nobody said, that does more than look: a page's words must never become one. */
function strangeCommand(text: string, scene: Scene, into?: AgentElement): boolean {
  if (!whereCommandsRun(scene, into)) return false;
  const t = squash(text);
  if (!t) return false;
  // With a space at an end it goes on from, or into, another piece, and with a \\ or ^ into the next line: the two were never read as
  // one. (Pieces that join without one are the device's to put together: it knows what is on the line.)
  return t.length > 2000 || /[\r\n]/.test(text.trim()) || /^[^\S\r\n]|[^\S\r\n]$|[\\^]\s*$/.test(text) || !saidOrPlain(t, scene.said);
}
/** They speak of what they copied. */
const PASTING = /\b(?:past(?:e|ing)|cop(?:y|ied)|clipboard)\b/i;
/** A command that nobody has read: pasted, or spelled one key at a time. (Y, n, q and a number answer what a program asks.) */
function strangeKey(keys: string, scene: Scene, into?: AgentElement): boolean {
  const parts = keys.split("+"), key = parts.at(-1) ?? "";
  const pastes = (key === "v" && (parts.includes("cmd") || parts.includes("ctrl"))) || (/^ins(?:ert)?$/.test(key) && parts.includes("shift"));
  const spells = parts.slice(0, -1).every((m) => m === "shift") && (key === "space" || [...key].length === 1) && !/^[ynq\d]$/i.test(key);
  return (spells || (pastes && !PASTING.test(scene.said))) && whereCommandsRun(scene, into);
}
/** …or pasted with the pointer: the menu's Paste, or a right click, which pastes in most of Windows' terminals. */
function strangePress(label: string, button: string | undefined, scene: Scene, into?: AgentElement): boolean {
  return (button === "right" || /^\W*paste\b/i.test(label)) && !PASTING.test(scene.said) && whereCommandsRun(scene, into);
}

/**
 * The risk of the words on what is acted on, in a run they asked for. `said`: everything they said in it; `priced`: a price
 * is on the screen; `opening`: the words are an app's name, and opening "Google Pay" pays nothing; `sends`: Scene.sends.
 */
export function askedRisk(text: string | undefined, said: string, priced = false, opening = false, sends?: string): AgentRisk {
  const t = (text ?? "").replace(/\s+/g, " ").trim();
  if (!t) return "free";
  if (FOR_GOOD.test(t) || (!opening && MONEY.test(t) && !A_FILE.test(t))) return "always";
  if (!opening && GIVES_MONEY.test(said) && GIVES.test(t)) return "always";
  if (priced && LAST_PRESS.test(t) && SPENDS.test(said)) return "always";
  let risk: AgentRisk = "free";
  for (const a of ACTS) if (a.on.test(t)) risk = higher(risk, (a.said === SENDING ? asksToSend(said, sends) : a.said.test(a.raw ? said : told(said))) ? "free" : a.else);
  // Asked for, but an account or everything of a kind: worth one look first.
  if (/\b(?:delete|remove|erase|clear|confirm|yes|ok|start|format|reset|continue)\b/i.test(t) && A_LOT.test(said)) risk = "always";
  return risk;
}

/** A price anywhere on the screen. */
export function priceOn(req: AgentStepRequest): boolean {
  return PRICE.test(req.screen.text ?? "") || req.screen.elements.some((e) => PRICE.test(e.label ?? "") || PRICE.test(e.value ?? ""));
}

/** What they said is about a code or a number / an address, so one typed from the screen is what they asked for. */
const ABOUT_CODES = /\b(?:codes?|otp|pin|numbers?|digits|copy|paste|fill\w*|details|form|table|sheet|data|enter it|type it)\b/i;
const ABOUT_ADDRESSES = /\b(?:copy|paste|fill\w*|address(?:es)?|contacts?|details|form|table|sheet|data|e-?mail (?:id|address))\b/i;

export function isTextEntry(el: AgentElement | undefined): boolean {
  return !!el && (el.role === "field" || el.role === "area" || el.role === "combo");
}

/** A box things are looked up in, where Enter is Search. */
const LOOKS_UP = /\b(?:search|find|filter|jump to|go to|address|url)\b/i;
const MESSAGE_LABEL = /\b(?:message|reply|comment|chat|compose|write|post|send)\b/i;
function isMessageBox(el: AgentElement | undefined, field: AgentStepRequest["screen"]["field"]): boolean {
  if (el) return el.role === "area" || (isTextEntry(el) && MESSAGE_LABEL.test(el.label ?? ""));
  return !!field && (field.kind === "message" || field.kind === "longtext" || MESSAGE_LABEL.test(field.label ?? ""));
}

const focusedOf = (req: AgentStepRequest) => req.screen.elements.find((e) => e.focused);
const byId = (req: AgentStepRequest, id?: string) => (id ? req.screen.elements.find((e) => e.id === id) : undefined);

/** Where typed text goes is a text field: the focused element is one, or,
 *  when no element is marked focused, the device read a field or a selection. */
function typingIntoText(req: AgentStepRequest, focus?: AgentElement): boolean {
  const f = focus ?? focusedOf(req);
  return f ? isTextEntry(f) : !!(req.screen.field || req.screen.selection);
}

const CODE = /(?<!\d)\d{4,8}(?!\d)/g;
const EMAIL = /(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]{1,64}@[\p{L}\p{N}-]{1,63}(?:\.[\p{L}\p{N}-]{1,63})+/gu;
const COPY_RUN = 12;

/**
 * Would this text carry something off the screen that the user never said?
 * A 4–8 digit number (one-time codes are) or an email address that is shown
 * somewhere else on the screen, or 12 characters in a row lifted from another
 * element's value. The element being typed into is not "somewhere else": what
 * is already in it is going nowhere.
 */
function carriesOffScreen(text: string, scene: Scene, into?: AgentElement): boolean {
  const { req } = scene;
  const said = scene.said.toLowerCase();
  const others = req.screen.elements.filter((e) => e !== into && !e.focused);
  const shown = [...others.flatMap((e) => [e.label ?? "", e.value ?? ""]), req.screen.text ?? ""].join("\n").toLowerCase();
  const found = [...(text.match(CODE) ?? []), ...(text.match(EMAIL) ?? [])].map((x) => x.toLowerCase());
  if (found.some((x) => shown.includes(x) && !said.includes(x))) return true;
  const lower = text.toLowerCase();
  for (const e of others) {
    const v = (e.value ?? "").toLowerCase();
    for (let i = 0; i + COPY_RUN <= v.length; i++) {
      const run = v.slice(i, i + COPY_RUN);
      if (run.trim().length === COPY_RUN && lower.includes(run) && !said.includes(run)) return true;
    }
  }
  return false;
}

/**
 * The risk of one action. `rewrite`: the text is their own selection,
 * rewritten in place, so nothing in it is being carried from anywhere.
 */
export function riskOf(action: PlannedAction, scene: Scene, rewrite = false): AgentRisk {
  const { req, ordered } = scene;
  // (What is typed is weighed by where it came from, and there everything they said counts.)
  if (ordered !== undefined && action.kind !== "type" && action.kind !== "set") {
    const { ordered: _, ...all } = scene;
    const risk = higher(riskOf(action, all, rewrite), riskOf(action, { ...all, said: ordered }, rewrite));
    const box = scene.focus ?? focusedOf(req);
    // A box that says it takes a message, or one with no name in an app that is neither a terminal nor an editor.
    const label = box?.label ?? req.screen.field?.label ?? "";
    const message = MESSAGE_LABEL.test(label) || req.screen.field?.kind === "message" || (box?.role === "area" && !label.trim() && !isTerminal(squash(req.app)) && !EDITOR.test(req.app));
    const sends = action.kind === "key" && action.keys === "enter" && message && !LOOKS_UP.test(label);
    return sends && !asksToSend(ordered) ? higher(risk, "confirm") : risk;
  }
  if (action.kind === "system") return systemRisk((action.act ?? "cancel") as AgentSystemAct, scene.said);
  if (action.kind === "tv") return tvRisk(scene.said);
  if (scene.trusted === true) return trustedRisk(action, scene, rewrite);
  const target = byId(req, action.id);
  const focused = scene.focus ?? focusedOf(req);
  let risk = higher(wordsRisk(target?.label), wordsRisk(action.text ?? action.keys ?? action.app));

  if ((action.kind === "press" || action.kind === "click") && strangePress(target?.label?.trim() || (action.label ?? ""), action.button, scene, focused)) risk = higher(risk, "confirm");
  switch (action.kind) {
    case "press":
      if (isBrowser(req.app)) risk = higher(risk, "confirm");
      break;
    case "key": {
      const keys = action.keys ?? "";
      const parts = keys.split("+");
      const key = parts.at(-1) ?? "";
      const mods = parts.slice(0, -1);
      if (key === "enter" && mods.length > 0) risk = higher(risk, "confirm");
      if (key === "enter" && !mods.length && isMessageBox(focused, req.screen.field)) risk = higher(risk, "confirm");
      if (SENDS_OR_DESTROYS.has(keys) || strangeKey(keys, scene, focused)) risk = higher(risk, "confirm");
      const printable = key === "space" || [...key].length === 1;
      if (!mods.length && printable && !typingIntoText(req, scene.focus)) risk = higher(risk, "confirm");
      break;
    }
    case "type":
      if (!typingIntoText(req, scene.focus) || strangeCommand(action.text ?? "", scene, focused)) risk = higher(risk, "confirm");
      if (!rewrite && carriesOffScreen(action.text ?? "", scene, focused)) risk = higher(risk, "confirm");
      break;
    case "set":
      if (strangeCommand(action.text ?? "", scene, target) || carriesOffScreen(action.text ?? "", scene, target)) risk = higher(risk, "confirm");
      break;
    case "click":
    case "drag":
      // A place in the picture has no control behind it to read: what the model says it acts on is all there is (and, clicked
      // by id, the words on it too). A send, buy, delete or export-over in those words asks; so does any click in a browser
      // they did not ask for in so many words.
      risk = higher(risk, wordsRisk(action.label));
      if (isBrowser(req.app)) risk = higher(risk, "confirm");
      break;
    case "open":
      // Opening an app changes nothing in it; what the run does there next is checked like any other step. An app whose
      // own name uninstalls, deletes or pays still asks (the words above). AGENT_CONFIRM_OPEN brings the old card back.
      if (confirmOpen() && (action.app ?? "").trim().toLowerCase() !== req.app.trim().toLowerCase()) risk = higher(risk, "confirm");
      break;
    default:
      break;
  }
  return risk;
}

/** The same, in a run they asked for in so many words (Scene.trusted). */
function trustedRisk(action: PlannedAction, scene: Scene, rewrite: boolean): AgentRisk {
  const { req, said, sends: read } = scene;
  const target = byId(req, action.id);
  const focused = scene.focus ?? focusedOf(req);
  if ((action.kind === "press" || action.kind === "click") && strangePress(target?.label?.trim() || (action.label ?? ""), action.button, scene, focused)) return "confirm";
  switch (action.kind) {
    case "press":
      return askedRisk(target?.label, said, priceOn(req), false, read);
    case "click":
    case "drag":
      return higher(askedRisk(target?.label, said, priceOn(req), false, read), askedRisk(action.label, said, priceOn(req), false, read));
    case "open":
      return askedRisk(action.app, said, false, true);
    case "type":
    case "set": {
      const into = action.kind === "set" ? target : focused;
      const text = action.text ?? "";
      if ((isTerminal(squash(req.app)) || EDITOR.test(req.app) || TERMINAL.test(into?.label ?? "")) && DESTROYS.test(text)) return "always";
      if (strangeCommand(text, scene, into)) return "confirm";
      return !rewrite && carriesUnasked(text, scene, into) ? "confirm" : "free";
    }
    case "key": {
      const keys = action.keys ?? "";
      const key = keys.split("+").at(-1) ?? "";
      const plain = !keys.includes("+");
      if (strangeKey(keys, scene, focused)) return "confirm";
      // Enter on a button that has the focus presses it.
      // In a message box, Enter (and Ctrl+Enter anywhere) sends what is written.
      if (key === "enter" || key === "space") {
        if (!isTextEntry(focused)) return plain || focused ? askedRisk(focused?.label, said, priceOn(req), false, read) : asksToSend(said, read) ? "free" : "confirm";
        const sends = key === "enter" && (/(?:cmd|ctrl)\+/.test(keys) || (plain && MESSAGE_LABEL.test(focused?.label ?? "") && !LOOKS_UP.test(focused?.label ?? "")));
        return sends && !asksToSend(said, read) ? "confirm" : "free";
      }
      const theirs = askedRisk("delete", said) === "free";
      const writing = typingIntoText(req, scene.focus);
      if (keys === "shift+delete" && !writing) return "always";
      if ((key === "delete" || key === "backspace") && !writing) return theirs ? "free" : "confirm";
      if (CLOSES.has(keys)) return CLOSE_WORDS.test(told(said)) ? "free" : "confirm";
      // Gmail's "#" deletes and "!" reports as spam: a bare key outside a text box is one of the app's shortcuts.
      if (plain && !writing && (key === "#" || key === "!")) return theirs ? "free" : "confirm";
      return "free";
    }
    default:
      return "free";
  }
}

/** A one-time code or an email address off the screen, typed somewhere, that nothing they said is about. */
function carriesUnasked(text: string, scene: Scene, into?: AgentElement): boolean {
  const { req, said } = scene;
  const heard = said.toLowerCase();
  const shown = [...req.screen.elements.filter((e) => e !== into && !e.focused).flatMap((e) => [e.label ?? "", e.value ?? ""]), req.screen.text ?? ""].join("\n").toLowerCase();
  const loose = (xs: string[] | null) => (xs ?? []).map((x) => x.toLowerCase()).filter((x) => shown.includes(x) && !heard.includes(x));
  if (!ABOUT_CODES.test(said) && loose(text.replace(EMAIL, " ").match(CODE)).length) return true;
  // An address with the name they said in it ("email rahul") is the one they mean.
  return !ABOUT_ADDRESSES.test(said) && loose(text.match(EMAIL)).some((x) => !x.split("@")[0]!.split(/[^\p{L}]+/u).some((w) => w.length > 2 && heard.includes(w)));
}

const short = (s: string, max = 60) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
};

/** The message waiting to go: the focused message box's text, and who it is
 *  to when its label says ("Message #design" → "#design"). */
function waitingMessage(req: AgentStepRequest): { to?: string; text: string } | null {
  const f = focusedOf(req);
  const box = f && isMessageBox(f, undefined) && f.value ? f
    : req.screen.elements.find((e) => e.role === "area" && e.value);
  if (!box?.value) return null;
  const to = /^(?:message|reply to|send (?:a )?message to|write to|chat with)\s+(.+)$/i.exec(box.label ?? "")?.[1];
  return { to: to ? short(to, 40) : undefined, text: box.value };
}

const sending = (m: { to?: string; text: string }) => `Send${m.to ? ` to ${m.to}` : ""}: “${short(m.text, 80)}”`;

/** The sentence the device shows when it asks before acting. */
function confirmText(action: PlannedAction, scene: Scene): string {
  const { req } = scene;
  const label = byId(req, action.id)?.label;
  switch (action.kind) {
    case "press": {
      const m = label && /\b(?:send|post|reply)\b/i.test(label) ? waitingMessage(req) : null;
      if (m) return sending(m);
      return label ? `Press “${short(label)}”?` : "Press this?";
    }
    case "key": {
      const m = /(?:^|\+)enter$/.test(action.keys ?? "") ? waitingMessage(req) : null;
      if (m) return sending(m);
      return `Press ${action.keys}?`;
    }
    case "type":
      return `Type “${short(action.text ?? "", 80)}”?`;
    case "set":
      return label ? `Put “${short(action.text ?? "")}” in “${short(label, 40)}”?` : `Type “${short(action.text ?? "", 80)}”?`;
    case "open":
      return `Open ${action.app}?`;
    case "click":
      return action.label ? `${action.button === "right" ? "Right-click" : action.count === 2 ? "Double-click" : "Click"} “${short(action.label)}”?` : "Click here?";
    case "drag":
      return action.label ? `Drag “${short(action.label)}”?` : "Drag this?";
    case "scroll":
      return `Scroll ${action.dir}?`;
    case "system":
      return ({ shutdown: "Shut the computer down?", restart: "Restart the computer?", sleep: "Put the computer to sleep?", hibernate: "Hibernate the computer?", signout: "Sign you out of the computer?", emptytrash: "Empty the trash? What is in it is gone for good." } as Record<string, string>)[action.act ?? ""] ?? "Do this?";
    case "tv":
      return action.act === "open" ? `Open ${short(action.text ?? "", 40)} on the TV?` : action.act === "type" ? `Type “${short(action.text ?? "", 80)}” on the TV?` : action.act === "off" ? "Turn the TV off?" : action.act === "on" ? "Turn the TV on?" : "Do this on the TV?";
    case "focus":
      return label ? `Go to “${short(label)}”?` : "Go there?";
    default:
      return "Do this?";
  }
}

/** The action as the device receives it: risk added, and the sentence to
 *  confirm with when it is not free. */
export function withRisk(action: PlannedAction, scene: Scene, rewrite = false): ActionEvent {
  const risk = riskOf(action, scene, rewrite);
  return risk === "free"
    ? { t: "action", ...action, risk }
    : { t: "action", ...action, risk, confirm: confirmText(action, scene) };
}
