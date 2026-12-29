import { describe, expect, it, vi } from "vitest";
vi.hoisted(() => { process.env.OPENROUTER_API_KEY ||= "k"; process.env.GROQ_API_KEY ||= "k"; process.env.DEV_SKIP_AUTH = "true"; process.env.NODE_ENV = "test"; });
import { buildBootstrap } from "../src/experience/bootstrap/bootstrap.js";
import { withAppKnobs } from "../src/experience/appKnobs.js";
import { DESKTOP_FLAGS } from "../src/experience/desktopFlags.js";

describe("desktop flags: Blip leaves the pill again", () => {
  it("goes out over the manifest's defaults", () => {
    const boot = withAppKnobs({ labels: {}, flags: {} } as never) as { flags: Record<string, unknown> };
    expect(boot.flags["desktop.dictation.peek"]).toBe(true);
    expect(boot.flags["desktop.guide.companion"]).toBe(true);
  });
  it("Ask: the conversation goes on after an answer; the card still only when asked for", () => {
    const boot = withAppKnobs({ labels: {}, flags: {} } as never) as { flags: Record<string, unknown> };
    expect(boot.flags["desktop.agent.thread"]).toBe(true);
    expect(boot.flags["desktop.agent.cardOnDemand"]).toBe(true);
  });
  it("on Windows what Ask draws is not cut to its ×; a Mac and Linux keep what they had", () => {
    const shape = (os?: string) => (withAppKnobs({ labels: {}, flags: {} } as never, os ? { os } : {}) as { flags: Record<string, unknown> }).flags["desktop.surfaces.shape"];
    // As the app's own process says it (process.platform), and as its window does.
    expect([shape("win32"), shape("windows")]).toEqual([false, false]);
    expect([shape("darwin"), shape("mac"), shape("linux"), shape()]).toEqual([true, true, true, true]);
    const boot = (os: string, formFactor?: string) => buildBootstrap({ os, ...(formFactor ? { formFactor } : {}) }).flags?.["desktop.surfaces.shape"];
    expect([boot("win32", "desktop"), boot("darwin", "desktop"), boot("win32")]).toEqual([false, true, true]);
  });
  it("leaves a flag the bootstrap sets itself alone", () => {
    const boot = withAppKnobs({ labels: {}, flags: { "desktop.dictation.peek": false } } as never) as { flags: Record<string, unknown> };
    expect(boot.flags["desktop.dictation.peek"]).toBe(false);
  });
  it("holds only knobs the app reads", () => {
    for (const k of Object.keys(DESKTOP_FLAGS)) expect(k.startsWith("desktop.")).toBe(true);
  });
});
