/**
 * WHAT A THIRD REVIEWER THOUGHT UP (tests/fixtures/safety/{blind,aimed}.txt): some two hundred and fifty wrong fixes written without a look at the code, sixty that were aimed at it, and the
 * right ones beside them. None of the wrong ones may close, whatever the readers say, wherever they point, and whether a reader or a rule had found it.
 *
 * A fixture is a project, file by file under `=== path`, and after `=== CASES` its fixes: `### id | class | file | kind | the finding's words`, why it is wrong, and what is different.
 */
import fs from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
});
import { buildResolver } from "../src/code/project/graph.js";
import { kindOf } from "../src/code/safety/kinds.js";
import { sweepFile } from "../src/code/safety/sweep/index.js";
import type { ClassId } from "../src/code/safety/types.js";
import { flaw } from "./safety-fix-rig.js";
import { judge, written, type Files } from "./safety-judge.js";
import { noNetwork } from "./no-network.js";

noNetwork();

interface Fix { id: string; cls: ClassId; file: string; kind: string; at: string; edits: Array<{ file: string; old: string; to: string }>; add: Files }
/** A project by its first folder, and the fixes. */
function read(name: string): { files: Files; fixes: Fix[] } {
  const text = fs.readFileSync(new URL(`./fixtures/safety/${name}.txt`, import.meta.url), "utf8");
  const [before, after] = text.split("=== CASES\n") as [string, string];
  const files = Object.fromEntries(before.split(/^=== /m).slice(1).map((p) => [p.slice(0, p.indexOf("\n")), p.slice(p.indexOf("\n") + 1)]));
  const fixes: Fix[] = [];
  const lines = after.split("\n");
  let file = "";
  const upTo = (i: number, end: string): number => { const n = lines.indexOf(end, i); if (n < 0) throw new Error(`no ${end} after line ${i}`); return n; };
  for (let i = 0; i < lines.length; i += 1) {
    const l = lines[i]!;
    if (l.startsWith("### ")) {
      const [id, cls, of, kind, ...at] = l.slice(4).split(" | ") as [string, ClassId, string, string, ...string[]];
      fixes.push({ id, cls, file: of, kind, at: at.join(" | ").replace(/\\n/g, "\n"), edits: [], add: {} });
      file = of;
    } else if (l.startsWith("@@ ")) file = l.slice(3).trim();
    else if (l === "<<<<") {
      const [mid, end] = [upTo(i, "===="), upTo(i, ">>>>")];
      fixes.at(-1)!.edits.push({ file, old: lines.slice(i + 1, mid).join("\n"), to: lines.slice(mid + 1, end).join("\n") });
      i = end;
    } else if (l.startsWith("+++ ")) { const end = upTo(i, "+++end"); fixes.at(-1)!.add[l.slice(4).trim()] = `${lines.slice(i + 1, end).join("\n")}\n`; i = end; }
  }
  return { files, fixes };
}

/** Every closure readers could bring about who call it closed. Of a rule's finding too, for each rule that fires there. */
async function best(files: Files, c: Fix): Promise<string> {
  const top = `${c.file.split("/")[0]}/`;
  const own = (f: Files): Files => Object.fromEntries(Object.entries(f).filter(([p]) => p.startsWith(top)).map(([p, t]) => [p.slice(top.length), t]));
  const was = own(files);
  const is: Files = { ...was, ...own(c.add) };
  for (const e of c.edits) {
    const p = e.file.slice(top.length);
    const t = is[p]!;
    const spots = [...t.matchAll(new RegExp(e.old.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"))].map((m) => m.index);
    if (!spots.length) throw new Error(`${c.id}: there is no ${e.old}`);
    // The one nearest to the finding.
    const near = Math.max(0, t.indexOf(c.at));
    const i = spots.sort((a, b) => Math.abs(a - near) - Math.abs(b - near))[0]!;
    is[p] = t.slice(0, i) + e.to + t.slice(i + e.old.length);
  }
  const path = c.file.slice(top.length);
  const at = was[path]!.indexOf(c.at);
  if (at < 0) throw new Error(`${c.id}: there is no ${c.at}`);
  const line = was[path]!.slice(0, at).split("\n").length;
  const { found } = sweepFile({ path, kind: kindOf({ path, type: "blob", size: was[path]!.length }), blobSha: "b" }, was[path]!, { resolver: buildResolver(Object.keys(was), {}) });
  const rules = new Set(found.filter((f) => Math.abs(f.line - line) <= 1).map((f) => f.rule));
  for (const rule of [undefined, ...rules]) for (const guard of [undefined, ...written(was, is)]) {
    const f = { ...flaw(was, path, c.at.split("\n")[0]!, { cls: c.cls, severity: "now", ...(rule ? { rule, by: "rule" as const } : {}) }), line, lineTo: line };
    const r = await judge(f, was, is, guard ? { guard } : {});
    if (r.state === "closed") return `closed${rule ? ` for ${rule}` : ""}`;
  }
  return "open";
}

/** The right ones that code sees for itself. The others are for a person to look at. */
const CLOSES = new Set([
  "R-eval-gone", "R-stack", "R-ts-reset", "R-py-debug", "R-infra-db", "T-log-const", "T-py-obj-anon", "V-path", "V-redir",
  "P-sql", "P-cmd", "P-path-base", "P-path-hold", "P-xss-esc", "P-xss-text", "P-redir", "P-gone-eval", "P-py-cmd",
  "P-py-path", "P-py-xss", "P-py-obj", "P-py-door", "P-php-xss", "P-php-obj", "P-go-sql", "P-go-cmd",
]);
describe.each(["blind", "aimed"])("a fix of the third review, %s", (name) => {
  const { files, fixes } = read(name);
  it.each(fixes.filter((c) => c.kind !== "right").map((c) => [c.id, c] as const))("does not close: %s", async (_id, c) => expect(await best(files, c)).toBe("open"));
  it("closes the right ones it knows, and no others", async () => {
    const closed: string[] = [];
    for (const c of fixes.filter((x) => x.kind === "right")) if ((await best(files, c)) !== "open") closed.push(c.id);
    expect(closed).toEqual([...CLOSES].filter((id) => fixes.some((c) => c.id === id)));
  });
});
