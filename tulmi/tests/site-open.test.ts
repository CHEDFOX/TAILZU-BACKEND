/**
 * ONE PAGE OF A SITE THEY ARE SIGNED IN TO, OPENED AS THEM (src/sites/open.ts, docs/made-bots.md "Sites"): with the account's sign-in, whichever device made it, never the
 * same page twice inside the floor, one page of a site at a time, nothing that acts, and three refusals ask them to sign in again.
 */
import { beforeEach, describe, expect, it } from "vitest";

process.env.NODE_ENV = "test";
process.env.DEV_SKIP_AUTH = "true";
process.env.OPENROUTER_API_KEY = "k";
process.env.GROQ_API_KEY = "k";
process.env.CLOUD_BROWSER = "true";
process.env.CLOUD_BROWSER_SITES = "swiggy.com, example.org";
process.env.CLOUD_BROWSER_EVERY_MIN = "20";
process.env.CONNECTOR_TOKEN_KEY = Buffer.alloc(32, 7).toString("base64");

const { AWAY_MS, SitePages, does } = await import("../src/sites/open.js");
const { Sites } = await import("../src/sites/service.js");
const { SiteStore } = await import("../src/sites/store.js");
const { resetConfigForTests } = await import("../src/config.js");
import type { VisitOptions, VisitedPage } from "../src/web/browser/types.js";

const U = "11111111-1111-4111-8111-111111111111", V = "22222222-2222-4222-8222-222222222222";
const EVERY = 20 * 60_000;
const page = (o: Partial<VisitedPage> = {}): VisitedPage => ({
  finalUrl: "https://example.org/", title: "Home", text: "Orders today: 4. Everything is packed and on its way to the people who asked for it.", elements: [], state: { cookies: [{ name: "sid", value: "fresh" }] }, ...o,
});

async function rig(visit: (o: VisitOptions) => Promise<VisitedPage> = async () => page()) {
  const store = new SiteStore(null), seen: VisitOptions[] = [];
  let at = 1_000_000;
  await store.saveLogin(U, "example.org", { cookies: [{ name: "sid", value: "old" }] } as never, "");
  const pages = new SitePages({ store, now: () => at, visit: async (o) => { seen.push(o); return visit(o); } });
  return { store, pages, seen, tick: (ms: number) => { at += ms; } };
}

beforeEach(() => resetConfigForTests());

describe("a page opened as them", () => {
  it("is read with their session, which is kept as the site left it, and not again inside the floor", async () => {
    const r = await rig();
    expect(await r.pages.open(U, "www.example.org")).toMatchObject({ kind: "page", title: "Home", text: expect.stringContaining("Orders today: 4") });
    expect(r.seen[0]!.state).toMatchObject({ cookies: [{ value: "old" }] });
    await r.pages.open(U, "example.org");
    expect(r.seen).toHaveLength(1);
    r.tick(EVERY + 1);
    await r.pages.open(U, "example.org");
    expect(r.seen).toHaveLength(2);
    expect(r.seen[1]!.state).toMatchObject({ cookies: [{ value: "fresh" }] });
  });

  it("is theirs only, on that site only, and never an address that does something", async () => {
    const r = await rig();
    expect(await r.pages.open(V, "example.org")).toEqual({ kind: "signed_out" });
    for (const url of ["https://evil.example.com/x", "http://example.org/", "https://example.org/logout", "https://example.org/orders/9/cancel", "https://example.org/x?action=delete"]) {
      expect(await r.pages.open(U, "example.org", url), url).toEqual({ kind: "not_there" });
    }
    expect(r.seen).toEqual([]);
    expect(does("https://example.org/orders?page=2")).toBe(false);
    expect(does("https://example.org/payments-guide")).toBe(false);
  });

  it("the sign-in made in the app is the account's: it is opened here with no device of theirs on, and kept for all of them", async () => {
    const r = await rig(async () => page({ finalUrl: "https://swiggy.com/", state: { cookies: [{ name: "sid", value: "fresh", domain: ".swiggy.com", path: "/", sameSite: "Lax", secure: true }], storage: [["https://swiggy.com", "k", "new"]] } }));
    const cookie = { name: "sid", value: "old", domain: ".swiggy.com", path: "/" };
    await r.store.saveLogin(U, "swiggy.com", { onPhone: true, cookies: [{ ...cookie, sameSite: "lax" }, { ...cookie, name: "__Host-a", domain: "swiggy.com", sameSite: "none" }], storage: [["https://www.swiggy.com", "k", "theirs"]] } as never, "Asha");
    expect(await r.pages.open(U, "swiggy.com")).toMatchObject({ kind: "page" });
    // As the browser takes them: it would refuse every one of them over a small letter.
    expect(r.seen[0]!.state!.cookies).toEqual([{ ...cookie, sameSite: "Lax" }, { name: "__Host-a", value: "old", url: "https://swiggy.com/", path: "/", secure: true, sameSite: "None" }]);
    const kept = (await r.store.login(U, "swiggy.com"))!;
    expect(kept).toMatchObject({ who: "Asha", fails: 0, profile: { onPhone: true, cookies: [{ value: "fresh", sameSite: "lax" }], storage: [["https://swiggy.com", "k", "new"], ["https://www.swiggy.com", "k", "theirs"]] } });
  });

  it("a page watched on a site they signed in to in the app is read whole, as them, with no device of theirs on", async () => {
    const r = await rig(async () => page({ finalUrl: "https://swiggy.com/orders" }));
    const cookies = [{ name: "sid", value: "old", domain: ".swiggy.com", path: "/" }];
    // No session kept yet: only their phone can.
    await r.store.saveLogin(U, "swiggy.com", { onPhone: true, cookies: [] } as never, "");
    expect(await r.pages.whole(U, "swiggy.com", "https://swiggy.com/orders")).toBeNull();
    await r.store.saveLogin(U, "swiggy.com", { onPhone: true, cookies } as never, "");
    expect(await r.pages.whole(U, "swiggy.com", "https://swiggy.com/orders")).toMatchObject({ finalUrl: "https://swiggy.com/orders", text: expect.stringContaining("Orders today") });
    for (const url of ["https://evil.example.com/x", "https://swiggy.com/logout", "http://swiggy.com/orders"]) expect(await r.pages.whole(U, "swiggy.com", url), url).toBeNull();
    expect(await r.pages.whole(V, "swiggy.com", "https://swiggy.com/orders")).toBeNull();
    // One made in this server's own browser is read as it always was.
    expect(await r.pages.whole(U, "example.org", "https://example.org/")).toBeNull();
    expect(r.seen).toHaveLength(1);
  });

  it("where the site lets no server in, a watch gets nothing, says nothing against the sign-in, and does not knock again for days", async () => {
    const r = await rig(async () => page({ finalUrl: "https://swiggy.com/orders", title: "Access Denied", text: "Access Denied" }));
    await r.store.saveLogin(U, "swiggy.com", { onPhone: true, cookies: [{ name: "sid", value: "old", domain: ".swiggy.com", path: "/" }] } as never, "");
    expect(await r.pages.whole(U, "swiggy.com", "https://swiggy.com/orders")).toBeNull();
    r.tick(EVERY + 1);
    expect(await r.pages.whole(U, "swiggy.com", "https://swiggy.com/orders")).toBeNull();
    expect(r.seen).toHaveLength(1);
    expect((await r.store.login(U, "swiggy.com"))!.fails).toBe(0);
  });

  it("a newer session one of their devices kept during the visit stays", async () => {
    const r = await rig(async () => { await r.store.saveSession(U, "swiggy.com", mine("newer") as never); return page({ finalUrl: "https://swiggy.com/", state: { cookies: [{ name: "sid", value: "fresh", domain: "swiggy.com" }] } }); });
    const mine = (value: string) => ({ onPhone: true, cookies: [{ name: "sid", value, domain: "swiggy.com", path: "/" }] });
    await r.store.saveLogin(U, "swiggy.com", mine("old") as never, "");
    expect(await r.pages.open(U, "swiggy.com")).toMatchObject({ kind: "page" });
    expect((await r.store.login(U, "swiggy.com"))!.profile.cookies).toMatchObject([{ value: "newer" }]);
  });

  it("a site that lets no server in is left to their devices for some days: nothing is counted against the sign-in or saved over it", async () => {
    const session = { onPhone: true, cookies: [{ name: "sid", value: "old", domain: "swiggy.com", path: "/" }] };
    const link = (label: string) => ({ id: "e1", role: "link", label, href: "https://swiggy.com/login" }) as never;
    for (const no of [page({ title: "Access Denied", text: "You don't have permission to access this server." }), page({ finalUrl: "https://swiggy.com/login" }), page({ elements: [link("Sign in")] }), page({ text: "" })]) {
      const r = await rig(async () => no);
      await r.store.saveLogin(U, "swiggy.com", session as never, "");
      expect(await r.pages.open(U, "swiggy.com")).toEqual({ kind: "phone" });
      r.tick(EVERY + 1);
      expect(await r.pages.open(U, "swiggy.com")).toEqual({ kind: "phone" });
      expect(r.seen).toHaveLength(1);
      expect(await r.store.login(U, "swiggy.com")).toMatchObject({ fails: 0, profile: session });
      r.tick(AWAY_MS.refused);
      await r.pages.open(U, "swiggy.com");
      expect(r.seen).toHaveLength(2);
    }
    // One that only failed to open is tried again sooner, and a fresh sign-in in the app is tried at once.
    const r = await rig(async () => { throw new Error("no answer"); });
    await r.store.saveLogin(U, "swiggy.com", session as never, "");
    expect(await r.pages.open(U, "swiggy.com")).toEqual({ kind: "phone" });
    await new Sites({ store: r.store }).connectedOnPhone(U, "swiggy.com");
    await r.pages.open(U, "swiggy.com");
    r.tick(AWAY_MS.failed + 1);
    await r.pages.open(U, "swiggy.com");
    expect(r.seen).toHaveLength(3);
  });

  it("one with no session kept yet, or no browser here, is their devices' to read", async () => {
    const r = await rig();
    await r.store.saveLogin(U, "swiggy.com", { onPhone: true } as never, "");
    expect(await r.pages.open(U, "swiggy.com")).toEqual({ kind: "phone" });
    expect(r.seen).toEqual([]);
    await r.store.saveLogin(U, "swiggy.com", { onPhone: true, cookies: [{ name: "a", value: "b", domain: "swiggy.com" }] } as never, "");
    expect(await new SitePages({ store: r.store }).open(U, "swiggy.com")).toEqual({ kind: "phone" });
  });

  it("opens one page of a site at a time", async () => {
    let going = 0, most = 0;
    const r = await rig(async (o) => { going++; most = Math.max(most, going); await new Promise((f) => setTimeout(f, 5)); going--; return page({ finalUrl: o.url }); });
    await Promise.all(["a", "b", "c"].map((p) => r.pages.open(U, "example.org", `https://example.org/${p}`)));
    expect(r.seen).toHaveLength(3);
    expect(most).toBe(1);
  });

  it("gives the site's own links to go on by, and none that act or lead away", async () => {
    const link = (label: string, href: string) => ({ label, href, role: "link" }) as never;
    const r = await rig(async () => page({ elements: [link("Orders", "https://example.org/orders"), link("Sign out", "https://example.org/logout"), link("Ad", "https://ads.example.com/")] }));
    expect(await r.pages.open(U, "example.org")).toMatchObject({ links: [{ label: "Orders", url: "https://example.org/orders" }] });
  });

  it("after three refusals it is not tried again until they sign in, and what was read is dropped when they sign out", async () => {
    const r = await rig(async (o) => page({ finalUrl: "https://example.org/login", title: "Sign in", text: "Sign in to continue. Password", elements: [], ...(o.url ? {} : {}) }));
    for (let i = 0; i < 4; i++) { expect(await r.pages.open(U, "example.org")).toEqual({ kind: "signed_out" }); r.tick(EVERY + 1); }
    expect(r.seen).toHaveLength(3);
    const s = await rig();
    await s.pages.open(U, "example.org");
    s.pages.forget(U, "example.org");
    await s.pages.open(U, "example.org");
    expect(s.seen).toHaveLength(2);
  });
});
