/**
 * WHAT A FIX OF /safety SAYS WHERE OTHERS CAN READ IT: NOTHING ABOUT WHAT WAS WRONG (docs/code-safety.md).
 *
 * A branch, a commit, a pull request and the throwaway branch a step runs from are read by whoever can read the repo, and on a public one that is everybody,
 * hours or days before the fix is merged and live. A commit that names the hole hands it over. So:
 *
 *   quietCommit, quietTitle, quietBody   fixed words, how many files, and what the checks said by kind. No plan, no test names, no work log, no reviews
 *   loud(before, after)                  the lines of a change with a word that gives it away. A word the file had before the change is the project's own
 *   hush(r)                              at the top of verify: the change goes back to be reworded, twice at most; then the comments that say it are taken out by
 *                                        code; then, on a public repo, the change is not published. It happens BEFORE the checks, so what is committed is what they saw
 *
 * No list of words has every way to say it: "anyone signed in could read other people's items" has none that is loud. So on a PUBLIC repo no new comment is published at all, but
 * for the ones a tool reads and the ones of a license: code takes them out, whatever they say. And a sentence of that kind counts there wherever it stands: in a file that is all
 * sentences (a changelog, a readme) and in a new text of the code (`spills`). It is asked to be reworded like a name is; what is left goes out of the first by code, and is not published in the second.
 *
 *   stepLoud(r, tag, spec)               the same for a step's files and commands, which GitHub's computers get from a branch of the repo
 *
 * Nothing at the top of this module needs code/agent: agent/run.ts imports it.
 */
import { EndJob, type Run } from "../agent/run.js";
import type { RunSpec } from "../agent/runner.js";
import type { AgentState } from "../agent/types.js";
import { fingerprintOf } from "../policy.js";
import { isLockfile, languageOf } from "../project/lang.js";
import { fence } from "../work/model.js";
import { diffOf } from "./changed.js";
import { publicNow, readerFor } from "./read.js";
import { codeOf, langOf, said as words } from "./shape.js";
import { commentsOf } from "./sweep/lines.js";
import { FIX_TASK, READ_FIRST } from "./words.js";

// ------------------------------------------------------------ the fixed words

export const quietTitle = FIX_TASK;

const PASSED = new Set(["passed", "fixed"]);
const AS_BEFORE = new Set(["already_broken", "unchanged_failing"]);
const kindWord = (k: string): string => (/^[a-z]{2,20}$/i.test(k) ? k : "check");

/** By kind only: a failed test's name can say what the test is about. */
function checkWords(s: AgentState): string[] {
  const v = s.verify;
  if (!v?.ran) return [];
  return v.checks.map((c) => `${kindWord(c.kind)} ${PASSED.has(c.status) ? "passed" : AS_BEFORE.has(c.status) ? "failed as before" : "failed"}`);
}

export const quietCommit = (s: AgentState, jobId: string): string => {
  const checks = checkWords(s);
  return [quietTitle, "", ...(checks.length ? [`Checks: ${checks.join(", ")}`, ""] : []), `Done by X0 Bot (job ${jobId.slice(0, 8)}).`].join("\n");
};

export const quietBody = (s: AgentState, jobId: string): string => {
  const files = new Set([...(s.committedPaths ?? []), ...(s.commit?.files ?? []).map((f) => f.replace(/ \([a-z]+\)$/, ""))]).size;
  const checks = checkWords(s);
  return [
    `${quietTitle}.`, "", ...(files ? [`Files changed: ${files}`, ""] : []),
    ...(checks.length ? ["## Checks", "", ...checks.map((c) => `- ${c}`)] : ["The project's own checks were not run. Run them before merging."]),
    "", "Details are in X0 Bot.", "", "---", `Made by X0 Bot (job \`${jobId.slice(0, 8)}\`). ${READ_FIRST}`,
  ].join("\n");
};

// ------------------------------------------------------------- the loud words

/** Inside a longer word too: `noAttackersHere`, `sqlInjection`. */
const ANYWHERE = "vulnerab|exploit|attack|malicious|bypass|inject|hacker|hijack|exfiltrat|spoof";
const GAP = "[\\s_-]{1,9}";
const PHRASES = `\\b(?:CVE|CWE|GHSA)-\\w[\\w-]*|proof${GAP}of${GAP}concept|security${GAP}(?:fix|hotfix|patch|hole|flaw|bug|issue)(?:es|s)?\\b|\\bfindings?[\\s_-]{0,9}#?\\d+`
  + `|(?:path|directory)[\\s_-]{0,9}traversal|prototype[\\s_-]{0,9}pollut\\w*|brute[\\s_-]{0,9}forc\\w*|account[\\s_-]{0,9}takeover|open[\\s_-]{0,9}redirect|privilege[\\s_-]{0,9}escalation|zip[\\s_-]{0,9}slip`;
/** Short ones only as words of their own: "corridor" holds "idor", "source" holds "rce". */
const SHORTS = ["xss", "ssrf", "idor", "rce", "sqli", "xxe", "ssti", "vuln", "vulns", "toctou"];
const SHORT = `(?<![A-Za-z])(?:${SHORTS.join("|")})(?![a-z])`;
const SHORT_CAMEL = `(?<=[a-z])(?:${SHORTS.map((w) => `${w[0]!.toUpperCase()}${w.slice(1)}|${w.toUpperCase()}`).join("|")})(?![a-z])`;
const PERSON = "(?:user|person|account|visitor|caller|client|customer|member|tenant|owner)";
/** What may stand between two words of a sentence, and not in a line of code. */
const NEAR = "[^\\n=(){};]{0,60}";
/**
 * Words and turns that have a plain use in code (`csrfToken`, "Unauthorized" in an answer) and say it all in a sentence. They count in comments, in the names of tests and files, and in
 * commands. Names are read as sentences: `test_cannot_read_other_users_items`.
 */
const TOLD = new RegExp([
  `\\bany\\s{1,9}(?:[\\w-]{1,20}\\s{1,9}){0,2}${PERSON}s?\\b[^\\n]{0,60}\\bcould\\b`,
  "\\b(?:csrf|xsrf|unauthori[sz]ed|steal\\w*|stole\\w*|leak\\w*|hack\\w*|insecure\\w*|unsafe\\w*|untrusted|tamper\\w*|forge[rds]?|forgery|impersonat\\w*|escalat\\w*|abus\\w*|intruders?|strangers?|sensitive|harden\\w*)\\b",
  "\\b(?:any|some|every)\\s?(?:one|body)\\b[^\\n]{0,60}\\b(?:read|see|open|get|change|edit|delete|take|access|download|call|use|run|send|signed|else|could)",
  "\\b(?:any|some|no)\\s?(?:one|body)\\s{1,9}else",
  "\\b(?:other|another)\\s{1,9}(?:people|person|user|customer|account|tenant|member|owner|client)s?\\b",
  "\\bnot\\s{1,9}(?:your|their|his|her|its|the|my)\\s{1,9}own", "\\b(?:does|do|did)\\s?(?:n.?t|\\snot)\\s{1,9}(?:own|belong)", "\\b(?:is|was|are|were)\\s?(?:n.?t|\\snot)\\s{1,9}(?:theirs|yours|checked|allowed)",
  "\\b(?:without|missing|skip(?:s|ped)?|lack(?:s|ed)?|forgot\\w*)\\s[^\\n]{0,30}\\b(?:check|permission|auth\\w*|login|owner\\w*|access)", "\\b(?:prevent|protect|guard)(?:s|ed|ing)?\\s[^\\n]{0,40}\\b(?:from|against)\\b",
].join("|"), "gi");
/**
 * In a text of the program itself, or a setting's: only what tells of a hole that was. "Unauthorized", "You can't open someone else's note" and "Missing permission" are what a right fix answers with,
 * so a whole class of words that counts in a comment counts here only beside one that says it is over (`OVER`).
 */
const SPILLS = new RegExp([
  `\\b(?:any|some|every)\\s?(?:one|body)\\b${NEAR}\\bcould\\b`, `\\bany\\s{1,9}(?:[\\w-]{1,20}\\s{1,9}){0,2}${PERSON}s?\\b${NEAR}\\bcould\\b`,
  `\\bcould\\b${NEAR}\\b(?:other|another)\\s{1,9}(?:people|${PERSON}s?)\\b`, `\\bcould\\b${NEAR}\\b(?:any|some)\\s?(?:one|body)\\s{1,9}else`,
].join("|"), "gi");
const OVER = /\b(?:could(?!\s?n.t|\s{1,9}not)|previously|fix(?:ed|es)|(?:was|were)\s{1,9}(?:able|possible|open|readable|visible)|before\s{1,9}this\s{1,9}(?:fix|change|release))\b/i;
const TEXTS = /(["'`])((?:\\.|(?!\1)[^\\\n]){1,2000})\1/g;
/** Files that are sentences from end to end. A list of packages has the same ending. */
const PROSE = /(?:^|\/)(?:readme|changelog|changes|history|news|security|release[-_ ]?notes)$|\.(?:md|mdx|markdown|rst|txt|adoc|asciidoc|textile)$/i;
const NOT_PROSE = /(?:^|\/)(?:requirements|constraints|cmakelists|robots|llms)[^/]*\.txt$|(?:^|\/)requirements\/[^/]+\.txt$/i;
const isProse = (path: string): boolean => PROSE.test(path) && !NOT_PROSE.test(path);
/** A name as a sentence: its capitals and its lines made spaces. */
const spoken = (name: string): string => name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ");
/** The names of the tests on a line, with where each starts. */
const TEST_NAME = /\b(?:it|test|describe|context|specify|suite|scenario|t\.Run)(?:\.\w{1,20}){0,3}\s{0,9}\(\s{0,9}(["'`])((?:\\.|(?!\1)[^\\\n]){1,400})|\)\s{0,9}\(\s{0,9}(["'`])((?:\\.|(?!\3)[^\\\n]){1,400})\3\s{0,9},|\b(?:def|func|function|fn|void)\s{1,9}((?:test|Test|should)\w{1,200})/g;
const testNames = (line: string): Array<{ at: number; name: string }> => [...line.matchAll(TEST_NAME)].map((m) => { const name = m[2] ?? m[4] ?? m[5]!; return { at: m.index + m[0].indexOf(name), name }; });
/** How a framework hands a class what it needs: its own names, in code. */
const FRAMEWORK = /^(?:inject|Inject|Injectable|Injector|InjectionToken|injectGlobal|InjectRepository|InjectModel)$/;

export interface Loud { line: number; word: string; comment: boolean }

const [ALWAYS, OWN_WORDS, IN_CAMEL] = [new RegExp(ANYWHERE, "gi"), new RegExp(`${PHRASES}|${SHORT}`, "gi"), new RegExp(SHORT_CAMEL, "g")];

function* hits(text: string): Generator<{ at: number; word: string }> {
  for (const m of text.matchAll(ALWAYS)) {
    // The whole word it is in, 60 characters to each side at most.
    let from = m.index, to = m.index + m[0].length;
    while (from > 0 && m.index - from < 60 && /[\w-]/.test(text[from - 1]!)) from--;
    while (to < text.length && to - m.index < 60 && /[\w-]/.test(text[to]!)) to++;
    yield { at: from, word: text.slice(from, to) };
  }
  for (const m of text.matchAll(OWN_WORDS)) yield { at: m.index, word: m[0] };
  for (const m of text.matchAll(IN_CAMEL)) yield { at: m.index, word: m[0] };
}
const plain = (w: string): string => w.toLowerCase().replace(/[\s_-]+/g, " ");
/** Longer lines than this are data or built code; the words are looked for in their first part. */
const LINE_MAX = 4_000;

/**
 * The lines of `after` with a word that says what a fix is about, and that `before` did not have. `comment`: the word is inside what is certainly a comment.
 * `path` tells how the file writes its comments; without one, `//` and `#` are taken for them.
 */
export function loud(before: string | null, after: string, path = "a.ts"): Loud[] {
  const had = new Set<string>();
  if (before) {
    for (const h of hits(before)) had.add(plain(h.word));
    for (const l of before.split("\n")) if (l) for (const m of spoken(l.slice(0, LINE_MAX)).matchAll(TOLD)) had.add(plain(m[0]));
  }
  const comments = commentsOf(path, after);
  const out: Loud[] = [];
  let at = 0;
  let c = 0;
  for (const [i, whole] of after.split("\n").entries()) {
    if (!whole) { at += 1; continue; }
    const line = whole.slice(0, LINE_MAX);
    const seen = new Set<string>();
    while (c < comments.length && comments[c]![1] <= at) c++;
    const own = comments.slice(c, c + 40);
    const say = (word: string, comment: boolean): void => {
      if (had.has(plain(word)) || seen.has(plain(word))) return;
      seen.add(plain(word));
      out.push({ line: i + 1, word: word.slice(0, 60), comment });
    };
    for (const h of hits(line)) {
      const from = at + h.at;
      const comment = own.some(([a, b]) => a <= from && from + h.word.length <= b);
      if (comment || !FRAMEWORK.test(h.word)) say(h.word, comment);
    }
    for (const [a, b] of own) if (a < at + line.length) for (const m of spoken(line.slice(Math.max(0, a - at), Math.max(0, b - at))).matchAll(TOLD)) say(m[0], true);
    for (const t of testNames(line)) for (const m of spoken(t.name).matchAll(TOLD)) say(m[0], false);
    at += whole.length + 1;
  }
  return out;
}

/** The new lines that tell of what was wrong in plain words, outside comments: for a repo that everybody reads. */
export function spills(path: string, before: string | null, after: string): Loud[] {
  const prose = isProse(path);
  /** What of a line is a text: all of it, but for a program's. */
  const texts = (l: string): string[] => (prose || !langOf(path) ? [l] : [...l.matchAll(TEXTS)].map((m) => m[2]!)).filter((t) => prose || OVER.test(t));
  const said = (l: string): string[] => [...texts(l).flatMap((t) => [...spoken(t).matchAll(TOLD)]), ...l.matchAll(SPILLS)].map((m) => m[0]);
  const old = new Set((before ?? "").split("\n").map((l) => l.trim()));
  const had = new Set([...old].flatMap((l) => said(l.slice(0, LINE_MAX))).map(plain));
  return after.split("\n").flatMap((whole, i) => {
    if (!whole || old.has(whole.trim())) return [];
    const word = said(whole.slice(0, LINE_MAX)).find((w) => !had.has(plain(w)));
    return word ? [{ line: i + 1, word: word.slice(0, 60), comment: false }] : [];
  });
}

/** A file of sentences without the ones on these lines: what they took the place of stands there again. */
export function unwritten(before: string | null, after: string, lines: ReadonlySet<number>): string {
  const d = diffOf(before, after);
  const gone = new Set([...lines].filter((n) => d.added.has(n)));
  const back = new Map<number, string[]>();
  for (const [i, l] of (before ?? "").split("\n").entries()) {
    const put = d.put(i + 1);
    if (!put.some((n) => lines.has(n))) continue;
    for (const n of put) gone.add(n);
    back.set(put[0]!, [...(back.get(put[0]!) ?? []), l]);
  }
  return after.split("\n").flatMap((l, i) => [...(back.get(i + 1) ?? []), ...(gone.has(i + 1) ? [] : [l])]).join("\n");
}

/** What goes to where others read it, or these words instead when it would say what was wrong. */
export const quietly = (text: string, instead: string): string => (told(text) || new RegExp(SPILLS.source, "i").test(text) ? instead : text);

/** A comment that a tool reads, or that the law does. */
const FOR_TOOLS = new RegExp([
  "^#!", "^(?://|/\\*+|#|--|<!--)\\s{0,9}(?:@ts-|@jsx|@flow|@vite-ignore|@__PURE__|#__PURE__|@preserve|@generated|@format|eslint\\b|tslint\\b|biome-ignore|oxlint|prettier-ignore|stylelint|webpack\\w|istanbul|c8\\b|v8 ignore|deno-|sourceMappingURL|# ?sourceMappingURL|global\\s|jshint|jslint|"
    + "noqa|nosec|type:|pragma|pylint|mypy|pyright|ruff|flake8|isort|fmt:|yapf|coverage|-\\*-|coding[:=]|cython|distutils|nolint|go:|\\+build|export\\s\\w+$|line\\s|phpcs|@phpstan|@psalm|phpstan-|psalm-|frozen_string_literal|rubocop|shellcheck|hadolint|syntax=|escape=|check=|yaml-language-server|yamllint|zizmor|renovate|nosemgrep|codeql|region\\b|endregion\\b)",
  "^///\\s{0,9}<", "^/\\*!", "\\b(?:copyright|licen[sc]ed?|spdx|all rights reserved)\\b",
].join("|"), "i");
const inComment = (t: string): string => t.replace(/[\s*/#<>!-]+/g, " ").trim();

/** The comments of `after` that `before` does not have, without the ones for tools. */
function newComments(path: string, before: string | null, after: string): Array<[number, number]> {
  const had = new Set(before === null ? [] : commentsOf(path, before).map(([a, b]) => inComment(before.slice(a, b))));
  return commentsOf(path, after).filter(([a, b]) => { const t = after.slice(a, b); return /\p{L}/u.test(t) && !FOR_TOOLS.test(t.slice(0, 2_000)) && !had.has(inComment(t)); }).map(([a, b]) => [a, b]);
}

const linesOf = (text: string): ((offset: number) => number) => {
  const starts = [0];
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) starts.push(i + 1);
  return (offset) => { let lo = 0, hi = starts.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid]! <= offset) lo = mid; else hi = mid - 1; } return lo + 1; };
};

/**
 * Whether taking these out of `after` left a text that runs the same. Where the words of a language can be read, they have to be the very same ones: a comment inside a string is
 * a part of the string. Elsewhere only in a file that has nothing which holds text over lines.
 */
function runsSame(path: string, after: string, text: string): boolean {
  if (langOf(path)) {
    const [a, b] = [codeOf(path, after), codeOf(path, text)];
    return !!a && !!b && a.toks.length === b.toks.length && words(a, 0, a.toks.length) === words(b, 0, b.toks.length);
  }
  if (/"""|'''|`|<<|\$\$|=begin\b|\{\{/.test(after)) return false;
  const lang = languageOf(path);
  // A block of a setting's file is somebody else's script.
  if (lang === "YAML") return !/[|>][-+\d]{0,3}[ \t]*(?:#[^\n]*)?$/m.test(after);
  return /^(?:CSS|SCSS|Sass|Less|TOML|INI|Properties|Dockerfile|Makefile|Procfile)$/.test(lang) || (/^(?:Java|Kotlin|C#|C|C\+\+|Rust|Swift|Dart)$/.test(lang) && !/@"|R"|r#*"/.test(after));
}

/** The text without the comments that have a loud word in them, or without every new one (`all`); null when that would touch anything but comments. A comment for a tool, and a license, stay. */
export function unsaid(path: string, before: string | null, after: string, all = false): string | null {
  const says = new Set(loud(before, after, path).filter((l) => l.comment).map((l) => l.line));
  const lineOf = linesOf(after);
  const go = newComments(path, before, after).filter(([from, to]) => { if (all) return true; for (let l = lineOf(from); l <= lineOf(Math.max(from, to - 1)); l++) if (says.has(l)) return true; return false; });
  if (!go.length) return after;
  const out: string[] = [];
  let at = 0;
  for (const [from, to] of go) {
    const lineStart = after.lastIndexOf("\n", from - 1) + 1;
    const alone = from - lineStart < LINE_MAX && !after.slice(lineStart, from).trim() && (to >= after.length || after[to] === "\n");
    // A comment that has its lines to itself goes with them; one after code goes with the spaces before it.
    let start = from;
    if (alone) start = lineStart; else while (start > lineStart && /[ \t]/.test(after[start - 1]!)) start--;
    out.push(after.slice(at, Math.max(at, start)));
    at = alone ? Math.min(after.length, to + 1) : to;
  }
  out.push(after.slice(at));
  const text = out.join("");
  return runsSame(path, after, text) ? text : null;
}

// ---------------------------------------------------------------- the change

interface Said extends Loud { path: string }
const same = (r: Run): string => fingerprintOf(r.tools.changes.files.map((f) => [f.path, f.content]));

/** Words that nobody will read as code: a name, or a command. */
const told = (text: string): string | null => [...hits(text)][0]?.word ?? [...spoken(text).matchAll(TOLD)][0]?.[0] ?? null;
/** A file's name says things too. Line 0: the name. */
const nameLoud = (path: string, isNew: boolean): Loud[] => { const word = isNew ? told(path.replace(/\n/g, " ").replace(/[/.]/g, " ")) : null; return word ? [{ line: 0, word: word.slice(0, 60), comment: false }] : []; };

/** Whether what is published here is read by everybody. Asked of GitHub once for a while: a repo is not made public every minute. */
const openTo = new WeakMap<Run, { at: number; is: boolean }>();
async function isOpen(r: Run): Promise<boolean> {
  const had = openTo.get(r);
  if (had && r.now() - had.at < 5 * 60_000) return had.is;
  const is = await publicNow(readerFor(r, "HEAD"));
  openTo.set(r, { at: r.now(), is });
  return is;
}

const NEW_COMMENT = "a new comment";
async function saidIn(r: Run, files: ReadonlyArray<{ path: string; content: string | null }>): Promise<Said[]> {
  const open = !r.state.merge && (await isOpen(r));
  const out: Said[] = [];
  for (const f of files) {
    if (f.content === null || isLockfile(f.path)) continue;
    const before = await r.tools.onBranch(f.path);
    const own = loud(before, f.content, f.path);
    for (const l of [...nameLoud(f.path, before === null), ...own]) out.push({ ...l, path: f.path });
    if (!open) continue;
    for (const l of spills(f.path, before, f.content)) if (!own.some((x) => x.line === l.line)) out.push({ ...l, path: f.path });
    const lineOf = linesOf(f.content);
    for (const [from] of newComments(f.path, before, f.content)) { const line = lineOf(from); if (!own.some((l) => l.line === line)) out.push({ line, word: NEW_COMMENT, comment: true, path: f.path }); }
  }
  return out;
}

const places = (said: readonly Said[], max: number): string => {
  const at = [...new Set(said.map((l) => (l.line ? `${l.path}:${l.line}` : `${l.path} (its name)`)))];
  return `${at.slice(0, max).join(", ")}${at.length > max ? ` and ${at.length - max} more` : ""}`;
};

/** Takes the comments that say it out of what is staged; on a public repo every new one, and at `last` the sentences of a file of sentences too. */
async function withoutSaying(r: Run, said: readonly Said[], last = false): Promise<void> {
  if (r.state.merge) return;
  const all = await isOpen(r);
  if (last && all) {
    for (const path of new Set(said.filter((l) => l.line && !l.comment && isProse(l.path)).map((l) => l.path))) {
      const file = r.tools.changes.get(path);
      if (!file || file.content === null) continue;
      const before = await r.tools.onBranch(path);
      const text = unwritten(before, file.content, new Set(said.filter((l) => l.path === path && l.line).map((l) => l.line)));
      if (text !== file.content) r.tools.changes.stage(path, text, { existed: before !== null, original: before });
    }
  }
  for (const path of new Set(said.filter((l) => l.comment).map((l) => l.path))) {
    const file = r.tools.changes.get(path);
    if (!file || file.content === null) continue;
    const before = await r.tools.onBranch(path);
    const text = unsaid(path, before, file.content, all);
    if (text !== null && text !== file.content) r.tools.changes.stage(path, text, { existed: before !== null, original: before });
  }
}

/** How often a change goes back to be reworded. */
const HUSH_MAX = 2;

/**
 * True: the job goes somewhere else than to the checks (back to work, or on without this change), and its state is saved. False: go on; nothing in what is staged
 * says what was wrong, or the repo is private and this very change may be committed as it is.
 */
export async function hush(r: Run): Promise<boolean> {
  const s = r.state;
  const safety = s.safety;
  if (!safety || r.tools.changes.empty) return false;
  const w = s.work;
  // What the last one asked for is answered by the change itself.
  w.testFeedback = undefined;
  if (safety.loudOk === same(r)) return false;
  let said = await saidIn(r, r.tools.changes.files);
  if (!said.length) return false;
  // Where everybody reads, comments are not reworded: they go.
  if (await isOpen(r)) { await withoutSaying(r, said); said = await saidIn(r, r.tools.changes.files); }
  if (!said.length) { await r.save(); return false; }

  // A merge's files come from the base branch and are not reworded by anyone here.
  if (!s.merge && (safety.hush ?? 0) < HUSH_MAX) {
    safety.hush = (safety.hush ?? 0) + 1;
    w.testFeedback = "Before the checks: this change will be read by people who must not learn from it what was wrong. Reword the places below (comments, names, test names, messages) so "
      + "that they say what the code does and what is right, and never what it was open to; take out a comment that is not needed. Change nothing else, then call done.\n"
      + `<data>\n${fence(said.slice(0, 40).map((l) => (l.line ? `${l.path}:${l.line} says "${l.word}"` : `${l.path}: its name says "${l.word}"`)).join("\n"))}\n</data>`;
    again(r, (await r.money()).spent);
    s.phase = "work";
    await r.save();
    return true;
  }

  await withoutSaying(r, said, true);
  said = await saidIn(r, r.tools.changes.files);
  if (!said.length) {
    // Taking the words out may have left nothing: then there is no change to check, which the caller sees for itself.
    await r.save();
    return false;
  }
  if (!(await isOpen(r))) {
    safety.loudOk = same(r);
    await r.save();
    return false;
  }
  const why = `Parts of this change said what was wrong, and this repo is public, so I did not publish it (${places(said, 5)}).`;
  if (safety.kind !== "fix") throw new EndJob("failed", why);
  r.tools.changes.clear();
  r.note(why);
  s.phase = s.commits.length ? "pr" : "report";
  await r.save();
  return true;
}

/** A new round of the same work: what counts within a round starts over. */
function again(r: Run, spentPaise: number): void {
  const w = r.state.work;
  w.finished = false;
  w.runs = 0;
  w.nudged = false;
  w.badTurns = 0;
  w.roundStartPaise = spentPaise;
  w.roundStartedAt = r.now();
}

/** Whether what is staged says what was wrong and may not be committed as it is. Changes nothing: the last look before a commit. */
export async function stagedLoud(r: Run): Promise<boolean> {
  if (!r.state.safety || r.state.safety.loudOk === same(r)) return false;
  return (await saidIn(r, r.tools.changes.files)).length > 0;
}

// ------------------------------------------------------------------ a step

/** Steps whose commands are the project's own checks or ours. Every other tag is a tool call of the model's. */
const OURS = /^(?:baseline$|verify:\d|spot:\d|merge$|scaffold$|safety-deps$|design:|screens:)/;

/**
 * Why a step is not started, in words for the model; null: it may. GitHub's computers get a step from a branch of the repo that holds the staged files and the
 * commands, so both are read as a commit's would be.
 */
export async function stepLoud(r: Run, tag: string, spec: RunSpec): Promise<string | null> {
  const safety = r.state.safety;
  if (!safety) return null;
  if (spec.overlay?.length && safety.loudOk !== fingerprintOf(spec.overlay.map((f) => [f.path, f.content]))) {
    const said = await saidIn(r, spec.overlay);
    if (said.length) return `Reword these lines first: ${places(said, 8)}. They say what was wrong ("${said[0]!.word}"), and a run can be read by others. ${said.some((l) => l.word === NEW_COMMENT) ? "Take new comments out: this repo is public." : "Say what is right instead."}`;
  }
  if (OURS.test(tag)) return null;
  for (const c of spec.commands) {
    // The name of a file that is there already gives nothing away.
    const known = new Set<string>();
    for (const t of c.match(/[\w@./[\]()-]+/g) ?? []) if (t.length < 300 && told(t) && (await r.tools.exists(t.replace(/^\.\//, "")).catch(() => false))) known.add(t);
    let rest = c;
    for (const t of known) rest = rest.split(t).join(" ");
    const word = told(rest.slice(0, 20_000));
    if (word) return `Reword the command first: it says "${word}", and a run can be read by others. Say what is right instead, and print nothing about what was wrong.`;
  }
  return null;
}
