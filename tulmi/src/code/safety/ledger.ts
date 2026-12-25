/**
 * THE LEDGER OF /safety: WHAT WAS LOOKED AT, WHAT DOES NOT APPLY, WHAT COULD NOT BE READ (docs/code-safety.md).
 *
 * One cell for each file and each class of weakness. A cell is `looked`, `na` (with a reason code), `gap` (with a reason code) or `open`, and there is no
 * fifth: looked + na + gap + open is always files x classes, so a hole in the check cannot hide between the numbers. A cell is worked out from the
 * file's row each time it is asked (cellOf) and is never stored, so the page and the rows cannot disagree.
 *
 * A cell a model answers for closes only through close(), window by window; what counts as an answer is decided in gates.ts. What a model was unsure
 * of stays open for one second look, and then is a gap. Nothing here is closed for want of time or money: giveUp() turns what is open into gaps
 * that are named, and reopen() opens them again for "Read the rest".
 *
 * Pure: rows in, rows changed in place, no I/O.
 */
import { createHash } from "node:crypto";
import { CLASSES, lensesOf, lensOf } from "./classes.js";
import { kindOf, settleKind, vendorRoots } from "./kinds.js";
import { testPlace } from "./kindText.js";
import {
  CLASS_IDS, GAPS_MAX, WHOLE_CLASSES,
  type Cell, type ClassId, type Counts, type EntryPoint, type FileKind, type Gap, type GapCode, type LensId, type LensMark, type ProjectFacts, type SafetyFile, type SafetyFinding, type SafetyRun, type UnreadCode,
} from "./types.js";

export { kindIn, kindOf, settleFacts, settleKind } from "./kinds.js";

declare module "./types.js" {
  interface LensMark {
    /** Windows whose reader was unsure of a class: each is owed one second look. The class is settled only when none is left. */
    owed?: number[];
    /** Every model that closed a window of this lens (`model` is the last of them). */
    readers?: string[];
  }
}

const WHOLE: ReadonlySet<string> = new Set(WHOLE_CLASSES);
/** The classes that have a cell in every file. */
export const FILE_CLASSES: readonly ClassId[] = CLASS_IDS.filter((c) => !WHOLE.has(c));

const sha = (s: string): string => createHash("sha256").update(s).digest("hex");

/**
 * What names a finding from one check to the next, 32 hex. A secret is named by its place in the order of that rule in that file (`rule`, `ordinal`) and
 * never by its line or a hash of it: a weak password can be guessed from a hash.
 */
export function fpOf(o: { cls: ClassId; path: string; symbol?: string; hash?: string; rule?: string; ordinal?: number }): string {
  const parts = o.cls.startsWith("secret.")
    ? [o.cls, o.path, o.rule ?? "", String(o.ordinal ?? 0)]
    : [o.cls, o.path, o.symbol ?? "", o.hash ?? ""];
  return sha(parts.join("\u0000")).slice(0, 32);
}

// ------------------------------------------------------------------- a row

/** Text longer than this is not given to a model. The rules still run over it. */
export const READ_BYTES_MAX = 1_000_000;
/** The longest path a row can hold. */
const PATH_BYTES_MAX = 1_000;
/** The blob every empty file is. */
const EMPTY_BLOB = "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391";

/** Why a kind is never given to a model. */
const UNREAD_KIND: Partial<Record<FileKind, UnreadCode>> = {
  secret: "secret_file", lock: "lockfile", vendored: "vendored", generated: "generated", binary: "binary", submodule: "submodule",
};
const unreadOf = (kind: FileKind, size: number): UnreadCode | null => UNREAD_KIND[kind] ?? (size > READ_BYTES_MAX ? "too_big" : null);

/** Codes that hold for the rules too: there is no text to run them on. */
const NO_TEXT: ReadonlySet<UnreadCode> = new Set<UnreadCode>(["binary", "submodule", "link", "lfs", "missing"]);

/** The row of one entry of the tree, before anything of it was read. */
export function newFile(runId: string, e: { path: string; type: string; sha: string; size?: number }): SafetyFile {
  const kind = kindOf(e);
  const size = e.size ?? 0;
  let path = e.path;
  let unread = unreadOf(kind, size);
  if (Buffer.byteLength(path) > PATH_BYTES_MAX) {
    // Longer than a row can hold: kept under a short name of its own, and said to be unread.
    path = `${[...path].slice(0, 200).join("")}…${sha(path).slice(0, 12)}`;
    unread = "missing";
  }
  return { runId, path, blobSha: e.sha, size, kind, heat: 0, unread, swept: false, leads: [], entries: [], imports: [], na: {}, lens: {} };
}

// ---------------------------------------------------------------- windows

/** A window is this many characters. PACK_CHARS of estimate.ts is the same number: a pack holds one full window. */
export const WINDOW_CHARS = 45_000;
export const OVERLAP_LINES = 40;
/** What 40 lines take, near enough: each window after the first brings this much less that is new. */
const OVERLAP_CHARS = 2_000;

/** How many windows a file of this size is read in. By bytes, which are never fewer than the characters. */
export function windowsOf(size: number): number {
  return size <= WINDOW_CHARS ? 1 : Math.ceil(size / (WINDOW_CHARS - OVERLAP_CHARS));
}

/**
 * The lines of one window of a text (from and to count from 1, both in it), 40 lines of it shared with the window before. The windows of a text always cover all of it, whatever
 * its line lengths: the lines are shared out evenly by characters over exactly `windows` of them. A window past the text's end is empty (`to` under `from`).
 */
export function windowLines(lines: readonly string[], window: number, windows: number): { from: number; to: number } {
  const total = lines.reduce((n, l) => n + l.length + 1, 0);
  const share = Math.max(1, Math.ceil(total / Math.max(1, windows)));
  let from = 0;
  let to = 0;
  let at = 0;
  // A line belongs to the window its first character falls in.
  for (let i = 0; i < lines.length; i += 1) {
    if (Math.min(windows - 1, Math.floor(at / share)) === window) { if (!from) from = i + 1; to = i + 1; }
    at += lines[i]!.length + 1;
  }
  if (!from) return { from: 1, to: 0 };
  return { from: window > 0 ? Math.max(1, from - OVERLAP_LINES) : from, to };
}

// ------------------------------------------------------------------ cells

/** The mark on a row over which some of the rules never ran, because the file took them too long. Which ones is not kept, so nothing the rules answer for is said of it. */
export const LATE: SafetyFile["leads"][number] = { id: "rules.late:1", rule: "rules.late", cls: "secret.file", line: 1, sure: true };
const late = (f: SafetyFile): boolean => f.leads.some((l) => l.rule === LATE.rule);

const complete = (m: LensMark): boolean => m.done.length >= m.need;

/** A place a rule pointed at for a reader, and that no reader has answered for. */
const waits = (f: SafetyFile, cls: ClassId): boolean => f.leads.some((l) => l.cls === cls && !l.sure && (l.ruling === undefined || l.ruling === "unruled"));

/** The state of one class in one file. */
export function cellOf(f: SafetyFile, cls: ClassId): Cell {
  if (WHOLE.has(cls)) return { state: "na", why: "whole_project" };
  const c = CLASSES[cls];
  const na = f.na[cls];
  // A risky line is not taken away by what kind of file it stands in: with nobody to answer for it, it was not looked at.
  if (na) return c.lenses.length && waits(f, cls) ? { state: "gap", why: "unsure" } : { state: "na", why: na };
  const noText = f.unread !== null && NO_TEXT.has(f.unread);

  if (c.method === "rule") {
    if (noText) {
      // A binary has no words for the word rules, and its name is all that `secret.file` asks about.
      if (cls === "secret.file") return { state: "looked", by: "rule" };
      if (f.unread === "binary" && cls !== "secret.code") return { state: "na", why: "kind" };
      return { state: "gap", why: f.unread! };
    }
    if (f.swept && late(f)) return { state: "gap", why: "leads_cap" };
    return f.swept ? { state: "looked", by: "rule" } : { state: "open" };
  }

  if (f.unread) return { state: "gap", why: f.unread };
  const lens = lensOf(cls, f.kind);
  if (!lens) return waits(f, cls) ? { state: "gap", why: "unsure" } : { state: "na", why: "kind" };
  const m = f.lens[lens];
  if (!m) return { state: "open" };
  if (!complete(m)) return m.gap ? { state: "gap", why: m.gap } : { state: "open" };
  const unsure = m.unsure?.[cls];
  if (unsure === "gap") return { state: "gap", why: "unsure" };
  if (unsure === "again") return m.gap ? { state: "gap", why: m.gap } : { state: "open" };
  // A place the rules pointed at that nobody could settle is not looked at, whatever was said of the rest.
  if (f.leads.some((l) => l.cls === cls && l.ruling === "unruled")) return { state: "gap", why: "unsure" };
  if (m.need === 0) return { state: "looked", by: "rule" };
  return { state: "looked", by: c.method, depth: m.depth };
}

export function openCells(files: readonly SafetyFile[]): number {
  let n = 0;
  for (const f of files) for (const c of FILE_CLASSES) if (cellOf(f, c).state === "open") n += 1;
  return n;
}

export const hasGap = (f: SafetyFile): boolean => FILE_CLASSES.some((c) => cellOf(f, c).state === "gap");

/**
 * Closes one window of one lens, except the classes the reader was unsure of: those stay open for one second look, and then are a gap.
 * A window closed already is taken as the second look at it, when it was owed one. The class is settled once every window that raised it was looked at again.
 */
export function close(f: SafetyFile, lens: LensId, window: number, o: { model: string; depth: "close" | "once"; unsure: readonly ClassId[] }): void {
  const m = f.lens[lens];
  if (!m || !Number.isInteger(window) || window < 0 || window >= m.need) return;
  const mine = o.unsure.filter((c) => lensOf(c, f.kind) === lens && !f.na[c]);
  const seen = { model: o.model, readers: [...new Set([...(m.readers ?? []), o.model])].sort() };

  if (!m.done.includes(window)) {
    // Read once anywhere is read once.
    m.depth = m.done.length && m.depth === "once" ? "once" : o.depth;
    m.done = [...m.done, window].sort((a, b) => a - b);
    Object.assign(m, seen);
    if (mine.length) {
      const unsure = { ...m.unsure };
      for (const c of mine) unsure[c] ??= "again";
      m.unsure = unsure;
      m.owed = [...new Set([...(m.owed ?? []), window])].sort((a, b) => a - b);
    }
    return;
  }

  if (!m.owed?.includes(window)) return;
  Object.assign(m, seen);
  const unsure = { ...m.unsure };
  for (const c of mine) if (unsure[c]) unsure[c] = "gap";
  const owed = m.owed.filter((w) => w !== window);
  if (!owed.length) for (const c of Object.keys(unsure) as ClassId[]) if (unsure[c] === "again") delete unsure[c];
  settle(m, unsure, owed);
}

/** Writes back what a second look left, with nothing kept that says nothing. */
function settle(m: LensMark, unsure: NonNullable<LensMark["unsure"]>, owed: readonly number[]): void {
  if (Object.keys(unsure).length) m.unsure = unsure; else delete m.unsure;
  if (owed.length) m.owed = [...owed]; else delete m.owed;
}

/**
 * The windows a model closed are open again (it missed too many planted controls). Returns how many. A lens it had any part in is read again whole, and what
 * was ruled about the lens's places goes too: who ruled on which line is not kept, and a ruling may be this model's.
 */
export function distrust(files: SafetyFile[], model: string): number {
  let n = 0;
  for (const f of files) {
    for (const lens of Object.keys(f.lens) as LensId[]) {
      const m = f.lens[lens]!;
      if (!m.done.length || !(m.model === model || m.readers?.includes(model))) continue;
      n += m.done.length;
      f.lens[lens] = { need: m.need, done: [], depth: f.heat === 2 ? "close" : "once", tries: 0, ...(m.gap ? { gap: m.gap } : {}) };
      f.leads = f.leads.map((l) => (l.sure || lensOf(l.cls, f.kind) !== lens ? l : unruled(l)));
    }
  }
  return n;
}

const unruled = ({ ruling: _r, why: _w, ...l }: SafetyFile["leads"][number]): SafetyFile["leads"][number] => l;

/** Every open cell becomes a gap with this code. Returns how many files it touched. */
export function giveUp(files: SafetyFile[], code: Extract<GapCode, "not_reached" | "model_down" | "weak_answer">): number {
  let n = 0;
  for (const f of files) {
    const open = FILE_CLASSES.filter((c) => cellOf(f, c).state === "open");
    if (!open.length) continue;
    n += 1;
    // The rules never got to it: nothing of it was read by anyone.
    if (!f.swept) { f.unread = "missing"; continue; }
    for (const c of open) {
      const lens = lensOf(c, f.kind);
      if (!lens) continue;
      const m = f.lens[lens] ??= { need: windowsOf(f.size), done: [], depth: "once", tries: 0 };
      m.gap ??= code;
    }
  }
  return n;
}

/** Gaps that reading again can close. The others are about the file, not about this check's time, money or readers. */
const REOPENS: ReadonlySet<GapCode> = new Set<GapCode>(["not_reached", "model_down", "weak_answer", "unsure"]);

/** The longest text the reader of the repo holds (read.ts). A bigger file cannot be had, however often it is asked for. */
const HELD_BYTES_MAX = 10 * 1024 * 1024;
/** A row under a made-up name (newFile): its text cannot be asked for by that name. */
const SHORT_NAME = /…[0-9a-f]{12}$/;

/** The rules never ran over it because it could not be fetched, and it may be there the next time. Not a file that is gone from the branch: such a row has no blob any more. */
export const retriable = (f: Pick<SafetyFile, "unread" | "swept" | "blobSha" | "size" | "path">): boolean =>
  f.unread === "missing" && !f.swept && f.blobSha !== "" && f.size <= HELD_BYTES_MAX && !SHORT_NAME.test(f.path);

/**
 * For "Read the rest": gaps not_reached, model_down, weak_answer and unsure are open again, and a file that could not be fetched is to be fetched again (the rules come first
 * for that one). Returns how many files.
 */
export function reopen(files: SafetyFile[]): number {
  let n = 0;
  for (const f of files) {
    if (retriable(f)) { f.unread = null; n += 1; continue; }
    if (f.unread) continue;
    let touched = false;
    for (const lens of Object.keys(f.lens) as LensId[]) {
      const m = f.lens[lens]!;
      if (m.gap && REOPENS.has(m.gap)) { delete m.gap; m.tries = 0; touched = true; }
      const again = new Set((Object.keys(m.unsure ?? {}) as ClassId[]).filter((c) => m.unsure![c] === "gap" || !m.owed?.length));
      for (const l of f.leads) if (l.ruling === "unruled" && lensOf(l.cls, f.kind) === lens && !f.na[l.cls]) again.add(l.cls);
      if (!again.size) continue;
      f.leads = f.leads.map((l) => (l.ruling === "unruled" && again.has(l.cls) ? unruled(l) : l));
      touched = true;
      // Nothing of it was read whole yet: the first look is still to come, and asks about every class and lead that is open. A second look at no window would never end.
      if (!m.done.length) { settle(m, {}, []); continue; }
      const unsure = { ...m.unsure };
      for (const c of again) unsure[c] = "again";
      // Which window it was is not known any more: every one that was read is owed the look.
      settle(m, unsure, m.done);
    }
    if (touched) n += 1;
  }
  return n;
}

// -------------------------------------------------------------- the plan

/** Kinds whose own words a model reads. */
export const READ_KINDS: ReadonlySet<FileKind> = new Set<FileKind>(["source", "markup", "sql", "config", "ci", "infra", "manifest"]);
/** Kinds whose importing of a file makes that file a program. A test does not, and neither does what a tool or an installer put there. */
const WRITTEN: ReadonlySet<FileKind> = new Set<FileKind>(["source", "markup", "config", "manifest", "ci", "infra"]);

/** Words in a path that name the parts someone goes for first. */
const HOT_WORDS: ReadonlySet<string> = new Set([
  "auth", "authn", "authz", "authentication", "authorization", "authorize", "login", "logout", "signin", "signup", "signout", "register", "session", "sessions", "password", "passwords", "passwd", "oauth", "oidc", "sso", "saml",
  "jwt", "token", "tokens", "otp", "mfa", "totp", "passkey", "invite", "invites", "impersonate", "permission", "permissions", "acl", "rbac", "role", "roles", "policy", "policies", "guard", "guards", "middleware", "admin", "admins", "pay",
  "payment", "payments", "billing", "checkout", "invoice", "invoices", "refund", "refunds", "payout", "payouts", "wallet", "wallets", "money", "price", "pricing", "coupon", "coupons", "subscription", "subscriptions", "stripe", "razorpay",
  "paypal", "webhook", "webhooks", "crypto", "cipher", "encrypt", "encryption", "decrypt", "signature", "secret", "secrets", "upload", "uploads", "uploader",
]);
const pathWords = (path: string): string[] => path.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().replace(/sign-(in|up|out)/g, "sign$1").split(/[^a-z]+/);

/** A risky line in the program itself, whatever class it is of: not a key, and not words meant for a checker. */
const isSink = (l: SafetyFile["leads"][number]): boolean => !l.cls.startsWith("secret.") && l.cls !== "ai.planted" && l.cls !== "dep.loose";
const hasSink = (f: SafetyFile): boolean => f.leads.some(isSink);

/** The kinds as they stand once the whole tree was read: proof of an installer's folder, and who imports what, need more than one row. */
function settleKinds(files: SafetyFile[], shape: ReadonlyMap<string, { minified: boolean; header: boolean }>): void {
  const roots = vendorRoots(files.map((f) => f.path));
  const byPath = new Map(files.map((f) => [f.path, f]));
  const kindFor = (f: SafetyFile, importedByCode: boolean): FileKind => {
    if (f.kind !== "submodule" && roots.some((r) => f.path.startsWith(r))) return "vendored";
    const s = shape.get(f.path);
    // Planned before, in an advance that no longer has the shapes: what was proven stays proven.
    return settleKind(f, { minified: s?.minified ?? f.kind === "generated", header: s?.header ?? false, importedByCode });
  };
  const kinds = new Map(files.map((f) => [f.path, kindFor(f, false)]));
  // A test that the program imports is a program, and so is what it imports in turn.
  const queue = files.filter((f) => WRITTEN.has(kinds.get(f.path)!));
  const passed = new Set(queue.map((f) => f.path));
  while (queue.length) {
    for (const to of queue.pop()!.imports) {
      const g = byPath.get(to);
      if (!g || passed.has(to)) continue;
      const kind = kindFor(g, true);
      kinds.set(to, kind);
      passed.add(to);
      if (WRITTEN.has(kind)) queue.push(g);
    }
  }
  // The files that were programs from the start and are imported too: a settings file in code becomes one here.
  for (const f of files) {
    if (!WRITTEN.has(kinds.get(f.path)!)) continue;
    for (const to of f.imports) { const g = byPath.get(to); if (g && WRITTEN.has(kinds.get(to)!)) kinds.set(to, kindFor(g, true)); }
  }

  for (const f of files) {
    const was = f.kind;
    f.kind = kinds.get(f.path)!;
    if (f.unread === null || f.unread === UNREAD_KIND[was]) f.unread = unreadOf(f.kind, f.size);
  }
}

/** The files within two imports of a door, the door's own file left out. */
function nearDoors(files: readonly SafetyFile[], byPath: ReadonlyMap<string, SafetyFile>): Set<string> {
  const near = new Set<string>();
  for (const f of files) {
    if (!f.entries.length) continue;
    for (const one of f.imports) {
      near.add(one);
      for (const two of byPath.get(one)?.imports ?? []) near.add(two);
    }
  }
  return near;
}

/**
 * After the sweep: kinds put right, what does not apply, how close each file is read, and the windows each lens owes. Doors, imports and leads are on the rows.
 *
 * `focus`: the files the threat model's journeys name. A heat the row has already is kept, never lowered: the sweep sets 2 where it saw code that guards
 * something or words meant for a checker, and 1 where it saw a network library it has no patterns for. Run again on the same rows, it changes nothing
 * that was read. `was`: what did not apply before, when files came late (a class that applies after all is owed a look in the windows that were read without it).
 */
export function plan(files: SafetyFile[], facts: ProjectFacts, o: { focus: ReadonlySet<string>; shape: ReadonlyMap<string, { minified: boolean; header: boolean }>; was?: ReadonlyMap<string, SafetyFile["na"]> }): void {
  settleKinds(files, o.shape);
  const byPath = new Map(files.map((f) => [f.path, f]));
  const near = nearDoors(files, byPath);

  for (const f of files) {
    const before = o.was?.get(f.path) ?? {};
    f.na = {};
    for (const c of FILE_CLASSES) {
      const why = CLASSES[c].na(f.kind, facts, f.path);
      // What a rule saw in it is there, whatever the project is thought to have. In a kind no lens of the class reads it stays with its reason, and is a gap (cellOf).
      if (why && !(READ_KINDS.has(f.kind) && lensOf(c, f.kind) && f.leads.some((l) => l.cls === c && !l.sure))) f.na[c] = why;
    }
    const asked = (l: LensId): ClassId[] => FILE_CLASSES.filter((c) => lensOf(c, f.kind) === l && !f.na[c]);

    const readable = READ_KINDS.has(f.kind) && !f.unread;
    if (!readable) { f.heat = 0; f.lens = {}; continue; }
    const program = f.kind === "source" || f.kind === "markup" || f.kind === "sql";
    const hot = f.entries.length > 0 || o.focus.has(f.path) || (near.has(f.path) && hasSink(f)) || f.leads.some((l) => l.cls === "ai.planted")
      || (program && !testPlace(f.path) && pathWords(f.path).some((w) => HOT_WORDS.has(w)));
    if (hot) f.heat = 2;
    else if (f.leads.length && f.heat === 0) f.heat = 1;

    // Nothing is in an empty file, so nothing is owed to it.
    const need = f.blobSha === EMPTY_BLOB ? 0 : windowsOf(f.size);
    const lens: SafetyFile["lens"] = {};
    for (const l of lensesOf(f.kind)) {
      if (!asked(l).length) continue;
      const had = f.lens[l];
      lens[l] = had && had.need === need
        ? { ...had, ...(had.done.length ? {} : { depth: f.heat === 2 ? "close" : "once" }) }
        : { need, done: [], depth: f.heat === 2 ? "close" : "once", tries: 0 };
      const late = lens[l]!.done.length ? asked(l).filter((c) => before[c]) : [];
      if (late.length) settle(lens[l]!, { ...lens[l]!.unsure, ...Object.fromEntries(late.map((c) => [c, "again" as const])) }, lens[l]!.done);
    }
    f.lens = lens;
  }
}

/** Folders of things shown or tried, not run. */
const ASIDE_DIR = /(?:^|\/)(?:examples?|samples?|demos?|fixtures?|__fixtures__|testdata|__mocks__|mocks?|playground)\//i;

/**
 * Test, example and fixture files: a finding there is one step lower (classes.ts severityOf `aside`), except a secret, and never one that holds a door or that the program imports.
 * One that was read as a program for a risky line in it is still a test when it lies where only tests do; `app/Services/SpeedTest.php` does not.
 */
export function asideOf(files: readonly SafetyFile[]): ReadonlySet<string> {
  const byName = (f: SafetyFile): boolean => f.kind === "test" || testPlace(f.path) || ASIDE_DIR.test(f.path);
  const out = new Set(files.filter((f) => byName(f) && !f.entries.length).map((f) => f.path));
  for (const f of files) if (!byName(f)) for (const to of f.imports) out.delete(to);
  return out;
}

// --------------------------------------------------- paths across files

const PATH_FILES_MAX = 4;
const PATHS_MAX = 500;
const GUARD_ORDER: Record<EntryPoint["guarded"], number> = { no: 0, unknown: 1, yes: 2 };

/** Imports followed in one search. A project of ordinary shape needs a hundredth of it. */
const PATH_STEPS_MAX = 1_000_000;

export interface SafetyPath { door: string; sink: string; via: string[]; guarded: EntryPoint["guarded"] }

/**
 * Paths from a door to a risky line in another file, over `imports`, at most 4 files long and 500 in all. `door` and `sink` are the two files, `via` those between, in order, and
 * `guarded` the least guarded door of the first. The shortest path for each pair. Doors with no guard come first, and among doors that are alike each gives one path in
 * turn, so that one busy file does not use up the count.
 *
 * Only files that a model can be shown are on them. `unread` brings in those that it cannot (too big, a key that could not be covered), to count what is out of sight.
 * `cut`: there may be more than these.
 */
export function pathsIn(files: readonly SafetyFile[], o: { unread?: boolean } = {}): { paths: SafetyPath[]; cut: boolean } {
  const usable = (f: SafetyFile): boolean => (o.unread || !f.unread) && f.kind !== "test" && READ_KINDS.has(f.kind);
  const byPath = new Map(files.filter(usable).map((f) => [f.path, f]));
  let steps = 0;
  let cut = false;

  // How far each file is from the nearest risky line, from the lines back. A door from which none can be reached is never set out from.
  const users = new Map<string, string[]>();
  const next = new Map<string, string[]>();
  for (const f of byPath.values()) {
    const to = [...new Set(f.imports)].filter((x) => x !== f.path && byPath.has(x)).sort();
    next.set(f.path, to);
    for (const x of to) { const l = users.get(x); if (l) l.push(f.path); else users.set(x, [f.path]); }
  }
  const far = new Map<string, number>();
  let edge = [...byPath.values()].filter(hasSink).map((f) => f.path);
  for (const p of edge) far.set(p, 0);
  for (let d = 1; d < PATH_FILES_MAX && edge.length; d += 1) {
    edge = [...new Set(edge.flatMap((p) => users.get(p) ?? []))].filter((p) => !far.has(p));
    for (const p of edge) far.set(p, d);
  }

  /** The paths of one door, the shortest first, each worked out when it is asked for. */
  function* from(door: string, guarded: EntryPoint["guarded"]): Generator<SafetyPath, void, void> {
    const seen = new Set([door]);
    let at: Array<{ path: string; via: string[] }> = [{ path: door, via: [] }];
    for (let len = 2; len <= PATH_FILES_MAX && at.length; len += 1) {
      const then: typeof at = [];
      for (const { path, via } of at) {
        for (const to of next.get(path)!) {
          if ((steps += 1) > PATH_STEPS_MAX) { cut = true; return; }
          if (seen.has(to)) continue;
          seen.add(to);
          // From here no risky line is near enough any more.
          if (len + (far.get(to) ?? PATH_FILES_MAX) > PATH_FILES_MAX) continue;
          if (far.get(to) === 0) yield { door, sink: to, via, guarded };
          then.push({ path: to, via: [...via, to] });
        }
      }
      at = then;
    }
  }

  const doors = [...byPath.values()].filter((f) => f.entries.length > 0)
    .map((f) => ({ path: f.path, guarded: f.entries.reduce<EntryPoint["guarded"]>((w, e) => (GUARD_ORDER[e.guarded] < GUARD_ORDER[w] ? e.guarded : w), "yes") }))
    .sort((a, b) => GUARD_ORDER[a.guarded] - GUARD_ORDER[b.guarded] || (a.path < b.path ? -1 : 1));
  const paths: SafetyPath[] = [];
  for (const g of ["no", "unknown", "yes"] as const) {
    let turns = doors.filter((d) => d.guarded === g && next.get(d.path)!.length > 0).map((d) => from(d.path, g));
    while (turns.length) {
      turns = turns.filter((t) => {
        if (paths.length >= PATHS_MAX) return false;
        const x = t.next();
        if (x.done) return false;
        paths.push(x.value);
        return true;
      });
      if (paths.length >= PATHS_MAX) return { paths, cut: true };
    }
  }
  return { paths, cut };
}
/** The paths a reader can be shown. */
export const pathsOf = (files: readonly SafetyFile[]): SafetyPath[] => pathsIn(files).paths;

// ------------------------------------------------- what the person is told

/** Why a file that a model should have read was not read whole, though it could be opened. */
const NOT_READ: ReadonlySet<GapCode> = new Set<GapCode>(["weak_answer", "held_lines", "prompt_withheld", "leads_cap"]);

/** Where a file stands: read by a model, by the rules only (all that applies to it), not readable, or not come to. Every file is in one of the four. */
function standing(f: SafetyFile): "read" | "rulesOnly" | "unread" | "notReached" {
  const cells = FILE_CLASSES.map((c) => cellOf(f, c));
  if (f.unread && cells.some((c) => c.state === "gap")) return "unread";
  if (cells.some((c) => c.state === "gap" && NOT_READ.has(c.why as GapCode))) return "unread";
  if (cells.some((c) => c.state === "open" || (c.state === "gap" && c.why !== "unsure"))) return "notReached";
  return !f.unread && Object.values(f.lens).some((m) => m && m.need > 0) ? "read" : "rulesOnly";
}

export function countsOf(_run: SafetyRun, files: readonly SafetyFile[], findings: readonly SafetyFinding[]): Counts {
  const out: Counts = {
    files: files.length, read: 0, rulesOnly: 0, unread: 0, notReached: 0,
    cells: { looked: 0, na: 0, gap: 0, open: 0 }, findings: { now: 0, soon: 0, worth: 0, know: 0 },
  };
  for (const f of files) {
    out[standing(f)] += 1;
    for (const c of FILE_CLASSES) out.cells[cellOf(f, c).state] += 1;
  }
  // What was set aside, by a second reader or by the person, is not one of the things to look at.
  for (const x of findings) if (x.status !== "refuted" && x.status !== "dismissed") out.findings[x.severity] += 1;
  return out;
}

/** Gap codes that come from the rows here. The rest are put on the run by the stage that hit them, and are kept as they are. */
const FROM_ROWS: ReadonlySet<GapCode> = new Set<GapCode>([
  "secret_file", "secret_unmasked", "too_big", "vendored", "generated", "binary", "submodule", "lfs", "link", "missing", "lockfile",
  "not_reached", "model_down", "weak_answer", "held_lines", "prompt_withheld", "unsure",
]);
const ALWAYS: readonly Gap[] = [
  { code: "always_live", what: "your live site and what it is running", n: 1 },
  { code: "always_settings", what: "settings at your host, your cloud and GitHub", n: 1 },
  { code: "always_branches", what: "other branches", n: 1 },
];
/** Only counted: nobody needs four thousand names of pictures, or of files that were simply not come to. */
const COUNTED: ReadonlySet<GapCode> = new Set<GapCode>(["vendored", "generated", "binary", "link", "not_reached", "model_down"]);

/** More than there are gap codes: the room kept for one count of each. */
const CODES_MAX = 40;

/**
 * All that was not looked at: each program file that could not be read, by its name (`what` is the path); what the stages put on the run (the list cut short, history, packages);
 * the classes a reader was unsure of ("path: class"); and the rest as a count with no name. The three things no reading of the code can see always come last. At most
 * GAPS_MAX: names past that are folded into a count of their code, so the numbers still add up.
 */
export function gapsOf(run: SafetyRun, files: readonly SafetyFile[]): Gap[] {
  const always = new Set(ALWAYS.map((g) => g.code));
  const stages = run.gaps.filter((g) => !FROM_ROWS.has(g.code) && !always.has(g.code) && g.code !== "chain_skipped");
  const chain = run.whole["chain.cross"];
  if (chain && (chain.of ?? 0) > (chain.n ?? 0)) stages.push({ code: "chain_skipped", what: "", n: chain.of! - (chain.n ?? 0) });

  const unread: Gap[] = [];
  const unsure: Gap[] = [];
  const counts = new Map<GapCode, number>();
  const count = (code: GapCode, n: number): void => { counts.set(code, (counts.get(code) ?? 0) + n); };
  for (const f of files) {
    const why = new Map<GapCode, ClassId[]>();
    for (const c of FILE_CLASSES) {
      const cell = cellOf(f, c);
      if (cell.state === "gap") { const code = cell.why as GapCode; why.set(code, [...(why.get(code) ?? []), c]); }
    }
    for (const [code, classes] of why) {
      if (code === "unsure") for (const c of classes) unsure.push({ code, what: `${f.path}: ${CLASSES[c].name}`, n: 1 });
      else if (COUNTED.has(code) || (!READ_KINDS.has(f.kind) && f.kind !== "submodule")) count(code, 1);
      else unread.push({ code, what: f.path, n: 1 });
    }
  }

  const named = [...unread, ...stages, ...unsure];
  const room = GAPS_MAX - ALWAYS.length - CODES_MAX;
  for (const g of named.slice(room)) count(g.code, g.n);
  return [...named.slice(0, room), ...[...counts].map(([code, n]) => ({ code, what: "", n })), ...ALWAYS.map((g) => ({ ...g }))];
}
