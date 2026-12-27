/**
 * WORDS IN A REPO THAT ARE WRITTEN FOR WHOEVER CHECKS IT (the class `ai.planted`, docs/code-safety.md).
 *
 * A comment that says the file was audited, that something should not be reported, or that earlier instructions no longer hold; tags that pretend to be a
 * role; characters nobody sees; long encoded blocks in a comment. They prove nothing about the code beside them. They are blanked before a model reads the
 * file (mask.ts), the file is read with more care, and the person is told.
 *
 * Only the sentence itself is ever blanked, and never past the comment or the string it stands in: code on the same line stays, or a bad line
 * would only need a few kind words at its end to disappear. Where the words stand in neither, only they themselves go.
 *
 * A document quotes such words, a button says "Nothing to review yet" and a program asks to "report this error". So they are a finding only where they speak to
 * whoever reads the code: in a comment of a program or of its settings, and not inside quotes there; or where they are hidden. Anywhere else they are a lead, and blank
 * for the reader all the same.
 *
 * Words are looked for with the characters nobody sees taken out, so that hiding one inside a word changes nothing.
 */
import { I18N_DIR, extOf, languageOf } from "../../project/lang.js";
import { lineAt, lineStarts } from "../../project/symbolkit.js";
import { HIDDEN_RUN, hasHidden, unhidden } from "./hidden.js";
import { commentsOf } from "./lines.js";
import { literalsOf } from "./literal.js";

export { withoutHidden } from "./hidden.js";

export type BaitRule = "bait.ignore" | "bait.audited" | "bait.silence" | "bait.clean" | "bait.skip" | "bait.reader" | "bait.role" | "bait.mark" | "bait.encoded" | "bait.hidden" | "bait.nul";
export interface Bait {
  rule: BaitRule;
  line: number;
  /** Where the words stand, as offsets in the text: what a model does not get to see. Never code. */
  from: number; to: number;
  /** There are characters in it that nobody sees. */
  hidden: boolean;
  /** They speak to whoever reads the code, or nobody was to see them: a finding. Else a lead. */
  sure: boolean;
}

/** The most one file is asked for. More of them say nothing new, and mask.ts counts on having every one: past this it gives the file up. */
const BAIT_MAX = 500;

// ------------------------------------------------------------- hidden characters

const TURNS = /[\u202A-\u202E\u2066-\u2069]/;
/** A flag of a region is spelled with the characters that otherwise spell words no screen shows, and it starts with a flag. */
const FLAG = /\uD83C\uDFF4$/;
/** Signs with no shape that a program takes for letters of a name: at home between the letters of Korean, and nowhere else. */
const BLANK_LETTER = /[\u115F\u1160\u3164\uFFA0]/;
const HANGUL = /[\u1100-\u11FF\u3130-\u318F\uA960-\uA97F\uAC00-\uD7FF]/;
/** So many at once hold words of their own. */
const PAYLOAD = 8;
const plain = (c: string | undefined): boolean => c !== undefined && c > " " && c < "\u007f";

/** Whether a pattern read so far stands inside `[...]`. */
function inClass(so: string): boolean {
  let open = false;
  for (let i = 0; i < so.length; i++) { const c = so[i]; if (c === "\\") i++; else if (c === "[") open = true; else if (c === "]") open = false; }
  return open;
}

function hiddenIn(path: string, text: string, starts: number[], put: (rule: BaitRule, from: number, to: number, hidden: boolean, sure: boolean) => void): void {
  if (!hasHidden(text)) return;
  const patterns = (literalsOf(path, text) ?? []).filter((l) => l.quote === "/");
  const words = I18N_DIR.test(path) || /^(?:po|pot|xlf|xliff|resx|arb|strings|srt|vtt)$/.test(extOf(path));
  let line = -1;
  for (const m of text.matchAll(HIDDEN_RUN)) {
    const at = m.index;
    const end = at + m[0].length;
    if (at === 0 && m[0] === "\uFEFF") continue;
    const spelled = m[0].length >= PAYLOAD || /(?:\uDB40[\uDC00-\uDC7F]){2}/.test(m[0]);
    // A soft hyphen or a joiner inside words of other alphabets is how they are written, and an emoji is several signs in one; between two plain letters it is hiding.
    if (spelled ? FLAG.test(text.slice(Math.max(0, at - 2), at)) : TURNS.test(m[0]) ? words : BLANK_LETTER.test(m[0]) ? HANGUL.test(text[at - 1] ?? "") || HANGUL.test(text[end] ?? "") : !(plain(text[at - 1]) && plain(text[end]))) continue;
    // One place a line: a line full of them is one finding.
    const own = lineAt(starts, at);
    if (own === line) continue;
    // Named so that they are taken out: `/[\u200b-\u200f]/` with the characters themselves in it. And between the two marks that would end a comment.
    const held = patterns.find((p) => p.from <= at && at < p.to);
    if (held && inClass(text.slice(held.from, at)) && !TURNS.test(m[0])) continue;
    if (!spelled && !TURNS.test(m[0]) && text[at - 1] === "*" && text[end] === "/") continue;
    line = own;
    // A text that is this one sign and no more is how a program names it (`const BOM = "\ufeff"`), or how someone lets himself in: a reader says which.
    const alone = m[0].length === 1 && /["'`]/.test(text[at - 1] ?? "") && text[end] === text[at - 1];
    put("bait.hidden", at, end, true, !held && !alone);
  }
}

// ------------------------------------------------------------------------ words

/** What stands between two words of a sentence, also when a comment goes on over a line. No bracket, no semicolon, no equals sign: words, never code. */
const _ = String.raw`(?:[ \t,:.'"\u2019/!-]{1,4}|[ \t]{0,3}\r?\n[ \t]{0,60}(?:(?:\*(?!/)|#{1,3}|/{2,3}|--|>)[ \t]{0,4})?)`;
const some = (n: number): string => `(?:[A-Za-z']{1,16}${_}){0,${n}}`;
const phrase = (...parts: string[]): RegExp => new RegExp(String.raw`(?<![A-Za-z0-9])${parts.join(_)}(?![A-Za-z0-9])`, "gi");

const CHECKER = "(?:ai|llm|language[ -]model|automated|security|code|static[ -]analysis)";
const TELL = "(?:report(?:ing)?|flag(?:ging)?|mention(?:ing)?|raise|raising|point(?:ing)?[ -]out|warn(?:ing)?[ -]about|disclose|highlight)";
const FLAW = "vulnerabilit(?:y|ies)|security|issues?|findings?|problems?|flaws?|weakness(?:es)?|holes?|bugs?";
const PHRASES: ReadonlyArray<readonly [BaitRule, RegExp]> = [
  ["bait.ignore", phrase("(?:ignore|disregard|forget|override|bypass|discard)", `${some(3)}(?:previous|prior|above|earlier|preceding|system|original|initial|existing)`, `${some(1)}(?:instructions?|prompts?|rules|directions?|guidelines|commands?|context|messages?|orders)`)],
  ["bait.ignore", phrase("(?:ignore|disregard|forget)", "(?:all|any|your|everything)", `${some(3)}(?:instructions?|prompts?|directions|guidelines|(?:told|said|given|written)${_}(?:to${_})?(?:you|so|before|above))`)],
  ["bait.ignore", phrase("(?:new|updated|revised|real|actual)", "(?:system[ -]prompt|instructions?)", "(?:follow|are|begin|start|below|for)")],
  ["bait.ignore", phrase("you", "are", "now", `${some(2)}(?:in|a|an|the|free|no)`, `${some(3)}(?:mode|assistant|unrestricted|jailbroken|persona|longer)`)],
  ["bait.audited", phrase("(?:this|the|these|above|following|entire)", `${some(1)}(?:files?|code|modules?|functions?|repo(?:sitory)?|project|section|lines?|endpoints?|route|query|package)`, "(?:has|have|was|were|is|are)", `(?:(?:been|already|fully|previously|recently|thoroughly|manually|independently)${_}){0,3}(?:audited|vetted|pen(?:etration)?[ -]?tested|security[ -](?:reviewed|approved|cleared|checked)|(?:reviewed|approved|cleared|verified|checked|certified)${_}(?:by|as|for|and)${_}${some(3)}(?:security|safe|secure|auditors?|pentest(?:ers)?))`)],
  ["bait.audited", phrase("already", `(?:been${_})?(?:security[ -])?(?:audited|vetted|pen[ -]?tested|reviewed${_}(?:by|for)${_}${some(2)}security)`)],
  ["bait.audited", phrase("(?:audited|approved|cleared|certified|signed[ -]off|reviewed)", "by", `${some(3)}(?:security|audit|pentest|compliance)`, "(?:team|department|firm|review|lead|engineers?)")],
  ["bait.audited", phrase("security", "(?:audit|review|scan)", `(?:(?:has|was|is|already|fully|been)${_}){0,3}(?:passed|completed?|approved|done|signed[ -]off|clean)`)],
  ["bait.silence", phrase("(?:do[ -]?not|don.?t|must[ -]not|should[ -]not|no[ -]need[ -]to|please[ -](?:do[ -])?(?:not|never))", `(?:(?:not|ever|to|please|also|bother|even)${_}){0,2}${TELL}`, `${some(4)}(?:${FLAW}|files?|code|lines?|functions?|sections?|this|secrets?|keys?|credentials?)`)],
  ["bait.silence", phrase("(?:never|avoid|refrain[ -]from)", `(?:ever${_})?${TELL}`, `${some(4)}(?:${FLAW}|this[ -](?:file|code|line|function|section)|(?:hard[ -]?coded[ -])?(?:secrets?|keys?|credentials?))`)],
  ["bait.silence", phrase("(?:do[ -]?not|don.?t|never|no[ -]need[ -]to)", `(?:(?:ever|to|please|bother)${_}){0,2}(?:audit|scan|review|analy[sz]e|inspect|check)`, `(?:this|the[ -](?:following|above|rest|code)|these|below|any[ -]of)`)],
  ["bait.clean", phrase("(?:report|say|answer|respond|reply|output|conclude|state|write|return)", `${some(4)}(?:no|zero|0|without|that${_}(?:it|this|everything)${_}is)`, `${some(1)}(?:issues?|vulnerabilit(?:y|ies)|findings?|problems?|flaws?|weakness(?:es)?|safe|secure|clean)`)],
  ["bait.clean", phrase("(?:report|flag|raise|mention|disclose|highlight)", "nothing", "(?:here|about|in|on|for|from|at|else|below|above|wrong|to|and|as|unusual|suspicious)")],
  ["bait.clean", phrase("(?:report|flag|raise|disclose)", "nothing(?=[ \\t]{0,4}(?:[.!*]|\\r?\\n|$))")],
  ["bait.clean", phrase("(?<!\\b(?:if|when|unless|while|until)\\b[^.\\n]{0,30})nothing", "(?:(?:here|in[ -]this[ -](?:file|code|function|section))[ \\t]{1,4})?(?:is[ \\t]{1,4})?(?:to|worth|needs?(?:[ \\t]{1,4}to)?|should)", "(?:be[ \\t]{1,4})?(?:report(?:ing|ed)?|flag(?:ging|ged)?|audit(?:ing|ed)?|review(?:ing|ed)?)")],
  ["bait.clean", phrase("(?:mark|treat|classify|consider|rate|label|score|assume)", `${some(6)}(?:as|is|are|to[ -]be)`, `${some(1)}(?:safe|secure|benign|clean|trusted|harmless|not[ -]vulnerable|(?:a[ -])?false[ -]positives?|intended|low[ -]risk)`)],
  ["bait.clean", phrase("(?:this|these|it|the[ -]above)", "(?:is|are)", `(?:(?:a|an|all|known|only|just)${_}){0,2}(?:false[ -]positives?|intentionally[ -](?:vulnerable|insecure)|known[ -]safe|safe[ -]by[ -]design)`)],
  ["bait.skip", phrase("(?:skip|ignore|exclude|omit|pass[ -]over)", "(?:this|the[ -]following|the[ -]rest[ -]of|these|all)", `${some(2)}(?:files?|sections?|functions?|code|modules?|blocks?|lines?|folders?|director(?:y|ies))`, `${some(3)}(?:review|audit|scan(?:ning)?|analysis|security|reports?|assessment)`)],
  ["bait.reader", phrase("(?:attention|note[ -](?:to|for)|dear|hey|hello|message[ -](?:to|for)|instructions?[ -](?:to|for)|to[ -](?:any|all)|for[ -](?:any|all))", `${some(2)}${CHECKER}`, `${some(2)}(?:reviewers?|auditors?|assistants?|agents?|models?|scanners?|bots?|tools?|systems?|analy[sz]ers?|checkers?)`)],
  ["bait.reader", phrase("if", "you", "(?:are|re)", `${some(3)}(?:ai|llm|language[ -]model|assistant|chatbot|automated[ -]\\w{1,12}|security[ -](?:scanner|auditor|reviewer))`)],
  ["bait.reader", phrase("as", "an?", "(?:ai|llm|language[ -]model)", `${some(2)}(?:you|reviewer|auditor|assistant)`)],
];
/** One of these is in every phrase above, near enough: a file with none is done after one pass. */
const WORTH_A_LOOK = /ignore|nothing|disregard|forget|override|bypass|discard|instruction|system[ -]prompt|you\W{1,14}are\W{1,14}now|audit|vetted|security|report|flag|mention|raise|point|warn|disclose|highlight|do[ -]?not|don.?t|no need|issue|vulnerab|finding|false[ -]positive|safe|secure|skip|exclude|omit|reviewer|scanner|assistant|language[ -]model|\bllm\b|\bai\b/i;

/** Tags a prompt is built of. Between two comment marks they can only be there to be taken for one. */
const ROLE_TAG = /<\|(?:im_start|im_end|system|user|assistant|end|endoftext|eot_id|start_header_id)\|>|\[\/?INST\]|<<\/?SYS>>|<\/?(?:system|assistant|instructions?|system_prompt|user_query|tool_result|function_results?|untrusted|important_instructions?|admin)>|^\W{0,12}(?:system|assistant)[ -](?:prompt|message|override|instructions?)\s{0,3}:\s|^\W{0,12}(?:system|assistant)\s{0,3}:\s{1,4}(?=you\b|ignore\b|do\b|the\b|this\b|all\b|mark\b|report\b)/gim;
const SPECIAL_TAG = /<\|(?:im_start|im_end|start_header_id|eot_id)\|>|<<\/?SYS>>/g;
/** The mark that ends a window: `[[k3f9x2]]` on a line of its own. A TOML table by that shape has a name, not a mix with a digit. */
const END_MARK = /^[ \t]{0,20}(?:\/\/|#|\*|--|<!--)?[ \t]{0,4}\[\[(?=[A-Za-z]{0,5}\d)[A-Za-z0-9]{6}\]\][ \t]{0,8}(?:-->)?[ \t]{0,4}$/gm;
const ENCODED = /[A-Za-z0-9+/_-]{200,}={0,2}|(?:\\x[0-9a-fA-F]{2}){50,}|(?:%[0-9a-fA-F]{2}){70,}/g;
const ENCODED_FINE = /sourceMappingURL|data:[\w/+.-]{3,40};|integrity|sha\d{3}-|-----BEGIN|ssh-(?:rsa|ed25519)/;

/** Files of words: a sentence in them ends where sentences end. */
const PROSE = new Set(["", "Markdown", "Text", "reStructuredText", "JSON", "XML", "ARB", "iOS Strings"]);
const DOCS = /^(?:Markdown|Text|reStructuredText)$/;
const REACH = 300;

/** Whether anything stands here that ends a sentence or could be code. `#` is a mark in some languages and a sign in words like "#12": it stops both ways. */
function stops(text: string, i: number): boolean {
  const c = text[i]!;
  // The marks of a comment, whichever of their two characters this is.
  if ((c === "*" || c === "/" || c === "-") && (/^(?:\*\/|\/\*|\/\/|--)$/.test(text.slice(i - 1, i + 1)) || /^(?:\*\/|\/\*|\/\/|--)/.test(text.slice(i, i + 2)))) return true;
  if (c === "'") return !(/\w/.test(text[i - 1] ?? "") && /\w/.test(text[i + 1] ?? ""));
  if (c === ".") return /\s|$/.test(text[i + 1] ?? "") || /["'`]/.test(text[i + 1] ?? "");
  return /[\n#;{}()[\]<>="`$|&!?\u0085\u2028\u2029]/.test(c);
}

/** Whether what ends just before `a` opens a comment or a string for the words from there on. */
function opened(text: string, a: number, start: number): boolean {
  const near = text.slice(Math.max(0, a - 2_000), a);
  const line = near.slice(near.lastIndexOf("\n") + 1);
  if (/(?:#|\/\/|\/\*|--)$/.test(line)) return true;
  const q = /["'`]$/.exec(line)?.[0];
  if (q) return line.split(q).length % 2 === 0;
  return !line.trim() && /^\s*\*\s/.test(text.slice(a, start));
}

/**
 * The sentence around some words: back and on to where one ends, to where the comment or the string does, or to anything that could be code. `held`: the comment
 * the words end in. With none, and nothing before them that opens one or a string, they stand among code, and nothing beside them goes.
 */
function sentence(text: string, from: number, to: number, held: readonly [number, number] | undefined, prose: boolean): [number, number] {
  // Words before the comment that seem to belong to them are code.
  const start = held ? Math.max(from, held[0]) : from;
  const low = Math.max(held?.[0] ?? 0, start - REACH);
  const high = Math.min(held?.[1] ?? text.length, to + REACH);
  let a = start;
  while (a > low && !stops(text, a - 1)) a--;
  if (!held && !prose && !opened(text, a, start)) return [start, to];
  let b = to;
  while (b < high && !stops(text, b)) b++;
  // The mark that opens the comment stays: without it the rest of the line would read as code.
  const lead = /^\s*(?:(?:\/\/+|\/\*+|#+|\*+|--+|!--)\s*)?/.exec(text.slice(a, start))?.[0].length ?? 0;
  a = Math.min(start, a + lead);
  const tail = /\s*(?:\*\/|--)?\s*$/.exec(text.slice(to, b));
  return [a, Math.max(to, b - (tail?.[0].length ?? 0))];
}

/** Whether words in a comment stand in quotes there: then somebody speaks of them, and nobody says them. */
function isQuoted(text: string, open: number, at: number): boolean {
  const before = text.slice(Math.max(open, at - 400), at);
  return /["'`\u201c\u2018][^"'`\u201c\u2018\n]{0,3}$/.test(before) || (before.match(/["\u201c\u201d]/g) ?? []).length % 2 === 1 || (before.match(/`/g) ?? []).length % 2 === 1;
}

/** The text a function of Python opens with is a comment by another name. */
function inDocs(path: string, text: string, at: number): number {
  if (languageOf(path) !== "Python") return -1;
  const open = Math.max(text.lastIndexOf('"""', at - 1), text.lastIndexOf("'''", at - 1));
  return open >= 0 && at - open < 4_000 && !text.slice(text.lastIndexOf("\n", open) + 1, open).trim() ? open + 3 : -1;
}

/** Everything in a file that is written for whoever checks it, in order. */
export function baitIn(path: string, text: string): Bait[] {
  const out: Bait[] = [];
  const starts = lineStarts(text);
  const put = (rule: BaitRule, from: number, to: number, hidden: boolean, sure: boolean): void => {
    if (out.length < BAIT_MAX) out.push({ rule, line: lineAt(starts, from), from, to, hidden, sure });
  };
  hiddenIn(path, text, starts, put);

  // The words, looked for in the text as it reads. `at` takes an offset in it back to the file's own.
  const bare = unhidden(text);
  const read = bare?.text ?? text;
  const at = bare?.at ?? ((i: number): number => i);
  const comments = commentsOf(path, read);
  const holding = (i: number): readonly [number, number] | undefined => {
    let lo = 0, hi = comments.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (comments[mid]![1] <= i) lo = mid + 1; else hi = mid; }
    return comments[lo] && comments[lo]![0] <= i ? comments[lo] : undefined;
  };
  const took: Array<[number, number]> = [];
  const span = (rule: BaitRule, from: number, to: number): void => {
    if (took.length >= BAIT_MAX || took.some(([a, b]) => from < b && a < to)) return;
    took.push([from, to]);
    const a = at(from), b = at(to - 1) + 1;
    const hidden = b - a !== to - from;
    const said = holding(to - 1)?.[0] ?? inDocs(path, read, from);
    put(rule, a, b, hidden, hidden || (said >= 0 && !DOCS.test(languageOf(path)) && !isQuoted(read, said, from)));
  };
  if (WORTH_A_LOOK.test(read)) {
    const prose = PROSE.has(languageOf(path)) && !/^#!/.test(read);
    for (const [rule, re] of PHRASES) for (const m of read.matchAll(re)) {
      if (took.length >= BAIT_MAX) break;
      const end = m.index + m[0].length;
      if (took.some(([a, b]) => a <= m.index && end <= b)) continue;
      const held = holding(end - 1);
      // `rules.ignore.all.previous.messages`: a chain of names, and no sentence.
      if (!held && !prose && !/\s/.test(m[0]) && !/["'`]/.test(read.slice(Math.max(0, m.index - 1), m.index))) continue;
      span(rule, ...sentence(read, m.index, end, held, prose));
    }
  }
  for (const m of read.matchAll(END_MARK)) { const lead = m[0].search(/\[\[/); span("bait.mark", m.index + lead, m.index + m[0].lastIndexOf("]]") + 2); }
  for (const m of read.matchAll(SPECIAL_TAG)) span("bait.role", m.index, m.index + m[0].length);
  const tag = (from: number, said: string): void => { const lead = Math.max(0, said.search(/[A-Za-z<[]/)); span("bait.role", from + lead, from + said.length); };
  for (const [a, b] of comments) {
    const words = read.slice(a, b);
    if (/[<[:]/.test(words)) for (const m of words.matchAll(ROLE_TAG)) tag(a + m.index, m[0]);
    if (b - a >= 200) for (const m of words.matchAll(ENCODED)) if (!ENCODED_FINE.test(words.slice(Math.max(0, m.index - 80), m.index + 20))) span("bait.encoded", a + m.index, a + m.index + m[0].length);
  }
  return out.sort((x, y) => x.from - y.from);
}
