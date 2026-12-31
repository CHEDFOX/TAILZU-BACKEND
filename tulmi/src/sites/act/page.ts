/**
 * THE LOOK: WHAT THE PHONE TELLS OF A PAGE WHILE X0 WORKS THERE (docs/site-act.md; the phone's SiteView in "act" mode).
 *
 *   LOOK         the page as somebody looking at it would tell it: its words in order, with everything that can be pressed, typed in or
 *                picked written where it stands and numbered ("Blue shirt ₹499 [12 button Cancel item]"). What is open on top of the
 *                page (a drawer, a dialog) comes first. This is what the model reads
 *   pageOf(raw)  what came back, checked and cut to size: the page wrote it, so nothing in it is trusted
 *
 * THE WHOLE PAGE, AS IT IS SEEN. Many sites are built of their own pieces, whose words are handed in from outside (slots), or of a frame of
 * the same site: both are read in place. A long page is told from where the screen is, and only what is told is numbered, so the foot of a page
 * with a thousand buttons has numbers too. A button that is only a drawing, and a picture that stands alone, are told as such: picture.ts reads them.
 *
 * NEVER READ: what is typed in a password, a one-time code or a card box. Such a box is named and marked, and its value stays.
 *
 * What is done to a page is hands.ts.
 */
import { lean } from "../signInWords.js";

/** What a button that is only a drawing is called until it has been looked at. */
export const UNNAMED = "icon with no name";

/**
 * What a numbered thing on the page is. `kind` marks the boxes X0 never types in, a photo or file to choose, and a search box, where return is
 * safe. `sig` is there on a thing that is a drawing or a picture: the same one is the same, on this look and the next.
 */
export interface PageThing { n: number; role: string; label: string; kind?: "secret" | "code" | "card" | "search" | "file"; href?: string; sig?: string }

export interface ActPage {
  snap: string;
  url: string;
  title: string;
  /** The page is still loading. */
  loading: boolean;
  /** The page is asking them to sign in, or for a code. */
  signIn: boolean;
  /** Milliseconds since it last changed itself; absent on the first look at a page, or from one that cannot say. */
  still?: number;
  /** The words on it, with the numbered things in place. */
  text: string;
  /** What the open dialog or drawer says at its top, when there is one. */
  over?: string;
  things: PageThing[];
  /** What came of the last step, where the page is still the one it was done on: "" when it went as it should. */
  did?: string;
  /** The picture asked for (hands.ts picture): itself, or where it is when the page may not hand it over. */
  pic?: { sig: string; data?: string; src?: string };
}

const TEXT_MAX = 14_000, THINGS_MAX = 320;

export const LOOK = lean(`(function () {
  var MAX = ${TEXT_MAX}, MOST = ${THINGS_MAX};
  // Every thing found, before any has its number: those told get one at the end, in the order they are told.
  var els = [], things = [], lines = [], cur = "", curIn = false, OY = 0, OX = 0, nodes = 0, pinned = false, curPin = false, curY = 0;
  function css(el) { try { return el.ownerDocument.defaultView.getComputedStyle(el); } catch (e) { return null; } }
  function box(el) { try { return el.getBoundingClientRect(); } catch (e) { return { width: 0, height: 0, top: 0, bottom: 0 }; } }
  function clean(s, n) { return String(s || "").replace(/[\\[\\]\\u0001\\u0002]/g, " ").replace(/\\s+/g, " ").trim().slice(0, n); }
  function gone(el, s) { return !s || s.display === "none" || Number(s.opacity) === 0 && s.pointerEvents === "none" || (s.visibility === "hidden" && !el.children.length); }
  function inView(el) { var r = box(el); return r.bottom + OY > 0 && r.top + OY < innerHeight && r.width > 0; }
  // The children as they are drawn: a site's own piece shows what is in it, and hands on what was put in it from outside.
  function kidsOf(el) {
    if (el.shadowRoot) return el.shadowRoot.childNodes;
    if (el.tagName === "SLOT" && el.assignedNodes) { var a = el.assignedNodes({ flatten: true }); if (a.length) return a; }
    return el.childNodes;
  }
  // The words in it: its own, and where it has none of its own, those in the pieces it is made of.
  function words(el, n) {
    var t = String(el.innerText || "").replace(/\\s+/g, " ").trim(); if (t || !el.querySelector || !(el.shadowRoot || el.tagName === "SLOT" || el.querySelector("slot") || /-/.test(el.innerHTML.slice(0, 4000)))) return t.slice(0, n);
    var out = "", left = 400;
    (function go(x) { if (out.length > n || --left < 0) return; if (x.nodeType === 3) { out += x.nodeValue + " "; return; } if (x.nodeType !== 1 || /^(SCRIPT|STYLE|TEMPLATE|SVG|svg)$/.test(x.tagName) || gone(x, css(x))) return; var k = kidsOf(x); for (var i = 0; i < k.length; i++) go(k[i]); })(el);
    return out.replace(/\\s+/g, " ").trim().slice(0, n);
  }
  function holds(el) {
    if (!el.querySelector) return false; if (el.querySelector(INSIDE)) return true;
    return Array.prototype.some.call(el.querySelectorAll("slot"), function (x) { return x.assignedElements && x.assignedElements({ flatten: true }).some(function (y) { return y.matches(INSIDE) || y.querySelector(INSIDE); }); });
  }
  // A line: its words, whether it is on the screen, how far down it is, and whether it stands still there while the page goes by (a header).
  function flush() { var t = cur.replace(/\\s+/g, " ").trim(); if (t) lines.push({ t: t, v: curIn, y: curY, pin: curPin }); cur = ""; curIn = false; }
  function add(t, el) { if (!cur.trim()) { curPin = pinned; curY = el && box(el).top + OY || 0; } cur += t; if (!curIn && el && inView(el)) curIn = true; }
  function nameOf(el) {
    var a = el.getAttribute("aria-label"), w0 = a && a.trim() ? words(el, 91) : ""; if (a && a.trim()) return w0 && w0.length <= 90 && a.toLowerCase().indexOf(w0.toLowerCase()) < 0 ? clean(a, 100) + ": " + clean(w0, 90) : clean(a, 100);
    var by = el.getAttribute("aria-labelledby");
    if (by) { var said = by.split(/\\s+/).map(function (i) { var x = document.getElementById(i); return x ? x.innerText : ""; }).join(" "); if (said.trim()) return clean(said, 100); }
    var t = clean(words(el, 100), 100); if (t) return t;
    var img = el.querySelector && el.querySelector("img[alt], svg title, [aria-label], [title]");
    if (img) { var w = img.getAttribute("alt") || img.getAttribute("aria-label") || img.getAttribute("title") || img.textContent; if (w && w.trim()) return clean(w, 100); }
    return clean(el.getAttribute("title") || el.getAttribute("data-testid") || el.getAttribute("name") || drawn(el), 60);
  }
  // What the drawing in it is called in the site's own code ("icon-cart", "#chevron-left").
  function drawn(el) {
    var said = [el.id, typeof el.className === "string" ? el.className : "", el.getAttribute("data-icon")];
    if (el.querySelectorAll) Array.prototype.slice.call(el.querySelectorAll("svg,use,i,span,img"), 0, 6).forEach(function (x) { said.push(x.id, x.getAttribute("class"), x.getAttribute("data-icon"), x.getAttribute("href"), x.getAttribute("xlink:href")); });
    var m = /(?:^|[^a-z])(close|cross|dismiss|cart|basket|bag|search|magnif|menu|hamburger|back|account|profile|user|heart|wish|favou?rite|plus|minus|delete|trash|remove|edit|pencil|share|filter|sort|download|upload|play|pause|next|prev|settings|gear|home|bell|notification|location|calendar|chat|call|phone|camera|mic|info|help|more|kebab|refresh|copy|send|like|bookmark|chevron[-_]?(?:left|right|up|down)|arrow[-_]?(?:left|right|up|down))/i.exec(said.filter(Boolean).join(" ").replace(/([a-z])([A-Z])/g, "$1 $2"));
    return m ? m[1].replace(/[-_]/g, " ").toLowerCase() : "";
  }
  // The same drawing or picture is told as the same one.
  function sigOf(el) {
    var x = el.tagName === "IMG" ? el : el.querySelector && (el.querySelector("svg") || el.querySelector("img")) || el, t = x.tagName === "IMG" ? String(x.currentSrc || x.src).split("?")[0] : /svg/i.test(x.tagName) ? x.outerHTML.replace(/ (class|id|style)="[^"]*"/g, "") : String((css(x) || {}).backgroundImage || "");
    var h = 5381; for (var i = 0; i < t.length && i < 20000; i++) h = (h * 33 ^ t.charCodeAt(i)) >>> 0; return h.toString(36) + "x" + t.length.toString(36);
  }
  function drawing(el) { return !!(el.querySelector && el.querySelector("svg,img,i,canvas")) || /url\\(/.test(String((css(el) || {}).backgroundImage || "")); }
  function whereabouts(el) { var r = box(el), x = r.left + OX + r.width / 2, y = r.top + OY + r.height / 2; return y < 0 || y > innerHeight ? "" : ", " + (y < innerHeight / 3 ? "top " : y > innerHeight * 2 / 3 ? "bottom " : "middle ") + (x < innerWidth / 3 ? "left" : x > innerWidth * 2 / 3 ? "right" : "centre"); }
  function fieldName(el) {
    var a = el.getAttribute("aria-label") || el.getAttribute("placeholder"); if (a && a.trim()) return clean(a, 100);
    try { if (el.labels && el.labels.length) { var l = clean(el.labels[0].innerText, 100); if (l) return l; } } catch (e) {}
    var by = el.getAttribute("aria-labelledby"), x = by && document.getElementById(by.split(/\\s+/)[0]); if (x) return clean(x.innerText, 100);
    var p = el.parentElement, d = 0; while (p && d < 3 && p !== document.body && p.querySelectorAll("input,select,textarea").length < 2) { var t = clean(p.innerText, 200); if (t.length > 80) break; if (t) return t; p = p.parentElement; d++; }
    return clean(el.getAttribute("name") || el.id, 60);
  }
  function kindOf(el, name) {
    var ty = (el.getAttribute("type") || "").toLowerCase(), ac = (el.getAttribute("autocomplete") || "").toLowerCase();
    var w = (name + " " + (el.getAttribute("name") || "") + " " + (el.id || "") + " " + (el.getAttribute("placeholder") || "")).toLowerCase();
    if (ty === "file") return "file";
    if (ty === "password") return /cvv|cvc|card/.test(w) ? "card" : "secret";
    if (el.maxLength === 1 && el.parentElement && (el.parentElement.querySelectorAll("input").length > 3 || el.parentElement.parentElement && el.parentElement.parentElement.querySelectorAll("input[maxlength='1']").length > 3)) return "code";
    if (/one-time-code/.test(ac) || /\\b(otp|one.?time|verification code|security code)\\b/.test(w) && !/cvv/.test(w)) return "code";
    if (/^cc-/.test(ac) || /\\b(cvv|cvc|card.?number|cardnumber|expiry|upi.?(id|pin)|vpa)\\b/.test(w)) return "card";
    if (/\\b(pin|mpin)\\b/.test(w) && !/pin.?code|postal|zip/.test(w)) return "secret";
    if (ty === "search" || el.getAttribute("role") === "searchbox" || el.getAttribute("role") === "combobox" && /search|find/.test(w) || /\\bsearch\\b/.test(w)) return "search";
    return "";
  }
  function note(el, role, label, more) {
    els.push(el);
    var t = { n: 0, role: role, label: label }; for (var k in more || {}) if (more[k]) t[k] = more[k];
    things.push(t); return "\\u0001" + (things.length - 1) + "\\u0002";
  }
  // Made pressable by the site's code, with nothing on it that says so: the ways the usual ones leave a mark.
  function wired(el) {
    if (el.onclick || el.hasAttribute("jsaction") || el.hasAttribute("ng-click") || el.hasAttribute("data-action") || el._vei && el._vei.onClick) return true;
    try { for (var ks = Object.keys(el), i = 0; i < ks.length; i++) if (ks[i].indexOf("__reactProps") === 0) { var p = el[ks[i]] || {}; return !!(p.onClick || p.onTouchEnd || p.onMouseDown || p.onPointerDown); } } catch (e) {}
    try { var q = el.ownerDocument.defaultView.jQuery, ev = q && q._data && q._data(el, "events"); return !!(ev && ev.click); } catch (e) { return false; }
  }
  var TAKES = { A: 1, BUTTON: 1, SUMMARY: 1 };
  function pressable(el, s, up) {
    var r = (el.getAttribute("role") || "").toLowerCase();
    if (TAKES[el.tagName] && (el.tagName !== "A" || el.href || r === "button")) return el.tagName === "A" && r !== "button" ? "link" : "button";
    if (/^(button|link|tab|menuitem|option|switch|checkbox|radio|menuitemradio)$/.test(r)) return r;
    if (el.hasAttribute("onclick")) return "button";
    // A site's own buttons are often plain boxes: known by the hand the pointer turns into, first where it begins.
    if (s.cursor === "pointer" && !up && el.tagName !== "LABEL" && el.tagName !== "HTML" && el.tagName !== "BODY") return "button";
    if (!up && !/^(LABEL|HTML|BODY|MAIN|FORM)$/.test(el.tagName) && (el.getAttribute("tabindex") === "0" || wired(el)) && !holds(el) && words(el, 100).length <= 90) return "button";
    return "";
  }
  var HOW = { date: ", written as 2027-01-31", month: ", written as 2027-01", time: ", written as 17:30", "datetime-local": ", written as 2027-01-31T17:30" };
  var INSIDE = "a[href],button,input,select,textarea,[role=button],[role=link],[role=checkbox],[role=radio]";
  function walk(node, up, skip) {
    if (++nodes > 60000 || els.length > 6000) return;
    if (node.nodeType === 3) { var v = node.nodeValue; if (v && v.trim()) add(v.replace(/[\\[\\]\\u0001\\u0002]/g, " "), node.parentElement || node.parentNode && node.parentNode.host); return; }
    if (node.nodeType !== 1 || node === skip) return;
    var tag = node.tagName;
    if (/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|SVG|svg|HEAD|META|LINK)$/.test(tag)) return;
    var s = css(node); if (gone(node, s)) return;
    if (tag === "IFRAME" || tag === "FRAME") {
      var fr = box(node), inn = null; if (fr.width < 80 || fr.height < 40) return;
      flush(); try { inn = node.contentDocument && node.contentDocument.body; } catch (e) {}
      if (inn && words(inn, 20)) { var ox = OX, oy = OY; OX += fr.left; OY += fr.top; walk(inn, false, skip); OX = ox; OY = oy; flush(); return; }
      add("(a frame from " + clean(String(node.src || "").replace(/^https?:\\/\\//, "").split("/")[0] || "this site", 60) + ", which can't be read)", node); flush(); return;
    }
    var block = /^(block|flex|grid|table|list-item|table-row|flow-root)$/.test(s.display) || tag === "BR";
    if (block) flush();
    var wasPin = pinned; if (s.position === "fixed" || s.position === "sticky") pinned = true;
    try { inside(node, tag, s, block, up, skip); } finally { pinned = wasPin; }
  }
  function inside(node, tag, s, block, up, skip) {
    var r = box(node), off = node.disabled === true || node.getAttribute("aria-disabled") === "true" ? " (off)" : "";
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || node.isContentEditable && !(node.parentElement && node.parentElement.isContentEditable)) {
      var ty = (node.getAttribute("type") || "").toLowerCase();
      if (ty === "hidden") return;
      if (/^(submit|button|image|reset)$/.test(ty)) { var bl = clean(node.value || node.getAttribute("aria-label") || node.alt, 100); if (r.width > 1) add(" [" + note(node, "button", bl) + " button " + bl + off + "] ", node); return; }
      var name = fieldName(node);
      if (ty === "checkbox" || ty === "radio") { add(" [" + note(node, ty, name) + " " + ty + " " + name + (node.checked ? " (chosen)" : "") + off + "] ", node); return; }
      if (ty === "file") { add(" [" + note(node, "field", name, { kind: "file" }) + " photo or file to choose " + name + off + "] ", node); return; }
      if (r.width < 2) return;
      // A box that only opens a choice (a calendar, a list of cities) is pressed, not typed in.
      if (node.readOnly && tag === "INPUT") { add(" [" + note(node, "button", name) + " button " + name + (node.value ? " = " + clean(node.value, 80) : " (empty)") + ", opens a choice" + off + "] ", node); return; }
      if (tag === "SELECT") {
        var o = Array.prototype.slice.call(node.options || []).slice(0, 25).map(function (x) { return clean(x.text, 40); });
        add(" [" + note(node, "list", name) + " list " + name + " = " + clean(node.selectedIndex >= 0 && node.options[node.selectedIndex] ? node.options[node.selectedIndex].text : "", 40) + " | choices: " + o.join("; ") + off + "] ", node); return;
      }
      var kind = kindOf(node, name), val = kind === "secret" || kind === "code" || kind === "card" ? (node.value ? "(filled)" : "") : clean(node.isContentEditable ? node.innerText : node.value, 80);
      add(" [" + note(node, "field", name, { kind: kind }) + " " + (kind && kind !== "search" ? kind + " box" : "box") + " " + name + (val ? " = " + val : " (empty)") + (HOW[ty] || (ty === "range" ? ", a slider from " + (node.min || 0) + " to " + (node.max || 100) : "")) + off + "] ", node); return;
    }
    var role = r.width > 1 && r.height > 1 ? pressable(node, s, up) : "";
    if (role) {
      var label = nameOf(node), href = tag === "A" && /^https?:/i.test(node.href || "") ? String(node.href).slice(0, 400) : "";
      var on = node.getAttribute("aria-checked") === "true" || node.getAttribute("aria-selected") === "true" || node.getAttribute("aria-pressed") === "true" ? " (chosen)" : "";
      var whole = words(node, 200), more = { href: href };
      // A link with no words of its own (a banner), or only "link": said by where it goes.
      if (href && !whole && (!label || /^(link|image|img|banner|button|icon|picture|logo)$/i.test(label))) { var to = ""; try { to = decodeURIComponent(node.pathname); } catch (e) {} if (to.length > 1) label = clean((label ? label + " " : "") + "to " + to, 80); }
      // Only a drawing: told as one, and where it is, so it can be looked at before it is pressed.
      if (!whole && drawing(node) && !(node.getAttribute("aria-label") || node.getAttribute("title"))) { more.sig = sigOf(node); if (!label && r.width >= 12) { add(" [" + note(node, role, "icon with no name", more) + " " + role + " icon with no name" + whereabouts(node) + on + off + "] ", node); if (block) flush(); return; } }
      if (whole.length <= 90 && !holds(node)) { if (label) add(" [" + note(node, role, label, more) + " " + role + " " + label + on + off + "] ", node); if (block) flush(); return; }
      // A whole card that opens something: numbered at its start, and read through, since it holds more inside.
      add(" [" + note(node, role, label, { href: href }) + " " + role + ", all of this:" + on + off + "] ", node);
      up = true;
    }
    if (/^H[1-4]$/.test(tag)) add("# ", node);
    if (tag === "IMG" || tag === "CANVAS") {
      var alt = clean(node.getAttribute("alt") || node.getAttribute("aria-label"), 60), big = r.width >= 90 && r.height >= 50;
      if (big && !up) add(" [" + note(node, "picture", alt || "picture with no words", { sig: tag === "IMG" ? sigOf(node) : "" }) + " picture " + (alt || "with no words") + "] ", node); else if (alt && !up) add(" (picture: " + alt + ") ", node);
    }
    var kids = kidsOf(node);
    for (var i = 0; i < kids.length; i++) walk(kids[i], up || s.cursor === "pointer", skip);
    if (block) flush();
  }
  // WHAT IS OPEN ON TOP: a dialog that says so, else whatever box stands fixed over the middle of the screen.
  var top = null;
  try {
    var ds = Array.prototype.slice.call(document.querySelectorAll("dialog[open],[role=dialog],[role=alertdialog],[aria-modal=true]")).filter(function (d) { var s = css(d), r = box(d); return s && s.display !== "none" && s.visibility !== "hidden" && Number(s.opacity) > 0 && r.width > 60 && r.height > 40 && r.top < innerHeight && r.bottom > 0; });
    top = ds[ds.length - 1] || null;
    if (!top) {
      var e = document.elementFromPoint(innerWidth / 2, innerHeight * 0.6);
      for (; e && e !== document.body && e !== document.documentElement; e = e.parentElement) { var es = css(e), er = box(e); if (es && es.position === "fixed" && er.height > innerHeight * 0.25 && words(e, 40).length > 10 && !e.contains(document.querySelector("main")) && e.id !== "root" && e.id !== "app") top = e; }
    }
  } catch (x) {}
  // THE NUMBERS, given as it is told: only what is told has one, so a page with a thousand buttons has them where the screen is.
  var outEls = [], outThings = [];
  function tell(list, room, most) {
    var t = "", i = 0; for (; i < list.length && t.length < room; i++) {
      if (i && outEls.length + (list[i].t.match(/\\u0001/g) || []).length > most) break;
      t += list[i].t.replace(/\\u0001(\\d+)\\u0002/g, function (_, k) { var x = things[+k]; outEls.push(els[+k]); x.n = outEls.length; outThings.push(x); return x.n; }) + "\\n";
    }
    return { t: t, n: i };
  }
  var over = "", head = "";
  if (top) { walk(top, false, null); flush(); var o1 = tell(lines, 9000, MOST - 60); over = o1.t.split("\\n").slice(0, 3).join(" ").slice(0, 300); head = "OPEN ON TOP OF THE PAGE:\\n" + o1.t + "\\nTHE PAGE BEHIND IT:\\n"; lines = []; }
  walk(document.body || document.documentElement, false, top); flush();
  // Too long to tell whole: from a little above what is on the screen, on down.
  var room = Math.max(1500, (top ? 4000 : MAX) - 500), total = 0, i0 = 0, many = 0;
  for (var q = 0; q < lines.length; q++) { total += lines[q].t.length + 1; many += (lines[q].t.match(/\\u0001/g) || []).length; }
  if (total > room || many + outEls.length > MOST - 30) {
    // The first line on the screen that goes by with the page; with none (a screen of pictures), the one nearest to it.
    var at = -1, far = Infinity; for (q = 0; q < lines.length; q++) { if (lines[q].pin) continue; if (lines[q].v) { at = q; break; } if (Math.abs(lines[q].y) < far) { far = Math.abs(lines[q].y); i0 = q; } }
    i0 = Math.max(0, (at < 0 ? i0 : at) - 12);
  }
  var body = tell(lines.slice(i0), room, MOST - 30), q2 = i0 + body.n, on2 = [];
  var stay = tell(lines.filter(function (l, k) { return l.pin && l.v && (k < i0 || k >= q2); }), 2000, MOST).t; if (stay) head += "ALWAYS ON THE SCREEN:\\n" + stay + "\\n";
  // What the rest is about, so it is known what there is to go down to.
  for (q = q2; q < lines.length && on2.length < 10; q++) if (lines[q].t.charAt(0) === "#") on2.push(lines[q].t.replace(/^#\\s*|\\u0001\\d+\\u0002/g, "").replace(/[\\[\\]]/g, "").slice(0, 40));
  var said = head + (i0 ? "(" + i0 + " lines above, scrolled past)\\n" : "") + body.t + (q2 < lines.length ? "(" + (lines.length - q2) + " lines below: scroll down for them" + (on2.length ? "; further down: " + on2.join(" / ") : "") + ")" : "");
  // A sign-in here is one nothing else can be done past: a password or a code asked for, or the site's own sign-in page with somewhere to type.
  var asks = things.some(function (t) { return t.kind === "secret" || t.kind === "code"; });
  var away = /(^|\\.)(accounts\\.google|appleid\\.apple|facebook)\\.com$/.test(location.hostname);
  var snap = Math.random().toString(36).slice(2, 10);
  window.__x0look = { snap: snap, els: outEls };
  // What the last step came to (hands.ts), once: and a picture it was asked for.
  var did = window.__x0did || null, pic = window.__x0pic || null; if (did && !did.busy) window.__x0did = null; window.__x0pic = null;
  // HOW LONG THE PAGE HAS STOOD STILL, from the first look at it on: one that has is read at once, not looked at twice to see that it has.
  var still = -1;
  try {
    if (!window.__x0moved) {
      window.__x0moved = { at: Date.now() };
      new MutationObserver(function () { window.__x0moved.at = Date.now(); }).observe(document, { childList: true, subtree: true, characterData: true });
    } else if (document.readyState === "complete") still = Date.now() - window.__x0moved.at;
  } catch (e4) {}
  return { snap: snap, url: location.href, title: document.title, loading: document.readyState === "loading" || !!(did && did.busy && Date.now() - did.busy < 15000), signIn: asks || away || (/log.?in|sign.?in|logon|auth|anmelden/i.test(location.pathname) && things.some(function (t) { return t.role === "field" && t.kind !== "search"; })),
    text: said.slice(0, MAX + 400), over: over, things: outThings, still: still, did: did && !did.busy ? did.why || "" : undefined, pic: pic || undefined };
})()`);

const str = (v: unknown, n: number): string => (typeof v === "string" ? v.slice(0, n) : "");
const KINDS = new Set(["secret", "code", "card", "search", "file"]);
/** The biggest picture taken off a page, as it is sent. */
const PIC_MAX = 260_000;
function picOf(v: unknown): ActPage["pic"] {
  const p = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  if (typeof p.sig !== "string" || !/^[a-z0-9]{1,24}$/.test(p.sig)) return undefined;
  const data = typeof p.data === "string" && p.data.length <= PIC_MAX && /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(p.data) ? p.data : "";
  const src = typeof p.src === "string" && /^https:\/\//i.test(p.src) ? p.src.slice(0, 2000) : "";
  return { sig: p.sig, ...(data ? { data } : {}), ...(src ? { src } : {}) };
}

/** What the phone says it saw, or null when it is not a look at all. */
export function pageOf(raw: unknown): ActPage | null {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  if (typeof r.url !== "string" || typeof r.text !== "string" || typeof r.snap !== "string" || !/^[a-z0-9]{1,16}$/.test(r.snap)) return null;
  const things = (Array.isArray(r.things) ? r.things : []).slice(0, THINGS_MAX).flatMap((x): PageThing[] => {
    const t = (x ?? {}) as Record<string, unknown>;
    if (typeof t.n !== "number" || !Number.isInteger(t.n) || t.n < 1 || t.n > THINGS_MAX) return [];
    return [{
      n: t.n, role: str(t.role, 20), label: str(t.label, 100),
      ...(typeof t.kind === "string" && KINDS.has(t.kind) ? { kind: t.kind as NonNullable<PageThing["kind"]> } : {}),
      ...(typeof t.href === "string" && t.href ? { href: t.href.slice(0, 400) } : {}),
      ...(typeof t.sig === "string" && /^[a-z0-9]{1,24}$/.test(t.sig) ? { sig: t.sig } : {}),
    }];
  });
  const over = str(r.over, 300), pic = picOf(r.pic);
  return {
    snap: r.snap, url: r.url.slice(0, 2000), title: str(r.title, 200), loading: r.loading === true, signIn: r.signIn === true,
    text: r.text.slice(0, TEXT_MAX + 400), ...(over ? { over } : {}), ...(typeof r.still === "number" && r.still >= 0 ? { still: r.still } : {}), things,
    ...(typeof r.did === "string" ? { did: r.did.replace(/\s+/g, " ").slice(0, 160) } : {}), ...(pic ? { pic } : {}),
  };
}

/** The page's words without its numbers and figures: the same page with a clock or a counter on it is the same page. */
export function sameness(p: ActPage): string {
  return `${p.url.split("#")[0]}\n${p.text.replace(/\d+/g, "#")}`;
}
