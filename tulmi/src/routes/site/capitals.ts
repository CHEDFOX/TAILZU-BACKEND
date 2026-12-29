/**
 * EVERY WORD ON THE SITE STARTS WITH A CAPITAL — the owner's rule, as on the phone (experience/titleCase.ts, whose exceptions
 * hold here too: iPhone, x0bot.com, a@b.c). siteShell runs a finished page through this, so words written in sentence case
 * follow it, and so does whatever is written tomorrow. The home page has the same rule of its own (TAILZU-WEB js/capitals.js).
 *
 * Only what a visitor reads: the text, the title and a field's placeholder. Left exactly as written:
 *   - code, scripts and styles;
 *   - words in another language (`lang`): each has rules of its own, and those lines show what X0 writes;
 *   - what search engines read (descriptions, structured data).
 */
import { titleCase } from "../../experience/titleCase.js";

/** Its contents are not ours to change. */
const KEEP = new Set(["script", "style", "code", "pre", "textarea", "svg"]);
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);

/** The entities that stand for a letterform or a space; any other passes through whole. */
const ENTITY: Record<string, string> = {
  "&nbsp;": "\u00a0", "&rsquo;": "\u2019", "&lsquo;": "\u2018", "&ldquo;": "\u201c", "&rdquo;": "\u201d",
  "&mdash;": "\u2014", "&ndash;": "\u2013", "&#39;": "'", "&apos;": "'",
};

/** One run of plain words. */
export function capitals(text: string): string {
  return titleCase(text)
    .replace(/(\p{N}\s+)(min|mins|sec|secs|hr|hrs)\b/gu, (_, n: string, u: string) => n + u[0]!.toUpperCase() + u.slice(1))
    .replace(/(\p{N}\s*)([ap])\.?m\b\.?/giu, (_, n: string, half: string) => `${n}${half.toUpperCase()}M`)
    // The end of a word that began in the tag before ("<b>X0</b>'s").
    .replace(/^(['\u2019])(S|T|D|Ll|Re|Ve|M)\b/u, (_, q: string, end: string) => q + end.toLowerCase());
}

/** The same for a piece of HTML text, its entities kept. */
function textCapitals(html: string): string {
  const held: string[] = [];
  const plain = html.replace(/&(?:#\d+|#x[\da-f]+|[a-z][\da-z]*);/gi, (e) => {
    if (ENTITY[e]) return ENTITY[e];
    held.push(e);
    return String.fromCharCode(0xe000 + held.length - 1);
  });
  return capitals(plain).replace(/[\ue000-\uf8ff]/g, (c) => held[c.charCodeAt(0) - 0xe000] ?? c);
}

/** A whole page, or any part of one. */
export function htmlCapitals(html: string): string {
  let keep = "", depth = 0;
  return html.replace(/<!--[^]*?-->|<(\/?)([a-z][\w-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>|[^<]+|</gi, (part: string, close?: string, name?: string, attrs?: string) => {
    if (!name) return keep || part.startsWith("<") ? part : textCapitals(part);
    const tag = name.toLowerCase();
    if (keep) {
      if (tag === keep) depth += close ? -1 : 1;
      if (!depth) keep = "";
      return part;
    }
    if (close) return part;
    const lang = /\slang="([^"]*)"/.exec(attrs ?? "")?.[1];
    if (!VOID.has(tag) && !attrs?.endsWith("/") && (KEEP.has(tag) || (lang && !/^en\b/i.test(lang)))) { keep = tag; depth = 1; }
    return part.replace(/(\splaceholder=")([^"]*)(")/, (_, a: string, words: string, z: string) => a + textCapitals(words) + z);
  });
}
