/**
 * A SITE'S OWN LOGO (sites/icon.ts, the route in routes/bots/botsSites.ts; docs/sites.md "Logos").
 *
 * What is worth holding: a link is only ever handed out for a picture already held and checked by its bytes (so no
 * screen draws a broken image), the logo comes from the site itself first and from the favicon service only for what the
 * site would not give (asked by the site's bare name alone), only for a public name, an .ico becomes a PNG a phone can
 * draw, and the route answers only a link this server signed, from what it holds, fetching nothing.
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

/** A drawn mark's tile colour: a pixel on its left edge, half way down, where no letter reaches (mark.ts draws 96 square). */
function drawnColor(p: Buffer): number[] {
  const len = p.readUInt32BE(33);
  const raw = inflateSync(p.subarray(41, 41 + len));
  const o = 48 * (1 + 96 * 4) + 1 + 8 * 4;
  return [...raw.subarray(o, o + 3)];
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
    expect(I.iconLinks(html, "https://www.fabindia.com/")).toEqual([
      "https://cdn.example.net/apple.png?v=2&x=1",
      "https://www.fabindia.com/i/32.png",
      "https://www.fabindia.com/favicon.ico",
    ]);
  });
});

describe("looking for a site's logo", () => {
  /** A site: its page names an apple-touch-icon; a record of every address asked. */
  function site(o: { page?: string; files?: Record<string, Buffer> } = {}) {
    const asked: string[] = [];
    I.setSiteIconFetchForTests(async (url: string) => {
      asked.push(url);
      if (url === "https://fabindia.com/") {
        const r = new Response(o.page ?? '<html><head><link rel="apple-touch-icon" href="/apple.png"></head><body>', { status: 200, headers: { "content-type": "text/html" } });
        Object.defineProperty(r, "url", { value: "https://www.fabindia.com/" });
        return r;
      }
      const f = (o.files ?? { "https://www.fabindia.com/apple.png": png(180) })[url];
      return f ? new Response(new Uint8Array(f), { status: 200 }) : new Response("no", { status: 404 });
    });
    return asked;
  }

  it("asks the site itself, keeps the picture, and hands out a signed link to it", async () => {
    const asked = site();
    // Before the look, its drawn mark (mark.ts): a link of its own, never the logo's.
    expect(I.siteIconUrl("fabindia.com")).toMatch(/\.png\?v=m[\w-]{7}&sig=/);
    await I.warmSiteIcons(["www.fabindia.com"], { waitMs: 2_000 });
    expect(asked).toEqual(["https://fabindia.com/", "https://www.fabindia.com/apple.png"]);
    const url = I.siteIconUrl("fabindia.com")!;
    expect(url).toMatch(/^https:\/\/api\.x0bot\.com\/v1\/site-icon\/fabindia\.com\.png\?v=[\w-]{8}&sig=[\w-]{22}$/);
    const sig = new URL(url).searchParams.get("sig")!;
    expect(I.readSiteIcon("fabindia.com", sig)?.type).toBe("image/png");
    // Only the link this server signed, for that one site.
    expect(I.readSiteIcon("fabindia.com", "x".repeat(22))).toBeNull();
    expect(I.readSiteIcon("zeptonow.com", sig)).toBeNull();
    // The node is an Image of the link, sized as asked.
    expect(JSON.stringify(I.siteIconNode("fabindia.com", 24))).toContain(`"source":{"url":"${url}"}`);
  });

  it("falls back to the favicon every browser tries, and an .ico there is a PNG here", async () => {
    site({ page: "<html><head><title>Myntra</title></head>", files: { "https://www.fabindia.com/favicon.ico": ico([{ w: 32, data: bmp32(32, [0, 0, 0, 0xff]) }]) } });
    await I.warmSiteIcons(["fabindia.com"], { waitMs: 2_000 });
    const sig = new URL(I.siteIconUrl("fabindia.com")!).searchParams.get("sig")!;
    expect(I.readSiteIcon("fabindia.com", sig)?.bytes.subarray(1, 4).toString()).toBe("PNG");
  });

  it("nothing found is its drawn mark, in the colour its page declares, and it is not asked again for a while", async () => {
    const asked = site({ page: '<html><head><meta name="theme-color" content="#ff3f6c"></head>', files: {} });
    const before = I.siteIconUrl("fabindia.com")!;
    await I.warmSiteIcons(["fabindia.com"], { waitMs: 2_000 });
    const url = I.siteIconUrl("fabindia.com")!;
    expect(url).toMatch(/\.png\?v=m[\w-]{7}&sig=/);
    // The colour the site declares makes a new mark, at a new link (an app's cache never keeps the old one).
    expect(url).not.toBe(before);
    const pic = I.readSiteIcon("fabindia.com", new URL(url).searchParams.get("sig")!)!;
    expect(pic.type).toBe("image/png");
    expect(drawnColor(pic.bytes)).toEqual([0xff, 0x3f, 0x6c]);
    const n = asked.length;
    await I.warmSiteIcons(["fabindia.com"], { waitMs: 2_000 });
    expect(asked).toHaveLength(n);
  });

  it("never a name that is not a public site, and nothing at all with no guard in this process", async () => {
    const asked = site();
    await I.warmSiteIcons(["localhost", "10.0.0.1", "printer.lan", "db.internal"], { waitMs: 500 });
    expect(asked).toEqual([]);
    I.setSiteIconFetchForTests(null);
    await I.warmSiteIcons(["fabindia.com"], { waitMs: 500 });
    // Nothing was asked of anybody: its mark is drawn here, from its name alone.
    expect(I.siteIconUrl("fabindia.com")).toMatch(/\.png\?v=m/);
    expect(I.siteIconUrl("localhost")).toBeUndefined();
    expect(I.siteIconUrl("10.0.0.1")).toBeUndefined();
  });
});

describe("a favicon service, for what the site would not give", () => {
  const SERVICE = "https://www.google.com/s2/favicons?domain=chumbak.com&sz=256";
  /** A site that refuses a server (as Meesho, Myntra and Zepto do), or serves `own`; the service answers `theirs`. */
  function refusing(o: { own?: Buffer; theirs?: Buffer | null; status?: number } = {}) {
    const asked: Array<{ url: string; headers: Record<string, string> }> = [];
    I.setSiteIconFetchForTests(async (url: string, init?: RequestInit) => {
      asked.push({ url, headers: { ...(init?.headers as Record<string, string>) } });
      if (url === SERVICE) return o.theirs ? new Response(new Uint8Array(o.theirs), { status: o.status ?? 200 }) : new Response(new Uint8Array(png(16)), { status: 404 });
      if (url === "https://chumbak.com/favicon.ico" && o.own) return new Response(new Uint8Array(o.own), { status: 200 });
      return new Response("Access Denied", { status: 403, headers: { "content-type": "text/html" } });
    });
    return asked;
  }
  const held = () => {
    const url = I.siteIconUrl("chumbak.com")!;
    return { url, pic: I.readSiteIcon("chumbak.com", new URL(url).searchParams.get("sig")!) };
  };

  it("a site that refuses us wears its real logo from the service, asked for by its bare name and nothing else", async () => {
    const asked = refusing({ theirs: png(128) });
    await I.warmSiteIcons(["www.chumbak.com"], { waitMs: 2_000 });
    // The site first, every way a browser would; the service last, once.
    expect(asked.map((a) => a.url)).toEqual(["https://chumbak.com/", "https://chumbak.com/apple-touch-icon.png", "https://chumbak.com/favicon.ico", SERVICE]);
    // No person, no account, no cookie: the honest bot name and what it accepts.
    const sent = asked.at(-1)!;
    expect(Object.keys(sent.headers).sort()).toEqual(["Accept", "Accept-Language", "User-Agent"]);
    expect(sent.url).not.toMatch(new RegExp(U));
    const { url, pic } = held();
    expect(url).toMatch(/\.png\?v=[\w-]{8}&sig=/);
    expect(pic?.bytes.equals(png(128))).toBe(true);
  });

  it("a site's speck of a tab icon gives way to the service's bigger logo; a sharp one of its own never asks", async () => {
    refusing({ own: png(32), theirs: png(180) });
    await I.warmSiteIcons(["chumbak.com"], { waitMs: 2_000 });
    expect(I.pictureSide(held().pic!.bytes)).toBe(180);

    I.resetSiteIconsForTests();
    const asked = refusing({ own: png(96), theirs: png(180) });
    await I.warmSiteIcons(["chumbak.com"], { waitMs: 2_000 });
    expect(asked.map((a) => a.url)).not.toContain(SERVICE);
    expect(I.pictureSide(held().pic!.bytes)).toBe(96);

    // The service's is never taken when it is no bigger than the site's own.
    I.resetSiteIconsForTests();
    refusing({ own: png(32), theirs: png(32) });
    await I.warmSiteIcons(["chumbak.com"], { waitMs: 2_000 });
    expect(held().pic!.bytes.equals(png(32))).toBe(true);
  });

  it("its grey globe for a site it does not know, or a speck, is never shown: the drawn mark is", async () => {
    refusing({ theirs: null });
    await I.warmSiteIcons(["chumbak.com"], { waitMs: 2_000 });
    expect(held().url).toMatch(/\.png\?v=m/);

    I.resetSiteIconsForTests();
    refusing({ theirs: png(16) });
    await I.warmSiteIcons(["chumbak.com"], { waitMs: 2_000 });
    expect(held().url).toMatch(/\.png\?v=m/);
  });

  it("SITE_ICON_SERVICE=off: never asked, the site's own or its mark", async () => {
    vi.stubEnv("SITE_ICON_SERVICE", "off");
    const asked = refusing({ theirs: png(128) });
    await I.warmSiteIcons(["chumbak.com"], { waitMs: 2_000 });
    expect(asked.map((a) => a.url)).not.toContain(SERVICE);
    expect(held().url).toMatch(/\.png\?v=m/);
  });

  it("knows a picture's size from its own header, whatever it is", () => {
    expect(I.pictureSide(png(48))).toBe(48);
    // JPEG: an APP0 segment, then the frame header (180 high, 200 wide).
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0xb4, 0x00, 0xc8, 0x03, ...Array(20).fill(0)]);
    expect(I.pictureSide(jpeg)).toBe(180);
    const gif = Buffer.concat([Buffer.from("GIF89a", "latin1"), Buffer.from([64, 0, 32, 0]), Buffer.alloc(20)]);
    expect(I.pictureSide(gif)).toBe(32);
    const webp = Buffer.concat([Buffer.from("RIFF", "latin1"), Buffer.alloc(4), Buffer.from("WEBPVP8X", "latin1"), Buffer.alloc(8), Buffer.from([127, 0, 0, 191, 0, 0])]);
    expect(I.pictureSide(webp)).toBe(128);
    expect(I.pictureSide(Buffer.from("not a picture at all, just words"))).toBe(0);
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
    await I.warmSiteIcons(["fabindia.com"], { waitMs: 2_000 });
    const link = new URL(I.siteIconUrl("fabindia.com")!);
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

  it("the search carries each row's face: its drawn mark as it is typed, its logo once found", async () => {
    I.setSiteIconFetchForTests(async (url: string) => (url.endsWith("/apple-touch-icon.png") ? new Response(new Uint8Array(png(64))) : new Response("no", { status: 404 })));
    const app = await server();
    const get = async (q: string, web = false) => (await app.inject({
      method: "GET", url: `/v1/botsapp/bots/sites/search?q=${encodeURIComponent(q)}${web ? "&web=1" : ""}`, headers: { authorization: `Bearer ${U}` },
    })).json() as { results: Array<{ host: string; icon?: { url: string } }> };
    // As it is typed, a half-typed address is never fetched: it carries its drawn mark. On Find, its logo is looked for.
    expect((await get("fabindia.com")).results[0]!.icon?.url).toMatch(/\/v1\/site-icon\/fabindia\.com\.png\?v=m/);
    const found = await get("fabindia.com", true);
    expect(found.results[0]!.icon?.url).toMatch(/\/v1\/site-icon\/fabindia\.com\.png\?v=[\w-]{8}&/);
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
    expect(bundledLogo("fabindia.com")).toBeUndefined();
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

describe("a site's own mark, drawn (sites/mark.ts)", () => {
  it("its letter is its name's: the catalog's name, else the first letter of its own name, never its suffix", async () => {
    const { markLetter } = await import("../src/sites/mark.js");
    expect(markLetter("myntra.com")).toBe("M");
    expect(markLetter("www.ajio.com")).toBe("A");
    expect(markLetter("shop.example.co.in")).toBe("E");
    expect(markLetter("99acres.com")).toBe("9");
    // The directory's name wins over the address: dominos.co.in is "Domino's".
    expect(markLetter("dominos.co.in")).toBe("D");
    expect(markLetter("irctc.co.in")).toBe("I");
    expect(markLetter("bluedart.com")).toBe("B");
  });

  it("its colour is its own theme colour when that is a colour, else the same one of the set every time", async () => {
    const { markColor, MARK_COLORS } = await import("../src/sites/mark.js");
    expect(markColor("fabindia.com", "#ff3f6c")).toBe("#FF3F6C");
    expect(markColor("fabindia.com", "#f3f")).toBe("#FF33FF");
    expect(markColor("urbancompany.com", "#000000")).toBe("#000000");
    // A white page's white, or a grey, is no brand's colour.
    for (const page of ["#ffffff", "#fafafa", "#808080", "nonsense", undefined]) expect(MARK_COLORS).toContain(markColor("biba.in", page));
    expect(markColor("biba.in")).toBe(markColor("www.biba.in"));
    const many = new Set(["biba.in", "chumbak.com", "nykaa.com", "zepto.com", "blinkit.com", "tatacliq.com", "croma.com", "lenskart.com"].map((h) => markColor(h)));
    expect(many.size).toBeGreaterThan(3);
  });

  it("is a rounded tile, its letter white on a deep colour and near-black on a light one, drawn once", async () => {
    const { drawMark } = await import("../src/sites/mark.js");
    const deep = drawMark("M", "#0D74CE")!, light = drawMark("B", "#F8CB46")!;
    expect(deep.subarray(1, 4).toString()).toBe("PNG");
    expect(deep.readUInt32BE(16)).toBe(96);
    expect(drawMark("M", "#0D74CE")).toBe(deep);
    const px = (p: Buffer, x: number, y: number) => {
      const raw = inflateSync(p.subarray(41, 41 + p.readUInt32BE(33)));
      const o = y * (1 + 96 * 4) + 1 + x * 4;
      return [...raw.subarray(o, o + 4)];
    };
    // The corner is see-through; the edge is the colour.
    expect(px(deep, 0, 0)[3]).toBe(0);
    expect(px(deep, 8, 48)).toEqual([0x0d, 0x74, 0xce, 255]);
    // The middle of an "M"'s first stroke is the letter's ink.
    const stroke = (p: Buffer) => { for (let x = 20; x < 48; x++) { const c = px(p, x, 48); if (c[0] === c[1] && c[1] === c[2]) return c[0]; } return -1; };
    expect(stroke(deep)).toBe(255);
    expect(stroke(light)).toBe(17);
  });
});
