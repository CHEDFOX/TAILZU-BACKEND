/**
 * WHERE EACH SITE'S SIGN-IN PAGE IS, FOUND BY WALKING TO IT AS THE APP DOES (src/sites/signIns.ts holds what it finds), by hand:
 *
 *   npx tsx scripts/find-sign-ins.ts out.json                 every site of the directory and of the names (directory/named.ts)
 *   npx tsx scripts/find-sign-ins.ts out.json myntra ola      only these ids
 *   SHARD=1/3 AT_ONCE=5 npx tsx scripts/find-sign-ins.ts …    a third of them, five at a time
 *
 * In a phone-sized Chromium it opens the site's start, looks at the page with the app's own script (phone.ts pageShape), presses the site's own
 * "Sign in" (FIND_LOGIN), and notes the address the sign-in is at. Where there is nothing to press it tries the few addresses most sites use.
 * Nothing is kept on that alone: the address is opened again by itself, as a new visitor, and has to be a sign-in then too.
 *
 *   start    the start is a sign-in already          walk, guess   found, and a sign-in when opened by itself: `url`
 *   drawer   the sign-in opens over the page and has no address of its own (the app presses for it)
 *   none     let in, and no sign-in found            away          the site turned this machine away
 *
 * It writes as it goes, and goes on from what the file already has. Nothing here runs on the server.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { SITE_CATALOG, type SiteEntry } from "../src/sites/catalog.js";
import { NAMED_SITES } from "../src/sites/directory/named.js";
import { ownName } from "../src/sites/ownName.js";
import { FIND_LOGIN, pageShape } from "../src/sites/phone.js";

/** The little of Playwright this uses. It is not one of this project's packages: PLAYWRIGHT_FROM names a folder it can be loaded from. */
interface Page {
  goto(url: string, o: object): Promise<{ status(): number } | null>;
  url(): string; evaluate(js: string): Promise<unknown>; waitForTimeout(ms: number): Promise<void>; addInitScript(js: string): Promise<unknown>;
  route(what: RegExp, fn: (r: { abort(): unknown }) => unknown): Promise<unknown>;
}
interface Context { newPage(): Promise<Page>; close(): Promise<void> }
interface Browser { newContext(o: object): Promise<Context>; close(): Promise<void> }
const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM ?? import.meta.url)("playwright") as { chromium: { launch(o: object): Promise<Browser> } };
const [file = "sign-ins.json", ...only] = process.argv.slice(2);
const [shard, of] = (process.env.SHARD ?? "1/1").split("/").map(Number) as [number, number];
const AT_ONCE = Number(process.env.AT_ONCE ?? 5);
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";
const GUESSES = ["/login", "/signin", "/account/login", "/sign-in", "/customer/account/login/"];
const TURNED = /access denied|captcha|are you (a )?human|unusual traffic|blocked|just a moment|verify you are|forbidden|not available in your (country|region)|request could not be satisfied|pardon our interruption/i;

interface Found { how: "start" | "walk" | "guess" | "drawer" | "none" | "away"; url?: string }
const seen: Record<string, Found> = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
const near = (e: SiteEntry): number => (e.regions?.includes("IN") ? 300 : e.regions?.includes("*") ? 200 : e.regions?.some((r) => r === "US" || r === "GB") ? 100 : 0) + (e.rank ?? 50);
const todo = [...SITE_CATALOG, ...NAMED_SITES].filter((e) => (only.length ? only.includes(e.id) : !seen[e.host])).sort((a, b) => near(b) - near(a)).filter((_, i) => i % of === shard - 1);

const browser = await chromium.launch({ args: ["--disable-dev-shm-usage"] });
const visitor = async () => {
  const cx = await browser.newContext({ userAgent: UA, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block", locale: "en-IN", timezoneId: "Asia/Kolkata" });
  const p = await cx.newPage();
  await p.route(/\.(png|jpe?g|webp|gif|mp4|webm|woff2?|ttf|avif|ico)(\?|$)/i, (r) => r.abort());
  await p.addInitScript("window.ReactNativeWebView={postMessage:function(){}}");
  return { cx, p };
};
const isSignIn = async (p: Page, site: string): Promise<boolean> => ((await p.evaluate(pageShape(site)).catch(() => null)) as { signIn?: boolean } | null)?.signIn === true;
const onOwn = (url: string, site: string): boolean => { try { const u = new URL(url); return u.protocol === "https:" && ownName(u.hostname) === ownName(site); } catch { return false; } };
async function waitIn(p: Page, site: string, ms: number): Promise<boolean> {
  for (const end = Date.now() + ms; Date.now() < end; await p.waitForTimeout(600)) if (await isSignIn(p, site)) return true;
  return false;
}
/** The address opened by itself, by somebody new: a sign-in, on the site's own name, and still at that address. */
async function byItself(url: string, site: string): Promise<boolean> {
  const { cx, p } = await visitor();
  try {
    const r = await p.goto(url, { timeout: 15_000, waitUntil: "domcontentloaded" });
    return !!r && r.status() < 400 && await waitIn(p, site, 6_000) && onOwn(p.url(), site) && new URL(p.url()).pathname !== "/";
  } catch { return false; } finally { await cx.close().catch(() => {}); }
}

async function look(e: SiteEntry): Promise<Found> {
  const { cx, p } = await visitor();
  try {
    const r = await p.goto(e.signIn, { timeout: 18_000, waitUntil: "domcontentloaded" });
    if (await waitIn(p, e.host, 2_500)) return { how: "start", ...(new URL(p.url()).pathname !== "/" && onOwn(p.url(), e.host) ? { url: p.url() } : {}) };
    const at = p.url(), said = String(await p.evaluate("document.body?document.body.innerText.slice(0,1500):''").catch(() => ""));
    if ((r?.status() ?? 0) >= 400 || said.trim().length < 30 || (said.length < 900 && TURNED.test(said))) return { how: "away" };
    await p.evaluate(FIND_LOGIN).catch(() => null);
    if (await waitIn(p, e.host, 9_000)) {
      const now = p.url(), u = new URL(now);
      if (onOwn(now, e.host) && u.pathname !== "/" && (u.pathname !== new URL(at).pathname || u.hostname !== new URL(at).hostname)) {
        // Without what came after it, where it is a sign-in without: a step of one visit is nobody else's.
        for (const url of [...new Set([`${u.origin}${u.pathname}`, ...(now.length < 220 ? [now] : [])])]) if (await byItself(url, e.host)) return { how: "walk", url };
      } else return { how: "drawer" };
    }
    const origin = new URL(at).origin;
    for (const g of GUESSES) if (await byItself(`${origin}${g}`, e.host)) return { how: "guess", url: `${origin}${g}` };
    return { how: "none" };
  } catch { return { how: "away" }; } finally { await cx.close().catch(() => {}); }
}

let next = 0;
await Promise.all(Array.from({ length: AT_ONCE }, async () => {
  while (next < todo.length) {
    const e = todo[next++]!;
    seen[e.host] = await Promise.race([look(e), new Promise<Found>((r) => setTimeout(() => r({ how: "away" }), 100_000))]);
    writeFileSync(file, JSON.stringify(seen, null, 1));
  }
}));
const n: Record<string, number> = {};
for (const f of Object.values(seen)) n[f.how] = (n[f.how] ?? 0) + 1;
console.log(Object.keys(seen).length, "of", todo.length, JSON.stringify(n));
await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 3_000))]);
process.exit(0);
