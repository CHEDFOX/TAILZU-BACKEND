/** HEARING A WORD IN THE LANGUAGE BEING LEARNED: Play, on Babbl's lessons (lingoPage.ts) and on its cards in a chat (botCards.ts). */
import type { ActionRef, Node } from "../../../../../../shared/types/sdui.js";
import { BOT_STAGE_PLAY } from "../../../../../../shared/types/sdui.js";
import { type BotsCtx, C, icon, labelled, row, text } from "../../kit.js";

/** A build that says words out loud: every phone; the window only once it runs `speak` at all (BotStagePlay). */
export const canSpeak = (ctx: BotsCtx): boolean => ctx.client !== "desktop" || ctx.can.has(BOT_STAGE_PLAY);

/** Say these words in the language being learned (`target`, a BCP-47 tag), on the speaker even with the phone on silent. */
const sayIt = (words: string, target: string): ActionRef => ({ kind: "speak", text: words, loud: true, ...(target ? { language: target } : {}) });

/**
 * PLAY: hear what is being taught. On the listening lesson it IS the lesson (bigger, first); everywhere else it is there if they want
 * it, and only where hearing it gives nothing away — the word on the screen, a gap's sentence, and, once a lesson has been answered,
 * what the answer was (`mark.say`, the server's, sent only after the mark).
 */
export function playPill(words: string, target: string, o: { big?: boolean } = {}): Node {
  const big = !!o.big;
  return labelled(row([
    icon("speaker", { size: big ? 19 : 16 }),
    text("Play", { size: big ? 15 : 14, weight: 600, lineHeight: big ? 20 : 18 }),
  ], {
    gap: 8, alignItems: "center", alignSelf: "flex-start", paddingVertical: big ? 12 : 8, paddingHorizontal: big ? 20 : 14,
    borderRadius: big ? 24 : 18, borderWidth: 1, borderColor: big ? C.ink : C.line,
  }, sayIt(words, target)), "Play");
}
