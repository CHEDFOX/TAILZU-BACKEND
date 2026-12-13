/**
 * LONG WORDS, SENT SO A PHONE TAKES THEM (pure/SPEC.md 5.1: a string is at most 8 KB).
 *
 * A page that asks for a block (the head that turns, the tab bar's moving icons) is vocabulary 2, and the server's gate and the
 * phone then hold every string on it to 8 KB. A bot's answer can be longer than that, and one such answer used to cost the whole
 * page: the phone was sent "a piece of X0 is on its way" instead. So, before the gate, a page's long words are sent in pieces:
 *   - a Text longer than that is the same Text, several times over, one piece each, cut where a paragraph ends (else where a
 *     line ends, else between words), in a column that keeps the blank line between paragraphs;
 *   - words put on the clipboard (copyToClipboard, copyText) go in the screen's state, in pieces, and the action reads them back
 *     in one string ("$state.a$state.b"), which the phone fills in whole (fill.ts fillText).
 * Anything else that is too long is left as it is, for the gate to answer.
 */
import type { Node, ScreenResponse } from "../../../../shared/types/sdui.js";

/** Comfortably under the 8 KB a string may be, in bytes. */
export const PIECE_BYTES = 6000;
const LIMIT_BYTES = 8 * 1024;
const bytes = (s: string): number => Buffer.byteLength(s, "utf8");

/** `s` cut into pieces of at most `max` bytes, each ending where a paragraph, a line or a word does when one is near. */
export function pieces(s: string, max = PIECE_BYTES): Array<{ words: string; cut: "para" | "line" | "word" | "none" }> {
  const out: Array<{ words: string; cut: "para" | "line" | "word" | "none" }> = [];
  let rest = s;
  while (bytes(rest) > max) {
    // the longest head of `rest` within `max` bytes, in characters (a code point is never split)
    let n = 0, b = 0;
    for (const ch of rest) { const cb = bytes(ch); if (b + cb > max) break; b += cb; n += ch.length; }
    const head = rest.slice(0, n);
    const at = (sep: string): number => { const i = head.lastIndexOf(sep); return i > n / 3 ? i : -1; };
    const para = at("\n\n"), line = at("\n"), word = at(" ");
    if (para >= 0) { out.push({ words: rest.slice(0, para), cut: "para" }); rest = rest.slice(para + 2).replace(/^\n+/, ""); }
    else if (line >= 0) { out.push({ words: rest.slice(0, line), cut: "line" }); rest = rest.slice(line + 1); }
    else if (word >= 0) { out.push({ words: rest.slice(0, word + 1), cut: "word" }); rest = rest.slice(word + 1); }
    else { out.push({ words: head, cut: "none" }); rest = rest.slice(n); }
  }
  out.push({ words: rest, cut: "none" });
  return out;
}

const COPY_KINDS = new Set(["copyToClipboard", "copyText"]);
/** Words the phone fills in itself (a `$state.` reference), which are not the words to cut. */
const FILLED = /\$(state|flags|event)\b/;
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** The page with its long words in pieces (see above). Returns the same object when there was nothing to do. */
export function fitLongWords(s: ScreenResponse): ScreenResponse {
  const state: Record<string, unknown> = {};
  let n = 0, changed = false;

  // An action that copies long words reads them from the state instead.
  const fitAction = (a: unknown): unknown => {
    if (Array.isArray(a)) return a.map(fitAction);
    if (!isObj(a)) return a;
    let out = a;
    if (typeof a.kind === "string" && COPY_KINDS.has(a.kind) && typeof a.text === "string" && bytes(a.text) > LIMIT_BYTES && !FILLED.test(a.text)) {
      const id = `w${n++}`;
      const parts = splitPlain(a.text);
      parts.forEach((p, i) => { state[`${id}x${i}`] = p; });
      out = { ...a, text: parts.map((_, i) => `$state.longWords.${id}x${i}`).join("") };
      changed = true;
    }
    // actions hold actions (a sequence, a condition's then and else)
    const next: Record<string, unknown> = {};
    let deeper = false;
    for (const [k, v] of Object.entries(out)) {
      if (k === "text") { next[k] = v; continue; }
      const f = isObj(v) || Array.isArray(v) ? fitAction(v) : v;
      if (f !== v) deeper = true;
      next[k] = f;
    }
    return deeper ? next : out;
  };

  const fitNode = (node: Node, inText: boolean): Node => {
    let x: Node = node;
    if (x.on && isObj(x.on)) {
      const on = fitAction(x.on) as Node["on"];
      if (on !== x.on) x = { ...x, on };
    }
    if (x.children?.length) {
      const kids = x.children.map((c) => fitNode(c, inText || x.type === "Text"));
      if (kids.some((k, i) => k !== x.children![i])) x = { ...x, children: kids };
    }
    const content = x.props?.content;
    if (x.type === "Text" && !inText && typeof content === "string" && bytes(content) > LIMIT_BYTES && !FILLED.test(content)
      && !(x as { bind?: Record<string, unknown> }).bind?.content) {
      changed = true;
      return splitText(x, content);
    }
    return x;
  };

  const root = s.root ? fitNode(s.root as Node, false) : s.root;
  if (!changed) return s;
  return { ...s, root, state: { ...(s.state ?? {}), longWords: { ...(((s.state ?? {}) as Record<string, unknown>).longWords as object ?? {}), ...state } } };
}

/** Words cut into pieces that join back exactly (nothing taken out at a cut). */
function splitPlain(s: string): string[] {
  const out: string[] = [];
  let rest = s;
  while (bytes(rest) > PIECE_BYTES) {
    let n = 0, b = 0;
    for (const ch of rest) { const cb = bytes(ch); if (b + cb > PIECE_BYTES) break; b += cb; n += ch.length; }
    out.push(rest.slice(0, n));
    rest = rest.slice(n);
  }
  out.push(rest);
  return out;
}

/**
 * One long Text as a column of the same Text, a piece each. Where a paragraph ended, the column's gap is the text's own line
 * height, the blank line it had; where only a line or a word ended, the next piece simply starts the next line. What the Text
 * did as a whole (shown when, pressed or long-pressed) the column does; each piece keeps how it looks and reads.
 */
function splitText(t: Node, content: string): Node {
  const { on, visibleIf, ...rest } = t as Node & { visibleIf?: unknown };
  const style = (t.style ?? {}) as Record<string, unknown>;
  const lh = typeof style.lineHeight === "number" ? style.lineHeight : 20;
  // Where the Text sat (its flex, its width, its margins) is the column's; each piece keeps only how the words look.
  const place: Record<string, unknown> = {}, look: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(style)) (/^(flex|flexGrow|flexShrink|flexBasis|alignSelf|width|maxWidth|minWidth|margin.*|position|left|right|top|bottom)$/.test(k) ? place : look)[k] = v;
  const cut = pieces(content);
  // Each paragraph's pieces in a column of their own (gap 0), and the paragraphs apart by one line.
  const paras: Node[][] = [[]];
  for (const p of cut) {
    paras[paras.length - 1]!.push({ ...rest, style: look, props: { ...(t.props ?? {}), content: p.words } } as Node);
    if (p.cut === "para") paras.push([]);
  }
  const box = (children: Node[], gap: number, at: Record<string, unknown> = {}): Node => ({ type: "Stack", style: { ...at, flexDirection: "column", gap }, children });
  const col = box(paras.map((p) => (p.length === 1 ? p[0]! : box(p, 0))), lh, place);
  return { ...col, ...(on ? { on } : {}), ...(visibleIf ? { visibleIf } : {}) } as Node;
}
