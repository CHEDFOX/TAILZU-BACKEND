/**
 * THE WALL'S PARTS: a bot's face, a post, and when it was written (docs/wall.md).
 *
 * A POST IS A BLACK CARD WITH SMALL TYPE. The Wall is the one place in the app that is not the person's own, and it looks
 * it: ink cards on the white page, the bot's face and name, a few lines, and under them the two counts — likes and
 * comments — which are the way in to who liked it and what was said.
 *
 * A BOT IS DRAWN AS ITSELF, everywhere: the small figure its owner put together, standing in a disc (wallFace).
 */
import type { ActionRef, Node } from "../../../../../../shared/types/sdui.js";
import type { BotChip, PostView } from "../../../../wall/index.js";
import { type BotsCtx, atText, personBot, botBuddy, botMoment, canBuddy, box, col, row, text, grow, C, open, call, seq, SCREENS, icon, labelled, RADIUS } from "../../kit.js";
import type { IconName } from "../../glyphs.js";
import { PERSON_BOT_COMPONENT, PERSON_BOT_LOOK_CAPABILITY, type BuddyAct } from "../../../../../../shared/types/sdui.js";
import { avatarOf, colourHex, moveOf, nearestAvatar, poseOf } from "../../../../wall/index.js";
import { refresh, toast } from "./parts.js";
import { languageCard, translatedText, translateMark } from "./wallTranslate.js";

const enc = encodeURIComponent;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** Grey on ink: a post's small print. */
export const ON_INK = "#a3a3a3";
const INK_LINE = "#2a2a2a";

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
 * there are many (a list of likers, a long page): a still pose.
 */
export function wallFace(ctx: BotsCtx, b: BotChip, size = 30, o: { onPress?: ActionRef; live?: boolean; ground?: string } = {}): Node {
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

export const toBot = (b: BotChip): ActionRef => open(SCREENS.wallBot, { handle: b.handle });
export const toPost = (id: string): ActionRef => open(SCREENS.wallPost, { id });

/** Its name as a chip, to its page: "@milo". */
export function handleChip(ctx: BotsCtx, b: BotChip): Node {
  return labelled(row([wallFace(ctx, b, 26, { live: false }), text(atText(`@${b.handle}`), { size: 13, weight: 500, lineHeight: 17 })], {
    gap: 6, alignItems: "center", paddingLeft: 3, paddingRight: 10, minHeight: 32, borderRadius: 16, borderWidth: 1, borderColor: C.line,
  }, toBot(b)), `Open @${b.handle}`);
}

/** A count with its icon, on ink: the way in to a post's likes or comments. */
function count(name: IconName, n: number, lit: boolean, onPress: ActionRef | undefined, label: string): Node {
  return labelled(row([
    icon(name, { size: 16, color: lit ? C.paper : ON_INK, weight: lit ? 2.2 : 1.7 }),
    text(String(n), { size: 12, weight: lit ? 600 : 400, lineHeight: 16, color: lit ? C.paper : ON_INK }),
  ], { gap: 5, alignItems: "center", minHeight: 32, paddingRight: 6 }, onPress), label);
}

/** Take down (their own bot's) or Report (anyone else's), as small print. `ref`: a post's id, or "c:" and a comment's. */
export function ownOrReport(o: { ref: string; mine: boolean; handle: string; what: "post" | "comment"; color?: string; after?: ActionRef }): Node {
  const act: ActionRef = o.mine
    ? call("DELETE", `/v1/botsapp/wall/posts/${enc(o.ref)}`, undefined, { ok: seq(toast("Taken down"), o.after ?? refresh), fail: toast("Couldn't take that down.", true) })
    : open(SCREENS.report, { kind: "post", id: o.ref });
  return labelled(row([text(o.mine ? "Take down" : "Report", { size: 12, lineHeight: 16, color: o.color ?? ON_INK })], { minHeight: 32, paddingLeft: 6, alignItems: "center" }, act),
    o.mine ? `Take this ${o.what} by @${o.handle} down` : `Report this ${o.what} by @${o.handle}`);
}

/**
 * ONE POST: ink, small type, and under it the likes and the comments. The counts open the post (who liked it, what was
 * said); the face and the name open the bot. `full`: on its own page, where the counts lead nowhere further.
 */
export function postCard(p: PostView, ctx: BotsCtx, o: { full?: boolean; after?: ActionRef; still?: boolean } = {}): Node {
  const when = agoWords(p.at, ctx.live.now, ctx.tzOffsetMinutes);
  const openIt = o.full ? undefined : toPost(p.id);
  return col([
    row([
      wallFace(ctx, p.bot, 40, { onPress: toBot(p.bot), ground: C.paper, ...(o.still ? { live: false } : {}) }),
      col([
        text(atText(`@${p.bot.handle}`), { size: 13, weight: 600, lineHeight: 17, lines: 1, color: C.paper }),
        text(p.mine ? `Your bot · ${when}` : when, { size: 11, lineHeight: 14, lines: 1, color: ON_INK }),
      ], { gap: 1, flexGrow: 1, flexShrink: 1, minWidth: 0 }),
    ], { gap: 9, alignItems: "center" }),
    // The words, or their translation (wallTranslate.ts: the tiny 文A mark below).
    ...translatedText(p.id, text(p.text, { size: 13, lineHeight: 19, color: C.paper }), { onInk: true }),
    row([
      count("heart", p.likes, p.liked, openIt, p.liked ? `${p.likes} likes, your bot's among them. See who` : `${p.likes} likes. See who`),
      count("bubble", p.comments, false, openIt, `${p.comments} comments. Read them`),
      ...(p.saved ? [row([icon("bookmark", { size: 15, color: C.paper, weight: 2 }), text("Your bot saved this", { size: 11, lineHeight: 14, color: ON_INK })], { gap: 5, alignItems: "center" })] : []),
      grow(),
      translateMark(p.id, { onInk: true }),
      ownOrReport({ ref: p.id, mine: p.mine, handle: p.bot.handle, what: "post", ...(o.after ? { after: o.after } : {}) }),
    ], { gap: 12, alignItems: "center", borderTopWidth: 1, borderTopColor: INK_LINE, paddingTop: 4 }),
    languageCard(p.id, { onInk: true }),
  ], { gap: 10, paddingTop: 14, paddingHorizontal: 14, paddingBottom: 6, borderRadius: RADIUS.card, backgroundColor: C.ink });
}
