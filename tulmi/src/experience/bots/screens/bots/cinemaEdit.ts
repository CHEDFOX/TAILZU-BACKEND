/**
 * THE CINEMA BOT'S EDIT DESK (src/cinema/edit, docs/edit.md): a picture, a film, a video, a sound or a song, changed as often as they like
 * by saying it or with a tap, every version kept.
 *
 *   editEntry(ctx, data)   a card on the bot's page: Edit anything, Make a song, and the last ones worked on
 *   editThis(from, id)     the press that opens a picture or a film of theirs here
 *   bots.cinema.edit       params: id (a project), or from and of (what to open: "picture", "film"), or new ("song" or "file")
 *     START     Make a song (what it's about, their own words, with or without a singer, how long), or pick a file of theirs
 *     PROJECT   the thing itself, large, to play or open; what the desk last said; Say what to change, with files to use; the tools for
 *               its kind, one group open at a time, each a tap; undo, redo and every version
 */
import type { ActionSpec, Node, ScreenResponse } from "../../../../../../shared/types/sdui.js";
import { botTopic } from "../../../../live/topics.js";
import { editOn } from "../../../../cinema/switches.js";
import { LOOKS, SHAPES, SPACES, TONES, TRACKS } from "../../../../cinema/edit/ops.js";
import { vocab2, video } from "../../../sdui2/build.js";
import {
  type BotsCtx, page, row, col, text, box, card, meta, notice, primaryButton, secondaryButton, button, quietButton, listCard, listRow, icon, labelled, back, picture, statusMark,
  sectionLabel, hasBlock, when, call, seq, open, chips, segmented, SCREENS, C,
} from "../../kit.js";
import { screen, type BotsScreen } from "../../registry.js";
import { canPlay, canUpload, playButton, playingLine, uploadChip, uploadPick } from "../../media.js";
import { openMedia } from "../media.js";
import { toast } from "../firstRun/parts.js";
import { mailField } from "./mailCards.js";
import { isDesk, refresh, setState } from "./parts.js";

type Api = { api<T>(method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: unknown): Promise<T> };

export const EDITS = "/v1/cinema/edits";
const CINEMA_SLUG = "cinema";
const abs = (path: string): string => (/^(https?:\/\/|data:)/.test(path) ? path : `${process.env.PUBLIC_ORIGIN || "https://api.x0bot.com"}${path}`);

export interface EditVersionView { n: number; parent: number; what: string; words: string; seconds: number; length: string; width: number; height: number; type: string; url: string; at: number }
export interface EditView {
  id: string; kind: "image" | "video" | "sound"; name: string; from: string; state: "working" | "ready"; doing: string; asked: string; reply: string; error: string;
  head: number; versions: EditVersionView[]; createdMs: number; updatedMs: number;
}
export interface EditsData { studio: boolean; edits: EditView[] }

export async function loadEdits(deps: Api): Promise<EditsData | undefined> {
  if (!editOn()) return undefined;
  const raw = await deps.api<{ studio?: unknown; edits?: unknown }>("GET", EDITS).catch(() => undefined);
  if (!raw || !Array.isArray(raw.edits)) return undefined;
  return { studio: raw.studio === true, edits: raw.edits as EditView[] };
}

/** One worth listing: a picture or a film only looked at here is not an edit of theirs yet. */
const touched = (e: EditView): boolean => e.state === "working" || e.versions.length > 1 || (e.from !== "picture" && e.from !== "film");

const said = (message: string): ActionSpec => ({ kind: "toast", message, tone: "success" } as ActionSpec);
const openEdit = (id: string): ActionSpec => open(SCREENS.cinemaEdit, { id });
const startNew = (what: "song" | "file"): ActionSpec => open(SCREENS.cinemaEdit, { new: what });
/** Opens a picture or a film of theirs at the desk. */
export const editThis = (from: "picture" | "film", id: string): ActionSpec => open(SCREENS.cinemaEdit, { from, of: id });
/** Their own words, never read as a reference by the app. */
const plain = (s: string): string => (/^[$@]/.test(s) ? `\\${s}` : s);
/** A choice's name on its button. */
const NAMES: Readonly<Record<string, string>> = { "black-white": "Black and white", fx: "Effects" };
const words = (s: string): string => NAMES[s] ?? s.replace(/[-_]/g, " ").replace(/^./, (c) => c.toUpperCase());

const KIND = { image: "Picture", video: "Video", sound: "Sound" } as const;
export function editLine(e: EditView): string {
  if (e.state === "working") return `${e.doing || "Working on it"}…`;
  const n = Math.max(0, e.versions.length - 1);
  return `${KIND[e.kind]}${n ? ` · ${n} change${n === 1 ? "" : "s"}` : ""}`;
}

// ===================================================================== on the bot's page

export function editEntry(ctx: BotsCtx, d: EditsData | undefined): Node | null {
  if (!d) return null;
  const last = d.edits.filter(touched).slice(0, 3);
  return card([
    text("Edit anything, or make a song", { size: 17, weight: 600, lineHeight: 22 }),
    meta("Say what to change in a picture, a video or a song, as many times as you like. Every version is kept.", { size: 13, lineHeight: 18, lines: 2 }),
    row([
      ...(canUpload(ctx) ? [primaryButton("Edit a file", startNew("file"), { size: "md" })] : []),
      button("Make a song", startNew("song"), { kind: canUpload(ctx) ? "secondary" : "primary", size: "md" }),
    ], { gap: 8, flexWrap: "wrap" }),
    ...(last.length ? [listCard(last.map((e) => listRow({ label: plain(e.name), sub: editLine(e), strong: e.state === "working", chevron: true, onPress: openEdit(e.id) })))] : []),
  ], { gap: 12 });
}

// ===================================================================== the screens

function head(ctx: BotsCtx, title: string): Node {
  return isDesk(ctx)
    ? text(title, { size: 22, weight: 600, lineHeight: 28, lines: 1 })
    : row([
      labelled(box([icon("back", { size: 24 })], { width: 44, height: 44, marginLeft: -10, alignItems: "center", justifyContent: "center" }, back()), "Back"),
      text(title, { size: 19, weight: 600, lineHeight: 24, lines: 1, style: { flexShrink: 1 } }),
    ], { gap: 6, alignItems: "center" });
}

const field = (path: string, hint: string, desk: boolean, label: string, o: { tall?: number } = {}): Node =>
  mailField(path, hint, desk, { label, ...(o.tall ? { multiline: true, minHeight: o.tall } : {}) });

function songScreen(desk: boolean): Node[] {
  // With or without a singer is two presses' worth of body, picked by the choice on screen.
  const make = (instrumental: boolean): ActionSpec => call("POST", `${EDITS}/songs`, { words: "$state.ce_song", ...(instrumental ? { instrumental: true } : { lyrics: "$state.ce_lyrics" }), seconds: "$state.ce_len" }, {
    ok: seq(said("Making your song. A minute or two."), { kind: "navigate", screenId: SCREENS.cinemaEdit, params: {}, replace: true } as ActionSpec), fail: toast("$event"),
  });
  const press = {
    kind: "condition", if: { any: [{ truthy: "ce_song" }, { truthy: "ce_lyrics" }] },
    then: { kind: "condition", if: { eq: ["ce_sing", "no"] }, then: make(true), else: make(false) },
    else: toast("Say what the song is about first."),
  } as ActionSpec;
  return [card([
    text("A song from your words", { size: desk ? 20 : 18, weight: 600, lineHeight: 24 }),
    field("ce_song", "A happy birthday song for Riya, acoustic, warm female voice", desk, "what the song is", { tall: 64 }),
    segmented([{ label: "With a singer", value: "yes" }, { label: "Instrumental", value: "no" }], "ce_sing"),
    when({ neq: ["ce_sing", "no"] }, field("ce_lyrics", "Your own words to sing (optional)", desk, "the lyrics", { tall: 110 })),
    text("How long", { size: 13, weight: 600, lineHeight: 18 }),
    chips([{ label: "30 seconds", value: "30" }, { label: "1 minute", value: "60" }, { label: "2 minutes", value: "120" }, { label: "3 minutes", value: "180" }], "ce_len"),
    row([primaryButton("Make the song", press, { size: "md" })]),
  ], { gap: 12, padding: desk ? 22 : 18 })];
}

function fileScreen(ctx: BotsCtx, desk: boolean): Node[] {
  if (!canUpload(ctx)) return [notice("This version of the app can't send files. Update it to edit one of yours.", { mark: "close" })];
  const go = call("POST", EDITS, { from: "upload", id: "$state.sent.file.id" }, {
    ok: seq({ kind: "clearState", path: "sent" }, { kind: "navigate", screenId: SCREENS.cinemaEdit, params: {}, replace: true } as ActionSpec),
    fail: seq({ kind: "clearState", path: "sent" }, toast("$event")),
  });
  return [card([
    text("What would you like to edit?", { size: desk ? 20 : 18, weight: 600, lineHeight: 24 }),
    meta("A picture, a video up to 10 minutes, or a song or recording up to 30.", { size: 13, lineHeight: 18, lines: 2 }),
    uploadChip("ce_files", { wide: true }),
    row([
      primaryButton("Picture", uploadPick("photo", "ce_files", go), { size: "md" }),
      button("Video", uploadPick("video", "ce_files", go), { kind: "secondary", size: "md" }),
      button("Sound", uploadPick("file", "ce_files", go), { kind: "secondary", size: "md" }),
    ], { gap: 8, flexWrap: "wrap" }),
    meta("Your file stays as it is: every edit is a new version.", { size: 12, lines: 2 }),
  ], { gap: 12, padding: desk ? 22 : 18 })];
}

/** The thing itself: a picture to look at, a video to play, a sound to hear. A tap opens it full size, where it is saved and shared. */
function shown(ctx: BotsCtx, e: EditView, v: EditVersionView, desk: boolean): { node: Node; v2: boolean } {
  const url = abs(v.url);
  const file = openMedia({ url, name: `${e.name.slice(0, 60)} ${v.n}`, mime: v.type });
  const w = desk ? 640 : 350;
  const ratio = v.width && v.height ? v.height / v.width : 0.6;
  const h = Math.round(Math.min(desk ? 460 : 400, Math.max(180, w * ratio)));
  const frame = { width: "100%", height: h, borderRadius: 18, overflow: "hidden", alignItems: "center", justifyContent: "center" } as const;
  if (e.kind === "image") return { v2: false, node: box([picture(url, Math.min(w, Math.round(h / ratio)), h, { fit: "contain", label: plain(e.name) })], { ...frame, backgroundColor: C.surface }, file) };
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
interface Group { id: string; label: string; nodes: Node[] }

/** The tools for this kind of thing, in groups: each press is one new version, and undo takes it back. */
function tools(ctx: BotsCtx, e: EditView, studio: boolean, desk: boolean): Group[] {
  const go = (...ops: Op[]): ActionSpec => call("POST", `${EDITS}/${e.id}/change`, { ops }, { ok: refresh, fail: toast("$event") });
  const taps = (list: Array<[string, Op]>): Node => row(list.map(([label, op]) => button(label, go(op), { kind: "secondary", size: "md" })), { gap: 8, flexWrap: "wrap" });
  const small = (s: string): Node => text(s, { size: 13, weight: 600, lineHeight: 18 });
  const times = (from = "0:03", to = "0:08"): Node => row([
    box([field("ce_from", `From ${from}`, desk, "from")], { flexGrow: 1, flexBasis: 0 }), box([field("ce_to", `To ${to}`, desk, "to")], { flexGrow: 1, flexBasis: 0 }),
  ], { gap: 16 });
  const T = { from: "$state.ce_from", to: "$state.ce_to" };
  const W = { text: "$state.ce_w" };
  const spots = chips([["Top", "top"], ["Middle", "middle"], ["Bottom", "bottom"]].map(([label, value]) => ({ label: label!, value: value! })), "ce_at");
  const withFile = (kind: "photo" | "video" | "file", op: Op): ActionSpec => uploadPick(kind, "ce_tmp", call("POST", `${EDITS}/${e.id}/change`, { ops: [op], files: ["$state.sent.file.id"] }, {
    ok: seq({ kind: "clearState", path: "sent" }, refresh), fail: seq({ kind: "clearState", path: "sent" }, toast("$event")),
  }));
  const up = canUpload(ctx);

  const frame: Group = { id: "frame", label: "Crop", nodes: [
    taps(SHAPES.filter((s) => ["1:1", "4:5", "9:16", "16:9", "3:4", "4:3"].includes(s)).map((s) => [s, { do: "crop", pick: s }])),
    taps([["Turn", { do: "rotate", amount: 90 }], ["Mirror", { do: "flip", pick: "across" }], ["Tilt left", { do: "rotate", amount: -2 }], ["Tilt right", { do: "rotate", amount: 2 }]]),
  ] };
  const colour: Group = { id: "colour", label: "Colour", nodes: [
    taps([["Brighter", { do: "adjust", brightness: 0.2 }], ["Darker", { do: "adjust", brightness: -0.2 }], ["More contrast", { do: "adjust", contrast: 0.25 }], ["More colour", { do: "adjust", saturation: 0.25 }],
      ["Warmer", { do: "adjust", warmth: 0.3 }], ["Cooler", { do: "adjust", warmth: -0.3 }], ["Sharper", { do: "adjust", sharpness: 0.4 }], ["Blur", { do: "adjust", blur: 0.2 }]]),
    small("Looks"),
    taps(LOOKS.map((l) => [words(l), { do: "look", pick: l }])),
  ] };
  const letters: Group = { id: "words", label: "Words", nodes: [
    field("ce_w", "What it should say", desk, "the words"), spots,
    ...(e.kind === "video" ? [times()] : []),
    row([
      button("White", go({ do: "text", ...W, at: "$state.ce_at", color: "#ffffff", ...(e.kind === "video" ? T : {}) }), { kind: "secondary", size: "md" }),
      button("Black", go({ do: "text", ...W, at: "$state.ce_at", color: "#111111", ...(e.kind === "video" ? T : {}) }), { kind: "secondary", size: "md" }),
      ...(up ? [button("Put a logo on it", withFile("photo", { do: "place", file: 1, at: "bottom-right", amount: 0.2 }), { kind: "secondary", size: "md" })] : []),
    ], { gap: 8, flexWrap: "wrap" }),
  ] };
  const cut: Group = { id: "cut", label: "Cut", nodes: [
    times(),
    row([button("Keep only this", go({ do: "trim", ...T }), { kind: "secondary", size: "md" }), button("Cut this out", go({ do: "remove", ...T }), { kind: "secondary", size: "md" }),
      ...(up ? [button("Add a file after it", withFile(e.kind === "video" ? "video" : "file", { do: "join", file: 1 }), { kind: "secondary", size: "md" })] : [])], { gap: 8, flexWrap: "wrap" }),
    small("Speed"),
    taps([["Half", { do: "speed", amount: 0.5 }], ["0.8x", { do: "speed", amount: 0.8 }], ["1.25x", { do: "speed", amount: 1.25 }], ["1.5x", { do: "speed", amount: 1.5 }], ["2x", { do: "speed", amount: 2 }]]),
    taps([["Fade in", { do: "fade", pick: "in" }], ["Fade out", { do: "fade", pick: "out" }], ["Backwards", { do: "reverse" }]]),
  ] };
  const heard: Group = { id: "sound", label: e.kind === "video" ? "Sound" : "Tone", nodes: [
    taps([["Louder", { do: "volume", amount: 1.5 }], ["Quieter", { do: "volume", amount: 0.6 }], ...(e.kind === "video" ? [["Mute", { do: "volume", amount: 0 }] as [string, Op]] : []), ["Even it out", { do: "loud" }], ["Clean up noise", { do: "clean" }],
      ["Only the voice", { do: "stems", pick: "voice" }], ["Take the voice out", { do: "stems", pick: "music" }]]),
    taps(TONES.map((t) => [words(t), { do: "tone", pick: t }])),
    taps([...SPACES.map((s) => [words(s), { do: "space", pick: s }] as [string, Op]), ["Pitch up", { do: "pitch", amount: 2 }], ["Pitch down", { do: "pitch", amount: -2 }]]),
  ] };
  const add: Group = { id: "add", label: "Add", nodes: [
    field("ce_w", "Soft piano music, a door closing, or words to speak", desk, "what to add"), times(),
    row([button("As music", go({ do: "music", ...W, ...T }), { kind: "secondary", size: "md" }), button("As a sound", go({ do: "effect", ...W, ...T }), { kind: "secondary", size: "md" }),
      button("Say it, a woman", go({ do: "voice", ...W, pick: "woman", ...T }), { kind: "secondary", size: "md" }), button("Say it, a man", go({ do: "voice", ...W, pick: "man", ...T }), { kind: "secondary", size: "md" }),
      ...(up ? [button("My own music", withFile("file", { do: "music", file: 1 }), { kind: "secondary", size: "md" })] : [])], { gap: 8, flexWrap: "wrap" }),
  ] };

  if (e.kind === "image") {
    return [frame, colour, letters,
      { id: "remove", label: "Remove", nodes: [
        field("ce_w", "The person in the back, the wires, the stain", desk, "what to remove"),
        row([button("Remove it", go({ do: "erase", ...W }), { kind: "secondary", size: "md" }), button("Remove the background", go({ do: "cutout", ...W }), { kind: "secondary", size: "md" })], { gap: 8, flexWrap: "wrap" }),
      ] },
      { id: "part", label: "One part", nodes: [
        small("Only here"),
        chips(["left", "right", "top", "bottom", "middle"].map((a) => ({ label: words(a), value: a })), "ce_area"),
        field("ce_w", "What should be there", desk, "the change"),
        row([button("Change this part", go({ do: "change", ...W, area: "$state.ce_area" }), { kind: "secondary", size: "md" })]),
        meta("Everything outside that part stays exactly as it is.", { size: 12 }),
      ] },
      { id: "size", label: "Bigger", nodes: [
        small("More of the scene"), taps((["1:1", "4:5", "9:16", "16:9"]).map((s) => [`Extend to ${s}`, { do: "expand", pick: s }])),
        small("More pixels"), taps([["2x", { do: "enlarge", amount: 2 }], ["4x", { do: "enlarge", amount: 4 }]]),
      ] }];
  }
  if (e.kind === "video") {
    return [cut,
      { id: "change", label: "Change", nodes: [
        field("ce_w", "Make it snow, give her a red coat, turn it into a sketch", desk, "the change"), times(),
        row([button("Change this part", go({ do: "change", ...W, ...T }), { kind: "secondary", size: "md" }), button("Take it out", go({ do: "erase", ...W, ...T }), { kind: "secondary", size: "md" }),
          button("5 seconds more", go({ do: "extend", ...W, amount: 5 }), { kind: "secondary", size: "md" })], { gap: 8, flexWrap: "wrap" }),
        meta("Up to 10 seconds at a time. The rest of the video, and its sound, stay as they are.", { size: 12, lines: 2 }),
      ] }, frame, colour, letters, heard, add];
  }
  return [cut, heard, add,
    ...(studio ? [{ id: "song", label: "Remake", nodes: [
      field("ce_w", "Upbeat, brass, a man's voice", desk, "the style"), field("ce_lyrics", "New words to sing (optional)", desk, "the lyrics", { tall: 72 }), times("0:30", "0:45"),
      row([button("Make this part again", go({ do: "section", ...W, lyrics: "$state.ce_lyrics", ...T }), { kind: "secondary", size: "md" }), button("A new version of it", go({ do: "cover", ...W, lyrics: "$state.ce_lyrics" }), { kind: "secondary", size: "md" }),
        button("30 seconds more", go({ do: "extend", ...W, lyrics: "$state.ce_lyrics", amount: 30 }), { kind: "secondary", size: "md" }), button("Add a band", go({ do: "band", ...W }), { kind: "secondary", size: "md" })], { gap: 8, flexWrap: "wrap" }),
      small("Add one part"),
      taps(TRACKS.map((t) => [words(t), { do: "layer", pick: t, ...W }])),
    ] }] : [])];
}

const HINT = {
  image: "Make the sky a sunset, remove the man on the left, add our name at the top",
  video: "Cut the first 3 seconds, add soft piano, make it vertical",
  sound: "Start at 0:12, take out the vocals, fade out at the end",
} as const;

function projectScreen(ctx: BotsCtx, e: EditView, studio: boolean, desk: boolean): { body: Node[]; v2: boolean } {
  const out: Node[] = [];
  const v = e.versions.find((x) => x.n === e.head);
  const working = e.state === "working";
  const see = v ? shown(ctx, e, v, desk) : null;
  if (see) out.push(see.node);
  const at = `${EDITS}/${e.id}`;
  const use = (n: number): ActionSpec => call("POST", `${at}/use`, { n }, { ok: refresh, fail: toast("$event") });

  if (working) {
    out.push(card([
      row([statusMark("working", { color: C.ink }), text(`${e.doing || "Working on it"}…`, { size: 15, weight: 600, lineHeight: 20 })], { gap: 10, alignItems: "center" }),
      ...(e.asked ? [meta(plain(e.asked), { size: 13, lineHeight: 18, lines: 3 })] : []),
      meta(v ? "What you see is safe while it works. You can leave; you'll get a notification." : "You can leave; you'll get a notification.", { size: 12, lines: 2 }),
    ], { gap: 8 }));
    return { body: out, v2: see?.v2 === true };
  }
  if (e.error) out.push(notice(e.error, { mark: "close" }));
  else if (e.reply) out.push(notice(plain(e.reply)));
  if (!v) return { body: [...out, row([quietButton("Delete this", drop(at), { size: "md" })])], v2: false };

  // Back and forward along the line of versions this one is on.
  const next = e.versions.filter((x) => x.parent === v.n && x.n !== v.n).at(-1);
  out.push(row([
    button("Undo", v.parent ? use(v.parent) : undefined, { kind: v.parent ? "secondary" : "disabled", size: "md" }),
    button("Redo", next ? use(next.n) : undefined, { kind: next ? "secondary" : "disabled", size: "md" }),
    secondaryButton("Save or share", openMedia({ url: abs(v.url), name: `${e.name.slice(0, 60)} ${v.n}`, mime: v.type }), { size: "md" }),
  ], { gap: 8, flexWrap: "wrap" }));

  const say = {
    kind: "condition", if: { truthy: "ce_say" },
    then: call("POST", `${at}/change`, { words: "$state.ce_say", files: "$state.ce_files" }, {
      ok: seq(setState("ce_say", ""), { kind: "clearState", path: "ce_files" }, { kind: "clearState", path: "sent" }, refresh), fail: toast("$event"),
    }),
    else: toast("Say what to change first."),
  } as ActionSpec;
  out.push(card([
    text("Say what to change", { size: 16, weight: 600, lineHeight: 21 }),
    field("ce_say", HINT[e.kind], desk, "what to change", { tall: 64 }),
    ...(canUpload(ctx) ? [uploadChip("ce_files", { wide: true })] : []),
    row([
      primaryButton("Change it", say, { size: "md" }),
      ...(canUpload(ctx) ? [...(e.kind === "sound" ? [] : [quietButton("Use a picture", uploadPick("photo", "ce_files"), { size: "md" })]), ...(e.kind === "image" ? [] : [quietButton("Use a sound", uploadPick("file", "ce_files"), { size: "md" })])] : []),
    ], { gap: 8, flexWrap: "wrap" }),
  ], { gap: 12 }));

  const groups = tools(ctx, e, studio, desk);
  out.push(col([
    sectionLabel("Or tap"),
    chips(groups.map((g) => ({ label: g.label, value: g.id })), "ce_tool"),
    ...groups.map((g) => when({ eq: ["ce_tool", g.id] }, card(g.nodes, { gap: 12 }))),
  ], { gap: 10 }));

  if (e.versions.length > 1) {
    out.push(listCard([...e.versions].reverse().map((x) => listRow({
      label: plain(x.what), sub: [x.words ? `"${x.words.slice(0, 80)}"` : "", x.length || (x.width ? `${x.width} × ${x.height}` : "")].filter(Boolean).join(" · "),
      strong: x.n === e.head, ...(x.n === e.head ? { right: icon("check", { size: 16 }) } : { onPress: use(x.n) }), chevron: false,
    })), { title: "Versions" }));
  }
  out.push(row([quietButton("Delete this and its versions", drop(at), { size: "md" })]));
  return { body: out, v2: see?.v2 === true };
}
const drop = (at: string): ActionSpec => call("DELETE", at, undefined, { ok: seq(said("Deleted."), { kind: "navigate", screenId: SCREENS.cinemaEdit, params: { new: "file" }, replace: true } as ActionSpec), fail: toast("$event") });

export function editPage(ctx: BotsCtx, d: EditsData | undefined, o: { one?: EditView; fresh?: "song" | "file"; error?: string } = {}): ScreenResponse {
  const desk = isDesk(ctx);
  const one = o.fresh || o.error ? undefined : o.one ?? d?.edits.find(touched);
  const title = one ? plain(one.name) : o.fresh === "song" ? "Make a song" : "Edit";
  const body: Node[] = [head(ctx, title)];
  let v2 = false;
  if (o.error) body.push(notice(o.error, { mark: "close" }));
  else if (!d) body.push(notice("Editing isn't available just now. Pull to try again.", { mark: "close" }));
  else if (one) { const p = projectScreen(ctx, one, d.studio, desk); body.push(...p.body); v2 = p.v2; }
  else body.push(...(o.fresh === "song" ? songScreen(desk) : fileScreen(ctx, desk)));
  const others = (d?.edits ?? []).filter((x) => x.id !== one?.id && touched(x));
  if (others.length) body.push(listCard(others.slice(0, 12).map((x) => listRow({ label: plain(x.name), sub: editLine(x), strong: x.state === "working", chevron: true, onPress: openEdit(x.id) })), { title: one ? "Your other edits" : "Your edits" }));
  const p = page(ctx, {
    back: desk, title: one ? one.name : title, nav: CINEMA_SLUG, ...(desk ? { maxWidth: 720 } : {}),
    body, gap: 16, live: [botTopic(CINEMA_SLUG)],
    state: { ce_say: "", ce_tool: "", ce_w: "", ce_from: "", ce_to: "", ce_at: "bottom", ce_area: "middle", ce_song: "", ce_lyrics: "", ce_sing: "yes", ce_len: "120", ce_files: [] },
  });
  return v2 ? vocab2(p) : p;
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
      if (id) { one = d?.edits.find((e) => e.id === id) ?? await deps.api<EditView>("GET", `${EDITS}/${id}`).catch(() => undefined); if (!one && d) error = "That edit isn't there any more."; }
      return { ...(d ? { d } : {}), ...(one ? { one } : {}), ...(error ? { error } : {}) };
    },
    build: (ctx, x) => editPage(ctx, x?.d, { ...(x?.one ? { one: x.one } : {}), ...(x?.error ? { error: x.error } : {}), ...(["song", "file"].includes(String(ctx.params.new ?? "")) ? { fresh: String(ctx.params.new) as "song" | "file" } : {}) }),
  }),
];
