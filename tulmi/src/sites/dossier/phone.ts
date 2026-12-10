/**
 * WHAT THE PHONE RUNS TO READ A PAGE OF A SITE FOR ITS DOSSIER (docs/sites.md "Knowing the site"; the phone's SiteView).
 *
 *   dossierRead(site, page)   the page read unseen: the server's own walk (src/sites/phone.ts READ_PAGE), with the map of the
 *                             site written above the words as history/phone.ts does, and on a home page the site's own search
 *   splitSearch(text, site)   the search block taken off the words, and its address only if it passes sites/known.ts
 *
 * THE PHONE GATHERS AND THE SERVER DECIDES. The search address is read off a GET form that holds a search box, on the
 * site's own host. It comes from a page on an untrusted phone, so splitSearch judges it again and keeps it only if it is
 * https, on the site, and holds "{q}" once.
 */
import { MAP_PLACES, NAV_END, NAV_START } from "../map.js";
import { READ_PAGE } from "../phone.js";
import { cleanSearchUrl } from "../known.js";
import type { DossierPage } from "./types.js";

export const SEARCH_START = "[x0-search]";
export const SEARCH_END = "[/x0-search]";

/** A page still drawing is asked for again, two seconds apart, at most this many times (only on a build that can wait). */
const WAITS = 4;

/**
 * The page as the server's reader reads it, with the places of the site first; a home page also carries the address of the
 * site's own search, found from the GET form that holds a search box.
 */
export function dossierRead(site: string, page: DossierPage, o: { wait?: boolean } = {}): string {
  return `(function () {
  // THE MAP OF THE SITE (sites/map.ts): this page's own links to their cart, addresses, returns, help and the rest.
  var nav = [];
  try { nav = (${MAP_PLACES})(${JSON.stringify(site)}); } catch (e) {}
  var r = ${READ_PAGE};
  // A BUILD THAT CAN WAIT (SITE_VIEW_WAIT): a page draws its words a moment after it loads, so until it has some this asks to be read again.
  if (${o.wait ? "true" : "false"}) {
    window.__x0reads = (window.__x0reads || 0) + 1;
    if (String(r.text || "").length < 200 && window.__x0reads <= ${WAITS}) return { wait: true };
  }
  var SITE = ${JSON.stringify(site)};
  var NAMES = /^(?:q|query|search|k|keyword|keywords|s|searchterm)$/i;
  // THE SITE'S OWN SEARCH (home page only): a GET form with a search box, its action on the site, with that box's name and {q}.
  var found = "";
  if (${page === "home" ? "true" : "false"}) {
    try {
      var forms = document.querySelectorAll("form");
      for (var i = 0; i < forms.length && !found; i++) {
        var f = forms[i];
        if (String(f.getAttribute("method") || "get").toLowerCase() !== "get") continue;
        var box = f.querySelector("input[type=search]");
        if (!box) {
          var ins = f.querySelectorAll("input");
          for (var j = 0; j < ins.length && !box; j++) {
            if (String(ins[j].getAttribute("type") || "text").toLowerCase() === "text" && NAMES.test(String(ins[j].getAttribute("name") || ""))) box = ins[j];
          }
        }
        var name = box ? String(box.getAttribute("name") || "") : "";
        if (!name) continue;
        var u = new URL(f.getAttribute("action") || location.href, location.href);
        var h = u.hostname.toLowerCase();
        if (u.protocol !== "https:" || !(h === SITE || h.slice(-SITE.length - 1) === "." + SITE)) continue;
        found = u.origin + u.pathname + "?" + encodeURIComponent(name) + "={q}";
      }
    } catch (e) {}
  }
  if (found) r.text = ${JSON.stringify(SEARCH_START)} + "\\n" + found + "\\n" + ${JSON.stringify(SEARCH_END)} + "\\n" + (r.text || "");
  if (nav.length) r.text = ${JSON.stringify(NAV_START)} + "\\n" + nav.join("\\n") + "\\n" + ${JSON.stringify(NAV_END)} + "\\n" + (r.text || "");
  r.text = String(r.text || "").slice(0, 20000);
  return r;
})()`;
}

/** The search block the phone's read wrote, taken off the words; its address is kept only if it is a good one for this site. */
export function splitSearch(text: string, site: string): { text: string; searchUrl?: string } {
  const a = text.indexOf(SEARCH_START), b = text.indexOf(SEARCH_END);
  if (a < 0 || b < a) return { text };
  const line = text.slice(a + SEARCH_START.length, b).split("\n").map((x) => x.trim()).find(Boolean);
  const searchUrl = cleanSearchUrl(site, line);
  return { text: (text.slice(0, a) + text.slice(b + SEARCH_END.length).replace(/^\n/, "")).trim(), ...(searchUrl ? { searchUrl } : {}) };
}
