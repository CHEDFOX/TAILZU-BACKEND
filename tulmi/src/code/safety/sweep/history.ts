/**
 * KEYS IN THE OLDER VERSIONS OF A PROJECT (docs/code-safety.md): the newest 300 commits, 40 a call, both what they put in and what they took out.
 *
 * What a commit says of itself is read too, all of it: a key there is in no file, and stays as long as the repo does.
 *
 * A key that was taken out of the code is still in the repo for whoever can read it. Whether an old key is one that still stands in the code is asked of the
 * value and not of the place: the files with a key in them are read again, both sides are marked with an HMAC under a random key that lives for one call, and
 * only equal marks are the same key. In doubt both are kept, so an old key beside a newer one in the same file is never lost.
 *
 * The random key is gone when the call is over, so what an earlier call found is read again too: the commit a finding names, and in it the same file.
 *
 * No value leaves this file: a finding says what kind of key it was, the file and the commit.
 */
import { randomBytes } from "node:crypto";
import { ConnectorError } from "../../../connectors/state.js";
import { COMMIT_CONCURRENCY, RATE_FLOOR } from "../../project/types.js";
import type { GithubApp } from "../../github.js";
import type { SecretPlace } from "../../secrets/gitleaks.js";
import { severityOf, titleOf } from "../classes.js";
import { fpOf, kindOf } from "../ledger.js";
import { OURS, readTexts, type RepoReader } from "../read.js";
import { HISTORY_COMMITS, type Gain, type GapCode, type NewFinding, type SafetyFinding } from "../types.js";
import { gainWords, looksLive, rotation, withArticle } from "./say.js";
import { safetySecrets } from "./secrets.js";

const PAGE = 40;
const SHORT = 7;
/** Commits of earlier findings that are read again in one call. More than that and an old key may stand in the list twice. */
const AGAIN_MAX = 60;

/** The path of a finding about a commit's own words. */
const MESSAGE = "(a commit's message)";

type Patches = Awaited<ReturnType<GithubApp["commitPatches"]>>;
interface OldKey { path: string; rule: string; kind: string; mark: string; live: boolean; out: boolean; sha: string }

/** One side of a patch as a text, with which of its lines the commit changed: the lines it put in, or the ones it took out, each among its neighbours. */
function sideOf(patch: string, sign: "+" | "-"): { text: string; changed: boolean[] } {
  const other = sign === "+" ? "-" : "+";
  const lines: string[] = [];
  const changed: boolean[] = [];
  for (const l of patch.split("\n")) {
    if (l.startsWith("@@")) { lines.push(""); changed.push(false); continue; }
    if (l.startsWith(other) || l.startsWith("\\")) continue;
    lines.push(l.slice(1));
    changed.push(l.startsWith(sign));
  }
  return { text: lines.join("\n"), changed };
}

/** Whether a rule only says that the file is one of settings: then every line in it is one, and the file is named once. */
const isFileOnly = (s: SecretPlace): boolean => s.rule === "env-file";

/** The keys on the lines one commit changed, and in what it says. What was put in comes first. */
function keysIn({ files, message }: Patches, sha: string, key: Uint8Array): OldKey[] {
  const out: OldKey[] = [];
  for (const s of safetySecrets("", message, { every: true, key })) if (s.mark) out.push({ path: MESSAGE, rule: s.rule, kind: s.kind, mark: s.mark, live: looksLive(s, message), out: false, sha });
  for (const { path, patch } of files) {
    let named = false, values = false, gone = false;
    for (const sign of ["+", "-"] as const) {
      const side = sideOf(patch, sign);
      if (!side.changed.includes(true)) continue;
      for (const s of safetySecrets(path, side.text, { every: true, key })) {
        if (!side.changed.slice(s.line - 1, s.lineTo).includes(true) || !s.mark) continue;
        if (isFileOnly(s)) { if (s.line !== s.lineTo || s.to > s.from) { values = true; gone = sign === "-"; } continue; }
        named = true;
        out.push({ path, rule: s.rule, kind: s.kind, mark: s.mark, live: looksLive(s, side.text), out: sign === "-", sha });
      }
    }
    // Values no rule has a name for, in a file made for keys: the file is what is said.
    if (values && !named && kindOf({ path, type: "blob" }) === "secret") out.push({ path, rule: "file", kind: "a file made for keys", mark: `file:${path}`, live: false, out: gone, sha });
  }
  return out;
}

/** Whether GitHub itself has nothing to say of one commit. What is about the person's sign-in is for the run to hear. */
async function patchesOf(rd: RepoReader, github: GithubApp, sha: string): Promise<Patches | null> {
  try {
    return await github.commitPatches(rd.repo, sha);
  } catch (err) {
    if (rd.signal.aborted || !(err instanceof ConnectorError) || OURS.has(err.code)) throw err;
    return null;
  }
}

/** The marks of keys that are in the code of today, or that an earlier call has said already. */
async function knownMarks(rd: RepoReader, github: GithubApp, tip: string, now: readonly SafetyFinding[], key: Uint8Array): Promise<Set<string>> {
  const known = new Set<string>();
  const today = new Map(now.filter((f) => f.cls === "secret.code" || f.cls === "secret.file").map((f) => [f.path, f]));
  const { texts } = await readTexts(rd, [...today.values()].map((f) => ({ path: f.path, blobSha: f.blobSha, size: 0 })));
  for (const [path, text] of texts) for (const s of safetySecrets(path, text, { every: true, key })) if (s.mark && !isFileOnly(s)) known.add(s.mark);
  for (const f of today.values()) if (f.cls === "secret.file") known.add(`file:${f.path}`);

  const said = now.filter((f) => f.cls === "secret.history");
  for (const f of said) if (f.rule === "file") known.add(`file:${f.path}`);
  const named = new Set(said.filter((f) => f.rule !== "file").map((f) => /^Commit ([0-9a-f]{7})\b/.exec(f.evidence)?.[1] ?? "").filter(Boolean));
  if (!named.size) return known;
  const shas: string[] = [];
  for (let page = 1; page <= Math.ceil(HISTORY_COMMITS / 100); page++) {
    rd.signal.throwIfAborted();
    const list = await github.recentCommits(rd.repo, tip, 100, page);
    shas.push(...list.map((c) => c.sha).filter((s) => named.has(s.slice(0, SHORT))));
    if (list.length < 100 || shas.length >= named.size) break;
  }
  for (const sha of shas.slice(0, AGAIN_MAX)) {
    rd.signal.throwIfAborted();
    const got = await patchesOf(rd, github, sha);
    if (!got) continue;
    if (got.rateRemaining !== null && got.rateRemaining <= RATE_FLOOR) break;
    const own = said.filter((f) => f.evidence.startsWith(`Commit ${sha.slice(0, SHORT)}`));
    for (const k of keysIn(got, sha, key)) if (own.some((f) => f.path === k.path && f.rule === k.rule)) known.add(k.mark);
  }
  return known;
}

function findingFor(k: OldKey, ordinal: number): NewFinding {
  const gain: Gain = k.live ? "everything" : "others_data";
  const kind = withArticle(k.kind);
  return {
    fp: fpOf({ cls: "secret.history", path: k.path, rule: k.rule, ordinal }), cls: "secret.history", severity: severityOf({ cls: "secret.history", reach: "anyone", gain, by: "rule" }),
    confidence: "confirmed", reach: "insider", gain, path: k.path, line: 0, lineTo: 0, blobSha: "", spanHash: "", title: titleOf("secret.history", k.path),
    how: `${k.path === MESSAGE ? "What a commit says of itself" : "An older version of this file"} holds ${kind}. Everyone who can read the repo can still get it from there, whatever the code says today.`, impact: gainWords(gain),
    evidence: `Commit ${k.sha.slice(0, SHORT)} ${k.path === MESSAGE ? "says it" : k.out ? "took it out" : "put it in"}. The value is not kept or shown anywhere.`,
    fix: "Make a new key and switch the old one off.", must: "The old key no longer works.", trail: [], touches: [], by: "rule", rule: k.rule, who: "person", steps: rotation(k.kind),
  };
}

/**
 * One page of the older versions, from 1. `next`: the page to go on with, or null. `seen`: how many commits were looked at. `now`: what this check has found so far. The
 * commits are those behind the commit the check is pinned to, so that a push in between moves nothing.
 */
export async function sweepHistory(rd: RepoReader, github: GithubApp, branch: string, page: number, now: readonly SafetyFinding[]): Promise<{ found: NewFinding[]; next: number | null; gap?: GapCode; seen: number }> {
  const tip = rd.sha || branch;
  const listed = await github.recentCommits(rd.repo, tip, PAGE, page);
  const room = Math.max(0, HISTORY_COMMITS - (page - 1) * PAGE);
  const commits = listed.slice(0, room);
  const key = randomBytes(32);

  let slow = false, cut = 0, seen = 0, at = 0;
  const by = new Array<OldKey[]>(commits.length);
  await Promise.all(Array.from({ length: Math.min(COMMIT_CONCURRENCY, commits.length) }, async () => {
    while (at < commits.length && !slow) {
      rd.signal.throwIfAborted();
      const i = at++;
      const got = await patchesOf(rd, github, commits[i]!.sha);
      seen += 1;
      if (!got) { cut += 1; continue; }
      if (got.cut) cut += 1;
      if (got.rateRemaining !== null && got.rateRemaining <= RATE_FLOOR) slow = true;
      by[i] = keysIn(got, commits[i]!.sha, key);
    }
  }));

  // Newest first: a key is said once, at the newest commit that has it.
  const keys = new Map<string, OldKey>();
  for (const k of by.flatMap((x) => x ?? [])) if (!keys.has(k.mark)) keys.set(k.mark, k);

  const found: NewFinding[] = [];
  if (keys.size) {
    const known = await knownMarks(rd, github, tip, now, key);
    const count = new Map<string, number>();
    for (const f of now) if (f.cls === "secret.history") { const id = `${f.path}\0${f.rule ?? ""}`; count.set(id, (count.get(id) ?? 0) + 1); }
    for (const k of keys.values()) {
      if (known.has(k.mark)) continue;
      const id = `${k.path}\0${k.rule}`;
      const ordinal = count.get(id) ?? 0;
      count.set(id, ordinal + 1);
      found.push(findingFor(k, ordinal));
    }
  }

  // 300 is not a whole number of pages: the last page always lists a few more than there is room for, if there are any.
  const last = listed.length < PAGE || room <= PAGE;
  const gap: GapCode | undefined = slow && (seen < commits.length || !last) ? "history_rate" : listed.length > room ? "history_old" : cut ? "history_cut" : undefined;
  return { found, next: slow || last ? null : page + 1, ...(gap ? { gap } : {}), seen };
}
