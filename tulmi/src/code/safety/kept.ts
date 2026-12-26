/**
 * WHAT MAY BE KEPT of a run, a file and a finding, for either store (store.ts). Three things, in this order:
 *   1. every text is made whole (text.ts `sound`): what Postgres refuses is taken out first, because a NUL in the middle of a key hides it from the secret scan;
 *   2. our own words and the models' go through the secret scan, whole, and only then are cut: what is cut first may not look like a secret any more;
 *   3. everything is held to the size its column takes (limits.ts), in the unit the column counts in.
 *
 * Nothing in here may throw because of what a repo or a model said.
 */
import { createHash } from "node:crypto";
import { redactText } from "../work/worklog.js";
import { bytes, INT_MAX, PATH_BYTES, PATH_LETTERS, REASON_MAX, ROUNDS_MAX, THREAT_BYTES, WORDS_MAX } from "./limits.js";
import { maskText } from "./mask.js";
import { cutTo, jsonbBytes, sound, soundAll } from "./text.js";
import { ALSO_MAX, LIVE_STATUSES, type NewFinding, type SafetyFile, type SafetyFinding, type SafetyRun, type ThreatModel } from "./types.js";

type RunPatch = Partial<Omit<SafetyRun, "id" | "userId" | "projectId" | "createdAt" | "updatedAt">>;

/** Masked as a text for a model is, then through the scan of every row, and only then cut. */
const words = (s: string, max: number): string => sound(redactText(maskText(sound(s)), max)).trim();
const whole = (n: number): number => (Number.isFinite(n) ? Math.min(INT_MAX, Math.max(0, Math.floor(n))) : 0);

/**
 * A path as it is kept: itself, or, when it is longer than its column or its key takes, its start and a hash of all of it, so that two of them stay two. The file is
 * fetched by its hash in git, not by its path, so it is read all the same.
 */
export function pathKept(path: string): string {
  const p = sound(path);
  if (p === path && p.length <= PATH_LETTERS && bytes(p) <= PATH_BYTES) return p;
  return `${cutTo(p, 800)}~${createHash("sha256").update(path).digest("hex").slice(0, 16)}`;
}

/** The parts of a finding that a patch or a new row brings, each through the scan and its cap. Keys that are not there stay away. */
export function cleanParts<T extends Partial<SafetyFinding>>(f: T): T {
  const o: Partial<SafetyFinding> = { ...soundAll(f) };
  for (const k of Object.keys(WORDS_MAX) as Array<keyof typeof WORDS_MAX>) if (o[k] !== undefined) o[k] = words(f[k]!, WORDS_MAX[k]);
  if (f.path !== undefined) o.path = pathKept(f.path);
  if (f.steps) o.steps = f.steps.slice(0, 6).map((s) => words(s, 300));
  if (f.trail) o.trail = f.trail.slice(0, 6).map((t) => ({ path: pathKept(t.path), line: whole(t.line), note: words(t.note, 160), ...(t.blob ? { blob: t.blob } : {}) }));
  if (o.touches) o.touches = f.touches!.slice(0, 6).map(pathKept);
  if (f.also) o.also = f.also.slice(0, ALSO_MAX).map((x) => x.replace(/^(.*?)(:\d+)?$/s, (_all, at: string, line = "") => `${pathKept(at)}${line}`));
  if (f.closure) o.closure = { ...o.closure!, why: words(f.closure.why, 300) };
  if (o.line !== undefined) o.line = whole(o.line);
  if (o.lineTo !== undefined) o.lineTo = Math.max(whole(o.lineTo), o.line ?? 0);
  // A secret's line is never hashed, whoever made the finding: a weak password can be guessed from its hash.
  if (o.cls?.startsWith("secret.")) o.spanHash = "";
  return o as T;
}

/** Every text of a finding through the secret scan and the length caps of its columns. Used by both stores before a write. */
export function cleanFinding(f: NewFinding): NewFinding {
  return cleanParts(f);
}

/** The threat model's words are a model's, made from the repo's: scanned and cut like a finding's. The doors furthest down the list go first when it is too big for its column, then the last journeys. */
export function cleanThreat(t: ThreatModel): ThreatModel {
  const out: ThreatModel = {
    does: words(t.does, 600),
    actors: t.actors.slice(0, 8).map((a) => ({ name: words(a.name, 60), may: words(a.may, 200) })),
    assets: t.assets.slice(0, 10).map((a) => words(a, 160)),
    entries: t.entries.slice(0, 200).map((e) => ({ ...soundAll(e), path: pathKept(e.path), line: whole(e.line), name: words(e.name, 200) })),
    journeys: t.journeys.slice(0, 12).map((j) => ({ name: words(j.name, 160), why: words(j.why, 300), paths: j.paths.slice(0, 12).map(pathKept) })),
  };
  for (const list of [out.entries, out.journeys]) while (list.length && jsonbBytes(out) > THREAT_BYTES) list.pop();
  return out;
}

export function cleanRunPatch(p: RunPatch, at: number): RunPatch {
  const o: RunPatch = { ...soundAll(p) };
  if (p.reason !== undefined) o.reason = words(p.reason, REASON_MAX);
  if (p.threat) o.threat = cleanThreat(p.threat);
  if (o.fixRound !== undefined) o.fixRound = Math.min(ROUNDS_MAX, whole(o.fixRound));
  if (o.status !== undefined && o.endedAt === undefined) o.endedAt = LIVE_STATUSES.includes(o.status) ? null : at;
  for (const k of Object.keys(o) as Array<keyof RunPatch>) if (o[k] === undefined) delete o[k];
  return o;
}

/** A lead's `why` is a model's sentence, and a door's name is the repo's own text. */
export const cleanFile = (runId: string, f: SafetyFile): SafetyFile => ({
  ...soundAll(f), runId, path: pathKept(f.path), size: whole(f.size),
  leads: f.leads.map((l) => ({ ...soundAll(l), line: whole(l.line), ...(l.why === undefined ? {} : { why: words(l.why, 200) }) })),
  entries: f.entries.map((e) => ({ ...soundAll(e), line: whole(e.line), name: words(e.name, 200) })),
  imports: f.imports.map(pathKept),
});
