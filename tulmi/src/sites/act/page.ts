/**
 * WHAT THE PHONE RUNS ON A PAGE WHILE X0 WORKS THERE (docs/site-act.md; the phone's SiteView in "act" mode).
 *
 *   LOOK         the page as somebody looking at it would tell it: its words in order, with everything that can be pressed, typed in or
 *                picked written where it stands and numbered ("Blue shirt ₹499 [12 button Cancel item]"). What is open on top of the
 *                page (a drawer, a dialog) comes first. This is what the model reads
 *   doStep(s)    one thing done to one numbered thing, or several in a row: press, type, pick, scroll. Only on the look it was decided
 *                from: a page that has changed since is looked at again instead
 *   pageOf(raw)  what came back, checked and cut to size: the page wrote it, so nothing in it is trusted
 *
 * NEVER READ: what is typed in a password, a one-time code or a card box. Such a box is named and marked, and its value stays.
 */
import { lean } from "../signInWords.js";

/** What a numbered thing on the page is. `kind` marks the boxes X0 never types in, and a search box, where return is safe. */
export interface PageThing { n: number; role: string; label: string; kind?: "secret" | "code" | "card" | "search"; href?: string }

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
}

const TEXT_MAX = 14_000, THINGS_MAX = 320;

export const LOOK = lean(`(function () {
  var MAX = ${TEXT_MAX}, MOST = ${THINGS_MAX};
  var els = [], things = [], lines = [], cur = "", curIn = false, curEl = null;
  function css(el) { try { return getComputedStyle(el); } catch (e) { return null; } }
  function box(el) { try { return el.getBoundingClientRect(); } catch (e) { return { width: 0, height: 0, top: 0, bottom: 0 }; } }
  function clean(s, n) { return String(s || "").replace(/[\\[\\]]/g, " ").replace(/\\s+/g, " ").trim().slice(0, n); }
  function gone(el, s) { return !s || s.display === "none" || Number(s.opacity) === 0 && s.pointerEvents === "none" || (s.visibility === "hidden" && !el.children.length); }
  function inView(el) { var r = box(el); return r.bottom > 0 && r.top < innerHeight && r.width > 0; }
  function flush() { var t = cur.replace(/\\s+/g, " ").trim(); if (t) lines.push({ t: t, v: curIn }); cur = ""; curIn = false; }
  function add(t, el) { cur += t; if (!curIn && el && inView(el)) curIn = true; }
  function nameOf(el) {
    var a = el.getAttribute("aria-label"); if (a && a.trim()) return clean(a, 100);
    var by = el.getAttribute("aria-labelledby");
    if (by) { var said = by.split(/\\s+/).map(function (i) { var x = document.getElementById(i); return x ? x.innerText : ""; }).join(" "); if (said.trim()) return clean(said, 100); }
    var t = clean(el.innerText, 100); if (t) return t;
    var img = el.querySelector && el.querySelector("img[alt], svg title, [aria-label], [title]");
    if (img) { var w = img.getAttribute("alt") || img.getAttribute("aria-label") || img.getAttribute("title") || img.textContent; if (w && w.trim()) return clean(w, 100); }
    return clean(el.getAttribute("title") || el.getAttribute("data-testid") || el.getAttribute("name") || (typeof el.className === "string" && /(close|cart|search|menu|back|account|profile|heart|wish|plus|minus|delete|edit)/i.exec(el.className) || [])[0] || "", 60);
  }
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
    if (ty === "password") return /cvv|cvc|card/.test(w) ? "card" : "secret";
    if (el.maxLength === 1 && el.parentElement && (el.parentElement.querySelectorAll("input").length > 3 || el.parentElement.parentElement && el.parentElement.parentElement.querySelectorAll("input[maxlength='1']").length > 3)) return "code";
    if (/one-time-code/.test(ac) || /\\b(otp|one.?time|verification code|security code)\\b/.test(w) && !/cvv/.test(w)) return "code";
    if (/^cc-/.test(ac) || /\\b(cvv|cvc|card.?number|cardnumber|expiry|upi.?(id|pin)|vpa)\\b/.test(w)) return "card";
    if (/\\b(pin|mpin)\\b/.test(w) && !/pin.?code|postal|zip/.test(w)) return "secret";
    if (ty === "search" || el.getAttribute("role") === "searchbox" || el.getAttribute("role") === "combobox" && /search|find/.test(w) || /\\bsearch\\b/.test(w)) return "search";
    return "";
  }
  function note(el, role, label, more) {
    var n = els.length + 1; els.push(el);
    var t = { n: n, role: role, label: label }; for (var k in more || {}) if (more[k]) t[k] = more[k];
    things.push(t); return n;
  }
  var TAKES = { A: 1, BUTTON: 1, SUMMARY: 1 };
  function pressable(el, s, up) {
    var r = (el.getAttribute("role") || "").toLowerCase();
    if (TAKES[el.tagName] && (el.tagName !== "A" || el.href || r === "button")) return el.tagName === "A" && r !== "button" ? "link" : "button";
    if (/^(button|link|tab|menuitem|option|switch|checkbox|radio|menuitemradio)$/.test(r)) return r;
    if (el.hasAttribute("onclick")) return "button";
    // A site's own buttons are often plain boxes: known by the hand the pointer turns into, first where it begins.
    if (s.cursor === "pointer" && !up && el.tagName !== "LABEL" && el.tagName !== "HTML" && el.tagName !== "BODY") return "button";
    return "";
  }
  var INSIDE = "a[href],button,input,select,textarea,[role=button],[role=link],[role=checkbox],[role=radio]";
  function walk(node, up, skip) {
    if (els.length >= MOST) return;
    if (node.nodeType === 3) { var v = node.nodeValue; if (v && v.trim()) add(v.replace(/[\\[\\]]/g, " "), node.parentElement); return; }
    if (node.nodeType !== 1 || node === skip) return;
    var tag = node.tagName;
    if (/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|SVG|svg|HEAD|META|LINK)$/.test(tag)) return;
    var s = css(node); if (gone(node, s)) return;
    if (tag === "IFRAME") { var fr = box(node); if (fr.width > 80 && fr.height > 40) { flush(); add("(a frame from " + clean(String(node.src || "").replace(/^https?:\\/\\//, "").split("/")[0] || "this site", 60) + ", which can't be read)", node); flush(); } return; }
    var block = /^(block|flex|grid|table|list-item|table-row|flow-root)$/.test(s.display) || tag === "BR";
    if (block) flush();
    var r = box(node), off = node.disabled === true || node.getAttribute("aria-disabled") === "true" ? " (off)" : "";
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || node.isContentEditable && !(node.parentElement && node.parentElement.isContentEditable)) {
      var ty = (node.getAttribute("type") || "").toLowerCase();
      if (ty === "hidden") return;
      if (/^(submit|button|image|reset)$/.test(ty)) { var bl = clean(node.value || node.getAttribute("aria-label") || node.alt, 100); if (r.width > 1) add(" [" + note(node, "button", bl) + " button " + bl + off + "] ", node); return; }
      var name = fieldName(node);
      if (ty === "checkbox" || ty === "radio") { add(" [" + note(node, ty, name) + " " + ty + " " + name + (node.checked ? " (chosen)" : "") + off + "] ", node); return; }
      if (r.width < 2) return;
      if (tag === "SELECT") {
        var o = Array.prototype.slice.call(node.options || []).slice(0, 25).map(function (x) { return clean(x.text, 40); });
        add(" [" + note(node, "list", name) + " list " + name + " = " + clean(node.selectedIndex >= 0 && node.options[node.selectedIndex] ? node.options[node.selectedIndex].text : "", 40) + " | choices: " + o.join("; ") + off + "] ", node); return;
      }
      var kind = kindOf(node, name), val = kind === "secret" || kind === "code" || kind === "card" ? (node.value ? "(filled)" : "") : clean(node.isContentEditable ? node.innerText : node.value, 80);
      add(" [" + note(node, "field", name, { kind: kind }) + " " + (kind && kind !== "search" ? kind + " box" : "box") + " " + name + (val ? " = " + val : " (empty)") + off + "] ", node); return;
    }
    var role = r.width > 1 && r.height > 1 ? pressable(node, s, up) : "";
    if (role) {
      var label = nameOf(node), href = tag === "A" && /^https?:/i.test(node.href || "") ? String(node.href).slice(0, 400) : "";
      var on = node.getAttribute("aria-checked") === "true" || node.getAttribute("aria-selected") === "true" || node.getAttribute("aria-pressed") === "true" ? " (chosen)" : "";
      var whole = String(node.innerText || "").replace(/\\s+/g, " ").trim();
      if (whole.length <= 90 && !(node.querySelector && node.querySelector(INSIDE))) { if (label) add(" [" + note(node, role, label, { href: href }) + " " + role + " " + label + on + off + "] ", node); if (block) flush(); return; }
      // A whole card that opens something: numbered at its start, and read through, since it holds more inside.
      add(" [" + note(node, role, label, { href: href }) + " " + role + ", all of this:" + on + off + "] ", node);
      up = true;
    }
    if (/^H[1-4]$/.test(tag)) add("# ", node);
    if (tag === "IMG") { var alt = clean(node.alt, 60); if (alt && !up) add(" (picture: " + alt + ") ", node); }
    var kids = node.shadowRoot ? node.shadowRoot.childNodes : node.childNodes;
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
      for (; e && e !== document.body && e !== document.documentElement; e = e.parentElement) { var es = css(e), er = box(e); if (es && es.position === "fixed" && er.height > innerHeight * 0.25 && String(e.innerText || "").trim().length > 10 && !e.contains(document.querySelector("main")) && e.id !== "root" && e.id !== "app") top = e; }
    }
  } catch (x) {}
  var over = "", head = "";
  if (top) { walk(top, false, null); flush(); over = lines.slice(0, 3).map(function (l) { return l.t; }).join(" ").slice(0, 300); head = "OPEN ON TOP OF THE PAGE:\\n" + lines.map(function (l) { return l.t; }).join("\\n").slice(0, 9000) + "\\n\\nTHE PAGE BEHIND IT:\\n"; lines = []; }
  walk(document.body || document.documentElement, false, top); flush();
  // Too long to tell whole: from a little above what is on the screen, on down.
  var all = lines.map(function (l) { return l.t; }), room = Math.max(1500, (top ? 4000 : MAX) - 200), total = 0, i0 = 0;
  for (var q = 0; q < all.length; q++) total += all[q].length + 1;
  if (total > room) { for (q = 0; q < lines.length; q++) if (lines[q].v) { i0 = Math.max(0, q - 12); break; } }
  var body = "", q2 = i0; for (; q2 < all.length && body.length < room; q2++) body += all[q2] + "\\n";
  var said = head + (i0 ? "(" + i0 + " lines above, scrolled past)\\n" : "") + body + (q2 < all.length ? "(" + (all.length - q2) + " lines below: scroll down for them)" : "");
  // A sign-in here is one nothing else can be done past: a password or a code asked for, or the site's own sign-in page with somewhere to type.
  var asks = things.some(function (t) { return t.kind === "secret" || t.kind === "code"; });
  var away = /(^|\\.)(accounts\\.google|appleid\\.apple|facebook)\\.com$/.test(location.hostname);
  var snap = Math.random().toString(36).slice(2, 10);
  window.__x0look = { snap: snap, els: els };
  // HOW LONG THE PAGE HAS STOOD STILL, from the first look at it on: one that has is read at once, not looked at twice to see that it has.
  var still = -1;
  try {
    if (!window.__x0moved) {
      window.__x0moved = { at: Date.now() };
      new MutationObserver(function () { window.__x0moved.at = Date.now(); }).observe(document, { childList: true, subtree: true, characterData: true });
    } else if (document.readyState === "complete") still = Date.now() - window.__x0moved.at;
  } catch (e4) {}
  return { snap: snap, url: location.href, title: document.title, loading: document.readyState === "loading", signIn: asks || away || (/log.?in|sign.?in|logon|auth|anmelden/i.test(location.pathname) && things.some(function (t) { return t.role === "field" && t.kind !== "search"; })),
    text: said.slice(0, MAX + 400), over: over, things: things, still: still };
})()`);

export type DoStep =
  | { do: "press"; n: number; label: string }
  | { do: "type"; n: number; label: string; text: string; enter?: boolean }
  | { do: "pick"; n: number; label: string; text: string }
  | { do: "down" | "up" }
  | { do: "back" }
  | { do: "open"; url: string };

/** How long a thing is shown before it is touched, and from one of several to the next. */
const SHOWN_MS = 380;
export const BETWEEN_MS = 520;

/** One step, or a few, as the script that does it. What it did shows on the next look, so it answers only whether it could. */
export function doStep(snap: string, s: DoStep | readonly DoStep[]): string {
  return lean(`(function () {
  var ALL = ${JSON.stringify(Array.isArray(s) ? s : [s])}, S = ALL[0], SNAP = ${JSON.stringify(snap)};
  if (S.do === "down" || S.do === "up") {
    var by = (S.do === "down" ? 1 : -1) * innerHeight * 0.85, was = scrollY, box = null, e = document.elementFromPoint(innerWidth / 2, innerHeight * 0.6);
    for (; e && e !== document.body && e !== document.documentElement; e = e.parentElement) { var cs = getComputedStyle(e); if (/(auto|scroll)/.test(cs.overflowY) && e.scrollHeight > e.clientHeight + 20) { box = e; break; } }
    if (box) box.scrollTop += by; else window.scrollBy(0, by);
    return { ok: true, moved: box ? true : scrollY !== was };
  }
  if (S.do === "back") { history.back(); return { ok: true }; }
  if (S.do === "open") { location.href = S.url; return { ok: true }; }
  var L = window.__x0look; if (!L || L.snap !== SNAP) return { ok: false, why: "changed" };
  var first = L.els[S.n - 1]; if (!first || !first.isConnected) return { ok: false, why: "gone" };
  L.snap = "";
  // One after another, each on the thing it was decided for. One that is gone by its turn ends it there: the next look says how far it got.
  function next(i) {
    if (i >= ALL.length) return;
    var el = L.els[ALL[i].n - 1]; if (!el || !el.isConnected) return;
    one(ALL[i], el, function () { setTimeout(function () { next(i + 1); }, ${BETWEEN_MS - SHOWN_MS}); });
  }
  function one(S, el, after) {
  try { el.scrollIntoView({ block: "center", inline: "center" }); } catch (e1) {}
  // Shown for a moment before it is done, so the person watching sees what is about to be touched.
  var o = el.style.outline, oo = el.style.outlineOffset; el.style.outline = "3px solid #0A0A0A"; el.style.outlineOffset = "2px";
  setTimeout(function () { el.style.outline = o; el.style.outlineOffset = oo; try { act(S, el); } catch (e9) {} after(); }, ${SHOWN_MS});
  }
  function act(S, el) {
    if (S.do === "press") {
      var a = el.closest && el.closest("a[target]"); if (a) a.setAttribute("target", "_self");
      window.open = function (u) { if (u) location.href = String(u); return null; };
      var r = el.getBoundingClientRect(), at = { bubbles: true, cancelable: true, composed: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 };
      var hit = document.elementFromPoint(at.clientX, at.clientY), t = hit && el.contains(hit) ? hit : el;
      function fire(C, k, x) { try { var p = { pointerId: 1, isPrimary: true, pointerType: "touch" }; for (var i in at) p[i] = at[i]; for (var j in x) p[j] = x[j]; t.dispatchEvent(new C(k, p)); } catch (e2) {} }
      if (window.PointerEvent) fire(PointerEvent, "pointerdown", { buttons: 1 });
      fire(MouseEvent, "mousedown", { buttons: 1 });
      try { if (el.focus) el.focus({ preventScroll: true }); } catch (e3) {}
      if (window.PointerEvent) fire(PointerEvent, "pointerup", { buttons: 0 });
      fire(MouseEvent, "mouseup", { buttons: 0 });
      try { t.click ? t.click() : fire(MouseEvent, "click", {}); } catch (e4) {}
      return;
    }
    try { el.focus(); } catch (e5) {}
    if (S.do === "pick" && el.tagName === "SELECT") {
      var w = S.text.toLowerCase().replace(/\\s+/g, " ").trim(), os = Array.prototype.slice.call(el.options);
      var say = function (x) { return x.text.toLowerCase().replace(/\\s+/g, " ").trim(); };
      var pick = os.filter(function (x) { return say(x) === w; })[0] || os.filter(function (x) { return say(x).indexOf(w) >= 0; })[0];
      if (pick) { el.value = pick.value; el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); }
      return;
    }
    if (el.isContentEditable) { document.execCommand("selectAll", false); document.execCommand("insertText", false, S.text); }
    else {
      var proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, d = Object.getOwnPropertyDescriptor(proto, "value");
      if (d && d.set) d.set.call(el, S.text); else el.value = S.text;
      try { el.dispatchEvent(new InputEvent("input", { bubbles: true, data: S.text, inputType: "insertText" })); } catch (e6) { el.dispatchEvent(new Event("input", { bubbles: true })); }
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }
    if (S.enter) {
      var k = { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true }, go = el.dispatchEvent(new KeyboardEvent("keydown", k));
      el.dispatchEvent(new KeyboardEvent("keypress", k)); el.dispatchEvent(new KeyboardEvent("keyup", k));
      if (go && el.form) { try { el.form.requestSubmit ? el.form.requestSubmit() : el.form.submit(); } catch (e7) {} }
    }
  }
  next(0);
  return { ok: true };
})()`);
}

const str = (v: unknown, n: number): string => (typeof v === "string" ? v.slice(0, n) : "");
const KINDS = new Set(["secret", "code", "card", "search"]);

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
    }];
  });
  const over = str(r.over, 300);
  return {
    snap: r.snap, url: r.url.slice(0, 2000), title: str(r.title, 200), loading: r.loading === true, signIn: r.signIn === true,
    text: r.text.slice(0, TEXT_MAX + 400), ...(over ? { over } : {}), ...(typeof r.still === "number" && r.still >= 0 ? { still: r.still } : {}), things,
  };
}

/** The page's words without its numbers and figures: the same page with a clock or a counter on it is the same page. */
export function sameness(p: ActPage): string {
  return `${p.url.split("#")[0]}\n${p.text.replace(/\d+/g, "#")}`;
}
