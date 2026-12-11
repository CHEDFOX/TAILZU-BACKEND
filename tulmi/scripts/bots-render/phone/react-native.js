// react-native for the render check: react-native-web as it is, but with a TextInput that sizes a multiline field the way the
// phone does.
//
// On a phone a multiline TextInput with no height of its own is as tall as its words (or its placeholder, while it is empty)
// plus its padding, up to its maxHeight, and it grows a line at a time as more is typed. react-native-web draws it as a
// <textarea> with no `rows`, which a browser makes two lines tall whatever is in it, so Talk's "/" box came out a line taller
// than on a phone, with the placeholder on the top line and the keys at the foot: off their centre line in every picture,
// though not on a phone. Here the textarea starts at one row and follows its content's height, so the picture has the
// phone's metrics. A field that asks for `rows` or `numberOfLines`, and every single-line field, is react-native-web's own.
// Written as CommonJS on purpose: the app imports names react-native-web does not have (PermissionsAndroid,
// TurboModuleRegistry), which a CommonJS module lets through as undefined, as react-native-web's own does. (And so no JSX,
// which would make it a module of the other kind.)
const React = require("react");
const RNW = require("react-native-web");

const { forwardRef, useEffect, useLayoutEffect, useRef } = React;
const WebTextInput = RNW.TextInput;

/** The textarea as tall as what is in it: its scroll height, plus its borders (react-native-web sizes it border-box). */
function fit(node) {
  if (!node || node.tagName !== "TEXTAREA") return;
  node.style.height = "auto";
  const cs = window.getComputedStyle(node);
  const borders = (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0);
  node.style.height = `${node.scrollHeight + borders}px`;
}

const TextInput = forwardRef(function TextInput(props, ref) {
  const own = useRef(null);
  const grows = !!props.multiline && props.rows == null && props.numberOfLines == null;
  useLayoutEffect(() => { if (grows) fit(own.current); });
  // The fonts come in after the first layout and can change where a line breaks.
  useEffect(() => {
    if (!grows) return undefined;
    let live = true;
    document.fonts?.ready.then(() => { if (live) fit(own.current); });
    const again = () => fit(own.current);
    window.addEventListener("resize", again);
    return () => { live = false; window.removeEventListener("resize", again); };
  }, [grows]);
  if (!grows) return React.createElement(WebTextInput, { ...props, ref });
  const setRef = (n) => {
    own.current = n;
    if (typeof ref === "function") ref(n);
    else if (ref) ref.current = n;
  };
  return React.createElement(WebTextInput, {
    ...props, ref: setRef, rows: 1,
    onChange: (e) => { props.onChange?.(e); fit(own.current); },
  });
});

module.exports = { ...RNW, TextInput };
