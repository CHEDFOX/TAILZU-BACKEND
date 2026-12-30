/**
 * WHAT X0 CAN DO, SAID ONCE, FOR EVERY BRAIN THAT HAS TO KNOW IT: Ask on the computer (agent/), the one key's brain (askDecide/) and
 * Xobe with their bots (bots/, front/). Each used to have its own few lines, or none: Ask left out drawing, lessons, web search and
 * the computer itself when asked what it can do, and Xobe answered from a model's guess.
 *
 *   abilitiesText({ at, ... }) -> a short list in plain words, only of what is on for this person and this device
 *
 * It says what can be done, never how it is made (agent/prompt.ts PRIVATE_NOTE), and nothing that is switched off: the caller passes
 * what is on. Pure: no config, no store, so it can be used anywhere and tested whole.
 */
import type { AgentStepRequest } from "../../../shared/types/api.js";

export interface AbilitiesOn {
  /** Whose list it is: Ask on the computer in front of them, or Xobe (its chat, on the phone or in the window). */
  at: "ask" | "xobe";
  /** Ask: draws and writes on the screen itself, and teaches an idea on a board (capability UiBoard). */
  draws?: boolean;
  /** Ask: the computer's own acts (capability System, or a Windows app's Run box). */
  system?: boolean;
  /** Ask: the TV at home, which let this computer in (capability Tv). */
  tv?: boolean;
  /** Ask: their files and folders (capability DeviceFiles). */
  files?: boolean;
  /** Ask: screenshots, and clips when `clips`. */
  looks?: boolean;
  clips?: boolean;
  /** The web can be searched. */
  search?: boolean;
  /** Names of the apps they connected. */
  apps?: readonly string[];
  /** Ask: names of the sites they are signed in to through X0 Bot. */
  sites?: readonly string[];
  /** Their bots, by the name shown and what each is for. */
  bots?: ReadonlyArray<{ name: string; does?: string }>;
  /** Xobe: a computer of theirs is linked, so Blip there can be handed a job. */
  computer?: boolean;
  /** Xobe: pictures can be made; films too. */
  pictures?: boolean;
  films?: boolean;
  /** Xobe: Word, Excel and PowerPoint files can be made. */
  office?: boolean;
}

const one = (s: string, max: number) => { const t = s.replace(/\s+/g, " ").trim(); return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t; };
const few = (names: readonly string[], max = 12) => names.slice(0, max).map((n) => one(n, 40)).join(", ") + (names.length > max ? " and more" : "");

/** The list, a line each, "- " first. */
export function abilitiesText(on: AbilitiesOn): string {
  const lines: string[] = [];
  if (on.at === "ask") {
    lines.push("Work any app or website on this computer for them, start to finish: open it, click, type, scroll, fill, send, book, order, change settings.");
    lines.push("Show where things are on the screen and explain what is on it: errors, pages, documents.");
    if (on.looks) lines.push(`See the screen itself: a screenshot${on.clips ? ", or a few seconds of recording for what moves or plays" : ""}.`);
    if (on.draws) lines.push("Draw or write anything right on the screen (a star, a diagram, a word), change it or clear it, and teach an idea step by step on a board.");
    if (on.system) lines.push("The computer itself: shut down, restart, sleep, lock, sign out, volume, brightness, dark mode, play and pause, a screenshot, show the desktop, empty the bin; now or in some minutes.");
    if (on.tv) lines.push("Their TV: on and off, volume, play and pause, open an app on it, type on it.");
    if (on.files) lines.push("Their files and folders: find, open, move, copy, rename, tidy, bin, with undo.");
    lines.push("Write at the cursor, and rewrite, translate or shorten the text they selected.");
  } else {
    lines.push("Answer, explain, think something through with them, write anything.");
    lines.push("Plans, reminders, to-dos and events for their days, and things done again on a schedule.");
    if (on.pictures) lines.push(`Make pictures, posters and logos${on.films ? ", and films" : ""}.`);
    if (on.office) lines.push("Make Word, Excel and PowerPoint files, and change them after.");
    lines.push(on.computer
      ? "Do a job on their computer: Blip there works its apps, files and settings (open, find, send, shut down) when asked from here, and comes out on its screen to show them when they want him."
      : "On their computer, Blip works its apps, files and settings for them: they press the X0 key there, or link the computer to ask from here.");
  }
  if (on.search) lines.push("Look up anything current on the web: news, prices, scores, weather, how something is done.");
  if (on.apps?.length) lines.push(`Their connected apps: ${few(on.apps)}.`);
  else if (on.at === "xobe") lines.push("Their mail, calendar, notes and other apps, once they connect them in Connected apps.");
  if (on.sites?.length) lines.push(`The sites they are signed in to (${few(on.sites)}): find things there and order them in the browser here, up to paying.`);
  if (on.bots?.length) lines.push(`Their bots, each for its own work: ${on.bots.slice(0, 14).map((b) => (b.does ? `${one(b.name, 40)} (${one(b.does, 90)})` : one(b.name, 40))).join("; ")}.`);
  return lines.map((l) => `- ${l}`).join("\n");
}

/** What Ask can do on this step's device. */
export function askAbilities(req: Pick<AgentStepRequest, "platform" | "capabilities" | "flow">, more: Pick<AbilitiesOn, "search" | "apps" | "bots" | "sites"> = {}): AbilitiesOn {
  const has = (c: string) => req.capabilities?.includes(c) === true;
  const can = req.flow?.can ?? [];
  return {
    at: "ask", draws: has("UiBoard"), system: has("System") || req.platform === "win", tv: has("Tv"), files: has("DeviceFiles"),
    looks: has("PictureHands") || can.includes("picture"), clips: can.includes("clip"), ...more,
  };
}

/**
 * THEY ASK WHAT X0 CAN DO, in English, Hinglish or Hindi, however put: "what can you do", "what all can you help with", "are you able
 * to draw", "what are your features", "tum kya kya kar sakte ho", "aap kya kar sakti ho", "तुम क्या कर सकते हो".
 * Not "what can you do about this error" (that is about the error) nor "what can I do here".
 *
 * In Hinglish and Hindi the same words ask what can be done about anything ("laptop slow hai kya kar sakte hain", "goa me kya kya kar
 * sakte hain"), and in English what a thing is good for ("what can you do with python"). So there the question has to be the whole of
 * what was said, but for a greeting and "batao"; "kya kar sakte hain", with nobody named, is about something, never X0.
 */
const X0 = "(?:x0(?: bot)?|blip|xobe)";
const HELLO = String.raw`(?:(?:hey|hi|hello|ok|okay|so|and|then|well|please|yo|a(?:ch|cch|chh)a|arre|are|bhai|yaar|suno|aur|to|toh|waise|vaise|namaste|${X0}|(?:mujhe |zara )?(?:batao|bata ?do)|(?:can you |could you |please )?tell me|i want to know|i'm new(?: here)?|(?:who|what) (?:are|r) (?:you|u))[\s,.!?]+)*`;
const SAKTE = String.raw`(?:kar|kr)\s*(?:sak(?:te|ti|ta)|let[aei])`;
const KYA = String.raw`(?:aur\s+)?kya(?:[ -]?kya)?(?:\s+(?:sab|kuch|aur))?`;
const FOR_ME = String.raw`(?:mere liye\s+|hamare liye\s+)?`;
const HI_END = String.raw`(?:\s+(?:tum|aap|tu|bhai|yaar|mere liye|batao|bata ?do|zara))*[\s?!.]*$`;
const ABOUT_ABILITIES = new RegExp([
  String.raw`(?:^${HELLO}|[.!?]\s+${HELLO})what (?:all |else |other things |things |stuff |kind of things |sort of things )?(?:can|could|do) (?:you|u|${X0}) (?:actually |really |even |all )?(?:do|help(?: me)?(?: with)?|offer|know how to do)(?=\s*(?:$|[?!.,]|for me\b|here\b|exactly\b|on my\b|and\b|then\b|now\b|these days\b))`,
  String.raw`\bwhat (?:are|r) (?:all )?(?:you|u) (?:capable of|able to do|good at|for)\b(?! (?:about|with|if)\b)`,
  String.raw`\bwhat(?:'s| is| are) (?:all )?(?:your|x0'?s|blip'?s|xobe'?s) (?:abilit(?:y|ies)|capabilit(?:y|ies)|features?|skills?|powers?|functions?|use)\b`,
  String.raw`\b(?:list|show(?: me)?|tell me(?: about)?|explain) (?:all )?(?:of )?(?:your|x0'?s|blip'?s|xobe'?s) (?:abilit(?:y|ies)|capabilit(?:y|ies)|features?|skills?|powers?|functions?)\b`,
  String.raw`\btell me (?:everything |all )?(?:what )?(?:you can|can you) do\b(?! (?:about|with|if|to|for (?:this|that|it|the))\b)`,
  String.raw`\bhow can (?:you|u|${X0}) help(?: me)?(?=\s*(?:$|[?!.,]|here\b|today\b))`,
  // "Tum mere liye kya kar sakte ho", "kya kya kar sakte ho", "aap meri kya madad kar sakte hain".
  String.raw`^${HELLO}(?:(?:tum|aap)(?:\s+log)?|tu|${X0})\s+${FOR_ME}${KYA}\s+${SAKTE}(?:\s+(?:ho|hain?|h))?${HI_END}`,
  String.raw`^${HELLO}${FOR_ME}${KYA}\s+${SAKTE}(?:\s+ho)?${HI_END}`,
  String.raw`^${HELLO}(?:(?:tum|aap|tu|${X0})\s+)?mer[ai]\s+(?:(?:kya|kaise)\s+(?:help|madad)|(?:help|madad)\s+(?:kya|kaise))\s+${SAKTE}(?:\s+(?:ho|hain?))?${HI_END}`,
  String.raw`^(?:(?:अरे|अच्छा|भाई|नमस्ते|हाय|और|तो|ब्लिप|ज़ोबी|मुझे|बताओ)[\s,]+)*(?:तुम|आप|तू)\s+(?:मेरे लिए\s+)?(?:और\s+)?क्या(?:[ -]?क्या)?\s+कर\s+सक(?:ते|ती|ता)(?:\s+(?:हो|हैं|है))?[\s?!.।]*(?:बताओ)?$`,
  String.raw`^(?:(?:अरे|अच्छा|भाई|और|तो|ब्लिप)[\s,]+)*(?:(?:तुम|आप|तू)\s+)?मेरी\s+(?:क्या\s+मदद|मदद\s+कैसे)\s+कर\s+सक(?:ते|ती)\s+(?:हो|हैं)[\s?!.।]*$`,
  String.raw`^(?:(?:अरे|अच्छा|भाई|और|तो|ब्लिप)[\s,]+)*(?:मेरे लिए\s+)?(?:और\s+)?क्या(?:[ -]?क्या)?\s+कर\s+सक(?:ते|ती)\s+हो[\s?!.।]*$`,
].join("|"), "iu");
export const asksAbilities = (said: string): boolean => ABOUT_ABILITIES.test(said.replace(/[’‘]/g, "'").trim());
