/**
 * XOBE'S SMALL CREATURE WHILE AN ASK IS OUT, DRAWN (docs/talk-door.md "While you wait"; who and which pictures: waitXobe.ts). In Xobe's own
 * chat it stands where the wait is, one place at a time, and each place is one thing the person wants to know just then:
 *
 *   beside the message   it is sent, and he has it          no step yet, or "Reading…" (it is their words he reads)
 *   over the box         he is thinking                     "Thinking…"
 *   in the line          what he is really doing            any other step: he reads, searches or writes, as the step says
 *                        or saying it                       the answer's words are coming
 *
 * At the other end of that line, all the while, its own hand holds up a small stop sign: the way to stop it.
 *
 * askMoment.ts draws the line and beside the message, talkDoor.ts over its box, whose keys stay as they always are. The places never hold at once
 * (`waitAt`), nothing else on the page moves when he goes from one to the next, and all of it is plain pictures and conditions, for any build.
 */
import type { ActionRef, Condition, Node } from "../../../../shared/types/sdui.js";
import { box, canMove, col, labelled, picture, when, type BotsCtx } from "./kit.js";
import { WAIT_PICTURES, WAIT_SHAPE, waitPicture, type WaitLoop, type WaitPicture } from "./waitXobe.js";
import type { CallColourName } from "./callXobe.js";

/** Where the answer comes in, as it comes (askMoment.ts). */
export const REPLY = "reply";

/** As tall as he is: about two lines of the chat. */
export const WAIT_TALL = 42;
/** How much of him is over the edge of the box, his hands on it. */
const OVER = 30;

const STEP = `${REPLY}.step`;
const ends = (words: string): Condition => ({ endsWith: [STEP, words] });
const says = (words: string): Condition => ({ contains: [STEP, words] });
const SEARCHING: Condition = { any: ["Searching", "Looking", "Checking", "Asking"].map(says) };
const WRITING: Condition = { all: [{ not: SEARCHING }, { any: ["Writing", "Making", "Designing", "Drawing", "Putting", "Starting", "Working"].map(says) }] };
const READ_IT: Condition = { any: [{ falsy: STEP }, ends("Reading…")] };
const THINKING: Condition = ends("Thinking…");

/** When he is where, while the ask is out (`busy`). Exactly one holds (tests/ask-wait.test.ts goes through every step there is). */
export function waitAt(busy: string): Record<WaitLoop, Condition> {
  const before = (...c: Condition[]): Condition => ({ all: [{ truthy: busy }, { falsy: `${REPLY}.text` }, ...c] });
  return {
    got: before(READ_IT),
    peek: before(THINKING),
    search: before(SEARCHING),
    write: before(WRITING),
    read: before({ not: { any: [READ_IT, THINKING, SEARCHING, WRITING] } }),
    say: { all: [{ truthy: busy }, { truthy: `${REPLY}.text` }] },
  };
}

const him = (who: CallColourName, loop: WaitPicture, tall = WAIT_TALL): Node => picture(waitPicture(who, loop), Math.round(tall * WAIT_SHAPE), tall);
/** He comes in as something alive does: up from where he stands, a little small. */
const comes = (ctx: BotsCtx, n: Node, fromY: number, scaleFrom = 1): Node => (canMove(ctx) ? { type: "Rise", props: { fromY, scaleFrom }, children: [n] } : n);

/** Beside the message that has just gone, at its left. */
export const waitBeside = (ctx: BotsCtx, who: CallColourName, busy: string): Node =>
  when(waitAt(busy).got, box([comes(ctx, him(who, "got"), 10, .6)], { flexShrink: 0, alignSelf: "flex-end" }));

/** In the line that says what is being done, before its words. */
export function waitInLine(ctx: BotsCtx, who: CallColourName, busy: string): Node[] {
  const at = waitAt(busy);
  return (["read", "search", "write", "say"] as const).map((l) => when(at[l], comes(ctx, him(who, l), 8, .8)));
}

/** Over the edge of the box: laid in the box's own corner, so it takes no room and moves nothing. */
export const waitPeek = (ctx: BotsCtx, who: CallColourName, busy: string): Node =>
  when(waitAt(busy).peek, box([comes(ctx, him(who, "peek"), OVER)], {
    position: "absolute", top: -OVER, right: 64, height: OVER, overflow: "hidden", pointerEvents: "none",
  }));

/** The way to stop it: its hand, holding up a stop sign. The place it takes a tap in is a thumb's. */
export const waitSign = (ctx: BotsCtx, who: CallColourName, stop: ActionRef): Node => labelled(box([
  comes(ctx, him(who, "stop"), 10, .6),
], { width: 48, height: 44, marginRight: -8, alignItems: "center", justifyContent: "center", flexShrink: 0 }, stop), "Stop");

/** His pictures, had before they are wanted: a point wide and clear, from the first word typed until the answer begins. */
export const waitReady = (who: CallColourName, busy: string, typed: Condition): Node => when({ any: [typed, { truthy: busy }] }, col(WAIT_PICTURES.map((l) => ({
  type: "Image", props: { source: { url: waitPicture(who, l) }, contentFit: "contain" }, style: { width: 1, height: 1 },
}) as Node), { position: "absolute", left: 0, top: 0, width: 1, height: 1, opacity: 0, overflow: "hidden", pointerEvents: "none" }));
