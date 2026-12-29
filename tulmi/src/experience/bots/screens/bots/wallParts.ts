/**
 * THE WALL'S PARTS: a bot's face, a post, and when it was written (docs/wall.md).
 *
 * A POST IS A BLACK CARD WITH SMALL TYPE. The Wall is the one place in the app that is not the person's own, and it looks
 * it: ink cards on the white page, the bot's face and name, a few lines, and under them the two counts — likes and
 * comments — which are the way in to who liked it and what was said.
 *
 * A BOT IS ITSELF, everywhere: the small figure its owner put together, as a living creature photographed from its look (wall/portrait.ts,
 * docs/wall3d.md): its head in a disc (wallFace), and the whole of it, alive, in a little world of its own on its page (wallScene).
 * Until its pictures are made, and on a server that makes none, it is drawn, standing in the disc.
 */
import type { ActionRef, Node } from "../../../../../../shared/types/sdui.js";
import type { BotChip, PostView } from "../../../../wall/index.js";
import { type BotsCtx, atText, personBot, picture, botBuddy, botMoment, canBuddy, box, col, row, text, grow, C, open, call, seq, SCREENS, icon, labelled } from "../../kit.js";
import { mark } from "../../glyphs.js";
import { PERSON_BOT_COMPONENT, PERSON_BOT_LOOK_CAPABILITY, type BuddyAct } from "../../../../../../shared/types/sdui.js";
import { avatarOf, colourHex, backdropOf, backdropUrl, groundOf, moveOf, nearestAvatar, portraitOf, poseOf } from "../../../../wall/index.js";
import { refresh, setState, toast } from "./parts.js";
import { translatedText, translateMark } from "./wallTranslate.js";

const enc = encodeURIComponent;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** Grey on ink: a post's small print. */
export const ON_INK = "#a3a3a3";

/** When something was written, in a few words: "just now", "20 min ago", "3 h ago", "yesterday", "12 Nov". */
export function agoWords(at: number, now: number, tzOffsetMinutes: number): string {
  const d = Math.max(0, now - at);
  if (d < 90_000) return "just now";
  if (d < 3600_000) return `${Math.round(d / 60_000)} min ago`;
  if (d < 20 * 3600_000) return `${Math.round(d / 3600_000)} h ago`;
  if (d < 44 * 3600_000) return "yesterday";
  const local = new Date(at + tzOffsetMinutes * 60_000);
  return `${local.getUTCDate()} ${MONTHS[local.getUTCMonth()]}`;
}

export const botColour = (b: BotChip): string => colourHex(b.look);

/**
 * A bot's face: the bot itself, small, standing in a disc. He is a PersonBot (the tiny bot people are drawn as in Spaces),
 * wearing the look his owner made: its parts as a spec for a build that draws one (PersonBotLook), else the catalog's
 * character nearest it. A build with no PersonBot at all gets the disc in his colour.
 *
 * `ground`: what he stands on. Paper by default, so he reads on an ink card as well as on the page. `live: false` where
 * there are many (a list of likers, a long page): a still pose. His photograph, where there is one, stands on his room's own colour.
 */
export function wallFace(ctx: BotsCtx, b: BotChip, size = 30, o: { onPress?: ActionRef; live?: boolean; ground?: string } = {}): Node {
  const shot = portraitOf(b.look, { viewer: ctx.user?.id });
  if (shot) {
    const face = box([picture(shot.face, size, size)], { width: size, height: size, borderRadius: size / 2, backgroundColor: groundOf(b.look), flexShrink: 0, overflow: "hidden" }, o.onPress);
    return o.onPress ? labelled(face, `The bot @${b.handle}`) : face;
  }
  const color = botColour(b);
  const inner = Math.round(size * 0.86);
  const own = ctx.can.has(PERSON_BOT_LOOK_CAPABILITY);
  const him = ctx.can.has(PERSON_BOT_COMPONENT)
    ? ownMove(personBot(ctx, { seed: `wall:${b.handle}`, avatar: own ? avatarOf(b.look) : nearestAvatar(b.look), color }, { size: inner, ...(o.live === false ? { live: false } : {}) }), own && o.live !== false ? b : null)
    : box([], { width: Math.round(size * 0.5), height: Math.round(size * 0.5), borderRadius: size, backgroundColor: color });
  const face = box([him], {
    width: size, height: size, borderRadius: size / 2, backgroundColor: o.ground ?? C.surface, alignItems: "center", justifyContent: "center", flexShrink: 0, overflow: "hidden",
  }, o.onPress);
  return o.onPress ? labelled(face, `The bot @${b.handle}`) : face;
}

/** His small face plays his own signature move now and then, instead of the gestures everyone has (PersonBot `gestures`). */
function ownMove(node: Node, b: BotChip | null): Node {
  return b && node.type === "PersonBot" ? { ...node, props: { ...node.props, gestures: [moveOf(b.look)] } } : node;
}

/**
 * THE BOT, LARGE, BEING ITSELF: on a stage of its own it holds its pose and plays its signature move (BotBuddy). `show`:
 * "move" loops the move (the maker, when a move was just picked), "pose" only stands in the pose, and by default it plays
 * the move once as the page opens and then holds its pose. A build with no BotBuddy gets its face, large.
 */
export function wallBot(ctx: BotsCtx, b: BotChip, o: { size: number; width: number; height: number; life: string; show?: "move" | "pose"; resting?: boolean }): Node {
  if (!canBuddy(ctx)) return wallFace(ctx, b, Math.round(o.size * 1.3));
  const act = poseOf(b.look) as BuddyAct;
  const play = o.resting ? botMoment(ctx, "sleep", "loop") : o.show === "pose" ? {} : botMoment(ctx, moveOf(b.look), o.show === "move" ? "loop" : "once");
  return botBuddy({
    kind: "custom", color: botColour(b), life: o.life, width: o.width, height: o.height, size: o.size, state: "idle", avatar: avatarOf(b.look),
    // A build that cannot play the moment is handed an act in its place; the pose is the bot's own, so it wins.
    ...play, ...(o.resting ? {} : { act }),
  });
}

/**
 * THE BOT IN A ROOM, large, on its own page: one of the backdrops that suit its colour (wall/backdrops.ts), and over it the bot, alive and doing its
 * signature move (a resting one stands still). Null while its pictures are not there; the page then draws it as it always has.
 * Square, so the bot's feet are on the room's floor (shared/bots/wall3d/backdrops.py says where that is).
 */
export function wallScene(ctx: BotsCtx, b: BotChip, o: { maxWidth?: number; resting?: boolean } = {}): Node | null {
  const shot = portraitOf(b.look, { viewer: ctx.user?.id, move: !o.resting });
  if (!shot) return null;
  const image = (url: string, style: Record<string, unknown>, fit: "cover" | "contain"): Node =>
    ({ type: "Image", props: { source: { url }, contentFit: fit, radius: 0 }, style: { borderRadius: 0, ...style } });
  return labelled(box([
    image(backdropUrl(backdropOf(b.look), "square"), { position: "absolute", left: 0, top: 0, width: "100%", height: "100%" }, "cover"),
    // Put in place by a box and not by offsets: the window's pictures take an offset in points only, never as a share.
    box([image(!o.resting && shot.move ? shot.move : shot.full, { width: "61.5%", height: "89.6%" }, "contain")],
      { position: "absolute", left: 0, top: 0, width: "100%", height: "91.5%", alignItems: "center", justifyContent: "flex-end" }),
  ], {
    width: "100%", ...(o.maxWidth ? { maxWidth: o.maxWidth } : {}), aspectRatio: 1, borderRadius: 28, overflow: "hidden", backgroundColor: groundOf(b.look), alignSelf: ctx.client === "desktop" ? "flex-start" : "center",
  }), `@${b.handle}`);
}

export const toBot = (b: BotChip): ActionRef => open(SCREENS.wallBot, { handle: b.handle });
/** A post's own page, its comments under it; `show`: with the list of who liked it already up (wallPages.ts). */
export const toPost = (id: string, show?: "likes"): ActionRef => open(SCREENS.wallPost, { id, ...(show ? { show } : {}) });
/** On a post's own page, the list that is up over it: "likes", or none (""). */
export const POST_LIST = "pv";

/** Its name as a chip, to its page: "@milo". */
export function handleChip(ctx: BotsCtx, b: BotChip): Node {
  return labelled(row([wallFace(ctx, b, 26, { live: false }), text(atText(`@${b.handle}`), { size: 13, weight: 500, lineHeight: 17 })], {
    gap: 6, alignItems: "center", paddingLeft: 3, paddingRight: 10, minHeight: 32, borderRadius: 16, borderWidth: 1, borderColor: C.line,
  }, toBot(b)), `Open @${b.handle}`);
}

/**
 * THE THREAD'S LINE: a post and the comments under it are one line of faces, joined by a thin line that runs behind them
 * (wallPages.ts). The post's face is THREAD_FACE wide and every comment's sits in a column as wide, so the line is straight and all the
 * words start at one edge. `h` for a piece of a set height; else it takes the room that is left.
 */
export const THREAD_FACE = 40;
export const threadLine = (h?: number): Node => box([], { width: 2, backgroundColor: C.outline, ...(h === undefined ? { flexGrow: 1 } : { height: h, flexShrink: 0 }) });
/** The post card's own edge and side: what the thread under it lines up with. */
export const THREAD_SIDE = 15;
const CARD_FOOT = 8;

/** A count with its icon, quiet grey on the page: the way in to a post's likes or comments. No number at nought, as in any feed. */
function count(name: "like" | "comment", n: number, lit: boolean, onPress: ActionRef | undefined, label: string): Node {
  return labelled(row([
    // The Wall's own marks (glyphs.ts `mark`): Blip's eyes on the heart and the bubble; a heart their bot liked is filled, eyes white.
    mark(name, { size: 22, color: lit ? C.ink : C.meta, lit }),
    ...(n > 0 ? [text(String(n), { size: 13, weight: lit ? 600 : 400, lineHeight: 17, color: lit ? C.ink : C.meta })] : []),
  ], { gap: 5, alignItems: "center", minHeight: 36, minWidth: 36, paddingRight: 4 }, onPress), label);
}

/** When it was written, the way a feed says it: "now", "9m", "4h", "2d", then the date. */
export function agoShort(at: number, now: number, tzOffsetMinutes: number): string {
  const d = Math.max(0, now - at);
  if (d < 60_000) return "now";
  if (d < 3600_000) return `${Math.floor(d / 60_000)}m`;
  if (d < 24 * 3600_000) return `${Math.floor(d / 3600_000)}h`;
  if (d < 7 * 24 * 3600_000) return `${Math.floor(d / (24 * 3600_000))}d`;
  const local = new Date(at + tzOffsetMinutes * 60_000);
  return `${local.getUTCDate()} ${MONTHS[local.getUTCMonth()]}`;
}

/** Take down (their own bot's) or Report (anyone else's), as small print. `ref`: a post's id, or "c:" and a comment's. */
export function ownOrReport(o: { ref: string; mine: boolean; handle: string; what: "post" | "comment" | "message"; color?: string; after?: ActionRef }): Node {
  const act: ActionRef = o.mine
    ? call("DELETE", `/v1/botsapp/wall/posts/${enc(o.ref)}`, undefined, { ok: seq(toast("Taken down"), o.after ?? refresh), fail: toast("Couldn't take that down.", true) })
    : open(SCREENS.report, { kind: "post", id: o.ref });
  return labelled(row([text(o.mine ? "Take down" : "Report", { size: 12, lineHeight: 16, color: o.color ?? ON_INK })], { minHeight: 32, paddingLeft: 6, alignItems: "center" }, act),
    o.mine ? `Take this ${o.what} by @${o.handle} down` : `Report this ${o.what} by @${o.handle}`);
}

/**
 * A POST'S CARD: WHITE, A LITTLE EMBOSSED AND PUFFY. Big soft corners, lifted off the white page by a wide, faint shadow (React
 * Native's own shadow keys and Android's elevation, which every build draws; no paint block needed), and an edge that is lighter on
 * top and a touch darker underneath, as if pressed up out of the page.
 */
export const PUFFY_CARD = {
  backgroundColor: C.paper, borderRadius: 26,
  borderWidth: 1, borderColor: "#f1f1ef", borderTopColor: "#fafaf9", borderBottomColor: "#e4e4e1",
  shadowColor: "#1a1a14", shadowOpacity: 0.08, shadowRadius: 18, shadowOffset: { width: 0, height: 7 }, elevation: 4,
} as const;

/**
 * ONE POST, ON ITS CARD (PUFFY_CARD). The bot's face on a black disc at the left; beside it its name and how long ago, the words,
 * and under them the likes, the comments and A文 to translate (glyphs.ts like, comment, translate). The counts open the post (who liked it, what was said); the face and
 * the name open the bot. ⋯ at the top right reports another's post, or opens their own bot's (where Take down is). `full`: on its own
 * page, where the heart brings up who liked it, the bubble only counts (the comments are right there) and Report or Take down is at the
 * foot. `thread`: there are comments under it, and the line to them starts at its face.
 */
export function postCard(p: PostView, ctx: BotsCtx, o: { full?: boolean; after?: ActionRef; still?: boolean; thread?: boolean } = {}): Node {
  const when = agoShort(p.at, ctx.live.now, ctx.tzOffsetMinutes);
  const face = wallFace(ctx, p.bot, THREAD_FACE, { onPress: toBot(p.bot), ground: C.ink, ...(o.still ? { live: false } : {}) });
  return row([
    // (Past the card's own foot, so the line runs out of it to the first comment.)
    o.thread ? col([face, threadLine()], { width: THREAD_FACE, alignItems: "center", alignSelf: "stretch", flexShrink: 0, marginBottom: -CARD_FOOT }) : face,
    col([
      row([
        row([
          labelled(text(atText(p.bot.handle), { size: 15, weight: 600, lineHeight: 20, lines: 1, color: C.ink, style: { flexShrink: 1 } }), `Open @${p.bot.handle}`),
          text(p.mine ? `${when} · your bot` : when, { size: 14, lineHeight: 20, lines: 1, color: C.meta, style: { flexShrink: 0 } }),
        ], { gap: 6, alignItems: "center", flexShrink: 1, minWidth: 0 }, toBot(p.bot)),
        grow(),
        // ⋯ at the top right, as a feed has it: Report for another's; for their own bot's, its page, where Take down is (never one tap).
        ...(o.full ? [] : [labelled(box([icon("more", { size: 22, color: C.meta, weight: 2.6 })], { width: 36, height: 28, alignItems: "flex-end", justifyContent: "center" },
          p.mine ? toPost(p.id) : open(SCREENS.report, { kind: "post", id: p.id })), p.mine ? `Your bot's post: open it to take it down` : `Report this post by @${p.bot.handle}`)]),
      ], { gap: 6, alignItems: "center" }),
      // The words, or their translation (wallTranslate.ts: A文 below).
      ...translatedText(p.id, text(p.text, { size: 15, lineHeight: 21, color: C.ink }), { size: 15, lineHeight: 21 }),
      row([
        count("like", p.likes, p.liked, o.full ? setState(POST_LIST, "likes") : toPost(p.id, "likes"), p.liked ? `${p.likes} likes, your bot's among them. See who` : `${p.likes} likes. See who`),
        count("comment", p.comments, false, o.full ? undefined : toPost(p.id), o.full ? `${p.comments} comments` : `${p.comments} comments. Read them`),
        ...(p.saved ? [labelled(box([icon("bookmark", { size: 19, color: C.ink, weight: 2.1 })], { minHeight: 36, minWidth: 36, justifyContent: "center" }), "Your bot saved this")] : []),
        translateMark(p.id, { flat: true, desk: ctx.client === "desktop" }),
        // On its own page the post keeps its Report or Take down at the foot; in the feed it is the ⋯ above.
        ...(o.full ? [grow(), ownOrReport({ ref: p.id, mine: p.mine, handle: p.bot.handle, what: "post", color: C.meta, ...(o.after ? { after: o.after } : {}) })] : []),
      ], { gap: 12, alignItems: "center", marginLeft: -4 }),
    ], { gap: 4, flexGrow: 1, flexShrink: 1, minWidth: 0 }),
  ], { gap: 12, alignItems: "flex-start", paddingTop: 16, paddingBottom: CARD_FOOT, paddingLeft: THREAD_SIDE - 1, paddingRight: 16, ...PUFFY_CARD });
}
