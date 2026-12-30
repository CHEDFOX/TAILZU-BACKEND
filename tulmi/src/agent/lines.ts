/**
 * THE MODEL'S ANSWER, READ AS IT ARRIVES.
 *
 * The planner answers in lines ("SAY …", "POINT e12", "PRESS e12"), and each
 * line is acted on the moment its newline arrives, so the guide is already
 * talking and pointing while the model is still writing. Three layers:
 *
 *   LineSplitter  chunks of text → whole lines, a line split across chunks
 *                 held until the rest of it comes
 *   parseLine     one line → one command, or null for anything that is not
 *                 the protocol (prose, a code fence, a heading)
 *   LineReader    commands → events, in the order they were written, holding
 *                 the contract the model was asked to keep: ids from this
 *                 screen only, one action at most and nothing after it, and
 *                 no action at all in show mode
 *
 * The picture path reads the same protocol with its own rules: it already
 * has the picture, so LOOK means nothing there; it answers in this one step,
 * so a question it asks is said rather than waited on; it may write many
 * more sentences, a worked answer being one sentence per step; and those
 * sentences are maths read aloud, so any TeX a model slips into is turned
 * into the plain symbols it stands for.
 *
 * Both paths may DRAW: a mark on the screen (a box, an arrow, a numbered
 * place) sent between the sentences it belongs to, the way a teacher talks
 * with a pen in hand. A mark is display only, so it never ends the step and
 * never counts as its action. Its spots are read leniently, because a small
 * model writes "(120, 300)" and "[120 300 40 20]" and "e5 → o3" and "e5 to
 * o3" for the same thing, and checked strictly: an id from this screen, and
 * a place in the picture only on a step that has one. A mark that fails is
 * dropped, never guessed at, and counted for the log.
 *
 * A place in the picture is read in the order the model was taught to write
 * it. Gemini models are trained on their own: a box as [ymin, xmin, ymax,
 * xmax] and a point as [y, x], and asked for [x, y, w, h] they place marks
 * less exactly, so they are taught that order (prompt.ts) and their answer is
 * read in it ("yx"). Every other model writes [x, y, w, h] and (x, y) ("xy").
 * Either way the event is the same [x, y, w, h] and [x, y], so the device
 * never knows which model drew.
 */
import type { AgentDraw, AgentDrawKind, AgentEvent, AgentField, AgentFieldKind, AgentHandoverCard, AgentHandoverWhy, AgentSpot, AgentSystemAct, AgentTvAct, AgentWayIn } from "../../../shared/types/api.js";
import type { Platform } from "./grammar.js";
import { parseComputerAct } from "./system.js";
import { parseTvAct } from "./tv.js";
import { readWish, type AskWish } from "./sites.js";

const SAY_MAX = 240;
const CAPTION_MAX = 80;
const STEP_MAX = 80;
/** A plan's steps: a long job may need a dozen (docs/long-jobs.md). */
const STEPS_MAX = 12;
/** A PROGRESS note: one fact worth keeping. */
const NOTE_MAX = 160;
const HANDOVER_WHY: readonly AgentHandoverWhy[] = ["login", "code", "captcha", "payment", "other"];
/** What a sign-in card's box may ask for. Anything else a model writes is read as plain text. */
const FIELD_KINDS: readonly AgentFieldKind[] = ["text", "phone", "email", "secret", "code"];
/** A sign-in page asks for one or two things; six boxes is already a form nobody should meet on a phone. */
const FIELDS_MAX = 6;
/** Other ways in (Google, Apple, email instead): more than four and the card is a menu. */
const WAYS_MAX = 4;
/** A box's label, and a way in's: a few words in their own language. */
const FIELD_LABEL_MAX = 48;
/**
 * A CARD IS ONLY EVER DRAWN FOR THESE (docs/sign-in.md). Never for `payment`: Ask does not take card details, so it
 * must not draw boxes that ask for them — a card-shaped thing asking for a card number is what a phishing page looks
 * like, and the person should only ever meet that on the real page. Never for `captcha` either: the squiggle has to
 * be seen, so the page itself is the answer.
 */
const CARD_WHY: readonly AgentHandoverWhy[] = ["login", "code"];
const TYPE_MAX = 1000;
const INSTRUCTION_MAX = 500;
/**
 * Only a model that never stops writes more SAYs than this in one step. Ask is also asked for words (a poem, a list, a story), said a
 * line each, and what comes past the cap is dropped without a sign: at three a poem ended at its second line, at twelve in its third
 * verse. How long an answer should be is the prompt's; how long it can be is the call's own limit (llm.ts).
 */
export const SAYS_MAX = 60;
const POINTS_MAX = 6;
const WHY_MAX = 120;
/** A SEARCH line's words: a query, not a paragraph. */
const SEARCH_MAX = 200;
/** A BOT line's bot name, and the task it is handed in full. */
const BOT_NAME_MAX = 40;
const BOT_TASK_MAX = 1500;
/** A USE line's arguments, as written: past this it is not an argument list. */
const USE_ARGS_MAX = 4000;
/** Marks honoured in a step when the reader is not told (AGENT_DRAW_MAX). */
const DRAWS_MAX = 12;
/** A mark's label sits beside what it marks, in handwriting: a few words. */
export const LABEL_MAX = 48;
/** Picture units run from 0 to this, across the picture and down it. */
const PICTURE_UNITS = 1000;
/** A box thinner than this is a line, and nobody can see what it holds. */
const BOX_MIN = 4;
/** A path is a line through at least two points; past this it is a scribble. */
const PATH_MIN = 2;
export const PATH_MAX = 32;

export type ActionLine =
  | { verb: "PRESS" | "FOCUS"; id: string }
  | { verb: "SET"; id: string; text: string }
  | { verb: "TYPE"; text: string }
  | { verb: "WRITE" | "REWRITE"; text: string }
  | { verb: "KEY"; keys: string }
  | { verb: "SCROLL"; dir: "up" | "down" | "left" | "right"; id?: string }
  | { verb: "OPEN"; app: string; url?: string }
  /** A click at a place in the step's picture (0–1000 across and down it), or on a thing of the screen list by its id (a line of
   *  text read off the window included: its middle), on a step that acts by the picture (ask_hands). */
  | { verb: "CLICK" | "DOUBLECLICK" | "RIGHTCLICK"; at?: [number, number]; id?: string; label: string }
  /** A drag from one place in the picture to another. */
  | { verb: "DRAG"; from: [number, number]; to: [number, number]; label: string }
  /** SYSTEM shutdown, SYSTEM volume 40: the computer itself (agent/system.ts), on a device that said "System". */
  | { verb: "SYSTEM"; act: AgentSystemAct; value?: number; inS?: number }
  /** TV off, TV volume 20, TV open Netflix: the TV at home (agent/tv.ts), on a device that said "Tv". */
  | { verb: "TV"; act: AgentTvAct; value?: number; text?: string };

/** How a model writes a place in the picture: x first, as [x,y,w,h] and
 *  (x,y), or y first, as Gemini's [ymin,xmin,ymax,xmax] and [y,x]. */
export type SpotOrder = "xy" | "yx";

/** How an answer's lines are read: in the order its model was taught. */
export interface ParseOptions {
  order?: SpotOrder;
  /** The hands' places in the picture's own pixels (a model that clicks by pixels, told the picture's size): CLICK and DRAG
   *  numbers are turned into the 0–1000 every event carries. Absent: they are 0–1000 already. */
  pixels?: { w: number; h: number };
}

/** USE notion.search_pages {"query":"launch"}: a tool of a connected app. */
export interface UseLine {
  verb: "USE";
  connector: string;
  tool: string;
  args: Record<string, unknown>;
}

export type Line =
  | UseLine
  /** SEARCH how to export a timeline in davinci resolve: the server looks it up, and the planner is asked again with what it found. */
  | { verb: "SEARCH"; query: string }
  /** GUIDE: it is about X0 Bot or Ask itself; the planner is asked again with the guide (agent/x0Guide.ts). */
  | { verb: "GUIDE" }
  /** BOT Nudj | remind me to call mom at 6: the task goes to one of their bots (agent/botDoor.ts), and the planner is asked again with what it answered. */
  | { verb: "BOT"; to: string; message: string }
  /** ORDER {"kind":"food","what":"masala dosa"}: what they could order, and where, is looked up, and the planner is asked again with it (agent/sites.ts). */
  | { verb: "ORDER"; wish: AskWish }
  /** CARD: they asked to see it written ("show me the card"): the device opens Ask's card. Display only, like a mark. */
  | { verb: "CARD" }
  /** SKETCH a cat on a skateboard: drawn or written on their screen by Ask's own pen (agent/sketch.ts). The step ends in it. */
  | { verb: "SKETCH"; what: string }
  | { verb: "SAY"; text: string }
  | { verb: "POINT"; id: string; caption?: string }
  | { verb: "STEPS"; items: string[] }
  | { verb: "ASK"; text: string }
  | { verb: "LOOK"; why?: string }
  | { verb: "DONE"; text?: string }
  /** They are finished with it for now ("you can go", "that's all, thanks"): a last line, and the conversation closes. */
  | { verb: "BYE"; text?: string }
  /** A long job's progress: plan steps finished (1-based as written; the reader makes them 0-based), and a fact to keep. */
  | { verb: "PROGRESS"; done: number[]; note?: string }
  /** The next step is the person's: a password, a code, a CAPTCHA, card details, a choice. */
  | { verb: "HANDOVER"; why: AgentHandoverWhy; text: string }
  /** One box of the sign-in card being built, waiting for the HANDOVER it belongs to. */
  | { verb: "FIELD"; field: AgentField }
  /** Another way in the page offers, waiting for the same HANDOVER. */
  | { verb: "ALSO"; way: AgentWayIn }
  /** `draw` is null for a DRAW line that could not be read: it is still a
   *  mark the model meant, so the reader counts it as dropped. */
  | { verb: "DRAW"; draw: AgentDraw | null }
  | ActionLine;

/** Whole lines out of a stream of chunks. */
export class LineSplitter {
  private rest = "";

  push(chunk: string): string[] {
    this.rest += chunk;
    const parts = this.rest.split(/\r?\n/);
    this.rest = parts.pop() ?? "";
    return parts;
  }

  /** The last line, which ends with the stream rather than a newline. */
  flush(): string[] {
    const last = this.rest;
    this.rest = "";
    return last.trim() ? [last] : [];
  }
}

const clip = (s: string, max: number) => s.replace(/\s+/g, " ").trim().slice(0, max).trim();
/** Markdown a model sometimes wraps its words in, which a caption shows raw. */
// Markdown's marks and stray HTML tags (a model's "<br/>"): words only. Tags only, never a "<" in a sentence.
const unmark = (s: string) => s.replace(/\*\*|__|`/g, "").replace(/<\/?(?:br|b|i|em|strong|p|span|div)\b[^>]*>/gi, " ").replace(/\s{2,}/g, " ").trim();
/** One pair of quotes around the whole of it, as a model writes `TYPE "hello"`. */
const unquote = (s: string) => {
  const m = /^(["“'])([\s\S]*)(["”'])$/.exec(s.trim());
  return m && m[2]!.trim() ? m[2]!.trim() : s.trim();
};

const MODS: Record<string, string> = {
  cmd: "cmd", command: "cmd", meta: "cmd", super: "cmd", win: "win", windows: "win",
  ctrl: "ctrl", control: "ctrl", alt: "alt", option: "alt", opt: "alt", shift: "shift",
};
const NAMED_KEYS: Record<string, string> = {
  enter: "enter", return: "enter", escape: "escape", esc: "escape", tab: "tab", space: "space",
  backspace: "backspace", delete: "delete", del: "delete", up: "up", down: "down", left: "left",
  right: "right", arrowup: "up", arrowdown: "down", arrowleft: "left", arrowright: "right",
  home: "home", end: "end", pageup: "pageup", pagedown: "pagedown", pgup: "pageup", pgdn: "pagedown",
};

/**
 * A chord the drivers can press: modifiers first, one key last, in their
 * spelling. The platform decides what the command key is called, so a model
 * that writes cmd+k for Windows still presses ctrl+k. Null when it is not a
 * chord at all.
 */
export function normalizeChord(raw: string, platform: Platform): string | null {
  const tokens = raw.trim().toLowerCase().replace(/\s*\+\s*/g, "+").split(/[+\s]+/).filter(Boolean);
  if (!tokens.length || tokens.length > 4) return null;
  const mods: string[] = [];
  for (const t of tokens.slice(0, -1)) {
    // Own keys only: "constructor+k" is no chord, not Object's constructor.
    let m = Object.hasOwn(MODS, t) ? MODS[t] : undefined;
    if (!m) return null;
    if (m === "cmd" && platform === "win") m = "ctrl";
    if (m === "win" && platform === "mac") m = "cmd";
    if (!mods.includes(m)) mods.push(m);
  }
  const last = tokens.at(-1)!;
  const key = (Object.hasOwn(NAMED_KEYS, last) ? NAMED_KEYS[last] : null)
    ?? (/^f(?:[1-9]|1\d|2[0-4])$/.test(last) ? last : null)
    ?? ([...last].length === 1 && /[\p{L}\p{N}\p{P}\p{S}]/u.test(last) ? last : null);
  if (!key) return null;
  return [...mods, key].join("+");
}

/** A tree element's id, or an OCR line's. */
const ID = /^([eo]\d{1,5})\b\s*/i;

/** One line of the protocol, or null when the line is not one. `order` is
 *  how its model writes a place in the picture ("xy" unless told). */
/**
 * A SAY too long for one line, cut at its sentences instead of in the middle of a word. The card and the voice take a sentence at a
 * time (SAY_MAX); a model that writes a paragraph as one SAY used to lose everything past the 240th character ("…shaping your ide").
 * A sentence longer than that on its own is cut at its last space before the limit. Returns the SAY lines to read, in order.
 */
export function splitSay(raw: string): string[] {
  const m = /^\s*SAY\b\s*:?\s*([\s\S]*)$/.exec(raw);
  if (!m || m[1]!.length <= SAY_MAX) return [raw];
  const out: string[] = [];
  let cur = "";
  const push = () => { if (cur.trim()) out.push(`SAY ${cur.trim()}`); cur = ""; };
  // Every script's own full stop: cut at "." alone, a Hindi or a Japanese paragraph was cut in the middle of a word.
  for (const sentence of m[1]!.split(/(?<=[.!?…।॥؟۔])\s+|(?<=[。！？])\s*/u)) {
    let rest = sentence;
    while (rest.length > SAY_MAX) {
      push();
      const cut = rest.lastIndexOf(" ", SAY_MAX) > SAY_MAX / 2 ? rest.lastIndexOf(" ", SAY_MAX) : SAY_MAX;
      out.push(`SAY ${rest.slice(0, cut).trim()}`);
      rest = rest.slice(cut);
    }
    if ((cur + " " + rest).trim().length > SAY_MAX) push();
    cur = `${cur} ${rest}`;
  }
  push();
  return out;
}

/**
 * A web address the planner may OPEN: http(s) only, a real host, no name and password in it, no spaces. Normalised by
 * the URL parser (so what the device is sent is what it will open); null for anything else. Which addresses a device
 * really opens is its own list's to say (desktop openLink.js openableUrl): this only keeps out what is not an address.
 */
export function safeWebUrl(raw: string): string | null {
  let u: URL;
  try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (u.username || u.password) return null;
  if (!/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(u.hostname)) return null;
  const out = u.toString();
  return out.length <= 2000 ? out : null;
}

/** The site's own name, for a device that cannot open an address: "https://www.youtube.com/results?…" → "YouTube"-ish "Youtube". */
export function siteName(url: string): string {
  let host = "";
  try { host = new URL(url).hostname.toLowerCase(); } catch { return ""; }
  const parts = host.replace(/^(?:www|m|web|music|open|mail|docs|drive|en)\./, "").split(".");
  const name = parts.length > 2 && parts[parts.length - 2]!.length <= 3 ? parts[parts.length - 3]! : parts[0]!;
  return name ? name[0]!.toUpperCase() + name.slice(1) : "";
}

/**
 * A line that opens with one of the protocol's own command words, whether or not it could be read. One that could not be read (an address
 * no device opens, an id that is not on the screen) is dropped: it is a command that failed, never words to say out loud.
 */
export const isCommandLine = (raw: string): boolean =>
  /^(?:PRESS|SET|TYPE|WRITE|REWRITE|KEY|SCROLL|FOCUS|OPEN|POINT|STEPS|LOOK|DRAW|HANDOVER|FIELD|ALSO|USE|BOT|SEARCH|ORDER|GUIDE|CARD|PROGRESS|SKETCH|SYSTEM)\b(?:\s|:|$)/.test(raw.trim())
  // ("TV" opens sentences too: only one that is an order to it is a command.)
  || (/^TV\s/.test(raw.trim()) && parseTvAct(raw.trim().slice(3)) !== null);

export function parseLine(raw: string, platform: Platform, opts: ParseOptions = {}): Line | null {
  let s = raw.trim();
  if (!s || s.startsWith("```")) return null;
  // Bullets, numbering and bold a model adds out of habit.
  s = s.replace(/^(?:[-*•]\s+|\d{1,2}[.)]\s+)/, "").replace(/^\*\*([A-Z]+)\*\*/, "$1");
  // Verbs are capitals, as the protocol writes them. A sentence that happens
  // to open with "Press" or "Type" is prose, and prose is never an action.
  const m = /^([A-Z]{2,})\b\s*:?\s*([\s\S]*)$/.exec(s);
  if (!m) return null;
  const verb = m[1]!;
  const arg = m[2]!.trim();
  const idOf = (a: string) => ID.exec(a)?.[1]?.toLowerCase();

  switch (verb) {
    case "SAY": {
      // A DONE run on to the end of the sentence ("… rates hold. DONE") is the line after it, never words to say.
      const text = clip(unmark(unquote(arg)).replace(/\s+DONE\s*$/, ""), SAY_MAX);
      return text ? { verb, text } : null;
    }
    case "POINT": {
      const id = idOf(arg);
      if (!id) return null;
      const caption = clip(unmark(arg.replace(ID, "").replace(/^[|:–—-]\s*/, "")), CAPTION_MAX);
      return caption ? { verb, id, caption } : { verb, id };
    }
    case "STEPS": {
      const items = arg.split(/\s*;\s*/).map((x) => clip(unmark(x), STEP_MAX)).filter(Boolean).slice(0, STEPS_MAX);
      return items.length ? { verb, items } : null;
    }
    case "ASK": {
      const text = clip(unmark(unquote(arg)), SAY_MAX);
      return text ? { verb, text } : null;
    }
    case "PROGRESS": {
      // "PROGRESS 1, 2 | Booked: AI 803, seat 14C": the numbers first, then the note after a bar.
      const bar = arg.indexOf("|");
      const nums = (bar >= 0 ? arg.slice(0, bar) : arg).match(/\d{1,2}/g) ?? [];
      const done = [...new Set(nums.map(Number).filter((n) => n >= 1 && n <= STEPS_MAX))];
      const note = bar >= 0 ? clip(unmark(unquote(arg.slice(bar + 1))), NOTE_MAX) : "";
      if (!done.length && !note) return null;
      return note ? { verb, done, note } : { verb, done };
    }
    case "FIELD": {
      // "FIELD e12 phone | Phone number": the field on the page, what it wants, what to call it.
      const id = idOf(arg);
      if (!id) return null;
      const rest = arg.replace(ID, "");
      const bar = rest.indexOf("|");
      const kindWord = (bar >= 0 ? rest.slice(0, bar) : rest.split(/\s/)[0] ?? "").trim().toLowerCase();
      // A model that writes "password" or "otp" means what the protocol calls secret and code.
      const kind: AgentFieldKind = kindWord === "password" ? "secret"
        : kindWord === "otp" || kindWord === "pin" ? "code"
        : (FIELD_KINDS as readonly string[]).includes(kindWord) ? (kindWord as AgentFieldKind)
        : "text";
      const label = clip(unmark(unquote(bar >= 0 ? rest.slice(bar + 1) : rest.replace(/^\S+\s*/, ""))), FIELD_LABEL_MAX);
      return label ? { verb, field: { id, kind, label } } : null;
    }
    case "ALSO": {
      // "ALSO e30 | Continue with Google": another way in, exactly as the page words it.
      const id = idOf(arg);
      if (!id) return null;
      const label = clip(unmark(unquote(arg.replace(ID, "").replace(/^[|:\u2013\u2014-]\s*/, ""))), FIELD_LABEL_MAX);
      return label ? { verb, way: { id, label } } : null;
    }
    case "HANDOVER": {
      // "HANDOVER login | Type your password, then press Continue."
      const bar = arg.indexOf("|");
      const kind = (bar >= 0 ? arg.slice(0, bar) : arg.split(/\s/)[0] ?? "").trim().toLowerCase();
      const why = (HANDOVER_WHY as readonly string[]).includes(kind) ? (kind as AgentHandoverWhy) : "other";
      const text = clip(unmark(unquote(bar >= 0 ? arg.slice(bar + 1) : arg.replace(/^\S+\s*/, ""))), SAY_MAX);
      return { verb, why, text: text || "Your turn: finish this part, then press Continue." };
    }
    case "CLICK":
    case "DOUBLECLICK":
    case "RIGHTCLICK": {
      // "CLICK (512, 88) | Export": a place in the picture (a box is clicked at its centre), then what it is.
      const got = readSpot(inUnits(arg, opts.pixels), opts.order ?? "xy");
      if (!got) return null;
      if ("id" in got.spot) return { verb, id: got.spot.id, label: readLabel(got.rest) };
      const at = centreOf(got.spot);
      if (!at) return null;
      return { verb, at, label: readLabel(got.rest) };
    }
    case "DRAG": {
      // "DRAG (300, 640) -> (520, 640) | Exposure slider".
      const a = readSpot(inUnits(arg, opts.pixels), opts.order ?? "xy");
      if (!a) return null;
      const between = /^\s*(?:->|→|to\b|,)\s*/i.exec(a.rest);
      if (!between) return null;
      const b = readSpot(inUnits(a.rest.slice(between[0].length), opts.pixels), opts.order ?? "xy");
      const from = a && centreOf(a.spot), to = b && centreOf(b.spot);
      if (!from || !to || (from[0] === to[0] && from[1] === to[1])) return null;
      return { verb, from, to, label: readLabel(b!.rest) };
    }
    case "SEARCH": {
      const query = clip(unmark(unquote(arg)), SEARCH_MAX);
      return query ? { verb, query } : null;
    }
    case "ORDER": {
      const wish = readWish(arg);
      return wish ? { verb, wish } : null;
    }
    case "GUIDE":
      return arg.trim() ? null : { verb };
    case "BOT": {
      // "BOT Nudj | remind me to call mom at 6": the bot's name (or "any"), a bar, then the task in full. No bar, no task: not a line.
      const at = arg.indexOf("|");
      if (at < 0) return null;
      const to = clip(unmark(unquote(arg.slice(0, at))).trim(), BOT_NAME_MAX);
      const message = clip(unmark(unquote(arg.slice(at + 1))).trim(), BOT_TASK_MAX);
      return to && message ? { verb, to, message } : null;
    }
    case "CARD":
      return { verb };
    case "SKETCH": {
      const what = clip(unmark(unquote(arg)), INSTRUCTION_MAX);
      return what ? { verb, what } : null;
    }
    case "SYSTEM": {
      const c = parseComputerAct(arg);
      return c ? { verb, ...c } : null;
    }
    case "TV": {
      const c = parseTvAct(arg);
      return c ? { verb, ...c } : null;
    }
    case "LOOK": {
      const why = clip(unmark(unquote(arg)), WHY_MAX);
      return why ? { verb, why } : { verb };
    }
    case "BYE": {
      const text = clip(unmark(unquote(arg)), SAY_MAX);
      return text && /[\p{L}\p{N}]/u.test(text) ? { verb, text } : { verb };
    }
    case "DONE": {
      // "DONE." is the bare verb with a full stop, not a word to say: text
      // with no letter or digit in it is none. Said, it took the place of the
      // whole answer on the card with a "." (desktop agent.js drops it too).
      const text = clip(unmark(unquote(arg)), SAY_MAX);
      return text && /[\p{L}\p{N}]/u.test(text) ? { verb, text } : { verb };
    }
    // An action on something that is not an id is still an action: it is
    // kept with an empty id so the reader can refuse it as a bad target,
    // rather than dropped and the next line taken as the action instead.
    case "PRESS":
    case "FOCUS":
      return { verb, id: idOf(arg) ?? "" };
    case "SET": {
      const id = idOf(arg) ?? "";
      const text = unquote(arg.replace(ID, "").replace(/^\|\s*/, "")).slice(0, TYPE_MAX);
      return { verb, id, text };
    }
    case "TYPE": {
      const text = unquote(arg).slice(0, TYPE_MAX);
      return text ? { verb, text } : null;
    }
    case "WRITE":
    case "REWRITE": {
      const text = clip(arg, INSTRUCTION_MAX);
      return text ? { verb, text } : null;
    }
    case "KEY": {
      const keys = normalizeChord(arg, platform);
      return keys ? { verb, keys } : null;
    }
    case "SCROLL": {
      const d = /^(up|down|left|right)\b\s*(.*)$/i.exec(arg);
      if (!d) return null;
      const id = idOf(d[2]!);
      return { verb, dir: d[1]!.toLowerCase() as "up" | "down" | "left" | "right", ...(id ? { id } : {}) };
    }
    case "OPEN": {
      // A web page by its address ("OPEN https://www.google.com/search?q=flights"): the address whole (never cut, a cut
      // one is another page), and the site's name as the app, which a device that cannot open an address opens instead.
      const raw = unquote(arg).trim();
      const web = /^https?:\/\/[^\s"'<>]+$/i.test(raw) && raw.length <= 2000 ? safeWebUrl(raw) : null;
      if (web) return { verb, app: siteName(web), url: web };
      // The system's settings written as their address ("OPEN ms-settings:personalization-colors", a small model's habit) are the Settings
      // app by its name: said as an address the line was dropped, nothing opened, and the words "OPEN ms-settings:" were spoken instead.
      if (/^ms-settings:/i.test(raw)) return { verb, app: "Settings" };
      if (/^x-apple\.systempreferences:/i.test(raw)) return { verb, app: "System Settings" };
      // An app by its name; never another kind of address (chrome://, file:), which no device opens from here.
      // The contract's own words a model sometimes copies in front of the name ("app by name: WhatsApp") are not the name.
      const app = clip(raw.replace(/^(?:the\s+)?(?:app|application)(?:\s+by\s+(?:its\s+)?name)?\s*[:\u2013\u2014-]\s*/i, ""), 60);
      return app && !/^[a-z][a-z0-9+.-]*:/i.test(app) ? { verb, app } : null;
    }
    case "DRAW":
      return { verb, draw: parseDraw(arg, opts) };
    case "USE":
      return parseUse(arg);
    default:
      return null;
  }
}

/**
 * `connector.tool {json}`; the connector is a catalog id or, for an app the
 * person added by link, "c_" and its UUID; the tool is the app's own name for
 * it (an added app's names are held to [A-Za-z0-9_.-], up to 128).
 */
const USE_HEAD = /^([a-z][a-z0-9-]{1,30}|c_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([A-Za-z0-9_][A-Za-z0-9_.:-]{0,127})\b\s*([\s\S]*)$/;
function parseUse(arg: string): UseLine | null {
  const m = USE_HEAD.exec(arg.replace(/^`|`$/g, "").trim());
  if (!m) return null;
  const raw = m[3]!.trim().replace(/^```(?:json)?|```$/g, "").trim();
  if (raw.length > USE_ARGS_MAX) return null;
  let args: unknown = {};
  if (raw) {
    try { args = JSON.parse(raw); } catch { return null; }
  }
  // An unreadable argument list is no call at all: a guess at what to send is worse than asking.
  if (!args || typeof args !== "object" || Array.isArray(args)) return null;
  return { verb: "USE", connector: m[1]!, tool: m[2]!, args: args as Record<string, unknown> };
}

// ---- DRAW ---------------------------------------------------------------------

/** The kinds by the names a model writes them, its near misses included.
 *  Looked up as own keys only: "DRAW constructor e5" is no kind at all. */
const DRAW_KINDS: Record<string, AgentDrawKind> = {
  box: "box", rect: "box", rectangle: "box", square: "box",
  circle: "circle", ellipse: "circle", oval: "circle", ring: "circle",
  underline: "underline",
  highlight: "highlight",
  arrow: "arrow",
  number: "number",
  label: "label", text: "label",
  path: "path", line: "path", polyline: "path",
  clear: "clear",
};

/**
 * A MARK NAME NOBODY WROTE DOWN, READ FOR ITS SHAPE AND DRAWN AS ONE WE HAVE.
 *
 * The table above is every name we thought of. A model explaining something reaches for words nobody listed —
 * "outline", "emphasise", "callout", "frame", "trace" — and an unlisted name used to mean the mark was dropped while
 * the words carried on as if it were there, so the explanation lost its pointer and nobody was told. Now an unlisted
 * name lands on a mark this app already draws, and the window and the phone draw all nine already, so an invented name
 * needs nothing shipped. **Open at the name, closed at the mark** — the same rule as a drawing's roles
 * (`src/show/style.ts`).
 *
 * THIS IS NOT THE LENIENCY THE HEADER REFUSES. "A mark that fails is dropped, never guessed at" is about its TARGET:
 * an id must be one really on this screen, and a place in a picture only on a step that has one. That stays exactly as
 * strict — a mark pointing at nothing is still dropped. What degrades is only how the mark LOOKS, which is ours to
 * choose and never theirs.
 *
 * `clear` and `arrow` are never guessed at. Clearing wipes what is already on the screen, and an arrow needs two ends:
 * a wrong guess at either is worse than a box round the thing, which is what an unreadable name becomes.
 */
const DRAW_HINTS: ReadonlyArray<readonly [RegExp, AgentDrawKind]> = [
  [/number|order|count|step|index/, "number"],
  [/under|beneath|baseline|strike/, "underline"],
  [/high|emphas|stress|glow|shade|fill|mark|flash/, "highlight"],
  // Not a bare "ring": it is a substring of "string", so "toString" came out a circle. Its own name is in the table above.
  [/circ|round|ellip|oval|halo/, "circle"],
  [/path|route|trace|poly|curve|stroke|freehand|draw/, "path"],
  [/label|caption|note|word|text|say|tag|title|name/, "label"],
  [/box|rect|square|frame|outline|border|around|bound/, "box"],
];

/** The mark a name means: the table, then the shape of a name nobody wrote down, then a box round the thing. */
export function markOf(name: string): AgentDrawKind | undefined {
  const n = name.trim().toLowerCase();
  if (!n) return undefined;
  if (Object.hasOwn(DRAW_KINDS, n)) return DRAW_KINDS[n];
  for (const [re, kind] of DRAW_HINTS) if (re.test(n)) return kind;
  return "box";
}

/** One picture number, with a name in front of it if the model wrote one
 *  ("x=120", "w: 40"). */
const NUM = String.raw`(?:[a-z]\s*[=:]\s*)?(-?\d+(?:\.\d+)?)`;
/** Between two numbers: a comma, a semicolon or spaces, but something, or
 *  "(12)" would be read as the point (1, 2). */
const GAP = String.raw`(?:\s*[,;]\s*|\s+)`;
const BOX_SPOT = new RegExp(String.raw`^[[(]\s*${NUM}${GAP}${NUM}${GAP}${NUM}${GAP}${NUM}\s*[\])]`, "i");
const POINT_SPOT = new RegExp(String.raw`^[([]\s*${NUM}${GAP}${NUM}\s*[)\]]`, "i");
const ID_SPOT = /^([eo]\d{1,5})(?![\p{L}\p{N}_])/iu;
/** What joins an arrow's two ends: an arrow in any of its spellings, "to",
 *  or a comma. */
const ARROW_JOIN = /^\s*(?:-+>?|=+>|[→⟶➔➜➝⇒]|[–—]+>?|to\b|,)\s*/i;
/** Another arrow after an arrow's second end: the line goes on to a third. */
const ARROW_ON = /^\s*(?:-+>|=+>|[→⟶➔➜➝⇒]|[–—]+>|to\s+(?:[eo]\d|[[(]))/i;
/** What may sit between a path's points. */
const PATH_JOIN = /^\s*(?:-+>?|[→⟶➔➜➝⇒]|[–—]+>?|to\b|,)?\s*/i;

/** A picture number as sent: whole, and inside the picture. */
const unit = (v: string) => Math.min(PICTURE_UNITS, Math.max(0, Math.round(Number(v))));
/**
 * Numbers that are fractions of the picture, 0 to 1, where thousandths were
 * asked for: "(0.42, 0.61)" is a model that slipped into its own habit, and
 * rounded it is the picture's top-left corner. Its meaning is a guess, so the
 * mark is dropped, not scaled. A real spot that small has no decimal point.
 */
const fractional = (vals: string[]) => vals.every((v) => Number(v) <= 1) && vals.some((v) => v.includes("."));

/**
 * A box in picture units, kept inside the picture: at least BOX_MIN across
 * and down, and one that runs past the right or bottom edge is cut there
 * rather than moved, since its left and top are where the model saw it start.
 */
function fitBox(x: number, y: number, w: number, h: number): [number, number, number, number] {
  const fit = (at: number, size: number): [number, number] => {
    const s = Math.max(BOX_MIN, Math.min(size, PICTURE_UNITS - at));
    return [Math.min(at, PICTURE_UNITS - s), s];
  };
  const [bx, bw] = fit(x, w);
  const [by, bh] = fit(y, h);
  return [bx, by, bw, bh];
}

/**
 * A box from Gemini's corners, [ymin, xmin, ymax, xmax], as the [x, y, w, h]
 * the device draws. Corners written the wrong way round ("[600,400,200,100]")
 * are put right rather than dropped: which corner is which is plain from the
 * numbers, and the box they enclose is the same.
 */
function cornerBox(ymin: number, xmin: number, ymax: number, xmax: number): [number, number, number, number] {
  const [x0, x1] = xmin <= xmax ? [xmin, xmax] : [xmax, xmin];
  const [y0, y1] = ymin <= ymax ? [ymin, ymax] : [ymax, ymin];
  return fitBox(x0, y0, x1 - x0, y1 - y0);
}

/** A point as [x, y], from two numbers written in `order`. */
const pointOf = (a: string, b: string, order: SpotOrder): [number, number] =>
  order === "yx" ? [unit(b), unit(a)] : [unit(a), unit(b)];

/** The spot at the start of `s`, and what follows it. */
function readSpot(s: string, order: SpotOrder): { spot: AgentSpot; rest: string } | null {
  const t = s.trimStart();
  const id = ID_SPOT.exec(t);
  if (id) return { spot: { id: id[1]!.toLowerCase() }, rest: t.slice(id[0].length) };
  const box = BOX_SPOT.exec(t);
  if (box) {
    if (fractional(box.slice(1, 5) as string[])) return null;
    const [a, b, c, d] = box.slice(1, 5).map((v) => unit(v!)) as [number, number, number, number];
    return { spot: { box: order === "yx" ? cornerBox(a, b, c, d) : fitBox(a, b, c, d) }, rest: t.slice(box[0].length) };
  }
  const pt = POINT_SPOT.exec(t);
  if (pt && fractional([pt[1]!, pt[2]!])) return null;
  if (pt) return { spot: { pt: pointOf(pt[1]!, pt[2]!, order) }, rest: t.slice(pt[0].length) };
  return null;
}

/** Quotes a label may come in, straight or curly, and what may close each. */
const CLOSERS: Record<string, string> = {
  '"': '"”“', "“": "”“\"", "”": "”\"", "„": "“”\"", "«": "»", "'": "'’", "‘": "’'", "’": "’'",
};

/** A label as it is drawn: one line, no control characters, no markdown, at
 *  most LABEL_MAX characters, cut at a word when it has to be cut. */
function labelText(s: string): string {
  const t = unmark(s.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ")).replace(/\s+/g, " ").trim();
  if (t.length <= LABEL_MAX) return t;
  let cut = t.slice(0, LABEL_MAX - 1);
  // A cut through an emoji leaves half of it, which is no character at all
  // and is drawn as a box with a question mark in it.
  if (/[\uD800-\uDBFF]$/.test(cut)) cut = cut.slice(0, -1);
  const space = cut.lastIndexOf(" ");
  return (space >= LABEL_MAX / 2 ? cut.slice(0, space) : cut).trimEnd() + "…";
}

/** The label after a mark's spots: quoted or not, from its opening quote to
 *  the last quote that closes it, so an apostrophe inside ("what's") is
 *  kept. A separator in front of it ("| 90°", ": 90°") is not part of it. */
function readLabel(rest: string): string {
  const s = rest.trim().replace(/^(?:[|:,]|[–—-](?!\d))\s*/, "");
  const open = s[0];
  if (open && CLOSERS[open]) {
    const body = s.slice(1);
    let end = -1;
    for (let i = body.length - 1; i >= 0; i--) if (CLOSERS[open]!.includes(body[i]!)) { end = i; break; }
    return labelText(end >= 0 ? body.slice(0, end) : body);
  }
  return labelText(s);
}

const sameSpot = (a: AgentSpot, b: AgentSpot) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The spot at the start of `s`, its numbers turned from the picture's own pixels into thousandths of it (x across its width, y
 * down its height, alternately: [x,y,w,h] and (x,y) alike). Anything else, and anything with no size given, as it is.
 */
function inUnits(s: string, px: ParseOptions["pixels"]): string {
  if (!px || !(px.w > 0) || !(px.h > 0)) return s;
  const m = /^(\s*)([[(])([^\])]*)([\])])/.exec(s);
  if (!m) return s;
  const nums = m[3]!.split(/[\s,]+/).filter(Boolean);
  if (!nums.length || nums.length > 4 || !nums.every((n) => /^-?\d+(?:\.\d+)?$/.test(n))) return s;
  const scaled = nums.map((n, i) => String(Math.round((Number(n) * PICTURE_UNITS) / (i % 2 === 0 ? px.w : px.h))));
  return `${m[1]}${m[2]}${scaled.join(",")}${m[4]}${s.slice(m[0].length)}`;
}

/** A place in the picture as one point: a point as it is, a box at its centre; an id is no place in the picture. */
function centreOf(spot: AgentSpot): [number, number] | null {
  if ("pt" in spot) return spot.pt;
  if ("box" in spot) return [Math.round(spot.box[0] + spot.box[2] / 2), Math.round(spot.box[1] + spot.box[3] / 2)];
  return null;
}

/**
 * One DRAW line's mark, or null when it cannot be read as one: an unknown
 * kind, a spot missing, a number that is not 1 to 9, a path of fewer than 2
 * or more than PATH_MAX points, a label with no text, an arrow to where it
 * starts, picture numbers that are all fractions of 1. Picture numbers are
 * rounded and kept inside the picture here; whether an id or a picture spot
 * is allowed on this step is the reader's to say.
 *
 * `order` "yx" reads the picture's places as Gemini writes them: four numbers
 * are [ymin, xmin, ymax, xmax] and two are [y, x], in either kind of bracket.
 * What comes out is [x, y, w, h] and [x, y] whatever the order.
 */
export function parseDraw(arg: string, opts: ParseOptions = {}): AgentDraw | null {
  const order = opts.order ?? "xy";
  const m = /^([A-Za-z]+)\b\s*:?\s*([\s\S]*)$/.exec(arg.trim());
  const name = m ? m[1]!.toLowerCase() : "";
  const kind = markOf(name);
  if (!kind) return null;
  let rest = m![2]!;
  if (kind === "clear") return { kind };

  if (kind === "path") {
    const points: Array<[number, number]> = [];
    const raw: string[] = [];
    for (;;) {
      const t = rest.replace(PATH_JOIN, "");
      const pt = POINT_SPOT.exec(t);
      if (!pt) break;
      points.push(pointOf(pt[1]!, pt[2]!, order));
      raw.push(pt[1]!, pt[2]!);
      rest = t.slice(pt[0].length);
    }
    if (points.length < PATH_MIN || points.length > PATH_MAX || fractional(raw)) return null;
    const closed = /^\s*,?\s*closed?\b/i.exec(rest);
    if (closed) rest = rest.slice(closed[0].length);
    const text = readLabel(rest);
    return { kind, points, ...(closed ? { closed: true } : {}), ...(text ? { text } : {}) };
  }

  if (kind === "arrow") {
    const from = readSpot(rest.replace(/^\s*from\s+/i, ""), order);
    if (!from) return null;
    const to = readSpot(from.rest.replace(ARROW_JOIN, ""), order);
    if (!to || sameSpot(from.spot, to.spot)) return null;
    // "e5 -> e9 -> e10" is a chain, not a label of "> e10": the first link is
    // drawn and the rest is not written on the screen.
    const text = ARROW_ON.test(to.rest) ? "" : readLabel(to.rest);
    return { kind, from: from.spot, to: to.spot, ...(text ? { text } : {}) };
  }

  if (kind === "number") {
    // The numeral after the spot, as the syntax has it, or before it, as a
    // model writing "NUMBER 2 e5" means it.
    const before = /^\s*#?(\d{1,3})\s+(?=[eo]\d|[[(])/i.exec(rest);
    if (before) rest = rest.slice(before[0].length);
    const at = readSpot(rest, order);
    if (!at) return null;
    let n = before ? Number(before[1]) : NaN;
    let tail = at.rest;
    if (!before) {
      const after = /^\s*(?:#|n\s*[=:]?\s*|no\.?\s*)?(\d{1,3})(?![\d.])/i.exec(tail);
      if (!after) return null;
      n = Number(after[1]);
      tail = tail.slice(after[0].length);
    }
    if (!Number.isInteger(n) || n < 1 || n > 9) return null;
    const text = readLabel(tail);
    return { kind, target: at.spot, n, ...(text ? { text } : {}) };
  }

  const at = readSpot(rest, order);
  if (!at) return null;
  const text = readLabel(at.rest);
  if (kind === "label" && !text) return null;
  return { kind, target: at.spot, ...(text ? { text } : {}) };
}

/** What one line comes to: an event to send now, or the step's action. */
export type ReaderOut = { emit: AgentEvent } | { act: ActionLine } | { use: UseLine } | { search: string } | { order: AskWish } | { guide: true } | { bot: { to: string; message: string } }
  /** The person's own words are the drawing's, or a question the planner is to settle itself (ReaderRules.decide). */
  | { sketch: string } | { asked: string }
  /** The answer was about to give up, or send them off to look, before anything was looked up; or to open something on a run that only answers. */
  | { gaveUp: string } | { shut: string };

export interface ReaderRules {
  /** The device obeys flow instructions (it asked for them): a BYE may tell it to close the conversation. */
  flow?: boolean;
  /** Actions honoured in one step (AGENT_BATCH_MAX, to a device that runs a batch): the ones that only fill or type in
   *  (FOCUS, SET, TYPE, WRITE) may be followed by more; the first that changes the screen (PRESS, KEY, SCROLL, OPEN,
   *  REWRITE) is the last. 1, or absent: the first action ends the step, as it always has. */
  batch?: number;
  /** The step came with a picture and is answered about it. */
  picture?: boolean;
  /** Marks may be at places in that picture (DRAW BOX [x,y,w,h]): on with
   *  `picture` unless said otherwise. A clip's step answers as a picture's
   *  does, but its frames moved while it was recorded, and a place in one
   *  of them is no place on the screen now: its marks name ids only. */
  places?: boolean;
  /** DRAW lines honoured in the step (AGENT_DRAW_MAX). */
  draws?: number;
  /**
   * The sign-in card is on for this person (SIGN_IN_CARD). Without it a FIELD or ALSO line is read and counted as dropped,
   * and the handover goes out with no card — the plain one, the page itself, which always works. The two verbs are in the
   * contract whatever this says, so a model that writes them anyway must be stopped HERE and not only by the prompt.
   */
  card?: boolean;
  /** USE lines honoured: the planner was shown a connected app's tools.
   *  Without it a USE line is read and ignored, as any other prose is. */
  connectors?: boolean;
  /** SEARCH lines honoured: the server can look things up on the web this step (agent/webLookup.ts). Off on the last round,
   *  so a step always ends. Without it a SEARCH line is read and ignored. */
  search?: boolean;
  /** ORDER lines honoured: what they could order can be looked up this step (agent/sites.ts). Off on the last round, as SEARCH is. */
  order?: boolean;
  /** GUIDE honoured: the step does not carry X0 Bot's guide yet. Off on the last round, as SEARCH is. */
  guide?: boolean;
  /** BOT lines honoured: the person's bots can be handed a task this step (agent/botDoor.ts). Off on the last round, as SEARCH is. */
  bots?: boolean;
  /** CARD lines honoured: the device keeps Ask's card closed until it is asked for (capability CardOnDemand). */
  cardOnDemand?: boolean;
  /** CLICK, DOUBLECLICK, RIGHTCLICK and DRAG honoured: a do-step that acts by its picture (ask_hands, capability PictureHands).
   *  Without it they are read and ignored. */
  hands?: boolean;
  /** SKETCH lines honoured: the device has a board to draw on (capability UiBoard). */
  sketch?: boolean;
  /** SYSTEM lines honoured: the device does them (capability System). */
  system?: boolean;
  /** TV lines honoured: a TV has let the device in (capability Tv). */
  tv?: boolean;
  /**
   * The planner settles its own questions this time: an ASK, or an offer to do what it was told to do ("Want me to open it?")
   * before anything was done, goes back to it instead of to the person (run.ts DECIDE_NOTE). Once a step: a second ASK is one
   * it really cannot go on without.
   */
  decide?: boolean;
  /**
   * A question that can still be looked up, and has not been: a SAY that gives up ("I can't judge the quality from this ad"), sends them
   * off ("check their website for reviews") or offers the looking up instead of doing it goes back to be found out (run.ts DIG_NOTE).
   * Once a step: what comes after that is what there is.
   */
  dig?: boolean;
  /** Something was looked up for this answer: a sentence about the looking (ABOUT_SEARCH) is left out of it. */
  quiet?: boolean;
  /** A round is left on a run that only answers: an OPEN there goes back too, to be answered or looked up, where it used to vanish. */
  back?: boolean;
  /** They said yes to its offer to find something: a search engine's page opened for them is the finding handed back, and goes back to be done. */
  finds?: boolean;
}

const CANNOT = "(?:can(?:no|')t|cannot|couldn'?t|could not|unable to|not able to|don'?t (?:have|know)|do not (?:have|know)|have no way to)\\b(?! (?:see|find|spot) (?:any|a single|anything) (?:errors?|mistakes?|typos?|problems?|issues?|bugs?|wrong|faults?))";
const TOLD_OF = "(?:tell|judge|say|know|verify|vouch|check|confirm|assess|audit|determine|find|look|see|make out|access|browse|do (?:a|an|that|this)|give (?:you )?(?:a|an)|enough|details?|information|info|reviews?)\\b";
/**
 * Nothing found out, and said as the answer: "I can't tell from this ad", "I couldn't find any reviews", "pata nahi". Not a finding ("I can't
 * see any errors"), and not somebody else's: "the app started, but can't find the module", "Rahul ko pata nahi tha". So it is "I", or a
 * sentence that opens with it and is about telling ("Can't tell from this ad").
 */
const GIVES_UP = new RegExp([
  "(?:^|[.;:,–—] ?|\\b(?:but|so|and|sorry|honestly)[, ]+)i (?:can'?t|cannot|can not|won'?t|couldn'?t) (?:\\w+ )?(?:give|offer) (?:you )?(?:an? )?(?:\\w+ )?(?:yes or no|yes or a no|answer|verdict|opinion|recommendation|judge?ment)\\b",
  `(?:^|[.;:,–—] ?|\\b(?:but|so|and|sorry|afraid|unfortunately|honestly|because|though)[, ]+)i(?:'m| am)? (?:\\w+ )?${CANNOT}(?: \\w+){0,3}? ?${TOLD_OF}`,
  `\\b(?:sorry|unfortunately|honestly)[, ]+(?:but )?${CANNOT}(?: \\w+){0,3}? ?${TOLD_OF}`,
  `(?:^|[.;–—] )${CANNOT}(?: \\w+){0,2}? ?(?:tell|judge|say|verify|vouch|confirm|assess|make out|find (?:any|much|anything|out)|enough|details?|information|reviews?)\\b`,
  "\\bthere(?:'s| is) no way (?:for me )?to (?:tell|know|judge|say|verify)\\b",
  "(?<!\\b(?:ko|use|unhe|unhein|usko|unko|inko|isko|kisiko) )\\bpata nahi\\b(?! (?:tha|thi|the|chal\\w*)\\b)|\\bnahi (?:bata sakt[aie]|keh sakt[aie])\\b",
  "(?<!(?:को|उसे|उन्हें|इसे|इन्हें|किसे) )पता नहीं(?! (?:था|थी|थे|चल))|नहीं (?:बता|कह) सकत",
].join("|"), "iu");
/** A question to them ("Can't find the button? It's under File."), and a tool's own words. */
const NOT_GIVEN_UP = /^[^.!]*\?|\bcannot find module\b/i;
export const givesUp = (text: string): boolean => GIVES_UP.test(text) && !(NOT_GIVEN_UP.test(text) && !/\bi\b/i.test(text));

const LOOK_AT = "(?:check|visit|look (?:(?:it|that|this|them) )?(?:at|up|for|through|on)|read|search|google|refer to|head to|go to)";
const LOOKING_AT = "(?:checking|visiting|looking (?:at|up|for|through|on)|reading|searching|googling|referring to|heading to|going to)";
const THE_WORK = "[^.!?]{0,90}\\b(?:web ?sites?|sites?|product page|store page|listing|reviews?|ratings?|forums?|reddit|online|the web|google|return(?:s)? polic(?:y|ies))\\b";
/** The looking handed back to them: "I suggest checking their official website for reviews", "look it up on Google". */
const SENDS_AWAY = new RegExp(`(?:(?:^|\\b(?:you (?:should|could|can|may want to|might want to|will want to|'?d better|need to|have to)|(?:best|better|worth|try|please|just|then|and|so|to|but)|make sure (?:to|you)|be sure to) (?:\\w+ ){0,2}?)${LOOK_AT}|\\b(?:i(?:'d| would)? (?:suggest|recommend|advise)(?: you)?|it'?s (?:best|better|worth)(?: to)?|best|better|worth|try|by) (?:\\w+ ){0,2}?(?:${LOOKING_AT}|${LOOK_AT}))\\b${THE_WORK}`, "i");
/** …but a step to take in an app ("go to Google Drive, right-click the file"), checking in, and what was found there ("look at the 1-star ratings:
 *  most say the zip breaks") are the answer. */
const A_STEP = /\b(?:click|right-click|tap|choose|press|select|toggle|turn (?:on|off)|settings?|menu|tab|button|allow|check in)\b|\bgoogle (?:drive|docs?|sheets?|slides?|calendar|play|maps?|flights?|photos?|pay|meet|chrome|account|translate|lens|keep|forms?|home|one)\b|:\s+\S+(?:\s+\S+){2,}/i;
/** Told it is a trick, "check in the company's own app" is the way to be safe, and no hand-off of the work. */
const TRICK = /\b(?:scams?|scammers?|fraud\w*|phish\w*|fake|dhokh?a|farzi|thag\w*)\b|धोखा|फर्जी|फ़र्ज़ी|ठग/iu;
export const sendsAway = (text: string, before = ""): boolean => SENDS_AWAY.test(text) && !A_STEP.test(text) && !TRICK.test(`${before} ${text}`);
/** The looking up offered instead of done: "Want me to search for reviews?" Not an offer of something else ("Want me to look for a better pair?"),
 *  nor a look at what is their own ("Want me to check your calendar?"), which the web must never be asked about. */
const OFFERS_TO_LOOK = /\b(?:(?:want|like) me to|(?:shall|should|can|may) i) (?:\w+ )?(?:search|google|dig|look (?:it |that |this |them |those )?up|look online|look for|check|find out|(?:try|run|do) (?:one more|another|a|some more|more)(?: \w+)? search(?:es)?)\b(.*)/i;
const NOT_THE_WEB = /\b(?:your|you|e-?mails?|mail|inbox|calendar|files?|folders?|tabs?|messages?|chats?|contacts?|repl(?:y|ied)|spelling|grammar|notes?|better|another|similar|alternatives?|others?|instead)\b/i;
export const offersToLook = (text: string): boolean => { const m = OFFERS_TO_LOOK.exec(text); return !!m && !NOT_THE_WEB.test(m[1]!); };

/**
 * Talk of its own searching: "my searches only returned a page about quality audits", "the search results are all about software", "खोज में
 * Wikipedia का पेज आया". A miss is the assistant's to work round, and says nothing to the person who asked about trousers. A search for a
 * missing plane, a job search and a search warrant are somebody else's, and are the answer.
 */
export const ABOUT_SEARCH = new RegExp([
  "\\bmy (?:(?:web|online|quick|first|last|other) )?search(?:es)?\\b(?! (?:history|bar|box|terms?|ads?|engine))",
  "\\b(?:the|these|those|all|both) (?:web |online )?search results?(?: \\w+)? (?:(?:only|just|mostly|mainly|all) )*(?:is|are|was|were|came|returned|gave|did(?:n'?t| not)|do(?:n'?t| not)|show(?:ed|s)? (?:only|just|nothing|no|pages?))\\b",
  "\\b(?:the|this|that|a) (?:web |online )?search(?:es)? (?:(?:only|just|mostly|all) )*(?:returned|came (?:back|up)|turned up|brought (?:up|back)|gave|found|showed)\\b[^.!?]*\\b(?:pages?|results?|articles?|links?|websites?|unrelated|nothing (?:about|on|for))\\b",
  // "Came back with nothing" is the web's; a search that "found nothing" may be for a plane.
  "\\b(?:the|this|that|a) (?:web |online |quick )?search(?:es)? (?:(?:only|just|mostly) )*came (?:back|up) (?:with )?(?:nothing|empty|blank|little|short|not much|no\\b)",
  "\\b(?:the|this|that|my|a) (?:web |online |quick )?search(?:es)? (?:did(?:n'?t| not)|could(?:n'?t| not)) (?:turn up|bring (?:up|back)|return|come up with|give me|show me)\\b",
  "\\b(?:the|a|every) search(?:es)? i (?:ran|did|made|tried)\\b[^.!?]*\\b(?:did(?:n'?t| not)|only|nothing|no|unrelated|results?|reviews?|pages?)\\b",
  "\\b(?:unrelated|irrelevant|off-topic) (?:\\w+ )?(?:pages?|results?|articles?)\\b",
  "\\bi (?:searched|looked (?:it |this |that |them )?up|looked online)\\b[^.!?]*\\b(?:but|only|nothing|no|unrelated|didn'?t|did not)\\b",
  "(?<!\\b(?:job|naukri) )\\bsearch (?:me|mein|se|karne)\\b[^.!?]*\\b(?:mil[aie]|aay[aei]|nahi mil\\w*)\\b",
  "(?:खोज|सर्च)(?: के)? (?:में|से|करने|नतीज\\S*|परिणाम\\S*|रिज़?ल्ट\\S*)[^.!?।]*(?:मिला|मिली|मिले|आया|आई|आए)(?![\\p{L}\\p{M}])",
].join("|"), "iu");

/** The words without the sentences ABOUT_SEARCH is about; "" when that was all there was. */
export function withoutSearchTalk(text: string): string {
  if (!ABOUT_SEARCH.test(text)) return text;
  return (text.match(/[^.!?।]+(?:\.(?=\S)[^.!?।]*)*[.!?।]*\s*/gu) ?? [text]).filter((s) => !ABOUT_SEARCH.test(s)).join("").trim();
}

/** A search engine's page of results, by its address. */
const RESULTS_PAGE = /^https?:\/\/(?:www\.)?(?:google\.[a-z.]+\/search|bing\.com\/search|duckduckgo\.com\/\?|search\.yahoo\.)/i;

/** Leave asked for, or an offer made, in place of doing it. */
export const ASKS_LEAVE = /\b(?:(?:do|would) you (?:want|like) me to|want me to|(?:shall|should|may|can) i (?:go ahead|proceed|continue|start|do|open|close|make|send|create|draw|delete|move|turn|shut|restart|set|change|try|help)|is (?:it|that) ok(?:ay)?(?: if| to)|are you sure|would you like to (?:proceed|continue)|(?:^|[.!?] |please |(?:can|could) you )confirm (?:that|if|you))\b/i;

/** The text's TeX, as the symbols it stands for. */
const TEX: Record<string, string> = {
  pi: "π", theta: "θ", alpha: "α", beta: "β", gamma: "γ", delta: "δ", Delta: "Δ", lambda: "λ",
  mu: "μ", sigma: "σ", Sigma: "Σ", omega: "ω", Omega: "Ω", phi: "φ", epsilon: "ε", varepsilon: "ε",
  rho: "ρ", tau: "τ", infty: "∞", times: "×", cdot: "·", div: "÷", pm: "±", mp: "∓",
  le: "≤", leq: "≤", ge: "≥", geq: "≥", ne: "≠", neq: "≠", approx: "≈", equiv: "≡", sim: "∼",
  to: "→", rightarrow: "→", Rightarrow: "⇒", leftarrow: "←", implies: "⇒", iff: "⇔",
  int: "∫", iint: "∬", oint: "∮", sum: "∑", prod: "∏", partial: "∂", nabla: "∇", sqrt: "√",
  degree: "°", circ: "°", in: "∈", notin: "∉", cup: "∪", cap: "∩", subset: "⊂", forall: "∀",
  exists: "∃", ldots: "…", cdots: "⋯", dots: "…", angle: "∠", perp: "⊥", parallel: "∥",
};
const SUPERSCRIPT: Record<string, string> = {
  0: "⁰", 1: "¹", 2: "²", 3: "³", 4: "⁴", 5: "⁵", 6: "⁶", 7: "⁷", 8: "⁸", 9: "⁹",
  "+": "⁺", "-": "⁻", "=": "⁼", "(": "⁽", ")": "⁾", n: "ⁿ", i: "ⁱ",
};
const SUBSCRIPT: Record<string, string> = {
  0: "₀", 1: "₁", 2: "₂", 3: "₃", 4: "₄", 5: "₅", 6: "₆", 7: "₇", 8: "₈", 9: "₉",
};
/** A word that is a Windows path: from a drive, a share, here or a variable
 *  (C:\, \\server, .\, %APPDATA%\), or one that names a file in a folder
 *  (src\app\main.ts). */
const WINDOWS_PATH = /^[("'“‘[]*(?:[A-Za-z]:\\|\\\\|\.{1,2}\\|~\\|%\w+%\\)|\\[\w-]+\.[A-Za-z]/;
const scripted = (s: string, map: Record<string, string>) =>
  [...s].every((c) => map[c]) ? [...s].map((c) => map[c]).join("") : null;
/** A numerator, a denominator or a root's contents: bracketed unless it is
 *  one number, one letter or √ of a number, so "(a+b)/c" is not read as
 *  "a+b/c", nor "1/(2a)" as half of a. */
const term = (s: string) => {
  const t = s.trim();
  return /^(?:√?[\p{N}.,]+|\p{L}[⁰¹²³⁴⁵⁶⁷⁸⁹ⁿ]*|π)$/u.test(t) ? t : `(${t})`;
};

/**
 * A sentence with any TeX in it written as it is read: "$\frac{1}{2}x^2$"
 * is "(1/2)x²", "\sqrt{x+1}" is "√(x+1)", "\pi r^2" is "π r²". The picture
 * path's prompt asks for plain Unicode, and small models still write TeX for
 * maths out of habit; shown raw it is noise and spoken it is gibberish. A
 * "$" around plain words ("costs $5") is money, and is left alone.
 *
 * Code is left alone too, since the picture may be code: a Windows path
 * ("C:\Users\me\to") is put back as it was written, and an escape of one
 * letter that is not TeX ("\n", "\t", "\d+") keeps its backslash.
 */
export function plainMaths(text: string): string {
  if (!/[\\^_$]/.test(text)) return text;
  const paths: string[] = [];
  let s = text
    .replace(/\S*\\\S*/g, (word) => (WINDOWS_PATH.test(word) ? `\uE000${paths.push(word) - 1}\uE001` : word))
    .replace(/\\[()[\]]/g, "")
    .replace(/\$\$/g, "")
    .replace(/\$([^$\n]*[\\^_{}][^$\n]*)\$/g, "$1");
  for (let i = 0; i < 4; i++) {
    const before = s;
    s = s
      // A fraction with a term straight after it is bracketed, so ½x² reads
      // as (1/2)x² and not 1/(2x²).
      .replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}(?=([\p{L}\p{N}(\\])?)/gu, (_m, a: string, b: string, next?: string) =>
        next ? `(${term(a)}/${term(b)})` : `${term(a)}/${term(b)}`)
      .replace(/\\sqrt\s*\[(\d)\]\s*\{([^{}]*)\}/g, (_m, n: string, a: string) => `${SUPERSCRIPT[n]}√${term(a)}`)
      .replace(/\\sqrt\s*\{([^{}]*)\}/g, (_m, a: string) => `√${term(a)}`)
      .replace(/\\(?:text|mathrm|mathbf|mathit|operatorname|textbf)\s*\{([^{}]*)\}/g, "$1");
    if (s === before) break;
  }
  return s
    // Limits are said: "∫ from 0 to 1", "∑ from i=1 to n".
    .replace(/\\(int|sum|prod)\s*_\s*\{?([^{}\s^]+)\}?\s*\^\s*\{?([^{}\s]+)\}?/g, (_m, op: string, a: string, b: string) => `${TEX[op]} from ${a} to ${b}`)
    // And a limit's: "lim as x → 0".
    .replace(/\\lim\s*_\s*\{([^{}]+)\}/g, "lim as $1")
    .replace(/\\(?:left|right|displaystyle)\b/g, "")
    .replace(/\\[,;:! ]|\\q?quad\b/g, " ")
    .replace(/\\([A-Za-z]+)/g, (m, name: string) => (Object.hasOwn(TEX, name) ? TEX[name]! : name.length === 1 ? m : name))
    .replace(/(?<=[\p{L}\p{N})\]])\^\{([^{}]+)\}/gu, (_m, a: string) => scripted(a, SUPERSCRIPT) ?? `^(${a})`)
    .replace(/(?<=[\p{L}\p{N})\]])\^(\d+|[ni](?![\p{L}]))/gu, (m, a: string) => scripted(a, SUPERSCRIPT) ?? m)
    .replace(/(?<![\p{L}])(\p{L})_\{?(\d+)\}?/gu, (_m, v: string, n: string) => v + scripted(n, SUBSCRIPT))
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\uE000(\d+)\uE001/g, (m, i: string) => paths[Number(i)] ?? m)
    .trim();
}

/**
 * The contract, applied a line at a time. After the first action, ASK, LOOK
 * or DONE the reader is ended and every later line is ignored; an action
 * naming an id that is not on this screen ends the step as a bad target. In
 * show mode an action is never honoured: when it names a control, that
 * control is pointed at instead, which is what a show run was for. The same
 * goes in any mode for a line read off the window's picture (an o id): it is
 * text, and the device has nothing behind it to press or fill.
 *
 * A DRAW is honoured in either mode and never ends anything. Its ids must be
 * on this screen, as a point's must; a place in the picture is honoured only
 * on a step that has the picture, since on any other the model is making the
 * place up; and past the step's cap the rest are dropped. A mark that fails
 * any of that is dropped whole, not drawn somewhere near: a circle in the
 * wrong place teaches the wrong thing.
 */
export class LineReader {
  private done = false;
  private says = 0;
  private readonly pointed = new Set<string>();
  private readonly picture: boolean;
  private readonly places: boolean;
  private readonly connectors: boolean;
  private readonly search: boolean;
  private readonly order: boolean;
  private readonly guide: boolean;
  private readonly bots: boolean;
  private readonly cardOnDemand: boolean;
  private readonly hands: boolean;
  private readonly answers: boolean;
  private cardSent = false;
  private readonly drawsMax: number;
  /** Events this reader has produced. */
  produced = 0;
  /** Marks sent, and DRAW lines dropped (unreadable, a spot not allowed
   *  here, or past the cap), for the step's log line. */
  draws = 0;
  drawsDropped = 0;
  /** The sign-in card being written, until the HANDOVER it belongs to arrives (docs/sign-in.md). */
  private readonly fields: AgentField[] = [];
  private readonly ways: AgentWayIn[] = [];
  /** FIELD and ALSO lines dropped: an id not on this screen, a repeat, or past the cap. For the step's log line. */
  cardDropped = 0;

  constructor(private readonly ids: Set<string>, private readonly mode: "show" | "do", rules: ReaderRules = {}) {
    this.cardOn = rules.card === true;
    this.picture = rules.picture === true;
    this.places = this.picture && rules.places !== false;
    this.hands = rules.hands === true && this.picture;
    // A step that ANSWERS about its picture says and shows, and no more (it may look something up). One that ACTS by its picture
    // is a do-step like any other, with eyes: it asks, hands over, uses their apps and files, and keeps its job's ledger.
    this.answers = this.picture && !this.hands;
    this.connectors = rules.connectors === true && !this.answers;
    this.search = rules.search === true;
    this.order = rules.order === true;
    this.guide = rules.guide === true && !this.answers;
    this.bots = rules.bots === true && !this.answers;
    this.cardOnDemand = rules.cardOnDemand === true;
    this.drawsMax = Math.max(0, rules.draws ?? DRAWS_MAX);
    this.batch = Math.max(1, Math.min(BATCH_MAX, Math.round(rules.batch ?? 1)));
    this.flow = rules.flow === true;
    this.sketch = rules.sketch === true && !this.answers;
    this.system = rules.system === true;
    this.tv = rules.tv === true;
    this.decide = rules.decide === true && !this.answers;
    this.dig = rules.dig === true && this.search;
    this.back = rules.back === true;
    this.finds = rules.finds === true;
    this.quiet = rules.quiet === true;
  }

  private readonly dig: boolean;
  /** What it has said here so far. */
  private told = "";
  private readonly quiet: boolean;
  private readonly back: boolean;
  private readonly finds: boolean;

  private readonly sketch: boolean;
  private readonly system: boolean;
  private readonly tv: boolean;
  private readonly decide: boolean;

  private readonly batch: number;
  private readonly flow: boolean;
  /** Actions taken in this step so far. */
  private acts = 0;

  get ended(): boolean { return this.done; }
  /** The run stops reading: a batch cut short (a WRITE that wrote nothing). */
  stop(): void { this.done = true; }

  read(line: Line): ReaderOut[] {
    if (this.done) return [];
    switch (line.verb) {
      case "SAY":
        if (this.decide && !this.acts && !this.says && ASKS_LEAVE.test(line.text)) { this.done = true; return [{ asked: line.text }]; }
        if (this.dig && !this.acts && (givesUp(plainQuotes(line.text)) || sendsAway(line.text, this.told) || offersToLook(line.text))) { this.done = true; return [{ gaveUp: line.text }]; }
        // Looked up, and it opens by giving up: the verdict is what is after it, or it is asked once more for one (run.ts silent).
        if (this.quiet && !this.told && !this.dig && !this.acts && givesUp(plainQuotes(line.text))) return [];
        // Looked up and answered, with no more rounds to send it back for: the hand-off is left out, and the answer stands.
        if (this.quiet && this.told && !this.dig && !this.acts && (sendsAway(line.text, this.told) || offersToLook(line.text))) return [];
        return this.say(line.text);
      case "POINT":
        return this.point(line.id, line.caption);
      case "STEPS":
        return this.out({ t: "steps", items: line.items });
      case "DRAW":
        return this.draw(line.draw);
      case "ASK":
        // An answer's picture goes once: a question back would be answered on a step
        // without it. So it is said, as part of the answer.
        if (this.answers) return this.say(line.text);
        this.done = true;
        if (this.decide) return [{ asked: line.text }];
        return this.out({ t: "ask", text: line.text });
      case "LOOK":
        // A step with the picture already has it.
        if (this.picture) return [];
        this.done = true;
        return this.out({ t: "look", why: line.why ?? "the picture" });
      case "DONE":
        this.done = true;
        if (line.text && this.quiet) { const text = withoutSearchTalk(line.text); return this.out(text ? { t: "done", text } : { t: "done" }); }
        return this.out(line.text ? { t: "done", text: line.text } : { t: "done" });
      case "BYE": {
        // With a picture it is only a sentence of the answer. Otherwise: its line said, the device told that nothing
        // follows this answer (the conversation closes, the microphone with it), and the step ends.
        if (this.answers) return line.text ? this.say(line.text) : [];
        this.done = true;
        return [
          ...(line.text ? this.say(line.text) : []),
          ...(this.flow ? this.out({ t: "flow", v: 1, afterAnswer: "close" }) : []),
          ...this.out({ t: "done" }),
        ];
      }
      case "PROGRESS":
        // Bookkeeping, honoured on a do-run only; the device keeps it in the job's ledger.
        if (this.mode !== "do" || this.answers) return [];
        return this.out(line.note ? { t: "progress", done: line.done.map((n) => n - 1), note: line.note } : { t: "progress", done: line.done.map((n) => n - 1) });
      case "FIELD":
        // A box of the card. Like a DRAW it never ends anything and says nothing on its own;
        // it waits for its HANDOVER, and is forgotten if none comes.
        return this.keepField(line.field);
      case "ALSO":
        return this.keepWay(line.way);
      case "HANDOVER": {
        // The person's turn ends the step. In show mode, and in an answer about a picture, it is simply said.
        if (this.mode !== "do" || this.answers) return this.say(line.text);
        this.done = true;
        const card = this.card(line.why);
        return this.out(card ? { t: "handover", why: line.why, text: line.text, card } : { t: "handover", why: line.why, text: line.text });
      }
      case "USE":
        // Like an action, it is the step's last word; the run decides what it means.
        if (!this.connectors) return [];
        this.done = true;
        return [{ use: line }];
      case "SEARCH":
        // The step's last word too: the run looks it up and asks again with what it found.
        if (!this.search) return [];
        this.done = true;
        return [{ search: line.query }];
      case "ORDER":
        if (!this.order) return [];
        this.done = true;
        return [{ order: line.wish }];
      case "GUIDE":
        if (!this.guide) return [];
        this.done = true;
        return [{ guide: true }];
      case "BOT":
        // The step's last word as well: the run hands the task over and asks again with what the bot answered.
        if (!this.bots) return [];
        this.done = true;
        return [{ bot: { to: line.to, message: line.message } }];
      case "CARD":
        // Once a step, and only to a device that keeps the card closed: display, so it never ends the step.
        if (!this.cardOnDemand || this.cardSent) return [];
        this.cardSent = true;
        return this.out({ t: "card" });
      case "SKETCH":
        // The step's last word: the drawing is made and the step ends with it.
        if (!this.sketch) return [];
        this.done = true;
        return [{ sketch: line.what }];
      default:
        return this.action(line);
    }
  }

  private say(text: string): ReaderOut[] {
    if (this.says >= SAYS_MAX) return [];
    const kept = this.quiet ? withoutSearchTalk(text) : text;
    const said = this.picture ? plainMaths(kept) : kept;
    if (!said) return [];
    this.says += 1;
    this.told = `${this.told} ${said}`.slice(-600);
    return this.out({ t: "say", text: said });
  }

  private draw(mark: AgentDraw | null): ReaderOut[] {
    if (!mark || this.draws >= this.drawsMax || !this.placeable(mark)) {
      this.drawsDropped += 1;
      return [];
    }
    const e: AgentDraw = { ...mark };
    // A picture's labels are maths written by hand, like its sentences.
    if (e.text !== undefined && this.picture) {
      const text = labelText(plainMaths(e.text));
      if (text) e.text = text;
      else delete e.text;
    }
    if (e.kind === "label" && !e.text) {
      this.drawsDropped += 1;
      return [];
    }
    this.draws += 1;
    return this.out({ t: "draw", ...e });
  }

  /**
   * A box of the sign-in card. Kept only when its id is a field on THIS screen: a card that types into
   * somewhere the planner imagined is worse than no card, because the person would believe it worked.
   * The same id twice is the model repeating itself, not two boxes.
   */
  private keepField(field: AgentField): ReaderOut[] {
    if (this.mode !== "do" || this.answers) return [];
    if (!this.fillable(field.id) || this.fields.length >= FIELDS_MAX || this.fields.some((f) => f.id === field.id)) {
      this.cardDropped += 1;
      return [];
    }
    this.fields.push(field);
    return [];
  }

  /**
   * A card may only name something this screen really has and the device can really fill or press: an id from the
   * list, and never an OCR line, whose o id is words read off the pixels with no control behind them. An action
   * already refuses one of those; a card must too, or a box would be drawn that quietly types into nothing.
   */
  private fillable(id: string): boolean {
    return this.ids.has(id) && !isOcrLine(id);
  }

  /** Another way in. Same rules; a way in that is also a box would press and fill the same thing. */
  private keepWay(way: AgentWayIn): ReaderOut[] {
    if (this.mode !== "do" || this.answers) return [];
    if (!this.fillable(way.id) || this.ways.length >= WAYS_MAX
      || this.ways.some((w) => w.id === way.id) || this.fields.some((f) => f.id === way.id)) {
      this.cardDropped += 1;
      return [];
    }
    this.ways.push(way);
    return [];
  }

  /**
   * The card, if there is one to draw. No boxes means no card, and the person is shown the page itself —
   * which is the right answer whenever the planner could not read the page with confidence. `payment` and
   * `captcha` never get one, however many FIELD lines were written (CARD_WHY).
   */
  /** Whether a handover may carry a card at all (ReaderRules.card). */
  private readonly cardOn: boolean = false;

  private card(why: AgentHandoverWhy): AgentHandoverCard | undefined {
    if (!this.cardOn || !this.fields.length || !(CARD_WHY as readonly string[]).includes(why)) {
      this.cardDropped += this.fields.length + this.ways.length;
      return undefined;
    }
    return this.ways.length ? { fields: [...this.fields], also: [...this.ways] } : { fields: [...this.fields] };
  }

  /** Every spot of the mark is one this step may draw at. */
  private placeable(mark: AgentDraw): boolean {
    if (mark.points && !this.places) return false;
    return [mark.target, mark.from, mark.to].every((s) => !s || ("id" in s ? this.ids.has(s.id) : this.places));
  }

  private point(id: string, caption?: string): ReaderOut[] {
    // A point at a control that is not here has nothing to draw: skipped.
    if (!this.ids.has(id) || this.pointed.has(id) || this.pointed.size >= POINTS_MAX) return [];
    this.pointed.add(id);
    return this.out(caption ? { t: "point", id, caption } : { t: "point", id });
  }

  private action(line: ActionLine): ReaderOut[] {
    const id = "id" in line ? line.id : undefined;
    // A place in the picture is acted on only by the hands that see (ask_hands), and never in show mode.
    if (line.verb === "CLICK" || line.verb === "DOUBLECLICK" || line.verb === "RIGHTCLICK" || line.verb === "DRAG") {
      if (!this.hands || this.mode === "show") return [];
      // After an action of this step the picture is no longer how the window looks: the batch ends, and the next step looks again.
      if (this.acts > 0) { this.done = true; return []; }
      // By id: only one of this screen's (a line of text read off it may be clicked, as a person clicks words they see).
      if (id !== undefined && !this.ids.has(id)) return this.out({ t: "error", code: "bad_target", message: "That isn't on the screen any more." });
      this.acts += 1;
      this.done = true;
      return [{ act: line }];
    }
    // Words it would have typed for them after "Reply like this:": they are the answer.
    if (this.mode === "show" && line.verb === "TYPE" && line.text && /:\s*$/.test(this.told)) return this.say(line.text);
    if (line.verb === "OPEN" && this.finds && !this.acts && RESULTS_PAGE.test(line.url ?? "")) { this.done = true; return [{ shut: line.url! }]; }
    if (this.mode === "show" && line.verb === "OPEN" && this.back) { this.done = true; return [{ shut: line.url ?? line.app }]; }
    if (this.mode === "show") return id !== undefined ? this.point(id) : [];
    if ((line.verb === "SYSTEM" && !this.system) || (line.verb === "TV" && !this.tv)) return [];
    const chained = this.acts > 0;
    if (line.verb !== "SCROLL" && id && isOcrLine(id) && this.ids.has(id)) {
      // Mid-batch, a line of text is no next action: the batch ends with what it has.
      if (chained) { this.done = true; return []; }
      return this.point(id);
    }
    this.acts += 1;
    // A batch goes on only past an action that leaves the screen as it was, and only up to its size.
    this.done = !(this.acts < this.batch && SOFT_VERBS.has(line.verb));
    if (chained && id !== undefined && !this.ids.has(id)) { this.done = true; return []; }
    // SCROLL's id is only where to scroll; the parser kept it only when it was
    // an id, and one that is not on this screen, or is a line of text with
    // nothing to scroll, is dropped, not refused.
    if (line.verb === "SCROLL") {
      return [{ act: line.id && (!this.ids.has(line.id) || isOcrLine(line.id)) ? { verb: "SCROLL", dir: line.dir } : line }];
    }
    if (id !== undefined && !this.ids.has(id)) {
      return this.out({ t: "error", code: "bad_target", message: "That control isn't on the screen any more." });
    }
    return [{ act: line }];
  }

  private out(e: AgentEvent): ReaderOut[] {
    this.produced += 1;
    return [{ emit: e }];
  }
}

/** A model's curly apostrophes, straight. */
const plainQuotes = (t: string): string => t.replace(/[’‘]/g, "'");

/** The most actions one step may carry, whatever config says. */
const BATCH_MAX = 8;
/** Actions that fill or type and leave the screen as it is: a batch may go on after them. */
const SOFT_VERBS = new Set(["FOCUS", "SET", "TYPE", "WRITE"]);

/** A line of text the device read off the window's picture, not a control. */
const isOcrLine = (id: string) => id.startsWith("o");
