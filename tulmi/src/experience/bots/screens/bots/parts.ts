/**
 * What several of the Bots area's screens share.
 */

import { SITE_ACT_SCHEME } from "../../../../sites/act/token.js";
import { CONNECT_GITHUB_URL_OLD } from "../../../../front/types.js";
import { needOf, PAGE_SCHEME, type Need } from "../../../../botsBots/needs.js";
import { isCard } from "../../../../bots/cards.js";
import { botCards, type CardsHere } from "./botCards.js";
import { catalogSite } from "../../../../sites/catalog.js";
import { signInOf } from "../../../../sites/known.js";
import type { Moves } from "../../../../bots/healthDays.js";
import { MENTION_COMMANDS_CAPABILITY, MENTION_FIELD_COMPONENT, PUSH_BUTTON_CAPABILITY, type ActionSpec, type Condition, type DraftKeepProps, type ActionRef, type Node } from "../../../../../../shared/types/sdui.js";
import { SENT_ATTACHMENTS, SENT_WORDS, done as momentDone, failed, start as momentStart, streamed, askMoment } from "../../askMoment.js";
import {
  call, seq, botLook, type BotsCtx, C, FACE, row, roundButton, text, text as kitText, atText, box, shapes, divider, col, button, botAvatar, meta, open, SCREENS,
  botKind, icon, labelled, hasSpaces, mentionField, canScrollX, canBoxFiles,
  keepDraft,
  when, canGlyphMotion, needsSendFace,
} from "../../kit.js";
import { verbatim } from "../../../verbatim.js";
import { shareTo } from "../../shareAction.js";
import { reportAnswer } from "../../reportAction.js";
import { said } from "../../said.js";
import { showNodes } from "../../show.js";
import type { Shown } from "../../../../show/types.js";
import { GAP_MS } from "../../../../botsBots/sessions.js";
import { boxFiles, boxSendKey, deskSendFace, FILES_ON, insertCard, insertKey, INSERT_PATHS } from "../../ask.js";
import { canRecord, canUpload, micAsk, micKeys, pasteAdd, uploadChip } from "../../media.js";
import { canPasteFiles, copyableWords, copyWords, plainWords, selectable } from "../../copy.js";

/** This area's routes (routes/bots/botsBots.ts). */
export const A = "/v1/botsapp/bots";
export const enc = encodeURIComponent;
export const MIN = 60_000, DAY = 86_400_000;
export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

// ===================================================================== what the screens read
export interface BotView {
  slug: string; name: string; colour: string; purpose: string; principles: string[]; tone: string; builtin: boolean; publicCard: boolean;
  /**
   * `health`: Apple Health / Health Connect on a fitness bot the person made (docs: perms §4). Absent on an old answer.
   * `healthSleep` and `healthSource` are 8.9.1's (0094, docs: perms2 §5.1, §6): whether it counts the nights, and which reader
   * its days come from, so the row's words follow the one the person really chose.
   */
  skills: {
    web: boolean; files: boolean; artifacts: boolean; code: boolean; research: boolean;
    health?: boolean; healthSleep?: boolean; healthSource?: "health" | "motion"; connectors: string[];
  };
}
interface Fact { id: string; text: string; createdAt: number }
export interface Memory { facts: Fact[]; summary: string; turns: number }
export interface Linked { id: string; name: string; status: "connected" | "not_connected" | "unavailable" }
export interface Turn {
  id: string; role: "me" | "bot"; text: string; at: number; opens: Array<{ label: string; url: string }>; approvals: Array<{ taskId: string; connector: string; preview: string }>; paise: number;
  /** What the bot drew under its words (src/show). */
  show?: Shown;
  /** The session it was said in (botsBots/sessions.ts); null for a turn from before sessions. A line marks where one begins. */
  session?: string | null;
}

// ===================================================================== small helpers
export const refresh: ActionSpec = { kind: "refresh" };
export const toast = (message: string, error = false): ActionSpec => ({ kind: "toast", message, ...(error ? { tone: "error" as const } : {}) });
export const setState = (path: string, value: unknown): ActionSpec => ({ kind: "setState", path, value });

/**
 * A notification's hand-off screen (Pay, Send, No, Open map), and what it may do. From inside the app (a page's own button) it opens
 * the other app at once ("go"). From a push, only the button that says so does ("go"): a tap just to look opens the Plan ("look"), so
 * looking never opens WhatsApp or UPI, nor counts as sent. A build that can't tell a tap from a button (no PushButton: the pressed
 * button's id in the `button` param) gets one button here instead ("ask"): one more tap, never a hand-off nobody asked for.
 */
export function handoffOf(ctx: BotsCtx, buttons: readonly string[]): "go" | "look" | "ask" {
  if (ctx.params.pushId === undefined || ctx.params.pushId === null || ctx.params.pushId === "") return "go";
  if (!ctx.can.has(PUSH_BUTTON_CAPABILITY)) return "ask";
  return buttons.includes(String(ctx.params.button ?? "")) ? "go" : "look";
}
export const clearState = (path: string): ActionSpec => ({ kind: "clearState", path });

/** A write: the call, then a quiet toast and a refresh; a failure says so in plain words. */
export function write(method: "POST" | "PUT" | "DELETE", path: string, bodyArg?: Record<string, unknown>, o: { ok?: string; fail?: string; then?: ActionRef } = {}): ActionRef {
  return call(method, path, bodyArg, { ok: seq(o.ok ? toast(o.ok) : undefined, o.then ?? refresh), fail: toast(o.fail ?? "Couldn't do that. Try again.", true) });
}

/** Only when the field at `path` has something in it. */
export const ifFilled = (path: string, then: ActionRef, empty = "Type something first"): ActionSpec => ({ kind: "condition", if: { falsy: path }, then: toast(empty), else: then });

export const lookOf = (slug: string, colour?: string) => botLook(slug, colour);

export const isDesk = (ctx: BotsCtx) => ctx.client === "desktop";

const localDate = (ctx: BotsCtx, ms: number) => new Date(ms + ctx.tzOffsetMinutes * MIN);
export const dayKeyOf = (ctx: BotsCtx, ms: number) => localDate(ctx, ms).toISOString().slice(0, 10);
export function clockOf(ctx: BotsCtx, ms: number): string {
  const d = localDate(ctx, ms);
  const h = d.getUTCHours(), m = d.getUTCMinutes();
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}
export const shortDate = (ctx: BotsCtx, ms: number) => { const d = localDate(ctx, ms); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`; };

/** How many of their own days ago `ms` was: 0 today, 1 yesterday. */
export const daysAgo = (ctx: BotsCtx, ms: number, now: number) => Math.round((Date.parse(dayKeyOf(ctx, now)) - Date.parse(dayKeyOf(ctx, ms))) / DAY);
/** "today", "yesterday", "3 days ago", "21 Nov". */
export function agoWords(ctx: BotsCtx, ms: number, now: number): string {
  const days = daysAgo(ctx, ms, now);
  return days <= 0 ? "today" : days === 1 ? "yesterday" : days < 7 ? `${days} days ago` : shortDate(ctx, ms);
}

/** "Today", "Yesterday, 9:00 pm", "Mon 26 Oct". */
function dayLabel(ctx: BotsCtx, ms: number): string {
  const k = dayKeyOf(ctx, ms);
  if (k === dayKeyOf(ctx, ctx.live.now)) return "Today";
  if (k === dayKeyOf(ctx, ctx.live.now - DAY)) return `Yesterday, ${clockOf(ctx, ms)}`;
  const d = localDate(ctx, ms);
  return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}
export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;

/** A text field the kit's way (the ask bar's look): no frame of its own, Geist, 44 tall. Put it in `inputBox`. */
export function field(id: string, path: string, placeholder: string, o: { onSubmit?: ActionRef; onChange?: ActionRef; onPasteFiles?: ActionRef; multiline?: boolean; size?: number; keep?: DraftKeepProps } = {}): Node {
  return {
    type: "TextField", id, bind: { value: path },
    props: {
      placeholder, placeholderColor: C.idle, background: "transparent", borderWidth: 0, radius: 0, paddingHorizontal: 0, paddingVertical: 0,
      minHeight: o.multiline ? 72 : 44, color: C.ink, returnKeyType: o.onSubmit ? "send" : "done", ...(o.multiline ? { multiline: true } : {}),
      // DraftKeep: the words not sent yet are kept on the account (kit.ts keepDraft; docs/drafts.md).
      ...(o.keep ? { keep: o.keep } : {}),
    },
    // onChange: each keystroke, for a field that answers as it is typed (the search in Your sites).
    // onPasteFiles: a picture pasted into it goes on the message (copy.ts; PasteFiles).
    ...(o.onSubmit || o.onChange || o.onPasteFiles ? { on: {
      ...(o.onSubmit ? { onSubmit: o.onSubmit } : {}), ...(o.onChange ? { onChange: o.onChange } : {}), ...(o.onPasteFiles ? { onPasteFiles: o.onPasteFiles } : {}),
    } } : {}),
    style: {
      flexGrow: 1, flexShrink: 1, minWidth: 0, minHeight: o.multiline ? 72 : 44, paddingHorizontal: 0, paddingVertical: 0, fontFamily: FACE.regular,
      fontSize: o.size ?? 15, lineHeight: Math.round((o.size ?? 15) * 1.45), color: C.ink, borderWidth: 0, backgroundColor: "transparent", outlineStyle: "none",
    },
  };
}
/**
 * `grow`: fill the row this box is in. A box beside something fixed — Talk's bar, next to the insert key — is sized by
 * its CONTENT without it, so it stops short of the edge and the words inside wrap early. `field()` carries flexGrow of
 * its own and so disguises this; a MentionField does not, and Talk shipped a bar two thirds of the width it wanted.
 */
export function inputBox(children: Node[], o: { ink?: boolean; radius?: number; pad?: number; padRight?: number; gap?: number; grow?: boolean; top?: Node; keep?: boolean } = {}): Node {
  // `top`: what is on the message, in a row across the top INSIDE the box (ask.ts boxFiles); the field and its keys stay in a row
  // under it exactly as they are without it, so a box with nothing on it is the same size as it always was.
  if (o.top) {
    return col([o.top, row(children, { gap: o.gap ?? 8, paddingLeft: o.pad ?? 14, paddingRight: o.padRight ?? 6, paddingVertical: 4, minHeight: 48 })], {
      borderWidth: o.ink ? 1.5 : 1, borderColor: o.ink ? C.ink : C.line, borderRadius: o.radius ?? 16, backgroundColor: C.paper,
      // A row that scrolls sideways is cut at the box's own rounded corners, not across them. (The "/" field's list and its
      // Paste bubble are drawn inside the field, so nothing of the box's own is ever outside it.)
      overflow: "hidden",
      ...(o.grow ? { flexGrow: 1, flexShrink: 1, minWidth: 0 } : {}),
      // `keep`: never squeezed below its content. A box that clips may be shrunk to nothing by a column of fixed height (the
      // window's page, where the thread and the bar share the height), since clipping lets a browser give it no least height.
      ...(o.keep ? { flexShrink: 0 } : {}),
    });
  }
  return row(children, {
    gap: o.gap ?? 8, borderWidth: o.ink ? 1.5 : 1, borderColor: o.ink ? C.ink : C.line, borderRadius: o.radius ?? 16, paddingLeft: o.pad ?? 14, paddingRight: o.padRight ?? 6,
    paddingVertical: 4, minHeight: 48, backgroundColor: C.paper,
    ...(o.grow ? { flexGrow: 1, flexShrink: 1, minWidth: 0 } : {}),
  });
}
/**
 * A field with a send button: Enter or the button runs `send` when it has words. `grow`: beside the insert key, in a row,
 * it fills the rest of it (inputBox `grow`); without it the box was as wide as its placeholder and the bar stopped a third
 * of the way across the window.
 */
export function sendField(id: string, path: string, placeholder: string, send: ActionRef, o: { /** The send key's plane lands and takes off (kit.ts roundButton `fly`). */ fly?: boolean; radius?: number; desk?: boolean; grow?: boolean; onPasteFiles?: ActionRef; lead?: Node[]; keep?: DraftKeepProps; empty?: Node[]; files?: { top: Node; on: Condition } } = {}): Node {
  // `files`: what is on the message, drawn inside the box (`top`, ask.ts boxFiles), and when there is some (`on`). Then a
  // photo on its own is a message: with no words, send sends the files, where it would otherwise ask for words first.
  const filled = ifFilled(path, send);
  const go: ActionRef = o.files ? { kind: "condition", if: { all: [{ falsy: path }, o.files.on] }, then: send, else: filled } : filled;
  // `lead`: a key inside the box at its left (Talk's insert key), so the box can run the whole width.
  const lead = o.lead ?? [];
  const sendKey = roundButton("send", go, { size: 40, label: "Send", fly: !!o.fly });
  // `empty`: what stands where send is while the box is empty (the mic: media.ts micKeys); send comes back with the first word,
  // or with the first file on the message.
  const sends: Condition = o.files ? { any: [{ truthy: path }, o.files.on] } : { truthy: path };
  const empty: Condition = o.files ? { all: [{ falsy: path }, { not: o.files.on }] } : { falsy: path };
  const right = o.empty?.length ? [when(empty, row(o.empty, { gap: 8, alignItems: "center" })), when(sends, sendKey)] : [sendKey];
  return inputBox([
    ...lead,
    field(id, path, placeholder, { onSubmit: go, ...(o.onPasteFiles ? { onPasteFiles: o.onPasteFiles } : {}), ...(o.keep ? { keep: o.keep } : {}) }),
    ...right,
  ], { radius: o.radius ?? 28, pad: lead.length ? 7 : o.desk ? 22 : 18, grow: o.grow, ...(o.files ? { top: o.files.top, ...(o.desk && !o.grow ? { keep: true } : {}) } : {}) });
}

export const link = (label: string, onPress: ActionRef): Node => row([text(label, { size: 13, weight: 500, lineHeight: 18 })], { minHeight: 32, paddingHorizontal: 4 }, onPress);
export const dotLine = (s: string, size = 13): Node => row([text("·", { size, color: C.idle, lineHeight: 19 }), text(s, { size, lineHeight: 19, style: { flexShrink: 1 } })], { gap: 8, alignItems: "flex-start" });

/** A dot of colour, crossed out when another bot has it, ringed when chosen. */
export function colourDot(name: string, o: { chosen: boolean; taken?: string; onPress?: ActionRef; size?: number }): Node {
  const s = o.size ?? 30;
  const dot = box(o.taken ? [shapes([{ d: "M8 16L16 8", stroke: C.paper, strokeWidth: 2, linecap: "round" }], { size: Math.round(s * 0.8) })] : [], {
    width: s, height: s, borderRadius: s / 2, backgroundColor: lookOf("x", name).color, alignItems: "center", justifyContent: "center",
  });
  return box([dot], {
    padding: 2, borderRadius: s / 2 + 4, borderWidth: 2, borderColor: o.chosen ? C.ink : "transparent",
  }, o.taken || o.chosen ? undefined : o.onPress);
}

// ===================================================================== a bot's answer, and the chat

/**
 * A bot's text as blocks: paragraphs, and runs of "- " lines as a card with the bot's colour on its edge (the boards' plan table).
 * `lists: false`: the lists are left out, because what the bot drew shows them (a choice, a table, the steps: show/types.ts lists).
 * `drawn`: the words of what the bot drew (shownWords): only a list the drawing holds most of is left out, so a second list the
 * drawing never showed (the steps under a table of prices) still reaches the person.
 */
export function answerBlocks(textIn: string, color: string, size = 14, o: { lists?: boolean; drawn?: string; ctx?: BotsCtx } = {}): Node[] {
  const out: Node[] = [];
  // With the screen's ctx, each paragraph and line can be selected and copied where the build can (copy.ts).
  const text = (s: string, t: Parameters<typeof kitText>[1]): Node => (o.ctx ? selectable(o.ctx, kitText(atText(s), t)) : kitText(atText(s), t));
  const lines = textIn.replace(/\r/g, "").split("\n");
  let para: string[] = [];
  let list: string[] = [];
  const flushPara = () => { if (para.join(" ").trim()) out.push(text(para.join(" ").replace(/\*\*/g, "").trim(), { size, lineHeight: Math.round(size * 1.45) })); para = []; };
  const flushList = () => {
    if (!list.length) return;
    if (o.lists === false || (o.drawn !== undefined && inDrawing(list, o.drawn))) { list = []; return; }
    const rows: Node[] = [];
    list.forEach((l, i) => {
      if (i) rows.push(divider());
      const m = /^(.{1,14}?)\s*[:—–-]\s+(.+)$/.exec(l);
      rows.push(m
        ? row([text(m[1]!, { size: 12, weight: 600, color: C.meta, lineHeight: 17, style: { width: 64, flexShrink: 0 } }), text(m[2]!, { size: Math.min(size, 14), lineHeight: 19, style: { flexShrink: 1 } })], { gap: 8, paddingVertical: 9, paddingHorizontal: 12, alignItems: "flex-start" })
        : row([text(l, { size: Math.min(size, 14), lineHeight: 19, style: { flexShrink: 1 } })], { paddingVertical: 9, paddingHorizontal: 12 }));
    });
    out.push(col(rows, { borderWidth: 1, borderColor: C.line, borderLeftWidth: 3, borderLeftColor: color, borderRadius: 12, overflow: "hidden" }));
    list = [];
  };
  let code: string[] | null = null;
  for (const raw of lines) {
    // A code fence is drawn as it was written, in mono, never folded into a paragraph or read as a list.
    if (/^\s*```/.test(raw)) {
      if (code) { if (code.length) out.push(box([kitText(code.join("\n"), { size: 12, mono: true, color: C.ink, lineHeight: 17 })], { background: C.surface, borderRadius: 10, padding: 10 })); code = null; }
      else { flushPara(); flushList(); code = []; }
      continue;
    }
    if (code) { code.push(raw.replace(/\s+$/, "")); continue; }
    const l = unmark(raw.trim());
    // A markdown heading is a line of its own, a little heavier: never "## " on the screen.
    const head = /^#{1,6}\s+(.+)$/.exec(l);
    if (head) { flushPara(); flushList(); out.push(text(head[1]!.replace(/\*\*/g, "").trim(), { size: size + 1, weight: 600, lineHeight: Math.round((size + 1) * 1.35) })); continue; }
    const item = /^(?:[-*•]|\d+[.)])\s+(.*)$/.exec(l);
    if (item) { flushPara(); list.push(item[1]!.replace(/\*\*/g, "")); continue; }
    flushList();
    if (!l) flushPara(); else para.push(l);
  }
  if (code?.length) out.push(box([kitText(code.join("\n"), { size: 12, mono: true, color: C.ink, lineHeight: 17 })], { background: C.surface, borderRadius: 10, padding: 10 }));
  flushPara();
  flushList();
  // A bot's answer is its own words, in the language it was asked in: the localizer leaves it alone (verbatim.ts).
  return (out.length || o.lists === false || o.drawn !== undefined ? out : [text("…", { size, lineHeight: 20 })]).map(verbatim);
}

/** A line's markdown links as words: "[the guide](https://…)" reads "the guide (https://…)", a bare "<https://…>" its address. */
export function unmark(l: string): string {
  return l.replace(/\[([^\]]{1,120})\]\((\S{1,2000}?)\)/g, (_, label: string, url: string) => label.trim() === url ? url : `${label.trim()} (${url})`)
    .replace(/<(https?:\/\/[^>\s]+)>/g, "$1");
}

const fold = (s: string): string => s.toLowerCase().replace(/[*_`]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Every word a drawing holds, folded: its texts, labels, cells and choices (any string in its blocks). */
export function shownWords(show: { blocks: unknown[] } | undefined | null): string {
  const out: string[] = [];
  const walk = (v: unknown, depth: number): void => {
    if (depth > 8 || out.length > 2000) return;
    if (typeof v === "string") { out.push(v); return; }
    if (Array.isArray(v)) { for (const x of v) walk(x, depth + 1); return; }
    if (v && typeof v === "object") for (const x of Object.values(v)) walk(x, depth + 1);
  };
  walk(show?.blocks ?? [], 0);
  return ` ${fold(out.join(" "))} `;
}

/** Whether a drawing already shows a list: at least half its items, each found by its first words (a label, or up to four words). */
export function inDrawing(items: readonly string[], drawn: string): boolean {
  if (!items.length || !drawn.trim()) return false;
  const found = items.filter((l) => {
    const head = fold(/^(.{1,40}?)\s*[:—–]\s+/.exec(l)?.[1] ?? l).split(" ").filter(Boolean).slice(0, 4).join(" ");
    return head.length >= 2 && drawn.includes(` ${head}`);
  }).length;
  return found * 2 >= items.length;
}

/**
 * WHERE A NEED'S BUTTON GOES (botsBots/needs.ts): the screen that gives what the answer was short of. Talk picks the ask up by
 * itself once it is given (botsBots/talkResume.ts), so the screen is all there is to do.
 *   github        Xode's first step, which makes GitHub's link fresh (its own is signed and short lived)
 *   birth         Chamen's cards, for when and where they were born
 *   birth_person  Chamen's page; for someone not added yet, with Add someone open and the name they used in it ("Add <name>")
 *   mail_setup    the mail bot's page, whose first card sets up a business and its address
 *   app           that app's Connect screen (the apps, when it names none)
 *   site          that site's sign-in, which comes back to where they were (the sites, for one no longer in the directory)
 */
export function needAction(n: Need, label = ""): ActionRef {
  switch (n.kind) {
    case "github": return open(SCREENS.codeStart, { step: "meet" });
    case "birth": return open(SCREENS.chat, { slug: "oracle", edit: "1" });
    case "birth_person": {
      const named = /^Add (.+?)(?:'s? (?:birth )?details)?$/.exec(label.trim())?.[1] ?? "";
      // Someone added whose chart is not whole: Chamen's page, where they are. Someone not added: Add someone, open.
      return n.ref ? open(SCREENS.chat, { slug: "oracle" }) : open(SCREENS.chat, { slug: "oracle", add: "1", ...(named ? { name: named } : {}) });
    }
    // Straight to the card that sets up a business and its address (mailCards.ts, add=1), not the page above it.
    case "mail_setup": return open(SCREENS.bot, { slug: "mail", add: "1" });
    case "app": return n.ref ? open(SCREENS.appConnect, { id: n.ref }) : open(SCREENS.apps);
    case "site": {
      const site = n.ref ? catalogSite(n.ref) : undefined;
      return site ? open(SCREENS.sitePanel, { url: signInOf(site.host), back: "1" }) : open(SCREENS.sites);
    }
  }
}

/** What a bot turn leaves to do: the changes waiting for the person's yes (still waiting), and the links to finish in another app. */
export function turnActions(ctx: BotsCtx, t: Pick<Turn, "approvals" | "opens">, o: CardsHere = {}): Node[] {
  const out: Node[] = [];
  for (const a of t.approvals ?? []) {
    const need = ctx.live.needs.find((n) => n.id === `task:${a.taskId}`);
    // What the yes does, in the app's own words, over its buttons: a bare "Yes, do it" leaves the person guessing.
    // An approval no longer waiting (said yes or no to, or swept) is not live, and draws nothing.
    if (!need) continue;
    const what = (a.preview || need.detail || "").trim();
    if (what) out.push(text(what.length > 280 ? `${what.slice(0, 279)}…` : what, { size: 13, color: C.idle, lineHeight: 19 }));
    out.push(row(need.choices.map((c) => button(c.label, c.action, { kind: c.kind, size: "md" })), { gap: 8, flexWrap: "wrap" }));
  }
  // The way into a bot's own flow, as its card (bots/cards.ts): first, since it is what the words are about.
  out.push(...botCards(ctx, t.opens ?? [], o));
  const links = (t.opens ?? []).filter((o) => !isCard(o.url));
  // A thing to do on a site (sites/act/token.ts) opens the screen where X0 does it; any other link opens the app it is for.
  // What the answer needs first (botsBots/needs.ts: GitHub, birth details, a mail address, an app) opens the screen that gives it.
  const go = (o: { url: string; label?: string }): ActionRef => (o.url === CONNECT_GITHUB_URL_OLD || needOf(o.url)
    ? needAction(needOf(o.url) ?? { kind: "github" }, o.label)
    : o.url.startsWith(SITE_ACT_SCHEME)
      ? open(SCREENS.siteAct, { t: o.url.slice(SITE_ACT_SCHEME.length) })
      // A page made in the answer (botsBots/needs.ts PAGE_SCHEME) opens on its own screen, as its row in Activity does.
      : o.url.startsWith(PAGE_SCHEME) ? open(SCREENS.design, { id: o.url.slice(PAGE_SCHEME.length) })
      : { kind: "openUrl", url: o.url, handoff: true } as ActionRef);
  if (links.length) out.push(row(links.slice(0, 3).map((o, i) => button(o.label.length > 28 ? `${o.label.slice(0, 27)}…` : o.label, go(o), { kind: i ? "secondary" : "primary", size: "md", icon: "link" })), { gap: 8, flexWrap: "wrap" }));
  return out;
}

export function bubble(ctx: BotsCtx, s: string, big = false): Node {
  const desk = isDesk(ctx);
  // White on black in the window as on the phone: the grey the window had read as one more card beside the bot's.
  // Copyable (copy.ts): its words selectable, or a long press that copies them on a phone that cannot select.
  // The person's own words: never translated (verbatim.ts).
  const words = verbatim(selectable(ctx, text(s, { size: big ? 15 : 14, lineHeight: big ? 21 : 20, color: C.paper })));
  return row([
    copyableWords(ctx, box([words], {
      maxWidth: desk ? "82%" : "80%", backgroundColor: C.ink, paddingVertical: 10, paddingHorizontal: 14,
      borderTopLeftRadius: 18, borderTopRightRadius: 18, borderBottomLeftRadius: 18, borderBottomRightRadius: 6,
    }), s),
  ], { justifyContent: "flex-end" });
}

/** How long after it came in an answer's pictures still spring in when the chat is drawn: a refresh later draws them at home. */
export const FRESH_MS = 120_000;
/**
 * The dots one chat screen may send, every copy counted (a dot is about 55 bytes): the newest answer's pictures take what they need
 * first, older ones are thinned to what is left, so a long chat full of drawings stays well inside a screen's 512 KB
 * (docs/renderer.md section 5).
 */
export const SCREEN_DOTS = 5_000;

/**
 * A bot's turn: its words, what it drew under them (show.ts), and what it leaves to do. `draw.live`: the chat's latest turn, whose
 * choices and form can be used; `draw.picked`: what the person said next, for an older one. The latest turn, just come in, is fresh:
 * its pictures spring in.
 */
export function botTurn(ctx: BotsCtx, look: { color: string; icon: Parameters<typeof botAvatar>[0]["icon"]; head?: string }, t: Turn, big = false,
  draw?: { slug: string; live: boolean; picked?: string; budget?: { left: number } }): Node {
  const fresh = !!draw?.live && ctx.live.now - t.at < FRESH_MS;
  const drawn = t.show && draw
    ? showNodes(ctx, t.show, { slug: draw.slug, turn: t.id, live: draw.live, fresh, ...(draw.picked !== undefined ? { picked: draw.picked } : {}), ...(draw.budget ? { budget: draw.budget } : {}) })
    : [];
  const words = answerBlocks(t.text, look.color, big ? 15 : 14, { ctx, ...(drawn.length && t.show?.lists === "drawn" ? { drawn: shownWords(t.show) } : {}) });
  const blocks = [...words, ...drawn, ...turnActions(ctx, t)];
  if (!isDesk(ctx)) return col(blocks, { gap: 12 });
  return row([botAvatar(look, 26), col(blocks, { gap: 10, flexGrow: 1, flexShrink: 1, minWidth: 0 })], { gap: 10, alignItems: "flex-start", maxWidth: "92%" });
}

const dayRule = (label: string): Node => row([box([], { height: 1, flexGrow: 1, backgroundColor: C.divider }), meta(label, { size: 12 }), box([], { height: 1, flexGrow: 1, backgroundColor: C.divider })], { gap: 10 });

/** Longer than any column is wide: the dots are clipped to each side's room. */
const DOTS_W = 2400;

/**
 * THE LINE WHERE A SESSION BEGINS: dotted, edge to edge, with when in the middle — the language a cinema session already draws
 * its silences in (cinemaSession.ts pickedUp), so a break reads as one thing in every chat.
 */
function sessionLine(label: string): Node {
  const dots = (): Node => shapes([{ d: `M1 1 H ${DOTS_W}`, stroke: C.outline, strokeWidth: 2, dash: "1 7", linecap: "round" }], { viewBox: `0 0 ${DOTS_W} 2`, width: DOTS_W, height: 2 });
  const side = (end: "flex-start" | "flex-end"): Node => row([dots()], { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, overflow: "hidden", justifyContent: end, alignItems: "center", height: 2 });
  return row([side("flex-end"), meta(label, { size: 11, lines: 1, style: { flexShrink: 0 } }), side("flex-start")], { gap: 10, alignItems: "center", marginVertical: 6 });
}

/** When a session began, on its line: "Today, 4:12 pm", "Yesterday, 9:03 am", "Mon 1 Dec, 9:03 am". */
function whenLabel(ctx: BotsCtx, ms: number): string {
  const k = dayKeyOf(ctx, ms);
  const clock = clockOf(ctx, ms);
  if (k === dayKeyOf(ctx, ctx.live.now)) return `Today, ${clock}`;
  if (k === dayKeyOf(ctx, ctx.live.now - DAY)) return `Yesterday, ${clock}`;
  const d = localDate(ctx, ms);
  return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}, ${clock}`;
}

/**
 * THE LINE ACROSS A CHAT, above turn `t` (docs/talk-door.md "One chat each"). Every bot keeps one chat throughout, so a
 * session is not a page of its own any more: it is a line where one begins — a turn of another session than the one before
 * it, or one said after a silence longer than GAP_MS (the same session, picked up again: botsBots/sessions.ts). Where `days`
 * asks for them (the window, a long chat), a new day draws one too, and the oldest turn on the screen says its day. Null
 * where no line goes.
 */
export function threadBreak(ctx: BotsCtx, prev: Pick<Turn, "at" | "session"> | undefined, t: Pick<Turn, "at" | "session">, o: { days?: boolean } = {}): Node | null {
  if (!prev) return o.days ? dayRule(dayLabel(ctx, t.at)) : null;
  if ((t.session ?? null) !== (prev.session ?? null) || t.at - prev.at > GAP_MS) return sessionLine(whenLabel(ctx, t.at));
  if (o.days && dayKeyOf(ctx, t.at) !== dayKeyOf(ctx, prev.at)) return dayRule(dayLabel(ctx, t.at));
  return null;
}

/**
 * Under a bot's answer: Copy (its words, as a person would paste them: copy.ts), "Share" to a space or a person, as a copy
 * (screens/spaces.ts bots.share), and Feedback. Copy only where there are words: a card with none (a job started) has nothing
 * to copy.
 */
export function answerShare(ctx: BotsCtx, slug: string, t: Turn, botName = slug): Node {
  const first = t.text.replace(/[*#>`]/g, "").split("\n").map((l) => l.trim()).find(Boolean) ?? "Answer";
  const words = plainWords(t.text);
  // Feedback: App Review 1.2 and 4.7.1, what a bot makes can be reported (reportAction.ts).
  return row([
    ...(words ? [link("Copy", copyWords(ctx, words))] : []),
    ...(hasSpaces(ctx) ? [link("Share", shareTo({ kind: "answer", title: first.length > 60 ? `${first.slice(0, 59)}…` : first, text: t.text, bot: slug }))] : []),
    link("Feedback", reportAnswer({ bot: botName, text: t.text, ...(t.id ? { id: t.id } : {}) })),
  ], { paddingLeft: 0, gap: 16 });
}

/** The chat: turns oldest first, a day rule where the day changes (the window), the bot's answers with what they leave to do. */
export function chatTurns(ctx: BotsCtx, bot: { slug: string; colour?: string }, turns: Turn[], o: { big?: boolean; days?: boolean } = {}): Node[] {
  const look = lookOf(bot.slug, bot.colour);
  const name = ctx.live.bots.find((b) => b.slug === bot.slug)?.name ?? bot.slug;
  // The bot's turns, newest first, so the newest answer's pictures take the screen's dot budget before the older ones.
  const budget = { left: SCREEN_DOTS };
  const drawn = new Map<number, Node>();
  for (let i = turns.length - 1; i >= 0; i--) {
    const t = turns[i]!;
    if (t.role === "me") continue;
    // What it drew: live on the chat's last turn; on an older one, still, with what the person said next.
    const next = turns[i + 1];
    const draw = { slug: bot.slug, live: i === turns.length - 1, budget, ...(next?.role === "me" ? { picked: next.text } : {}) };
    drawn.set(i, col([botTurn(ctx, look, t, o.big, draw), answerShare(ctx, bot.slug, t, name)], { gap: 4 }));
  }
  const out: Node[] = [];
  turns.forEach((t, i) => {
    // A line where a session begins, and where the day changes when `days` asks (threadBreak).
    const line = threadBreak(ctx, turns[i - 1], t, { days: o.days });
    if (line) out.push(line);
    out.push(t.role === "me" ? bubble(ctx, t.text, o.big) : drawn.get(i)!);
  });
  return out;
}

/** Sends what is typed at `path` to the bot (POST .../chat/:slug), then shows it. */
export function sendToBot(slug: string, path = "say", then?: ActionRef, ctx?: BotsCtx, o: { attach?: boolean; words?: string; back?: string; sizes?: boolean } = {}): ActionRef {
  // The words go up as the person's bubble and the box clears at once (askMoment.ts); the answer is written in as it comes.
  // The files go up with the bubble and off the box the moment it is sent (askMoment.ts); a failed send puts them back.
  // `sizes`: the box draws them inside it and keeps their sizes too (ask.ts boxFiles), which go and come back with them.
  const files = o.attach ? { attach: INSERT_PATHS.attach, shots: INSERT_PATHS.shots, ...(o.sizes ? { sizes: INSERT_PATHS.sizes } : {}) } : undefined;
  const send = call("POST", `${A}/chat/${enc(slug)}`, {
    message: SENT_WORDS,
    // The files the person inserted go with the words; the route reads them before the bot sees them.
    ...(files ? { attachments: SENT_ATTACHMENTS } : {}),
  }, {
    ok: seq(
      setState("sending", false),
      then ?? refresh,
      // With no `then` the send ends in a refresh, which gives the screen a new Store when the new turns arrive: the bubble and the
      // streamed answer go in the same frame they appear, and clearing them earlier left a gap. A `then` that goes to another screen
      // leaves this one under it with its state, so that path still clears them.
      ...(then ? momentDone({ files: !!files, ...(files?.sizes ? { sizes: true } : {}) }) : []),
    ),
    // `back`: a "/" box's draft is an object, so its words go back to the draft's `.text` (askMoment.ts failed).
    fail: failed({ busy: "sending", from: path, ...(o.back ? { back: o.back } : {}), ...(files ? { files } : {}), then: said("Couldn't send that. Try again.") }),
  });
  return seq(...momentStart({ message: o.words ?? `$state.${path}`, from: path, busy: "sending", ...(files ? { files } : {}) }), ctx ? streamed(ctx, send as ActionSpec) : send);
}
/** Sends a fixed line (a suggestion chip) and opens the chat with the answer. */
export const askBot = (slug: string, message: string): ActionRef => seq(
  toast("Asking…"),
  call("POST", `${A}/chat/${enc(slug)}`, { message }, { ok: open(SCREENS.chat, { slug }), fail: toast("Couldn't send that. Try again.", true) }),
);

/**
 * THE BOX A BOT IS ASKED IN, with the insert key beside it.
 *
 * The key and its card are the ask bar's own (ask.ts insertKey / insertCard), not a second way of doing the same
 * thing: a photo, the camera, a file, a screenshot or the clipboard reach a bot's chat exactly as they reach Talk.
 * A build that cannot upload gets no key, as it never had one.
 *
 * `attachments` rides with the words (`$state.attach`), and the chat route reads the files the front door's way
 * before the bot sees them (routes/bots/botsBots.ts) — a bot's own chat never read a file before this.
 */
/** The draft of a bar that offers "/" commands (chatBar's `commands`): the words, as the "/" field keeps them. */
export const SAY_DRAFT = "sayDraft";

/** A build that draws the "/" field with a screen's own commands (MentionField + MentionCommands). */
export const canSlash = (ctx: BotsCtx): boolean => ctx.can.has(MENTION_FIELD_COMPONENT) && ctx.can.has(MENTION_COMMANDS_CAPABILITY);

export function chatBar(ctx: BotsCtx, slug: string, name: string, placeholder?: string, then?: ActionRef,
  o: { commands?: ReadonlyArray<{ name: string; line?: string }>; commandsTitle?: string } = {}): Node {
  // In Xobe's chat there is one box to type in, and it is the chat's.
  if (ctx.inChat) return col([]);
  const up = canUpload(ctx);
  // WHAT IS ON THE MESSAGE IS INSIDE THE BOX, on the phone (ask.ts boxFiles): a picture as itself with its cross, a file with its
  // name, one on its way with how far it is. A window that says BoxFiles has the same row; any other window keeps its chip above
  // the box: it draws no picture bound to state. The window's row scrolls sideways because it says BoxFiles (it has no ScrollX).
  const desk = isDesk(ctx);
  const inBox = up && (!desk || canBoxFiles(ctx));
  const scroll = desk || canScrollX(ctx);
  const sizes = inBox ? { sizes: INSERT_PATHS.sizes } : {};
  // A picture pasted into the box goes on the message like an inserted one (copy.ts), into the same row.
  const pasteAct = up && canPasteFiles(ctx) ? pasteAdd({ list: INSERT_PATHS.attach, shots: INSERT_PATHS.shots, ...sizes, max: INSERT_PATHS.most }) : undefined;
  const hint = placeholder ?? (isDesk(ctx) ? `Ask ${name}…  or hold Fn and speak` : `Ask ${name}…`);
  // "/" COMMANDS, where the build draws them: the field that knows "/", listing only this bot's commands (no bots, no people). Picking one puts
  // "/name " in the words, so what is sent is what they could have typed; the bot's own door reads it. Elsewhere the plain box, where typing
  // "/name" does the same.
  const slash = !!o.commands?.length && canSlash(ctx);
  const box = slash ? `${SAY_DRAFT}.text` : "say";
  // SPEAKING INTO THE BOX (the phone, a build that records): the mic at the box's right end while it is empty (media.ts micKeys).
  const mics = canRecord(ctx);
  let field: Node;
  if (slash) {
    const words = mentionField({
      life: `chat.${slug}`, placeholder: hint, draftPath: SAY_DRAFT, maxLength: 2000, pick: "bot", people: [], bots: [], thingsPath: "",
      commands: o.commands!.map((c) => ({ name: c.name, ...(c.line ? { line: c.line } : {}) })),
      ...keepDraft(ctx, `chat.${slug}`),
      words: { people: "People", bots: o.commandsTitle ?? "Commands", empty: "Nothing here yet" },
    }, sendToBot(slug, SAY_DRAFT, then, ctx, { attach: up, words: `$state.${SAY_DRAFT}.text`, back: `${SAY_DRAFT}.text`, ...(inBox ? { sizes: true } : {}) }));
    if (pasteAct) words.on = { ...(words.on ?? {}), onPasteFiles: pasteAct };
    // THE MIC, while the box is empty, where the field's own send comes once there are words (8 in from its right, at its foot).
    // With files on the message and no words, the box's own send stands there instead (ask.ts boxSend): a photo alone is a message.
    const foot = { alignSelf: "flex-end", paddingBottom: 8, paddingRight: 8 } as const;
    const noWords = { falsy: box };
    const mic = mics ? [when(inBox ? { all: [noWords, { not: FILES_ON }] } : noWords, col(micKeys(box), foot))] : [];
    // The window's field keeps its own arrow, faint, so there the box's send is laid over it (ask.ts boxSendKey).
    const filesSend = inBox
      ? [when({ all: [noWords, FILES_ON] }, boxSendKey(sendToBot(slug, SAY_DRAFT, then, ctx, { attach: true, words: `$state.${SAY_DRAFT}.text`, back: `${SAY_DRAFT}.text`, sizes: true }), desk))]
      : [];
    // The first picture lines up with the words (14 in); the window's "/" field pads its words less from its top, so its row
    // keeps a little room under it rather than reaching into the field's.
    // A window that still draws the old arrow on its own key: the airplane over it (ask.ts deskSendFace).
    const face = needsSendFace(ctx) ? deskSendFace({ any: [{ truthy: box }, { truthy: `${SAY_DRAFT}.bot` }] }, inBox ? FILES_ON : undefined) : [];
    field = inputBox([col([words], { flexGrow: 1, flexShrink: 1, minWidth: 0 }), ...mic, ...filesSend, ...face], {
      radius: 24, pad: 4, grow: true, ...(inBox ? { top: boxFiles({ scroll, left: 14, under: desk ? 0 : -6 }) } : {}),
    });
  } else {
    field = sendField("say", "say", hint, sendToBot(slug, "say", then, ctx, { attach: up, ...(inBox ? { sizes: true } : {}) }),
      {
        desk: isDesk(ctx), fly: canGlyphMotion(ctx), grow: insertKey(ctx, "say").length > 0, ...(pasteAct ? { onPasteFiles: pasteAct } : {}), ...keepDraft(ctx, `chat.${slug}`), ...(mics ? { empty: micKeys(box, { size: 40 }) } : {}),
        // The first picture 2 short of the words, as on the phone: the window's words are 22 in, the phone's 18.
        ...(inBox ? { files: { top: boxFiles({ scroll, left: desk ? 20 : 16, under: 6 }), on: FILES_ON } } : {}),
      });
  }
  const key = insertKey(ctx, box);
  // THE + OUTSIDE THE BOX STANDS LEVEL WITH THE WORDS. The row keeps it at the box's foot, so it stays by the last line as the words
  // grow and as the files come in on top; lifted by half of what the box is taller than the key (46) on one line, its middle is the
  // line's: the "/" box is 62 on the phone (52 of field, 4 and 4, the frame), the plain box 54 (a 44 field), the window's "/" box 50
  // (a 40 field). Where the box draws the files (the phone, a window with BoxFiles); any other window keeps the + as it was.
  const lift = slash ? (desk ? 2 : 8) : 4;
  const lifted = (k: Node[]): Node[] => (inBox ? [col(k, { paddingBottom: lift })] : k);
  return col([
    askMoment(ctx, { slug, color: ctx.live.bots.find((b) => b.slug === slug)?.color ?? lookOf(slug).color, kind: botKind(slug), busy: "sending", line: `${name} is on it…`, files: up }),
    // A window without BoxFiles: a file on its way keeps its chip above the row it belongs to, as it does on the ask bar. The phone
    // (and a window that says BoxFiles) draws it in the box.
    ...(up && !inBox ? [uploadChip(INSERT_PATHS.attach, { wide: true })] : []),
    // The mic's own ask, before the system's, and the notice when it was refused for good (media.ts micAsk).
    ...(mics ? micAsk(box, name) : []),
    key.length ? row([...lifted(key), field], { gap: 10, alignItems: "flex-end" }) : field,
    ...insertCard(ctx, box, inBox ? { sizes: true } : {}),
  ], { gap: 8 });
}

// ===================================================================== bots.bot and bots.chat
export interface BotPageData {
  bot?: BotView; memory?: Memory; linked?: Linked[]; turns?: Turn[];
  /** Counts for the Moves line, from GET /v1/bots/:slug; only the owner's own fitness bot with its switch on has one. */
  moves?: Moves;
}

/** While a chat message is on its way to the bot and its answer is coming (sendToBot's `sending`): the bot thinks. */
export const ANSWERING = { truthy: "sending" };

export function labelledIcon(name: Parameters<typeof icon>[0], onPress: ActionRef, label: string, size = 36): Node {
  return labelled(box([icon(name, { size: 16, color: C.meta })], { width: size, height: size, alignItems: "center", justifyContent: "center", flexShrink: 0 }, onPress), label);
}
