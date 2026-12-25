/**
 * THE TEXTS OF ONE COMMIT, FOR /safety (docs/code-safety.md): a few files, or all of them one at a time.
 *
 * Every read is of the commit the check is pinned to, by each file's own id in its tree. Two ways lead there. File by file costs one call each, so it is for a
 * few. The archive is one call for all, and it is NOT TRUSTED: `.gitattributes` in the repo can leave a file out of it (export-ignore) or change what is in it
 * (export-subst), and a check that takes the archive's word would never see the file it was meant to. So each file's bytes are hashed as git
 * hashes them and compared with the tree; what differs, or never came, is read by its id.
 *
 * Reading by id stops while GitHub still has 500 calls left, because the rest of the product needs them too. What is then unread is said, never guessed.
 *
 * Texts live in this process only: 24 MB of them at most, and nowhere else.
 */
import { createHash } from "node:crypto";
import { ConnectorError } from "../../connectors/state.js";
import type { Run } from "../agent/run.js";
import type { GithubApp, RepoRef } from "../github.js";
import { repoRef } from "../projects.js";
import { extOf, isBinaryPath, isCodeLanguage, languageOf } from "../project/lang.js";
import { decodeText, stripTop } from "../project/snapshot.js";
import { gunzipStream, readTar } from "../project/tar.js";
import { BLOB_CONCURRENCY, RATE_FLOOR, TARBALL_EXPANDED_MAX_BYTES, TARBALL_MAX_BYTES } from "../project/types.js";
import type { UnreadCode } from "./types.js";

export interface RepoReader { github: GithubApp; repo: RepoRef; sha: string; signal: AbortSignal }
export interface Wanted { path: string; blobSha: string; size: number }
export interface Texts { texts: Map<string, string>; missing: Map<string, UnreadCode> }
/** What eachFile knows of a file besides its text: hidden NULs were taken out of it, or why there is no text. */
export interface Seen { odd: boolean; why?: UnreadCode }

/** Up to this many files are read one by one; more than that is one archive. */
const BLOBS_MAX = 40;
/** A bigger file is data, whatever its name. No text of it is held. */
const TEXT_BYTES_MAX = 10 * 1024 * 1024;

/** A reader of the run's repo at one commit. */
export function readerFor(r: Run, sha: string): RepoReader {
  const d = r.deps.projects;
  return { github: d.github, repo: repoRef(d, r.userId, r.project), sha, signal: r.signal };
}

/** True unless GitHub says the repo is private. */
export async function publicNow(rd: Pick<RepoReader, "github" | "repo">): Promise<boolean> {
  return (await rd.github.privateNow(rd.repo)) !== true;
}

// ----------------------------------------------------------------- decoding

export const isLfsPointer = (text: string): boolean => text.length < 1_000 && /^version https:\/\/git-lfs\.github\.com\/spec\/v\d+\r?\n/.test(text);

const lf = (text: string): string => (text.includes("\r") ? text.replace(/\r\n?/g, "\n") : text);

/** So many plain characters in a row, each in a byte of its own, are never found in UTF-16. */
const SINGLES = 24;

/**
 * Whether these bytes are UTF-16, and in which order. Asked of all of them: in letters of ours every other byte is a NUL, whatever the two at the start say. A mark
 * alone proves nothing, for `FF FE` in front of `<?php` leaves a program that runs, and text that no reader could make sense of. With a mark, and in a file
 * that is no program by its name, fewer NULs will do: most other alphabets have few.
 */
function wide(path: string, bytes: Uint8Array): "le" | "be" | null {
  const n = bytes.length & ~1;
  if (n < 8) return null;
  const mark = bytes[0] === 0xff && bytes[1] === 0xfe ? "le" : bytes[0] === 0xfe && bytes[1] === 0xff ? "be" : null;
  const lang = languageOf(path);
  const program = lang === "" || isCodeLanguage(lang);
  let even = 0, odd = 0, run = 0;
  for (let i = 0; i < n; i++) {
    const b = bytes[i]!;
    if (b === 0) { if (i & 1) odd++; else even++; }
    run = b >= 32 && b < 127 ? run + 1 : 0;
    if (run >= SINGLES && (program || !mark)) return null;
  }
  const [least, most] = mark ? (program ? [0.15, 0.05] : [0, 0.05]) : [0.4, 0.025];
  if (mark !== "be" && odd >= n * least && even <= n * most) return "le";
  if (mark !== "le" && even >= n * least && odd <= n * most) return "be";
  return null;
}

function utf16(bytes: Uint8Array, order: "le" | "be"): string {
  const b = Buffer.from(bytes.subarray(0, bytes.length & ~1));
  return (order === "be" ? b.swap16() : b).toString("utf16le").replace(/^\ufeff/, "");
}

/** What only a program has in it, in letters: enough to read a file whose other bytes make no sense. PHP runs what stands in its tags whatever stands around them. */
const PHP_TAG = /<\?php\b|<\?=/;
const CODE_WORDS = /\b(?:function|import|require|include|return|eval|exec|system)\s{0,3}[\w('"{$]/;
/** A program that was made from one, or a thing packed: its name need not say so. */
const BUILT = /^(?:\x7fELF|MZ|PK\x03\x04|\x1f\x8b|\xca\xfe\xba\xbe|[\xce\xcf]\xfa\xed\xfe|!<arch>|\x00asm|SQLite format 3|bplist0|Bud1)/;

/**
 * Bytes as text for reading, line ends made plain, UTF-16 too. NULs make many tools take a file for a picture, and one of them must not hide a program: in any
 * file that is not binary by its name they are dropped, and `odd` is true. Null: there is no text in it.
 */
export function decodeSource(path: string, bytes: Uint8Array): { text: string; odd: boolean } | null {
  const order = wide(path, bytes);
  if (order) return { text: lf(utf16(bytes, order)), odd: false };
  const marked = (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff);
  // A drawing is text, whatever the brain's list of pictures says.
  if (isBinaryPath(path) && extOf(path) !== "svg") { const text = marked ? null : decodeText(bytes); return text === null ? null : { text, odd: false }; }
  const nuls = bytes.includes(0);
  if (!nuls && !marked) { const text = decodeText(bytes); return text === null ? null : { text, odd: false }; }
  const raw = Buffer.from(bytes.buffer, bytes.byteOffset + (marked ? 2 : 0), bytes.byteLength - (marked ? 2 : 0));
  const text = lf(raw.toString("utf8").replace(/\u0000/g, "").replace(/^\ufeff/, ""));
  const lang = languageOf(path);
  if (text.startsWith("#!") || (PHP_TAG.test(text) && (lang === "PHP" || !BUILT.test(raw.subarray(0, 40).toString("latin1"))))) return { text, odd: true };
  // A film that is called `.ts`, a program that was built and has no ending: what does not decode outweighs what does.
  let bad = lang ? 0 : raw.subarray(0, 20_000).filter((b: number) => b === 0).length;
  const look = Math.min(text.length, 20_000);
  for (let i = 0; i < look; i++) { const c = text.charCodeAt(i); if (c === 0xfffd || (c < 32 && c !== 9 && c !== 10 && c !== 12)) bad++; }
  if (bad <= look * 0.1) return { text, odd: true };
  return lang && isCodeLanguage(lang) && !BUILT.test(raw.subarray(0, 40).toString("latin1")) && CODE_WORDS.test(text) ? { text, odd: true } : null;
}

/** Git keeps a link as a file that holds nothing but where it leads. Read by its id it looks like a program of one path. */
const isLinkText = (path: string, text: string): boolean => isCodeLanguage(languageOf(path)) && text.length < 500 && /^(?:\.{1,2}\/|(?:[\w@-]+\/)*[\w@.-]+\.\w{1,8}$)[\w@./-]*$/.test(text);

function textOf(path: string, bytes: Uint8Array, byId: boolean): { text: string | null; seen: Seen } {
  const got = decodeSource(path, bytes);
  if (!got) return { text: null, seen: { odd: false, why: "binary" } };
  if (isLfsPointer(got.text)) return { text: null, seen: { odd: false, why: "lfs" } };
  if (byId && isLinkText(path, got.text)) return { text: null, seen: { odd: false, why: "link" } };
  return { text: got.text, seen: { odd: got.odd } };
}

// ------------------------------------------------------------------ reading

/** The id git gives these bytes. */
const idOf = (bytes: Uint8Array): string => createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");

/** Refusals that are about the person's connection and not about this file or this archive: the run has to hear them. */
export const OURS: ReadonlySet<string> = new Set(["github_auth", "needs_signin", "org_blocked", "busy"]);

/** Files by their id, until GitHub has only the floor left. One of these is made for each read, and remembers. */
class ById {
  private spent = false;
  constructor(private readonly rd: RepoReader) {}
  async read(w: Wanted): Promise<{ text: string | null; seen: Seen }> {
    this.rd.signal.throwIfAborted();
    if (w.size > TEXT_BYTES_MAX) return { text: null, seen: { odd: false, why: "too_big" } };
    if (this.spent) return { text: null, seen: { odd: false, why: "missing" } };
    try {
      const { bytes, rateRemaining } = await this.rd.github.blobRead(this.rd.repo, w.blobSha);
      if (rateRemaining !== null && rateRemaining <= RATE_FLOOR) this.spent = true;
      return textOf(w.path, bytes, true);
    } catch (err) {
      if (this.rd.signal.aborted || !(err instanceof ConnectorError) || OURS.has(err.code)) throw err;
      return { text: null, seen: { odd: false, why: "missing" } };
    }
  }
}

/**
 * What the archive has of the wanted files, one at a time: a file whose bytes are the tree's, or a path that is a link. A file that is something else than the
 * tree says is passed over. It ends early, and says nothing, when the archive cannot be had or read: whoever asked reads the rest by its id.
 */
async function* archived(rd: RepoReader, wanted: ReadonlyMap<string, Wanted>): AsyncGenerator<{ w: Wanted; bytes: Uint8Array | null }, void, void> {
  try {
    const res = await rd.github.downloadTarball(rd.repo, rd.sha);
    const entries = readTar(gunzipStream(res.body!, { maxCompressed: TARBALL_MAX_BYTES }), {
      maxExpanded: TARBALL_EXPANDED_MAX_BYTES,
      want: (e) => { const w = wanted.get(stripTop(e.path) ?? ""); return !!w && e.size <= TEXT_BYTES_MAX; },
    });
    for await (const e of entries) {
      rd.signal.throwIfAborted();
      const w = wanted.get(stripTop(e.path) ?? "");
      if (!w) continue;
      if (e.kind === "symlink") yield { w, bytes: null };
      else if (e.kind === "file" && e.data && idOf(e.data) === w.blobSha) yield { w, bytes: e.data };
    }
  } catch (err) {
    if (rd.signal.aborted || (err instanceof ConnectorError && OURS.has(err.code))) throw err;
  }
}

/**
 * Streams the whole commit once, one file in memory at a time. `on` gets every wanted file exactly once: its text, or null and why. `on` returning false stops
 * it, and `whole` is then false. A file whose text could not be had is still one that was seen: it is the caller's to say so.
 */
export async function eachFile(
  rd: RepoReader, wanted: ReadonlyMap<string, Wanted>, on: (path: string, text: string | null, seen: Seen) => Promise<boolean>,
): Promise<{ whole: boolean; seen: number }> {
  const left = new Map(wanted);
  let seen = 0;
  const give = async (path: string, got: { text: string | null; seen: Seen }): Promise<boolean> => {
    left.delete(path);
    seen += 1;
    return on(path, got.text, got.seen);
  };
  if (left.size > 0) {
    for await (const { w, bytes } of archived(rd, left)) {
      if (!left.has(w.path)) continue;
      if (!(await give(w.path, bytes ? textOf(w.path, bytes, false) : { text: null, seen: { odd: false, why: "link" } }))) return { whole: false, seen };
    }
  }
  const byId = new ById(rd);
  for (const w of [...left.values()]) if (!(await give(w.path, await byId.read(w)))) return { whole: false, seen };
  return { whole: true, seen };
}

/** Texts of a few files: by their ids up to 40, else one archive, and by its id what the archive did not give. What has no text is in `missing`, with why. */
export async function readTexts(rd: RepoReader, wanted: readonly Wanted[]): Promise<Texts> {
  const out: Texts = { texts: new Map(), missing: new Map() };
  const keep = (path: string, text: string | null, seen: Seen): void => {
    if (text === null) out.missing.set(path, seen.why ?? "missing"); else out.texts.set(path, text);
  };
  const left = new Map(wanted.map((w) => [w.path, w]));
  if (left.size > BLOBS_MAX) {
    for await (const { w, bytes } of archived(rd, left)) {
      if (!left.delete(w.path)) continue;
      const got = bytes ? textOf(w.path, bytes, false) : { text: null, seen: { odd: false, why: "link" as const } };
      keep(w.path, got.text, got.seen);
    }
  }
  const rest = [...left.values()];
  const byId = new ById(rd);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(BLOB_CONCURRENCY, rest.length) }, async () => {
    while (next < rest.length) { const w = rest[next++]!; const got = await byId.read(w); keep(w.path, got.text, got.seen); }
  }));
  return out;
}

// ------------------------------------------------------- kept for a moment

const CACHE_BYTES = 24 * 1024 * 1024;
/** Oldest first, by when it was last asked for. */
const kept = new Map<string, string>();
let keptBytes = 0;
const bytesOf = (text: string): number => text.length * 2;

function remember(key: string, text: string): void {
  if (kept.has(key) || bytesOf(text) > CACHE_BYTES / 4) return;
  kept.set(key, text);
  keptBytes += bytesOf(text);
  for (const [k, t] of kept) {
    if (keptBytes <= CACHE_BYTES) break;
    kept.delete(k);
    keptBytes -= bytesOf(t);
  }
}

/** Texts kept in this process only, 24 MB in all, by commit and path. A Worker may have none of them: an advance asks once, for everything it will need. */
export async function cachedTexts(rd: RepoReader, wanted: readonly Wanted[]): Promise<Texts> {
  const key = (w: Wanted): string => `${rd.repo.repoId}\0${rd.sha}\0${w.path}`;
  const texts = new Map<string, string>();
  const ask: Wanted[] = [];
  for (const w of wanted) {
    const had = kept.get(key(w));
    if (had === undefined) { ask.push(w); continue; }
    kept.delete(key(w));
    kept.set(key(w), had);
    texts.set(w.path, had);
  }
  if (!ask.length) return { texts, missing: new Map() };
  const got = await readTexts(rd, ask);
  for (const w of ask) {
    const text = got.texts.get(w.path);
    if (text === undefined) continue;
    texts.set(w.path, text);
    remember(key(w), text);
  }
  return { texts, missing: got.missing };
}

/** How much is kept. */
export const keptBytesForTests = (): number => keptBytes;
