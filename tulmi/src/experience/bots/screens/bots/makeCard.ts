/**
 * SOMETHING BEING MADE OR CHANGED, ON ITS TURN IN THE TALK (src/cinema/make.ts, docs/talk-door.md section 3c).
 *
 *   working    one line saying what is being done; a video being filmed shows the director at work in its own frame
 *   there      the thing itself: a picture (a tap opens it to change), a video that plays where it is, a song with its play button
 *   missing    the one question worth asking first, as shapes to tap; typing or saying the answer does the same
 *
 * Only the newest turn of a thing carries buttons, Edit, Save and Reuse, and a longer video's one yes before it is filmed. An older turn shows the version it
 * made, so scrolling back is the history.
 */
import type { ActionRef, ActionSpec, Node } from "../../../../../../shared/types/sdui.js";
import { readRef, SHAPE_CHOICES } from "../../../../botsBots/makeAsk.js";
import type { MakeView } from "../../../../cinema/make.js";
import type { FilmMade } from "../../../../cinema/service.js";
import { editOn } from "../../../../cinema/switches.js";
import { video } from "../../../sdui2/build.js";
import { type BotsCtx, box, button, call, col, hasBlock, icon, labelled, meta, notice, picture, primaryButton, quietButton, row, text, C } from "../../kit.js";
import { openMedia } from "../media.js";
import { toast } from "../firstRun/parts.js";
import { abs, type EditView, editThis, mediaOf, openEdit, plain, saveIt, workingLine } from "./cinemaEdit.js";
import { frameBox, makingFrame, momentFor } from "./cinemaMaking.js";
import { statusLine } from "./cinemaScreens.js";
import { isDesk, refresh } from "./parts.js";
import { reuse } from "./reuse.js";

export type MakeShown = MakeView<EditView>;
/** How tall a picture or a video stands in the talk. */
const TALL = 320;

export function makeCard(ctx: BotsCtx, ref: string, view: MakeShown | undefined, o: { newest: boolean; color: string; say: (words: string) => ActionRef }): { nodes: Node[]; v2: boolean; replaces: boolean } {
  const r = readRef(ref);
  const none = { nodes: [], v2: false, replaces: false };
  if (!r) return none;
  if ("ask" in r) return { ...none, nodes: o.newest && r.ask === "shape" ? [shapes(o.say)] : [] };
  if (!view) return none;
  if (view.kind === "film") return filmCard(ctx, view.film, o);
  if (!("edit" in r)) return none;
  const e = view.edit;
  const there = e.versions.find((x) => x.n === r.n);
  // The newest turn shows the thing as it is now, changed on its own screen or not.
  const v = there && o.newest ? e.versions.find((x) => x.n === e.head) ?? there : there;
  if (!v) {
    // Still on its way, or it did not work: said once, on the turn that is the newest for it.
    if (!o.newest) return none;
    if (e.state === "working") return { nodes: [workingLine(e)], v2: false, replaces: true };
    if (e.error) return { nodes: [notice(e.error, { mark: "close" })], v2: false, replaces: true };
    return e.reply ? { nodes: [text(plain(e.reply), { size: 15, lineHeight: 21 })], v2: false, replaces: true } : none;
  }
  const see = mediaOf(ctx, e, v, isDesk(ctx), { most: TALL, onTap: openEdit(e.id) });
  const latest = o.newest;
  return {
    v2: see.v2, replaces: !latest || (e.state === "ready" && !!e.reply),
    nodes: [
      ...(latest && e.state === "ready" && e.reply ? [text(plain(e.reply), { size: 15, lineHeight: 21 })] : []),
      see.node,
      ...(latest && e.state === "ready" ? [under(openEdit(e.id), saveIt(e, v), reuse("edit", e.id))] : []),
    ],
  };
}

/** What there is to press under the newest one. */
export const under = (edit: ActionSpec | null, save: ActionSpec, again: Node[] = []): Node => row([
  ...(edit ? [button("Edit", edit, { kind: "secondary", size: "md" })] : []), quietButton("Save", save, { size: "md" }), ...again,
], { gap: 8, alignItems: "center" });

/** The shapes of a video, each drawn as itself. */
function shapes(say: (words: string) => ActionRef): Node {
  const S: Record<string, [number, number]> = { "9:16": [27, 48], "16:9": [58, 33], "1:1": [40, 40] };
  return row(SHAPE_CHOICES.map((c) => {
    const [w, h] = S[c.aspect]!;
    return labelled(col([
      box([box([], { width: w, height: h, borderRadius: 6, borderWidth: 2, borderColor: C.ink })], { height: 54, alignItems: "center", justifyContent: "center" }),
      text(c.label, { size: 14, weight: 600, lineHeight: 18 }),
      meta(c.hint, { size: 11, lines: 1 }),
    ], { gap: 4, alignItems: "center", flexGrow: 1, flexBasis: 0, paddingVertical: 14, borderRadius: 16, borderWidth: 1, borderColor: C.line, backgroundColor: C.paper }, say(c.label) as ActionSpec), c.label);
  }), { gap: 8, maxWidth: 380 });
}

/** A video filmed shot by shot, from the first second to the last. */
function filmCard(ctx: BotsCtx, m: FilmMade, o: { newest: boolean; color: string }): { nodes: Node[]; v2: boolean; replaces: boolean } {
  const { w, h } = frameBox(m.aspect, isDesk(ctx) ? 420 : 340, TALL);
  const post = (path: string): ActionSpec => call("POST", `/v1/cinema/films/${m.id}/${path}`, {}, { ok: refresh, fail: toast("Couldn't start just now. Try again.") });
  if (m.status === "done" && m.film) {
    const url = abs(m.film);
    const file = openMedia({ url, name: m.title.slice(0, 60) || "Video", mime: "video/mp4" });
    const still = m.poster ? labelled(box([picture(abs(m.poster), w, h, { radius: 18, fit: "cover", background: C.surface, label: plain(m.title) })], { width: w, height: h }, file), "Watch")
      : labelled(box([icon("video", { size: 34, color: "#ffffff" })], { width: w, height: h, borderRadius: 18, backgroundColor: "#0a0a0a", alignItems: "center", justifyContent: "center" }, file), "Watch");
    const plays = hasBlock(ctx, "media");
    return {
      v2: plays, replaces: true,
      nodes: [
        ...(o.newest ? [text("Here it is. Tell me what to change.", { size: 15, lineHeight: 21 })] : []),
        plays ? { ...video({ source: url, controls: true, contentFit: "contain", autoplay: false }, { style: { width: w, height: h, backgroundColor: "#0a0a0a", borderRadius: 18 } }), fallback: still } : still,
        ...(o.newest ? [under(editOn() ? editThis("film", m.id) : null, file, reuse("film", m.id))] : []),
      ],
    };
  }
  if (!o.newest) return { nodes: [meta(statusLine({ status: m.status, hold: m.hold, shots: m.shots, done: m.done }), { size: 13 })], v2: false, replaces: false };
  const waits = m.status === "board" || m.status === "script";
  return {
    v2: false, replaces: true,
    nodes: [
      makingFrame(ctx, { color: o.color, life: `film.${m.id}`, moment: momentFor(m), w, h }),
      text(waits ? "Here's the storyboard. Film it?" : statusLine({ status: m.status, hold: m.hold, shots: m.shots, done: m.done }), { size: 15, weight: 500, lineHeight: 20 }),
      ...(waits ? [row([
        primaryButton("Film it", m.status === "script" ? post("approve-script") : post("approve-board"), { size: "md" }),
        ...(m.animatic ? [quietButton("Watch it", openMedia({ url: abs(m.animatic), name: "Storyboard", mime: "video/mp4" }), { size: "md" })] : []),
      ], { gap: 8 })] : []),
    ],
  };
}
