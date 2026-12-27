/**
 * THE EDITOR'S PAGE, WHAT RUNS IN TIME: a video's strip of frames and a song's wave, both in parts. A tap picks a shot or a part of the
 * song, its two ends are dragged to trim it, its middle to move it somewhere else, and anywhere beside it to look or listen along.
 */
export const TIMED = String.raw`
var play = null, trackRaf = 0, HUE = ["#cfe0ff", "#ffd9c9", "#d6efd4", "#f3d7ee", "#fbe7b2", "#cdeeed", "#e0d8fa", "#ead9c6"];

/** The parts there are: a video's shots, a song's sections. */
function partsOf() {
  var see = S.see || {}, len = S.s || 0;
  if (S.kind === "sound") return (see.parts || []).map(function (p) { return { from: p[1], to: p[2], name: p[0] }; });
  var at = [0].concat(see.cuts || [], [len]);
  return at.slice(0, -1).map(function (a, i) { return { from: a, to: at[i + 1], name: "" }; });
}
function nameAt(s) {
  var parts = partsOf(), i = parts.findIndex(function (p) { return Math.abs(p.from - s.from) < 0.06 && Math.abs(p.to - s.to) < 0.06; });
  if (i < 0) return "";
  return S.kind === "sound" ? parts[i].name || "Part " + (i + 1) : parts.length > 1 ? "Shot " + (i + 1) : "";
}
/** One frame of the strip, the one nearest a share of the way through. */
function frame(share) {
  var t = S.see && S.see.strip, n = el("div", "frame", {});
  if (!t) return n;
  var i = Math.min(t.n - 1, Math.floor(share * t.n)), rows = Math.ceil(t.n / t.cols);
  n.style.backgroundImage = "url(\"" + t.url + "\")"; n.style.backgroundSize = t.cols * 100 + "% " + rows * 100 + "%";
  n.style.backgroundPosition = (t.cols > 1 ? (i % t.cols) / (t.cols - 1) * 100 : 0) + "% " + (rows > 1 ? Math.floor(i / t.cols) / (rows - 1) * 100 : 0) + "%";
  return n;
}
function pause() { if (play && !play.paused) play.pause(); }
function toggle() {
  if (!play) return;
  if (!play.paused) { play.pause(); return; }
  if (sel && sel.to !== undefined && (play.currentTime < sel.from - 0.05 || play.currentTime > sel.to - 0.1)) play.currentTime = sel.from;
  var p = play.play(); if (p && p.catch) p.catch(function () { /* the phone wants another tap */ });
}
function seek(t) { if (!play) return; try { play.currentTime = clamp(t, 0, Math.max(0, S.s - 0.03)); } catch (e) { /* not loaded yet */ } TRACK.head(t); }
function wire(m) {
  play = m;
  m.addEventListener("play", function () { document.body.classList.add("playing"); tick(); TRACK.button(); });
  m.addEventListener("pause", function () { document.body.classList.remove("playing"); TRACK.button(); });
}
function tick() {
  cancelAnimationFrame(trackRaf);
  if (!play || play.paused) return;
  // What is picked is played, and no more.
  if (sel && sel.to !== undefined && play.currentTime >= sel.to) { play.pause(); play.currentTime = sel.from; }
  TRACK.head(play.currentTime);
  trackRaf = requestAnimationFrame(tick);
}

var TRACK = (function () {
  var host = null, rail = null, needle = null, sig = "", clockEl = null, btn = null, ghost = null;
  function len() { return S.s || 1; }
  function secs(e) { var r = rail.getBoundingClientRect(); return clamp((e.clientX - r.left) / r.width, 0, 1) * len(); }
  function per() { return rail.getBoundingClientRect().width / len(); }
  /** Brought to a cut or an end when it is near one. */
  function near(t, not) {
    var best = t, by = 9 / per();
    partsOf().forEach(function (p) { [p.from, p.to].forEach(function (x) { if (x !== not && Math.abs(x - t) < by) { by = Math.abs(x - t); best = x; } }); });
    return best;
  }
  function down(e) {
    if (S.busy || (panel && !(panel.end)) || !e.isPrimary) return;
    var t0 = secs(e), x0 = e.clientX, moved = false, end = e.target.getAttribute("data-end");
    if (end && sel) {
      var s0 = { from: sel.from, to: sel.to };
      pause();
      return follow(e, function (m) {
        var t = near(s0[end] + secs(m) - t0);
        if (end === "from") sel.from = clamp(t, 0, sel.to - 0.2); else sel.to = clamp(t, sel.from + 0.2, len());
        seek(end === "from" ? sel.from : sel.to - 0.04); paint(); words();
      }, function () { touch(sel); });
    }
    var inside = sel && sel.to !== undefined && t0 >= sel.from && t0 <= sel.to && !panel;
    follow(e, function (m) {
      if (!moved && Math.abs(m.clientX - x0) < 7) return;
      moved = true;
      if (inside) carry(secs(m), t0); else { pause(); seek(secs(m)); }
    }, function (m) {
      if (moved && inside) return drop(secs(m));
      if (moved || panel) return;
      if (inside) return seek(t0);
      var part = partsOf().filter(function (p) { return t0 >= p.from && t0 < p.to; })[0], area = sel && sel.area;
      // All of it is one part: a few seconds round the finger, with ends to drag.
      if (!part || part.to - part.from > len() - 0.3) { var w = Math.min(len() / 3, S.kind === "sound" ? 12 : 3); part = { from: clamp(t0 - w / 2, 0, len() - w), to: clamp(t0 + w / 2, w, len()) }; }
      seek(part.from);
      touch({ from: part.from, to: part.to, area: area || undefined, shape: area ? sel.shape : undefined });
    });
  }
  /** Where a part being moved would go: between two others, or at an end. */
  function slot(t) {
    var best = null;
    [0, len()].concat(partsOf().map(function (p) { return p.from; })).forEach(function (x) { if (x > sel.from - 0.05 && x < sel.to + 0.05) return; if (best === null || Math.abs(x - t) < Math.abs(best - t)) best = x; });
    // Back over its own place: nowhere.
    return t > sel.from - 0.05 && t < sel.to + 0.05 ? null : best;
  }
  function carry(t, t0) {
    var s = slot(t);
    if (!ghost) { ghost = el("div", "ghost", {}); rail.appendChild(ghost); }
    ghost.style.left = (sel.from + t - t0) / len() * 100 + "%"; ghost.style.width = (sel.to - sel.from) / len() * 100 + "%";
    var d = rail.querySelector(".slot"); if (!d) { d = el("i", "slot", {}); rail.appendChild(d); }
    d.style.left = (s === null ? -9 : s / len() * 100) + "%";
  }
  function drop(t) {
    var s = slot(t), a = sel;
    [ghost, rail.querySelector(".slot")].forEach(function (n) { if (n) n.remove(); });
    ghost = null;
    if (s !== null) send([{ do: "move", from: r3(a.from), to: r3(a.to), amount: r3(s) }]);
  }
  function words() { var b = $("line").querySelector("b"); if (b && sel) b.textContent = KIND.name(sel); }
  function wave(c) {
    var see = S.see || {}, k = see.peaks || "", r = rail.getBoundingClientRect(), d = window.devicePixelRatio || 1, g = c.getContext("2d");
    c.width = Math.round(r.width * d); c.height = Math.round(r.height * d);
    g.clearRect(0, 0, c.width, c.height);
    if (!k) return;
    var step = 3.4 * d, bars = Math.max(1, Math.floor(c.width / step)), top = S.kind === "sound" ? 26 * d : 0, room = c.height - top;
    for (var i = 0; i < bars; i++) {
      var v = parseInt(k.charAt(Math.min(k.length - 1, Math.floor(i / bars * k.length))), 36) / 35, h = Math.max(2 * d, v * room * (S.kind === "sound" ? 0.84 : 0.9));
      g.fillStyle = S.kind === "sound" ? "rgba(10,10,10,.78)" : "rgba(255,255,255,.85)";
      g.fillRect(i * step, top + (room - h) / 2, 2 * d, h);
    }
  }
  function paint() {
    if (!rail) return;
    var see = S.see || {}, parts = partsOf(), now = [S.id, S.v, !!S.see, rail.clientWidth, rail.clientHeight].join();
    if (now !== sig) {
      sig = now;
      clear(rail);
      if (S.kind === "video") {
        var n = see.strip ? Math.max(5, Math.min(see.strip.n, Math.round(rail.clientWidth / 46))) : 0, tiles = el("div", "tiles", {});
        for (var i = 0; i < n; i++) tiles.appendChild(frame((i + 0.5) / n));
        rail.appendChild(tiles);
        parts.slice(1).forEach(function (p) { rail.appendChild(el("i", "cutline", { style: { left: p.from / len() * 100 + "%" } })); });
      } else {
        var names = {}, n2 = 0;
        parts.forEach(function (p, i) {
          var key = p.name || "part " + i;
          if (names[key] === undefined) names[key] = n2++;
          rail.appendChild(el("div", "block", { style: { left: p.from / len() * 100 + "%", width: (p.to - p.from) / len() * 100 + "%", background: HUE[names[key] % HUE.length] } }, el("span", "", {}, parts.length > 1 && (p.to - p.from) * per() > 12 + 7.5 * (p.name || "1").length ? p.name || String(i + 1) : "")));
        });
        var c = el("canvas", "wave", {}); rail.appendChild(c); wave(c);
      }
      if (!S.see) rail.appendChild(el("span", "wait", {}, "Laying it out…"));
      rail.appendChild(el("div", "pickd", {}, [el("b", "end l", { "data-end": "from" }), el("b", "end r", { "data-end": "to" })]));
      needle = el("i", "needle", {}); rail.appendChild(needle);
      TRACK.head(play ? play.currentTime : 0);
    }
    var p = rail.querySelector(".pickd"), on = sel && sel.to !== undefined;
    p.hidden = !on;
    if (on) { p.style.left = sel.from / len() * 100 + "%"; p.style.width = (sel.to - sel.from) / len() * 100 + "%"; }
  }
  return {
    open: function (where) {
      host = where; sig = ""; ghost = null;
      btn = el("button", "round play", { type: "button", onclick: toggle, "aria-label": "Play" }, icon("play", 20));
      clockEl = el("span", "clock", {}, "");
      rail = el("div", "rail", { onpointerdown: down });
      host.appendChild(rail);
      host.appendChild(el("div", "row under", {}, [btn, clockEl]));
    },
    draw: paint,
    button: function () { if (btn) { clear(btn).appendChild(icon(play && !play.paused ? "pause" : "play", 20)); btn.setAttribute("aria-label", play && !play.paused ? "Pause" : "Play"); } },
    head: function (t) { if (needle) needle.style.left = clamp(t / len(), 0, 1) * 100 + "%"; if (clockEl) clockEl.textContent = clock(t) + " / " + clock(len()); if (S.kind === "video") stand(t); }
  };
})();

// ------------------------------------------------------------------------------------------------------------ a video

/** Its own player where the phone plays inside a page; else its frames stand in, and Play opens it full. */
function clipEl(was) { return el("video", "it", { src: S.url, preload: "auto", playsInline: true, "webkit-playsinline": "", "aria-label": S.name || "Video" }); }
function clipOpen() {
  wire(shown);
  // Its frame from the strip: under the player until that has one of its own, over it where the player never draws in the page.
  box.insertBefore(el("div", "stand", {}), S.inline ? shown : over);
  if (S.inline) shown.addEventListener("loadeddata", function () { if (shown.currentTime === 0) shown.currentTime = 0.01; });
  box.appendChild(el("button", "bigplay", { type: "button", "aria-label": "Play", onpointerdown: function (e) { e.stopPropagation(); }, onclick: toggle }, icon("play", 26)));
}
function stand(t) { var f = box && box.querySelector(".stand"); if (!f) return; clear(f); f.appendChild(frame(t / (S.s || 1))); }

var MOVES = [["Slow push in", "The camera slowly pushes in"], ["Pull back", "The camera slowly pulls back"], ["Pan left", "The camera pans smoothly to the left"], ["Pan right", "The camera pans smoothly to the right"], ["Circle round", "The camera circles slowly round the subject"], ["Rise up", "The camera rises up on a crane"], ["Hand-held", "A hand-held camera with a natural, slight shake"], ["Held still", "The camera is locked off, perfectly still"]];
function movePanel() { choose("Camera", MOVES, function (x) { act({ do: "change", pick: "camera", text: x[1] }); }); }
function placePanel() { ask({ title: "New place", hint: "a snowy street at night", quick: ["A beach at sunset", "A busy street", "A quiet forest", "A plain studio"], done: function (v) { act({ do: "change", pick: "place", text: "The place around them is now: " + v }); } }); }
function swapPanel() {
  ask({ title: "Swap", hint: "a woman in a red raincoat", note: "Say who or what should be there instead. It makes up a new person; it can't use a real person's face.",
    done: function (v) { act({ do: "change", text: "Replace the main person or thing with " + v + " (a made-up person, nobody real), doing the same movements in the same place at the same moments" }); } });
}
function musicPanel() { ask({ title: "Music", hint: "soft piano, slow", quick: ["Soft piano", "Upbeat and happy", "Slow and cinematic", "Lo-fi beat"], done: function (v) { act({ do: "music", text: v + ", no vocals" }); } }); }
function soundPanel() {
  choose("Sound", [["Louder", { do: "volume", amount: 1.6 }], ["Quieter", { do: "volume", amount: 0.5 }], ["Silent", { do: "volume", amount: 0 }], ["Clean the noise", { do: "clean" }], ["Even it out", { do: "loud" }], ["Only the voices", { do: "stems", pick: "voice" }], ["Fade out", { do: "fade", pick: "out" }]], function (x) { act(x[1]); });
}
function speedPanel() { choose("Speed", [["Half", 0.5], ["Slower", 0.75], ["Faster", 1.5], ["Double", 2], ["4 times", 4]], function (x) { act({ do: "speed", amount: x[1] }); }); }
function clipTools(s) {
  if (s && s.area) return partTools();
  if (s) return [tool("cut", "Cut", function () { act({ do: "remove" }); }), tool("keep", "Keep only", function () { act({ do: "trim" }); }), tool("slow", "Slow", function () { act({ do: "speed", amount: 0.5 }); }), tool("fast", "Fast", function () { act({ do: "speed", amount: 2 }); }),
    tool("light", "New light", relight), tool("swap", "Swap", swapPanel), tool("place", "New place", placePanel), tool("angle", "New angle", anglePanel), tool("camera", "Camera", movePanel),
    tool("look", "Looks", lookPanel), tool("adjust", "Adjust", lightPanel), tool("words", "Add words", wordsPanel), tool("back", "Backwards", function () { act({ do: "reverse" }); }), tool("repeat", "Repeat", function () { act({ do: "repeat" }); }), tool("mute", "Mute", function () { act({ do: "volume", amount: 0 }); })];
  return [tool("crop", "Crop", cropPanel), tool("adjust", "Adjust", lightPanel), tool("look", "Looks", lookPanel), tool("words", "Add words", wordsPanel), tool("music", "Music", musicPanel), tool("sound", "Sound", soundPanel), tool("fast", "Speed", speedPanel), tool("logo", "Logo", logoPanel)];
}

// ------------------------------------------------------------------------------------------------------------ a song

var INSTRUMENTS = [["Drums", "drums"], ["Bass", "bass"], ["Guitar", "guitar"], ["Keys", "keyboard"], ["Strings", "strings"], ["Synth", "synth"], ["Percussion", "percussion"], ["Brass", "brass"], ["Woodwinds", "woodwinds"], ["Backing voices", "backing_vocals"]];
function redoPanel() {
  ask({ title: "Make it again", hint: "bigger, with brass", doneText: "Make two", quick: ["Bigger and louder", "Softer", "Only piano and voice", "More drums"], note: "Only this part changes. You get two to choose from.", done: function (v) { act({ do: "section", text: v }, { takes: 2 }); } });
}
function lyricsPanel() { ask({ title: "New words", hint: "The words to sing here", long: true, doneText: "Make two", note: "Sung in this part only, in the same voice and tune.", done: function (v) { up({ t: "say", words: v, pick: { from: r3(sel.from), to: r3(sel.to), as: "lyrics" }, takes: 2 }); working("Making the first of two"); } }); }
var SONG = {
  hint: function () { return (S.takes || []).length > 1 ? "Two versions. Play both and stay on the one you like." : S.see && partsOf().length > 1 ? "Tap a part of the song to change only that." : "Tap the song to pick a part of it."; },
  name: function (s) { return (nameAt(s) || "Part") + ", " + clock(s.from) + " to " + clock(s.to); },
  open: function () {
    clear($("stage")); clear($("time")); $("time").hidden = false; box = null;
    pause();
    var a = el("audio", "", { src: S.url, preload: "auto" });
    $("stage").appendChild(a); wire(a);
    TRACK.open($("time"));
  },
  tools: function (s) {
    if (s) return (S.studio ? [tool("redoit", "Redo", redoPanel), tool("lyrics", "New words", lyricsPanel)] : []).concat([tool("cut", "Remove", function () { act({ do: "remove" }); }), tool("keep", "Keep only", function () { act({ do: "trim" }); }), tool("repeat", "Repeat", function () { act({ do: "repeat" }); }),
      tool("loud", "Louder", function () { act({ do: "volume", amount: 1.5 }); }), tool("quiet", "Quieter", function () { act({ do: "volume", amount: 0.6 }); }), tool("mute", "Silent", function () { act({ do: "volume", amount: 0 }); }), tool("space", "Echo", function () { act({ do: "space", pick: "echo" }); })]);
    return (S.studio ? [tool("add", "Add", function () { choose("Add a part", INSTRUMENTS, function (x) { act({ do: "layer", pick: x[1] }); }); }), tool("look", "New style", function () { ask({ title: "New style", hint: "slow jazz, a woman's voice", quick: ["Lo-fi", "Rock", "Acoustic", "Dance"], done: function (v) { act({ do: "cover", text: v }); } }); })] : []).concat([
      tool("voice", "Only voice", function () { act({ do: "stems", pick: "voice" }); }), tool("music", "Karaoke", function () { act({ do: "stems", pick: "music" }); }), tool("fast", "Speed", speedPanel),
      tool("pitch", "Pitch", function () { choose("Pitch", [["Much lower", -4], ["Lower", -2], ["Higher", 2], ["Much higher", 4]], function (x) { act({ do: "pitch", amount: x[1] }); }); }), tool("fade", "Fade", function () { choose("Fade", [["In", "in"], ["Out", "out"], ["Both", "both"]], function (x) { act({ do: "fade", pick: x[1], amount: 3 }); }); })]);
  },
  draw: function () { TRACK.draw(); }
};
`;
