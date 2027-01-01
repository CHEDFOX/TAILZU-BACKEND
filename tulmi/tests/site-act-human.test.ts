/**
 * X0 ON A WHOLE SITE, AS A PERSON WOULD BE (src/sites/act page.ts, hands.ts, notes.ts, picture.ts, ways.ts; docs/site-act.md).
 *
 * What these hold: everything a person sees on a page is told, at its top and at its foot, however the site is built; the everyday things of a page
 * can be done; what was read on one page is still known on the next; a drawing nobody has read is never pressed blind; the thing that is stuck
 * is thought about again; and what worked is known the next time, by its owner only.
 *
 * Every page here is one the first version could not use (30 Dec 2026).
 */
import { createRequire } from "node:module";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.NODE_ENV = "test"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true";
  process.env.CONNECTOR_TOKEN_KEY = Buffer.alloc(32, 7).toString("base64"); process.env.CLOUD_BROWSER = "true";
});

const { LOOK, UNNAMED, pageOf } = await import("../src/sites/act/page.js");
const { SCRIPT_MAX, doStep } = await import("../src/sites/act/hands.js");
const { judge } = await import("../src/sites/act/guard.js");
const { sealTask } = await import("../src/sites/act/token.js");
const { SiteActs } = await import("../src/sites/act/service.js");
const { nextStep, stepUser } = await import("../src/sites/act/decide.js");
const { inNotes, keepNote, noteOf } = await import("../src/sites/act/notes.js");
const { PictureReader } = await import("../src/sites/act/picture.js");
const { WayKeep, placeOf, wayOf } = await import("../src/sites/act/ways.js");
const { decrypt } = await import("../src/connectors/crypto.js");
import type { ActPage, PageThing } from "../src/sites/act/page.js";
import type { DoStep } from "../src/sites/act/hands.js";
import type { ActDeps, ActReply } from "../src/sites/act/service.js";
import type { NextStep, StepAsk } from "../src/sites/act/decide.js";

const SITE = "shop.example";
let snap = 0;
const page = (path: string, text: string, things: Array<Partial<PageThing>> = [], o: Partial<ActPage> = {}): ActPage => ({
  snap: `s${++snap}`, url: `https://${SITE}${path}`, title: `Shop ${path}`, loading: false, signIn: false, still: 5000,
  text: `${text} ${things.map((t, i) => `[${i + 1} ${t.role ?? "button"} ${t.label}]`).join(" ")} and more words on the page`,
  things: things.map((t, i) => ({ n: i + 1, role: "button", label: "", ...t })), ...o,
});
function rig(model: (q: StepAsk, n: number) => Partial<NextStep>, d: Partial<ActDeps> = {}, task = "Find the cheapest of the three kettles") {
  const asked: StepAsk[] = []; let n = 0;
  const acts = new SiteActs({
    known: async () => ({ name: "Shop", facts: [], places: [] }), ...d,
    next: async (_u, q) => { asked.push(structuredClone(q)); return { step: { see: "", say: "Working", ...model(q, n++) } as NextStep, paise: 1 }; },
  });
  const s = sealTask({ userId: "u1", site: SITE, task }), token = s.ok ? s.token : "";
  return {
    asked, acts, token,
    async see(p: ActPage): Promise<ActReply> { let r = await acts.step("u1", token, p); for (let i = 0; i < 7 && !r.run && !r.over && !r.view.wants; i++) r = await acts.step("u1", token, { ...p, snap: `s${++snap}` }); return r; },
  };
}

describe("what it remembers", () => {
  it("the first of three prices is still known on the third page, and the answer may be on a page it has left", async () => {
    const KETTLES = [["Red kettle", "1,499"], ["Blue kettle", "1,199"], ["Green kettle", "1,899"]] as const;
    const r = rig((_q, n) => n < 2 ? { do: "press", n: 1, is: "look", note: `${KETTLES[n]![0]} ${KETTLES[n]![1]}`, ...(n ? {} : { plan: "open each of the three, note its price, compare" }) }
      : { do: "done", say: "The blue one, at ₹1,199.", proof: "Blue kettle 1,199" });
    for (let i = 0; i < 2; i++) expect((await r.see(page(`/${i}`, `${KETTLES[i]![0]} costs ₹${KETTLES[i]![1]}`, [{ role: "link", label: "Next" }]))).run).toBeTruthy();
    const end = await r.see(page("/2", "Green kettle costs ₹1,899"));
    expect(r.asked[2]!.notes).toEqual(["(/0) Red kettle 1,499", "(/1) Blue kettle 1,199"]);
    expect(r.asked[2]!.plan).toMatch(/open each/);
    const told = stepUser(r.asked[2]!);
    expect(told).toContain("Red kettle 1,499"); expect(told).toContain("YOUR PLAN: open each");
    expect(end.view).toMatchObject({ over: "done", line: "The blue one, at ₹1,199." });
  });

  it("a figure that is not on the page is not kept, and notes never show that a change went through", async () => {
    const p = page("/a", "Red kettle ₹1,499, 4.6 stars");
    expect(noteOf("Red kettle 1499, 4.6 stars", p)).toEqual({ note: "(/a) Red kettle 1499, 4.6 stars" });
    expect(noteOf("Red kettle 1,299", p)).toHaveProperty("no");
    expect(noteOf("  ", p)).toBeNull();
    expect(keepNote(Array.from({ length: 16 }, (_, i) => `n${i}`), "new")).toHaveLength(16);
    expect(inNotes(["(/a) Blue kettle ₹1,199"], "blue kettle 1,199")).toBe(true);
    const r = rig((_q, n) => n === 0 ? { do: "press", n: 1, is: "add", note: "Added to cart 1 item" } : { do: "done", say: "It is in the cart.", proof: "Added to cart 1 item" }, {}, "Add the red kettle to my cart");
    await r.see(page("/a", "Red kettle", [{ label: "Add to cart" }]));
    const end = await r.see(page("/b", "Something went wrong with the shop today"));
    expect(end.view.line).toMatch(/couldn't see the site confirm/);
  });

  it("the way is chosen on the first look; when nothing works it is thought about harder, then by a stronger model, three times at most", async () => {
    const r = rig((_q, n) => ({ do: "press", n: (n % 9) + 1, is: "look", plan: "p" }));
    const p = page("/x", "Nothing here moves at all", Array.from({ length: 9 }, (_, i) => ({ label: `Tab ${i}` })));
    for (let i = 0; i < 12; i++) { const x = await r.see({ ...p, snap: `s${++snap}` }); if (x.over) break; }
    // Five looks that came to nothing, then once more from the front page (which here is the same page), with the stronger model first.
    expect(r.asked.map((q) => q.think ?? "-")).toEqual(["plan", "-", "hard", "again", "again", "again", "hard", "hard", "hard"]);
    const calls: Array<{ tier: string; reasoning?: string }> = [];
    const call = (async (i: any) => { calls.push({ tier: i.tier, reasoning: i.reasoning }); if (i.tier === "strong") throw new Error("down"); return { json: { see: "", say: "x", do: "down" }, paise: 1, model: "m" }; }) as never;
    expect(await nextStep("u1", r.asked[3]!, { call })).toMatchObject({ step: { do: "down" } });
    await nextStep("u1", { ...r.asked[1]! }, { call });
    expect(calls).toEqual([{ tier: "strong", reasoning: "medium" }, { tier: "code", reasoning: "medium" }, { tier: "code", reasoning: "low" }]);
  });
});

describe("pictures, and buttons that are only a drawing", () => {
  const PNG = "data:image/png;base64,iVBORw0KGgo=";
  const drawn = (says: string | null) => { const read: string[] = [], pr = new PictureReader({ call: (async (i: any) => { read.push(JSON.stringify(i.messages)); if (!says) throw new Error("no"); return { json: { says }, paise: 3, model: "m" }; }) as never }); return { pr, read }; };
  const press = (label: string, o: Partial<Parameters<typeof judge>[3]> = {}) => judge({ do: "press", n: 1, is: "look" }, page("/", "x", [{ label, sig: "ab12" }]), SITE, { said: "", agreed: false, ...o });

  it("is looked at before it is pressed, is called what it is from then on, and a bin waits for a yes", async () => {
    expect(press(UNNAMED)).toHaveProperty("no");
    expect(press(UNNAMED, { unread: new Set(["ab12"]) })).toEqual({ ask: true });
    expect(press("icon: a cart, opens the basket")).toEqual({ go: true });
    for (const l of ["icon: a trash can", "trash", "icon: a paper plane, send", "icon: an X, removes this item", "icon: an arrow, sends the message"]) expect(press(l), l).toEqual({ ask: true });
    const { pr, read } = drawn("a cart, opens the basket");
    const r = rig((_q, n) => n === 0 ? { do: "picture", n: 1 } : { do: "press", n: 1, is: "look" }, { pictures: pr });
    const p = page("/", "Shop", [{ label: UNNAMED, sig: "ab12" }]);
    const first = await r.see(p);
    expect(first.run).toContain('"do":"picture"');
    // It comes off the page a look later, and is read once.
    await r.acts.step("u1", r.token, { ...p, snap: `s${++snap}` });
    await r.acts.step("u1", r.token, { ...p, snap: `s${++snap}`, pic: { sig: "ab12", data: PNG } });
    const then = await r.see({ ...p, snap: `s${++snap}` });
    expect(r.asked[1]!.page.text).toContain("[1 button icon: a cart, opens the basket]");
    expect(then.run).toContain('"do":"press"');
    expect(read).toHaveLength(1); expect(read[0]).toContain(PNG);
    expect(pr.known("u1", SITE, "ab12")).toBe("a cart, opens the basket");
    // Another site's, or another person's phone: not known.
    expect(pr.known("u1", "other.example", "ab12")).toBeNull(); expect(pr.known("u2", SITE, "ab12")).toBeNull();
  });

  it("what a picture says is kept with the notes; one that cannot be read is said to be so, and the run goes on", async () => {
    const chart = page("/shirt", "Blue shirt", [{ role: "picture", label: "size chart", sig: "cc1" }]);
    for (const says of ["M: chest 96 cm. L: chest 104 cm", null]) {
      const { pr } = drawn(says);
      const r = rig((_q, n) => n === 0 ? { do: "picture", n: 1 } : { do: "done", say: "L is 104 cm.", proof: "L: chest 104 cm" }, { pictures: pr }, "Which size has a 104 cm chest?");
      await r.see(chart);
      await r.acts.step("u1", r.token, { ...chart, snap: `s${++snap}`, pic: { sig: "cc1", data: PNG } });
      const end = await r.see({ ...chart, snap: `s${++snap}` });
      if (says) { expect(r.asked[1]!.notes?.[0]).toContain("L: chest 104 cm"); expect(end.view.over).toBe("done"); } else expect(r.asked[1]!.done.at(-1)).toMatch(/could not be read/);
    }
  });

  it("a picture is a picture and nothing else, and one behind an address is fetched as a stranger would", async () => {
    const raw = (pic: unknown) => pageOf({ snap: "a1", url: "https://shop.example/", text: "x", pic })!.pic;
    expect(raw({ sig: "a1", data: PNG })).toEqual({ sig: "a1", data: PNG });
    expect(raw({ sig: "a1", data: "data:text/html;base64,AAAA", src: "file:///etc/passwd" })).toEqual({ sig: "a1" });
    expect(raw({ sig: "<b>", data: PNG })).toBeUndefined();
    const got: Array<{ u: string; h: unknown }> = [], type = ["image/png", "text/html"];
    const pr = new PictureReader({ call: (async () => ({ json: { says: "Now 499" }, paise: 1, model: "m" })) as never, fetchFn: async (u, i) => { got.push({ u: String(u), h: i?.headers }); return new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": type.shift()! } }); } });
    const ask = { site: SITE, task: "t", label: "", button: false };
    expect((await pr.read("u1", { sig: "a", src: "https://cdn.example/a.png" }, ask))?.says).toBe("Now 499");
    expect(await pr.read("u1", { sig: "a", src: "https://cdn.example/a.png" }, ask)).toBeNull();
    expect(JSON.stringify(got[0]!.h)).not.toMatch(/cookie|authorization/i);
  });
});

describe("what worked, for the next time", () => {
  function table() {
    const rows: Array<Record<string, any>> = [];
    const from = () => {
      const eq: Array<[string, unknown]> = []; let del = false, most = [0, 999], ins: string[] | null = null;
      const hit = () => rows.filter((r) => eq.every(([k, v]) => r[k] === v) && (!ins || ins.includes(r.key))).sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
      const q: any = {
        select: () => q, order: () => q, eq: (k: string, v: unknown) => { eq.push([k, v]); return q; }, limit: (n: number) => { most = [0, n - 1]; return q; }, range: (a: number, b: number) => { most = [a, b]; return q; },
        in: (_k: string, v: string[]) => { ins = v; return q; }, delete: () => { del = true; return q; },
        upsert: async (r: any) => { const i = rows.findIndex((x) => x.owner_id === r.owner_id && x.site === r.site && x.key === r.key); if (i >= 0) rows[i] = r; else rows.push(r); return {}; },
        then: (ok: any) => { const h = hit(); if (del) for (const r of h) rows.splice(rows.indexOf(r), 1); return Promise.resolve({ data: h.slice(most[0], most[1]! + 1) }).then(ok); },
      };
      return q;
    };
    return { rows, db: { from } as never };
  }

  it("the way is where and what was pressed, never what was typed, and nobody's order number", () => {
    expect(placeOf("https://shop.example/orders/998877/return?key=abc")).toBe("/orders/…/return");
    expect(wayOf([{ at: "/", did: 'pressed "Orders"' }, { at: "/", did: 'pressed "Orders"' }, { at: "/orders", did: "x" }])).toEqual(['on / pressed "Orders"', "on /orders x"]);
    expect(wayOf(Array.from({ length: 40 }, (_, i) => ({ at: `/${i}`, did: "x" }))).length).toBeLessThanOrEqual(15);
  });

  it("is learned when the page showed it was done, told the next time, encrypted, its owner's, and gone when they sign out", async () => {
    const t = table(); let now = 1_800_000_000_000; const ways = new WayKeep(t.db, () => (now += 1000));
    const run = async (proof: string, task: string) => {
      const r = rig((_q, n) => n === 0 ? { do: "type", n: 1, text: "my own words", then: [{ do: "press", n: 2, is: "look" }] } : { do: "done", say: "Found.", proof }, { learn: (u, s, w) => ways.learn(u, s, w), known: async (u, s) => ({ name: "Shop", facts: [], places: [], ways: await ways.of(u, s) }) }, task);
      await r.see(page("/orders/123456", "Orders", [{ role: "field", label: "Search orders" }, { label: "Go" }])); for (let i = 0; i < 4; i++) await r.see(page("/found", "Your kettle arrives Friday")); await new Promise((x) => setTimeout(x, 5));
      return r;
    };
    await run("not on the page at all", "When does my kettle arrive?"); expect(t.rows).toHaveLength(0);
    await run("arrives Friday", "When does my kettle arrive?"); expect(t.rows).toHaveLength(1);
    expect(t.rows[0]!.body).not.toMatch(/kettle|orders/i); expect(decrypt(t.rows[0]!.body)).not.toContain("my own words");
    const next = await run("arrives Friday", "Where is my kettle now, please?");
    expect(next.asked[0]!.ways?.[0]).toContain('on /orders/… typed in "Search orders", pressed "Go"');
    expect(stepUser(next.asked[0]!)).toContain("WHAT WORKED HERE BEFORE");
    expect(await ways.of("u2", SITE)).toEqual([]);
    for (let i = 0; i < 20; i++) await ways.learn("u1", SITE, { task: `Another ${String.fromCharCode(97 + i).repeat(5)} thing`, steps: ["x"] });
    expect(t.rows.length).toBeLessThanOrEqual(12);
    await ways.forget("u1", SITE); expect(t.rows).toHaveLength(0);
    await expect(new WayKeep(null).learn("u1", SITE, { task: "t", steps: ["x"] })).resolves.toBeUndefined();
  });
});

describe("the rules hold for the new things too", () => {
  const rule = (w: Record<string, unknown>, text: string, things: Array<Partial<PageThing>> = []) => judge({ do: "press", ...w } as never, page("/", text, things), SITE, { said: "", agreed: false });
  it("words with no number are pressed as what they say, only when the page says them", () => {
    expect(rule({ text: "Size M" }, "Pick one: Size S, Size M")).toEqual({ go: true });
    expect(rule({ text: "Size XL" }, "Pick one: Size S, Size M")).toHaveProperty("no");
    expect(rule({ text: "Pay ₹899" }, "Total ₹899. Pay ₹899", [])).toEqual({ theirs: "pay" });
    expect(rule({ text: "Delete address" }, "Home. Delete address")).toEqual({ ask: true });
  });
  it("the same words again under one yes are another thing, as a button is, and the question says what will be pressed", async () => {
    const r = rig(() => ({ do: "press", text: "Delete address", is: "change", about: "the address Home" }), {}, "Delete my old address");
    const p = (t: string) => page("/addresses", `${t} Delete address`);
    expect((await r.see(p("Home"))).view).toMatchObject({ wants: "yes", question: expect.stringContaining('press "Delete address"') });
    await r.acts.answer("u1", r.token, { yes: true });
    expect((await r.see(p("Home"))).run).toContain('"text":"Delete address"');
    expect((await r.see(p("Office"))).view.wants).toBe("yes");
  });
  it("one yes is for one button nobody could read, not for the next one", async () => {
    const pictures = { known: () => null, read: async () => null };
    const r = rig((_q, n) => [{ do: "picture" as const, n: 1 }, { do: "press" as const, n: 1, is: "look" as const, about: "the first" }, { do: "press" as const, n: 1, is: "look" as const, about: "the first" }][n] ?? { do: "press", n: 2, is: "look", about: "the second" }, { pictures });
    const p = (t: string) => page("/", t, [{ label: UNNAMED, sig: "aa1" }, { label: UNNAMED, sig: "bb2" }]);
    await r.see(p("One")); for (let i = 0; i < 12; i++) await r.acts.step("u1", r.token, p("One"));
    expect((await r.see(p("One"))).view.wants).toBe("yes");
    await r.acts.answer("u1", r.token, { yes: true });
    expect((await r.see(p("One"))).run).toContain('"do":"press"');
    const next = await r.see(p("Two"));
    expect(next.run ?? "").not.toContain('"do":"press"');
  });
  it("a photo or a file is theirs to choose, and it goes on by itself once they have", async () => {
    expect(rule({ n: 1 }, "x", [{ role: "field", kind: "file", label: "Photo" }])).toEqual({ theirs: "file" });
    const r = rig((_q, n) => n === 0 ? { do: "press", n: 1 } : { do: "press", n: 2, is: "look" }, {}, "Return the red cap");
    const p = page("/return", "Return", [{ role: "field", kind: "file", label: "Photo of the damage" }, { label: "Next" }]);
    expect((await r.see(p)).view).toMatchObject({ wants: "theirs", question: expect.stringContaining("Choose the photo") });
    const chosen = { ...p, text: `${p.text} cap.jpg` };
    for (let i = 0; i < 4; i++) await r.acts.step("u1", r.token, { ...chosen, snap: `s${++snap}` });
    // Nothing was said to it: that the page moved on is enough, and it goes on to the next thing.
    expect(r.asked.length).toBeGreaterThan(1); expect(r.asked[1]!.page.text).toContain("cap.jpg");
  });
  it("no script is longer than the phone runs", () => {
    expect(LOOK.length).toBeLessThan(SCRIPT_MAX);
    for (const s of [{ do: "press", n: 1, label: "x" }, { do: "press", text: "x", label: "x" }, { do: "type", n: 1, label: "x", text: "y".repeat(500) }, { do: "picture", n: 1, label: "x", sig: "a" }, { do: "find", text: "x" }] as DoStep[]) expect(doStep("a", s).length).toBeLessThan(SCRIPT_MAX / 2);
  });
  it("a form too long to send at once is cut, not lost", async () => {
    const things = Array.from({ length: 13 }, (_, i) => ({ role: "field", label: `Box ${i} ${"long ".repeat(12)}` }));
    const r = rig(() => ({ do: "type", n: 1, text: "\"\\".repeat(250), then: things.slice(1).map((_, i) => ({ do: "type" as const, n: i + 2, text: "\"\\".repeat(250) })) }), {}, "Fill it");
    const out = await r.see(page("/form", "Form", things));
    expect(out.run!.length).toBeLessThanOrEqual(SCRIPT_MAX);
  });
});

// ------------------------------------------------------------------ in a real browser

function playwright(): { chromium: { launch(o?: unknown): Promise<any> } } | null { try { return createRequire(import.meta.url)("playwright"); } catch { return null; } }

describe.skipIf(!playwright())("on real pages", () => {
  let browser: any, tab: any;
  beforeAll(async () => { browser = await playwright()!.chromium.launch(); tab = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, timezoneId: "Asia/Kolkata" })).newPage(); }, 30_000);
  afterAll(async () => { await browser?.close(); });
  const show = async (html: string) => { await tab.goto("about:blank"); await tab.setContent(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>T</title><script>var ok = 0</script>${html}`); };
  const look = async (): Promise<ActPage> => pageOf({ ...(await tab.evaluate(LOOK)), url: `https://${SITE}/` })!;
  const doing = async (s: Record<string, unknown>, re?: RegExp): Promise<ActPage> => {
    const p = await look(), t = re ? p.things.find((x) => re.test(x.label)) : undefined; if (re) expect(t, `${re} in ${p.text.slice(0, 200)}`).toBeTruthy();
    await tab.evaluate(doStep(p.snap, { ...(t ? { n: t.n, label: t.label } : { label: String(s.text ?? "") }), ...s } as DoStep)); await tab.waitForTimeout(700); return look();
  };
  const ok = () => tab.evaluate("ok");

  it("reads a site built of its own pieces, and a frame of the same site, and presses in both", async () => {
    await show(`<x-card><span>Wireless mouse 799</span><button onclick="ok++">Buy this one</button></x-card><h2>Pick a seat</h2><iframe width=300 height=120 srcdoc="<p>Row 12</p><button onclick='parent.ok+=10'>Seat 12A</button>"></iframe>
      <script>customElements.define('x-card', class extends HTMLElement { constructor() { super(); this.attachShadow({ mode: 'open' }).innerHTML = '<section><slot></slot></section>'; } })</script>`);
    await tab.waitForTimeout(200);
    const p = await look();
    expect(p.text).toMatch(/Wireless mouse 799/); expect(p.text).toMatch(/# Pick a seat\nRow 12/);
    await doing({ do: "press" }, /Buy this one/); await doing({ do: "press" }, /Seat 12A/);
    expect(await ok()).toBe(11);
  });

  it("the foot of a long page is told and numbered as its top is, with the header that stays, and what is further down is named", async () => {
    await show(`<header style="position:fixed;top:0;left:0;right:0;background:#fff"><button>Cart 2</button></header><h2>Deals</h2>${Array.from({ length: 700 }, (_, i) => `<div><a href="#${i}">Thing number ${i}</a></div>`).join("")}<h2>Reviews</h2><button onclick="ok++">Write one</button>`);
    const top = await look();
    expect(top.things.length).toBeLessThanOrEqual(320); expect(top.text).toMatch(/lines below: scroll down for them; further down: Reviews/);
    await tab.evaluate("scrollTo(0, 1e6)"); await tab.waitForTimeout(100);
    const foot = await look();
    expect(foot.text).toMatch(/ALWAYS ON THE SCREEN:\n\[\d+ button Cart 2\]/); expect(foot.text).toContain("Thing number 699");
    await doing({ do: "press" }, /Write one/); expect(await ok()).toBe(1);
  });

  it("types a letter at a time with its key, and a date, a slider and a box with its own spaces each their way", async () => {
    await show(`<input placeholder="City" onkeyup="if (this.value === 'Pune') ok++"><input placeholder="Phone" oninput="this.value = this.value.replace(/\\D/g, '').replace(/(\\d{5})(?=\\d)/, '$1 ')"><label>Travel date <input type="date"></label><label>Up to <input type="range" min=0 max=5000></label><label>Leaves <input type="time"></label>`);
    expect((await look()).text).toMatch(/Travel date.*written as 2027-01-31/); expect((await look()).text).toMatch(/a slider from 0 to 5000/);
    await doing({ do: "type", text: "Pune" }, /City/); expect(await ok()).toBe(1);
    expect((await doing({ do: "type", text: "9876543210" }, /Phone/)).text).toContain("= 98765 43210");
    expect((await doing({ do: "type", text: "15 Jan 2027" }, /Travel date/)).text).toContain("= 2027-01-15");
    const two = await doing({ do: "type", text: "05/06/2027" }, /Travel date/);
    expect(two.text).toContain("= 2027-01-15");
    for (const [said, is] of [["March 3rd, 2027", "2027-03-03"], ["25/12/2027", "2027-12-25"], ["2027-02-28", "2027-02-28"]] as const) expect((await doing({ do: "type", text: said }, /Travel date/)).text, said).toContain(`= ${is}`);
    expect((await doing({ do: "type", text: "5:30 pm" }, /Leaves/)).text).toContain("= 17:30");
    expect((await doing({ do: "type", text: "2000" }, /Up to/)).text).toContain("= 2000");
  });

  it("taps as a finger does: a page that listens only for touch hears it, and one that takes the touch gets no second press", async () => {
    await show(`<div role=button id=a style="padding:9px">Open filters</div><button id=b>Go</button><script>a.addEventListener('touchend', () => ok++); b.addEventListener('touchend', (e) => { e.preventDefault(); ok += 10; }); b.addEventListener('click', () => ok += 100)</script>`);
    await doing({ do: "press" }, /Open filters/); await doing({ do: "press" }, /^Go$/);
    expect(await ok()).toBe(11);
  });

  it("a menu that opens when pointed at is opened, not left through its own name", async () => {
    await show(`<nav><li id=m><a href="#gone" aria-haspopup="true" onclick="ok = 99">Men</a><ul id=s hidden><li><a href="#shoes" onclick="ok++">Shoes</a></ul></li></nav><script>m.addEventListener('mouseover', () => { s.hidden = false; })</script>`);
    const p = await doing({ do: "press" }, /^Men$/);
    expect(p.did).toBe("it opened a menu"); await doing({ do: "press" }, /Shoes/); expect(await ok()).toBe(1);
  });

  it("presses words that have no number, never a part of a thing that has one, and says so", async () => {
    await show(`<p>Size</p><div id=x style="padding:9px">Size M</div><a href="#a" onclick="ok = 50">Pay <b>899</b> now</a><script>x.addEventListener('click', () => ok++)</script>`);
    await doing({ do: "press", text: "size m" }); expect(await ok()).toBe(1);
    expect((await doing({ do: "press", text: "899" })).did).toMatch(/use the number/); expect(await ok()).toBe(1);
    expect((await doing({ do: "press", text: "Size Q" })).did).toMatch(/nothing on the page/);
  });

  it("finds words further down, on a page that grows as it is gone down, and says when there are none", async () => {
    await show(`<div style="height:2000px">Top</div><div id=g></div><script>addEventListener('scroll', () => { if (!g.innerHTML) setTimeout(() => { g.innerHTML = '<div style="height:900px">More</div><p>Return policy: 7 days</p>'; }, 200); })</script>`);
    let p = await doing({ do: "find", text: "return policy" }); for (let i = 0; i < 10 && p.loading; i++) { await tab.waitForTimeout(400); p = await look(); }
    expect(p.did).toMatch(/^found/); expect(await tab.evaluate("scrollY")).toBeGreaterThan(1500);
    p = await doing({ do: "find", text: "no such words" }); for (let i = 0; i < 12 && p.loading; i++) { await tab.waitForTimeout(400); p = await look(); }
    expect(p.did).toMatch(/not on this page/);
  });

  it("tells a drawing from its name in the code, else says it has none, and takes it off the page as it is seen", async () => {
    const X = `<svg width=20 height=20 viewBox="0 0 20 20"><path d="M0 0L20 20M20 0L0 20" stroke="currentColor" stroke-width="3"/></svg>`;
    await show(`<button class="icon-cart">${X}</button><button style="color:#fff;background:#000">${X}</button><img alt="" width=200 height=80 src="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='200' height='80'><text y='50' font-size='30'>Now 499</text></svg>"><button>${X} Remove</button>`);
    const p = await look();
    expect(p.text).toMatch(/\[1 button cart\]/); expect(p.text).toMatch(/\[2 button icon with no name, top left\]/); expect(p.text).toMatch(/\[3 picture with no words\]/); expect(p.text).toMatch(/\[4 button Remove\]/);
    for (const n of [2, 3]) {
      const q = await look(), t = q.things[n - 1]!; expect(t.sig).toMatch(/^[a-z0-9]+$/); expect(t.sig).toBe(p.things[n - 1]!.sig);
      await tab.evaluate(doStep(q.snap, { do: "picture", n, label: t.label, sig: t.sig! })); await tab.waitForTimeout(900);
      const got = (await look()).pic!; expect(got.sig).toBe(t.sig); expect(got.data!.length).toBeGreaterThan(600);
      // Not a blank: it has light and dark in it.
      expect(await tab.evaluate(`new Promise((r) => { const i = new Image(); i.onload = () => { const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data; let lo = 255, hi = 0; for (let k = 0; k < d.length; k += 4) { lo = Math.min(lo, d[k]); hi = Math.max(hi, d[k]); } r(hi - lo); }; i.src = ${JSON.stringify(got.data)}; })`)).toBeGreaterThan(150);
      expect((await look()).pic).toBeUndefined();
    }
  });

  it("knows what the usual ways of building a page make pressable, and a box that only opens a choice", async () => {
    await show(`<div id=r style="padding:9px">Red</div><div tabindex=0 style="padding:9px">Blue</div><input readonly value="Pune" aria-label="City" onclick="ok++"><script>r['__reactProps$abc'] = { onClick() {} }</script>`);
    const p = await look();
    expect(p.text).toMatch(/\[1 button Red\]\s*\[2 button Blue\]\s*\[3 button City = Pune, opens a choice\]/);
    await doing({ do: "press" }, /City/); expect(await ok()).toBe(1);
  });

  it("says where a banner with no words goes", async () => {
    await show(`<a href="https://shop.example/offers/winter-sale"><img width=200 height=60 alt=""></a><a href="https://shop.example/kettles" aria-label="link"><img width=200 height=60></a>`);
    expect((await look()).text).toMatch(/\[1 link to \/offers\/winter-sale\]\s*\[2 link link to \/kettles\]/);
  });

  it("a chain that breaks off says how far it got", async () => {
    await show(`<input placeholder="Name" oninput="document.querySelector('#c')?.remove()"><input id=c placeholder="City">`);
    const p = await look();
    await tab.evaluate(doStep(p.snap, [{ do: "type", n: 1, label: "Name", text: "Asha" }, { do: "type", n: 2, label: "City", text: "Pune" }])); await tab.waitForTimeout(1300);
    expect((await look()).did).toMatch(/only the first 1 of 2/);
  });
});
