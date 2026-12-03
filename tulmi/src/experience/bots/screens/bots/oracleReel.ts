/**
 * ONE OF CHAMEN'S REELS (bots.oracle.reel, params: item): a reading of one thing, written for the person, page by page (docs/oracle.md
 * "Suggestions and reels"; the reel itself is oracle/reels.ts).
 *
 *   not written yet    what it is, whose chart it reads, and "Write it · ₹1": a reel is paid, so nothing is written until they say so
 *   written            the cover, then its pages one at a time. A tap on the page (or Next) goes on, Back goes back, bars at the top say
 *                      where they are. The last page offers to ask Chamen about it, through that one system (/vedic, /kabbalah, ...)
 *
 * SERVER-SIDE, ON EVERY BUILD. The pages are all sent at once and one is shown at a time by the screen's own state (`reel.at`, an eq
 * condition each page is drawn under): no new component, no round trip between pages.
 */
import type { Node } from "../../../../../../shared/types/sdui.js";
import {
  type BotsCtx, page, row, col, text, box, card, chip, meta, primaryButton, C, call, seq, back,
} from "../../kit.js";
import { setState, refresh, isDesk, askBot, toast } from "./parts.js";
import { ORACLE_SYSTEMS } from "../../../../oracle/systems.js";
import type { OracleSuggestion } from "../../../../oracle/worker.js";

export const REEL_AT = "reel.at";
const WRITING = "reel.writing";

export interface OracleReelData {
  item?: OracleSuggestion;
  reel?: { title: string; cover: string; pages: Array<{ heading: string; body: string }> } | null;
  freshUntil?: number | null;
  price?: number;
  whose?: string;
  down?: boolean;
  message?: string;
}

const rupees = (paise: number): string => `₹${Math.max(1, Math.ceil(paise / 100))}`;

/** "/vedic", "/kabbalah", "/tarot": the command that asks Chamen through the system an item belongs to, when there is one. */
export function commandFor(item: OracleSuggestion): string | null {
  const id = item.group === "draw" ? item.id.replace(/^draw\./, "") : item.group;
  return ORACLE_SYSTEMS.find((s) => s.id === id)?.name ?? null;
}

/** When the reel stops holding, in words: "for the next hour" or "until midnight". */
function holds(ctx: BotsCtx, until: number | null | undefined, now = Date.now()): string {
  if (!until) return "";
  const mins = Math.round((until - now) / 60_000);
  if (mins <= 70) return "Written for you · holds for the next hour";
  const local = new Date(until + ctx.tzOffsetMinutes * 60_000);
  return local.getUTCHours() === 0 && local.getUTCMinutes() === 0 ? "Written for you · holds until midnight" : "Written for you · holds for today";
}

function bars(n: number): Node {
  return row(Array.from({ length: n }, (_, i) => col([
    { ...box([], { height: 3, borderRadius: 2, backgroundColor: C.ink }), visibleIf: { gte: [REEL_AT, i] } },
    { ...box([], { height: 3, borderRadius: 2, backgroundColor: C.line }), visibleIf: { lt: [REEL_AT, i] } },
  ], { flexGrow: 1, flexBasis: 0 })), { gap: 4 });
}

function reelPages(ctx: BotsCtx, d: Required<Pick<OracleReelData, "item">> & OracleReelData): Node[] {
  const r = d.reel!;
  const item = d.item;
  const last = r.pages.length;                                         // the cover is 0, the pages 1..last
  const cmd = commandFor(item);
  const ask = askBot("oracle", cmd ? `/${cmd} tell me more about my ${item.label.toLowerCase()}` : `Tell me more about my ${item.label.toLowerCase()} in ${item.system}`);
  const go = (i: number) => setState(REEL_AT, i);
  const face = (i: number, kids: Node[]): Node => ({
    ...card(kids, { padding: 22, gap: 14, radius: 24, onPress: i < last ? go(i + 1) : undefined, style: { minHeight: isDesk(ctx) ? 380 : 420, justifyContent: "center" } }),
    visibleIf: { eq: [REEL_AT, i] },
  });
  const steps = (i: number): Node => ({
    ...row([
      ...(i > 0 ? [chip("Back", { onPress: go(i - 1) })] : []),
      box([], { flexGrow: 1 }),
      i < last ? chip(i === 0 ? "Read it" : "Next", { onPress: go(i + 1), selected: true }) : chip("Done", { onPress: back(), selected: true }),
    ], { gap: 8, alignItems: "center" }),
    visibleIf: { eq: [REEL_AT, i] },
  });
  const nodes: Node[] = [bars(last + 1)];
  nodes.push(face(0, [
    meta(item.system.toUpperCase(), { size: 11 }),
    text(r.title, { size: 26, weight: 700, lineHeight: 32 }),
    text(r.cover, { size: 16, color: C.meta, lineHeight: 23 }),
    meta(holds(ctx, d.freshUntil), { size: 12 }),
  ]), steps(0));
  r.pages.forEach((p, k) => {
    const i = k + 1;
    nodes.push(face(i, [
      meta(`${i} of ${last}`, { size: 11 }),
      text(p.heading, { size: 21, weight: 700, lineHeight: 27 }),
      text(p.body, { size: 17, lineHeight: 26 }),
      ...(i === last ? [chip(cmd ? `Ask Chamen with /${cmd}` : "Ask Chamen about this", { onPress: ask })] : []),
    ]), steps(i));
  });
  return nodes;
}

function unwritten(ctx: BotsCtx, d: Required<Pick<OracleReelData, "item">> & OracleReelData): Node[] {
  const item = d.item;
  const write = seq(
    setState(WRITING, true),
    call("POST", "/v1/oracle/reel", { item: item.id, tz: ctx.tzOffsetMinutes }, {
      ok: seq(setState(WRITING, false), setState(REEL_AT, 0), refresh),
      fail: seq(setState(WRITING, false), toast("Couldn't write it just now. Nothing was charged; try again.", true)),
    }),
  );
  const whose = d.whose && d.whose !== "you" ? `${d.whose}'s` : "your";
  return [card([
    meta(item.system.toUpperCase(), { size: 11 }),
    text(item.label, { size: 26, weight: 700, lineHeight: 32 }),
    text(item.line, { size: 16, color: C.meta, lineHeight: 23 }),
    text(`Written for ${d.whose && d.whose !== "you" ? d.whose : "you"} from ${whose} chart and what the sky is doing now, a few pages to read through. ${item.fresh === "hour" ? "It holds for an hour." : "It holds for today; tomorrow it reads afresh."}`,
      { size: 14, color: C.meta, lineHeight: 20 }),
    { ...primaryButton(`Write it · ${rupees(d.price ?? 100)}`, write), visibleIf: { falsy: WRITING } },
    { ...text("Writing your reading…", { size: 15, weight: 600 }), visibleIf: { truthy: WRITING } },
  ], { padding: 22, gap: 14, radius: 24, dashed: true, style: { minHeight: 320, justifyContent: "center" } })];
}

export function oracleReelPage(ctx: BotsCtx, d: OracleReelData | undefined) {
  const item = d?.item;
  const body: Node[] = !item || d?.down
    ? [card([text("This reading isn't here", { size: 18, weight: 600 }), text(d?.message ?? "It couldn't be opened just now. Try again in a moment.", { size: 14, color: C.meta })], { padding: 22, gap: 8 })]
    : d!.reel ? reelPages(ctx, { ...d!, item }) : unwritten(ctx, { ...d!, item });
  return page(ctx, {
    back: true, title: item?.label ?? "Chamen", nav: "oracle", ...(isDesk(ctx) ? { maxWidth: 620 } : {}),
    body,
    gap: 14,
    // Nested, as the paths read it: "reel.at" is reel → at.
    state: { reel: { at: 0, writing: false } },
  });
}

/** The chips under Chamen's answer: up to three things to open next, each with the system it is from. */
export function suggestionChips(items: OracleSuggestion[], open: (item: OracleSuggestion) => import("../../../../../../shared/types/sdui.js").ActionRef): Node[] {
  if (!items.length) return [];
  return [col([
    meta("Go deeper", { size: 12 }),
    row(items.slice(0, 3).map((i) => card([
      text(i.label, { size: 14, weight: 600, lines: 1 }),
      meta(i.system, { size: 11, lines: 1 }),
    ], { padding: 10, gap: 2, radius: 14, onPress: open(i), style: { maxWidth: 220 } })), { gap: 8, flexWrap: "wrap" }),
  ], { gap: 6 })];
}
