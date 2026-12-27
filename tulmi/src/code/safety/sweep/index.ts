/**
 * WHAT THE RULES FIND IN ONE FILE (docs/code-safety.md): keys, risky calls, open settings, planted words, the doors, the files it imports, and what it shows
 * about the project. No model and nothing outside the text: the same text gives the same answer.
 *
 * A place that proves itself is a finding; a place that only may be one is a lead, which a reader of the file has to answer for. Both stand in `leads`, because
 * where the risky lines are decides how close a file is read and which files are read together (ledger.ts).
 *
 * Nothing that comes back holds a line of the file or a part of a key.
 */
import { resolveImport, type Resolver } from "../../project/graph.js";
import { lineAt, lineStarts } from "../../project/symbolkit.js";
import type { SecretPlace } from "../../secrets/gitleaks.js";
import { CLASSES, restsOn } from "../classes.js";
import { kindOf } from "../ledger.js";
import { maskedLines, maskText } from "../mask.js";
import { ALSO_MAX, LEADS_PER_FILE, type ClassId, type Fact, type Gain, type Lead, type NewFinding, type SafetyFile } from "../types.js";
import { baitIn } from "./bait.js";
import { CONFIG } from "./config.js";
import { doorsIn, openDoors, worstOf } from "./entries.js";
import { commentsOf, langOf, withoutComments } from "./lines.js";
import { readBy } from "./parsers.js";
import { hitsOf, type Hit } from "./rule.js";
import { baitFinding, findingOf, keyFindings, keyInName, looksLive, ROTATE, secretFileFinding } from "./say.js";
import { safetySecrets } from "./secrets.js";
import { factsIn, guardsSomething, isMinified, isWrittenByTool, usesNetwork } from "./signs.js";
import { SINKS } from "./sinks.js";
import { TRUST } from "./trust.js";

export interface SweepOut {
  leads: Lead[]; found: NewFinding[]; entries: SafetyFile["entries"]; imports: string[]; facts: Fact[];
  /** It holds code that guards something, or words meant for a checker: heat 2. */
  hot: boolean;
  /** It is in a language with no patterns here and uses the network: heat 1. */
  warm: boolean;
  minified: boolean; header: boolean;
  /** What was seen and had no room: leads, further places of a finding, rows of planted words, doors. With `late`, the rules that did not run too (gap `leads_cap`). */
  cut: number;
  /** The file took too long, so some rules never ran over it. */
  late: boolean;
}

export const RULES = [...SINKS, ...TRUST, ...CONFIG];
const DOOR: Record<"door.open" | "door.hook", { cls: ClassId }> = { "door.open": { cls: "auth.missing" }, "door.hook": { cls: "auth.webhook" } };

/** Kinds whose text is somebody else's or no program at all: only keys and planted words are looked for in them. */
const WORDS_ONLY: ReadonlySet<SafetyFile["kind"]> = new Set<SafetyFile["kind"]>(["vendored", "generated", "doc", "data", "style", "lock", "secret", "binary", "submodule"]);
const IMPORTS_MAX = 60;
/** Rows about planted words one file may have. More of them say nothing new. */
const BAIT_ROWS = 20;
/** One file may keep the rules busy this long. They are made so that none ever does; this is for the text nobody thought of. Looked at between two rules. */
const FILE_MS = 15_000;
const GAIN: Record<Gain, number> = { everything: 3, others_data: 2, limited: 1, hardening: 0 };

const EMPTY_BLOB = "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391";
/** A key store or a list of settings that holds no secret at all: an empty one, a public certificate, an .npmrc with no token, values that were locked before they were kept. */
function holdsNothing(f: Pick<SafetyFile, "path" | "blobSha">, text: string): boolean {
  if (f.blobSha === EMPTY_BLOB) return true;
  // There was no text to be had: the name speaks alone.
  if (!text) return false;
  if (/\.(?:pem|crt|cer|der|p7b|asc)$/i.test(f.path)) return /-----BEGIN (?:CERTIFICATE|PUBLIC KEY|RSA PUBLIC KEY|PGP PUBLIC KEY BLOCK|CERTIFICATE REQUEST)-----/.test(text) && !/PRIVATE KEY/.test(text);
  if (/(?:^|\/)\.env[^/]*$/.test(f.path)) return !/^[ \t]{0,20}(?:export[ \t]{1,9})?[A-Za-z_][\w.-]{0,200}[ \t]{0,9}=[ \t]{0,9}["']?[^\s"'#]/m.test(text);
  if (/(?:^|\/)\.(?:npmrc|pypirc|netrc)$/.test(f.path)) return !/(?:_authToken|_auth|_password|password)[ \t=]{1,4}(?!\s|\$\{)/i.test(text);
  if (/(?:^|\/)secrets?\.(?:ya?ml|json|toml)$/i.test(f.path)) return /\bENC\[AES256_GCM|\bkind:\s{0,9}(?:SealedSecret|ExternalSecret)\b/.test(text);
  return false;
}

interface Placed { hit: Hit; line: number }
const RULES_AT_ONCE = 10;

/** Every rule but the ones about keys and planted words, over the code with its comments blank. */
function placesIn(f: Pick<SafetyFile, "path" | "kind">, code: string, starts: number[], until: number): { places: Placed[]; skipped: number } {
  const seen = new Map<string, Placed>();
  let ran = 0;
  for (; ran < RULES.length && Date.now() < until; ran += RULES_AT_ONCE) {
    for (const hit of hitsOf(RULES.slice(ran, ran + RULES_AT_ONCE), f.path, f.kind, code)) {
      const line = lineAt(starts, hit.at);
      // The sure one of two on one line stands; a rule speaks once of a line.
      const key = `${hit.rule.id}:${line}`;
      const had = seen.get(key);
      if (!had) seen.set(key, { hit, line });
      else if (hit.sure) had.hit = hit;
    }
  }
  const out = [...seen.values()];
  // A narrower rule has already said what a wider one of its class says of the same line.
  const sure = new Set(out.filter((x) => x.hit.sure).map((x) => `${x.hit.rule.cls}:${x.line}`));
  return { places: out.filter((x) => x.hit.sure || !sure.has(`${x.hit.rule.cls}:${x.line}`)), skipped: Math.max(0, RULES.length - ran) };
}

/** The keys of a file, each with which of its rule's keys it is, counted from the top. */
export function numbered(places: readonly SecretPlace[]): Array<{ s: SecretPlace; ordinal: number }> {
  const n = new Map<string, number>();
  return places.map((s) => { const ordinal = n.get(s.rule) ?? 0; n.set(s.rule, ordinal + 1); return { s, ordinal }; });
}

/** Two places with one fingerprint (the same line twice in one function) are one finding with a further place. `over`: places a finding had no room to name. */
function once(found: readonly NewFinding[]): { found: NewFinding[]; over: number } {
  const by = new Map<string, NewFinding>();
  let over = 0;
  for (const f of found) {
    const had = by.get(f.fp);
    if (!had) { by.set(f.fp, f); continue; }
    if (f.line === had.line) continue;
    if ((had.also?.length ?? 0) < ALSO_MAX) (had.also ??= []).push(`${f.path}:${f.line}`); else over++;
  }
  return { found: [...by.values()], over };
}

/**
 * The doors as a row may hold them. A door's name is an address somebody wrote, and an address can hold a password: names are read from the text with its secret
 * values blank, and where that text has no such door, the door is named by what it is.
 */
function named(path: string, doors: SafetyFile["entries"], kind: SafetyFile["kind"], text: string, secrets: boolean): SafetyFile["entries"] {
  let clean: Map<number, string> | null = null;
  if (secrets) {
    const lines = maskedLines(path, text)?.join("\n");
    clean = new Map(lines === undefined ? [] : doorsIn(path, kind, withoutComments(lines, commentsOf(path, lines))).doors.map((d) => [d.line, d.name]));
  }
  return doors.map((d) => ({ ...d, name: maskText(clean ? clean.get(d.line) ?? d.kind : d.name) }));
}

/**
 * Runs every rule over one file. Pure. `odd`: NULs were taken out of its bytes (read.ts). A file of secrets whose text cannot be read is swept with "": its
 * name alone makes the finding.
 */
export function sweepFile(f: Pick<SafetyFile, "path" | "kind" | "blobSha">, text: string, x: { resolver: Resolver; odd?: boolean }): SweepOut {
  const starts = lineStarts(text);
  const lang = langOf(f.path);
  const minified = isMinified(text, starts);
  const code = withoutComments(text, commentsOf(f.path, text));
  const program = !WORDS_ONLY.has(f.kind);
  const until = Date.now() + FILE_MS;
  const read = program ? readBy(f.path, lang, code) : { symbols: [], imports: [], full: 0 };

  const secrets = numbered(safetySecrets(f.path, text, { every: true }));
  const bait = baitIn(f.path, text);
  const { doors, more } = program ? doorsIn(f.path, f.kind, code, read) : { doors: [], more: 0 };
  const entries = named(f.path, worstOf(doors), f.kind, text, secrets.length > 0);
  const { places, skipped } = program ? placesIn(f, code, starts, until) : { places: [], skipped: 0 };

  // ------------------------------------------------------------- findings
  const found: NewFinding[] = [];
  if (f.kind === "secret") {
    if (!holdsNothing(f, text)) found.push(secretFileFinding(f, secrets.map((y) => y.s), secrets.some((y) => looksLive(y.s, text))));
  } else {
    for (const { s, ordinal } of secrets) found.push(...keyFindings(s, ordinal, f, looksLive(s, text)));
  }
  for (const s of keyInName(f)) found.push(s);
  const planted = bait.map((b) => ({ rule: b.rule as string, line: b.line, hidden: b.hidden, sure: b.sure }));
  if (x.odd) planted.unshift({ rule: "bait.nul", line: 1, hidden: false, sure: true });
  const plantedRows = [...new Map([...planted].sort((a, b) => Number(a.sure) - Number(b.sure)).map((b) => [`${b.rule}:${b.line}`, b])).values()].sort((a, b) => a.line - b.line);
  const plantedSure = plantedRows.filter((b) => b.sure);
  const count = new Map<string, number>();
  for (const b of plantedSure.slice(0, BAIT_ROWS)) { const n = count.get(b.rule) ?? 0; count.set(b.rule, n + 1); found.push(baitFinding(b, n, f)); }

  const symbols = read.symbols.filter((s) => s.kind === "function" || s.kind === "method" || s.kind === "component");
  const aside = f.kind === "test" && !doors.length;
  for (const p of places) {
    if (!p.hit.sure) continue;
    const symbol = symbols.filter((s) => s.line <= p.line && (s.endLine === undefined || s.endLine >= p.line)).at(-1)?.name;
    // Who can reach it is only said to be anyone where the door above it stands open in this very file.
    const door = doors.filter((e) => e.line <= p.line).at(-1);
    found.push(findingOf(p.hit.rule, { path: f.path, text, blobSha: f.blobSha, line: p.line, ...(symbol ? { symbol } : {}) }, { ...(door?.guarded === "no" && !p.hit.rule.reach ? { reach: "anyone" as const } : {}), aside }));
  }

  // ---------------------------------------------------------------- leads
  const weigh = (p: Placed): number => (p.hit.sure ? 100 : 0) + (doors.length && doors[0]!.line <= p.line ? 10 : 0) + GAIN[p.hit.rule.gain ?? CLASSES[p.hit.rule.cls].gain];
  const open = openDoors(doors);
  const all: Array<{ lead: Lead; weight: number }> = [
    ...places.map((p) => ({ lead: { id: `${p.hit.rule.id}:${p.line}`, rule: p.hit.rule.id, cls: p.hit.rule.cls, line: p.line, sure: p.hit.sure }, weight: weigh(p) })),
    ...open.map((d) => ({ lead: { id: `${d.rule}:${d.line}`, rule: d.rule, cls: DOOR[d.rule].cls, line: d.line, sure: false }, weight: 12 })),
    // Words that may only be quoted: a reader says whether they are meant for him.
    ...(program ? plantedRows.filter((b) => !b.sure).slice(0, BAIT_ROWS) : []).map((b) => ({ lead: { id: `${b.rule}:${b.line}`, rule: b.rule, cls: "ai.planted" as const, line: b.line, sure: false }, weight: 1 })),
  ];
  const kept = all.sort((a, b) => b.weight - a.weight || a.lead.line - b.lead.line).slice(0, LEADS_PER_FILE).map((y) => y.lead).sort((a, b) => a.line - b.line || (a.id < b.id ? -1 : 1));

  // -------------------------------------------------------------- the rest
  const imports = [...new Set(read.imports.flatMap((i) => resolveImport(x.resolver, i, f.path, lang)))].slice(0, IMPORTS_MAX);
  const facts = new Set<Fact>(program ? factsIn(f.path, f.kind, code) : []);
  if (program && doors.some((e) => e.kind !== "cli" && e.kind !== "cron")) facts.add("web");
  // A class whose rule has fired is one that applies, in a test too, and also where the place had no room among the leads.
  for (const { lead } of all) for (const fact of restsOn(lead.cls)) facts.add(fact);

  const one = once(found);
  return {
    leads: kept, found: one.found, entries, imports, facts: [...facts],
    hot: plantedSure.length > 0 || (program && f.kind !== "test" && guardsSomething(f.path, code)),
    warm: program && usesNetwork(f.path, code),
    minified, header: isWrittenByTool(text), late: skipped > 0,
    cut: all.length - kept.length + one.over + Math.max(0, plantedSure.length - BAIT_ROWS) + more + skipped,
  };
}

/** Rules that no single text can answer for: a file by its name, a list with no lockfile beside it, a package by its version (deps.ts). They fire until somebody who can see says otherwise. */
const CROSS = /^(?:file|name\..{1,80}|dep\.no-lock|dep\.scope|(?:npm|PyPI):.{1,300})$/;

/** What a rule is called when it is a rule of settings and code, a door, planted words or a key. */
function firesAt(rule: string, path: string, text: string): number[] {
  if (rule === "bait.nul") return text.includes("\u0000") ? [1] : [];
  if (rule.startsWith("bait.")) return baitIn(path, text).filter((b) => b.rule === rule).map((b) => b.line);
  const kind = kindOf({ path, type: "blob" });
  const code = withoutComments(text, commentsOf(path, text));
  if (rule === "door.open" || rule === "door.hook") return openDoors(doorsIn(path, "source", code).doors).filter((d) => d.rule === rule).map((d) => d.line);
  const own = RULES.filter((r) => r.id === rule);
  if (own.length) { const starts = lineStarts(code); return hitsOf(own, path, kind, code).map((h) => lineAt(starts, h.at)); }
  return safetySecrets(path, text, { every: true }).filter((s) => s.rule === rule).map((s) => s.line);
}

/**
 * The same rule on new text: used by the re-check. True: it still fires, with the first line and with all of them. A place that only a door's openness made a finding
 * of, or that was sure because of what stood in the call, still counts while the risky call is there: a reader says whether it is safe now.
 */
export function ruleStillFires(rule: string, path: string, text: string): { fires: boolean; line?: number; lines: number[] } {
  if (rule.endsWith(ROTATE) || CROSS.test(rule)) return { fires: true, lines: [] };
  const lines = [...new Set(firesAt(rule, path, text))].sort((a, b) => a - b);
  return lines.length ? { fires: true, line: lines[0]!, lines } : { fires: false, lines: [] };
}
