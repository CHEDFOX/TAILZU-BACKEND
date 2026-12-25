/** A job that translates the software, end to end over the agent's own rig: the brief, the tool, the staged catalogs, the commit (docs/localize.md). */
import { describe, expect, it, vi } from "vitest";
import "./no-network.js";

vi.hoisted(() => { process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; process.env.NODE_ENV = "test"; });
const { agentRig, call, done } = await import("./agent-rig.js");

const FILES = {
  "package.json": '{"name":"app","scripts":{"test":"vitest run"},"dependencies":{"i18next":"1"}}\n',
  "src/locales/en.json": '{\n  "title": "Settings",\n  "hello": "Hello, {{name}}"\n}\n', "src/locales/fr.json": '{\n  "title": "Réglages"\n}\n', "src/App.tsx": "export const App = () => <h1>Hi</h1>;\n",
};
const rig = async (task: string) => {
  const r = await agentRig({ files: FILES, rows: [{ path: "src/App.tsx" }, { path: "src/locales/en.json" }] , jobMode: "freeform", jobReview: false });
  r.model.json.on("localize", (_i, s) => ({
    items: s.user.split("\n").filter((l) => l.startsWith('{"n":')).map((l) => JSON.parse(l) as { n: number; text: string }).map((x) => ({ n: x.n, text: x.text.replace("Settings", "Ajustes").replace("Hello", "Salut") })),
  }));
  return { r, ...(await r.start(task)) };
};

describe("a localize job", () => {
  it("is told how, given the tool, and commits what it staged", async () => {
    const { r, job, branch } = await rig("Localize into Spanish and French");
    r.model.push(call("localize", { action: "survey" }), call("localize", { action: "translate", languages: ["es", "fr"] }), done("Added Spanish and finished French."));
    await r.orch.idle();
    const s = await r.stateNow(job.id);
    const results = s.work.exchanges.flatMap((e) => e.results);
    expect(results[0]!.data).toContain("French (fr): 1 of 2 translated, 1 to do");
    expect(results[1]).toMatchObject({ ok: true });
    expect(r.fake.files(r.repo, branch)["src/locales/es.json"]).toBe('{\n  "title": "Ajustes",\n  "hello": "Salut, {{name}}"\n}\n');
    expect(r.fake.files(r.repo, branch)["src/locales/fr.json"]).toBe('{\n  "title": "Réglages",\n  "hello": "Salut, {{name}}"\n}\n');
    const first = r.model.seen[0]!;
    expect(first.tools).toContain("localize");
    expect(first.messages).toContain("This job puts the software into other languages.");
  });
  it("any other job has neither", async () => {
    const { r, job } = await rig("Make the title bigger");
    r.model.push(call("localize", { action: "survey" }), done("Nothing to do."));
    await r.orch.idle();
    expect((await r.stateNow(job.id)).work.exchanges[0]!.results[0]!.content).toContain("There is no tool called localize");
    expect(r.model.seen[0]!.tools).not.toContain("localize");
    expect(r.model.seen[0]!.messages).not.toContain("into other languages");
  });
});
