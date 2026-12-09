/**
 * The page the iPhone keyboard loads into its hidden web view to record the microphone without opening the app
 * (GET /v1/keyboard/mic-page, docs/keyboard-web-mic.md). The keyboard carries no recording code: it loads this page,
 * calls window.x0mic.start() and window.x0mic.stop(), and listens for what the page posts to the native handler `mic`:
 *
 *   {t:"ready"}            recording has started
 *   {t:"error", name}      getUserMedia or the recorder failed (name is the DOMException name, never any audio)
 *   {t:"chunk", b64}       a slice of the finished recording, base64, under 256 KB each (the native message limit is generous,
 *                          but one huge message is what makes a web view drop it)
 *   {t:"done", mime}       the last chunk has been sent; mime is what MediaRecorder actually produced
 *
 * The recording is one file, sent only after stop. Every track is stopped on stop and on any error, so the microphone is
 * released the moment the keyboard is done with it. Nothing here touches the network.
 */
export const MIC_PAGE_HTML = `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>x0 mic</title></head>
<body><script>
(function () {
  var stream = null, rec = null, parts = [], mime = "", cancelled = false;
  var CHUNK = 196608; // base64 characters per message (a multiple of 4): about 192 KB
  function post(o) { try { window.webkit.messageHandlers.mic.postMessage(o); } catch (e) {} }
  function release() {
    if (stream) { stream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) {} }); }
    stream = null;
  }
  function fail(name) { cancelled = true; release(); rec = null; post({ t: "error", name: name || "unknown" }); }
  function pickMime() {
    if (!window.MediaRecorder || !MediaRecorder.isTypeSupported) return "";
    var c = ["audio/mp4", "audio/aac", "audio/webm;codecs=opus", "audio/webm"];
    for (var i = 0; i < c.length; i++) { if (MediaRecorder.isTypeSupported(c[i])) return c[i]; }
    return "";
  }
  function finish() {
    var type = mime || "audio/mp4";
    var blob = new Blob(parts, { type: type });
    parts = []; release(); rec = null;
    if (cancelled) return;
    var fr = new FileReader();
    fr.onerror = function () { fail("ReadFailed"); };
    fr.onload = function () {
      var s = String(fr.result), b64 = s.substring(s.indexOf(",") + 1);
      for (var i = 0; i < b64.length; i += CHUNK) { post({ t: "chunk", b64: b64.substring(i, i + CHUNK) }); }
      post({ t: "done", mime: type });
    };
    fr.readAsDataURL(blob);
  }
  window.x0mic = {
    start: function () {
      cancelled = false; parts = [];
      if (rec) { fail("Busy"); return; }
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { fail("NoMediaDevices"); return; }
      if (!window.MediaRecorder) { fail("NoMediaRecorder"); return; }
      navigator.mediaDevices.getUserMedia({ audio: true }).then(function (s) {
        if (cancelled) { s.getTracks().forEach(function (t) { t.stop(); }); return; }
        stream = s;
        var m = pickMime();
        try { rec = m ? new MediaRecorder(stream, { mimeType: m }) : new MediaRecorder(stream); }
        catch (e) { fail((e && e.name) || "Recorder"); return; }
        mime = rec.mimeType || m || "";
        rec.ondataavailable = function (e) { if (e.data && e.data.size > 0) parts.push(e.data); };
        rec.onstop = finish;
        rec.onerror = function () { fail("RecorderError"); };
        rec.start();
        post({ t: "ready" });
      }).catch(function (e) { fail((e && e.name) || "getUserMedia"); });
    },
    stop: function () {
      if (rec && rec.state !== "inactive") { rec.stop(); return; }
      cancelled = true; release(); rec = null; // nothing was recording: just make sure the microphone is let go
    }
  };
})();
</script></body></html>`;

/** What the page may do: run its own inline script and play blobs; nothing is fetched, nothing is embedded. */
export const MIC_PAGE_CSP = "default-src 'none'; script-src 'unsafe-inline'; media-src 'self' blob:";
