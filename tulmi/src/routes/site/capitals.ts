/**
 * EVERY WORD ON THE SITE STARTS WITH A CAPITAL — the owner's rule, as on the phone (experience/titleCase.ts).
 *
 * The style does it (`text-transform: capitalize` in policies/shell.ts, and css/site.css in TAILZU-WEB for the home page), so the words
 * themselves stay in ordinary case: that is what search and answer engines read and quote, and what a test can look for. A style cannot
 * tell the few words that keep letters of their own, so siteShell runs a finished page through asWritten(), which marks them:
 *   - iPhone, macOS; x0bot.com, a@b.c: held as they are (class "nc");
 *   - "5 pm" is written "5 PM".
 * A word in another language (`lang`) and code are left alone by the style itself.
 */

/** Its contents are not ours to mark. */
const KEEP = new Set(["script", "style", "code", "pre", "textarea", "svg", "title"]);
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);

/** iPhone, macOS · a@b.c · x0bot.com/pricing: past the bracket or quote before it, and without the full stop after it. */
const OWN = /(?<![\p{L}\p{N}&#@./-])(?:\p{Ll}{1,3}\p{Lu}[\p{L}\p{N}]*|[\p{L}\p{N}._+-]+@[\p{L}\p{N}.-]*[\p{L}\p{N}…]|\p{Ll}[\p{L}\p{N}-]*(?:\.[\p{Ll}\p{N}-]+)*\.\p{Ll}{2,}(?:\/[\p{L}\p{N}/._-]*[\p{L}\p{N}])?)/gu;

const mark = (text: string): string =>
  text.replace(/(\p{N}\s?)([ap])m\b/gu, (_, n: string, half: string) => `${n}${half.toUpperCase()}M`)
    .replace(OWN, (w) => `<span class="nc">${w}</span>`);

/** A finished page, or any part of one. */
export function asWritten(html: string): string {
  let keep = "", depth = 0;
  return html.replace(/<!--[^]*?-->|<(\/?)([a-z][\w-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>|[^<]+|</gi, (part: string, close?: string, name?: string, attrs?: string) => {
    if (!name) return keep || part.startsWith("<") ? part : mark(part);
    const tag = name.toLowerCase();
    if (keep) {
      if (tag === keep) depth += close ? -1 : 1;
      if (!depth) keep = "";
      return part;
    }
    const own = KEEP.has(tag) || /\sclass="nc"/.test(attrs ?? "") || (tag !== "html" && /\slang="(?!en\b)/.test(attrs ?? ""));
    if (!close && own && !VOID.has(tag) && !attrs?.endsWith("/")) { keep = tag; depth = 1; }
    return part;
  });
}
