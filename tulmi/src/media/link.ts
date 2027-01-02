/**
 * A PERSON'S OWN PICTURE, BY A SIGNED LINK: how the apps draw a file they uploaded (routes/files.ts).
 *
 *   filePicturePath(userId, id)   /v1/files/<user>/<id>/picture?exp=&sig=   signed for that person and that file, a day by default.
 *                                 The signature alone opens it (no session), because an image is loaded by the app's image view,
 *                                 which sends no token. It names the person's own id, so a link is only ever to their own file.
 *   filePictureUrl(userId, id)    the same, whole, on this server's public address
 *   verifyFilePicture(...)        the route's check: not expired, and signed for exactly this person and this file
 *
 * AND A FILE A BOT MADE FOR THEM (src/office), as the same kind of link with a signature of its own, so neither opens the other:
 *
 *   madeFileUrl(userId, id)       opens the file; a week by default
 *   madeIdOf(url)                 the file such a link is to, or null
 *   freshLink(userId, url)        a kept turn's link made new for its owner; any other link as it is
 *
 * AND A FILE OF A PAGE (src/artifacts/files.ts: the 3D model it shows), signed for the page and the file. It names no person: a shared page is
 * opened by anyone with its link, and says nothing of whose it is:
 *
 *   pageFileUrl(place) / verifyPageFile(place, exp, sig)      place: "<page id>/<the file's own name in the bucket>"
 *
 * Made fresh each time a screen is drawn or a file is sent, so a link that has expired is simply drawn again.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { PAGE_FILE_PATH } from "../artifacts/protocol.js";
import { getConfig } from "../config.js";

export const PICTURE_TTL_MS = 24 * 3_600_000;
const USER = /^[A-Za-z0-9_-]{1,64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let processSecret: string | null = null;
function secret(): string {
  let set: string | undefined;
  try { set = getConfig().MEDIA_LINK_SECRET; } catch { set = undefined; }
  if (set) return set;
  processSecret ??= randomBytes(32).toString("hex");
  return processSecret;
}

/**
 * An expiry rounded UP to the next whole bucket, so a link made twice for the same thing (a screen fetched again) is the same URL
 * and the phone keeps the picture it already loaded instead of fetching and decoding it again. The bucket is an hour, or a quarter
 * of the ttl when that is under two hours. Rounding up means a link lives at least as long as asked, never less. Verifying only
 * checks the signature and that the expiry has not passed, so a rounded expiry verifies the same.
 */
export function stableExp(now: number, ttlMs: number): number {
  const bucket = ttlMs < 2 * 3_600_000 ? Math.max(1, Math.floor(ttlMs / 4)) : 3_600_000;
  return Math.ceil((now + ttlMs) / bucket) * bucket;
}

const sigOf = (s: string, userId: string, id: string, exp: number, what: "picture" | "made" = "picture"): string =>
  createHmac("sha256", s).update(`x0-file-${what}-v1\n${userId}\n${id}\n${exp}`).digest("base64url").slice(0, 43);

/** Whether this is a person's id and a file's id a link can be made for. */
export const canLink = (userId: string, id: string): boolean => USER.test(userId) && UUID.test(id);

export function filePicturePath(userId: string, id: string, o: { ttlMs?: number; now?: number; secret?: string } = {}): string {
  const exp = stableExp(o.now ?? Date.now(), o.ttlMs ?? PICTURE_TTL_MS);
  return `/v1/files/${userId}/${id}/picture?exp=${exp}&sig=${sigOf(o.secret ?? secret(), userId, id, exp)}`;
}

/** The server's public address, as the screens use it. */
export const publicOrigin = (): string => (process.env.PUBLIC_ORIGIN || "https://api.x0bot.com").trim().replace(/\/+$/, "");

export const filePictureUrl = (userId: string, id: string, o: { ttlMs?: number; now?: number; secret?: string } = {}): string =>
  `${publicOrigin()}${filePicturePath(userId, id, o)}`;

export const MADE_TTL_MS = 7 * PICTURE_TTL_MS;

export function madeFileUrl(userId: string, id: string, o: { ttlMs?: number; now?: number; secret?: string } = {}): string {
  const exp = stableExp(o.now ?? Date.now(), o.ttlMs ?? MADE_TTL_MS);
  return `${publicOrigin()}/v1/files/${userId}/${id}/made?exp=${exp}&sig=${sigOf(o.secret ?? secret(), userId, id, exp, "made")}`;
}

const MADE = /\/v1\/files\/([A-Za-z0-9_-]{1,64})\/([0-9a-f-]{36})\/made\?exp=\d+&sig=[\w-]+$/i;

export function madeIdOf(url: string): string | null {
  const m = url.startsWith(`${publicOrigin()}/`) ? MADE.exec(url) : null;
  return m && canLink(m[1]!, m[2]!) ? m[2]!.toLowerCase() : null;
}

export function freshLink(userId: string, url: string): string {
  const id = madeIdOf(url);
  return id && MADE.exec(url)![1] === userId ? madeFileUrl(userId, id) : url;
}

export const verifyMadeFile = (o: Parameters<typeof verifyFilePicture>[0]): boolean => verifyFilePicture(o, "made");

export function verifyFilePicture(o: { userId: string; id: string; exp: unknown; sig: unknown; now?: number; secret?: string }, what: "picture" | "made" = "picture"): boolean {
  if (!canLink(o.userId, o.id) || typeof o.exp !== "string" || typeof o.sig !== "string" || !/^\d{10,16}$/.test(o.exp)) return false;
  const exp = Number(o.exp);
  if (exp < (o.now ?? Date.now())) return false;
  const want = Buffer.from(sigOf(o.secret ?? secret(), o.userId, o.id, exp, what));
  const got = Buffer.from(o.sig);
  return want.length === got.length && timingSafeEqual(want, got);
}

const PAGE_PLACE = /^[0-9a-f-]{36}\/[0-9a-f]{16}-[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/i;
const pageSig = (s: string, place: string, exp: number): string => createHmac("sha256", s).update(`x0-page-file-v1\n${place}\n${exp}`).digest("base64url").slice(0, 43);

export function pageFileUrl(place: string, o: { ttlMs?: number; now?: number; secret?: string } = {}): string {
  const exp = stableExp(o.now ?? Date.now(), o.ttlMs ?? PICTURE_TTL_MS);
  return `${publicOrigin()}${PAGE_FILE_PATH}${place}?exp=${exp}&sig=${pageSig(o.secret ?? secret(), place, exp)}`;
}

export function verifyPageFile(place: string, exp: unknown, sig: unknown, o: { now?: number; secret?: string } = {}): boolean {
  if (!PAGE_PLACE.test(place) || typeof exp !== "string" || typeof sig !== "string" || !/^\d{10,16}$/.test(exp) || Number(exp) < (o.now ?? Date.now())) return false;
  const want = Buffer.from(pageSig(o.secret ?? secret(), place, Number(exp))), got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}
