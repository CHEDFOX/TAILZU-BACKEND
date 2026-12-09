/**
 * Which route the iPhone keyboard's mic key takes, as two flags in its config (docs/keyboard-web-mic.md):
 *
 *   kb.mic.route    "app" (today: the key opens the app to arm Flow) or "page" (record inside the keyboard through the page at
 *                   kb.mic.pageUrl, GET /v1/keyboard/mic-page)
 *   kb.mic.pageUrl  only with "page"
 *
 * "page" needs: an iPhone keyboard of build K46 or newer, KEYBOARD_WEB_MIC on, the account on KEYBOARD_WEB_MIC_USERS when that
 * list has any name in it, and our own public origin to be api.x0bot.com (the only host the keyboard will load a page from;
 * while the domain move keeps the server on another name the keyboard would refuse the page, so the flag stays "app").
 * Anything else is "app" with no pageUrl, which is what every keyboard did before.
 */
import { getConfig } from "../../config.js";
import { publicOrigin } from "../../media/link.js";

/** The first keyboard build that knows the page route (iOS SDUIRenderer.buildStamp). */
export const WEB_MIC_MIN_BUILD = 46;
/** The one host the keyboard will load the page from (TulmiMicSurface.allowedHost). */
const PAGE_HOST = "api.x0bot.com";
export const MIC_PAGE_PATH = "/v1/keyboard/mic-page";

export function webMicAllowed(userId?: string): boolean {
  if (!getConfig().KEYBOARD_WEB_MIC) return false;
  const only = String(getConfig().KEYBOARD_WEB_MIC_USERS ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  return !only.length || (!!userId && only.includes(userId));
}

export function micRouteFlags(
  platform: "ios" | "android",
  kbBuild: number | undefined,
  userId?: string,
): Record<string, string> {
  if (platform !== "ios" || (kbBuild ?? 0) < WEB_MIC_MIN_BUILD || !webMicAllowed(userId)) return { "kb.mic.route": "app" };
  const origin = publicOrigin();
  let host = "";
  try { host = new URL(origin).host.toLowerCase(); } catch { /* not a URL: stays on the app route */ }
  if (host !== PAGE_HOST) return { "kb.mic.route": "app" };
  return { "kb.mic.route": "page", "kb.mic.pageUrl": origin + MIC_PAGE_PATH };
}
