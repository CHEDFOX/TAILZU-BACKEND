/**
 * WHERE A SITE'S SIGN-IN IS, ASKED OF THE SITE ITSELF, before anybody is taken there (docs/sites.md "Straight to the sign-in").
 *
 *   findSignIn(site, { waitMs })   its sign-in's address, or undefined: not found, or not in time (it goes on, for the next one)
 *   signInFrom(html, base, site)   the sign-in a page of the site links to, by what the link says and where it leads
 *   onSignInFound(fn)              told of each one found, to keep (server.ts)
 *
 * Any site can be added, and one nobody has signed in to yet used to open on its front page, with the way in still to be found while the person
 * looked on. So the server reads the front page first, as it does for the site's logo, and takes the link the site itself signs people in by. A
 * site with no such link in its page is asked at the few addresses most sites use, and one of those counts only where there is a box to type in.
 *
 * It is never a guess that somebody is sent to: the link has to stay on the name the site's owner holds (known.ts ownSignIn), and has to answer.
 * Every request goes through the guarded fetch (web/safeFetch.ts). Nothing of any person's is in one.
 */
import { isSafeFetchInstalled, safeFetchWith } from "../web/safeFetch.js";
import { botUa } from "../web/search/http.js";
import { publicHost } from "./gate.js";
import { isFront, learnSite, ownSignIn, signInOf } from "./known.js";

const TIMEOUT_MS = 5_000, PAGE_CAP = 3_000_000;
/** A site that gave nothing is not asked again for this long. */
const AGAIN_MS = 12 * 60 * 60_000, KEEP_MOST = 2_000;
const USUAL = ["/login", "/signin", "/account/login"];

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
let fetchOverride: Fetch | null = null;
export function setSignInFetchForTests(f: Fetch | null): void { fetchOverride = f; missed.clear(); going.clear(); }
const siteFetch = (): Fetch | null => fetchOverride ?? (isSafeFetchInstalled() && process.env.NODE_ENV !== "test" ? (safeFetchWith({ timeoutMs: TIMEOUT_MS, maxBytes: PAGE_CAP }) as Fetch) : null);

const missed = new Map<string, number>();
const going = new Map<string, Promise<string | undefined>>();
let found: ((site: string, url: string) => unknown) | null = null;
export function onSignInFound(fn: ((site: string, url: string) => unknown) | null): void { found = fn; }

const SAYS = /^(?:(?:member|customer|user|client|student|my|your)s? )?(?:sign ?in|log ?in|login|signin|log ?on|anmelden|einloggen|se connecter|connexion|iniciar sesi[oó]n|ingresar|acceder|entrar|accedi|inloggen|masuk|zaloguj(?: si[eę])?|logga in|logg inn|log ind|giri[sş](?: yap)?|войти|вход|लॉग इन|लॉगिन|ログイン|로그인|登录|登入|登錄|تسجيل الدخول)(?: ?[/|] ?.{0,24}| or .{0,24}| to .{0,24})?$/iu;
/** Another door of the same house: a seller's, a partner's, a company account's. */
const NOT_THEIRS = /seller|partner|merchant|vendor|agent|agenc|employee|staff|corporate|business|affiliate|driver|recruiter|employer|admin|investor|careers|developer/i;
const words = (html: string): string => html.replace(/<(?:script|style|svg)\b[\s\S]*?<\/(?:script|style|svg)>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&(?:nbsp|#160);/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();

export function signInFrom(html: string, base: string, site: string): string | undefined {
  let best: string | undefined, most = 0;
  for (const m of html.matchAll(/<a\b([^>]*)>([\s\S]{0,600}?)<\/a>/gi)) {
    const href = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(m[1]!), raw = (href?.[1] ?? href?.[2] ?? href?.[3] ?? "").replace(/&amp;/g, "&").trim();
    if (!raw || raw.startsWith("#") || /^(?:javascript|mailto|tel):/i.test(raw)) continue;
    let to: string;
    try { to = new URL(raw, base).toString(); } catch { continue; }
    const at = ownSignIn(site, to), said = words(m[2]!) || (/\b(?:aria-label|title)\s*=\s*"([^"]*)"/i.exec(m[1]!)?.[1] ?? "");
    if (!at || isFront(site, at) || NOT_THEIRS.test(at) || NOT_THEIRS.test(said)) continue;
    const n = (SAYS.test(said.trim()) ? 10 : 0) + (/log-?_?in|sign-?_?in|log-?on|anmelden/i.test(new URL(at).pathname) ? 6 : 2);
    if (n > most) { most = n; best = at; }
  }
  // Only an address somebody would call the sign-in, or a link that says so.
  return most >= 6 ? best : undefined;
}

const asksIn = (html: string): boolean => /<input\b[^>]*\btype\s*=\s*["']?(?:password|email|tel)\b/i.test(html);

async function look(site: string, fetch: Fetch): Promise<string | undefined> {
  const get = async (url: string): Promise<{ status: number; url: string; html: string } | null> => {
    try {
      const r = await fetch(url, { headers: { "user-agent": botUa(), accept: "text/html,application/xhtml+xml" } });
      return { status: r.status, url: r.url || url, html: await r.text() };
    } catch { return null; }
  };
  const front = (await get(`https://${site}/`)) ?? (site.startsWith("www.") ? null : await get(`https://www.${site}/`));
  if (!front) return undefined;
  const linked = front.status < 400 ? signInFrom(front.html, front.url, site) : undefined;
  if (linked) {
    // Its own page names it. Gone is gone; a door shut on a server (403) is not, on their phone.
    const there = await get(linked);
    return there && (there.status === 404 || there.status === 410 || there.status >= 500) ? undefined : linked;
  }
  if (front.status >= 400) return undefined;
  const origin = new URL(front.url).origin;
  const tried = await Promise.all(USUAL.map(async (p) => { const r = await get(`${origin}${p}`); return r && r.status === 200 && asksIn(r.html) ? ownSignIn(site, r.url) : undefined; }));
  return tried.find((u) => u && !isFront(site, u));
}

export async function findSignIn(site: string, o: { waitMs?: number; now?: number } = {}): Promise<string | undefined> {
  const s = site.trim().toLowerCase(), known = signInOf(s), now = o.now ?? Date.now();
  if (!isFront(s, known)) return known;
  const fetch = siteFetch();
  if (!fetch || !publicHost(s) || now - (missed.get(s) ?? -Infinity) < AGAIN_MS) return undefined;
  const run = going.get(s) ?? look(s, fetch).catch(() => undefined).then((url) => {
    going.delete(s);
    if (!url) { missed.set(s, now); while (missed.size > KEEP_MOST) missed.delete(missed.keys().next().value!); return undefined; }
    if (learnSite(s, { signIn: url }, { fromSite: true })) found?.(s, url);
    return url;
  });
  going.set(s, run);
  if (o.waitMs === undefined) return run;
  return Promise.race([run, new Promise<undefined>((r) => { setTimeout(() => r(undefined), o.waitMs).unref?.(); })]);
}
