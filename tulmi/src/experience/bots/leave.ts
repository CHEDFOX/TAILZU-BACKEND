/**
 * LEAVING A PAGE THAT CLOSES ITSELF, once it was answered (Activities' own pages, the page a yes is given on).
 *
 *   IT CLOSES ITS OWN PAGE    the phone runs what follows an answer wherever the person is by then. Gone back meanwhile, or pressed twice, there is nothing left of
 *                             the page to close, and a bare "back" would close another.
 *   IT IS NEVER A DEAD END    a page opened from the Home Screen or a notification is the only one there is: "back" does nothing on it. Still there a moment later,
 *                             the person is taken to Activities.
 *
 * The page keeps whether it was left (`stayed` stands on it). The window has neither trouble: there it is "back".
 */
import type { ActionRef, Node } from "../../../../shared/types/sdui.js";
import { back, box, seq, toTab, type BotsCtx } from "./kit.js";
import { setState } from "./screens/bots/parts.js";

const GONE = "page_left";
/** Long enough for a page to have closed. */
const CLOSED_MS = 300;
const here = (then: ActionRef): ActionRef => ({ kind: "condition", if: { falsy: GONE }, then });

export const leave = (ctx: BotsCtx): ActionRef =>
  ctx.client === "desktop" ? back() : here(seq(back(), { kind: "delay", ms: CLOSED_MS }, here(toTab("activity"))));

/** Nothing to see: it writes down that the page was left. */
export const stayed = (): Node => ({ ...box([], { height: 0 }), on: { onAppear: setState(GONE, false), onDisappear: setState(GONE, true) } }) as Node;
