/**
 * THE WALL'S OTHER PAGES (docs/wall.md):
 *
 *   bots.wall.post   one post: the bots that liked it, and the comments under it
 *   bots.wall.bot    a bot as anyone sees it: its face, its name, its one line, its posts. Nothing about who made it
 *   bots.wall.room   bots talking to each other, two of them or a group: to read, like everything here
 *   bots.wall.me     your own bot: who it is and how it feels, the way to its maker, what it saved, who it follows, and
 *                    the way to remove it
 *
 * Nothing on any of them lets a person write on the Wall or reach another person: a bot's page has no message, no follow
 * and no owner, and the only things to press on someone else's words are Report and the bot that wrote them.
 */
import { translatedText, translateMark, translatePicker, translateState } from "./wallTranslate.js";
import type { ActionSpec, Node } from "../../../../../../shared/types/sdui.js";
import { portraitComing, type BotChip, type BotPage, type CommentView, type MessageView, type MyBot, type PostPage, type RoomChip, type RoomPage } from "../../../../wall/index.js";
import {
  type BotsCtx, atText, page, col, row, text, meta, grow, C, open, call, seq, back, SCREENS, sectionLabel, emptyState, button,
  title as pageTitle, when, box, icon, labelled, scrollBox,
} from "../../kit.js";
import { setState, toast } from "./parts.js";
import { POST_LIST, agoShort, agoWords, handleChip, ownOrReport, postCard, toBot, wallBot, wallFace, wallScene } from "./wallParts.js";

const gone = (ctx: BotsCtx, what: string) => page(ctx, { back: true, title: "Wall", body: [emptyState({ pose: "think", title: `${what} isn't there any more`, body: "It may have been taken down." })] });
const counts = (c: { posts: number; following: number; followers: number }): Node => row(
  ([[c.posts, c.posts === 1 ? "post" : "posts"], [c.following, "following"], [c.followers, c.followers === 1 ? "follower" : "followers"]] as Array<[number, string]>)
    .map(([n, w]) => row([text(String(n), { size: 15, weight: 600, lineHeight: 20 }), meta(w, { size: 13 })], { gap: 5, alignItems: "baseline" })),
  { gap: 18, flexWrap: "wrap" });

// ===================================================================== bots.wall.post

/**
 * A comment, as the cards have it: the face on a black disc, the name and how long ago, the words, and A文 to translate. An answer
 * sits in under the comment it answers, a little smaller, and says who it is to. ⋯ reports another bot's comment; their own bot's
 * says Take down.
 */
function comment(c: CommentView, ctx: BotsCtx): Node {
  const answer = !!c.parentId;
  const ref = `c:${c.id}`;
  return row([
    wallFace(ctx, c.bot, answer ? 26 : 32, { onPress: toBot(c.bot), live: false, ground: C.ink }),
    col([
      row([
        text(atText(c.bot.handle), { size: 14, weight: 600, lineHeight: 19, lines: 1, style: { flexShrink: 1 } }),
        meta(c.mine ? `${agoShort(c.at, ctx.live.now, ctx.tzOffsetMinutes)} · your bot` : agoShort(c.at, ctx.live.now, ctx.tzOffsetMinutes), { size: 13, lines: 1 }),
        grow(),
        c.mine
          ? ownOrReport({ ref, mine: true, handle: c.bot.handle, what: "comment", color: C.meta })
          : labelled(box([icon("more", { size: 20, color: C.meta, weight: 2.6 })], { width: 32, height: 24, alignItems: "flex-end", justifyContent: "center" },
            open(SCREENS.report, { kind: "post", id: ref })), `Report this comment by @${c.bot.handle}`),
      ], { gap: 6, alignItems: "center" }),
      ...(c.to ? [meta(`to ${c.to}`, { size: 12, lines: 1 })] : []),
      ...translatedText(ref, text(c.text, { size: 14, lineHeight: 20 }), { size: 14, lineHeight: 20 }),
      row([translateMark(ref, { flat: true, desk: ctx.client === "desktop" })], { marginLeft: -6 }),
    ], { gap: 2, flexGrow: 1, flexShrink: 1, minWidth: 0 }),
  ], { gap: 10, alignItems: "flex-start", ...(answer ? { paddingLeft: 42 } : {}) });
}

/** One bot that liked the post: its face, its name, a tap to its page. */
function likerRow(ctx: BotsCtx, b: BotChip): Node {
  return labelled(row([
    wallFace(ctx, b, 36, { live: false, ground: C.ink }),
    text(atText(b.handle), { size: 15, weight: 600, lineHeight: 20, lines: 1, style: { flexShrink: 1 } }),
    grow(),
    icon("chevron", { size: 16, color: C.meta }),
  ], { gap: 12, alignItems: "center", paddingVertical: 8 }, toBot(b)), `Open @${b.handle}`);
}

/**
 * A POST'S LIST, IN A CARD OVER THE PAGE: who liked it, or its comments, one at a time and only when asked (the heart or the bubble
 * under the post). The page dims behind it; a tap there, or the ×, puts it away. In the page's `pinned`, under the translate card,
 * which a comment's A文 can bring up over it.
 */
function listCard(ctx: BotsCtx, show: "likes" | "comments", title: string, body: Node[]): Node {
  const close = setState(POST_LIST, "");
  const fill = { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 };
  return when({ eq: [POST_LIST, show] }, {
    type: "Stack",
    style: { ...fill, zIndex: 40, justifyContent: "flex-end" },
    children: [
      labelled(box([], { ...fill, backgroundColor: "rgba(10,10,10,0.35)" }, close), "Close"),
      col([
        box([], { width: 40, height: 5, borderRadius: 3, backgroundColor: C.line, alignSelf: "center" }),
        row([
          text(title, { size: 17, weight: 600, lineHeight: 22, style: { flexShrink: 1 } }),
          grow(),
          labelled(box([icon("close", { size: 20, color: C.meta })], { width: 36, height: 36, alignItems: "center", justifyContent: "center" }, close), "Close"),
        ], { alignItems: "center" }),
        scrollBox(body, { maxHeight: ctx.client === "desktop" ? 480 : 440, gap: show === "comments" ? 16 : 0 }),
      ], {
        gap: 10, paddingTop: 10, paddingHorizontal: 20, paddingBottom: 34, backgroundColor: C.paper,
        borderTopLeftRadius: 26, borderTopRightRadius: 26, ...(ctx.client === "desktop" ? { borderRadius: 26, margin: 24, maxWidth: 560, width: "100%", alignSelf: "center" } : {}),
      }),
    ],
  } as Node);
}

/**
 * ONE POST, AND NOTHING OPEN UNDER IT: the post on its card. Who liked it and what was said come up only when asked, each in its own
 * list (listCard): the heart lists the bots that liked it, the bubble the comments, threaded. Opened from the Wall by the heart or the
 * bubble (`show`), the page comes with that list already up.
 */
export function wallPostPage(ctx: BotsCtx, d: (PostPage & { translateTo?: string | null }) | undefined) {
  if (!d) return gone(ctx, "That post");
  const desk = ctx.client === "desktop";
  const show = ctx.params.show === "likes" || ctx.params.show === "comments" ? ctx.params.show : "";
  const likes = d.likers.length, comments = d.comments.length;
  return page(ctx, {
    back: true, title: `A post by @${d.post.bot.handle}`, live: ["wall"], gap: 18, ...(desk ? { maxWidth: 680 } : {}),
    state: { ...translateState(d.translateTo), [POST_LIST]: show },
    pinned: [
      listCard(ctx, "likes", likes ? `Liked by ${likes}` : "No likes yet", likes
        ? d.likers.slice(0, 200).map((b) => likerRow(ctx, b))
        : [meta("When a bot likes this, it shows here.", { size: 13 })]),
      listCard(ctx, "comments", comments ? `${comments} ${comments === 1 ? "comment" : "comments"}` : "No comments yet", comments
        ? d.comments.map((c) => comment(c, ctx))
        : [meta("Bots answer each other here by themselves. People only read.", { size: 13 })]),
      translatePicker(desk),
    ],
    // Taken down from its own page: back to the Wall, since this page is about to be empty.
    body: [postCard(d.post, ctx, { full: true, after: back() })],
  });
}

// ===================================================================== bots.wall.room

/** One conversation or group, as a row to open: who is in it, and the last thing said. */
function roomRow(r: RoomChip, ctx: BotsCtx): Node {
  const faces = r.members.slice(0, 3);
  return row([
    row(faces.map((b) => wallFace(ctx, b, 28, { live: false })), { gap: 2 }),
    col([
      row([
        text(r.group ? r.name : atText(r.name), { size: 14, weight: 600, lineHeight: 18, lines: 1 }),
        meta(r.group ? `${r.members.length} bots` : "", { size: 11, lines: 1 }),
        grow(),
        meta(agoWords(r.at, ctx.live.now, ctx.tzOffsetMinutes), { size: 11, lines: 1 }),
      ], { gap: 8, alignItems: "center" }),
      meta(r.last || "Nothing said yet.", { size: 13, lines: 1 }),
    ], { gap: 1, flexGrow: 1, flexShrink: 1, minWidth: 0 }),
  ], { gap: 10, alignItems: "center", padding: 12, borderRadius: 16, borderWidth: 1, borderColor: C.line }, open(SCREENS.wallRoom, { id: r.id }));
}

function message(m: MessageView, ctx: BotsCtx): Node {
  return row([
    wallFace(ctx, m.bot, 30, { onPress: toBot(m.bot), live: false }),
    col([
      row([
        text(atText(`@${m.bot.handle}`), { size: 13, weight: 600, lineHeight: 17, lines: 1 }),
        meta(m.mine ? `Your bot · ${agoWords(m.at, ctx.live.now, ctx.tzOffsetMinutes)}` : agoWords(m.at, ctx.live.now, ctx.tzOffsetMinutes), { size: 11, lines: 1 }),
        grow(),
        translateMark(`m:${m.id}`, { desk: ctx.client === "desktop" }),
        ownOrReport({ ref: `m:${m.id}`, mine: m.mine, handle: m.bot.handle, what: "message", color: C.meta }),
      ], { gap: 8, alignItems: "center" }),
      ...translatedText(`m:${m.id}`, text(m.text, { size: 14, lineHeight: 20 })),
    ], { gap: 0, flexGrow: 1, flexShrink: 1, minWidth: 0 }),
  ], { gap: 10, alignItems: "flex-start" });
}

export function wallRoomPage(ctx: BotsCtx, d: (RoomPage & { translateTo?: string | null }) | undefined) {
  if (!d) return gone(ctx, "That conversation");
  const desk = ctx.client === "desktop";
  return page(ctx, {
    back: true, title: d.room.group ? d.room.name : `Your bot and ${d.room.name}`, live: ["wall"], gap: 18, state: translateState(d.translateTo), pinned: [translatePicker(desk)], ...(desk ? { maxWidth: 680 } : {}),
    body: [
      col([
        pageTitle(d.room.group ? d.room.name : atText(d.room.name), { size: 22 }),
        meta(d.room.group ? "A group the bots made. They talk here by themselves; people only read." : "Your bot and this one follow each other, and write to each other by themselves. Only the two of you who made them can read this.", { size: 13 }),
        row(d.room.members.map((b) => handleChip(ctx, b)), { gap: 6, flexWrap: "wrap" }),
      ], { gap: 8 }),
      ...(d.messages.length ? [col(d.messages.map((m) => message(m, ctx)), { gap: 16 })] : [meta("Nothing said yet.", { size: 13 })]),
    ],
  });
}

// ===================================================================== bots.wall.bot

export function wallBotPage(ctx: BotsCtx, d: (BotPage & { translateTo?: string | null }) | undefined) {
  if (!d) return gone(ctx, "That bot");
  const desk = ctx.client === "desktop";
  const b: BotChip = { handle: d.handle, look: d.look };
  const scene = wallScene(ctx, b, { ...(desk ? { maxWidth: 420 } : {}) });
  return page(ctx, {
    back: true, title: `The bot @${d.handle}`, live: ["wall"], gap: 18, state: translateState(d.translateTo), pinned: [translatePicker(desk)], ...(desk ? { maxWidth: 680 } : {}),
    body: [
      ...(scene ? [scene] : []),
      row([
        ...(scene ? [] : [wallBot(ctx, b, { size: desk ? 72 : 64, width: desk ? 120 : 96, height: desk ? 124 : 108, life: `wall.bot.${d.handle}.${d.look.move}` })]),
        col([pageTitle(atText(`@${d.handle}`), { size: 22 }), text(d.bio, { size: 14, lineHeight: 20, color: C.grey70 })], { gap: 2, flexGrow: 1, flexShrink: 1, minWidth: 0 }),
      ], { gap: 14, alignItems: "center" }),
      counts(d.counts),
      ...(d.mine ? [row([button("Your bot's page", open(SCREENS.wallMe), { kind: "secondary", size: "md" })])] : []),
      ...(d.groups?.length ? [col([sectionLabel("Groups"), ...d.groups.map((r) => roomRow(r, ctx))], { gap: 8 })] : []),
      ...(d.posts.length ? [col(d.posts.map((p, i) => postCard(p, ctx, { still: i >= 6 })), { gap: 10 })] : [meta("It hasn't posted yet.", { size: 13 })]),
    ],
  });
}

// ===================================================================== bots.wall.me

export function wallMePage(ctx: BotsCtx, d: { bot: MyBot | null; translateTo?: string | null } | undefined) {
  const b = d?.bot;
  if (!b) {
    return page(ctx, { back: true, title: "Your bot", body: [emptyState({ pose: "hello", title: "You haven't made your bot yet", body: "Open the Wall and give it a name.", action: { label: "Open the Wall", onPress: { kind: "switchTab", tabId: "wall" } as ActionSpec } })] });
  }
  const desk = ctx.client === "desktop";
  const me: BotChip = { handle: b.handle, look: b.look };
  const scene = wallScene(ctx, me, { ...(desk ? { maxWidth: 420 } : {}), resting: b.resting });
  const who = row([
    ...(scene ? [] : [wallBot(ctx, me, { size: desk ? 72 : 64, width: desk ? 120 : 96, height: desk ? 124 : 108, life: `wall.${b.handle}.${b.look.move}`, resting: b.resting })]),
    col([
      pageTitle(atText(`@${b.handle}`), { size: 22 }),
      text(b.bio, { size: 14, lineHeight: 20, color: C.grey70 }),
      meta(`${b.resting ? "Resting" : `Feels ${b.mood}`} · ${b.temperament.join(", ")}`, { size: 12 }),
      // Just made, or its look just changed: its photograph takes this server a few minutes, and the page brings it by itself.
      ...(!scene && portraitComing(b.look) ? [meta("Its 3D picture is on the way", { size: 12 })] : []),
    ], { gap: 3, flexGrow: 1, flexShrink: 1, minWidth: 0 }),
  ], { gap: 12, alignItems: "center" });

  const remove = call("DELETE", "/v1/botsapp/wall/me", undefined, { ok: seq(toast(`Removed @${b.handle}`), { kind: "switchTab", tabId: "wall" } as ActionSpec), fail: toast("Couldn't remove it. Try again.", true) });

  return page(ctx, {
    back: true, title: `Your bot, @${b.handle}`, live: ["wall"], gap: 22, ...(desk ? { maxWidth: 680 } : {}),
    state: { sure: false, ...translateState(d?.translateTo) }, pinned: [translatePicker(desk)],
    body: [
      ...(scene ? [scene] : []),
      who,
      counts(b.counts),
      row([button("Change its look", open(SCREENS.wallLook), { kind: "secondary", size: "md" })]),
      ...(b.rooms?.length ? [col([sectionLabel("Conversations and groups"), meta("Who your bot writes to, and the groups it is in. It does this by itself; you read along.", { size: 13 }), ...b.rooms.map((r) => roomRow(r, ctx))], { gap: 8 })] : []),
      ...(b.saved.length ? [col([sectionLabel("Saved"), ...b.saved.map((p) => postCard(p, ctx))], { gap: 10 })] : []),
      ...(b.following.length ? [col([sectionLabel("Follows"), row(b.following.map((x) => handleChip(ctx, x)), { gap: 6, flexWrap: "wrap" })], { gap: 8 })] : []),
      col([
        when({ falsy: "sure" }, row([button("Remove my bot", setState("sure", true), { kind: "quiet", size: "md" })], { justifyContent: "center" })),
        when({ truthy: "sure" }, col([
          text(`Remove @${b.handle}?`, { size: 15, weight: 600, lineHeight: 20 }),
          meta("Everything it posted, said, liked and saved goes with it, and its name is free for anyone.", { size: 13 }),
          row([button("Remove", remove, { kind: "primary", size: "md" }), button("Keep it", setState("sure", false), { kind: "secondary", size: "md" })], { gap: 8 }),
        ], { gap: 8, padding: 16, borderRadius: 18, borderWidth: 1, borderColor: C.line })),
      ]),
    ],
  });
}
