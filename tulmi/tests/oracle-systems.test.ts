/** One system, by name (src/oracle/systems.ts): the forgiving match, what a /name is, and the picker. */
import { describe, expect, it } from "vitest";
import { findSystem, systemOf, menuText, PICKER, ORACLE_SYSTEMS, bareAsk } from "../src/oracle/systems.js";

describe("the name", () => {
  it("matches its spelling, its other names, and the same letters shuffled", () => {
    expect(findSystem("vedic")?.id).toBe("bphs");
    expect(findSystem("Jyotish")?.id).toBe("bphs");
    expect(findSystem("bazi")?.id).toBe("chinese");
    expect(findSystem("kalabbah")?.id).toBe("kabbalah");               // the letters of kabbalah, in another order
    expect(findSystem("numerlogy")?.id).toBe("numerology");            // one letter left out
    expect(findSystem("human-design")?.id).toBe("humandesign");
    expect(findSystem("taro")?.id).toBe("tarot");
    expect(findSystem("i-ching")?.id).toBe("iching");
  });

  it("does not guess at what is near nothing, and never takes a name chat keeps", () => {
    expect(findSystem("weather")).toBeNull();
    expect(findSystem("xy")).toBeNull();
    expect(findSystem("help")).toBeNull();
    expect(systemOf("/help")).toBeNull();
    expect(systemOf("/new")).toBeNull();
  });

  it("every name and other name reaches only its own system", () => {
    for (const s of ORACLE_SYSTEMS) for (const n of [s.name, ...(s.also ?? [])]) expect(findSystem(n)?.id).toBe(s.id);
    const names = ORACLE_SYSTEMS.flatMap((s) => [s.name, ...(s.also ?? [])]);
    expect(new Set(names).size).toBe(names.length);
  });
});

describe("a /name in a message", () => {
  it("is only at the start, and keeps the rest", () => {
    expect(systemOf("/bazi  will this year be good?")).toMatchObject({ system: { id: "chinese" }, rest: "will this year be good?" });
    expect(systemOf("  /tarot")).toMatchObject({ system: { id: "tarot" }, rest: "" });
    expect(systemOf("what is /vedic")).toBeNull();
    expect(systemOf("/zzzz what")).toEqual({ unknown: "zzzz", rest: "what" });
  });

  it("with nothing after it asks for a reading of now", () => {
    expect(bareAsk(findSystem("tarot")!)).toBe("What do I most need to hear right now?");
    expect(bareAsk(findSystem("vedic")!)).toBe("What do you see for me right now?");
  });
});

describe("the picker and the menu", () => {
  it("offers the ones people reach for first, each with a line, and the menu names them", () => {
    expect(PICKER.slice(0, 2).map((p) => p.name)).toEqual(["vedic", "bazi"]);
    expect(PICKER.map((p) => p.name)).toEqual(expect.arrayContaining(["kabbalah", "tarot", "shells", "numerology"]));
    expect(PICKER.every((p) => p.line.length > 0 && p.line.length <= 48)).toBe(true);
    expect(menuText("dogs")).toMatch(/^I don't read by \/dogs\. Start your question with one of these: \/vedic, \/bazi/);
  });
});
