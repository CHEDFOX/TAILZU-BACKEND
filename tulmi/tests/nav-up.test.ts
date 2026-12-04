/**
 * GOING UP, NOT FORWARD (experience/bots/kit.ts up, backBar, sidebar): a back arrow that names where it goes, and the window's
 * sidebar, are sent as `replace`, so no build piles the parent (or the place) on top of where the person was and Back never has to
 * walk the whole way back through it.
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.NODE_ENV = "test";
});

const { backBar, up, open, sidebar, SCREENS } = await import("../src/experience/bots/kit.js");
const { ctxFor } = await import("../src/experience/bots/fixtures.js");
const { walk } = await import("../src/experience/bots/lint.js");

type A = { kind: string; replace?: boolean; root?: boolean; screenId?: string };
const actions = (n: unknown): A[] => walk(n as never).flatMap((x) => Object.values((x as { on?: Record<string, A> }).on ?? {}));

describe("up", () => {
  it("a navigate becomes a replace; anything else is left as it is", () => {
    expect(up(open(SCREENS.lingo))).toMatchObject({ kind: "navigate", screenId: SCREENS.lingo, replace: true });
    expect(up({ kind: "navigateBack" })).toEqual({ kind: "navigateBack" });
    expect(up("named")).toBe("named");
  });

  it("a back arrow that names where it goes replaces; a plain one goes back", () => {
    expect(actions(backBar({ onBack: open(SCREENS.code) }))[0]).toMatchObject({ kind: "navigate", replace: true });
    expect(actions(backBar())[0]).toEqual({ kind: "navigateBack" });
  });

  it("the window's sidebar opens its places afresh (root), and as a replace for a build before root", () => {
    const navs = actions(sidebar(ctxFor(SCREENS.talk, "desktop"), "talk")).filter((a) => a.kind === "navigate");
    expect(navs.length).toBeGreaterThan(3);
    for (const a of navs) expect(a, a.screenId).toMatchObject({ root: true, replace: true });
  });
});

describe("Talk and Xode: one switcher, in one place, swapping", () => {
  it("both heads open with the mark and the switcher in the same place; its card swaps, never stacks", async () => {
    const { modeHead, toXode, toTalk, talkTo, openTalkTo, SWITCHING } = await import("../src/experience/bots/screens/shell/modeHead.js");
    expect(toXode).toEqual({ kind: "navigate", screenId: SCREENS.code, root: true, replace: true });
    expect(toTalk).toEqual({ kind: "switchTab", tabId: "talk" });
    // A bot: Talk again, in its own place, with that bot chosen (a tab root takes no params, so the bot rides on this screen).
    expect(talkTo("plan")).toEqual({ kind: "navigate", screenId: SCREENS.talk, params: { in: "plan" }, root: true, replace: true });
    // From a bot's page on another tab: the Talk tab first, so Back is no way out of Talk to where you came from.
    expect(openTalkTo("plan")).toMatchObject({ kind: "sequence", actions: [toTalk, talkTo("plan")] });
    for (const client of ["phone", "desktop"] as const) {
      const ctx = ctxFor(SCREENS.talk, client);
      const talk = modeHead(ctx, "talk"), code = modeHead(ctx, "code");
      const [tRow, cRow] = [talk.children![0]!, code.children![0]!];
      // The mark and the switcher are the first two children of both rows, in the same place: the switcher never moves.
      expect(JSON.stringify(tRow.children![0])).toBe(JSON.stringify(cRow.children![0]));
      for (const k of ["marginLeft", "minHeight", "borderRadius"]) expect(tRow.children![1]!.style?.[k], k).toEqual(cRow.children![1]!.style?.[k]);
      // A tap on it opens the card of every bot.
      expect(actions(tRow.children![1])).toEqual([{ kind: "setState", path: SWITCHING, value: true }]);
      // From Talk the card reaches Xode (in Talk's place) and every bot; from Xode it reaches Xobe (the Talk tab).
      const reach = (n: unknown) => JSON.stringify(actions(n));
      expect(reach(talk)).toContain(JSON.stringify(toXode));
      expect(reach(talk)).toContain(JSON.stringify(talkTo("plan")));
      expect(reach(code)).toContain(JSON.stringify(toTalk));
    }
  });
});
