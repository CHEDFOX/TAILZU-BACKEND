/**
 * THE BRANCH OF A FIX, AND WHAT IT ANSWERS FOR (docs/code-safety.md). The rule about its pull request belongs to the branch and not to the job that happens to work there:
 * a fix, an ordinary job, PR care, Stop, the money running out, an undo and "Read the rest" all ask here. What they do about it is in hold.ts.
 *
 *   runOn(store, project, branch)   the check whose fix this branch holds, or null: a branch like any other. One read
 *   noted(run, findings, picks, branch)  what the run keeps of a branch across its fixes: who was ever picked there, who came with a fix, who wrote there
 *   onBranch(run, findings)         the findings the branch answers for
 *   take, untake                    a fix gets its picks; one that ends before its first step gives them back as they were
 *
 * Rows only: nothing here asks GitHub.
 */
import { packed, unpacked } from "./numbers.js";
import type { SafetyStore } from "./store.js";
import type { FindingStatus, SafetyCursor, SafetyFinding, SafetyRun } from "./types.js";
import { FIX_TASK, MOVED_ON } from "./words.js";

declare module "./types.js" {
  interface SafetyCursor {
    /**
     * The branch the fixes of this check work on. `picks`: every finding ever picked there, and `added`: what a re-check found new there (numbers.ts). `adding`: a re-check is writing
     * such findings down, and what is above this number is one. `wrote`: every model that wrote there. `stuck`: GitHub would not make its pull request a draft. `shut`: it went away
     * without going in, and why.
     */
    fix?: { branch: string; picks: string; added?: string; adding?: number; wrote?: string[]; stuck?: true; shut?: "closed" | "gone" };
    /** The picks of a fix whose job has not taken its first step: which of them were `open` and which `closed` (the rest were still open), and what was noted for the branch before. */
    was?: { open: string; closed: string; branch?: string; picks?: string };
  }
}

const OUT: ReadonlySet<string> = new Set(["dismissed", "yours_done", "refuted"]);
/** Checks of a project looked through for a branch: far more than are kept (store.ts prune). */
const RUNS = 50;
/** How a branch of ours begins: every one is made from the one task (projects.ts createWorkBranch). */
const NAMED = `tailzu/${FIX_TASK.toLowerCase().replace(/\s+/g, "-")}-`;

/** The check whose fix a branch holds. When the list can't be read, a branch with a name of ours is not taken for an ordinary one: the caller comes back. */
export async function runOn(store: SafetyStore, projectId: string, branch: string): Promise<SafetyRun | null> {
  try {
    return (await store.ofProject(projectId, RUNS)).find((r) => r.cursor.fix?.branch === branch || r.fixBranch === branch) ?? null;
  } catch (err) {
    if (branch.startsWith(NAMED)) throw err;
    return null;
  }
}

/** The cursor with these picks noted, and what a re-check was still writing down with them. Another branch starts anew: what was fixed on the one before is merged, or given up. */
export function noted(run: SafetyRun, all: readonly SafetyFinding[], picks: readonly number[], branch: string): SafetyCursor {
  const { shut: _s, ...had }: NonNullable<SafetyCursor["fix"]> = run.cursor.fix?.branch === branch ? withAdded(run, all).fix! : { branch, picks: "" };
  return { ...run.cursor, fix: { ...had, picks: packed([...unpacked(had.picks), ...picks]) } };
}

const addedOf = (fix: NonNullable<SafetyCursor["fix"]>, all: readonly SafetyFinding[]): number[] =>
  [...unpacked(fix.added), ...(fix.adding === undefined ? [] : all.filter((f) => f.no > fix.adding!).map((f) => f.no))];

/** What a re-check found new on the branch, by number. */
export const cameThere = (run: SafetyRun, all: readonly SafetyFinding[]): Set<number> => new Set(run.cursor.fix ? addedOf(run.cursor.fix, all) : []);

/** What the branch answers for. What the person took off the list, or did, is theirs. */
export function onBranch(run: SafetyRun, branch: string, all: readonly SafetyFinding[]): SafetyFinding[] {
  const { fix } = run.cursor;
  if (fix?.branch !== branch) return [];
  const own = new Set([...unpacked(fix.picks), ...addedOf(fix, all)]);
  return all.filter((f) => own.has(f.no) && !OUT.has(f.status));
}

/** Something was fixed there, and nothing on it is open. */
export const allClosed = (run: SafetyRun, all: readonly SafetyFinding[]): boolean => {
  const list = run.cursor.fix ? onBranch(run, run.cursor.fix.branch, all) : [];
  return list.length > 0 && list.every((f) => f.status === "closed");
};

/** The cursor with these found new on the branch, and nothing half written. */
export function withAdded(run: SafetyRun, all: readonly SafetyFinding[], nos: readonly number[] = []): SafetyCursor {
  const { fix } = run.cursor;
  if (!fix) return run.cursor;
  const { adding: _a, ...rest } = fix;
  const added = packed([...addedOf(fix, all), ...nos]);
  return { ...run.cursor, fix: { ...rest, ...(added ? { added } : {}) } };
}

// ---------------------------------------------------------------- the picks

/** Closed, and then something else was pushed to its branch: it is looked at, and nobody is sent to work on it before that. */
export const waitsForLook = (f: Pick<SafetyFinding, "status" | "closure">): boolean => f.status === "still_open" && f.closure?.why === MOVED_ON;

/**
 * What "Look at it again" is for: what waits for a new look, and with none of those, all that is closed on the branch, for a pull request that is a draft for another
 * reason than a finding. Empty while something on the branch is really open: that takes a fix.
 */
export function toLookAgain(run: SafetyRun, all: readonly SafetyFinding[]): number[] {
  const { fix } = run.cursor;
  if (!fix || fix.shut) return [];
  const list = onBranch(run, fix.branch, all);
  if (list.some((f) => f.status !== "closed" && !waitsForLook(f))) return [];
  const waits = list.filter(waitsForLook);
  return (waits.length ? waits : list).map((f) => f.no);
}

/** The run begins to fix, for the list as the person saw it, and these findings with it. What they were is kept until the job takes its first step. Null: the run moved on. */
export async function take(store: SafetyStore, run: SafetyRun, rows: readonly SafetyFinding[], isPublic = run.isPublic): Promise<SafetyRun | null> {
  const of = (s: FindingStatus): string => packed(rows.filter((f) => f.status === s).map((f) => f.no));
  const { fix } = run.cursor;
  const now = await store.patchRun(run.id, {
    status: "fixing", fixJobId: null, reason: "", version: run.version + 1, isPublic,
    cursor: { ...run.cursor, was: { open: of("open"), closed: of("closed"), ...(fix ? { branch: fix.branch, picks: fix.picks } : {}) } },
  }, { if: ["ready", "checked", "stopped"], version: run.version });
  if (!now) return null;
  for (const f of rows) await store.patchFinding(run.id, f.no, { status: "fixing" }, { if: [f.status] });
  return now;
}

/** A fix that never took a step gives its picks back: the cursor as it was, and the findings with it. */
export async function untake(store: SafetyStore, run: SafetyRun): Promise<SafetyCursor> {
  const { was, fix, ...rest } = run.cursor;
  if (!was) return run.cursor;
  const [open, closed] = [new Set(unpacked(was.open)), new Set(unpacked(was.closed))];
  for (const f of await store.findings(run.id)) {
    if (f.status === "fixing") await store.patchFinding(run.id, f.no, { status: open.has(f.no) ? "open" : closed.has(f.no) ? "closed" : "still_open" }, { if: ["fixing"] });
  }
  return { ...rest, ...(fix && fix.branch === was.branch ? { fix: { ...fix, picks: was.picks ?? "" } } : {}) };
}
