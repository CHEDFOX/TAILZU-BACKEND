/**
 * Quiet phone, the server's half (docs/quiet-phone.md): the two doors to it are drawn only on an Android phone whose build has it,
 * only while the switch is on, and the privacy page says it only then.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { QUIET_PHONE_CAPABILITY } from "../../shared/types/sdui.js";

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

const on = (v: boolean) => { process.env.PERM_QUIET_PHONE_ANDROID = String(v); resetConfigForTests(); };
afterEach(() => { delete process.env.PERM_QUIET_PHONE_ANDROID; resetConfigForTests(); vi.resetModules(); });

const draw = async (screenId: string, client: "phone" | "desktop", platform: string, can = [QUIET_PHONE_CAPABILITY]) => JSON.stringify(await buildBotsScreen({
  screenId, client, platform, tzOffsetMinutes: IST, user: { id: "11111111-1111-4111-8111-111111111111", name: "Aanya" },
  can: new Set(["BotsKit", ...can]), desk: { pages: client === "desktop", notes: false },
} as never, fakeDeps({})));

describe("the doors", () => {
  it("an Android phone with it in its build gets both, and a tap opens the phone's own screen", async () => {
    on(true);
    for (const id of ["bots.you", "bots.settings"]) {
      const s = await draw(id, "phone", "android");
      expect(s, id).toContain("Quiet phone");
      expect(s, id).toContain('{"kind":"quiet.open","onUnavailable":{"kind":"toast"');
    }
  });

  it("nobody else does: an older build, an iPhone, a computer, or anyone while the switch is off", async () => {
    on(true);
    for (const id of ["bots.you", "bots.settings"]) {
      expect(await draw(id, "phone", "android", [])).not.toContain("Quiet phone");
      expect(await draw(id, "phone", "ios")).not.toContain("Quiet phone");
      expect(await draw(id, "desktop", "mac")).not.toContain("Quiet phone");
    }
    on(false);
    expect(await draw("bots.you", "phone", "android")).not.toContain("Quiet phone");
  });
});

describe("the privacy page", () => {
  const page = async () => JSON.stringify(await import("../src/routes/site/policies/privacy.js").then((m) => Object.values(m).map((v) => (typeof v === "function" ? (v as () => unknown)() : v))));

  it("says what it reads, and that it stays on the phone, once people can have it", async () => {
    on(true);
    vi.resetModules();
    const s = await page();
    expect(s).toMatch(/Quiet phone \(Android\)/);
    expect(s).toMatch(/All of it stays on your phone/);
  });

  it("does not describe what nobody can have yet", async () => {
    on(false);
    vi.resetModules();
    expect(await page()).not.toMatch(/Quiet phone/);
  });
});
