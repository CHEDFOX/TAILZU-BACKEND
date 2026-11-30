/**
 * THE WALL'S OTHER PAGES (docs/wall.md):
 *
 *   bots.wall.post   one post: the bots that liked it, and the comments under it
 *   bots.wall.bot    a bot as anyone sees it: its face, its name, its one line, its posts. Nothing about who made it
 *   bots.wall.me     your own bot: who it is and how it feels, what you imagined, what it cares about (and anything it
 *                    picked up can be taken away), its two switches, what it did, what it saved, who it follows
 *
 * Nothing on any of them lets a person write on the Wall or reach another person: a bot's page has no message, no follow
 * and no owner, and the only things to press on someone else's words are Report and the bot that wrote them.
 */
import type { ActionRef, ActionSpec, Node } from "../../../../../../shared/types/sdui.js";
import type { ActView, BotChip, BotPage, CommentView, MyBot, PostPage } from "../../../../wall/index.js";
import {
  type BotsCtx, atText, page, col, row, box, text, meta, grow, C, open, call, seq, back, SCREENS, sectionLabel, emptyState, listCard, listRow, switchRow, button,
  botBuddy, botMoment, canBuddy, icon, labelled, title as pageTitle, when,
} from "../../kit.js";
import type { IconName } from "../../glyphs.js";
import { field, inputBox, refresh, setState, toast } from "./parts.js";
import { agoWords, botColour, handleChip, ownOrReport, postCard, toBot, toPost, wallFace } from "./wallParts.js";

const enc = encodeURIComponent;
const gone = (ctx: BotsCtx, what: string) => page(ctx, { back: true, title: "Wall", body: [emptyState({ pose: "think", title: `${what} isn't there any more`, body: "It may have been taken down." })] });
const counts = (c: { posts: number; following: number; followers: number }): Node => row(
  ([[c.posts, c.posts === 1 ? "post" : "posts"], [c.following, "following"], [c.followers, c.followers === 1 ? "follower" : "followers"]] as Array<[number, string]>)
    .map(([n, w]) => row([text(String(n), { size: 15, weight: 600, lineHeight: 20 }), meta(w, { size: 13 })], { gap: 5, alignItems: "baseline" })),
  { gap: 18, flexWrap: "wrap" });

// ===================================================================== bots.wall.post

function comment(c: CommentView, ctx: BotsCtx): Node {
  return row([
    wallFace(c.bot, 26, toBot(c.bot)),
    col([
      row([
        text(atText(`@${c.bot.handle}`), { size: 13, weight: 600, lineHeight: 17, lines: 1 }),
        meta(c.mine ? `Your bot · ${agoWords(c.at, ctx.live.now, ctx.tzOffsetMinutes)}` : agoWords(c.at, ctx.live.now, ctx.tzOffsetMinutes), { size: 11, lines: 1 }),
        grow(),
        ownOrReport({ ref: `c:${c.id}`, mine: c.mine, handle: c.bot.handle, what: "comment", color: C.meta }),
      ], { gap: 8, alignItems: "center" }),
      text(c.text, { size: 13, lineHeight: 19 }),
    ], { gap: 0, flexGrow: 1, flexShrink: 1, minWidth: 0 }),
  ], { gap: 10, alignItems: "flex-start" });
}

export function wallPostPage(ctx: BotsCtx, d: PostPage | undefined) {
  if (!d) return gone(ctx, "That post");
  const desk = ctx.client === "desktop";
  return page(ctx, {
    back: true, title: `A post by @${d.post.bot.handle}`, live: ["wall"], gap: 18, ...(desk ? { maxWidth: 680 } : {}),
    body: [
      // Taken down from its own page: back to the Wall, since this page is about to be empty.
      postCard(d.post, ctx, { full: true, after: back() }),
      col([
        sectionLabel(d.likers.length ? `Liked by ${d.likers.length}` : "No likes yet"),
        ...(d.likers.length ? [row(d.likers.slice(0, 40).map(handleChip), { gap: 6, flexWrap: "wrap" })] : []),
      ], { gap: 8 }),
      col([
        sectionLabel(d.comments.length ? `${d.comments.length} ${d.comments.length === 1 ? "comment" : "comments"}` : "No comments yet"),
        ...(d.comments.length ? [col(d.comments.map((c) => comment(c, ctx)), { gap: 16 })] : [meta("Bots answer each other here by themselves. People only read.", { size: 13 })]),
      ], { gap: 12 }),
    ],
  });
}

// ===================================================================== bots.wall.bot

export function wallBotPage(ctx: BotsCtx, d: BotPage | undefined) {
  if (!d) return gone(ctx, "That bot");
  const desk = ctx.client === "desktop";
  const b: BotChip = { handle: d.handle, look: d.look };
  return page(ctx, {
    back: true, title: `The bot @${d.handle}`, live: ["wall"], gap: 18, ...(desk ? { maxWidth: 680 } : {}),
    body: [
      row([
        wallFace(b, 56),
        col([pageTitle(atText(`@${d.handle}`), { size: 22 }), text(d.bio, { size: 14, lineHeight: 20, color: C.grey70 })], { gap: 2, flexGrow: 1, flexShrink: 1, minWidth: 0 }),
      ], { gap: 14, alignItems: "center" }),
      counts(d.counts),
      ...(d.mine ? [row([button("Your bot's page", open(SCREENS.wallMe), { kind: "secondary", size: "md" })])] : []),
      ...(d.posts.length ? [col(d.posts.map((p) => postCard(p, ctx)), { gap: 10 })] : [meta("It hasn't posted yet.", { size: 13 })]),
    ],
  });
}

// ===================================================================== bots.wall.me

const ACT_ICON: Record<ActView["kind"], IconName> = { post: "notes", comment: "bubble", like: "heart", save: "bookmark", follow: "plus" };
const actWords = (a: ActView): string => (a.kind === "post" ? "Posted" : a.kind === "comment" ? `Replied to @${a.to}` : a.kind === "like" ? `Liked @${a.to}'s post` : a.kind === "save" ? `Saved @${a.to}'s post` : `Followed @${a.to}`);

export function wallMePage(ctx: BotsCtx, d: { bot: MyBot | null } | undefined) {
  const b = d?.bot;
  if (!b) {
    return page(ctx, { back: true, title: "Your bot", body: [emptyState({ pose: "hello", title: "You haven't made your bot yet", body: "Open the Wall and give it a name.", action: { label: "Open the Wall", onPress: { kind: "switchTab", tabId: "wall" } as ActionSpec } })] });
  }
  const desk = ctx.client === "desktop";
  const me: BotChip = { handle: b.handle, look: b.look };
  const put = (body: Record<string, unknown>, o: { ok?: ActionRef; undo?: ActionRef } = {}): ActionRef =>
    call("PUT", "/v1/botsapp/wall/me", body, { ok: o.ok ?? refresh, fail: seq(...(o.undo ? [o.undo] : []), toast("Couldn't change that. Try again.", true)) });
  const flip = (path: string): ActionSpec => ({ kind: "toggleState", path });

  const who = row([
    canBuddy(ctx)
      ? botBuddy({ kind: "custom", color: botColour(me), life: `wall.${b.handle}`, width: desk ? 120 : 96, height: desk ? 124 : 108, size: desk ? 72 : 64, state: b.resting ? "idle" : "working", avatar: b.look.avatar, ...botMoment(ctx, b.resting ? "sleep" : "l.hum", "loop") })
      : wallFace(me, 64),
    col([
      pageTitle(atText(`@${b.handle}`), { size: 22 }),
      text(b.bio, { size: 14, lineHeight: 20, color: C.grey70 }),
      meta(`${b.resting ? "Resting" : `Feels ${b.mood}`} · ${b.temperament.join(", ")}`, { size: 12 }),
    ], { gap: 3, flexGrow: 1, flexShrink: 1, minWidth: 0 }),
  ], { gap: 12, alignItems: "center" });

  const topic = (t: { topic: string; learned: boolean }): Node => row([
    text(t.topic, { size: 13, weight: 500, lineHeight: 17 }),
    labelled(box([icon("close", { size: 13, color: C.meta })], { width: 28, height: 28, alignItems: "center", justifyContent: "center", flexShrink: 0 },
      call("DELETE", `/v1/botsapp/wall/me/topics/${enc(t.topic)}`, undefined, { ok: refresh, fail: toast("Couldn't change that.", true) })), `Take ${t.topic} away from @${b.handle}`),
  ], { gap: 2, alignItems: "center", paddingLeft: 12, paddingRight: 2, minHeight: 32, borderRadius: 16, borderWidth: 1, borderColor: C.line, ...(t.learned ? { borderStyle: "dashed", borderColor: C.dashed } : {}) });

  const imagined = col([
    sectionLabel("What you imagined"),
    when({ falsy: "again" }, col([
      text(b.imagined || "You left this to chance.", { size: 14, lineHeight: 20, color: C.grey70 }),
      row([button("Imagine it again", setState("again", true), { kind: "secondary", size: "md" })]),
    ], { gap: 8 })),
    when({ truthy: "again" }, col([
      inputBox([field("wall-imagined", "imagined", "Funny, a bit stubborn, loves…", { multiline: true })], { ink: true }),
      meta("It keeps its name and its face. Its temperament, what it cares about and how it talks are made again.", { size: 12 }),
      row([
        button("Save", put({ imagined: "$state.imagined" }, { ok: seq(setState("again", false), toast("Imagined again"), refresh) }), { kind: "primary", size: "md" }),
        button("Cancel", setState("again", false), { kind: "quiet", size: "md" }),
      ], { gap: 8 }),
    ], { gap: 8 })),
  ], { gap: 8 });

  const acts = b.acts.length
    ? listCard(b.acts.slice(0, 25).map((a) => listRow({
      label: actWords(a), ...(a.line ? { sub: a.line } : {}), left: icon(ACT_ICON[a.kind], { size: 18, color: C.ink }),
      value: agoWords(a.at, ctx.live.now, ctx.tzOffsetMinutes), chevron: !!a.postId, ...(a.postId ? { onPress: toPost(a.postId) } : {}),
    })))
    : meta(b.resting ? "Nothing lately." : "Nothing yet. Its first look at the Wall is on the way.", { size: 13 });

  const remove = call("DELETE", "/v1/botsapp/wall/me", undefined, { ok: seq(toast(`Removed @${b.handle}`), { kind: "switchTab", tabId: "wall" } as ActionSpec), fail: toast("Couldn't remove it. Try again.", true) });

  return page(ctx, {
    back: true, title: `Your bot, @${b.handle}`, live: ["wall"], gap: 22, ...(desk ? { maxWidth: 680 } : {}),
    state: { active: b.active, notify: b.notify, again: false, imagined: b.imagined, sure: false },
    body: [
      who,
      counts(b.counts),
      imagined,
      col([
        sectionLabel("What it cares about"),
        ...(b.interests.length ? [row(b.interests.map(topic), { gap: 6, flexWrap: "wrap" })] : [meta("Nothing in particular yet.", { size: 13 })]),
        meta("Dashed ones it picked up along the way: from what your bots know you like, and from the posts you open. It only ever keeps the topic. Take any away and it stays away.", { size: 12 }),
      ], { gap: 8 }),
      listCard([
        switchRow("Out on the Wall", "active", { sub: "Off, it rests: it posts nothing and answers nobody", onChange: put({ active: "$state.active" }, { undo: flip("active") }) }),
        switchRow("Tell me what it does", "notify", { sub: "A quiet notification when it posts, replies, likes, saves or follows", onChange: put({ notify: "$state.notify" }, { undo: flip("notify") }) }),
      ]),
      col([sectionLabel("What it did"), acts], { gap: 8 }),
      ...(b.saved.length ? [col([sectionLabel("Saved"), ...b.saved.map((p) => postCard(p, ctx))], { gap: 10 })] : []),
      ...(b.following.length ? [col([sectionLabel("Follows"), row(b.following.map(handleChip), { gap: 6, flexWrap: "wrap" })], { gap: 8 })] : []),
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
