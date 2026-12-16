/**
 * A BOT'S STEPS IN THE CHAT (screens/sites/act.ts): no button to tap. The answer that carries them starts them as the chat
 * is read, and draws them as a card that ticks them off, with the unseen page that does them; anywhere the run is not loaded
 * the answer keeps its button, which opens the steps screen.
 */
import { describe, expect, it } from "vitest";

process.env.NODE_ENV = "test";
process.env.DEV_SKIP_AUTH = "true";
process.env.OPENROUTER_API_KEY = "k";
process.env.GROQ_API_KEY = "k";
process.env.CONNECTOR_TOKEN_KEY = Buffer.alloc(32, 9).toString("base64");

const { ctxFor, sampleLive, fakeDeps } = await import("../src/experience/bots/fixtures.js");
const { SCREENS } = await import("../src/experience/bots/kit.js");
const { walk } = await import("../src/experience/bots/lint.js");
const { chatTurns } = await import("../src/experience/bots/screens/bots/parts.js");
const { loadActs } = await import("../src/experience/bots/screens/sites/act.js");
const { sealSiteAct, SITE_ACT_SCHEME } = await import("../src/bots/blueprint/siteAct.js");

const PHONE = ["BotsKit", "SiteView", "SiteViewWait"];
const ctx = (can = PHONE) => ctxFor(SCREENS.chat, "phone", sampleLive(), { can: new Set(can) });
const USER = "00000000-0000-4000-8000-00000000aaaa";

function answer() {
  const s = sealSiteAct({ userId: USER, botId: "b", bot: "Shop keeper", site: "freshbasket.in", steps: [{ do: "open", target: "https://www.freshbasket.in/stock" }, { do: "click", target: "Save" }], why: "update rice stock", now: Date.now() });
  const token = s.ok ? s.token : "";
  const id = JSON.parse(Buffer.from(token.split(".")[0]!, "base64url").toString("utf8")).id as string;
  const turn = { id: "t2", role: "bot" as const, text: "Updating Rice to 12 on Freshbasket.", at: Date.now(), opens: [{ label: "Do it on freshbasket.in", url: `${SITE_ACT_SCHEME}${token}` }], approvals: [], paise: 0 };
  const run = { id, site: "freshbasket.in", state: "running", n: 1, total: 2, url: "https://www.freshbasket.in/stock", start: "https://www.freshbasket.in/stock", still: 0, tries: 0, stretches: 1, at: 1 };
  return { token, id, turn, run };
}
const words = (nodes: any[]) => nodes.flatMap((n) => walk(n)).filter((n) => n.type === "Text").map((n) => String(n.props?.content ?? ""));

describe("a bot's steps in its chat", () => {
  it("started as the chat is read, on a phone that can do them unseen; nothing started anywhere else", async () => {
    const a = answer();
    const calls: Array<{ method: string; path: string; body?: unknown }> = [];
    const deps = fakeDeps({ api: { "POST /v1/botsapp/bots/sites/act/run": { run: a.run } }, calls });
    expect(await loadActs(ctx(), deps, [{ role: "me", opens: [] }, a.turn])).toEqual({ [a.id]: a.run });
    expect(calls.map((c) => c.body)).toEqual([{ t: a.token }]);
    const none: typeof calls = [];
    expect(await loadActs(ctx(["BotsKit", "SiteView"]), fakeDeps({ api: {}, calls: none }), [a.turn])).toEqual({});
    expect(none).toEqual([]);
  });

  it("drawn as a card that ticks them off, with the unseen page doing them, and no button to tap", () => {
    const a = answer();
    const nodes = chatTurns(ctx(), { slug: "shop" }, [a.turn as never], { acts: { [a.id]: a.run as never } });
    const w = words(nodes);
    expect(w).toEqual(expect.arrayContaining(["Shop keeper on Freshbasket", "Update rice stock", "I'm doing this on Freshbasket for you. You don't need to do anything."]));
    expect(w).not.toContain("Do it on freshbasket.in");
    const sv = nodes.flatMap((n) => walk(n)).filter((n) => n.type === "SiteView");
    expect(sv).toHaveLength(1);
    expect(sv[0]!.props).toMatchObject({ mode: "read", url: "https://www.freshbasket.in/stock", site: "freshbasket.in" });
  });

  it("done, it says so; without a run loaded, the answer keeps its button", () => {
    const a = answer();
    const done = words(chatTurns(ctx(), { slug: "shop" }, [a.turn as never], { acts: { [a.id]: { ...a.run, state: "done", n: 2 } as never } }));
    expect(done).toContain("Done on Freshbasket");
    expect(words(chatTurns(ctx(), { slug: "shop" }, [a.turn as never]))).toContain("Do it on freshbasket.in");
  });
});
