/**
 * WHETHER ONE FINDING IS CLOSED: PROOF, NOT A WORD (docs/code-safety.md).
 *
 * A fix that does nothing looks like any other change, and the model that wrote it will say it holds. So "closed" needs two things that do not come from it:
 *
 *   TWO READERS      of two families, neither of them the writer's, looked at the code before and after, tried to get in, and say they cannot. Where there is only one, a finding
 *                    of "Fix now" or "Fix soon" stays unsure. No reader, no money, or in doubt: not closed
 *   A PROOF          code sees it for itself: the whole change is one of a few known to be right (proof.ts). What it does not recognise is not closed, and the person is told
 *                    to have a look
 *
 * BOTH ARE ASKED WHENEVER THE FIRST DOES NOT SAY "OPEN", though code can prove nothing: most right fixes end there, so a hole would be missed there first. The second takes the change
 * for show (ask.ts `doubt`); when it gets in, the finding is open and goes back to work. When it does not, the word of the first stands as it was: that is no proof.
 *
 * Where a rule still fires on what the fix wrote, it is open, and nobody has to be asked. Where it fires on a line that is as it was, a guard may stand in front of it now, and that
 * is asked and proved like any other. A key, a package or a setting is no question of opinion: the value is gone from the branch or it is not, the version has a known hole or it has
 * not, the word is the opposite one or it is not. Those close by code alone, and only they say so (`how` is "rule"). Every further place of a finding has to close as the first one does.
 */
import type { SafetyAsked, RecheckInput } from "./ask.js";
import { packageOf, packKey, sameKey } from "./bump.js";
import { FAMILY } from "./gone.js";
import { diffOf, fileAt, filesAt, followed } from "./changed.js";
import { fileSeen, keySeen, type KeySearch } from "./keys.js";
import { showFiles } from "./pack.js";
import { provable, proven, sidesOf, type Spot } from "./proof.js";
import { isSetting, settingNow } from "./settings.js";
import type { RepoReader } from "./read.js";
import type { RecheckReply } from "./replies.js";
import { ruleStillFires } from "./sweep/index.js";
import type { Closure, SafetyFinding } from "./types.js";
import { STILL_THERE, UNPROVEN } from "./words.js";

export type Ask = (i: RecheckInput) => Promise<SafetyAsked<RecheckReply>>;

export interface ClosureInput {
  finding: SafetyFinding;
  /** The branch as it is, and as it was before any fix. */
  rd: RepoReader; before: RepoReader;
  /** The lines the branch added or changed, by file. A file that is gone has none. */
  changed: ReadonlyMap<string, ReadonlySet<number>>;
  writer: string;
  ask: Ask | null;
  now: number;
  /** How to ask one more reader, none of kin to the first. null: the pool has no other. */
  second?: (first: string) => Ask | null;
  /** The files near these in the import graph (card.ts): where a guard may stand. */
  near?: (paths: readonly string[]) => readonly string[];
  /** Whether a path is a file of the branch. */
  exists?: (path: string) => Promise<boolean>;
  /** The packages with known holes at the head, as "npm:name". null: nobody could be asked. */
  vulnerable?: () => Promise<ReadonlySet<string> | null>;
  /** The text the finding was found in, and the path it had. text null: nobody has it any more. Without this, it is the file as it was. */
  found?: () => Promise<{ text: string | null; path: string }>;
  /** The files as the check read them: the finding's further places are given by their lines there. Without this, `before`. */
  checked?: RepoReader;
  /** Every file of the branch gone through for a key. */
  search?: KeySearch;
}

const WHY: Readonly<Record<string, string>> = {
  budget: "There was no money left to have it looked at again.", down: "No other model could be reached to look at it again.", cut: "Another model's answer could not be read.",
  aborted: "The second look was stopped.", secret: "It could not be shown to another model: there is a key in what it would have to read.",
};
/** Said kindly: it may well be right. */
const UNCHANGED = "Nothing on this branch changed what it is about.";
/** A reader that fills in the field to say there is no other way. */
const NO_WAY = /^(?:(?:none|no|null|n\/a|nothing|unknown|-)[\s.,;]*)*(?:(?:there (?:is|are) )?(?:no|not any) other ways?(?: in)?(?: (?:was |were )?(?:found|seen|known))?|none (?:found|seen|known))?[\s.]*$/i;
const NOBODY = "No other model could be asked to look at it again.";
const ONLY_ONE = "Only one other model could be asked, and for this I want two. Have a look at this line.";
/** Characters of the files as they are, and as they were, one question shows. */
const AFTER_CHARS = 44_000, BEFORE_CHARS = 24_000;
const FILES_SHOWN = 12;
/** Further places that are asked about one by one, when the first answer does not cover them. */
const PLACES_ASKED = 5;

const spotOf = (at: string): { path: string; line: number } => { const m = /^(.*):(\d+)$/.exec(at); return m ? { path: m[1]!, line: Number(m[2]) } : { path: at, line: 1 }; };

export async function closureOf(x: ClosureInput): Promise<Closure> {
  const f = x.finding;
  const end = (state: Closure["state"], how: Closure["how"], why: string, at?: { path: string; line: number }): Closure =>
    ({ state, how, sha: x.rd.sha, ...(at ? { path: at.path, line: at.line } : {}), why: why.slice(0, 300), at: x.now });

  if (f.cls === "dep.known") {
    const p = packageOf(f);
    const known = p ? await x.vulnerable?.() : undefined;
    if (!p || !known) return end("unsure", "rule", "I couldn't ask which packages have known holes.");
    return [...known].some((k) => sameKey(k) === packKey(p)) ? end("open", "rule", "The package is still at a version with a known hole.") : end("closed", "rule", "The package is at a version without a known hole.");
  }
  if (f.cls === "secret.file") return secretFile(x, end);
  if (f.cls.startsWith("secret.")) return keyClosure(x, end);

  // ----------------------------------------------- where it was and where it is
  const others = await filesAt(x.rd, x.changed.keys());
  const spots: Spot[] = [];
  for (const [i, p] of [{ path: f.path, line: f.line }, ...f.also.map(spotOf)].entries()) {
    const [was, is] = [await fileAt(x.before, p.path), await fileAt(x.rd, p.path)];
    if (was === undefined || is === undefined) return end("unsure", "rule", "I can't read this file here, so I can't say whether it holds.", p);
    // Its line in the file it was found in, then in the file before the fix, then now. Followed by the changes themselves: a twin of it elsewhere in the file is not it.
    const from = was === null ? null : i === 0 ? (x.found ? (await x.found()).text : was) : x.checked ? (await fileAt(x.checked, p.path)) ?? null : was;
    const start = was === null ? { line: p.line, sure: false } : i === 0 ? followed(f, from, was, p.path) : followed({ path: p.path, line: p.line, lineTo: p.line, spanHash: "" }, from, was);
    const lineTo = start.line + (i === 0 ? Math.max(0, f.lineTo - f.line) : 0);
    // Made or moved by this branch: there is no line of it to follow, only the place itself.
    const to = was === null ? { line: p.line, same: true, sure: false } : is === null ? { line: start.line, same: false, sure: true } : followed({ path: p.path, line: start.line, lineTo, spanHash: i === 0 ? f.spanHash : "" }, was, is, p.path, FAMILY[f.cls]);
    spots.push({ path: p.path, was, is, wasLine: start.line, line: to.line, same: is !== null && to.same, sure: start.sure });
  }
  const main = spots[0]!;

  const sides0 = f.by === "rule" ? sidesOf({ texts: others, was: await filesAt(x.before, x.changed.keys()), changed: x.changed }) : null;
  /** A line that a rule found is as it was. Whether what is around it stops everyone is for the readers and the proof to say. */
  let stands = false;
  if (f.by === "rule" && f.rule) {
    for (const s of spots) {
      if (s.is === null) continue;
      const own = new Set(spots.filter((y) => y.path === s.path).map((y) => y.line));
      const still = ruleStillFires(f.rule, s.path, s.is);
      // A line of the same kind that was there before and was not found wrong is no part of this finding.
      const line = still.lines.find((l) => own.has(l) || x.changed.get(s.path)?.has(l));
      if (line === undefined) continue;
      if (isSetting(f.rule) || (x.changed.get(s.path)?.has(line) && !provable(f, s, sides0!))) return end("open", "rule", `It is still written the same way at ${s.path}:${line}.`, { path: s.path, line });
      stands ||= !x.changed.get(s.path)?.has(line);
    }
  }
  if (sides0 && x.changed.size) {
    const locks = new Map<string, string | null>();
    if (f.rule?.startsWith("dep.")) for (const s of spots) locks.set(s.path, (await fileAt(x.before, s.path.replace(/[^/]*$/, "package-lock.json"))) ?? null);
    if (spots.every((s) => s.sure && settingNow(f, s.path, s.wasLine, sides0, (rule, path, t) => ruleStillFires(rule, path, t).fires, locks.get(s.path)))) return end("closed", "rule", "The setting is right now.", main);
  }
  if (!x.ask) return end("unsure", "model", NOBODY, main);

  // ------------------------------------------------------------ what is shown
  const touched = [...x.changed.keys()];
  const own = [...new Set([...spots.map((s) => s.path), ...f.trail.map((t) => t.path)])];
  const near = x.near?.([...own, ...f.touches]) ?? [];
  const close = new Set([...f.touches, ...near]);
  const order = [...own, ...touched.filter((p) => close.has(p)), ...touched.filter((p) => !close.has(p) && x.changed.get(p)!.size > 0)];
  const texts = new Map([...others, ...(await filesAt(x.rd, [...own, ...near]))]);
  const was = await filesAt(x.before, order.slice(0, FILES_SHOWN));
  const lineIn = (path: string): number[] => {
    const s = spots.find((y) => y.path === path);
    return s ? [s.line] : [...(x.changed.get(path) ?? [])].slice(0, 1).concat(f.trail.filter((t) => t.path === path).map((t) => t.line));
  };
  const after = showFiles([...new Set(order)].slice(0, FILES_SHOWN).map((path) => ({ path, lines: lineIn(path) })), texts, { chars: AFTER_CHARS });
  const earlier = showFiles([...new Set(order)].slice(0, FILES_SHOWN).map((path) => ({ path, lines: spots.filter((s) => s.path === path).map((s) => s.wasLine) })), was, { chars: BEFORE_CHARS });
  // The way there, with its lines where they are now.
  const trail = await Promise.all(f.trail.map(async (t) => {
    if (!x.changed.has(t.path)) return t;
    const old = await fileAt(x.before, t.path);
    return typeof old === "string" ? { ...t, line: diffOf(old, texts.get(t.path) ?? null).now(t.line).line } : t;
  }));

  const sides = sidesOf({ texts, was: new Map([...was, ...(await filesAt(x.before, [...own, ...near, ...x.changed.keys()]))]), changed: x.changed });
  /** The proof for one place: a change code knows to be right. */
  const holds = (s: Spot, reply: RecheckReply): boolean => proven(f, s, sides, reply.guard);
  /** What a reader says of another way in. "none": it says there is not. "here": a file of the branch. "words": it means something, and nobody can say where. */
  const wayIn = async (o: RecheckReply["otherWay"]): Promise<{ kind: "none" | "here" | "words"; path?: string; line?: number }> => {
    if (!o) return { kind: "none" };
    const there = async (p: string): Promise<boolean> => !!p && (texts.has(p) || (await x.exists?.(p)) === true || (await fileAt(x.rd, p).catch((err: unknown) => { if (x.rd.signal.aborted) throw err; return null; })) !== null);
    // Said as a reader says it: "src/b.ts:4", "GET /old in src/b.ts", "`src/b.ts` (line 4)".
    for (const m of `${o.path} ${o.note}`.matchAll(/[\w@.()[\]/-]*\w\.\w{1,8}(?::(\d{1,7}))?/g)) {
      const said = m[0].replace(/:\d+$/, "").replace(/^[("'\[]+(?=[\w@.])/, "").replace(/^\.\//, "");
      if (await there(said)) return { kind: "here", path: said, line: Number(m[1]) || o.line || 1 };
    }
    if (o.path && (await there(o.path))) return { kind: "here", path: o.path, line: o.line };
    return NO_WAY.test(`${o.path} ${o.note}`.trim()) ? { kind: "none" } : { kind: "words" };
  };

  /** One reader on some of the places. null: it says closed, and every one of them is proven, or left in `left`. */
  const look = async (ask: Ask, at: Spot, places: readonly Spot[]): Promise<{ end?: Closure; left: Spot[]; model: string }> => {
    const one = at === main ? { also: spots.slice(1).map((s) => `${s.path}:${s.line}`), trail } : { also: [], trail: [] };
    const res = await ask({ finding: { ...f, path: at.path, line: at.line, lineTo: Math.max(at.line, at.line + (at === main && at.same ? f.lineTo - f.line : 0)), ...one }, before: earlier.files, after: after.files, writer: x.writer });
    if (!res.ok) return { end: end("unsure", "model", WHY[res.reason]!, at), left: [], model: "" };
    const v = res.value;
    const way = await wayIn(v.otherWay);
    if (way.kind === "here") return { end: end("open", "model", `There is another way in: ${v.otherWay!.note || way.path}`, { path: way.path!, line: way.line! }), left: [], model: res.model };
    if (v.verdict === "open") return { end: end("open", "model", v.why || "Another model could still get in.", at), left: [], model: res.model };
    if (v.verdict === "unsure") return { end: end("unsure", "model", v.why || "Another model could not tell whether it holds.", at), left: [], model: res.model };
    if (way.kind === "words") return { end: end("unsure", "model", `There may be another way in: ${[v.otherWay!.path, v.otherWay!.note].filter(Boolean).join(", ")}`, at), left: [], model: res.model };
    const left = places.filter((s) => !holds(s, v));
    if (left.includes(at)) return { end: end("unsure", "model", !x.changed.size ? UNCHANGED : stands ? STILL_THERE : UNPROVEN, at), left: [], model: res.model };
    return { left, model: res.model };
  };

  /** A reader on all of it: the first place with the others, then each it did not cover, by itself. */
  const read = async (ask: Ask): Promise<{ end?: Closure; model: string }> => {
    const first = await look(ask, main, spots);
    if (first.end) return first;
    for (const [i, s] of first.left.entries()) {
      if (i >= PLACES_ASKED) return { end: end("unsure", "model", `Not every place of it could be looked at again: ${s.path}:${s.line}.`, s), model: first.model };
      const more = await look(ask, s, [s]);
      if (more.end) return { end: more.end, model: first.model };
    }
    return { model: first.model };
  };

  const one = await read(x.ask);
  // Nobody answered, or somebody got in: a second one would change nothing.
  if (one.end && (one.end.state === "open" || !one.model)) return one.end;
  const second = x.second?.(one.model) ?? null;
  if (one.end) {
    const two = second ? await read(second) : null;
    return two?.end?.state === "open" ? two.end : one.end;
  }
  if (second) {
    const two = await read(second);
    if (two.end) return two.end;
  } else if (f.severity === "now" || f.severity === "soon") return end("unsure", "model", ONLY_ONE, main);
  return end("closed", "model", `${second ? "Two other models" : "Another model"} tried to get in and could not, and the code shows why.`, main);
}

async function secretFile(x: ClosureInput, end: (state: Closure["state"], how: Closure["how"], why: string, at?: { path: string; line: number }) => Closure): Promise<Closure> {
  const f = x.finding;
  if ((await fileAt(x.rd, f.path)) !== null) return end("open", "rule", "The file is still there.");
  const text = x.found ? (await x.found()).text : (await fileAt(x.before, f.path)) ?? null;
  const left = await fileSeen(text, await filesAt(x.rd, x.changed.keys()), x.search);
  if (left.state === "gone") return end("closed", "rule", "The file is gone from the branch. The keys that were in it still have to be changed.");
  if (left.state === "unknown") return end("unsure", "rule", "The file is gone, but I couldn't look for what was in it everywhere, so I can't say that it is out of the project.");
  return end("open", "rule", `The file is gone, but what was in it is still in the project, in ${left.path}.`, { path: left.path, line: 1 });
}

async function keyClosure(x: ClosureInput, end: (state: Closure["state"], how: Closure["how"], why: string, at?: { path: string; line: number }) => Closure): Promise<Closure> {
  const f = x.finding;
  if (f.rule?.endsWith(".rotate") || f.cls === "secret.history") return end("open", "rule", "Only a new key closes this, and only you can make it.");
  const is = await fileAt(x.rd, f.path);
  if (is === undefined) return end("unsure", "rule", "I can't read this file here, so I can't say whether it holds.");
  const found = x.found ? await x.found() : { text: (await fileAt(x.before, f.path)) ?? null, path: f.path };
  const others = await filesAt(x.rd, [...x.changed.keys()].filter((p) => p !== f.path));
  const left = await keySeen(f, found, { path: f.path, text: is }, { texts: new Map([...others, ...(is === null ? [] : [[f.path, is] as const])]), changed: x.changed }, x.search);
  if (left.state === "gone") return end("closed", "rule", "The key is out of the code. It still has to be changed: the old one is in the older versions.");
  if (left.state === "unknown") return end("unsure", "rule", "I couldn't look for the key everywhere, so I can't say that it is gone.", { path: f.path, line: f.line });
  return end("open", "rule", left.path === f.path ? "The key is still in the code." : `The key is still in the code, in ${left.path}.`, { path: left.path, line: left.path === f.path ? f.line : 1 });
}
