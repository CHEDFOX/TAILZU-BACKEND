/**
 * THE EDITOR'S PAGE, WHAT IS SEEN: a picture or a video on show, and what a finger does to it. A line drawn round a part (or a tap on it)
 * marks that part; words, a picture laid on top and the crop are dragged where they go; light and looks show at once, drawn here with the
 * same curves the real edit is made with (pixels.ts), which is only then asked for.
 */
export const SEEN = String.raw`
var box = null, shown = null, over = null, lay = null, marks = null, path = null;

function peek(o) { if (!box) return; var i = box.querySelector(".first"); if (o && !i) box.insertBefore(el("img", "first", { src: S.first, alt: "The original" }), over); else if (!o && i) i.remove(); }

/** Where a finger is, as shares of the picture. */
function at(e) { var r = box.getBoundingClientRect(); return [clamp((e.clientX - r.left) / r.width, 0, 1), clamp((e.clientY - r.top) / r.height, 0, 1)]; }
/** A press followed until it is let go, wherever the finger goes. */
function follow(e, move, end) {
  e.preventDefault(); e.stopPropagation();
  var id = e.pointerId;
  function m(x) { if (x.pointerId === id) { x.preventDefault(); move(x); } }
  function u(x) { if (x.pointerId !== id) return; window.removeEventListener("pointermove", m); window.removeEventListener("pointerup", u); window.removeEventListener("pointercancel", u); if (end) end(x); }
  window.addEventListener("pointermove", m, { passive: false }); window.addEventListener("pointerup", u); window.addEventListener("pointercancel", u);
}
function around(pts) {
  var xs = pts.map(function (p) { return p[0]; }), ys = pts.map(function (p) { return p[1]; });
  var x = Math.min.apply(0, xs), y = Math.min.apply(0, ys);
  return { x: r3(x), y: r3(y), w: r3(Math.max(0.01, Math.max.apply(0, xs) - x)), h: r3(Math.max(0.01, Math.max.apply(0, ys) - y)) };
}
function thin(pts, most) { var step = Math.max(1, pts.length / most), out = []; for (var i = 0; i < pts.length; i += step) out.push([r3(pts[Math.floor(i)][0]), r3(pts[Math.floor(i)][1])]); return out; }

function mark(e) {
  if (S.busy || (panel && !panel.over) || !e.isPrimary) return;
  if (panel) return;
  var r = box.getBoundingClientRect(), p0 = at(e), pts = [p0], far = 0, was = sel;
  if (KIND.pause) KIND.pause();
  follow(e, function (m) {
    var p = at(m), l = pts[pts.length - 1];
    if (Math.hypot((p[0] - l[0]) * r.width, (p[1] - l[1]) * r.height) < 3) return;
    pts.push(p);
    far = Math.max(far, Math.hypot((p[0] - p0[0]) * r.width, (p[1] - p0[1]) * r.height));
    path = pts; over_();
  }, function () {
    path = null;
    var time = was && was.to !== undefined ? { from: was.from, to: was.to } : {};
    if (far < 10) {
      // A tap: the words that are there, else a round part under the finger. A tap beside a marked part lets go of it.
      var w = (S.found || []).filter(function (f) { return p0[0] >= f.area.x - 0.01 && p0[0] <= f.area.x + f.area.w + 0.01 && p0[1] >= f.area.y - 0.01 && p0[1] <= f.area.y + f.area.h + 0.01; })[0];
      if (w) return retype(w);
      if (was && was.area) return touch(time.to !== undefined ? time : null);
      var R = Math.min(r.width, r.height) * 0.13;
      pts = [];
      for (var i = 0; i < 28; i++) pts.push([clamp(p0[0] + Math.cos(i / 28 * 6.2832) * R / r.width, 0, 1), clamp(p0[1] + Math.sin(i / 28 * 6.2832) * R / r.height, 0, 1)]);
    }
    var a = around(pts);
    if (a.w * r.width < 14 || a.h * r.height < 14) return touch(was);
    touch({ area: a, shape: thin(pts, 60), from: time.from, to: time.to });
  });
}

/** The marked part, drawn over it: the rest a little darker, a line round it. */
function over_() {
  clear(over);
  if (panel && panel.over) { panel.over(); return; }
  var pts = path || (sel && sel.shape);
  if (!pts && !S.busy) {
    (S.found || []).forEach(function (f) { ["word under", "word"].forEach(function (c) { over.appendChild(svg("rect", { "class": c, x: f.area.x * 1000, y: f.area.y * 1000, width: f.area.w * 1000, height: f.area.h * 1000, rx: 6 })); }); });
    return;
  }
  if (!pts) return;
  var d = "M" + pts.map(function (p) { return (p[0] * 1000).toFixed(1) + " " + (p[1] * 1000).toFixed(1); }).join("L") + (path ? "" : "Z");
  if (!path) over.appendChild(svg("path", { "class": "dim", d: "M0 0H1000V1000H0Z" + d, "fill-rule": "evenodd" }));
  over.appendChild(svg("path", { "class": "halo", d: d })); over.appendChild(svg("path", { "class": "ring", d: d }));
}

// ---------------------------------------------------------------------------------------------- light and looks, seen at once

/** A smooth line through these points, as 33 steps: how ffmpeg's curves draws it. */
function curve(pts) {
  var n = pts.length, x = pts.map(function (p) { return p[0]; }), y = pts.map(function (p) { return p[1]; }), m = [], i;
  if (n > 2) {
    var a = [0], c = [0], b = [1], r = [0];
    for (i = 1; i < n - 1; i++) { a[i] = (x[i] - x[i - 1]) / 6; b[i] = (x[i + 1] - x[i - 1]) / 3; c[i] = (x[i + 1] - x[i]) / 6; r[i] = (y[i + 1] - y[i]) / (x[i + 1] - x[i]) - (y[i] - y[i - 1]) / (x[i] - x[i - 1]); }
    a[n - 1] = 0; b[n - 1] = 1; c[n - 1] = 0; r[n - 1] = 0;
    for (i = 1; i < n; i++) { var k = a[i] / b[i - 1]; b[i] -= k * c[i - 1]; r[i] -= k * r[i - 1]; }
    for (i = n - 1; i >= 0; i--) m[i] = (r[i] - (i < n - 1 ? c[i] * m[i + 1] : 0)) / b[i];
  } else m = [0, 0];
  var out = [];
  for (i = 0; i <= 32; i++) {
    var v = i / 32, j = 0;
    while (j < n - 2 && v > x[j + 1]) j++;
    var h = x[j + 1] - x[j], t = v - x[j], s = (y[j + 1] - y[j]) / h - h * (2 * m[j] + m[j + 1]) / 6;
    out.push(clamp(y[j] + t * (s + t * (m[j] / 2 + t * (m[j + 1] - m[j]) / (6 * h))), 0, 1));
  }
  return out;
}
/** Contrast in a straight line about the middle. */
function steep(k) { return [0, 1].map(function (v) { return 0.5 + (v - 0.5) * k; }); }
function bend(k) { return [[0, 0], [0.25, 0.25 - k * 0.11], [0.75, 0.75 + k * 0.11], [1, 1]]; }
/** Colour pushed in the shadows, the middle and the lights, a table for each of red, green and blue. */
function balance(lo, mid, hi) {
  return [0, 1, 2].map(function (c) {
    var out = [];
    for (var i = 0; i <= 32; i++) {
      var v = i / 32, L = 2 * v;
      var s = clamp((0.333 - L) * 4 + 0.5, 0, 1) * 0.7, m = clamp((L - 0.333) * 4 + 0.5, 0, 1) * clamp((1 - L - 0.333) * 4 + 0.5, 0, 1) * 0.7, h = clamp((L + 0.333 - 1) * 4 + 0.5, 0, 1) * 0.7;
      out.push(clamp(v + lo[c] * s + mid[c] * m + hi[c] * h, 0, 1));
    }
    return out;
  });
}
var LOOKS = {
  "black-white": [{ sat: 0 }], vintage: [{ rgb: [curve([[0, 0.11], [0.42, 0.51], [1, 0.95]]), curve([[0, 0], [0.5, 0.48], [1, 1]]), curve([[0, 0.22], [0.49, 0.44], [1, 0.8]])] }, { sat: 0.85 }],
  warm: [{ rgb: balance([0, 0, 0], [0.1, 0.02, -0.1], [0.05, 0, -0.05]) }], cool: [{ rgb: balance([0, 0, 0], [-0.08, 0, 0.1], [-0.04, 0, 0.05]) }],
  cinematic: [{ line: steep(1.08) }, { sat: 0.95 }, { rgb: balance([-0.07, 0, 0.08], [0, 0, 0], [0.07, 0, -0.06]) }],
  vivid: [{ line: steep(1.06) }, { sat: 1.35 }], fade: [{ all: curve([[0, 0.09], [0.5, 0.52], [1, 0.94]]) }, { sat: 0.85 }],
  noir: [{ sat: 0 }, { all: curve(bend(0.6)) }, { edges: 1 }], dreamy: [{ glow: 0.4 }], grain: [{ grain: 1 }]
};
function lightSteps(o) {
  var f = [];
  if (o.brightness) f.push({ all: curve(o.brightness > 0 ? [[0, 0], [0.5, 0.5 + o.brightness * 0.35], [1, 1]] : [[0, 0], [1, 1 + o.brightness * 0.75]]) });
  if (o.contrast) f.push({ all: curve(bend(o.contrast)) });
  if (o.saturation) f.push({ sat: 1 + o.saturation });
  if (o.warmth) f.push({ rgb: balance([0, 0, 0], [o.warmth * 0.22, o.warmth * 0.03, -o.warmth * 0.22], [o.warmth * 0.1, 0, -o.warmth * 0.1]) });
  if (o.sharpness > 0) f.push({ sharp: o.sharpness });
  if (o.blur) f.push({ blur: o.blur });
  return f;
}
function filterOf(id, steps, edge) {
  var f = svg("filter", { id: id, x: 0, y: 0, width: 1, height: 1, "color-interpolation-filters": "sRGB" });
  steps.forEach(function (s) {
    if (s.all || s.rgb) { var t = svg("feComponentTransfer"); ["R", "G", "B"].forEach(function (c, i) { t.appendChild(svg("feFunc" + c, { type: "table", tableValues: (s.all || s.rgb[i]).map(function (v) { return v.toFixed(3); }).join(" ") })); }); f.appendChild(t); }
    if (s.line) { var l = svg("feComponentTransfer"); ["R", "G", "B"].forEach(function (c) { l.appendChild(svg("feFunc" + c, { type: "linear", slope: s.line[1] - s.line[0], intercept: s.line[0] })); }); f.appendChild(l); }
    if (s.sat !== undefined) {
      var a = s.sat, q = 1 - a, w = [0.299 * q, 0.587 * q, 0.114 * q];
      f.appendChild(svg("feColorMatrix", { type: "matrix", values: [w[0] + a, w[1], w[2], 0, 0, w[0], w[1] + a, w[2], 0, 0, w[0], w[1], w[2] + a, 0, 0, 0, 0, 0, 1, 0].map(function (v) { return v.toFixed(4); }).join(" ") }));
    }
    if (s.blur) f.appendChild(svg("feGaussianBlur", { stdDeviation: (s.blur * edge / 40).toFixed(2), edgeMode: "duplicate" }));
    if (s.sharp) { var k = s.sharp * 0.55; f.appendChild(svg("feConvolveMatrix", { order: 3, kernelMatrix: [0, -k, 0, -k, 1 + 4 * k, -k, 0, -k, 0].join(" "), preserveAlpha: "true", edgeMode: "duplicate" })); }
    if (s.glow) { f.appendChild(svg("feGaussianBlur", { "in": "SourceGraphic", stdDeviation: (edge / 45).toFixed(2), result: "g" })); f.appendChild(svg("feBlend", { "in": "SourceGraphic", in2: "g", mode: "screen", result: "b" })); f.appendChild(svg("feComposite", { "in": "b", in2: "SourceGraphic", operator: "arithmetic", k1: 0, k2: s.glow, k3: 1 - s.glow, k4: 0 })); }
    if (s.grain) { f.appendChild(svg("feTurbulence", { type: "fractalNoise", baseFrequency: 0.9, numOctaves: 2, result: "n" })); f.appendChild(svg("feColorMatrix", { "in": "n", type: "matrix", values: "0 0 0 0 .5 0 0 0 0 .5 0 0 0 0 .5 .5 0 0 0 -.08", result: "m" })); f.appendChild(svg("feBlend", { "in": "SourceGraphic", in2: "m", mode: "soft-light" })); }
  });
  return f;
}
/** Shows the steps on the thing, or only on the marked part of it, before anything is asked for. */
function preview(steps) {
  var defs = clear($("defs")), old = box.querySelector(".part");
  if (old) old.remove();
  shown.style.filter = ""; shown.style.webkitMaskImage = ""; box.style.background = "";
  if (!steps || !steps.length) return;
  var r = box.getBoundingClientRect();
  defs.appendChild(filterOf("fx", steps, Math.max(r.width, r.height)));
  if (sel && sel.shape) {
    var part = S.kind === "image" ? el("img", "part", { src: S.url, alt: "" }) : el("canvas", "part", {});
    if (S.kind !== "image") { part.width = Math.round(r.width); part.height = Math.round(r.height); try { part.getContext("2d").drawImage(shown, 0, 0, part.width, part.height); } catch (e) { /* no frame yet */ } }
    // The edge is cut outside the filter, so a blur stays inside it.
    var hold = el("div", "part", { style: { clipPath: "polygon(" + sel.shape.map(function (p) { return p[0] * 100 + "% " + p[1] * 100 + "%"; }).join(",") + ")" } }, part);
    part.className = ""; part.style.filter = "url(#fx)";
    box.insertBefore(hold, over);
  } else {
    shown.style.filter = "url(#fx)";
    // Darker towards the corners, as the real one is.
    if (steps.some(function (x) { return x.edges; })) { shown.style.webkitMaskImage = "radial-gradient(farthest-corner, #000, rgba(0,0,0,.82) 50%, rgba(0,0,0,.62) 75%, rgba(0,0,0,.43))"; box.style.background = "#000"; }
  }
}

function lightPanel() {
  var v = { brightness: 0, contrast: 0, saturation: 0, warmth: 0, sharpness: 0, blur: 0 };
  function set(k) { return function (n) { v[k] = n; preview(lightSteps(v)); }; }
  open({ title: "Adjust", end: function () { preview(null); }, body: function () {
    return [slider("Light", v.brightness, -1, 1, set("brightness")), slider("Contrast", v.contrast, -1, 1, set("contrast")), slider("Colour", v.saturation, -1, 1, set("saturation")), slider("Warmth", v.warmth, -1, 1, set("warmth")), slider("Sharp", v.sharpness, 0, 1, set("sharpness")), slider("Blur", v.blur, 0, 1, set("blur"))];
  }, done: function () {
    var op = { do: "adjust" }, any = false;
    for (var k in v) if (v[k]) { op[k] = r3(v[k]); any = true; }
    if (any) act(op); else shut();
  } });
}
function lookPanel() {
  var pick = null, still = S.kind === "image" ? S.url : null;
  open({ title: "Looks", end: function () { preview(null); }, body: function () {
    return el("div", "looks", {}, Object.keys(LOOKS).map(function (k) {
      var pic = still ? el("img", "", { src: still, alt: "" }) : frame(0.4);
      if (!$("lk-" + k)) $("looks").appendChild(filterOf("lk-" + k, LOOKS[k], 64));
      pic.style.filter = "url(#lk-" + k + ")";
      return el("button", "look" + (pick === k ? " lit" : ""), { type: "button", onclick: function () { pick = k; draw(); preview(LOOKS[k]); } }, [el("span", "", {}, pic), k === "black-white" ? "B & W" : k.charAt(0).toUpperCase() + k.slice(1)]);
    }));
  }, done: function () { if (pick) act({ do: "look", pick: pick }); else shut(); } });
}

// ---------------------------------------------------------------------------------------------- dragged into place

/** Something laid on the picture that a finger moves by its middle. */
function drag(node, spot, moved) {
  node.addEventListener("pointerdown", function (e) {
    if (e.target.tagName === "INPUT") return;
    var a = at(e), s = { x: spot.x, y: spot.y };
    follow(e, function (m) { var b = at(m); spot.x = clamp(s.x + b[0] - a[0], 0.02, 0.98); spot.y = clamp(s.y + b[1] - a[1], 0.02, 0.98); if (Math.abs(spot.x - 0.5) < 0.015) spot.x = 0.5; moved(); });
  });
}
var INKS = ["#ffffff", "#0a0a0a", "#ffd400", "#ff5a3c", "#ff7ab8", "#3f7bff", "#1fa866"];
function wordsPanel() {
  var spot = sel && sel.area ? { x: sel.area.x + sel.area.w / 2, y: sel.area.y + sel.area.h / 2 } : { x: 0.5, y: 0.82 }, size = 0.09, ink = INKS[0], f, tag;
  f = el("input", "type", { placeholder: "Type your words", maxLength: 200, "aria-label": "Your words", oninput: place });
  function place() {
    var r = box.getBoundingClientRect(), px = size * Math.min(r.width, r.height);
    tag.textContent = f.value || "Your words";
    tag.style.left = spot.x * 100 + "%"; tag.style.top = spot.y * 100 + "%"; tag.style.fontSize = px / 1.2 + "px"; tag.style.color = ink; tag.style.opacity = f.value ? 1 : 0.6;
    var dark = parseInt(ink.slice(1, 3), 16) * 0.299 + parseInt(ink.slice(3, 5), 16) * 0.587 + parseInt(ink.slice(5, 7), 16) * 0.114 < 110;
    tag.style.textShadow = "0 0 " + px * 0.09 + "px " + (dark ? "#fff" : "#000") + ",0 0 " + px * 0.04 + "px " + (dark ? "#fff" : "#000");
  }
  open({ title: "Words", top: true, doneText: "Add", over: function () { if (!tag) { tag = el("div", "tag", {}); drag(tag, spot, place); } lay.appendChild(tag); place(); }, start: function () { f.focus(); },
    body: function () { return [f, slider("Size", size, 0.03, 0.28, function (v) { size = v; place(); }), el("div", "inks", {}, INKS.map(function (c) { return el("button", "ink" + (c === ink ? " lit" : ""), { type: "button", "aria-label": "Colour " + c, style: { background: c }, onclick: function () { ink = c; draw(); f.focus(); } }); })), el("p", "note", {}, "Drag the words to where they go.")]; },
    done: function () { var v = f.value.trim(); if (!v) { f.focus(); return; } var t = sel && sel.to !== undefined ? { from: r3(sel.from), to: r3(sel.to) } : {}; send([{ do: "text", text: v, amount: r3(size), color: ink, spot: { x: r3(spot.x), y: r3(spot.y) }, from: t.from, to: t.to }]); } });
}
function logoPanel() {
  var spot = { x: 0.82, y: 0.14 }, size = 0.22, tag;
  function place() { tag.style.left = spot.x * 100 + "%"; tag.style.top = spot.y * 100 + "%"; tag.style.width = size * 100 + "%"; }
  open({ title: "Picture on top", over: function () { if (!tag) { tag = el("div", "tag logo", {}, "Your picture"); drag(tag, spot, place); } lay.appendChild(tag); place(); },
    body: function () { return [el("p", "note", {}, "Add the logo or picture with + below, then drag the box to where it goes."), slider("Size", size, 0.05, 1, function (v) { size = v; place(); })]; },
    done: function () { var t = sel && sel.to !== undefined ? { from: r3(sel.from), to: r3(sel.to) } : {}; send([{ do: "place", file: 1, amount: r3(size), spot: { x: r3(spot.x), y: r3(spot.y) }, from: t.from, to: t.to }], { files: true }); } });
}

var SHAPES = [["Free", 0], ["Square", 1], ["4:5", 0.8], ["9:16", 0.5625], ["16:9", 16 / 9], ["3:2", 1.5]];
function cropPanel() {
  var c = { x: 0, y: 0, w: 1, h: 1 }, ratio = 0, full = (S.w || 1) / (S.h || 1), frameBox;
  function fit(r) { ratio = r; if (!r) return; var k = r / full; c = k <= 1 ? { x: (1 - k) / 2, y: 0, w: k, h: 1 } : { x: 0, y: (1 - 1 / k) / 2, w: 1, h: 1 / k }; }
  function place() { ["x", "y", "w", "h"].forEach(function (k, i) { frameBox.style[["left", "top", "width", "height"][i]] = c[k] * 100 + "%"; }); }
  function pull(e, sx, sy) {
    var a = at(e), s = { x: c.x, y: c.y, w: c.w, h: c.h };
    follow(e, function (m) {
      var b = at(m), dx = b[0] - a[0], dy = b[1] - a[1], x0 = s.x, y0 = s.y, x1 = s.x + s.w, y1 = s.y + s.h;
      if (!sx && !sy) { c.x = clamp(s.x + dx, 0, 1 - s.w); c.y = clamp(s.y + dy, 0, 1 - s.h); place(); return; }
      if (sx < 0) x0 = clamp(x0 + dx, 0, x1 - 0.08); if (sx > 0) x1 = clamp(x1 + dx, x0 + 0.08, 1);
      if (sy < 0) y0 = clamp(y0 + dy, 0, y1 - 0.08); if (sy > 0) y1 = clamp(y1 + dy, y0 + 0.08, 1);
      if (ratio) {
        // The shape is kept: the side that was not pulled follows, inside the picture.
        var k = ratio / full, w = x1 - x0, h = y1 - y0;
        if (sx) h = w / k; else w = h * k;
        var roomW = sx < 0 ? x1 : 1 - x0, roomH = sy < 0 ? y1 : 1 - y0, by = Math.min(1, roomW / w, roomH / h);
        w *= by; h *= by;
        if (sx < 0) x0 = x1 - w; else x1 = x0 + w;
        if (sy < 0) y0 = y1 - h; else y1 = y0 + h;
      }
      c = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }; place();
    });
  }
  sel = null;
  open({ title: "Crop", over: function () {
    if (!frameBox) {
      frameBox = el("div", "crop", { onpointerdown: function (e) { pull(e, 0, 0); } }, [el("i", "g1", {}), el("i", "g2", {})].concat([[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]].map(function (h) {
        return el("b", "h", { style: { left: (h[0] + 1) * 50 + "%", top: (h[1] + 1) * 50 + "%" }, onpointerdown: function (e) { pull(e, h[0], h[1]); } });
      })));
    }
    lay.appendChild(frameBox); place();
  }, body: function () {
    return [el("div", "wrap", {}, SHAPES.map(function (s) { return pill(s[0], function () { fit(s[1]); draw(); }, ratio === s[1]); })),
      el("div", "wrap", {}, [pill("Turn", function () { send([{ do: "rotate", amount: 90 }]); }), pill("Mirror", function () { send([{ do: "flip", pick: "across" }]); })])];
  }, done: function () { if (c.w > 0.995 && c.h > 0.995) shut(); else send([{ do: "crop", area: { x: r3(c.x), y: r3(c.y), w: r3(c.w), h: r3(c.h) } }]); } });
}

// ---------------------------------------------------------------------------------------------- what a model makes

function retype(w) { sel = null; ask({ title: "Type over it", value: w.text, note: "The new words go in the same lettering and place.", done: function (v) { if (v === w.text) shut(); else tell(v, { as: "retype", was: w.text, area: w.area }); } }); }
var HUES = [["Red", "#c8322b"], ["Orange", "#e67e22"], ["Yellow", "#e8c22d"], ["Green", "#2f8f4e"], ["Teal", "#1d8f8f"], ["Blue", "#2f5fd0"], ["Purple", "#7a45b8"], ["Pink", "#e36aa0"], ["Brown", "#7a5236"], ["White", "#f4f4f4"], ["Grey", "#8c8c8c"], ["Black", "#161616"]];
function huePanel() {
  open({ title: "New colour", body: function () { return el("div", "inks", {}, HUES.map(function (h) { return el("button", "ink", { type: "button", "aria-label": h[0], title: h[0], style: { background: h[1] }, onclick: function () { act({ do: "change", text: "Recolour the thing there to " + h[0].toLowerCase() + ". Keep its shape, material, folds, texture, highlights and shadows" }); } }); })); } });
}
function changePanel() { ask({ title: "Change this part", hint: "a blue door, flowers, a cat…", done: function (v) { tell(v); } }); }
var ANGLES = [["Closer", "Seen from closer, the camera moved in"], ["Wider", "Seen from further back, with more of the place around"], ["From above", "Seen from high above, looking down"], ["From below", "Seen from low down, looking up"], ["From the left", "Seen from the left side, the camera moved a quarter way round to the left"], ["From the right", "Seen from the right side, the camera moved a quarter way round to the right"], ["From behind", "Seen from behind"]];
var LIGHTS = [["Golden hour", "Warm, low golden-hour sunlight from one side, long soft shadows"], ["Soft window", "Soft daylight from a large window on one side"], ["Overcast", "Even, soft light of an overcast day"], ["Studio", "Clean studio light, a large soft key light and gentle fill"], ["Night", "Night, moonlight with cool dim light and deep but readable shadows"], ["Neon", "Neon signs at night, pink and blue light on the subject"], ["Candlelight", "Warm, flickering candlelight close by"], ["Backlit", "Strong light from behind, a bright rim round the subject"]];
function anglePanel() { choose("New angle", ANGLES, function (x) { act({ do: "change", pick: "angle", text: x[1] }); }); }
function relight() { choose("New light", LIGHTS, function (x) { act({ do: "change", pick: "light", text: x[1] }); }); }

/** The tools for a marked part, on a picture or a video. */
function partTools() {
  return [tool("change", "Change", changePanel), tool("erase", "Remove", function () { act({ do: "erase" }); }), tool("colour", "Recolour", huePanel), tool("adjust", "Adjust", lightPanel), tool("blur", "Blur", function () { act({ do: "adjust", blur: 0.5 }); }), tool("look", "Looks", lookPanel)];
}

/** The size the thing is shown at: as big as fits. */
function fitBox() {
  var r = $("stage").getBoundingClientRect(), k = (S.w || 4) / (S.h || 3), w = Math.min(r.width, r.height * k);
  box.style.width = Math.floor(w) + "px"; box.style.height = Math.floor(w / k) + "px";
}
var PICTURE = {
  hint: function () { return S.kind === "image" ? (S.found ? "Tap the words to type over them." : "Draw round a part to change only that.") : "Tap a shot, or draw round something in it."; },
  name: function (s) { var n = s.to === undefined ? "" : (nameAt(s) || "Part") + ", " + clock(s.from) + " to " + clock(s.to); return s.area ? n ? "In " + n.charAt(0).toLowerCase() + n.slice(1) : "This part" : n; },
  open: function (was) {
    var st = clear($("stage"));
    over = svg("svg", { "class": "over", viewBox: "0 0 1000 1000", preserveAspectRatio: "none" });
    lay = el("div", "lay", {});
    shown = S.kind === "image" ? el("img", "it", { src: S.url, alt: S.name || "", draggable: false }) : clipEl(was);
    box = el("div", "box", { onpointerdown: mark }, [shown, over, lay]);
    st.appendChild(box);
    st.appendChild(el("div", "veil", {}));
    if (S.kind === "video") clipOpen();
    clear($("time")); $("time").hidden = S.kind !== "video";
    if (S.kind === "video") TRACK.open($("time"));
  },
  tools: function (s) {
    if (S.kind === "video") return clipTools(s);
    if (s) return partTools();
    return [tool("crop", "Crop", cropPanel), tool("adjust", "Adjust", lightPanel), tool("look", "Looks", lookPanel), tool("words", "Add words", wordsPanel), tool("retype", "Words in it", function () { if (S.found) { S.reply = S.found.length ? "Tap the words to type over them." : "I can't see any words in it."; draw(); } else { up({ t: "words" }); working("Reading the words in it"); } }),
      tool("logo", "Logo", logoPanel), tool("cutout", "Cut out", function () { act({ do: "cutout" }); }), tool("angle", "New angle", anglePanel), tool("light", "New light", relight)];
  },
  pause: function () { if (S.kind === "video") pause(); },
  draw: function () {
    clear(lay);
    if (!(panel && panel.end)) preview(null);
    fitBox(); over_();
    if (S.kind === "video") TRACK.draw();
  }
};
`;
