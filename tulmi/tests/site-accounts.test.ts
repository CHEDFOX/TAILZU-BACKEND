/**
 * MORE THAN ONE ACCOUNT ON A SITE (sites/accounts.ts, sites/service.ts, routes/bots/botsSites.ts, screens/sites/accounts.ts; docs/sites.md).
 *
 * What is worth holding: one is in use at a time and the others are kept whole; two never mix; a session of one is never written over another;
 * signing out of the site forgets them all; nobody reaches another person's. The cookie values in here are made up.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Fastify from "fastify";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
});

vi.mock("../src/auth/supabase.js", async (orig) => {
  const real = await orig<typeof import("../src/auth/supabase.js")>();
  return { ...real, resolveUser: async (h: string | undefined) => { const id = h?.replace(/^Bearer\s+/i, "").trim(); return id ? { id } : null; } };
});

const { Accounts, AccountStore, ACCOUNTS_MAX } = await import("../src/sites/accounts.js");
const { Sites } = await import("../src/sites/service.js");
const { SiteStore } = await import("../src/sites/store.js");
const { registerSitesRoutes } = await import("../src/routes/bots/botsSites.js");
const { resetConfigForTests } = await import("../src/config.js");
const { cleanSites } = await import("../src/experience/bots/sites.js");
const { buildBotsScreen } = await import("../src/experience/bots/index.js");
const { fakeDeps } = await import("./support/fixtures.js");
const { lintTree, walk } = await import("./support/lint.js");

const U = "aaaaaaaa-0000-4000-8000-000000000001", V = "bbbbbbbb-0000-4000-8000-000000000002";
const SITE = "swiggy.com", BASE = "/v1/botsapp/bots/sites", AT = `${BASE}/session/${SITE}`;
const RL = { rateLimit: { max: 1000, timeWindow: 60_000 } };
const as = (u: string) => ({ authorization: `Bearer ${u}` });
const session = (value: string) => ({ cookies: [{ name: "sid", value, domain: ".swiggy.com", path: "/", secure: true, httpOnly: true }], storage: [["https://www.swiggy.com", "who", value]] });

beforeEach(() => { vi.stubEnv("CLOUD_BROWSER", "true"); vi.stubEnv("CONNECTOR_TOKEN_KEY", Buffer.alloc(32, 9).toString("base64")); resetConfigForTests(); });
afterEach(() => { vi.unstubAllEnvs(); resetConfigForTests(); });

function rig() {
  const store = new SiteStore(null), away = new AccountStore(null);
  const sites = new Sites({ store, accounts: new Accounts(store, away) });
  const value = async (u = U): Promise<string | undefined> => (await sites.sessionOf(u, SITE))?.cookies[0]?.value;
  /** A sign-in as the phone does it: the session first, then "connected". */
  const signIn = async (v: string, who: string, another = false): Promise<void> => {
    await sites.keepSession(U, SITE, session(v), another ? "new" : undefined);
    await sites.connectedOnPhone(U, SITE, who, { newAccount: another });
  };
  const list = async () => (await sites.logins(U))[0]?.accounts ?? [];
  return { store, away, sites, value, signIn, list };
}

describe("one in use, the others kept", () => {
  it("one account is the site as it always was: nothing of several is said", async () => {
    const r = rig();
    await r.signIn("one", "Rahul");
    expect((await r.sites.logins(U))[0]).not.toHaveProperty("accounts");
  });

  it("another beside it takes its place, and going back brings the first one back whole", async () => {
    const r = rig();
    await r.signIn("one", "Rahul");
    await r.store.setOrdersUrl(U, SITE, "https://www.swiggy.com/orders");
    await r.signIn("two", "Asha", true);
    expect(await r.value()).toBe("two");
    expect(await r.list()).toEqual([{ id: "first", who: "Asha", using: true }, expect.objectContaining({ who: "Rahul", using: false })]);
    expect((await r.store.login(U, SITE))?.ordersUrl).toBeUndefined();
    const rahul = (await r.list())[1]!.id;
    await r.sites.useAccount(U, "www.swiggy.com", rahul);
    expect(await r.value()).toBe("one");
    expect((await r.store.login(U, SITE))?.ordersUrl).toBe("https://www.swiggy.com/orders");
    expect((await r.list()).map((a) => [a.who, a.using])).toEqual([["Rahul", true], ["Asha", false]]);
    // The one in use, asked for again: nothing moves.
    await r.sites.useAccount(U, SITE, rahul);
    expect((await r.list()).map((a) => a.who)).toEqual(["Rahul", "Asha"]);
  });

  it("two changes asked for at once leave one of each, and none lost", async () => {
    const r = rig();
    await r.signIn("one", "Rahul"); await r.signIn("two", "Asha", true); await r.signIn("three", "Meera", true);
    const [, a, b] = await r.list();
    await Promise.all([r.sites.useAccount(U, SITE, a!.id), r.sites.useAccount(U, SITE, b!.id)]);
    expect((await r.list()).map((x) => x.who).sort()).toEqual(["Asha", "Meera", "Rahul"]);
    expect((await r.list()).filter((x) => x.using)).toHaveLength(1);
  });

  it("the same account signed in to twice is one account", async () => {
    const r = rig();
    await r.signIn("old", "Rahul"); await r.signIn("new", "rahul ", true);
    expect(await r.list()).toEqual([]);
    expect(await r.value()).toBe("new");
  });

  it("an unnamed one is told apart by a number, and there is an end to how many", async () => {
    const r = rig();
    await r.sites.keepSession(U, SITE, session("a"));
    for (let i = 1; i < ACCOUNTS_MAX; i++) await r.sites.keepSession(U, SITE, session(`b${i}`), "new");
    expect((await r.list()).map((a) => a.who)).toContain("Account 1");
    expect(new Set((await r.list()).map((a) => a.who)).size).toBe(ACCOUNTS_MAX);
    await expect(r.sites.keepSession(U, SITE, session("c"), "new")).rejects.toMatchObject({ status: 409 });
    expect(await r.value()).toBe(`b${ACCOUNTS_MAX - 1}`);
  });

  it("a session of one that is not in use is never written over the one that is", async () => {
    const r = rig();
    await r.signIn("one", "Rahul"); await r.signIn("two", "Asha", true);
    const rahul = (await r.list())[1]!.id;
    await expect(r.sites.keepSession(U, SITE, session("late"), rahul)).rejects.toMatchObject({ status: 404 });
    expect(await r.value()).toBe("two");
  });

  it("another account with no session kept is not one: the first keeps its name", async () => {
    const r = rig();
    await r.signIn("one", "Rahul");
    await expect(r.sites.connectedOnPhone(U, SITE, "Asha", { newAccount: true })).rejects.toMatchObject({ status: 409 });
    await expect(r.sites.keepSession(U, SITE, { cookies: [] }, "new")).rejects.toMatchObject({ status: 400 });
    expect((await r.sites.logins(U))[0]!.who).toBe("Rahul");
  });

  it("what was learned is told to be another's when the account changes, and signing out forgets every one", async () => {
    const r = rig(), told: string[] = [];
    r.sites.onAccountChange(async (u, s) => { told.push(`${u}:${s}`); });
    await r.signIn("one", "Rahul"); expect(told).toHaveLength(0);
    await r.signIn("two", "Asha", true); expect(told).toHaveLength(1);
    await r.sites.useAccount(U, SITE, (await r.list())[1]!.id); expect(told).toEqual([`${U}:${SITE}`, `${U}:${SITE}`]);
    await r.sites.signOut(U, SITE);
    expect(await r.away.list(U)).toEqual([]);
    expect(await r.value()).toBeUndefined();
  });

  it("a site believes them again once they signed in, in the middle of anything", async () => {
    const r = rig();
    await r.signIn("one", "Rahul");
    for (let i = 0; i < 3; i++) await r.store.noteRefusal(U, SITE);
    expect((await r.sites.logins(U))[0]!.needsSignIn).toBe(true);
    await r.sites.believedAgain(U, "www.swiggy.com");
    expect((await r.sites.logins(U))[0]!.needsSignIn).toBeUndefined();
    expect(await r.value()).toBe("one");
  });
});

describe("the routes", () => {
  async function server() {
    const r = rig(), learned: string[] = [], app = Fastify();
    registerSitesRoutes(app, RL as never, { sites: r.sites, learnSignIn: async (site, url) => { learned.push(`${site} ${url}`); } });
    await app.ready();
    const req = (method: "GET" | "PUT" | "POST" | "DELETE", url: string, payload?: unknown, u = U) => app.inject({ method, url, headers: as(u), ...(payload ? { payload: payload as never } : {}) });
    return { ...r, app, req, learned };
  }

  it("a new account starts with no session, is kept beside the first, and each is used by its id", async () => {
    const { req, app, learned } = await server();
    await req("PUT", AT, session("one"));
    const went = { site: SITE, url: `https://${SITE}/#x0=${encodeURIComponent(JSON.stringify({ i: "/auth/login", w: "Rahul" }))}` };
    expect((await req("POST", `${BASE}/connected`, { site: SITE, went })).json().view.logins[0]).toMatchObject({ who: "Rahul" });
    expect(learned).toEqual([`${SITE} https://${SITE}/auth/login`]);
    expect((await req("GET", `${AT}?account=new`)).statusCode).toBe(404);
    await req("PUT", `${AT}?account=new`, session("two"));
    const two = (await req("POST", `${BASE}/connected`, { site: SITE, account: "new", who: "Asha" })).json().view.logins[0];
    expect(two.accounts.map((a: { who: string }) => a.who)).toEqual(["Asha", "Rahul"]);
    expect(JSON.stringify(two)).not.toMatch(/"one"|"two"|cookies/);
    const id = two.accounts[1].id;
    expect((await req("GET", `${AT}?account=${id}`)).json().cookies[0].value).toBe("one");
    expect((await req("GET", AT)).json().cookies[0].value).toBe("one");
    expect((await req("POST", `${BASE}/account/use`, { site: SITE, id: "nope" })).statusCode).toBe(404);
    await app.close();
  });

  it("nobody uses, reads or removes another person's", async () => {
    const { req, app, signIn, list } = await server();
    await signIn("one", "Rahul"); await signIn("two", "Asha", true);
    const id = (await list())[1]!.id;
    expect((await req("GET", `${AT}?account=${id}`, undefined, V)).statusCode).toBe(404);
    expect((await req("POST", `${BASE}/account/use`, { site: SITE, id }, V)).statusCode).toBe(404);
    await req("DELETE", `${BASE}/account/${id}`, undefined, V);
    expect(await list()).toHaveLength(2);
    expect((await req("DELETE", `${BASE}/account/${id}`)).statusCode).toBe(200);
    expect(await list()).toEqual([]);
    expect((await req("GET", `${AT}?account=../x`)).statusCode).toBe(404);
    await app.close();
  });
});

describe("the screen", () => {
  const PHONE = ["BotsKit", "BotsMotion", "BotMoments", "BotStage", "LiveWords", "KitExtras", "ActionParams", "PersonBot", "SiteView", "SiteViewSession2"];
  const ACCOUNTS = [{ id: "first", who: "Asha", using: true }, { id: "cccccccc-0000-4000-8000-000000000003", who: "Rahul", using: false, needsSignIn: true }];
  const draw = async (login: Record<string, unknown>, can = PHONE) => {
    const s = await buildBotsScreen({ screenId: "bots.site.portrait", client: "phone", params: { site: SITE }, tzOffsetMinutes: 330, user: { id: U, name: "Rahul" }, can: new Set(can), desk: { pages: false, notes: false } } as never,
      fakeDeps({ api: { [`GET ${BASE}`]: { most: 6, canAdd: [SITE], logins: [{ site: SITE, usedAt: 1_000_000, onPhone: true, ...login }], watches: [] } } }));
    expect(lintTree(s.root!)).toEqual([]);
    return { all: JSON.stringify(s), texts: walk(s.root!).filter((n) => n.type === "Text").map((n) => String(n.props?.content ?? "")) };
  };

  it("the site's page has each account, Use and Remove on the ones not in use, and a way to add one", async () => {
    const d = await draw({ who: "Asha", accounts: ACCOUNTS });
    expect(d.texts).toEqual(expect.arrayContaining(["Accounts", "Asha", "In use", "Rahul", "Use", "Remove", "Add another account"]));
    expect(d.texts.filter((t) => t === "Use")).toHaveLength(1);
    expect(d.all).toContain(`${BASE}/account/use`);
    expect(d.all).toContain('"account":"new"');
  });

  it("with one account, only the way to add one; and not on a build that cannot hold two apart", async () => {
    expect((await draw({ who: "Asha" })).texts).toContain("Add another account");
    expect((await draw({ who: "Asha" }, PHONE.filter((c) => c !== "SiteViewSession2"))).texts).not.toContain("Add another account");
  });

  it("what the server says of accounts is cleaned like the rest of it", () => {
    const l = cleanSites({ most: 6, canAdd: [], watches: [], logins: [{ site: SITE, usedAt: 1, accounts: [...ACCOUNTS, { id: "../x", who: "Bad" }, 7] }] }).logins[0]!;
    expect(l.accounts?.map((a) => a.who)).toEqual(["Asha", "Rahul"]);
  });
});
