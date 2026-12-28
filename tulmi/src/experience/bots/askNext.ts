/**
 * THE NEXT QUESTIONS UNDER THE NEWEST ANSWER, AND HOW ONE OF THEM BECOMES THE MESSAGE (docs/show.md section 3).
 *
 * A tap on one is the person asking it, so it looks like that from the first moment: the pill leaves its place, slides to where the
 * person's own words stand, and the message's black container comes up round it, while the others go. Under it is the wait every message
 * has (askMoment.ts). It used to be drawn nowhere until its answer was whole, which read as a dead button and was tapped again.
 *
 *   the pill IS the message    one node throughout, on a phone that plays the motion block: its box is what moves (`motion.layout`), its two
 *                              faces change over inside it, and it ends exactly as parts.ts `bubble` draws the kept turn, so nothing shifts
 *                              when that comes in. The moment's own bubble stays away while a pill stands for it (`stands`)
 *   any other build            the pills go, and the moment's bubble comes in at once (askMoment.ts `came`)
 *   once                       a tap while something is out does nothing (`free`), here and for everything else in an answer that sends
 */
import type { ActionRef, ActionSpec, Condition, Node } from "../../../../shared/types/sdui.js";
import { STOPPED } from "./askMoment.js";
import { box, C, canGlyphMotion, canMove, row, text, when, type BotsCtx } from "./kit.js";

/** Which of them was tapped (`nextKey`); empty when what is out was typed, or tapped anywhere else. */
export const NEXT_TAP = "nextTap";
const nextKey = (turn: string, i: number): string => `${turn}:${i}`;

/** Only while nothing else is out: a second tap on the way is not a second question. What was stopped is over, though it is still drawn. */
export const free = (o: { out: Condition; busy: string }, act: ActionRef): ActionSpec =>
  ({ kind: "condition", if: { any: [{ not: o.out }, { all: [{ truthy: STOPPED }, { falsy: o.busy }] }] }, then: act }) as ActionSpec;

/** One of them as it waits to be tapped: a grey pill with a small dot, so it reads apart from a choice's outlined options. No wider than the thread. */
export const nextPill = (words: string, onPress: ActionRef, most: number | string = "100%"): Node => row([
  box([], { width: 4, height: 4, borderRadius: 2, flexShrink: 0, backgroundColor: C.idle }),
  text(words, { size: 13, lineHeight: 17, color: C.grey70, style: { flexShrink: 1 } }),
], { gap: 8, paddingVertical: 8, paddingHorizontal: 14, borderRadius: 18, alignSelf: "flex-start", maxWidth: most, backgroundColor: C.surface }, onPress);

/** The phone page's own room at its two sides (kit.ts phonePage), and how much of a row a message may take (parts.ts bubble). */
const SIDES = 40, MOST = 0.8;
const CORNERS = { borderTopLeftRadius: 18, borderTopRightRadius: 18, borderBottomLeftRadius: 18, borderBottomRightRadius: 6 };
const OVER = { position: "absolute", left: 0, top: 0, right: 0, bottom: 0 } as const;

/**
 * The tapped one, as the message: the pill's grey with its words, then the black container coming up over them, then the same words in white.
 * Under and over are the same size and break at the same places, so the words change colour and never move.
 */
function asMessage(ctx: BotsCtx, words: string, most: number): Node {
  const said = (color: string): Node => text(words, { size: 15, lineHeight: 21, color });
  const pad = { paddingVertical: 10, paddingHorizontal: 14 };
  // A Rise and not `motion` for these: it keeps its own place, and one of them is laid over the others.
  const comes = (props: Record<string, number>, style: Record<string, unknown>, children: Node[]): Node =>
    (canMove(ctx) ? { type: "Rise", props: { fromY: 0, ...props }, style, children } : box(children, style));
  return {
    ...box([
      // A point in from the edge, so no grey shows round the black once it is there.
      box([], { ...OVER, left: 1, top: 1, right: 1, bottom: 1, backgroundColor: C.surface, ...CORNERS }),
      box([said(C.grey70)], { ...OVER, ...pad }),
      comes({ scaleFrom: 0.8, stiffness: 240, damping: 21, mass: 1 }, { ...OVER, backgroundColor: C.ink, ...CORNERS }, []),
      comes({ scaleFrom: 1, delayMs: 30, stiffness: 240, damping: 30, mass: 1 }, pad, [said(C.paper)]),
    ], { position: "relative", maxWidth: most }),
    // From about the pill's own size: its letters are 13 to these 15.
    motion: { enter: { scale: { spring: 1, from: 0.88, k: 230, damp: 0.82 } } },
  } as Node;
}

export interface NextOpts {
  /** The answer they are under, and what it offers. */
  turn: string;
  items: readonly string[];
  /** Holds while a message is out, and after it while the moment still stands for a turn the thread does not have yet. `busy`: only while it is out. */
  out: Condition;
  busy: string;
}

/** Holds while one of these pills stands as the message that is out; null where they never do. */
export const stands = (ctx: BotsCtx, o: NextOpts): Condition | null =>
  (canGlyphMotion(ctx) ? { all: [o.out, { in: [NEXT_TAP, o.items.map((_, i) => nextKey(o.turn, i))] }] } : null);

/**
 * The row of them, for the thread's own end, where the message is going to stand. `send`: sends one as if it was typed, with `key` for
 * NEXT_TAP. `beside`: what the moment stands beside a message that has just gone (askWait.ts), at its left.
 */
export function nextAsks(ctx: BotsCtx, o: NextOpts & { send: (words: string, key: string) => ActionRef; beside?: Node }): Node {
  const pill = (words: string, i: number, most?: number): Node => nextPill(words, free(o, o.send(words, nextKey(o.turn, i))), most);
  const one = stands(ctx, o);
  if (!one) return when({ not: o.out }, row(o.items.map((w, i) => pill(w, i)), { gap: 8, flexWrap: "wrap" }));
  // In points: a share of the row means nothing inside what moves, whose own box takes no style.
  const wide = (ctx.viewport?.width ?? 390) - SIDES, most = Math.floor(wide * MOST);
  return when({ any: [{ not: o.out }, one] }, row([
    ...(o.beside ? [when(one, box([o.beside], { flexShrink: 0, alignSelf: "flex-end" }))] : []),
    ...o.items.map((w, i): Node => {
      const mine: Condition = { all: [o.out, { eq: [NEXT_TAP, nextKey(o.turn, i)] }] };
      return {
        ...when({ any: [{ not: o.out }, mine] }, box([when({ not: mine }, pill(w, i, wide)), when(mine, asMessage(ctx, w, most))])),
        motion: { layout: { k: 190, damp: 0.86 } },
      } as Node;
    }),
  ], { gap: 8, flexWrap: "wrap", alignItems: "flex-end", justifyContent: { ...one, then: "flex-end", else: "flex-start" } }));
}
