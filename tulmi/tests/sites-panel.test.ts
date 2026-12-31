/**
 * THE PANEL'S TIMINGS (sites/frames.ts, docs/sites.md §panel).
 *
 * The point of these: a panel costs a person's data and their patience, and both are spent by sending pictures they
 * did not need. Nothing here runs on a clock — frames are pushed by the page and gated, and the panel ends on a
 * signal. These hold that, exactly, with no browser anywhere near them.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

process.env.NODE_ENV = "test";
// The config is re-parsed whenever a test resets it, and a parse needs these: without them getConfig() throws,
// encrypt() throws under it, and a swallowed save looks exactly like a panel that did not keep the session.
process.env.OPENROUTER_API_KEY = "k";
process.env.GROQ_API_KEY = "k";
process.env.DEV_SKIP_AUTH = "true";

const { BUSY_FPS, FrameGate, IDLE_END_MS, PanelLife, QUIET_FPS, END_WORDS } = await import("../src/sites/frames.js");

describe("how often a frame goes", () => {
  it("sends the first at once: a panel that opens to nothing looks broken", () => {
    const g = new FrameGate();
    expect(g.frame(1000)).toBe(true);
  });

  it("holds a page that will not settle to the quiet rate, however fast it changes", () => {
    const g = new FrameGate();
    expect(g.frame(0)).toBe(true);
    // A spinner firing every 16 ms is 62 chances in a second. The cap is what the person's data actually pays for.
    let offered = 0, sent = 0;
    for (let t = 16; t <= 1000; t += 16) { offered += 1; if (g.frame(t)) sent += 1; }
    expect(offered).toBeGreaterThan(60);
    expect(sent).toBeLessThanOrEqual(QUIET_FPS);
    expect(sent).toBeGreaterThan(0);
  });

  it("lifts the cap right after they touch something, because that is when they are watching", () => {
    const g = new FrameGate();
    g.frame(0);
    // Quiet: the next is not due yet.
    expect(g.frame(100)).toBe(false);
    g.touched(100);
    // Busy: 12 a second, so 84 ms is enough.
    expect(g.frame(100 + Math.ceil(1000 / BUSY_FPS))).toBe(true);
  });

  it("falls back to quiet once the moment has passed", () => {
    const g = new FrameGate({ busyMs: 500 });
    g.frame(0);
    g.touched(0);
    // Busy: 83 ms is enough.
    expect(g.frame(100)).toBe(true);
    // Past the busy window, the quiet gap applies again: 100 ms after the last one is too soon.
    expect(g.frame(700)).toBe(true); // 600 ms since the last: due either way
    expect(g.frame(800)).toBe(false); // 100 ms since the last, and no longer busy
    expect(g.frame(700 + 1000 / QUIET_FPS)).toBe(true);
  });

  it("keeps the newest and drops the rest: an old frame is not worth sending late", () => {
    const g = new FrameGate();
    g.frame(0);
    // Three arrive inside one gap; none of the first two goes, and the one that does is the latest moment.
    expect(g.frame(50)).toBe(false);
    expect(g.frame(100)).toBe(false);
    const at = 1000 / QUIET_FPS;
    expect(g.frame(at)).toBe(true);
  });
});

describe("when the panel is over", () => {
  it("ends the moment they are signed in, whatever the clocks say", () => {
    const l = new PanelLife(0);
    expect(l.over(1000, false)).toBeNull();
    expect(l.over(1000, true)).toBe("signed_in");
  });

  it("closes on somebody who walked away, and says so kindly", () => {
    const l = new PanelLife(0);
    expect(l.over(IDLE_END_MS - 1, false)).toBeNull();
    expect(l.over(IDLE_END_MS, false)).toBe("left");
    expect(END_WORDS.left).toContain("nothing happened");
  });

  it("anything at all keeps it alive: a frame from the page counts as much as a tap", () => {
    const l = new PanelLife(0);
    l.alive(IDLE_END_MS - 1);
    expect(l.over(IDLE_END_MS, false)).toBeNull();
    expect(l.over(IDLE_END_MS * 2 - 1, false)).toBe("left");
  });

  it("has a ceiling, as a backstop and not as the mechanism", () => {
    const l = new PanelLife(0, { hardMs: 10_000 });
    // Busy the whole time, so idle never fires: the ceiling is what ends it.
    for (let t = 0; t < 10_000; t += 1000) l.alive(t);
    expect(l.over(9_999, false)).toBeNull();
    expect(l.over(10_000, false)).toBe("too_long");
  });

  it("every ending has words for the person", () => {
    for (const k of ["signed_in", "said_done", "cancelled", "left", "too_long"] as const) {
      expect(END_WORDS[k].length).toBeGreaterThan(3);
    }
  });
});

// ===================================================================== the panel itself

const { Panels } = await import("../src/sites/panel.js");
const { SiteStore } = await import("../src/sites/store.js");
const { resetConfigForTests } = await import("../src/config.js");
import type { HeldPage } from "../src/web/browser/types.js";

const U = "aaaaaaaa-0000-4000-8000-000000000001";

/** A held page, faked: it records what was done to it and can be told what the page looks like. */
function fakePage(o: { signedIn?: boolean } = {}) {
  const did: string[] = [];
  let send: ((j: string, m: { width: number; height: number }) => void) | null = null;
  const forgot: string[] = [];
  let closed = false;
  const page: HeldPage = {
    onFrame(cb) { send = cb; },
    async tap(x, y) { did.push(`tap ${x},${y}`); },
    async type(t) { did.push(`type ${t}`); },
    async key(k) { did.push(`key ${k}`); },
    async scroll(d) { did.push(`scroll ${d}`); },
    async resize(w, h) { did.push(`resize ${w}x${h}`); },
    async look() {
      did.push("look");
      return o.signedIn
        ? { finalUrl: "https://swiggy.com/account", title: "Your account", elements: [] }
        : { finalUrl: "https://swiggy.com/login", title: "Sign in", elements: [{ id: "e1", role: "secret" }] };
    },
    async state() { return { cookies: [{ name: "sid", value: "kept" }] }; },
    async forgetHost(h) { forgot.push(h); },
    async close() { closed = true; },
  };
  return { page, did, forgot, sent: () => send, isClosed: () => closed, setIn: (v: boolean) => { o.signedIn = v; } };
}

describe("the panel", () => {
  const envOn = () => {
    vi.stubEnv("CLOUD_BROWSER", "true");
    vi.stubEnv("CLOUD_BROWSER_SITES", "swiggy.com");
    vi.stubEnv("CONNECTOR_TOKEN_KEY", Buffer.alloc(32, 3).toString("base64"));
    resetConfigForTests();
  };

  describe("noticing they are in, instead of asking", () => {
    const rig = async (o: { signedIn?: boolean } = {}) => {
      envOn();
      let at = 1_000_000;
      const f = fakePage(o);
      const store = new SiteStore(null);
      const panels = new Panels({ hold: async () => f.page, store, now: () => at });
      const v = await panels.open(U, "https://swiggy.com/login");
      return { f, panels, store, id: v.id, on: (ms: number) => { at += ms; } };
    };

    it("closes itself and keeps the session once the sign-in page is behind them", async () => {
      const { f, panels, store, id, on } = await rig();
      // Still on the sign-in page: nothing happens, however long it is polled.
      on(5_000);
      expect((await panels.poll(id, U)).ended).toBeUndefined();
      // Through it.
      f.setIn(true);
      on(5_000);
      expect((await panels.poll(id, U)).ended).toBe("said_done");
      expect(await store.login(U, "swiggy.com")).not.toBeNull();
      vi.unstubAllEnvs(); resetConfigForTests();
    });

    // THE GUARD. A page part way through opening does not look like a sign-in either, and closing on that would
    // write a signed-out session over a good slip and call it success.
    it("will not close a panel that has never looked like a sign-in page", async () => {
      const { panels, store, id, on } = await rig({ signedIn: true });
      for (let i = 0; i < 4; i++) { on(5_000); expect((await panels.poll(id, U)).ended).toBeUndefined(); }
      expect(await store.login(U, "swiggy.com")).toBeNull();
      vi.unstubAllEnvs(); resetConfigForTests();
    });

    it("reads the page every few seconds, not on every poll", async () => {
      const { f, panels, id, on } = await rig();
      const looks = () => f.did.filter((d) => d === "look").length;
      await panels.poll(id, U); await panels.poll(id, U); await panels.poll(id, U);
      expect(looks()).toBe(0);
      on(5_000);
      await panels.poll(id, U);
      expect(looks()).toBe(1);
      vi.unstubAllEnvs(); resetConfigForTests();
    });
  });

  it("makes the browser the shape of the box it is drawn in", async () => {
    envOn();
    const f = fakePage();
    const panels = new Panels({ hold: async () => f.page, store: new SiteStore(null) });
    const v = await panels.open(U, "https://swiggy.com/login");
    expect([v.width, v.height]).toEqual([412, 915]);

    // What a phone really has room for, once the card and its margins are taken out.
    const sized = await panels.size(v.id, U, 358, 523);
    expect([sized.width, sized.height]).toEqual([358, 523]);
    expect(f.did).toContain("resize 358x523");

    // Said twice, done once.
    await panels.size(v.id, U, 358, 523);
    expect(f.did.filter((d) => d.startsWith("resize"))).toHaveLength(1);

    // The width is held near a phone's, because that is what makes a site lay out for one.
    const wide = await panels.size(v.id, U, 1400, 900);
    expect(wide.width).toBe(480);
    vi.unstubAllEnvs(); resetConfigForTests();
  });

  it("opens on any public site, and never on an address or a private name", async () => {
    envOn();
    const f = fakePage();
    const panels = new Panels({ hold: async () => f.page, store: new SiteStore(null) });
    // Not a public site: an IP address, this machine, the network behind it.
    for (const url of ["https://127.0.0.1/login", "https://10.0.0.5/", "http://localhost:8080/", "https://router.lan/", "https://db.internal/"]) {
      await expect(panels.open(U, url), url).rejects.toThrow(/can't sign in/i);
    }
    expect((await panels.open(U, "https://swiggy.com/login")).site).toBe("swiggy.com");
    // Any site a person wants, on no list (what it is kept under once signed in is siteOf's: "myntra.com").
    expect((await panels.open(U, "https://www.myntra.com/login")).site).toBe("www.myntra.com");
    vi.unstubAllEnvs(); resetConfigForTests();
  });

  it("pins the page to the shop and the social hosts, and nothing else", async () => {
    envOn();
    let allow: RegExp[] = [];
    const f = fakePage();
    const panels = new Panels({ hold: async (o) => { allow = o.allow ?? []; return f.page; }, store: new SiteStore(null) });
    await panels.open(U, "https://swiggy.com/login");
    const ok = (u: string) => allow.some((re) => re.test(u));
    expect(ok("https://swiggy.com/login")).toBe(true);
    expect(ok("https://www.swiggy.com/x")).toBe(true);
    expect(ok("https://accounts.google.com/o/oauth2/auth")).toBe(true);
    // The two that matter: nowhere else, and not a lookalike.
    expect(ok("https://evil.example/login")).toBe(false);
    expect(ok("https://swiggy.com.evil.net/login")).toBe(false);
    vi.unstubAllEnvs(); resetConfigForTests();
  });

  it("passes a touch through as a real event, and nothing else is passed through at all", async () => {
    envOn();
    const f = fakePage();
    const panels = new Panels({ hold: async () => f.page, store: new SiteStore(null) });
    const v = await panels.open(U, "https://swiggy.com/login");
    await panels.touch(v.id, U, { tap: { x: 10, y: 20 } });
    await panels.touch(v.id, U, { type: "98765" });
    await panels.touch(v.id, U, { key: "Enter" });
    expect(f.did).toEqual(["tap 10,20", "type 98765", "key Enter"]);
    vi.unstubAllEnvs(); resetConfigForTests();
  });

  it("will not believe \"I'm signed in\" while the page is still the sign-in page", async () => {
    envOn();
    const f = fakePage({ signedIn: false });
    const store = new SiteStore(null);
    const panels = new Panels({ hold: async () => f.page, store });
    const v = await panels.open(U, "https://swiggy.com/login");
    const no = await panels.done(v.id, U);
    // Closing here would save a signed-OUT session over a good one, which is the mistake the watcher made once.
    expect(no.signedIn).toBe(false);
    expect(await store.login(U, "swiggy.com")).toBeNull();
    expect(f.isClosed()).toBe(false);
    vi.unstubAllEnvs(); resetConfigForTests();
  });

  it("THROWS GOOGLE AWAY AND KEEPS THE SHOP once they really are in", async () => {
    envOn();
    const f = fakePage({ signedIn: true });
    const store = new SiteStore(null);
    const panels = new Panels({ hold: async () => f.page, store });
    const v = await panels.open(U, "https://swiggy.com/login");
    const yes = await panels.done(v.id, U);
    expect(yes.signedIn).toBe(true);
    // The handshake needed Google; the session does not. Gone before the state is even read.
    expect(f.forgot).toContain("accounts.google.com");
    expect(f.forgot).toContain("appleid.apple.com");
    const login = await store.login(U, "swiggy.com");
    expect(login?.profile.cookies).toEqual([{ name: "sid", value: "kept" }]);
    expect(f.isClosed()).toBe(true);
    vi.unstubAllEnvs(); resetConfigForTests();
  });

  it("is one a person: opening a second shuts the first, so two never hold two of the browser's places", async () => {
    envOn();
    const a = fakePage(); const b = fakePage();
    let next = a;
    const panels = new Panels({ hold: async () => next.page, store: new SiteStore(null) });
    await panels.open(U, "https://swiggy.com/login");
    next = b;
    await panels.open(U, "https://swiggy.com/login");
    expect(a.isClosed()).toBe(true);
    expect(panels.openCount).toBe(1);
    vi.unstubAllEnvs(); resetConfigForTests();
  });

  it("closes a panel nobody came back to, and says so kindly", async () => {
    envOn();
    const f = fakePage();
    let at = 1_000_000;
    const panels = new Panels({ hold: async () => f.page, store: new SiteStore(null), now: () => at });
    const v = await panels.open(U, "https://swiggy.com/login");
    at += 90_000;
    const gone = await panels.poll(v.id, U);
    expect(gone.ended).toBe("left");
    expect(gone.message).toContain("nothing happened");
    expect(f.isClosed()).toBe(true);
    vi.unstubAllEnvs(); resetConfigForTests();
  });

  it("is nobody else's to touch", async () => {
    envOn();
    const f = fakePage();
    const panels = new Panels({ hold: async () => f.page, store: new SiteStore(null) });
    const v = await panels.open(U, "https://swiggy.com/login");
    await expect(panels.touch(v.id, "bbbbbbbb-0000-4000-8000-000000000002", { tap: { x: 1, y: 1 } })).rejects.toThrow(/isn't open/i);
    vi.unstubAllEnvs(); resetConfigForTests();
  });
});

// ===================================================================== the ticket, and the page it is written into

const { registerSitesRoutes: regRoutes } = await import("../src/routes/bots/botsSites.js");
const { resetWebFindsForTests, WEB_FINDS_DAILY } = await import("../src/sites/find.js");
const { Sites: SitesSvc } = await import("../src/sites/service.js");
const { panelPage, PANEL_PAGE_CLOCK } = await import("../src/sites/panelHost.js");
const { createHash } = await import("node:crypto");
const Fast = (await import("fastify")).default;

const OTHER = "bbbbbbbb-0000-4000-8000-000000000002";
const RL2 = { rateLimit: { max: 1000, timeWindow: 60_000 } };

/**
 * THE TICKET IS THE WHOLE OF THE PAGE'S AUTHORITY, so these are the tests that matter: what it reaches, what a
 * wrong one gets, and that it stops working the moment the panel does.
 */
describe("the panel's ticket", () => {
  const envOn = () => {
    vi.stubEnv("CLOUD_BROWSER", "true");
    vi.stubEnv("CLOUD_BROWSER_SITES", "swiggy.com");
    vi.stubEnv("CONNECTOR_TOKEN_KEY", Buffer.alloc(32, 3).toString("base64"));
    vi.stubEnv("DEV_SKIP_AUTH", "true");
    resetConfigForTests();
  };

  async function server(signedIn = false) {
    envOn();
    const f = fakePage({ signedIn });
    const store = new SiteStore(null);
    const panels = new Panels({ hold: async () => f.page, store });
    const app = Fast();
    regRoutes(app, RL2 as never, {
      sites: new SitesSvc({ visit: async () => ({ finalUrl: "https://swiggy.com/", title: "", text: "", elements: [], state: { cookies: [] } }), store }),
      panels,
    });
    await app.ready();
    const open = await app.inject({
      method: "POST", url: "/v1/botsapp/bots/sites/panel",
      headers: { authorization: `Bearer ${U}` }, payload: { url: "https://swiggy.com/login" },
    });
    return { app, f, panels, store, opened: open.json() as { id: string; ticket: string } };
  }

  it("is handed out once, on the one call that makes the panel", async () => {
    const { app, opened } = await server();
    expect(typeof opened.ticket).toBe("string");
    expect(opened.ticket.length).toBeGreaterThan(30);
    // Every other answer leaves it out, including the one that reports on the same panel.
    const look = await app.inject({ method: "GET", url: `/v1/botsapp/bots/sites/panel/${opened.id}`, headers: { authorization: `Bearer ${U}` } });
    expect(look.json()).not.toHaveProperty("ticket");
    await app.close();
  });

  it("the page can drive its own panel with it, and no bearer at all", async () => {
    const { app, f, opened } = await server();
    const t = `/v1/botsapp/bots/sites/panel/t/${opened.ticket}`;
    const tap = await app.inject({ method: "POST", url: `${t}/touch`, payload: { tap: { x: 10, y: 20 } } });
    expect(tap.statusCode).toBe(200);
    expect(f.did).toContain("tap 10,20");
    const look = await app.inject({ method: "GET", url: t });
    expect(look.statusCode).toBe(200);
    await app.close();
  });

  it("A WRONG TICKET GETS THE SAME ANSWER AS A CLOSED ONE, and reaches nothing", async () => {
    const { app, f, opened } = await server();
    for (const bad of ["", "nope", opened.ticket.slice(0, -1), `${opened.ticket}x`, opened.id]) {
      const r = await app.inject({ method: "POST", url: `/v1/botsapp/bots/sites/panel/t/${bad}/touch`, payload: { tap: { x: 1, y: 1 } } });
      expect(r.statusCode).toBe(404);
    }
    expect(f.did).toEqual([]);
    await app.close();
  });

  it("it dies with the panel", async () => {
    const { app, opened } = await server();
    const t = `/v1/botsapp/bots/sites/panel/t/${opened.ticket}`;
    expect((await app.inject({ method: "DELETE", url: t })).statusCode).toBe(200);
    // The panel is shut, so the secret that reached it is worth nothing at all.
    expect((await app.inject({ method: "GET", url: t })).statusCode).toBe(404);
    expect((await app.inject({ method: "POST", url: `${t}/touch`, payload: { key: "Enter" } })).statusCode).toBe(404);
    await app.close();
  });

  it("it is one panel, not one person: it cannot reach another panel of theirs", async () => {
    const { app, panels, opened } = await server();
    // A second panel for the same person (ONE_EACH shuts the first, which is the point: the old ticket is dead).
    const again = await app.inject({
      method: "POST", url: "/v1/botsapp/bots/sites/panel",
      headers: { authorization: `Bearer ${U}` }, payload: { url: "https://swiggy.com/login" },
    });
    const two = again.json() as { id: string; ticket: string };
    expect(two.ticket).not.toBe(opened.ticket);
    expect(panels.idForTicket(opened.ticket)).toBe(null);
    expect(panels.idForTicket(two.ticket)).toBe(two.id);
    await app.close();
  });

  it("it carries no touch the bearer route would not take either", async () => {
    const { app, f, opened } = await server();
    const t = `/v1/botsapp/bots/sites/panel/t/${opened.ticket}`;
    for (const bad of [{}, { key: "Escape" }, { tap: { x: -1, y: 5 } }, { type: "" }, { scroll: "down" }]) {
      expect((await app.inject({ method: "POST", url: `${t}/touch`, payload: bad })).statusCode).toBe(400);
    }
    expect(f.did).toEqual([]);
    // And the two it does take are held to the same limits.
    await app.inject({ method: "POST", url: `${t}/touch`, payload: { type: "x".repeat(500) } });
    await app.inject({ method: "POST", url: `${t}/touch`, payload: { scroll: 99_999 } });
    expect(f.did).toEqual([`type ${"x".repeat(200)}`, "scroll 2000"]);
    await app.close();
  });

  it("it is still the owner's call: a held account is refused, ticket or not", async () => {
    const { app, opened } = await server();
    const t = `/v1/botsapp/bots/sites/panel/t/${opened.ticket}`;
    vi.stubEnv("CLOUD_BROWSER_USERS", OTHER);   // the owner is no longer allowed
    resetConfigForTests();
    expect((await app.inject({ method: "GET", url: t })).statusCode).toBe(404);
    await app.close();
  });
});

describe("the page the panel is drawn in", () => {
  const made = () => panelPage({
    id: "p1", ticket: "TICKET-VALUE", site: "swiggy.com", width: 412, height: 915, frame: "AAAA",
    origin: "https://api.x0bot.com",
  });

  it("may talk to this API and nothing else, and run only its own script", async () => {
    const { html } = made();
    expect(html).toContain("connect-src https://api.x0bot.com");
    expect(html).toContain("default-src &#39;none&#39;");
    // Named by hash, so the policy is the hash of what actually runs: a changed script is a refused script.
    const hash = /script-src &#39;sha256-([A-Za-z0-9+/=]+)&#39;/.exec(html)?.[1];
    expect(hash).toBeTruthy();
    const body = /<script>([\s\S]*)<\/script>/.exec(html)?.[1] ?? "";
    expect(createHash("sha256").update(body, "utf8").digest("base64")).toBe(hash);
    // No frame, no form, no base to be moved to, and pictures only as data.
    expect(html).toContain("frame-src &#39;none&#39;");
    expect(html).toContain("form-action &#39;none&#39;");
    expect(html).toContain("base-uri &#39;none&#39;");
    expect(html).toContain("img-src data:");
  });

  it("carries the browser's own size, because that is what a tap is scaled back through", () => {
    const { html } = made();
    expect(html).toContain("w: 412");
    expect(html).toContain("h: 915");
    expect(html).toContain("page.w - 1");
    expect(html).toContain("page.h - 1");
  });

  it("THE BOX IS EMPTIED BEFORE THE CALL GOES OUT, never after", () => {
    // A box that still holds a password while a request is in flight is a box that can be read off the screen, or
    // out of a crash. The order of these two lines is the whole promise.
    const body = /<script>([\s\S]*)<\/script>/.exec(made().html)?.[1] ?? "";
    const cleared = body.indexOf("box.value = \"\";");
    const sent = body.indexOf("touch({ type: t })");
    expect(cleared).toBeGreaterThan(-1);
    expect(sent).toBeGreaterThan(cleared);
  });

  it("the box helps with nothing: no autofill, no correction, no capitals", () => {
    const { html } = made();
    for (const off of ['autocomplete="off"', 'autocorrect="off"', 'autocapitalize="off"', 'spellcheck="false"']) {
      expect(html).toContain(off);
    }
  });

  it("says which site, escaped, so a host can never be markup", () => {
    const { html } = panelPage({ id: "p", ticket: "t", site: '"><script>bad()</script>', width: 1, height: 1, origin: "https://api.x0bot.com" });
    expect(html).not.toContain("<script>bad()");
    expect(html).toContain("&lt;script&gt;bad()");
  });

  it("holds its clock to the server's own, because asking faster buys nothing", () => {
    const { html } = made();
    expect(html).toContain(`QUIET = ${PANEL_PAGE_CLOCK.QUIET_MS}`);
    expect(html).toContain(`BUSY = ${PANEL_PAGE_CLOCK.BUSY_MS}`);
  });

  it("draws the first frame it was given, and nothing when there is none", () => {
    expect(made().html).toContain('src="data:image/jpeg;base64,AAAA"');
    const none = panelPage({ id: "p", ticket: "t", site: "a.com", width: 1, height: 1, origin: "https://api.x0bot.com" });
    expect(none.html).toContain('<img id="f" alt="a.com">');
  });
});

/** "Connect a site" (src/sites/find.ts): any site, by its name or its address; a name we do not know looked up on Find. */
describe("finding a site (GET .../sites/search)", () => {
  async function server(webSearch?: (q: string) => Promise<{ results: Array<{ title: string; url: string }> }>) {
    // From a clean slate: a test above leaves CLOUD_BROWSER_USERS naming somebody else.
    vi.unstubAllEnvs();
    vi.stubEnv("CLOUD_BROWSER", "true");
    vi.stubEnv("CLOUD_BROWSER_SITES", "swiggy.com");
    vi.stubEnv("CONNECTOR_TOKEN_KEY", Buffer.alloc(32, 3).toString("base64"));
    vi.stubEnv("DEV_SKIP_AUTH", "true");
    resetConfigForTests();
    resetWebFindsForTests();
    const asked: string[] = [];
    const app = Fast();
    regRoutes(app, RL2 as never, {
      sites: new SitesSvc({ visit: async () => ({ finalUrl: "", title: "", text: "", elements: [], state: { cookies: [] } }), store: new SiteStore(null) }),
      ...(webSearch ? { webSearch: (async (q: string) => { asked.push(q); return { plan: {}, via: [], cached: false, ...(await webSearch(q)) }; }) as never } : {}),
    });
    await app.ready();
    type Row = { id: string; name: string; host: string; signIn: string; checked: boolean };
    const get = async (q: string, web = false) => (await app.inject({
      method: "GET", url: `/v1/botsapp/bots/sites/search?q=${encodeURIComponent(q)}${web ? "&web=1" : ""}`, headers: { authorization: `Bearer ${U}` },
    })).json() as { q: string; web: boolean; results: Row[] };
    return { app, get, asked };
  }
  afterEach(() => { vi.unstubAllEnvs(); resetConfigForTests(); });

  it("the sites we checked by name, at their own sign-in page; under two letters nothing was searched", async () => {
    const { app, get } = await server();
    const swi = await get("swi");
    expect(swi.q).toBe("swi");
    expect(swi.results[0]).toMatchObject({ id: "swiggy", signIn: "https://www.swiggy.com/auth", checked: true });
    // The first letter: nothing searched, and not "Nothing by that name" either.
    expect(await get("s")).toEqual({ q: "", web: false, results: [] });
    expect(await get(" ")).toEqual({ q: "", web: false, results: [] });
    await app.close();
  });

  it("any site typed as its address: its own row at once, opened as typed", async () => {
    const { app, get } = await server();
    const m = await get("okhai.com");
    expect(m.results).toEqual([expect.objectContaining({ name: "Okhai", host: "okhai.com", signIn: "https://okhai.com/", checked: false, line: "okhai.com" })]);
    expect(m.results[0]).not.toHaveProperty("note");
    // Written any way: a path is kept, http becomes https, the "www." is not what it is kept under.
    expect((await get("http://www.chumbak.com/login")).results[0]).toMatchObject({ host: "chumbak.com", signIn: "https://www.chumbak.com/login" });
    // A directory site typed as its address is the directory's own row (src/sites/directory.ts).
    expect((await get("myntra.com")).results).toEqual([expect.objectContaining({ id: "myntra", host: "myntra.com", checked: true, line: "Fashion · myntra.com" })]);
    // A catalog site typed as its address is the catalog's own row, at its own sign-in page.
    expect((await get("swiggy.com")).results).toEqual([expect.objectContaining({ id: "swiggy", signIn: "https://www.swiggy.com/auth", checked: true })]);
    // Never an address that is not a public site.
    for (const q of ["127.0.0.1", "localhost:3000", "router.lan", "https://10.0.0.1/", "user:pw@myntra.com", "javascript:alert(1)", "files.internal"]) {
      expect((await get(q)).results, q).toEqual([]);
    }
    await app.close();
  });

  it("on Find the site is looked at first: one for sale has nothing to add and says so; one with a sign-in opens on it", async () => {
    const { setSignInFetchForTests } = await import("../src/sites/signInFind.js");
    setSignInFetchForTests(async (url) => {
      const r = new Response(url.includes("greenleaf") ? "<h1>greenleafcafe.com is for sale</h1>" : `<a href="/account/login">Log in</a>`);
      Object.defineProperty(r, "url", { value: url });
      return r;
    });
    const { app, get } = await server();
    try {
      // Half typed, nothing is asked of anybody.
      expect((await get("greenleafcafe.com")).results[0]).not.toHaveProperty("note");
      expect((await get("greenleafcafe.com", true)).results[0]).toMatchObject({ host: "greenleafcafe.com", signIn: "", note: "This address is for sale. There's no site here." });
      expect((await get("okhai.org", true)).results[0]).toMatchObject({ host: "okhai.org", signIn: "https://okhai.org/account/login" });
    } finally { setSignInFetchForTests(null); await app.close(); }
  });

  it("a name we do not know: nothing as it is typed, then its official site from the web on Find", async () => {
    const { app, get, asked } = await server(async () => ({ results: [
      { title: "Okhai: Wikipedia", url: "https://en.wikipedia.org/wiki/Okhai" },
      { title: "Okhai Reviews | Read Customer Service Reviews", url: "https://www.trustpilot.com/review/okhai.com" },
      { title: "Online Shopping for Ethnic Wear & Home Decor - Okhai", url: "https://www.okhai.com/" },
      { title: "Okhai - Online Shopping App", url: "https://www.okhai.com/shop/app" },
      { title: "Cheap kurta sale", url: "https://kurta-deals.example.net/" },
    ] }));
    const typed = await get("okhai");
    expect(typed).toEqual({ q: "okhai", web: false, results: [] });
    expect(asked).toEqual([]);
    const found = await get("okhai", true);
    expect(found.web).toBe(true);
    // One row a site, only where the address carries the name: never the encyclopaedia, the review site or a stranger.
    expect(found.results).toEqual([expect.objectContaining({ host: "okhai.com", signIn: "https://www.okhai.com/", checked: false })]);
    expect(found.results[0]).not.toHaveProperty("note");
    expect(asked).toHaveLength(1);
    // A name the catalog knows never asks the web.
    await get("swiggy", true);
    expect(asked).toHaveLength(1);
    await app.close();
  });

  // "hdfc bank" used to be answered with PayPal and the web never asked: a row that is only near it hid the real site.
  it("a row that is only near what they typed does not hide the site itself: the web's comes first", async () => {
    const { app, get, asked } = await server(async () => ({ results: [{ title: "Decathlon Coaching Academy", url: "https://www.decathloncoaching.in/" }] }));
    const typed = await get("decathlon coaching");
    expect(typed.results.map((r) => r.host)).not.toContain("decathloncoaching.in");
    const found = await get("decathlon coaching", true);
    expect(asked).toHaveLength(1);
    expect(found.results[0]).toMatchObject({ host: "decathloncoaching.in" });
    // What it is by name never asks.
    for (const q of ["netflix", "hdfc bank", "linkedin", "food"]) expect((await get(q, true)).results.length, q).toBeGreaterThan(0);
    expect(asked).toHaveLength(1);
    await app.close();
  });

  it("the web is asked only so often a day, and a lookup that fails is just nothing found", async () => {
    let n = 0;
    const { app, get } = await server(async () => { n++; if (n === 1) throw new Error("down"); return { results: [{ title: "Chumbak", url: "https://www.chumbak.com/" }] }; });
    expect(await get("chumbak", true)).toEqual({ q: "chumbak", web: true, results: [] });
    expect((await get("chumbak", true)).results[0]).toMatchObject({ host: "chumbak.com", name: "Chumbak" });
    for (let i = 0; i < 40; i++) await get("chumbak", true);
    expect(n).toBe(WEB_FINDS_DAILY);
    await app.close();
  });
});
