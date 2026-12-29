/**
 * WHAT A BOT IS HANDED IN TALK, AND HOW ITS ANSWER ENDS (bots/run.ts, bots/apps.ts, bots/prompt.ts): only the apps the words are
 * about (every one only for Talk's own bot), a knowledge block with a ceiling, the answer's length said, and an answer that ran
 * into its cap ending at a sentence.
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
});

const { appsAbout } = await import("../src/bots/apps.js");
const { botUserMessage, KNOWLEDGE_CHARS, cutTo } = await import("../src/bots/prompt.js");
const { endedClean } = await import("../src/bots/run.js");
const { builtinBots } = await import("../src/bots/builtin.js");

const APPS = [{ id: "gmail", name: "Gmail" }, { id: "notion", name: "Notion" }, { id: "asana", name: "Asana" }];

describe("the apps a bot is handed", () => {
  it("those the words are about, for any bot", () => {
    expect(appsAbout("anything from HDFC in my gmail?", APPS, "", { all: false })).toEqual(["gmail"]);
  });
  it("none when the words say nothing, except for Talk's own bot, whose job their apps are", () => {
    expect(appsAbout("rewrite this politely", APPS, "", { all: false })).toEqual([]);
    expect(appsAbout("where's my parcel", APPS, "", { all: true })).toEqual(APPS.map((a) => a.id));
    // One connected app is no reason to hand it over: "tell me a joke" is not about Gmail.
    expect(appsAbout("tell me a joke", [APPS[0]!], "", { all: false })).toEqual([]);
  });
});

describe("what the bot reads", () => {
  const bot = builtinBots()[0]!;
  it("a knowledge block has a ceiling, cut at a line with a mark", () => {
    const big = Array.from({ length: 2000 }, (_, i) => `line ${i}: ${"x".repeat(20)}`).join("\n");
    const user = botUserMessage({ bot, knowledge: big, message: "hi" });
    const block = user.slice(user.indexOf("<knowledge>"), user.indexOf("</knowledge>"));
    expect(block.length).toBeLessThan(KNOWLEDGE_CHARS + 120);
    expect(block).toContain("(…cut");
    expect(cutTo("short", 100)).toBe("short");
  });
  it("is told how long the answer is to be", () => {
    expect(botUserMessage({ bot, message: "hi", length: "short" })).toMatch(/Answer length: short/);
    expect(botUserMessage({ bot, message: "hi" })).not.toMatch(/Answer length/);
  });
});

describe("an answer that ran into its cap", () => {
  it("ends at its last whole sentence and says there is more", () => {
    const out = endedClean("Dear Riya, thank you for the lovely evening. I wanted to say how much it meant. And also that the ca");
    expect(out.startsWith("Dear Riya, thank you for the lovely evening. I wanted to say how much it meant.")).toBe(true);
    expect(out).not.toContain("the ca\n");
    expect(out).toMatch(/ask me to go on/);
  });
  it("a Hindi full stop counts", () => {
    expect(endedClean("यह पहला वाक्य है। यह दूसरा वाक्य है। और ती")).toMatch(/^यह पहला वाक्य है। यह दूसरा वाक्य है।\n/);
  });
});
