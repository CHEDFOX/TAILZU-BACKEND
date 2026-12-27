/**
 * A LiveView for the render check: the page runs in a frame, with the phone's own way of talking to it (ReactNativeWebView). Used by the
 * phone's stand-in for react-native-webview (phone/webview.jsx) and, in the window, by a stand-in <webview> made here.
 */
(() => {
  /** Runs `html` in a frame inside `host`; what it says goes to `heard`. Returns what hands it the app's messages. */
  window.tzLiveFrame = (host, html, heard) => {
    const f = document.createElement("iframe");
    f.style.cssText = "position:absolute;inset:0;width:100%;height:100%;border:0";
    host.appendChild(f);
    const w = f.contentWindow;
    w.document.open();
    w.ReactNativeWebView = { postMessage: heard };
    w.document.write(html);
    w.document.close();
    // The app sends a script; the page's own policy runs none but its own, so the data in it is handed over.
    return (js) => { const m = /window\.tzLive\((\{.*\})\); \} catch/s.exec(js); if (m && typeof w.tzLive === "function") w.tzLive(JSON.parse(m[1])); };
  };
  if (!window.tailzuApp) return;
  const make = document.createElement.bind(document);
  document.createElement = (tag, o) => {
    if (tag !== "webview") return make(tag, o);
    const el = make("div");
    let tell = () => undefined;
    const say = (name, more) => el.dispatchEvent(Object.assign(new Event(name), more));
    el.loadURL = async (url) => {
      const html = decodeURIComponent(escape(atob(url.slice(url.indexOf(",") + 1))));
      tell = window.tzLiveFrame(el, html, (m) => setTimeout(() => say("ipc-message", { channel: "tz-live", args: [m] })));
      setTimeout(() => say("did-stop-loading"));
    };
    el.executeJavaScript = async (js) => tell(js);
    setTimeout(() => say("dom-ready"));
    return el;
  };
})();
