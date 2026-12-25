/**
 * ASK KNOWS X0 BOT: the guide to X0 Bot's own apps, in a step's message only when the step is about them (aboutX0): X0 Bot is
 * the app in front, or what they said names it or one of its parts. With it Ask can take someone round the app, point at its
 * controls, and work out what is wrong when something does not work.
 *
 * Written for the people who use the apps, in the words they see: nothing in it is internal (no providers, servers, code names
 * or settings), so nothing Ask repeats from it can be. PRIVATE_NOTE (prompt.ts) covers everything else.
 */
import type { AgentStepRequest } from "../../../shared/types/api.js";
import { X0_GUIDE_TEXT } from "./x0GuideText.js";

/** The guide, as the planner reads it. */
export const X0_GUIDE = X0_GUIDE_TEXT.trim();

/** X0 Bot's own line before the guide. */
export const X0_NOTE = "<x0bot> is X0 Bot's own guide to its apps, for people who use them. Use it to answer about X0 Bot, to take them through it "
  + "(point at its controls when it is in front), and to find what is wrong when something in it does not work: the likeliest cause first, then the fix, as steps they can follow. "
  + "Say only what it says or the screen shows: never guess at features.";

/**
 * X0 BOT IN A FEW LINES, IN EVERY STEP ON A COMPUTER whose message has no guide: what the app is made of and where things are, so a
 * question about it that names nothing the guide is fetched for ("where do I change how it writes?", "can someone else see my notes?")
 * is answered by one who lives there, and never with "I don't know that app".
 */
export const X0_MAP = "You live in X0 Bot and know it well; when they ask about it, or what they want is in it, say so plainly and exactly. "
  + "It is one app on their computer and phone: Keylessbord (hold the key, speak, and it is typed in any app), you (Alt twice, the pill, or \"hey Blip\" once switched on), "
  + "and their bots: Xobe in Talk for anything, Xode for code, Nudj for plans, reminders and calendar, Nomaz for trips, and ones they make. "
  + "Its window: Talk, Activities (what needs them, what is running, what is coming), Your bots, Make a bot, Today, Notes (meeting notes too) and Settings: "
  + "Account (plan, usage), This computer (key, pill, live words, start with the computer), Talking and writing (languages, how it writes, their words, its name), Notifications, "
  + "Privacy and your data (Your space holds what X0 knows about them), Connected apps, Help. "
  + "Not sure of a detail of it: say which of these pages has it, never invent one.";

/** The app in front is X0 Bot itself (the window's own name, or an older build's). */
const X0_APP = /\b(?:x0 ?bot|tailzu)\b/i;
/** Words that name X0 Bot, one of its parts, or a question about it or about Ask itself, in English, Hinglish and Hindi. */
const X0_WORDS = new RegExp([
  String.raw`\bx ?0\b`, String.raw`\bx[ -]?zero\b`, String.raw`\bex[ -]?zero\b`, String.raw`\bxo ?bot\b`, String.raw`\bblip\b`,
  String.raw`\bkeyless ?bo(?:a)?rd\b`, String.raw`\bnudj\b`, String.raw`\bnomaz\b`, String.raw`\bxode\b`, String.raw`\bxobe\b`, String.raw`\bsribbu\b`, String.raw`\bbabbl\b`, String.raw`\bchamen\b`,
  String.raw`\bdictat\w*`, String.raw`\bvoice typing\b`,
  // Not "sign in", "my account" or "QR" by themselves: those are said of any site, and ten thousand characters about X0 Bot went with every
  // step of a job on one. What it can do is asked of the list of abilities (abilities/list.ts), not of the guide.
  String.raw`\bwords? (?:left|limit|quota)\b`, String.raw`\blink (?:a|my|this) (?:computer|pc|laptop|mac)\b`, String.raw`\bhow (?:do i|to) use you\b`, String.raw`\bwho (?:are|made) you\b`,
  String.raw`\byour (?:settings|app|voice|name|language|accent|memory)\b`,
  // Ask asked about itself: why it did not hear, how it is called, stopped, muted, what it remembers.
  String.raw`\bwhy (?:do(?:n't| not)?|did(?:n't| not)?|are(?:n't)?|can(?:'t|not)?|won't) you\b`,
  String.raw`\byou (?:didn't|don't|do not|did not|can't|cannot|stopped|stop|keep) (?:hear\w*|listen\w*|understand\w*|talk\w*|speak\w*|respond\w*|answer\w*|interrupt\w*|cut\w*)\b`,
  String.raw`\b(?:can|do) you (?:hear me|remember (?:me|my|what)|know (?:me|about me|my name|who i am))\b`, String.raw`\bwhat do you (?:know|remember) about me\b`,
  String.raw`\bhow (?:do|can) i (?:call|wake|stop|mute|unmute|hide|close|move|talk to|use) you\b`, String.raw`\bwake (?:word|on (?:my |your )?voice)\b`,
  String.raw`\b(?:what|which) plan am i on\b`, String.raw`\bmy usage\b`,
  String.raw`\btum(?:hari|hara|hare)? (?:kaun|awaa?z|naam|setting\w*|sun(?:te|ti)?|kyu\w*)\b`, String.raw`\baap(?:ki|ka|ke)? (?:kaun ho|awaa?z|naam kya|setting\w*|sun(?:te|ti) kyu\w*)\b`,
  "ब्लिप", "एक्स ?(?:ज़ीरो|ज़ीरो|जीरो)", "कीलेस ?बोर्ड", "डिक्टेशन", "तुम कौन", "आप कौन ह", "(?:तुम्हारी|तुम्हारा|आपकी|आपका) (?:आवाज़|आवाज|नाम|सेटिंग)", "(?:तुम|आप) (?:सुन )?क्यों न",
].join("|"), "iu");

/** Is this step about X0 Bot: its app in front, or its name or parts in what was said (this step's words and the run's)? */
export function aboutX0(req: Pick<AgentStepRequest, "app" | "history">, said: string): boolean {
  if (X0_APP.test(req.app ?? "")) return true;
  const words = [said, ...(req.history ?? []).map((t) => t.said ?? "")].join(" ").replace(/[’‘]/g, "'");
  return X0_WORDS.test(words);
}
