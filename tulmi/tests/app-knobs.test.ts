/**
 * Every knob the app reads goes out in the bootstrap with a value, and the
 * catalog's own labels and flags still win over the knob defaults.
 */
import { describe, expect, it } from "vitest";

process.env.OPENROUTER_API_KEY = "test-openrouter-key";
process.env.OPENAI_API_KEY = "test-openai-key";
process.env.STT_PROVIDER = "openai";
process.env.DEV_SKIP_AUTH = "true";
process.env.NODE_ENV = "test";
import { buildBootstrap } from "../src/experience/bootstrap/bootstrap.js";
import { CATALOG_CONDITIONAL, withAppKnobs } from "../src/experience/appKnobs.js";
import { APP_KNOB_FLAGS, APP_KNOB_LABELS } from "../src/experience/appKnobsData.js";

describe("app knobs", () => {
  it("the bootstrap carries every knob label and flag", () => {
    const b = buildBootstrap({});
    for (const k of Object.keys(APP_KNOB_LABELS)) expect(b.labels?.[k], k).toBeTypeOf("string");
    for (const k of Object.keys(APP_KNOB_FLAGS)) if (!CATALOG_CONDITIONAL.has(k)) expect(b.flags?.[k], k).toBeDefined();
    expect(Object.keys(APP_KNOB_LABELS).length).toBeGreaterThan(0);
  });
  it("catalog values win over knob defaults", () => {
    const [k] = Object.keys(APP_KNOB_LABELS);
    const out = withAppKnobs({ labels: { [k!]: "from catalog" }, flags: {} });
    expect(out.labels?.[k!]).toBe("from catalog");
  });
  it("the bootstrap carries the tuned smooth values, and a flag it already sets still wins", () => {
    const b = buildBootstrap({});
    expect(b.flags?.["device.signalsPollMs"]).toBe(10000);
    expect(b.flags?.["app.warmDelayMs"]).toBe(4000);
    const own = withAppKnobs({ labels: {}, flags: { "device.signalsPollMs": 2500 } });
    expect(own.flags?.["device.signalsPollMs"]).toBe(2500);
    expect(own.flags?.["app.warmDelayMs"]).toBe(4000);
  });
  it("Meta on iPhone cannot be turned on from here: the knob is gone, and the bootstrap never sends it", () => {
    // The iPhone build holds no Meta SDK and no tracking prompt from 8.9.1, so a server switch for it would be a dormant
    // feature (App Review 2.5.19). Android keeps its own "ads.meta.enabled".
    expect(APP_KNOB_FLAGS).not.toHaveProperty("ads.meta.ios.enabled");
    expect(APP_KNOB_FLAGS["ads.meta.enabled"]).toBe(true);
    for (const botsApp of [true, false]) {
      expect(buildBootstrap({ onboarded: true, botsApp }).flags?.["ads.meta.ios.enabled"], `botsApp ${botsApp}`).toBeUndefined();
    }
  });
});

import { buildKeyboardConfig } from "../src/experience/keyboard/config.js";
import { KEYBOARD_KNOBS } from "../src/experience/keyboardKnobsData.js";

describe("keyboard knobs", () => {
  for (const platform of ["ios", "android"] as const) {
    it(`${platform}: every flag and label the keyboard reads is sent`, () => {
      const cfg = buildKeyboardConfig(undefined, undefined, { platform }) as unknown as {
        flags: Record<string, unknown>; labels: Record<string, string>;
      };
      const k = KEYBOARD_KNOBS[platform];
      const missingFlags = Object.keys(k.flags).filter((f) => !(f in cfg.flags));
      const missingLabels = Object.keys(k.labels).filter((l) => !(l in cfg.labels));
      expect(missingFlags).toEqual([]);
      expect(missingLabels).toEqual([]);
    });
  }
  it("the catalog's own values still win", () => {
    const cfg = buildKeyboardConfig(undefined, undefined, { platform: "ios" }) as unknown as { labels: Record<string, string> };
    expect(cfg.labels.full_access_required).toBe("Allow Full Access to speak with X0. Tap to set it up.");
  });
  it("the status line is drawn once, by the tree's band: the native overlay is clear on both keyboards", () => {
    for (const platform of ["ios", "android"]) {
      const { flags } = buildKeyboardConfig(undefined, undefined, { platform }) as unknown as { flags: Record<string, unknown> };
      expect([flags["kb.status.overlay.bg"], flags["kb.status.overlay.fg"]], platform).toEqual(["#00000000", "#00000000"]);
    }
  });
});
