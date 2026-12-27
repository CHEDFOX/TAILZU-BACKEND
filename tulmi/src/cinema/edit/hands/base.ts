/**
 * THE EDITOR'S PAGE, ITS BASE (hands/page.ts puts it together): what the app tells it and what it tells the app, the row of tools, the
 * panel that opens for one, the box to type in. Plain JavaScript for the page, kept as text: no backtick and no template in it.
 *
 *   S      what the app last said (page.ts Told)     sel   what is touched: { area, shape } or { from, to }, or both on a video
 *   up     a message to the app (page.ts Said)       act   edits made from here on what is touched
 */
export const BASE = String.raw`
var S = null, sel = null, panel = null, hold = 0, KIND = {};
var $ = function (id) { return document.getElementById(id); };
function up(m) {
  try {
    if (window.ReactNativeWebView && typeof window.ReactNativeWebView.postMessage === "function") window.ReactNativeWebView.postMessage(JSON.stringify(m));
    else if (window.tailzuLive && typeof window.tailzuLive.post === "function") window.tailzuLive.post(m);
  } catch (e) { /* nobody listening */ }
}
/** An element: its class, what it has (on…: a listener), its children (text, elements, lists of them). */
function el(tag, cls, has, kids) {
  var n = document.createElement(tag);
  if (cls) n.className = cls;
  for (var k in has || {}) {
    if (has[k] === undefined || has[k] === null) continue;
    if (k.slice(0, 2) === "on") n.addEventListener(k.slice(2), has[k]);
    else if (k === "style") for (var s in has.style) n.style[s] = has.style[s];
    else if (k in n && k !== "list") n[k] = has[k]; else n.setAttribute(k, has[k]);
  }
  [].concat(kids === undefined ? [] : kids).forEach(function add(c) { if (Array.isArray(c)) c.forEach(add); else if (c !== null && c !== undefined && c !== false) n.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
  return n;
}
var NS = "http://www.w3.org/2000/svg";
function svg(tag, has) { var n = document.createElementNS(NS, tag); for (var k in has || {}) n.setAttribute(k, has[k]); return n; }
function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); return n; }
function clamp(n, a, b) { return Math.min(b, Math.max(a, n)); }
function r3(n) { return Math.round(n * 1000) / 1000; }
function clock(s) { s = Math.max(0, Math.floor(s + 0.05)); return Math.floor(s / 60) + ":" + ("0" + (s % 60)).slice(-2); }

var ICON = {
  undo: "M9 7L4.5 11.5 9 16M5 11.5h9a5 5 0 0 1 0 10h-2", redo: "M15 7l4.5 4.5L15 16M19 11.5h-9a5 5 0 0 0 0 10h2",
  close: "M6 6l12 12M18 6L6 18", check: "M5 12.5l4.5 4.5L19 7.5", play: "M8 5.5v13l11-6.5z", pause: "M8 5.5v13M16 5.5v13",
  layers: "M12 4l8 4.5-8 4.5-8-4.5zM4 13l8 4.5 8-4.5", eye: "M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 9.4a2.6 2.6 0 1 1 0 5.2 2.6 2.6 0 0 1 0-5.2z",
  crop: "M7 2.5V17h14.5M2.5 7H17v14.5", light: "M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4",
  adjust: "M4 7.500h9M17 7.500h3M15 5.500v4M4 16.500h3M11 16.500h9M9 14.500v4",
  look: "M9 5a5 5 0 1 1 0 10A5 5 0 0 1 9 5zM15 5a5 5 0 1 1 0 10 5 5 0 0 1 0-10zM12 10a5 5 0 1 1 0 10 5 5 0 0 1 0-10z",
  words: "M5 7V5h14v2M12 5v14M9.5 19h5", logo: "M4 5h16v14H4zM4 16l4.5-4.5 4 4 3-3L20 17M15.5 8.5h.01",
  cutout: "M12 4a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7zM5 20c1-4 3.700-6 7-6s6 2 7 6M3 3l2 2M21 3l-2 2", angle: "M12 3l8 4.500v9L12 21l-8-4.500v-9zM12 12l8-4.500M12 12v9M12 12L4 7.500",
  retype: "M4 20h16M6 15.500L15.500 6l2.500 2.500L8.500 18H6z", change: "M12 3l1.800 5.200L19 10l-5.200 1.800L12 17l-1.800-5.200L5 10l5.200-1.800zM18.500 16l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z",
  erase: "M9 19.500h11M5 15.500l9.500-9.500 5 5-8.500 8.500H8.500z", colour: "M12 3.500s6 6.200 6 10.500a6 6 0 0 1-12 0c0-4.300 6-10.500 6-10.500z", blur: "M6 6h.01M12 6h.01M18 6h.01M6 12h.01M12 12h.01M18 12h.01M6 18h.01M12 18h.01M18 18h.01",
  cut: "M6 4.500a2.500 2.500 0 1 1 0 5 2.500 2.500 0 0 1 0-5zM6 14.500a2.500 2.500 0 1 1 0 5 2.500 2.500 0 0 1 0-5zM8 8.500L20 17M8 15.500L20 7", keep: "M8 4H5v16h3M16 4h3v16h-3M9.500 12h5",
  slow: "M12 4.500a8 8 0 1 1 0 16 8 8 0 0 1 0-16zM12 8v4.500l3 2", fast: "M4 6.500v11l7.500-5.500zM12.500 6.500v11L20 12z", back: "M20 6.500v11L12.500 12zM11.500 6.500v11L4 12z", mute: "M4 9.500h3.500L12 5.500v13l-4.500-4H4zM16 9.500l5 5M21 9.500l-5 5",
  sound: "M4 9.500h3.500L12 5.500v13l-4.500-4H4zM15.500 9a4.200 4.200 0 0 1 0 6M18.200 6.500a7.800 7.800 0 0 1 0 11", music: "M9 18V6l10-2v12M6.500 15.500a2.500 2.500 0 1 1 0 5 2.500 2.500 0 0 1 0-5zM16.500 13.500a2.500 2.500 0 1 1 0 5 2.500 2.500 0 0 1 0-5z",
  camera: "M3 7h12v10H3zM15 10.600l5-3v8.800l-5-3", place: "M3 19l6-10 4 6 2.500-3.500L21 19z", swap: "M7 4L3.500 7.500 7 11M4 7.500h13M17 13l3.500 3.500L17 20M20 16.500H7", repeat: "M5 11V9a3 3 0 0 1 3-3h10M15.500 3L18.500 6l-3 3M19 13v2a3 3 0 0 1-3 3H6M8.500 21L5.500 18l3-3",
  redoit: "M19.500 12a7.500 7.500 0 1 1-2.500-5.600M17.500 2.500v4h-4", lyrics: "M4 6h16M4 11h10M4 16h7M17 11v8M14.500 19h5", loud: "M12 19V5M6 11l6-6 6 6", quiet: "M12 5v14M6 13l6 6 6-6",
  pitch: "M8 20V4M4.500 7.500L8 4l3.500 3.500M16 4v16M12.500 16.500L16 20l3.500-3.500", fade: "M3 18h18L21 6z", add: "M12 5v14M5 12h14", voice: "M9 3h6v11H9zM5.500 11a6.500 6.500 0 0 0 13 0M12 17.500V21",
  space: "M4 12h.01M8 9v6M12 6v12M16 9v6M20 12h.01", trash: "M5 7h14M9.500 7V4.500h5V7M7 7l1 13h8l1-13", flip: "M12 3v18M8.500 7L3 17h5.500zM15.500 7L21 17h-5.500z", turn: "M5 12a7 7 0 1 0 2.200-5M4.500 4v3.500H8"
};
function icon(name, size) {
  var s = svg("svg", { viewBox: "0 0 24 24", width: size || 22, height: size || 22, "aria-hidden": "true" });
  s.appendChild(svg("path", { d: ICON[name] || "", fill: name === "play" ? "currentColor" : "none", stroke: "currentColor", "stroke-width": 1.8, "stroke-linecap": "round", "stroke-linejoin": "round" }));
  return s;
}

// ------------------------------------------------------------------------------------------------------------ to the app

var busyFor = 0;
/** Shown as working from the press on; the app says how it really is as soon as it knows. */
function working(words) {
  S.busy = true; S.doing = words || "Making the edit";
  panel = null; sel = null;
  clearTimeout(busyFor);
  busyFor = setTimeout(function () { if (S.busy === true) { S.busy = false; draw(); } }, 25000);
  draw();
}
function send(ops, more) {
  var m = { t: more && more.files ? "put" : "do", ops: ops };
  if (more && more.takes) m.takes = more.takes;
  up(m); working();
}
/** One edit on what is touched: its place and its time go with it. */
function act(op, more) { send([on(op)], more); }
function on(op) {
  var o = {};
  for (var k in op) o[k] = op[k];
  if (sel && sel.area && !o.spot) { o.area = sel.area; if (sel.shape) o.shape = sel.shape; }
  if (sel && sel.to !== undefined && o.from === undefined) { o.from = r3(sel.from); o.to = r3(sel.to); }
  return o;
}
function pickOf() {
  if (!sel) return null;
  var p = {};
  if (sel.area) { p.area = sel.area; if (sel.shape) p.shape = sel.shape; }
  if (sel.to !== undefined) { p.from = r3(sel.from); p.to = r3(sel.to); }
  return p;
}
/** Words for what is touched, or said to be for something ("words", "retype", "lyrics"). */
function tell(words, as) {
  var p = pickOf() || {};
  for (var k in as || {}) p[k] = as[k];
  up({ t: "say", words: words, pick: p }); working("Reading what you want");
}
function touch(next) {
  sel = next;
  up({ t: "pick", pick: pickOf() });
  draw();
}

// ------------------------------------------------------------------------------------------------------------ the tools

function tool(name, label, fn) { return el("button", "tool", { type: "button", onclick: fn }, [el("span", "ic", {}, icon(name)), el("span", "", {}, label)]); }
function pill(label, fn, lit) { return el("button", "pill" + (lit ? " lit" : ""), { type: "button", onclick: fn, "aria-pressed": lit ? "true" : "false" }, label); }
function round(name, label, fn, off) { return el("button", "round", { type: "button", onclick: fn, disabled: !!off, "aria-label": label, title: label }, icon(name, 20)); }

/** Opens a tool: what it shows, what it lays over the thing, and what Done does. */
function open(p) { panel = p; draw(); if (p.start) p.start(); }
function shut() { panel = null; draw(); }

function slider(label, value, min, max, fn) {
  var out = el("output", "", {}, String(Math.round(value * 100)));
  var i = el("input", "", { type: "range", min: min, max: max, step: 0.01, value: value, "aria-label": label, oninput: function () { var v = Number(i.value); if (min < 0 && Math.abs(v) < 0.04) v = 0; out.textContent = String(Math.round(v * 100)); fn(v); } });
  return el("label", "slide", {}, [el("span", "", {}, label), i, out]);
}
/** A list of things to press, each an edit of its own. */
function choose(title, list, fn, note) {
  open({ title: title, body: function () { return [note ? el("p", "note", {}, note) : null, el("div", "wrap", {}, list.map(function (x) { return pill(x[0], function () { fn(x); }); }))]; } });
}
/** A line to type, at the top, where no keyboard covers it. */
function ask(o) {
  var f = el(o.long ? "textarea" : "input", "type", { value: o.value || "", placeholder: o.hint || "", maxLength: o.long ? 3000 : 400, rows: 4, "aria-label": o.title, onkeydown: function (e) { if (e.key === "Enter" && !o.long) { e.preventDefault(); panel.done(); } } });
  open({ title: o.title, top: true, doneText: o.doneText || "Make it", start: function () { f.focus(); }, done: function () { var v = f.value.trim(); if (!v) { f.focus(); return; } o.done(v); },
    body: function () { return [f, o.note ? el("p", "note", {}, o.note) : null, o.quick ? el("div", "wrap", {}, o.quick.map(function (q) { return pill(q, function () { f.value = q; f.focus(); }); })) : null]; } });
}

function layersPanel() {
  open({ title: "Edits", body: function () {
    var list = S.layers || [];
    return [el("div", "list", {}, list.map(function (l, i) {
      return el("button", "layer" + (l.on ? "" : " off"), { type: "button", role: "switch", "aria-checked": l.on ? "true" : "false", onclick: function () {
        up({ t: "layers", on: list.map(function (x, j) { return (j === i ? !x.on : x.on) ? x.n : -x.n; }) }); working("Putting it together");
      } }, [el("span", "", {}, l.what), el("i", "switch", {})]);
    })), list.length ? el("p", "note", {}, "Switch one off to see it without. Nothing is lost.") : el("p", "note", {}, "Nothing is changed yet."),
    sure ? el("div", "wrap", {}, [pill("Yes, delete it", function () { up({ t: "drop" }); working("Deleting"); }, true), pill("Keep it", function () { sure = false; draw(); })]) : el("button", "quiet", { type: "button", onclick: function () { sure = true; draw(); } }, "Delete this " + ({ image: "picture", video: "video", sound: "song" })[S.kind])];
  } });
}
var sure = false;

// ------------------------------------------------------------------------------------------------------------ drawing

function bar() {
  var takes = S.takes || [], edits = (S.layers || []).length;
  return [
    round("undo", "Undo", function () { up({ t: "use", n: S.undo }); working("Going back"); }, S.busy || !S.undo),
    round("redo", "Redo", function () { up({ t: "use", n: S.redo }); working("Going forward"); }, S.busy || !S.redo),
    el("span", "grow", {}),
    takes.length > 1 ? el("div", "takes", { role: "group", "aria-label": "Two versions" }, takes.map(function (n, i) { return pill(String(i + 1), function () { if (n !== S.v) { up({ t: "use", n: n }); working("Opening it"); } }, n === S.v); })) : null,
    S.first && S.kind === "image" && !panel ? el("button", "pill", { type: "button", "aria-label": "Hold to see the original", onpointerdown: function () { peek(true); }, onpointerup: function () { peek(false); }, onpointerleave: function () { peek(false); }, onpointercancel: function () { peek(false); } }, "Original") : null,
    el("button", "pill", { type: "button", disabled: S.busy, onclick: function () { sure = false; panel && panel.title === "Edits" ? shut() : layersPanel(); } }, edits ? "Edits " + edits : "Edits")
  ];
}
function line() {
  if (S.busy) return [el("span", "dot", {}), el("span", "", {}, (S.doing || "Working on it") + "…")];
  if (panel) return [el("b", "", {}, panel.title), el("span", "grow", {}), panel.top ? null : [el("button", "pill", { type: "button", onclick: shut }, panel.done ? "Cancel" : "Close"), panel.done ? pill(panel.doneText || "Done", function () { panel.done(); }, true) : null]];
  if (sel) return [el("b", "", {}, KIND.name(sel)), el("span", "soft", {}, "Tap a tool, or say it below."), el("span", "grow", {}), el("button", "round small", { type: "button", "aria-label": "Let go of it", onclick: function () { touch(null); } }, icon("close", 16))];
  if (S.error) return [el("span", "bad", {}, S.error)];
  return [el("span", "", {}, ((S.takes || []).length > 1 ? "" : S.reply) || KIND.hint())];
}
function draw() {
  if (!S) return;
  document.body.className = S.kind + (S.busy ? " busy" : "") + (panel ? " open" : "") + (panel && panel.top ? " top" : "") + (S.wide ? " wide" : "") + (sel ? " marked" : "");
  clear($("bar")); bar().forEach(function (n) { if (n) $("bar").appendChild(n); });
  var top = clear($("top"));
  if (panel && panel.top && !S.busy) top.appendChild(el("div", "sheet", {}, [el("div", "row", {}, [el("b", "", {}, panel.title), el("span", "grow", {}), pill("Cancel", shut), pill(panel.doneText, function () { panel.done(); }, true)]), panel.body()]));
  top.hidden = !top.firstChild;
  var l = clear($("line"));
  l.appendChild(el("div", "row", {}, panel && panel.top ? [] : line()));
  l.hidden = !!(panel && panel.top);
  var t = clear($("tools"));
  if (panel && !panel.top) t.appendChild(el("div", "panel", {}, panel.body()));
  else if (!panel && !S.busy) t.appendChild(el("div", "tools", {}, KIND.tools(sel)));
  t.hidden = !t.firstChild;
  KIND.draw();
}
window.tzLive = function (n) {
  if (!n || typeof n !== "object" || typeof n.kind !== "string") return;
  var was = S, other = !was || was.id !== n.id || was.v !== n.v;
  S = n;
  clearTimeout(busyFor);
  if (other || n.busy) { panel = null; if (sel) { sel = null; up({ t: "pick", pick: null }); } }
  KIND = n.kind === "sound" ? SONG : PICTURE;
  if (other) KIND.open(was);
  draw();
};
window.addEventListener("resize", function () { if (S) KIND.draw(); });
`;
