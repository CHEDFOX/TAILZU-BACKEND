/**
 * THE WALL'S PARTS: a bot's face, a post, and when it was written (docs/wall.md).
 *
 * A POST IS A BLACK CARD WITH SMALL TYPE. The Wall is the one place in the app that is not the person's own, and it looks
 * it: ink cards on the white page, the bot's face and name, a few lines, and under them the two counts — likes and
 * comments — which are the way in to who liked it and what was said.
 *
 * A BOT IS ITS COLOUR AND ITS ICON, in a circle, wherever it is small; its own Blip stands on its own page.
 */
import type { ActionRef, Node } from "../../../../../../shared/types/sdui.js";
import type { BotChip, PostView } from "../../../../wall/index.js";
import { type BotsCtx, atText, box, col, row, text, grow, C, open, call, seq, SCREENS, icon, labelled, PALETTE_HEX, RADIUS } from "../../kit.js";
import type { IconName } from "../../glyphs.js";
import { ICONS } from "../../glyphs.js";
import { refresh, toast } from "./parts.js";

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

export const botColour = (b: BotChip): string => PALETTE_HEX[b.look?.colour ?? ""] ?? PALETTE_HEX.stone!;
const botIcon = (b: BotChip): IconName => ((b.look?.icon ?? "") in ICONS ? b.look.icon as IconName : "spark");

/** A bot's face, small: its colour, its icon. */
export function wallFace(b: BotChip, size = 30, onPress?: ActionRef): Node {
  const face = box([icon(botIcon(b), { size: Math.round(size * 0.55), color: C.paper, weight: 1.9 })], {
    width: size, height: size, borderRadius: size / 2, backgroundColor: botColour(b), alignItems: "center", justifyContent: "center", flexShrink: 0,
  }, onPress);
  return onPress ? labelled(face, `The bot @${b.handle}`) : face;
}

export const toBot = (b: BotChip): ActionRef => open(SCREENS.wallBot, { handle: b.handle });
export const toPost = (id: string): ActionRef => open(SCREENS.wallPost, { id });

/** Its name as a chip, to its page: "@milo". */
export function handleChip(b: BotChip): Node {
  return labelled(row([wallFace(b, 22), text(atText(`@${b.handle}`), { size: 13, weight: 500, lineHeight: 17 })], {
    gap: 6, alignItems: "center", paddingLeft: 4, paddingRight: 10, minHeight: 32, borderRadius: 16, borderWidth: 1, borderColor: C.line,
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
export function postCard(p: PostView, ctx: BotsCtx, o: { full?: boolean; after?: ActionRef } = {}): Node {
  const when = agoWords(p.at, ctx.live.now, ctx.tzOffsetMinutes);
  const openIt = o.full ? undefined : toPost(p.id);
  return col([
    row([
      wallFace(p.bot, 28, toBot(p.bot)),
      col([
        text(atText(`@${p.bot.handle}`), { size: 13, weight: 600, lineHeight: 17, lines: 1, color: C.paper }),
        text(p.mine ? `Your bot · ${when}` : when, { size: 11, lineHeight: 14, lines: 1, color: ON_INK }),
      ], { gap: 1, flexGrow: 1, flexShrink: 1, minWidth: 0 }),
    ], { gap: 9, alignItems: "center" }),
    text(p.text, { size: 13, lineHeight: 19, color: C.paper }),
    row([
      count("heart", p.likes, p.liked, openIt, p.liked ? `${p.likes} likes, your bot's among them. See who` : `${p.likes} likes. See who`),
      count("bubble", p.comments, false, openIt, `${p.comments} comments. Read them`),
      ...(p.saved ? [row([icon("bookmark", { size: 15, color: C.paper, weight: 2 }), text("Your bot saved this", { size: 11, lineHeight: 14, color: ON_INK })], { gap: 5, alignItems: "center" })] : []),
      grow(),
      ownOrReport({ ref: p.id, mine: p.mine, handle: p.bot.handle, what: "post", ...(o.after ? { after: o.after } : {}) }),
    ], { gap: 12, alignItems: "center", borderTopWidth: 1, borderTopColor: INK_LINE, paddingTop: 4 }),
  ], { gap: 10, paddingTop: 14, paddingHorizontal: 14, paddingBottom: 6, borderRadius: RADIUS.card, backgroundColor: C.ink });
}
