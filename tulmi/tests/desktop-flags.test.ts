import { describe, expect, it } from "vitest";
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
  it("leaves a flag the bootstrap sets itself alone", () => {
    const boot = withAppKnobs({ labels: {}, flags: { "desktop.dictation.peek": false } } as never) as { flags: Record<string, unknown> };
    expect(boot.flags["desktop.dictation.peek"]).toBe(false);
  });
  it("holds only knobs the app reads", () => {
    for (const k of Object.keys(DESKTOP_FLAGS)) expect(k.startsWith("desktop.")).toBe(true);
  });
});
