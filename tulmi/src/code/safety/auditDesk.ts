/**
 * WHAT EVERY STAGE OF THE AUDIT STANDS ON (audit.ts, docs/code-safety.md): the run and its rows, how they are written, the money, the clock and the claim.
 *
 * A stage holds nothing that is not in the tables: what it learnt is written before the mark that says it was learnt, so whoever takes the job up after a
 * crash finds either both or neither, and does the last bit again. That is why findings are written first, then the rows they came from, then the run.
 *
 * EVERY WRITE ASKS TWICE WHETHER IT MAY: the claim on the job is renewed before it (another server may have the job by now), and the run takes a patch only
 * while it is being checked, at the version this job was given. A run that was stopped, or handed to another job, takes nothing more from this one.
 *
 * THE CLAIM IS KEPT WHILE A MODEL THINKS. On a Worker nobody else renews it, and an answer can take longer than the claim lasts.
 */
import { EndJob, LostClaim, type Run } from "../agent/run.js";
import type { ModelCtx } from "../work/model.js";
import { RESERVE } from "./ask.js";
import { holdBack } from "./estimate.js";
import { countsOf } from "./ledger.js";
import { cachedTexts, readerFor, type RepoReader, type Texts } from "./read.js";
import { safetyStore, type RunPatch, type SafetyStore } from "./store.js";
import { GAPS_MAX, type EntryPoint, type Gap, type GapCode, type SafetyFile, type SafetyRun } from "./types.js";

/** One call of the audit does this much and then lets go: an advance of a Workflow has 15 minutes, and the last wave may take three of them. */
export const ADVANCE_MS = 6 * 60_000;
const BEAT_MS = 45_000;

interface Calls { read: number; chain: number; judge: number }

export const REPLACED = "This check was replaced or stopped.";

export class Desk {
  run: SafetyRun;
  readonly store: SafetyStore;
  private readonly began: number;
  private readonly rows = new Map<string, SafetyFile>();
  private loaded: SafetyFile[] | null = null;
  private stop = new AbortController();
  private lost: unknown = null;
  private readonly beat: ReturnType<typeof setInterval>;

  constructor(readonly r: Run, run: SafetyRun) {
    this.run = run;
    this.store = r.deps.safety ?? safetyStore();
    this.began = r.now();
    this.beat = setInterval(() => { r.renew().catch((err) => { this.lost ??= err; this.stop.abort(); }); }, BEAT_MS);
    (this.beat as { unref?: () => void }).unref?.();
  }

  close(): void { clearInterval(this.beat); }

  // ------------------------------------------------------------ the clock

  spentMs(): number { return this.r.now() - this.began; }
  over(ms = ADVANCE_MS): boolean { return this.spentMs() >= ms; }
  /** Throws when the job is not ours to go on with: the person stopped it, or another server has it. */
  check(): void {
    if (this.lost) throw this.lost;
    if (this.r.signal.aborted) throw new LostClaim();
  }

  // ----------------------------------------------------------- the tables

  /** The run, changed; or the end of this job when the run is not its own any more. */
  async patch(p: RunPatch): Promise<void> {
    this.check();
    await this.r.renew();
    const now = await this.store.patchRun(this.run.id, p, { if: ["auditing"], version: this.run.version });
    if (!now) throw new EndJob("failed", REPLACED);
    this.run = now;
  }

  /** The count of calls, with these. It is written with what the calls brought. */
  calls(more: Partial<Calls> = {}): Calls {
    const c = this.run.cursor.calls ?? { read: 0, chain: 0, judge: 0 };
    return { read: c.read + (more.read ?? 0), chain: c.chain + (more.chain ?? 0), judge: c.judge + (more.judge ?? 0) };
  }

  cursor(p: Partial<SafetyRun["cursor"]>): RunPatch { return { cursor: { ...this.run.cursor, ...p } }; }

  /** The rows, read once an advance and changed in place from then on. */
  async files(): Promise<SafetyFile[]> {
    if (!this.loaded) {
      this.loaded = await this.store.files(this.run.id);
      for (const f of this.loaded) this.rows.set(f.path, f);
    }
    return this.loaded;
  }
  /** By path; empty before `files`. */
  get byPath(): ReadonlyMap<string, SafetyFile> { return this.rows; }

  async save(files: Iterable<SafetyFile>): Promise<void> {
    const list = [...files];
    if (!list.length) return;
    // A window closed after its neighbour was given up may have been the last one open: the lens is over then, with the reason of the one given up.
    for (const f of list) for (const m of Object.values(f.lens)) if (m?.skip && !m.gap) settleSkips(m);
    this.check();
    await this.r.renew();
    await this.store.putFiles(this.run.id, list);
  }

  // --------------------------------------------------------- the project

  reader(): RepoReader { return readerFor(this.r, this.run.sha); }

  texts(paths: Iterable<string>): Promise<Texts> {
    const wanted = [...new Set(paths)].flatMap((p) => { const f = this.rows.get(p); return f ? [{ path: f.path, blobSha: f.blobSha, size: f.size }] : []; });
    return cachedTexts(this.reader(), wanted);
  }

  /** Every door the rules saw. */
  entries(): EntryPoint[] { return (this.loaded ?? []).flatMap((f) => f.entries.map((e) => ({ ...e, path: f.path }))); }

  // ----------------------------------------------------------- the money

  /** What may still be spent on reading (`pool`), with what judging needs kept back, and all that is left. */
  async money(): Promise<{ pool: number; left: number }> {
    const m = await this.r.money();
    // One judge has to be affordable at its dearest, or what was kept back could not be used at all.
    const kept = Math.max(holdBack(m.budget), RESERVE("refute") + 100);
    return { pool: Math.max(0, m.remaining - kept), left: m.remaining };
  }

  /** How calls are made: they end when the claim is lost, not only when the person stops the job. */
  model(): ModelCtx {
    const m = this.r.model();
    return { ...m, signal: AbortSignal.any([this.r.signal, this.stop.signal]) };
  }

  /** Work side by side, and the claim looked at when all of it is back. */
  async wave<T, U>(items: readonly T[], one: (item: T) => Promise<U>): Promise<U[]> {
    this.check();
    await this.r.renew();
    const out = await Promise.all(items.map(one));
    this.check();
    return out;
  }

  // ------------------------------------------------------------ words out

  /** Numbers only: what was found is in the tables, and nowhere else. */
  async say(text: string): Promise<void> {
    this.r.progress({ t: "said", text, at: this.r.now() });
    await this.r.log.note(text);
  }
  async sayRead(): Promise<void> {
    const c = countsOf(this.run, await this.files(), []);
    await this.say(`Read ${c.read} of ${c.files} files`);
  }
}

// -------------------------------------------------------------------- gaps

/** More than this many named gaps of the stages and the rest are a number: the files' own have to fit beside them. */
const STAGE_GAPS_MAX = Math.floor(GAPS_MAX / 2);

/** Gaps a stage hit, added to those the run has. The same one twice is one; `n` of a count is the larger, since a stage that is run again counts again. */
export function withGaps(have: readonly Gap[], more: readonly Gap[]): Gap[] {
  const out = have.map((g) => ({ ...g }));
  for (const g of more) {
    const same = out.find((x) => x.code === g.code && x.what === g.what);
    if (same) { same.n = Math.max(same.n, g.n); continue; }
    if (out.length < STAGE_GAPS_MAX || !g.what) { out.push({ ...g }); continue; }
    const count = out.find((x) => x.code === g.code && !x.what);
    if (count) count.n += g.n; else out.push({ code: g.code, what: "", n: g.n });
  }
  return out;
}

// ------------------------------------------------------- windows given up

declare module "./types.js" {
  interface SafetyCursor {
    /** Calls of this job: those that read files, those across files, and those that judge. Each has a most (auditHunt.ts, auditChain.ts, auditJudge.ts), whatever they cost and whatever comes back. */
    calls?: Calls;
  }
  interface LensMark {
    /** How often each window was put to a reader in this job. Past ASKS_MAX nobody is asked about it again. */
    asks?: Record<number, number>;
    /** Windows nobody will be asked about again in this check, each with why. When no other is left, the lens has its `gap`. */
    skip?: Record<number, GapCode>;
  }
}

/** Reasons that reading again can take away ("Read the rest"). They speak for the lens when there are several, so that it is opened again. */
const AGAIN: ReadonlySet<GapCode> = new Set<GapCode>(["not_reached", "model_down", "weak_answer"]);

function settleSkips(m: NonNullable<SafetyFile["lens"][keyof SafetyFile["lens"]]>): void {
  const codes = Object.entries(m.skip ?? {}).filter(([w]) => !m.done.includes(Number(w))).map(([, c]) => c);
  if (codes.length && m.done.length + codes.length >= m.need) m.gap = codes.find((c) => AGAIN.has(c)) ?? codes[0]!;
}

/** This window is not asked about again, and why is kept. One that is owed only a second look stays what it is: unsure. */
export function skip(f: SafetyFile, lens: keyof SafetyFile["lens"], window: number, code: GapCode): void {
  const m = f.lens[lens];
  if (!m || window < 0 || window >= m.need || m.done.includes(window)) return;
  m.skip = { ...m.skip, [window]: m.skip?.[window] ?? code };
  m.tries += 1;
  settleSkips(m);
}

/** The rows as the planner is to see them: what was given up looks read, so nobody is asked. Rows with nothing given up are the same objects. */
export function planned(files: readonly SafetyFile[]): SafetyFile[] {
  return files.map((f) => {
    if (!Object.values(f.lens).some((m) => m?.skip)) return f;
    const lens: SafetyFile["lens"] = {};
    for (const [k, m] of Object.entries(f.lens) as Array<[keyof SafetyFile["lens"], NonNullable<SafetyFile["lens"][keyof SafetyFile["lens"]]>]>) {
      const owed = m.owed ?? (m.unsure ? m.done : undefined);
      lens[k] = m.skip ? { ...m, done: [...new Set([...m.done, ...Object.keys(m.skip).map(Number)])].sort((a, b) => a - b), ...(owed ? { owed } : {}) } : m;
    }
    return { ...f, lens };
  });
}

/** Before a check goes on: what was given up for want of time, money or a good answer may be asked again. The rest of the reasons are the file's own. */
export function dropSkips(files: readonly SafetyFile[]): void {
  for (const f of files) {
    for (const m of Object.values(f.lens)) {
      if (!m) continue;
      delete m.asks;
      if (!m.skip) continue;
      const kept = Object.fromEntries(Object.entries(m.skip).filter(([, c]) => !AGAIN.has(c)));
      if (Object.keys(kept).length) m.skip = kept; else delete m.skip;
      if (m.gap && AGAIN.has(m.gap)) { delete m.gap; m.tries = 0; }
      settleSkips(m);
    }
  }
}

/** After a model's windows were opened again: a lens that was closed off by what was given up beside them is open too. */
export function afterDistrust(files: readonly SafetyFile[], before: ReadonlyMap<string, SafetyFile["lens"]>): void {
  for (const f of files) {
    for (const [k, was] of Object.entries(before.get(f.path) ?? {}) as Array<[keyof SafetyFile["lens"], SafetyFile["lens"][keyof SafetyFile["lens"]]]>) {
      const m = f.lens[k];
      if (!m || m === was || !was?.skip) continue;
      m.skip = was.skip;
      delete m.gap;
      settleSkips(m);
    }
  }
}
