/**
 * A WINDOW, NOT A PAGE: nothing on the desktop's screens can be selected by dragging over it.
 *
 * The desktop draws the server's screens in a browser engine, where every word can be swept with the mouse and
 * highlighted, the way a web page's can. An app's labels, buttons and onboarding are not meant to be: a drag across the
 * onboarding lit its words up blue. So every screen sent to a desktop carries `userSelect: "none"` on its root, which the
 * window's renderer writes as CSS (desktop src/app/sdui/theme.js css()) and which everything inside it follows. What is
 * meant to be selected still is: a text box (always), and a text the screen marks `selectable` (the renderer sets it back).
 * A root that says how its own selection goes keeps it.
 */
export function unselectable<T>(screen: T): T {
  const s = screen as unknown as { root?: { style?: Record<string, unknown> } } | null;
  if (!s || typeof s !== "object" || !s.root || typeof s.root !== "object") return screen;
  const style = s.root.style && typeof s.root.style === "object" ? s.root.style : {};
  if ("userSelect" in style) return screen;
  return { ...(screen as object), root: { ...s.root, style: { ...style, userSelect: "none" } } } as unknown as T;
}
