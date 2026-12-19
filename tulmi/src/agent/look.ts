/**
 * HOWEVER THEY WANT ASK TO LOOK, IT LOOKS THAT WAY. "Make the card wider", "just show me the text", "put it on the left",
 * "smaller Blip", "dark", "less cluttered", in their own words and any language: read here into a LOOK, a short and checked
 * description, and carried out by Ask's card page (TAILZU-DESKTOP src/agent/guide/messages.js, the "look" ui act), which the
 * server's UI bundle replaces without a release.
 *
 * The fixed phrases ("don't speak", "bigger", "show it in text") are grammar.ts uiCommands and cost nothing. Anything else that
 * sounds like it is about how Ask is shown (mightBeLook: a word for a part of Ask and a word for how it should be) is read by a
 * small model (principles/roles.ts ask_look), which answers in one line of JSON: whether it was about Ask's look at all, and
 * what to change. What comes back is checked against the vocabulary below and nothing else goes on.
 *
 * The card's window is as wide as its text scale makes it (ask.js colW), and only the app can widen a window: a wider card is
 * that many text steps, with the page told to keep the words the size they were (card.width, below).
 */
import type { EventSink } from "./protocol.js";

export type LookWidth = "narrower" | "normal" | "wider" | "widest";
export interface Look {
  card?: {
    open?: true;
    width?: LookWidth;
    textOnly?: boolean;          // the words alone: no steps, no buttons that are not needed, no extras
    align?: "left" | "center";
    theme?: "light" | "dark";
    compact?: boolean;
    side?: "left" | "right" | "middle" | "auto";   // where Blip and the card stand
  };
  text?: -1 | 0 | 1;             // smaller, as it was, bigger
  blip?: { size?: "smaller" | "normal" | "bigger" | number; hidden?: boolean };   // a number: times his usual size
  voice?: "off" | "on";
  reset?: true;                  // everything back as it was
}
export interface LookRead { look: Look; ack: string; only: boolean }

/** A word for a part of Ask, and a word for how it should be: only then is the model asked. */
const PART = /\b(?:card|box|panel|popup|pop up|window|bubble|text|font|words?|letters|writing|answers?|responses?|replies|reply|voice|blip|xobe|x0|bot|robot|character|guy|him|yourself|you|u|it|everything|this|screen|layout|look|design|theme|colou?rs?|mode)\b/;
const HOW = /\b(?:wider|wide|widen|narrower|narrow|broader|broad|bigger|smaller|larger|large|small|big|tiny|huge|size|dark|darker|light|lighter|black|white|night|theme|colou?r|left|right|middle|centre|center|side|corner|only|just|hide|compact|tight|tidy|simple|simpler|plain|clean|cleaner|less|minimal|clutter(?:ed)?|move|put|keep|stay|normal|default|reset|back|original|quiet|silent|mute|speak|talk|align(?:ed)?|stretch|full|expand|shrink|remove|delete|disappear|vanish|go away|away|show|visible|invisible|without)\b/;
/** Said alone, these are about how Ask is shown. */
const ALONE = /\b(?:dark mode|light mode|night mode|too bright|too dark|go dark|go light|wider|narrower|text only|just talk|no bot|hide yourself|too cluttered|too cramped|too big|too small)\b/;
const HINGLISH = /\b(?:chauda|chaura|bada|badi|chhota|chhoti|sirf|bas|likh(?:ke|kar)?|dikhao|dikha|left me|right me|kaala|safed|andhera)\b/;
/** It may be about how Ask is shown: a part of Ask and how it should be, both said. */
export function mightBeLook(said: string): boolean {
  const s = said.toLowerCase();
  if (s.length > 240) return false;
  return (PART.test(s) && HOW.test(s)) || ALONE.test(s) || HINGLISH.test(s);
}

const WIDTHS: ReadonlySet<string> = new Set(["narrower", "normal", "wider", "widest"]);
const SIDES: ReadonlySet<string> = new Set(["left", "right", "middle", "auto"]);
/** What the model said, kept only where it is in the vocabulary; null when it was not about Ask's look, or said nothing. */
export function parseLook(raw: string): LookRead | null {
  const at = raw.indexOf("{"), end = raw.lastIndexOf("}");
  if (at < 0 || end <= at) return null;
  let j: Record<string, unknown>;
  try { j = JSON.parse(raw.slice(at, end + 1)) as Record<string, unknown>; } catch { return null; }
  if (!j || j.about !== true) return null;
  const l = (j.look && typeof j.look === "object" ? j.look : {}) as Record<string, unknown>;
  const look: Look = {};
  const c = (l.card && typeof l.card === "object" ? l.card : {}) as Record<string, unknown>;
  const card: NonNullable<Look["card"]> = {};
  if (c.open === true) card.open = true;
  if (typeof c.width === "string" && WIDTHS.has(c.width)) card.width = c.width as LookWidth;
  if (typeof c.textOnly === "boolean") card.textOnly = c.textOnly;
  if (c.align === "left" || c.align === "center") card.align = c.align;
  if (c.theme === "light" || c.theme === "dark") card.theme = c.theme;
  if (typeof c.compact === "boolean") card.compact = c.compact;
  if (typeof c.side === "string" && SIDES.has(c.side)) card.side = c.side as NonNullable<Look["card"]>["side"];
  if (Object.keys(card).length) look.card = card;
  if (l.text === -1 || l.text === 0 || l.text === 1) look.text = l.text;
  const bl = (l.blip && typeof l.blip === "object" ? l.blip : {}) as Record<string, unknown>;
  const blip: NonNullable<Look["blip"]> = {};
  if (bl.size === "smaller" || bl.size === "normal" || bl.size === "bigger") blip.size = bl.size;
  else if (typeof bl.size === "number" && Number.isFinite(bl.size)) blip.size = Math.round(Math.min(2.5, Math.max(0.4, bl.size)) * 100) / 100;
  if (typeof bl.hidden === "boolean") blip.hidden = bl.hidden;
  if (Object.keys(blip).length) look.blip = blip;
  if (l.voice === "off" || l.voice === "on") look.voice = l.voice;
  if (l.reset === true) look.reset = true;
  if (!Object.keys(look).length) return null;
  const ack = typeof j.ack === "string" ? j.ack.replace(/\s+/g, " ").trim().slice(0, 120) : "";
  return { look, ack: ack || "Done.", only: j.only !== false };
}

/** How many text steps a width is, from where the card is now (the page holds the words at their size meanwhile). */
const WIDTH_STEPS: Record<LookWidth, number> = { narrower: -1, normal: 0, wider: 1, widest: 3 };

/**
 * The look, as ui events for Ask's pages, in the order they must be done: the look itself first (so the page knows a width
 * is coming and keeps the words as they were), then the text steps that widen the window, then the voice and the card.
 */
export function emitLook(sink: EventSink, look: Look): void {
  const page: Record<string, unknown> = {};
  if (look.card) {
    const { open: _open, ...rest } = look.card;
    if (Object.keys(rest).length) page.card = rest;
  }
  if (look.blip) page.blip = look.blip;
  if (look.reset) page.reset = true;
  if (Object.keys(page).length) sink.emit({ t: "ui", v: 1, act: "look", data: page });
  // Back as it was: the text and the width with it.
  if (look.reset) sink.emit({ t: "ui", v: 1, act: "text", data: { step: 0 } });
  const w = look.card?.width;
  if (w === "normal" && !look.reset) sink.emit({ t: "ui", v: 1, act: "text", data: { step: 0 } });
  else if (w && w !== "normal") for (let i = 0, n = Math.abs(WIDTH_STEPS[w]); i < n; i++) sink.emit({ t: "ui", v: 1, act: "text", data: { step: Math.sign(WIDTH_STEPS[w]) } });
  if (look.text !== undefined && !w) sink.emit({ t: "ui", v: 1, act: "text", data: { step: look.text } });
  if (look.voice) sink.emit({ t: "ui", v: 1, act: "voice", data: { off: look.voice === "off" } });
  if (look.card?.open || (look.card?.textOnly && look.voice === "off")) sink.emit({ t: "card" });
}
