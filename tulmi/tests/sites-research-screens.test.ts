/**
 * RESEARCHING AN ORDER, IN TALK'S THREAD (screens/sites/research.ts, screens/bots/talkDoor.ts; docs/site-portrait.md).
 *
 * The things worth holding here: what a run says is cleaned before it is drawn, each state of a run draws what it should
 * under the words (the best pick, the reading, the buyers' words being read, nothing for a question), a run that cannot be shown
 * falls back to the cards Talk drew before research, a thread never draws more than two unseen reads and a research read comes
 * first, and the unseen read's steps each end by reading the thread again when they fail.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
});

const { buildBotsScreen } = await import("../src/experience/bots/index.js");
const { fakeDeps } = await import("./support/fixtures.js");
const { lintTree, walk } = await import("./support/lint.js");
const { resetConfigForTests } = await import("../src/config.js");
const { cleanResearch, loadResearchTurn } = await import("../src/experience/bots/screens/sites/research.js");
const { searchRead } = await import("../src/sites/research/phone.js");
import type { OrderOption } from "../src/sites/history/types.js";
import type { Node } from "../../shared/types/sdui.js";

const IST = 330;
const U = "aaaaaaaa-0000-4000-8000-000000000001";
const KEY = Buffer.alloc(32, 9).toString("base64");
const API = "/v1/botsapp/bots/sites";
const PHONE = ["BotsKit", "BotsMotion", "BotMoments", "BotStage", "LiveWords", "VoiceLive", "DoubleTap", "KitExtras", "ActionParams", "AskStream", "BotCall", "PersonBot", "PushButton", "SiteView", "SiteViewWait"];
const TALK = { slug: "talk", name: "Talk", color: "#4A535C" };

beforeEach(() => {
  vi.stubEnv("CLOUD_BROWSER", "true");
  vi.stubEnv("CONNECTOR_TOKEN_KEY", KEY);
  resetConfigForTests();
});
afterEach(() => { vi.unstubAllEnvs(); resetConfigForTests(); });

const BEST: OrderOption = {
  site: "amazon.in", place: "Ambrane", items: [{ name: "Ambrane 65W GaN Charger", qty: 1 }], price: 1299, rating: 4.4, ratings: 9120,
  why: "Charges a phone and a laptop from one plug.", said: "Never gets hot.", host: "reddit.com", url: "https://www.amazon.in/dp/B0X", best: true,
};
const ALT: OrderOption = { site: "amazon.in", place: "Mi", items: [{ name: "Mi 33W Charger", qty: 1 }], price: 899, why: "Cheaper.", url: "https://www.amazon.in/dp/B0Y" };
const PLANNED: OrderOption = { site: "amazon.in", place: "Amazon", items: [], search: true, why: "Search Amazon for “charger”", url: "https://www.amazon.in/s?k=charger" };
const SEARCH = "https://www.amazon.in/s?k=phone+charger";

const run = (state: string, o: Record<string, unknown> = {}, id = "res1") => ({ research: { id, site: "amazon.in", state, want: "phone charger", options: [], ...o } });
const reading = (id = "res1") => run("reading", { reader: { site: "amazon.in", url: SEARCH } }, id);
const turn = (id: string, role: "me" | "bot", text: string, did?: Record<string, string>) => ({
  id, role, text, at: 1_700_000_000_000 + Number(id.replace(/\D/g, "")) * 1000, opens: [], approvals: [], paise: 0, ...(role === "bot" ? { by: TALK } : {}), ...(did ? { did } : {}),
});
const talk = (turns: unknown[]) => ({ "GET /v1/botsapp/talk?limit=40&window=1": { session: "s1", people: [], commands: [], turns } });
const asked = [turn("1", "me", "buy the best phone charger on amazon"), turn("2", "bot", "Finding the best phone charger on Amazon for you.", { research: "res1" })];
const PLAN = { [`POST ${API}/order/plan`]: { options: [PLANNED] } };

const texts = (n: Node | Node[]): string[] => (Array.isArray(n) ? n : [n]).flatMap((x) => walk(x).filter((y) => y.type === "Text").map((y) => String(y.props?.content ?? "")));

async function draw(api: Record<string, unknown>, o: { client?: "phone" | "desktop"; can?: string[] } = {}) {
  const s = await buildBotsScreen({
    screenId: "bots.talk", client: o.client ?? "phone", params: {}, tzOffsetMinutes: IST, user: { id: U, name: "Rahul" },
    can: new Set(o.can ?? PHONE), desk: { pages: o.client === "desktop", notes: false },
  }, fakeDeps({ api }));
  expect(lintTree(s.root!)).toEqual([]);
  const nodes = walk(s.root!);
  return { s, nodes, texts: texts(s.root!), views: nodes.filter((n) => n.type === "SiteView") };
}

describe("a run, cleaned", () => {
  it("keeps what is true of it, with its picks through the same checks as Talk's order card", () => {
    const r = cleanResearch({
      id: "res1", site: "Amazon.in", state: "done", want: "w".repeat(5000), looked: "l".repeat(5000),
      options: [BEST, { ...ALT, url: "javascript:alert(1)" }, { ...ALT, site: "evil.example", url: "https://evil.example/" }, { ...ALT, price: "cheap", image: "https://evil.example/x.jpg" }],
    })!;
    expect(r.site).toBe("amazon.in");
    expect(r.want.length).toBe(80);
    expect(r.looked!.length).toBe(80);
    expect(r.options.map((o) => o.place)).toEqual(["Ambrane", "Mi"]);
    expect(r.options[1]).not.toHaveProperty("price");
    expect(r.options[1]).not.toHaveProperty("image");
  });

  it("is nothing for an id that is not one, a state that is not one, or no site", () => {
    expect(cleanResearch({ id: "../x", site: "a.com", state: "done" })).toBeUndefined();
    expect(cleanResearch({ id: "a".repeat(65), site: "a.com", state: "done" })).toBeUndefined();
    expect(cleanResearch({ id: "r", site: "a.com", state: "exploding" })).toBeUndefined();
    expect(cleanResearch({ id: "r", state: "done" })).toBeUndefined();
    expect(cleanResearch(null)).toBeUndefined();
  });

  it("takes the unseen read only at an address on a site, and only for that site", () => {
    expect(cleanResearch({ id: "r", site: "amazon.in", state: "reading", reader: { site: "amazon.in", url: SEARCH } })!.reader).toEqual({ site: "amazon.in", url: SEARCH });
    for (const reader of [{ site: "amazon.in", url: "javascript:alert(1)" }, { site: "amazon.in", url: "https://evil.example/" }, { site: "evil.example", url: "https://evil.example/" }]) {
      expect(cleanResearch({ id: "r", site: "amazon.in", state: "reading", reader })).not.toHaveProperty("reader");
    }
  });
});

describe("under the words in Talk's thread", () => {
  it("done: the best pick, with the others under it", async () => {
    const r = await draw({ ...talk(asked), [`GET ${API}/research/res1`]: run("done", { options: [BEST, ALT] }) });
    expect(r.texts).toEqual(expect.arrayContaining(["BEST PICK", "Ambrane 65W GaN Charger", "₹1,299", "Also worth a look", "Cash on delivery", "Pay online"]));
    expect(r.views).toEqual([]);
  });

  it("reading, on a phone that draws a site: a card holding the unseen read of the site's search, which posts, reviews, then reads the thread again", async () => {
    const r = await draw({ ...talk(asked), [`GET ${API}/research/res1`]: reading() });
    expect(r.texts).toEqual(expect.arrayContaining(["Finding the best phone charger", "Looking at what Amazon has, then at what people who bought it say."]));
    expect(r.views).toHaveLength(1);
    const v = r.views[0]!;
    expect(v.props).toMatchObject({ mode: "read", url: SEARCH, site: "amazon.in", hosts: ["amazon.in"] });
    expect((v.props!.scripts as { read: string }).read).toBe(searchRead("amazon.in", { wait: true }));
    expect(v.on!.onResult).toEqual({
      kind: "callEndpoint", method: "POST", path: `${API}/research/res1/read`, body: "$event",
      onSuccess: { kind: "callEndpoint", method: "POST", path: `${API}/research/res1/review`, onSuccess: { kind: "refresh" }, onError: { kind: "refresh" } },
      onError: { kind: "refresh" },
    });
  });

  it("reviewing: says what is being read, and a button that asks again for the picks", async () => {
    const r = await draw({ ...talk(asked), [`GET ${API}/research/res1`]: run("reviewing") });
    expect(r.texts).toEqual(expect.arrayContaining(["Reading what buyers say about the top picks.", "Show my picks"]));
    expect(r.views).toEqual([]);
    // Pressed once (inChat.ts once): what was pressed is written first, then the same ask goes out, and the page is read again after it.
    const press = JSON.stringify(r.nodes.find((n) => JSON.stringify(n.on?.onPress ?? {}).includes("/review"))!.on!.onPress);
    expect(press).toContain(`"method":"POST","path":"${API}/research/res1/review"`);
    expect(press.indexOf('"path":"stageGo"')).toBeLessThan(press.indexOf("/review"));
    for (const after of ["onSuccess", "onError"]) expect(press.slice(press.indexOf(`"${after}"`))).toContain('{"kind":"refresh"}');
  });

  it("asking: nothing under the words, which asked the question", async () => {
    const r = await draw({ ...talk(asked), [`GET ${API}/research/res1`]: run("asking", { need: "location" }), ...PLAN });
    expect(r.texts).not.toContain("Finding the best phone charger");
    expect(r.texts).not.toContain("BEST PICK");
    expect(r.texts.join("|")).not.toMatch(/Search Amazon/);
  });

  it("failed, or a run that cannot be had: the cards the same words had before research", async () => {
    for (const research of [run("failed"), undefined]) {
      const api = { ...talk(asked), ...PLAN, ...(research ? { [`GET ${API}/research/res1`]: research } : {}) };
      const r = await draw(api);
      expect(r.texts).toContain("Open Amazon");
      expect(r.texts).not.toContain("BEST PICK");
    }
  });

  it("a client that cannot read a site gets those cards too, for a run still reading", async () => {
    const calls: Array<{ method: string; path: string; body?: unknown }> = [];
    const api = { ...talk(asked), ...PLAN, [`GET ${API}/research/res1`]: reading() };
    for (const o of [{ client: "desktop" as const, can: ["BotsKit"] }, { can: ["BotsKit"] }]) {
      const r = await draw(api, o);
      expect(r.views).toEqual([]);
      expect(r.texts).not.toContain("Finding the best phone charger");
      expect(r.texts).toContain("Open Amazon");
    }
    const s = fakeDeps({ api, calls });
    await loadResearchTurn(s, { client: "phone", can: new Set(["BotsKit"]), tzOffsetMinutes: IST, user: { id: U } } as never, "res1", "charger");
    expect(calls.find((c) => c.path === `${API}/order/plan`)!.body).toEqual({ words: "charger", tz: IST });
  });

  it("done with nothing to show is the old cards too", async () => {
    const r = await draw({ ...talk(asked), ...PLAN, [`GET ${API}/research/res1`]: run("done") });
    expect(r.texts).toContain("Open Amazon");
  });

  it("only the newest two runs are asked for", async () => {
    const turns = [1, 2, 3].flatMap((i) => [turn(`${i}1`, "me", `words ${i}`), turn(`${i}2`, "bot", "Finding.", { research: `res${i}` })]);
    const calls: Array<{ method: string; path: string }> = [];
    const api: Record<string, unknown> = { ...talk(turns), ...PLAN };
    for (const i of [1, 2, 3]) api[`GET ${API}/research/res${i}`] = run("done", { options: [BEST] }, `res${i}`);
    const s = await buildBotsScreen({ screenId: "bots.talk", client: "phone", params: {}, tzOffsetMinutes: IST, user: { id: U, name: "R" }, can: new Set(PHONE) }, fakeDeps({ api, calls }));
    expect(lintTree(s.root!)).toEqual([]);
    expect(calls.filter((c) => c.path.includes("/research/")).map((c) => c.path)).toEqual([`${API}/research/res2`, `${API}/research/res3`]);
  });
});

describe("never more than two unseen reads", () => {
  const history = { [`GET ${API}/readers`]: { readers: [1, 2, 3].map((i) => ({ site: `food${i}.com`, url: `https://www.food${i}.com/orders` })) } };
  const trace = { [`GET ${API}/trace`]: { readers: [1, 2, 3].map((i) => ({ site: `shop${i}.com`, page: "home", url: `https://www.shop${i}.com/` })) } };

  it("a research read goes first and the orders pages take what is left, then the pages of a dossier", async () => {
    const r = await draw({ ...talk(asked), [`GET ${API}/research/res1`]: reading(), ...history, ...trace });
    expect(r.views.map((v) => v.props!.site)).toEqual(["amazon.in", "food1.com"]);
  });

  it("without a research read, the orders pages and then the dossier's, two in all", async () => {
    const one = { [`GET ${API}/readers`]: { readers: [{ site: "food1.com", url: "https://www.food1.com/orders" }] } };
    const r = await draw({ ...talk([turn("1", "me", "hi"), turn("2", "bot", "hello")]), ...one, ...trace });
    expect(r.views.map((v) => v.props!.site)).toEqual(["food1.com", "shop1.com"]);
    const none = await draw({ ...talk([turn("1", "me", "hi"), turn("2", "bot", "hello")]), ...trace });
    expect(none.views.map((v) => v.props!.site)).toEqual(["shop1.com", "shop2.com"]);
  });

  it("an order waiting on its orders page counts too, and so does the research read beside it", async () => {
    const waiting = [turn("1", "me", "order biryani"), turn("2", "bot", "Getting your picks.", { orderWait: "swiggy.com|biryani" }), turn("3", "me", "buy a charger"), turn("4", "bot", "Finding.", { research: "res1" })];
    const api = {
      ...talk(waiting), [`GET ${API}/research/res1`]: reading(), [`POST ${API}/order/plan`]: { options: [] },
      [`GET ${API}/portraits`]: { readers: [{ site: "swiggy.com", url: "https://www.swiggy.com/my-account/orders" }, { site: "swiggy.com", url: "https://www.swiggy.com/other" }], portraits: [] },
      ...history, ...trace,
    };
    const r = await draw(api);
    // Two in all: the research read holds one place, the orders page the other, and nothing else is drawn.
    expect(r.views.map((v) => v.props!.site).sort()).toEqual(["amazon.in", "swiggy.com"]);
  });

  it("two runs both still reading: only the newest holds the read, the older offers its picks", async () => {
    const turns = [turn("1", "me", "a"), turn("2", "bot", "Finding.", { research: "res1" }), turn("3", "me", "b"), turn("4", "bot", "Finding.", { research: "res2" })];
    const r = await draw({ ...talk(turns), [`GET ${API}/research/res1`]: reading("res1"), [`GET ${API}/research/res2`]: reading("res2") });
    expect(r.views).toHaveLength(1);
    expect((r.views[0]!.on!.onResult as { path: string }).path).toBe(`${API}/research/res2/read`);
    expect(r.texts).toContain("Show my picks");
  });

  it("a thread with sites off asks for none of it", async () => {
    vi.stubEnv("CLOUD_BROWSER", "false");
    resetConfigForTests();
    const calls: Array<{ method: string; path: string }> = [];
    const s = await buildBotsScreen({ screenId: "bots.talk", client: "phone", params: {}, tzOffsetMinutes: IST, user: { id: U, name: "R" }, can: new Set(PHONE) }, fakeDeps({ api: talk(asked), calls }));
    expect(lintTree(s.root!)).toEqual([]);
    expect(calls.filter((c) => c.path.includes("/sites/"))).toEqual([]);
  });
});
