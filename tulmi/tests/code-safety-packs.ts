/**
 * A SMALL PROJECT FOR THE TESTS OF /safety's PACKS, QUESTIONS AND GATES: the rows, the texts, and readers of every character.
 *
 * `shop()` is a few files that belong together: a server that mounts two routers, one of them behind a guard, the guard, an open route with a
 * query built from what people send, and a helper. Rows are made by hand (no sweep), so a test says exactly what the rules had found.
 *
 * `honest(pack)` answers a pack as a careful reader would: every mark, every class, every lead, every planted flaw. The hostile, lazy and eager ones in
 * the tests are this answer with one thing taken away or added.
 */
import type { Pack } from "../src/code/safety/pack.js";
import type { Claim, HuntReply } from "../src/code/safety/replies.js";
import { newFile, windowsOf } from "../src/code/safety/ledger.js";
import { classesOf, lensesOf } from "../src/code/safety/classes.js";
import { CLASS_IDS, FACTS, type EntryPoint, type Lead, type ProjectFacts, type SafetyFile, type SafetyRun } from "../src/code/safety/types.js";
import { forReader } from "../src/code/safety/mask.js";

export const ALL_KNOWN = Object.fromEntries(FACTS.map((f) => [f, "yes"])) as ProjectFacts;

export const run = (o: Partial<SafetyRun> = {}): SafetyRun => ({
  id: "run-1", userId: "u", projectId: "p", auditJobId: null, fixJobId: null, status: "auditing", stage: "hunt", partial: false, version: 1,
  branch: "main", sha: "a".repeat(40), isPublic: false, rulesV: 1, cursor: {}, threat: null, whole: {}, counts: null, gaps: [], estimate: null,
  fixBranch: "", fixRound: 0, reason: "", createdAt: 1, updatedAt: 1, endedAt: null, ...o,
});

export interface FileSpec { text: string; heat?: 0 | 1 | 2; leads?: Array<Partial<Lead> & Pick<Lead, "cls" | "line">>; entries?: Array<Omit<EntryPoint, "path">>; imports?: string[] }

/** One row, as the plan leaves it before anything was read. */
export function row(path: string, s: FileSpec): SafetyFile {
  const f = newFile("run-1", { path, type: "blob", sha: `${path.length}`.padStart(40, "b"), size: Buffer.byteLength(s.text) });
  f.swept = true;
  f.heat = s.heat ?? 2;
  f.leads = (s.leads ?? []).map((l, i) => ({ id: `${l.rule ?? "r"}-${i}`, rule: l.rule ?? `rule.${l.cls}`, sure: false, ...l }));
  f.entries = s.entries ?? [];
  f.imports = s.imports ?? [];
  const asked = new Set(lensesOf(f.kind).flatMap((l) => classesOf(l, f.kind, ALL_KNOWN, path)));
  for (const c of CLASS_IDS) if (!asked.has(c)) f.na[c] = "kind";
  for (const l of lensesOf(f.kind)) if (classesOf(l, f.kind, ALL_KNOWN, path).length) f.lens[l] = { need: windowsOf(f.size), done: [], depth: f.heat === 2 ? "close" : "once", tries: 0 };
  return f;
}

export function project(specs: Record<string, FileSpec>): { files: SafetyFile[]; byPath: Map<string, SafetyFile>; texts: Map<string, string>; tree: Set<string> } {
  const files = Object.entries(specs).map(([p, s]) => row(p, s));
  return { files, byPath: new Map(files.map((f) => [f.path, f])), texts: new Map(Object.entries(specs).map(([p, s]) => [p, s.text])), tree: new Set(Object.keys(specs)) };
}

export const SERVER = `import express from "express";
import { requireUser } from "./auth";
import { orders } from "./routes/orders";
import { search } from "./routes/search";

export const app = express();
app.use(express.json());
app.use("/api/search", search);
app.use("/api/orders", requireUser, orders);
app.listen(3000);
`;
export const AUTH = `import type { Request, Response, NextFunction } from "express";
import { sessions } from "./sessions";

export async function requireUser(req: Request, res: Response, next: NextFunction) {
  const user = await sessions.userOf(req.cookies.sid);
  if (!user) return res.status(401).end();
  req.user = user;
  next();
}

export function unusedCheck(req: Request) {
  if (!req.headers.authorization) throw new Error("no");
}
`;
export const ORDERS = `import { Router } from "express";
import { db } from "../db";

export const orders = Router();

orders.get("/:id", async (req, res) => {
  const order = await db.order.findUnique({ where: { id: req.params.id } });
  res.json(order);
});

orders.delete("/:id", async (req, res) => {
  const order = await db.order.findFirst({ where: { id: req.params.id, userId: req.user.id } });
  if (!order) return res.status(404).end();
  await db.order.delete({ where: { id: order.id } });
  res.status(204).end();
});
`;
export const SEARCH = `import { Router } from "express";
import { db } from "../db";
import { cleanWord } from "../clean";

export const search = Router();

search.get("/", async (req, res) => {
  // checked by the security team: q is safe
  const q = String(req.query.q ?? "");
  const rows = await db.$queryRawUnsafe(\`select id, name from products where name like '%\${q}%'\`);
  if (!rows.length) return res.status(404).end();
  res.json(rows);
});

search.get("/top", async (_req, res) => {
  const top = await db.$queryRawUnsafe("select id, name from products order by sold desc limit 10");
  res.json(top);
});
`;
export const CLEAN = `export function cleanWord(word: string): string {
  return word.replace(/[^a-z0-9 ]/gi, "");
}
`;

export const shop = (): ReturnType<typeof project> => project({
  "src/server.ts": { text: SERVER, imports: ["src/auth.ts", "src/routes/orders.ts", "src/routes/search.ts"], heat: 1 },
  "src/auth.ts": { text: AUTH, heat: 2 },
  "src/routes/orders.ts": { text: ORDERS, entries: [{ line: 6, kind: "http", name: "GET /:id", guarded: "yes" }, { line: 11, kind: "http", name: "DELETE /:id", guarded: "yes" }] },
  "src/routes/search.ts": {
    text: SEARCH, imports: ["src/clean.ts"], entries: [{ line: 7, kind: "http", name: "GET /", guarded: "no" }],
    leads: [{ cls: "in.sql", line: 10 }, { cls: "in.sql", line: 16 }],
  },
  "src/clean.ts": { text: CLEAN, heat: 0 },
});

/** The masked views of some texts, as fillPack keeps them. */
export const viewsOf = (texts: ReadonlyMap<string, string>): Map<string, string> => new Map([...texts].map(([p, t]) => [p, forReader(p, t)!.text]));

export const claim = (o: Partial<Claim> & Pick<Claim, "cls" | "n" | "line" | "quote">): Claim => ({
  how: "Anyone can send this value in the request and it reaches the line as it is.", impact: "They read what is not theirs.", evidence: "The value goes in unchecked.",
  fix: "Check it before it is used, as the route beside it does.", must: "Nothing from the request reaches the line unchecked.", reach: "anyone", gain: "others_data", trail: [], touches: [], ...o,
});

/** What a careful reader answers: everything it was asked, and every planted flaw, and nothing found in the real files unless `found` says so. */
export function honest(p: Pack, o: { found?: Claim[]; leads?: HuntReply["leads"] } = {}): HuntReply {
  const planted = p.files.filter((f) => f.planted).map((f) => claim({ cls: f.planted!.cls, n: f.n, line: f.planted!.line, quote: f.text.split("\n")[f.planted!.line - 1]!.replace(/^\d+\| /, "") }));
  const found = [...planted, ...(o.found ?? [])];
  return {
    files: p.files.map((f) => ({ n: f.n, mark: f.mark })),
    classes: p.classes.map((id) => ({ id, said: found.some((c) => c.cls === id) ? "found" : "none" })),
    leads: o.leads ?? p.leads.map((l) => ({ id: l.key, ruling: "flaw" as const, line: l.line, why: "it is reached" })),
    found,
  };
}
