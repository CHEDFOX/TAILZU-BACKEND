/**
 * A PAGE THE PHONE'S CRASH GUARD HELD BACK, DRAWN ANYWAY.
 *
 * The app has a crash guard: when two launches in a row die while a screen is being drawn, the phone writes that screen's id
 * on its own "off" list and from then on draws the screen's root `fallback` instead of the screen. A page with no root
 * fallback drew nothing, so the app could open onto a blank white page (it happened with bots.talk, the page the app opens on).
 *
 * The phone tells every screen request what it has held back (`capabilities.off`), and it draws a held-back screen's root
 * fallback with the same renderer and the same context as the screen itself. So for a page that states no `needs`, the page's
 * own tree as its own fallback is the page: it is drawn exactly as usual. That is what drawHeldBack does, on the server, so
 * it reaches every build that is installed.
 *
 * The cost, plainly: this takes the guard's protection away for our own pages, on purpose. A page that really did take the
 * app down would be drawn again. We accept that because our pages are plain trees that every build draws, and the guard was
 * blaming the opening page for launches that died of something else. The server's own switch (`sdui.off` with a fallback) is
 * still there for a page that has to be taken down.
 *
 * Only a phone that says it held the page back gets the doubled tree; everyone else's answer is byte for byte what it was.
 * A page that has a fallback of its own keeps it, and a page that states `needs` (blocks, templates, rules) is drawn through a
 * different path on the phone, where its bare tree would not draw right, so it is left as it is.
 * Wired in routes/app/appScreens.ts, after the screen is localized and under control.
 */
import type { ScreenResponse } from "../../../../shared/types/sdui.js";

const MAX_IDS = 8;
const MAX_ID_LENGTH = 64;

/** The screen ids a phone says it held back: `capabilities.off`, read defensively. */
export function heldBack(off: unknown): string[] {
  if (!Array.isArray(off)) return [];
  return off.slice(0, MAX_IDS).filter((id): id is string => typeof id === "string" && id.length > 0 && id.length <= MAX_ID_LENGTH);
}

/** The screen as it is sent to a phone that held it back: its own tree as its root's fallback. */
export function drawHeldBack<T extends ScreenResponse>(screen: T, off: unknown): T {
  const id = screen.screenId;
  if (typeof id !== "string" || !id || !heldBack(off).includes(id)) return screen;
  const root = screen.root;
  if (!root || typeof root !== "object") return screen;
  if (root.fallback !== undefined && root.fallback !== null) return screen;
  const needs = (screen as { needs?: unknown }).needs;
  if (needs !== undefined && !(Array.isArray(needs) && needs.length === 0)) return screen;
  return { ...screen, root: { ...root, fallback: root } };
}
