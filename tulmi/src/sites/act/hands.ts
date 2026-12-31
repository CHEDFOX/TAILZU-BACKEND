/**
 * THE HANDS: ONE THING DONE TO THE PAGE, OR SEVERAL IN A ROW, AS THE SCRIPT THAT DOES IT (docs/site-act.md; what can be done is told by page.ts).
 *
 *   doStep(snap, s)   press, type, pick, scroll, find words, take a picture off the page. Only on the look it was decided from: a page that has
 *                     changed since is looked at again instead
 *
 * AS A HAND DOES IT. A tap is a finger down and up, then the click a phone makes of it, and none where the page took the finger itself; what
 * opens when it is pointed at is pointed at first. Words are typed a letter at a time, each with its key, since suggestions and boxes that
 * write their own spaces listen for that. A date box, a slider and a number are set whole, the only way they take one.
 *
 * What came of it waits in the page for the next look (`__x0did`): the phone answers only that it ran.
 */
import { lean } from "../signInWords.js";

export type DoStep =
  | { do: "press"; n: number; label: string }
  /** Words on the page that have no number and should react. Never part of something that has one. */
  | { do: "press"; text: string; label: string }
  | { do: "type"; n: number; label: string; text: string; enter?: boolean }
  | { do: "pick"; n: number; label: string; text: string }
  | { do: "picture"; n: number; label: string; sig: string }
  | { do: "find"; text: string }
  | { do: "down" | "up" }
  | { do: "back" }
  | { do: "open"; url: string };

/** The longest script the phone runs. */
export const SCRIPT_MAX = 20_000;

/** How long a thing is shown before it is touched, and from one of several to the next. */
const SHOWN_MS = 380;
export const BETWEEN_MS = 520;

const BASE = `
  function say(why) { window.__x0did = { busy: 0, why: why || "" }; }
  function norm(s) { return String(s || "").toLowerCase().replace(/\\s+/g, " ").trim(); }
  function winOf(el) { return el.ownerDocument.defaultView || window; }
  function kidsOf(el) {
    if (/^I?FRAME$/.test(el.tagName)) { try { return [el.contentDocument.body]; } catch (e) { return []; } }
    if (el.shadowRoot) return el.shadowRoot.childNodes;
    if (el.tagName === "SLOT" && el.assignedNodes) { var a = el.assignedNodes({ flatten: true }); if (a.length) return a; }
    return el.childNodes;
  }
  function there(el) { try { if (el.checkVisibility && !el.checkVisibility()) return false; } catch (e) {} var r = el.getBoundingClientRect(); return r.width > 1 && r.height > 1; }`;

/** Each is sent only where the step needs it: the phone runs no script over 20,000 characters. */
const PARTS = {
  seek: `
  // The smallest thing on the page that says it.
  function seek(w, whole) {
    var left = 40000;
    function text(x) { if (x.nodeType === 3) return x.nodeValue; if (x.nodeType !== 1 || /^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT)$/.test(x.tagName)) return ""; if (!x.shadowRoot && !/^(SLOT|I?FRAME)$/.test(x.tagName) && !x.querySelector("slot,iframe") && !/-/.test(x.innerHTML.slice(0, 2000))) return x.textContent; var t = "", k = kidsOf(x); for (var i = 0; i < k.length; i++) if (k[i]) t += text(k[i]) + " "; return t; }
    return (function go(x) {
      if (--left < 0) return null; var k = kidsOf(x);
      for (var i = 0; i < k.length; i++) if (k[i] && k[i].nodeType === 1 && norm(text(k[i])).indexOf(w) >= 0) { var d = go(k[i]); if (d) return d; }
      return there(x) && x !== document.body && x.nodeType === 1 && (!whole || norm(text(x)) === w) ? x : null;
    })(document.body);
  }`,
  find: `
  function find(S, done) {
    var w = norm(S.text), tries = 0, tall = 0;
    (function look() {
      var el = seek(w); if (el) { el.scrollIntoView({ block: "center" }); return done("found, and on the screen now"); }
      var h = document.documentElement.scrollHeight; if (tries++ >= 4 || h === tall) return done("those words are not on this page, down to its foot");
      tall = h; window.scrollTo(0, h); setTimeout(look, 800);
    })();
  }`,
  press: `
  function onto(el) { var r = el.getBoundingClientRect(); return { bubbles: true, cancelable: true, composed: true, view: winOf(el), clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 }; }
  function put(at, more) { var o = {}, k; for (k in at) o[k] = at[k]; for (k in more || {}) o[k] = more[k]; return o; }
  function press(S, el, done) {
    var V = winOf(el), D = el.ownerDocument, a = el.closest && el.closest("a[target]"); if (a) a.setAttribute("target", "_self");
    V.open = function (u) { if (u) location.href = String(u); return null; };
    var at = onto(el), hit = D.elementFromPoint(at.clientX, at.clientY), t = hit && el.contains(hit) ? hit : el;
    function fire(C, k, x) { try { return t.dispatchEvent(new C(k, put(at, x))); } catch (e2) { return true; } }
    function pointer(k, x) { if (V.PointerEvent) fire(V.PointerEvent, k, put({ pointerId: 1, isPrimary: true, pointerType: "touch" }, x)); }
    function finger(k, on) {
      if (!V.TouchEvent) return true;
      try { var p = new V.Touch({ identifier: 1, target: t, clientX: at.clientX, clientY: at.clientY, pageX: at.clientX + V.scrollX, pageY: at.clientY + V.scrollY }); return t.dispatchEvent(new V.TouchEvent(k, { bubbles: true, cancelable: true, composed: true, touches: on ? [p] : [], targetTouches: on ? [p] : [], changedTouches: [p] })); }
      catch (e3) { try { var g = new V.Event(k, { bubbles: true, cancelable: true }), one = { identifier: 1, target: t, clientX: at.clientX, clientY: at.clientY, pageX: at.clientX, pageY: at.clientY }; g.touches = g.targetTouches = on ? [one] : []; g.changedTouches = [one]; return t.dispatchEvent(g); } catch (e4) { return true; } }
    }
    // Pointed at first: a menu that opens on that is open now, and pressing its name would leave the page instead.
    var near = el.closest && el.closest("li,[role=menuitem],nav > *") || el.parentElement || el;
    function open() { return Array.prototype.filter.call(near.querySelectorAll("a[href],button,[role=menuitem]"), there).length; }
    var was = open(), menu = el.tagName === "A" && (el.hasAttribute("aria-haspopup") || el.getAttribute("aria-expanded") === "false" || near !== el && near.querySelectorAll("a[href]").length > was);
    pointer("pointerover", {}); fire(V.MouseEvent, "mouseover", {}); fire(V.MouseEvent, "mouseenter", { bubbles: false }); fire(V.MouseEvent, "mousemove", {});
    if (menu) setTimeout(function () { if (open() > was) return done("it opened a menu"); go(); }, 260); else go();
    function go() {
      pointer("pointerdown", { buttons: 1 }); var a1 = finger("touchstart", true);
      pointer("pointerup", { buttons: 0 }); var a2 = finger("touchend", false);
      // A page that takes the finger itself gets no click after it, as on a phone.
      if (a1 && a2) {
        fire(V.MouseEvent, "mousedown", { buttons: 1 });
        try { if (el.focus) el.focus({ preventScroll: true }); } catch (e5) {}
        fire(V.MouseEvent, "mouseup", { buttons: 0 });
        try { t.click ? t.click() : fire(V.MouseEvent, "click", {}); } catch (e6) {}
      }
      done("");
    }
  }`,
  type: `
  // A date as the box takes it, from how people write one; "" when it could be two. A day is a day wherever the phone is: no zone in it.
  function dated(s, ty) {
    var two = function (x) { return (x < 10 ? "0" : "") + x; }, m, d;
    if (ty === "time") { m = /^(\\d{1,2})[:.](\\d\\d)\\s*([ap]m)?/i.exec(s) || /^(\\d{1,2})()\\s*([ap]m)/i.exec(s); return m ? two(+m[1] % (m[3] ? 12 : 24) + (/p/i.test(m[3] || "") ? 12 : 0)) + ":" + (m[2] || "00") : ""; }
    if (/^\\d{4}-\\d\\d/.test(s)) return s;
    if ((m = /^(\\d{1,2})[\\/.-](\\d{1,2})[\\/.-](\\d{4})$/.exec(s))) { if (+m[1] <= 12 && +m[2] <= 12 && m[1] !== m[2]) return ""; d = new Date(+m[1] > 12 ? Date.UTC(+m[3], m[2] - 1, +m[1]) : Date.UTC(+m[3], m[1] - 1, +m[2])); }
    else if (/[a-z]{3}/i.test(s) && /\\d{4}/.test(s)) d = new Date(s.replace(/(\\d)(st|nd|rd|th)\\b/i, "$1") + " GMT");
    if (!d || isNaN(d)) return "";
    var day = d.getUTCFullYear() + "-" + two(d.getUTCMonth() + 1); return ty === "month" ? day : day + "-" + two(d.getUTCDate()) + (ty === "datetime-local" ? "T" + two(d.getUTCHours()) + ":" + two(d.getUTCMinutes()) : "");
  }
  function type(S, el, done) {
    var V = winOf(el), ty = (el.getAttribute("type") || "").toLowerCase(), text = S.text, why = "";
    try { el.focus(); } catch (e) {}
    function heard(data, kind) { try { el.dispatchEvent(new V.InputEvent("input", { bubbles: true, composed: true, data: data, inputType: kind || "insertText" })); } catch (e) { el.dispatchEvent(new V.Event("input", { bubbles: true })); } }
    function key(k, name, code) { return el.dispatchEvent(new V.KeyboardEvent(k, { key: name, code: name.length > 1 ? name : "", keyCode: code, which: code, bubbles: true, cancelable: true, composed: true })); }
    if (el.isContentEditable) { el.ownerDocument.execCommand("selectAll", false); el.ownerDocument.execCommand("insertText", false, text); }
    else {
      var proto = el.tagName === "TEXTAREA" ? V.HTMLTextAreaElement.prototype : V.HTMLInputElement.prototype, d = Object.getOwnPropertyDescriptor(proto, "value");
      var set = function (v) { if (d && d.set) d.set.call(el, v); else el.value = v; };
      if (/^(date|month|time|datetime-local)$/.test(ty)) { var on = dated(text, ty); if (on) { set(on); heard(on); } if (!el.value) why = "it takes a date only as 2027-01-31, a time as 17:30"; }
      else if (/^(range|number|color|week)$/.test(ty)) { set(text); heard(text); }
      else {
        if (el.value) { set(""); heard(null, "deleteContentBackward"); }
        var chars = Array.from(text), from = Math.max(0, chars.length - 120);
        if (from) { set(chars.slice(0, from).join("")); heard(chars.slice(0, from).join("")); }
        for (var i = from; i < chars.length; i++) { var c = chars[i], code = c.toUpperCase().charCodeAt(0); if (key("keydown", c, code)) { key("keypress", c, code); set(el.value + c); heard(c); } key("keyup", c, code); }
        // A box that writes its own spaces keeps them; one that lost a letter on the way is given the whole.
        var bare = function (s) { return norm(s).replace(/[^\\p{L}\\p{M}\\p{N}]+/gu, ""); }; if (bare(el.value) !== bare(text)) { set(text); heard(text); }
      }
      el.dispatchEvent(new V.Event("change", { bubbles: true }));
    }
    if (S.enter) {
      var sent = key("keydown", "Enter", 13); key("keypress", "Enter", 13); key("keyup", "Enter", 13);
      if (sent && el.form) { try { el.form.requestSubmit ? el.form.requestSubmit() : el.form.submit(); } catch (e7) {} }
    }
    done(why);
  }`,
  pick: `
  function pick(S, el, done) {
    try { el.focus(); } catch (e) {} if (el.tagName !== "SELECT") return done("that is not a list");
    var V = winOf(el), w = norm(S.text), os = Array.prototype.slice.call(el.options);
    var it = os.filter(function (x) { return norm(x.text) === w; })[0] || os.filter(function (x) { return norm(x.text).indexOf(w) >= 0; })[0];
    if (!it) return done("there is no such choice in it");
    el.value = it.value; el.dispatchEvent(new V.Event("input", { bubbles: true })); el.dispatchEvent(new V.Event("change", { bubbles: true })); done("");
  }`,
  picture: `
  // A picture or a drawing, taken off the page as it is seen there. One the page may not hand over is told by its address.
  function picture(S, el, done) {
    var over = false, x = /^(IMG|CANVAS)$/.test(el.tagName) ? el : el.querySelector("svg") || el.querySelector("img,canvas") || el;
    var src = x.tagName === "IMG" ? x.currentSrc || x.src : /^(svg|canvas)$/i.test(x.tagName) ? "" : (/url\\(["']?([^"')]+)/.exec(getComputedStyle(x).backgroundImage) || [])[1] || "";
    try { if (src) src = new URL(src, location.href).href; } catch (e) {}
    function end(data) { if (over) return; over = true; window.__x0pic = { sig: S.sig, data: data || "", src: /^https:/.test(src) ? src : "" }; done(""); }
    function behind(e) { for (; e; e = e.parentElement) { var c = getComputedStyle(e).backgroundColor; if (c && !/^rgba\\(.*, 0\\)$|transparent/.test(c)) return c; } return "#fff"; }
    function draw(i, w, h) {
      var most = 900, k = Math.min(1, most / Math.max(w, h)), c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
      var g = c.getContext("2d"); g.fillStyle = behind(el); g.fillRect(0, 0, c.width, c.height); g.drawImage(i, 0, 0, c.width, c.height);
      for (var q = 0.75; q > 0.2; q -= 0.25) { var u = c.toDataURL("image/jpeg", q); if (u.length < 250000) return u; } return "";
    }
    function load(u, w, h) { var i = new Image(); i.onload = function () { var got = ""; try { got = draw(i, w || i.naturalWidth || 200, h || i.naturalHeight || 200); } catch (e) {} end(got); }; i.onerror = function () { end(""); }; i.src = u; }
    setTimeout(function () { end(""); }, 5000);
    if (/^svg$/i.test(x.tagName)) {
      var c = x.cloneNode(true), r = x.getBoundingClientRect(), k = Math.min(12, 240 / Math.max(r.width, r.height, 1));
      Array.prototype.forEach.call(c.querySelectorAll("use"), function (u) { var id = (u.getAttribute("href") || u.getAttribute("xlink:href") || "").split("#")[1], s = id && document.getElementById(id); if (!s) return; if (s.getAttribute("viewBox") && !c.getAttribute("viewBox")) c.setAttribute("viewBox", s.getAttribute("viewBox")); var g = document.createElementNS("http://www.w3.org/2000/svg", "g"); g.innerHTML = s.innerHTML; u.parentNode.replaceChild(g, u); });
      if (!c.getAttribute("viewBox")) c.setAttribute("viewBox", "0 0 " + r.width + " " + r.height);
      var cs = getComputedStyle(x); c.setAttribute("width", r.width * k); c.setAttribute("height", r.height * k); c.setAttribute("xmlns", "http://www.w3.org/2000/svg"); c.setAttribute("style", "color:" + cs.color + ";fill:" + cs.fill + ";stroke:" + cs.stroke);
      return load("data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(c)), r.width * k, r.height * k);
    }
    try { if (x.tagName === "CANVAS") return end(draw(x, x.width, x.height)); if (x.tagName === "IMG" && x.naturalWidth) return end(draw(x, x.naturalWidth, x.naturalHeight)); } catch (e) {}
    if (!src) return end("");
    fetch(src).then(function (a) { if (!a.ok) throw 0; return a.blob(); }).then(function (b) { load(URL.createObjectURL(b)); }).catch(function () { end(""); });
  }`,
} as const;

/** One step, or a few, as the script that does it. What came of it is on the next look, so it answers only whether it could start. */
export function doStep(snap: string, s: DoStep | readonly DoStep[]): string {
  const all: readonly DoStep[] = Array.isArray(s) ? s : [s as DoStep], uses = (k: keyof typeof PARTS): boolean => all.some((x) => x.do === k || (k === "seek" && (x.do === "find" || (x.do === "press" && !("n" in x)))));
  return lean(`(function () {
  var ALL = ${JSON.stringify(all)}, S = ALL[0], SNAP = ${JSON.stringify(snap)};
  ${BASE}${(Object.keys(PARTS) as Array<keyof typeof PARTS>).filter(uses).map((k) => PARTS[k]).join("")}
  if (S.do === "down" || S.do === "up") {
    var by = (S.do === "down" ? 1 : -1) * innerHeight * 0.85, was = scrollY, box = null, e = document.elementFromPoint(innerWidth / 2, innerHeight * 0.6);
    for (; e && e !== document.body && e !== document.documentElement; e = e.parentElement) { var cs = getComputedStyle(e); if (/(auto|scroll)/.test(cs.overflowY) && e.scrollHeight > e.clientHeight + 20) { box = e; break; } }
    if (box) was = box.scrollTop; if (box) box.scrollTop += by; else window.scrollBy(0, by);
    var moved = box ? box.scrollTop !== was : scrollY !== was; say(moved ? "" : "it goes no further that way"); return { ok: true, moved: moved };
  }
  if (S.do === "back") { history.back(); return { ok: true }; }
  if (S.do === "open") { location.href = S.url; return { ok: true }; }
  if (S.do === "find") { window.__x0did = { busy: Date.now() }; find(S, say); return { ok: true }; }
  var L = window.__x0look, first = null; if (!L || L.snap !== SNAP) { say("the page had changed before it could be done"); return { ok: false, why: "changed" }; }
  if (S.n) { first = L.els[S.n - 1]; if (!first || !first.isConnected) { say("it was gone before it could be done"); return { ok: false, why: "gone" }; } }
  else {
    first = seek(norm(S.text), true); if (!first) { say("nothing on the page says just that"); return { ok: false, why: "gone" }; }
    if (L.els.some(function (x) { return x !== first && x.contains && x.contains(first) && x.innerText && x.innerText.length < 400; })) { say("that is part of something with a number: use the number"); return { ok: false, why: "numbered" }; }
  }
  L.snap = ""; window.__x0did = { busy: Date.now() };
  // One after another, each on the thing it was decided for. One that is gone by its turn ends it there, and the next look says how far it got.
  function next(i, why) {
    if (why && ALL.length > 1 && !/menu/.test(why)) return say(why + ": stopped there, " + i + " of " + ALL.length + " done");
    if (i >= ALL.length) return say(why);
    var el = i ? L.els[ALL[i].n - 1] : first; if (!el || !el.isConnected) return say("only the first " + i + " of " + ALL.length + " were done: the next was gone");
    one(ALL[i], el, function (said) { setTimeout(function () { next(i + 1, said); }, i + 1 < ALL.length ? ${BETWEEN_MS - SHOWN_MS} : 0); });
  }
  function one(S, el, after) {
  try { el.scrollIntoView({ block: "center", inline: "center" }); } catch (e1) {}
  // Shown for a moment before it is done, so the person watching sees what is about to be touched.
  var o = el.style.outline, oo = el.style.outlineOffset; el.style.outline = "3px solid #0A0A0A"; el.style.outlineOffset = "2px";
  setTimeout(function () { el.style.outline = o; el.style.outlineOffset = oo; try { ${all.some((x) => "label" in x) ? "({ press: typeof press === 'function' && press, type: typeof type === 'function' && type, pick: typeof pick === 'function' && pick, picture: typeof picture === 'function' && picture })[S.do](S, el, after);" : ""} } catch (e9) { after(""); } }, ${SHOWN_MS});
  }
  next(0, "");
  return { ok: true };
})()`);
}
