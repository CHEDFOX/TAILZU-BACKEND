// Reading HTML that anybody may have written: each of these goes over the text once, however it is made. (A pattern that looks for a
// closing tag from every opening one takes minutes on a page of a hundred thousand of them, and nothing else is served meanwhile.)

/** More of a page or a message than this is not read. */
export const HTML_MAX = 300_000;

/** `html` with every <name>…</name> in `names` put out for `by`. One that is never closed stays. */
export function dropBlocks(html: string, names: readonly string[], by = ""): string {
  const low = html.toLowerCase();
  const open = new RegExp(`<(${names.join("|")})(?![a-z0-9-])`, "g");
  const unclosed = new Set<string>();
  let out = "", at = 0;
  for (let m = open.exec(low); m; m = open.exec(low)) {
    const name = m[1]!;
    if (unclosed.has(name)) continue;
    const close = `</${name}>`, end = low.indexOf(close, m.index);
    if (end < 0) { unclosed.add(name); continue; }
    out += html.slice(at, m.index) + by;
    at = open.lastIndex = end + close.length;
  }
  return out + html.slice(at);
}

/** What stands between each tag that `open` matches (with the g flag) and the next </name>. */
export function* insides(html: string, open: RegExp, name: string): Generator<string> {
  const low = html.toLowerCase(), close = `</${name}`;
  open.lastIndex = 0;
  for (let m = open.exec(html); m; m = open.exec(html)) {
    const end = low.indexOf(close, open.lastIndex);
    if (end < 0) return;
    yield html.slice(open.lastIndex, end);
    open.lastIndex = end + close.length;
  }
}
