/**
 * ONE OF CHAMEN'S REELS (bots.oracle.reel, params: item): a reading of one thing, written for the person, page by page (docs/oracle.md
 * "Suggestions and reels"; the reel itself is oracle/reels.ts).
 *
 *   not written yet    what it is, whose chart it reads, and "Write my reading": a reel is written by the model, so nothing is written
 *                      until they say so. No price on it: what it costs comes out of Chamen's day budget, as its chat does, and the chat
 *                      shows no price either
 *   written            the cover, then its pages
 *
 * THE PHONE: A VERTICAL REEL, LIKE PLUTTO'S. Full screen and dark; each page is one screen tall; a drag up or down follows the finger and
 * a flick or a drag past half a screen moves exactly one page, on a spring; the neighbours shrink and fade as they go (Plutto's 0.92 and
 * 0.4); dots down the right say where they are, and every page they land on ticks. It is the gesture block (each page the same drag on y,
 * settling only on itself or a neighbour) and the motion block (the pages, their dip and the dots driven by the drag's progress), so
 * nothing new on the device: only a phone with both,
 * and that said how tall its window is (ctx.viewport), gets it. The drag runs from 0 (the cover) down to -(pages) screens; its progress
 * runs 1 at the cover to 0 at the last page, which is the number every driven key reads (a driven key cannot be below 0).
 *
 * EVERYTHING ELSE (the window, an older phone): the pages one at a time, a tap or Next to go on, bars at the top (`reel.at`, an eq
 * condition each page is drawn under).
 *
 * The last page offers to ask Chamen about it, through that one system (/vedic, /kabbalah, ...).
 */
import type { ActionRef, Node } from "../../../../../../shared/types/sdui.js";
import {
  type BotsCtx, page, row, col, text, box, card, chip, meta, primaryButton, C, call, seq, back, icon, labelled, grow, divider, sectionLabel,
  hasBlock,
} from "../../kit.js";
import { setState, refresh, isDesk, askBot, toast } from "./parts.js";
import { vocab2 } from "../../../sdui2/build.js";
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

/** POST the reel, then draw it. Nothing is charged when it fails. */
function writeAction(ctx: BotsCtx, item: OracleSuggestion): ActionRef {
  return seq(
    setState(WRITING, true),
    call("POST", "/v1/oracle/reel", { item: item.id, tz: ctx.tzOffsetMinutes }, {
      ok: seq(setState(WRITING, false), setState(REEL_AT, 0), refresh),
      fail: seq(setState(WRITING, false), toast("Couldn't write it just now. Nothing was spent; try again.", true)),
    }),
  );
}

/** "Written for you from your chart …" / "… for Mom from Mom's chart …", and how long it holds. */
function forWhom(d: OracleReelData, item: OracleSuggestion): string {
  const other = d.whose && d.whose !== "you" ? d.whose : null;
  return `Written for ${other ?? "you"} from ${other ? `${other}'s` : "your"} chart and what the sky is doing now. ${item.fresh === "hour" ? "It holds for an hour." : "It holds for today; tomorrow it reads afresh."}`;
}

function unwritten(ctx: BotsCtx, d: Required<Pick<OracleReelData, "item">> & OracleReelData): Node[] {
  const item = d.item;
  return [card([
    meta(item.system.toUpperCase(), { size: 11 }),
    text(item.label, { size: 26, weight: 700, lineHeight: 32 }),
    text(item.line, { size: 16, color: C.meta, lineHeight: 23 }),
    text(forWhom(d, item), { size: 14, color: C.meta, lineHeight: 20 }),
    { ...primaryButton("Write my reading", writeAction(ctx, item)), visibleIf: { falsy: WRITING } },
    { ...text("Writing your reading…", { size: 15, weight: 600 }), visibleIf: { truthy: WRITING } },
  ], { padding: 22, gap: 14, radius: 24, dashed: true, style: { minHeight: 320, justifyContent: "center" } })];
}

// ===================================================================== the phone's reel (vertical, like Plutto's)

/** The reel's ground and its words: dark, as Plutto's reels are (its "ink" tone). */
const R = { ground: "#0b0b0c", ink: "#f5f2ea", body: "#f5f2ead6", dim: "#f5f2ea8c", line: "#f5f2ea33" } as const;
/** Plutto's feel: a neighbouring page at 0.92 of its size and 0.4 of its light; a flick carries about a quarter second. */
export const REEL_FEEL = { dipScale: 0.92, dipFade: 0.4, projectMs: 500, springK: 260, springDamp: 0.92 } as const;
/** At most this many pages get a drag each (the device takes 12 live gestures on a screen); a longer reel gets the one-at-a-time view. */
const MAX_REEL_FACES = 12;
/** The drag's own name: its values are `ui.reel.y` and `ui.reel.progress`. */
const INTO = "reel";
const BY = `ui.${INTO}.progress`;

/** A phone that gets the vertical reel: it has the gesture and the motion blocks, and said how tall it is. */
export const canReel = (ctx: BotsCtx, pages = 0): boolean => pages + 1 <= MAX_REEL_FACES &&
  !ctx.inChat && !isDesk(ctx) && !!ctx.viewport && ctx.viewport.height >= 480 && hasBlock(ctx, "gesture") && hasBlock(ctx, "motion");

/** Keys for a value that peaks at `at` (1 there, `low` one step either side), inside 0..1, in order. */
function peak(at: number, step: number, low: number, near = step): Array<[number, number]> {
  const k: Array<[number, number]> = [];
  if (at - near > 0) k.push([Math.max(0, at - near), low]);
  k.push([at, 1]);
  if (at + near < 1) k.push([Math.min(1, at + near), low]);
  return k;
}

/** The full-screen frame round a reel: its ground, the close button over the top, whatever is drawn in it. */
function reelFrame(children: Node[], o: { title?: string; dots?: Node | null } = {}): Node {
  const close = labelled(box([icon("close", { size: 22, color: R.ink })], { width: 44, height: 44, alignItems: "center", justifyContent: "center" }, back()), "Close");
  const top: Node = {
    type: "SafeArea",
    props: { edges: ["top"], barStyle: "light-content" },
    style: { position: "absolute", top: 0, left: 0, right: 0, flexGrow: 0, paddingHorizontal: 12, paddingTop: 4 },
    children: [row([close, grow(), ...(o.title ? [text(o.title.toUpperCase(), { size: 11, weight: 600, tracking: 1.2, color: R.dim, lineHeight: 15, lines: 1, style: { flexShrink: 1, marginRight: 12 } })] : [])], { alignItems: "center", gap: 8 })],
  };
  return box([...children, ...(o.dots ? [o.dots] : []), top], { flex: 1, backgroundColor: R.ground, overflow: "hidden" });
}

/** One page of the reel, a screen tall, its words at the foot (Plutto's "stack" composition). */
function reelFace(h: number, kids: Node[], o: { center?: boolean } = {}): Node {
  return box(kids, {
    height: h, paddingHorizontal: 28, paddingTop: 112, paddingBottom: 96, gap: 16,
    justifyContent: o.center ? "center" : "flex-end",
  });
}

function reelScroller(ctx: BotsCtx, d: Required<Pick<OracleReelData, "item">> & OracleReelData): Node {
  const r = d.reel!;
  const item = d.item;
  const h = ctx.viewport!.height;
  const last = r.pages.length;                                          // the cover is 0, the pages 1..last
  const step = 1 / last;
  const at = (i: number) => 1 - i * step;                               // the drag's progress while page i is in view
  const cmd = commandFor(item);
  const ask = askBot("oracle", cmd ? `/${cmd} tell me more about my ${item.label.toLowerCase()}` : `Tell me more about my ${item.label.toLowerCase()} in ${item.system}`);
  const dip = (i: number, n: Node): Node => ({
    ...n,
    motion: { drive: {
      scale: { by: BY, k: peak(at(i), step, REEL_FEEL.dipScale) },
      opacity: { by: BY, k: peak(at(i), step, REEL_FEEL.dipFade) },
    } },
  } as Node);
  const pill = (label: string, onPress: ActionRef, solid: boolean): Node => row([
    text(label, { size: 15, weight: 600, color: solid ? R.ground : R.ink, lineHeight: 19 }),
  ], { height: 48, borderRadius: 24, paddingHorizontal: 22, justifyContent: "center", alignSelf: "flex-start", backgroundColor: solid ? R.ink : "transparent", ...(solid ? {} : { borderWidth: 1, borderColor: R.line }) }, onPress);

  // The system is named once, over the top of every page (reelFrame), so not again here.
  const cover = reelFace(h, [
    text(r.title, { size: 36, weight: 700, tracking: -0.8, color: R.ink, lineHeight: 42 }),
    text(r.cover, { size: 18, color: R.body, lineHeight: 26 }),
    ...(holds(ctx, d.freshUntil) ? [text(holds(ctx, d.freshUntil), { size: 13, color: R.dim, lineHeight: 18 })] : []),
    // "Swipe up", breathing up and down: a loop, which the device drops under Reduce Motion.
    { ...row([box([icon("down", { size: 16, color: R.dim })], { transform: [{ rotate: "180deg" }] }), text("Swipe up to read", { size: 13, color: R.dim, lineHeight: 18 })], { gap: 6, alignItems: "center", marginTop: 18 }),
      motion: { loop: { translateY: { k: [[0, 0], [0.7, -5], [1.4, 0]], loop: true } } } } as Node,
  ]);
  const pages = r.pages.map((p, k) => {
    const i = k + 1;
    return reelFace(h, [
      text(`${i} / ${last}`, { size: 12, weight: 600, tracking: 1.2, color: R.dim, lineHeight: 16 }),
      text(p.heading, { size: 28, weight: 700, tracking: -0.5, color: R.ink, lineHeight: 34 }),
      text(p.body, { size: 19, color: R.body, lineHeight: 29 }),
      ...(i === last ? [row([pill(cmd ? `Ask Chamen with /${cmd}` : "Ask Chamen about this", ask, true), pill("Done", back(), false)], { gap: 10, flexWrap: "wrap", marginTop: 10 })] : []),
    ]);
  });
  const faces = [cover, ...pages];
  // ONE PAGE PER FLICK, as Plutto's paging is. Every page carries the same drag on the same value (`ui.reel`, the whole run, so its
  // progress means the same thing whichever page is held), but may only settle on itself or the page either side of it. A drag starts
  // from wherever the value is, so the page under the finger is the one in view, and however hard it is flicked it lands one page on.
  const at0 = (i: number) => (i ? -i * h : 0);
  const drag = (i: number) => ({
    kind: "drag", into: INTO, axis: "y", min: -last * h, max: 0,
    snap: [i - 1, i, i + 1].filter((j) => j >= 0 && j <= last).map(at0), rubber: false,
    projectMs: REEL_FEEL.projectMs, springK: REEL_FEEL.springK, springDamp: REEL_FEEL.springDamp,
    do: { kind: "haptic", style: "selection" },
  });
  // The column of pages, moved by the drag: progress 1 is the cover in view (0), progress 0 the last page (-last screens).
  const track: Node = {
    ...col(faces.map((f, i) => ({ ...dip(i, f), gestures: [drag(i)] } as Node)), { gap: 0 }),
    motion: { drive: { translateY: { by: BY, k: [[0, -last * h], [1, 0]] } } },
  } as Node;
  const pager: Node = box([track], { height: h, overflow: "hidden" });
  // The dots down the right: the one in view lit, its neighbours fading in and out as the page goes.
  const dots: Node = {
    ...col(faces.map((_, i) => ({
      ...box([], { width: 5, height: 5, borderRadius: 3, backgroundColor: R.ink }),
      motion: { drive: { opacity: { by: BY, k: peak(at(i), step, 0.28, step / 2) }, scale: { by: BY, k: peak(at(i), step, 0.8, step / 2) } } },
    } as Node)), { gap: 7 }),
    style: { position: "absolute", right: 12, top: 0, bottom: 0, justifyContent: "center" },
  } as Node;
  return reelFrame([pager], { title: item.system, dots });
}

/** Not written yet, on the phone that has the reel: the same dark frame, what it is, and the one button. */
function unwrittenReel(ctx: BotsCtx, d: Required<Pick<OracleReelData, "item">> & OracleReelData): Node {
  const item = d.item;
  return reelFrame([reelFace(ctx.viewport!.height, [
    text(item.label, { size: 36, weight: 700, tracking: -0.8, color: R.ink, lineHeight: 42 }),
    text(item.line, { size: 18, color: R.body, lineHeight: 26 }),
    text(forWhom(d, item), { size: 14, color: R.dim, lineHeight: 20 }),
    { ...row([text("Write my reading", { size: 16, weight: 600, color: R.ground, lineHeight: 20 })],
      { height: 54, borderRadius: 27, paddingHorizontal: 28, justifyContent: "center", alignSelf: "flex-start", backgroundColor: R.ink, marginTop: 8 }, writeAction(ctx, item)),
      visibleIf: { falsy: WRITING } } as Node,
    { ...text("Writing your reading…", { size: 16, weight: 600, color: R.ink, lineHeight: 20, style: { marginTop: 8 } }),
      motion: { loop: { opacity: { k: [[0, 1], [0.8, 0.45], [1.6, 1]], loop: true } } }, visibleIf: { truthy: WRITING } } as Node,
  ])], { title: item.system });
}

export function oracleReelPage(ctx: BotsCtx, d: OracleReelData | undefined) {
  const item = d?.item;
  const state = { reel: { at: 0, writing: false } };                   // nested, as the paths read it: "reel.at" is reel → at
  if (item && !d?.down && canReel(ctx, d?.reel?.pages.length ?? 0)) {
    const base = page(ctx, { title: item.label, nav: "oracle", body: [], state });
    return vocab2({ ...base, root: d!.reel ? reelScroller(ctx, { ...d!, item }) : unwrittenReel(ctx, { ...d!, item }) });
  }
  const body: Node[] = !item || d?.down
    ? [card([text("This reading isn't here", { size: 18, weight: 600 }), text(d?.message ?? "It couldn't be opened just now. Try again in a moment.", { size: 14, color: C.meta })], { padding: 22, gap: 8 })]
    : d!.reel ? reelPages(ctx, { ...d!, item }) : unwritten(ctx, { ...d!, item });
  return page(ctx, {
    back: true, title: item?.label ?? "Chamen", nav: "oracle", ...(isDesk(ctx) ? { maxWidth: 620 } : {}),
    body,
    gap: 14,
    state,
  });
}

/**
 * "Go deeper", under Chamen's answer: up to three things to open next, as one quiet list. Each row is its name, then what it reads in a
 * line of grey (after its system, when they are not all from one: then the system is named once, over the list), and a chevron;
 * hairlines between. Nothing wraps or gets cut off, whatever the names are.
 */
export function suggestionChips(items: OracleSuggestion[], open: (item: OracleSuggestion) => ActionRef): Node[] {
  if (!items.length) return [];
  const shown = items.slice(0, 3);
  // All from one system (the usual, after /vedic or a question read through one): it is named once, over the list.
  const one = shown.every((i) => i.system === shown[0]!.system) ? shown[0]!.system : null;
  const rows = shown.flatMap((i, k) => [
    ...(k ? [divider({ inset: 16 })] : []),
    labelled(row([
      col([
        text(i.label, { size: 15, weight: 600, lineHeight: 20, lines: 1 }),
        text(one ? i.line : `${i.system} · ${i.line}`, { size: 13, color: C.meta, lineHeight: 18, lines: 1 }),
      ], { gap: 2, flexGrow: 1, flexShrink: 1 }),
      icon("chevron", { size: 16, color: C.idle }),
    ], { paddingVertical: 13, paddingHorizontal: 16, gap: 12, alignItems: "center" }, open(i)), `${i.label}, ${i.system}`),
  ]);
  return [col([
    sectionLabel(one ? `Go deeper · ${one}` : "Go deeper"),
    col(rows, { borderWidth: 1, borderColor: C.line, borderRadius: 18, backgroundColor: C.paper, overflow: "hidden" }),
  ], { gap: 8 })];
}
