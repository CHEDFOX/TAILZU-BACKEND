/**
 * THE CINEMA BOT'S WATCH CHECK (src/cinema/watch, docs/watch-check.md): a short video of theirs, read for where a viewer's attention goes.
 *
 *   watchEntry(ctx, data)    the first card on the bot's page: Check a video, the last check's filmstrip and verdict, or the question
 *                            how a checked video did
 *   bots.cinema.watch        params: c (one check), new (the start screen)
 *     START     a caption (optional) and Pick a video; earlier checks below
 *     WORKING   the video's moments as a filmstrip as soon as it is read, the steps ticking off
 *     RESULT    the verdict in words (Slow start / Loses them at 12s / Strong) with the score small beside it (only when there is one),
 *               the attention curve over the filmstrip, the falls marked; what to change, each with its moment's picture; every moment
 *               in words on a tap; Check another video. A slim question on top when a check two days old has not said how it did.
 *
 * In the app's look: ink on paper, the pictures doing the talking. The curve is drawn as SVG paths over a fixed 0-100 scale (the dashed
 * line is a typical clip, 50), so two checks look alike when their videos hold alike; it is never stretched to fill its box.
 */
import type { ActionSpec, Node, ScreenResponse } from "../../../../../../shared/types/sdui.js";
import { botTopic } from "../../../../live/topics.js";
import type { WatchResult } from "../../../../cinema/watch/check.js";
import { verdictOf, type Stretch } from "../../../../cinema/watch/read.js";
import {
  type BotsCtx, page, row, col, text, box, card, meta, notice, primaryButton, button, sectionLabel, listCard, listRow, icon, labelled, back,
  when, call, seq, open, SCREENS, C,
} from "../../kit.js";
import { screen, type BotsScreen } from "../../registry.js";
import { canUpload, uploadChip, uploadPick } from "../../media.js";
import { toast } from "../firstRun/parts.js";
import { mailField } from "./mailCards.js";
import { isDesk, setState } from "./parts.js";

type Api = { api<T>(method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: unknown): Promise<T> };

export const WATCH = "/v1/cinema/watch";
const CINEMA_SLUG = "cinema";
/** A link of ours as a full address (the apps open full addresses). The same as cinemaScreens.ts abs, which imports this file. */
const abs = (path: string): string => (/^(https?:\/\/|data:)/.test(path) ? path : `${process.env.PUBLIC_ORIGIN || "https://api.x0bot.com"}${path}`);

/** A stretch as the routes send it: its picture a signed link (or "" when it has none). */
export type StretchView = Omit<Stretch, "thumb"> & { thumb?: string };
export interface WatchView {
  id: string;
  name: string;
  words: string;
  state: "working" | "done" | "failed";
  step: string;
  result: (Omit<WatchResult, "stretches"> & { stretches: StretchView[] }) | null;
  error: string;
  createdMs: number;
  doneMs: number;
  /** The filmstrip's pictures as soon as the video is read, as links. */
  thumbs?: string[];
  /** Its page asks how it did once posted (the app learns from the answers: cinema/watch/learn.ts). */
  asks?: boolean;
  outcome?: { views?: number; watched?: number; skipped?: boolean } | null;
}
export interface WatchData { ready: boolean; engagement: boolean; checks: WatchView[] }

export async function loadWatch(deps: Api): Promise<WatchData | undefined> {
  const raw = await deps.api<{ ready?: unknown; engagement?: unknown; checks?: unknown }>("GET", WATCH).catch(() => undefined);
  if (!raw || typeof raw !== "object") return undefined;
  return { ready: raw.ready === true, engagement: raw.engagement === true, checks: Array.isArray(raw.checks) ? (raw.checks as WatchView[]).slice(0, 20) : [] };
}

const STEPS: Record<string, string> = {
  reading: "Opening your video", watching: "Watching it, frame by frame", describing: "Seeing what each moment shows",
  attending: "Working out where the eye goes", advising: "Writing what to change",
};
const STEP_ORDER = ["reading", "watching", "describing", "attending", "advising"];
const sec = (t: number): string => `${Math.round(t)}s`;
const said = (message: string): ActionSpec => ({ kind: "toast", message, tone: "success" } as ActionSpec);
const refresh: ActionSpec = { kind: "refresh" };
const openCheck = (id: string): ActionSpec => open(SCREENS.cinemaWatch, { c: id });
const startNew: ActionSpec = open(SCREENS.cinemaWatch, { new: "1" });
const firstThumb = (c: WatchView): string => c.result?.stretches.find((s) => s.thumb)?.thumb || c.thumbs?.find(Boolean) || "";

/** One line for a check, in a list: its verdict, or where it stands. */
export function watchLine(c: WatchView): string {
  if (c.state === "working") return `${STEPS[c.step] ?? "Checking"}…`;
  if (c.state === "failed") return c.error || "That check didn't finish.";
  if (!c.result) return "Checked";
  const v = verdictOf(c.result.curve).word;
  return c.result.engagement ? `${v} · ${c.result.engagement.percentile}` : v;
}

// ===================================================================== pieces

/** A moment's picture, or a grey frame where there is none yet. */
function frame(url: string | undefined, w: number | "flex" | "fill", h: number, o: { label?: string } = {}): Node {
  const size = w === "flex" ? { flexGrow: 1, flexBasis: 0, minWidth: 0 } : w === "fill" ? { width: "100%" } : { width: w };
  return box([
    ...(url ? [{ type: "Image", props: { source: { url: abs(url) }, contentFit: "cover", radius: 0, accessibilityLabel: o.label ?? "" }, style: { width: "100%", height: "100%" } } as Node] : []),
  ], { ...size, height: h, borderRadius: 6, overflow: "hidden", backgroundColor: C.surface });
}

/** The filmstrip: every moment's picture in rows of up to six, the falls marked, the time under each row's first and last. */
function filmstrip(pics: Array<{ url?: string; start: number; end: number; falls?: boolean }>, desk: boolean): Node {
  const per = 6;
  const rows: Node[] = [];
  for (let i = 0; i < pics.length; i += per) {
    const part = pics.slice(i, i + per);
    while (part.length < per && pics.length > per) part.push({ start: -1, end: -1 });       // keep the last row's pictures the same size
    // A drop is a dot under its picture: a mark on the picture itself is lost on a dark one.
    const marks = pics.some((p) => p.falls);
    rows.push(row(part.map((p) => (p.start < 0 ? box([], { flexGrow: 1, flexBasis: 0 }) : col([
      frame(p.url, "fill", desk ? 92 : 72, { label: `${sec(p.start)}` }),
      ...(marks ? [row(p.falls ? [box([], { width: 7, height: 7, borderRadius: 3.5, backgroundColor: C.ink })] : [], { height: 7, justifyContent: "center" })] : []),
    ], { gap: 5, flexGrow: 1, flexBasis: 0, minWidth: 0 }))), { gap: 4 }));
  }
  return col(rows, { gap: 4 });
}

// ===================================================================== on the bot's page

export function watchEntry(ctx: BotsCtx, w: WatchData | undefined): Node | null {
  if (!w?.ready || !canUpload(ctx)) return null;
  const last = w.checks[0];
  const asking = w.checks.find((c) => c.asks);
  const pics = last?.result?.stretches.map((s) => s.thumb).filter((u): u is string => !!u).slice(0, 6) ?? [];
  return card([
    text("Check a video", { size: 17, weight: 600, lineHeight: 22 }),
    meta(asking ? `How did ${asking.name || "your video"} do? Tell me, and the next check gets closer.`
      : last ? `${last.name || "Your last video"}: ${watchLine(last)}`
        : "See where people stay and where they scroll away, moment by moment, and what to change.", { size: 13, lineHeight: 18, lines: 2 }),
    ...(pics.length >= 3 ? [box([row(pics.map((u) => frame(u, "flex", 54)), { gap: 3 })], {}, openCheck(last!.id))] : []),
    row([primaryButton(asking ? "Tell me" : last ? "Check another" : "Check a video", asking ? openCheck(asking.id) : startNew, { size: "md" }),
      ...(last && !asking ? [button("See the last one", openCheck(last.id), { kind: "secondary", size: "md" })] : [])], { gap: 8 }),
  ], { gap: 12 });
}

// ===================================================================== the curve

/** The attention curve over a fixed 0-100 scale: the area under it, the line, and a dashed line where a typical clip sits. */
export function curveDrawing(values: readonly number[], aspect = 2.6): Node {
  const W = 300, H = Math.round(W / aspect), top = 6, base = H - 2;
  const vals = values.length === 1 ? [values[0]!, values[0]!] : values.length ? [...values] : [0, 0];
  const y = (v: number) => base - (Math.max(0, Math.min(100, v)) / 100) * (base - top);
  // each value sits over the middle of its moment's picture
  const pts = vals.map((v, i) => [((i + 0.5) / vals.length) * W, y(v)] as const);
  const f = (n: number) => String(Math.round(n * 10) / 10);
  const line = pts.map((p, i) => `${i ? "L" : "M"}${f(p[0])} ${f(p[1])}`).join("");
  const svg = (d: string, props: Record<string, unknown>): Node => ({
    type: "SVG", props: { viewBox: `0 0 ${W} ${H}`, d, ...props }, style: { position: "absolute", left: 0, top: 0, right: 0, bottom: 0 },
  } as Node);
  return {
    type: "Stack", style: { width: "100%", aspectRatio: aspect },
    children: [
      svg(`${line}L${f(pts[pts.length - 1]![0])} ${H}L${f(pts[0]![0])} ${H}Z`, { fill: C.surface, stroke: "none", strokeWidth: 0 }),
      // Dashes drawn as short strokes: a path is all both apps draw the same, so the dash is in the path itself.
      svg(Array.from({ length: W / 8 }, (_, i) => `M${i * 8} ${f(y(50))}h4`).join(""), { fill: "none", stroke: C.dashed, strokeWidth: 1 }),
      svg(line, { fill: "none", stroke: C.ink, strokeWidth: 2 }),
    ],
  } as Node;
}

// ===================================================================== the three screens

function head(ctx: BotsCtx, title: string): Node {
  return isDesk(ctx)
    ? text(title, { size: 22, weight: 600, lineHeight: 28 })
    : row([
      labelled(box([icon("back", { size: 24 })], { width: 44, height: 44, marginLeft: -10, alignItems: "center", justifyContent: "center" }, back()), "Back"),
      text(title, { size: 19, weight: 600, lineHeight: 24 }),
    ], { gap: 6, alignItems: "center" });
}

function startScreen(ctx: BotsCtx, w: WatchData, desk: boolean): Node[] {
  const busy = w.checks.some((c) => c.state === "working");
  const start = call("POST", WATCH, { media: "$state.sent.file.id", words: "$state.cw_words" }, {
    ok: seq({ kind: "clearState", path: "sent" }, setState("cw_words", ""), said("Checking it now."), { kind: "navigate", screenId: SCREENS.cinemaWatch, params: {}, replace: true } as ActionSpec),
    fail: seq({ kind: "clearState", path: "sent" }, toast("$event")),
  });
  if (!canUpload(ctx)) return [notice("This version of the app can't send videos. Update it to check one.", { mark: "close" })];
  return [card([
    text("See where people stay, and where they scroll away.", { size: desk ? 20 : 18, weight: 600, lineHeight: desk ? 26 : 24 }),
    meta("Pick a video you made, up to 3 minutes. In about a minute: a verdict, its moments with the attention over them, and what to change.", { size: 13, lineHeight: 18, lines: 3 }),
    mailField("cw_words", "Its caption, if it has one (optional)", desk, { label: "the caption", multiline: true, minHeight: 56 }),
    uploadChip("cw_file", { wide: true }),
    row([primaryButton(busy ? "Checking one already…" : "Pick a video", busy ? toast("One check at a time: the last one is still going.") : uploadPick("video", "cw_file", start), { size: "md" })]),
    meta("It is read on our server and never posted anywhere.", { size: 12, lines: 2 }),
  ], { gap: 12, padding: desk ? 22 : 18 })];
}

function workingScreen(c: WatchView, desk: boolean): Node[] {
  const at = STEP_ORDER.indexOf(c.step);
  const pics = (c.thumbs ?? []).length ? (c.thumbs ?? []).map((u, i) => ({ url: u || undefined, start: i * 3, end: i * 3 + 3 })) : Array.from({ length: 6 }, (_, i) => ({ start: i * 3, end: i * 3 + 3 }));
  return [card([
    text(c.name || "Your video", { size: 16, weight: 600, lineHeight: 21, lines: 1 }),
    filmstrip(pics, desk),
    col(STEP_ORDER.map((s, i) => row([
      i < at ? icon("check", { size: 16 }) : box([box([], { width: 8, height: 8, borderRadius: 4, ...(i === at ? { backgroundColor: C.ink } : { borderWidth: 1.5, borderColor: C.dashed }) })], { width: 16, alignItems: "center" }),
      text(STEPS[s]!, { size: 14, lineHeight: 20, color: i <= at ? C.ink : C.meta }),
    ], { gap: 10, alignItems: "center" })), { gap: 8 }),
    meta("About a minute. You can leave; it carries on.", { size: 12, lines: 2 }),
  ], { gap: 14 })];
}

function resultScreen(c: WatchView, r: NonNullable<WatchView["result"]>, desk: boolean): Node[] {
  const out: Node[] = [];
  const v = verdictOf(r.curve);
  const fallsAt = new Set(r.curve.falls.map((f) => f.at));

  // THE VERDICT: a few words, big; the score small beside it, when there is one.
  out.push(card([
    meta(c.name || "Your video", { size: 12, lines: 1 }),
    row([
      text(v.word, { size: desk ? 30 : 26, weight: 600, lineHeight: desk ? 36 : 32, style: { flexShrink: 1 } }),
      ...(r.engagement ? [col([text(String(r.engagement.percentile), { size: 22, weight: 600, lineHeight: 26, align: "right" }), meta("of 100", { size: 11, align: "right" })], { gap: 0, marginLeft: "auto" })] : []),
    ], { gap: 12, alignItems: "flex-start" }),
    text(r.advice.summary || v.line, { size: 15, lineHeight: 21 }),
    ...(r.engagement ? [meta(`Likely to hold people better than ${r.engagement.percentile} in 100 videos.`, { size: 12, lines: 2 })] : []),
  ], { gap: 8, padding: desk ? 22 : 18 }));

  // THE CURVE OVER THE MOMENTS. With up to six moments the line sits over the pictures; with more, over the strip as a whole.
  const pics = r.stretches.map((s) => ({ url: s.thumb || undefined, start: s.start, end: s.end, falls: fallsAt.has(s.start) }));
  out.push(col([
    sectionLabel("Where attention goes"),
    card([
      curveDrawing(r.stretches.map((s) => s.attention), r.stretches.length <= 6 ? (desk ? 6 : 3.4) : (desk ? 4.5 : 2.8)),
      filmstrip(pics, desk),
      row([meta("0s", { size: 12 }), box([], { flexGrow: 1 }), meta(sec(r.duration), { size: 12 })], { gap: 6 }),
      meta(r.curve.falls.length ? "A dot under a moment: attention drops there. The dashed line is a typical clip." : "The dashed line is a typical clip.", { size: 12, lineHeight: 16, lines: 2 }),
    ], { gap: 8, padding: 14 }),
  ], { gap: 10 }));

  // WHAT TO CHANGE, each with the picture of its moment.
  if (r.advice.tips.length) {
    const pictureAt = (t: number | null) => (t === null ? undefined : (r.stretches.find((s) => t >= s.start && t < s.end) ?? r.stretches[r.stretches.length - 1])?.thumb || undefined);
    out.push(listCard(r.advice.tips.map((t, i) => listRow({
      label: t.tip, ...(t.at !== null ? { sub: `At ${sec(t.at)}` } : {}), strong: i === 0,
      ...(pictureAt(t.at) ? { left: frame(pictureAt(t.at), 44, 56) } : {}),
    })), { title: "What to change" }));
  }

  // EVERY MOMENT IN WORDS, on a tap.
  out.push(col([
    when({ falsy: "cw_all" }, row([button("See every moment", setState("cw_all", true), { kind: "secondary", size: "md" })])),
    when({ truthy: "cw_all" }, listCard(r.stretches.map((s) => listRow({
      label: s.shows || "—", sub: `${sec(s.start)}–${sec(s.end)} · attention ${s.attention}${fallsAt.has(s.start) ? " · drops here" : ""}`,
      ...(s.thumb ? { left: frame(s.thumb, 44, 56) } : {}),
    })), { title: "Every moment" })),
  ], { gap: 0 }));

  if (!r.sound.hasAudio) out.push(notice("This video has no sound. Most short videos that hold people have some.", { mark: "spark" }));
  out.push(row([primaryButton("Check another video", startNew, { size: "md" })]));
  out.push(meta("Attention is predicted from what each moment shows, by a model trained on brain scans of people watching short clips. A guide to your edits, not a promise of views.", { size: 12, lineHeight: 16, lines: 4 }));
  return out;
}

// ===================================================================== how it did, once posted

/** A few days after a check, slim, on top: how many views, and how much of it people watched. Each answer teaches the app's own model. */
function askOutcome(c: WatchView, desk: boolean): Node {
  const path = `${WATCH}/${c.id}/result`;
  const save = {
    kind: "condition", if: { truthy: "cw_watched" },
    then: call("POST", path, { views: "$state.cw_views", watched: "$state.cw_watched" }, {
      ok: seq(setState("cw_views", ""), setState("cw_watched", ""), setState("cw_ask", false), said("Thanks. That helps the next check be closer."), refresh),
      fail: toast("$event"),
    }),
    else: toast("Say how much of it people watched on average."),
  } as ActionSpec;
  const thumb = firstThumb(c);
  return card([
    row([
      ...(thumb ? [frame(thumb, 36, 46)] : []),
      col([
        text("How did it do?", { size: 15, weight: 600, lineHeight: 20, lines: 1 }),
        meta(`${c.name || "Your video"}: tell me, and the next check gets closer.`, { size: 12, lineHeight: 16, lines: 2 }),
      ], { gap: 1, flexShrink: 1, flexGrow: 1 }),
      when({ falsy: "cw_ask" }, button("Tell me", setState("cw_ask", true), { kind: "secondary", size: "md" })),
    ], { gap: 10, alignItems: "center" }),
    when({ truthy: "cw_ask" }, col([
      meta("From your Instagram or YouTube insights.", { size: 12, lines: 2 }),
      mailField("cw_views", "Views", desk, { label: "views", keyboard: "number" }),
      mailField("cw_watched", "Average % watched", desk, { label: "average watched", keyboard: "number", onSubmit: save }),
      row([primaryButton("Save", save, { size: "md" }), button("Not posted", call("POST", path, { skip: true }, { ok: seq(setState("cw_ask", false), refresh), fail: toast("$event") }), { kind: "secondary", size: "md" })], { gap: 8 }),
    ], { gap: 10 })),
  ], { gap: 10, padding: 14 });
}

// ===================================================================== the page

export function watchPage(ctx: BotsCtx, w: WatchData | undefined, id: string, fresh = false): ScreenResponse {
  const desk = isDesk(ctx);
  const body: Node[] = [head(ctx, "Check a video")];
  if (!w) {
    body.push(notice("Your checks couldn't be read just now. Pull to try again.", { mark: "close" }));
  } else if (!w.ready) {
    body.push(notice("Video checks aren't set up on this server yet.", { mark: "close" }));
  } else {
    const shown = fresh ? undefined : (id ? w.checks.find((c) => c.id === id) : undefined) ?? w.checks[0];
    const asking = w.checks.find((c) => c.asks);
    if (asking && !fresh) body.push(askOutcome(asking, desk));
    if (!shown) body.push(...startScreen(ctx, w, desk));
    else if (shown.state === "working") body.push(...workingScreen(shown, desk));
    else if (shown.state === "failed") body.push(notice(shown.error || "That check didn't finish. Try again.", { mark: "close" }), row([primaryButton("Check a video", startNew, { size: "md" })]));
    else if (shown.result) body.push(...resultScreen(shown, shown.result, desk));
    const others = w.checks.filter((c) => c.id !== shown?.id);
    if (others.length) {
      body.push(listCard(others.slice(0, 12).map((c) => {
        const t = firstThumb(c);
        return listRow({ label: c.name || "A video", sub: watchLine(c), strong: c.state === "working", chevron: true, onPress: openCheck(c.id), ...(t ? { left: frame(t, 36, 46) } : {}) });
      }), { title: "Earlier checks" }));
    }
  }
  return page(ctx, {
    back: desk, title: "Check a video", nav: CINEMA_SLUG, ...(desk ? { maxWidth: 720 } : {}),
    body, gap: 18, live: [botTopic(CINEMA_SLUG)], state: { cw_words: "", cw_views: "", cw_watched: "", cw_ask: false, cw_all: false },
  });
}

export const cinemaWatchScreens: BotsScreen[] = [
  screen<{ watch?: WatchData }>({
    id: SCREENS.cinemaWatch,
    load: async (_ctx, deps) => ({ watch: await loadWatch(deps) }),
    build: (ctx, d) => watchPage(ctx, d?.watch, /^[A-Za-z0-9-]{1,64}$/.test(String(ctx.params.c ?? "")) ? String(ctx.params.c) : "", String(ctx.params.new ?? "") === "1"),
  }),
];
