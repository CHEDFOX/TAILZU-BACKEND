/**
 * WHERE TALK'S CONVERSATIONS WERE (docs/talk-door.md "One chat each").
 *
 * This was the list of Xobe's conversations, each to pick up where it stopped, and a "+" to start another. There are no others
 * now: every bot keeps one chat throughout, and a line marks where each session began, so the whole of it is on Talk. Nothing
 * opens this any more — the head's balloons button went with the list (shell/modeHead.ts) — but an app that kept a link to it
 * still lands somewhere true: a line that says so, and the way to Xobe.
 */
import { type BotsCtx, page, emptyState } from "../../kit.js";
import { toTalk } from "../shell/modeHead.js";


/** Nothing is read: there is no list to draw. */
export type TalkThreadsData = Record<string, never>;

export function talkThreadsPage(ctx: BotsCtx, _d?: TalkThreadsData): ReturnType<typeof page> {
  return page(ctx, {
    back: true, title: "Xobe", nav: "talk", ...(ctx.client === "desktop" ? { maxWidth: 760 } : {}),
    body: [emptyState({
      pose: "hello", title: "One chat, all of it",
      body: "Everything you have said in Xobe is in its one chat, with a line where each time began.",
      action: { label: "Open Xobe", onPress: toTalk },
    })],
  });
}
