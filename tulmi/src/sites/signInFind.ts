/**
 * WHERE A SITE SIGNS PEOPLE IN, AND WHETHER IT DOES AT ALL, asked of the site itself before anybody is taken there (docs/sites.md "Any site,
 * looked at first").
 *
 *   wayIn(site, { waitMs })        where its sign-in is; that it has none; that no site is there; or undefined: not sure, or not in time (it goes on,
 *                                  for the next one)
 *   wayKnown(site)                 the same, only if it is known already
 *   signInFrom(html, base, site)   the sign-in a page of the site links to, by what the link says and where it leads
 *   onSignInFound(fn), useSiteWalk(hold)   told of each one found, to keep; the browser to look with where the plain page does not say (server.ts)
 *
 * Any site can be added, and one nobody has signed in to yet used to open on its front page, with the way in still to be found while the person
 * looked on, and one with no way in at all opened just the same. So the server reads the front page first, as it does for the site's logo, and
 * takes the link the site itself signs people in by. A site with no such link in its page is asked at the few addresses most sites use, and one of
 * those counts only where there is a box to type in. And where the page does not say, it is walked in a browser (signInWalk.ts).
 *
 * It is never a guess that somebody is sent to: the link has to stay on the name the site's owner holds (known.ts ownSignIn), and has to answer.
 * Nor is what they are told a guess: "it has no sign-in" is said only once a browser has been over the site (3 in 100 sites that have one say
 * nothing of it in the plain page), and never of one that turned this server away. Every request goes through the guarded fetch (web/safeFetch.ts). Nothing of any person's is in one.
 */
import { isSafeFetchInstalled, safeFetchWith } from "../web/safeFetch.js";
import { botUa } from "../web/search/http.js";
import { catalogFor } from "./catalog.js";
import { publicHost, siteOf } from "./gate.js";
import { isFront, isSignInPath, learnSite, ownSignIn, signInOf } from "./known.js";
import { ownName } from "./ownName.js";
import { nothingIn, speaksOfSignIn, wordsOf, type Nothing } from "./pageSays.js";
import { APP_ONLY } from "./signIns.js";
import { walkToSignIn, type SiteHold, type Walked } from "./signInWalk.js";

export type WayIn =
  | { is: "signin"; url: string }
  /** No sign-in on it. `app`: its accounts are only in its own app. */
  | { is: "none"; app?: true }
  | { is: "nothing"; why: Nothing }
  /** It is at another name now (twitter.com, which is x.com). */
  | { is: "moved"; to: string };

const TIMEOUT_MS = 5_000, PAGE_CAP = 3_000_000;
/** What was made of a site is kept for this long; one that could not be told is looked at again sooner. */
const KEEP_MS = 12 * 60 * 60_000, UNSURE_MS = 2 * 60 * 60_000, KEEP_MOST = 2_000;
const USUAL = ["/login", "/signin", "/account/login"];
/** Browsers open for this at once: they are the readers' and the panel's too (web/browser/engine.ts holds three pages). */
const WALKS = 1, WALKS_WAITING = 8;

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
let fetchOverride: Fetch | null = null;
export function setSignInFetchForTests(f: Fetch | null): void { fetchOverride = f; kept.clear(); going.clear(); }
const siteFetch = (): Fetch | null => fetchOverride ?? (isSafeFetchInstalled() && process.env.NODE_ENV !== "test" ? (safeFetchWith({ timeoutMs: TIMEOUT_MS, maxBytes: PAGE_CAP }) as Fetch) : null);

const kept = new Map<string, { at: number; way: WayIn | null }>();
const going = new Map<string, Promise<WayIn | undefined>>();
let found: ((site: string, url: string) => unknown) | null = null;
export function onSignInFound(fn: ((site: string, url: string) => unknown) | null): void { found = fn; }
let walkWith: SiteHold | null = null;
export function useSiteWalk(hold: SiteHold | null): void { walkWith = hold; }

const SAYS = /^(?:(?:member|customer|user|client|student|my|your)s? )?(?:sign ?in|log ?in|login|signin|log ?on|anmelden|einloggen|se connecter|connexion|iniciar sesi[oó]n|ingresar|acceder|entrar|accedi|inloggen|masuk|zaloguj(?: si[eę])?|logga in|logg inn|log ind|giri[sş](?: yap)?|войти|вход|लॉग इन|लॉगिन|ログイン|로그인|登录|登入|登錄|تسجيل الدخول)(?: ?[/|] ?.{0,24}| or .{0,24}| to .{0,24})?$/iu;
/** Another door of the same house: a seller's, a partner's, a company account's, or whoever writes the site's. */
const NOT_THEIRS = /seller|partner|merchant|vendor|agent|agenc|employee|staff|corporate|business|affiliate|driver|recruiter|employer|admin|investor|careers|developer|wp-login/i;

/** An address of the site's own that anybody can open, without what follows the path: not one that was made for one visit or one person. */
function plainAddress(site: string, url: string): string | undefined {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && !u.port && !u.username && ownName(u.hostname) === ownName(site) && /^(?:\/[a-z0-9_.-]{1,60}){0,5}\/?$/i.test(u.pathname) && !/\d{5,}|[a-f0-9]{16,}|(?:log|sign)-?_?(?:out|off|up)|register/i.test(u.pathname) ? `${u.origin}${u.pathname}` : undefined;
  } catch { return undefined; }
}

const LINK = /<a\b([^>]*)>([\s\S]{0,600}?)<\/a>/gi;
const leadsTo = (attrs: string): string => { const h = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs); return (h?.[1] ?? h?.[2] ?? h?.[3] ?? "").replace(/&amp;/g, "&").trim(); };

export function signInFrom(html: string, base: string, site: string): string | undefined {
  let best: string | undefined, most = 0;
  for (const m of html.matchAll(LINK)) {
    const raw = leadsTo(m[1]!);
    if (!raw || raw.startsWith("#") || /^(?:javascript|mailto|tel):/i.test(raw)) continue;
    let to: string;
    try { to = new URL(raw, base).toString(); } catch { continue; }
    const said = (wordsOf(m[2]!) || (/\b(?:aria-label|title)\s*=\s*"([^"]*)"/i.exec(m[1]!)?.[1] ?? "")).trim(), says = SAYS.test(said);
    // Where its own "Sign in" leads is its sign-in, whatever the address is called ("/my-account", "dashboard.render.com").
    const at = ownSignIn(site, to) ?? (says ? plainAddress(site, to) : undefined);
    if (!at || isFront(site, at) || NOT_THEIRS.test(at) || NOT_THEIRS.test(said)) continue;
    const n = (says ? 10 : 0) + (isSignInPath(new URL(at).pathname) ? 6 : 2);
    if (n > most) { most = n; best = at; }
  }
  // Only an address somebody would call the sign-in, or a link that says so.
  return most >= 6 ? best : undefined;
}

const asksIn = (html: string): boolean => /<input\b[^>]*\btype\s*=\s*["']?(?:password|email|tel)\b/i.test(html);
const line: Array<() => void> = [];
let walks = 0;
/** One look at a time in the browser; a long line of them is not joined. */
async function walk(site: string, hold: SiteHold, also: readonly string[]): Promise<Walked | null> {
  if (walks >= WALKS) { if (line.length >= WALKS_WAITING) return null; await new Promise<void>((r) => { line.push(r); }); }
  walks++;
  try { return await walkToSignIn(site, hold, { also }); } catch { return null; } finally { walks--; line.shift()?.(); }
}

async function look(site: string, fetch: Fetch): Promise<WayIn | null> {
  const get = async (url: string): Promise<{ status: number; url: string; html: string } | null> => {
    try {
      const r = await fetch(url, { headers: { "user-agent": botUa(), accept: "text/html,application/xhtml+xml" } });
      return { status: r.status, url: r.url || url, html: await r.text() };
    } catch { return null; }
  };
  const front = (await get(`https://${site}/`)) ?? (site.startsWith("www.") ? null : await get(`https://www.${site}/`));
  if (!front) return null;
  const why = nothingIn({ site, ...front });
  if (why) return { is: "nothing", why };
  const gone = movedTo(site, front);
  if (gone) return { is: "moved", to: gone };
  const linked = front.status < 400 ? signInFrom(front.html, front.url, site) : undefined;
  if (linked) {
    // Its own page names it. Gone is gone; a door shut on a server (403) is not, on their phone.
    const there = await get(linked);
    if (!there || !(there.status === 404 || there.status === 410 || there.status >= 500)) return { is: "signin", url: linked };
  }
  const also: string[] = [];
  if (front.status < 400) {
    const origin = new URL(front.url).origin;
    const tried = await Promise.all(USUAL.map(async (p) => {
      const r = await get(`${origin}${p}`), at = r && r.status === 200 ? ownSignIn(site, r.url) : undefined;
      // WordPress answers /login with the door of whoever writes the site.
      if (at && !isFront(site, at) && !NOT_THEIRS.test(at)) { if (asksIn(r!.html)) return at; if (r!.html !== front.html) also.push(at); }
      return undefined;
    }));
    const usual = tried.find(Boolean);
    if (usual) return { is: "signin", url: usual };
  }
  const seen = walkWith ? await walk(site, walkWith, also) : null;
  if (seen?.is === "signin") return { is: "signin", url: plainAddress(site, seen.url) ?? `https://${site}/` };
  // One of our own list has accounts: that is what it is there for. Nor is it said of a page that speaks of a sign-in where nobody can see it.
  return seen?.is === "none" && (catalogFor(site) || front.status >= 400 || speaksOfSignIn(front.html)) ? null : seen;
}

/** The site its front page sends everybody on to, where that is another site: not the same name in another country, which is only where this server is. */
function movedTo(site: string, front: { url: string; status: number }): string | undefined {
  let host = ""; try { host = new URL(front.url).hostname.toLowerCase(); } catch { return undefined; }
  if (front.status >= 400 || catalogFor(site) || !publicHost(host) || ownName(host) === ownName(site) || ownName(host).split(".")[0] === ownName(site).split(".")[0]) return undefined;
  return catalogFor(host)?.host ?? siteOf(host);
}

/** What was already made of a site, without a look: undefined where nothing sure is known. */
export function wayKnown(site: string, now = Date.now()): WayIn | undefined {
  const s = site.trim().toLowerCase(), known = signInOf(s), k = kept.get(s);
  if (APP_ONLY.has(s)) return { is: "none", app: true };
  if (!isFront(s, known)) return { is: "signin", url: known };
  return k?.way && now - k.at < KEEP_MS ? k.way : undefined;
}

export async function wayIn(site: string, o: { waitMs?: number; now?: number } = {}): Promise<WayIn | undefined> {
  const s = site.trim().toLowerCase(), now = o.now ?? Date.now(), already = wayKnown(s, now), k = kept.get(s);
  if (already) return already;
  const fetch = siteFetch();
  if (!fetch || !publicHost(s) || (k && now - k.at < (k.way ? KEEP_MS : UNSURE_MS))) return undefined;
  const run = going.get(s) ?? look(s, fetch).catch(() => null).then((way) => {
    going.delete(s); kept.delete(s); kept.set(s, { at: now, way });
    while (kept.size > KEEP_MOST) kept.delete(kept.keys().next().value!);
    if (way?.is === "signin" && learnSite(s, { signIn: way.url }, { fromSite: true })) found?.(s, way.url);
    return way ?? undefined;
  });
  going.set(s, run);
  if (o.waitMs === undefined) return run;
  return Promise.race([run, new Promise<undefined>((r) => { setTimeout(() => r(undefined), o.waitMs).unref?.(); })]);
}
