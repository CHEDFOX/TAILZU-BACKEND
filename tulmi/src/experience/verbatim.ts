/**
 * THE VERBATIM MARK: words that are somebody's own, never the app's.
 *
 * A person's chat bubble, a bot's answer, a file's name: these are drawn as node text, and the UI localizer
 * (i18n.ts) would otherwise send each new one to a translator and rewrite it. A node carrying
 * `props.verbatim: true` — and everything under it — is left exactly as written. The mark is the server's own:
 * `stripVerbatim` takes it off every screen before it leaves (i18n.ts localize does it on every path, English
 * included), so the phone never sees it. The other mark of the server's own, a line's phrases (say.ts), goes with it.
 */
import type { Node } from "../../../shared/types/sdui.js";
import { PHRASES_PROP } from "./say.js";

export const VERBATIM_PROP = "verbatim";

/** Is this node (and so its whole subtree) marked as somebody's own words? */
export const isVerbatim = (n: Node): boolean => n.props?.[VERBATIM_PROP] === true;

/** `n`, marked verbatim. */
export function verbatim(n: Node): Node {
  return { ...n, props: { ...(n.props ?? {}), [VERBATIM_PROP]: true } };
}

/** `n` without any mark in its tree; the very same object where it held none. */
export function stripVerbatim(n: Node): Node {
  let out = n;
  if (n.props && (VERBATIM_PROP in n.props || PHRASES_PROP in n.props)) {
    const { [VERBATIM_PROP]: _mark, [PHRASES_PROP]: _phrases, ...rest } = n.props;
    out = { ...out, props: rest };
  }
  if (n.children?.length) {
    const kids = n.children.map(stripVerbatim);
    if (kids.some((k, i) => k !== n.children![i])) out = { ...out, children: kids };
  }
  return out;
}
