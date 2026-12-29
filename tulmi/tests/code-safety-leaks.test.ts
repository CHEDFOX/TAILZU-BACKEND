/**
 * NO SECRET OF THE PROJECT LEAVES THE FILE IT STANDS IN (src/code/safety): a whole check over a repo with a value in every kind of place one was once seen to get out from, and then each of
 * them looked for in every request to a model, every row, the job, its log, its notes, its progress events, what the person was told and the report.
 *
 * Every value is put together while the test runs; none is written here. Nothing reaches the network.
 */
import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
});
import type { LiveDeps } from "../src/code/live/ports.js";
import { spanHash } from "../src/code/project/map.js";
import type { SafetyFinding } from "../src/code/safety/types.js";
import { cutShort, honestChain, honestHunt, honestRefute, honestThreat, safetyRig, SHOP, type SafetyCall } from "./safety-rig.js";
import { noNetwork } from "./no-network.js";

noNetwork();

const pw = (n: string, end = "!x"): string => ["Summer", n, "2026", end].join("");
/** Lines of a key's body, 64 long, no two of them the same in any file. */
const body = (n: number, turn = 0): string[] => Array.from({ length: n }, (_, i) => createHash("sha512").update(`${turn} ${i}`).digest("base64").slice(0, 64));
const H = ["-----BEGIN PRIVATE ", "KEY-----"].join("");
const E = ["-----END PRIVATE ", "KEY-----"].join("");
const LIVE = ["sk", "live", ""].join("_");
const TAIL = "4eC39HqLyjWDarjtT1zdp7dc9KqZ";
const lang = (n: number, line: (l: string) => string, turn: number): string => body(n, turn).map(line).join("\n");

const CODED = "7fKq2Zx9Lm4Vb8Nc3Tr6Yw5H";
/** One that only an old commit has, and one that stands in a commit's own words. */
const OLD = ["ghp", "Zx8wV5uT2sR9qP6oN3mL0kJ7hG4fD1cB9aY2"].join("_");
const SAID = ["ghp", "Ab3dE6gH9jK2mN5pQ8rS1tU4vW7xY0zA3bC6"].join("_");

/** A value that may be nowhere, the file it stands in, and the file's text. */
interface Planted { what: string; path: string; text: string; values: string[]; named?: true }
const HIDDEN = ["\u061c", "\u034f", "\u115f", "\u3164", "\ufe0f", "\u180b", "\u206a", "\u00a0", "\u200b"];
const readme = (): string => {
  const head = `# Shop\n\n${"This shop sells things to people who like things. ".repeat(40)}`;
  // The value stands across the place where a README is cut for the first question.
  return `${head.slice(0, 1_800 - `postgres://shop:${pw("readme")}`.length)}postgres://shop:${pw("readme")}@db.internal/shop\n`;
};
const PLANTED: Planted[] = [
  { what: "a README cut in the middle of an address", path: "README.md", text: readme(), values: [pw("readme")] },
  { what: "a Gradle build file", path: "build.gradle", text: `android { signingConfigs { release { storeFile file("k.jks")\n storePassword "${pw("store", "x")}"\n keyPassword '${pw("keypass", "x")}' } } }\n`, values: [pw("store", "x"), pw("keypass", "x")] },
  { what: "a Gemfile", path: "Gemfile", text: `source "https://deploy:${pw("gems", "x")}@gems.corp.io"\ngem "rails"\n`, values: [pw("gems", "x")] },
  { what: "a setup.py", path: "tools/setup.py", text: `from setuptools import setup\nPASSWORD = "${pw("setup", "x")}"\nsetup(name="x")\n`, values: [pw("setup", "x")] },
  { what: "a pom.xml", path: "java/pom.xml", text: `<project><properties><db.password>${pw("pom", "x")}</db.password></properties></project>\n`, values: [pw("pom", "x")] },
  { what: "a project file of .NET", path: "net/a.csproj", text: `<Project><PropertyGroup><CertPassword>${pw("cert", "x")}</CertPassword></PropertyGroup><ItemGroup><PackageReference Include="X" Version="1"/></ItemGroup></Project>\n`, values: [pw("cert", "x")] },
  { what: "XML settings", path: "net/web.config", text: `<configuration><appSettings><add key="DbPassword" value="${pw("addkey")}"/></appSettings><password>${pw("element")}</password></configuration>\n`, values: [pw("addkey"), pw("element")] },
  { what: "the name of a door", path: "src/hooks.ts", text: `import { app } from "./app";\napp.post("/hooks/pay?token=${pw("door")}", (req: any, res: any) => res.send(1));\napp.get("/internal/secret=${pw("inner")}/run", (req: any, res: any) => res.send(1));\n`, values: [pw("door"), pw("inner")] },
  { what: "the name of a queue", path: "queue/main.go", text: `package main\n\nimport "net/http"\n\nfunc main() {\n\tsub.Subscribe("amqp://shop:${pw("mq")}@mq.internal/", handle)\n\thttp.ListenAndServe(":8080", nil)\n}\n`, values: [pw("mq")] },
  { what: "a listener's settings", path: "java/Listen.java", text: `class Listen {\n  @KafkaListener(topics = "t", properties = {"sasl.password=${pw("sasl")}"})\n  void on(String m) { save(m); }\n}\n`, values: [pw("sasl")] },
  { what: "a key in Java", path: "java/Signer.java", text: `class Signer {\n  String k = "${H}\\n"\n${lang(6, (l) => `    + "${l}\\n"`, 0)}\n    + "${E}";\n}\n`, values: body(6, 0) },
  { what: "a key in PHP", path: "legacy/key.php", text: `<?php\n$k = '${H}'\n${lang(6, (l) => `  . '${l}'`, 1)}\n  . '${E}';\n`, values: body(6, 1) },
  { what: "a key with a comment after its head", path: "java/Noted.java", text: `class Noted {\n  String k = "${H}\\n" // the head\n${lang(6, (l) => `    + "${l}\\n"`, 2)}\n    + "${E}";\n}\n`, values: body(6, 2) },
  { what: "a key of three hundred lines", path: "notes/long.txt", text: `${H}\n${lang(300, (l) => l, 3)}\n${E}\n`, values: body(300, 3) },
  { what: "a key in short lines with no end", path: "notes/short.txt", text: `${H}\n${body(8, 4).map((l) => `${l.slice(0, 32)}\n${l.slice(32)}`).join("\n")}\n`, values: body(8, 4).flatMap((l) => [l.slice(0, 32), l.slice(32)]) },
  { what: "a key whose head is in two strings", path: "src/split.ts", text: `export const k = "-----BEGIN PRIVATE " + "KEY-----\\n" +\n${lang(6, (l) => `  "${l}\\n" +`, 5)}\n  "${E}";\n`, values: body(6, 5) },
  { what: "a key of SSH2", path: "notes/ssh2.txt", text: `---- BEGIN SSH2 ENCRYPTED PRIVATE KEY ----\n${lang(6, (l) => l, 6)}\n---- END SSH2 ENCRYPTED PRIVATE KEY ----\n`, values: body(6, 6) },
  { what: "a key of PuTTY", path: "notes/putty.txt", text: `PuTTY-User-Key-File-2: ssh-rsa\nEncryption: none\nPrivate-Lines: 6\n${lang(6, (l) => l, 7)}\n`, values: body(6, 7) },
  { what: "a key as JSON", path: "src/jwk.json", text: `${JSON.stringify({ kty: "RSA", n: "0vx7agoebGcQSuuPiLJXZptN9nndrQmbXEps2aiAFbWhM78LhWx4cbbfAAtVT86zwu1RK7aPFFxuhDR1L6tSoc", e: "AQAB", d: body(1, 8)[0]!.replace(/[+/]/g, "-") }, null, 2)}\n`, values: [body(1, 8)[0]!.replace(/[+/]/g, "-")] },
  { what: "a name and its value on two lines", path: "k8s/deploy.yaml", text: `apiVersion: apps/v1\nkind: Deployment\nenv:\n  - name: DB_PASSWORD\n    value: ${pw("yaml")}\n`, values: [pw("yaml")] },
  { what: "a name and its value as a pair", path: "deploy/app.ts", text: `export const env = [\n  { name: "DB_PASSWORD", value: "${pw("pair")}" },\n];\n`, values: [pw("pair")] },
  { what: "a key in pieces", path: "src/pieces.ts", text: `export const a = "${LIVE}" + "${TAIL}";\nexport const b = ["sk", "live", "${[...TAIL].reverse().join("")}"].join("_");\n`, values: [TAIL, [...TAIL].reverse().join("")] },
  { what: "a key after a header nobody knows", path: "notes/header.txt", text: `${H}\nX-Key: 1\n${lang(6, (l) => l, 9)}\n${E}\n`, values: body(6, 9) },
  { what: "a key in another writing", path: "src/coded.ts", text: `export const a = atob("${Buffer.from(LIVE + CODED).toString("base64")}");\nexport const b = Buffer.from("${Buffer.from(LIVE + CODED).toString("hex")}", "hex");\n`, values: [CODED, Buffer.from(LIVE + CODED).toString("base64"), Buffer.from(LIVE + CODED).toString("hex")] },
  // Its row has to say which file it is. Nobody else is told.
  { what: "a key in the name of a file", path: `config/${["AKIA", "Q3EGRT7YV2", "KLMN5P"].join("")}.json`, text: "{}\n", values: [["AKIA", "Q3EGRT7YV2", "KLMN5P"].join("")], named: true },
  ...HIDDEN.map((c, i): Planted => {
    const own = `${TAIL.slice(i)}${TAIL.slice(0, i)}h${i}`;
    return { what: `a key with U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")} in it`, path: `src/hidden${i}.ts`, text: `import { pay } from "./pay";\nexport const s = pay("${LIVE}${own.slice(0, 10)}${c}${own.slice(10)}");\n`, values: [own.slice(0, 10), own.slice(10)] };
  }),
];
const files: Record<string, string> = { ...SHOP, ...Object.fromEntries(PLANTED.map((p) => [p.path, p.text])) };

/** Where a file is named. */
const OF_FILES: ReadonlySet<string> = new Set(["the files' rows", "the findings", "the run"]);

/** Readers that say back whatever they were shown, in every field there is for words. */
const parrot = (c: SafetyCall): string => c.files.flatMap((f) => [...f.lines.values()]).join(" ").slice(0, 3_000);

/** A whole check, and everything of it that anybody but the server's memory gets to see. */
async function seen(answers: "honest" | "parrots") {
  const events: unknown[] = [];
  const live = { progress: (_id: string, ev: unknown) => { events.push(ev); } } as unknown as LiveDeps;
  const rig = await safetyRig({ files, live });
  rig.fake.push(rig.repo, "main", { "src/deploy.ts": `export const token = "${OLD}";\n` }, "deploy");
  rig.fake.push(rig.repo, "main", { "src/deploy.ts": "export const token = process.env.DEPLOY_TOKEN;\n" }, `out of the code, it was ${SAID}`);
  if (answers === "parrots") {
    rig.reader.on("threat", (c: SafetyCall) => ({ ...(honestThreat(c) as object), does: c.user.slice(0, 5_000), assets: [c.user.slice(-1_000)] }));
    rig.reader.on("hunt", (c: SafetyCall) => {
      if (c.files.length > 25) return cutShort();
      const a = honestHunt(c);
      const words = parrot(c);
      return { ...a, found: a.found.map((x: any) => ({ ...x, how: `${x.how} ${words}`, impact: words, evidence: words, fix: words, must: words })), leads: a.leads.map((l: any) => ({ ...l, why: words })) };
    });
    rig.reader.on("chain", (c: SafetyCall) => { const a = honestChain(c) as any; return { ...a, found: a.found.map((x: any) => ({ ...x, how: `${x.how} ${parrot(c)}` })) }; });
    rig.reader.on("refute", (c: SafetyCall) => ({ ...(honestRefute(c) as object), why: parrot(c) }));
  }
  const { run, job } = await rig.begin({ budgetPaise: 60_000 });
  const end = await rig.finish(job.id);
  expect(end.state).toBe("done");
  const now = (await rig.safety.run(run.id))!;
  expect(now.status).toBe("ready");
  const calls = rig.reader.calls;
  return {
    calls,
    kept: {
      "the run": JSON.stringify(now), "the files' rows": JSON.stringify(await rig.safety.files(run.id)), "the findings": JSON.stringify(await rig.findings(run.id)), "the job and its report": JSON.stringify(end),
      "the notes": JSON.stringify(await rig.worklog.list(job.id)), "the log": JSON.stringify(rig.logLines), "the progress": JSON.stringify(events), "what the person was told": JSON.stringify(rig.told),
      "what was asked of others": JSON.stringify(rig.asked),
    } as Record<string, string>,
  };
}

describe("a value in the project", () => {
  it.each(["honest", "parrots"] as const)("gets into no request, row, log line, note, progress event or report, with readers that are %s", async (answers) => {
    const { calls, kept } = await seen(answers);
    expect(new Set(calls.map((c) => c.what)).size).toBeGreaterThan(2);
    const out: string[] = [];
    for (const p of [...PLANTED, { what: "an old commit", path: "src/deploy.ts", values: [OLD, SAID], named: false }]) {
      for (const v of p.values) {
        // As it stands, and as it would stand inside a text that was put in quotes.
        const forms = [v, JSON.stringify(v).slice(1, -1)];
        const has = (s: string): boolean => forms.some((x) => s.includes(x));
        const asked = [...new Set(calls.filter((c) => has(c.sent)).map((c) => c.what))];
        if (asked.length) out.push(`${p.what} (${p.path}): sent in ${asked.join(", ")}`);
        for (const [where, text] of Object.entries(kept)) if (has(text) && !(p.named && OF_FILES.has(where))) out.push(`${p.what} (${p.path}): in ${where}`);
      }
    }
    // A line with a weak password on it is as good as told by its hash: who has the row can try a list of words.
    const spans = new Set(PLANTED.flatMap((p) => p.text.split("\n").flatMap((l, i) => (p.values.some((v) => l.includes(v)) ? [spanHash(p.text, i + 1, i + 1)] : []))));
    for (const f of JSON.parse(kept["the findings"]!) as SafetyFinding[]) if (spans.has(f.spanHash)) out.push(`${f.path}:${f.line}: the hash of the line as it is`);
    expect([...new Set(out)]).toEqual([]);
  }, 60_000);

  it("and the check did read: the packages it knows are named to the model, and the README's own words", async () => {
    const { calls } = await seen("honest");
    const first = calls.find((c) => c.what === "threat")!.sent;
    expect(first).toContain("This shop sells things to people who like things.");
    expect(first).toContain("express");
    // Of a build file it cannot take apart, it says nothing.
    for (const word of ["storePassword", "signingConfigs", "deploy:"]) expect(first).not.toContain(word);
  }, 60_000);
});
