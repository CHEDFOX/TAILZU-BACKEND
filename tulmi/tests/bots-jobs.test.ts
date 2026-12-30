/**
 * A MADE BOT'S JOBS, RUN AND CHANGED (src/bots/blueprint look, jobRun, change, edit; docs/made-bots.md):
 *
 *   - a check looks by itself: nothing new asks no model and tells nobody; something new is shown to the bot, and told as the job says
 *   - the update is written from what the checks found, and still goes out when the day's money is gone
 *   - a check never spends what the updates of the day need
 *   - any part of a job is changed in the chat or on its page; a page, site or app named for the first time is given to the bot
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.NODE_ENV = "test"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; process.env.CONNECTOR_TOKEN_KEY = "a".repeat(64); });

const { ALICE, rig, def, toolCall } = await import("./bots-rig.js");
const { Bots } = await import("../src/bots/service.js");
const { Routines } = await import("../src/routines/index.js");
const { MemoryRoutineStore } = await import("../src/routines/store.js");
const { readBlueprint, checkBlueprint, tellOf } = await import("../src/bots/blueprint/types.js");
const { MemoryLookStore } = await import("../src/bots/blueprint/looks.js");
const { linesOf, look } = await import("../src/bots/blueprint/look.js");
const { keptBack } = await import("../src/bots/blueprint/jobRun.js");
const { changed } = await import("../src/bots/blueprint/change.js");
const { jobChange, READY_TIMES, WHEN_ASKED } = await import("../src/bots/blueprint/edit.js");
const { scheduleWords } = await import("../src/routines/words.js");
const { MemoryEventStore } = await import("../src/shell/events.js");
const { WebError } = await import("../src/web/error.js");

const IST = 330;
const SITE = "https://mysite.example.com/prices", SHOP = "https://shop.example.com/";
const NINE = Date.parse("2026-11-02T09:00:00+05:30");
const HOUR = 3_600_000;

const WATCHER = readBlueprint({
  connections: [{ kind: "page", url: SITE }, { kind: "page", url: SHOP }],
  jobs: [
    { key: "look", name: "Look at my sites", task: "Tell me what changed on my sites.", trigger: { kind: "watch", sources: [SITE, SHOP], schedule: { every: "hours", hours: 2, from: "09:00", to: "18:00" } } },
    { key: "daily", name: "Evening update", task: "Tell me how my sites did today.", trigger: { kind: "schedule", schedule: { every: "day", time: "20:00" } } },
  ],
})!;

type Pages = Record<string, string | Error>;

async function watcher(o: { answer?: Parameters<typeof rig>[0]; pages?: Pages; blueprint?: unknown; limits?: Record<string, number>; ports?: Record<string, unknown> } = {}) {
  const pages: Pages = o.pages ?? { [SITE]: "Basic ₹499\nPro ₹999", [SHOP]: "Open now" };
  const looks = new MemoryLookStore(), pushes: Array<Record<string, string>> = [], read: string[] = [];
  const r = await rig(o.answer ?? (() => "The Basic price is down to ₹399."), { ...(o.ports ? { ports: o.ports as never } : {}) });
  const events = new MemoryEventStore();
  const bots = new Bots({
    store: r.store, call: r.model.call, pepper: "p".repeat(32), now: () => r.now.t, ports: { ...(r.bots as unknown as { ports: object }).ports, made: undefined } as never, looks,
    ...(o.limits ? { limits: o.limits as never } : {}),
    look: { sleep: async () => undefined, read: async (url: string) => { read.push(url); const p = pages[url]; if (p === undefined || p instanceof Error) throw p ?? new WebError("timeout", "It took too long."); return { title: "", text: p }; } },
  });
  r.now.t = NINE - HOUR;
  const routines = new Routines({ store: new MemoryRoutineStore(), bots: bots as never, events, max: 20, now: () => r.now.t, notify: async (_u, m) => { pushes.push({ kind: m.kind, ...m.vars }); } });
  bots.useRoutines(routines);
  const { bot } = await bots.create(ALICE, def({ slug: "site-watch", name: "Site watch" }));
  const stored = (await r.store.getBot(ALICE, bot.slug))!;
  const synced = await bots.made.syncJobs(ALICE, stored, (o.blueprint ? readBlueprint(o.blueprint) : WATCHER)!, IST);
  expect(synced.notes).toEqual([]);
  await r.store.updateBot(ALICE, stored.id, { blueprint: synced.blueprint }, r.now.t);
  const at = async (time: string, day = "02") => { r.now.t = Date.parse(`2026-11-${day}T${time}:05+05:30`); return routines.tick(); };
  const kept = async () => (await r.store.getBot(ALICE, "site-watch"))!;
  const routine = async (name: string) => (await routines.list(ALICE)).find((x) => x.task === name)!;
  return { r, bots, routines, looks, pushes, read, pages, events, at, kept, routine, runs: () => r.model.of("bot.run") };
}

describe("a page as its lines", () => {
  it("takes no notice of a clock, how long ago, or the order of things", () => {
    const kept = (t: string) => linesOf(t).map((l) => l.kept).sort();
    expect(kept("Updated 9:41 am\nRiya, 3 minutes ago\nBasic ₹499")).toEqual(kept("Basic ₹499\nRiya, 2 hours ago\nUpdated 21:07"));
    expect(kept("Basic ₹499")).not.toEqual(kept("Basic ₹399"));
  });
  it("cuts a long line whole, never in the middle of an emoji, so what was seen can always be kept", () => {
    for (let n = 140; n < 150; n++) {
      const kept = linesOf(`${"a".repeat(n)}😀${"b".repeat(60)}\u0000`)[0]!.kept;
      expect(kept).toBe(Buffer.from(kept, "utf8").toString("utf8"));
      expect(kept).not.toContain("\u0000");
    }
  });
  it("keeps no word of a signed-in page", () => {
    expect(linesOf("Balance ₹12,000", true)[0]!.kept).toMatch(/^#[0-9a-f]{12}$/);
  });
});

describe("a check", () => {
  it("looks in its hours only, and with nothing new asks no model and tells nobody", async () => {
    const w = await watcher();
    expect((await w.routine("Look at my sites")).when).toBe("Every 2 hours, 9 am to 6 pm");
    await w.at("09:00");
    expect(w.runs()).toHaveLength(1); // the first look, told to the bot
    await w.at("11:00");
    await w.at("13:00");
    expect(w.read).toHaveLength(6);
    expect(w.runs()).toHaveLength(1);
    await w.at("17:00");
    // After six it waits for the morning.
    expect((await w.routine("Look at my sites")).next!.words).toBe("Tomorrow at 9 am");
    expect(w.pushes).toEqual([]);
  });

  it("shows the bot what is new, and keeps what it says for the update instead of a ping", async () => {
    const w = await watcher({ answer: (sent) => (sent.user.includes("first look") ? "NOTHING" : "Basic went from ₹499 to ₹399.") });
    await w.at("09:00");
    w.pages[SITE] = "Basic ₹399\nPro ₹999";
    await w.at("11:00");
    const sent = w.runs().at(-1)!;
    expect(sent.user).toContain("Basic ₹399");
    expect(sent.user).toContain("Basic ₹499");
    expect(sent.tools.map((t) => t.name)).not.toContain("bot_change");
    expect(w.pushes).toEqual([]);
    const bot = await w.kept();
    expect((await w.looks.finds(ALICE, bot.id)).map((f) => f.text)).toEqual(["Basic went from ₹499 to ₹399."]);
  });

  it("tells them straight away when they asked for alerts, and stays quiet when none of it matters", async () => {
    const w = await watcher({ answer: (sent) => (sent.user.includes("₹399") ? "Basic is ₹399 now." : "NOTHING") });
    const done = await w.bots.made.change(ALICE, await w.kept(), { op: "change_job", key: "look", tell: "new" }, IST);
    expect(done.ok && done.said).toContain("Look at my sites is now");
    await w.at("09:00");
    expect(w.pushes).toEqual([]);
    w.pages[SITE] = "Basic ₹399\nPro ₹999";
    await w.at("11:00");
    expect(w.pushes).toEqual([expect.objectContaining({ task: "Look at my sites", line: "Basic is ₹399 now." })]);
    w.pages[SHOP] = "Open now\nA new footer";
    await w.at("13:00");
    expect(w.pushes).toHaveLength(1);
  });

  it("says a site is down once, and again when it opens", async () => {
    const w = await watcher({ answer: (sent) => (sent.user.includes("could not be opened just now") ? "shop.example.com is down." : sent.user.includes("opens again") ? "shop.example.com is back." : "NOTHING") });
    await w.at("09:00");
    w.pages[SHOP] = new WebError("timeout", "It took too long.");
    await w.at("11:00");
    await w.at("13:00");
    w.pages[SHOP] = "Open now";
    await w.at("15:00");
    const bot = await w.kept();
    expect((await w.looks.finds(ALICE, bot.id)).map((f) => f.text)).toEqual(["shop.example.com is back.", "shop.example.com is down."]);
  });

  it("leaves what is new for the next look when the run failed", async () => {
    let down = false;
    const w = await watcher({ answer: (sent) => (down ? new Error("model down") : sent.user.includes("₹399") ? "Basic is ₹399 now." : "NOTHING") });
    await w.at("09:00");
    w.pages[SITE] = "Basic ₹399\nPro ₹999";
    down = true;
    await w.at("11:00");
    down = false;
    await w.at("13:00");
    expect((await w.looks.finds(ALICE, (await w.kept()).id)).map((f) => f.text)).toEqual(["Basic is ₹399 now."]);
  });
});

describe("a signed-in site", () => {
  it("is read as them, compared by fingerprints, and its news is told", async () => {
    let text = "Orders today: 4";
    const opened: string[] = [];
    const sites = {
      snapshot: async () => ({ logins: [{ site: "seller.example.com", needsSignIn: false }], watches: [] }),
      open: async (_u: string, site: string) => { opened.push(site); return { kind: "page", url: `https://${site}/`, title: "Seller", text, links: [], at: 0 }; },
    };
    const w = await watcher({
      ports: { sites: () => sites }, answer: (sent) => (sent.user.includes("Orders today: 9") ? "9 orders so far." : "NOTHING"),
      blueprint: { connections: [{ kind: "site", site: "seller.example.com", may: "read" }], jobs: [{ key: "sales", name: "Sales", task: "Watch my orders.", trigger: { kind: "watch", sources: ["seller.example.com"], schedule: { every: "hours", hours: 1 } }, tell: "new" }] },
    });
    await w.at("09:00");
    const bot = await w.kept();
    expect(JSON.stringify(await w.looks.seen(ALICE, bot.id, "sales"))).not.toContain("Orders today");
    text = "Orders today: 9";
    await w.at("10:00");
    expect(opened).toEqual(["seller.example.com", "seller.example.com"]);
    expect(w.pushes.map((p) => p.line)).toEqual(["9 orders so far."]);
  });

  it("one that lets in only their own devices: what those read is looked at, and nothing read yet is no news", async () => {
    let orders: Array<{ lines: string[] }> = [];
    const sites = { snapshot: async () => ({ logins: [], watches: [] }), open: async () => ({ kind: "phone" }), orders: async () => orders };
    const c = [{ kind: "site" as const, site: "shop.example.com", may: "read" as const }];
    const d = { sites: () => sites as never, now: () => 1 };
    expect((await look(d, ALICE, c, []))[0]).toMatchObject({ status: "same", down: expect.stringContaining("their own devices") });
    orders = [{ lines: ["Rice, on the way"] }];
    const first = (await look(d, ALICE, c, []))[0]!;
    expect(first.status).toBe("first");
    orders = [{ lines: ["Rice, delivered"] }];
    expect((await look(d, ALICE, c, [first.seen!]))[0]).toMatchObject({ status: "new", added: ["Rice, delivered"], gone: [] });
  });
});

describe("the update", () => {
  it("is written from what the checks found, and goes out as a notification", async () => {
    const w = await watcher({ answer: (sent) => (sent.user.includes("Do your job \"Evening update\"") ? "One price moved today." : sent.user.includes("₹399") ? "Basic is ₹399 now." : "NOTHING") });
    await w.at("09:00");
    w.pages[SITE] = "Basic ₹399\nPro ₹999";
    await w.at("11:00");
    await w.at("20:00");
    const sent = w.runs().at(-1)!;
    expect(sent.user).toContain("Basic is ₹399 now.");
    expect(sent.user).toContain("mysite.example.com/prices: last look");
    expect(w.pushes).toEqual([expect.objectContaining({ task: "Evening update", line: "One price moved today." })]);
  });

  it("still goes out when the day's money is gone, with what was found", async () => {
    const w = await watcher({ answer: (sent) => (sent.user.includes("₹399") ? "Basic is ₹399 now." : "NOTHING") });
    await w.at("09:00");
    w.pages[SITE] = "Basic ₹399\nPro ₹999";
    await w.at("11:00");
    const left = vi.spyOn(w.bots as unknown as { dailyLeft(): number }, "dailyLeft").mockReturnValue(3);
    const before = w.runs().length;
    await w.at("20:00");
    expect(w.runs()).toHaveLength(before);
    expect(w.pushes.at(-1)!.line).toContain("Basic is ₹399 now.");
    left.mockRestore();
  });

  it("has its money kept back from the checks, half the day at most", async () => {
    const w = await watcher({ answer: () => "NOTHING" });
    const bot = await w.kept();
    expect(keptBack(bot, IST, NINE)).toBe(Math.min(bot.budgets.perRequestPaise, Math.floor(bot.budgets.dailyPaise / 2)));
    // Just what the update needs is left: the check looks, writes down what is new in plain words, and asks no model.
    await w.at("09:00");
    const n = w.runs().length;
    vi.spyOn(w.bots as unknown as { dailyLeft(): number }, "dailyLeft").mockReturnValue(keptBack(bot, IST, NINE) + 2);
    w.pages[SITE] = "Basic ₹399\nPro ₹999";
    await w.at("11:00");
    expect(w.runs()).toHaveLength(n);
    expect((await w.looks.finds(ALICE, bot.id))[0]!.text).toContain("Basic ₹399");
  });
});

describe("changing it", () => {
  const reach = { apps: [{ id: "gmail", name: "Gmail", connected: true }], sites: ["seller.example.com"] } as never;
  const of = (blueprint: unknown) => ({ blueprint: readBlueprint(blueprint)!, principles: [], skills: { connectors: [] } }) as never;

  it("when, what it looks at and whom it tells, each alone; a new thing to look at is given to the bot", () => {
    const c = changed(of(WATCHER), { op: "change_job", key: "look", schedule: { every: "hours", minutes: 30, days: [1, 2, 3, 4, 5], from: "10:00", to: "16:00" }, sources: ["mysite.example.com/prices", "seller.example.com", "Gmail"] }, reach);
    if (!c.ok) throw new Error(c.errors.join());
    expect(checkBlueprint(c.blueprint)).toEqual([]);
    const j = c.blueprint.jobs[0]!;
    expect(j.trigger).toMatchObject({ kind: "watch", sources: [SITE, "seller.example.com", "gmail"] });
    expect(c.said).toMatch(/every 30 minutes, 10 am to 4 pm on weekdays/i);
    expect(c.blueprint.connections.map((x) => x.kind)).toEqual(["page", "page", "site", "app"]);
    expect(c.connectors).toEqual(["gmail"]);
    expect(changed(of(WATCHER), { op: "change_job", key: "look", sources: ["the moon"] }, reach)).toMatchObject({ ok: false });
  });

  it("its name, purpose and tone, held to what a bot's own settings take, and so is a rule", async () => {
    const w = await watcher();
    const r = await w.bots.made.change(ALICE, await w.kept(), { op: "set_about", name: "Price scout", purpose: "Watches my prices.", tone: "very short" }, IST);
    expect(r.ok && r.said).toContain("It is called Price scout now.");
    expect(await w.kept()).toMatchObject({ slug: "site-watch", name: "Price scout", purpose: "Watches my prices.", tone: "very short" });
    expect(await w.bots.made.change(ALICE, await w.kept(), { op: "set_about", name: "x".repeat(60) }, IST)).toMatchObject({ ok: false });
    expect(await w.bots.made.change(ALICE, await w.kept(), { op: "add_rule", rule: "x".repeat(130) }, IST)).toMatchObject({ ok: false });
  });

  it("a job of the old shape still reads", () => {
    const b = readBlueprint({ connections: [{ kind: "app", id: "gmail", may: "read" }], jobs: [{ key: "m", name: "Mail", task: "Watch it.", trigger: { kind: "watch", source: "gmail", hours: 3 } }] })!;
    expect(b.jobs[0]!.trigger).toEqual({ kind: "watch", sources: ["gmail"], schedule: { every: "hours", minute: 0, hours: 3 } });
    expect(tellOf(b, b.jobs[0]!)).toBe("new");
    expect(tellOf(WATCHER, WATCHER.jobs[0]!)).toBe("quiet");
    expect(tellOf(WATCHER, WATCHER.jobs[1]!)).toBe("each");
  });

  it("in its own chat, with one tool", async () => {
    let n = 0;
    const w = await watcher({ answer: (sent) => (sent.purpose === "bot.run" && n++ === 0 ? { toolCalls: [toolCall("bot_change", { op: "change_job", key: "look", schedule: { every: "day", times: ["09:00", "13:00", "18:00"] }, tell: "new" })] } : "Done.") });
    await w.bots.ask(ALICE, "site-watch", { message: "check at 9, 1 and 6 only and ping me when something changes", tz: IST } as never);
    expect((await w.kept()).blueprint!.jobs[0]).toMatchObject({ tell: "new", trigger: { schedule: { every: "day", times: [540, 780, 1080] } } });
    expect((await w.routine("Look at my sites")).when).toBe("Every day at 9 am, 1 pm and 6 pm");
  });

  it("from its page: the ready times need no model, other words are read, and a new job gets a name and a key", async () => {
    const never = async () => { throw new Error("asked"); };
    const ready = scheduleWords(READY_TIMES.watch[0]!);
    const a = await jobChange(WATCHER, WATCHER.jobs[0]!, { task: "Prices only", when: ready, tell: "each", sources: [{ s: SITE, on: true }, { s: SHOP, on: false }], look: "blog.example.com" }, never);
    expect(a).toMatchObject({ op: "change_job", key: "look", task: "Prices only", tell: "each", trigger: { kind: "watch", sources: [SITE, "blog.example.com"], schedule: READY_TIMES.watch[0] } });
    expect(await jobChange(WATCHER, WATCHER.jobs[0]!, { task: "Prices only", when: "Every 2 hours, 9 am to 6 pm" }, never)).toMatchObject({ trigger: { schedule: { hours: 2, from: 540, to: 1080 } } });
    expect(await jobChange(WATCHER, WATCHER.jobs[1]!, { when: WHEN_ASKED }, never)).toMatchObject({ trigger: { kind: "ask" } });
    const read = vi.fn(async () => ({ every: "week" as const, minute: 600, days: [1] }));
    const b = await jobChange(WATCHER, null, { task: "Look at my sites, every one of them", when: "mondays at ten", sources: [{ s: SHOP, on: true }] }, read);
    expect(read).toHaveBeenCalledWith("mondays at ten", expect.any(String));
    expect(b).toMatchObject({ op: "add_job", job: { key: "look_at_my_sites_every_o", name: "Look at my sites, every one of", trigger: { kind: "watch", sources: [SHOP], schedule: { every: "week" } } } });
  });

  it("turns a job that stopped itself back on only when the change is about that job", async () => {
    const w = await watcher({ answer: () => new Error("model down") });
    for (const day of ["02", "03", "04"]) await w.at("20:00", day);
    expect(await w.routine("Evening update")).toMatchObject({ status: "paused" });
    await w.bots.made.change(ALICE, await w.kept(), { op: "add_rule", rule: "Be brief" }, IST);
    expect((await w.routine("Evening update")).status).toBe("paused");
    expect((await w.bots.madeView(ALICE, "site-watch")).jobs[1]).toMatchObject({ on: false, paused: expect.stringContaining("Paused after 3 runs") });
    await w.bots.madeJob(ALICE, "site-watch", "daily", { on: true }, IST);
    expect((await w.routine("Evening update")).status).toBe("on");
  });

  it("over its routes' service: changed, run now, given a page, taken away; a routine that is a job is changed as the job", async () => {
    const w = await watcher({ answer: () => "NOTHING" });
    await w.bots.madeJob(ALICE, "site-watch", "look", { tell: "new", when: "Every 2 hours, 9 am to 6 pm" }, IST);
    const v = await w.bots.madeView(ALICE, "site-watch");
    expect(v.jobs.map((j) => [j.key, j.tell, j.on])).toEqual([["look", "new", true], ["daily", "each", true]]);
    await expect(w.bots.madeJob(ALICE, "site-watch", "nope", { on: true }, IST)).rejects.toMatchObject({ status: 404 });
    expect((await w.bots.madeJobRun(ALICE, "site-watch", "look")).said).toBe("Nothing new.");
    await w.bots.madeWhere(ALICE, "site-watch", { to: "blog.example.com" }, IST);
    expect((await w.kept()).blueprint!.connections).toHaveLength(3);
    await w.bots.madeWhere(ALICE, "site-watch", { from: SHOP }, IST);
    expect((await w.kept()).blueprint!.jobs[0]!.trigger).toMatchObject({ sources: [SITE] });
    const id = (await w.kept()).blueprint!.jobs[0]!.routine!;
    expect(await w.routines.jobFor(ALICE, id)).toEqual({ bot: "site-watch", key: "look", name: "Look at my sites" });
    await w.bots.madeJobRemove(ALICE, "site-watch", "look");
    expect((await w.routines.list(ALICE)).map((x) => x.task)).toEqual(["Evening update"]);
  });
});
