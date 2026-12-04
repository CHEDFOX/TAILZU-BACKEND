import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

// The QR on the computer's sign-in and a space's invite are links on DEVICE_LINK_ORIGIN. app.tailzu.space has no DNS
// record, so holding them there sent every scan to an address that opens nothing.
describe("domain hold", () => {
  it("never puts the phone's links on app.tailzu.space", () => {
    const src = readFileSync(new URL("../src/domainHold.ts", import.meta.url), "utf8");
    expect(src).not.toMatch(/DEVICE_LINK_ORIGIN:\s*"/);
    expect(src).not.toContain('"https://app.tailzu.space"');
  });

  it("a production server not yet moved still gets app.x0bot.com links", async () => {
    const keep = { ...process.env };
    try {
      process.env.NODE_ENV = "production";
      process.env.PUBLIC_ORIGIN = "";
      delete process.env.DEVICE_LINK_ORIGIN;
      await import("../src/domainHold.js?hold-check" as string);
      expect(process.env.DEVICE_LINK_ORIGIN).toBeUndefined();
      expect(process.env.PUBLIC_ORIGIN || "").not.toContain("x0bot");
      const { linkUrl } = await import("../src/routes/account/deviceLink.js?hold-check" as string);
      expect(linkUrl("t".repeat(43))).toMatch(/^https:\/\/app\.x0bot\.com\/s\/bots\.link\?l=/);
    } finally {
      process.env = keep;
    }
  });
});
