/**
 * A SITE'S OWN LOGO (sites/icon.ts, the route in routes/bots/botsSites.ts; docs/sites.md "Logos").
 *
 * What is worth holding: a link is only ever handed out for a picture already held and checked by its bytes (so no
 * screen draws a broken image), the logo comes from the site itself and only for a public name, an .ico becomes a PNG
 * a phone can draw, and the route answers only a link this server signed, from what it holds, fetching nothing.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Fastify from "fastify";
import { inflateSync } from "node:zlib";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
});

vi.mock("../src/auth/supabase.js", async (orig) => {
  const real = await orig<typeof import("../src/auth/supabase.js")>();
  return { ...real, resolveUser: async (h: string | undefined) => { const id = h?.replace(/^Bearer\s+/i, "").trim(); return id ? { id } : null; } };
});

const I = await import("../src/sites/icon.js");
const { resetConfigForTests } = await import("../src/config.js");
const { registerSitesRoutes } = await import("../src/routes/bots/botsSites.js");
const { Sites } = await import("../src/sites/service.js");
const { SiteStore } = await import("../src/sites/store.js");

const U = "aaaaaaaa-0000-4000-8000-000000000001";
const KEY = Buffer.alloc(32, 9).toString("base64");
const RL = { rateLimit: { max: 1000, timeWindow: 60_000 } };

/** A square of one colour, `n` pixels, as a PNG. */
const png = (n: number): Buffer => I.encodePng(n, n, Buffer.alloc(n * n * 4, 0x80));

/** An .ico holding these images (each a PNG or a bitmap), as a site's favicon.ico is laid out. */
function ico(images: Array<{ w: number; data: Buffer }>): Buffer {
  const head = Buffer.alloc(6 + images.length * 16);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(images.length, 4);
  let off = head.length;
  images.forEach((im, i) => {
    const e = 6 + i * 16;
    head[e] = im.w >= 256 ? 0 : im.w; head[e + 1] = head[e]!;
    head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(im.data.length, e + 8); head.writeUInt32LE(off, e + 12);
    off += im.data.length;
  });
  return Buffer.concat([head, ...images.map((im) => im.data)]);
}

/** A 32-bit bitmap as an .ico carries one: a header, the rows bottom up in BGRA, then a mask. */
function bmp32(w: number, bgra: [number, number, number, number]): Buffer {
  const h = Buffer.alloc(40);
  h.writeUInt32LE(40, 0); h.writeInt32LE(w, 4); h.writeInt32LE(w * 2, 8); h.writeUInt16LE(1, 12); h.writeUInt16LE(32, 14);
  const px = Buffer.alloc(w * w * 4);
  for (let i = 0; i < w * w; i++) px.set(bgra, i * 4);
  return Buffer.concat([h, px, Buffer.alloc(Math.ceil(w / 32) * 4 * w)]);
}

/** A PNG's pixels, back from its IDAT (one chunk, filter 0 rows, as encodePng writes). */
function firstPixel(p: Buffer): number[] {
  const len = p.readUInt32BE(33);
  const raw = inflateSync(p.subarray(41, 41 + len));
  return [...raw.subarray(1, 5)];
}

beforeEach(() => {
  vi.stubEnv("CLOUD_BROWSER", "true");
  vi.stubEnv("CONNECTOR_TOKEN_KEY", KEY);
  resetConfigForTests();
  I.resetSiteIconsForTests();
});
afterEach(() => {
  I.setSiteIconFetchForTests(null);
  vi.unstubAllEnvs();
  resetConfigForTests();
});

describe("what counts as a picture", () => {
  it("knows a picture by its bytes, and never an SVG, a page or a speck", () => {
    expect(I.asPicture(png(32))?.type).toBe("image/png");
    expect(I.asPicture(png(8))).toBeNull();
    expect(I.asPicture(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40)]))?.type).toBe("image/jpeg");
    expect(I.asPicture(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"></svg>'))).toBeNull();
    expect(I.asPicture(Buffer.from("<!doctype html><html><head><title>Not found</title></head></html>"))).toBeNull();
  });

  it("an .ico becomes a PNG a phone can draw: its largest image, a PNG inside taken as it is", () => {
    const inside = png(48);
    const out = I.asPicture(ico([{ w: 16, data: png(16) }, { w: 48, data: inside }]));
    expect(out?.type).toBe("image/png");
    expect(out?.bytes.equals(inside)).toBe(true);
  });

  it("an old .ico's 32-bit bitmap is drawn into a PNG, colour and see-through kept", () => {
    const out = I.asPicture(ico([{ w: 32, data: bmp32(32, [0x10, 0x20, 0xf0, 0xff]) }]));
    expect(out?.type).toBe("image/png");
    expect(out!.bytes.readUInt32BE(16)).toBe(32);
    // BGRA in the bitmap is RGBA in the PNG.
    expect(firstPixel(out!.bytes)).toEqual([0xf0, 0x20, 0x10, 0xff]);
  });
});

describe("which icon a page names", () => {
  it("an apple-touch-icon first, then icons by size, never an SVG or a mask", () => {
    const html = `<head>
      <link rel="icon" href="/favicon.ico">
      <link rel="icon" type="image/png" sizes="32x32" href="/i/32.png">
      <link rel="icon" type="image/svg+xml" href="/i/logo.svg">
      <link rel="mask-icon" href="/i/mask.svg" color="#000">
      <link rel="apple-touch-icon" sizes="180x180" href="https://cdn.example.net/apple.png?v=2&amp;x=1">
      <link rel="stylesheet" href="/a.css">
    </head>`;
    expect(I.iconLinks(html, "https://www.myntra.com/")).toEqual([
      "https://cdn.example.net/apple.png?v=2&x=1",
      "https://www.myntra.com/i/32.png",
      "https://www.myntra.com/favicon.ico",
    ]);
  });
});

describe("looking for a site's logo", () => {
  /** A site: its page names an apple-touch-icon; a record of every address asked. */
  function site(o: { page?: string; files?: Record<string, Buffer> } = {}) {
    const asked: string[] = [];
    I.setSiteIconFetchForTests(async (url: string) => {
      asked.push(url);
      if (url === "https://myntra.com/") {
        const r = new Response(o.page ?? '<html><head><link rel="apple-touch-icon" href="/apple.png"></head><body>', { status: 200, headers: { "content-type": "text/html" } });
        Object.defineProperty(r, "url", { value: "https://www.myntra.com/" });
        return r;
      }
      const f = (o.files ?? { "https://www.myntra.com/apple.png": png(180) })[url];
      return f ? new Response(new Uint8Array(f), { status: 200 }) : new Response("no", { status: 404 });
    });
    return asked;
  }

  it("asks the site itself, keeps the picture, and hands out a signed link only then", async () => {
    const asked = site();
    expect(I.siteIconUrl("myntra.com")).toBeUndefined();
    await I.warmSiteIcons(["www.myntra.com"], { waitMs: 2_000 });
    expect(asked).toEqual(["https://myntra.com/", "https://www.myntra.com/apple.png"]);
    const url = I.siteIconUrl("myntra.com")!;
    expect(url).toMatch(/^https:\/\/api\.x0bot\.com\/v1\/site-icon\/myntra\.com\.png\?v=[\w-]{8}&sig=[\w-]{22}$/);
    const sig = new URL(url).searchParams.get("sig")!;
    expect(I.readSiteIcon("myntra.com", sig)?.type).toBe("image/png");
    // Only the link this server signed, for that one site.
    expect(I.readSiteIcon("myntra.com", "x".repeat(22))).toBeNull();
    expect(I.readSiteIcon("zeptonow.com", sig)).toBeNull();
    // The node is an Image of the link, sized as asked.
    expect(JSON.stringify(I.siteIconNode("myntra.com", 24))).toContain(`"source":{"url":"${url}"}`);
  });

  it("falls back to the favicon every browser tries, and an .ico there is a PNG here", async () => {
    site({ page: "<html><head><title>Myntra</title></head>", files: { "https://www.myntra.com/favicon.ico": ico([{ w: 32, data: bmp32(32, [0, 0, 0, 0xff]) }]) } });
    await I.warmSiteIcons(["myntra.com"], { waitMs: 2_000 });
    const sig = new URL(I.siteIconUrl("myntra.com")!).searchParams.get("sig")!;
    expect(I.readSiteIcon("myntra.com", sig)?.bytes.subarray(1, 4).toString()).toBe("PNG");
  });

  it("nothing found is no link (the screen draws its mark), and it is not asked again for a while", async () => {
    const asked = site({ page: "<html><head></head>", files: {} });
    await I.warmSiteIcons(["myntra.com"], { waitMs: 2_000 });
    expect(I.siteIconUrl("myntra.com")).toBeUndefined();
    const n = asked.length;
    await I.warmSiteIcons(["myntra.com"], { waitMs: 2_000 });
    expect(asked).toHaveLength(n);
  });

  it("never a name that is not a public site, and nothing at all with no guard in this process", async () => {
    const asked = site();
    await I.warmSiteIcons(["localhost", "10.0.0.1", "printer.lan", "db.internal"], { waitMs: 500 });
    expect(asked).toEqual([]);
    I.setSiteIconFetchForTests(null);
    await I.warmSiteIcons(["myntra.com"], { waitMs: 500 });
    expect(I.siteIconUrl("myntra.com")).toBeUndefined();
  });
});

describe("the route (GET /v1/site-icon/<site>.png)", () => {
  async function server() {
    const app = Fastify();
    registerSitesRoutes(app, RL as never, { sites: new Sites({ store: new SiteStore(null) }) });
    await app.ready();
    return app;
  }

  it("serves a held logo for its signed link, with no sign-in, and nothing for any other", async () => {
    I.setSiteIconFetchForTests(async (url: string) => (url.endsWith("/apple-touch-icon.png") ? new Response(new Uint8Array(png(64))) : new Response("no", { status: 404 })));
    await I.warmSiteIcons(["myntra.com"], { waitMs: 2_000 });
    const link = new URL(I.siteIconUrl("myntra.com")!);
    const app = await server();
    const ok = await app.inject({ method: "GET", url: link.pathname + link.search });
    expect(ok.statusCode).toBe(200);
    expect(ok.headers["content-type"]).toBe("image/png");
    expect(ok.headers["cache-control"]).toContain("immutable");
    expect(ok.rawPayload.subarray(1, 4).toString()).toBe("PNG");
    expect((await app.inject({ method: "GET", url: `${link.pathname}?sig=${"a".repeat(22)}` })).statusCode).toBe(404);
    expect((await app.inject({ method: "GET", url: `/v1/site-icon/zeptonow.com.png${link.search}` })).statusCode).toBe(404);
    vi.stubEnv("CLOUD_BROWSER", "false");
    resetConfigForTests();
    expect((await app.inject({ method: "GET", url: link.pathname + link.search })).statusCode).toBe(404);
    await app.close();
  });

  it("the search carries a held logo as each row's icon", async () => {
    I.setSiteIconFetchForTests(async (url: string) => (url.endsWith("/apple-touch-icon.png") ? new Response(new Uint8Array(png(64))) : new Response("no", { status: 404 })));
    const app = await server();
    const get = async (q: string, web = false) => (await app.inject({
      method: "GET", url: `/v1/botsapp/bots/sites/search?q=${encodeURIComponent(q)}${web ? "&web=1" : ""}`, headers: { authorization: `Bearer ${U}` },
    })).json() as { results: Array<{ host: string; icon?: { url: string } }> };
    // As it is typed, a half-typed address is never fetched; on Find, its logo is looked for and carried.
    expect((await get("myntra.com")).results[0]!.icon).toBeUndefined();
    const found = await get("myntra.com", true);
    expect(found.results[0]!.icon?.url).toContain("/v1/site-icon/myntra.com.png?");
    await app.close();
  });
});

describe("the well-known sites' logos, in this image (sites/logos.ts)", () => {
  it("every one named is a file appIconData.ts lists, and a site under it is it while a look-alike is not", async () => {
    const { BUNDLED_LOGO_IDS, bundledLogo } = await import("../src/sites/logos.js");
    const { APP_ICON_IDS } = await import("../src/experience/appIcons.js");
    for (const id of BUNDLED_LOGO_IDS) expect(APP_ICON_IDS, id).toContain(id);
    expect(bundledLogo("swiggy.com")).toBe("swiggy");
    expect(bundledLogo("www.swiggy.com")).toBe("swiggy");
    expect(bundledLogo("in.bookmyshow.com")).toBe("bookmyshow");
    expect(bundledLogo("swiggy.com.evil.net")).toBeUndefined();
    expect(bundledLogo("notswiggy.com")).toBeUndefined();
    expect(bundledLogo("myntra.com")).toBeUndefined();
  });

  it("a well-known site's logo is the file here, drawn at once, and the site is never asked for one", async () => {
    const asked: string[] = [];
    I.setSiteIconFetchForTests(async (url: string) => { asked.push(url); return new Response("no", { status: 404 }); });
    await I.warmSiteIcons(["swiggy.com", "zomato.com"], { waitMs: 500 });
    expect(asked).toEqual([]);
    expect(I.siteIconUrl("swiggy.com")).toMatch(/\/icons\/swiggy\.png\?v=\d+$/);
    expect(JSON.stringify(I.siteIconNode("www.zomato.com", 24))).toContain("/icons/zomato.png");
  });
});
