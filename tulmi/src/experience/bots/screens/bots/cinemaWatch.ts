/**
 * THE CINEMA BOT'S WATCH CHECK (src/cinema/watch, docs/watch-check.md): a short video of theirs, read for where a viewer's attention goes.
 *
 *   watchEntry(ctx, data)           on the bot's page: one card, Check a video, and how the last check came out
 *   bots.cinema.watch (params: c)   the check page: a caption (optional) and Pick a video; then the check itself, live while it runs:
 *                                   its steps; when done, the score (only while WATCH_ENGAGEMENT is on), the attention curve against a
 *                                   typical clip, the opening and the falls, what each stretch shows, and what to change. Earlier checks below.
 *
 * In the app's look: ink on paper. The curve is drawn as SVG paths over a fixed 0-100 scale (the dashed line is a typical clip, 50), so
 * two checks look alike when their videos hold alike; it is never stretched to fill its box.
 */
import type { ActionSpec, Node, ScreenResponse } from "../../../../../../shared/types/sdui.js";
import { botTopic } from "../../../../live/topics.js";
import type { WatchResult } from "../../../../cinema/watch/check.js";
import {
  type BotsCtx, page, row, col, text, box, card, meta, notice, primaryButton, button, sectionLabel, listCard, listRow, statusMark,
  call, seq, open, SCREENS, C,
} from "../../kit.js";
import { screen, type BotsScreen } from "../../registry.js";
import { canUpload, uploadChip, uploadPick } from "../../media.js";
import { toast } from "../firstRun/parts.js";
import { mailField } from "./mailCards.js";
import { isDesk, setState } from "./parts.js";

type Api = { api<T>(method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: unknown): Promise<T> };

export const WATCH = "/v1/cinema/watch";
const CINEMA_SLUG = "cinema";

export interface WatchView {
  id: string;
  name: string;
  words: string;
  state: "working" | "done" | "failed";
  step: string;
  result: WatchResult | null;
  error: string;
  createdMs: number;
  doneMs: number;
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
  reading: "Opening your video…", watching: "Watching it, frame by frame…", describing: "Seeing what each moment shows…",
  attending: "Working out where the eye goes…", advising: "Writing what to change…",
};
const STEP_ORDER = ["reading", "watching", "describing", "attending", "advising"];
const sec = (t: number): string => `${Math.round(t)}s`;
const said = (message: string): ActionSpec => ({ kind: "toast", message, tone: "success" } as ActionSpec);
const refresh: ActionSpec = { kind: "refresh" };
const openCheck = (id: string): ActionSpec => open(SCREENS.cinemaWatch, { c: id });

/** One line for a check, in a list. */
export function watchLine(c: WatchView): string {
  if (c.state === "working") return STEPS[c.step] ?? "Checking…";
  if (c.state === "failed") return c.error || "That check didn't finish.";
  const r = c.result;
  if (!r) return "Checked";
  return r.curve.weakOpening ? `Weak opening · ${r.curve.falls.length ? `falls at ${r.curve.falls.map((f) => sec(f.at)).join(", ")}` : "holds after"}`
    : r.curve.falls.length ? `Strong opening · falls at ${r.curve.falls.map((f) => sec(f.at)).join(", ")}` : "Strong opening · holds through";
}

// ===================================================================== on the bot's page

export function watchEntry(ctx: BotsCtx, w: WatchData | undefined): Node | null {
  if (!w?.ready || !canUpload(ctx)) return null;
  const last = w.checks[0];
  const asking = w.checks.find((c) => c.asks);
  return card([
    row([col([
      text("Check a video", { size: 16, weight: 600, lineHeight: 21 }),
      meta(asking ? `How did ${asking.name || "your video"} do? Tell me, and the next check gets closer.` : last ? `${last.name || "Your last video"}: ${watchLine(last)}` : "Where a viewer's attention rises and falls, second by second, and what to change.", { size: 13, lineHeight: 18, lines: 2 }),
    ], { gap: 2, flexShrink: 1 })], { gap: 10 }),
    row([primaryButton(asking ? "Tell me" : last ? "Check another" : "Check a video", open(SCREENS.cinemaWatch, {}), { size: "md" }),
      ...(last ? [button("See the last one", openCheck(last.id), { kind: "secondary", size: "md" })] : [])], { gap: 8 }),
  ], { gap: 12 });
}

// ===================================================================== the curve

/** The attention curve over a fixed 0-100 scale: the area under it, the line, and a dashed line where a typical clip sits. */
export function curveDrawing(values: readonly number[], aspect = 2.6): Node {
  const W = 300, H = Math.round(W / aspect), top = 6, base = H - 2;
  const vals = values.length === 1 ? [values[0]!, values[0]!] : values.length ? [...values] : [0, 0];
  const y = (v: number) => base - (Math.max(0, Math.min(100, v)) / 100) * (base - top);
  const pts = vals.map((v, i) => [(i / (vals.length - 1)) * W, y(v)] as const);
  const f = (n: number) => String(Math.round(n * 10) / 10);
  const line = pts.map((p, i) => `${i ? "L" : "M"}${f(p[0])} ${f(p[1])}`).join("");
  const svg = (d: string, props: Record<string, unknown>): Node => ({
    type: "SVG", props: { viewBox: `0 0 ${W} ${H}`, d, ...props }, style: { position: "absolute", left: 0, top: 0, right: 0, bottom: 0 },
  } as Node);
  return {
    type: "Stack", style: { width: "100%", aspectRatio: aspect },
    children: [
      svg(`${line}L${W} ${H}L0 ${H}Z`, { fill: C.surface, stroke: "none", strokeWidth: 0 }),
      // Dashes drawn as short strokes: a path is all both apps draw the same, so the dash is in the path itself.
      svg(Array.from({ length: W / 8 }, (_, i) => `M${i * 8} ${f(y(50))}h4`).join(""), { fill: "none", stroke: C.dashed, strokeWidth: 1 }),
      svg(line, { fill: "none", stroke: C.ink, strokeWidth: 2 }),
    ],
  } as Node;
}

// ===================================================================== one check

function working(c: WatchView): Node {
  const at = STEP_ORDER.indexOf(c.step);
  return card([
    text(c.name || "Your video", { size: 16, weight: 600, lineHeight: 21, lines: 1 }),
    col(STEP_ORDER.map((s, i) => row([
      statusMark(i < at ? "done" : i === at ? "working" : "waiting", { color: C.ink }),
      text(STEPS[s]!.replace("…", ""), { size: 14, lineHeight: 20, color: i <= at ? C.ink : C.meta }),
    ], { gap: 10, alignItems: "center" })), { gap: 8 }),
    meta("About a minute. You can leave this page; it carries on.", { size: 12, lines: 2 }),
  ], { gap: 12 });
}

function result(c: WatchView, r: WatchResult, desk: boolean): Node[] {
  const out: Node[] = [];
  const top: Node[] = [text(c.name || "Your video", { size: 16, weight: 600, lineHeight: 21, lines: 1 })];
  if (r.engagement) {
    top.push(row([
      text(String(r.engagement.percentile), { size: 40, weight: 600, lineHeight: 44 }),
      meta(`Likely to hold people better than ${r.engagement.percentile} in 100 short videos.`, { size: 13, lineHeight: 18, lines: 2, style: { flexShrink: 1 } }),
    ], { gap: 12, alignItems: "center" }));
  }
  top.push(text(r.advice.summary, { size: 15, lineHeight: 21 }));
  out.push(card(top, { gap: 10 }));

  out.push(col([
    sectionLabel("Attention, second by second"),
    card([
      curveDrawing(r.stretches.map((s) => s.attention), desk ? 3 : 2.4),
      row([meta("0s", { size: 12 }), box([], { flexGrow: 1 }), meta("The dashed line is a typical clip", { size: 12 }), box([], { flexGrow: 1 }), meta(sec(r.duration), { size: 12 })], { gap: 6 }),
      meta(r.curve.weakOpening
        ? `The first 3 seconds open at ${r.curve.opening}, under a typical clip. That's where people decide to stay.`
        : `The first 3 seconds open at ${r.curve.opening}: a strong start.`, { size: 13, lineHeight: 18, lines: 3 }),
    ], { gap: 8, padding: 14 }),
  ], { gap: 10 }));

  if (r.advice.tips.length) {
    out.push(listCard(r.advice.tips.map((t, i) => listRow({
      label: t.tip, ...(t.at !== null ? { sub: `At ${sec(t.at)}` } : {}), strong: i === 0,
    })), { title: "What to change" }));
  }

  out.push(listCard(r.stretches.map((s) => listRow({
    label: s.shows || "—", sub: `${sec(s.start)}–${sec(s.end)} · attention ${s.attention}${r.curve.falls.some((f) => f.at === s.start) ? " · falls here" : ""}`,
  })), { title: "Moment by moment" }));
  if (!r.sound.hasAudio) out.push(notice("This video has no sound. Most short videos that hold people have some.", { mark: "spark" }));
  out.push(meta("Attention is predicted from what each moment shows, by a model trained on brain scans of people watching short clips. It is a guide to your edits, not a promise of views.", { size: 12, lineHeight: 16, lines: 4 }));
  return out;
}

// ===================================================================== how it did, once posted

/** A few days after a check: how many views, and how much of it people watched. Each answer teaches the app's own engagement model. */
function askOutcome(c: WatchView, desk: boolean): Node {
  const path = `${WATCH}/${c.id}/result`;
  const save = {
    kind: "condition", if: { truthy: "cw_watched" },
    then: call("POST", path, { views: "$state.cw_views", watched: "$state.cw_watched" }, {
      ok: seq(setState("cw_views", ""), setState("cw_watched", ""), said("Thanks. That helps the next check be closer."), refresh),
      fail: toast("$event"),
    }),
    else: toast("Say how much of it people watched on average."),
  } as ActionSpec;
  return card([
    text(`How did ${c.name || "it"} do?`, { size: 16, weight: 600, lineHeight: 21, lines: 2 }),
    meta("If you posted it: its views, and the average % watched (in your Instagram or YouTube insights). It helps the next check be closer.", { size: 13, lineHeight: 18, lines: 3 }),
    mailField("cw_views", "Views", desk, { label: "views", keyboard: "number" }),
    mailField("cw_watched", "Average % watched", desk, { label: "average watched", keyboard: "number", onSubmit: save }),
    row([primaryButton("Save", save, { size: "md" }), button("Not posted", call("POST", path, { skip: true }, { ok: refresh, fail: toast("$event") }), { kind: "secondary", size: "md" })], { gap: 8 }),
  ], { gap: 10 });
}

// ===================================================================== the page

export function watchPage(ctx: BotsCtx, w: WatchData | undefined, id: string): ScreenResponse {
  const desk = isDesk(ctx);
  const body: Node[] = [];
  if (!w) {
    body.push(notice("Your checks couldn't be read just now. Pull to try again.", { mark: "close" }));
  } else if (!w.ready) {
    body.push(notice("Video checks aren't set up on this server yet.", { mark: "close" }));
  } else {
    const shown = (id ? w.checks.find((c) => c.id === id) : undefined) ?? w.checks[0];
    const busy = w.checks.some((c) => c.state === "working");
    const start = call("POST", WATCH, { media: "$state.sent.file.id", words: "$state.cw_words" }, {
      ok: seq({ kind: "clearState", path: "sent" }, setState("cw_words", ""), said("Checking it now. It shows here as it goes."), refresh),
      fail: seq({ kind: "clearState", path: "sent" }, toast("$event")),
    });
    if (canUpload(ctx)) {
      body.push(col([
        sectionLabel("A video"),
        mailField("cw_words", "Its title or caption, if it has one (optional)", desk, { label: "the caption", multiline: true, minHeight: 56 }),
        uploadChip("cw_file", { wide: true }),
        row([primaryButton(busy ? "Checking…" : "Pick a video", busy ? toast("One check at a time: the last one is still going.") : uploadPick("video", "cw_file", start), { size: "md" })]),
        meta("Up to 3 minutes. It is read on our server and never posted anywhere.", { size: 12, lines: 2 }),
      ], { gap: 10 }));
    } else {
      body.push(notice("This version of the app can't send videos. Update it to check one.", { mark: "close" }));
    }
    // Any check that asks, newest first, above the rest: one at a time.
    const asking = w.checks.find((c) => c.asks);
    if (asking) body.push(askOutcome(asking, desk));
    if (shown) {
      if (shown.state === "working") body.push(working(shown));
      else if (shown.state === "failed") body.push(notice(shown.error || "That check didn't finish. Try again.", { mark: "close" }));
      else if (shown.result) body.push(...result(shown, shown.result, desk));
    }
    const others = w.checks.filter((c) => c.id !== shown?.id);
    if (others.length) {
      body.push(listCard(others.slice(0, 12).map((c) => listRow({
        label: c.name || "A video", sub: watchLine(c), strong: c.state === "working", chevron: true, onPress: openCheck(c.id),
      })), { title: "Earlier checks" }));
    }
  }
  return page(ctx, {
    back: true, title: "Check a video", nav: CINEMA_SLUG, ...(desk ? { maxWidth: 720 } : {}),
    body, gap: 18, live: [botTopic(CINEMA_SLUG)], state: { cw_words: "", cw_views: "", cw_watched: "" },
  });
}

export const cinemaWatchScreens: BotsScreen[] = [
  screen<{ watch?: WatchData }>({
    id: SCREENS.cinemaWatch,
    load: async (_ctx, deps) => ({ watch: await loadWatch(deps) }),
    build: (ctx, d) => watchPage(ctx, d?.watch, /^[A-Za-z0-9-]{1,64}$/.test(String(ctx.params.c ?? "")) ? String(ctx.params.c) : ""),
  }),
];
