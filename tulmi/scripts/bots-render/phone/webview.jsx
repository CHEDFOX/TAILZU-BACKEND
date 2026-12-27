// react-native-webview for the render check: the page in a frame of its own (live-frame.js), told and heard as the phone does it.
import React, { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
export const WebView = forwardRef(function WebView({ source, style, onMessage, onLoadEnd }, ref) {
  const host = useRef(null);
  const tell = useRef(() => undefined);
  const heard = useRef(onMessage);
  heard.current = onMessage;
  useImperativeHandle(ref, () => ({ injectJavaScript: (js) => tell.current(js) }), []);
  useEffect(() => {
    if (!source.html) return;
    tell.current = window.tzLiveFrame(host.current, source.html, (data) => setTimeout(() => heard.current?.({ nativeEvent: { data } })));
    setTimeout(() => onLoadEnd?.());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <div ref={host} style={{ position: "relative", flex: 1, opacity: style?.opacity ?? 1 }} />;
});
export default WebView;
