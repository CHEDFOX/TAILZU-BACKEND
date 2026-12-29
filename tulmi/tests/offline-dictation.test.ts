/**
 * Dictation with no internet, the server's half (docs/offline.md): the switches are drawn only where they do something, the ask has
 * our words before the system's, and the website says it works only once it does.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { OFFLINE_SPEECH_CAPABILITY } from "../../shared/types/sdui.js";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.OPENAI_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.NODE_ENV = "test";
  process.env.SUPABASE_URL = "http://127.0.0.1:1";
  process.env.SUPABASE_ANON_KEY = "anon";
  process.env.BOTS_APP = "true";
});

const { buildBotsScreen } = await import("../src/experience/bots/index.js");
const { fakeDeps, IST } = await import("./support/fixtures.js");
const { resetConfigForTests } = await import("../src/config.js");
const { PERM_CARD_LABELS, withAppKnobs } = await import("../src/experience/appKnobs.js");
const { siteCopy } = await import("../src/experience/site/copy.js");
const { faqGroups } = await import("../src/seo/facts.js");
const { landings } = await import("../src/seo/landing.js");
const { llmsFullTxt } = await import("../src/seo/machine.js");

afterEach(() => { delete process.env.OFFLINE_LIVE; resetConfigForTests(); });

const settings = async (client: "phone" | "desktop", platform: string, can: string[] = []) => JSON.stringify(await buildBotsScreen({
  screenId: "bots.settings", client, platform, tzOffsetMinutes: IST, user: { id: "11111111-1111-4111-8111-111111111111", name: "Aanya" },
  can: new Set(["BotsKit", ...can]), desk: { pages: client === "desktop", notes: false },
} as never, fakeDeps({})));

describe("the switch", () => {
  it("an iPhone that can do it reads its answer without asking, and asks only from the button", async () => {
    const s = await settings("phone", "ios", [OFFLINE_SPEECH_CAPABILITY]);
    expect(s).toContain("Write without internet");
    expect(s).toContain('"onAppear":{"kind":"checkPermission","permission":"speech","statusTo":"speech"}');
    // Not primed: the phone puts our card in front of the system's prompt.
    expect(s).toContain('{"kind":"requestPermission","permission":"speech","statusTo":"speech"}');
    expect(PERM_CARD_LABELS["perm.speech.title"]).toBe("Write without internet");
    expect(PERM_CARD_LABELS["perm.speech.body"]).toMatch(/your voice stays on it/);
  });

  it("an older iPhone build, and Android, which needs no yes, are not shown one", async () => {
    expect(await settings("phone", "ios")).not.toContain("Write without internet");
    expect(await settings("phone", "android", [OFFLINE_SPEECH_CAPABILITY])).not.toContain("Write without internet");
  });

  it("a computer's is there only while its app can do it", async () => {
    const s = await settings("desktop", "mac");
    expect(s).toContain('"kind":"desktop.config","key":"offline","value":"$toggle"');
    expect(s).toContain('{"truthy":"desktop.offlineReady"}');
  });

  it("each app is sent its off button", () => {
    const flags = withAppKnobs({ labels: {}, flags: {} }).flags as Record<string, unknown>;
    expect(flags).toMatchObject({ "app.flow.offline.enabled": true, "desktop.offline.allowed": true, "desktop.offline.default": false });
  });
});

describe("the website's answer", () => {
  const said = () => [
    siteCopy().faq.items.find((i) => i.q === "Offline?")!.a,
    faqGroups().flatMap((g) => g.items).find((i) => /work offline/.test(i.q))!.a,
    landings().flatMap((l) => l.faq ?? []).find((i) => /work offline/.test(i.q))!.a,
  ];

  it("is no until the releases that can do it are out", () => {
    for (const a of said()) expect(a).toMatch(/^No\./);
    expect(llmsFullTxt()).toContain("there is no offline mode");
  });

  it("then says what it can and cannot do, the same everywhere", () => {
    process.env.OFFLINE_LIVE = "true";
    resetConfigForTests();
    for (const a of said()) { expect(a).toMatch(/plain words/i); expect(a).toMatch(/needs a connection/); expect(a).not.toMatch(/^No\b/); }
    // As short as its seven neighbours on the page.
    expect(said()[0]!.length).toBeLessThanOrEqual(90);
    expect(llmsFullTxt()).not.toContain("there is no offline mode");
  });
});
