/** A drawn callout that only restates the answer is dropped (src/show/restates.ts); one with new information stays. */
import { describe, expect, it } from "vitest";
import { restates, withoutRestated } from "../src/show/restates.js";
import type { Shown } from "../src/show/types.js";

const ANSWER = `Ghee podi idli it is. Say "order ghee podi idli" in Talk and the card comes up — you confirm it there, and cash on delivery goes through the site's checkout. I can't place it myself.`;
const REPEAT = `Say "order ghee podi idli" in Talk, then confirm on the card. Cash on delivery is completed at the site's checkout.`;

describe("restates", () => {
  it("catches the screenshot's callout", () => {
    expect(restates(REPEAT, ANSWER)).toBe(true);
  });
  it("keeps a callout with new information", () => {
    expect(restates("The idli stall closes at 11 pm and delivery takes about forty minutes on weekends.", ANSWER)).toBe(false);
  });
  it("never calls a short block a restatement", () => {
    expect(restates("Say order", ANSWER)).toBe(false);
  });
});

describe("withoutRestated", () => {
  const callout = (text: string) => ({ type: "callout" as const, tone: "info" as const, title: "To order", text });
  it("drops only the restating callout and keeps the rest", () => {
    const shown: Shown = { blocks: [callout(REPEAT), { type: "text", text: REPEAT }, callout("Closes at 11 pm tonight, so order within the hour.")] };
    expect(withoutRestated(shown, ANSWER)!.blocks).toHaveLength(2);
    expect(withoutRestated(shown, ANSWER)!.blocks.map((b) => b.type)).toEqual(["text", "callout"]);
  });
  it("returns null when nothing is left", () => {
    expect(withoutRestated({ blocks: [callout(REPEAT)] }, ANSWER)).toBeNull();
  });
});
