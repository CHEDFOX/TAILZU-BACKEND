/**
 * EVERY SITE IN THE DIRECTORY WEARS ITS OWN LOGO (src/sites/siteLogoData.ts, icons/sites/, scripts/make-site-logos.ts;
 * docs/sites.md "Logos"): a Simple Icons tile (sites/logos.ts) or its own logo's tile in this image, never a drawn letter
 * and never a wait on the site. No network: the tiles are files.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

process.env.NODE_ENV = "test";
process.env.DEV_SKIP_AUTH = "true";
process.env.OPENROUTER_API_KEY = "k";
process.env.GROQ_API_KEY = "k";
process.env.CLOUD_BROWSER = "true";

const { SITE_CATALOG } = await import("../src/sites/catalog.js");
const { SITE_LOGO_BUILD } = await import("../src/sites/siteLogoData.js");
const { bundledLogo } = await import("../src/sites/logos.js");
const I = await import("../src/sites/icon.js");

const DIR = path.join(process.cwd(), "icons", "sites");

describe("the directory's logos", () => {
  it("every entry has one in this image: a Simple Icons tile, or its own", () => {
    const without = SITE_CATALOG.filter((e) => !bundledLogo(e.host) && !SITE_LOGO_BUILD.files[e.host]).map((e) => e.host);
    expect(without).toEqual([]);
  });

  it("every row and every suggestion draws it from /icons/, at once", () => {
    for (const e of SITE_CATALOG) {
      const url = I.siteIconUrl(e.host)!;
      expect(url, e.id).toMatch(/^https:\/\/api\.x0bot\.com\/icons\//);
      expect(JSON.stringify(I.siteIconNode(e.host, 44)), e.id).toContain(url);
    }
    expect(I.siteIconUrl("www.lieferando.de")).toMatch(/\/icons\/sites\/lieferando\.de\.png\?v=[\w-]{8}$/);
  });

  it("only for the host itself: a name beside a site's is never given its logo", () => {
    expect(I.siteIconUrl("nykaa.com")).toContain("/icons/sites/nykaa.com.png");
    expect(I.siteIconUrl("pay.nykaa.com") ?? "").not.toContain("/icons/");
  });

  it("the files are exactly the ones listed, each a square PNG of the size and bytes it says, small", () => {
    const onDisk = fs.readdirSync(DIR).filter((f) => f.endsWith(".png")).map((f) => f.slice(0, -4)).sort();
    expect(onDisk).toEqual(Object.keys(SITE_LOGO_BUILD.files).sort());
    // No tile for a site the catalog no longer lists, and none twice (a Simple Icons tile wins).
    const hosts = new Set(SITE_CATALOG.map((e) => e.host));
    for (const h of onDisk) {
      expect(hosts.has(h), h).toBe(true);
      expect(bundledLogo(h), h).toBeUndefined();
      const b = fs.readFileSync(path.join(DIR, `${h}.png`));
      expect(b.subarray(0, 8).toString("hex"), h).toBe("89504e470d0a1a0a");
      expect([b.readUInt32BE(16), b.readUInt32BE(20)], h).toEqual([SITE_LOGO_BUILD.size, SITE_LOGO_BUILD.size]);
      expect(b.length, h).toBe(SITE_LOGO_BUILD.files[h]!.bytes);
      // An app icon drawn as a picture (Omantel's) is the heaviest: still well under this.
      expect(b.length, `${h} is ${b.length} bytes`).toBeLessThan(48 * 1024);
      expect(SITE_LOGO_BUILD.files[h]!.side, h).toBeGreaterThanOrEqual(32);
    }
    // All of them together stay a small part of the image.
    const total = Object.values(SITE_LOGO_BUILD.files).reduce((n, f) => n + f.bytes, 0);
    expect(total, `${(total / 1024 / 1024).toFixed(1)} MB`).toBeLessThan(12 * 1024 * 1024);
  });

  it("are credited: their owners' trademarks, used only to identify the sites", () => {
    const notice = fs.readFileSync(path.join(process.cwd(), "icons", "NOTICE"), "utf8");
    expect(notice).toMatch(/icons\/sites/);
    expect(notice).toMatch(/only to identify/);
  });
});
