/** scripts/portrait-compare.ts: two answers a question, one with the portrait and one without, alike in everything else, and a cap on what it costs. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

process.env.OPENROUTER_API_KEY ??= "k";
process.env.GROQ_API_KEY ??= "k";
process.env.NODE_ENV = "test";
process.env.DEV_SKIP_AUTH = "true";
const { compare, main, QUESTIONS, SOMEONE } = await import("../scripts/portrait-compare.js");
const { sayable } = await import("../src/portrait/guard.js");
const { brain } = await import("./bots-rig.js");

const rig = () => brain((i) => (i.user.includes("<portrait>") ? "With it." : "Without it."));

describe("the portrait, compared", () => {
  it("the one difference is the portrait", async () => {
    const m = rig();
    expect(await compare(QUESTIONS[0]!, m.call)).toMatchObject({ without: "Without it.", with: "With it." });
    const [a, b] = m.of("bot.run").map((c) => c.user).sort((x, y) => x.length - y.length);
    expect(b!.replace(/<portrait>[\s\S]*?<\/portrait>\s*/, "")).toBe(a!.replace(/\n{3,}/g, "\n\n"));
  });
  it("a hello is given nothing, and the person made up is one the reading could have written", async () => {
    expect((await compare("hey", rig().call)).shown).toEqual([]);
    for (const l of SOMEONE.filter((x) => x.from === "chats")) expect(sayable(l.text), l.text).toBe(l.text);
  });
  it("only the ones asked for, and it stops at its cap", async () => {
    const out: string[] = [], say = (s: string) => { out.push(s); };
    expect(await main(["2"], rig().call, say)).toBe(0);
    expect(out.join("\n")).toContain(`2. ${QUESTIONS[1]}`);
    expect(out.join("\n")).not.toContain(QUESTIONS[0]);
    expect(await main(["9"], rig().call, say)).toBe(1);
    process.env.COMPARE_MAX_PAISE = "10";
    try { const m = rig(); await main([], m.call, say); expect(m.of("bot.run")).toHaveLength(0); } finally { delete process.env.COMPARE_MAX_PAISE; }
  });
  it("is in the image", () => { expect(readFileSync(new URL("../../.dockerignore", import.meta.url), "utf8")).toContain("!tulmi/scripts/portrait-compare.ts"); });
});
