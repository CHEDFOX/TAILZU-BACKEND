/**
 * THE ASK BAR (Kit2), and the INSERT CARD that opens from it.
 *
 * It lives here and not in the kit because it needs both halves: the kit's field, buttons and actions, and the media
 * parts' upload (media.ts imports the kit, so the kit cannot import it back).
 *
 * THE SHAPE. A round insert key, a gap, then the type box:
 *
 *     ( + )   [ Ask any bot…                        (mic) ]
 *
 * The key is its OWN circle outside the box rather than another thing crowded inside it, because inserting a file is
 * not part of typing — it is the other way of saying something. A file on its way, and the file once it is on the
 * ask, is a chip above the row (media.ts uploadChip) with a cross that takes it off again.
 *
 * THE CARD. The key blurs the page and pops a small card with the ways in: a photo, the camera, a file, a
 * screenshot, or what is on the clipboard. It is a BotCard in `overlay` — a real modal that blurs what is behind it,
 * with the tiny bot holding it up — and it is drawn inside a `when`, because a BotCard's phases run one way only
 * (wait → open → closing → gone) and a card that must open again every time has to be mounted again every time.
 * Its × and a swipe away come from `onDismiss`.
 *
 * WHERE THE FILE GOES. `uploadPick` sends it to POST /v1/files and puts the attachment ref in `attach`; the ask
 * carries `attachments: $state.attach`, which is the door's own field (routes/bots/botsShell.ts, up to 8), and the
 * door routes on it — a bot with the `files` skill is worth 3 more when a file is there. Nothing new was needed on
 * the way in or out; this is the key that was missing.
 *
 * A build that cannot draw a living card (canMove) gets the attach SCREEN instead, which is what the Ask screen's
 * own attach has always fallen back to. A build that cannot upload at all gets the bar as it was, with no key.
 */
import type { ActionRef, ActionSpec, Condition, Node } from "../../../../shared/types/sdui.js";
import {
  askAction, botCard, box, C, canBoxFiles, canMove, type Client, col, FACE, icon, labelled, meta, micKey, open, RADIUS, roundButton,
  grow, row, SCREENS, scrollRow, sectionLabel, seq, statusMark, text, when, type BotsCtx,
} from "./kit.js";
import { askMoment } from "./askMoment.js";
import { cardSays } from "./cardSays.js";
import { cardBack } from "./screens/firstRun/parts.js";
import { canUpload, pasteAdd, sending, stateBar, uploadAdd, uploadChip } from "./media.js";
import { canPasteFiles } from "./copy.js";

/** Where the insert card's open/closed lives, and where a picked file's ref goes. */
const INSERT = "insert";
const ATTACH = "attach";
/** The same files as pictures still on this phone, in step with ATTACH: what the card draws (media.ts uploadAdd). */
const SHOTS = "shots";
/** Their sizes in words, in step with both, for a box that draws the files inside it (boxFiles); only such a box keeps them. */
const SIZES = "attachSizes";
/** The ask door's own limit (routes/bots/botsShell.ts). */
const MOST = 8;

/**
 * What a screen with an ask bar starts with: the card shut, no file on the ask, nothing on its way. Spread into the
 * page's `state` beside the screen's own (`{ ...ASK_BAR_STATE, ... }`).
 */
export const ASK_BAR_STATE = { [INSERT]: false, [ATTACH]: [] as unknown[], [SHOTS]: [] as unknown[], up: null, sent: null };

/** What a pick that failed says, in the card (cardSays.ts). Shutting the card takes it away. */
const says = cardSays("insertSaid");
const shut: ActionRef = seq({ kind: "setState", path: INSERT, value: false }, says.clear);

/** Any file on the ask. One can be taken off from the middle and leave a gap, so it is any of them, not the first. */
const anyOnAsk: Condition = { any: Array.from({ length: MOST }, (_, i) => ({ truthy: `${ATTACH}.${i}` })) };
/** The same test, for a bar of its own that sends differently while a file is on it (Xode's task bar). */
export const ON_ASK = anyOnAsk;
/** Take ONE file off the ask: its ref and its picture, at the same place in both lists (the gap is skipped when sent). */
const takeOff = (i: number): ActionRef => seq({ kind: "clearState", path: `${ATTACH}.${i}` }, { kind: "clearState", path: `${SHOTS}.${i}` });

/**
 * One way in, on the card: its icon, its name, and what it opens. A pick SHUTS the card once the file is up, as an
 * attach menu does: the next thing anyone sees is the bar with the file on it, ready to send (askFiles). A pick that is
 * cancelled or fails leaves the card where it was.
 */
function wayIn(name: string, glyph: "clip" | "camera" | "folder" | "computer" | "keyboard", go: ActionRef): Node {
  return labelled(row([
    box([icon(glyph, { size: 18 })], {
      width: 38, height: 38, borderRadius: 19, backgroundColor: C.surface, alignItems: "center", justifyContent: "center", flexShrink: 0,
    }),
    text(name, { size: 16, lineHeight: 21 }),
  ], { gap: 12, minHeight: 52, alignItems: "center" }, go), name);
}

/**
 * ONE PICKED FILE IN THE CARD: the picture itself where there is one, its kind's glyph where there is not.
 *
 * The Image's `source` is BOUND to where the upload left the local copy (`shots.<i>`, an `{ url }` spec — the
 * renderer's `bind` writes any prop from state, and resolveMedia takes that shape). Nothing serves an uploaded
 * file's bytes back, so this local copy is the only picture of it there is; a file with no picture leaves the source
 * undefined, the Image draws nothing, and the glyph underneath is what shows.
 */
function chosen(i: number, size = 64, desk = false): Node {
  // THE WINDOW SHOWS THE FILE'S NAME. The installed window draws a picture only from the tree, never from state (its
  // renderer reads a bound picture from the release after 0.4.9), so there the file is a chip with its name, which it
  // can bind; the phone draws the picture itself, and so does a window that says BoxFiles (insertCard).
  if (desk) {
    return when({ truthy: `${ATTACH}.${i}` }, row([
      icon("clip", { size: 14, color: C.meta }),
      text("File", { size: 13, lineHeight: 17, lines: 1, bind: `${ATTACH}.${i}.name`, style: { flexShrink: 1 } }),
    ], {
      gap: 6, height: size > 48 ? 40 : 32, maxWidth: 180, paddingHorizontal: 12, borderRadius: 12, backgroundColor: C.surface,
      borderWidth: 1, borderColor: C.line, alignItems: "center", flexShrink: 0,
    }));
  }
  return when({ truthy: `${ATTACH}.${i}` }, box([
    icon("clip", { size: size > 48 ? 17 : 13, color: C.meta }),
    {
      type: "Image", bind: { source: `${SHOTS}.${i}` },
      props: { contentFit: "cover" },
      style: { position: "absolute", left: 0, top: 0, right: 0, bottom: 0, width: "100%", height: "100%" },
    },
  ], {
    width: size, height: size, borderRadius: size > 48 ? 14 : 10, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line,
    alignItems: "center", justifyContent: "center", overflow: "hidden", flexShrink: 0,
  }));
}

/**
 * WHAT IS ON THE ASK, ABOVE THE BAR, the way a chat app shows an attachment before it goes: each file as a small
 * picture (its glyph where there is no picture) with a cross that takes THAT one off, and a send button.
 *
 * The send is here and not only in the box because a photo on its own is a message, and the box's own send stays
 * greyed until something is typed (the apps' field decides that, and an app release is the only way to change it). It
 * sends whatever is typed too, so it is the one send while files are on the ask.
 *
 * The picture is BOUND to where the upload left one (`shots.<i>`): the phone's own copy of what was picked, or the
 * server's signed link to it (routes/files.ts `pic`) on a window that keeps none. A file with no picture shows its glyph.
 */
export function askFiles(o: { send?: ActionRef; desk?: boolean } = {}): Node {
  return when(anyOnAsk, row([
    row(Array.from({ length: MOST }, (_, i) => fileTile(i, !!o.desk)), { gap: 8, flexWrap: "wrap", flexShrink: 1, alignItems: "center" }),
    // On the phone the send sits over the box's own, at the right; the window's column is wide and its box is not, so
    // there the send stays beside the files.
    ...(o.desk ? [] : [grow()]),
    ...(o.send ? [roundButton("send", o.send, { size: 40, label: "Send" })] : []),
  ], { gap: 8, alignItems: "flex-end", paddingHorizontal: 4, paddingBottom: 2 }));
}

/** One file on the ask: its picture, and a cross in the corner that takes it off. */
function fileTile(i: number, desk = false): Node {
  return when({ truthy: `${ATTACH}.${i}` }, box([
    chosen(i, 56, desk),
    box([labelled(box([icon("close", { size: 11, color: C.paper })], {
      width: 22, height: 22, borderRadius: 11, backgroundColor: C.ink, alignItems: "center", justifyContent: "center",
      borderWidth: 2, borderColor: C.paper,
    }, takeOff(i)), "Remove this file")], { position: "absolute", top: 0, right: 0 }),
  ], desk ? { paddingTop: 6, paddingRight: 6 } : { width: 62, height: 62, paddingTop: 6, paddingRight: 6 }));
}

/**
 * The card the insert key pops: the page blurred, the tiny bot across the top, and the ways in under him. Inside a
 * `when` so each tap mounts a fresh one — see the note at the top about BotCard's one-way phases.
 *
 * IT GROWS WITH WHAT YOU CHOOSE. The ways in stay where they are and the chosen files appear above them as a
 * wrapping strip of pictures, so the card is taller every time one is added and you can see what is on the ask
 * without closing anything. A card's height follows its content, so nothing here sets one.
 *
 * The picker opens OVER the card (a native sheet goes above everything, this modal included) and the card is still
 * there when it closes, holding the new file. That is why a way in no longer shuts it.
 *
 * WHAT IS MISSING, and it is a vocabulary gap rather than a decision: there is no action that takes ONE item out of
 * a list (`appendState` adds, `clearState` empties — nothing removes an index), so "Clear" takes them all off. A
 * cross per picture needs a new action kind, which is a change to the contract both clients read.
 */
export function insertCard(ctx: BotsCtx, path: string, o: { sizes?: boolean } = {}): Node[] {
  if (!canUpload(ctx) || !canMove(ctx)) return [];
  const desk = ctx.client === "desktop";
  // A window that draws the files in its box (BoxFiles) draws a picture bound to state, so its card shows the pictures too.
  const names = desk && !canBoxFiles(ctx);
  // `sizes`: the box draws the files inside it (boxFiles), and keeps their sizes beside them.
  const kept = o.sizes ? { sizes: SIZES } : {};
  const add = (kind: "photo" | "camera" | "file" | "screenshot"): ActionSpec => uploadAdd(kind, { list: ATTACH, shots: SHOTS, ...kept, max: MOST, then: shut, fail: says.say("$event") });
  const ways: Node[] = [
    wayIn("Photo", "clip", add("photo")),
    // The camera is a pick of its own, not a photo from the library: the renderer opens it (pickImage, source camera).
    ...(desk ? [] : [wayIn("Camera", "camera", add("camera"))]),
    wayIn("File", "folder", add("file")),
    // The window's alone: there a screenshot is taken of the screen. On a phone it is a photo like any other, and the clipboard is pasted
    // into the box itself, so neither is a way in of its own.
    ...(desk ? [
      wayIn("Screenshot", "computer", add("screenshot")),
      // Paste: a picture on the clipboard goes on the ask, as a pasted one does in the box; with none there, the clipboard's
      // words go into the box as they always did (copy.ts; pick "clipboard" runs onCancel when it finds no picture).
      wayIn("Paste", "keyboard", canPasteFiles(ctx)
        ? pasteAdd({ list: ATTACH, shots: SHOTS, ...kept, max: MOST, then: shut, fail: says.say("$event"), onCancel: seq(shut, { kind: "readClipboard", assignTo: path }) })
        : seq(shut, { kind: "readClipboard", assignTo: path })),
    ] : []),
  ];
  // What is on the ask, above the ways in: it grows the card as it fills.
  const strip = when(anyOnAsk, col([
    row([sectionLabel("On the ask"), grow(), labelled(row([
      text("Clear", { size: 13, weight: 500, lineHeight: 17, color: C.meta }),
    ], { minHeight: 30 }, seq({ kind: "clearState", path: ATTACH }, { kind: "clearState", path: SHOTS }, o.sizes ? { kind: "clearState", path: SIZES } : undefined)), "Take them all off")], { gap: 8 }),
    row(Array.from({ length: MOST }, (_, i) => chosen(i, 64, names)), { gap: 8, flexWrap: "wrap" }),
  ], { gap: 8, paddingBottom: 6 }));
  // THE WAY OUT IS THE SERVER'S (firstRun/parts.ts cardBack). The apps draw nothing: an overlay card is a modal, so
  // they answer only what markup cannot — a swipe to the right, and the phone's own back. An iPhone has neither a
  // hardware back nor an edge swipe that reaches a modal, so without this the card is a trap.
  const card = botCard([cardBack(shut, "Close"), col([strip, sectionLabel("Insert"), says.line, ...ways], { gap: 2, paddingHorizontal: 18, paddingTop: 10, paddingBottom: 16 })], {
    kind: "custom", color: C.ink, stageHeight: 72, overlay: true, width: desk ? 360 : 330,
    label: "Insert a photo or a file", onLeave: shut,
  });
  return [when({ truthy: INSERT }, card)];
}

/**
 * THE INSERT KEY: the round + beside the box (`inside`: a small one in it, at its left, as Talk's bar has it — the box then
 * runs the whole width), and what it opens. Talk's bar draws the same one (screens/bots/talkDoor.ts),
 * because inserting a file is the same act wherever you are saying something — two keys that opened two different cards
 * would be the same thing twice. `path` is the box the clipboard pastes into.
 *
 * Nothing where the build cannot upload at all: then there is no key, as there has never been.
 */
export function insertKey(ctx: BotsCtx, path: string, o: { inside?: boolean } = {}): Node[] {
  if (!canUpload(ctx)) return [];
  // The card where a living one can be drawn, else the attach screen the Ask screen has always fallen back on.
  const go: ActionRef = canMove(ctx)
    ? { kind: "setState", path: INSERT, value: true }
    : open(SCREENS.attach, { kind: "photo", from: "ask", message: `$state.${path}` });
  // `inside`: in the box itself, on a light fill and with no ring of its own, so the box runs the whole width — as big as the
  // box's send (36), so the two keys at its ends are a pair.
  const look = o.inside
    ? { width: 36, height: 36, borderRadius: 18, backgroundColor: C.surface }
    : { width: 46, height: 46, borderRadius: 23, borderWidth: 1, borderColor: C.line, backgroundColor: C.paper };
  return [labelled(box([icon("plus", { size: o.inside ? 19 : 21 })], {
    ...look, alignItems: "center", justifyContent: "center", flexShrink: 0,
  }, go), "Insert a photo or a file")];
}

/** Where a file picked by the insert key lands, for a bar that sends it on itself (Talk's). */
export const INSERT_PATHS = { attach: ATTACH, shots: SHOTS, sizes: SIZES, open: INSERT, most: MOST } as const;

// ===================================================================== the files inside the box

/** The side of a picture in the box, and its corners. The box is a phone's type box, so smaller than a gallery's tile. */
const THUMB = 64;
const THUMB_RADIUS = 14;
/** The round cross on a picture's corner, and how far it stands out over the corner. */
const CROSS = 22;
const CROSS_OUT = 6;
/** A file that is not a picture: as tall as a picture, wide enough for its name on two lines. */
const TILE_W = 172;
/** What a picked file was picked as, while it is on its way (`up.kind`): these are pictures. */
const PICTURE_PICKS = ["photo", "camera", "screenshot", "clipboard"];

/** Take ONE file off a box that keeps the sizes too: all three lists, at the same place. */
const takeOffKept = (i: number): ActionRef => seq(takeOff(i), { kind: "clearState", path: `${SIZES}.${i}` });

/**
 * The round cross over a corner: ink on paper, with a grey ring so it reads on a white picture as on a dark one. It stands
 * CROSS_OUT over the top and the right of what it sits on (the tile leaves that much room), as a chat app's does.
 */
function cornerCross(onPress: ActionRef, label: string): Node {
  return box([labelled(box([icon("close", { size: 12, color: C.ink, weight: 2.4 })], {
    width: CROSS, height: CROSS, borderRadius: CROSS / 2, backgroundColor: C.paper, borderWidth: 1, borderColor: C.outline,
    alignItems: "center", justifyContent: "center",
  }, onPress), label)], { position: "absolute", top: 0, right: 0 });
}

/** One file on the message, inside the box: the picture itself, or (anything else) a tile with its kind, its name and size. */
function boxFile(i: number): Node {
  const isPicture = { eq: [`${ATTACH}.${i}.kind`, "image"] } as Condition;
  const picture = when(isPicture, box([
    icon("camera", { size: 20, color: C.idle }),
    {
      type: "Image", bind: { source: `${SHOTS}.${i}` },
      props: { contentFit: "cover" },
      style: { position: "absolute", left: 0, top: 0, right: 0, bottom: 0, width: "100%", height: "100%" },
    },
  ], {
    width: THUMB, height: THUMB, borderRadius: THUMB_RADIUS, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line,
    alignItems: "center", justifyContent: "center", overflow: "hidden", flexShrink: 0,
  }));
  const file = when({ not: isPicture }, fileTileOf({
    glyph: icon("clip", { size: 18, color: C.ink }),
    name: text("File", { size: 13, weight: 500, lineHeight: 17, lines: 2, bind: `${ATTACH}.${i}.name` }),
    under: text("", { size: 11, color: C.meta, lineHeight: 14, lines: 1, bind: `${SIZES}.${i}` }),
  }));
  return when({ truthy: `${ATTACH}.${i}` }, box([
    picture, file,
    cornerCross(takeOffKept(i), "Remove this file"),
  ], { paddingTop: CROSS_OUT, paddingRight: CROSS_OUT, flexShrink: 0 }));
}

/** A file that is not a picture, THUMB tall: its kind in a small round, its name on up to two lines, and a line under it. */
function fileTileOf(o: { glyph: Node; name: Node; under: Node }): Node {
  return row([
    box([o.glyph], { width: 36, height: 36, borderRadius: 18, backgroundColor: C.paper, alignItems: "center", justifyContent: "center", flexShrink: 0 }),
    col([o.name, o.under], { gap: 2, flexGrow: 1, flexShrink: 1, minWidth: 0 }),
  ], {
    gap: 10, width: TILE_W, height: THUMB, paddingLeft: 12, paddingRight: 14, borderRadius: THUMB_RADIUS,
    backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, flexShrink: 0,
  });
}

/**
 * THE FILE ON ITS WAY, at the end of the row: a picture's square or a file's tile, dimmed, with how far it is as a thin bar
 * across its foot. Its picture is not drawn yet, because there is none to draw: while it goes up the apps keep only its name,
 * its kind and how far it is (`up`), and the local copy comes with the answer (`sent.pic`). No cross: nothing stops an upload
 * that has started (a second pick replaces it).
 */
function onItsWay(): Node {
  const bar = box([stateBar("up.pct", { height: 3, segments: 16 })], { position: "absolute", left: 8, right: 8, bottom: 8 });
  const isPicture = { in: ["up.kind", PICTURE_PICKS] } as Condition;
  return when(sending, box([
    when(isPicture, box([icon("camera", { size: 20, color: C.idle }), bar], {
      width: THUMB, height: THUMB, borderRadius: THUMB_RADIUS, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line,
      alignItems: "center", justifyContent: "center", overflow: "hidden", flexShrink: 0,
    })),
    when({ not: isPicture }, box([
      fileTileOf({
        glyph: statusMark("working", { color: C.ink, size: 10 }),
        name: text("", { size: 13, weight: 500, lineHeight: 17, lines: 2, color: C.meta, bind: "up.name" }),
        under: text("", { size: 11, color: C.meta, lineHeight: 14, lines: 1, bind: "up.percent" }),
      }),
      bar,
    ], { flexShrink: 0 })),
  ], { paddingTop: CROSS_OUT, paddingRight: CROSS_OUT, opacity: 0.6, flexShrink: 0 }));
}

/**
 * WHAT IS ON THE MESSAGE, INSIDE THE TYPE BOX, in a row across its top: each picture as itself in a rounded square with a round
 * cross on its corner that takes that one off, any other file as a tile with its name and size, and a file still on its way
 * at the end with how far it is. Newest at the right. Only while there is something: with nothing on it the box is as it was.
 *
 * `scroll` (ScrollX on the phone, BoxFiles in the window): more than fit scroll sideways; a build without it wraps them onto a second row. `left`: how far in the
 * first one starts, to line up with what is under it in that box (the + key, or the words). `under`: the room under the row.
 *
 * The picture is BOUND to where the upload left the phone's own copy (`shots.<i>`), exactly as the insert card draws it. A box
 * that draws this keeps the sizes too (`sizes` on its uploadAdd / pasteAdd / insertCard, and on askMoment's files).
 */
export function boxFiles(o: { scroll: boolean; left?: number; under?: number }): Node {
  const left = o.left ?? 10;
  const tiles = [...Array.from({ length: MOST }, (_, i) => boxFile(i)), onItsWay()];
  // The crosses stand out over the top of the pictures, so the row starts that much higher: the pictures themselves begin 12 in.
  // `under`: the room under it. The "/" box pads its words 16 from its own top, more than a row of files wants over them, so
  // there the row reaches into that room (a negative `under`); the plain box's field has hardly any, so it gets some.
  const pad = { paddingTop: 12 - CROSS_OUT, paddingLeft: left, paddingRight: 10, marginBottom: o.under ?? 4 };
  const strip = o.scroll
    ? scrollRow(tiles, { gap: 8, alignItems: "flex-start", ...pad })
    : row(tiles, { gap: 8, flexWrap: "wrap", alignItems: "flex-start", ...pad });
  return when({ any: [anyOnAsk, sending] }, strip);
}

/** Something on the message, of the box's own (boxFiles): the box's send stands in the keys' place while no words are typed. */
export const FILES_ON = anyOnAsk;

/**
 * THE BOX'S SEND, FOR A MESSAGE THAT IS ONLY FILES. A photo on its own is a message, but the apps' "/" box shows its own send
 * arrow only once a word is typed (MentionField: `canSend`, words or a shared thing), and nothing tells it about files. So while
 * there are files and no words, this stands where the keys stand, the same size and look as the field's own send (the airplane,
 * glyphs.ts `send`), and the two never show at once.
 */
export function boxSend(send: ActionRef, size = 36): Node {
  return labelled(box([icon("send", { size: Math.round(size * 20 / 36), color: C.paper })], {
    width: size, height: size, borderRadius: size / 2, backgroundColor: C.ink, alignItems: "center", justifyContent: "center", flexShrink: 0,
  }, send), "Send");
}

/**
 * THE BOX'S SEND WHERE THE FIELD'S OWN ARROW STANDS, as the last thing in the box's row. On the phone the "/" field draws its arrow
 * only for words, at its foot 8 in from its right, so the box's send takes that place at the foot (it stays there as the words
 * grow upward, level with the + and the last line). The window's field always draws its arrow, faint until a word is typed, and
 * keeps to one line, so there the box's send is laid over that arrow, centred in the row: 8 in from the row's right is the box's 6
 * and the field's own 2.
 */
export function boxSendKey(send: ActionRef, desk = false): Node {
  return desk
    ? col([boxSend(send)], { position: "absolute", top: 0, bottom: 0, right: 8, justifyContent: "center" })
    : col([boxSend(send)], { alignSelf: "flex-end", paddingBottom: 8, paddingRight: 8 });
}

/** The window's own send key while its box is empty: ink at 18% on the box's white (TAILZU-DESKTOP app.html .tz-mf-send). */
const SEND_FAINT = "#d3d3d3";

/**
 * THE AIRPLANE OVER THE WINDOW'S OWN SEND KEY, FROM THE SERVER (for a window that does not say SendPlane: kit.ts needsSendFace).
 *
 * The window's "/" field draws its send key in its own code, and in every build before SendPlane that key is an arrow. A new
 * glyph there would be a release. So the server draws the key's face over it instead: the same 36 circle in the same place
 * (boxSendKey's: 8 in from the row's right, centred), opaque, so the arrow under it is not seen. It takes no taps
 * (`pointerEvents: none`): a click goes through to the window's own key, which sends as it always has, "@" names and all.
 * It is not a button and has no name, so the window's rule that hides one send beside another does not see it.
 *
 * `words`: when the window's key is lit (something to send). Ink then; else the key's own faint grey. `files`: where the box's
 * own send stands instead (files and no words, boxSendKey): nothing is drawn then.
 */
export function deskSendFace(words: Condition, files?: Condition): Node[] {
  const face = (lit: boolean): Node => col([box([icon("send", { size: 20, color: C.paper })], {
    width: 36, height: 36, borderRadius: 18, backgroundColor: lit ? C.ink : SEND_FAINT, alignItems: "center", justifyContent: "center", flexShrink: 0,
  })], { position: "absolute", top: 0, bottom: 0, right: 8, justifyContent: "center", pointerEvents: "none" });
  const empty: Condition = files ? { all: [{ not: words }, { not: files }] } : { not: words };
  return [when(words, face(true)), when(empty, face(false))];
}

/**
 * The ask bar: "Ask any bot…" with the mic, or send once something is typed. Enter / return sends. The phone's mic
 * opens the Ask screen listening; the window's starts dictation (hold Fn and speak). The insert key is on the left,
 * in its own circle, where the build can upload.
 */
export function askBar(client: Client, o: { placeholder?: string; path?: string; ctx?: BotsCtx } = {}): Node {
  const path = o.path ?? "ask";
  const ctx = o.ctx;
  const inserts = !!ctx && canUpload(ctx);
  const send = askAction(client, path, ctx, inserts ? { files: { attach: ATTACH, shots: SHOTS } } : {});
  const mic: ActionRef = client === "desktop" ? { kind: "dictate" } : { kind: "navigate", screenId: SCREENS.ask, params: { voice: true } };
  const key = ctx ? insertKey(ctx, path) : [];
  // A picture pasted into the box goes on the ask (copy.ts).
  const paste = inserts && ctx && canPasteFiles(ctx) ? pasteAdd({ list: ATTACH, shots: SHOTS, max: MOST }) : undefined;
  const bar: Node = row([
    {
      type: "TextField", id: "ask", bind: { value: path },
      props: {
        placeholder: o.placeholder ?? (client === "desktop" ? "Ask any bot…  or hold Fn and speak" : "Ask any bot…"),
        placeholderColor: C.idle, background: "transparent", borderWidth: 0, radius: 0, paddingHorizontal: 0, paddingVertical: 0, minHeight: 44,
        returnKeyType: "send", color: C.ink,
      },
      on: { onSubmit: send, ...(paste ? { onPasteFiles: paste } : {}) },
      style: {
        flexGrow: 1, flexShrink: 1, minWidth: 0, minHeight: 44, paddingHorizontal: 0, paddingVertical: 0,
        fontFamily: FACE.regular, fontSize: 16, color: C.ink, borderWidth: 0, backgroundColor: "transparent", outlineStyle: "none",
      },
    },
    when({ truthy: path }, roundButton("send", send, { label: "Send" })),
    // The keyboard's own mic key, so speaking looks the same in the app as in every other app.
    when({ falsy: path }, micKey(mic, { label: "Speak" })),
  ], {
    gap: 10, borderRadius: client === "desktop" ? 30 : RADIUS.input, borderWidth: 1, borderColor: C.line,
    paddingVertical: 6, paddingRight: 6, paddingLeft: client === "desktop" ? 22 : 18, backgroundColor: C.paper,
    flexGrow: 1, flexShrink: 1, minWidth: 0,
  });
  return col([
    // A file on its way, then the files on the ask, above the row they belong to. The chip is the one ON ITS WAY
    // (uploadChip reads `up`); the strip under it is what is already attached, which the card alone used to show —
    // so closing the card left a composer that looked empty and an ask that was carrying a photo.
    // (Its send is the box's: Ask asks a question, so words come first here. Talk's strip has a send of its own.)
    ...(inserts ? [uploadChip(ATTACH, { wide: true }), askFiles({ desk: client === "desktop" })] : []),
    key.length ? row([...key, bar], { gap: 10, alignItems: "flex-end" }) : bar,
    ctx
      ? askMoment(ctx, { slug: "tailzu", color: C.ink, kind: "custom", busy: "asking", line: "Asking your bots…", bubble: "surface", files: inserts })
      : when({ truthy: "asking" }, row([statusMark("working", { color: C.ink }), meta("Asking your bots…", { size: 13 })], { gap: 8, paddingLeft: 18 })),
    ...(ctx ? insertCard(ctx, path) : []),
  ], { gap: 8 });
}
