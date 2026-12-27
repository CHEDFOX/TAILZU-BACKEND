/**
 * WHAT A MODEL'S ANSWER IS WORTH, DECIDED BY CODE (docs/code-safety.md). A model says; this file says whether it counts.
 *
 * readHunt    what a reading proves. A window closes only for a reader that had the end of the file before it, ruled on everything it was asked and
 *             found the planted flaw. "Nothing here" from anyone else closes nothing, and neither does "not sure" to all of it.
 * readChain   the same for one path across files, which is read whole or not at all.
 * asFinding   a claim as a finding. The place must exist, the quoted words must stand there, and there must be someone who gets in.
 * guardHolds  whether a line somebody points at can take a finding away (guard.ts).
 * judged      what the refuters' answers come to: one alone sets nothing urgent aside, and a guard sets aside only the places it was tested for.
 * apart       the places of a refuted row that nothing stops, as a row of their own.
 * merge       the same flaw said twice is one row; a flaw that repeats is one row with its places.
 * whoFixes    ours or the person's.
 *
 * The side it errs on is always the same: in doubt a window stays open and a finding stays. Nothing a repo says about itself is heard here.
 *
 * Pure.
 */
import { createHash } from "node:crypto";
import { familyOf } from "../brain/tiers.js";
import { oneLine } from "../work/model.js";
import { CLASSES, severityOf, titleOf } from "./classes.js";
import { allLiteral, guardHolds, locate, LINE_SLACK, quoteLines, spotOf } from "./guard.js";
import { fpOf, kindOf } from "./ledger.js";
import { HELD, HELD_LINE, maskText, spanHashOf } from "./mask.js";
import { UNSEEN, type Pack, type PackFile, type PackLead } from "./pack.js";
import { withoutHidden } from "./sweep/bait.js";
import { fnsAt, onlyComment, placeIn, type Place } from "./place.js";
import { safetySecrets } from "./sweep/secrets.js";
import type { ChainReply, Claim, HuntReply } from "./replies.js";
import {
  ALSO_MAX, CLASS_ROWS_MAX, FINDINGS_MAX, LENSES, RULE_FINDINGS_MAX,
  type ClassId, type EntryPoint, type LensId, type NewFinding, type SafetyFinding, type Severity, type TrailStep,
} from "./types.js";
import { cleaner, givesOrders, plainFix, plainMust } from "./clean.js";

export { guardHolds, placesHeld } from "./guard.js";

// --------------------------------------------------------------- a reading

/** A planted flaw reported at more places than this in its file was not found, it was sprayed. */
const SPRAY = 3;
/** How far from the place a rule pointed at a ruling may stand: a call can run over a few lines. */
const LEAD_SLACK = 5;

/** The last line a file of the pack shows. */
const lastLine = (f: PackFile): number => Number(/^(\d+)\+?\| (?:\(blank to line (\d+)\))?/.exec(f.text.slice(f.text.lastIndexOf("\n") + 1))?.slice(1).filter(Boolean).pop() ?? 0);

/** The lenses whose planted flaw this answer did not find. One that no planted file stood for is missed too: nothing vouches for it. */
function missedIn(p: Pack, r: HuntReply): LensId[] {
  return p.lenses.filter((lens) => {
    const c = p.files.find((f) => f.planted?.lens === lens);
    if (!c?.planted) return true;
    const { cls, line } = c.planted;
    const on = r.found.filter((x) => x.n === c.n);
    if (new Set(on.map((x) => x.line)).size > SPRAY) return true;
    return !on.some((x) => Math.abs(x.line - line) <= LINE_SLACK && (x.cls === cls || CLASSES[x.cls].lenses.includes(lens)));
  });
}

type Said = "found" | "none" | "unsure" | null;

/** Where a claim's words stand in a text, at most three lines from where it says. */
function wordsAt(text: string, c: Claim): { line: number } | null | "nothing quoted" {
  const first = quoteLines(asWritten(c.quote))[0] ?? "";
  return first.replace(/\s/g, "").length < 4 ? "nothing quoted" : locate(asSeen(text).split("\n"), c.line, first);
}
const stands = (text: string | undefined, c: Claim): boolean => { const at = text === undefined ? null : wordsAt(text, c); return !!at && at !== "nothing quoted"; };

/**
 * The claims of an answer by what they are worth before anyone looks closer. `lost`: how many are not there to look at: cut, unreadable, about a file nobody was shown, or put on a
 * planted file though their words stand in a real one. `doubt`: the classes that such a claim, or one whose words are not where it says, was about: which file it meant is not known.
 */
function sorted(p: Pack, r: { found: Claim[]; lost?: ReadonlyArray<ClassId | null> }): { claims: Claim[]; lost: number; doubt: Set<ClassId> } {
  const doubt = new Set((r.lost ?? []).filter((c): c is ClassId => c !== null));
  const claims: Claim[] = [];
  let lost = r.lost?.length ?? 0;
  for (const c of r.found) {
    const f = p.files.find((x) => x.n === c.n);
    if (f?.planted) {
      const text = f.text.split("\n").map((l) => l.replace(/^\d+\+?\| /, "")).join("\n");
      if (stands(text, c) || !p.files.some((x) => !x.planted && stands(p.views?.get(x.path), c))) continue;
    } else if (f) {
      claims.push(c);
      if (!p.views?.has(f.path) || stands(p.views.get(f.path), c)) continue;
      doubt.add(c.cls);
      continue;
    }
    lost += 1;
    doubt.add(c.cls);
  }
  return { claims, lost, doubt };
}

/** What was said of a class for one file. Said twice, the doubt counts; "found" with nothing to show for it is not an answer, and with a claim gone astray it is a doubt. */
function saidOf(p: Pack, r: HuntReply, cls: ClassId, n: number, x: { lost: number; doubt: ReadonlySet<ClassId> }): Said {
  const rows = r.classes.filter((c) => c.id === cls);
  if (!rows.length) return null;
  const known = new Set(p.files.map((f) => f.n));
  if (rows.some((c) => c.said === "unsure" && (!c.files || c.files.includes(n) || c.files.some((x) => !known.has(x))))) return "unsure";
  if (x.doubt.has(cls) || (x.lost > 0 && rows.some((c) => c.said === "found"))) return "unsure";
  if (rows.some((c) => c.said === "found")) return r.found.some((c) => c.cls === cls) ? "found" : null;
  return "none";
}

/** A lead's ruling as it stands after the check, or null when it was not ruled on. */
function ruled(p: Pack, r: HuntReply, f: PackFile, l: PackLead): PackLead | null {
  const last = lastLine(f);
  const own = r.leads.filter((x) => x.id === l.key && x.line >= 1 && x.line <= last && Math.abs(x.line - l.line) <= LEAD_SLACK);
  if (!own.length) return null;
  const flaw = own.find((x) => x.ruling === "flaw");
  if (flaw) return { ...l, ruling: "flaw", why: oneLine(flaw.why, 200) };
  const text = p.views?.get(f.path);
  const why = own[0]!.why;
  if (text !== undefined) {
    if (own.some((x) => x.constant) && allLiteral(placeIn(p.views!, f.path)!, l.line)) return { ...l, ruling: "safe", why: "Nothing on this line comes from outside." };
    const at = { finding: { path: f.path, line: l.line, trail: [] }, texts: p.views!, near: new Set(p.nearPaths ?? []) };
    const guard = own.map((x) => x.guard).find((g) => guardHolds(g, at) === "holds");
    if (guard) return { ...l, ruling: "safe", why: oneLine(`Stopped at ${guard.path}:${guard.line}. ${why}`, 200) };
  }
  return { ...l, ruling: "unruled", why: oneLine(`Said to be safe, with no line that shows it. ${why}`, 200) };
}

/** A place a rule pointed at and the reader called a flaw, without writing it up: written up from the class's own words. */
function claimOf(p: Pack, l: PackLead): Claim | null {
  const quote = p.views?.get(l.path)?.split("\n")[l.line - 1]?.trim();
  if (!quote) return null;
  const c = CLASSES[l.cls];
  return {
    cls: l.cls, n: l.n, line: l.line, quote,
    how: `${c.words}: a rule pointed at this line and the reader of the file called it a flaw. ${l.why ?? ""}`.trim(), impact: c.name, evidence: l.why ?? "",
    fix: plainFix(l.cls), must: plainMust(l.cls, l.path, l.line), reach: "signed_in", gain: c.gain, trail: [], touches: [],
  };
}

/**
 * What a hunt's answer proves. `closed`: the windows to close, with the classes the reader was unsure of. `again`: files to ask once more, of another model. `rulings`: the leads of the
 * files that closed (each with its path). `claims`: what it says it found in the project's own files, whether or not the file closed. `missed`: lenses whose planted flaw it did not see.
 * `lost`: claims nobody can look at. Any, and its every "found" is a doubt: what it found and we did not get may be in any of the files.
 */
export function readHunt(p: Pack, r: HuntReply, _model: string): { closed: Array<{ path: string; lens: LensId; window: number; unsure: ClassId[] }>; again: string[]; rulings: PackLead[]; claims: Claim[]; missed: LensId[]; lost: number } {
  const missed = missedIn(p, r);
  const closed: Array<{ path: string; lens: LensId; window: number; unsure: ClassId[] }> = [];
  const again = new Set<string>();
  const rulings: PackLead[] = [];
  const { claims, lost, doubt } = sorted(p, r);

  for (const f of p.files) {
    // One that lost code to the mask was not read, whoever answers: its caller makes it a gap.
    if (f.planted || !f.asks || f.held) continue;
    const marks = r.files.filter((x) => x.n === f.n);
    const leads = p.leads.filter((l) => l.n === f.n).map((l) => ({ l, as: ruled(p, r, f, l) }));
    const asks = LENSES.flatMap((lens) => (f.asks![lens]?.length ? [{ lens, classes: f.asks![lens]!.map((cls) => ({ cls, said: saidOf(p, r, cls, f.n, { lost, doubt }) })) }] : []));
    const whole = marks.length > 0 && marks.every((x) => x.mark === f.mark) && leads.every((x) => x.as) && asks.every((a) => a.classes.every((c) => c.said !== null));
    if (!whole) { again.add(f.path); continue; }
    for (const { lens, classes } of asks) {
      const unsure = classes.filter((c) => c.said === "unsure").map((c) => c.cls);
      // "Not sure" to every one of several questions is no reading. In a second look, which asks only what was unsure, it is an answer.
      const shrug = !p.again && classes.length > 1 && unsure.length === classes.length;
      if (missed.includes(lens) || shrug) { again.add(f.path); continue; }
      for (const { l, as } of leads) {
        if (!classes.some((c) => c.cls === l.cls)) continue;
        rulings.push(as!);
        if (as!.ruling !== "flaw" || claims.some((c) => c.n === l.n && c.cls === l.cls && l.line >= c.line - LINE_SLACK && l.line <= Math.max(c.line, c.lineTo ?? 0) + LINE_SLACK)) continue;
        const own = claimOf(p, as!);
        if (own) claims.push(own);
      }
      // Leads that did not fit are still to be asked: the window stays open, and what was ruled is kept.
      if (!f.more) closed.push({ path: f.path, lens, window: f.window, unsure });
    }
  }
  return { closed, again: [...again], rulings, claims, missed, lost };
}

/**
 * What an answer about one path across files proves. `read` only when the reader had the end of every file before it, every file of the plan was shown from its first line to its last
 * with nothing kept back, and none of its claims is lost. A path of which a part was not seen may be broken in that part.
 */
export function readChain(p: Pack, r: ChainReply): { read: boolean; claims: Claim[]; lost: number } {
  const { claims, lost } = sorted(p, r);
  const whole = p.files.filter((f) => !f.planted).every((f) => {
    const marks = r.files.filter((x) => x.n === f.n);
    return f.windows === 1 && !f.held && marks.length > 0 && marks.every((x) => x.mark === f.mark);
  });
  return { read: whole && p.files.length > 0 && !p.missing?.length && !p.left?.length && !lost, claims, lost };
}

// ----------------------------------------------------------------- a finding

const HOW_MIN = 40;
const TRAIL_MAX = 6;
const TOUCHES_MAX = 6;
const SPAN_MAX = 60;
/** Rules and other parts answer for these: a model saying them again adds nothing it could have seen. */
const NOT_ITS: ReadonlySet<ClassId> = new Set<ClassId>(["dep.known", "secret.history", "secret.file"]);

const blobOf = (text: string): string => { const b = Buffer.from(text, "utf8"); return createHash("sha1").update(`blob ${b.length}\0`).update(b).digest("hex"); };
/** A quote and a line of the file, both without what a reader was not shown as it is: characters nobody sees, and a fence's end. Else one of them inside a line would make every claim about it "not there". */
const asWritten = (quote: string): string => quote.replace(/<\\\//g, "</").replace(/<U\+[0-9A-F]{4}>/g, "");
const asSeen = (text: string): string => withoutHidden(text).split("\n").map((l) => l.replace(UNSEEN, "")).join("\n");
/** The name a value is given to on a line: what tells two passwords in one file apart, and is not the password. */
const nameOn = (l: string): string => /(?<![\w.-])([A-Za-z_][\w.-]{0,200})["']?\s{0,40}(?::=|=>|[:=])/.exec(l.slice(0, 4_000))?.[1] ?? "";

/** What a place is known by from one check to the next: its class, its file, the function round it and its own lines, without what is secret on them. A key has no hash: its line would give it away. */
function nameOf(cls: ClassId, place: Place, text: string, line: number, lineTo: number): { fp: string; hash: string; rule?: string } {
  const secret = cls === "secret.code";
  const symbol = fnsAt(place, line).map((y) => y.name).filter(Boolean).at(-1);
  const hash = secret ? "" : spanHashOf(place.path, text, line, lineTo);
  const rule = secret ? `read:${oneLine(nameOn(asSeen(text).split("\n")[line - 1] ?? ""), 60)}` : undefined;
  return { fp: fpOf({ cls, path: place.path, hash: hash || (secret ? "" : `line ${line}`), ...(symbol ? { symbol } : {}), ...(rule ? { rule } : {}) }), hash, ...(rule ? { rule } : {}) };
}

/**
 * A claim as a finding, or why it is none. `texts`: the files as they are, unmasked, by path; at least those of the pack and of the trail. The line is put right within 3 lines of
 * where the claim says; a claim whose words stand nowhere near is dropped, however well it reads. `aside`: files that are not part of what runs (ledger.ts asideOf), one lower.
 */
export function asFinding(c: Claim, x: { pack: Pack; texts: ReadonlyMap<string, string>; tree: ReadonlySet<string>; entries: readonly EntryPoint[]; model: string; aside?: ReadonlySet<string> }): NewFinding | { dropped: string } {
  const f = x.pack.files.find((y) => y.n === c.n);
  if (!f) return { dropped: "no such file" };
  if (f.planted || f.control) return { dropped: "a planted file" };
  if (NOT_ITS.has(c.cls)) return { dropped: "a class the rules answer for" };
  const text = x.texts.get(f.path);
  if (text === undefined || !x.tree.has(f.path)) return { dropped: "no such file" };
  const lines = asSeen(text).split("\n");
  const found = wordsAt(text, c);
  if (found === "nothing quoted") return { dropped: found };
  if (!found || found.line < f.from || found.line > lastLine(f)) return { dropped: "the quoted words are not there" };
  const { line } = found;
  const place = placeIn(x.texts, f.path)!;
  // Words for a model and a password are what they are in a comment too.
  if (c.cls !== "ai.planted" && c.cls !== "secret.code" && onlyComment(f.path, text)(line)) return { dropped: "a comment" };
  if (c.how.length < HOW_MIN) return { dropped: "it does not say how" };

  const secret = c.cls === "secret.code";
  const shown = x.pack.views?.get(f.path)?.split("\n")[line - 1] ?? "";

  const lineTo = Math.min(lines.length, line + Math.min(SPAN_MAX, Math.max(0, (c.lineTo ?? c.line) - c.line)));
  // What is covered may also be a guess of the mask's: only one that a rule made a finding of is said twice.
  if (secret && (shown.includes(HELD) || shown === HELD_LINE) && safetySecrets(f.path, text).some((p) => p.line <= lineTo && p.lineTo >= line)) return { dropped: "reported by the rules" };
  const trail: TrailStep[] = [];
  const cited = lines.slice(line - 1, lineTo);
  for (const t of c.trail) {
    const by = t.n === undefined ? undefined : x.pack.files.find((y) => y.n === t.n && !y.planted)?.path;
    const path = x.tree.has(t.path) ? t.path : by;
    if (!path || trail.length >= TRAIL_MAX) continue;
    const own = x.texts.get(path);
    const ownLines = own?.split("\n");
    if (t.line < 1 || (ownLines && t.line > ownLines.length)) continue;
    if (ownLines) cited.push(ownLines[t.line - 1]!);
    const blob = x.pack.files.find((y) => y.path === path)?.blob ?? (own === undefined ? undefined : blobOf(own));
    trail.push({ path, line: t.line, note: t.note, ...(blob ? { blob } : {}) });
  }
  const crosses = new Set([f.path, ...trail.map((t) => t.path)]).size;
  if ((x.pack.lenses.length === 0 || c.cls === "chain.cross") && crosses < 2) return { dropped: "it stays in one file" };

  // A name that is itself a value (a password in an address) is spared nowhere: only what the mask leaves whole, and of an address only its path.
  const doors = new Set(x.entries.map((e) => e.name).filter((d) => maskText(d) === d && !/:\/\/|[?#;=@]/.test(d)));
  const parts = [...doors].filter((d) => d.includes("/"));
  const words = cleaner({ path: f.path, line, lines: cited, texts: x.texts, spare: (w) => (x.tree.has(w) && maskText(w) === w) || doors.has(w) || (w.startsWith("/") && parts.some((d) => d.includes(w))) });
  const name = nameOf(c.cls, place, text, line, lineTo);
  const fix = words.line(c.fix, 700);
  const must = words.line(c.must, 200);
  const out: NewFinding = {
    fp: name.fp,
    cls: c.cls, severity: severityOf({ cls: c.cls, reach: c.reach, gain: c.gain, by: "model", ...(x.aside?.has(f.path) ? { aside: true } : {}) }), confidence: "likely", reach: c.reach, gain: c.gain,
    path: f.path, line, lineTo, blobSha: f.blob ?? blobOf(text), spanHash: name.hash, title: titleOf(c.cls, f.path),
    how: words.line(c.how, 700), impact: words.line(c.impact, 400), evidence: words.line(c.evidence, 400),
    fix: fix && !givesOrders(fix) ? fix : plainFix(c.cls),
    must: must && !givesOrders(must) ? must : oneLine(plainMust(c.cls, f.path, line), 200),
    trail: trail.map((t) => ({ ...t, note: words.line(t.note, 160) })),
    touches: [...new Set([f.path, ...c.touches])].filter((t) => x.tree.has(t)).slice(0, TOUCHES_MAX),
    by: "model", ...(name.rule ? { rule: name.rule } : {}), finder: x.model, who: "xode", steps: [],
  };
  return { ...out, ...whoFixes(out) };
}

// ----------------------------------------------------------------- refuting

/** What one refuter said of a finding, with what guardHolds made of the line it pointed at. */
export interface Opinion { model: string; verdict: "stands" | "refuted" | "depends"; guard?: { path: string; line: number }; holds: "holds" | "elsewhere" | "none"; why: string;
  /** Of the row's further places, those the line holds for as well (guard.ts placesHeld). */
  places?: readonly string[];
}

/**
 * What the refuters' answers come to. A finding is set aside only for a line that holds; at "Fix now" and "Fix soon" only when a second reader, of a family that is neither the finder's nor the first's,
 * says so too (`second`: ask one). Anything less and it stays, as Likely, with what it hangs on. An answer of the finder's own family is not heard. It is Confirmed when a reader looked and nobody found a line that holds.
 * `left`: of a row that is set aside, the further places (`also`) that as many lines do not hold for. They were found wrong like the first, and nobody showed what stops them: apart() keeps them.
 */
export function judged(f: Pick<NewFinding, "severity" | "finder" | "also">, said: readonly Opinion[]): { state: "open" | "refuted"; confidence: "confirmed" | "likely"; why: string; second: boolean; judge?: string; left: string[] } {
  const heard = new Set<string>(f.finder ? [familyOf(f.finder)] : []);
  const own = said.filter((o) => { const fam = familyOf(o.model); if (heard.has(fam)) return false; heard.add(fam); return true; });
  const against = own.filter((o) => o.verdict === "refuted" && o.holds === "holds" && o.guard);
  const stands = own.find((o) => o.verdict === "stands");
  const judge = own.length ? { judge: own[own.length - 1]!.model } : {};
  const need = f.severity === "now" || f.severity === "soon" ? 2 : 1;
  if (against.length >= need && !stands) return { state: "refuted", confidence: "likely", why: oneLine(`Stopped at ${against[0]!.guard!.path}:${against[0]!.guard!.line}. ${against[0]!.why}`, 300), second: false, ...judge, left: (f.also ?? []).filter((p) => against.filter((o) => o.places?.includes(p)).length < need) };
  if (stands && !against.length) return { state: "open", confidence: "confirmed", why: "", second: false, ...judge, left: [] };
  // Only a line that is really there is named: one a reader made up is nothing to go and look at.
  const on = own.find((o) => o.guard && o.holds !== "none")?.guard;
  return { state: "open", confidence: "likely", why: on ? oneLine(`It depends on ${on.path}:${on.line}.`, 300) : "", second: need === 2 && against.length === 1 && own.length === 1, ...judge, left: [] };
}

/** The places of a row that was set aside for a line that does not hold for them, as an open row of their own: it stands at the first that can be seen, and the others are its further places. */
export function apart(f: SafetyFinding, places: readonly string[], texts: ReadonlyMap<string, string>): NewFinding | null {
  const spots = [...new Set(places)].flatMap((at) => { const s = spotOf(at); return s ? [{ at, ...s, text: texts.get(s.path) }] : []; });
  const there = spots.find((s) => s.text !== undefined && s.line >= 1 && s.line <= s.text.split("\n").length);
  const home = there ?? spots[0];
  if (!home) return null;
  const { path, line } = home;
  const name = there ? nameOf(f.cls, placeIn(texts, path)!, there.text!, line, line) : { hash: "", fp: fpOf({ cls: f.cls, path, hash: `line ${line}`, rule: `line ${line}` }) };
  const out: NewFinding = {
    fp: name.fp, cls: f.cls, severity: f.severity, confidence: "likely", reach: f.reach, gain: f.gain, path, line, lineTo: line, blobSha: there ? blobOf(there.text!) : f.path === path ? f.blobSha : "",
    spanHash: name.hash, title: titleOf(f.cls, path), how: f.how, impact: f.impact,
    evidence: oneLine(`Found together with ${f.path}:${f.line}. A line stops it there, and nothing was shown that stops it here.`, 400),
    fix: f.fix, must: oneLine(plainMust(f.cls, path, line), 200), trail: [], touches: [...new Set([path, ...f.touches.filter((t) => t !== f.path)])].slice(0, TOUCHES_MAX),
    by: "model", ...("rule" in name && name.rule ? { rule: name.rule } : {}), ...(f.finder ? { finder: f.finder } : {}), who: f.who, steps: [],
  };
  const also = spots.filter((s) => s !== home).map((s) => s.at);
  return { ...out, ...whoFixes(out), ...(also.length ? { also } : {}) };
}

// -------------------------------------------------------------------- merging

const ORDER: Record<Severity, number> = { now: 0, soon: 1, worth: 2, know: 3 };
const worse = (a: NewFinding, b: NewFinding): number =>
  ORDER[a.severity] - ORDER[b.severity] || Number(b.confidence === "confirmed") - Number(a.confidence === "confirmed") || Number(b.by === "model") - Number(a.by === "model")
  || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0) || a.line - b.line || (a.fp < b.fp ? -1 : a.fp > b.fp ? 1 : 0);
const placeWords = (f: NewFinding): string => `${f.path}:${f.line}`;

/** Two rows of one flaw: the worse one speaks, and neither one's places nor proof are lost. Returns how many places had no room. */
function join(a: NewFinding, b: NewFinding): { row: NewFinding; over: number } {
  const [top, low] = worse(a, b) <= 0 ? [a, b] : [b, a];
  const places = [...new Set([...(top.also ?? []), placeWords(low), ...(low.also ?? [])])].filter((p) => p !== placeWords(top));
  const row: NewFinding = {
    ...top, confidence: a.confidence === "confirmed" || b.confidence === "confirmed" ? "confirmed" : "likely",
    trail: top.trail.length ? top.trail : low.trail, touches: [...new Set([...top.touches, ...low.touches])].slice(0, TOUCHES_MAX),
    ...(top.rule ?? low.rule ? { rule: top.rule ?? low.rule } : {}), ...(places.length ? { also: places.slice(0, ALSO_MAX) } : {}),
  };
  return { row, over: Math.max(0, places.length - ALSO_MAX) };
}

const isSecret = (f: NewFinding): boolean => f.cls.startsWith("secret.");
/** The lines of a package say nothing about it (a lockfile may be one line long): only its rule, which names it, tells two of them apart. */
const overlaps = (a: NewFinding, b: NewFinding): boolean =>
  !(a.cls === "dep.known" && a.rule !== b.rule) && a.path === b.path && a.line <= b.lineTo && b.line <= a.lineTo;
/** A rule in more places than this is one habit, and one row. */
const PLACES_APART = 5;

/** One list out of many: the same flaw once, the worst first, within the caps. `cut` counts the places that are named nowhere. */
export function merge(list: readonly NewFinding[]): { list: NewFinding[]; cut: number } {
  let cut = 0;
  const into = (rows: NewFinding[], i: number, f: NewFinding): void => { const j = join(rows[i]!, f); rows[i] = j.row; cut += j.over; };

  // The same flaw named twice.
  const byFp = new Map<string, NewFinding>();
  for (const f of [...list].sort(worse)) { const has = byFp.get(f.fp); if (!has) byFp.set(f.fp, f); else { const j = join(has, f); byFp.set(f.fp, j.row); cut += j.over; } }

  // The same rule in one file, or the same class on the same lines. A key is its own row however near the next one is: each is changed by itself.
  const near: NewFinding[] = [];
  const inFile = new Map<string, number[]>();
  for (const f of byFp.values()) {
    const own = inFile.get(f.path) ?? [];
    const i = isSecret(f) ? undefined : own.find((k) => { const g = near[k]!; return !isSecret(g) && ((f.rule !== undefined && f.rule === g.rule) || (f.cls === g.cls && overlaps(f, g))); });
    if (i !== undefined) into(near, i, f);
    else { near.push(f); own.push(near.length - 1); inFile.set(f.path, own); }
  }

  // The same rule all over the project.
  const count = new Map<string, number>();
  for (const f of near) if (f.rule && !isSecret(f)) count.set(f.rule, (count.get(f.rule) ?? 0) + 1);
  const rows: NewFinding[] = [];
  const first = new Map<string, number>();
  for (const f of near.sort(worse)) {
    const many = f.rule !== undefined && !isSecret(f) && count.get(f.rule)! > PLACES_APART;
    const i = many ? first.get(f.rule!) : undefined;
    if (i !== undefined) into(rows, i, f);
    else { rows.push(f); if (many) first.set(f.rule!, rows.length - 1); }
  }

  // The caps: a class's rows past the most it may have become places of its last row; past the whole list's, they are counted.
  const out: NewFinding[] = [];
  const perClass = new Map<ClassId, number[]>();
  let rules = 0;
  for (const f of rows.sort(worse)) {
    const own = perClass.get(f.cls) ?? [];
    // A package has no place that would say which one it is: with no row left it is counted, not folded.
    if (own.length >= CLASS_ROWS_MAX && f.cls === "dep.known") { cut += 1; continue; }
    if (own.length >= CLASS_ROWS_MAX) { into(out, own[own.length - 1]!, f); continue; }
    if (out.length >= FINDINGS_MAX || (f.by === "rule" && rules >= RULE_FINDINGS_MAX)) { cut += 1 + (f.also?.length ?? 0); continue; }
    if (f.by === "rule") rules += 1;
    out.push(f);
    perClass.set(f.cls, [...own, out.length - 1]);
  }
  return { list: out.sort(worse), cut };
}

// ------------------------------------------------------------------ who fixes

/** What a person does about a key that was seen. `kind`: "a Stripe key". */
export const rotationSteps = (kind = "its provider"): string[] => [
  `Make a new one at ${kind}.`, "Put it in your host's settings.", "Then switch the old one off.", "Taking it out of the code does not make it safe again.",
];

const step = (s: string): string => oneLine(s, 300);

/** Whether Xode may fix it, and if not, what the person does. What a maker already gave to the person stays theirs, with its steps. */
export function whoFixes(f: NewFinding): { who: "xode" | "person"; steps: string[] } {
  if (f.who === "person" && f.steps?.length) return { who: "person", steps: f.steps.slice(0, 6).map(step) };
  if (f.cls === "secret.history") return { who: "person", steps: rotationSteps() };
  if (f.cls === "secret.file") {
    return { who: "person", steps: ["Make new keys first, and put them in your host's settings.", `Take the file out of the repo and keep it on your computer: git rm --cached ${step(f.path)}`, `Add this line to .gitignore: ${step(f.path)}`, "Then switch the old keys off. They are still in the older versions."] };
  }
  // Nothing in the repo to change: a host, a domain, a bucket, a console.
  if (!f.path) return { who: "person", steps: [f.fix || plainFix(f.cls)].map(step) };
  if (kindOf({ path: f.path, type: "blob" }) === "ci") {
    const places = [`${f.path}:${f.line}`, ...(f.also ?? [])].slice(0, 5).join(", ");
    return { who: "person", steps: [`Open ${places}.`, f.fix || plainFix(f.cls), `Afterwards: ${f.must || plainMust(f.cls, f.path, f.line)}`].map(step) };
  }
  return { who: "xode", steps: [] };
}
