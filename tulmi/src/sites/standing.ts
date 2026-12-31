/**
 * WHETHER AN ADDRESS IS WHAT IT LOOKS LIKE, before anybody types a password at it (docs/sites.md "Is it the real one").
 *
 *   looksLike(host)      the site of ours an address reads as and is not: "amaz0n.in", "swiggy-login.com", "flipkart.com.offers-sale.xyz"
 *   answers(host)        whether anything public is at the address at all
 *   standingOf(rows, …)  the search's rows, each with what is to be said of it
 *
 * WHAT IS SAID IS ONLY EVER A FACT: "not Swiggy, which is swiggy.com". A small shop whose name happens to be close to a big one's is told
 * nothing about itself that is not so, and can still be added: any site can. The real one is put above it.
 */
import { lookup } from "node:dns/promises";
import net from "node:net";
import { domainToUnicode } from "node:url";
import { catalogFor, EVERY_SITE, SITE_CATALOG, type SiteEntry } from "./catalog.js";
import type { FoundSite } from "./find.js";
import { ownName } from "./ownName.js";

/** Letters from other alphabets, and figures, that pass for a plain one. */
const PASSES: Readonly<Record<string, string>> = { "0": "o", "1": "l", i: "l", "|": "l", "3": "e", "5": "s", "8": "b", "а": "a", "е": "e", "о": "o", "р": "p", "с": "c", "х": "x", "у": "y", "і": "l", "ѕ": "s", "ı": "l", "ο": "o", "α": "a" };
const drawn = (s: string): string => [...s.normalize("NFKD").replace(/\p{M}/gu, "")].map((c) => PASSES[c] ?? c).join("").replace(/vv/g, "w").replace(/rn/g, "m");

/** Words a false address hangs on a name it wants to be taken for. */
const HANGS = "login|signin|sign|secure|security|verify|kyc|support|care|customercare|help|helpdesk|refund|refunds|offer|offers|reward|rewards|bonus|gift|prize|pay|payment|payments|wallet|update|account|accounts|official|online|sale|deal|deals|win|free|claim|app|apps|india|usa|uk|store|shop|shopping|order|orders|track|tracking|delivery|courier|customer|service|services|bank|card|cards|hotel|hotels|tickets|booking|bookings|web|site";
/** Endings a company known elsewhere is seldom found at. */
const ODD_ENDING = /\.(?:xyz|top|shop|site|online|club|live|info|vip|icu|buzz|click|link|store|website|space|fun|cyou|rest|monster|work|support|help|win|bid|loan|cc|tk|ml|ga|cf|gq|ru|cn)$/;

/** One letter wrong, missing, added, or two changed about. */
function oneOff(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  let i = 0; while (i < a.length && a[i] === b[i]) i++;
  let x = a.length - 1, y = b.length - 1; while (x >= i && y >= i && a[x] === b[y]) { x--; y--; }
  const la = x - i + 1, lb = y - i + 1;
  return (la <= 1 && lb <= 1) || (la === 2 && lb === 2 && a[i] === b[y] && a[x] === b[i]);
}

/** `spelt`: one letter off it is a slip or a trick, not another word ("motion" is not Notion). */
interface Brand { word: string; e: SiteEntry; spelt: boolean }
let brands: Brand[] | null = null;
const MONEY = /bank|invest|broker|pay|crypto|card|insur/i;
/** The first word of each site's own address, the best known of those that share it first. A bank's too: it is what a false address is most often for. */
const BRANDS = (): Brand[] => (brands ??= [...EVERY_SITE].sort((a, b) => (b.rank ?? 50) - (a.rank ?? 50)).reduce<Brand[]>((out, e) => {
  const first = ownName(e.host).split(".")[0]!;
  // "hdfcbank" as much as "hdfc", which is all that is left of a bank's name at ".bank.in".
  for (const word of e.host.endsWith(".bank.in") && !first.includes("bank") ? [first, `${first}bank`] : [first]) if (word.length >= 4 && !out.some((x) => x.word === word)) out.push({ word, e, spelt: word.length >= 8 || (word.length >= 6 && (SITE_CATALOG.includes(e) || MONEY.test(e.category))) });
  return out;
}, []));

export function looksLike(host: string): SiteEntry | null {
  const h = host.trim().toLowerCase().replace(/\.$/, "");
  if (!h || catalogFor(h)) return null;
  const own = ownName(h), body = domainToUnicode(own).split(".")[0] ?? "", over = h.slice(0, Math.max(0, h.length - own.length - 1)).split(".").filter(Boolean);
  if (EVERY_SITE.some((e) => ownName(e.host) === own)) return null;
  const parts = body.split("-").filter(Boolean), seen = drawn(body);
  for (const { word, e, spelt } of BRANDS()) {
    // The name itself, somewhere it is seldom found; or its whole address worn in front of somebody else's.
    if (body === word) { if (ODD_ENDING.test(own)) return e; continue; }
    if (over.some((l, i) => l === word && (over[i + 1] !== undefined || word.length >= 6))) return e;
    if (seen === drawn(word)) return e;
    if (spelt && oneOff(body, word)) return e;
    // Beside one of those words, not beside any: target-practice.com is about practising.
    if (parts.length > 1 && parts.some((p) => p === word || (p.length >= 4 && drawn(p) === drawn(word))) && (ODD_ENDING.test(own) || parts.some((p) => p !== word && new RegExp(`^(?:${HANGS})$`).test(p)))) return e;
    if (word.length >= 5 && new RegExp(`^(?:(?:${HANGS})${word}|${word}(?:${HANGS}))$`).test(body)) return e;
  }
  return null;
}

/** An address on somebody's own network, or this machine: nothing public is there. */
const PRIVATE = /^(?:0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|::1?$|f[cd]|fe80)/i;
const KEEP_MS = 10 * 60_000, KEEP_MOST = 2_000, WAIT_MS = 1_200;
const known = new Map<string, { at: number; yes: boolean }>();
type Look = (host: string) => Promise<Array<{ address: string }>>;
const ask: Look = (host) => lookup(host, { all: true });

/**
 * Whether the address leads anywhere public. "no" only when the name is known not to: a lookup that failed for our own reasons, or is slow, says
 * nothing against it (undefined).
 */
export async function answers(host: string, o: { look?: Look; now?: number } = {}): Promise<boolean | undefined> {
  const h = host.trim().toLowerCase(), now = o.now ?? Date.now(), got = known.get(h);
  if (got && now - got.at < KEEP_MS) return got.yes;
  const one = async (name: string): Promise<boolean | undefined> => {
    try {
      const all = await (o.look ?? ask)(name);
      return all.some((a) => net.isIP(a.address) > 0 && !PRIVATE.test(a.address));
    } catch (e) { return /ENOTFOUND|ENODATA|NXDOMAIN/.test(String((e as { code?: unknown }).code)) ? false : undefined; }
  };
  // On a machine that reaches the web through another, names are looked up there and not here: nothing to go by.
  if (!o.look && (process.env.HTTPS_PROXY || process.env.https_proxy)) return undefined;
  // Some sites are only at their "www.".
  const run = (async () => { const a = await one(h); return a === false && !h.startsWith("www.") ? await one(`www.${h}`) : a; })();
  const yes = await Promise.race([run, new Promise<undefined>((r) => { setTimeout(() => r(undefined), WAIT_MS).unref?.(); })]);
  if (yes !== undefined) { known.set(h, { at: now, yes }); while (known.size > KEEP_MOST) known.delete(known.keys().next().value!); }
  return yes;
}
export function resetAnswersForTests(): void { known.clear(); }

export const notIt = (e: Pick<SiteEntry, "name" | "host">): string => `Not ${e.name}, which is ${e.host}.`;

/** The search's rows, each off our own list looked at: the real site first where one only looks like it, and nothing to add where nothing is. */
export async function standingOf(rows: readonly FoundSite[], row: (e: SiteEntry) => FoundSite, o: { there?: (host: string) => Promise<boolean | undefined> } = {}): Promise<FoundSite[]> {
  const out: FoundSite[] = [];
  // All looked up at once: the search waits for the slowest, not for each in turn.
  const there = new Map(await Promise.all(rows.filter((r) => !r.checked).map(async (r) => [r.host, await o.there?.(r.host)] as const)));
  for (const r of rows) {
    if (r.checked) { if (!out.some((x) => x.host === r.host)) out.push(r); continue; }
    const real = looksLike(r.host);
    if (real && !out.some((x) => x.host === real.host)) out.push(row(real));
    if (there.get(r.host) === false) { out.push({ ...r, signIn: "", note: "Nothing is at this address. Check how it is spelt." }); continue; }
    out.push(real ? { ...r, note: notIt(real) } : r);
  }
  return out;
}
