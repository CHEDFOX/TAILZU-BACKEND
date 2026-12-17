import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";

// The Bots app behind its switch: the bootstrap's shape with it off (today's, unchanged) and on, and the screen
// route for a build that declares the kit and one that does not.
process.env.OPENROUTER_API_KEY = "k";
process.env.OPENAI_API_KEY = "k";
process.env.GROQ_API_KEY = "k";
process.env.STT_PROVIDER = "groq";
process.env.NODE_ENV = "test";
process.env.MEDIA_DIR = "/tmp/tailzu-test-media";
process.env.DEV_SKIP_AUTH = "false";
process.env.SUPABASE_URL = "http://127.0.0.1:1";
process.env.SUPABASE_ANON_KEY = "anon";
process.env.STATIC_BEARER_TOKENS = "test-static-token-0123456789";
process.env.BOTS_APP = "true";

const { buildBootstrap } = await import("../src/experience/bootstrap/bootstrap.js");
const { buildApp } = await import("../src/server.js");
const { resetConfigForTests } = await import("../src/config.js");

describe("the bootstrap", () => {
  it("off: today's tabs, landing and fonts, with nothing of the Bots app", () => {
    const off = buildBootstrap({ onboarded: true, landedBefore: true });
    const plain = buildBootstrap({ onboarded: true, landedBefore: true, botsApp: false });
    expect(JSON.stringify({ ...plain, cacheVersion: "" })).toBe(JSON.stringify({ ...off, cacheVersion: "" }));
    expect(off.navigation.kind === "tabs" && off.navigation.tabs.map((t) => t.id)).toEqual(["stats", "personality"]);
    expect(off.flags?.["bots.app"]).toBeUndefined();
    expect(Object.keys(off.fonts ?? {})).not.toContain("Tailzu Geist");
    expect(off.initialScreenId).not.toMatch(/^bots\./);
  });
  it("on: TWO living tabs — Talk and Activities — Talk first, Geist, and the tabs warmed", () => {
    const on = buildBootstrap({ onboarded: true, landedBefore: true, botsApp: true });
    expect(on.navigation.kind === "tabs" && on.navigation.tabs.map((t) => [t.id, t.title, t.screenId])).toEqual([
      // YOU EITHER SAY SOMETHING OR YOU LOOK AT SOMETHING (docs/talk-door.md). There is no Bots tab: a list of bots
      // had one job left once nobody picks one to get an answer — showing what you can start — and that is the "+"
      // on Activities (bots.start), not a room. You is not a tab either: it is the person button in the header.
      ["talk", "Xobe", "bots.talk"], ["activity", "Activities", "bots.activities"],
    ]);
    expect(on.initialScreenId).toBe("bots.talk");
    expect(on.flags?.["bots.app"]).toBe(true);
    expect(Object.keys(on.fonts ?? {})).toEqual(expect.arrayContaining(["Tailzu Geist", "Tailzu Geist SemiBold", "Tailzu Geist Mono"]));
    expect(on.warmScreenIds?.slice(0, 3)).toEqual(["bots.talk", "bots.activities", "bots.start"]);
  });
  it("on: every page warmed at launch is a real page that builds with no params and is kept (no tap waits the first time)", async () => {
    const { BOTS_SCREENS, BOTS_WARM_SCREEN_IDS, buildBotsScreen } = await import("../src/experience/bots/index.js");
    const { fakeDeps, IST } = await import("../src/experience/bots/fixtures.js");
    expect(BOTS_WARM_SCREEN_IDS.length).toBeGreaterThanOrEqual(30);
    expect(new Set(BOTS_WARM_SCREEN_IDS).size).toBe(BOTS_WARM_SCREEN_IDS.length);
    for (const id of BOTS_WARM_SCREEN_IDS) {
      expect(BOTS_SCREENS.has(id), id).toBe(true);
      const s = await buildBotsScreen({ screenId: id, client: "phone", tzOffsetMinutes: IST, user: { id: "u1", name: "Aanya" }, can: new Set(["BotsKit"]), desk: { pages: false, notes: false } }, fakeDeps());
      expect(s.cacheTtlSeconds, id).toBeGreaterThan(0);
    }
    // Settings-like pages are kept ten minutes; live ones go stale at once and are fetched again behind what shows.
    const ttl = async (id: string) => (await buildBotsScreen({ screenId: id, client: "phone", tzOffsetMinutes: IST, user: { id: "u1" }, can: new Set(["BotsKit"]), desk: { pages: false, notes: false } }, fakeDeps())).cacheTtlSeconds;
    expect(await ttl("bots.notify")).toBe(600);
    expect(await ttl("bots.keybot.style")).toBe(600);
    expect(await ttl("bots.activity")).toBe(1);
    expect(await ttl("bots.home")).toBe(1);
    // Talk's thread goes stale at once too: it is a conversation, and a kept copy is drawn only while the fresh one comes.
    expect(await ttl("bots.talk")).toBe(1);
  });
  it("on: no start-up setting points at the old app's screens (paywall, settings, profile, the languages prompt)", () => {
    const on = buildBootstrap({ onboarded: true, botsApp: true, launchCount: 3, languagesSet: false });
    expect(on.flags?.["paywall.screenId"]).toBe("bots.plans");
    expect(on.flags?.["nav.settingsScreenId"]).toBe("bots.you");
    expect(on.flags?.["profile.hostScreenId"]).toBe("bots.you");
    // A prompt may still come, but only one of the Bots app's own (its name card), never the old Languages screen.
    expect(String(on.flags?.["promptScreenId"] ?? "bots.")).toMatch(/^bots\./);
    const off = buildBootstrap({ onboarded: true, launchCount: 3, languagesSet: false });
    expect(off.flags?.["promptScreenId"]).toBe("languages");
  });
  it("on: opens on Talk, never on the old app's screens, even on a fresh install with nothing set up yet", () => {
    for (const o of [
      { launchCount: 1, micGranted: false, keyboardReady: false },
      { launchCount: 1, micGranted: true, keyboardReady: false, onboardV2: true },
      { launchCount: 5, micGranted: false },
    ]) {
      expect(buildBootstrap({ onboarded: true, botsApp: true, ...o }).initialScreenId).toBe("bots.talk");
    }
    expect(buildBootstrap({ onboarded: true, botsApp: true, isReviewer: true, launchCount: 1 }).initialScreenId).toBe("bots.talk");
  });
  it("on, in a window that has the desk: Talk, not Today, and the desk's pages stay reachable", () => {
    const on = buildBootstrap({ onboarded: true, botsApp: true, desk: true, formFactor: "desktop" });
    expect(on.initialScreenId).toBe("bots.talk");
    expect(on.flags?.["desktop.desk"]).toBe(true);
    expect(on.flags?.["desktop.desk.settingsScreenId"]).toBe("desk_settings");
  });
  it("on, for someone not onboarded yet: Talk, with nothing between sign-in and it (App Review 4)", () => {
    const on = buildBootstrap({ onboarded: false, botsApp: true, onboardV2: true, launchCount: 1 });
    expect(on.initialScreenId).toBe("bots.talk");
    // The name and gender are the About you card's, on Home after a few visits: never the native card, never a prompt.
    expect(on.flags?.["profileGate.screenIds"]).toEqual([]);
    for (const o of [{ onboarded: true }, { onboarded: true, profileComplete: true }, { onboarded: true, isReviewer: true }]) {
      const b = buildBootstrap({ ...o, botsApp: true });
      expect(b.flags?.["profileGate.screenIds"]).toEqual([]);
      expect(b.flags?.["promptScreenId"]).toBeUndefined();
    }
    // The old app keeps its card.
    expect(buildBootstrap({ onboarded: true }).flags?.["profileGate.screenIds"]).toEqual(["personality", "home"]);
  });
});

describe("the screen route", () => {
  let server: FastifyInstance;
  beforeAll(async () => { server = await buildApp(); await server.ready(); });
  afterAll(async () => { await server.close(); });
  const auth = { authorization: "Bearer test-static-token-0123456789" };
  const caps = (components: string[], formFactor = "phone") => ({ platform: "ios", appVersion: "1.0.0", components, device: { formFactor, width: 390, height: 844 } });
  const post = (url: string, payload: object) => server.inject({ method: "POST", url, headers: auth, payload });

  // The update card was only ever drawn on the old desk pages, so a window on the Bots app never offered its update.
  it("an older desktop on the Bots app is offered its update at the top of Home; a current one and a Store install are not", async () => {
    const fs = await import("node:fs"), os = await import("node:os"), path = await import("node:path");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dl-"));
    fs.writeFileSync(path.join(dir, "Tailzu-Setup.exe.version"), "0.4.9");
    fs.writeFileSync(path.join(dir, "Tailzu-Setup.exe.sha512"), "a".repeat(128));
    const was = process.env.DOWNLOADS_DIR;
    process.env.DOWNLOADS_DIR = dir;
    try {
      const desk = (v: string, extra: string[] = []) => post("/v1/app/screen", { screenId: "bots.home",
        capabilities: { platform: "web", appVersion: v, components: ["BotsKit", "DeskShell", "DeskSelfUpdate", ...extra], device: { formFactor: "desktop", os: "win32", width: 1280, height: 800 } } });
      const old = await desk("0.4.7");
      expect(old.statusCode).toBe(200);
      expect(old.body).toContain("X0 Bot 0.4.9 is ready.");
      expect(old.body).toContain('"kind":"installUpdate"');
      expect((await desk("0.4.9")).body).not.toContain("is ready.");
      expect((await desk("0.4.7", ["DeskStore"])).body).not.toContain("is ready.");
    } finally {
      if (was === undefined) delete process.env.DOWNLOADS_DIR; else process.env.DOWNLOADS_DIR = was;
    }
  });

  // A Store install whose Store will not put the update in by itself (automatic updates off, a metered network).
  it("a Store install is offered only the update the Store has waiting, put in through the Store, never the site's installer", async () => {
    const store = (v: string, ready: string | undefined, extra: string[] = ["DeskStoreUpdate"]) => post("/v1/app/screen", { screenId: "bots.home",
      capabilities: { platform: "web", appVersion: v, ...(ready ? { storeUpdate: ready } : {}), components: ["BotsKit", "DeskShell", "DeskSelfUpdate", "DeskStore", ...extra], device: { formFactor: "desktop", os: "win32", width: 1280, height: 800 } } });
    const r = await store("0.4.1347", "0.4.1350");
    expect(r.statusCode).toBe(200);
    expect(r.body).toContain("X0 Bot 0.4.1350 is ready.");
    expect(r.body).toContain('"kind":"installUpdate"');
    expect(r.body).toContain('"store":true');
    expect(r.body).toContain("ms-windows-store://pdp/?ProductId=9N3GX0XHQ7MX");
    expect(r.body).not.toContain("/downloads/");
    // Nothing waiting, nothing newer, a window that cannot ask the Store, or a copy that is not the Store's: no card.
    expect((await store("0.4.1347", undefined)).body).not.toContain("is ready.");
    expect((await store("0.4.1350", "0.4.1350")).body).not.toContain("is ready.");
    expect((await store("0.4.1347", "0.4.1350", [])).body).not.toContain("is ready.");
    expect((await store("0.4.1347", "not a version")).body).not.toContain("is ready.");
  });

  it("a build that draws the kit is booted into the Bots app", async () => {
    const r = await post("/v1/app/bootstrap", { capabilities: caps(["BotsKit"]) });
    expect(r.statusCode).toBe(200);
    expect(r.json().navigation.tabs.map((t: { id: string }) => t.id)).toEqual(["talk", "activity"]);
    const old = await post("/v1/app/bootstrap", { capabilities: caps([]) });
    expect(old.json().navigation.tabs.map((t: { id: string }) => t.id)).toEqual(["stats", "personality"]);
  });
  it("a desktop's screens are a window's, not a page's: nothing on them is swept and highlighted by a drag", async () => {
    const desk = ["BotsKit", "DeskShell", "OnboardStage", "BlipSpot", "Keys", "DeskNotes"];
    for (const screenId of ["onboard", "bots.home", "desk_settings", "desk_today", "desk_train", "desk_voices", "paywall"]) {
      const r = await post("/v1/app/screen", { screenId, capabilities: caps(desk, "desktop") });
      expect(r.statusCode, screenId).toBe(200);
      const j = r.json() as { root?: { style?: Record<string, unknown> }; blocks?: unknown };
      expect(j.root, `${screenId} is drawn from a root`).toBeTruthy();
      expect(j.root!.style?.userSelect, screenId).toBe("none");
    }
    // A phone's screens are as they were.
    const phone = (await post("/v1/app/screen", { screenId: "bots.home", capabilities: caps(["BotsKit"]) })).json() as { root?: { style?: Record<string, unknown> } };
    expect(phone.root?.style?.userSelect).toBeUndefined();
  });

  it("bots.home for the phone and the window; \"home\" is the new Home; an older build gets no bots screen", async () => {
    const phone = await post("/v1/app/screen", { screenId: "bots.home", capabilities: caps(["BotsKit"]) });
    expect(phone.statusCode).toBe(200);
    expect(phone.json()).toMatchObject({ screenId: "bots.home", look: "bots", hideChrome: true });
    expect(phone.body).toContain('"type":"SafeArea"');
    // The old Bots home is gone (experience/bots/index.ts RETIRED_SCREENS): asked for, it is drawn as Talk under the id asked.
    expect(phone.body).toContain('"accessibilityLabel":"Xobe"');
    expect(phone.body).not.toContain("Switch to another bot");
    const ledger = await post("/v1/app/screen", { screenId: "bots.activity", capabilities: caps(["BotsKit"]) });
    expect(ledger.json().screenId).toBe("bots.activity");
    expect(ledger.json().title).toBe((await post("/v1/app/screen", { screenId: "bots.activities", capabilities: caps(["BotsKit"]) })).json().title);
    const desk = await post("/v1/app/screen", { screenId: "bots.home", capabilities: caps(["BotsKit", "DeskShell"], "desktop") });
    // A person who has done nothing yet lands on the empty home (EmptyHome); anyone else on "What should we do?". Someone who has not
    // agreed to AI processing is asked that first (firstRun/aiConsentCard.ts), and the welcome waits.
    expect(desk.body).toMatch(/What should we do\?|I'm X0|Your data, your choice/);
    expect(desk.body).toContain('"screenId":"bots.today"');
    const home = await post("/v1/app/screen", { screenId: "home", capabilities: caps(["BotsKit"]) });
    expect(home.json().screenId).toBe("bots.home");
    const old = await post("/v1/app/screen", { screenId: "bots.home", capabilities: caps([]) });
    expect(old.statusCode).toBe(404);
    const oldHome = await post("/v1/app/screen", { screenId: "home", capabilities: caps([]) });
    expect(oldHome.json().screenId).toBe("home");
  });
  it("a build that draws only the Bots app never gets an old screen: an old id opens Home, the keyboard's screens stay", async () => {
    const only = caps(["BotsKit", "BotsOnly"]);
    for (const id of ["stats", "settings", "personality", "onboarding_keyboard", "paywall"]) {
      const r = await post("/v1/app/screen", { screenId: id, capabilities: only });
      expect(r.json().screenId, id).toBe("bots.home");
    }
    const flow = await post("/v1/app/screen", { screenId: "flow_arm", capabilities: only });
    expect(flow.json().screenId).toBe("flow_arm");
    const boot = await post("/v1/app/bootstrap", { capabilities: only });
    expect(boot.json().navigation.tabs.map((t: { id: string }) => t.id)).toEqual(["talk", "activity"]);
  });
});

describe("format 2 through the real bootstrap route (BOTS_SCENES)", () => {
  let server: FastifyInstance;
  beforeAll(async () => { server = await buildApp(); await server.ready(); });
  afterAll(async () => { await server.close(); });
  const scenes = (on: string | null) => {
    if (on === null) delete process.env.BOTS_SCENES; else process.env.BOTS_SCENES = on;
    resetConfigForTests();
  };
  afterEach(() => scenes(null));
  const looksOf = async (components: string[]) => {
    const r = await server.inject({
      method: "POST", url: "/v1/app/bootstrap", headers: { authorization: "Bearer test-static-token-0123456789" },
      payload: { capabilities: { platform: "ios", appVersion: "1.0.0", components, device: { formFactor: "phone", width: 390, height: 844 } } },
    });
    expect(r.statusCode).toBe(200);
    return r.json().flags["bots.looks"] as { v: number; f?: number; url: string; off?: string[] };
  };

  it("off: a BotMoments2 build gets the same flag as a format-1 build, with no f", async () => {
    scenes(null);
    const f1 = await looksOf(["BotsKit", "BotMoments"]);
    const f2 = await looksOf(["BotsKit", "BotMoments", "BotMoments2"]);
    expect(f2).toEqual(f1);
    expect(f2.f).toBeUndefined();
  });

  it("on: a BotMoments2 build gets f 2 and its URL; a format-1 build still gets today's flag", async () => {
    scenes("true");
    const f2 = await looksOf(["BotsKit", "BotMoments", "BotMoments2"]);
    expect(f2.f).toBe(2);
    expect(f2.url).toContain("&f=2");
    expect(Array.isArray(f2.off)).toBe(true);
    expect((await looksOf(["BotsKit", "BotMoments"])).f).toBeUndefined();
  });
});
