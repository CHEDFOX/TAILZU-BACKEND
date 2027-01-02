/**
 * Run the prompt evals: every fixture in evals/<role>.jsonl against a real model, scored by its own assertions.
 *
 *   npm run eval:prompts                          every role
 *   npm run eval:prompts -- classify plan_change  only these roles
 *   npm run eval:prompts -- --list                what is there (needs no key, calls nothing)
 *   EVAL_RUNS=3 npm run eval:prompts              repeat each fixture; models are not deterministic
 *   EVAL_MAX_PAISE=300 npm run eval:prompts       stop asking once this much has been spent (default 500, five rupees)
 *
 * It exists because the prompts have no examples any more: an example used to be the test of a prompt (the model
 * copied it or it did not), and now the fixtures are. Each line of a fixture file is { input, expect }: `input` is
 * the dynamic user message exactly as the product sends it, the role's stable block goes in front of it with
 * compose(), and `expect` holds checkable assertions (JSON fields, must-include, must-not-include; see
 * principles/evalcheck.ts). Run it before merging a change to a principle or a role, or when the models behind a
 * tier change.
 *
 * It costs money and needs OPENROUTER_API_KEY, so:
 *   - without the key it prints what it would have run and exits 0, having called nothing;
 *   - with CI set it refuses to run at all. It is never part of CI, and no workflow runs it;
 *   - calls go through callModel (code/brain/gateway.ts) like the product's, so what each one cost, in paise, is
 *     what the product would have been charged, and a call that would pass the cap is not made.
 *
 * The report is per role: the pass rate, the tokens (in and out) and the paise. Exit code 1 if any fixture failed.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import OpenAI from "openai";
import { claudeClient, claudeKey, claudeTiers, refusals } from "./claude-client.js";
import { contentOf } from "../src/artifacts/edit.js";
import { AGENT_TOOLS } from "../src/code/agent/tools.js";
import { DEFAULT_USD_INR } from "../src/code/brain/money.js";
import { callModel, type CallInput, type CallResult, type GatewayDeps } from "../src/code/brain/gateway.js";
import { buildTierTable, type ModelTier } from "../src/code/brain/tiers.js";
import { ROLE_IDS, compose, isRoleId, type RoleId } from "../src/principles/index.js";
import { check, fixtureProblem, type Fixture } from "./evalcheck.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const EVALS_DIR = path.join(HERE, "..", "evals");

/** The tier each role is asked at, as its call sites ask it (the cheapest tier that does the job). */
export const ROLE_TIER: Readonly<Record<RoleId, ModelTier>> = {
  classify: "tiny", intake_read: "tiny", locate_terms: "cheap", locate_pick: "cheap", plan_change: "code",
  agent_work: "code", agent_fold: "cheap", code_review: "review", safety_threat: "strong", safety_hunt: "code", safety_chain: "strong", safety_refute: "review", safety_recheck: "review", code_name: "tiny", code_which: "tiny", code_referent: "cheap", code_reply: "cheap",
  index_files: "cheap", index_cards: "cheap", project_overview: "cheap", code_check: "cheap", index_dirs: "cheap", index_repo: "cheap", index_features: "cheap", welcome: "cheap",
  spec: "strong", research_answer: "code", research_gaps: "cheap", search_plan: "tiny",
  artifact_element: "cheap", artifact_edit: "cheap", artifact_fix: "cheap", artifact_make: "code", artifact_ask: "cheap",
  artifact_vision: "vision", artifact_compare: "vision",
  front_decide: "tiny", front_reply: "cheap", front_code_answer: "cheap", code_ask: "cheap", code_chat: "cheap", front_complete: "tiny", front_diagram: "cheap", front_plan: "cheap", front_look: "vision", link_watch: "vision", code_plan_open: "cheap", code_plan_keep: "cheap", code_triage: "cheap",
  care_review: "cheap", care_conflict: "cheap",
  team_split: "strong", team_review: "review",
  bot_builder: "cheap", bot_pick: "tiny", thread_read: "tiny", bot_brief: "tiny", site_pages: "tiny", bot_flow: "strong", bot_judge: "review", errand_plan: "cheap", wall_persona: "cheap", wall_learn: "tiny", wall_mind: "cheap", bot_blueprint: "code", ask_decide: "tiny", talk_reply: "cheap", bot_run: "cheap", bot_memory: "tiny", portrait_read: "cheap", bot_show: "tiny", screen_draw: "cheap", cinema_scene: "code", cinema_eye: "vision", cinema_brief: "vision", cinema_scene_fix: "code", cinema_prop: "code", cinema_plan3d: "cheap",
  // The cinema bot's film half, at the tier each of its call sites asks: the director and a revision are the whole film's
  // shape, the two eyes on a still and a take look at pictures, and the rest are cheap reads.
  cinema_propose: "cheap", cinema_direct: "strong", cinema_revise: "strong", cinema_prep: "strong", cinema_treatment: "strong", cinema_screening: "vision", dub_adapt: "strong", dub_spot: "vision", dub_listen: "vision", sub_proof: "strong", sub_translate: "strong", cinema_edit_plan: "strong", cinema_edit_words: "vision", cinema_song_words: "cheap", cinema_recipe_read: "cheap", cinema_recipe_change: "cheap", cinema_picture_read: "cheap",
  cinema_picture_check: "vision", cinema_still: "vision", cinema_take: "vision",
  widget_digest: "tiny",
  oracle_who: "tiny",
  call_read: "cheap",
  site_read: "tiny",
  site_orders: "tiny",
  // Reasoning about a person, and judging pages against them: the tiny tier copies, it does not read people.
  site_taste: "cheap",
  site_discover: "cheap",
  // Copying what a page shows is the tiny tier's work; choosing between candidates for a person from what buyers wrote is not.
  site_facts: "tiny",
  site_candidates: "tiny",
  site_verdict: "cheap",
  site_act: "code",
  site_picture: "vision",
  ask_planner: "cheap", ask_lesson: "cheap", ask_sketch: "cheap", ask_look: "cheap", ask_hands: "vision", ask_vision: "vision", writer: "cheap", edit_selection: "cheap", answer_about: "cheap", converse: "cheap",
  portrait_update: "code", portrait_transcript: "code", portrait_usage: "code",
  // A unit of a course is written once for a pair and then taught to everybody who ever takes it, so it is worth a
  // strong model: a wrong line here is not one bad answer, it is a wrong line in a course.
  lingo_unit: "strong",
  // Asked mid-lesson and answered on a card: it has to be right and it has to be quick.
  lingo_say: "cheap",
  lingo_gloss: "cheap",
  watch_describe: "vision", watch_advice: "cheap", wall_translate: "tiny", localize_strings: "indic", localize_study: "strong", localize_words: "strong", room_read: "strong",
};

/** The most each role may write, so a call's worst case stays small. */
const MAX_TOKENS: Partial<Record<RoleId, number>> = { agent_work: 800, spec: 3500, artifact_make: 6000, cinema_direct: 8000, cinema_revise: 8000, cinema_scene: 4000, bot_memory: 400, portrait_read: 1600, artifact_edit: 3000, artifact_element: 1500, plan_change: 2500, cinema_treatment: 3500, safety_threat: 7100, safety_hunt: 8000, safety_chain: 8000, safety_refute: 2300, safety_recheck: 2300 };
const DEFAULT_MAX_TOKENS = 1500;
/** What of an answer reaches the person. The writer's <intent> is its own note and never leaves the server: only <send> is checked. */
const reaches = (role: RoleId, text: string): string => {
  if (role === "writer") return /<send>[\s\S]*?(<\/send>|$)/.exec(text)?.[0] ?? text;
  // A made artifact is stored through contentOf (artifacts/edit.ts), which takes a model's fence and lead-in off.
  if (role === "artifact_make") return contentOf(text, "html");
  return text;
};
/** How much of a failed case is printed. EVAL_SHOW=2000 to read a whole answer. */
const SHOW_OUT = Number(process.env.EVAL_SHOW) || 200;
const SHOW_IN = Number(process.env.EVAL_SHOW) ? Number(process.env.EVAL_SHOW) * 2 : 120;
/** The most one call may cost in the worst case, in paise. */
/** EVAL_CALL_PAISE raises it for a dearer model (a Claude key puts Sonnet on the code and strong tiers). */
const CALL_CAP_PAISE = Number(process.env.EVAL_CALL_PAISE) || 150;

// ---------------------------------------------------------------- fixtures

/** The fixtures of a role, and what is wrong with the lines that are not usable. A missing file is no fixtures. */
export function loadFixtures(role: RoleId, dir: string = EVALS_DIR): { fixtures: Fixture[]; problems: string[] } {
  const file = path.join(dir, `${role}.jsonl`);
  if (!fs.existsSync(file)) return { fixtures: [], problems: [`${role}.jsonl does not exist`] };
  const fixtures: Fixture[] = [];
  const problems: string[] = [];
  fs.readFileSync(file, "utf8").split("\n").forEach((line, i) => {
    if (!line.trim()) return;
    let raw: unknown;
    try { raw = JSON.parse(line); } catch { problems.push(`${role}.jsonl:${i + 1} is not JSON`); return; }
    const why = fixtureProblem(raw);
    if (why) problems.push(`${role}.jsonl:${i + 1} ${why}`);
    else fixtures.push(raw as Fixture);
  });
  return { fixtures, problems };
}

// ---------------------------------------------------------------- running

export type CallFn = (input: CallInput<unknown>) => Promise<CallResult<unknown>>;

export interface Failure {
  input: string;
  why: string[];
  answer: string;
}

export interface Report {
  role: RoleId;
  fixtures: number;
  /** Fixtures times runs. */
  runs: number;
  passed: number;
  promptTokens: number;
  completionTokens: number;
  paise: number;
  failures: Failure[];
  /** The run stopped before every fixture was asked: the money ran out. */
  stoppedEarly?: boolean;
}

export interface RunOptions {
  call: CallFn;
  runs?: number;
  /** Where evals/images/ is. */
  images?: string;
  /** What has been spent over all roles so far, in paise; the run stops asking once it passes `maxPaise`. */
  spent?: { paise: number };
  maxPaise?: number;
}

function userMessage(f: Fixture, images: string): { role: "user"; content: string | Array<{ type: "text"; text: string } | { type: "image_url"; image_url: { url: string } }> } {
  if (!f.images?.length) return { role: "user", content: f.input };
  return {
    role: "user",
    content: [
      { type: "text", text: f.input },
      ...f.images.map((name) => ({ type: "image_url" as const, image_url: { url: `data:image/png;base64,${fs.readFileSync(path.join(images, name)).toString("base64")}` } })),
    ],
  };
}

/** Every fixture of a role, `runs` times each, asked one after another (parallel calls make provider limits and timings meaningless). */
export async function runRole(role: RoleId, fixtures: readonly Fixture[], o: RunOptions): Promise<Report> {
  const report: Report = { role, fixtures: fixtures.length, runs: 0, passed: 0, promptTokens: 0, completionTokens: 0, paise: 0, failures: [] };
  const spent = o.spent ?? { paise: 0 };
  const images = o.images ?? path.join(EVALS_DIR, "images");
  for (const f of fixtures) {
    for (let n = 0; n < (o.runs ?? 1); n += 1) {
      if (o.maxPaise !== undefined && spent.paise >= o.maxPaise) { report.stoppedEarly = true; return report; }
      report.runs += 1;
      try {
        const r = await o.call({
          tier: ROLE_TIER[role], messages: compose(role, [userMessage(f, images)]), maxTokens: MAX_TOKENS[role] ?? DEFAULT_MAX_TOKENS,
          purpose: `eval.${role}`, userId: "eval", budget: { maxPaise: CALL_CAP_PAISE },
          ...(role === "agent_work" ? { tools: [...AGENT_TOOLS], toolChoice: "auto" as const } : {}),
        });
        report.promptTokens += r.promptTokens;
        report.completionTokens += r.completionTokens;
        report.paise += r.paise;
        spent.paise += r.paise;
        const first = r.toolCalls[0]?.name;
        const verdict = check(f.expect, { text: reaches(role, r.text), ...(first ? { tool: first } : {}) });
        if (verdict.ok) report.passed += 1;
        else report.failures.push({ input: f.input, why: verdict.failures, answer: r.text || (first ? `(tool call ${first})` : "") });
      } catch (err) {
        report.failures.push({ input: f.input, why: [`the call failed: ${(err as Error).message}`], answer: "" });
      }
    }
  }
  return report;
}

// ---------------------------------------------------------------- the report

const pct = (n: number, of: number): string => (of ? `${Math.round((n / of) * 100)}%` : "-");

export function formatReport(reports: readonly Report[]): string {
  const head = ["role", "pass", "rate", "tokens in", "tokens out", "paise"];
  const total = reports.reduce((t, r) => ({ runs: t.runs + r.runs, passed: t.passed + r.passed, i: t.i + r.promptTokens, o: t.o + r.completionTokens, p: t.p + r.paise }), { runs: 0, passed: 0, i: 0, o: 0, p: 0 });
  const rows = [
    ...reports.map((r) => [r.role, `${r.passed}/${r.runs}${r.stoppedEarly ? " (stopped: money)" : ""}`, pct(r.passed, r.runs), String(r.promptTokens), String(r.completionTokens), String(r.paise)]),
    ["total", `${total.passed}/${total.runs}`, pct(total.passed, total.runs), String(total.i), String(total.o), String(total.p)],
  ];
  const width = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i]!.length)));
  const line = (cells: string[]) => cells.map((c, i) => (i === 0 ? c.padEnd(width[i]!) : c.padStart(width[i]!))).join("  ");
  return [line(head), line(width.map((w) => "-".repeat(w))), ...rows.map(line)].join("\n");
}

// ---------------------------------------------------------------- the script

/** callModel with its own client, tiers and rate, so the script needs OPENROUTER_API_KEY and nothing else of the server's config. */
export function realCall(apiKey: string, client?: GatewayDeps["client"]): CallFn {
  const deps: GatewayDeps = {
    client: client ?? new OpenAI({ apiKey, baseURL: "https://openrouter.ai/api/v1", timeout: 60_000, maxRetries: 1 }) as unknown as GatewayDeps["client"],
    fx: Number(process.env.CODE_USD_INR) || DEFAULT_USD_INR,
    tiers: buildTierTable({ tiers: process.env.CODE_MODEL_TIERS, indic: process.env.CODE_INDIC_MODEL }),
    ledger: null,
    log: { info: () => undefined, warn: () => undefined },
  };
  return (input) => callModel(input, deps);
}

async function main(): Promise<number> {
  const argv = process.argv.slice(2);
  const asked = argv.filter((a) => !a.startsWith("-"));
  const unknown = asked.filter((a) => !isRoleId(a));
  if (unknown.length) {
    console.error(`No such role: ${unknown.join(", ")}. Roles: ${ROLE_IDS.join(", ")}`);
    return 1;
  }
  const roles = asked.length ? (asked as RoleId[]) : ROLE_IDS;
  const loaded = roles.map((role) => ({ role, ...loadFixtures(role) }));
  const problems = loaded.flatMap((l) => l.problems);
  if (problems.length) console.error(`Fixtures that cannot be used:\n  ${problems.join("\n  ")}`);

  if (argv.includes("--list")) {
    for (const l of loaded) console.log(`${l.role.padEnd(18)} ${l.fixtures.length} fixtures`);
    return problems.length ? 1 : 0;
  }
  if (process.env.CI) {
    console.log("CI is set: the prompt evals call real models, cost money and are never part of CI. Nothing was run.");
    return 0;
  }
  // With a Claude API key set, the evals go straight to Claude's own API, one Claude model a tier (scripts/claude-client.ts).
  const claude = claudeKey();
  if (claude) { process.env.CODE_MODEL_TIERS = claudeTiers(); process.env.OPENROUTER_API_KEY ??= "unused"; process.env.DEV_SKIP_AUTH ??= "true"; }
  const key = claude ? "unused" : process.env.OPENROUTER_API_KEY;
  if (!key) {
    const n = loaded.reduce((t, l) => t + l.fixtures.length, 0);
    console.log(`OPENROUTER_API_KEY is not set, so nothing was run (${n} fixtures in ${loaded.length} roles; --list shows them).`);
    return 0;
  }

  const runs = Math.max(1, Number(process.env.EVAL_RUNS ?? 1));
  const maxPaise = Number(process.env.EVAL_MAX_PAISE ?? 500);
  const call = claude ? realCall(key, claudeClient(claude) as unknown as GatewayDeps["client"]) : realCall(key);
  if (claude) console.log("Calls go to Claude's own API.");
  const spent = { paise: 0 };
  console.log(`\nPrompt evals: ${loaded.length} role(s), ${runs} run(s) each, stopping at ${maxPaise} paise\n`);
  const reports: Report[] = [];
  for (const l of loaded) reports.push(await runRole(l.role, l.fixtures, { call, runs, spent, maxPaise }));
  console.log(formatReport(reports));
  for (const r of reports) {
    for (const f of r.failures) {
      console.log(`\n${r.role}: ${f.why.join("; ")}\n  input:  ${JSON.stringify(f.input.slice(0, SHOW_IN))}\n  answer: ${JSON.stringify(f.answer.slice(0, SHOW_OUT))}`);
    }
  }
  if (refusals.length) console.log(`\nClaude refused ${refusals.length} call(s) outright: ${[...new Set(refusals)].join(", ")}`);
  return reports.some((r) => r.failures.length) || problems.length ? 1 : 0;
}

// Only run when invoked directly (npm run eval:prompts): the tests import runRole and loadFixtures, and must not fire a paid sweep.
if (process.argv[1] && /eval-prompts\.[tj]s$/.test(process.argv[1])) {
  main().then((code) => process.exit(code), (err) => { console.error("the prompt evals crashed:", err); process.exit(1); });
}
