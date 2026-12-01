/**
 * THE WATCH CHECK LEARNS FROM THE APP: THE ENGAGEMENT MODEL RETRAINED, BY ITSELF, FROM HOW CHECKED VIDEOS ACTUALLY DID.
 *
 *   1. ASK      a done check two days old or more, not yet answered, asks its creator on its page: how many views, and how much of it
 *               people watched on average (both are in Instagram's and YouTube's insights). "Not posted" skips it. (outcome on the row)
 *   2. KEEP     every check keeps the numbers the media worker read from its video (features: no picture, no sound, no words of it)
 *   3. LEARN    once a day: when at least MIN_CHECKS checks have an answer, and NEW_BEFORE_RETRAIN more than the last model learned from,
 *               the worker fits a new model on them (POST /v1/train, a ridge regression, scored on checks it was not fitted on)
 *   4. SWITCH   the new model is used only if it ranks videos well enough (BAR) and at least as well as the one in use. Otherwise it is
 *               kept, unused, for the record
 *   5. USE      each new check's score comes from the model in use; with none yet, from the model the worker ships (and only while
 *               WATCH_ENGAGEMENT is on)
 *
 * WHAT IS LEARNED FROM. Only checks whose creators answered, and only of people who have not turned AI off (a model is trained on it).
 * What it learns is the average share watched (0-1): the closest a creator can read off their insights to "did people keep watching".
 *
 * Pure parts (halfFloats, applyHead, decide) are tests; the rest is the store and the worker, as ports.
 */
import { randomUUID } from "node:crypto";
import type { Table } from "../../botsBots/rows.js";
import type { TrainedHead } from "../../media/worker.js";
import type { WatchRow } from "./check.js";

export const MIN_CHECKS = 200;
export const NEW_BEFORE_RETRAIN = 50;
export const BAR = 0.3;
export const LEARN_MAX = 20000;
export const ASK_AFTER_MS = 2 * 24 * 3_600_000;
export const LEARN_EVERY_MS = 24 * 3_600_000;

export interface Outcome { views?: number; watched?: number; skipped?: boolean; ms: number }

export interface HeadRow {
  [k: string]: unknown;
  id: string;
  head: TrainedHead;
  n: number;
  score: number;
  active: boolean;
  created_ms: number;
}

/** IEEE 754 half-precision numbers, little-endian, as the worker writes them (numpy float16). */
export function halfFloats(b64: string): Float32Array {
  const buf = Buffer.from(b64, "base64");
  const out = new Float32Array(buf.length >> 1);
  for (let i = 0; i < out.length; i++) {
    const h = buf.readUInt16LE(i * 2);
    const sign = h & 0x8000 ? -1 : 1;
    const exp = (h >> 10) & 0x1f;
    const frac = h & 0x3ff;
    out[i] = exp === 0 ? sign * 2 ** -14 * (frac / 1024) : exp === 31 ? (frac ? NaN : sign * Infinity) : sign * 2 ** (exp - 15) * (1 + frac / 1024);
  }
  return out;
}

/** A model on one video's features: its prediction, and where that falls among the predictions it was trained with (0-100). */
export function applyHead(h: TrainedHead, features: string): { value: number; percentile: number } | null {
  const x = halfFloats(features);
  if (x.length !== h.coef.length || x.some((v) => !Number.isFinite(v))) return null;
  let v = h.intercept;
  for (let i = 0; i < x.length; i++) v += ((x[i]! - h.mean[i]!) / h.scale[i]!) * h.coef[i]!;
  const q = h.quantiles;
  let p: number;
  if (v <= q[0]!) p = 0;
  else if (v >= q[q.length - 1]!) p = 100;
  else {
    let i = 0;
    while (q[i + 1]! < v) i++;
    const span = q[i + 1]! - q[i]!;
    p = i + (span > 0 ? (v - q[i]!) / span : 0);
  }
  return { value: v, percentile: Math.round((p * 100) / (q.length - 1)) };
}

/** Whether to train now, and whether a trained model takes over. Pure. */
export function decide(o: { answered: number; lastN: number; current: number | null; trained?: number }): { train: boolean; use?: boolean } {
  const train = o.answered >= MIN_CHECKS && o.answered >= o.lastN + NEW_BEFORE_RETRAIN;
  if (o.trained === undefined) return { train };
  return { train, use: o.trained >= BAR && (o.current === null || o.trained >= o.current) };
}

/** A creator's answer, held to sense: views a whole number, watched a percentage. Null when there is nothing usable. */
export function readOutcome(b: { views?: unknown; watched?: unknown; skip?: unknown }, now: number): Outcome | null {
  if (b.skip === true) return { skipped: true, ms: now };
  const num = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(/[,%\s]/g, "")) : NaN);
  const views = num(b.views);
  const watched = num(b.watched);
  if (!Number.isFinite(watched) || watched < 0 || watched > 100) return null;
  return { watched: Math.round(watched * 10) / 10, ...(Number.isFinite(views) && views >= 0 && views < 1e11 ? { views: Math.round(views) } : {}), ms: now };
}

/** One answered check, as the learner reads it. */
export interface Answered { owner_id: string; features: string; watched: number }

/** Answered checks with features, newest first, from the rows themselves: what a store with no query of its own uses (tests, memory). */
export async function answeredFrom(checks: Table<WatchRow>, limit: number): Promise<Answered[]> {
  return (await checks.select({ state: "done" }, { order: "created_ms", desc: true }))
    .flatMap((r) => (typeof r.features === "string" && r.features && typeof (r.outcome as Outcome | null)?.watched === "number"
      ? [{ owner_id: r.owner_id, features: r.features, watched: (r.outcome as Outcome).watched! }] : []))
    .slice(0, limit);
}

export interface LearnDeps {
  /** Answered checks with features, newest first, at most `limit` (only the three columns: the rows are big). */
  answered(limit: number): Promise<Answered[]>;
  heads: Table<HeadRow>;
  train: ((features: string[], y: number[]) => Promise<TrainedHead>) | null;
  allowed(ownerId: string): Promise<boolean>;
  now?: () => number;
  log?: (m: string) => void;
}

export class WatchLearner {
  private active: HeadRow | null = null;
  private loaded = false;
  private readonly now: () => number;

  constructor(private readonly d: LearnDeps) {
    this.now = d.now ?? Date.now;
  }

  /** The model in use, if the app has trained one that earned it. */
  async current(): Promise<HeadRow | null> {
    if (!this.loaded) {
      this.active = (await this.d.heads.select({ active: true }, { order: "created_ms", desc: true, limit: 1 }).catch(() => []))[0] ?? null;
      this.loaded = true;
    }
    return this.active;
  }

  /** A new check's score from the app's own model, or null when there is none (the caller falls back to the shipped one). */
  async score(features: string | null): Promise<{ percentile: number; model: string } | null> {
    const h = features ? await this.current() : null;
    if (!h || !features) return null;
    const r = applyHead(h.head, features);
    return r ? { percentile: r.percentile, model: `app-${h.n}` } : null;
  }

  /** Once a day: train when there is enough new to learn from, and switch when the new model is better. Returns what happened. */
  async tick(): Promise<"waiting" | "trained" | "switched" | "off"> {
    if (!this.d.train) return "off";
    const rows = await this.d.answered(LEARN_MAX * 2);
    const ok = new Map<string, boolean>();
    const use: Answered[] = [];
    for (const r of rows) {
      if (!ok.has(r.owner_id)) ok.set(r.owner_id, await this.d.allowed(r.owner_id).catch(() => false));
      if (ok.get(r.owner_id)) use.push(r);
      if (use.length >= LEARN_MAX) break;
    }
    const last = (await this.d.heads.select({}, { order: "created_ms", desc: true, limit: 1 }).catch(() => []))[0];
    const cur = await this.current();
    if (!decide({ answered: use.length, lastN: last?.n ?? 0, current: cur?.score ?? null }).train) return "waiting";
    const head = await this.d.train(use.map((r) => r.features), use.map((r) => r.watched / 100));
    const { use: take } = decide({ answered: use.length, lastN: last?.n ?? 0, current: cur?.score ?? null, trained: head.cv_srocc });
    const row: HeadRow = { id: randomUUID(), head, n: use.length, score: head.cv_srocc, active: !!take, created_ms: this.now() };
    if (take) await this.d.heads.update({ active: true }, { active: false });
    await this.d.heads.insert(row);
    if (take) this.active = row;
    this.d.log?.(`watch: trained on ${use.length} checks, scored ${head.cv_srocc}${take ? ", now in use" : ", kept unused"}`);
    return take ? "switched" : "trained";
  }
}
