/**
 * WHAT A TURN DRAWS IN THE CHAT (screens/bots/parts.ts, botsBots/chat.ts, routes/bots/botsTalk.ts): an answer's markdown drawn as
 * what it means, only the lists a drawing already shows left out, a site's long steps link kept, and a kept card always whole.
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
});

import { answerBlocks, inDrawing, shownWords, unmark } from "../src/experience/bots/screens/bots/parts.js";
import { opensOf } from "../src/botsBots/chat.js";
import { keptMade, keptRoutine } from "../src/routes/bots/botsTalk.js";

const words = (n: unknown): string => JSON.stringify(n);

describe("an answer's markdown", () => {
  it("a heading is a line of its own, with no # on the screen", () => {
    const out = words(answerBlocks("## Plan\nDo this first.", "#000"));
    expect(out).toContain("\"Plan\"");
    expect(out).not.toContain("##");
  });
  it("a code fence is drawn in mono as written, never as a list", () => {
    const out = answerBlocks("Run this:\n```\n- not a bullet\nnpm test\n```\nDone.", "#000");
    const all = words(out);
    expect(all).toContain("- not a bullet\\nnpm test");
    expect(all).toMatch(/Mono/);
    expect(all).not.toContain("```");
  });
  it("a link reads as its words and address", () => {
    expect(unmark("See [the guide](https://x.dev/g) now")).toBe("See the guide (https://x.dev/g) now");
    expect(unmark("[https://x.dev](https://x.dev)")).toBe("https://x.dev");
  });
});

describe("only the lists a drawing shows are left out", () => {
  const show = { blocks: [{ type: "table", rows: [["Basic", "₹99"], ["Pro", "₹299"]] }] };
  const text = "Plans:\n- Basic: ₹99\n- Pro: ₹299\n\nTo switch:\n- Open Settings\n- Tap Plan";
  it("the drawn list goes, the other stays", () => {
    const out = words(answerBlocks(text, "#000", 14, { drawn: shownWords(show) }));
    expect(out).not.toContain("₹299");
    expect(out).toContain("Open Settings");
  });
  it("a list is in the drawing only when most of it is", () => {
    expect(inDrawing(["Basic: ₹99", "Pro: ₹299"], shownWords(show))).toBe(true);
    expect(inDrawing(["Open Settings", "Tap Plan"], shownWords(show))).toBe(false);
  });
});

describe("a turn's links and kept cards", () => {
  it("a site's steps link of thousands of characters is kept; an over-long web address is not", () => {
    const act = `x0-act:${"a".repeat(9000)}`;
    expect(opensOf([{ label: "Do it", url: act }])).toHaveLength(1);
    expect(opensOf([{ label: "Open", url: `https://x.dev/${"a".repeat(3000)}` }])).toHaveLength(0);
  });
  it("a routine card keeps its token whole, or nothing", () => {
    expect(JSON.parse(keptRoutine({ token: "t1", draft: { words: "x".repeat(9000) } }))).toEqual({ token: "t1" });
    expect(keptRoutine({ token: "x".repeat(5000) })).toBe("");
  });
  it("a made card always parses", () => {
    const m = keptMade({ kind: "questions", token: "tok", asks: ["a?", "b?", "c?"], extra: "x".repeat(9000) });
    expect(JSON.parse(m)).toEqual({ kind: "questions", token: "tok", asks: ["a?", "b?"] });
    expect(JSON.parse(keptMade({ kind: "made", slug: "s", name: "Sam", said: Array(10).fill("y".repeat(900)) })).kind).toBe("made");
    expect(keptMade({ kind: "other" })).toBe("");
  });
});

describe("a short message after an order", () => {
  it("answers the order only when it is about it", async () => {
    const { orderReply } = await import("../src/routes/bots/botsTalk.js");
    for (const w of ["veg", "you choose", "something cheaper", "Indiranagar", "anything spicy?", "what else is there", "less oily please"]) expect(orderReply(w), w).toBe(true);
    for (const w of ["thanks", "remind me at 6", "what's the weather", "send it to Riya", "who won the match", "hi there"]) expect(orderReply(w), w).toBe(false);
  });
});

describe("what counts as just before", () => {
  it("only this sitting's turns: none after hours of silence, and none from before a gap", async () => {
    const { sinceGap } = await import("../src/routes/bots/botsTalk.js");
    const H = 3_600_000, t0 = Date.UTC(2026, 11, 1, 9);
    const turn = (id: string, at: number) => ({ id, role: "me", text: id, at, opens: [], approvals: [], paise: 0 }) as never;
    const turns = [turn("old", t0), turn("a", t0 + 8 * H), turn("b", t0 + 8 * H + 60_000)];
    expect(sinceGap(turns, t0 + 8 * H + 120_000).map((t: { id: string }) => t.id)).toEqual(["a", "b"]);
    expect(sinceGap(turns, t0 + 20 * H)).toEqual([]);
  });
  it("a bot is named with / by its own name too", async () => {
    const { readTalk } = await import("../src/botsBots/talkWords.js");
    const bots = [{ slug: "oracle", name: "Chamen" }, { slug: "mail", name: "Mail" }];
    expect(readTalk("/chamen what about today", { bots })).toMatchObject({ bot: "oracle", by: "slash", message: "what about today" });
    expect(readTalk("/oracle what about today", { bots })).toMatchObject({ bot: "oracle" });
    expect(readTalk("/nobody hi", { bots })).toMatchObject({ bot: "any" });
  });
});
