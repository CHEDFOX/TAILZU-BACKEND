/**
 * ONE THING, CHANGED BY SAYING IT (src/cinema/edit, docs/edit.md): what opens when a picture, a video or a song in the talk is tapped.
 *
 *   editThis(from, id)     the press that opens a picture or a film of theirs here; `openEdit(id)` one already at the desk
 *   mediaOf(ctx, e, v)     the thing itself, to look at, play or hear (the talk draws it with this too: makeCard.ts)
 *   bots.cinema.edit       params: id (a project), or from and of (what to open: "picture", "film")
 *
 * The screen is the thing and one box. On a build that runs a page (LiveView) the thing can be touched, and the tools for what was
 * touched appear with it (editByHand.ts); any other build has three one-tap changes. Every edit there is (ops.ts) can also be said.
 */
import type { ActionSpec, Node, ScreenResponse } from "../../../../../../shared/types/sdui.js";
import { botTopic } from "../../../../live/topics.js";
import { editOn } from "../../../../cinema/switches.js";
import { vocab2, video } from "../../../sdui2/build.js";
import {
  type BotsCtx, page, row, col, text, box, card, meta, notice, primaryButton, button, quietButton, icon, labelled, back, picture, statusMark,
  hasBlock, canLive, when, call, seq, open, SCREENS, toTab, C,
} from "../../kit.js";
import { screen, type BotsScreen } from "../../registry.js";
import { canPlay, canUpload, playButton, playingLine, uploadChip, uploadPick } from "../../media.js";
import { openMedia } from "../media.js";
import { toast } from "../firstRun/parts.js";
import { mailField } from "./mailCards.js";
import { canTouch, handsOn } from "./editByHand.js";
import { EDITS, abs, plain, type EditView, type EditVersionView, type EditsData } from "./editView.js";
import { isDesk, refresh, setState } from "./parts.js";
import { reuse } from "./reuse.js";

export { EDITS, abs, plain, type EditView, type EditVersionView, type EditsData };

type Api = { api<T>(method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: unknown): Promise<T> };

export async function loadEdits(deps: Api): Promise<EditsData | undefined> {
  if (!editOn()) return undefined;
  const raw = await deps.api<{ studio?: unknown; edits?: unknown }>("GET", EDITS).catch(() => undefined);
  if (!raw || !Array.isArray(raw.edits)) return undefined;
  return { studio: raw.studio === true, edits: raw.edits as EditView[] };
}

const said = (message: string): ActionSpec => ({ kind: "toast", message, tone: "success" } as ActionSpec);
export const openEdit = (id: string): ActionSpec => open(SCREENS.cinemaEdit, { id });
/** Opens a picture or a film of theirs at the desk. */
export const editThis = (from: "picture" | "film", id: string): ActionSpec => open(SCREENS.cinemaEdit, { from, of: id });
/** Opens it full size, where it is saved and shared. */
export const saveIt = (e: EditView, v: EditVersionView): ActionSpec => openMedia({ url: abs(v.url), name: `${e.name.slice(0, 60)} ${v.n}`, mime: v.type });

/** The thing itself: a picture to look at, a video to play, a sound to hear. `onTap`: what a tap on a picture does (full size, unless said). */
export function mediaOf(ctx: BotsCtx, e: EditView, v: EditVersionView, desk: boolean, o: { most?: number; onTap?: ActionSpec } = {}): { node: Node; v2: boolean } {
  const url = abs(v.url);
  const file = saveIt(e, v);
  const w = desk ? 640 : 350;
  const ratio = v.width && v.height ? v.height / v.width : 0.6;
  const h = Math.round(Math.min(o.most ?? (desk ? 460 : 440), Math.max(180, w * ratio)));
  const frame = { width: "100%", height: h, borderRadius: 18, overflow: "hidden", alignItems: "center", justifyContent: "center" } as const;
  if (e.kind === "image") return { v2: false, node: box([picture(url, Math.min(w, Math.round(h / ratio)), h, { fit: "contain", label: plain(e.name) })], { ...frame, backgroundColor: C.surface }, o.onTap ?? file) };
  if (e.kind === "video") {
    const tap = box([icon("video", { size: 34, color: "#ffffff" }), text("Watch", { size: 14, color: "#ffffff", lineHeight: 19 })], { ...frame, gap: 6, backgroundColor: "#0a0a0a" }, file);
    return hasBlock(ctx, "media")
      ? { v2: true, node: { ...video({ source: url, controls: true, contentFit: "contain", autoplay: false }, { style: { width: "100%", height: h, backgroundColor: "#0a0a0a", borderRadius: 18 } }), fallback: tap } }
      : { v2: false, node: tap };
  }
  const id = `edit:${e.id}:${v.n}`;
  return { v2: false, node: card([
    row([
      canPlay(ctx) ? playButton(id, url, "Play") : labelled(box([icon("mic", { size: 20 })], { width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: C.outline, alignItems: "center", justifyContent: "center" }, file), "Open"),
      col([text(plain(e.name), { size: 15, weight: 600, lineHeight: 20, lines: 1 }), meta(v.length, { size: 12 })], { gap: 2, flexShrink: 1, minWidth: 0 }),
    ], { gap: 12, alignItems: "center" }),
    ...(canPlay(ctx) ? [playingLine(id, C.ink)] : []),
  ], { gap: 12 }) };
}

type Op = Record<string, unknown>;
/** The few changes worth a tap, for this kind of thing. Everything else is said. */
const TAPS: Readonly<Record<EditView["kind"], ReadonlyArray<readonly [string, Op]>>> = {
  image: [["Remove background", { do: "cutout" }], ["Brighter", { do: "adjust", brightness: 0.2 }], ["Square", { do: "crop", pick: "1:1" }]],
  video: [["Vertical", { do: "crop", pick: "9:16" }], ["Add music", { do: "music", text: "music that suits this video, no vocals" }], ["Clean sound", { do: "clean" }]],
  sound: [["Karaoke", { do: "stems", pick: "music" }], ["Only the voice", { do: "stems", pick: "voice" }], ["Fade out", { do: "fade", pick: "out" }]],
};

/** Its name, with the way back beside it: in the window that is a line of its own, but on the page that needs the room (`tight`). */
function head(ctx: BotsCtx, title: string, tight = false): Node {
  if (isDesk(ctx) && !tight) return text(title, { size: 22, weight: 600, lineHeight: 28, lines: 1 });
  return row([
    labelled(box([icon("back", { size: 24 })], { width: 44, height: 44, marginLeft: -10, alignItems: "center", justifyContent: "center" }, back()), "Back"),
    text(title, { size: 19, weight: 600, lineHeight: 24, lines: 1, style: { flexShrink: 1 } }),
  ], { gap: 6, alignItems: "center" });
}

/** Deleting it: asked twice, since it and every version go. */
const drop = (e: EditView): Node[] => [
  when({ falsy: "ce_sure" }, quietButton("Delete", setState("ce_sure", true), { size: "md" })),
  when({ truthy: "ce_sure" }, button("Yes, delete it", call("DELETE", `${EDITS}/${e.id}`, undefined, { ok: seq(said("Deleted."), back()), fail: toast("$event") }), { kind: "secondary", size: "md" })),
];

/** What is happening to it, in a line. */
export const workingLine = (e: EditView): Node => row([statusMark("working", { color: C.ink }), text(`${e.doing || "Working on it"}…`, { size: 15, weight: 500, lineHeight: 20, style: { flexShrink: 1 } })], { gap: 10, alignItems: "center" });

/** The box: what to change, with a file to use. `touch`: what is marked in the thing goes with it. */
function sayBar(ctx: BotsCtx, e: EditView, desk: boolean, touch = false): Node[] {
  const say = {
    kind: "condition", if: { truthy: "ce_say" },
    then: call("POST", `${EDITS}/${e.id}/change`, { words: "$state.ce_say", files: "$state.ce_files", ...(touch ? { pick: "$state.ce_pick", ...(e.kind === "sound" ? { takes: 2 } : {}) } : {}) }, {
      ok: seq(setState("ce_say", ""), { kind: "clearState", path: "ce_files" }, { kind: "clearState", path: "sent" }, ...(touch ? [{ kind: "clearState", path: "ce_pick" } as ActionSpec] : []), refresh), fail: toast("$event"),
    }),
    else: toast("Say what to change first."),
  } as ActionSpec;
  const round = (n: Node, on: ActionSpec, label: string, dark: boolean): Node => labelled(box([n], {
    width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center", flexShrink: 0, ...(dark ? { backgroundColor: C.ink } : { borderWidth: 1, borderColor: C.line, backgroundColor: C.paper }),
  }, on), label);
  const up = canUpload(ctx);
  return [
    ...(up ? [uploadChip("ce_files", { wide: true })] : []),
    row([
      // Something to use in the change: a logo, another photo, their own music.
      ...(up ? [round(icon("plus", { size: 20 }), uploadPick(e.kind === "sound" ? "file" : "photo", "ce_files"), "Add something to use", false)] : []),
      box([mailField("ce_say", "Say what to change", desk, { label: "what to change", onSubmit: say })], { flexGrow: 1, flexShrink: 1 }),
      round(icon("send", { size: 20, color: C.paper }), say, "Change it", true),
    ], { gap: 8, alignItems: "center" }),
  ];
}

function projectScreen(ctx: BotsCtx, e: EditView, desk: boolean): { body: Node[]; foot: Node[]; v2: boolean } {
  const v = e.versions.find((x) => x.n === e.head);
  const see = v ? mediaOf(ctx, e, v, desk) : null;
  const out: Node[] = see ? [see.node] : [];
  const v2 = see?.v2 === true;
  if (e.state === "working") return { body: [...out, col([workingLine(e), meta("You can leave. You'll be told when it's ready.", { size: 12.5 })], { gap: 4 })], foot: [], v2 };
  if (e.error) out.push(notice(e.error, { mark: "close" }));
  else if (e.reply) out.push(text(plain(e.reply), { size: 15, lineHeight: 21 }));
  if (!v) return { body: [...out, row(drop(e))], foot: [], v2 };

  // Back and forward along the line of versions this one is on.
  const next = e.versions.filter((x) => x.parent === v.n && x.n !== v.n).at(-1);
  const use = (n: number): ActionSpec => call("POST", `${EDITS}/${e.id}/use`, { n }, { ok: refresh, fail: toast("$event") });
  out.push(row([
    ...(v.parent ? [button("Undo", use(v.parent), { kind: "secondary", size: "md" })] : []),
    ...(next ? [button("Redo", use(next.n), { kind: "secondary", size: "md" })] : []),
    button("Save", saveIt(e, v), { kind: "secondary", size: "md" }), ...reuse("edit", e.id), ...drop(e),
  ], { gap: 8, flexWrap: "wrap", alignItems: "center" }));
  const go = (op: Op): ActionSpec => call("POST", `${EDITS}/${e.id}/change`, { ops: [op] }, { ok: refresh, fail: toast("$event") });
  out.push(row(TAPS[e.kind].map(([label, op]) => quietButton(label, go(op), { size: "md" })), { gap: 0, flexWrap: "wrap", marginLeft: -12 }));
  return { body: out, foot: sayBar(ctx, e, desk), v2 };
}

/** The thing to touch, filling the page between its name and the box. */
function touchPage(ctx: BotsCtx, d: EditsData | undefined, e: EditView, desk: boolean): ScreenResponse {
  const v = e.versions.find((x) => x.n === e.head) ?? e.versions.at(-1)!;
  const title = row([
    col([head(ctx, plain(e.name), true)], { flexGrow: 1, flexShrink: 1, minWidth: 0 }),
    ...reuse("edit", e.id), quietButton("Save", saveIt(e, v), { size: "md" }),
  ], { gap: 0, alignItems: "center", flexShrink: 0 });
  return page(ctx, {
    title: e.name, nav: "talk", ...(desk ? { maxWidth: 1080 } : {}), fixed: true, fills: true, gap: 12, live: [botTopic("cinema")],
    body: [title, handsOn(ctx, d?.studio === true, e)],
    footer: sayBar(ctx, e, desk, true),
    state: { ce_say: "", ce_files: [], ce_pick: null },
  });
}

export function editPage(ctx: BotsCtx, d: EditsData | undefined, o: { one?: EditView; error?: string } = {}): ScreenResponse {
  const desk = isDesk(ctx);
  const one = o.error ? undefined : o.one;
  // In Xobe's chat: the thing, its quick changes and the box. Drawing on it by hand takes the whole screen, and is a press of its own there.
  const hand = !!one && canTouch(ctx, one);
  if (one && hand && !ctx.inChat) return touchPage(ctx, d, one, desk);
  const p = one ? projectScreen(ctx, one, desk) : null;
  const empty = o.error ?? (d ? "" : "Editing isn't available just now. Pull to try again.");
  const out = page(ctx, {
    back: desk, title: one ? one.name : "Edit", nav: "talk", ...(desk ? { maxWidth: 720 } : {}),
    body: [
      head(ctx, one ? plain(one.name) : "Edit"),
      ...(ctx.inChat && one && hand ? [row([quietButton("Edit by hand", open(SCREENS.cinemaEdit, { id: one.id, hand: "1" }), { size: "md" })], { marginLeft: -12 })] : []),
      ...(p ? p.body : [empty ? notice(empty, { mark: "close" }) : card([
        text("Tell Xobe what to change", { size: 17, weight: 600, lineHeight: 22 }),
        meta("Send a picture, a video or a song in the chat and say what you want.", { size: 13, lineHeight: 18, lines: 2 }),
        row([primaryButton("Open Xobe", toTab("talk"), { size: "md" })]),
      ], { gap: 12 })]),
    ],
    ...(p?.foot.length ? { footer: p.foot } : {}),
    gap: 16, live: [botTopic("cinema")],
    state: { ce_say: "", ce_files: [], ce_sure: false },
  });
  return p?.v2 ? vocab2(out) : out;
}

const idIn = (v: unknown): string => (/^[A-Za-z0-9-]{1,80}$/.test(String(v ?? "")) ? String(v) : "");

export const cinemaEditScreens: BotsScreen[] = [
  screen<{ d?: EditsData; one?: EditView; error?: string }>({
    id: SCREENS.cinemaEdit,
    load: async (ctx, deps) => {
      const from = String(ctx.params.from ?? ""), of = idIn(ctx.params.of), id = idIn(ctx.params.id);
      let one: EditView | undefined;
      let error: string | undefined;
      if (editOn() && of && (from === "picture" || from === "film")) {
        // Opening is the same project every time, so drawing the screen again opens nothing new.
        await deps.api<EditView>("POST", EDITS, { from, id: of }).then((e) => { one = e; }, () => { error = "That couldn't be opened to edit. It may have been deleted."; });
      }
      const d = await loadEdits(deps);
      // Its own door says more than the list: its wave, its shots, the words in it. Only the page to touch needs them.
      const more = async (x: string): Promise<EditView | undefined> => deps.api<EditView>("GET", `${EDITS}/${x}`).catch(() => undefined);
      if (id) { one = (canLive(ctx) ? await more(id) : undefined) ?? d?.edits.find((e) => e.id === id) ?? await more(id); if (!one && d) error = "That edit isn't there any more."; }
      else if (one && canLive(ctx)) one = (await more(one.id)) ?? one;
      return { ...(d ? { d } : {}), ...(one ? { one } : {}), ...(error ? { error } : {}) };
    },
    build: (ctx, x) => editPage(ctx, x?.d, { ...(x?.one ? { one: x.one } : {}), ...(x?.error ? { error: x.error } : {}) }),
  }),
];
