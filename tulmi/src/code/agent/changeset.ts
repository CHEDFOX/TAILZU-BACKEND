/**
 * THE STAGED CHANGESET: THE EDITS THE AGENT HAS MADE AND NOT COMMITTED YET.
 *
 * The agent never writes to the repo while it works. Each edit_file, write_file and
 * delete_file lands in a changeset that lives in the job's checkpoint (state.work.staged),
 * and the SERVER commits all of it at once, after the checks, through the workspace
 * (loop.ts commit) so the policy, the secret scan, the Blip author and the co-author
 * trailer all apply. Three things follow from that:
 *
 *   - what the model reads is the work branch overlaid with the changeset (a file it
 *     edited reads as edited), and what a runner runs is the same overlay (jobs/router.ts
 *     requestExec `overlay`), so the checks see the code as it would be;
 *   - a server that dies mid-work loses nothing: the changeset is in the checkpoint, and
 *     the next one carries on without editing again;
 *   - a refusal is made HERE, up front, in words the model can act on, before anything
 *     is staged: a path under .github/workflows, a path outside the repo or inside .git,
 *     Tailzu's own runner files, an env file or a key, something that looks like a
 *     secret, a file over 1 MB. The policy would refuse or ask at commit time as well
 *     (policy.ts); this way the model hears it while it can still do something about it,
 *     and no secret is ever written into the checkpoint.
 *
 * A Refused is for the model: its message says what to do instead. Nothing here reaches
 * GitHub, a model or a store.
 */
import { COMMIT_FILES_MAX, FILE_MAX_BYTES, LARGE_FILE_MAX_BYTES, assertRepoPath, type CommitFile } from "../github.js";
import { isWorkflowPath, scanForSecrets } from "../policy.js";
import { isSecretPath } from "../project/lang.js";
import { isReservedPath } from "../shadow.js";
import type { OverlayFile } from "../jobs/types.js";
import { OVERLAY_MAX_BYTES, OVERLAY_MAX_FILES } from "../jobs/types.js";
import type { PathGuard } from "../team/guard.js";
import { STAGED_CHARS_MAX, STAGED_FILES_MAX, type StagedFile } from "./types.js";

/** A tool call that cannot be done, in words for the model. */
export class Refused extends Error {
  constructor(message: string) {
    super(message);
    this.name = "Refused";
  }
}

/** A path as the model gave it, checked and cleaned: inside the repo, and one the agent may write. Throws Refused. */
export function editablePath(raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim()) throw new Refused("path is needed: a file path inside the repo, like src/index.ts.");
  const path = raw.trim().replace(/^\.\//, "");
  try {
    assertRepoPath(path);
  } catch {
    throw new Refused(`${JSON.stringify(path.slice(0, 80))} is not a path inside the repo. Use a path relative to the repo's root, with no .. and nothing in .git.`);
  }
  if (isWorkflowPath(path)) {
    throw new Refused(`${path} is CI configuration (.github/workflows). X0 Bot never changes it. Leave it as it is, and say in your final answer if the change needs a workflow edit.`);
  }
  if (isReservedPath(path)) throw new Refused(`${path} belongs to X0 Bot's own runner, so nothing else can write it.`);
  if (isSecretPath(path)) throw new Refused(`${path} is the kind of file that holds secrets (an env file, a key, a credentials file), and those never go in git. Put the name of the setting in .env.example instead.`);
  return path;
}

/** What kinds of secret a text looks like it holds; empty when it looks clean. */
export function secretKinds(path: string, text: string, o: { large?: boolean } = {}): string[] {
  return scanForSecrets([{ path, content: text, ...o }]).flatMap((h) => h.kinds);
}

/**
 * A new text for a file, checked: no bigger than a commit may carry, and not newly
 * holding something that looks like a secret. A file that already held one (the project's
 * own business) may still be edited, so long as the edit adds no new KIND of secret.
 */
export function checkedText(path: string, text: string, before: string | null, o: { large?: boolean } = {}): string {
  if (Buffer.byteLength(text, "utf8") > (o.large ? LARGE_FILE_MAX_BYTES : FILE_MAX_BYTES)) throw new Refused(`${path} would be over ${o.large ? "8" : "1"} MB, which is more than a commit can carry. Split it up.`);
  if (text.includes("\u0000")) throw new Refused(`${path} would hold a NUL character, so it is not text.`);
  const now = secretKinds(path, text, o);
  if (now.length) {
    const was = new Set(before === null ? [] : secretKinds(path, before, o));
    const added = now.filter((k) => !was.has(k));
    if (added.length) {
      throw new Refused(`That would put something in ${path} that looks like ${[...new Set(added)].join(" and ")}. Secrets never go in git: read the value from an environment variable, and name the setting in .env.example.`);
    }
  }
  return text;
}

export class Changeset {
  /** Goes up every time something is staged or cleared: how a copy of the code that is laid under these edits knows to be given them again. */
  rev = 0;

  /**
   * Works on the state's own array, so what is staged is in the checkpoint the moment it is staged. `guard` is asked for the part this job owns
   * (team/guard.ts): a helper changes its own files and nobody else's, a lead doing the shared contracts only those. It is a function because the lead's
   * part changes as the job goes on; it answers undefined for a job that owns everything (every ordinary job).
   */
  constructor(private readonly staged: StagedFile[], private readonly guard?: () => PathGuard | undefined) {}

  /** Throws Refused when the path is not one this job may change. Called first, so a refused path costs no read; `stage` asks again, so no way round it stages one. */
  assertOwned(path: string): void {
    const why = this.guard?.()?.check(path);
    if (why) throw new Refused(why);
  }

  get files(): readonly StagedFile[] { return this.staged; }
  get size(): number { return this.staged.length; }
  get empty(): boolean { return this.staged.length === 0; }
  paths(): string[] { return this.staged.map((f) => f.path); }
  get(path: string): StagedFile | undefined { return this.staged.find((f) => f.path === path); }
  bytes(): number { return this.staged.reduce((n, f) => n + Buffer.byteLength(f.content ?? "", "utf8"), 0); }
  chars(): number { return this.staged.reduce((n, f) => n + (f.content?.length ?? 0), 0); }

  /**
   * Stages a file's new text (or null: deleted). `existed` is whether the path is in the
   * work branch; it decides edit, create or delete, and a file created and deleted in the
   * same job is simply gone from the changeset. An edit that puts a file back as it is on
   * the branch (`original`) is removed from the changeset too: there is nothing to commit.
   */
  stage(path: string, content: string | null, o: { existed: boolean; original: string | null }): StagedFile | null {
    this.assertOwned(path);
    this.rev += 1;
    const at = this.staged.findIndex((f) => f.path === path);
    if (content === null && !o.existed) {
      if (at >= 0) this.staged.splice(at, 1);
      return null;
    }
    if (content !== null && o.existed && o.original === content) {
      if (at >= 0) this.staged.splice(at, 1);
      return null;
    }
    const entry: StagedFile = { path, content, action: content === null ? "delete" : o.existed ? "edit" : "create" };
    const prev = at >= 0 ? this.staged[at] : undefined;
    if (at >= 0) this.staged[at] = entry;
    else {
      if (this.staged.length >= Math.min(STAGED_FILES_MAX, COMMIT_FILES_MAX)) {
        throw new Refused(`${this.staged.length} files are staged already, which is as many as one change carries. Finish up with what is staged, or split the work.`);
      }
      this.staged.push(entry);
    }
    if (this.chars() > STAGED_CHARS_MAX) {
      if (prev) this.staged[at] = prev;
      else this.staged.pop();
      throw new Refused("That would stage more text than one change carries. Finish up with what is staged, or split the work.");
    }
    return entry;
  }

  /** For the commit: every staged file, as the workspace commits it. */
  toCommitFiles(): CommitFile[] {
    return this.staged.map((f) => (f.content === null ? { path: f.path, content: null, delete: true } : { path: f.path, content: f.content }));
  }

  /** For a run: the files a runner lays over its checkout. Throws Refused when there is more than a step can carry. */
  toOverlay(): OverlayFile[] {
    if (this.staged.length > OVERLAY_MAX_FILES) throw new Refused(`${this.staged.length} files are staged, more than a run can carry (${OVERLAY_MAX_FILES}).`);
    const bytes = this.staged.reduce((n, f) => n + (f.content === null ? 0 : Buffer.byteLength(f.content, "utf8")), 0);
    if (bytes > OVERLAY_MAX_BYTES) throw new Refused(`The staged edits are ${Math.ceil(bytes / 1024)} KB, more than a run can carry (${OVERLAY_MAX_BYTES / 1024} KB). Make smaller changes, or finish up without running them.`);
    return this.staged.map((f) => ({ path: f.path, content: f.content }));
  }

  /** Every staged file as an overlay entry, without the limits a run has: for reads, which see all of it. */
  toOverlayUnchecked(): OverlayFile[] {
    return this.staged.map((f) => ({ path: f.path, content: f.content }));
  }

  /** What changed, in one line each, for the log and the report. */
  lines(): string[] {
    const verb = { edit: "changed", create: "added", delete: "deleted" } as const;
    return this.staged.map((f) => `${f.path} (${verb[f.action]})`);
  }

  /** These are on the branch now, committed by another way than the staged edits. */
  drop(paths: readonly string[]): void {
    this.rev += 1;
    this.staged.splice(0, this.staged.length, ...this.staged.filter((f) => !paths.includes(f.path)));
  }

  clear(): void { this.rev += 1; this.staged.length = 0; }
}

/** The two texts of an edit, checked: the old one to find, the new one to put in its place. */
function pairOf(old: unknown, next: unknown): { old: string; next: string } {
  if (typeof old !== "string" || old === "") throw new Refused("old is needed: the exact text to replace, copied from the file, with enough around it to be the only one.");
  if (typeof next !== "string") throw new Refused("new is needed: the text to put in its place (it may be empty to remove the old text).");
  if (old === next) throw new Refused("old and new are the same, so nothing would change.");
  return { old, next };
}

/** What to say when the old text is not in the file: where it differs, when a line of it is there. */
function notThere(path: string, text: string, old: string): Refused {
  const line = old.split("\n").find((l) => l.trim().length > 6)?.trim();
  const near = line && text.includes(line) ? ` A line of it, ${JSON.stringify(line.slice(0, 60))}, is there, so the difference is in the spacing or the lines around it: read the file again and copy the text exactly.` : " Read the file again and copy the text exactly, spaces and all.";
  return new Refused(`That text is not in ${path}.${near}`);
}

/** Replaces `old` with `next` in `text` when `old` occurs exactly once. Otherwise a Refused that says what was found. */
export function replaceOnce(path: string, text: string, old: unknown, next: unknown): string {
  const p = pairOf(old, next);
  const first = text.indexOf(p.old);
  if (first < 0) throw notThere(path, text, p.old);
  const second = text.indexOf(p.old, first + p.old.length);
  if (second >= 0) {
    const n = text.split(p.old).length - 1;
    throw new Refused(`That text is in ${path} ${n} times. Include more of the lines around it so it is the only one, or say replace_all to change every one.`);
  }
  return text.slice(0, first) + p.next + text.slice(first + p.old.length);
}

/** Every copy of the old text replaced (a rename in one file): at least one must be there. */
export function replaceEvery(path: string, text: string, old: unknown, next: unknown): { text: string; count: number } {
  const p = pairOf(old, next);
  const parts = text.split(p.old);
  if (parts.length < 2) throw notThere(path, text, p.old);
  return { text: parts.join(p.next), count: parts.length - 1 };
}
