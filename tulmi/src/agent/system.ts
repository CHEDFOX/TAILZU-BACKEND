/**
 * THE COMPUTER ITSELF, BY WORDS: "shut down the PC", "volume to 40", "lock the screen", "take a screenshot".
 *
 * These are one act of the operating system each, and were done, when at all, by hunting through its menus, with a card
 * asking leave on the way. They are done directly: on an app that has them (capability "System") by one action of its own,
 * `{ kind: "system", act, value?, inS? }`; on a Windows app built before that, through the Run box (Win+R), in three plain
 * steps with no model. Asked for in so many words is the yes: there is no card. An act that ends their session waits a few
 * seconds on the device first (desktop.system.graceMs), in which Esc or "stop" calls it off, and it never forces an app shut:
 * one with unsaved work still stops it, as the system's own menu does.
 *
 * The planner has the same acts as a line, SYSTEM <act> [<value>] [in <n> min], for a job that ends in one ("save this and
 * shut down"). An act of these nobody asked for in words (a page that says "restart now") still asks (risk.ts).
 */
import type { AgentStepRequest, AgentSystemAct } from "../../../shared/types/api.js";

export type SystemAct = AgentSystemAct;
export interface SystemCommand { act: SystemAct; value?: number; inS?: number }

/** Every act, and what the planner may write. */
export const COMPUTER_ACTS: readonly SystemAct[] = [
  "shutdown", "restart", "sleep", "hibernate", "signout", "lock", "screenoff", "cancel",
  "volume", "volumeup", "volumedown", "mute", "unmute", "brightness", "brightnessup", "brightnessdown",
  "playpause", "next", "previous", "screenshot", "showdesktop", "darkmode", "lightmode", "emptytrash",
];
/** Ends or suspends what they are doing: done only when they asked for that. */
export const POWER_ACTS: ReadonlySet<SystemAct> = new Set<SystemAct>(["shutdown", "restart", "sleep", "hibernate", "signout"]);

/** Never "windows" ("windows band karo" closes the windows) nor "device" (their headset). */
const PC = "(?:the |my |this |your )?(?:whole |entire )?(?:pc|computer|laptop|desktop|machine|system|mac|macbook|imac|notebook)";
/** The same as it is said in Hinglish, before its verb: "bhai mera laptop ko". */
const PC_HI = `(?:(?:bhai|yaar|zara|arre) )*(?:(?:mera|meri|mere|apna|yeh|ye|is) )?${PC}(?: ko)?`;
const SCREEN = "(?:the |my |this )?(?:screen|display|monitor)";
const VOL = "(?:the |my )?(?:volume|sound|audio|speakers?|awaa?z)(?: of (?:the |my )?(?:pc|computer|laptop|system|mac))?";
const BRI = "(?:the |my )?(?:screen |display )?brightness";
const OFF = "(?: ?(?:down|off))";
const HI = "(?: ?(?:kar ?(?:do|dena|dijiye|de)|karo|kardo|kar))";

const RULES: ReadonlyArray<readonly [RegExp, SystemAct]> = [
  [new RegExp(`^(?:cancel|stop|abort|call off|don't|do not) (?:the |that )?(?:shut ?down|shutting down|restart(?:ing)?|reboot|sleep|timer)(?: timer)?$`), "cancel"],
  [new RegExp(`^(?:shut ?down|power ?(?:off|down)|poweroff)(?: ${PC})?$|^(?:shut|turn|switch|power) ${PC}${OFF}$|^(?:turn|switch) off ${PC}$|^${PC_HI} (?:shut ?down|band|off)${HI}$|^shut ?down ${HI}$`), "shutdown"],
  [new RegExp(`^(?:restart|reboot|re-start|re-boot)(?: (?:${PC}|windows))$|^reboot$|^${PC_HI} (?:restart|reboot|phir se (?:chalu|start))${HI}$`), "restart"],
  [new RegExp(`^(?:put|send) ${PC} (?:to|in|into) (?:sleep|sleep mode)$|^(?:sleep|suspend) ${PC}$|^(?:go (?:to|into) )?sleep mode$|^${PC_HI} (?:sleep)(?: (?:pe|par|mode|mein|me))?${HI}$`), "sleep"],
  [new RegExp(`^hibernate(?: ${PC})?$|^put ${PC} (?:in|into) hibernat(?:e|ion)$`), "hibernate"],
  [new RegExp(`^(?:sign|log) ?(?:me )?(?:out|off)(?: of| from)? (?:${PC}|windows)$`), "signout"],
  [new RegExp(`^lock (?:${PC}|${SCREEN}|it)$|^lock$|^(?:${PC_HI}|${SCREEN}) lock${HI}$`), "lock"],
  [new RegExp(`^(?:turn|switch) off ${SCREEN}$|^(?:turn|switch) ${SCREEN} off$|^${SCREEN} (?:band|off)${HI}$`), "screenoff"],
  [new RegExp(`^(?:un-?mute)(?: (?:${PC}|${VOL}|it))?$|^(?:turn|switch) (?:the |my )?(?:sound|audio|volume) (?:back )?on$|^${VOL} (?:chalu|on)${HI}$`), "unmute"],
  [new RegExp(`^(?:mute|silence)(?: (?:${PC}|${VOL}|it|everything))?$|^(?:turn|switch) (?:off ${VOL}|${VOL} off)$|^${VOL} (?:band|mute|off)${HI}$`), "mute"],
  [new RegExp(`^(?:turn|set|put|raise|bring) ${VOL} (?:all the way )?(?:up )?(?:to )?(?:the )?(?:max(?:imum)?|full)$|^(?:full|max(?:imum)?) volume$|^${VOL} full${HI}?$`), "volume"],
  [new RegExp(`^(?:turn|crank|pump|bring) (?:up ${VOL}|${VOL} up)(?: (?:a (?:bit|little|lot)|more))?$|^(?:increase|raise|boost) ${VOL}(?: (?:a (?:bit|little|lot)|more))?$|^${VOL} up$|^(?:make it )?louder$|^${VOL} (?:(?:thod[aei]|aur|zara) )*(?:badha(?:o| ?do)|zyada${HI}|tez${HI}|increase${HI})$`), "volumeup"],
  [new RegExp(`^(?:turn|bring) (?:down ${VOL}|${VOL} down)(?: (?:a (?:bit|little|lot)|more))?$|^(?:decrease|lower|reduce) ${VOL}(?: (?:a (?:bit|little|lot)|more))?$|^${VOL} down$|^(?:make it )?quieter$|^${VOL} (?:(?:thod[aei]|aur|zara) )*(?:kam${HI}|ghata(?:o| ?do)|dheer[ei]${HI}|decrease${HI})$`), "volumedown"],
  [new RegExp(`^(?:turn|bring) (?:up ${BRI}|${BRI} up)(?: (?:a (?:bit|little|lot)|more))?$|^(?:increase|raise) ${BRI}(?: (?:a (?:bit|little|lot)|more))?$|^${BRI} up$|^(?:make (?:the |my )?(?:screen|display) )brighter$|^${BRI} (?:(?:thod[aei]|aur|zara) )*(?:badha(?:o| ?do)|zyada${HI})$`), "brightnessup"],
  [new RegExp(`^(?:turn|bring) (?:down ${BRI}|${BRI} down)(?: (?:a (?:bit|little|lot)|more))?$|^(?:decrease|lower|reduce) ${BRI}(?: (?:a (?:bit|little|lot)|more))?$|^${BRI} down$|^(?:make (?:the |my )?(?:screen|display) )(?:dimmer|darker)$|^dim ${SCREEN}$|^${BRI} (?:(?:thod[aei]|aur|zara) )*(?:kam${HI}|ghata(?:o| ?do))$`), "brightnessdown"],
  [/^(?:play|pause|resume)$|^(?:pause|resume|stop) (?:the |my )?(?:music|song|songs|audio|playback)$|^play ?\/? ?pause$/, "playpause"],
  [/^(?:(?:play |skip to )?(?:the )?next (?:song|track)|skip(?: (?:this|the)?(?: ?(?:song|track)))|(?:agla|next) gaana(?: (?:chalao|lagao|bajao))?)$/, "next"],
  [/^(?:(?:play |go back to )?(?:the )?(?:previous|last) (?:song|track)|pichla gaana(?: (?:chalao|lagao|bajao))?)$/, "previous"],
  [/^(?:take|capture|grab|get|save) (?:a |the |me a )?(?:screen ?shots?|screen ?grab|picture of (?:the|my) screen)(?: of (?:the|my|this) (?:screen|whole screen|page|window))?$|^screenshot(?: (?:the|my|this) (?:screen|page|window)| lo| le lo)?$/, "screenshot"],
  [/^(?:show|go to|see) (?:me )?(?:the |my )?desktop$|^minimi[sz]e (?:all|everything|all (?:the |my )?(?:windows|apps))$|^hide (?:all (?:the |my )?windows|everything)$/, "showdesktop"],
  [new RegExp(`^(?:(?:turn|switch) on|enable|use|switch to|go|set|activate) (?:the |to )?(?:system )?dark (?:mode|theme)(?: on ${PC})?$|^(?:turn|switch) (?:the )?dark mode on$|^(?:turn|switch) off (?:the )?light mode$|^dark mode(?: (?:on|chalu)(?:${HI})?)?$`), "darkmode"],
  [new RegExp(`^(?:(?:turn|switch) on|enable|use|switch to|go|set|activate) (?:the |to )?(?:system )?light (?:mode|theme)(?: on ${PC})?$|^(?:turn|switch) (?:the )?light mode on$|^(?:turn|switch) (?:off (?:the )?dark mode|(?:the )?dark mode off)$|^disable (?:the )?dark mode$|^light mode(?: (?:on|chalu)(?:${HI})?)?$`), "lightmode"],
  [/^empty (?:the |my )?(?:trash|bin|recycle bin|recycling bin|rubbish bin)$/, "emptytrash"],
];
const LEVEL = new RegExp(`^(?:set|turn|put|change|make|bring|keep|lower|raise|reduce|increase|decrease)?\\s*(?:up |down )?(${VOL}|${BRI})(?: (?:up|down))?(?: (?:to|at|level))* (\\d{1,3})(?: ?(?:%|percent|per cent|pe|par))?(?:${HI})?$`);
const LEVEL_WORDS: Record<string, number> = { half: 50, "half way": 50, halfway: 50, max: 100, maximum: 100, full: 100, minimum: 5, min: 5, zero: 0, quarter: 25 };
const DELAY = /\s+(?:in|after)\s+(\d{1,3}|a|an|half an|one|two|three|five|ten|fifteen|twenty|thirty|forty five|sixty)\s+(seconds?|secs?|minutes?|mins?|hours?|hrs?)$/;
const NUMBERS: Record<string, number> = { a: 1, an: 1, one: 1, "half an": 0.5, two: 2, three: 3, five: 5, ten: 10, fifteen: 15, twenty: 20, thirty: 30, "forty five": 45, sixty: 60 };
const DELAY_MAX_S = 12 * 3600;

/** The seconds "in 10 minutes" says, and the words without it. */
function delayOf(s: string): { rest: string; inS?: number } {
  const m = DELAY.exec(s);
  if (!m) return { rest: s };
  const n = NUMBERS[m[1]!] ?? Number(m[1]);
  const inS = Math.round(n * (/^s/.test(m[2]!) ? 1 : /^h/.test(m[2]!) ? 3600 : 60));
  return Number.isFinite(inS) && inS > 0 && inS <= DELAY_MAX_S ? { rest: s.slice(0, m.index), inS } : { rest: s };
}

/** The one act these words ask for, whole; null when they ask for anything more or else. `clean`: grammar.ts commandText. */
export function systemCommand(clean: string): SystemCommand | null {
  const said = clean.toLowerCase().replace(/[’‘]/g, "'").replace(/%/g, " percent").replace(/[.!,]+/g, " ").replace(/\s+/g, " ").trim();
  if (!said || said.length > 90) return null;
  const { rest, inS } = delayOf(said);
  const worded = rest.replace(new RegExp(`\\b(?:to|at) (${Object.keys(LEVEL_WORDS).join("|")})$`), (_m, w: string) => `to ${LEVEL_WORDS[w]}`);
  // "Increase the volume 20", "by 20": so much more, not up to 20.
  const by = /^(increase|raise|lower|reduce|decrease|boost)\b(?!.*\bto \d)(.*?)(?: by)? \d{1,3}(?: ?(?:%|percent|per cent))?$/.exec(worded);
  if (by) { const c = systemCommand(`${by[1]}${by[2]}`); return c && /^(?:volume|brightness)(?:up|down)$/.test(c.act) ? c : null; }
  const level = LEVEL.exec(worded);
  if (level) return { act: /brightness/.test(level[1]!) ? "brightness" : "volume", value: Math.max(0, Math.min(100, Number(level[2]))) };
  for (const [re, act] of RULES) {
    if (!re.test(rest)) continue;
    if (act === "volume") return { act, value: 100 };
    if (inS && !POWER_ACTS.has(act) && act !== "lock") return null;
    return { act, ...(inS ? { inS } : {}) };
  }
  return null;
}

/** The planner's line: "shutdown", "volume 40", "restart in 10 min". */
export function parseComputerAct(arg: string): SystemCommand | null {
  const m = /^([a-z][a-z _-]*?)\s*(?:[|:]?\s*(\d{1,3})\s*%?)?(?:\s+in\s+(\d{1,3})\s*(s|sec|secs|seconds?|m|min|mins|minutes?|h|hours?))?\s*\.?$/i.exec(arg.trim());
  if (!m) return null;
  const name = m[1]!.toLowerCase().replace(/[ _-]+/g, "");
  const act = ({ poweroff: "shutdown", reboot: "restart", logout: "signout", logoff: "signout", suspend: "sleep", displayoff: "screenoff", desktop: "showdesktop", play: "playpause", pause: "playpause", dark: "darkmode", light: "lightmode" } as Record<string, SystemAct>)[name]
    ?? COMPUTER_ACTS.find((a) => a === name);
  if (!act) return null;
  const value = m[2] !== undefined ? Math.max(0, Math.min(100, Number(m[2]))) : undefined;
  if ((act === "volume" || act === "brightness") && value === undefined) return null;
  const inS = m[3] ? Math.min(DELAY_MAX_S, Number(m[3]) * (/^s/i.test(m[4]!) ? 1 : /^h/i.test(m[4]!) ? 3600 : 60)) : undefined;
  return { act, ...(value !== undefined && (act === "volume" || act === "brightness") ? { value } : {}), ...(inS && (POWER_ACTS.has(act) || act === "lock") ? { inS } : {}) };
}


/** What they said that asks for each act that ends their session, in any words: with none of them, the act was not theirs. */
const ASKED_FOR: Partial<Record<SystemAct, RegExp>> = {
  shutdown: /\bshut(?:ting)? ?(?:(?:it|everything|the \w+|my \w+|this \w+) )?down\b(?=\s*(?:$|[,.!?]|(?:the |my |this |your )?(?:whole )?(?:pc|computer|laptop|desktop|machine|system|mac\w*|imac|notebook)\b|it\b|everything\b|and\b|then\b|when\b|after\b|once\b|in\b|at\b|now\b|please\b|for me\b|kar))|\bpower(?:ing)? ?(?:it )?(?:off|down)\b|\b(?:turn|switch)(?:ing)? (?:off (?:the |my |this )?(?:pc|computer|laptop|desktop|machine|system|mac\w*)|(?:the |my |this )?(?:pc|computer|laptop|desktop|machine|system|mac\w*) off)\b|\b(?:pc|computer|laptop|desktop|system) (?:ko )?(?:band|off)\b/i,
  restart: /\b(?:re-?start|re-?boot)(?:ing)?\b(?=\s*(?:$|[,.!?]|(?:the |my |this |your )?(?:pc|computer|laptop|desktop|machine|system|mac\w*|windows)\b|and\b|then\b|when\b|after\b|once\b|in\b|at\b|now\b|please\b|kar))|\bturn (?:the |my )?(?:pc|computer|laptop) off and on\b/i,
  sleep: /\b(?:sleep|suspend)\b/i,
  hibernate: /\bhibernat\w*\b/i,
  signout: /\b(?:sign|log)(?:ging|ing)? ?(?:me )?(?:out|off)\b(?=\s*(?:$|[,.!?]|(?:of |from )?(?:the |my |this )?(?:pc|computer|laptop|desktop|system|mac\w*|windows)\b|and\b|then\b|when\b|after\b|now\b|please\b))|\bswitch users?\b/i,
};
/** "Don't shut down, just close Chrome" asks for no shutdown. */
export const NOT_THAT = /\b(?:don[’']?t|do not|never|without|instead of)\b[^,.;]{0,40}|\b\w+ (?:mat|nahi|nahin|na) (?:kar\w*|karo)\b/gi;
/** Whether an act may run on their words alone. Emptying the trash cannot be taken back, and always asks. */
export function systemRisk(act: SystemAct, said: string): "free" | "confirm" | "always" {
  if (act === "emptytrash") return "always";
  const re = ASKED_FOR[act];
  return !re || re.test(said.replace(NOT_THAT, " ")) ? "free" : "confirm";
}

const wait = (s: number) => (s < 90 ? `${s} seconds` : s < 5400 ? `${Math.round(s / 60)} minutes` : `${Math.round(s / 360) / 10} hours`);
/** Leaves nobody there to finish the run: the task is done as it starts (routes/ask/agent.ts, a task from the phone). */
export const endsTheRun = (c: SystemCommand): boolean => !c.inS && (POWER_ACTS.has(c.act) || c.act === "lock");
/** What Ask says as it does it. */
export function systemSay(c: SystemCommand): string {
  const when = c.inS ? ` in ${wait(c.inS)}` : "";
  switch (c.act) {
    case "shutdown": return c.inS ? `Shutting down${when}. Say "cancel the shutdown" to stop it.` : "Shutting down. Press Esc to stop me.";
    case "restart": return c.inS ? `Restarting${when}. Say "cancel the restart" to stop it.` : "Restarting. Press Esc to stop me.";
    case "sleep": return `Going to sleep${when}.`;
    case "hibernate": return `Hibernating${when}.`;
    case "signout": return c.inS ? `Signing you out${when}.` : "Signing you out. Press Esc to stop me.";
    case "lock": return `Locking it${when}.`;
    case "screenoff": return "Screen off.";
    case "cancel": return "Okay, it's called off.";
    case "volume": return c.value === 0 ? "Volume off." : `Volume at ${c.value}.`;
    case "volumeup": return "Louder.";
    case "volumedown": return "Quieter.";
    case "mute": return "Muted.";
    case "unmute": return "Sound's back on.";
    case "brightness": return `Brightness at ${c.value}.`;
    case "brightnessup": return "Brighter.";
    case "brightnessdown": return "Dimmer.";
    case "playpause": return "Okay.";
    case "next": return "Next one.";
    case "previous": return "Back one.";
    case "screenshot": return "Got it, saved in your Pictures.";
    case "showdesktop": return "Here's your desktop.";
    case "darkmode": return "Dark mode on.";
    case "lightmode": return "Light mode on.";
    case "emptytrash": return "Emptying the trash.";
  }
}

// ---- an app built before "System", on Windows: the Run box ----------------------------------------------------------------

const keys = (code: number, times: number) => `powershell -w hidden -c "$s=New-Object -Com WScript.Shell;1..${times}|%{$s.SendKeys([char]${code})}"`;
const taps = (...codes: number[]) => `powershell -w hidden -c "$s=New-Object -Com WScript.Shell;${codes.join(",")}|%{$s.SendKeys([char]$_)}"`;
const PERSONALIZE = "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize";
const THEME = (light: 0 | 1) => `powershell -w hidden -c "$k='${PERSONALIZE}';sp $k AppsUseLightTheme ${light};sp $k SystemUsesLightTheme ${light}"`;
/** What the Run box is given for each act, on Windows; an act missing here is the planner's. Never /f: unsaved work still stops it. */
export function runBox(c: SystemCommand): string | null {
  switch (c.act) {
    // A timer over 0 closes apps by force, so a delayed one is the planner's to say no to, or the app's own.
    case "shutdown": return c.inS ? null : "shutdown /s /t 0";
    case "restart": return c.inS ? null : "shutdown /r /t 0";
    case "signout": return c.inS ? null : "shutdown /l";
    case "hibernate": return c.inS ? null : "shutdown /h";
    case "cancel": return "shutdown /a";
    case "sleep": return c.inS ? null : `powershell -w hidden -c "Add-Type -A System.Windows.Forms;[Windows.Forms.Application]::SetSuspendState(0,0,0)"`;
    case "lock": return c.inS ? null : "rundll32.exe user32.dll,LockWorkStation";
    // 173 only turns it over. Down and up again is sound on at the level it was, whatever it was before; then one more is silence.
    case "mute": return taps(174, 175, 173);
    case "unmute": return taps(174, 175);
    case "volumeup": return keys(175, 5);
    case "volumedown": return keys(174, 5);
    case "volume": return `powershell -w hidden -c "$s=New-Object -Com WScript.Shell;1..50|%{$s.SendKeys([char]174)};1..${Math.max(1, Math.round((c.value ?? 50) / 2))}|%{$s.SendKeys([char]${(c.value ?? 50) > 0 ? 175 : 174})}"`;
    case "playpause": return keys(179, 1);
    case "next": return keys(176, 1);
    case "previous": return keys(177, 1);
    case "brightness": return `powershell -w hidden -c "(gwmi -N root/WMI WmiMonitorBrightnessMethods).WmiSetBrightness(1,${c.value ?? 50})"`;
    case "darkmode": return THEME(0);
    case "lightmode": return THEME(1);
    default: return null;
  }
}

/** Where a run through the Run box has got to, from its history: 0 to open it, 1 to type, 2 to press Enter, 3 done; -1 when it went another way. */
export function runBoxStep(req: AgentStepRequest): number {
  const did = (req.history ?? []).filter((t) => t.did);
  if (!did.length) return 0;
  if (did.some((t) => t.result === "failed" || t.result === "declined")) return -1;
  // The Run box did not come up: what would be typed next is not a command but words in whatever is in front.
  if (did[0]!.result !== "ok") return -1;
  const verbs = did.map((t) => t.did!.split(" ")[0]);
  const want = ["KEY", "TYPE", "KEY"];
  return verbs.length <= 3 && verbs.every((v, i) => v === want[i]) ? verbs.length : -1;
}
