/**
 * SOMETHING BEING MADE OR CHANGED, ON ITS TURN IN THE TALK (src/cinema/make.ts, docs/talk-door.md section 3c).
 *
 *   working    one line saying what is being done; a video being filmed shows the director at work in its own frame
 *   there      the thing itself: a picture (a tap opens it to change), a video that plays where it is, a song with its play button
 *   3D         its picture drawn in the frame, then one yes to build it, then the thing itself from every side with its files, all on one turn
 *   missing    the one question worth asking first, as shapes to tap; typing or saying the answer does the same
 *
 * Only the newest turn of a thing carries buttons, Edit, Save and Reuse, and a longer video's one yes before it is filmed. An older turn shows the version it
 * made, so scrolling back is the history.
 */
import type { ActionRef, ActionSpec, Node } from "../../../../../../shared/types/sdui.js";
import { readRef, SHAPE_CHOICES } from "../../../../botsBots/makeAsk.js";
import type { MakeCard } from "../../../../bots/cards.js";
import type { IdeaView, MakeView } from "../../../../cinema/make.js";
import type { Aspect } from "../../../../cinema/types.js";
import type { FilmMade } from "../../../../cinema/service.js";
import { editOn } from "../../../../cinema/switches.js";
import { video } from "../../../sdui2/build.js";
import { verbatim } from "../../../verbatim.js";
import { GO, press, pressed, workingLine as onIt } from "../../inChat.js";
import { type BotsCtx, box, button, call, card, col, hasBlock, icon, labelled, meta, notice, picture, primaryButton, quietButton, row, text, C } from "../../kit.js";
import { openMedia } from "../media.js";
import { toast } from "../firstRun/parts.js";
import { abs, type EditView, editThis, mediaOf, openEdit, plain, saveIt, workingLine } from "./cinemaEdit.js";
import { cleanScene, sceneLine, type SceneView } from "./cinema3dData.js";
import { frameBox, makingFrame, momentFor } from "./cinemaMaking.js";
import { mailField } from "./mailCards.js";
import { statusLine } from "./cinemaScreens.js";
import { isDesk, refresh, setState } from "./parts.js";
import { reuse } from "./reuse.js";

/** What the thread is given to draw: an edit and a creation as the apps read them (routes/bots/botsTalk.ts). */
export type MakeShown = MakeView<EditView, unknown>;
/** How tall a picture or a video stands in the talk. */
const TALL = 320;

export function makeCard(ctx: BotsCtx, ref: string, view: MakeShown | undefined, o: { newest: boolean; color: string; say: (words: string) => ActionRef; /** The card it was begun from, and where it is pressed. */ from?: MakeCard; at?: At }): { nodes: Node[]; v2: boolean; replaces: boolean } {
  const r = readRef(ref);
  const none = { nodes: [], v2: false, replaces: false };
  if (!r) return none;
  if ("ask" in r) return { ...none, nodes: o.newest && r.ask === "shape" ? [shapes(o.say)] : [] };
  if (!view) return none;
  if (view.kind === "film") return filmCard(ctx, view.film, o);
  if (view.kind === "idea") return { ...none, nodes: ideaCard(ctx, view.idea, o) };
  if (view.kind === "scene") { const s = cleanScene(view.scene); return { ...none, nodes: s ? sceneCard(ctx, s, o) : [] }; }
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

// ===================================================================== begun from its card, on that card's turn (POST /v1/botsapp/talk/make)

/** The turn a thing is on, and the mark of the page it is pressed on (inChat.ts press). */
export interface At { turn: string; mark: string }
const keyOf = (at: At): string => `make:${at.turn}`;
const doing = (at: At, what: "start" | "another" | "build" | "change", words?: string, begun?: ActionSpec): ActionSpec =>
  press(keyOf(at), at.mark, { path: "/v1/botsapp/talk/make", body: { turn: at.turn, do: what, ...(words ? { words } : {}) }, ...(begun ? { begun } : {}) });

/** The frame it is made in, with the bot at work in it, and one line: what is seen from the very press, and until the thing is there. */
function inFrame(ctx: BotsCtx, c: { kind: MakeCard["kind"]; aspect: string } | undefined, o: { color: string; life: string }, line: string): Node[] {
  const { w, h } = frameBox((c?.aspect ?? "1:1") as Aspect, isDesk(ctx) ? 420 : 340, TALL);
  return [makingFrame(ctx, { color: o.color, life: o.life, moment: c?.kind === "film" ? "c.script" : "c.sketch", w, h }), onIt(line)];
}

/** What the cinema bot understood they want made, ready to start: one press, and the making takes the card's place at once. */
export function startCard(ctx: BotsCtx, c: MakeCard, o: At & { color: string }): Node {
  const film = c.kind === "film";
  return col(pressed(keyOf(o), o.mark, [card([
    meta(film ? `A film · ${c.seconds}s · ${c.aspect}` : "In 3D, from a picture of it first", { size: 13 }),
    verbatim(text(c.concept, { size: 15, lineHeight: 21 })),
    primaryButton(film ? "Start the film" : "Start with its picture", doing(o, "start")),
    meta(film ? "It's made right here. To change it, just say so." : "You see the picture here before anything is built.", { size: 12 }),
  ], { gap: 10 })], [col(inFrame(ctx, c, { color: o.color, life: keyOf(o) }, film ? "Writing your script…" : "Drawing your idea…"), { gap: 10 })]), { gap: 10 });
}

type Made = { color: string; from?: MakeCard; at?: At };

/** A picture, whole in its frame on grey; a tap opens it to save or share. */
function seen(ctx: BotsCtx, url: string, label: string, h = isDesk(ctx) ? 360 : 300): Node {
  return labelled(box([{ type: "Image", props: { source: { url: abs(url) }, contentFit: "contain", radius: 0, accessibilityLabel: label }, style: { width: "100%", height: "100%" } } as Node], {
    width: "100%", maxWidth: 420, height: h, borderRadius: 18, overflow: "hidden", backgroundColor: C.surface,
  }, openMedia({ url: abs(url), name: `${label.slice(0, 60) || "Picture"}.png`, mime: "image/png" })), label || "Open the picture");
}

/** What there is to see of a part of a job so far (errandCard.ts): its picture, and nothing to press but the picture itself. */
export function partSeen(ctx: BotsCtx, v: MakeShown | undefined, name: string): Node | null {
  const s = v?.kind === "scene" ? cleanScene(v.scene) : null;
  const url = v?.kind === "idea" ? v.idea.picture?.url : v?.kind === "film" ? v.film.poster : s ? s.picture ?? s.preview : undefined;
  return url ? seen(ctx, url, plain(name).slice(0, 60), 220) : null;
}

/** ITS PICTURE FIRST: being drawn, then there with one yes to build it, or another picture. */
function ideaCard(ctx: BotsCtx, v: IdeaView, o: Made): Node[] {
  const drawing = (life: string): Node[] => inFrame(ctx, o.from ?? { kind: "scene", aspect: "1:1" }, { color: o.color, life }, "Drawing your idea…");
  if (v.state === "drawing") return drawing(o.at ? keyOf(o.at) : "idea");
  const at = o.at;
  if (v.state === "stopped" || !v.picture) {
    const why = notice(v.error ?? "That picture stopped on its way.", { mark: "close" });
    return at ? pressed(keyOf(at), at.mark, [why, row([primaryButton("Try again", doing(at, "another"), { size: "md" })])], [col(drawing(keyOf(at)), { gap: 10 })]) : [why];
  }
  const pic = seen(ctx, v.picture.url, plain(v.picture.words).slice(0, 80));
  if (!at) return [pic];
  const words = `${keyOf(at)}@${at.mark}`;
  // Which of the two was pressed: building keeps the picture on show, another picture puts the frame in its place.
  const redraw = { all: [{ eq: [GO, words] }, { eq: ["mk_do", "another"] }] } as never;
  const go = (what: "build" | "another"): ActionSpec => ({ kind: "sequence", actions: [setState("mk_do", what), doing(at, what)] } as ActionSpec);
  return [
    { ...pic, visibleIf: { not: redraw } } as Node,
    { ...col(drawing(keyOf(at)), { gap: 10 }), visibleIf: redraw } as Node,
    ...pressed(keyOf(at), at.mark, [
      text("Build it in 3D?", { size: 15, weight: 500, lineHeight: 20 }),
      row([primaryButton("Build it in 3D", go("build"), { size: "md" }), quietButton("Another picture", go("another"), { size: "md" })], { gap: 8, flexWrap: "wrap", alignItems: "center" }),
    ], [{ ...onIt("Building it in 3D…"), visibleIf: { eq: ["mk_do", "build"] } } as Node].map((n) => box([n]))),
  ];
}

/** BUILT FROM IT: the latest look and the step it is on while it builds; then the thing from every side, its files, and a change in their words. */
function sceneCard(ctx: BotsCtx, s: SceneView, o: Made): Node[] {
  const at = o.at, name = plain(s.ask).slice(0, 60) || "Your 3D";
  const shot = s.picture ?? s.preview ?? s.reference;
  if (s.status === "working") {
    return [
      ...(shot ? [seen(ctx, shot, name)] : inFrame(ctx, o.from, { color: o.color, life: at ? keyOf(at) : s.id }, "").slice(0, 1)),
      col([onIt(sceneLine(s)), meta("A few minutes in all. Each look is checked against your picture. You can leave; it stays here.", { size: 12.5, lines: 3 })], { gap: 4 }),
    ];
  }
  const again = at ? (what: Node[], wait: string): Node[] => pressed(keyOf(at), at.mark, what, [onIt(wait)]) : (): Node[] => [];
  if (s.status === "failed") {
    return [
      ...(shot ? [seen(ctx, shot, name)] : []),
      notice("It couldn't be finished this time.", { mark: "close" }),
      ...again(at ? [row([primaryButton("Try again", doing(at, "change"), { size: "md" })])] : [], "Starting again…"),
    ];
  }
  const sides = (s.views ?? []).slice(0, 4), size = isDesk(ctx) ? 96 : 76;
  const files: Array<[string, string | undefined]> = [["3D model (GLB)", s.glb], ["Blender file", s.blend], ["Blender script", s.script], ["Passes (EXR)", s.exr]];
  const keep = files.filter((f): f is [string, string] => !!f[1]);
  // Each creation in the thread has its own box. It is emptied once the change is begun: one refused leaves the words there.
  const say = `mk_say_${(at?.turn ?? "").replace(/[^A-Za-z0-9]/g, "")}`;
  const change: ActionSpec | null = at ? ({
    kind: "condition", if: { truthy: say },
    then: doing(at, "change", `$state.${say}`, setState(say, "")),
    else: toast("Say what to change first."),
  } as ActionSpec) : null;
  return [
    ...(shot ? [seen(ctx, shot, name)] : []),
    ...(sides.length ? [row(sides.map((u, i) => labelled(box([picture(abs(u), size, size, { radius: 12, fit: "contain", background: C.surface })], {}, openMedia({ url: abs(u), name: `${name} · side ${i + 1}.png`, mime: "image/png" })), `Side ${i + 1}`)), { gap: 8, flexWrap: "wrap" })] : []),
    ...(s.missed?.length ? [meta(`It may not show: ${s.missed.join("; ")}.`, { size: 12, lines: 4 })] : []),
    ...(keep.length ? [row(keep.map(([label, url]) => button(label, { kind: "openUrl", url: abs(url), external: true } as ActionSpec, { kind: "secondary", size: "md" })), { gap: 8, flexWrap: "wrap" })] : []),
    ...again(change ? [col([mailField(say, "Say what to change", isDesk(ctx), { label: "the change", onSubmit: change }), row([button("Change it", change, { kind: "secondary", size: "md" })])], { gap: 8 })] : [], "Making that change…"),
  ];
}
