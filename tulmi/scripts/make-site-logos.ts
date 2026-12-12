/**
 * THE DIRECTORY'S LOGOS: one 128-pixel tile in this image for every site in sites/catalog.ts SITE_CATALOG that has no Simple
 * Icons tile of its own (sites/logos.ts), written to icons/sites/<host>.png and listed in src/sites/siteLogoData.ts, so the
 * list before anybody types (and every search row) shows each site's own logo at once, never a letter, and never waits on
 * the site.
 *
 *   npx tsx scripts/make-site-logos.ts            only the sites with no tile yet
 *   npx tsx scripts/make-site-logos.ts --all      every site again
 *   npx tsx scripts/make-site-logos.ts --sheet    and contact sheets of them all to look over (in $SHEET_DIR, or the temp folder)
 *   npx tsx scripts/make-site-logos.ts --only=a.com,b.com   just these (again)
 *   npx tsx scripts/make-site-logos.ts --improve  again, every site whose logo was made from one under 96 pixels
 *
 * Where a logo comes from, best first by size: Google's favicon service (the logo it holds for the site, up to 256 pixels),
 * the site's own apple-touch-icon, and the icons its front page links to; and where all of those are small (under 96
 * pixels) or none came, the site's own app in its country's store: Google Play (when the app's id names the site and its
 * page links the site's name), else the App Store (Apple's public search, at most one question every five seconds, and a
 * minute's rest when it says no; when the app's seller names the site's address, or its bundle id and its name both name
 * the site). The largest wins; one under 32 pixels is no logo.
 * A logo that fills its square is kept as it is, its corners rounded; one on a transparent ground goes in the middle of a
 * white tile (a dark one, when the logo itself is white). ImageMagick (`convert`) and curl are needed; curl goes through the
 * environment's proxy as any other.
 *
 * The logos are their owners' trademarks, used only to name the sites (icons/NOTICE).
 */
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

process.env.CLOUD_BROWSER = "true";
const { SITE_CATALOG } = await import("../src/sites/catalog.js");
const { bundledLogo } = await import("../src/sites/logos.js");
const { iconLinks } = await import("../src/sites/icon.js");

const run = promisify(execFile);
const ROOT = path.resolve(import.meta.dirname, "..");
const OUT = path.join(ROOT, "icons", "sites");
const DATA = path.join(ROOT, "src", "sites", "siteLogoData.ts");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "site-logos-"));
const SIZE = 128;
const RADIUS = 28;
const AT_ONCE = Number(process.env.AT_ONCE ?? 12);
const UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";
const all = process.argv.includes("--all");
const sheet = process.argv.includes("--sheet");
const improve = process.argv.includes("--improve");
const only = (process.argv.find((a) => a.startsWith("--only="))?.slice(7) ?? "").split(",").filter(Boolean);

type From = "google" | "site" | "app";
interface Made { bytes: number; from: From; side: number; v: string }

const known: Record<string, Made> = fs.existsSync(DATA)
  ? (await import(`${DATA}?t=${Date.now()}`)).SITE_LOGO_BUILD.files
  : {};

/** curl a URL to a file: its HTTP status, or 0 when nothing came. */
async function fetchTo(url: string, file: string, maxTime = 20): Promise<number> {
  try {
    const { stdout } = await run("curl", ["-sS", "-L", "--max-redirs", "5", "-m", String(maxTime), "-A", UA, "-o", file, "-w", "%{http_code}", url], { maxBuffer: 1 << 20 });
    return Number(stdout.trim()) || 0;
  } catch { return 0; }
}

/** The pixel size of a picture ImageMagick can read (the largest frame of an .ico), or 0. */
async function sideOf(file: string): Promise<number> {
  try {
    const { stdout } = await run("identify", ["-format", "%w %h\n", file]);
    return Math.max(0, ...stdout.trim().split("\n").map((l) => Math.min(...l.split(" ").map(Number))).filter((n) => Number.isFinite(n)));
  } catch { return 0; }
}

interface Candidate { file: string; side: number; from: From }

const ENTRY = new Map(SITE_CATALOG.map((e) => [e.host, e] as const));
const plain = (s: string): string => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");
/** The site an address is under, without "www." and the like: "https://www.amazon.in/x" is amazon.in. */
const hostOf = (u: string): string => { try { return new URL(u).hostname.toLowerCase().replace(/^(www|m|en)\./, ""); } catch { return ""; } };

/** Apple's search asks for patience: one question at a time, five seconds apart, across every worker. */
let appleFree = 0;
async function appleTurn(): Promise<void> {
  const wait = appleFree - Date.now();
  appleFree = Math.max(Date.now(), appleFree) + 5000;
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
}

/**
 * The site's own app's icon (512 pixels, from the App Store of its country), when one of the first results is plainly the
 * site's: its seller's address is the site's, or its bundle id holds the site's name (four letters or more) and its title
 * the first word of the site's name.
 */
async function appIcon(host: string): Promise<string | undefined> {
  const e = ENTRY.get(host);
  if (!e) return undefined;
  const cc = (e.regions ?? []).find((r) => /^[A-Z]{2}$/.test(r))?.toLowerCase() ?? "us";
  const body = plain(host.split(".")[0] ?? "");
  const first = plain(e.name.split(/\s+/)[0] ?? "");
  for (const term of [...new Set([e.name, body])]) {
    await appleTurn();
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=software&country=${cc}&limit=8`;
    let found: Array<{ trackName?: string; sellerUrl?: string; bundleId?: string; artworkUrl512?: string }> = [];
    // A 403 is Apple asking for a rest: a minute, then the same question, three times at most.
    for (let tries = 0; tries < 3; tries++) {
      try {
        const { stdout } = await run("curl", ["-sS", "-m", "15", "-w", "\n%{http_code}", url], { maxBuffer: 4 << 20 });
        const code = stdout.slice(stdout.lastIndexOf("\n") + 1).trim();
        if (code === "403" || code === "429") { appleFree = Date.now() + 60_000; await appleTurn(); continue; }
        found = JSON.parse(stdout.slice(0, stdout.lastIndexOf("\n"))).results ?? [];
      } catch { /* none */ }
      break;
    }
    if (!found.length) continue;
    found = found.filter((r) => !STAFF.test(`${r.trackName ?? ""} ${r.bundleId ?? ""}`));
    const mine = found.find((r) => r.sellerUrl && (hostOf(r.sellerUrl) === host || hostOf(r.sellerUrl).endsWith(`.${host}`) || host.endsWith(`.${hostOf(r.sellerUrl)}`)))
      ?? found.find((r) => body.length >= 4 && plain(r.bundleId ?? "").includes(body) && first.length >= 2 && plain(r.trackName ?? "").includes(first));
    if (mine?.artworkUrl512) return mine.artworkUrl512;
  }
  return undefined;
}

/** An app for the company's staff or partners, not the people who use the site, or a light edition: never its logo. */
const STAFF = /\blite\b|rider|partner|driver|merchant|seller|vendor|business|cargo|artist|agent|captain|courier boy|pos\b|employee|staff|food ?on ?track|trax/i;

/** The registrable name of an address, without its suffix: "www.ebay.co.uk" and "ebay.com" are both "ebay". */
const brandOf = (h: string): string => {
  const parts = h.replace(/^(www|m|en)\./, "").split(".");
  const tail = parts.length > 2 && /^(co|com|net|org|gov|gob|ac)$/.test(parts[parts.length - 2]!) ? 3 : 2;
  return parts[parts.length - tail] ?? "";
};

/**
 * The site's own app's icon from Google Play (512 pixels), when one of its first results is plainly the site's: the app's id
 * holds the site's name (four letters or more) and its page links an address of the same name ("ebay.com" for eBay UK's
 * app), or, for a short name, the site's own address exactly.
 */
async function playIcon(host: string, dir: string): Promise<string | undefined> {
  const e = ENTRY.get(host);
  if (!e) return undefined;
  const cc = (e.regions ?? []).find((r) => /^[A-Z]{2}$/.test(r)) ?? "US";
  const brand = brandOf(host);
  const search = path.join(dir, "play.html");
  if (await fetchTo(`https://play.google.com/store/search?q=${encodeURIComponent(e.name)}&c=apps&gl=${cc}&hl=en`, search, 20) !== 200) return undefined;
  const ids = [...new Set([...fs.readFileSync(search, "utf8").matchAll(/\/store\/apps\/details\?id=([A-Za-z0-9._]+)/g)].map((m) => m[1]!))].slice(0, 6);
  const likely = ids.filter((id) => (brand.length >= 4 ? plain(id).includes(plain(brand)) : true) && !STAFF.test(id)).slice(0, 3);
  for (const id of likely) {
    const page = path.join(dir, `play-${id}.html`);
    if (await fetchTo(`https://play.google.com/store/apps/details?id=${id}&hl=en&gl=${cc}`, page, 20) !== 200) continue;
    const html = fs.readFileSync(page, "utf8");
    const links = [...html.matchAll(/"(https?:\/\/[^"\s]{4,200})"/g)].map((m) => hostOf(m[1]!)).filter(Boolean);
    const named = brand.length >= 4 ? links.some((h) => brandOf(h) === brand) : links.some((h) => h === host || h.endsWith(`.${host}`));
    const icon = /<meta property="og:image" content="(https:\/\/play-lh\.googleusercontent\.com\/[^"=]+)/.exec(html)?.[1];
    const title = /<meta property="og:title" content="([^"]+)/.exec(html)?.[1] ?? "";
    if (named && icon && !STAFF.test(title)) return `${icon}=s512`;
  }
  return undefined;
}

/**
 * WHERE A SITE'S LOGO IS PLAINLY ELSEWHERE, looked at by hand (December 2026): the site gives none a server can read, and
 * nothing above finds one, but its own company publishes it at another address or in an app it signs. Each line says why
 * the logo is the site's. A line here is a fact, not a way round the checks: the logo still has to be a picture of 32
 * pixels or more.
 */
const BY_HAND: Readonly<Record<string, { play?: string; service?: string; url?: string; why: string }>> = {
  "luluhypermarket.com": { play: "com.akinon.lulushopping", why: "the LuLu app, published by Lulu Group International, which links luluhypermarket.com" },
  "metickets.krc.co.ke": { service: "https://www.krc.co.ke", why: "Madaraka Express is Kenya Railways': krc.co.ke" },
  "sf-express.com": { service: "https://www.sf-international.com", why: "SF International is SF Express's own address abroad" },
  // The company's main app, where the search above took one of its others (a catering, artists', cargo, agents', business or
  // riders' app): each published by the company itself.
  "flipkart.com": { play: "com.flipkart.android", why: "Flipkart's own app (not Flipkart Lite)" },
  "ana.co.jp": { play: "jp.co.ana.android.tabidachi", why: "ANA, published by All Nippon Airways (not its 'ANA Website' wordmark)" },
  "irctc.co.in": { play: "cris.org.in.prs.ima", why: "IRCTC Rail Connect, published by IRCTC Official (not its Food on Track)" },
  "jiosaavn.com": { play: "com.jio.media.jiobeats", why: "JioSaavn, published by Saavn Media Limited (not ArtistOne)" },
  "srilankan.com": { play: "com.sla.android.app", why: "SriLankan Airlines, published by SriLankan Airlines (not its cargo app)" },
  "dtdc.com": { play: "com.ship.ebooking", why: "MyDTDC, published by DTDC Express Ltd (not its riders' app)" },
  "shadowfax.in": { service: "https://www.shadowfax.in", why: "Shadowfax has no app for customers: its own logo, as Google holds it" },
  "shopeefood.vn": { play: "com.deliverynow", why: "ShopeeFood, published by Foody Corporation, which runs ShopeeFood in Vietnam (its app id is from its days as Now)" },
  "wavve.com": { play: "kr.co.captv.pooqV2", why: "wavve, published by Content Wavve (콘텐츠웨이브); its app id is from its days as POOQ" },
  "takeaway.com": { play: "com.takeaway.android", why: "Just Eat Takeaway's own app for the people who order (not its Takeaway.com Courier)" },
  "keeta.com": { play: "com.sankuai.sailor.afooddelivery", why: "Keeta - Food Delivery, published by Kangaroo Limited, Meituan's company that runs Keeta (not a power-bank app of the same name)" },
  "carrefouregypt.com": { play: "com.aswat.carrefouruae", why: "MAF Carrefour, published by MAF Hypermarkets, which runs Carrefour in Egypt (its site's own icon is Majid Al Futtaim's)" },
  "carrefourqatar.com": { play: "com.aswat.carrefouruae", why: "MAF Carrefour, published by MAF Hypermarkets, which runs Carrefour in Qatar (its site's own icon is Majid Al Futtaim's)" },
  "easybook.com": { service: "https://www.easybook.com", why: "Easybook's own, as Google holds it (the app search took another company's)" },
  "bluedart.com": { url: "https://www.bluedart.com/image/layout_set_logo?img_id=1414225", why: "the wordmark on Blue Dart's own front page" },
};

async function candidates(host: string, dir: string): Promise<Candidate[]> {
  const out: Candidate[] = [];
  const add = async (url: string, from: From, name: string, max = 20): Promise<void> => {
    const f = path.join(dir, name);
    const code = await fetchTo(url, f, max);
    if (code !== 200 || !fs.existsSync(f) || fs.statSync(f).size < 100) return;
    const side = await sideOf(f);
    if (side >= 32) out.push({ file: f, side, from });
  };
  const svc = (u: string): string => `https://t1.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=${encodeURIComponent(u)}&size=256`;
  const hand = BY_HAND[host];
  if (hand) {
    if (hand.service) await add(svc(hand.service), "google", "h");
    if (hand.url) await add(hand.url, "site", "h", 20);
    if (hand.play) {
      const page = path.join(dir, "hand.html");
      if (await fetchTo(`https://play.google.com/store/apps/details?id=${hand.play}&hl=en`, page, 20) === 200) {
        const icon = /<meta property="og:image" content="(https:\/\/play-lh\.googleusercontent\.com\/[^"=]+)/.exec(fs.readFileSync(page, "utf8"))?.[1];
        if (icon) await add(`${icon}=s512`, "app", "h", 20);
      }
    }
    if (out.length) return out;
  }
  await Promise.all([
    add(svc(`https://www.${host}`), "google", "g1"),
    add(svc(`https://${host}`), "google", "g2"),
    add(`https://www.${host}/apple-touch-icon.png`, "site", "a1", 12),
    add(`https://${host}/apple-touch-icon.png`, "site", "a2", 12),
  ]);
  if (out.some((c) => c.side >= 120)) return out;
  // The front page's own links (apple-touch-icon, icon sizes, manifest-less): only when nothing large came yet.
  const page = path.join(dir, "page.html");
  const code = await fetchTo(`https://www.${host}/`, page, 15);
  if (code === 200 && fs.existsSync(page)) {
    const links = iconLinks(fs.readFileSync(page, "utf8").slice(0, 400_000), `https://www.${host}/`).slice(0, 4);
    await Promise.all(links.map((u, i) => add(u, "site", `l${i}`, 12)));
  }
  if (out.some((c) => c.side >= 96)) return out;
  // Its app: Google Play first (it answers at once), then the App Store (which asks for patience).
  const play = await playIcon(host, dir);
  if (play) await add(play, "app", "play", 20);
  if (out.some((c) => c.from === "app")) return out;
  const app = await appIcon(host);
  if (app) await add(app, "app", "app", 20);
  return out;
}

/** The tile: a logo that fills its square, rounded; one on a transparent ground, in the middle of a white (or dark) tile. */
async function tile(src: string, dst: string): Promise<void> {
  // Its working files go in the run's temp folder, never beside the tiles.
  const flat = path.join(TMP, `${path.basename(dst)}.src.png`);
  // The largest frame of an .ico, as a PNG with its alpha.
  await run("convert", [`${src}`, "-background", "none", "-flatten", "-trim", "+repage", flat]).catch(() => run("convert", [`${src}[0]`, flat]));
  // How much of the picture is see-through, and how light what is not.
  const { stdout } = await run("convert", [flat, "-alpha", "on", "-format", "%[fx:mean.a] %[fx:w] %[fx:h]", "info:"]);
  const [alphaMean, w, h] = stdout.trim().split(" ").map(Number) as [number, number, number];
  const square = Math.abs(w - h) / Math.max(w, h) < 0.08;
  const mask = path.join(TMP, `${path.basename(dst)}.mask.png`);
  await run("convert", ["-size", `${SIZE}x${SIZE}`, "xc:none", "-fill", "white", "-draw", `roundrectangle 0,0 ${SIZE - 1},${SIZE - 1} ${RADIUS},${RADIUS}`, mask]);
  if (alphaMean > 0.97 && square) {
    await run("convert", [flat, "-resize", `${SIZE}x${SIZE}^`, "-gravity", "center", "-extent", `${SIZE}x${SIZE}`, mask, "-alpha", "off", "-compose", "CopyOpacity", "-composite", "-strip", `PNG32:${dst}`]);
    return;
  }
  // The light of its visible pixels, weighed by how visible: a white logo goes on a dark tile.
  const { stdout: lum } = await run("convert", [flat, "-background", "black", "-alpha", "on", "(", "+clone", "-alpha", "extract", ")", "-compose", "multiply", "-composite", "-colorspace", "gray", "-format", "%[fx:mean]", "info:"])
    .catch(() => ({ stdout: "0" }));
  const visible = Math.max(alphaMean, 0.001);
  const light = Number(lum) / visible > 0.88;
  const ground = light ? "#16181d" : "white";
  const inner = Math.round(SIZE * (alphaMean > 0.97 ? 0.86 : 0.72));
  // A wide wordmark (Blue Dart's) takes the tile's width, or it would be a line too thin to read.
  const across = w / h > 2.5 ? Math.round(SIZE * 0.9) : inner;
  await run("convert", [
    "-size", `${SIZE}x${SIZE}`, `xc:${ground}`,
    "(", flat, "-resize", `${across}x${inner}`, ")", "-gravity", "center", "-composite",
    mask, "-alpha", "off", "-compose", "CopyOpacity", "-composite", "-strip", `PNG32:${dst}`,
  ]);
}

const hosts = [...new Set(SITE_CATALOG.map((e) => e.host))].filter((h) => !bundledLogo(h)).sort();
const todo = only.length ? hosts.filter((h) => only.includes(h))
  : hosts.filter((h) => all || !known[h] || !fs.existsSync(path.join(OUT, `${h}.png`)) || (improve && known[h]!.side < 96));
fs.mkdirSync(OUT, { recursive: true });
console.log(`${hosts.length} sites need a logo of their own; making ${todo.length}`);

/** The list, written after every site, so a run stopped half-way leaves the list and the files in step. */
function save(): void {
  const lines = Object.keys(made).sort().map((h) => `    ${JSON.stringify(h)}: { bytes: ${made[h]!.bytes}, from: "${made[h]!.from}", side: ${made[h]!.side}, v: "${made[h]!.v}" },`);
  fs.writeFileSync(DATA, `/**
   * Written by scripts/make-site-logos.ts: do not edit. Each directory site's logo, a ${SIZE}-pixel tile in icons/sites/<host>.png:
   * its size in bytes, where it was found (Google's favicon service, the site itself, or its app in the App Store), how many pixels the logo it was made
   * from had, and the hash in its URL (a changed logo is a new URL).
   */
  export const SITE_LOGO_BUILD: { size: number; files: Record<string, { bytes: number; from: "google" | "site" | "app"; side: number; v: string }> } = {
    size: ${SIZE},
    files: {
  ${lines.join("\n")}
    },
  };
  `);
}

const made: Record<string, Made> = Object.fromEntries(Object.entries(known).filter(([h]) => hosts.includes(h)));
const missing: string[] = [];
let i = 0;
async function worker(): Promise<void> {
  for (;;) {
    const host = todo[i++];
    if (!host) return;
    const dir = fs.mkdtempSync(path.join(TMP, `${host}-`));
    // The largest first; an app's icon before a logo of the same size (it is drawn to be one), then Google's.
    const rank = { app: 0, google: 1, site: 2 } as const;
    const cs = (await candidates(host, dir)).sort((a, b) => b.side - a.side || rank[a.from] - rank[b.from]);
    let ok = false;
    for (const c of cs) {
      const dst = path.join(OUT, `${host}.png`);
      try {
        await tile(c.file, dst);
        for (const f of fs.readdirSync(OUT)) if (f.startsWith(`${host}.png.`)) fs.rmSync(path.join(OUT, f));
        const bytes = fs.readFileSync(dst);
        made[host] = { bytes: bytes.length, from: c.from, side: c.side, v: createHash("sha256").update(bytes).digest("base64url").slice(0, 8) };
        ok = true;
        break;
      } catch { /* the next candidate */ }
    }
    if (!ok) { missing.push(host); delete made[host]; }
    save();
    console.log(`${ok ? "ok  " : "NONE"} ${host}${ok ? ` ${made[host]!.from} ${made[host]!.side}px` : ""}`);
  }
}
await Promise.all(Array.from({ length: AT_ONCE }, worker));

// Files no site names any more go.
for (const f of fs.readdirSync(OUT)) if (f.endsWith(".png") && !made[f.slice(0, -4)]) fs.rmSync(path.join(OUT, f));

save();
console.log(`\n${Object.keys(made).length} logos; ${missing.length} without: ${missing.join(", ")}`);
const small = Object.entries(made).filter(([, m]) => m.side < 64).map(([h, m]) => `${h} ${m.side}px`);
if (small.length) console.log(`made from a small logo (under 64 pixels): ${small.join(", ")}`);

if (sheet) {
  const dir = process.env.SHEET_DIR ?? os.tmpdir();
  fs.mkdirSync(dir, { recursive: true });
  const files = Object.keys(made).sort().map((h) => path.join(OUT, `${h}.png`));
  for (let p = 0; p * 300 < files.length; p++) {
    const part = files.slice(p * 300, (p + 1) * 300);
    await run("montage", [...part.flatMap((f) => ["-label", path.basename(f, ".png"), f]), "-tile", "15x", "-geometry", "64x64+6+6", "-pointsize", "9", "-background", "#2a2d33", "-fill", "white", path.join(dir, `site-logos-${p + 1}.png`)], { maxBuffer: 1 << 24 });
  }
  console.log(`contact sheets in ${dir}`);
}
fs.rmSync(TMP, { recursive: true, force: true });
if (missing.length) process.exitCode = 1;
