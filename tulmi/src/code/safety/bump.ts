/**
 * A PACKAGE BROUGHT UP TO A VERSION WITHOUT THE KNOWN HOLE, BY CODE (docs/code-safety.md): which package a finding is about, the command that does it, and
 * whether it was done. A model never edits a lockfile: it cannot, and the tool that wrote the file can.
 *
 * A name and a version come from advisories and from the repo, and end in a command, so both are held to the plainest form there is, and what does not fit is
 * the person's. A jump to a new major version is theirs too: what it breaks, no check here can promise.
 *
 * Pure: a finding and texts in, words and texts out.
 */
import { baseName, dirName } from "../project/lang.js";
import { parseLockfile } from "../resources/lockfiles.js";
import { compareVersions, parseVersion } from "../resources/semver.js";
import type { SafetyFinding } from "./types.js";

export interface Pack { eco: "npm" | "pypi"; name: string; from: string; to: string }

const NAME = /^(@[a-z0-9._-]+\/)?[a-z0-9._-]+$/i;
const VERSION = /^\d{1,6}(?:\.\d{1,9}){1,3}$/;
const VERSIONS = /(?<![\w.-])v?(\d{1,6}(?:\.\d{1,9}){1,3})(?![\w-]|\.\d)/g;
const SAFE_DIR = /^[\w@.\-/ ]{0,200}$/;

/** The package a finding is about (sweep/deps.ts): its rule holds "npm:<name>" or "PyPI:<name>", its evidence the version that is there, its fix the one that has no hole. */
export function packageOf(f: Pick<SafetyFinding, "rule" | "evidence" | "fix">): Pack | null {
  const m = /(?:^|[^a-z])(npm|pypi):((?:@[A-Za-z0-9._-]+\/)?[A-Za-z0-9._-]+)/i.exec(f.rule ?? "");
  if (!m) return null;
  const eco = m[1]!.toLowerCase() as Pack["eco"];
  // A version inside the package's own name ("log4js-1.2") is not its version.
  const versions = (s: string): string[] => [...s.split(m[2]!).join(" ").matchAll(VERSIONS)].map((v) => v[1]!);
  return { eco, name: m[2]!, from: versions(f.evidence)[0] ?? "", to: versions(f.fix).at(-1) ?? "" };
}

/** "npm:lodash", as depsAt names it, whatever its letters. */
export const packKey = (p: Pick<Pack, "eco" | "name">): string => `${p.eco}:${p.eco === "pypi" ? p.name.toLowerCase().replace(/[_.]+/g, "-") : p.name.toLowerCase()}`;
export const sameKey = (key: string): string => { const at = key.indexOf(":"); return packKey({ eco: key.slice(0, at).toLowerCase() === "pypi" ? "pypi" : "npm", name: key.slice(at + 1) }); };

/** Why code may not do this one, in words for the person; null: it may. */
export function notOurs(p: Pack): string | null {
  if (!VERSION.test(p.to)) return "There is no version yet without this hole.";
  const a = parseVersion(p.from), b = parseVersion(p.to);
  if (!NAME.test(p.name) || p.name.startsWith("-") || !b) return "This package has to be updated by hand.";
  // Below 1.0 a minor version may break things as a major one does.
  if (a && (a.major !== b.major || (a.major === 0 && a.minor !== b.minor))) return `The version without this hole, ${p.to}, may work differently from the one you have.`;
  return null;
}

const quote = (s: string): string => `'${s.replace(/'/g, `'\\''`)}'`;
const within = (dir: string, cmd: string): string => (dir ? `(cd ${quote(dir)} && ${cmd})` : cmd);

/** What the project's own package.json says of a package: a runtime or a dev dependency of it, or none of its own (another package brings it). */
function standing(manifest: string | null, name: string): "runtime" | "dev" | null {
  try {
    const j = JSON.parse(manifest ?? "") as Record<string, Record<string, unknown> | undefined>;
    if (j.devDependencies?.[name] !== undefined && j.dependencies?.[name] === undefined) return "dev";
    return [j.dependencies, j.optionalDependencies].some((d) => d?.[name] !== undefined) ? "runtime" : null;
  } catch { return null; }
}

/** The command that brings a package up in this lockfile; null: there is none that does only that. */
export function bumpCommand(lock: string, manifest: string | null, p: Pack): string | null {
  const dir = dirName(lock);
  if (notOurs(p) || p.eco !== "npm" || !SAFE_DIR.test(dir) || dir.split("/").includes("..")) return null;
  const own = standing(manifest, p.name);
  switch (baseName(lock)) {
    case "package-lock.json": case "npm-shrinkwrap.json":
      return within(dir, own ? `npm install --package-lock-only --ignore-scripts ${p.name}@${p.to}` : `npm update ${p.name} --package-lock-only --ignore-scripts`);
    case "pnpm-lock.yaml":
      return own ? within(dir, `pnpm add --lockfile-only --ignore-scripts${own === "dev" ? " --save-dev" : ""} ${p.name}@${p.to}`) : null;
    default: return null;
  }
}

/** Whether every copy of the package in this lockfile is at the version without the hole, or above it. False when it is not in there: then nobody can say. */
export function isUp(lock: string, text: string, p: Pack): boolean {
  const own = (parseLockfile(lock, text) ?? []).filter((x) => packKey({ eco: p.eco, name: x.name }) === packKey(p));
  return own.length > 0 && own.every((x) => compareVersions(x.version, p.to) >= 0);
}

/** A pinned package in a requirements file at its new version; null when it is not pinned there. */
export function bumpRequirement(text: string, p: Pack): string | null {
  if (p.eco !== "pypi" || notOurs(p)) return null;
  let done = false;
  const out = text.split("\n").map((l) => {
    const m = /^(\s*)([A-Za-z0-9][A-Za-z0-9._-]*)(\[[^\]]*\])?(\s*==\s*)([\w.+!-]+)(.*)$/.exec(l);
    if (!m || packKey({ eco: "pypi", name: m[2]! }) !== packKey(p)) return l;
    // A line with the hash of the old file, or one that goes on below, is not ours to rewrite.
    if (/--hash|\\\s*$/.test(m[6]!)) return l;
    done = true;
    return `${m[1]}${m[2]}${m[3] ?? ""}${m[4]}${p.to}${m[6]}`;
  });
  return done ? out.join("\n") : null;
}

export const isRequirements = (path: string): boolean => /^requirements[\w.-]*\.txt$/i.test(baseName(path));

/** What the person does themselves. */
export function handSteps(p: Pack | null, path: string): string[] {
  if (!p || !NAME.test(p.name) || !VERSION.test(p.to)) return ["Look at the package's own page for a version without this hole, or for another package that does the same."];
  const dir = dirName(path);
  const cmd = p.eco === "pypi" ? `pip install ${p.name}==${p.to}` : baseName(path) === "pnpm-lock.yaml" ? `pnpm add ${p.name}@${p.to}` : baseName(path) === "yarn.lock" ? `yarn add ${p.name}@${p.to}` : `npm install ${p.name}@${p.to}`;
  return [`${dir ? `In ${dir}: ` : "Run: "}${cmd}`, "Run your tests afterwards, and commit what it changed."];
}
