/**
 * THE PROJECT'S CODE THAT SHOWS WORDS, ALL OF IT, AS IT IS ON THE JOB'S BRANCH: read whole in one download (project/snapshot.ts), not file by file, for a job
 * that has to know where every text stands (localize/usage.ts). Kept while the branch stands still.
 */
import { isSource } from "../localize/usage.js";
import { fetchContents, fetchTree } from "../project/snapshot.js";
import { repoRef } from "../projects.js";
import type { Run } from "./run.js";

const FILE_MAX = 200_000;
/** A Worker has 128 MB for everything; code that shows words is far less than this in any project but the very largest. */
const ALL_MAX = 12_000_000;
/** From here on the whole download is less to ask of GitHub than the files one by one. */
const DOWNLOAD_FROM = 25;

export function sourcesOf(r: Run): () => Promise<ReadonlyMap<string, string>> {
  let kept: { sha: string; files: Promise<Map<string, string>> } | undefined;
  return async () => {
    const { github } = r.deps.projects;
    const repo = repoRef(r.deps.projects, r.userId, r.project);
    const tree = await fetchTree(github, repo, r.branch);
    if (kept?.sha === tree.headSha) return kept.files;
    let room = ALL_MAX;
    // The small ones first: components, not a page of data someone pasted into a file.
    const wanted = [...tree.files].map(([path, f]) => ({ path, sha: f.sha, size: f.size, core: false })).filter((f) => isSource(f.path) && f.size > 0 && f.size <= FILE_MAX)
      .sort((a, b) => a.size - b.size).filter((f) => (room -= f.size) >= 0);
    const files = fetchContents(github, repo, tree.headSha, wanted, { tarball: wanted.length > DOWNLOAD_FROM }).then((c) => c.texts);
    kept = { sha: tree.headSha, files };
    files.catch(() => { kept = undefined; });
    return files;
  };
}
