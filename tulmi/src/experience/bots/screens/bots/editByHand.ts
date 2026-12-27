/**
 * AN EDIT, BY HAND (docs/edit.md "By hand"): the picture, the video or the song in a page to touch (cinema/edit/hands/page.ts), for the
 * builds that run one (LiveView). Everything the page says comes back here as `live`, and is a call of the person's own:
 *
 *   told(ctx, d, e)     what the page is given: the version on show, its edits, what is known of its shots, its parts and its words
 *   handsOn(ctx, d, e)  the page, and what each of its messages does
 *
 * The box under it stays the app's own. What is marked in the page is kept at `ce_pick`, and goes with whatever is typed there.
 */
import { LIVE_VIEW_INLINE_CAPABILITY, type ActionSpec, type Node } from "../../../../../../shared/types/sdui.js";
import { handsPage, LIVE_MAX, type Told } from "../../../../cinema/edit/hands/page.js";
import { type BotsCtx, C, back, call, canLive, liveView, seq } from "../../kit.js";
import { toast } from "../firstRun/parts.js";
import { type EditView, EDITS, abs, plain } from "./editView.js";
import { isDesk, refresh, setState } from "./parts.js";

export const canTouch = (ctx: BotsCtx, e: EditView): boolean => canLive(ctx) && e.versions.length > 0 && (process.env.PUBLIC_ORIGIN || "https://").startsWith("https://");

const cut = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

export function told(ctx: BotsCtx, studio: boolean, e: EditView, at = Date.now()): Told | null {
  const v = e.versions.find((x) => x.n === e.head) ?? e.versions.at(-1);
  if (!v) return null;
  const first = e.versions[0]!, see = e.see;
  const next = e.versions.filter((x) => x.parent === v.n && x.n !== v.n).at(-1);
  const t: Told = {
    at, id: e.id, kind: e.kind, name: cut(e.name, 60), v: v.n, url: abs(v.url), first: v.n === first.n ? "" : abs(first.url), w: v.width, h: v.height, s: v.seconds,
    busy: e.state === "working", doing: cut(e.doing, 60), reply: cut(e.reply, 220), error: cut(e.error, 220),
    undo: v.parent, redo: next?.n ?? 0,
    layers: (e.layers ?? []).slice(-40).map((l) => ({ ...l, what: cut(l.what, 60) })),
    takes: v.take ? e.versions.filter((x) => x.take === v.take).map((x) => x.n) : [],
    studio, inline: isDesk(ctx) || ctx.platform === "android" || ctx.can.has(LIVE_VIEW_INLINE_CAPABILITY), wide: isDesk(ctx),
    see: see ? { peaks: see.peaks, parts: see.parts.map((p) => [cut(p.name, 14), p.from, p.to]), cuts: see.cuts, strip: see.strip ? { ...see.strip, url: abs(see.strip.url) } : null } : null,
    found: e.found ?? null,
  };
  // The apps hand over 8 KB at most: a picture full of writing keeps its first words, never nothing at all.
  while (JSON.stringify(t).length > LIVE_MAX - 200 && ((t.found?.length ?? 0) > 1 || t.layers.length > 1)) {
    if ((t.found?.length ?? 0) > 1) t.found = t.found!.slice(0, -5); else t.layers = t.layers.map((l) => ({ ...l, what: cut(l.what, 12) })).slice(-20);
  }
  return t;
}

export function handsOn(ctx: BotsCtx, studio: boolean, e: EditView): Node {
  const at = `${EDITS}/${e.id}`;
  // What was marked was for this one edit.
  const done = { kind: "clearState", path: "ce_pick" } as ActionSpec;
  const failed = seq(toast("$event"), done, refresh);
  const go = (path: string, body: Record<string, unknown>, more?: ActionSpec): ActionSpec => call("POST", `${at}${path}`, body, { ok: seq(more, done, refresh), fail: failed });
  const does: Record<string, ActionSpec> = {
    do: go("/change", { ops: "$state.live.ops", takes: "$state.live.takes" }),
    // The one edit that uses a file of theirs: the one added at the box.
    put: go("/change", { ops: "$state.live.ops", files: "$state.ce_files" }, seq({ kind: "clearState", path: "ce_files" }, { kind: "clearState", path: "sent" }) as ActionSpec),
    say: go("/change", { words: "$state.live.words", pick: "$state.live.pick", takes: "$state.live.takes" }),
    use: go("/use", { n: "$state.live.n" }),
    layers: go("/layers", { on: "$state.live.on" }),
    words: go("/words", {}),
    pick: setState("ce_pick", "$state.live.pick"),
    drop: call("DELETE", at, undefined, { ok: back(), fail: failed }),
  };
  const onResult = Object.entries(does).reduceRight<ActionSpec | undefined>((other, [t, then]) => ({ kind: "condition", if: { eq: ["live.t", t] }, then, ...(other ? { else: other } : {}) }) as ActionSpec, undefined);
  const origin = abs("");
  return liveView({
    html: handsPage(origin), origin, title: plain(e.name), messagePath: "live", waitForReady: true, loadingText: "Opening it…", errorText: "Couldn't open it here.",
    send: (told(ctx, studio, e) ?? {}) as unknown as Record<string, unknown>,
  }, { ...(onResult ? { onResult } : {}), style: { width: "100%", flexGrow: 1, flexShrink: 1, minHeight: 0, ...(isDesk(ctx) ? { height: "100%" } : { flex: 1 }), backgroundColor: C.paper } });
}
