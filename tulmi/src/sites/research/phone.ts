/**
 * WHAT THE PHONE RUNS ON A SITE'S SEARCH RESULTS, UNSEEN (docs/site-research.md; the phone's SiteView in "read" mode).
 *
 *   searchRead(site, o)   the search page, read: the server's own walk (src/sites/phone.ts READ_PAGE), with the links to
 *                         the results and the pictures on it written above the words, as the orders read does
 *
 * WHY IT WAITS. A search page draws its results a moment after it loads. On a build that can wait (SITE_VIEW_WAIT) the
 * read answers `{ wait: true }`, at most seven times, until the page shows amounts of money, says there are no results, or
 * shows a sign-in; then it answers with whatever is there. A build that cannot wait reads once, after its own settle.
 *
 * THE LINKS ARE ONLY THE SITE'S OWN: https, on the site's host, with words a person would read as a name (6 to 160
 * characters), the catalog's product or restaurant pages first. The model that reads the page is shown their words and
 * never an address (candidates.ts); the address is picked in code. The whole expression stays under the phone's limit of
 * 20,000 characters, or the node would draw nothing.
 */
import { catalogFor } from "../catalog.js";
import { READ_PAGE } from "../phone.js";
import { imageHosts } from "../history/pictures.js";

export function searchRead(site: string, o: { wait?: boolean } = {}): string {
  const path = catalogFor(site)?.placePath ?? "";
  return `(function () {
  var r = ${READ_PAGE};
  if (${o.wait ? "true" : "false"}) {
    window.__x0reads = (window.__x0reads || 0) + 1;
    var t0 = String(r.text || "");
    var amounts = (t0.match(/(?:₹|rs\\.?\\s?)\\s?\\d/gi) || []).length;
    var ready = amounts >= 3
      || /\\b(?:no results?|no (?:items|products|dishes|restaurants) found|did not match|didn.?t match|nothing found|0 results)\\b/i.test(t0)
      || /\\b(?:log ?in|sign ?in|enter (?:your )?(?:phone|mobile)|otp)\\b/i.test(t0.slice(0, 600));
    if (!ready && window.__x0reads <= 7) return { wait: true };
  }
  var SITE = ${JSON.stringify(site)}, PATH = ${JSON.stringify(path)};
  var seen = {}, first = [], rest = [], size = 0;
  var as = document.querySelectorAll("a[href]");
  for (var i = 0; i < as.length && first.length + rest.length < 200; i++) {
    var a = as[i], u;
    try { u = new URL(String(a.href || "")); } catch (e) { continue; }
    var h = u.hostname.toLowerCase();
    if (u.protocol !== "https:" || !(h === SITE || h.slice(-SITE.length - 1) === "." + SITE)) continue;
    var t = String(a.innerText || a.getAttribute("aria-label") || "").replace(/\\s+/g, " ").trim();
    if (t.length < 6 || t.length > 160) continue;
    var clean = u.origin + u.pathname + u.search;
    if (clean.length > 300 || seen[clean]) continue;
    seen[clean] = 1;
    var line = t.replace(/\\t/g, " ") + "\\t" + clean;
    (PATH && u.pathname.indexOf(PATH) >= 0 ? first : rest).push(line);
  }
  var lines = [];
  var all = first.concat(rest);
  for (var l = 0; l < all.length && lines.length < 60 && size < 9000; l++) { lines.push(all[l]); size += all[l].length + 1; }
  var HOSTS = ${JSON.stringify(imageHosts(site))};
  var pics = [], seenPic = {}, psize = 0;
  var imgs = document.querySelectorAll("img");
  for (var j = 0; j < imgs.length && pics.length < 60 && psize < 6000; j++) {
    var im = imgs[j], src = String(im.currentSrc || im.src || "");
    if (src.indexOf("https://") !== 0 || src.length > 500 || seenPic[src]) continue;
    var host = ""; try { host = new URL(src).hostname.toLowerCase(); } catch (e) { continue; }
    var ok = false; for (var q = 0; q < HOSTS.length; q++) { if (host === HOSTS[q] || host.slice(-HOSTS[q].length - 1) === "." + HOSTS[q]) ok = true; }
    if (!ok) continue;
    var r0 = im.getBoundingClientRect(); if (r0.width < 24 || r0.height < 24) continue;
    var said = String(im.getAttribute("alt") || im.getAttribute("title") || "").trim();
    var up = im.parentElement;
    for (var k = 0; k < 4 && up && said.length < 3; k++) { said = String(up.innerText || "").trim(); up = up.parentElement; }
    said = said.split("\\n")[0].replace(/\\t/g, " ").slice(0, 100);
    if (!said) continue;
    seenPic[src] = 1;
    var pl = said + "\\t" + src;
    pics.push(pl); psize += pl.length + 1;
  }
  var head = "";
  if (lines.length) head += "[x0-links]\\n" + lines.join("\\n") + "\\n[/x0-links]\\n";
  if (pics.length) head += "[x0-images]\\n" + pics.join("\\n") + "\\n[/x0-images]\\n";
  r.text = (head + String(r.text || "").slice(0, Math.max(0, 20000 - head.length))).slice(0, 20000);
  return r;
})()`;
}
