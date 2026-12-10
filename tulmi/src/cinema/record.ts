/**
 * THE RECORD: the router learns from its own dailies. Every still, take and picture is already looked at by the eye (qc.ts, pictures.ts
 * `look`), model by model; this keeps what the eye said and lets it nudge the router - bounded, slow, and never able to overturn the craft
 * scores (models.ts CRAFT, imageModels.ts IMAGE_CRAFT) by itself.
 *
 *   TALLY   per model and kind of work: how many were checked, how many passed, the sum of their means, which of the model's own faults the
 *           eye named (OWN_FAULTS: the ones a retake on another model mends), and how often the maker refused outright.
 *   FORM    a multiplier on a model's fit, from how its pass rate stands against the pass rate of everyone doing that kind of work. Held
 *           close to 1, and exactly 1 until the model has been checked a handful of times.
 *   PROVEN  an understudy (Craft.under) that has been checked enough, and passes about as often as its lead, has earned the part: the router
 *           then stops marking it down and stops making it wait behind its lead.
 *
 * It holds no person: a model's id, a kind of work and counts, nothing else. Pure: nothing here reads a store, the clock or the environment.
 */

export type Work = "still" | "take" | "picture";

/** The faults that are the model's own doing (qc.ts: retaken on another model), counted one by one. */
export const OWN_FAULTS = ["identity", "anatomy", "morph", "physics", "artifact"] as const;
export type OwnFault = (typeof OWN_FAULTS)[number];

export interface Tally {
  model: string;
  work: Work;
  checks: number;
  passes: number;
  scoreSum: number;
  faults: Record<OwnFault, number>;
  refused: number;
}

/** One thing the eye looked at. `mean` is the verdict's mean (0 to 10); `faults` the kinds of issue it named. */
export interface Seen { model: string; work: Work; pass: boolean; mean: number; faults: readonly string[] }

/** What the router is given from the record: a multiplier per model, and the understudies that have earned the part. */
export interface Book { form?: Readonly<Record<string, number>>; proven?: readonly string[] }

/** As if this many more checks had gone the average way: a few lucky or unlucky ones move a rate very little. */
export const PRIOR = 20;
/** Checks before a model's form counts at all. */
export const MIN_CHECKS = 5;
/** Checks before an understudy can have earned the part. */
export const EARN = 30;
/** What the pass rate of a kind of work is taken to be before any of it has been checked. */
export const BASE_DEFAULT = 0.7;
/** How far an understudy's rate may sit below its lead's and still have earned the part. */
export const EARN_SLACK = 0.03;

export const emptyTally = (model: string, work: Work): Tally => ({ model, work, checks: 0, passes: 0, scoreSum: 0, faults: { identity: 0, anatomy: 0, morph: 0, physics: 0, artifact: 0 }, refused: 0 });

/** The pass rate, pulled towards `base` as if PRIOR more checks had gone the average way. */
export const rate = (t: Pick<Tally, "checks" | "passes"> | null | undefined, base: number): number => ((t?.passes ?? 0) + PRIOR * base) / ((t?.checks ?? 0) + PRIOR);

/** The pooled pass rate of one kind of work across every model; BASE_DEFAULT when none of it has been checked. */
export function baseOf(tallies: readonly Tally[], work: Work): number {
  let checks = 0;
  let passes = 0;
  for (const t of tallies) if (t.work === work) { checks += t.checks; passes += t.passes; }
  return checks ? passes / checks : BASE_DEFAULT;
}

/**
 * A MULTIPLIER ON A MODEL'S FIT: 1 + (rate - base) * 0.5, held between 0.9 and 1.1, and exactly 1 for a model checked fewer than MIN_CHECKS
 * times. It is bounded because fits run from about 8 to 20 (route.ts, imageModels.ts): a tenth either way is one or two points, enough to
 * settle a close call between two models the craft scores cannot tell apart, never enough to overturn a clear one. The record is a nudge to
 * our judgment, not a replacement for it.
 */
export function formOf(tallies: readonly Tally[], work: Work): Record<string, number> {
  const base = baseOf(tallies, work);
  const out: Record<string, number> = {};
  for (const t of tallies) {
    if (t.work !== work) continue;
    out[t.model] = t.checks < MIN_CHECKS ? 1 : Math.round(Math.min(1.1, Math.max(0.9, 1 + (rate(t, base) - base) * 0.5)) * 10000) / 10000;
  }
  return out;
}

/**
 * The understudies that have earned the part. `under` maps an understudy's id to its lead's: it has earned it with EARN checks and a rate
 * within EARN_SLACK of its lead's (the pooled rate when the lead has none to compare).
 */
export function provenOf(tallies: readonly Tally[], work: Work, under: Readonly<Record<string, string>>): string[] {
  const base = baseOf(tallies, work);
  const of = (id: string) => tallies.find((t) => t.work === work && t.model === id);
  const out: string[] = [];
  for (const [id, lead] of Object.entries(under)) {
    const t = of(id);
    if (!t || t.checks < EARN) continue;
    const l = of(lead);
    const against = l && l.checks > 0 ? rate(l, base) : base;
    if (rate(t, base) >= against - EARN_SLACK) out.push(id);
  }
  return out;
}

/** The two the router takes, for one kind of work. */
export const bookOf = (tallies: readonly Tally[], work: Work, under: Readonly<Record<string, string>>): Required<Book> => ({ form: formOf(tallies, work), proven: provenOf(tallies, work, under) });

/** One check added to a tally (the memory store; the database does the same in one statement, cinema_model_seen). */
export function addSeen(t: Tally, s: Seen): void {
  t.checks += 1;
  if (s.pass) t.passes += 1;
  t.scoreSum += Number.isFinite(s.mean) ? s.mean : 0;
  for (const f of OWN_FAULTS) if (s.faults.includes(f)) t.faults[f] += 1;
}

/** One model's line in the admin's view of the record. */
export interface RecordLine {
  model: string;
  work: Work;
  checks: number;
  passes: number;
  /** The pass rate as the router reads it (pulled towards the pooled rate, `rate`). */
  rate: number;
  /** The multiplier the router applies to its fit (`formOf`). */
  form: number;
  /** The mean of the eye's means, 0 to 10, or null with no checks. */
  mean: number | null;
  faults: Record<OwnFault, number>;
  refused: number;
  /** The model it stands behind, if it is an understudy. */
  under: string | null;
  proven: boolean;
}

/** The record as the admin reads it: the pooled pass rate of each kind of work, and a line per model, by work and then checks, most first. */
export function recordView(tallies: readonly Tally[], unders: Readonly<Record<Work, Readonly<Record<string, string>>>>, at: number): { at: number; base: Record<Work, number>; models: RecordLine[] } {
  const works: Work[] = ["still", "take", "picture"];
  const base = { still: baseOf(tallies, "still"), take: baseOf(tallies, "take"), picture: baseOf(tallies, "picture") };
  const models: RecordLine[] = [];
  for (const work of works) {
    const form = formOf(tallies, work);
    const proven = new Set(provenOf(tallies, work, unders[work]));
    const mine = tallies.filter((t) => t.work === work).sort((a, b) => b.checks - a.checks);
    for (const t of mine) {
      models.push({
        model: t.model, work, checks: t.checks, passes: t.passes, rate: Math.round(rate(t, base[work]) * 10000) / 10000, form: form[t.model] ?? 1,
        mean: t.checks ? Math.round((t.scoreSum / t.checks) * 100) / 100 : null, faults: { ...t.faults }, refused: t.refused,
        under: unders[work][t.model] ?? null, proven: proven.has(t.model),
      });
    }
  }
  return { at, base, models };
}
