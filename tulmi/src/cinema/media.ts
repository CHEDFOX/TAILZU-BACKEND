/**
 * THE CINEMA BOT'S FILES: where each picture, still, take and film is kept, and the links the apps open them by.
 *
 * Keys. Everything a person's films and pictures make is a blob (media/blob.ts) under u/<person>/cinema/: films/<film>/<name>,
 * pictures/<id>.<ext>, cast/<key>-<n>.<ext>. A key is only ever made here, from ids we made, so it always passes the blob store's check.
 *
 * Links. A screen shows a still or plays a film through a link of ours, signed and short-lived (`signMedia`), never the storage's own
 * address: /v1/cinema/media/<key>?exp=<ms>&sig=<hmac>. The signature covers the key and the expiry, with CINEMA_MEDIA_SECRET, or a secret
 * made when the server starts when that is not set (a link then lasts until the next restart, which is enough: the screens make new links
 * each time they are drawn). The route (routes/bots/cinema.ts) checks the signature and streams the blob; the link names the person's own
 * folder, so a link is only ever to what its signature was made for.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { getConfig } from "../config.js";
import { stableExp } from "../media/link.js";

// Two shapes, one bot. The film half keeps its work under u/<person>/cinema/; the 3D half keeps a CREATION under
// c/<person>/<creation>/v<n>/ (scene/ports.ts), where the version is part of the key so one never writes over the one
// before it. Both are a person's own folder with their id in the same place, which is what ownerOfKey reads, so one
// signed link serves both and neither can name anybody else's file.
const KEY_RE = /^(?:u\/[A-Za-z0-9_-]{1,80}\/cinema|c\/[A-Za-z0-9_-]{1,80})\/[A-Za-z0-9._\-/]{1,200}$/;
export const LINK_TTL_MS = 24 * 3_600_000;
export const MEDIA_PATH = "/v1/cinema/media/";

const EXT: Record<string, string> = {
  "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/svg+xml": "svg", "video/mp4": "mp4", "audio/mpeg": "mp3", "audio/flac": "flac", "text/plain": "srt", "application/x-subrip": "srt", "text/vtt": "vtt", "video/x-matroska": "mkv", "model/gltf-binary": "glb", "image/x-exr": "exr", "application/json": "json",
};
export const extOf = (type: string): string => EXT[type] ?? "bin";
export const typeOfKey = (key: string): string => {
  const ext = key.slice(key.lastIndexOf(".") + 1);
  return Object.entries(EXT).find(([, e]) => e === ext)?.[0] ?? "application/octet-stream";
};

const safe = (s: string): string => s.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 80) || "x";

export const filmKey = (userId: string, filmId: string, name: string, type: string): string => `u/${safe(userId)}/cinema/films/${safe(filmId)}/${safe(name)}.${extOf(type)}`;
export const pictureKey = (userId: string, id: string, type: string): string => `u/${safe(userId)}/cinema/pictures/${safe(id)}.${extOf(type)}`;
export const castKey = (userId: string, key: string, n: string, type: string): string => `u/${safe(userId)}/cinema/cast/${safe(key)}-${safe(n)}.${extOf(type)}`;

/** One file of a dub (cinema/dub): its takes, samples, stems, shots and what the person gets. */
/** One file of a subtitle job (cinema/subs): the sound the recogniser heard, the subtitle files, the subtitled videos. */
export const subsKey = (userId: string, jobId: string, name: string, type: string): string => `u/${safe(userId)}/cinema/subtitles/${safe(jobId)}/${safe(name)}.${extOf(type)}`;

/** One file of an edit project (cinema/edit): each version, and the work between two edits. */
export const editKey = (userId: string, editId: string, name: string, type: string): string => `u/${safe(userId)}/cinema/edits/${safe(editId)}/${safe(name)}.${extOf(type)}`;

/** One file of a recipe's own (cinema/recipes): the picture its look comes from, a film's sheets, a logo its edits place. */
export const recipeKey = (userId: string, recipeId: string, name: string, type: string): string => `u/${safe(userId)}/cinema/recipes/${safe(recipeId)}/${safe(name)}.${extOf(type)}`;

export const dubKey = (userId: string, dubId: string, name: string, type: string): string => `u/${safe(userId)}/cinema/dubs/${safe(dubId)}/${safe(name)}.${extOf(type)}`;

/** One stretch's small picture in a watch check's filmstrip (cinema/watch). */
export const watchKey = (userId: string, checkId: string, k: number): string => `u/${safe(userId)}/cinema/watch/${safe(checkId)}/w${Math.max(0, Math.floor(k))}.jpg`;

/** A picture kept of a video call (botsBots/callKeep.ts). It is under this folder because the signed links and the bucket's rules are this folder's. */
export const callPicKey = (userId: string, callId: string, n: number): string => `u/${safe(userId)}/cinema/calls/${safe(callId)}/p${Math.max(0, Math.floor(n))}.jpg`;
export const isCallPicKey = (key: string): boolean => /^u\/[A-Za-z0-9_-]{1,80}\/cinema\/calls\/[A-Za-z0-9_-]{1,80}\/p\d{1,4}\.jpg$/.test(key);

export const isCinemaKey = (key: string): boolean => KEY_RE.test(key) && !key.includes("..");
/** Whose folder a key is in. */
export const ownerOfKey = (key: string): string | null => (isCinemaKey(key) ? key.split("/")[1]! : null);

let processSecret: string | null = null;
function secret(): string {
  const set = getConfig().CINEMA_MEDIA_SECRET;
  if (set) return set;
  processSecret ??= randomBytes(32).toString("hex");
  return processSecret;
}

const sigOf = (key: string, exp: number, s: string): string => createHmac("sha256", s).update(`x0-cinema-media-v1\n${key}\n${exp}`).digest("base64url").slice(0, 43);

/** A signed path to one of the person's files. */
export function signMedia(key: string, o: { ttlMs?: number; now?: number; secret?: string } = {}): string {
  const exp = stableExp(o.now ?? Date.now(), o.ttlMs ?? LINK_TTL_MS);
  return `${MEDIA_PATH}${key}?exp=${exp}&sig=${sigOf(key, exp, o.secret ?? secret())}`;
}

export function verifyMedia(key: string, exp: string | undefined, sig: string | undefined, o: { now?: number; secret?: string } = {}): boolean {
  if (!isCinemaKey(key) || !exp || !sig || !/^\d{10,16}$/.test(exp)) return false;
  const e = Number(exp);
  if (e < (o.now ?? Date.now())) return false;
  const want = Buffer.from(sigOf(key, e, o.secret ?? secret()));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}

/**
 * THE EDITOR'S PACKAGE'S LINK (cinema/handoff). A browser opens it, so it is a signed link like a file's: /v1/cinema/pack/<key>?exp=&sig=,
 * where the key names the film's package inside its owner's folder (nothing is stored there: it is only a name the signature covers, and
 * the route reads the owner and the film out of it). Its signature is made for packages alone, so a file's link never opens one nor the
 * other way about.
 */
export const PACK_PATH = "/v1/cinema/pack/";
export const packKey = (userId: string, filmId: string): string => `u/${safe(userId)}/cinema/films/${safe(filmId)}/package.zip`;

/** Whose film a package key is for, or null when it is not one. */
export function filmOfPackKey(key: string): { owner: string; film: string } | null {
  const m = /^u\/([A-Za-z0-9_-]{1,80})\/cinema\/films\/([A-Za-z0-9_-]{1,80})\/package\.zip$/.exec(key);
  return m ? { owner: m[1]!, film: m[2]! } : null;
}

const packSigOf = (key: string, exp: number, s: string): string => createHmac("sha256", s).update(`x0-cinema-pack-v1\n${key}\n${exp}`).digest("base64url").slice(0, 43);

export function signPack(userId: string, filmId: string, o: { ttlMs?: number; now?: number; secret?: string } = {}): string {
  const key = packKey(userId, filmId);
  const exp = (o.now ?? Date.now()) + (o.ttlMs ?? LINK_TTL_MS);
  return `${PACK_PATH}${key}?exp=${exp}&sig=${packSigOf(key, exp, o.secret ?? secret())}`;
}

export function verifyPack(key: string, exp: string | undefined, sig: string | undefined, o: { now?: number; secret?: string } = {}): boolean {
  if (!filmOfPackKey(key) || !exp || !sig || !/^\d{10,16}$/.test(exp)) return false;
  const e = Number(exp);
  if (e < (o.now ?? Date.now())) return false;
  const want = Buffer.from(packSigOf(key, e, o.secret ?? secret()));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}
