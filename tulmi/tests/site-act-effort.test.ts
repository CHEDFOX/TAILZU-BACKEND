/**
 * X0 DOES THE WORK ON A SITE, AND DOES NOT HAND IT BACK (src/sites/act service.ts, guard.ts handover and cannot).
 *
 * What these hold: a part is the person's only where the page shows a thing X0 never does; "it cannot be done" ends a run only where the page says
 * so, or after every other way was tried; nobody is asked for leave, or the same thing twice; a cookie notice and a pin code are not questions; a
 * page that led off the site is come back from; and a run that ended says how, for the job that gave it.
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.NODE_ENV = "test"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true";
  process.env.CONNECTOR_TOKEN_KEY = Buffer.alloc(32, 7).toString("base64"); process.env.CLOUD_BROWSER = "true"; process.env.CLOUD_BROWSER_SITES = "shop.example,cab.example";
});

const { openTask, sealTask } = await import("../src/sites/act/token.js");
const { cannot, handover, judge } = await import("../src/sites/act/guard.js");
const { SiteActs } = await import("../src/sites/act/service.js");
const { actFinished } = await import("../src/sites/act/wire.js");
import type { ActPage, PageThing } from "../src/sites/act/page.js";
import type { NextStep, StepAsk } from "../src/sites/act/decide.js";

const SITE = "shop.example";
let snap = 0;
const page = (text: string, things: Array<Partial<PageThing>> = [], o: Partial<ActPage> = {}): ActPage => ({
  snap: `s${++snap}`, url: `https://${SITE}/orders`, title: "Shop", loading: false, signIn: false,
  text: `${text} ${things.map((t, i) => `[${i + 1} ${t.role ?? "button"} ${t.label}]`).join(" ")} and more words on it`,
  things: things.map((t, i) => ({ n: i + 1, role: "button", label: "", ...t })), ...o,
});
const at = (path: string): Partial<ActPage> => ({ url: `https://${SITE}${path}` });

function rig(model: (q: StepAsk, n: number) => Partial<NextStep>, o: { next?: Array<{ site: string; task: string }> } = {}) {
  let n = 0;
  const asked: StepAsk[] = [], over: string[] = [];
  const acts = new SiteActs({
    known: async () => ({ name: "Shop", facts: [], places: [`their orders: https://${SITE}/orders`] }),
    next: async (_u, q) => { asked.push(structuredClone(q)); return { step: { see: "", say: "Working", ...model(q, n++) } as NextStep, paise: 10 }; },
    finished: async (_t, how, line) => { over.push(`${how}: ${line}`); },
  });
  const s = sealTask({ userId: "u1", site: SITE, task: "Return the red cap", ...o });
  if (!s.ok) throw new Error(s.error);
  return {
    acts, asked, over, id: s.task.id,
    async see(p: ActPage) {
      let r = await acts.step("u1", s.token, p);
      for (let i = 0; i < 8 && !r.run && !r.over && !r.view.wants; i++) r = await acts.step("u1", s.token, { ...p, snap: `s${++snap}` });
      return r;
    },
    answer: (a: Parameters<InstanceType<typeof SiteActs>["answer"]>[2]) => acts.answer("u1", s.token, a),
  };
}
const last = (q: StepAsk): string => q.done.at(-1) ?? "";

describe("what is theirs, and what is not", () => {
  it("is theirs only where the page shows it", () => {
    const has = (things: Array<Partial<PageThing>>, s: Parameters<typeof handover>[0] = {}, text = "A page", o: Partial<ActPage> = {}) => handover(s, page(text, things, o));
    expect(has([{ label: "Next" }, { role: "field", label: "Reason" }], { about: "Fill in the form" })).toBeNull();
    expect(has([{ role: "field", kind: "code", label: "OTP" }])).toBe("secret");
    expect(has([], {}, "x", { signIn: true })).toBe("secret");
    expect(has([{ label: "Place Order" }], { n: 1 })).toBe("order");
    expect(has([{ label: "Next" }, { label: "Pay ₹899" }], { is: "pay" })).toBe("pay");
    expect(has([{ label: "Next" }, { label: "Pay ₹899" }], { about: "Choose the size" })).toBeNull();
    expect(has([{ role: "field", kind: "card", label: "Card number" }])).toBe("pay");
    expect(has([{ role: "field", kind: "file", label: "Photo" }], { about: "Choose a photo of it" })).toBe("file");
    expect(has([{ label: "Next" }], {}, "Please verify you are human to go on")).toBe("human");
    expect(has([{ label: "Next" }], { about: "Solve the captcha" }, "(a frame from captcha.example, which can't be read)")).toBe("human");
    expect(has([{ label: "Next" }], { about: "Solve the captcha" }, "Nothing of the kind here")).toBeNull();
  });

  it("a step handed over for nothing is sent back, and done", async () => {
    const r = rig((_q, n) => (n === 0 ? { do: "theirs", about: "Fill in why you are returning it" } : { do: "pick", n: 1, text: "Too big" }));
    const x = await r.see(page("Why are you returning it?", [{ role: "list", label: "Reason" }, { label: "Next" }]));
    expect(x.view.wants).toBe("");
    expect(x.run).toBeTruthy();
    expect(last(r.asked[1]!)).toContain("is theirs to do. It is not");
  });

  it("said of the same page again and again, it is believed: something may be there that cannot be seen", async () => {
    const r = rig(() => ({ do: "theirs", about: "Sign in the box with your finger" }));
    const p = page("Sign for it below", [{ label: "Clear" }]);
    expect((await r.see(p)).view).toMatchObject({ wants: "theirs", question: "Sign in the box with your finger" });
    expect(r.asked).toHaveLength(3);
  });

  it("a real one is handed over at once, and a check for a human goes on by itself when it is gone", async () => {
    const r = rig((_q, n) => (n === 0 ? { do: "theirs", about: "Show the site you are a person" } : { do: "press", n: 1, is: "look" }));
    expect((await r.see(page("Please verify you are human", [{ label: "I'm not a robot", role: "checkbox" }]))).view.wants).toBe("theirs");
    expect(r.asked).toHaveLength(1);
    const on = page("Your orders are here", [{ label: "Red cap", role: "link" }]);
    await r.see(on); const x = await r.see(on);
    expect(x.run ?? r.asked.length > 1).toBeTruthy();
    expect(r.asked.length).toBe(2);
  });
});

describe("it cannot be done", () => {
  it("only when the page says so as well", () => {
    const p = { title: "Red cap", text: "Red cap ₹199 This item is not eligible for return" };
    expect(cannot({ say: "It can't be returned.", proof: "not eligible for return" }, p)).toBe(true);
    expect(cannot({ say: "I can't find a way to do it." }, p)).toBe(false);
    expect(cannot({ say: "It is out of stock." }, { title: "Red cap", text: "Red cap ₹199 Add to bag" })).toBe(false);
  });

  it("said without that: a stronger model, then the front page, and only then the end", async () => {
    const r = rig(() => ({ do: "stuck", say: "I can't find it." }));
    const p = page("Your orders", [{ label: "Menu" }]);
    const x = await r.see(p);
    expect(r.asked.map((q) => q.think ?? "-")).toEqual(["plan", "again"]);
    expect(last(r.asked[1]!)).toContain("this page does not say so");
    expect(x.view.over).toBe("");
    expect(x.run).toContain(`https://${SITE}/`);
    const end = await r.see(page("Welcome to the shop", [{ label: "Search" }], at("/")));
    expect(end.view).toMatchObject({ over: "stopped", line: "I can't find it." });
    expect(r.asked[2]!.done.join(" ")).toContain("you started again from");
    expect(r.over).toHaveLength(1);
  });

  it("a page that will not move is left for the front page once, and the thing got done from there", async () => {
    const r = rig((q) => (q.page.url.endsWith("/orders") ? { do: "press", n: (q.done.length % 5) + 1, is: "look" } : { do: "done", say: "Return booked for Friday.", proof: "Return booked for Friday" }));
    const dead = page("Nothing moves", Array.from({ length: 5 }, (_, i) => ({ label: `Tab ${i}` })));
    let x = await r.see(dead);
    for (let i = 0; i < 9 && !x.run?.includes(`https://${SITE}/"`); i++) x = await r.see({ ...dead, snap: `s${++snap}` });
    expect(x.run).toContain(`https://${SITE}/"`);
    expect((await r.see(page("Return booked for Friday", [], at("/")))).view).toMatchObject({ over: "done" });
  });
});

describe("what it asks", () => {
  it("never for leave to go on, nor the same thing twice", async () => {
    const r = rig((_q, n) => [{ do: "ask", about: "Should I go ahead with the return?" }, { do: "ask", about: "Which red cap, the small or the large?" }, { do: "ask", about: "Which red cap, the small or the large?" }, { do: "press", n: 1, is: "look" }][n] as Partial<NextStep>);
    const p = page("Two red caps", [{ label: "Small", role: "link" }, { label: "Large", role: "link" }]);
    expect((await r.see(p)).view).toMatchObject({ wants: "words", question: "Which red cap, the small or the large?" });
    expect(r.asked).toHaveLength(2);
    await r.answer({ words: "the large one" });
    expect((await r.see(p)).run).toBeTruthy();
    expect(last(r.asked[3]!)).toContain("they have answered it");
  });

  it("no yes for a cookie notice, which gets the least it offers, nor for saying where they are", () => {
    const rule = (label: string, text: string, more: Array<Partial<PageThing>> = [], is = "look") => judge({ do: "press", n: 1, is } as never, page(text, [{ label }, ...more]), SITE, { said: "", agreed: false });
    expect(rule("Accept all", "We use cookies to make this better")).toEqual({ go: true });
    expect(rule("Accept all", "We use cookies", [{ label: "Reject all" }])).toEqual({ no: expect.stringContaining('[2] "Reject all"') });
    expect(rule("Accept", "Riya wants to follow you")).not.toEqual({ go: true });
    expect(rule("Confirm location", "Where should we deliver?")).toEqual({ go: true });
    expect(rule("Confirm pickup", "Your cab")).not.toEqual({ go: true });
  });

  it("the cart and the way to the checkout are X0's, whatever the model calls them, and never on a page that takes money", () => {
    const rule = (label: string, is: string, o: Partial<ActPage> = {}, text = "Your bag") => judge({ do: "press", n: 1, is } as never, page(text, [{ label }], o), SITE, { said: "", agreed: false });
    for (const l of ["Proceed to checkout", "Add to cart", "View bag"]) for (const is of ["order", "pay", "change"]) expect(rule(l, is), `${l} ${is}`).toEqual({ go: true });
    expect(rule("Continue", "order")).toEqual({ theirs: "order" });
    expect(rule("Proceed to checkout", "look", at("/checkout/payment"), "Total amount ₹899")).toEqual({ theirs: "pay" });
  });
});

describe("a page that led off the site", () => {
  it("is come back from, and only said to be theirs when it happens again and again", async () => {
    const r = rig(() => ({ do: "press", n: 1, is: "look" }));
    const home = page("Your orders", [{ label: "Returns" }]), off = page("Another shop's page", [{ label: "Hello" }], { url: "https://partner.example/returns" });
    await r.see(home);
    const back = await r.see(off);
    expect(back.view.wants).toBe("");
    expect(back.run).toBeTruthy();
    await r.see(home);
    expect(r.asked[1]!.done.join(" ")).toContain("it left shop.example for partner.example");
    expect((await r.see(off)).run).toContain(`https://${SITE}/`);
    await r.see(home);
    expect((await r.see(off)).view).toMatchObject({ wants: "theirs", question: expect.stringContaining("partner.example") });
  });

  it("a sign-in on another address is still waited for", async () => {
    const r = rig(() => ({ do: "press", n: 1, is: "look" }));
    await r.see(page("Your orders", [{ label: "Returns" }]));
    expect((await r.see(page("Pick an account to go on with", [{ label: "Aanya" }], { url: "https://login.partner.example/pick" }))).view).toMatchObject({ wants: "theirs", question: expect.stringContaining("sign in") });
  });
});

describe("how it ended, for the job that gave it", () => {
  const done = { do: "done", say: "Returned. A van comes on Friday.", proof: "A van comes on Friday", carry: "Friday 9 to 12" } as const;
  it("says nothing until it is over, then whether the site showed it, and whose it was", async () => {
    const r = rig(() => done);
    expect(await r.acts.ended("u1", r.id)).toBeNull();
    await r.see(page("A van comes on Friday"));
    expect(await r.acts.ended("u1", r.id)).toMatchObject({ how: "done", sure: true, changed: false, no: false, line: "Returned. A van comes on Friday." });
    expect(await r.acts.ended("u2", r.id)).toBeNull();
    const unsure = rig(() => ({ ...done, proof: "no such words" }));
    await unsure.see(page("Something else"));
    expect(await unsure.acts.ended("u1", unsure.id)).toMatchObject({ how: "done", sure: false });
    const stopped = rig(() => ({ do: "press", n: 1, is: "look" }));
    await stopped.see(page("Your orders", [{ label: "Returns" }])); await stopped.answer({ stop: true });
    expect(await stopped.acts.ended("u1", stopped.id)).toMatchObject({ how: "stopped", no: true });
  });

  it("waits for what comes after it on another site, and tells both", async () => {
    const r = rig(() => done, { next: [{ site: "cab.example", task: "Book a cab for then" }] });
    const x = await r.see(page("A van comes on Friday"));
    expect(x.complete).toBe(true);
    expect(await r.acts.ended("u1", r.id)).toBeNull();
    for (let i = 0; i < 6 && !(await r.acts.step("u1", x.view.next, page("A van comes on Friday", [], { url: "https://cab.example/" }))).over; i++);
    expect(await r.acts.ended("u1", r.id)).toMatchObject({ how: "done", sure: true, line: expect.stringMatching(/Returned.*Returned/) });
    expect(openTask(x.view.next, "u1")!.id).toBe(`${r.id}~3`);
  });

  it("a job that waited for it tells the person itself: the thread is not told twice", async () => {
    const said: string[] = [], jobs = new Set(["t1"]);
    const f = actFinished({ chat: () => ({ note: async (_u, _s, t) => { said.push(t); } }), by: { slug: "talk", name: "X0" } as never, publish: () => undefined, noteDone: async () => undefined, job: async (_u, id) => jobs.has(id) });
    const t = { userId: "u1", site: SITE, task: "x", bot: { slug: "talk", name: "X0" }, exp: 0 };
    await f({ ...t, id: "t1" }, "done", "Done."); await f({ ...t, id: "t2" }, "done", "Done.");
    expect(said).toHaveLength(1);
  });
});
