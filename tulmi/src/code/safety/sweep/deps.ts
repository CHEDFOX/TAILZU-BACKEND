/**
 * THE PACKAGES OF A PROJECT, FOLDER BY FOLDER (docs/code-safety.md): which have a hole that is published, and which are taken in without care.
 *
 * auditDeps (resources/audit.ts) knows how to ask, but it was made for one project with one list: it reads six lockfiles, and lets one of them speak for
 * every other folder. So it is asked once for each folder that has a list of packages, with that folder's files and no others. A folder without a
 * lockfile of its own is covered by one further up only when that one really names its packages.
 *
 * EVERY NOTE IT GIVES IS A GAP OR STANDS ON THE FINDING. A lockfile that could not be read, a kind of list nobody here can read, an advisory list that did not
 * answer: none of these ever looks like "nothing wrong".
 *
 * What a package is called goes to the public list of advisories, with its version, and nothing else of the project does.
 */
import type { Run } from "../../agent/run.js";
import { baseName, dirName, isTestPath } from "../../project/lang.js";
import { declaredDeps, type DeclaredDep } from "../../project/registry.js";
import { extractCore } from "../../project/scan.js";
import { coreKindOf } from "../../project/snapshot.js";
import type { CoreEntry } from "../../project/types.js";
import { auditDeps, type Audit, type AuditBrain, type VulnerablePackage } from "../../resources/audit.js";
import { parseLockfile, type Ecosystem } from "../../resources/lockfiles.js";
import { fetchRecord, queryOsv, SEVERITY_ORDER, vulnOf, type Vuln } from "../../resources/osv.js";
import { compareVersions } from "../../resources/semver.js";
import { oneLine } from "../../work/model.js";
import { handSteps, notOurs, type Pack } from "../bump.js";
import { CLASSES, severityOf } from "../classes.js";
import { givesOrders } from "../clean.js";
import { fpOf } from "../ledger.js";
import { maskText } from "../mask.js";
import { cachedTexts, type RepoReader } from "../read.js";
import type { Gap, NewFinding, SafetyFile, WholeMark } from "../types.js";
import { findingOf } from "./say.js";

/** Advisories whose details auditDeps left out that are asked for here, in one folder. */
const RECORDS_MORE = 500;
const AT_ONCE = 4;
/** Lists of packages read to know which names are the project's own. */
const NAMES_MAX = 400;

// ------------------------------------------------------ the folders of a repo

const ECO: Readonly<Record<string, Ecosystem>> = { npm: "npm", requirements: "PyPI", pyproject: "PyPI", pipfile: "PyPI" };
const LOCK_ECO: Readonly<Record<string, Ecosystem>> = {
  "package-lock.json": "npm", "npm-shrinkwrap.json": "npm", "pnpm-lock.yaml": "npm", "yarn.lock": "npm", "poetry.lock": "PyPI", "pipfile.lock": "PyPI", "uv.lock": "PyPI", "pdm.lock": "PyPI",
};
/** These have the form of a poetry.lock, and are read as one. */
const AS_POETRY = new Set(["uv.lock", "pdm.lock"]);
/** Lists nobody here can read, by what they are of. */
const UNSUPPORTED: Readonly<Record<string, string>> = {
  "cargo.lock": "cargo", "go.sum": "go", "gemfile.lock": "ruby", "gems.locked": "ruby", "composer.lock": "php", "bun.lock": "bun", "bun.lockb": "bun", "deno.lock": "deno", "mix.lock": "elixir", "pubspec.lock": "dart",
  "podfile.lock": "pods", "package.resolved": "swift", "cartfile.resolved": "swift", "gradle.lockfile": "jvm", "packages.lock.json": "dotnet", "paket.lock": "dotnet", "conan.lock": "cpp", "vcpkg.json": "cpp", "stack.yaml.lock": "haskell",
  "cabal.project.freeze": "haskell", "rebar.lock": "erlang", "renv.lock": "r",
};
/** The same by the list a person writes, for a folder with no lockfile. */
const UNSUPPORTED_KIND: Readonly<Record<string, string>> = { gomod: "go", cargo: "cargo", gemfile: "ruby", composer: "php", gradle: "jvm", maven: "jvm", dotnet: "dotnet", swiftpm: "swift", pubspec: "dart" };

const isRequirementsDir = (path: string): boolean => /(?:^|\/)requirements\/[\w.-]+\.txt$/i.test(path);
const manifestKind = (path: string): string | null => { const k = isRequirementsDir(path) ? "requirements" : coreKindOf(path); return k && ECO[k] ? k : null; };
const lockEco = (path: string): Ecosystem | undefined => LOCK_ECO[baseName(path).toLowerCase()];

interface Folder { dir: string; manifests: SafetyFile[]; locks: SafetyFile[] }

/** Every folder with a list of packages that can be read here, in a fixed order. What was installed or copied in is somebody else's list. */
function foldersOf(files: readonly SafetyFile[]): Folder[] {
  const by = new Map<string, Folder>();
  for (const f of files) {
    const lock = lockEco(f.path);
    if (f.kind === "vendored" || f.kind === "submodule" || (!lock && !manifestKind(f.path))) continue;
    const dir = dirName(f.path);
    const own = by.get(dir) ?? { dir, manifests: [], locks: [] };
    (lock ? own.locks : own.manifests).push(f);
    by.set(dir, own);
  }
  return [...by.values()].sort((a, b) => (a.dir < b.dir ? -1 : a.dir > b.dir ? 1 : 0));
}

/** One gap for each sort of list that cannot be read, at the first place it is. */
function unsupported(files: readonly SafetyFile[]): Gap[] {
  const by = new Map<string, Gap>();
  const locks = files.filter((f) => f.kind !== "vendored" && UNSUPPORTED[baseName(f.path).toLowerCase()]);
  const lists = files.filter((f) => f.kind !== "vendored" && f.kind !== "submodule" && UNSUPPORTED_KIND[coreKindOf(f.path) ?? ""]);
  const add = (eco: string, path: string): void => { const g = by.get(eco); if (g) g.n += 1; else by.set(eco, { code: "lock_unsupported", what: path, n: 1 }); };
  for (const f of locks) add(UNSUPPORTED[baseName(f.path).toLowerCase()]!, f.path);
  const had = new Set(by.keys());
  for (const f of lists) { const eco = UNSUPPORTED_KIND[coreKindOf(f.path)!]!; if (!had.has(eco)) add(eco, f.path); }
  return [...by.values()];
}

// ---------------------------------------------------------------- one folder

/** The texts of one advance, asked for as they are needed. null: it could not be read. */
class Texts {
  private readonly had = new Map<string, string | null>();
  constructor(private readonly rd: RepoReader) {}
  async load(files: readonly SafetyFile[]): Promise<void> {
    const due = files.filter((f) => !this.had.has(f.path));
    if (!due.length) return;
    const { texts } = await cachedTexts(this.rd, due.map((f) => ({ path: f.path, blobSha: f.blobSha, size: f.size })));
    for (const f of due) this.had.set(f.path, texts.get(f.path) ?? null);
  }
  of(path: string): string | null { return this.had.get(path) ?? null; }
}

const coreOf = (files: readonly SafetyFile[], t: Texts): Record<string, CoreEntry> => Object.fromEntries(files.flatMap((f) => {
  const text = t.of(f.path);
  const kind = manifestKind(f.path);
  return text === null || !kind ? [] : [[f.path, { sha: f.blobSha, kind, data: extractCore(f.path, kind, text) }]];
}));

const readLock = (path: string, text: string) => parseLockfile(AS_POETRY.has(baseName(path).toLowerCase()) ? "poetry.lock" : path, text) ?? [];
const plain = (eco: string, name: string): string => (/^pypi$/i.test(eco) ? name.toLowerCase().replace(/[-_.]+/g, "-") : name);

/** Lockfiles in the folders above, the nearest first. */
function above(folders: readonly Folder[], dir: string, eco: Ecosystem): SafetyFile[] {
  return folders.filter((x) => x.dir !== dir && (x.dir === "" || dir.startsWith(`${x.dir}/`))).sort((a, b) => b.dir.length - a.dir.length).flatMap((x) => x.locks.filter((l) => lockEco(l.path) === eco));
}

interface Looked {
  audit: Pick<Audit, "checked" | "vulnerable" | "notes">;
  /** What no lockfile holds, of this folder's or of one further up. */
  loose: DeclaredDep[];
  gaps: Gap[];
  /** The packages by the list they were found in. */
  where: (p: VulnerablePackage) => SafetyFile | undefined;
  dev: ReadonlySet<string>;
}

/** What the project calls its own packages: `private` ones by their scope too. */
interface Own { names: ReadonlySet<string>; scopes: ReadonlySet<string> }
async function ownNames(folders: readonly Folder[], t: Texts): Promise<Own> {
  const lists = folders.flatMap((x) => x.manifests).filter((f) => coreKindOf(f.path) === "npm").slice(0, NAMES_MAX);
  await t.load(lists);
  const all = Object.values(coreOf(lists, t)).map((e) => ({ name: typeof e.data.name === "string" ? e.data.name : "", hidden: e.data.private === true }));
  const scope = (n: string): string => (n.startsWith("@") ? n.slice(0, n.indexOf("/")) : "");
  return { names: new Set(all.map((x) => x.name).filter(Boolean)), scopes: new Set(all.filter((x) => x.hidden).map((x) => scope(x.name)).filter(Boolean)) };
}

async function lookAt(r: Run, folder: Folder, folders: readonly Folder[], t: Texts, own: Own): Promise<Looked> {
  await t.load([...folder.manifests, ...folder.locks]);
  const core = coreOf(folder.manifests, t);
  const declared = declaredDeps(core).filter((d) => !own.names.has(d.name));
  const gaps: Gap[] = [];

  // A folder with a lockfile of its own speaks for itself. One without is looked for in those further up, name by name.
  const loose: DeclaredDep[] = [];
  const locked = new Set(folder.locks.map((l) => lockEco(l.path)));
  for (const eco of ["npm", "PyPI"] as const) {
    let open = locked.has(eco) ? [] : declared.filter((d) => (d.ecosystem === "npm") === (eco === "npm"));
    for (const up of open.length ? above(folders, folder.dir, eco) : []) {
      await t.load([up]);
      const text = t.of(up.path);
      const names = new Set(text === null ? [] : readLock(up.path, text).map((p) => plain(eco, p.name)));
      open = open.filter((d) => !names.has(plain(eco, d.name)));
    }
    loose.push(...open);
  }

  // auditDeps goes by the name of a file, so a lockfile with the form of another is handed over under that one's name. Asked for npm and for Python apart: it reads
  // six lockfiles and has one limit for both.
  const ecoOf = (d: DeclaredDep): Ecosystem => (d.ecosystem === "npm" ? "npm" : "PyPI");
  const askFor = async (eco: Ecosystem): Promise<Audit> => {
    const from = new Map<string, SafetyFile>(folder.locks.filter((l) => lockEco(l.path) === eco).map((l) => [AS_POETRY.has(baseName(l.path).toLowerCase()) ? `${l.path}/poetry.lock` : l.path, l]));
    // Where a lockfile is there and could not be read, the lowest versions the list allows are asked about.
    const deps = locked.has(eco) ? declared.filter((d) => ecoOf(d) === eco) : loose.filter((d) => ecoOf(d) === eco);
    const brain = { status: async () => ({ structure: { lockfiles: [...from.keys()] } }), deps: async () => deps } as unknown as AuditBrain;
    const ask = (): Promise<Audit> => auditDeps(brain, async (path) => { const l = from.get(path); return l ? t.of(l.path) : null; }, { ...(r.deps.fetchFn ? { fetchFn: r.deps.fetchFn } : {}) });
    const first = await ask();
    r.signal.throwIfAborted();
    return first.checked ? first : ask();
  };
  const audits = [await askFor("npm"), await askFor("PyPI")];
  const audit = { checked: audits.every((x) => x.checked), vulnerable: audits.flatMap((x) => x.vulnerable), notes: audits.flatMap((x) => x.notes) };

  for (const l of folder.locks) {
    const text = t.of(l.path);
    if (text !== null && readLock(l.path, text).length) continue;
    // A lockfile of a project with no packages is empty and right.
    const eco = lockEco(l.path);
    const none = text !== null && !declared.some((d) => (d.ecosystem === "npm") === (eco === "npm")) && text.trim() !== "" && sound(l.path, text);
    if (!none) gaps.push({ code: "lock_unread", what: l.path, n: 1 });
  }
  if (audit.notes.some((n) => n.startsWith("capped:"))) gaps.push({ code: "deps_cap", what: folder.dir || baseName(folder.locks[0]?.path ?? folder.manifests[0]?.path ?? ""), n: 1 });

  const held = new Map<string, SafetyFile>();
  for (const l of folder.locks) { const text = t.of(l.path); if (text !== null) for (const p of readLock(l.path, text)) { const k = `${p.ecosystem}:${p.name}@${p.version}`; if (!held.has(k)) held.set(k, l); } }
  const runs = new Set<string>(), dev = new Set<string>();
  for (const e of Object.values(core)) if (e.kind === "npm") { for (const n of (e.data.deps as string[] | undefined) ?? []) runs.add(n); for (const n of (e.data.devDeps as string[] | undefined) ?? []) dev.add(n); }
  const where = (p: VulnerablePackage): SafetyFile | undefined =>
    held.get(`${p.ecosystem}:${p.name}@${p.version}`) ?? folder.manifests.find((m) => ECO[manifestKind(m.path)!] === p.ecosystem && lineOf(m.path, t.of(m.path) ?? "", p.name) > 0) ?? folder.manifests[0];
  return { audit, loose, gaps, where, dev: new Set([...dev].filter((n) => !runs.has(n))) };
}

/** Whether the text is at least what the file's name says. */
function sound(path: string, text: string): boolean {
  if (!/\.json$|^pipfile\.lock$/i.test(baseName(path))) return /^(?:#|lockfileVersion|__metadata|version|\[|package = \[)/m.test(text);
  try { const j: unknown = JSON.parse(text); return typeof j === "object" && j !== null; } catch { return false; }
}

// ------------------------------------------------------------------ findings

const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** The line a package stands on in a list or a lockfile, or 0. */
function lineOf(path: string, text: string, name: string, version = ""): number {
  const pip = /^(?:poetry|uv|pdm|pipfile)\.lock$|\.txt$|\.toml$|^pipfile$/i.test(baseName(path));
  const n = pip ? esc(name).replace(/[-_]|\\\./g, "[-_.]") : esc(name);
  const entry = new RegExp(`(?:^|["'\\s/,\\[])${n}(?=["'\\s@:/=<>~!^;,\\[(]|$)`, pip ? "i" : "");
  const lines = text.split("\n");
  let first = 0;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i]!.length > 5_000 || !entry.test(lines[i]!)) continue;
    first ||= i + 1;
    if (!version || lines.slice(i, i + 4).some((l) => l.length < 5_000 && l.includes(version))) return i + 1;
  }
  return first;
}

const rank = (s: string): number => { const i = SEVERITY_ORDER.indexOf(s as Vuln["severity"]); return i < 0 ? SEVERITY_ORDER.length : i; };
const NAMED = /^(?:@[\w.-]{1,100}\/)?[\w.-]{1,150}$/;

/** The details auditDeps had no room for, and the advisories it cut from a package with many. Returns how many are still without. */
async function details(r: Run, found: VulnerablePackage[]): Promise<number> {
  const o = r.deps.fetchFn ? { fetchFn: r.deps.fetchFn } : {};
  const bare = (v: Vuln): boolean => v.severity === "unknown" && !v.summary;
  for (const p of found.filter((x) => x.vulns.length >= 10).slice(0, 50)) {
    r.signal.throwIfAborted();
    const all = await queryOsv(p.name, p.ecosystem, p.version, o).catch(() => null);
    if (all && all.length >= p.vulns.length) p.vulns = all;
  }
  const due = [...new Set(found.flatMap((p) => p.vulns.filter(bare).map((v) => v.id)))];
  const got = new Map<string, Awaited<ReturnType<typeof fetchRecord>>>();
  const ids = due.slice(0, RECORDS_MORE);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, ids.length) }, async () => {
    while (next < ids.length) { r.signal.throwIfAborted(); const id = ids[next++]!; const rec = await fetchRecord(id, o).catch(() => null); if (rec) got.set(id, rec); }
  }));
  for (const p of found) {
    p.vulns = p.vulns.map((v) => { const rec = bare(v) ? got.get(v.id) : undefined; return (rec && vulnOf(rec, p.name, p.version)) ?? v; }).sort((a, b) => rank(a.severity) - rank(b.severity) || (a.id < b.id ? -1 : 1));
    p.severity = p.vulns[0]?.severity ?? p.severity;
    const fixes = p.vulns.map((v) => v.fixed).filter((x): x is string => !!x).sort(compareVersions);
    // A version that closes only some of them is not the way out.
    if (p.vulns.length && fixes.length === p.vulns.length) p.fixedIn = fixes.at(-1)!; else delete p.fixedIn;
  }
  return due.length - got.size;
}

/** One finding for a package, whatever number of its versions stand in the list: all of them have to go up. */
function known(all: readonly VulnerablePackage[], f: SafetyFile, text: string, o: { sure: boolean; dev: boolean; lists: readonly string[] }): NewFinding {
  const list = [...all].sort((a, b) => compareVersions(a.version, b.version));
  const worst = [...list].sort((a, b) => rank(a.severity) - rank(b.severity))[0]!;
  const name = NAMED.test(worst.name) ? worst.name : worst.name.replace(/[^\w@./-]/g, "?").slice(0, 100);
  const low = list[0]!;
  const to = list.every((p) => p.fixedIn) ? list.map((p) => p.fixedIn!).sort(compareVersions).at(-1)! : "";
  const pack: Pack = { eco: worst.ecosystem === "npm" ? "npm" : "pypi", name, from: low.version, to };
  const byHand = notOurs(pack);
  const vulns = [...new Map(list.flatMap((p) => p.vulns).map((v) => [v.id, v])).values()].sort((a, b) => rank(a.severity) - rank(b.severity));
  const says = vulns.find((v) => v.summary)?.summary ?? "";
  const about = says && !givesOrders(says) ? `${oneLine(maskText(says), 160)}. ` : "";
  const line = lineOf(f.path, text, worst.name, low.version);
  const ids = vulns.slice(0, 5).map((v) => v.id.replace(/[^\w.-]/g, "")).join(", ");
  const words = CLASSES["dep.known"];
  return {
    fp: fpOf({ cls: "dep.known", path: f.path, hash: `${worst.ecosystem}:${plain(worst.ecosystem, worst.name)}` }), cls: "dep.known",
    severity: severityOf({ cls: "dep.known", reach: "anyone", gain: words.gain, by: "rule", osv: worst.severity, dev: o.dev, aside: isTestPath(f.path) }), confidence: o.sure ? "confirmed" : "likely",
    reach: o.dev ? "insider" : "anyone", gain: words.gain, path: f.path, line, lineTo: line, blobSha: f.blobSha, spanHash: "", title: `${words.words}: ${name}`.slice(0, 90),
    how: `${about}The hole is published, and so is how it is used. Whether it can be used here depends on whether the project calls that part of the package.`.slice(0, 700),
    impact: worst.severity === "unknown" ? "How bad it is, is not known." : `Those who keep the list of known holes call it ${worst.severity}.${o.dev ? " It is only used while developing." : ""}`,
    evidence: `${low.version} is ${o.sure ? "the version" : "the lowest version the project allows"} of ${name}${list.length > 1 ? `, and ${list.length - 1} more of its versions are in use` : ""}. Known holes: ${ids}${vulns.length > 5 ? ` and ${vulns.length - 5} more` : ""}.${worst.severity === "unknown" ? " How bad is not known." : ""}${o.sure ? "" : " No lockfile says which one is installed."}`.slice(0, 400),
    fix: to ? `Bring it up to ${to} or later.` : "There is no version yet that closes all of it. Use another package, or stay away from the part with the hole.",
    must: "No version of this package with a known hole is installed.", trail: [], touches: [...new Set([f.path, ...o.lists])].slice(0, 6), by: "rule", rule: `${worst.ecosystem}:${name}`,
    who: byHand ? "person" : "xode", steps: byHand ? [byHand, ...handSteps(pack, f.path)] : [],
  };
}

const REGISTRY_FILES = new Set([".npmrc", ".yarnrc", ".yarnrc.yml", "bunfig.toml"]);
/** Whether a registry is named for this scope in one of the settings files. */
const pinned = (scope: string, text: string): boolean => new RegExp(`${esc(scope)}:registry\\b|(?:^|\\n)\\s{0,20}["']?@?${esc(scope.slice(1))}["']?\\s{0,5}[:=]`).test(text);

/** What takes more than one file to see: a list with no lockfile, and a private scope that any registry may answer for. */
async function taken(folder: Folder, files: readonly SafetyFile[], seen: Looked, t: Texts, own: Own): Promise<NewFinding[]> {
  const out: NewFinding[] = [];
  const person = (f: NewFinding, steps: string[]): void => { out.push({ ...f, who: "person", steps, touches: [] }); };
  const place = (f: SafetyFile, line: number) => ({ path: f.path, text: t.of(f.path) ?? "", blobSha: f.blobSha, line: Math.max(1, line) });
  const at = folder.dir ? `In ${folder.dir}: ` : "Run: ";
  const beside = files.filter((f) => dirName(f.path) === folder.dir).map((f) => baseName(f.path).toLowerCase());

  const list = folder.manifests.find((f) => baseName(f.path) === "package.json");
  if (list && seen.loose.some((d) => d.ecosystem === "npm") && !beside.some((b) => UNSUPPORTED[b] === "bun" || UNSUPPORTED[b] === "deno")) {
    person(findingOf({ id: "dep.no-lock", cls: "dep.loose", what: "No lockfile stands beside this list, so every install may take other versions", fix: "Make a lockfile and commit it." },
      place(list, lineOf(list.path, t.of(list.path) ?? "", seen.loose.find((d) => d.ecosystem === "npm")!.name)), { aside: isTestPath(list.path) }), [`${at}npm install --package-lock-only`, "Commit the package-lock.json it makes, and install with npm ci from then on."]);
  }
  const py = folder.manifests.find((f) => /^(?:pyproject\.toml|pipfile)$/i.test(baseName(f.path)));
  if (py && seen.loose.some((d) => d.ecosystem === "pypi") && !folder.manifests.some((f) => manifestKind(f.path) === "requirements")) {
    const tool = /^pipfile$/i.test(baseName(py.path)) ? "pipenv lock" : /\[tool\.poetry\]/.test(t.of(py.path) ?? "") ? "poetry lock" : "uv lock";
    person(findingOf({ id: "dep.no-lock", cls: "dep.loose", what: "No lockfile stands beside this list, so every install may take other versions", fix: "Make a lockfile and commit it." },
      place(py, lineOf(py.path, t.of(py.path) ?? "", seen.loose.find((d) => d.ecosystem === "pypi")!.name)), { aside: isTestPath(py.path) }), [`${at}${tool}`, "Commit the lockfile it makes, and install from it."]);
  }

  // A scope the project's own hidden packages use, and a package of it that is none of them: the public registry must never be asked for it.
  const said = list ? declaredDeps(coreOf([list], t)).map((d) => d.name).filter((n) => n.startsWith("@") && own.scopes.has(n.slice(0, n.indexOf("/"))) && !own.names.has(n)) : [];
  if (list && said.length) {
    const near = files.filter((f) => REGISTRY_FILES.has(baseName(f.path)) && (dirName(f.path) === "" || folder.dir === dirName(f.path) || folder.dir.startsWith(`${dirName(f.path)}/`)));
    await t.load(near);
    const locks = folder.locks.map((l) => t.of(l.path) ?? "").join("\n");
    for (const scope of new Set(said.map((n) => n.slice(0, n.indexOf("/"))))) {
      const name = said.find((n) => n.startsWith(`${scope}/`))!;
      // A lockfile that takes it from the public registry shows that it is public.
      if (near.some((f) => pinned(scope, t.of(f.path) ?? "")) || locks.includes(`https://registry.npmjs.org/${name}/`)) continue;
      const tag = /^@[\w.-]{1,100}$/.test(scope) ? scope : "@your-scope";
      person(findingOf({ id: "dep.scope", cls: "dep.loose", what: `Packages of ${tag} are the project's own, and no registry is named for them: a stranger's package of the same name could be taken instead`, fix: "Name the registry for this scope in .npmrc." },
        place(list, lineOf(list.path, t.of(list.path) ?? "", name))), [`Add this line to ${folder.dir ? `${folder.dir}/` : ""}.npmrc, with the address of your own registry: ${tag}:registry=https://registry.example.com/`, "Hold the scope's name on the public registry too, so that nobody else can take it."]);
    }
  }
  return out;
}

/**
 * One folder's packages. `at`: which folder; `next`: the one after it, or null. The first call also says which lists nobody here can read. When the list of
 * advisories does not answer twice, the folders that are left are not tried: it is said once, for all of them.
 */
export async function sweepDeps(r: Run, rd: RepoReader, files: readonly SafetyFile[], at: number): Promise<{ found: NewFinding[]; mark: WholeMark; gaps: Gap[]; next: number | null }> {
  const folders = foldersOf(files);
  const gaps: Gap[] = at === 0 ? unsupported(files) : [];
  const found: NewFinding[] = [];
  let next: number | null = null;
  const folder = folders[at];
  if (folder) {
    r.signal.throwIfAborted();
    const t = new Texts(rd);
    const own = await ownNames(folders, t);
    const seen = await lookAt(r, folder, folders, t, own);
    gaps.push(...seen.gaps);
    found.push(...await taken(folder, files, seen, t, own));
    next = at + 1 < folders.length ? at + 1 : null;
    if (!seen.audit.checked) {
      gaps.push({ code: "deps_unreachable", what: "", n: folders.length - at });
      next = null;
    } else {
      const left = await details(r, seen.audit.vulnerable);
      if (left > 0) gaps.push({ code: "deps_cap", what: folder.dir || baseName(folder.locks[0]?.path ?? folder.manifests[0]!.path), n: left });
      const lists = folder.manifests.map((f) => f.path);
      const groups = new Map<string, { f: SafetyFile; list: VulnerablePackage[] }>();
      for (const p of seen.audit.vulnerable) {
        const f = seen.where(p);
        if (!f) continue;
        const k = `${f.path}\0${p.ecosystem}:${plain(p.ecosystem, p.name)}`;
        const g = groups.get(k) ?? { f, list: [] };
        g.list.push(p);
        groups.set(k, g);
      }
      for (const { f, list } of groups.values()) {
        const text = t.of(f.path) ?? "";
        const sure = !!lockEco(f.path) || list.every((p) => exact(text, p));
        found.push(known(list, f, text, { sure, dev: list.every((p) => p.dev || (!lockEco(f.path) && seen.dev.has(p.name))), lists }));
      }
    }
  }
  const why = gaps[0]?.code;
  const mark: WholeMark = why ? { state: "gap", why, n: Math.min(at + 1, folders.length) } : !folders.length ? { state: "na" } : { state: next === null ? "looked" : "open", n: at + 1 };
  return { found, mark, gaps, next };
}

/** `flask==3.0.0`, `"lodash": "4.17.15"`: a list that names one version is as good as a lockfile for it. */
const exact = (text: string, p: VulnerablePackage): boolean => {
  const n = esc(p.name).replace(/[-_]|\\\./g, "[-_.]");
  return new RegExp(`(?:^|["'\\s])${n}(?:\\[[^\\]\\n]{0,80}\\])?(?:\\s{0,5}==\\s{0,5}|["']\\s{0,5}[:=]\\s{0,5}["']={0,2})${esc(p.version)}(?![\\w.])`, "im").test(text);
};

/**
 * The packages with a known hole at another commit, as "npm:lodash", for the re-check. It throws when that cannot be said for certain (nobody answered, or a
 * lockfile cannot be read): a package that merely was not seen must not look mended.
 */
export async function depsAt(r: Run, rd: RepoReader, files: readonly SafetyFile[]): Promise<Set<string>> {
  const folders = foldersOf(files);
  const t = new Texts(rd);
  await t.load(folders.flatMap((x) => [...x.manifests, ...x.locks]));
  const own = await ownNames(folders, t);
  const out = new Set<string>();
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, folders.length) }, async () => {
    while (next < folders.length) {
      r.signal.throwIfAborted();
      const seen = await lookAt(r, folders[next++]!, folders, t, own);
      if (!seen.audit.checked) throw new Error("The list of known holes did not answer.");
      if (seen.gaps.some((g) => g.code === "lock_unread")) throw new Error("A lockfile could not be read.");
      for (const p of seen.audit.vulnerable) out.add(`${p.ecosystem}:${p.name}`);
    }
  }));
  return out;
}
