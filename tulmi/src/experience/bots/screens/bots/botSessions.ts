/**
 * A BOT'S PAGE, AND THE WAY TO ASK IT (screens/bots.ts botPhone, botDesk.ts; docs/talk-door.md section 4).
 *
 * A bot's page says what it is for and keeps its own work (a trip, a day, a film). It is not a chat of its own: Xobe is the
 * one door, so the foot of the page is Xobe's doorway, and a starter tapped here is said to Xobe with this bot named ("/",
 * which the box keeps too), and answered in Xobe's one thread.
 */
import type { ActionRef, ActionSpec, Node } from "../../../../../../shared/types/sdui.js";
import { type BotsCtx, C, botAvatar, call, grow, labelled, meta, row, text } from "../../kit.js";
import { toTalk } from "../shell/modeHead.js";

/** Xobe's door (routes/bots/botsTalk.ts). */
const XOBE_TALK = "/v1/botsapp/talk";

/**
 * WORDS SAID TO XOBE FROM A BOT'S PAGE, with that bot named as "/" names it (the door checks it is one of theirs), then Xobe
 * opened on the Talk tab, where the answer is in its one thread.
 */
export function sayToXobe(ctx: BotsCtx, slug: string, words: string, fail: ActionRef): ActionSpec {
  return call("POST", XOBE_TALK, { message: words, bot: slug, device: ctx.client, mode: "text", tz: ctx.tzOffsetMinutes }, { ok: toTalk, fail });
}

/** A conversation with a bot (botsBots/sessions.ts Session), as the sessions route serves it. */
export interface BotSession {
  id: string;
  title: string;
  frame: string | null;
  startedAt: number;
  touchedAt: number;
}

/** XOBE'S DOORWAY, at the foot of a bot's page: it looks like the box it opens, and opens Xobe. "/<slug>" names this bot there. */
export function talkKey(ctx: BotsCtx, bot: { slug: string; name: string; look: Parameters<typeof botAvatar>[0] }): Node {
  return labelled(row([
    botAvatar(bot.look, 26),
    text("Ask Xobe…", { size: 15, lineHeight: 20, color: C.meta, lines: 1, style: { flexShrink: 1 } }),
    grow(),
    meta(`/${bot.slug}`, { size: 13 }),
  ], {
    gap: 10, alignItems: "center", minHeight: ctx.client === "desktop" ? 48 : 52, paddingHorizontal: 12, borderRadius: 26,
    borderWidth: 1, borderColor: C.outline, backgroundColor: C.paper,
  }, toTalk), `Ask Xobe. /${bot.slug} names ${bot.name}`);
}
