/**
 * INSIDE A SPACE, THE NEW WAY (bots.spaces?id=, for a build that draws it: kit canSpaces2; docs/bots-app.md "Spaces"): no people at the
 * top, only back, the space's name and a door to its people; one feed, newest at the bottom; and at the bottom the person's own tiny
 * bot walking, his thought the box they write in (a pill "Write to everyone, or @ someone" riding over him at rest).
 *
 *   "@"  picks a person: the message goes to them only (and, silently, to the space's admin). Shown "To Mom" to its sender and the admin.
 *   "/"  picks one of the person's bots, then one of its things: whoever it goes to (one person, or everyone) can work on it from that
 *        bot's page (Work in space). The card in the feed opens it there. The space's admin is offered every member's things too,
 *        after their own, each saying whose ("Mom's · Sat 14 Nov · 7:40 pm"): GET .../work/:bot/mine?space= lists them for the admin.
 *
 * Reads GET .../spaces/:id/feed and writes POST .../spaces/:id/feed (src/botsBots/spaceFeed.ts does every check: who sees what, the
 * admin's line, blocks). A name said or typed at the start with no person picked is never sent blind: the server answers `confirm`
 * and the box asks "Send this to Mom only?". Until a member taps OK on the line about the admin, the box is that line instead.
 * Voice (double-tap him; the window's one key) only for a build that listens with live words (canVoice).
 *
 * The messages have no faces and no box: the sender's name, small and grey, over theirs; a 2 px line down the left of theirs in their
 * own colour and down the right of yours in ink; the words in Bricolage (Geist for a build without FontBricolage). A shared thing is
 * words by the same line, with "Open in Nudj" a plain link. The "@" list carries each person's own tiny bot (docs/spaces.md
 * "How the feed looks"). Only a build that draws the new Spaces gets this screen, so older builds keep what they have.
 */

import type { ActionRef, ActionSpec, Node, ScreenResponse, TalkTo } from "../../../../../../shared/types/sdui.js";
import { lookOf } from "../../../../botsBots/personLook.js";
import {
  type BotsCtx, C, SCREENS, box, botKind, botStage, button, call, canPersonBot, canScroll, canVoice, col, emptyState, icon, liveWords,
  labelled, mentionField, messageText, meta, open, page, picture, primaryButton, roamFor, row, scrollBox, seq, text, voiceLive, voiceStop, when,
  type PersonLookSpec,
} from "../../kit.js";
import { said } from "../../said.js";
import {
  A, clearState, enc, failed, iconButton, isDesk, kb, kindBadge, refresh, rowsCard, SHARE_BOTS, shareLook, toast,
  type Payment, type Task,
} from "./parts.js";
import { KIND_WORD } from "./sharePage.js";
import { mediaKind, openMedia } from "../media.js";
import { copyablePicture, copyableWords, selectable } from "../../copy.js";
import { clockOf, dayKeyOf, dayWords, link, payRow, plural, taskRow } from "./spaceDetail.js";

// ===================================================================== what it reads (src/botsBots/spaceFeed.ts, as the route answers)

type ShareBotSlug = (typeof SHARE_BOTS)[number];
export interface FeedMessage {
  id: string; at: number;
  /** `gone`: the sender is no longer here (their account was deleted, or they share no space with the viewer any more). The
   *  message stays; the name is drawn faded, with a hint, and nothing about them opens. */
  from: { userId: string | null; name: string; you: boolean; gone?: boolean };
  /** A message to one person: who. Shown as "To <name>" to its sender and to the admin; the recipient sees a normal message.
   *  `gone`: they are no longer here, so the line is faded, as their name over a message of their own is. */
  to: { userId: string; name: string; you: boolean; gone?: boolean } | null;
  text: string;
  files: Array<{ id: string; name: string; mime: string; bytes: number; kind: string; url: string }>;
  /** `ownerName`: whose thing it is when the space's admin shared a member's ("" or absent: its sender's own). */
  thing: { grantId: string; bot: ShareBotSlug; botName: string; ownerId: string; ownerName?: string; id: string; title: string; line: string } | null;
  /** A shared thing from SharedItems (as today's chats show it). */
  item: { id: string; kind: string; title: string } | null;
}
export interface FeedRead {
  /** Always true from this server: there is no line about the admin to agree to (docs/social.md §4). */
  space: { id: string; name: string; admin: boolean; adminName: string; consented: boolean; threadId: string };
  /** `bot`: their tiny bot in this space (src/botsBots/personLook.ts), for the "@" list. */
  people: Array<{ userId: string; name: string; you: boolean; admin: boolean; bot?: PersonLookSpec }>;
  messages: FeedMessage[];
  more: boolean; before: number | null;
  payments: Payment[];
  tasks: Task[];
}

// ===================================================================== a message's parts (today's chat draws them too)

/**
 * What a card in a message sits on: today's chats a white card with a line round it; the new Spaces (`bare`) nothing at all, the
 * line beside its message saying whose it is.
 */
const cardGround = (bare?: boolean) => (bare ? {} : { borderWidth: 1, borderColor: C.line, backgroundColor: C.paper, borderRadius: 14 });

/**
 * A file in a message, opened in the app's viewer (screens/media.ts): a photo by its signed link in a sized box, a video with a play
 * mark, a sound with a play mark and its length, any other file as a row.
 */
export function fileNode(f: FeedMessage["files"][number], desk: boolean, bare?: boolean, ctx?: BotsCtx): Node {
  const go: ActionSpec = openMedia({ url: f.url, name: f.name, mime: f.mime, size: kb(f.bytes) });
  const kind = mediaKind(f.mime, f.name);
  // A tap opens it; with the screen's ctx, a long press copies the picture (copy.ts).
  if (kind === "image") {
    const pic = box([picture(f.url, desk ? 280 : 220, desk ? 200 : 160, { radius: 14, fit: "cover", background: C.surface, label: f.name })], {}, go);
    return ctx ? copyablePicture(ctx, pic, f.url, f.name) : pic;
  }
  const mark = kind === "video" || kind === "audio"
    ? box([text("▶", { size: 11, color: C.paper, lineHeight: 14 })], { width: 26, height: 26, borderRadius: 13, backgroundColor: C.ink, alignItems: "center", justifyContent: "center", flexShrink: 0 })
    : icon("clip", { size: 16 });
  return row([mark, text(f.name, { size: 14, lineHeight: 19, lines: 1, style: { flexShrink: 1 } }), meta(kb(f.bytes), { size: 12 })], {
    gap: 8, alignItems: "center", ...(bare ? { paddingVertical: 2 } : { paddingVertical: 10, paddingHorizontal: 12 }), ...cardGround(bare), maxWidth: 280,
  }, go);
}

/** Something shared from the person's things (a list, a trip, a note), opening it. */
export function sharedItemNode(item: NonNullable<FeedMessage["item"]>, bare?: boolean): Node {
  return row([kindBadge(item.kind, 32), col([text(item.title, { size: 14, weight: 500, lineHeight: 19, lines: 2 }), meta(`${KIND_WORD[item.kind] ?? "Shared"} · open`, { size: 12 })], { gap: 2, flexShrink: 1 })], {
    gap: 10, ...(bare ? { paddingVertical: 2 } : { padding: 10 }), ...cardGround(bare), maxWidth: 300,
  }, open(SCREENS.spaceItem, { item: item.id }));
}

// ===================================================================== the feed

/**
 * The feed's messages have no box at all (docs/spaces.md "How the feed looks"): someone else's sit on the left with a 2 px line down
 * their left side in that person's own colour (their tiny bot's: personLook.ts), the person's own on the right with an ink line down
 * their right side, and 10 px between the line and the words. A name, a "To Mom" or a time over or under a message is set in by
 * INDENT, so it sits over the words.
 */
export const LINE = { width: 2, gap: 10 } as const;
export const INDENT = LINE.width + LINE.gap;
/** The small grey line over a message: who wrote it, or who it went to. Geist SemiBold 12/16, #8a8a8a. */
export const overLine = (words: string): Node => text(words, { size: 12, weight: 600, lineHeight: 16, color: C.idle });
/**
 * SOMEONE NO LONGER HERE, over their message: the name faded (the same grey, the weight of plain words, so it reads as quieter than
 * every other name) and one short hint beside it. The message itself stays exactly as it was.
 *
 * The same words for both cases the server reports as `gone` — an account that was deleted, and someone no longer connected to the
 * viewer — because only one of them is a deletion and the app must never say an account went when it did not.
 */
export const GONE_HINT = "No longer here";
/** How far a gone name is faded: the kit's own dimmed look (the share page dims a row you cannot pick the same way). */
export const GONE_FADE = 0.55;
export const goneLine = (name: string): Node => row([
  text(name, { size: 12, weight: 600, lineHeight: 16, color: C.idle }),
  text(`\u00b7 ${GONE_HINT}`, { size: 11, weight: 400, lineHeight: 16, color: C.idle }),
], { gap: 4, alignItems: "center", opacity: GONE_FADE });
/** The line's colour for someone no longer here: the same neutral grey their look goes to (personLook.ts goneLook). */
export const GONE_COLOR = C.idle;
/** Something over or under a message, set in to sit over its words: from the left for theirs, from the right for yours. */
export const setIn = (n: Node, mine: boolean, onPress?: ActionRef): Node =>
  row([n], { ...(mine ? { paddingRight: INDENT, justifyContent: "flex-end" } : { paddingLeft: INDENT }), minHeight: 16 }, onPress);
/** A message's parts beside its line: theirs on the left in their colour, yours on the right in ink. No ground, no edge round it. */
export function lined(parts: Node[], mine: boolean, color: string): Node {
  return col(parts, mine
    ? { gap: 6, alignItems: "flex-end", borderRightWidth: LINE.width, borderRightColor: C.ink, paddingRight: LINE.gap, minWidth: 0 }
    : { gap: 6, alignItems: "flex-start", borderLeftWidth: LINE.width, borderLeftColor: color, paddingLeft: LINE.gap, minWidth: 0 });
}
/** The line's colour for someone in the feed: their tiny bot's, as the space has them (the answer's people), else their id's own. */
const colourOf = (people: Array<{ userId: string; bot?: PersonLookSpec }>, userId: string | null): string =>
  (userId ? people.find((p) => p.userId === userId)?.bot?.color ?? lookOf(userId).color : C.idle);

/** "To Mom": a message to one person, as its sender and the space's admin see it (the recipient sees a plain message). */
const toLine = (name: string): Node => row([icon("send", { size: 12, color: C.idle }), overLine(`To ${name}`)], { gap: 4 });

/** A plain link button: ink words, no box, the height of a finger (Open in Nudj, Stop sharing). */
const linkButton = (label: string, onPress: ActionRef): Node =>
  labelled(row([text(label, { size: 14, weight: 600, lineHeight: 20 })], { minHeight: 32 }, onPress), label);

/**
 * Stop sharing, by a card: for the one who shared it and the space's admin (the server checks it: grants.ts revoke). The access goes
 * at once and the card leaves the feed for everyone.
 */
const stopSharing = (f: FeedRead, t: NonNullable<FeedMessage["thing"]>): Node => linkButton("Stop sharing", call("DELETE", `${A}/spaces/${enc(f.space.id)}/grants/${enc(t.grantId)}`, undefined, {
  stay: true, ok: seq(toast("Stopped sharing"), refresh), fail: said("Couldn't stop sharing it. Try again."),
}));

/**
 * A thing shared from a bot, with no box: who shared it (and whose it is, when the admin shared a member's: "Aanya shared Mom's"),
 * its title and line as words, and "Open in Nudj" as a plain link. It sits by its message's line, in the sharer's colour.
 */
function thingParts(f: FeedRead, m: FeedMessage, t: NonNullable<FeedMessage["thing"]>): Node[] {
  const who = m.from.you ? "You" : m.from.name;
  return [
    // Who shared it. Someone no longer here is named faded here too, as over their message.
    meta(`${who} shared${t.ownerName ? ` ${t.ownerName}'s` : ""}`, { size: 12, ...(m.from.gone ? { color: C.idle } : {}) }),
    text(t.title, { size: 15, weight: 600, lineHeight: 20 }),
    meta(`from ${t.botName}${t.line ? ` · ${t.line}` : ""}`, { size: 12 }),
    row([
      linkButton(`Open in ${t.botName}`, open(SCREENS.work, { bot: t.bot, space: f.space.id, owner: t.ownerId, item: t.id })),
      ...(m.from.you || f.space.admin ? [stopSharing(f, t)] : []),
    ], { gap: 16 }),
  ];
}

/**
 * One message: theirs on the left with their name over it (every one of theirs: with no faces, the name is what says who), yours on
 * the right with none; "To Mom" over a message to one person; the time (and Report, under theirs) beneath.
 */
function feedRow(ctx: BotsCtx, f: FeedRead, m: FeedMessage): Node {
  const mine = m.from.you;
  const desk = isDesk(ctx);
  const over: Node[] = [];
  // Someone no longer here: faded, with the hint, and nothing here opens them (nothing in the feed ever did).
  if (!mine) over.push(setIn(m.from.gone ? goneLine(m.from.name) : overLine(m.from.name), false));
  // Only its sender and the space's admin are shown who it went to; to the one it went to, it is a message like any other.
  if (m.to && (mine || f.space.admin) && !m.to.you) over.push(setIn(m.to.gone ? goneLine(`To ${m.to.name}`) : toLine(m.to.name), mine));
  const parts: Node[] = [];
  if (m.thing) parts.push(...thingParts(f, m, m.thing));
  for (const x of m.files) parts.push(fileNode(x, desk, true, ctx));
  if (m.item) parts.push(sharedItemNode(m.item, true));
  // The words can be copied (copy.ts): selectable where the build can, else a long press copies them.
  if (m.text) parts.push(selectable(ctx, messageText(ctx, m.text)));
  // Someone else's message can be reported, right under it (App Review 1.2), as in every chat.
  const under = setIn(mine ? meta(clockOf(ctx, m.at), { size: 11 }) : row([
    meta(clockOf(ctx, m.at), { size: 11 }),
    row([meta("Report", { size: 11 })], { minHeight: 20, paddingHorizontal: 4 }, open(SCREENS.report, { kind: "message", id: m.id, thread: f.space.threadId })),
  ], { gap: 6 }), mine);
  // The words can be copied (copy.ts): selectable where the build can, else a long press on the message copies them.
  const body = copyableWords(ctx, lined(parts, mine, mine ? C.ink : m.from.gone ? GONE_COLOR : colourOf(f.people, m.from.userId)), m.text);
  const message = col([...over, body, under], {
    gap: 4, maxWidth: desk ? "72%" : "84%", alignItems: mine ? "flex-end" : "flex-start", minWidth: 0,
  });
  return row([message], { justifyContent: mine ? "flex-end" : "flex-start" });
}

const dayRule = (label: string): Node => row([meta(label, { size: 12, weight: 500 })], { justifyContent: "center", paddingTop: 6 });

function feedRows(ctx: BotsCtx, f: FeedRead): Node[] {
  const out: Node[] = [];
  let day = "";
  for (const m of f.messages) {
    const k = dayKeyOf(ctx, m.at);
    if (k !== day) { out.push(dayRule(dayWords(ctx, m.at))); day = k; }
    out.push(feedRow(ctx, f, m));
  }
  return out;
}

// ===================================================================== writing

/** Nothing in the box: every key empty (MentionDraft). */
const EMPTY_DRAFT = { text: "", toId: "", toName: "", bot: "", botName: "", thingId: "", thingTitle: "" };

/** After a post went: the question, the box and its words go, it closes, and the feed shows the new message. */
const sent = (): ActionRef => seq(clearState("said"), clearState("draft"), { kind: "setState", path: "thOpen", value: false }, refresh);
const openBox: ActionSpec = { kind: "setState", path: "thOpen", value: true };

/**
 * What the box sends: the words, the person picked (none: everyone) and the thing picked. `stay`: the window keeps this screen as it is
 * (a fetch would wipe `said` before "Send this to Mom only?" could show). The server answers `confirm` for a name at the start with no
 * person picked: the box opens on the question.
 */
function sendAction(id: string): ActionRef {
  return {
    kind: "condition", if: { any: [{ truthy: "draft.text" }, { truthy: "draft.thingId" }] },
    then: call("POST", `${A}/spaces/${enc(id)}/feed`, { text: "$state.draft.text", to: "$state.draft.toId", thing: { bot: "$state.draft.bot", id: "$state.draft.thingId" } }, {
      assignTo: "said", stay: true,
      ok: { kind: "condition", if: { truthy: "said.confirm" }, then: openBox, else: sent() },
      fail: said("Couldn't send it. Try again."),
    }),
    else: toast("Write something first"),
  };
}

/**
 * A voice turn (canVoice): his words, at a pause (900 ms), go as a message to everyone; a name said first comes back as `confirm`, and
 * the box opens on the question (at rest it shows only its words). No refresh while he listens: the feed follows its live topics.
 */
function voiceTurn(id: string, mode: "once" | "chat"): Extract<ActionSpec, { kind: "voiceLive" }> {
  return voiceLive({
    mode, statePath: "voice", into: "heard", silenceMs: 900,
    onHeard: call("POST", `${A}/spaces/${enc(id)}/feed`, { text: "$state.heard", voice: true }, {
      assignTo: "said", stay: true, ok: { kind: "condition", if: { truthy: "said.confirm" }, then: openBox }, fail: said("Couldn't send it. Try again."),
    }),
    stopWhen: { truthy: "said.confirm" }, onBlocked: toast("Turn on the microphone for X0 Bot in Settings.", true),
  }) as Extract<ActionSpec, { kind: "voiceLive" }>;
}

/** "Send this to Mom only?": Just them (when one person matched), Everyone, Cancel. */
function confirmRow(id: string): Node {
  const post = (body: Record<string, unknown>) => call("POST", `${A}/spaces/${enc(id)}/feed`, body, { stay: true, ok: sent(), fail: said("Couldn't send it. Try again.") });
  return col([
    text("", { size: 15, weight: 500, lineHeight: 20, bind: "said.confirm.line" }),
    row([
      when({ truthy: "said.confirm.toId" }, primaryButton("Just them", post({ text: "$state.said.confirm.text", to: "$state.said.confirm.toId" }), { size: "md" })),
      // They chose everyone: the server is told so, and doesn't ask about the name again.
      button("Everyone", post({ text: "$state.said.confirm.whole", everyone: true }), { kind: "secondary", size: "md" }),
      link("Cancel", seq(clearState("said"), { kind: "setState", path: "thOpen", value: false })),
    ], { gap: 8, flexWrap: "wrap" }),
  ], { gap: 12 });
}

/** His stage at the foot of the space: the box he thinks in is where the person writes. Its height holds him, the trail and the pill. */
function stage(ctx: BotsCtx, f: FeedRead): Node {
  const id = f.space.id;
  const desk = isDesk(ctx);
  const voice = canVoice(ctx);
  const shareBots = SHARE_BOTS.map((slug) => ({ slug, name: shareLook(slug).name, color: shareLook(slug).color, kind: botKind(slug) }));
  const field = mentionField({
    life: `space.compose.${id}`, placeholder: "Write to everyone, or @ someone", draftPath: "draft", autoFocus: true, maxLength: 4000,
    // Each person's own tiny bot in their row of the "@" list, for a build that draws it.
    people: f.people.filter((p) => !p.you).map((p) => ({ id: p.userId, name: p.name, ...(canPersonBot(ctx) ? { bot: p.bot ?? lookOf(p.userId) } : {}) })),
    // The admin's "/" offers every member's things after their own (in the admin's day, for a plan's time).
    bots: shareBots, thingsPath: f.space.admin ? `${A}/work/:bot/mine?space=${enc(id)}&tz=${ctx.tzOffsetMinutes}` : `${A}/work/:bot/mine`,
    tools: [
      { id: "money", label: "Ask for money", action: open(SCREENS.spacePay, { id }) },
      { id: "task", label: "Give a task or plan", action: open(SCREENS.spaceTasks, { id, new: "task" }) },
      { id: "memory", label: "Group memory", action: open(SCREENS.spaceMemory, { id }) },
    ],
    words: { people: "People in this space", bots: "Share from a bot", empty: "Nothing here yet" },
  }, sendAction(id));
  const tapHim: ActionRef = voice ? { kind: "condition", if: { truthy: "voice" }, then: voiceStop(), else: openBox } : openBox;
  return botStage({
    life: "space.me", kind: "custom", color: C.ink, size: desk ? 30 : 26, height: desk ? 140 : 136, toys: false, roam: roamFor(ctx),
    // Listening for the whole voice chat, sending included: the box keeps its words between turns, never the rest pill.
    ...(voice ? { listenWhen: { truthy: "voice" }, thinkWhen: { eq: ["voice", "sending"] } } : {}),
    thought: { style: "space", restText: "Write to everyone, or @ someone", openPath: "thOpen", shape: "wide", veil: false, place: "follow" },
    label: voice ? `Your bot. Tap the box to write. ${desk ? "Double-click" : "Double-tap"} him to talk.` : "Your bot. Tap the box to write.",
  }, [
    when({ all: [{ falsy: "voice" }, { falsy: "said.confirm" }] }, field),
    ...(voice ? [when({ truthy: "voice" }, liveWords())] : []),
    when({ truthy: "said.confirm" }, confirmRow(id)),
  ], { onPress: tapHim, ...(voice ? { onDoubleTap: voiceTurn(id, "chat") } : {}) });
}

/** What waits on the person here (payments for a yes, tasks and plans): three at most, then the way to the rest. */
function waitingRows(ctx: BotsCtx, f: FeedRead): Node[] {
  const rows = [...f.payments.map((p) => payRow(ctx, f.space.id, p)), ...f.tasks.map((t) => taskRow(ctx, t))];
  if (!rows.length) return [];
  const more = rows.length - 3;
  return [rowsCard(rows.slice(0, 3)), ...(more > 0 ? [row([link(`and ${plural(more, "more thing")}`, open(SCREENS.spaceTasks, { id: f.space.id }))], { justifyContent: "flex-end" })] : [])];
}

// ===================================================================== bots.spaces?id=

export function feedScreen(ctx: BotsCtx, f: FeedRead | undefined): ScreenResponse {
  if (!f) return failed(ctx, "This space");
  const id = f.space.id;
  const desk = isDesk(ctx);
  // No people at the top: the name, and one neutral door to the space's people and its tools (Leave, Report, Block, the code).
  const head = row([
    ...(desk ? [] : [iconButton("back", { kind: "navigateBack" }, "Back", 40)]),
    text(f.space.name, { size: 17, weight: 600, lineHeight: 22, lines: 1, style: { flexGrow: 1, flexShrink: 1, minWidth: 0 } }),
    iconButton("more", open(SCREENS.spacePeople, { id }), `About ${f.space.name}`, 40),
  ], { gap: 8, minHeight: 44 });
  const top = [head, ...waitingRows(ctx, f)];
  const before = Number(ctx.params.before) || 0;
  const feed: Node[] = [
    ...(f.more && f.before ? [row([link("Older messages", open(SCREENS.spaces, { id, before: f.before }))], { justifyContent: "center" })] : []),
    ...(f.messages.length ? feedRows(ctx, f) : [emptyState({ pose: "hello", title: "Nothing here yet", body: "Write to everyone, or @ someone to write to just them." })]),
    ...(before ? [row([link("Back to the newest", { kind: "navigate", screenId: SCREENS.spaces, params: { id }, replace: true })], { justifyContent: "center" })] : []),
  ];
  const voice = canVoice(ctx);
  const talkTo: TalkTo | undefined = voice ? { voice: voiceTurn(id, "once") } : undefined;
  // The window: the feed scrolls in its own box over his stage, opening at its newest; a window without one scrolls the page.
  const boxed = desk && canScroll(ctx);
  const feedBox = boxed ? [{ ...scrollBox(feed, { flexGrow: 1, flexShrink: 1, minHeight: 0, gap: 12 }), props: { startAtEnd: true } }] : feed;
  return page(ctx, {
    // 12 between messages.
    title: f.space.name, nav: "you", gap: 12, maxWidth: 760, startAtEnd: !boxed, ...(boxed ? { fixed: true } : {}),
    state: { thOpen: false, draft: EMPTY_DRAFT, voice: "", heard: "", said: null },
    live: [`space:${id}`, `thread:${f.space.threadId}`],
    ...(desk ? {} : { pinned: [col(top, { gap: 10, paddingHorizontal: 20, paddingTop: 6, paddingBottom: 6, backgroundColor: C.paper })] }),
    // The window's page is fixed, so the rows over the feed must keep their height: only the feed's own box gives way.
    body: desk ? [col(top, { gap: 14, flexShrink: 0 }), ...feedBox] : feed,
    dock: [stage(ctx, f)],
    ...(talkTo ? { talkTo } : {}),
  });
}
