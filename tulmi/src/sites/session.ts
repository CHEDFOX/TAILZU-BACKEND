/**
 * THE ACCOUNT'S SESSION FOR ONE SITE, as the app's site view sends it (docs/sites.md "The sign-in is the account's").
 *
 * The app puts what it holds for the site in a PUT; this is the one place that judges it before anything is kept. Anything
 * not shaped like a cookie or a storage row is dropped quietly, and a cookie for another site is never kept: a session for
 * amazon.in has no business holding one for accounts.google.com, and a sign-in page that sets a cookie on a shared parent
 * ("in", "co.uk") must not hand a stranger's site ours. Values are never logged, by this file or its callers.
 */
import type { SiteCookie } from "../../../shared/types/sdui.js";
import { SiteError } from "./service.js";

export type SiteStorageRow = [string, string, string];
export interface SiteSession { cookies: SiteCookie[]; storage: SiteStorageRow[] }

export const SESSION_MAX_CHARS = 400_000;
const COOKIES_MAX = 200;
const STORAGE_MAX = 200;

/** Two-label endings that are a public suffix, so ".co.in" is never a parent a session may set cookies on. A small list on purpose. */
const SHARED_ENDINGS = new Set(["co.in", "co.uk", "com.au", "co.jp", "com.br", "co.za", "com.sg", "co.id", "com.mx", "co.nz"]);

/** Whether a cookie domain (dot stripped, lowercase) belongs to the site: its host, a subdomain, or a real parent of it. */
export function domainBelongs(site: string, domain: string): boolean {
  const host = site.toLowerCase().replace(/^\.+/, "");
  const d = domain.toLowerCase().replace(/^\.+/, "");
  if (!host || !d || !/^[a-z0-9.-]+$/.test(d)) return false;
  if (d === host || d.endsWith(`.${host}`)) return true;
  // A parent: the site is under it, it still has two labels, and it is not itself a public suffix.
  return host.endsWith(`.${d}`) && d.split(".").length >= 2 && !SHARED_ENDINGS.has(d);
}

const text = (v: unknown, max: number, min = 0): string | null =>
  typeof v === "string" && v.length >= min && v.length <= max ? v : null;

function cookieOf(site: string, raw: unknown): SiteCookie | null {
  if (!raw || typeof raw !== "object") return null;
  const c = raw as Record<string, unknown>;
  const name = text(c.name, 256, 1), value = text(c.value ?? "", 4096);
  const domain = text(c.domain, 255, 1)?.toLowerCase();
  if (name === null || value === null || !domain || !domainBelongs(site, domain)) return null;
  const path = typeof c.path === "string" && c.path ? text(c.path, 512) : "/";
  if (path === null) return null;
  const sameSite = typeof c.sameSite === "string" ? c.sameSite.toLowerCase() : "";
  const expires = typeof c.expires === "number" && Number.isFinite(c.expires) && c.expires > 0 ? c.expires : undefined;
  return {
    name, value, domain, path,
    ...(expires !== undefined ? { expires } : {}),
    ...(c.secure === true ? { secure: true } : {}),
    ...(c.httpOnly === true ? { httpOnly: true } : {}),
    ...(sameSite === "lax" || sameSite === "strict" || sameSite === "none" ? { sameSite } : {}),
  };
}

function storageOf(site: string, raw: unknown): SiteStorageRow | null {
  if (!Array.isArray(raw) || raw.length !== 3) return null;
  const [origin, key, value] = raw as unknown[];
  if (typeof origin !== "string" || !origin.startsWith("https://")) return null;
  let host = "";
  try { host = new URL(origin).hostname; } catch { return null; }
  const k = text(key, 256), v = text(value, 8192);
  if (!host || k === null || v === null || !domainBelongs(site, host)) return null;
  return [origin, k, v];
}

/** What a PUT carried, cleaned for `site` (the host the session is kept under). Throws SiteError 413 when it is simply too big. */
export function cleanSession(site: string, raw: unknown): SiteSession {
  const b = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  let size = 0;
  try { size = JSON.stringify({ cookies: b.cookies ?? [], storage: b.storage ?? [] }).length; } catch { size = Infinity; }
  if (size > SESSION_MAX_CHARS) throw new SiteError("too_large", "That session is too big to keep.", 413);
  const cookies = (Array.isArray(b.cookies) ? b.cookies : []).slice(0, COOKIES_MAX).flatMap((c) => cookieOf(site, c) ?? []);
  const storage = (Array.isArray(b.storage) ? b.storage : []).slice(0, STORAGE_MAX)
    .map((r) => storageOf(site, r)).filter((r): r is SiteStorageRow => r !== null);
  return { cookies, storage };
}
