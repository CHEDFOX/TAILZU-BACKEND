/**
 * THE SWEEP, HELD DOWN: no model prompt under src/code, src/artifacts, src/web, src/front (and the directories in DIRS) is written out in the code any more.
 *
 * It reads the source (comments taken out) and checks what the sweep did, so that it stays done:
 *   - no prompt builder has an example in it: no "Example:", "For example", "e.g.", "Examples" or Input/Output pairs;
 *   - no system prompt is a string in these directories: the only `role: "system"` literals left are the gateway's own
 *     JSON note, the type of a message, and the baseline the artifact docs measure savings against (never sent);
 *   - every site that asks a model for something says who the model is with a role (principles/roles.ts), and every
 *     file that builds messages for callModel builds them with compose();
 *   - every role is used by at least one site, and a site names a role that exists (tsc checks that one too).
 *
 * A new prompt that breaks one of these is a prompt that should have been a principle and a role.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const here = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(here, "..", "src");
const DIRS = ["code", "artifacts", "web", "front", "bots", "widgets", "askDecide", "talk", "show", "drawn", "sites", "cinema", "lingo", "wall", "room", "errands", "oracle", "portrait", "media"];

const { ROLE_IDS } = await import("../src/principles/roles.js");

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith(".ts") ? [path.join(dir, e.name)] : []));
}

/** The source with its comments blanked (lines kept), strings and templates left as they are. */
function withoutComments(src: string): string {
  let out = "";
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i]!;
    const d = src[i + 1];
    if (c === "/" && d === "*") {
      const j = src.indexOf("*/", i + 2);
      const end = j < 0 ? n : j + 2;
      out += src.slice(i, end).replace(/[^\n]/g, " ");
      i = end;
    } else if (c === "/" && d === "/") {
      const j = src.indexOf("\n", i);
      const end = j < 0 ? n : j;
      out += " ".repeat(end - i);
      i = end;
    } else if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < n && src[j] !== c && src[j] !== "\n") { if (src[j] === "\\") j += 1; j += 1; }
      out += src.slice(i, j + 1);
      i = j + 1;
    } else if (c === "`") {
      let j = i + 1;
      while (j < n && src[j] !== "`") { if (src[j] === "\\") j += 1; j += 1; }
      out += src.slice(i, j + 1);
      i = j + 1;
    } else {
      out += c;
      i += 1;
    }
  }
  return out;
}

interface Source { file: string; rel: string; code: string }
const sources: Source[] = DIRS.flatMap((d) => walk(path.join(SRC, d))).map((file) => ({
  file, rel: path.relative(SRC, file).replace(/\\/g, "/"), code: withoutComments(fs.readFileSync(file, "utf8")),
}));

const lineOf = (code: string, at: number): number => code.slice(0, at).split("\n").length;

/** The main assistant's own: Ask's planner (agent/), the writer and its helpers (pipeline/), and the files that hand them their data. */
const MAIN_DIRS = ["agent", "pipeline"];
const mainSources: Source[] = [...MAIN_DIRS.flatMap((d) => walk(path.join(SRC, d))), path.join(SRC, "prompts.ts"), path.join(SRC, "connectors", "index.ts"), path.join(SRC, "connectors", "device.ts")]
  .map((file) => ({ file, rel: path.relative(SRC, file).replace(/\\/g, "/"), code: withoutComments(fs.readFileSync(file, "utf8")) }));

describe("the sweep", () => {
  it("reads every file of the directories", () => {
    expect(sources.length).toBeGreaterThan(150);
    expect(sources.some((s) => s.rel === "code/brain/classify.ts")).toBe(true);
    expect(sources.some((s) => s.rel === "artifacts/edit.ts")).toBe(true);
    expect(sources.some((s) => s.rel === "web/research.ts")).toBe(true);
    expect(sources.some((s) => s.rel === "front/decide.ts")).toBe(true);
  });

  it("leaves no prompt with an example in it", () => {
    // Text that is not a prompt, and says "for example" to a person or to a regex: named here, with why.
    const NOT_PROMPTS: Array<{ rel: string; text: string; why: string }> = [
      { rel: "code/newproject/intake.ts", text: "e\\.g\\.|for example", why: "a regex that spots a person naming an example in their own answer" },
      { rel: "code/resources/finder.ts", text: "for example \\\"a date picker for React\\\"", why: "the hint the person sees when they ask for nothing" },
      { rel: "oracle/systems.ts", text: "For example: /vedic will I move this year?", why: "what the person is told when Chamen does not know the /name they typed" },
      { rel: "front/rules.ts", text: "for example|e\\.?g\\.?", why: "a regex that spots a person replying \"for example?\" to the last answer" },
    ];
    const MARKERS: Array<[string, RegExp]> = [
      ["Example:", /Example:/],
      ["For example", /for example/i],
      ["e.g.", /\be\.g\./],
      ["an Examples heading", /["'`\n]\s*Examples?\s*\d*\s*[:\n]/],
      ["an Input/Output pair", /["'`\n]\s*(?:Input|Q|User)\s*:[^\n]*\n[^\n]*(?:Output|A|Answer|Assistant)\s*:/],
      ["a numbered example", /Example \d/i],
    ];
    const found: string[] = [];
    for (const s of sources) {
      for (const [name, re] of MARKERS) {
        const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : `${re.flags}g`);
        for (const m of s.code.matchAll(g)) {
          const near = s.code.slice(Math.max(0, m.index! - 60), m.index! + 80);
          if (NOT_PROMPTS.some((a) => a.rel === s.rel && near.includes(a.text))) continue;
          found.push(`${s.rel}:${lineOf(s.code, m.index!)} has ${name}`);
        }
      }
    }
    expect(found).toEqual([]);
  });

  it("writes no system prompt out: the only system messages in the code are the gateway's note, the message type and the measuring baseline", () => {
    const allowed = new Map<string, number>([
      ["code/brain/gateway.ts", 3],
      ["code/brain/types.ts", 1],
      // fullRewriteMessages: what a whole-artifact rewrite would send, the number the savings are measured against. It is never sent.
      ["artifacts/edit.ts", 2],
    ]);
    const found = new Map<string, number>();
    for (const s of sources) {
      const n = (s.code.match(/role:\s*"system"/g) ?? []).length;
      if (n) found.set(s.rel, n);
    }
    expect(Object.fromEntries(found)).toEqual(Object.fromEntries(allowed));
    for (const s of sources) {
      expect(s.code, s.rel).not.toMatch(/\bconst\s+[A-Z_]*SYSTEM\b/);
      expect(s.code, s.rel).not.toMatch(/\bconst\s+[A-Z_]*(?:INSTRUCTIONS|PREAMBLE)\b/);
    }
  });

  it("says who the model is at every site that asks one: the files with a model call build their messages with compose()", () => {
    // every place a model is asked: a call with a purpose, or one of the doors (askJson, the web layer's ask1, the index's ask), so a new one cannot slip in unseen
    const asks = (code: string) => /\bpurpose\s*:\s*["'`]/.test(code) || /\baskJson\b/.test(code) || /\bask1\(/.test(code) || /\bctx, cap, "brain\./.test(code);
    const sites = sources.filter((s) => asks(s.code) && s.rel !== "code/brain/gateway.ts");
    expect(sites.map((s) => s.rel).sort()).toEqual([
      "artifacts/compare.ts", "artifacts/edit.ts", "artifacts/kit.ts", "artifacts/service.ts",
      "askDecide/index.ts", "bots/blueprint/maker.ts", "bots/blueprint/pages.ts", "bots/blueprint/think.ts", "bots/brief.ts", "bots/builder.ts", "bots/door.ts", "bots/memory.ts", "bots/run.ts", "bots/thread.ts",
      "cinema/dub/ask.ts", "cinema/edit/ask.ts", "cinema/pictures.ts", "cinema/plan.ts", "cinema/propose.ts", "cinema/recipes/ask.ts", "cinema/scene/brief.ts", "cinema/scene/eye.ts", "cinema/scene/make.ts", "cinema/scene/patch.ts", "cinema/scene/plan.ts", "cinema/scene/props.ts", "cinema/scene/treat.ts", "cinema/screening.ts", "cinema/service.ts", "cinema/subs/ask.ts", "cinema/treatment/understand.ts", "cinema/watch/ask.ts",
      "code/agent/context.ts", "code/agent/merge.ts", "code/agent/phases.ts", "code/agent/referent.ts", "code/agent/reply.ts", "code/agent/review.ts", "code/brain/classify.ts", "code/chat/answer.ts", "code/chat/look.ts", "code/chat/naming.ts", "code/flow/plan.ts", "code/flow/triage.ts", "code/localize/guide.ts", "code/localize/translate.ts", "code/newproject/intake.ts", "code/newproject/spec.ts",
      "code/prcare/review.ts", "code/project/summarize.ts", "code/safety/ask.ts", "code/team/review.ts", "code/team/split.ts", "code/webTools.ts", "code/work/locate.ts", "code/work/model.ts", "code/work/plan.ts",
      "drawn/draw.ts", "errands/plan.ts",
      "front/attachments.ts", "front/complete.ts", "front/decide.ts", "front/handlers.ts", "lingo/ask.ts", "lingo/lessons.ts", "lingo/regloss.ts", "media/fromLink.ts", "oracle/who.ts", "portrait/read.ts", "room/read.ts", "show/design.ts", "sites/act/decide.ts", "sites/act/picture.ts", "sites/dossier/facts.ts", "sites/history/orders.ts", "sites/history/taste/discover.ts", "sites/history/taste/profile.ts", "sites/read.ts", "sites/research/candidates.ts", "sites/research/reviews.ts", "talk/answer.ts", "talk/callRead.ts", "talk/look.ts", "wall/learn.ts", "wall/persona.ts", "wall/think.ts", "wall/translate.ts", "web/research.ts", "web/search/plan.ts",
      "widgets/digest.ts",
    ]);
    for (const s of sites) {
      const composes = /\bcompose\(/.test(s.code);
      // a site that hands a role to the door that composes (askJson, ArtifactModel.run, the web layer's ask) names it
      const names = /(?:\brole:\s*|\bask1\(\s*|"brain\.[a-z.]+",\s*)"[a-z0-9_]+"/.test(s.code);
      // the agent's turn is built by buildContext, which composes
      const viaContext = /\bbuildContext\(/.test(s.code);
      expect(composes || names || viaContext, s.rel).toBe(true);
    }
  });

  it("builds every callModel input's messages with compose(), or hands the work to a file that does", () => {
    const callers = sources.filter((s) => /\bcallModel\b/.test(s.code) && s.rel !== "code/brain/gateway.ts");
    expect(callers.map((s) => s.rel).sort()).toEqual([
      "artifacts/compare.ts", "artifacts/model.ts", "artifacts/service.ts", "bots/run.ts", "cinema/index.ts", "code/agent/phases.ts", "code/brain/classify.ts", "code/chat/look.ts",
      "code/project/build.ts", "code/project/index.ts", "code/webTools.ts", "code/work/model.ts", "front/model.ts", "media/fromLink.ts", "talk/answer.ts", "talk/look.ts",
    ]);
    for (const s of callers) {
      // a hand-built [{ role: ..., content: ... }] is a prompt written out; the messages of a call come from compose()
      expect(s.code, `${s.rel} builds messages by hand`).not.toMatch(/\bmessages\s*[:=]\s*\[\s*\{/);
    }
    // cinema/openrouter.ts is the one file that writes a messages array and should: its two calls ask an AUDIO model for
    // sound design and a score, with one user message and no system prompt at all. There is no role to compose — the
    // words in it are the film's own, like an image prompt — so the rule this enforces does not reach it.
    for (const s of sources) {
      if (s.rel === "cinema/openrouter.ts") continue;
      expect(s.code, `${s.rel} builds messages by hand`).not.toMatch(/\bmessages\s*[:=]\s*\[\s*\{\s*role/);
    }
    // the doors, by name: each composes the role it is given
    const compose = (rel: string, arg: string) => expect(sources.find((s) => s.rel === rel)!.code, rel).toContain(`compose(${arg}`);
    compose("code/brain/classify.ts", '"classify"');
    compose("code/work/model.ts", "o.role");
    compose("code/project/summarize.ts", "role");
    compose("code/webTools.ts", "req.role");
    compose("code/agent/context.ts", '"agent_work"');
    compose("artifacts/model.ts", "r.role");
  compose("cinema/index.ts", "o.role");
    compose("artifacts/compare.ts", '"artifact_compare"');
    compose("front/model.ts", "a.role");
  });

  it("uses every role at some site", () => {
    // The main assistant's sites (agent/, pipeline/) name a role by compose() or by stableBlock(), the planner's seam taking the block as its system prompt.
    const code = [...sources, ...mainSources].map((s) => s.code).join("\n");
    const unused = ROLE_IDS.filter((id) => !new RegExp(`(?:(?:compose|stableBlock)\\(\\s*|\\brole:\\s*|\\bask1\\(\\s*|"brain\\.[a-z.]+",\\s*)"${id}"`).test(code));
    expect(unused, "roles no site uses").toEqual([]);
    // a role that is not in the library does not compile (RoleId), and compose() throws for one at run time
  });

  it("writes no prompt of the main assistant out: no SYSTEM constant, no *System builder, no 'Example' line in what teaches USE, and a role at every call", () => {
    for (const s of mainSources) {
      expect(s.code, `${s.rel} has a SYSTEM constant`).not.toMatch(/\b(?:export\s+)?const\s+[A-Z_]*SYSTEM[A-Z_]*\b/);
      // (buildReplySystem is the old screen-reply file prompt, kept so REPLY_PROMPT_VERSION=v4 can roll back to it.)
      const builders = [...s.code.matchAll(/\bfunction\s+(\w*System)\s*\(/g)].map((m) => m[1]).filter((n) => n !== "buildReplySystem");
      expect(builders, `${s.rel} has a *System builder`).toEqual([]);
      expect(s.code, `${s.rel} has an example line`).not.toMatch(/"Example\./);
    }
    // the six helpers and the writer name their role where they send it
    const writers = mainSources.filter((s) => s.rel.startsWith("pipeline/writing/")).map((s) => s.code).join("\n");
    for (const id of ["writer", "edit_selection", "answer_about", "converse", "portrait_update", "portrait_usage", "portrait_transcript"]) {
      expect(writers, id).toMatch(new RegExp(`compose\\(\\s*"${id}"`));
    }
    // Ask's planner and the picture reader are handed to the seam as their stable blocks
    const run = mainSources.find((s) => s.rel === "agent/run.ts")!.code;
    expect(run).toMatch(/stableBlock\("ask_planner"\)/);
    expect(run).toMatch(/stableBlock\("ask_vision"\)/);
    // and no message of theirs is a hand-written system one, bar the three left: the planner's request body (the stable block it is handed, cache-marked
    // for Anthropic), the screen reply's old file prompt (REPLY_PROMPT_VERSION=v4), and inferStyle's one-line analysis of a writing sample (not a role yet)
    const byHand = new Map<string, number>([["agent/llm.ts", 1], ["pipeline/writing/draft.ts", 1], ["pipeline/writing/portrait.ts", 1]]);
    for (const s of mainSources) expect((s.code.match(/role:\s*"system"/g) ?? []).length, `${s.rel} writes system messages by hand`).toBe(byHand.get(s.rel) ?? 0);
  });
});
