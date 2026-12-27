/**
 * A JOB THAT TRANSLATES A PROJECT TOO BIG FOR ONE COMMIT, DONE IN LAYERS, IN ONE GO (docs/localize.md). A change is staged, checked and committed once,
 * and only so much can be staged. A localize job on its own branch commits as it fills up instead of stopping there:
 *
 *   translated catalogs   committed as they are, with no check run between (commitTranslations): each was read back and compared as it was written, and the
 *                         project's checks run on the whole branch before the pull request (`unchecked`). A small job stages them like any edit
 *   the code              checked and then committed like any change (layerDue sends the work to verify), and the same job goes on with the rest (nextLayer),
 *                         with fresh steps and without the old turns, so the hundredth file costs what the first did
 *
 * It is one branch and one pull request whatever the number of layers.
 */
import { ConnectorError } from "../../connectors/state.js";
import { isLocalizing } from "../localize/brief.js";
import type { NewText } from "../localize/tool.js";
import { isNeedsApproval, PolicyError } from "../policy.js";
import { repoRef } from "../projects.js";
import { Refused } from "./changeset.js";
import type { Run } from "./run.js";
import { freeformStepCap, type AgentState } from "./types.js";

/** Staged code is made a layer from here on: under what a change may hold and what a run can carry, with room for a last round of edits. */
const LAYER_FILES = 60;
const LAYER_BYTES = 280_000;
/** The most commits of one job, so that it ends. */
const LAYERS_MAX = 100;
/** What one commit of translations carries. */
const COMMIT_FILES = 100;
const COMMIT_CHARS = 2_000_000;
/** The turns kept for the next layer: how the last files were done. */
const TURNS_KEPT = 4;

/** Whether this job may commit in layers: a plain job that translates, on a branch made for it. */
export function layered(s: AgentState, own: boolean): boolean {
  return own && s.mode === "freeform" && !s.team && !s.part && !s.care && !s.merge && !s.newProject
    && [s.task, ...(s.work.said ?? []).map((m) => m.text)].some(isLocalizing);
}

/** The staged code is as much as one layer holds, or the steps of this one are used: check it, commit it and go on. */
export function layerDue(r: Run): boolean {
  const { work: w, layers = [] } = r.state;
  const c = r.tools.changes;
  if (w.layering || w.finished || c.empty || layers.length >= LAYERS_MAX || !layered(r.state, r.ws.own)) return false;
  return c.size >= LAYER_FILES || c.bytes() >= LAYER_BYTES || w.turns >= freeformStepCap(w);
}

/** A layer is committed: the work goes on from it. */
export async function nextLayer(r: Run, sha: string | null): Promise<void> {
  const s = r.state;
  const w = s.work;
  if (sha) (s.layers ??= []).push({ sha, step: w.turns });
  w.layering = undefined;
  w.layerFrom = w.turns;
  w.exchanges = w.exchanges.slice(-TURNS_KEPT);
  w.finished = false;
  w.doneSummary = undefined;
  w.feedback = undefined;
  w.surfaceAsked = undefined;
  w.nudged = false;
  w.fixRounds = 0;
  w.badTurns = 0;
  w.runs = 0;
  const money = await r.money();
  w.roundStartPaise = money.spent;
  w.roundStartedAt = r.now();
  await r.log.decision("That part is checked and committed. Going on with the rest.");
  s.phase = "work";
  await r.save();
}

/** What the model is told once layers are in: what is done, and that the rest is still its own to do. */
export function layerNote(s: AgentState): string | undefined {
  if (!s.layers?.length) return undefined;
  const paths = s.committedPaths ?? [];
  return `Already committed to this job's branch, in ${s.layers.length} part${s.layers.length === 1 ? "" : "s"}: ${paths.slice(-40).join(", ")}${paths.length > 40 ? ` and ${paths.length - 40} more files` : ""}. `
    + "Do not do those again. localize survey says what is left; keep going until nothing the task covers is, and only then call done.";
}

/** A layer that was committed just before a crash, and not written down: asked for whenever the work is taken up. */
export async function settleLayer(r: Run): Promise<void> {
  const s = r.state;
  if (!s.layer) return;
  const head = await r.deps.projects.github.branchHead(repoRef(r.deps.projects, r.userId, r.project), r.branch);
  if (head !== s.layer.base) keep(s, head);
  s.layer = undefined;
  r.tools.invalidate();
  await r.save({ headSha: head });
}

function keep(s: AgentState, sha: string): void {
  if (!s.commits.includes(sha)) s.commits.push(sha);
  (s.layers ??= []).push({ sha, step: s.work.turns });
  s.unchecked = true;
}

/** Commits translated files to the job's branch, as many commits as they need. Throws Refused when the branch may not be written. */
export async function commitTranslations(r: Run, files: readonly NewText[], say: string): Promise<void> {
  await settleLayer(r);
  const s = r.state;
  const parts: NewText[][] = [];
  let chars = 0;
  for (const f of files) {
    if (!parts.length || parts.at(-1)!.length >= COMMIT_FILES || chars + f.text.length > COMMIT_CHARS) { parts.push([]); chars = 0; }
    parts.at(-1)!.push(f);
    chars += f.text.length;
  }
  for (const part of parts) {
    const paths = part.map((f) => f.path);
    const base = await r.deps.projects.github.branchHead(repoRef(r.deps.projects, r.userId, r.project), r.branch);
    s.baseSha ??= base;
    s.layer = { base };
    s.committedPaths = [...new Set([...(s.committedPaths ?? []), ...paths])];
    await r.save();
    let made;
    try {
      made = await r.ws.commit(part.map((f) => ({ path: f.path, content: f.text, large: true })), `${say}\n\nChecked for placeholders, tags and plurals. Done by X0 Bot (job ${r.jobId.slice(0, 8)}).`);
    } catch (err) {
      if (err instanceof PolicyError || (err instanceof ConnectorError && err.code !== "failed")) { s.layer = undefined; throw new Refused(err.message); }
      throw err;
    }
    s.layer = undefined;
    if (isNeedsApproval(made)) throw new Refused("the project's rules ask for a yes before that is committed");
    keep(s, made.sha);
    r.tools.changes.drop(paths);
    r.tools.invalidate();
    await r.log.step(`Committed ${made.sha.slice(0, 7)} to ${r.branch} (${paths.length} translated file${paths.length === 1 ? "" : "s"})`, paths);
    await r.save({ headSha: made.sha, notes: `Committed ${made.sha.slice(0, 7)}.` });
  }
}
