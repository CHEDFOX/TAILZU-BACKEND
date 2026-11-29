import { describe, expect, it } from "vitest";

const { settingsCard } = await import("../src/experience/bots/screens/you/settingsCard.js");
const { ctxFor, sampleLive } = await import("../src/experience/bots/fixtures.js");

const gh = { id: "github", name: "GitHub", category: "Code", oneLine: "Code", auth: "oauth", usedBy: [] };
const card = (github: { repos: number } | null) =>
  JSON.stringify(settingsCard(ctxFor("bots.settings", "desktop", sampleLive(), { can: new Set(["BotsKit"]) }), { apps: { enabled: true, connected: [], more: [gh] as never, github } }));

describe("the settings card's GitHub (you/settingsCard.ts)", () => {
  it("says connected when GitHub is signed in for Xode", () => {
    expect(card({ repos: 2 })).toContain("Connected · Xode");
  });
  it("offers Connect when it is not signed in anywhere", () => {
    const s = card(null);
    expect(s).not.toContain("Connected · Xode");
    expect(s).toContain("Connect");
  });
  it("leads to the sites they sign in to", () => {
    expect(card(null)).toContain("Sites you sign in to");
  });
});
