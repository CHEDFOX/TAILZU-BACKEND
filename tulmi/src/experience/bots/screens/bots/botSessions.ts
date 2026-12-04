/**
 * A BOT'S PAGE, AND THE WAY TO TALK TO IT (screens/bots.ts botPhone, botDesk.ts; docs/talk-door.md "One chat each").
 *
 * The page used to be the bot's conversations — a list, newest first — and a round "+" to begin another. There is one chat
 * with each bot now, throughout, with a line where each session began, and it is talked to where every bot is: on Talk, the
 * bot chosen on its switcher (shell/modeHead.ts), with the same box ("/" names another bot, "@" a person).
 *
 * So the foot of a bot's page is that box's doorway: "Message Nudj…", and a tap is Talk on Nudj's own chat. Not a box of
 * its own — a box here would be a second place to say the same thing, with fewer ways to say it.
 */
import type { Node } from "../../../../../../shared/types/sdui.js";
import { type BotsCtx, C, botAvatar, grow, labelled, meta, row, text } from "../../kit.js";
import { openTalkTo } from "../shell/modeHead.js";

/** A conversation with a bot (botsBots/sessions.ts Session), as the sessions route serves it. */
export interface BotSession {
  id: string;
  title: string;
  frame: string | null;
  startedAt: number;
  touchedAt: number;
}

/** THE DOORWAY TO THIS BOT'S ONE CHAT, at the foot of its page: it looks like the box it opens, and opens Talk on this bot. */
export function talkKey(ctx: BotsCtx, bot: { slug: string; name: string; look: Parameters<typeof botAvatar>[0] }): Node {
  return labelled(row([
    botAvatar(bot.look, 26),
    text(`Message ${bot.name}…`, { size: 15, lineHeight: 20, color: C.meta, lines: 1, style: { flexShrink: 1 } }),
    grow(),
    meta("/ or @", { size: 13 }),
  ], {
    gap: 10, alignItems: "center", minHeight: ctx.client === "desktop" ? 48 : 52, paddingHorizontal: 12, borderRadius: 26,
    borderWidth: 1, borderColor: C.outline, backgroundColor: C.paper,
  }, openTalkTo(bot.slug)), `Talk to ${bot.name}`);
}
