/** THE SITES OFFERED INSIDE AN ASK (docs/sites.md): from the directory only, the person's own country first, theirs before any. */
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.hoisted(() => { process.env.OPENROUTER_API_KEY ||= "k"; process.env.GROQ_API_KEY ||= "k"; process.env.DEV_SKIP_AUTH = "true"; process.env.NODE_ENV = "test"; process.env.CLOUD_BROWSER = "true"; process.env.CONNECTOR_TOKEN_KEY ||= Buffer.alloc(32, 7).toString("base64"); });
import { sitesFor, siteButton } from "../src/sites/offer.js";
import { countryFor, countryName, noteWhere } from "../src/sites/whereabouts.js";
import { buildTools, newRecord, type ToolEnv } from "../src/bots/tools.js";
import { Meter } from "../src/bots/meter.js";
import { needOf } from "../src/botsBots/needs.js";
import { needAction } from "../src/experience/bots/screens/bots/parts.js";

const hosts = (o: Parameters<typeof sitesFor>[0]) => sitesFor(o).offer.map((e) => e.host);

describe("which sites", () => {
  it("the ones named, by name, in the order given", () => {
    expect(hosts({ names: ["Zepto", "blinkit"], kind: "groceries", cc: "IN", signedIn: [] })).toEqual(["zeptonow.com", "blinkit.com"]);
  });
  it("by what it is for when none is named, or the names are not in the directory", () => {
    expect(hosts({ kind: "groceries", cc: "IN", signedIn: [] })[0]).toBe("blinkit.com");
    expect(hosts({ names: ["Some Shop Nobody Checked"], kind: "groceries", cc: "IN", signedIn: [] })[0]).toBe("blinkit.com");
  });
  it("nothing from another country, and never an address", () => {
    expect(hosts({ kind: "food delivery", cc: "FR", signedIn: [] })).not.toContain("swiggy.com");
    expect(hosts({ names: ["Swiggy", "Deliveroo"], kind: "food", cc: "FR", signedIn: [] })).toEqual(hosts({ names: ["Deliveroo"], kind: "food", cc: "FR", signedIn: [] }));
    expect(hosts({ names: ["https://swiggy.evil.net/login", "evil.net"], kind: "plumber", cc: "IN", signedIn: [] })).toEqual([]);
  });
  it("with no country known, only what everybody uses", () => {
    for (const e of sitesFor({ kind: "groceries", signedIn: [] }).offer) expect(e.regions).toContain("*");
  });
  it("theirs, and then nothing to connect", () => {
    const o = sitesFor({ names: ["Blinkit"], kind: "groceries", cc: "IN", signedIn: ["zeptonow.com"] });
    expect(o.offer).toEqual([]);
    expect(o.have.map((e) => e.host)).toEqual(["zeptonow.com"]);
  });
});

it("knows the country from the last screen, else the clock", () => {
  expect(countryFor("nobody", 330)).toBe("IN");
  noteWhere("u-fr", { locale: "fr-FR", tz: 60 });
  expect(countryFor("u-fr")).toBe("FR");
  expect(countryName("IN")).toBe("India");
});

describe("the tool", () => {
  let signedIn: Array<{ site: string; needsSignIn?: boolean }>;
  const kit = async (sites = true, tz = 330) => {
    const env = {
      bot: { id: "talk", name: "Talk", skills: { web: false, research: false, connectors: [], commands: [] }, knowledge: { text: "", files: [] } } as never,
      userId: "u1", runId: "r1", tz, ports: { sites: () => ({ snapshot: async () => ({ logins: signedIn, watches: [] }), watch: async () => ({ id: "", site: "", label: "" }) }) } as never,
      meter: new Meter(100), call: (async () => { throw new Error("no model"); }) as never, record: newRecord(), sites,
    } satisfies ToolEnv;
    return { env, kit: await buildTools(env) };
  };
  beforeEach(() => { signedIn = []; });
  const call = (a: object) => ({ id: "1", name: "site_connect", arguments: JSON.stringify(a) });

  it("puts a button for each under the answer, and says nothing is done yet", async () => {
    const { env, kit: k } = await kit();
    expect(k.defs.find((d) => d.name === "site_connect")!.description).toContain("in India");
    const r = await k.run(call({ sites: ["Ola", "Uber"], kind: "cab" }));
    expect(r.content).toMatch(/Ola, Uber.*not been done yet/s);
    expect(env.record.opens).toEqual([{ label: "Connect Ola", url: "x0-need:site:olacabs.com" }, { label: "Connect Uber", url: "x0-need:site:uber.com" }]);
    // Asked again, the first ones go.
    await k.run(call({ sites: ["Rapido"], kind: "cab" }));
    expect(env.record.opens.map((o) => o.label)).toEqual(["Connect Rapido"]);
  });
  it("offers nothing when they have one, and one that signed them out counts as not having it", async () => {
    signedIn = [{ site: "uber.com" }];
    const a = await kit();
    expect((await a.kit.run(call({ sites: ["Ola"], kind: "cab" }))).content).toContain("already signed in to Uber");
    expect(a.env.record.opens).toEqual([]);
    signedIn = [{ site: "uber.com", needsSignIn: true }];
    const b = await kit();
    await b.kit.run(call({ sites: ["Uber"], kind: "cab" }));
    expect(b.env.record.opens).toHaveLength(1);
  });
  it("offers the very site they named, a bank's or LinkedIn's too, and never another in the place of one it does not know", async () => {
    const { env, kit: k } = await kit();
    await k.run(call({ sites: ["LinkedIn"] }));
    expect(env.record.opens).toEqual([{ label: "Connect LinkedIn", url: "x0-need:site:linkedin.com" }]);
    const none = await kit();
    const r = await none.kit.run(call({ sites: ["Zorblatt Stores"] }));
    expect(r.content).toMatch(/does not know the address of Zorblatt Stores.*Your sites/s);
    expect(none.env.record.opens).toEqual([]);
  });
  it("is not there for a run without sites", async () => {
    expect((await kit(false)).kit.defs.some((d) => d.name === "site_connect")).toBe(false);
  });
});

it("a button opens that site's own sign-in and comes back; a site no longer listed opens the list", () => {
  const b = siteButton({ host: "swiggy.com", name: "Swiggy" });
  expect(needAction(needOf(b.url)!)).toMatchObject({ params: { url: expect.stringContaining("https://www.swiggy.com"), back: "1" } });
  // Straight to it, where it is not on the front page.
  expect(needAction({ kind: "site", ref: "netflix.com" })).toMatchObject({ params: { url: "https://www.netflix.com/login" } });
  expect(JSON.stringify(needAction({ kind: "site", ref: "gone.example" }))).not.toContain("gone.example");
});
