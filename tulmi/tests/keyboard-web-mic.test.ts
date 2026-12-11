/**
 * THE IPHONE KEYBOARD'S IN-KEYBOARD MIC (experience/keyboard/micRoute.ts, docs/keyboard-web-mic.md):
 *
 *   - off by default: every keyboard is told route "app" and no page
 *   - on for iOS from build K46, when the account is on the list (or the list is empty)
 *   - not for older builds, builds that do not say which they are, Android, or accounts off the list
 *   - the page itself is served as HTML with a strict CSP and implements window.x0mic
 */
import { afterAll, beforeAll, afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";

process.env.OPENROUTER_API_KEY = "test-openrouter-key";
process.env.OPENAI_API_KEY = "test-openai-key";
process.env.GROQ_API_KEY = "test-groq-key";
process.env.STT_PROVIDER = "openai";
process.env.DEV_SKIP_AUTH = "true";
process.env.MEDIA_DIR = "/tmp/tailzu-test-media";
process.env.NODE_ENV = "test";
process.env.PUBLIC_ORIGIN = "https://api.x0bot.com";

import { resetConfigForTests } from "../src/config.js";
import { buildApp } from "../src/server.js";
import { buildKeyboardConfig } from "../src/experience/keyboard/config.js";

const flags = (c: ReturnType<typeof buildKeyboardConfig>) => c.flags as Record<string, unknown>;
const set = (env: Record<string, string | undefined>) => {
  for (const [k, v] of Object.entries(env)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  resetConfigForTests();
};
const PAGE = "https://api.x0bot.com/v1/keyboard/mic-page";

afterEach(() => set({ KEYBOARD_WEB_MIC: undefined, KEYBOARD_WEB_MIC_USERS: undefined, PUBLIC_ORIGIN: "https://api.x0bot.com" }));

describe("which route the mic key takes", () => {
  it("is the app route for everyone while the switch is off (the default)", () => {
    set({});
    for (const platform of ["ios", "android"] as const) {
      const f = flags(buildKeyboardConfig(undefined, "u1", { platform, kbBuild: 99 }));
      expect(f["kb.mic.route"]).toBe("app");
      expect("kb.mic.pageUrl" in f).toBe(false);
    }
  });

  it("is the page route on iOS from K46 when the switch is on and the list is empty", () => {
    set({ KEYBOARD_WEB_MIC: "true" });
    const f = flags(buildKeyboardConfig(undefined, "u1", { platform: "ios", kbBuild: 46 }));
    expect(f["kb.mic.route"]).toBe("page");
    expect(f["kb.mic.pageUrl"]).toBe(PAGE);
    expect(flags(buildKeyboardConfig(undefined, undefined, { platform: "ios", kbBuild: 60 }))["kb.mic.route"]).toBe("page");
  });

  it("stays the app route for an older build, one that does not say, and Android", () => {
    set({ KEYBOARD_WEB_MIC: "true" });
    for (const opts of [{ platform: "ios", kbBuild: 45 }, { platform: "ios" }, { platform: "android", kbBuild: 99 }] as const) {
      const f = flags(buildKeyboardConfig(undefined, "u1", opts));
      expect(f["kb.mic.route"]).toBe("app");
      expect("kb.mic.pageUrl" in f).toBe(false);
    }
  });

  it("goes only to the accounts on the list once the list has a name", () => {
    set({ KEYBOARD_WEB_MIC: "true", KEYBOARD_WEB_MIC_USERS: "u1, u2" });
    const on = (id?: string) => flags(buildKeyboardConfig(undefined, id, { platform: "ios", kbBuild: 46 }))["kb.mic.route"];
    expect(on("u2")).toBe("page");
    expect(on("u3")).toBe("app");
    expect(on(undefined)).toBe("app");
  });

  it("stays the app route when our public origin is not the one host the keyboard will load a page from", () => {
    set({ KEYBOARD_WEB_MIC: "true", PUBLIC_ORIGIN: "https://api.tailzu.space" });
    const f = flags(buildKeyboardConfig(undefined, "u1", { platform: "ios", kbBuild: 46 }));
    expect(f["kb.mic.route"]).toBe("app");
    expect("kb.mic.pageUrl" in f).toBe(false);
  });
});

describe("over HTTP", () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  it("serves the mic page as HTML, not cached, under a strict CSP, with the recorder in it", async () => {
    const res = await app.inject({ method: "GET", url: "/v1/keyboard/mic-page" });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toBe("text/html; charset=utf-8");
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.headers["content-security-policy"]).toBe("default-src 'none'; script-src 'unsafe-inline'; media-src 'self' blob:");
    expect(res.body).toContain("window.x0mic");
    expect(res.body).toContain("messageHandlers.mic");
  });

  it("hands an iPhone keyboard build K46 the page route when it is switched on", async () => {
    set({ KEYBOARD_WEB_MIC: "true" });
    const res = await app.inject({
      method: "GET", url: "/v1/keyboard/config",
      headers: { "x-tulmi-keyboard-build": "K46", "user-agent": "TailzuKeyboard/1 CFNetwork/1494 Darwin/23" },
    });
    const f = JSON.parse(res.body).flags;
    expect(f["kb.mic.route"]).toBe("page");
    expect(f["kb.mic.pageUrl"]).toBe(PAGE);
    const old = await app.inject({ method: "GET", url: "/v1/keyboard/config", headers: { "x-tulmi-keyboard-build": "K45" } });
    expect(JSON.parse(old.body).flags["kb.mic.route"]).toBe("app");
  });
});
