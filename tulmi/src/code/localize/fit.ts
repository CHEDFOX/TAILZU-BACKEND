/**
 * DO THE COMPONENTS FIT THEIR WORDS IN EVERY LANGUAGE? ASKED OF THE RUNNING PAGE, NOT GUESSED FROM LENGTHS (docs/localize.md).
 *
 * The page is open in its own language. A script in it (fitSource) puts a language's words where the source's stand, turns the page round for one written
 * right to left, reads how everything came out, and puts the page back; then the next language. So every language is seen in the project's real layout and
 * fonts in one load, with no need to know how this app switches language. It reads and restores: it presses nothing and sends nothing.
 *
 *   fitSource({})                      the texts the page shows
 *   wordsFor(texts, pairs)             which of them are the catalogs', and what each language says there ("Hello, Sam" is "Hello, {{name}}")
 *   fitSource({ languages, leave })    what came out worse than in the source: cut off, outside its button, on more lines, over its neighbour, or a page that now
 *                                      scrolls sideways. `leave`: the language to leave on the page, for its picture
 *   misfits(…), fitBrief(…)            the same as findings, and as what the job is told to do about them
 *
 * The answer is returned, and also written into the page as #x0-fit, for a browser that only hands back the page's HTML (web/browser/cloudflare.ts).
 */
import { cut } from "../work/model.js";
import { isRtl, nameOf } from "./langs.js";
import { textOf, type Value } from "./units.js";

/** A string of the catalogs with what each language says for it. */
export interface Pair { key: string; source: Value; to: Record<string, Value> }
export interface PageWords { key: string; from: string; to: string }

interface Row { from: string; at: string; control: boolean; cutX: number; cutY: number; spill: number; lines: number; was: number; hit: number; chars: number }
export interface Measured { width: number; texts?: string[]; languages?: Record<string, { side: number; rows: Row[] }> }

type MisfitKind = "cut" | "spill" | "lines" | "overlap" | "sideways";
export interface Misfit { tag: string; page: string; width: number; kind: MisfitKind; at: string; key: string; from: string; to: string; px: number }

const TEXTS_MAX = 1500;
const ROWS_MAX = 120;
/** What a person must be able to read whole in one look; its words are not a paragraph's. */
const CONTROLS = 'button,a,label,th,td,summary,[role="button"],[role="tab"],[role="menuitem"],[role="option"],[role="link"],input,select,[class*="btn" i],[class*="button" i],[class*="badge" i],[class*="chip" i],[class*="pill" i],[class*="tab" i]';

export function fitSource(o: { languages?: ReadonlyArray<{ tag: string; words: ReadonlyArray<PageWords> }>; leave?: string }): string {
  const ask = JSON.stringify({
    languages: (o.languages ?? []).map((l) => ({ tag: l.tag, rtl: isRtl(l.tag), words: l.words.map((w) => [w.from, w.to]) })), leave: o.leave ?? "", controls: CONTROLS, texts: TEXTS_MAX, rows: ROWS_MAX,
  }).replace(/</g, "\\u003c").replace(/\u2028|\u2029/g, " ");
  return `(function(){
var ASK=${ask};
function at(el){var n=el.tagName.toLowerCase();if(el.id&&/^[\\w-]{1,40}$/.test(el.id))return n+"#"+el.id;
  var c=(el.getAttribute("class")||"").trim().split(/\\s+/).filter(function(x){return x&&x.length<24}).slice(0,3).join(".");return c?n+"."+c:n}
function flat(s){return (s||"").replace(/\\s+/g," ").trim()}
// Every place that carries words of its own: an element's own text, a field's placeholder, a button made with input.
function places(){var out=[],all=document.body?document.body.querySelectorAll("*"):[];
  for(var i=0;i<all.length&&i<8000&&out.length<ASK.texts;i++){var el=all[i];if(/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|IFRAME)$/.test(el.tagName)||el.namespaceURI!=="http://www.w3.org/1999/xhtml")continue;
    if((el.tagName==="INPUT"||el.tagName==="TEXTAREA")&&el.placeholder)out.push({el:el,prop:"placeholder",was:el.placeholder,from:flat(el.placeholder)});
    if(el.tagName==="INPUT"&&/^(submit|button|reset)$/.test(el.type)&&el.value)out.push({el:el,prop:"value",was:el.value,from:flat(el.value)});
    var nodes=[],own="";for(var c=el.firstChild;c;c=c.nextSibling)if(c.nodeType===3&&flat(c.nodeValue)){nodes.push(c);own+=c.nodeValue}
    if(nodes.length)out.push({el:el,nodes:nodes,was:nodes.map(function(n){return n.nodeValue}),from:flat(own)});}
  return out}
function put(p,to){if(p.prop){p.el[p.prop]=to;return}
  for(var i=0;i<p.nodes.length;i++)p.nodes[i].nodeValue=i?"":(/^\\s*/.exec(p.was[0])[0]+to+/\\s*$/.exec(p.was[p.was.length-1])[0])}
function back(p){if(p.prop)p.el[p.prop]=p.was;else for(var i=0;i<p.nodes.length;i++)p.nodes[i].nodeValue=p.was[i]}
function shown(el){var cs=getComputedStyle(el),r=el.getBoundingClientRect();return cs.visibility!=="hidden"&&parseFloat(cs.opacity||"1")>0.05&&r.width>2&&r.height>2}
var pen=null;
function field(p){var cs=getComputedStyle(p.el);pen=pen||document.createElement("canvas").getContext("2d");pen.font=cs.fontStyle+" "+cs.fontWeight+" "+cs.fontSize+" "+cs.fontFamily;
  var room=p.el.clientWidth-parseFloat(cs.paddingLeft)-parseFloat(cs.paddingRight);return Math.max(0,Math.round(pen.measureText(p.el[p.prop]).width-room))}
function look(p){var el=p.el,m={cutX:0,cutY:0,spill:0,lines:1,hit:0};if(!shown(el))return null;
  if(p.prop){m.cutX=field(p);return m}
  var rects=[],l=1e9,r=-1e9,t=1e9,b=-1e9,tops=[];
  p.nodes.forEach(function(n){var g=document.createRange();g.selectNodeContents(n);var q=g.getClientRects();for(var i=0;i<q.length;i++)if(q[i].width>0.5)rects.push(q[i])});
  if(!rects.length)return null;
  rects.forEach(function(q){l=Math.min(l,q.left);r=Math.max(r,q.right);t=Math.min(t,q.top);b=Math.max(b,q.bottom);if(!tops.some(function(y){return Math.abs(y-q.top)<4}))tops.push(q.top)});
  m.lines=tops.length;
  for(var a=el,up=0;a&&a!==document.body&&up<4;a=a.parentElement,up++){var cs=getComputedStyle(a),box=a.getBoundingClientRect();
    if(/auto|scroll/.test(cs.overflowX+cs.overflowY))break;
    if(/hidden|clip/.test(cs.overflowX))m.cutX=Math.max(m.cutX,Math.round(Math.max(box.left-l,r-box.right,a===el&&a.clientWidth?a.scrollWidth-a.clientWidth:0)));
    if(/hidden|clip/.test(cs.overflowY))m.cutY=Math.max(m.cutY,Math.round(Math.max(box.top-t,b-box.bottom)-2))}
  var c=el.closest(ASK.controls)||el,k=c.getBoundingClientRect();
  m.spill=Math.max(0,Math.round(Math.max(k.left-l,r-k.right)),Math.round(Math.max(k.top-t,b-k.bottom)-3));
  if(c.parentElement&&c!==el.ownerDocument.body){var s=c.parentElement.children;for(var i=0;i<s.length&&i<40;i++){var o=s[i];if(o===c||o.contains(c)||c.contains(o)||!shown(o)||/absolute|fixed/.test(getComputedStyle(o).position))continue;
    var q=o.getBoundingClientRect(),w=Math.min(r,q.right)-Math.max(l,q.left),h=Math.min(b,q.bottom)-Math.max(t,q.top);if(w>2&&h>4)m.hit=Math.max(m.hit,Math.round(w))}}
  return m}
function side(){var d=document.documentElement;return Math.max(0,d.scrollWidth-d.clientWidth)}
function run(){var out={width:innerWidth},ps=places();
  if(!ASK.languages.length){out.texts=ps.map(function(p){return p.from}).filter(function(x,i,a){return a.indexOf(x)===i})}
  else{out.languages={};var html=document.documentElement,dir=html.getAttribute("dir"),lang=html.getAttribute("lang"),base=ps.map(look),flush=side();
    var order=ASK.languages.slice().sort(function(a,b){return (a.tag===ASK.leave)-(b.tag===ASK.leave)});
    order.forEach(function(L){var to={};L.words.forEach(function(w){to[w[0]]=w[1]});var on=ps.map(function(p){return Object.prototype.hasOwnProperty.call(to,p.from)});
      ps.forEach(function(p,i){if(on[i])put(p,to[p.from])});html.setAttribute("lang",L.tag);if(L.rtl)html.setAttribute("dir","rtl");
      var rows=[];ps.forEach(function(p,i){if(!on[i]||!base[i]||rows.length>=ASK.rows)return;var m=look(p),w=base[i];if(!m)return;
        if(m.cutX>w.cutX+1||m.cutY>w.cutY+1||m.spill>w.spill+1||m.hit>w.hit+2||m.lines>w.lines)rows.push({from:p.from,at:at(p.el.closest(ASK.controls)||p.el),control:!!p.el.closest(ASK.controls),
          cutX:m.cutX>w.cutX+1?m.cutX:0,cutY:m.cutY>w.cutY+1?m.cutY:0,spill:m.spill>w.spill+1?m.spill:0,hit:m.hit>w.hit+2?m.hit:0,lines:m.lines,was:w.lines,chars:to[p.from].length})});
      var s=side();out.languages[L.tag]={side:s>flush+1?s-flush:0,rows:rows};
      if(L.tag!==ASK.leave){ps.forEach(back);if(dir===null)html.removeAttribute("dir");else html.setAttribute("dir",dir);if(lang===null)html.removeAttribute("lang");else html.setAttribute("lang",lang)}})}
  return out}
function tell(v){try{var s=document.getElementById("x0-fit")||document.createElement("script");s.id="x0-fit";s.type="application/json";s.textContent=JSON.stringify(v).replace(/</g,"\\\\u003c");document.body.appendChild(s)}catch(e){}return v}
function go(){try{return tell(run())}catch(e){return tell({width:0,trouble:String(e&&e.message||e).slice(0,160)})}}
if(document.readyState==="complete"||document.readyState==="interactive")return go();
addEventListener("load",go);return null})()`;
}

/** What the script answered, from its value or from the page's HTML. Null when it did not run. */
export function readFit(r: { value?: unknown; html?: string }): Measured | null {
  let v = r.value;
  if (!v && r.html) {
    const tag = [...r.html.matchAll(/<script[^<>]*>/g)].find((m) => /\bid="x0-fit"/.test(m[0]));
    const from = tag ? tag.index + tag[0].length : 0, to = tag ? r.html.indexOf("</script>", from) : -1;
    if (to >= 0) try { v = JSON.parse(r.html.slice(from, to)); } catch { return null; }
  }
  const got = v as Measured | null | undefined;
  return got && typeof got === "object" && got.width > 0 && (Array.isArray(got.texts) || (!!got.languages && typeof got.languages === "object")) ? got : null;
}

const HOLDER = /\{\{[^{}]*\}\}|\$\{[^{}]*\}|%\{\w+\}|%(?:\d+\$)?[-+0,.\d]*l{0,2}[a-zA-Z@]|\{\w*\}/g;
const flat = (s: string): string => s.replace(/\s+/g, " ").trim();
const HOLE_MAX = 80;
/** What stands between `parts` in a text, each as short as it can be. Null when the text is not made of them. */
function holesIn(parts: readonly string[], text: string): string[] | null {
  const end = text.length - parts.at(-1)!.length;
  if (!text.startsWith(parts[0]!) || !text.endsWith(parts.at(-1)!) || end < parts[0]!.length) return null;
  const from = [parts[0]!.length], to: number[] = [];
  // Where a part was put and what follows it did not fit: with a few holes in one text the same places come round again and again.
  const dead = new Set<string>();
  for (let next = from[0]!; ;) {
    const k = from.length - 1, last = k === parts.length - 2;
    const part = parts[k + 1]!;
    const at = last ? end : text.slice(0, from[k]! + HOLE_MAX + part.length).indexOf(part, next);
    if (at >= next && at <= from[k]! + HOLE_MAX && !dead.has(`${k} ${at}`)) {
      to[k] = at;
      if (last) return from.map((x, i) => text.slice(x, to[i]));
      next = at + part.length;
      from.push(next);
    } else if (!last && at >= next) next = at + 1;
    else {
      from.pop();
      if (!from.length) return null;
      dead.add(`${k - 1} ${to[k - 1]!}`);
      next = to[k - 1]! + 1;
    }
  }
}

/** The page's texts that the catalogs hold, with each language's words as they would stand there: the same name, the same number. */
export function wordsFor(texts: readonly string[], pairs: readonly Pair[], tag: string): PageWords[] {
  const whole = new Map<string, Pair>();
  const holed: Array<{ parts: string[]; holders: string[]; pair: Pair }> = [];
  for (const p of pairs) {
    if (p.to[tag] === undefined) continue;
    const from = flat(textOf(p.source));
    const holders = from.match(HOLDER) ?? [];
    if (/<\w|\{\s*\w+\s*,/.test(from)) continue;
    if (!holders.length) { if (!whole.has(from)) whole.set(from, p); continue; }
    // One that is nothing but a placeholder would be every text there is.
    if (from.replace(HOLDER, "").replace(/[^\p{L}]/gu, "").length < 3) continue;
    holed.push({ parts: from.split(HOLDER), holders, pair: p });
  }
  return texts.flatMap((from): PageWords[] => {
    const same = whole.get(from);
    if (same) return [{ key: same.key, from, to: flat(textOf(same.to[tag]!)) }];
    for (const h of holed) {
      const said = holesIn(h.parts, from);
      if (!said) continue;
      const values = new Map(h.holders.map((x, i) => [x, said[i]!]));
      return [{ key: h.pair.key, from, to: flat(textOf(h.pair.to[tag]!)).replace(HOLDER, (x) => values.get(x) ?? x) }];
    }
    return [];
  });
}

/** The measurements as findings. More lines are a fault only on what was one line and is pressed or scanned; a paragraph may take the room it needs. */
export function misfits(page: string, m: Measured, words: ReadonlyMap<string, readonly PageWords[]>): Misfit[] {
  const out: Misfit[] = [];
  for (const [tag, l] of Object.entries(m.languages ?? {})) {
    const by = new Map((words.get(tag) ?? []).map((w) => [w.from, w]));
    for (const r of l.rows) {
      const w = by.get(r.from);
      if (!w) continue;
      const kind: MisfitKind | null = r.cutX || r.cutY ? "cut" : r.spill ? "spill" : r.hit ? "overlap" : r.control && r.was === 1 && r.lines > 1 && r.from.length <= 30 ? "lines" : null;
      if (kind) out.push({ tag, page, width: m.width, kind, at: r.at, key: w.key, from: r.from, to: w.to, px: kind === "cut" ? Math.max(r.cutX, r.cutY) : kind === "spill" ? r.spill : kind === "overlap" ? r.hit : r.lines });
    }
    if (l.side > 0) out.push({ tag, page, width: m.width, kind: "sideways", at: "page", key: "", from: "", to: "", px: l.side });
  }
  return out;
}

const KINDS: Record<MisfitKind, (m: Misfit) => string> = {
  cut: (m) => `is cut off by ${m.px}px`, spill: (m) => `sticks ${m.px}px out of it`, overlap: (m) => `runs ${m.px}px over what is beside it`, lines: (m) => `breaks onto ${m.px} lines`,
  sideways: (m) => `the page scrolls sideways by ${m.px}px`,
};
/** What a job can mend in one round, and what fits the space its findings are shown in (agent/context.ts). */
const PLACES_SHOWN = 12;
/** One place in the layout, whatever number of languages and widths it fails in. */
export function placesOf(found: readonly Misfit[]): Array<{ worst: Misfit; tags: string[]; widths: number[] }> {
  const by = new Map<string, { worst: Misfit; tags: Set<string>; widths: Set<number> }>();
  for (const m of found) {
    const k = m.kind === "sideways" ? `${m.page}\u0000${m.width}` : `${m.page}\u0000${m.at}\u0000${m.key}`;
    const had = by.get(k);
    if (!had) { by.set(k, { worst: m, tags: new Set([m.tag]), widths: new Set([m.width]) }); continue; }
    had.tags.add(m.tag); had.widths.add(m.width);
    if (m.px > had.worst.px) had.worst = m;
  }
  return [...by.values()].map((x) => ({ worst: x.worst, tags: [...x.tags], widths: [...x.widths].sort((a, b) => a - b) }));
}
const lineOf = (p: ReturnType<typeof placesOf>[number]): string => {
  const m = p.worst;
  const where = `${m.page}, ${p.widths.join(" and ")}px wide, in ${p.tags.length > 4 ? `${p.tags.slice(0, 4).map(nameOf).join(", ")} and ${p.tags.length - 4} more` : p.tags.map(nameOf).join(", ")}`;
  return m.kind === "sideways" ? `${where}: ${KINDS.sideways(m)}` : `${where}: ${m.at} (${m.key}, ${JSON.stringify(cut(m.from, 30))}): ${JSON.stringify(cut(m.to, 40))} ${KINDS[m.kind](m)}`;
};

export function fitBrief(found: readonly Misfit[], round: number, rounds: number): string {
  const places = placesOf(found);
  if (!places.length) return "";
  return [
    `The app was RUN with each language's words in its pages, and these components do not hold them (round ${round} of ${rounds}). They are fine in the source language, so it is the layout that has to give:`,
    ...places.slice(0, PLACES_SHOWN).map((p) => `- ${lineOf(p)}`), ...(places.length > PLACES_SHOWN ? [`- and ${places.length - PLACES_SHOWN} more like these`] : []),
    "", ROOM,
    "Where the design truly has no more to give (a bar of five tabs on a phone), ask for shorter words instead: localize translate with those keys and languages, redo true, and a style like \"at most 9 characters\". Then call done: the pages are measured again.",
  ].join("\n");
}
/** How a component is made to follow its words; the brief says it before the work and the finding after it. */
export const ROOM = "Let the shared component take the size of its words, once, for every language, and look as it did in the source one: "
  + "least sizes for fixed ones, rows that wrap, start and end for left and right. Never a smaller font, cut-off words or a style for one language.";

/** For the report: what was looked at, and what is left. */
export function fitLines(f: { pages: string[]; languages: string[]; first?: number; left: readonly Misfit[]; unread: string[] }): string[] {
  if (!f.pages.length) return f.unread.length ? [`How the components take each language was not measured in the running app: ${f.unread.slice(0, 3).join("; ")}`] : [];
  const first = f.first ?? 0;
  const left = placesOf(f.left);
  const langs = f.languages.length > 6 ? `${f.languages.length} languages` : f.languages.map(nameOf).join(", ");
  return [
    `Each language's words (${langs}) were put into the running app and measured on a phone and a computer: ${f.pages.join(", ")}. ${left.length
      ? `${left.length} place${left.length === 1 ? " does" : "s do"} not fit yet${first > left.length ? ` (${first} at first)` : ""}:` : first ? `${first} place${first === 1 ? "" : "s"} did not fit and ${first === 1 ? "was" : "were"} fixed.` : "Everything fits."}`,
    ...left.slice(0, 8).map((p) => `- ${lineOf(p)}`), ...(left.length > 8 ? [`- and ${left.length - 8} more`] : []),
    ...(f.unread.length ? [`Not looked at: ${f.unread.slice(0, 5).join("; ")}.`] : []),
  ];
}
