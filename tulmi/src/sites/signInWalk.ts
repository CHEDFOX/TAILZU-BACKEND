/**
 * A SITE LOOKED OVER FOR ITS SIGN-IN, IN THE SERVER'S OWN BROWSER (docs/sites.md "Any site, looked at first").
 *
 *   walkToSignIn(site, hold, { also })   where it signs people in; that it does not; that no site is there; or null, where this look could not tell
 *
 * Most sites draw their pages with scripts, so what the plain page says (signInFind.ts) is not all there is to see. This opens the site as a phone
 * would and goes the way the phone goes, with the phone's own two scripts (phone.ts): what kind of page is this, and press its "Sign in".
 *
 * "THERE IS NO SIGN-IN" IS SAID ONLY OF A PAGE SEEN WHOLE. It has drawn itself, with enough on it to be a site's; its menu has been opened; and
 * no button, link or icon on it, shown or kept in a menu, spoke of signing in or of an account, on any look, for some seconds. A page that turns a
 * server away says nothing of the site. Anything less is "could not tell", and the person's own phone looks.
 *
 * A stranger's visit: nothing of anybody's is in it, nothing is typed, and nothing is pressed but the way to a sign-in.
 */
import type { HeldPage } from "../web/browser/types.js";
import { ownName } from "./ownName.js";
import { nothingIn, wallIn, type Nothing } from "./pageSays.js";
import { FIND_LOGIN, pageShape } from "./phone.js";
import { lean, SIGN_IN_JS } from "./signInWords.js";

export type SiteHold = (o: { url: string; viewport?: { width: number; height: number }; unseen?: boolean }) => Promise<HeldPage>;
export type Walked = { is: "signin"; url: string } | { is: "none" } | { is: "nothing"; why: Nothing };

const MOST_MS = 16_000, EVERY_MS = 700;
/** How long a page has to have stood there, saying nothing of a sign-in, before it is said that it has none. */
const QUIET_MS = 5_000;
/** The least of a page that is a site's, and not one still being drawn; one with less on it is given twice as long to draw the rest. */
const LEAST_WORDS = 120, LEAST_CONTROLS = 3, FEWEST_WORDS = 40;

/**
 * What is on the page now: its words, how much there is to press, and `hint`: whether anything on it, seen or not, speaks of an account. That is
 * words ("Min side"), an icon ("User menu"), or an address ("id.posten.no"). `asks`: it is a page that asks something first,
 * which country they are in or to press its one button ("Continue shopping"), and not the site yet.
 */
export const ON_PAGE = lean(`(function () {
  ${SIGN_IN_JS}
  var ACCOUNT = /\\b(my |your )?(account|profile|user menu|dashboard|members? area|my page|portal)\\b|^(mein konto|mi cuenta|minha conta|mon (compte|espace)|il mio account|hesabım|akun|min sid[ea]|mina sidor|mijn .{0,20}|mypage|マイページ|마이페이지)$|кабинет|кабінет|аккаунт|авториза|[會会][員员]|회원|สมาชิก|บัญชี/i;
  var hint = false, n = 0, places = 0, buttons = 0, me = location.hostname.split(".").slice(-2).join(".");
  Array.prototype.slice.call(document.querySelectorAll("a,button,[role=button],[role=link],[role=menuitem],input,li,span,div,p")).forEach(function (c) {
    var pressable = /^(A|BUTTON|INPUT)$/.test(c.tagName) || c.getAttribute("role");
    if (pressable) { n++; if (c.tagName !== "A") buttons++; } else if (hint || c.childElementCount > 1 || (c.textContent || "").length > 40) return;
    var l = tidy(c.innerText || c.textContent || c.value || "").slice(0, 60), said = tidy(c.getAttribute("aria-label") || c.getAttribute("title") || "").slice(0, 60), u = null;
    if (c.tagName === "A") try { u = new URL(c.href, location.href); } catch (e) {}
    if (u && /^\\/[a-z]{2}([\\/_-][a-z]{2})?\\/?$/i.test(u.pathname)) places++;
    if (hint || otherDoor(l) || otherDoor(said) || (u && (otherDoor(u.href) || about(u.pathname)))) return;
    var i = pressable ? c.querySelector("img,svg,i,span") : null, drawn = pressable ? [c.id, c.className, i && i.getAttribute("class"), i && i.getAttribute("src"), i && i.getAttribute("alt")].join(" ").replace(/([a-z])([A-Z])/g, "$1 $2") : "";
    hint = saysIn(l) || saysIn(said) || byOther(l) || !!(pressable && (l.length < 30 && ACCOUNT.test(l) || ACCOUNT.test(said) || /(^|[^a-z])(user|profile|account|log-?in|sign-?in)([^a-z]|$)/i.test(drawn)))
      || !!(u && (inAddress(u.pathname) || /^\\/(my-?)?(account|profile)s?\\/?$/i.test(u.pathname) || (u.hostname.slice(-me.length) === me && /^(my-?)?(accounts?|log-?in|sign-?in|auth|sso|identity|idp?|members?|customers?|app|portal|dashboard|console)\\./i.test(u.hostname))))
      || (c.tagName === "INPUT" && /^(password|tel)$/.test(c.type));
  });
  // An icon of a person that is only a picture, with nothing round it that says it can be pressed.
  hint = hint || Array.prototype.slice.call(document.querySelectorAll("img,svg")).some(function (c) { return /(^|[^a-z])(profile|user|account)[-_ ]?(icon|btn|button)|icons?[-_ \/](profile|user|account)/i.test([c.id, c.getAttribute("class"), c.getAttribute("src"), c.getAttribute("alt")].join(" ")); });
  return { url: location.href, title: document.title || "", text: String((document.body && document.body.innerText) || "").replace(/\\s+/g, " ").trim().slice(0, 4000), n: n, hint: hint, asks: (places >= 8 && places * 3 > n) || (n < 12 && buttons > 0), ready: document.readyState === "complete" };
})()`);

interface OnPage { url: string; title: string; text: string; n: number; hint: boolean; asks: boolean; ready: boolean }
interface Shape { url: string; signIn: boolean }
const hostOf = (u: string): string => { try { return new URL(u).hostname.toLowerCase(); } catch { return ""; } };

export async function walkToSignIn(site: string, hold: SiteHold, o: {
  /** Addresses that answered without saying what they are: a sign-in some sites keep where no page of theirs leads to it. */
  also?: readonly string[]; now?: () => number; sleep?: (ms: number) => Promise<void>;
} = {}): Promise<Walked | null> {
  const now = o.now ?? Date.now, sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => { setTimeout(r, ms); }));
  const page = await hold({ url: `https://${site}/`, unseen: true });
  const own = (url: string): boolean => ownName(hostOf(url)) === ownName(site);
  try {
    const until = now() + MOST_MS, asked = new Set<string>();
    let quietFrom = 0, spoke = false, whole = false;
    while (now() < until) {
      await sleep(EVERY_MS);
      const s = (await page.run(pageShape(site))) as Shape | null | undefined;
      // Its own sign-in, or another company's that it sent us on to: either way there is one.
      if (s?.signIn) return own(s.url) ? { is: "signin", url: s.url } : asked.size ? { is: "signin", url: `https://${site}/` } : null;
      const at = (await page.run(ON_PAGE)) as OnPage | undefined;
      if (!at?.ready) { quietFrom = 0; continue; }
      if (!own(at.url)) return null;
      if (wallIn(at)) { if (now() + 8_000 > until) return null; continue; }
      const why = nothingIn({ site, url: at.url, status: 200, html: `<title>${at.title.replace(/</g, "")}</title>${at.text.replace(/</g, "")}` });
      if (why && at.n < 12) return { is: "nothing", why };
      if (at.hint || at.asks) spoke = true;
      const here = at.url.split("#")[0]!;
      if (!asked.has(here)) { asked.add(here); await page.run(FIND_LOGIN); }
      if (spoke || at.text.length < FEWEST_WORDS || /^(?:loading|please wait)/i.test(at.text)) { quietFrom = 0; continue; }
      quietFrom ||= now();
      if (now() - quietFrom >= QUIET_MS * (at.text.length < LEAST_WORDS || at.n < LEAST_CONTROLS ? 2 : 1)) { whole = true; break; }
    }
    // Something on it spoke of an account and nothing came of it, or it never showed itself: not ours to say.
    if (spoke || !whole) return null;
    for (const url of (o.also ?? []).slice(0, 2)) {
      await page.run(`location.href=${JSON.stringify(url)}`);
      for (let i = 0; i < 5; i++) {
        await sleep(EVERY_MS);
        const s = (await page.run(pageShape(site))) as Shape | null | undefined;
        if (s?.signIn) return own(s.url) ? { is: "signin", url: s.url } : { is: "signin", url: `https://${site}/` };
      }
    }
    return { is: "none" };
  } finally { await page.close().catch(() => undefined); }
}
