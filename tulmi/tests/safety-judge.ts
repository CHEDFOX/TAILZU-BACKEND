/**
 * ONE FINDING, ITS FILES BEFORE AND AFTER A FIX, AND A READER WHO SAYS WHAT A TEST WANTS (src/code/safety/closure.ts): for the tests of what counts as closed.
 */
import { ConnectorError } from "../src/connectors/state.js";
import type { RecheckInput, SafetyAsked } from "../src/code/safety/ask.js";
import { diffOf } from "../src/code/safety/changed.js";
import { closureOf, type ClosureInput } from "../src/code/safety/closure.js";
import { holdsKey } from "../src/code/safety/keys.js";
import type { RepoReader } from "../src/code/safety/read.js";
import type { RecheckReply } from "../src/code/safety/replies.js";
import type { Closure, NewFinding, SafetyFinding } from "../src/code/safety/types.js";

export type Files = Record<string, string>;
export const readerOfFiles = (sha: string, files: Files): RepoReader => ({
  repo: {}, sha, signal: new AbortController().signal,
  github: { readFile: async (_r: unknown, _s: string, path: string) => { if (files[path] === undefined) throw new ConnectorError("not_found", "no"); return { text: files[path] }; } },
}) as unknown as RepoReader;

/** A project's own sign-in: whoever goes by it has an id. */
export const SIGN_IN = 'import { sessionOf } from "./sessions";\n\nexport async function signedIn(req: any, res: any, next: any) {\n  const uid = await sessionOf(req.headers.cookie);\n  if (!uid) return res.status(401).end();\n  req.user = { id: uid };\n  next();\n}\n';
/** Clients made by a driver that sends the values apart from the text. */
export const PG = 'import pg from "pg";\n\nexport const db = new pg.Pool();\n', PSYCOPG = 'import psycopg2\n\nconn = psycopg2.connect("dbname=app")\ncur = conn.cursor()\n';

export type Said = Partial<RecheckReply> | ((i: RecheckInput) => Partial<RecheckReply>);
/** What the readers were asked, since the last `judge`. */
export const asks: RecheckInput[] = [];
export const says = (r: Said, model = "google/gemini") => async (i: RecheckInput): Promise<SafetyAsked<RecheckReply>> => {
  asks.push(i);
  return { ok: true, value: { why: "ok", verdict: "closed", ...(typeof r === "function" ? r(i) : r) } as RecheckReply, model, paise: 1 };
};
export function judge(f: NewFinding, was: Files, is: Files, said: Said | null, over: Partial<ClosureInput> = {}): Promise<Closure> {
  asks.length = 0;
  const changed = new Map([...new Set([...Object.keys(was), ...Object.keys(is)])].filter((p) => was[p] !== is[p]).map((p) => [p, diffOf(was[p] ?? null, is[p] ?? null).added] as const));
  return closureOf({
    finding: { also: [], ...f, runId: "r", no: 1, status: "fixing", why: "", closure: null } as SafetyFinding, rd: readerOfFiles("new", is), before: readerOfFiles("old", was), changed, writer: "z-ai/glm", ask: said ? says(said) : null, second: () => (said ? says(said, "openai/gpt") : null), now: 1,
    exists: async (p) => is[p] !== undefined, near: () => Object.keys(was), search: async (v) => ({ at: Object.keys(is).find((p) => holdsKey(is[p]!, v)) ?? null, all: true }), ...over,
  });
}
/** The lines a fix wrote, each as a reader would point at it. */
export const written = (was: Files, is: Files): Array<{ path: string; line: number; quote: string }> =>
  Object.keys(is).filter((p) => was[p] !== is[p]).flatMap((path) => [...diffOf(was[path] ?? null, is[path]!).added].map((line) => ({ path, line, quote: is[path]!.split("\n")[line - 1]!.trim() }))).filter((g) => g.quote);
