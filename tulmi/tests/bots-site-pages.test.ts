/**
 * A SITE SAID BY ITS NAME ALONE (src/bots/blueprint/pages.ts, look.ts; docs/made-bots.md "Checks"): X0 finds the pages a job needs from the
 * site's own links, each is looked at on its own, and nobody is ever asked for a page.
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.NODE_ENV = "test"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; process.env.CONNECTOR_TOKEN_KEY = "a".repeat(64); });

const { ALICE, brain } = await import("./bots-rig.js");
const { everyLink } = await import("../src/web/extract.js");
const { pickPages, waysOn, wholeSite, PICK_KEPT_MS } = await import("../src/bots/blueprint/pages.js");
const { look } = await import("../src/bots/blueprint/look.js");
const { MemoryLookStore } = await import("../src/bots/blueprint/looks.js");
const { changed } = await import("../src/bots/blueprint/change.js");
const { runJob } = await import("../src/bots/blueprint/jobRun.js");
const { pagesWords } = await import("../src/bots/blueprint/words.js");
const { readBlueprint } = await import("../src/bots/blueprint/types.js");
const { WebError } = await import("../src/web/error.js");

const HOME = "https://mysite.example.com/", P = (p: string) => `https://mysite.example.com${p}`;
const LINKS = ["/prices", "/blog", "/about", "/terms", "/status", "/careers", "/shop"].map((p) => ({ text: p.slice(1), url: P(p) }));
const JOB = { name: "Look", task: "Tell me when a price moves." };
const SITE = [{ kind: "page" as const, url: HOME }];

function site(o: { pages?: Record<string, string | Error>; pick?: string[] | null } = {}) {
  const pages: Record<string, string | Error> = { [HOME]: "Welcome", [P("/prices")]: "Basic ₹499", [P("/blog")]: "First post", ...o.pages };
  const read: string[] = [], picks: Array<{ most: number }> = [];
  const t = { now: 1_000 };
  const d = {
    now: () => t.now, sleep: async () => undefined,
    read: async (u: string) => { read.push(u); const p = pages[u]; if (p === undefined || p instanceof Error) throw p ?? new WebError("http_404"); return { title: "", text: p, menu: u === HOME ? LINKS : [] }; },
    pick: async (_u: string, a: { most: number }) => { picks.push(a); return o.pick === undefined ? [P("/prices"), P("/blog")] : o.pick; },
  };
  return { d, pages, read, picks, t };
}
const seenOf = (l: Awaited<ReturnType<typeof look>>) => l.flatMap((x) => (x.seen ? [x.seen] : []));

describe("the ways on from a front page", () => {
  it("are all its links, the menus' and the footer's too, each once", () => {
    const html = `<html><body><nav><a href="/prices">Prices</a><a href="/blog"><span>Our</span> blog</a></nav><main><p>Welcome to the bakery. <a href="/prices#top">See prices</a></p></main>
      <footer><a href="https://blog.other.example/">Elsewhere</a><a aria-label="Status" href="/status"><svg></svg></a><a href="mailto:x@y.example">Mail</a><a href="/none"></a></footer></body></html>`;
    expect(everyLink(html, HOME)).toEqual([
      { text: "Prices", url: P("/prices") }, { text: "Our blog", url: P("/blog") }, { text: "Elsewhere", url: "https://blog.other.example/" }, { text: "Status", url: P("/status") },
    ]);
  });

  it("keep to the site and to pages: none that acts, no file, and not the front page again", () => {
    const l = (url: string) => ({ label: "x", url });
    expect(waysOn("https://www.mysite.example.com/", [
      l(P("/prices")), l(P("/prices/")), l(P("/")), l("https://blog.mysite.example.com/"), l("https://evilmysite.example.com/"), l("https://example.com/"), l(P("/logout")), l(P("/menu.pdf")), { label: "", url: P("/blank") },
    ]).map((w) => w.url)).toEqual([P("/prices"), "https://blog.mysite.example.com/"]);
    expect([wholeSite(HOME), wholeSite(P("/prices")), wholeSite(`${HOME}?p=2`)]).toEqual([true, false, false]);
  });

  it("are picked by number, so no address is made up; with few enough nothing is asked, and with no model nothing is picked yet", async () => {
    const ask = { job: JOB, site: HOME, links: LINKS.map((l) => ({ label: l.text, url: l.url })), most: 5 };
    const m = brain(() => ({ json: { pages: [1, 5, 99, 1] } }));
    expect(await pickPages({ call: m.call }, ALICE, ask)).toEqual([P("/prices"), P("/status")]);
    expect(m.sent[0]).toMatchObject({ purpose: "bot.pages", tier: "tiny" });
    expect(m.sent[0]!.user).toContain("Tell me when a price moves.");
    expect(m.sent[0]!.user).toContain("5. status (/status)");
    expect(await pickPages({ call: brain(() => new Error("down")).call }, ALICE, ask)).toBeNull();
    expect(await pickPages({ call: m.call }, ALICE, { ...ask, links: ask.links.slice(0, 3) })).toEqual([P("/prices"), P("/blog"), P("/about")]);
    expect(m.sent).toHaveLength(1);
  });
});

describe("a site looked at whole", () => {
  it("its pages are found once, each is held against itself, and what changed says which page", async () => {
    const s = site();
    const a = await look(s.d, ALICE, SITE, [], JOB);
    expect(a.map((x) => [x.source, x.status])).toEqual([[HOME, "first"], [P("/prices"), "first"], [P("/blog"), "first"]]);
    expect(a[1]!.of).toBe(HOME);
    s.pages[P("/prices")] = "Basic ₹399";
    const b = await look(s.d, ALICE, SITE, seenOf(a), JOB);
    expect(b.map((x) => x.status)).toEqual(["same", "new", "same"]);
    expect(b[1]).toMatchObject({ added: ["Basic ₹399"], gone: ["Basic ₹499"] });
    expect(s.picks).toHaveLength(1);
  });

  it("they are found again when the job is about something else, and after a week; a page met then is no news", async () => {
    const s = site({ pick: [P("/prices")] });
    const a = seenOf(await look(s.d, ALICE, SITE, [], JOB));
    s.d.pick = async (_u, x) => { s.picks.push(x); return [P("/prices"), P("/blog")]; };
    s.t.now += PICK_KEPT_MS - 1;
    expect(await look(s.d, ALICE, SITE, a, JOB)).toHaveLength(2);
    const b = await look(s.d, ALICE, SITE, a, { ...JOB, task: "Tell me about new posts." });
    expect(b.map((x) => x.status)).toEqual(["same", "same", "same"]);
    s.t.now += 2;
    expect(await look(s.d, ALICE, SITE, a, JOB)).toHaveLength(3);
    expect(s.picks).toHaveLength(3);
  });

  it("a site that is down is one thing that is down, and a page of it that is, is said by itself", async () => {
    const s = site();
    const a = seenOf(await look(s.d, ALICE, SITE, [], JOB));
    s.pages[HOME] = new WebError("timeout");
    const b = await look(s.d, ALICE, SITE, a, JOB);
    expect(b.map((x) => [x.source, x.status])).toEqual([[HOME, "down"]]);
    expect(b[0]!.seen!.pages!.urls).toEqual([P("/prices"), P("/blog")]);
    s.pages[HOME] = "Welcome";
    s.pages[P("/prices")] = new WebError("http_500");
    const c = await look(s.d, ALICE, SITE, [...a.slice(1), b[0]!.seen!], JOB);
    expect(c.map((x) => x.status)).toEqual(["back", "down", "same"]);
  });

  it("with no model to pick, its front page is looked at and the next look asks again; a page they named themselves is looked at once", async () => {
    const s = site({ pick: null });
    const a = await look(s.d, ALICE, SITE, [], JOB);
    expect(a).toHaveLength(1);
    expect(a[0]!.seen!.pages).toBeUndefined();
    await look(s.d, ALICE, SITE, seenOf(a), JOB);
    expect(s.picks).toHaveLength(2);
    const t = site();
    await look(t.d, ALICE, [...SITE, { kind: "page", url: P("/prices") }], [], JOB);
    expect(t.read.filter((u) => u === P("/prices"))).toHaveLength(1);
  });

  it("one opened as them: their first page and the ones the job needs, each against itself, and one that did not open is held for the next look", async () => {
    const say: Record<string, string | null> = { "": "Orders today: 4", [P("/stock")]: "Rice: 12", [P("/keep")]: "Kept: 1" };
    const sites = { snapshot: async () => ({ logins: [], watches: [] }), open: async (_u: string, _s: string, url = "") => (say[url] ? { kind: "page", url: url || HOME, title: "", text: say[url], links: [{ label: "Stock", url: P("/stock") }], at: 0 } : { kind: "failed" }) };
    const d = { now: () => 5, sites: () => sites as never, pick: async () => [P("/stock")] };
    const c = [{ kind: "site" as const, site: "mysite.example.com", may: "read" as const }];
    const a = (await look(d, ALICE, c, [], JOB))[0]!;
    expect(a).toMatchObject({ status: "first", private: true });
    expect(JSON.stringify(a.seen)).not.toMatch(/Orders|Rice/);
    say[P("/stock")] = null;
    const b = (await look(d, ALICE, c, [a.seen!], JOB))[0]!;
    expect(b.status).toBe("same");
    say[P("/stock")] = "Rice: 3";
    expect((await look(d, ALICE, c, [b.seen!], JOB))[0]).toMatchObject({ status: "new", added: ["Rice: 3"] });
    // A page the bot was told to look at too is where it starts from, not news.
    expect((await look(d, ALICE, [{ ...c[0]!, pages: [P("/keep")] }], [a.seen!], JOB))[0]).toMatchObject({ status: "same" });
  });
});

describe("in the bot", () => {
  const bot = (over: object = {}) => ({ id: "b1", slug: "w", name: "W", budgets: { dailyPaise: 1000, perRequestPaise: 100 }, blueprint: readBlueprint({
    connections: SITE, jobs: [
      { key: "look", ...JOB, trigger: { kind: "watch", sources: [HOME], schedule: { every: "hours", hours: 2 } } },
      { key: "daily", name: "Evening", task: "Tell me the day.", trigger: { kind: "schedule", schedule: { every: "day", time: "20:00" } } },
    ],
  })!, ...over }) as never;

  it("a page no longer needed is forgotten, the update says the site once, and with no money the first look is one line", async () => {
    const s = site(), looks = new MemoryLookStore(), asked: Array<{ message: string; attached: Array<{ text: string }> }> = [];
    let left = 5;
    const d = { ...s.d, looks, left: () => left, ask: async (_u: string, _s: string, i: never) => { asked.push(i); return { text: "Noted.", paise: 1, approvals: [], opens: [] } as never; } };
    const b = bot() as { blueprint: { jobs: never[] } }, run = (i: number) => runJob(d, { userId: ALICE, bot: b as never, job: b.blueprint.jobs[i]!, last: null, tz: 330 });
    expect((await run(0)).text).toBe("mysite.example.com: first look, it opens.");
    expect((await looks.seen(ALICE, "b1", "look")).map((x) => x.source)).toEqual([HOME, P("/prices"), P("/blog")]);
    left = 900;
    await run(1);
    expect(asked[0]!.attached[0]!.text).toContain("mysite.example.com: last look");
    expect(asked[0]!.attached[0]!.text).toContain("opened fine, 2 more of its pages looked at");
    expect(asked[0]!.attached[0]!.text).not.toContain("mysite.example.com/prices: last look");
    s.d.pick = d.pick = async () => [P("/prices")];
    s.t.now += PICK_KEPT_MS + 1;
    await run(0);
    expect((await looks.seen(ALICE, "b1", "look")).map((x) => x.source)).toEqual([HOME, P("/prices")]);
    await looks.forget(ALICE, "b1", "look", HOME);
    expect(await looks.seen(ALICE, "b1", "look")).toEqual([]);
  });

  it("a site is said by its address or, when it is well known, its name; a name nobody knows is asked for by address", () => {
    const of = { blueprint: readBlueprint({})!, principles: [], skills: { connectors: [] } } as never, reach = { apps: [], sites: ["swiggy.com"] } as never;
    const to = (x: string) => { const c = changed(of, { op: "connect", to: x }, reach); return c.ok ? [c.blueprint.connections[0], c.said] : c.errors[0]; };
    expect(to("Flipkart")).toEqual([{ kind: "page", url: "https://flipkart.com/" }, expect.stringContaining("finds its pages by itself")]);
    expect(to("Swiggy")).toEqual([expect.objectContaining({ kind: "site", site: "swiggy.com" }), expect.any(String)]);
    expect(to("mysite.example.com")).toEqual([{ kind: "page", url: HOME }, expect.any(String)]);
    expect(to("Ravi's bakery")).toContain("Give its address, like mysite.com");
    expect(pagesWords(HOME, [P("/prices"), "https://blog.mysite.example.com/", P("/a"), P("/b")])).toBe("its front page, /prices, blog.mysite.example.com and 2 more");
  });
});
