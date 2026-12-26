/**
 * A WATCH ENDS BY ITSELF (src/sites/life.ts, store.ts settle; docs/sites.md "A watch ends by itself").
 *
 * What went wrong: the sign-in was on the phone, the phone's reader had been taken off its screen, the server skips what is the phone's without a word, and the row
 * went on saying "open". Twenty-three days later two dinners still stood as being watched. What these hold: a watch is one only while its page is read, whatever the
 * reason it is not; it ends in the store, so it takes nobody's place and is told to nobody; and one person's phone in a drawer stops no other page from being read.
 */
import { beforeEach, describe, expect, it } from "vitest";

process.env.NODE_ENV = "test";
process.env.DEV_SKIP_AUTH = "true";
process.env.OPENROUTER_API_KEY = "k";
process.env.GROQ_API_KEY = "k";
process.env.CLOUD_BROWSER = "true";
process.env.CLOUD_BROWSER_EVERY_MIN = "20";
process.env.CLOUD_BROWSER_WATCHES = "2";
process.env.CONNECTOR_TOKEN_KEY = Buffer.alloc(32, 7).toString("base64");

const { ORDERS_LABEL, Sites } = await import("../src/sites/service.js");
const { SiteStore } = await import("../src/sites/store.js");
const { overAt } = await import("../src/sites/life.js");
const { sitesPass } = await import("../src/sites/clock.js");
const { setServerBrowser } = await import("../src/sites/gate.js");
const { resetConfigForTests } = await import("../src/config.js");
import type { VisitedPage } from "../src/web/browser/types.js";

const U = "11111111-1111-4111-8111-111111111111";
const H = 3_600_000, D = 24 * H, T0 = Date.UTC(2026, 11, 3, 18, 0);
const FOOD = "https://www.swiggy.com/my-account/orders", SHOP = "https://www.amazon.in/gp/order/1";
const PAGE = { finalUrl: FOOD, title: "My orders", text: "On its way", elements: [] as never[] };

beforeEach(() => { resetConfigForTests(); setServerBrowser(false); });

/** One clock for the service and the store, as on a server. `card`: what the model makes of a page; null, nothing. */
function rig(o: { visit?: () => Promise<VisitedPage>; card?: () => object | null } = {}) {
  let at = T0;
  const store = new SiteStore(null, () => at);
  const call = (async () => ({ json: o.card ? o.card() : { title: "Dinner", line: "On its way", stages: [] }, paise: 1, model: "fake" })) as never;
  const seen: string[] = [];
  const visit = async (q: { url: string }): Promise<VisitedPage> => { seen.push(q.url); return o.visit ? o.visit() : { ...PAGE, state: { cookies: [] } }; };
  const sites = new Sites({ visit, store, read: { maxPaise: 50, call }, now: () => at });
  return { store, sites, seen, go: (ms: number) => { at += ms; }, state: async (id: string) => (await store.watchesOf(U, ["open", "done", "stopped", "lost", "ended"])).find((w) => w.id === id)?.state };
}
const SIGNED = { cookies: [{ name: "sid", value: "x" }] };

describe("how long a watch lives", () => {
  it("fits what is watched: the same day for food, days unread and weeks in all for the rest, and no end for the orders page X0 keeps", () => {
    const over = (site: string, w: { createdAt?: number; readAt?: number }, label = "It") => (overAt({ site, label, ...w }) - T0) / H;
    expect([over("swiggy.com", { createdAt: T0 }), over("swiggy.com", { createdAt: T0, readAt: T0 + H }), over("swiggy.com", { createdAt: T0, readAt: T0 + 47 * H })]).toEqual([6, 7, 48]);
    expect([over("amazon.in", { createdAt: T0 }), over("visa.example.org", { createdAt: T0, readAt: T0 + 10 * D }), over("amazon.in", { createdAt: T0, readAt: T0 + 59 * D })]).toEqual([72, 13 * 24, 60 * 24]);
    // A row kept before it said when it was asked for goes by when it was read; one that says neither is not judged.
    expect([over("swiggy.com", { readAt: T0 }), overAt({ site: "swiggy.com", label: "It" }), overAt({ site: "swiggy.com", label: ORDERS_LABEL, createdAt: T0 })]).toEqual([6, Infinity, Infinity]);
  });
});

describe("a watch on a sign-in the phone holds, that the phone never reads", () => {
  it("is over by itself on the next look at it, twenty-three days on: in the store, off the list, off the count", async () => {
    const r = rig();
    await r.sites.connectedOnPhone(U, "swiggy.com");
    const [a, b] = [await r.sites.watch(U, FOOD, "Swiggy order"), await r.sites.watch(U, FOOD, "Swiggy veg order")];
    await r.sites.phoneRead(U, a.id, PAGE);
    // The server's own browser may not read it, and passes it by.
    expect([await sitesPass({ sites: r.sites }), r.seen]).toEqual([0, []]);
    expect((await r.sites.list(U)).map((w) => w.state)).toEqual(["open", "open"]);
    await expect(r.sites.watch(U, FOOD, "A third")).rejects.toThrow(/as many things/);

    r.go(23 * D);
    expect(await r.sites.list(U)).toEqual([]);
    // Written down as over, since when it was, and not as something the person stopped or the site refused.
    const kept = await r.store.watchesOf(U, ["ended"]);
    expect(kept.map((w) => [w.label, w.state, w.nextAt, w.endedAt])).toEqual([["Swiggy order", "ended", undefined, T0 + 6 * H], ["Swiggy veg order", "ended", undefined, T0 + 6 * H]]);
    expect([await r.store.openCount(U), (await r.store.watch(b.id))?.state, await r.sites.dueNow()]).toEqual([0, "ended", []]);
    // Its place is free again.
    expect((await r.sites.watch(U, FOOD, "Tonight's")).state).toBe("open");
  });

  it("frees its place even where nothing listed it first, and a read that comes too late is not taken for news", async () => {
    const r = rig();
    await r.sites.connectedOnPhone(U, "swiggy.com");
    const a = await r.sites.watch(U, FOOD, "One");
    await r.sites.watch(U, FOOD, "Two");
    r.go(D);
    expect((await r.sites.watch(U, FOOD, "Three")).label).toBe("Three");
    expect((await r.sites.phoneRead(U, a.id, PAGE)).outcome).toBe("skipped");
  });

  it("goes on for as long as the phone does read it, up to the time such a thing can take", async () => {
    const r = rig();
    await r.sites.connectedOnPhone(U, "swiggy.com");
    const w = await r.sites.watch(U, FOOD, "Dinner");
    for (let h = 0; h < 45; h += 5) { expect((await r.sites.phoneRead(U, w.id, PAGE)).outcome, `${h} h`).toBe("read"); r.go(5 * H); }
    expect(await r.state(w.id)).toBe("open");
    r.go(4 * H); // 49 hours in all
    expect(await r.state(w.id)).toBe("ended");
  });

  it("is handed to the phone to read when its turn has come, and nothing else is", async () => {
    const r = rig();
    await r.sites.connectedOnPhone(U, "swiggy.com");
    await r.sites.signIn(U, "amazon.in", SIGNED);
    const w = await r.sites.watch(U, FOOD, "Dinner");
    await r.sites.watch(U, SHOP, "Headphones"); // the server's own to read
    expect(await r.sites.forPhone(U)).toEqual([{ id: w.id, site: "swiggy.com", url: FOOD }]);
    await r.sites.phoneRead(U, w.id, PAGE);
    expect(await r.sites.forPhone(U)).toEqual([]);
    r.go(21 * 60_000);
    expect((await r.sites.forPhone(U)).map((x) => x.id)).toEqual([w.id]);
    r.go(D);
    expect(await r.sites.forPhone(U)).toEqual([]);
  });
});

describe("a watch the server reads", () => {
  it("whose page will not open, or says nothing, is over too: no failure has to be counted for it", async () => {
    for (const o of [{ visit: async (): Promise<VisitedPage> => { throw new Error("down"); } }, { card: () => null }]) {
      const r = rig(o);
      await r.sites.signIn(U, "amazon.in", SIGNED);
      const w = await r.sites.watch(U, SHOP, "Headphones");
      for (let n = 0; n < 71; n++) { await sitesPass({ sites: r.sites }); r.go(H); }
      expect([await r.state(w.id), r.seen.length]).toEqual(["open", 71]);
      r.go(H);
      expect([await sitesPass({ sites: r.sites }), await r.state(w.id), r.seen.length]).toEqual([0, "ended", 71]);
    }
  });

  it("about one order ends when that order has come, though it is read on the orders page; the one X0 keeps there does not", async () => {
    const r = rig({ card: () => ({ title: "Behrouz", line: "Delivered", stages: [], done: true }) });
    setServerBrowser(true);
    await r.sites.signIn(U, "swiggy.com", SIGNED);
    const w = await r.sites.watch(U, FOOD, "Swiggy order");
    expect(await sitesPass({ sites: r.sites })).toBe(2);
    expect((await r.store.watchesOf(U, ["open", "done"])).map((x) => [x.label, x.state]).sort()).toEqual([["Swiggy order", "done"], [ORDERS_LABEL, "open"]]);
    r.go(90 * D);
    expect([await r.state(w.id), (await r.store.watchesOf(U, ["open"])).map((x) => x.label)]).toEqual(["done", [ORDERS_LABEL]]);
  });

  it("is read however many phones are in drawers", async () => {
    const r = rig();
    for (let n = 0; n < 60; n++) {
      const who = `phone-${n}`;
      await r.sites.connectedOnPhone(who, "amazon.in");
      await r.sites.watch(who, SHOP, "A parcel");
    }
    await r.sites.signIn(U, "amazon.in", SIGNED);
    r.go(1);
    await r.sites.watch(U, SHOP, "Headphones");
    // Sixty stand before it in the queue, and none of them is the server's to read.
    const looked = [await sitesPass({ sites: r.sites }), await sitesPass({ sites: r.sites })];
    expect([looked, r.seen]).toEqual([[0, 1], [SHOP]]);
  });
});

describe("the sign-in goes", () => {
  it("signing out stops what was watched there, and nothing on another site", async () => {
    const r = rig();
    await r.sites.connectedOnPhone(U, "swiggy.com");
    await r.sites.connectedOnPhone(U, "amazon.in");
    const [food, shop] = [await r.sites.watch(U, FOOD, "Dinner"), await r.sites.watch(U, SHOP, "Headphones")];
    await r.sites.signOut(U, "www.swiggy.com");
    expect([await r.state(food.id), await r.state(shop.id)]).toEqual(["stopped", "open"]);
  });

  it("to the phone: the orders page X0 kept here is let go, and its place with it", async () => {
    const r = rig();
    setServerBrowser(true);
    await r.sites.signIn(U, "swiggy.com", SIGNED);
    expect((await r.store.watchesOf(U, ["open"])).map((w) => w.label)).toEqual([ORDERS_LABEL]);
    await r.sites.connectedOnPhone(U, "swiggy.com");
    expect(await r.store.openCount(U)).toBe(0);
    // One left behind from before that was done: it gives up its place when the place is needed, and at the clock's next look.
    for (const how of ["place", "clock"]) {
      const old = await r.store.addWatch({ ownerId: U, site: "swiggy.com", url: FOOD, label: ORDERS_LABEL, state: "open", nextAt: T0 });
      if (how === "place") { await r.sites.watch(U, FOOD, "One"); await r.sites.watch(U, FOOD, "Two"); } else await sitesPass({ sites: r.sites });
      expect(await r.state(old.id), how).toBe("stopped");
    }
  });
});

describe("in the database", () => {
  /** As much of the client as the watches use: rows, filters, one update. */
  function fakeDb(rows: Array<Record<string, unknown>>) {
    const chain = (run: (keep: (r: Record<string, unknown>) => boolean) => unknown) => {
      const tests: Array<(r: Record<string, unknown>) => boolean> = [];
      const b: Record<string, unknown> = {
        eq: (k: string, v: unknown) => { tests.push((r) => r[k] === v); return b; }, in: (k: string, v: unknown[]) => { tests.push((r) => v.includes(r[k])); return b; },
        lte: (k: string, v: string) => { tests.push((r) => r[k] !== null && String(r[k]) <= v); return b; }, order: () => b, limit: () => b,
        maybeSingle: async () => ({ data: (run((r) => tests.every((t) => t(r))) as unknown[])[0] ?? null, error: null }),
        then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: run((r) => tests.every((t) => t(r))), error: null }).then(ok),
      };
      return b;
    };
    return { from: () => ({
      select: () => chain((keep) => rows.filter(keep).map((r) => ({ ...r }))),
      update: (patch: Record<string, unknown>) => chain((keep) => { for (const r of rows.filter(keep)) Object.assign(r, patch); return []; }),
    }) } as never;
  }

  it("a row weeks old comes right by itself on the next read, with nothing to run first; one that is fresh, or over already, is left alone", async () => {
    const iso = (n: number) => new Date(n).toISOString();
    const row = (id: string, o: object) => ({ id, owner_id: U, site: "swiggy.com", url: FOOD, label: "Swiggy order", state: "open", card: { title: "Dinner", line: "", stages: [] }, created_at: iso(T0), read_at: iso(T0 + H), next_at: iso(T0 + H), done_at: null, ...o });
    const now = T0 + 23 * D;
    const rows: Array<Record<string, unknown>> = [
      row("old", {}), row("never", { read_at: null, card: null }), row("fresh", { created_at: iso(now - H), read_at: iso(now - H), next_at: iso(now) }), row("stopped", { state: "stopped", next_at: null }),
    ];
    const store = new SiteStore(fakeDb(rows), () => now);
    expect((await store.watchesOf(U, ["open", "done", "ended"])).map((w) => [w.id, w.state, w.endedAt])).toEqual([["old", "ended", T0 + 7 * H], ["never", "ended", T0 + 6 * H], ["fresh", "open", undefined]]);
    expect(rows.map((r) => [r.id, r.state, r.next_at, r.done_at])).toEqual([
      ["old", "ended", null, iso(T0 + 7 * H)], ["never", "ended", null, iso(T0 + 6 * H)], ["fresh", "open", iso(now), null], ["stopped", "stopped", null, null],
    ]);
    // The count and the clock's queue put it right as well, whichever comes first.
    for (const read of [() => store.openCount(U), () => store.due(now).then((l) => l.length), () => store.watch("old").then((w) => (w?.state === "open" ? 2 : 1))]) {
      rows[0] = row("old", {});
      expect([await read(), rows[0].state]).toEqual([1, "ended"]);
    }
  });
});
