/**
 * WHICH DESKTOP BUILD IS CURRENT, read from what was actually published.
 *
 * The desktop-build workflow sends each installer to this server with its
 * version (deploy/receive-download.sh), and the receiver writes the version
 * beside the file: downloads/Tailzu-Setup.exe.version and so on. So the
 * moment a build lands, every older install on that OS is told — in the
 * window, as a card, and by the tray's notification — with no number to
 * remember to raise and no deploy.
 *
 * Per OS, because the three are built and published separately: a Windows
 * release must not tell a Mac there is an update it cannot download yet.
 *
 * AND PER macOS. The Mac's main build says which macOS it needs (Tailzu.dmg.needs), and the same release for older Macs
 * is beside it (older/Tailzu.dmg). An installed copy swaps in whatever it is given, so a build its Mac cannot open would
 * be the end of the app there: a Mac is given the main build only when it says it can open it. One that says nothing is
 * a copy from before it was asked, on any Mac at all: it gets the build for older ones, which opens everywhere and says.
 */
import fs from "node:fs";
import path from "node:path";

export type DesktopOs = "mac" | "windows" | "linux";

/** The desktop release every OS has at least, for an OS whose installer was
 *  published before versions were recorded beside it. */
export const DESKTOP_LATEST = "0.2.1";

const FILES: Record<DesktopOs, string> = {
  windows: "Tailzu-Setup.exe",
  mac: "Tailzu.dmg",
  linux: "Tailzu.AppImage",
};

/** Where the site serves the installers from. */
const SITE_ORIGIN = "https://x0bot.com";

/**
 * The last desktop build whose updater takes a build only from tailzu.space (its updater.js trusts no other host,
 * and follows no redirect off it). Its in-app update is offered there: tailzu.space keeps serving /downloads/* through
 * the site's proxy, never redirected (docs/domain-x0bot.md). Every later build trusts x0bot.com too.
 */
export const LAST_TAILZU_ONLY_BUILD = "0.4.4";
const LEGACY_SITE_ORIGIN = "https://tailzu.space";

/** "darwin", "win32", "mac", "windows", "Windows_NT" … → one of three. */
export function desktopOs(os: unknown): DesktopOs | null {
  const o = String(os ?? "").toLowerCase();
  if (!o) return null;
  if (o === "mac" || o === "darwin" || o.startsWith("mac")) return "mac";
  if (o.startsWith("win")) return "windows";
  if (o === "linux") return "linux";
  return null;
}

/** -1, 0 or 1, by dotted number. "0.2.10" is newer than "0.2.9". */
function compareVersions(a: string, b: string): number {
  const pa = String(a).split("."), pb = String(b).split(".");
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = parseInt(pa[i] ?? "0", 10) || 0, y = parseInt(pb[i] ?? "0", 10) || 0;
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,6}$/;
const SHA512 = /^[a-f0-9]{128}$/;
const MACOS = /^\d{1,2}(\.\d{1,2}){0,2}$/;
/** The Mac's build for systems the main one no longer opens on (deploy/receive-download.sh). */
const OLDER_MAC = "older/Tailzu.dmg";
/** …and where it is fetched from: the website passes on Tailzu.dmg and no folder (routes/app/staticFiles.ts). */
const OLDER_MAC_AT = "Tailzu.dmg?older=1";

export interface Published {
  version: string;
  sha512: string;
  /** The macOS the build needs; "" when it opens on any the app has supported. */
  needs: string;
  /** Its address under /downloads/. */
  at: string;
}
const cache = new Map<string, { at: number; rel: Published }>();
const TTL_MS = 60_000;

function downloadsDir(): string {
  return process.env.DOWNLOADS_DIR || "/data/downloads";
}

/** What is beside one installer: its version, its SHA-512 and the macOS it needs (receive-download.sh writes them). */
function readPublished(file: string, now: number): Published {
  const hit = cache.get(file);
  if (hit && now - hit.at < TTL_MS) return hit.rel;
  const read = (ext: string, ok: RegExp) => {
    try {
      const v = fs.readFileSync(path.join(downloadsDir(), `${file}.${ext}`), "utf8").trim().toLowerCase();
      return ok.test(v) ? v : "";
    } catch { return ""; }
  };
  const at = file === OLDER_MAC ? OLDER_MAC_AT : file;
  const rel = { version: read("version", VERSION), sha512: read("sha512", SHA512), needs: read("needs", MACOS), at };
  cache.set(file, { at: now, rel });
  return rel;
}

/**
 * What was published for this OS, `osVersion` being the macOS asking ("" or missing when it did not say): the build that
 * Mac can open. "" for a version or a checksum that was not recorded, and for both when nothing out opens there.
 */
export function publishedRelease(os: DesktopOs, osVersion?: unknown, now = Date.now()): Published {
  const main = readPublished(FILES[os], now);
  if (os !== "mac" || !main.needs) return main;
  const has = String(osVersion ?? "").trim();
  if (MACOS.test(has) && compareVersions(has, main.needs) >= 0) return main;
  return readPublished(OLDER_MAC, now);
}

/** Forget what was read, so a test (or a publish) is seen at once. */
export function resetPublishedVersions(): void {
  cache.clear();
}

export interface DesktopUpdate {
  version: string;
  /** The installer itself, not the page: one click and it downloads. */
  url: string;
  /**
   * The installer's SHA-512, when it was recorded. A build that installs its
   * own update checks the download against it, and is offered that only when
   * there is one to check against.
   */
  sha512?: string;
}

/**
 * The update this install should be offered, or null.
 *
 * Needs both halves: a build that says which version it is, and a published
 * version for its OS. A build that says nothing is not guessed at.
 */
export function updateFor(appVersion: unknown, os: unknown, fallbackLatest = "", osVersion?: unknown): DesktopUpdate | null {
  const o = desktopOs(os);
  const current = String(appVersion ?? "").trim();
  if (!o || !VERSION.test(current)) return null;
  const rel = publishedRelease(o, osVersion);
  const latest = rel.version || (VERSION.test(fallbackLatest) ? fallbackLatest : "");
  if (!latest || compareVersions(current, latest) >= 0) return null;
  // The checksum belongs to the published file, so it only stands for the
  // version that was published with it — never for the fallback number.
  const sha512 = rel.version === latest && rel.sha512 ? rel.sha512 : undefined;
  const origin = compareVersions(current, LAST_TAILZU_ONLY_BUILD) <= 0 ? LEGACY_SITE_ORIGIN : SITE_ORIGIN;
  return { version: latest, url: `${origin}/downloads/${rel.at}`, ...(sha512 ? { sha512 } : {}) };
}

/** X0 Bot's page in the Microsoft Store app, where its own Update button is. */
export const STORE_PRODUCT_URL = "ms-windows-store://pdp/?ProductId=9N3GX0XHQ7MX";

/**
 * THE UPDATE A MICROSOFT STORE INSTALL HAS WAITING, as that install reports it: the version the Store holds for it,
 * when the window says it can put it in from the card ("DeskStoreUpdate") and it is newer than the build asking.
 *
 * Not the site's latest: the Store certifies each build a couple of hours after the site has it, and a Store copy can
 * only be offered what the Store really has. The window says so only when the Store will not put it in by itself
 * (its automatic updates are off, or the network is metered); otherwise the copy updates itself and no card is needed.
 *
 * AND WHEN IT SAYS NOTHING, THE STORE'S OWN CATALOG (storeCatalog.ts, `published`): no Store install could ever say, its
 * check refused for want of a package identity, so each stayed on the build it was installed with and saw no card. A
 * build older than the one the Store has published is offered it; read only for a window that can show the card.
 */
export function storeUpdateFor(appVersion: unknown, ready: unknown, can: ReadonlySet<string> | undefined, published?: () => string): string | null {
  if (!can?.has("DeskStore") || !can.has("DeskStoreUpdate")) return null;
  const current = String(appVersion ?? "").trim();
  const said = String(ready ?? "").trim();
  const next = said || (published ? String(published() ?? "").trim() : "");
  if (!VERSION.test(current) || !VERSION.test(next) || compareVersions(current, next) >= 0) return null;
  return next;
}

/** The direct installer link for this OS, for the tray's notification. */
export function installerUrl(os: unknown, osVersion?: unknown): string | null {
  const o = desktopOs(os);
  return o ? `${SITE_ORIGIN}/downloads/${publishedRelease(o, osVersion).at}` : null;
}
